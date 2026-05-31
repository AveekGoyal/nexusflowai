from __future__ import annotations

import asyncio
import json
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import text
from sqlalchemy.orm import Session
from sse_starlette.sse import EventSourceResponse

import crud
import queue as stdlib_queue
import threading
from core import event_bus
from core.database import SessionLocal, get_db
from llm_service import stream_llm
from models import (
    AgentCreate,
    AgentRead,
    AgentTestRequest,
    AgentTestResponse,
    AgentUpdate,
    DocumentRead,
    MessageRead,
    SaveWorkflowTemplate,
    SessionMessageRead,
    SessionRead,
    SessionRunRequest,
    TemplateCollection,
    TemplateRead,
    WorkflowCreate,
    WorkflowProviderDefaultRead,
    WorkflowProviderDefaultUpdate,
    WorkflowRead,
    WorkflowRunDetail,
    WorkflowRunRead,
    WorkflowRunRequest,
    WorkflowRunResponse,
    WorkflowStatusUpdate,
    WorkflowTelegramTokenUpdate,
    WorkflowUpdate,
)
from orchestrator import run_workflow
from providers import rag_service


router = APIRouter()
UPLOAD_ROOT = Path(__file__).resolve().parent / "uploads"
SESSION_UPLOAD_DIR = UPLOAD_ROOT / "session"


@router.get("/health")
def health_check(db: Session = Depends(get_db)) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}


@router.post("/api/uploads/session-file")
async def upload_session_file(file: UploadFile = File(...)) -> dict:
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only PDF files are supported")
    SESSION_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    file_path = SESSION_UPLOAD_DIR / f"{uuid.uuid4()}-{Path(file.filename).name}"
    file_path.write_bytes(await file.read())
    return {"file_path": str(file_path), "filename": file.filename}


@router.post("/api/agents", response_model=AgentRead, status_code=status.HTTP_201_CREATED)
def create_agent(agent: AgentCreate, db: Session = Depends(get_db)) -> AgentRead:
    return crud.create_agent(db, agent)


@router.get("/api/agents", response_model=list[AgentRead])
def get_all_agents(db: Session = Depends(get_db)) -> list[AgentRead]:
    return crud.get_all_agents(db)


@router.get("/api/agents/{agent_id}", response_model=AgentRead)
def get_agent(agent_id: uuid.UUID, db: Session = Depends(get_db)) -> AgentRead:
    agent = crud.get_agent(db, agent_id)
    if agent is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent not found")
    return agent


@router.put("/api/agents/{agent_id}", response_model=AgentRead)
def update_agent(agent_id: uuid.UUID, agent: AgentUpdate, db: Session = Depends(get_db)) -> AgentRead:
    updated_agent = crud.update_agent(db, agent_id, agent)
    if updated_agent is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent not found")
    return updated_agent


@router.delete("/api/agents/{agent_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_agent(agent_id: uuid.UUID, db: Session = Depends(get_db)) -> None:
    deleted = crud.delete_agent(db, agent_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent not found")


@router.post("/api/agents/{agent_id}/test", response_model=AgentTestResponse)
def test_agent(agent_id: uuid.UUID, test_request: AgentTestRequest, db: Session = Depends(get_db)) -> AgentTestResponse:
    try:
        response = crud.test_agent(db, agent_id, test_request)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"LLM call failed: {exc}") from exc

    if response is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent not found")
    return response


@router.post("/api/agents/{agent_id}/test/stream")
async def stream_test_agent(
    agent_id: uuid.UUID,
    test_request: AgentTestRequest,
    db: Session = Depends(get_db),
) -> EventSourceResponse:
    """SSE stream for a single-agent test. Yields {"type":"chunk","text":"..."} events, then {"type":"done"}."""
    result = crud.prepare_test_agent_call(db, agent_id, test_request)
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent not found")

    agent, messages, api_key = result

    async def _generate():
        chunk_queue: stdlib_queue.Queue = stdlib_queue.Queue()

        def _run_sync():
            try:
                for chunk in stream_llm(
                    provider=agent.provider,
                    model=agent.model,
                    api_key=api_key,
                    messages=messages,
                ):
                    chunk_queue.put(("chunk", chunk))
            except Exception as exc:
                chunk_queue.put(("error", str(exc)))
            finally:
                chunk_queue.put(("done", None))

        thread = threading.Thread(target=_run_sync, daemon=True)
        thread.start()

        loop = asyncio.get_event_loop()
        try:
            while True:
                kind, value = await loop.run_in_executor(None, lambda: chunk_queue.get(timeout=60))
                if kind == "done":
                    yield {"data": json.dumps({"type": "done"})}
                    break
                elif kind == "error":
                    yield {"data": json.dumps({"type": "error", "message": value})}
                    break
                else:
                    yield {"data": json.dumps({"type": "chunk", "text": value})}
        finally:
            thread.join(timeout=5)

    return EventSourceResponse(_generate())


@router.post("/api/workflows", response_model=WorkflowRead, status_code=status.HTTP_201_CREATED)
def create_workflow(workflow: WorkflowCreate, db: Session = Depends(get_db)) -> WorkflowRead:
    return crud.create_workflow(db, workflow)


@router.get("/api/workflows", response_model=list[WorkflowRead])
def get_all_workflows(db: Session = Depends(get_db)) -> list[WorkflowRead]:
    return crud.get_all_workflows(db)


@router.get("/api/workflows/{workflow_id}", response_model=WorkflowRead)
def get_workflow(workflow_id: uuid.UUID, db: Session = Depends(get_db)) -> WorkflowRead:
    workflow = crud.get_workflow(db, workflow_id)
    if workflow is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    return workflow


@router.put("/api/workflows/{workflow_id}", response_model=WorkflowRead)
def update_workflow(
    workflow_id: uuid.UUID,
    workflow: WorkflowUpdate,
    db: Session = Depends(get_db),
) -> WorkflowRead:
    updated_workflow = crud.update_workflow(db, workflow_id, workflow)
    if updated_workflow is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    return updated_workflow


@router.patch("/api/workflows/{workflow_id}/status", response_model=WorkflowRead)
def update_workflow_status(
    workflow_id: uuid.UUID,
    status_update: WorkflowStatusUpdate,
    db: Session = Depends(get_db),
) -> WorkflowRead:
    workflow = crud.update_workflow_status(db, workflow_id, status_update.is_active)
    if workflow is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    return workflow


@router.get("/api/workflows/{workflow_id}/defaults", response_model=list[WorkflowProviderDefaultRead])
def get_workflow_defaults(
    workflow_id: uuid.UUID,
    db: Session = Depends(get_db),
) -> list[WorkflowProviderDefaultRead]:
    defaults = crud.get_workflow_defaults(db, workflow_id)
    if defaults is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    return defaults


@router.put("/api/workflows/{workflow_id}/defaults/{provider}", response_model=WorkflowProviderDefaultRead)
def upsert_workflow_default(
    workflow_id: uuid.UUID,
    provider: str,
    workflow_default: WorkflowProviderDefaultUpdate,
    db: Session = Depends(get_db),
) -> WorkflowProviderDefaultRead:
    saved = crud.upsert_workflow_default(db, workflow_id, provider, workflow_default)
    if saved is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    return saved


@router.delete("/api/workflows/{workflow_id}/defaults/{provider}/api-key", response_model=WorkflowProviderDefaultRead)
def delete_workflow_default_key(
    workflow_id: uuid.UUID,
    provider: str,
    db: Session = Depends(get_db),
) -> WorkflowProviderDefaultRead:
    result = crud.delete_workflow_default_key(db, workflow_id, provider)
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    if result is False:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow default not found")
    return result


@router.post("/api/workflows/{workflow_id}/defaults/{provider}/apply", response_model=list[AgentRead])
def apply_workflow_default_to_agents(
    workflow_id: uuid.UUID,
    provider: str,
    db: Session = Depends(get_db),
) -> list[AgentRead]:
    result = crud.apply_workflow_default_to_agents(db, workflow_id, provider)
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    if result is False:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow default not found")
    return result


@router.delete("/api/workflows/{workflow_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_workflow(workflow_id: uuid.UUID, db: Session = Depends(get_db)) -> None:
    deleted = crud.delete_workflow(db, workflow_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")


@router.post("/api/workflows/{workflow_id}/run", response_model=WorkflowRunRead, status_code=status.HTTP_202_ACCEPTED)
async def run_workflow_route(
    workflow_id: uuid.UUID,
    run_request: WorkflowRunRequest,
    db: Session = Depends(get_db),
) -> WorkflowRunRead:
    """Kick off a workflow run and return immediately with the run_id.

    Clients should then open GET …/runs/{run_id}/stream for live events,
    and GET …/runs/{run_id} for the final result.
    """
    from models import Workflow as _Workflow
    workflow = db.get(_Workflow, workflow_id)
    if workflow is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")

    # Pre-generate run_id so the SSE channel exists before the task fires.
    pre_run_id = uuid.uuid4()
    event_bus.create_channel(pre_run_id)

    conversation = crud.get_or_create_conversation(
        db,
        workflow_id=workflow_id,
        channel="manual",
        external_user_id=run_request.conversation_key or "local-ui",
    )
    if conversation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")

    run = crud.create_run(db, workflow_id, "manual", run_id=pre_run_id, conversation_id=conversation.id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")

    def _run_in_thread() -> None:
        with SessionLocal() as bg_db:
            try:
                run_workflow(
                    bg_db,
                    workflow_id=workflow_id,
                    message=run_request.message,
                    file_path=run_request.file_path,
                    triggered_by="manual",
                    pre_run_id=pre_run_id,
                    conversation_id=conversation.id,
                )
            except Exception:
                import logging
                logging.getLogger(__name__).exception("Background workflow task failed")

    asyncio.create_task(asyncio.to_thread(_run_in_thread))
    return run


@router.get("/api/workflows/{workflow_id}/runs", response_model=list[WorkflowRunRead])
def get_workflow_runs(workflow_id: uuid.UUID, db: Session = Depends(get_db)) -> list[WorkflowRunRead]:
    runs = crud.get_runs_by_workflow(db, workflow_id)
    if runs is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    return runs


@router.get("/api/workflows/{workflow_id}/runs/{run_id}", response_model=WorkflowRunDetail)
def get_workflow_run(workflow_id: uuid.UUID, run_id: uuid.UUID, db: Session = Depends(get_db)) -> WorkflowRunDetail:
    run = crud.get_run(db, workflow_id, run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    return run


@router.get("/api/workflows/{workflow_id}/runs/{run_id}/messages", response_model=list[MessageRead])
def get_workflow_run_messages(workflow_id: uuid.UUID, run_id: uuid.UUID, db: Session = Depends(get_db)) -> list[MessageRead]:
    messages = crud.get_messages_by_run(db, workflow_id, run_id)
    if messages is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    return messages


@router.get("/api/workflows/{workflow_id}/runs/{run_id}/stream")
async def stream_run_events(workflow_id: uuid.UUID, run_id: uuid.UUID) -> EventSourceResponse:
    """SSE stream of live events for a running workflow.

    Emits JSON events until the run completes, then closes.
    If the run has already finished (no channel), returns a single closed event.

    Event shapes:
      {"type": "workflow_started",   "workflow_name": "..."}
      {"type": "agent_started",      "agent_name": "...", "model": "..."}
      {"type": "tool_called",        "agent_name": "...", "tool": "..."}
      {"type": "agent_completed",    "agent_name": "...", "tokens": 0, "cost": 0.0}
      {"type": "agent_failed",       "agent_name": "...", "error": "..."}
      {"type": "workflow_completed", "output_preview": "..."}
      {"type": "workflow_failed",    "error": "..."}
      {"type": "stream_closed"}
    """
    async def _generate():
        q = event_bus.get_channel(run_id)
        if q is None:
            yield {"data": json.dumps({"type": "stream_closed", "reason": "run_not_found_or_already_finished"})}
            return

        while True:
            item = await q.get()
            if item is event_bus.SENTINEL:
                yield {"data": json.dumps({"type": "stream_closed"})}
                break
            yield {"data": json.dumps(item, default=str)}

    return EventSourceResponse(_generate())


@router.put("/api/workflows/{workflow_id}/telegram-token", response_model=WorkflowRead)
def set_telegram_token(
    workflow_id: uuid.UUID,
    body: WorkflowTelegramTokenUpdate,
    db: Session = Depends(get_db),
) -> WorkflowRead:
    result = crud.set_workflow_telegram_token(db, workflow_id, body)
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    return result


@router.delete("/api/workflows/{workflow_id}/telegram-token", response_model=WorkflowRead)
def clear_telegram_token(
    workflow_id: uuid.UUID,
    db: Session = Depends(get_db),
) -> WorkflowRead:
    result = crud.clear_workflow_telegram_token(db, workflow_id)
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    return result


@router.post("/api/workflows/{workflow_id}/sessions", response_model=SessionRead, status_code=status.HTTP_201_CREATED)
def create_session(
    workflow_id: uuid.UUID,
    body: SessionRunRequest,
    db: Session = Depends(get_db),
) -> SessionRead:
    title = body.message[:80] if body.message else "New session"
    session = crud.create_session(db, workflow_id, title)
    if session is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    return SessionRead.model_validate(session)


@router.get("/api/workflows/{workflow_id}/sessions", response_model=list[SessionRead])
def list_sessions(
    workflow_id: uuid.UUID,
    db: Session = Depends(get_db),
) -> list[SessionRead]:
    sessions = crud.get_sessions(db, workflow_id)
    if sessions is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    return [SessionRead.model_validate(s) for s in sessions]


@router.get("/api/sessions/{session_id}/messages", response_model=list[SessionMessageRead])
def get_session_messages(
    session_id: uuid.UUID,
    db: Session = Depends(get_db),
) -> list[SessionMessageRead]:
    messages = crud.get_session_messages(db, session_id)
    if messages is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    return messages


@router.post("/api/sessions/{session_id}/run", response_model=WorkflowRunRead, status_code=status.HTTP_202_ACCEPTED)
async def run_session(
    session_id: uuid.UUID,
    body: SessionRunRequest,
    db: Session = Depends(get_db),
) -> WorkflowRunRead:
    session = crud.get_session(db, session_id)
    if session is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    pre_run_id = uuid.uuid4()
    event_bus.create_channel(pre_run_id)

    run = crud.create_run(db, session.workflow_id, "manual", run_id=pre_run_id, conversation_id=session.id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")

    def _run_in_thread() -> None:
        with SessionLocal() as bg_db:
            try:
                run_workflow(
                    bg_db,
                    workflow_id=session.workflow_id,
                    message=body.message,
                    file_path=body.file_path,
                    triggered_by="manual",
                    pre_run_id=pre_run_id,
                    conversation_id=session.id,
                )
            except Exception:
                import logging
                logging.getLogger(__name__).exception("Session workflow task failed")

    asyncio.create_task(asyncio.to_thread(_run_in_thread))
    return run


@router.post("/api/workflows/{workflow_id}/template", response_model=TemplateRead, status_code=status.HTTP_201_CREATED)
def save_workflow_as_template(
    workflow_id: uuid.UUID,
    template: SaveWorkflowTemplate,
    db: Session = Depends(get_db),
) -> TemplateRead:
    saved_template = crud.save_workflow_as_template(db, workflow_id, template)
    if saved_template is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workflow not found")
    return saved_template


@router.get("/api/templates", response_model=TemplateCollection)
def get_all_templates(db: Session = Depends(get_db)) -> TemplateCollection:
    return crud.get_all_templates(db)


@router.get("/api/templates/{template_id}", response_model=TemplateRead)
def get_template(template_id: uuid.UUID, db: Session = Depends(get_db)) -> TemplateRead:
    template = crud.get_template(db, template_id)
    if template is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found")
    return template


@router.delete("/api/templates/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_template(template_id: uuid.UUID, db: Session = Depends(get_db)) -> None:
    deleted = crud.delete_template(db, template_id)
    if deleted is False:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found")
    if deleted is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="System templates cannot be deleted")


@router.get("/api/agents/{agent_id}/documents", response_model=list[DocumentRead])
def get_agent_documents(agent_id: uuid.UUID, db: Session = Depends(get_db)) -> list[DocumentRead]:
    documents = crud.get_documents_by_agent(db, agent_id)
    if documents is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent not found")
    return documents


@router.post("/api/agents/{agent_id}/documents", response_model=DocumentRead, status_code=status.HTTP_201_CREATED)
async def upload_agent_document(
    agent_id: uuid.UUID,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> DocumentRead:
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only PDF files are supported")

    agent_dir = UPLOAD_ROOT / str(agent_id)
    agent_dir.mkdir(parents=True, exist_ok=True)
    file_path = agent_dir / f"{uuid.uuid4()}-{Path(file.filename).name}"
    file_path.write_bytes(await file.read())

    document = crud.create_document(
        db,
        agent_id=agent_id,
        filename=file.filename,
        file_path=str(file_path),
        status="indexing",
    )
    if document is None:
        file_path.unlink(missing_ok=True)
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent not found")

    try:
        rag_service.ingest_document(agent_id, document.id, str(file_path))
        updated = crud.update_document_status(db, document.id, "indexed")
        return updated or document
    except Exception:
        updated = crud.update_document_status(db, document.id, "failed")
        return updated or document


@router.delete("/api/agents/{agent_id}/documents/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_agent_document(agent_id: uuid.UUID, document_id: uuid.UUID, db: Session = Depends(get_db)) -> None:
    document = crud.delete_document_record(db, agent_id, document_id)
    if document is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    rag_service.delete_document(agent_id, document_id)
    Path(document.file_path).unlink(missing_ok=True)


@router.post("/api/agents/{agent_id}/documents/{document_id}/retry", response_model=DocumentRead)
def retry_agent_document(agent_id: uuid.UUID, document_id: uuid.UUID, db: Session = Depends(get_db)) -> DocumentRead:
    document = crud.get_document(db, agent_id, document_id)
    if document is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    crud.update_document_status(db, document_id, "indexing")
    try:
        rag_service.delete_document(agent_id, document_id)
        rag_service.ingest_document(agent_id, document_id, document.file_path)
        updated = crud.update_document_status(db, document_id, "indexed")
        if updated is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
        return updated
    except Exception:
        updated = crud.update_document_status(db, document_id, "failed")
        if updated is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
        return updated
