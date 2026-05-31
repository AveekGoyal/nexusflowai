"""
LangGraph workflow builder.

Graph wiring strategy
─────────────────────
Sequential edge  →  graph.add_edge(from, to)
Conditional edge →  graph.add_conditional_edges(from, fn, path_map)

Parallel fan-out (execution="parallel")
  Multiple outgoing parallel edges from one source are run concurrently using
  a ThreadPoolExecutor.  All parallel targets execute simultaneously and their
  outputs are merged into WorkflowState before the aggregator collects them.

  Example (Pitch Deck):
    extractor ─parallel→ 8 analysts  →  all 8 run at the same time
                                      →  aggregator reads combined outputs

  Each thread gets its own SQLAlchemy session (sessions are not thread-safe).
  SSE event_bus.emit() is already thread-safe (loop.call_soon_threadsafe).

Aggregator (wait_for) handling
───────────────────────────────
  A node with a "wait_for" list reads the combined outputs of all listed
  nodes (via make_agent_node's wait_for parameter) instead of last_output.
"""

from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any, Callable, Dict, List, Optional, Set, TypedDict

from langgraph.graph import END, StateGraph
from sqlalchemy.orm import Session

import crud
from core import event_bus
from core.database import SessionLocal
from core.encryption import decrypt_value
from llm_service import call_llm, stream_llm
from models import Agent
from providers.rag_service import retrieve_context
from services.pdf_parser import extract_text_from_pdf
from services.tools import web_search


# ─── State ────────────────────────────────────────────────────────────────────

class WorkflowState(TypedDict, total=False):
    input: str
    file_path: Optional[str]
    outputs: Dict[str, str]      # node_id → agent output text
    last_output: str
    final_output: str
    errors: Dict[str, str]


# ─── Agent node factory ───────────────────────────────────────────────────────

def make_agent_node(
    db: Session,
    agent: Agent,
    node_id: str,
    run_id: uuid.UUID,
    workflow_id: uuid.UUID,
    conversation_id: Optional[uuid.UUID] = None,
    *,
    wait_for: Optional[Set[str]] = None,
    fanout_source: Optional[str] = None,
    is_terminal: bool = False,
) -> Callable[[WorkflowState], WorkflowState]:
    """
    Parameters
    ──────────
    wait_for      — set of node_ids whose outputs this node should aggregate
                    (used by the aggregator in Pitch Deck Analyzer).
    fanout_source — node_id of the fan-out source whose output should be used
                    as input (used by parallel analyst nodes so they all receive
                    the extractor's output, not a sibling analyst's output).
    """

    def node(state: WorkflowState) -> WorkflowState:
        outputs = dict(state.get("outputs", {}))
        errors  = dict(state.get("errors",  {}))

        # ── Determine input content ──────────────────────────────────────────
        if wait_for:
            # Aggregator: combine outputs from all waited nodes
            waited_outputs = {k: v for k, v in outputs.items() if k in wait_for}
            if waited_outputs:
                user_content = "\n\n---\n\n".join(
                    f"[{k.upper().replace('_', ' ')}]:\n{v}"
                    for k, v in waited_outputs.items()
                )
            else:
                user_content = state.get("last_output") or state.get("input", "")
        elif fanout_source:
            # Parallel analyst: read from the fan-out source's output
            user_content = outputs.get(fanout_source) or state.get("input", "")
        else:
            user_content = (
                outputs.get(node_id)
                or state.get("last_output")
                or state.get("input", "")
            )

        # ── SSE: agent started ───────────────────────────────────────────────
        event_bus.emit(run_id, {
            "type":       "agent_started",
            "run_id":     str(run_id),
            "node_id":    node_id,
            "agent_name": agent.name,
            "model":      agent.model,
        })

        # ── Execute ──────────────────────────────────────────────────────────
        try:
            if "pdf_parser" in (agent.tools or []) and state.get("file_path"):
                event_bus.emit(run_id, {
                    "type":       "tool_called",
                    "run_id":     str(run_id),
                    "agent_name": agent.name,
                    "tool":       "pdf_parser",
                })
                pdf_text = extract_text_from_pdf(state["file_path"])
                if pdf_text:
                    user_content = (
                        f"The user has uploaded a PDF. Here is its full content:\n\n{pdf_text}"
                        f"\n\nUser message: {user_content}"
                    )

            if agent.knowledge_base_enabled:
                event_bus.emit(run_id, {
                    "type":       "tool_called",
                    "run_id":     str(run_id),
                    "agent_name": agent.name,
                    "tool":       "knowledge_base",
                })
                context = retrieve_context(agent.id, user_content)
                if context:
                    user_content = (
                        f"Use this knowledge base context to answer.\n\n{context}"
                        f"\n\nInput:\n{user_content}"
                    )

            if "web_search" in (agent.tools or []):
                event_bus.emit(run_id, {
                    "type":       "tool_called",
                    "run_id":     str(run_id),
                    "agent_name": agent.name,
                    "tool":       "web_search",
                })
                tavily_key = decrypt_value(agent.tavily_api_key) if agent.tavily_api_key else None
                # Step 1: Ask the LLM to generate a focused search query from the content
                query_gen_response = call_llm(
                    provider=agent.provider,
                    model=agent.model,
                    api_key=crud.resolve_agent_api_key(db, agent, workflow_id),
                    messages=[
                        {
                            "role": "system",
                            "content": (
                                "You are a research assistant. Given the following pitch deck content, "
                                "generate ONE concise web search query (maximum 100 characters) that will "
                                "find real market size data to verify or challenge the market claims made. "
                                "Return ONLY the search query string — no explanation, no quotes, nothing else."
                            ),
                        },
                        {"role": "user", "content": user_content[:3000]},
                    ],
                )
                search_query = query_gen_response.content.strip()[:400]
                # Step 2: Run the web search with the generated query
                search_context = web_search(search_query, api_key=tavily_key)
                # Step 3: Feed both the query and results into user_content for the main analysis call
                user_content = (
                    f"{user_content}\n\n"
                    f"--- WEB SEARCH ---\n"
                    f"Query used: {search_query}\n\n"
                    f"Results:\n{search_context}\n"
                    f"--- END WEB SEARCH ---"
                )

            messages = [{"role": "system", "content": agent.system_prompt}]
            if agent.memory_enabled and conversation_id is not None:
                messages.extend(
                    crud.get_recent_memory_messages(
                        db,
                        conversation_id=conversation_id,
                        agent_id=agent.id,
                        exclude_run_id=run_id,
                    )
                )
            messages.append({"role": "user", "content": user_content})

            api_key = crud.resolve_agent_api_key(db, agent, workflow_id)

            if is_terminal:
                chunks: List[str] = []
                for text in stream_llm(
                    provider=agent.provider,
                    model=agent.model,
                    api_key=api_key,
                    messages=messages,
                ):
                    chunks.append(text)
                    event_bus.emit(run_id, {"type": "output_chunk", "text": text})
                output = "".join(chunks)
                tokens_used = 0
                cost_val = 0.0
            else:
                response = call_llm(
                    provider=agent.provider,
                    model=agent.model,
                    api_key=api_key,
                    messages=messages,
                )
                output = response.content
                tokens_used = response.total_tokens
                cost_val = response.cost

            crud.create_message(
                db,
                workflow_run_id=run_id,
                agent_id=agent.id,
                role="agent",
                content=output,
                tokens_used=tokens_used,
                cost=cost_val,
            )
            event_bus.emit(run_id, {
                "type":           "agent_completed",
                "run_id":         str(run_id),
                "node_id":        node_id,
                "agent_name":     agent.name,
                "tokens":         tokens_used,
                "cost":           cost_val,
                "output_preview": output[:150],
            })

        except Exception as exc:
            output = f"Agent {agent.name} failed: {exc}"
            errors[node_id] = output
            crud.create_message(
                db,
                workflow_run_id=run_id,
                agent_id=agent.id,
                role="system",
                content=output,
            )
            event_bus.emit(run_id, {
                "type":       "agent_failed",
                "run_id":     str(run_id),
                "node_id":    node_id,
                "agent_name": agent.name,
                "error":      str(exc),
            })

        outputs[node_id] = output
        return {
            **state,
            "outputs":      outputs,
            "last_output":  output,
            "final_output": output,
            "errors":       errors,
        }

    return node


# ─── Parallel group node factory ──────────────────────────────────────────────

def make_parallel_group_node(
    agents_and_ids: List[tuple],   # [(node_id, agent), ...]
    source_node_id: str,
    run_id: uuid.UUID,
    workflow_id: uuid.UUID,
    conversation_id: Optional[uuid.UUID],
) -> Callable[[WorkflowState], WorkflowState]:
    """
    Runs all agents in the group concurrently using ThreadPoolExecutor.
    Each thread gets its own SQLAlchemy session.
    SSE events from all threads are safe (event_bus uses call_soon_threadsafe).
    """

    def parallel_node(state: WorkflowState) -> WorkflowState:
        event_bus.emit(run_id, {
            "type":   "parallel_fan_out",
            "run_id": str(run_id),
            "agents": [name for _, agent in agents_and_ids for name in [agent.name]],
        })

        def run_one(node_id: str, agent: Agent) -> WorkflowState:
            thread_db = SessionLocal()
            try:
                fn = make_agent_node(
                    thread_db, agent, node_id, run_id, workflow_id, conversation_id,
                    fanout_source=source_node_id,
                    is_terminal=False,
                )
                return fn(state)
            finally:
                thread_db.close()

        merged_outputs = dict(state.get("outputs", {}))
        merged_errors  = dict(state.get("errors",  {}))

        with ThreadPoolExecutor(max_workers=len(agents_and_ids)) as executor:
            future_to_node = {
                executor.submit(run_one, node_id, agent): node_id
                for node_id, agent in agents_and_ids
            }
            for future in as_completed(future_to_node):
                node_id = future_to_node[future]
                try:
                    result = future.result()
                    merged_outputs.update(result.get("outputs", {}))
                    merged_errors.update(result.get("errors", {}))
                except Exception as exc:
                    merged_errors[node_id] = str(exc)
                    event_bus.emit(run_id, {
                        "type":       "agent_failed",
                        "run_id":     str(run_id),
                        "node_id":    node_id,
                        "agent_name": node_id,
                        "error":      str(exc),
                    })

        event_bus.emit(run_id, {
            "type":   "parallel_complete",
            "run_id": str(run_id),
        })

        return {
            **state,
            "outputs":     merged_outputs,
            "errors":      merged_errors,
            # Keep last_output as the fan-out source so the aggregator
            # doesn't accidentally use a random analyst's output as its input
            "last_output": merged_outputs.get(source_node_id, state.get("last_output", state.get("input", ""))),
        }

    return parallel_node


# ─── Routing helpers ──────────────────────────────────────────────────────────

def _agent_map(agents: List[Agent]) -> Dict[uuid.UUID, Agent]:
    return {agent.id: agent for agent in agents}


def _condition_matches(condition: Dict[str, Any], state: WorkflowState) -> bool:
    ctype       = condition.get("type", "always")
    last_output = state.get("last_output", "")
    errors      = state.get("errors", {})

    if ctype == "always":
        return True
    if ctype == "output_contains":
        return str(condition.get("value", "")) in last_output
    if ctype == "output_not_contains":
        return str(condition.get("value", "")) not in last_output
    if ctype == "agent_failed":
        return bool(errors)
    return False


def make_condition_fn(edges: List[Dict[str, Any]]) -> Callable[[WorkflowState], str]:
    def route(state: WorkflowState) -> str:
        fallback = "END"
        for edge in edges:
            target = edge.get("to", "END")
            cond   = edge.get("condition", {"type": "always"})
            if cond.get("type") == "always":
                fallback = target
            if _condition_matches(cond, state):
                return target
        return fallback

    return route


# ─── Graph builder ────────────────────────────────────────────────────────────

def build_graph(
    graph_def: Dict[str, Any],
    agents: List[Agent],
    db: Session,
    run_id: uuid.UUID,
    workflow_id: uuid.UUID,
    conversation_id: uuid.UUID | None = None,
):
    """
    Compile a LangGraph StateGraph from the JSON graph_definition.

    Parallel fan-out handling
    ─────────────────────────
    Edges with execution="parallel" from the same source are handled by a
    single composite LangGraph node that runs all targets in a ThreadPoolExecutor.
    Individual parallel-target nodes are NOT registered as separate LangGraph
    nodes — they execute inside the composite node's threads.

    Aggregator (wait_for) handling
    ───────────────────────────────
    A node with a "wait_for" list reads the combined outputs of all listed
    nodes instead of last_output.  The composite parallel node is wired
    directly to the aggregator.
    """
    workflow     = StateGraph(WorkflowState)
    agents_by_id = _agent_map(agents)
    edges        = graph_def.get("edges", [])
    nodes        = graph_def.get("nodes", [])

    # Build a quick node_id → node_def lookup
    node_by_id: Dict[str, Dict[str, Any]] = {n["id"]: n for n in nodes}

    # ── Pre-compute per-node metadata ────────────────────────────────────────

    # terminal nodes: nodes with no outgoing edges to another node (only END)
    has_non_end_outgoing: Set[str] = {
        edge["from"] for edge in edges
        if edge.get("to") not in ("END", None, "")
    }
    all_node_ids: Set[str] = {n["id"] for n in nodes}
    terminal_nodes: Set[str] = all_node_ids - has_non_end_outgoing

    # wait_for map:  node_id → set of waited node_ids
    wait_for_map: Dict[str, Set[str]] = {
        n["id"]: set(n["wait_for"])
        for n in nodes
        if n.get("wait_for")
    }

    # parallel groups:  source_node_id → ordered list of target_node_ids
    parallel_groups: Dict[str, List[str]] = {}
    for edge in edges:
        if edge.get("execution") == "parallel":
            t = edge.get("to", "END")
            if t != "END":
                parallel_groups.setdefault(edge["from"], []).append(t)

    # all nodes that are the destination of at least one parallel edge
    # — these run inside composite nodes, not as standalone LangGraph nodes
    all_parallel_targets: Set[str] = {
        t for tgts in parallel_groups.values() for t in tgts
    }

    # ── Register sequential nodes ────────────────────────────────────────────
    for node in nodes:
        if node["id"] in all_parallel_targets:
            continue  # handled inside composite parallel node
        agent_id = uuid.UUID(str(node["agent_id"]))
        agent    = agents_by_id[agent_id]
        workflow.add_node(
            node["id"],
            make_agent_node(
                db, agent, node["id"], run_id, workflow_id, conversation_id,
                wait_for=wait_for_map.get(node["id"]),
                fanout_source=None,
                is_terminal=node["id"] in terminal_nodes,
            ),
        )

    # ── Register composite parallel nodes + wire to aggregator ───────────────
    for source, targets in parallel_groups.items():
        agents_and_ids = [
            (t, agents_by_id[uuid.UUID(str(node_by_id[t]["agent_id"]))])
            for t in targets
        ]

        composite_name = f"__parallel_{source}__"
        workflow.add_node(
            composite_name,
            make_parallel_group_node(
                agents_and_ids, source, run_id, workflow_id, conversation_id,
            ),
        )

        # source → composite parallel node
        workflow.add_edge(source, composite_name)

        # composite parallel node → aggregator (the node that wait_for includes these targets)
        for agg_node, waited_set in wait_for_map.items():
            if waited_set.intersection(set(targets)):
                workflow.add_edge(composite_name, agg_node)
                break

    # ── Wire remaining sequential / conditional edges ────────────────────────
    # Skip:
    #   • parallel edges (handled above via composite nodes)
    #   • parallel-target → wait_for-node edges (wired via composite node)
    seq_outgoing: Dict[str, List[Dict[str, Any]]] = {}
    for edge in edges:
        if edge.get("execution") == "parallel":
            continue
        src = edge.get("from", "")
        tgt = edge.get("to", "END")
        # analyst → aggregator edges are already wired through the composite node
        if src in all_parallel_targets and tgt in wait_for_map:
            continue
        seq_outgoing.setdefault(src, []).append(edge)

    for source, out_edges in seq_outgoing.items():
        single_always = (
            len(out_edges) == 1
            and out_edges[0].get("condition", {}).get("type", "always") == "always"
        )
        if single_always:
            target = END if out_edges[0].get("to") == "END" else out_edges[0].get("to")
            workflow.add_edge(source, target)
        else:
            path_map: Dict[str, Any] = {}
            for edge in out_edges:
                to = edge.get("to", "END")
                path_map[to] = END if to == "END" else to
            path_map.setdefault("END", END)
            workflow.add_conditional_edges(source, make_condition_fn(out_edges), path_map)

    # ── Entry point ──────────────────────────────────────────────────────────
    entry_node = graph_def.get("entry_node")
    if not entry_node:
        raise ValueError("Workflow graph is missing entry_node")
    workflow.set_entry_point(entry_node)

    return workflow.compile()
