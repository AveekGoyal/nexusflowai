from __future__ import annotations

from typing import Any, Callable, Dict

from tavily import TavilyClient

from core.config import get_settings
from services.pdf_parser import extract_text_from_pdf


ToolFn = Callable[..., str]


def web_search(query: str, max_results: int = 5, api_key: str | None = None) -> str:
    settings = get_settings()
    key = api_key or settings.tavily_api_key
    if not key:
        raise ValueError("Tavily API key is not configured. Add it in the agent config or set TAVILY_API_KEY in .env")

    client = TavilyClient(api_key=key)
    result = client.search(query=query, max_results=max_results)
    results = result.get("results", [])
    if not results:
        return "No search results found."

    lines = []
    for item in results:
        title = item.get("title") or "Untitled"
        url = item.get("url") or ""
        content = item.get("content") or ""
        lines.append(f"{title}\n{url}\n{content}".strip())
    return "\n\n".join(lines)


def pdf_parser(file_path: str) -> str:
    return extract_text_from_pdf(file_path)


TOOL_REGISTRY: Dict[str, ToolFn] = {
    "web_search": web_search,
    "pdf_parser": pdf_parser,
}


def get_tools(tool_names: list[str]) -> Dict[str, ToolFn]:
    return {name: TOOL_REGISTRY[name] for name in tool_names if name in TOOL_REGISTRY}


def run_tool(tool_name: str, **kwargs: Any) -> str:
    tool = TOOL_REGISTRY.get(tool_name)
    if tool is None:
        raise ValueError(f"Unknown tool: {tool_name}")
    return tool(**kwargs)
