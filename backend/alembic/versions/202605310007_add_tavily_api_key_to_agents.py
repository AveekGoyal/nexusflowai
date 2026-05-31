"""add tavily_api_key to agents

Revision ID: 202605310007
Revises: 202605310006
Create Date: 2026-05-31
"""
from alembic import op
import sqlalchemy as sa

revision = "202605310007"
down_revision = "202605310006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("agents", sa.Column("tavily_api_key", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("agents", "tavily_api_key")
