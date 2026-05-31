"""
Startup seeder.

Seeds built-in template agents and templates into the database.
Fully idempotent — checks for existence by stable UUID before inserting.

Template agents use hardcoded UUIDs (defined in templates/builtin.py) so the
graph_definition always references real DB rows. Users add their own API keys
via the agent config panel before running the workflows.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from models import Agent, Template
from templates.builtin import BUILTIN_TEMPLATES, TEMPLATE_AGENT_DEFS


def seed_builtin_templates(db: Session) -> int:
    seeded = 0

    # ── 1. Seed template agents (idempotent by stable UUID) ──────────────────
    for agent_def in TEMPLATE_AGENT_DEFS:
        existing = db.get(Agent, agent_def["id"])
        if existing is None:
            agent = Agent(**agent_def)
            db.add(agent)
            seeded += 1

    # ── 2. Seed built-in templates (once, if none exist) ─────────────────────
    existing_system_template = db.scalar(
        select(Template.id).where(Template.is_system.is_(True)).limit(1)
    )
    if existing_system_template is None:
        for template_def in BUILTIN_TEMPLATES:
            db.add(Template(**template_def))
        seeded += len(BUILTIN_TEMPLATES)

    if seeded:
        db.commit()

    return seeded
