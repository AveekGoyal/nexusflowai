"""In-memory SSE event bus.

One asyncio.Queue is created per workflow run.  The orchestrator (running in a
threadpool) pushes events via ``emit()``; the SSE endpoint (async) reads them.

Thread-safety: emit() uses loop.call_soon_threadsafe so it is safe to call
from sync code running inside FastAPI's threadpool executor.
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Any, Dict, Optional

# Sentinel that signals end-of-stream to consumers.
SENTINEL: object = object()

# run_id (str) → asyncio.Queue
_channels: Dict[str, asyncio.Queue] = {}

# The running event loop — set once at startup by initialise().
_loop: Optional[asyncio.AbstractEventLoop] = None


def initialise(loop: asyncio.AbstractEventLoop) -> None:
    """Call once at startup with the running event loop."""
    global _loop
    _loop = loop


def create_channel(run_id: uuid.UUID) -> asyncio.Queue:
    """Create and register a new event queue for a run."""
    q: asyncio.Queue = asyncio.Queue()
    _channels[str(run_id)] = q
    return q


def get_channel(run_id: uuid.UUID) -> Optional[asyncio.Queue]:
    return _channels.get(str(run_id))


def close_channel(run_id: uuid.UUID) -> None:
    """Push SENTINEL to the queue and remove it — signals end-of-stream."""
    q = _channels.pop(str(run_id), None)
    if q is not None:
        _put_threadsafe(q, SENTINEL)


def emit(run_id: uuid.UUID, event: Dict[str, Any]) -> None:
    """Thread-safe emit — safe to call from sync orchestrator in a threadpool."""
    q = _channels.get(str(run_id))
    if q is not None:
        _put_threadsafe(q, event)


def _put_threadsafe(q: asyncio.Queue, item: Any) -> None:
    if _loop is not None and _loop.is_running():
        _loop.call_soon_threadsafe(q.put_nowait, item)
