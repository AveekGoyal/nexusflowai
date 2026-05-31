from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, List, Optional

import litellm


Message = Dict[str, str]


@dataclass(frozen=True)
class LLMResponse:
    content: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    cost: float
    raw_model: str


PROVIDER_PREFIXES = {
    "openai": "openai",
    "anthropic": "anthropic",
    "gemini": "gemini",
    "google": "gemini",
    "groq": "groq",
    "zai": "zai",
    "z.ai": "zai",
    "z_ai": "zai",
    "zhipu": "zai",
}


def litellm_model_name(provider: str, model: str) -> str:
    normalized_provider = provider.strip().lower()
    normalized_model = model.strip()
    prefix = PROVIDER_PREFIXES.get(normalized_provider)

    if not prefix:
        raise ValueError(f"Unsupported provider: {provider}")

    if normalized_model.startswith(f"{prefix}/"):
        return normalized_model

    return f"{prefix}/{normalized_model}"


def _usage_value(usage: Any, key: str) -> int:
    if usage is None:
        return 0
    if isinstance(usage, dict):
        return int(usage.get(key) or 0)
    return int(getattr(usage, key, 0) or 0)


def _response_content(response: Any) -> str:
    choice = response.choices[0]
    message = choice.get("message") if isinstance(choice, dict) else choice.message
    if isinstance(message, dict):
        return message.get("content") or ""
    return getattr(message, "content", "") or ""


def _response_cost(response: Any) -> float:
    try:
        return float(litellm.completion_cost(completion_response=response) or 0.0)
    except Exception:
        return 0.0


def stream_llm(
    *,
    provider: str,
    model: str,
    api_key: str,
    messages: List[Message],
    temperature: float = 0.2,
    max_tokens: Optional[int] = None,
):
    """Synchronous generator that yields text chunks from a streaming LLM call."""
    litellm_model = litellm_model_name(provider, model)
    kwargs: Dict[str, Any] = {
        "model": litellm_model,
        "messages": messages,
        "api_key": api_key,
        "temperature": temperature,
        "stream": True,
    }
    if max_tokens is not None:
        kwargs["max_tokens"] = max_tokens

    for chunk in litellm.completion(**kwargs):
        delta = chunk.choices[0].delta
        content = getattr(delta, "content", None)
        if content:
            yield content


def call_llm(
    *,
    provider: str,
    model: str,
    api_key: str,
    messages: List[Message],
    temperature: float = 0.2,
    max_tokens: Optional[int] = None,
) -> LLMResponse:
    litellm_model = litellm_model_name(provider, model)
    kwargs: Dict[str, Any] = {
        "model": litellm_model,
        "messages": messages,
        "api_key": api_key,
        "temperature": temperature,
    }
    if max_tokens is not None:
        kwargs["max_tokens"] = max_tokens

    response = litellm.completion(**kwargs)
    usage = getattr(response, "usage", None)
    prompt_tokens = _usage_value(usage, "prompt_tokens")
    completion_tokens = _usage_value(usage, "completion_tokens")
    total_tokens = _usage_value(usage, "total_tokens") or prompt_tokens + completion_tokens

    return LLMResponse(
        content=_response_content(response),
        prompt_tokens=prompt_tokens,
        completion_tokens=completion_tokens,
        total_tokens=total_tokens,
        cost=_response_cost(response),
        raw_model=litellm_model,
    )
