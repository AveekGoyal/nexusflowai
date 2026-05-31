from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from core.database import Base


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class Agent(Base, TimestampMixin):
    __tablename__ = "agents"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False)
    system_prompt: Mapped[str] = mapped_column(Text, nullable=False)
    provider: Mapped[str] = mapped_column(Text, nullable=False)
    model: Mapped[str] = mapped_column(Text, nullable=False)
    api_key: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    tavily_api_key: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    tools: Mapped[List[str]] = mapped_column(JSONB, nullable=False, default=list)
    channel: Mapped[str] = mapped_column(Text, nullable=False, default="none")
    bot_token: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    memory_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    guardrails: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    knowledge_base_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    documents: Mapped[List["Document"]] = relationship(back_populates="agent", cascade="all, delete-orphan")
    messages: Mapped[List["Message"]] = relationship(back_populates="agent")


class Document(Base):
    __tablename__ = "documents"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    agent_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("agents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    filename: Mapped[str] = mapped_column(Text, nullable=False)
    file_path: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, default="indexing")
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    agent: Mapped[Agent] = relationship(back_populates="documents")


class Workflow(Base, TimestampMixin):
    __tablename__ = "workflows"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    graph_definition: Mapped[Dict[str, Any]] = mapped_column(JSONB, nullable=False, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    telegram_bot_token: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    runs: Mapped[List["WorkflowRun"]] = relationship(back_populates="workflow", cascade="all, delete-orphan")
    conversations: Mapped[List["Conversation"]] = relationship(back_populates="workflow", cascade="all, delete-orphan")
    provider_defaults: Mapped[List["WorkflowProviderDefault"]] = relationship(
        back_populates="workflow",
        cascade="all, delete-orphan",
    )


class WorkflowProviderDefault(Base, TimestampMixin):
    __tablename__ = "workflow_provider_defaults"
    __table_args__ = (
        UniqueConstraint("workflow_id", "provider", name="uq_workflow_provider_defaults_workflow_provider"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workflow_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workflows.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    provider: Mapped[str] = mapped_column(Text, nullable=False)
    api_key: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    default_model: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    workflow: Mapped[Workflow] = relationship(back_populates="provider_defaults")


class Conversation(Base, TimestampMixin):
    __tablename__ = "conversations"
    __table_args__ = (
        UniqueConstraint("workflow_id", "channel", "external_user_id", name="uq_conversations_workflow_channel_user"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workflow_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workflows.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    channel: Mapped[str] = mapped_column(Text, nullable=False)
    external_user_id: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    workflow: Mapped[Workflow] = relationship(back_populates="conversations")
    runs: Mapped[List["WorkflowRun"]] = relationship(back_populates="conversation")


class WorkflowRun(Base):
    __tablename__ = "workflow_runs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workflow_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workflows.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    conversation_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("conversations.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    status: Mapped[str] = mapped_column(Text, nullable=False, default="running")
    triggered_by: Mapped[str] = mapped_column(Text, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    ended_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    workflow: Mapped[Workflow] = relationship(back_populates="runs")
    conversation: Mapped[Optional[Conversation]] = relationship(back_populates="runs")
    messages: Mapped[List["Message"]] = relationship(back_populates="workflow_run", cascade="all, delete-orphan")


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workflow_run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workflow_runs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    agent_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    role: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    tokens_used: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    workflow_run: Mapped[WorkflowRun] = relationship(back_populates="messages")
    agent: Mapped[Optional[Agent]] = relationship(back_populates="messages")


class WorkflowRunRead(BaseModel):
    id: uuid.UUID
    workflow_id: uuid.UUID
    conversation_id: Optional[uuid.UUID] = None
    status: str
    triggered_by: str
    started_at: datetime
    ended_at: Optional[datetime]

    model_config = ConfigDict(from_attributes=True)


class MessageRead(BaseModel):
    id: uuid.UUID
    workflow_run_id: uuid.UUID
    agent_id: Optional[uuid.UUID]
    role: str
    content: str
    tokens_used: int
    cost: float
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class WorkflowRunDetail(WorkflowRunRead):
    messages: List[MessageRead] = Field(default_factory=list)


class WorkflowRunRequest(BaseModel):
    message: str
    file_path: Optional[str] = None
    conversation_key: Optional[str] = None


class WorkflowRunResponse(BaseModel):
    run_id: uuid.UUID
    status: str
    output: str
    tokens_used: int
    cost: float


class Template(Base):
    __tablename__ = "templates"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    graph_definition: Mapped[Dict[str, Any]] = mapped_column(JSONB, nullable=False, default=dict)
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    tags: Mapped[Optional[List[str]]] = mapped_column(JSONB, nullable=True, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class AgentBase(BaseModel):
    name: str
    role: str
    system_prompt: str
    provider: str
    model: str
    tools: List[str] = Field(default_factory=list)
    channel: str = "none"
    memory_enabled: bool = False
    guardrails: Optional[str] = None
    knowledge_base_enabled: bool = False


class AgentCreate(AgentBase):
    api_key: Optional[str] = None
    tavily_api_key: Optional[str] = None
    bot_token: Optional[str] = None


class AgentUpdate(BaseModel):
    name: Optional[str] = None
    role: Optional[str] = None
    system_prompt: Optional[str] = None
    provider: Optional[str] = None
    model: Optional[str] = None
    api_key: Optional[str] = None
    tavily_api_key: Optional[str] = None
    tools: Optional[List[str]] = None
    channel: Optional[str] = None
    bot_token: Optional[str] = None
    memory_enabled: Optional[bool] = None
    guardrails: Optional[str] = None
    knowledge_base_enabled: Optional[bool] = None


class AgentRead(AgentBase):
    id: uuid.UUID
    api_key: str = "********"
    tavily_api_key: str = "********"
    has_tavily_api_key: bool = False
    bot_token: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AgentTestRequest(BaseModel):
    message: str
    use_tools: bool = True
    workflow_id: Optional[uuid.UUID] = None
    history: List["AgentTestMessage"] = Field(default_factory=list)


class AgentTestMessage(BaseModel):
    role: str
    content: str


class AgentTestResponse(BaseModel):
    response: str
    tokens_used: int
    cost: float
    model: str


class DocumentRead(BaseModel):
    id: uuid.UUID
    agent_id: uuid.UUID
    filename: str
    file_path: str
    status: str
    uploaded_at: datetime

    model_config = ConfigDict(from_attributes=True)


class WorkflowBase(BaseModel):
    name: str
    description: Optional[str] = None
    graph_definition: Dict[str, Any] = Field(default_factory=dict)
    is_active: bool = False


class WorkflowCreate(WorkflowBase):
    pass


class WorkflowUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    graph_definition: Optional[Dict[str, Any]] = None
    is_active: Optional[bool] = None


class WorkflowStatusUpdate(BaseModel):
    is_active: bool


class WorkflowRead(WorkflowBase):
    id: uuid.UUID
    has_telegram_bot_token: bool = False
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class WorkflowTelegramTokenUpdate(BaseModel):
    bot_token: str


class WorkflowProviderDefaultUpdate(BaseModel):
    api_key: Optional[str] = None
    default_model: Optional[str] = None


class WorkflowProviderDefaultRead(BaseModel):
    id: uuid.UUID
    workflow_id: uuid.UUID
    provider: str
    api_key: Optional[str] = None
    has_api_key: bool = False
    default_model: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TemplateCreate(BaseModel):
    name: str
    description: Optional[str] = None
    graph_definition: Dict[str, Any] = Field(default_factory=dict)
    is_system: bool = False


class TemplateUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    graph_definition: Optional[Dict[str, Any]] = None


class TemplateRead(BaseModel):
    id: uuid.UUID
    name: str
    description: Optional[str]
    graph_definition: Dict[str, Any]
    is_system: bool
    tags: List[str] = Field(default_factory=list)
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

    @field_validator("tags", mode="before")
    @classmethod
    def _coerce_tags(cls, v: Any) -> List[str]:
        """Converts None (nullable DB column) to an empty list."""
        return v if v is not None else []


class TemplateCollection(BaseModel):
    builtin: List[TemplateRead]
    user: List[TemplateRead]


class SaveWorkflowTemplate(BaseModel):
    name: str
    description: Optional[str] = None


# ─── Session schemas ───────────────────────────────────────────────────────────

class SessionRead(BaseModel):
    id: uuid.UUID
    workflow_id: uuid.UUID
    title: Optional[str]
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SessionMessageRead(BaseModel):
    id: uuid.UUID
    role: str
    content: str
    agent_id: Optional[uuid.UUID]
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SessionRunRequest(BaseModel):
    message: str
    file_path: Optional[str] = None
