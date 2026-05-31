"""Telegram long-polling service.

Lifecycle
─────────
main.py creates an asyncio Task that calls ``start_polling(token)``.
The task stays alive for the process lifetime; messages are dispatched to
``handle_text`` and ``handle_document``.

Routing
───────
When a message arrives the service:
  1. Decrypts every Telegram-channel agent's stored bot_token and finds the
     one that matches the running bot (supports multiple bots in future).
  2. Walks active workflows to find one whose entry_node uses that agent.
  3. Calls orchestrator.run_workflow() and replies with the result.
"""

from __future__ import annotations

import logging
import re
import tempfile
from pathlib import Path
from typing import Optional

import markdown as md_lib
from sqlalchemy import select
from telegram import Update
from telegram.constants import ParseMode
from telegram.ext import (
    Application,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)

import orchestrator
from core.database import SessionLocal
from core.encryption import decrypt_value
from models import Workflow

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# DB helpers
# ---------------------------------------------------------------------------


def _find_workflow_id(bot_token: str) -> Optional[str]:
    """Return the UUID of an active workflow whose telegram_bot_token matches, or None."""
    from core.encryption import decrypt_value

    with SessionLocal() as db:
        active_workflows = db.scalars(
            select(Workflow).where(Workflow.is_active.is_(True))
        ).all()

        for workflow in active_workflows:
            if not workflow.telegram_bot_token:
                continue
            try:
                if decrypt_value(workflow.telegram_bot_token) == bot_token:
                    return str(workflow.id)
            except Exception:
                continue

        return None


# ---------------------------------------------------------------------------
# Handlers
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# Markdown → Telegram HTML
# ---------------------------------------------------------------------------

def _md_to_html(text: str) -> str:
    """Convert standard markdown to Telegram-safe HTML."""
    # Convert via the markdown library (produces full HTML)
    html = md_lib.markdown(text, extensions=["fenced_code", "tables"])

    # Telegram only supports a small subset of HTML tags.
    # Strip everything else down to the supported set:
    # <b>, <i>, <u>, <s>, <code>, <pre>, <a href>
    # Everything else (p, h1-h6, ul, li, blockquote, etc.) → flatten to text.

    # h1-h6 → bold
    html = re.sub(r"<h[1-6][^>]*>(.*?)</h[1-6]>", r"<b>\1</b>\n", html, flags=re.DOTALL)
    # <strong> → <b>
    html = re.sub(r"<strong>(.*?)</strong>", r"<b>\1</b>", html, flags=re.DOTALL)
    # <em> → <i>
    html = re.sub(r"<em>(.*?)</em>", r"<i>\1</i>", html, flags=re.DOTALL)
    # <del> / <s> → <s>
    html = re.sub(r"<del>(.*?)</del>", r"<s>\1</s>", html, flags=re.DOTALL)
    # <code> inside <pre> → keep as <pre><code>
    html = re.sub(r"<pre><code[^>]*>(.*?)</code></pre>", r"<pre>\1</pre>", html, flags=re.DOTALL)
    # standalone <code> → keep
    # <p> → content + newline
    html = re.sub(r"<p>(.*?)</p>", r"\1\n", html, flags=re.DOTALL)
    # <li> → bullet
    html = re.sub(r"<li>(.*?)</li>", r"• \1\n", html, flags=re.DOTALL)
    # <ul>, <ol>, <blockquote>, <table>, <thead>, <tbody>, <tr>, <th>, <td> → strip tags
    for tag in ("ul", "ol", "blockquote", "table", "thead", "tbody", "tr", "th", "td"):
        html = re.sub(rf"</?{tag}[^>]*>", "", html)
    # Strip any remaining unknown tags (keep content)
    html = re.sub(r"<(?!/?(?:b|i|u|s|code|pre|a)\b)[^>]+>", "", html)
    # Collapse excess blank lines
    html = re.sub(r"\n{3,}", "\n\n", html).strip()
    return html


async def _edit_or_send(
    update: Update,
    context: ContextTypes.DEFAULT_TYPE,
    thinking_msg,
    reply: str,
) -> None:
    """Edit the 'Running…' message with the reply, sending overflow as new messages."""
    LIMIT = 4096
    chunks = _split_message(reply, limit=LIMIT)
    html_chunks = [_md_to_html(c) for c in chunks]

    # Edit the spinner with the first chunk
    try:
        await thinking_msg.edit_text(html_chunks[0], parse_mode=ParseMode.HTML)
    except Exception:
        # Fallback: send as plain text if HTML parse fails
        try:
            await thinking_msg.edit_text(chunks[0])
        except Exception:
            await update.message.reply_text(chunks[0])  # type: ignore[union-attr]

    # Send any overflow chunks as new messages
    for chunk_html, chunk_plain in zip(html_chunks[1:], chunks[1:]):
        try:
            await update.message.reply_text(chunk_html, parse_mode=ParseMode.HTML)  # type: ignore[union-attr]
        except Exception:
            await update.message.reply_text(chunk_plain)  # type: ignore[union-attr]


async def cmd_start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    await update.message.reply_text(  # type: ignore[union-attr]
        "👋 Hello! I'm your NexusFlow AI agent.\n\n"
        "Send me a message or upload a PDF and I'll route it through the active workflow."
    )


async def handle_text(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message or not update.message.text:
        return

    chat_id = str(update.effective_chat.id)  # type: ignore[union-attr]
    text = update.message.text
    bot_token: str = context.bot.token  # type: ignore[assignment]

    workflow_id = _find_workflow_id(bot_token)
    if workflow_id is None:
        await update.message.reply_text(
            "⚠️ No active workflow is configured for this bot.\n"
            "Open the NexusFlow UI → Defaults → Telegram, save the bot token, and activate the workflow."
        )
        return

    thinking_msg = await update.message.reply_text("⏳ Running…")

    try:
        import uuid
        with SessionLocal() as db:
            result = orchestrator.run_workflow(
                db=db,
                workflow_id=uuid.UUID(workflow_id),
                message=text,
                file_path=None,
                chat_id=chat_id,
                triggered_by="telegram",
            )
        reply = result.output or "✅ Done (no output returned)."
    except Exception as exc:
        logger.exception("Workflow execution failed")
        reply = f"❌ Workflow failed: {exc}"

    await _edit_or_send(update, context, thinking_msg, reply)


async def handle_document(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message or not update.message.document:
        return

    doc = update.message.document
    if not doc.mime_type or "pdf" not in doc.mime_type.lower():
        await update.message.reply_text("⚠️ Only PDF files are supported right now.")
        return

    chat_id = str(update.effective_chat.id)  # type: ignore[union-attr]
    caption = update.message.caption or "Analyze this document."
    bot_token: str = context.bot.token  # type: ignore[assignment]

    workflow_id = _find_workflow_id(bot_token)
    if workflow_id is None:
        await update.message.reply_text(
            "⚠️ No active workflow is configured for this bot."
        )
        return

    thinking_msg = await update.message.reply_text("⏳ Downloading PDF…")

    # Download to a temp file that persists long enough for the orchestrator.
    tmp_dir = Path(tempfile.mkdtemp(prefix="nexusflow_"))
    file_path = tmp_dir / (doc.file_name or "upload.pdf")
    tg_file = await context.bot.get_file(doc.file_id)
    await tg_file.download_to_drive(str(file_path))

    await thinking_msg.edit_text("⏳ Running workflow…")

    try:
        import uuid
        with SessionLocal() as db:
            result = orchestrator.run_workflow(
                db=db,
                workflow_id=uuid.UUID(workflow_id),
                message=caption,
                file_path=str(file_path),
                chat_id=chat_id,
                triggered_by="telegram",
            )
        reply = result.output or "✅ Done (no output returned)."
    except Exception as exc:
        logger.exception("Workflow execution failed")
        reply = f"❌ Workflow failed: {exc}"
    finally:
        # Best-effort cleanup.
        try:
            file_path.unlink(missing_ok=True)
            tmp_dir.rmdir()
        except Exception:
            pass

    await _edit_or_send(update, context, thinking_msg, reply)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _split_message(text: str, limit: int = 4000) -> list[str]:
    """Split a long string into ≤ limit-char chunks on newline boundaries."""
    if len(text) <= limit:
        return [text]
    chunks: list[str] = []
    while text:
        if len(text) <= limit:
            chunks.append(text)
            break
        split_at = text.rfind("\n", 0, limit)
        if split_at == -1:
            split_at = limit
        chunks.append(text[:split_at])
        text = text[split_at:].lstrip("\n")
    return chunks


# ---------------------------------------------------------------------------
# Entry point called from main.py
# ---------------------------------------------------------------------------


def build_application(token: str) -> Application:
    app = Application.builder().token(token).build()
    app.add_handler(CommandHandler("start", cmd_start))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, handle_text))
    app.add_handler(MessageHandler(filters.Document.PDF, handle_document))
    return app


async def start_polling(token: str) -> None:
    """Start long-polling.  This coroutine runs for the lifetime of the process."""
    application = build_application(token)
    await application.initialize()
    await application.start()
    await application.updater.start_polling(drop_pending_updates=True)  # type: ignore[union-attr]
    logger.info("Telegram bot @nexusflowai_bot started (long polling)")
    # Block here — keep the task alive until it is cancelled on shutdown.
    import asyncio
    try:
        await asyncio.get_event_loop().create_future()
    except asyncio.CancelledError:
        logger.info("Telegram polling task cancelled — shutting down bot")
        await application.updater.stop()  # type: ignore[union-attr]
        await application.stop()
        await application.shutdown()
