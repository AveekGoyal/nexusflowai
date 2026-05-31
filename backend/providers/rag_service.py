from __future__ import annotations

import uuid
from urllib.parse import urlparse

import chromadb

from core.config import get_settings
from services.pdf_parser import extract_text_from_pdf


COLLECTION_PREFIX = "agent_kb"


def collection_name(agent_id: uuid.UUID | str) -> str:
    safe_id = str(agent_id).replace("-", "_")
    return f"{COLLECTION_PREFIX}_{safe_id}"


def get_chroma_client():
    url = get_settings().chromadb_url
    parsed = urlparse(url)
    if parsed.scheme in {"http", "https"} and parsed.hostname:
        return chromadb.HttpClient(
            host=parsed.hostname,
            port=parsed.port or (443 if parsed.scheme == "https" else 80),
            ssl=parsed.scheme == "https",
        )
    return chromadb.PersistentClient(path=url)


def get_agent_collection(agent_id: uuid.UUID | str):
    client = get_chroma_client()
    return client.get_or_create_collection(name=collection_name(agent_id))


def chunk_text(text: str, chunk_size: int = 1200, overlap: int = 200) -> list[str]:
    normalized = " ".join(text.split())
    if not normalized:
        return []
    if chunk_size <= 0:
        raise ValueError("chunk_size must be positive")
    if overlap < 0 or overlap >= chunk_size:
        raise ValueError("overlap must be >= 0 and smaller than chunk_size")

    chunks = []
    start = 0
    while start < len(normalized):
        end = min(start + chunk_size, len(normalized))
        chunks.append(normalized[start:end])
        if end == len(normalized):
            break
        start = end - overlap
    return chunks


def embed_and_store(chunks: list[str], agent_id: uuid.UUID | str, document_id: uuid.UUID | str) -> int:
    if not chunks:
        return 0

    collection = get_agent_collection(agent_id)
    ids = [f"{document_id}:{index}" for index in range(len(chunks))]
    metadatas = [{"agent_id": str(agent_id), "document_id": str(document_id), "chunk_index": index} for index in range(len(chunks))]
    collection.upsert(ids=ids, documents=chunks, metadatas=metadatas)
    return len(chunks)


def ingest_document(agent_id: uuid.UUID | str, document_id: uuid.UUID | str, file_path: str) -> int:
    text = extract_text_from_pdf(file_path)
    chunks = chunk_text(text)
    return embed_and_store(chunks, agent_id, document_id)


def retrieve_context(agent_id: uuid.UUID | str, query: str, n_results: int = 5) -> str:
    collection = get_agent_collection(agent_id)
    results = collection.query(query_texts=[query], n_results=n_results)
    documents = results.get("documents") or [[]]
    return "\n\n".join(documents[0]).strip()


def delete_document(agent_id: uuid.UUID | str, document_id: uuid.UUID | str) -> None:
    collection = get_agent_collection(agent_id)
    collection.delete(where={"document_id": str(document_id)})


def get_document_status(document) -> str:
    return document.status
