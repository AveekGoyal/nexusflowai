"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { createSession, getSessionMessages, getSessions, runSession, streamRun, uploadSessionFile } from "@/lib/api";

// ─── Helpers ──────────────────────────────────────────────────────────────────

const EVENT_COLOR = {
  workflow_started:   "#22c55e",
  workflow_completed: "#22c55e",
  workflow_failed:    "#ef4444",
  agent_started:      "#8b5cf6",
  agent_completed:    "#8b5cf6",
  agent_failed:       "#ef4444",
  tool_called:        "#f59e0b",
  message_passed:     "#60a5fa",
  parallel_fan_out:   "#06b6d4",
  parallel_complete:  "#06b6d4",
};

const EVENT_LABEL = {
  workflow_started:   "Workflow started",
  workflow_completed: "Workflow completed",
  workflow_failed:    "Workflow failed",
  agent_started:      "Agent started",
  agent_completed:    "Agent done",
  agent_failed:       "Agent failed",
  tool_called:        "Tool called",
  message_passed:     "Message passed",
  parallel_fan_out:   "Fan-out",
  parallel_complete:  "Merged",
};

function fmtDuration(ms) {
  if (ms == null) return null;
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function fmtCost(cost) {
  if (!cost) return null;
  return cost < 0.001 ? `$${cost.toFixed(5)}` : `$${cost.toFixed(4)}`;
}

function fmtDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function ThinkingDots() {
  return (
    <span className="flex items-center gap-0.5 py-0.5 text-white/50">
      <span className="text-[12px]">Thinking</span>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="inline-block h-1 w-1 rounded-full bg-white/50"
          style={{ animation: "thinking-dot 1.2s ease-in-out infinite", animationDelay: `${i * 0.2}s` }}
        />
      ))}
    </span>
  );
}

function AgentCard({ name, state }) {
  const statusColor =
    state.status === "done"    ? "#22c55e" :
    state.status === "failed"  ? "#ef4444" :
    "#8b5cf6";

  const statusLabel =
    state.status === "done"    ? "Done" :
    state.status === "failed"  ? "Failed" :
    "Running";

  return (
    <div
      className="rounded-lg border px-3 py-2"
      style={{ borderColor: "rgba(255,255,255,0.08)", background: "rgba(255,255,255,0.03)" }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[12px] font-semibold text-white/90">{name}</span>
        <span
          className="shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase"
          style={{ color: statusColor, borderColor: `${statusColor}44`, background: `${statusColor}14` }}
        >
          {statusLabel}
        </span>
      </div>
      {state.model && (
        <p className="mt-0.5 text-[11px] text-white/35">{state.model}</p>
      )}
      {state.tools?.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {state.tools.map((tool, i) => (
            <span
              key={i}
              className="rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={{ background: "rgba(245,158,11,0.12)", color: "#f59e0b" }}
            >
              {tool}
            </span>
          ))}
        </div>
      )}
      {state.status === "done" && (
        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-white/40">
          {state.tokens > 0 && <span>{state.tokens} tok</span>}
          {fmtCost(state.cost) && <span>{fmtCost(state.cost)}</span>}
          {fmtDuration(state.durationMs) && <span>{fmtDuration(state.durationMs)}</span>}
        </div>
      )}
    </div>
  );
}

function EventRow({ event }) {
  const color = EVENT_COLOR[event.type] || "rgba(255,255,255,0.4)";
  const label = EVENT_LABEL[event.type] || event.type;

  return (
    <div className="flex items-start gap-2.5 py-1.5 text-[11px]">
      <span
        className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ background: color, boxShadow: `0 0 4px ${color}` }}
      />
      <span className="min-w-0 flex-1 text-white/70">
        {event.agent_name && (
          <span className="font-semibold text-white/85">{event.agent_name} </span>
        )}
        <span style={{ color }}>{label}</span>
        {event.tool && <span className="text-white/45"> — {event.tool}</span>}
        {event.type === "agent_completed" && event.tokens > 0 && (
          <span className="ml-1.5 text-white/35">{event.tokens} tok</span>
        )}
      </span>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export function WorkflowRunView({ workflowId, workflowName, onBack }) {
  const [sessions, setSessions]               = useState([]);
  const [activeSession, setActiveSession]     = useState(null);
  const [dropdownOpen, setDropdownOpen]       = useState(false);

  const [messages, setMessages]               = useState([]);
  const [inputText, setInputText]             = useState("");
  const [isRunning, setIsRunning]             = useState(false);

  const [events, setEvents]                   = useState([]);
  const [agentStates, setAgentStates]         = useState({});
  const [runStatus, setRunStatus]             = useState(null);
  const [summary, setSummary]                 = useState(null);

  const [attachedFile, setAttachedFile]       = useState(null);
  const [isUploading, setIsUploading]         = useState(false);

  const messagesEndRef = useRef(null);
  const eventsEndRef   = useRef(null);
  const stopStreamRef  = useRef(null);
  const textareaRef    = useRef(null);
  const fileInputRef   = useRef(null);

  // Load session list
  useEffect(() => {
    getSessions(workflowId).then(setSessions).catch(console.error);
  }, [workflowId]);

  // Auto-scroll chat + events
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);
  useEffect(() => { eventsEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [events]);

  // Cleanup on unmount
  useEffect(() => () => stopStreamRef.current?.(), []);

  const loadSessionMessages = async (sessionId) => {
    const msgs = await getSessionMessages(sessionId);
    setMessages(msgs.map((m) => ({ id: m.id, role: m.role, content: m.content })));
  };

  const selectSession = async (session) => {
    stopStreamRef.current?.();
    setActiveSession(session);
    setDropdownOpen(false);
    setEvents([]);
    setAgentStates({});
    setRunStatus(null);
    setSummary(null);
    setIsRunning(false);
    await loadSessionMessages(session.id);
  };

  const handleStreamEvent = useCallback((event) => {
    // output_chunk: stream text into the thinking bubble, don't add to event log
    if (event.type === "output_chunk") {
      setMessages((prev) =>
        prev.map((m) =>
          m.isThinking || m.isStreaming
            ? { ...m, isThinking: false, isStreaming: true, content: m.content + event.text }
            : m
        )
      );
      return;
    }

    setEvents((prev) => [...prev, { ...event, _key: Math.random() }]);

    if (event.type === "agent_started") {
      setAgentStates((prev) => ({
        ...prev,
        [event.agent_name]: { status: "running", model: event.model, tools: [], tokens: 0, cost: 0, durationMs: null },
      }));
    } else if (event.type === "tool_called") {
      setAgentStates((prev) => ({
        ...prev,
        [event.agent_name]: {
          ...prev[event.agent_name],
          tools: [...(prev[event.agent_name]?.tools ?? []), event.tool],
        },
      }));
    } else if (event.type === "agent_completed") {
      setAgentStates((prev) => ({
        ...prev,
        [event.agent_name]: {
          ...prev[event.agent_name],
          status: "done",
          tokens: event.tokens ?? 0,
          cost: event.cost ?? 0,
          durationMs: event.duration_ms ?? null,
        },
      }));
    } else if (event.type === "agent_failed") {
      setAgentStates((prev) => ({
        ...prev,
        [event.agent_name]: { ...prev[event.agent_name], status: "failed" },
      }));
    } else if (event.type === "workflow_completed") {
      setRunStatus("done");
      // Mark streaming bubble as done
      setMessages((prev) =>
        prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
      );
    } else if (event.type === "workflow_failed") {
      setRunStatus("failed");
      setMessages((prev) =>
        prev.map((m) =>
          m.isThinking || m.isStreaming
            ? { ...m, isThinking: false, isStreaming: false, content: `⚠ Workflow failed: ${event.error || "Unknown error"}` }
            : m
        )
      );
    }
  }, []);

  const handleStreamClose = useCallback(async (sessionId, currentAgentStates) => {
    setIsRunning(false);
    setRunStatus((prev) => prev ?? "done");
    // Compute totals from agent states
    const totals = Object.values(currentAgentStates).reduce(
      (acc, a) => ({ tokens: acc.tokens + (a.tokens || 0), cost: acc.cost + (a.cost || 0) }),
      { tokens: 0, cost: 0 }
    );
    setSummary(totals);
    // Fetch authoritative full messages from DB
    try {
      const msgs = await getSessionMessages(sessionId);
      setMessages(msgs.map((m) => ({ id: m.id, role: m.role, content: m.content })));
    } catch (e) {
      console.error(e);
    }
  }, []);

  const sendMessage = async () => {
    const text = inputText.trim();
    if ((!text && !attachedFile) || isRunning) return;

    const fileToSend = attachedFile;
    setInputText("");
    setAttachedFile(null);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setIsRunning(true);
    setRunStatus("running");
    setEvents([]);
    setAgentStates({});
    setSummary(null);

    const userContent = text || `[Uploaded: ${fileToSend?.name}]`;
    const thinkingId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: userContent, attachedFileName: fileToSend?.name },
      { id: thinkingId, role: "agent", content: "", isThinking: true },
    ]);

    try {
      // Upload file first if attached
      let filePath = null;
      if (fileToSend) {
        setIsUploading(true);
        const uploaded = await uploadSessionFile(fileToSend);
        filePath = uploaded.file_path;
        setIsUploading(false);
      }

      let session = activeSession;
      if (!session) {
        session = await createSession(workflowId, userContent);
        setActiveSession(session);
        setSessions((prev) => [session, ...prev]);
      }

      const run = await runSession(session.id, text || "", filePath);

      stopStreamRef.current?.();

      // Capture session id and agent states ref for the close callback
      const sessionId = session.id;
      let latestAgentStates = {};

      const stop = streamRun(
        workflowId,
        run.id,
        (event) => {
          handleStreamEvent(event);
          // Track latest agent states for the close callback
          if (event.type === "agent_started") {
            latestAgentStates[event.agent_name] = { tokens: 0, cost: 0 };
          } else if (event.type === "agent_completed") {
            latestAgentStates[event.agent_name] = { tokens: event.tokens ?? 0, cost: event.cost ?? 0 };
          }
        },
        () => handleStreamClose(sessionId, latestAgentStates),
      );
      stopStreamRef.current = stop;
    } catch (err) {
      setIsRunning(false);
      setIsUploading(false);
      setRunStatus("failed");
      setMessages((prev) =>
        prev.map((m) => (m.isThinking ? { ...m, content: `⚠ Error: ${err.message}`, isThinking: false } : m))
      );
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleInput = (e) => {
    setInputText(e.target.value);
    const el = e.target;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  };

  const inp = "w-full rounded-lg border border-white/[0.12] bg-white/[0.05] px-2.5 py-1.5 text-[12px] text-white/90 placeholder-white/35 outline-none transition focus:border-[rgba(0,212,255,0.5)] focus:bg-white/[0.07]";

  return (
    <div className="flex h-full w-full overflow-hidden">

      {/* ── LEFT: Chat Panel ─────────────────────────────────────────────────── */}
      <div className="flex flex-col overflow-hidden" style={{ width: "42%", borderRight: "1px solid rgba(255,255,255,0.08)" }}>

        {/* Chat header */}
        <header className="flex shrink-0 items-center gap-2 border-b border-white/[0.08] px-4 py-3">
          <button
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white/50 transition hover:bg-white/[0.08] hover:text-white"
            onClick={onBack}
            title="Back to builder"
            type="button"
          >
            <svg fill="none" height="12" viewBox="0 0 12 12" width="12">
              <path d="M8 2L4 6l4 4" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
            </svg>
          </button>

          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[13px] font-semibold text-white">{workflowName}</h2>
            {activeSession && (
              <p className="truncate text-[11px] text-white/40">{activeSession.title}</p>
            )}
          </div>

          {/* Recent sessions dropdown */}
          <div className="relative shrink-0">
            <button
              className="flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 text-[11px] font-semibold text-white/60 transition hover:border-white/20 hover:text-white/85"
              onClick={() => setDropdownOpen((o) => !o)}
              type="button"
            >
              Sessions
              <svg fill="none" height="8" viewBox="0 0 8 8" width="8">
                <path d="M1 2.5l3 3 3-3" stroke="currentColor" strokeLinecap="round" strokeWidth="1.4" />
              </svg>
            </button>

            {dropdownOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setDropdownOpen(false)} />
                <div
                  className="absolute right-0 top-full z-20 mt-1 w-60 overflow-hidden rounded-xl border py-1 shadow-2xl"
                  style={{ borderColor: "rgba(255,255,255,0.10)", background: "rgba(12,12,18,0.97)", backdropFilter: "blur(16px)" }}
                >
                  <button
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] font-semibold text-[#00d4ff] transition hover:bg-white/[0.05]"
                    onClick={() => { setActiveSession(null); setMessages([]); setDropdownOpen(false); setEvents([]); setAgentStates({}); setRunStatus(null); setSummary(null); }}
                    type="button"
                  >
                    + New Session
                  </button>
                  {sessions.length > 0 && (
                    <div className="mx-2 my-1 border-t border-white/[0.06]" />
                  )}
                  {sessions.map((s) => (
                    <button
                      key={s.id}
                      className="flex w-full flex-col gap-0.5 px-3 py-2 text-left transition hover:bg-white/[0.05]"
                      onClick={() => selectSession(s)}
                      type="button"
                      style={activeSession?.id === s.id ? { background: "rgba(0,212,255,0.06)" } : {}}
                    >
                      <span className="truncate text-[12px] text-white/80">{s.title || "Untitled"}</span>
                      <span className="text-[10px] text-white/35">{fmtDate(s.created_at)}</span>
                    </button>
                  ))}
                  {sessions.length === 0 && (
                    <p className="px-3 py-2 text-[11px] text-white/35">No sessions yet</p>
                  )}
                </div>
              </>
            )}
          </div>
        </header>

        {/* Messages */}
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {messages.length === 0 && !isRunning && (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <div
                className="flex h-10 w-10 items-center justify-center rounded-xl border"
                style={{ borderColor: "rgba(0,212,255,0.2)", background: "rgba(0,212,255,0.06)" }}
              >
                <svg fill="none" height="18" viewBox="0 0 18 18" width="18">
                  <polygon fill="#00d4ff" points="3,2 16,9 3,16" opacity="0.85" />
                </svg>
              </div>
              <div>
                <p className="text-[13px] font-semibold text-white/70">Ready to run</p>
                <p className="mt-1 text-[12px] text-white/35">Type a message below to start a session</p>
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div key={msg.id} className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}>
              <div
                className={`max-w-[86%] rounded-xl px-3 py-2 text-[12px] leading-relaxed ${
                  msg.role === "user"
                    ? "bg-[var(--color-accent)] text-black"
                    : "border border-white/[0.08] bg-white/[0.04] text-white/85"
                }`}
              >
                {msg.role === "user" ? (
                  <div>
                    {msg.content && <span className="whitespace-pre-wrap">{msg.content}</span>}
                    {msg.attachedFileName && (
                      <div className={`flex items-center gap-1.5 text-[11px] opacity-80 ${msg.content ? "mt-1.5" : ""}`}>
                        <svg fill="none" height="11" viewBox="0 0 12 14" width="10">
                          <path d="M1 13V2a1 1 0 011-1h6l3 3v9a1 1 0 01-1 1H2a1 1 0 01-1-1z" stroke="currentColor" strokeWidth="1.2"/>
                          <path d="M7 1v3h3" stroke="currentColor" strokeWidth="1.2"/>
                        </svg>
                        <span className="truncate">{msg.attachedFileName}</span>
                      </div>
                    )}
                  </div>
                ) : msg.isThinking ? (
                  <ThinkingDots />
                ) : (
                  <div className="prose prose-invert prose-sm max-w-none [&_p]:mb-1 last:[&_p]:mb-0 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-white/[0.06] [&_pre]:p-2 [&_code]:rounded [&_code]:bg-white/[0.08] [&_code]:px-1">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                    {msg.isStreaming && (
                      <span className="inline-block h-3.5 w-0.5 animate-pulse bg-white/60 align-middle" />
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="shrink-0 border-t border-white/[0.08] p-3">
          {/* File attachment preview */}
          {attachedFile && (
            <div className="mb-2 flex items-center gap-2 rounded-lg border border-white/[0.10] bg-white/[0.04] px-3 py-1.5">
              <svg fill="none" height="12" viewBox="0 0 12 14" width="12">
                <path d="M1 13V2a1 1 0 011-1h6l3 3v9a1 1 0 01-1 1H2a1 1 0 01-1-1z" stroke="rgba(255,255,255,0.5)" strokeWidth="1.2"/>
                <path d="M7 1v3h3" stroke="rgba(255,255,255,0.5)" strokeWidth="1.2"/>
              </svg>
              <span className="flex-1 truncate text-[11px] text-white/70">{attachedFile.name}</span>
              <button
                className="text-white/35 transition hover:text-white/70"
                onClick={() => setAttachedFile(null)}
                type="button"
              >
                <svg fill="none" height="10" viewBox="0 0 10 10" width="10">
                  <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" strokeLinecap="round" strokeWidth="1.4"/>
                </svg>
              </button>
            </div>
          )}

          <form
            className="flex gap-2"
            onSubmit={(e) => { e.preventDefault(); sendMessage(); }}
          >
            {/* Hidden file input */}
            <input
              ref={fileInputRef}
              accept=".pdf"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) setAttachedFile(f); e.target.value = ""; }}
              type="file"
            />

            {/* Paperclip button */}
            <button
              className="flex shrink-0 items-end self-end rounded-lg border border-white/[0.10] p-1.5 text-white/40 transition hover:border-white/20 hover:text-white/70 disabled:opacity-30"
              disabled={isRunning}
              onClick={() => fileInputRef.current?.click()}
              title="Attach PDF"
              type="button"
            >
              <svg fill="none" height="14" viewBox="0 0 16 16" width="14">
                <path d="M13.5 7.5l-6 6a4 4 0 01-5.657-5.657l6.364-6.364a2.5 2.5 0 013.536 3.536L5.379 11.38a1 1 0 01-1.415-1.414l6.364-6.364" stroke="currentColor" strokeLinecap="round" strokeWidth="1.4"/>
              </svg>
            </button>

            <textarea
              ref={textareaRef}
              className={`${inp} flex-1 resize-none overflow-hidden leading-relaxed`}
              disabled={isRunning || isUploading}
              onChange={handleInput}
              onKeyDown={handleKeyDown}
              placeholder={attachedFile ? "Add a message (optional)…" : "Type a message… (Shift+Enter for newline)"}
              rows={1}
              value={inputText}
            />
            <button
              className="flex shrink-0 items-center self-end rounded-lg px-3 py-1.5 text-[12px] font-semibold text-black transition hover:opacity-90 disabled:opacity-40"
              disabled={isRunning || isUploading || (!inputText.trim() && !attachedFile)}
              style={{ background: "#00d4ff" }}
              type="submit"
            >
              {isUploading ? "Uploading…" : "Send"}
            </button>
          </form>
        </div>
      </div>

      {/* ── RIGHT: Monitor Panel ─────────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col overflow-hidden">

        {/* Monitor header */}
        <header className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">Monitor</h3>
          {runStatus && (
            <span
              className="rounded border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
              style={
                runStatus === "done"    ? { borderColor: "rgba(34,197,94,0.3)",  color: "#22c55e", background: "rgba(34,197,94,0.08)"  } :
                runStatus === "failed"  ? { borderColor: "rgba(239,68,68,0.3)",  color: "#ef4444", background: "rgba(239,68,68,0.08)"  } :
                                         { borderColor: "rgba(0,212,255,0.3)",   color: "#00d4ff", background: "rgba(0,212,255,0.08)"  }
              }
            >
              {runStatus === "done" ? "Completed" : runStatus === "failed" ? "Failed" : "Running"}
            </span>
          )}
        </header>

        {/* Agent cards */}
        {Object.keys(agentStates).length > 0 && (
          <div className="shrink-0 grid gap-2 border-b border-white/[0.06] p-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))" }}>
            {Object.entries(agentStates).map(([name, state]) => (
              <AgentCard key={name} name={name} state={state} />
            ))}
          </div>
        )}

        {/* Event log */}
        <div className="flex-1 overflow-y-auto px-4 py-3">
          {events.length === 0 && !isRunning && (
            <div className="flex h-full items-center justify-center">
              <p className="text-[12px] text-white/25">Events will appear here when the workflow runs</p>
            </div>
          )}
          <div className="divide-y divide-white/[0.04]">
            {events.map((event) => (
              <EventRow key={event._key} event={event} />
            ))}
          </div>
          <div ref={eventsEndRef} />
        </div>

        {/* Summary footer */}
        {summary && (
          <div
            className="shrink-0 flex items-center justify-between border-t border-white/[0.06] px-4 py-2.5"
            style={{ background: "rgba(255,255,255,0.02)" }}
          >
            <span className="text-[11px] text-white/40">Run complete</span>
            <div className="flex items-center gap-4 text-[11px] text-white/55">
              {summary.tokens > 0 && (
                <span>{summary.tokens.toLocaleString()} tokens</span>
              )}
              {summary.cost > 0 && (
                <span>{fmtCost(summary.cost)}</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
