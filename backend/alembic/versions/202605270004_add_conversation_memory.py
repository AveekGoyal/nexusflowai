"""add conversation memory

Revision ID: 202605270004
Revises: 202605270003
Create Date: 2026-05-30 00:04:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "202605270004"
down_revision: Union[str, None] = "202605270003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "conversations",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workflow_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("channel", sa.Text(), nullable=False),
        sa.Column("external_user_id", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["workflow_id"], ["workflows.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("workflow_id", "channel", "external_user_id", name="uq_conversations_workflow_channel_user"),
    )
    op.create_index(op.f("ix_conversations_workflow_id"), "conversations", ["workflow_id"], unique=False)

    op.add_column("workflow_runs", sa.Column("conversation_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_index(op.f("ix_workflow_runs_conversation_id"), "workflow_runs", ["conversation_id"], unique=False)
    op.create_foreign_key(
        "fk_workflow_runs_conversation_id_conversations",
        "workflow_runs",
        "conversations",
        ["conversation_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_workflow_runs_conversation_id_conversations", "workflow_runs", type_="foreignkey")
    op.drop_index(op.f("ix_workflow_runs_conversation_id"), table_name="workflow_runs")
    op.drop_column("workflow_runs", "conversation_id")
    op.drop_index(op.f("ix_conversations_workflow_id"), table_name="conversations")
    op.drop_table("conversations")
