from __future__ import annotations

import asyncio
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from core import event_bus
from core.config import get_settings
from core.database import SessionLocal
from routes import router
from seed import seed_builtin_templates

logger = logging.getLogger(__name__)

app = FastAPI(
    title="AgentFlow API",
    description="Local-first AI agent orchestration backend.",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)

_telegram_task: asyncio.Task | None = None


@app.on_event("startup")
async def startup_tasks() -> None:
    global _telegram_task

    # Give the event bus a reference to the running loop so the sync
    # orchestrator can push events from threadpool threads.
    event_bus.initialise(asyncio.get_event_loop())

    # Seed built-in templates if the table is empty.
    with SessionLocal() as db:
        seed_builtin_templates(db)

    # Start Telegram long-polling as a background task (non-blocking).
    token = get_settings().telegram_bot_token
    if token:
        from services.telegram_service import start_polling
        _telegram_task = asyncio.create_task(start_polling(token))
        logger.info("Telegram bot task started")
    else:
        logger.warning("TELEGRAM_BOT_TOKEN is not set — bot not started")


@app.on_event("shutdown")
async def shutdown_tasks() -> None:
    global _telegram_task
    if _telegram_task and not _telegram_task.done():
        _telegram_task.cancel()
        try:
            await _telegram_task
        except asyncio.CancelledError:
            pass
        logger.info("Telegram bot task stopped")
