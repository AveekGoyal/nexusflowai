"""add workflow provider defaults

Revision ID: 202605270003
Revises: 202605270002
Create Date: 2026-05-30 00:03:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "202605270003"
down_revision: Union[str, None] = "202605270002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column("agents", "api_key", existing_type=sa.Text(), nullable=True)

    op.create_table(
        "workflow_provider_defaults",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workflow_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("provider", sa.Text(), nullable=False),
        sa.Column("api_key", sa.Text(), nullable=True),
        sa.Column("default_model", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["workflow_id"], ["workflows.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("workflow_id", "provider", name="uq_workflow_provider_defaults_workflow_provider"),
    )
    op.create_index(
        op.f("ix_workflow_provider_defaults_workflow_id"),
        "workflow_provider_defaults",
        ["workflow_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_workflow_provider_defaults_workflow_id"), table_name="workflow_provider_defaults")
    op.drop_table("workflow_provider_defaults")
    op.execute("UPDATE agents SET api_key = '' WHERE api_key IS NULL")
    op.alter_column("agents", "api_key", existing_type=sa.Text(), nullable=False)
