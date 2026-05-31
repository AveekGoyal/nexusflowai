/**
 * @fileoverview AgentFlow API client.
 *
 * All backend calls go through this file.  Components never call fetch directly.
 *
 * Normalization
 * ─────────────
 * Backend uses is_active:boolean — frontend uses status:"active"|"inactive".
 * agent_count, duration, logs, and timeline are derived here so components
 * never need to compute them.
 *
 * Error handling
 * ──────────────
 * Every non-2xx response throws ApiError(status, message).
 * Callers catch it and show the message to the user.
 */

// ─── Base URL ─────────────────────────────────────────────────────────────────

const BASE =
  (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_API_URL) ||
  "http://localhost:8000";

// ─── Constants (re-exported so components import from one place) ───────────────

/** @type {Record<string,string[]>} */
export const providerModels = {
  openai:    ["gpt-5.5", "gpt-5.4", "gpt-5.4-mini", "gpt-4.1", "gpt-4.1-mini", "gpt-4o", "gpt-4o-mini"],
  anthropic: ["claude-opus-4-8", "claude-opus-4-7", "claude-sonnet-4-6", "claude-haiku-4-5"],
  gemini:    ["gemini-3.5-flash", "gemini-3.1-pro-preview", "gemini-2.5-pro", "gemini-2.5-flash"],
  groq:      ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
  zai:       ["glm-5.1", "glm-5", "glm-4.7-flash", "glm-4-plus", "glm-4-flash"],
};

export const toolOptions = [
  { id: "web_search",    label: "Web Search"    },
  { id: "pdf_parser",    label: "PDF Parser"    },
  { id: "knowledge_base",label: "Knowledge Base"},
];

// ─── Error class ──────────────────────────────────────────────────────────────

export class ApiError extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) {
    super(message);
    this.name  = "ApiError";
    this.status = status;
  }
}

// ─── Core fetch helper ────────────────────────────────────────────────────────

/**
 * @param {"GET"|"POST"|"PUT"|"PATCH"|"DELETE"} method
 * @param {string} path
 * @param {unknown}  [body]  - serialized as JSON
 * @param {AbortSignal} [signal]
 * @returns {Promise<unknown>}
 */
async function request(method, path, body, signal) {
  const init = /** @type {RequestInit} */ ({
    method,
    headers: { "Content-Type": "application/json" },
    signal,
  });
  if (body !== undefined) init.body = JSON.stringify(body);

  const res = await fetch(`${BASE}${path}`, init);

  if (res.status === 204) return null;

  const data = await res.json().catch(() => ({ detail: res.statusText }));

  if (!res.ok) {
    throw new ApiError(res.status, data?.detail ?? res.statusText);
  }

  return data;
}

/**
 * Multipart file upload helper.
 * @param {string} path
 * @param {File}   file
 * @returns {Promise<unknown>}
 */
async function upload(path, file) {
  const form = new FormData();
  form.append("file", file);

  const res = await fetch(`${BASE}${path}`, { method: "POST", body: form });
  const data = await res.json().catch(() => ({ detail: res.statusText }));

  if (!res.ok) throw new ApiError(res.status, data?.detail ?? res.statusText);
  return data;
}

// ─── Normalisation helpers ────────────────────────────────────────────────────

/** @param {Record<string,unknown>} raw */
function normalizeWorkflow(raw) {
  return {
    ...raw,
    status:      raw.is_active ? "active" : "inactive",
    agent_count: raw.graph_definition?.nodes?.length ?? 0,
  };
}

/** @param {Record<string,unknown>} raw */
function normalizeTemplate(raw) {
  return {
    ...raw,
    agent_count: raw.graph_definition?.nodes?.length ?? 0,
  };
}

/** @param {Record<string,unknown>} raw */
function normalizeRun(raw) {
  return {
    ...raw,
    duration: raw.ended_at
      ? formatDuration(new Date(raw.ended_at) - new Date(raw.started_at))
      : "running",
  };
}

/**
 * Derive full frontend RunDetail from the backend response.
 * Backend returns { ...WorkflowRunRead, messages: Message[] }.
 * We add logs, timeline, token_usage, totals, and conversation
 * so MonitorScreen never needs to transform data.
 *
 * @param {Record<string,unknown>} raw
 * @param {Record<string, { name: string }>} [agentsById]  - optional agents map for name resolution
 */
function normalizeRunDetail(raw, agentsById = {}) {
  const run      = normalizeRun(raw);
  const messages = /** @type {any[]} */ (raw.messages ?? []);
  const startMs  = new Date(raw.started_at).getTime();

  // ── Logs ───────────────────────────────────────────────────────────────────
  const logs = [];
  logs.push({ id: "log-start", ts: raw.started_at, type: "workflow_started",
    message: `Workflow triggered (${raw.triggered_by ?? "manual"})` });

  messages.forEach((msg, i) => {
    const base = { id: `log-${msg.id ?? i}`, ts: msg.created_at };
    if (msg.role === "agent") {
      const name = agentsById[msg.agent_id]?.name ?? "Agent";
      logs.push({
        ...base,
        type: "agent_completed",
        agent: name,
        agent_name: name,
        tokens: msg.tokens_used,
        cost: msg.cost,
        output_preview: msg.content.slice(0, 150),
        message: msg.content.slice(0, 150),
      });
    } else if (msg.role === "system") {
      logs.push({ ...base, type: "error", message: msg.content.slice(0, 200) });
    }
  });

  if (raw.status === "completed") {
    logs.push({ id: "log-end", ts: raw.ended_at, type: "workflow_completed", message: "Workflow completed" });
  } else if (raw.status === "failed") {
    logs.push({ id: "log-end", ts: raw.ended_at, type: "workflow_failed", message: "Workflow failed" });
  }

  // ── Timeline (Gantt) ──────────────────────────────────────────────────────
  const agentMessages = messages.filter((m) => m.role === "agent");
  const timeline = agentMessages.map((m) => ({
    agent:      agentsById[m.agent_id]?.name ?? m.agent_id ?? "agent",
    type:       "sequential",
    started_ms: 0,
    ended_ms:   Math.max(0, new Date(m.created_at).getTime() - startMs),
  }));

  // ── Token usage (grouped per agent) ──────────────────────────────────────
  const usageMap = /** @type {Record<string,any>} */ ({});
  agentMessages.forEach((m) => {
    const id   = m.agent_id ?? "unknown";
    const name = agentsById[id]?.name ?? "Agent";
    if (!usageMap[id]) {
      usageMap[id] = { agent_id: id, agent_name: name,
        input_tokens: 0, output_tokens: 0, cost_usd: 0, latency_ms: 0 };
    }
    // No input/output split in DB — approximate 60 / 40
    usageMap[id].input_tokens  += Math.round(m.tokens_used * 0.6);
    usageMap[id].output_tokens += Math.round(m.tokens_used * 0.4);
    usageMap[id].cost_usd      += m.cost;
  });
  const token_usage = Object.values(usageMap);

  // ── Totals ─────────────────────────────────────────────────────────────────
  const totalTokens = messages.reduce((s, m) => s + (m.tokens_used ?? 0), 0);
  const totalCost   = messages.reduce((s, m) => s + (m.cost ?? 0), 0);
  const durationMs  = raw.ended_at
    ? new Date(raw.ended_at).getTime() - startMs
    : Date.now() - startMs;
  const totals = {
    total_tokens:      totalTokens,
    total_cost_usd:    totalCost,
    total_duration_ms: durationMs,
  };

  // ── Conversation (user ↔ bot) ─────────────────────────────────────────────
  // Show the human user input and the last agent output as the conversation.
  const userMsgs  = messages.filter((m) => m.role === "user");
  const agentLast = [...agentMessages].reverse().slice(0, 1);
  const conversation = [...userMsgs, ...agentLast]
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
    .map((m) => ({ role: m.role === "user" ? "user" : "agent",
      content: m.content, timestamp: m.created_at }));

  return { ...run, messages, logs, timeline, token_usage, totals, conversation };
}

/** @param {number} ms */
function formatDuration(ms) {
  if (ms <  1_000)  return `${ms}ms`;
  if (ms < 60_000)  return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1_000);
  return `${m}m ${s}s`;
}

// ─── Workflows ────────────────────────────────────────────────────────────────

/** @returns {Promise<import("./types").Workflow[]>} */
export async function getWorkflows() {
  const data = await request("GET", "/api/workflows");
  return /** @type {any[]} */ (data).map(normalizeWorkflow);
}

/** @param {string} id @returns {Promise<import("./types").Workflow>} */
export async function getWorkflow(id) {
  const data = await request("GET", `/api/workflows/${id}`);
  return normalizeWorkflow(/** @type {any} */ (data));
}

/**
 * @param {{ name: string, description?: string }} payload
 * @returns {Promise<import("./types").Workflow>}
 */
export async function createWorkflow(payload) {
  const data = await request("POST", "/api/workflows", {
    name:             payload.name,
    description:      payload.description ?? null,
    // Pass through any graph_definition supplied by the caller (e.g. from a template).
    // Fall back to a blank graph for new blank workflows.
    graph_definition: payload.graph_definition ?? { entry_node: null, nodes: [], edges: [] },
    is_active:        false,
  });
  return normalizeWorkflow(/** @type {any} */ (data));
}

/**
 * @param {string} id
 * @param {{ name?: string, description?: string, graph_definition?: import("./types").GraphDefinition, is_active?: boolean }} payload
 * @returns {Promise<import("./types").Workflow>}
 */
export async function updateWorkflow(id, payload) {
  const data = await request("PUT", `/api/workflows/${id}`, payload);
  return normalizeWorkflow(/** @type {any} */ (data));
}

/** @param {string} id @param {boolean} isActive @returns {Promise<import("./types").Workflow>} */
export async function toggleWorkflowStatus(id, isActive) {
  const data = await request("PATCH", `/api/workflows/${id}/status`, { is_active: isActive });
  return normalizeWorkflow(/** @type {any} */ (data));
}

/** @param {string} id @returns {Promise<void>} */
export async function deleteWorkflow(id) {
  await request("DELETE", `/api/workflows/${id}`);
}

/**
 * @param {string} id
 * @param {{ name: string, description?: string }} payload
 * @returns {Promise<import("./types").Template>}
 */
export async function saveWorkflowAsTemplate(id, payload) {
  const data = await request("POST", `/api/workflows/${id}/template`, payload);
  return normalizeTemplate(/** @type {any} */ (data));
}

/** @param {string} workflowId @returns {Promise<import("./types").WorkflowProviderDefault[]>} */
export async function getWorkflowDefaults(workflowId) {
  return /** @type {any} */ (await request("GET", `/api/workflows/${workflowId}/defaults`));
}

/**
 * @param {string} workflowId
 * @param {string} provider
 * @param {{ api_key?: string|null, default_model?: string|null }} payload
 * @returns {Promise<import("./types").WorkflowProviderDefault>}
 */
export async function saveWorkflowDefault(workflowId, provider, payload) {
  return /** @type {any} */ (
    await request("PUT", `/api/workflows/${workflowId}/defaults/${provider}`, payload)
  );
}

/**
 * @param {string} workflowId
 * @param {string} provider
 * @returns {Promise<import("./types").WorkflowProviderDefault>}
 */
export async function clearWorkflowDefaultKey(workflowId, provider) {
  return /** @type {any} */ (
    await request("DELETE", `/api/workflows/${workflowId}/defaults/${provider}/api-key`)
  );
}

/**
 * @param {string} workflowId
 * @param {string} provider
 * @returns {Promise<import("./types").Agent[]>}
 */
export async function applyWorkflowDefaultToAgents(workflowId, provider) {
  return /** @type {any} */ (
    await request("POST", `/api/workflows/${workflowId}/defaults/${provider}/apply`)
  );
}

// ─── Agents ───────────────────────────────────────────────────────────────────

/** @returns {Promise<import("./types").Agent[]>} */
export async function getAgents() {
  return /** @type {any} */ (await request("GET", "/api/agents"));
}

/** @param {string} id @returns {Promise<import("./types").Agent>} */
export async function getAgent(id) {
  return /** @type {any} */ (await request("GET", `/api/agents/${id}`));
}

/**
 * @param {Omit<import("./types").Agent,"id"|"created_at"|"updated_at"> & { api_key: string }} payload
 * @returns {Promise<import("./types").Agent>}
 */
export async function createAgent(payload) {
  return /** @type {any} */ (await request("POST", "/api/agents", payload));
}

/**
 * @param {string} id
 * @param {Partial<import("./types").Agent> & { api_key?: string }} payload
 * @returns {Promise<import("./types").Agent>}
 */
export async function updateAgent(id, payload) {
  return /** @type {any} */ (await request("PUT", `/api/agents/${id}`, payload));
}

/** @param {string} id @returns {Promise<void>} */
export async function deleteAgent(id) {
  await request("DELETE", `/api/agents/${id}`);
}

/**
 * @param {string} id
 * @param {string} message
 * @param {string} [workflowId]
 * @param {{ role: string, content: string }[]} [history]
 * @returns {Promise<import("./types").AgentTestResult>}
 */
export async function testAgent(id, message, workflowId, history = []) {
  return /** @type {any} */ (
    await request("POST", `/api/agents/${id}/test`, { message, use_tools: true, workflow_id: workflowId, history })
  );
}

/**
 * Async generator that streams test-agent chunks via SSE over a POST request.
 * Yields {type:"chunk", text:string} events until {type:"done"} or {type:"error"}.
 *
 * @param {string} id
 * @param {string} message
 * @param {string|null} workflowId
 * @param {Array<{role:string, content:string}>} history
 */
export async function* streamTestAgent(id, message, workflowId, history = []) {
  const response = await fetch(`${BASE}/api/agents/${id}/test/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, use_tools: true, workflow_id: workflowId, history }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`HTTP ${response.status}: ${text}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const event = JSON.parse(line.slice(6));
        yield event;
        if (event.type === "done" || event.type === "error") return;
      }
    }
  } finally {
    reader.cancel();
  }
}

// ─── Documents ────────────────────────────────────────────────────────────────

/** @param {string} agentId @returns {Promise<import("./types").Document[]>} */
export async function getDocuments(agentId) {
  return /** @type {any} */ (await request("GET", `/api/agents/${agentId}/documents`));
}

/**
 * @param {string} agentId
 * @param {File}   file
 * @returns {Promise<import("./types").Document>}
 */
export async function uploadDocument(agentId, file) {
  return /** @type {any} */ (await upload(`/api/agents/${agentId}/documents`, file));
}

/** @param {string} agentId @param {string} docId @returns {Promise<void>} */
export async function deleteDocument(agentId, docId) {
  await request("DELETE", `/api/agents/${agentId}/documents/${docId}`);
}

/** @param {string} agentId @param {string} docId @returns {Promise<import("./types").Document>} */
export async function retryDocument(agentId, docId) {
  return /** @type {any} */ (
    await request("POST", `/api/agents/${agentId}/documents/${docId}/retry`)
  );
}

// ─── Templates ────────────────────────────────────────────────────────────────

/** @returns {Promise<import("./types").TemplateCollection>} */
export async function getTemplates() {
  const data = /** @type {{ builtin: any[], user: any[] }} */ (
    await request("GET", "/api/templates")
  );
  return {
    builtin: data.builtin.map(normalizeTemplate),
    user:    data.user.map(normalizeTemplate),
  };
}

/** @param {string} id @returns {Promise<import("./types").Template>} */
export async function getTemplate(id) {
  const data = await request("GET", `/api/templates/${id}`);
  return normalizeTemplate(/** @type {any} */ (data));
}

/** @param {string} id @returns {Promise<void>} */
export async function deleteTemplate(id) {
  await request("DELETE", `/api/templates/${id}`);
}

// ─── Runs ─────────────────────────────────────────────────────────────────────

/** @param {string} workflowId @returns {Promise<import("./types").WorkflowRun[]>} */
export async function getRuns(workflowId) {
  const data = await request("GET", `/api/workflows/${workflowId}/runs`);
  return /** @type {any[]} */ (data).map(normalizeRun);
}

/**
 * @param {string} workflowId
 * @param {string} runId
 * @param {import("./types").Agent[]} [agents]  - pass to resolve agent names in logs
 * @returns {Promise<import("./types").RunDetail>}
 */
export async function getRunDetail(workflowId, runId, agents = []) {
  const data = await request("GET", `/api/workflows/${workflowId}/runs/${runId}`);
  const agentsById = Object.fromEntries(agents.map((a) => [a.id, a]));
  return normalizeRunDetail(/** @type {any} */ (data), agentsById);
}

/**
 * Trigger a workflow run.  Returns immediately with run_id + "running" status.
 * Connect to streamRun() to receive live events.
 * @param {string} workflowId
 * @param {{ message: string, file_path?: string }} payload
 * @returns {Promise<import("./types").WorkflowRun>}
 */
export async function triggerRun(workflowId, payload) {
  const data = await request("POST", `/api/workflows/${workflowId}/run`, payload);
  return normalizeRun(/** @type {any} */ (data));
}

// ─── SSE live stream ──────────────────────────────────────────────────────────

/**
 * Open an SSE stream for a running workflow run.
 *
 * Usage:
 *   const es = streamRun(workflowId, runId, (event) => { ... }, () => { ... });
 *   // later:
 *   es.close();
 *
 * @param {string}   workflowId
 * @param {string}   runId
 * @param {(event: import("./types").LogEvent) => void} onEvent   - called for each event
 * @param {() => void}                                  onClose   - called when stream_closed received
 * @returns {EventSource}
 */
export function streamRun(workflowId, runId, onEvent, onClose) {
  const url = `${BASE}/api/workflows/${workflowId}/runs/${runId}/stream`;
  const es  = new EventSource(url);

  es.onmessage = (e) => {
    let parsed;
    try { parsed = JSON.parse(e.data); } catch { return; }

    if (parsed.type === "stream_closed" || parsed.type === "done") {
      es.close();
      onClose?.();
      return;
    }

    // Attach a human-readable message if one isn't already present
    if (!parsed.message) {
      parsed.message = eventToLabel(parsed);
    }

    onEvent(parsed);
  };

  es.onerror = () => {
    es.close();
    onClose?.();
  };

  // Return a plain close function so callers can do cleanup() instead of es.close()
  return () => es.close();
}

// ─── Workflow Telegram token ───────────────────────────────────────────────────

/** @param {string} workflowId @param {string} botToken */
export async function setWorkflowTelegramToken(workflowId, botToken) {
  return request("PUT", `/api/workflows/${workflowId}/telegram-token`, { bot_token: botToken });
}

/** @param {string} workflowId */
export async function clearWorkflowTelegramToken(workflowId) {
  return request("DELETE", `/api/workflows/${workflowId}/telegram-token`);
}

// ─── Sessions ─────────────────────────────────────────────────────────────────

/** @param {string} workflowId @param {string} firstMessage @returns {Promise<{id:string,title:string,created_at:string}>} */
export async function createSession(workflowId, firstMessage) {
  return request("POST", `/api/workflows/${workflowId}/sessions`, { message: firstMessage });
}

/** @param {string} workflowId @returns {Promise<Array<{id:string,title:string,created_at:string}>>} */
export async function getSessions(workflowId) {
  return request("GET", `/api/workflows/${workflowId}/sessions`);
}

/** @param {string} sessionId @returns {Promise<Array<{id:string,role:string,content:string,agent_id:string|null,created_at:string}>>} */
export async function getSessionMessages(sessionId) {
  return request("GET", `/api/sessions/${sessionId}/messages`);
}

/**
 * Upload a PDF file for use in a session run.
 * @param {File} file
 * @returns {Promise<{file_path: string, filename: string}>}
 */
export async function uploadSessionFile(file) {
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch(`${BASE}/api/uploads/session-file`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Upload failed: ${res.status}`);
  }
  return res.json();
}

/**
 * Send a message in a session — triggers a workflow run.
 * Returns a run object with `id` for SSE streaming.
 * @param {string} sessionId
 * @param {string} message
 * @param {string|null} [filePath]
 * @returns {Promise<import("./types").WorkflowRun>}
 */
export async function runSession(sessionId, message, filePath = null) {
  const body = { message };
  if (filePath) body.file_path = filePath;
  const data = await request("POST", `/api/sessions/${sessionId}/run`, body);
  return normalizeRun(/** @type {any} */ (data));
}

/** @param {import("./types").LogEvent} event @returns {string} */
function eventToLabel(event) {
  switch (event.type) {
    case "workflow_started":   return `Workflow started (${event.triggered_by ?? "manual"})`;
    case "agent_started":      return `${event.agent_name} starting…`;
    case "tool_called":        return `${event.agent_name} → ${event.tool}`;
    case "agent_completed":    return `${event.agent_name} done · ${event.tokens ?? 0} tokens`;
    case "agent_failed":       return `${event.agent_name} failed: ${event.error}`;
    case "workflow_completed": return "Workflow completed";
    case "workflow_failed":    return `Workflow failed: ${event.error}`;
    default:                   return event.type;
  }
}
