from __future__ import annotations

import uuid

from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from core.encryption import decrypt_value, encrypt_value
from llm_service import call_llm
from models import (
    Agent,
    AgentCreate,
    AgentRead,
    AgentTestRequest,
    AgentTestResponse,
    AgentUpdate,
    Conversation,
    Document,
    DocumentRead,
    SaveWorkflowTemplate,
    SessionMessageRead,
    SessionRead,
    Template,
    TemplateCollection,
    TemplateCreate,
    TemplateRead,
    Workflow,
    WorkflowCreate,
    WorkflowProviderDefault,
    WorkflowProviderDefaultRead,
    WorkflowProviderDefaultUpdate,
    WorkflowRead,
    WorkflowRun,
    WorkflowRunDetail,
    WorkflowRunRead,
    WorkflowTelegramTokenUpdate,
    WorkflowUpdate,
    Message,
    MessageRead,
)
from providers.rag_service import retrieve_context
from services.tools import web_search


MASKED_SECRET = "********"


def _read_agent(agent: Agent) -> AgentRead:
    return AgentRead(
        id=agent.id,
        name=agent.name,
        role=agent.role,
        system_prompt=agent.system_prompt,
        provider=agent.provider,
        model=agent.model,
        api_key=MASKED_SECRET if agent.api_key else "",
        tavily_api_key=MASKED_SECRET if agent.tavily_api_key else "",
        has_tavily_api_key=bool(agent.tavily_api_key),
        tools=agent.tools,
        channel=agent.channel,
        bot_token=MASKED_SECRET if agent.bot_token else None,
        memory_enabled=agent.memory_enabled,
        guardrails=agent.guardrails,
        knowledge_base_enabled=agent.knowledge_base_enabled,
        created_at=agent.created_at,
        updated_at=agent.updated_at,
    )


def create_agent(db: Session, agent_in: AgentCreate) -> AgentRead:
    agent = Agent(
        name=agent_in.name,
        role=agent_in.role,
        system_prompt=agent_in.system_prompt,
        provider=agent_in.provider,
        model=agent_in.model,
        api_key=encrypt_value(agent_in.api_key),
        tavily_api_key=encrypt_value(agent_in.tavily_api_key),
        tools=agent_in.tools,
        channel=agent_in.channel,
        bot_token=encrypt_value(agent_in.bot_token),
        memory_enabled=agent_in.memory_enabled,
        guardrails=agent_in.guardrails,
        knowledge_base_enabled=agent_in.knowledge_base_enabled,
    )
    db.add(agent)
    db.commit()
    db.refresh(agent)
    return _read_agent(agent)


def get_agent(db: Session, agent_id: uuid.UUID) -> AgentRead | None:
    agent = db.get(Agent, agent_id)
    if agent is None:
        return None
    return _read_agent(agent)


def get_all_agents(db: Session) -> list[AgentRead]:
    agents = db.scalars(select(Agent).order_by(Agent.created_at.desc())).all()
    return [_read_agent(agent) for agent in agents]


def update_agent(db: Session, agent_id: uuid.UUID, agent_in: AgentUpdate) -> AgentRead | None:
    agent = db.get(Agent, agent_id)
    if agent is None:
        return None

    updates = agent_in.model_dump(exclude_unset=True)
    if updates.get("api_key") == MASKED_SECRET:
        updates.pop("api_key")
    elif "api_key" in updates:
        updates["api_key"] = encrypt_value(updates["api_key"])

    if updates.get("tavily_api_key") == MASKED_SECRET:
        updates.pop("tavily_api_key")
    elif "tavily_api_key" in updates:
        updates["tavily_api_key"] = encrypt_value(updates["tavily_api_key"])

    if updates.get("bot_token") == MASKED_SECRET:
        updates.pop("bot_token")
    elif "bot_token" in updates:
        updates["bot_token"] = encrypt_value(updates["bot_token"])

    for field, value in updates.items():
        setattr(agent, field, value)

    db.commit()
    db.refresh(agent)
    return _read_agent(agent)


def _read_workflow_default(default: WorkflowProviderDefault) -> WorkflowProviderDefaultRead:
    return WorkflowProviderDefaultRead(
        id=default.id,
        workflow_id=default.workflow_id,
        provider=default.provider,
        api_key=MASKED_SECRET if default.api_key else None,
        has_api_key=bool(default.api_key),
        default_model=default.default_model,
        created_at=default.created_at,
        updated_at=default.updated_at,
    )


def get_workflow_defaults(db: Session, workflow_id: uuid.UUID) -> list[WorkflowProviderDefaultRead] | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None

    defaults = db.scalars(
        select(WorkflowProviderDefault)
        .where(WorkflowProviderDefault.workflow_id == workflow_id)
        .order_by(WorkflowProviderDefault.provider.asc())
    ).all()
    return [_read_workflow_default(default) for default in defaults]


def get_workflow_default_for_provider(
    db: Session,
    workflow_id: uuid.UUID,
    provider: str,
) -> WorkflowProviderDefault | None:
    return db.scalar(
        select(WorkflowProviderDefault).where(
            WorkflowProviderDefault.workflow_id == workflow_id,
            WorkflowProviderDefault.provider == provider,
        )
    )


def upsert_workflow_default(
    db: Session,
    workflow_id: uuid.UUID,
    provider: str,
    default_in: WorkflowProviderDefaultUpdate,
) -> WorkflowProviderDefaultRead | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None

    default = get_workflow_default_for_provider(db, workflow_id, provider)
    if default is None:
        default = WorkflowProviderDefault(workflow_id=workflow_id, provider=provider)
        db.add(default)

    updates = default_in.model_dump(exclude_unset=True)
    if updates.get("api_key") == MASKED_SECRET:
        updates.pop("api_key")
    elif "api_key" in updates:
        updates["api_key"] = encrypt_value(updates["api_key"])

    for field, value in updates.items():
        setattr(default, field, value)

    db.commit()
    db.refresh(default)
    return _read_workflow_default(default)


def delete_workflow_default_key(
    db: Session,
    workflow_id: uuid.UUID,
    provider: str,
) -> WorkflowProviderDefaultRead | bool | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None

    default = get_workflow_default_for_provider(db, workflow_id, provider)
    if default is None:
        return False

    default.api_key = None
    db.commit()
    db.refresh(default)
    return _read_workflow_default(default)


def apply_workflow_default_to_agents(
    db: Session,
    workflow_id: uuid.UUID,
    provider: str,
) -> list[AgentRead] | bool | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None

    default = get_workflow_default_for_provider(db, workflow_id, provider)
    if default is None:
        return False

    agent_ids = []
    for node in workflow.graph_definition.get("nodes", []):
        agent_id = node.get("agent_id")
        if agent_id:
            agent_ids.append(uuid.UUID(str(agent_id)))

    if not agent_ids:
        return []

    agents = db.scalars(select(Agent).where(Agent.id.in_(agent_ids))).all()
    for agent in agents:
        agent.provider = provider
        agent.api_key = None
        if default.default_model:
            agent.model = default.default_model

    db.commit()
    for agent in agents:
        db.refresh(agent)

    return [_read_agent(agent) for agent in agents]


def resolve_agent_api_key(db: Session, agent: Agent, workflow_id: uuid.UUID | None = None) -> str:
    if agent.api_key:
        key = decrypt_value(agent.api_key)
        if key:
            return key

    if workflow_id is not None:
        default = get_workflow_default_for_provider(db, workflow_id, agent.provider)
        if default and default.api_key:
            key = decrypt_value(default.api_key)
            if key:
                return key

    raise ValueError(
        f"No API key configured for {agent.provider}. "
        "Add a workflow default key or set an override key on this agent."
    )


def get_or_create_conversation(
    db: Session,
    *,
    workflow_id: uuid.UUID,
    channel: str,
    external_user_id: str,
) -> Conversation | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None

    conversation = db.scalar(
        select(Conversation).where(
            Conversation.workflow_id == workflow_id,
            Conversation.channel == channel,
            Conversation.external_user_id == external_user_id,
        )
    )
    if conversation is not None:
        return conversation

    conversation = Conversation(
        workflow_id=workflow_id,
        channel=channel,
        external_user_id=external_user_id,
    )
    db.add(conversation)
    db.commit()
    db.refresh(conversation)
    return conversation


def get_recent_memory_messages(
    db: Session,
    *,
    conversation_id: uuid.UUID,
    agent_id: uuid.UUID,
    exclude_run_id: uuid.UUID | None = None,
    limit: int = 12,
) -> list[dict[str, str]]:
    query = (
        select(Message)
        .join(WorkflowRun, Message.workflow_run_id == WorkflowRun.id)
        .where(
            WorkflowRun.conversation_id == conversation_id,
            Message.role.in_(["user", "agent"]),
        )
        .where((Message.role == "user") | (Message.agent_id == agent_id))
        .order_by(Message.created_at.desc())
        .limit(limit)
    )
    if exclude_run_id is not None:
        query = query.where(Message.workflow_run_id != exclude_run_id)

    rows = list(reversed(db.scalars(query).all()))
    history: list[dict[str, str]] = []
    for message in rows:
        role = "assistant" if message.role == "agent" else "user"
        history.append({"role": role, "content": message.content})
    return history


def delete_agent(db: Session, agent_id: uuid.UUID) -> bool:
    agent = db.get(Agent, agent_id)
    if agent is None:
        return False

    db.delete(agent)
    db.commit()
    return True


def create_session(db: Session, workflow_id: uuid.UUID, title: str) -> Conversation | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None

    session = Conversation(
        workflow_id=workflow_id,
        channel="session",
        external_user_id=str(uuid.uuid4()),
        title=title[:120],
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


def get_sessions(db: Session, workflow_id: uuid.UUID) -> list[Conversation] | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None

    return list(
        db.scalars(
            select(Conversation)
            .where(Conversation.workflow_id == workflow_id, Conversation.channel == "session")
            .order_by(Conversation.created_at.desc())
        ).all()
    )


def get_session(db: Session, session_id: uuid.UUID) -> Conversation | None:
    return db.scalar(
        select(Conversation).where(Conversation.id == session_id, Conversation.channel == "session")
    )


def get_session_messages(db: Session, session_id: uuid.UUID) -> list[SessionMessageRead] | None:
    from sqlalchemy import func

    session = db.scalar(select(Conversation).where(Conversation.id == session_id))
    if session is None:
        return None

    # All user messages in this session
    user_msgs = db.scalars(
        select(Message)
        .join(WorkflowRun, Message.workflow_run_id == WorkflowRun.id)
        .where(
            WorkflowRun.conversation_id == session_id,
            Message.role == "user",
        )
    ).all()

    # Only the LAST agent message per run (filters out intermediate agents)
    latest_per_run = (
        select(
            func.max(Message.created_at).label("max_ts"),
            Message.workflow_run_id,
        )
        .join(WorkflowRun, Message.workflow_run_id == WorkflowRun.id)
        .where(
            WorkflowRun.conversation_id == session_id,
            Message.role == "agent",
        )
        .group_by(Message.workflow_run_id)
        .subquery()
    )
    agent_msgs = db.scalars(
        select(Message)
        .join(WorkflowRun, Message.workflow_run_id == WorkflowRun.id)
        .join(
            latest_per_run,
            and_(
                Message.workflow_run_id == latest_per_run.c.workflow_run_id,
                Message.created_at == latest_per_run.c.max_ts,
                Message.role == "agent",
            ),
        )
        .where(WorkflowRun.conversation_id == session_id)
    ).all()

    all_msgs = sorted([*user_msgs, *agent_msgs], key=lambda m: m.created_at)
    return [SessionMessageRead.model_validate(m) for m in all_msgs]


def prepare_test_agent_call(
    db: Session,
    agent_id: uuid.UUID,
    test_in: AgentTestRequest,
) -> tuple[Agent, list[dict], str] | None:
    """Build the messages list and resolve the API key for a test call.

    Returns (agent, messages, api_key) or None if the agent does not exist.
    """
    agent = db.get(Agent, agent_id)
    if agent is None:
        return None

    user_content = test_in.message
    if agent.knowledge_base_enabled:
        context = retrieve_context(agent.id, test_in.message)
        if context:
            user_content = f"Use this knowledge base context to answer.\n\n{context}\n\nUser question:\n{test_in.message}"

    if test_in.use_tools and "web_search" in agent.tools:
        search_context = web_search(test_in.message)
        user_content = f"{user_content}\n\nUse this web search context as additional context.\n\n{search_context}"

    messages = [{"role": "system", "content": agent.system_prompt}]
    if agent.memory_enabled and test_in.history:
        for item in test_in.history[-12:]:
            role = "assistant" if item.role in {"assistant", "agent"} else "user"
            if role in {"assistant", "user"} and item.content:
                messages.append({"role": role, "content": item.content})
    messages.append({"role": "user", "content": user_content})

    api_key = resolve_agent_api_key(db, agent, test_in.workflow_id)
    return agent, messages, api_key


def test_agent(db: Session, agent_id: uuid.UUID, test_in: AgentTestRequest) -> AgentTestResponse | None:
    result = prepare_test_agent_call(db, agent_id, test_in)
    if result is None:
        return None

    agent, messages, api_key = result
    response = call_llm(
        provider=agent.provider,
        model=agent.model,
        api_key=api_key,
        messages=messages,
    )
    return AgentTestResponse(
        response=response.content,
        tokens_used=response.total_tokens,
        cost=response.cost,
        model=response.raw_model,
    )


def _read_workflow(workflow: Workflow) -> WorkflowRead:
    return WorkflowRead(
        id=workflow.id,
        name=workflow.name,
        description=workflow.description,
        graph_definition=workflow.graph_definition,
        is_active=workflow.is_active,
        has_telegram_bot_token=bool(workflow.telegram_bot_token),
        created_at=workflow.created_at,
        updated_at=workflow.updated_at,
    )


def create_workflow(db: Session, workflow_in: WorkflowCreate) -> WorkflowRead:
    workflow = Workflow(
        name=workflow_in.name,
        description=workflow_in.description,
        graph_definition=workflow_in.graph_definition,
        is_active=workflow_in.is_active,
    )
    db.add(workflow)
    db.commit()
    db.refresh(workflow)
    return _read_workflow(workflow)


def get_workflow(db: Session, workflow_id: uuid.UUID) -> WorkflowRead | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None
    return _read_workflow(workflow)


def get_all_workflows(db: Session) -> list[WorkflowRead]:
    workflows = db.scalars(select(Workflow).order_by(Workflow.updated_at.desc())).all()
    return [_read_workflow(workflow) for workflow in workflows]


def update_workflow(db: Session, workflow_id: uuid.UUID, workflow_in: WorkflowUpdate) -> WorkflowRead | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None

    updates = workflow_in.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(workflow, field, value)

    db.commit()
    db.refresh(workflow)
    return _read_workflow(workflow)


def delete_workflow(db: Session, workflow_id: uuid.UUID) -> bool:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return False

    db.delete(workflow)
    db.commit()
    return True


def update_workflow_status(db: Session, workflow_id: uuid.UUID, is_active: bool) -> WorkflowRead | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None

    workflow.is_active = is_active
    db.commit()
    db.refresh(workflow)
    return _read_workflow(workflow)


def set_workflow_telegram_token(
    db: Session, workflow_id: uuid.UUID, token_in: WorkflowTelegramTokenUpdate
) -> WorkflowRead | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None
    workflow.telegram_bot_token = encrypt_value(token_in.bot_token)
    db.commit()
    db.refresh(workflow)
    return _read_workflow(workflow)


def clear_workflow_telegram_token(db: Session, workflow_id: uuid.UUID) -> WorkflowRead | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None
    workflow.telegram_bot_token = None
    db.commit()
    db.refresh(workflow)
    return _read_workflow(workflow)


def get_decrypted_telegram_token(db: Session, workflow_id: uuid.UUID) -> str | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None or not workflow.telegram_bot_token:
        return None
    return decrypt_value(workflow.telegram_bot_token) or None


def _read_template(template: Template) -> TemplateRead:
    return TemplateRead.model_validate(template)


def create_template(db: Session, template_in: TemplateCreate) -> TemplateRead:
    template = Template(
        name=template_in.name,
        description=template_in.description,
        graph_definition=template_in.graph_definition,
        is_system=template_in.is_system,
    )
    db.add(template)
    db.commit()
    db.refresh(template)
    return _read_template(template)


def get_template(db: Session, template_id: uuid.UUID) -> TemplateRead | None:
    template = db.get(Template, template_id)
    if template is None:
        return None
    return _read_template(template)


def get_all_templates(db: Session) -> TemplateCollection:
    templates = db.scalars(select(Template).order_by(Template.is_system.desc(), Template.created_at.desc())).all()
    builtin = [_read_template(template) for template in templates if template.is_system]
    user = [_read_template(template) for template in templates if not template.is_system]
    return TemplateCollection(builtin=builtin, user=user)


def delete_template(db: Session, template_id: uuid.UUID) -> bool | None:
    template = db.get(Template, template_id)
    if template is None:
        return False
    if template.is_system:
        return None

    db.delete(template)
    db.commit()
    return True


def save_workflow_as_template(
    db: Session,
    workflow_id: uuid.UUID,
    template_in: SaveWorkflowTemplate,
) -> TemplateRead | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None

    template = Template(
        name=template_in.name,
        description=template_in.description,
        graph_definition=workflow.graph_definition,
        is_system=False,
    )
    db.add(template)
    db.commit()
    db.refresh(template)
    return _read_template(template)


def create_document(
    db: Session,
    *,
    agent_id: uuid.UUID,
    filename: str,
    file_path: str,
    status: str = "indexing",
) -> DocumentRead | None:
    agent = db.get(Agent, agent_id)
    if agent is None:
        return None

    document = Document(agent_id=agent_id, filename=filename, file_path=file_path, status=status)
    db.add(document)
    db.commit()
    db.refresh(document)
    return DocumentRead.model_validate(document)


def get_documents_by_agent(db: Session, agent_id: uuid.UUID) -> list[DocumentRead] | None:
    agent = db.get(Agent, agent_id)
    if agent is None:
        return None

    documents = db.scalars(select(Document).where(Document.agent_id == agent_id).order_by(Document.uploaded_at.desc())).all()
    return [DocumentRead.model_validate(document) for document in documents]


def get_document(db: Session, agent_id: uuid.UUID, document_id: uuid.UUID) -> Document | None:
    document = db.get(Document, document_id)
    if document is None or document.agent_id != agent_id:
        return None
    return document


def update_document_status(db: Session, document_id: uuid.UUID, status: str) -> DocumentRead | None:
    document = db.get(Document, document_id)
    if document is None:
        return None

    document.status = status
    db.commit()
    db.refresh(document)
    return DocumentRead.model_validate(document)


def delete_document_record(db: Session, agent_id: uuid.UUID, document_id: uuid.UUID) -> DocumentRead | None:
    document = get_document(db, agent_id, document_id)
    if document is None:
        return None

    document_read = DocumentRead.model_validate(document)
    db.delete(document)
    db.commit()
    return document_read


def create_run(
    db: Session,
    workflow_id: uuid.UUID,
    triggered_by: str,
    run_id: uuid.UUID | None = None,
    conversation_id: uuid.UUID | None = None,
) -> WorkflowRunRead | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None

    run = WorkflowRun(
        id=run_id if run_id is not None else uuid.uuid4(),
        workflow_id=workflow_id,
        conversation_id=conversation_id,
        status="running",
        triggered_by=triggered_by,
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return WorkflowRunRead.model_validate(run)


def update_run_status(db: Session, run_id: uuid.UUID, status: str) -> WorkflowRunRead | None:
    run = db.get(WorkflowRun, run_id)
    if run is None:
        return None

    run.status = status
    if status in {"completed", "failed"}:
        from datetime import datetime, timezone

        run.ended_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(run)
    return WorkflowRunRead.model_validate(run)


def create_message(
    db: Session,
    *,
    workflow_run_id: uuid.UUID,
    agent_id: uuid.UUID | None,
    role: str,
    content: str,
    tokens_used: int = 0,
    cost: float = 0.0,
) -> MessageRead:
    message = Message(
        workflow_run_id=workflow_run_id,
        agent_id=agent_id,
        role=role,
        content=content,
        tokens_used=tokens_used,
        cost=cost,
    )
    db.add(message)
    db.commit()
    db.refresh(message)
    return MessageRead.model_validate(message)


def get_run(db: Session, workflow_id: uuid.UUID, run_id: uuid.UUID) -> WorkflowRunDetail | None:
    run = db.get(WorkflowRun, run_id)
    if run is None or run.workflow_id != workflow_id:
        return None

    messages = get_messages_by_run(db, workflow_id, run_id)
    return WorkflowRunDetail(
        **WorkflowRunRead.model_validate(run).model_dump(),
        messages=messages or [],
    )


def get_runs_by_workflow(db: Session, workflow_id: uuid.UUID) -> list[WorkflowRunRead] | None:
    workflow = db.get(Workflow, workflow_id)
    if workflow is None:
        return None

    runs = db.scalars(select(WorkflowRun).where(WorkflowRun.workflow_id == workflow_id).order_by(WorkflowRun.started_at.desc())).all()
    return [WorkflowRunRead.model_validate(run) for run in runs]


def get_messages_by_run(db: Session, workflow_id: uuid.UUID, run_id: uuid.UUID) -> list[MessageRead] | None:
    run = db.get(WorkflowRun, run_id)
    if run is None or run.workflow_id != workflow_id:
        return None

    messages = db.scalars(select(Message).where(Message.workflow_run_id == run_id).order_by(Message.created_at.asc())).all()
    return [MessageRead.model_validate(message) for message in messages]
