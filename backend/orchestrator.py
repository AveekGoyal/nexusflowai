from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

import crud
from core import event_bus
from models import Agent, Workflow, WorkflowRunResponse
from providers.langgraph_provider import build_graph


def _workflow_agents(db: Session, graph_def: dict[str, Any]) -> list[Agent]:
    agent_ids = [uuid.UUID(str(node["agent_id"])) for node in graph_def.get("nodes", [])]
    if not agent_ids:
        return []

    agents = [db.get(Agent, agent_id) for agent_id in agent_ids]
    missing = [str(aid) for aid, agent in zip(agent_ids, agents) if agent is None]
    if missing:
        raise ValueError(f"Workflow references missing agents: {', '.join(missing)}")
    return [a for a in agents if a is not None]


def run_workflow(
    db: Session,
    workflow_id: uuid.UUID,
    message: str,
    file_path: str | None = None,
    chat_id: str | None = None,
    triggered_by: str = "manual",
    pre_run_id: uuid.UUID | None = None,
    conversation_id: uuid.UUID | None = None,
) -> WorkflowRunResponse:
    """Execute a workflow and return the final output.

    ``pre_run_id`` — when the caller (route) has pre-created the run record and
    SSE channel, pass its UUID here so the orchestrator reuses it instead of
    creating a new one.
    """
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        raise ValueError("Workflow not found")

    if conversation_id is None:
        conversation = crud.get_or_create_conversation(
            db,
            workflow_id=workflow_id,
            channel=triggered_by,
            external_user_id=chat_id or "local-ui",
        )
        if conversation is not None:
            conversation_id = conversation.id

    if pre_run_id is not None:
        # Run record + SSE channel were created by the caller before the task started.
        run_id = pre_run_id
    else:
        # Legacy / Telegram path: create run + channel here.
        run_record = crud.create_run(db, workflow_id, triggered_by, conversation_id=conversation_id)
        if run_record is None:
            raise ValueError("Workflow not found")
        run_id = run_record.id
        event_bus.create_channel(run_id)

    crud.create_message(
        db,
        workflow_run_id=run_id,
        agent_id=None,
        role="user",
        content=message,
    )

    event_bus.emit(run_id, {
        "type": "workflow_started",
        "run_id": str(run_id),
        "workflow_id": str(workflow_id),
        "workflow_name": workflow.name,
        "triggered_by": triggered_by,
    })

    output = ""
    try:
        agents = _workflow_agents(db, workflow.graph_definition)
        graph = build_graph(workflow.graph_definition, agents, db, run_id, workflow_id, conversation_id)
        state = graph.invoke({"input": message, "file_path": file_path, "outputs": {}, "errors": {}})
        output = state.get("final_output") or state.get("last_output") or ""
        crud.update_run_status(db, run_id, "completed")
        event_bus.emit(run_id, {
            "type": "workflow_completed",
            "run_id": str(run_id),
            "output_preview": output[:200],
        })
    except Exception as exc:
        output = f"Workflow failed: {exc}"
        crud.create_message(
            db,
            workflow_run_id=run_id,
            agent_id=None,
            role="system",
            content=output,
        )
        crud.update_run_status(db, run_id, "failed")
        event_bus.emit(run_id, {
            "type": "workflow_failed",
            "run_id": str(run_id),
            "error": str(exc),
        })
    finally:
        event_bus.close_channel(run_id)

    messages = crud.get_messages_by_run(db, workflow_id, run_id) or []
    run_detail = crud.get_run(db, workflow_id, run_id)
    return WorkflowRunResponse(
        run_id=run_id,
        status=run_detail.status if run_detail else "failed",
        output=output,
        tokens_used=sum(m.tokens_used for m in messages),
        cost=sum(m.cost for m in messages),
    )
