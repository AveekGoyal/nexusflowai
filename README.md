# Nexus Flow AI

An AI agent orchestration platform where you build multi-agent workflows visually, run them from a chat interface, and connect them to Telegram. Runs entirely on your machine with one command.

Built as part of a hiring assessment for Yuno's Sr AI Engineer role.

---

## Demo

[![Nexus Flow AI Demo](https://img.youtube.com/vi/fM9E5PYBBK0/maxresdefault.jpg)](https://youtu.be/fM9E5PYBBK0)

---

## Why I built it this way

- **LangGraph over CrewAI and AutoGen** — I've used it before and its StateGraph model maps cleanly to what this needed. Nodes are agents, edges are communication, conditional edges handle routing. The state flows through a typed dict and every agent reads what it needs.
- **FastAPI** — LangGraph is Python-native and I needed proper async support for SSE streaming.
- **Next.js** — fast to build with, and the React Flow library made the visual canvas manageable.
- **PostgreSQL + ChromaDB** — Postgres for everything persistent, ChromaDB for the RAG vector store. Both run in Docker so there's nothing to install separately.
- **Long polling over webhooks for Telegram** — webhooks require a public HTTPS URL, which breaks the local-first requirement. In production you'd swap to webhooks.
- **LiteLLM** — unified interface so you can point any agent at OpenAI, Anthropic, Gemini, or Groq without touching the execution code.
- **Fernet encryption** — API keys are stored encrypted in Postgres. The encryption key is pre-set in `.env.example` so there's nothing to generate or configure.

---

## How to run it

You need Docker and Make installed. That's it.

```bash
git clone <repo-url>
cd nexusflowai
make setup
```

That copies `.env.example` to `.env`, builds all images, and starts everything. Open `http://localhost:3000` when it's ready.

A live Telegram bot (`@nexusflowai_bot`) is pre-configured and starts automatically. You can also connect your own bot by replacing `TELEGRAM_BOT_TOKEN` in `.env` and restarting, or by setting it through the Workflow Defaults panel in the UI.

Other useful commands:

```bash
make start      # start without rebuilding
make stop       # stop all containers
make logs       # tail logs from all services
make clean      # full teardown including volumes
```

---

## Architecture

- The browser hits `localhost:3000/api/*` and Next.js proxies it to the FastAPI container. No URL baked into the JS bundle.
- A message arrives (UI or Telegram) → orchestrator fetches the workflow's graph definition from Postgres → loads agents → calls `build_graph()`.
- `build_graph()` compiles a LangGraph StateGraph from JSON. Sequential edges become `graph.add_edge()`, conditional edges become `graph.add_conditional_edges()`, parallel fan-out groups become a single composite node backed by a `ThreadPoolExecutor`. Each thread gets its own SQLAlchemy session.
- LLM calls are blocking network I/O, so threads run concurrently despite the GIL. 8 analysts really do run at the same time.
- The orchestrator runs inside `asyncio.to_thread()` so the event loop stays free. SSE events are pushed from threads back to the loop via `call_soon_threadsafe`. The monitor panel and the streaming chat bubble read from the same SSE channel.

```
Browser
  │
  └─► Next.js (3000)
        │  rewrites /api/*
        └─► FastAPI (8000)
              ├── routes.py              — thin HTTP layer
              ├── orchestrator.py        — fetches graph, runs it, persists results
              ├── langgraph_provider.py  — compiles StateGraph, handles parallel execution
              ├── llm_service.py         — LiteLLM wrapper
              ├── rag_service.py         — ChromaDB ingestion + retrieval
              ├── telegram_service.py    — long polling, message routing
              └── tools.py               — web search (Tavily), PDF parser
              │
              ├── PostgreSQL             — agents, workflows, conversations, messages, runs
              └── ChromaDB               — per-agent vector stores for knowledge base
```

---

## Try it on Telegram

A live Pitch Deck Analyzer bot is running at [@nexusflowai_bot](https://t.me/nexusflowai_bot). Open Telegram, search `@nexusflowai_bot`, hit Start, and upload a pitch deck PDF. No setup needed on your end.

---

## The two demo workflows

**Pitch Deck Analyzer**

- Coordinator receives the first message and decides what to do. No PDF yet → asks for one.
- PDF uploaded → routes to Extractor, which parses the file into eight labeled sections.
- Those sections fan out in parallel to eight specialist analysts — Problem, Solution, Market, Business Model, GTM, Competition, Team, Traction — each running a separate LLM call simultaneously.
- Market Analyst also runs a live web search via Tavily to cross-reference the market size claims against real data. It generates its own search query first rather than dumping raw pitch deck text at the API.
- Once all eight finish, Aggregator synthesizes a scored investor report with an overall recommendation of PASS, WATCH, or INVEST.
- Pitch Deck Chat agent presents the report and stays in memory so you can ask follow-up questions without re-running the full analysis.

**Tutor**

- Query Router reads the student's question and decides: does this need knowledge base retrieval or can it be answered from general knowledge?
- If retrieval is needed → routes to Knowledge Retriever, which runs ChromaDB RAG against uploaded PDFs and outputs a raw factual extract tagged with `[RAG_CONTEXT]`.
- Teaching Assistant picks up the extract or the original question and produces the final student-facing response. It has conversation memory and knows whether it's mid-conversation.

Both are available as built-in templates and seed automatically on first startup.

---

## How to add a new workflow template

- Add agent definitions to `backend/templates/builtin.py` using stable hardcoded UUIDs (follow the existing pattern).
- Give each agent a system prompt, a provider and model, and the tools it needs.
- Add the template entry to `BUILTIN_TEMPLATES` with a `graph_definition` — nodes are `{id, agent_id, position}`, edges are `{id, from, to, condition, execution}`.
- Drop the database and restart — the seeder re-inserts everything on startup.
- Alternatively, build it visually in the UI, save it as a template, and pull the graph JSON from Postgres directly.

## How to add a new messaging channel

- Telegram is currently the only channel. The bot token lives on the workflow (not the agent), and `telegram_service.py` matches incoming messages to workflows by comparing the decrypted token.
- To add Slack or WhatsApp — write a new service file that follows the same pattern: receive message, decrypt + match token to workflow, call `orchestrator.run_workflow()`, send the response back.
- The orchestrator doesn't care where the trigger came from. `triggered_by` is just metadata on the run record.

---

## What's rough around the edges

- No auth. Single-user local deployment by design. Adding multi-tenancy would mean per-user encryption keys, agent isolation, and a proper session model — none of which were in scope.
- Telegram long-polling runs inside the FastAPI process as an asyncio task. Fine for local use, would need to be a separate service in production.
- Parallel execution uses threads rather than true async, so you're limited by however many concurrent connections your LLM provider allows before rate-limiting.
