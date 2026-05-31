"""add telegram_bot_token to workflows

Revision ID: 202605310006
Revises: 202605310005
Create Date: 2026-05-31 00:01:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "202605310006"
down_revision: Union[str, None] = "202605310005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("workflows", sa.Column("telegram_bot_token", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("workflows", "telegram_bot_token")
