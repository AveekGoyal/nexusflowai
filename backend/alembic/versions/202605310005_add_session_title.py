"""add title to conversations for session support

Revision ID: 202605310005
Revises: 202605270004
Create Date: 2026-05-31 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "202605310005"
down_revision: Union[str, None] = "202605270004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("conversations", sa.Column("title", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("conversations", "title")
