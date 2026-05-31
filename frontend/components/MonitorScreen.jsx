"use client";

import { useEffect, useRef, useState } from "react";
import { StatusBadge, TriggerBadge } from "@/components/common/Badges";
import { streamRun } from "@/lib/api";

// ─── Log event config ──────────────────────────────────────────────────────────

const LOG_TYPE = {
  workflow_started:   { label: "Started",   color: "#22c55e", bg: "rgba(34,197,94,.1)",  icon: "play"  },
  workflow_completed: { label: "Completed", color: "#22c55e", bg: "rgba(34,197,94,.1)",  icon: "check" },
  workflow_failed:    { label: "Failed",    color: "#ef4444", bg: "rgba(239,68,68,.1)",  icon: "x"     },
  agent_started:      { label: "Agent",     color: "#8b5cf6", bg: "rgba(139,92,246,.1)", icon: "dot"   },
  agent_completed:    { label: "Done",      color: "#8b5cf6", bg: "rgba(139,92,246,.1)", icon: "check" },
  agent_failed:       { label: "Failed",    color: "#ef4444", bg: "rgba(239,68,68,.1)",  icon: "x"     },
  tool_called:        { label: "Tool",      color: "#f59e0b", bg: "rgba(245,158,11,.1)", icon: "tool"  },
  message_passed:     { label: "Message",   color: "#60a5fa", bg: "rgba(96,165,250,.1)", icon: "arrow" },
  parallel_fan_out:   { label: "Fan-out",   color: "#06b6d4", bg: "rgba(6,182,212,.1)",  icon: "split" },
  parallel_complete:  { label: "Merged",    color: "#06b6d4", bg: "rgba(6,182,212,.1)",  icon: "merge" },
  error:              { label: "Error",     color: "#ef4444", bg: "rgba(239,68,68,.1)",  icon: "x"     },
};

const LOG_FILTER = {
  all:    () => true,
  agents: (e) => e.type.startsWith("agent_"),
  tools:  (e) => e.type === "tool_called",
  flow:   (e) => e.type.startsWith("parallel") || e.type.startsWith("workflow"),
};

// ─── Icons ─────────────────────────────────────────────────────────────────────

function Icon({ name, size = 12, color = "currentColor" }) {
  const s = { width: size, height: size, flexShrink: 0 };
  if (name === "play")
    return <svg style={s} viewBox="0 0 12 12" fill={color}><polygon points="2,1 11,6 2,11" /></svg>;
  if (name === "check")
    return <svg style={s} viewBox="0 0 12 12" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><polyline points="1,6 4.5,9.5 11,2.5" /></svg>;
  if (name === "x")
    return <svg style={s} viewBox="0 0 12 12" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><line x1="2" y1="2" x2="10" y2="10" /><line x1="10" y1="2" x2="2" y2="10" /></svg>;
  if (name === "dot")
    return <svg style={s} viewBox="0 0 12 12" fill={color}><circle cx="6" cy="6" r="4" /></svg>;
  if (name === "tool")
    return <svg style={s} viewBox="0 0 12 12" fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round"><path d="M8 2a3 3 0 0 1 0 4.24L4 10.24 1.76 8 5.76 4A3 3 0 0 1 8 2Z" /></svg>;
  if (name === "arrow")
    return <svg style={s} viewBox="0 0 12 12" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round"><path d="M2 6h8M7 3l3 3-3 3" /></svg>;
  if (name === "split")
    return <svg style={s} viewBox="0 0 12 12" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round"><path d="M2 6h3M7 3l3-2M7 9l3 2M5 6l2-3M5 6l2 3" /></svg>;
  if (name === "merge")
    return <svg style={s} viewBox="0 0 12 12" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round"><path d="M2 3l3 2M2 9l3-2M5 5v2M5 5l5 1M5 7l5-1" /></svg>;
  if (name === "chevron")
    return <svg style={s} viewBox="0 0 12 12" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><polyline points="3,4 6,8 9,4" /></svg>;
  return null;
}

// ─── Run list item ──────────────────────────────────────────────────────────────

function RunListItem({ run, isSelected, onSelect }) {
  const isRunning = run.status === "running";
  return (
    <button
      className="relative w-full overflow-hidden px-3 py-2.5 text-left transition-all duration-150"
      onClick={() => onSelect(run.id)}
      style={isSelected
        ? { background: "rgba(0,212,255,0.06)", borderLeft: "2px solid rgba(0,212,255,0.5)" }
        : { borderLeft: "2px solid transparent" }}
      type="button"
      onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.background = "rgba(255,255,255,0.028)"; }}
      onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.background = ""; }}
    >
      {isSelected && (
        <div className="absolute inset-0 pointer-events-none" style={{ background: "linear-gradient(90deg, rgba(0,212,255,0.04), transparent)" }} />
      )}
      <div className="relative flex items-center justify-between gap-2">
        <span className="max-w-[130px] truncate font-mono text-[10px] font-semibold text-white/50">
          {run.id}
        </span>
        <StatusBadge status={run.status} />
      </div>
      <div className="relative mt-0.5 flex items-center gap-1.5 text-[10px] text-white/25">
        <TriggerBadge trigger={run.triggered_by} />
        <span className="text-white/15">·</span>
        {isRunning ? (
          <span className="flex items-center gap-1 font-semibold text-[var(--color-info)]">
            <span className="inline-block h-1 w-1 animate-pulse rounded-full bg-[var(--color-info)]" />
            live
          </span>
        ) : (
          <span>{run.duration}</span>
        )}
      </div>
    </button>
  );
}

// ─── Execution timeline (Gantt) ─────────────────────────────────────────────────

function TimelineBar({ entry, totalMs }) {
  const left  = (entry.started_ms / totalMs) * 100;
  const width = Math.max(((entry.ended_ms - entry.started_ms) / totalMs) * 100, 0.4);
  const isParallel  = entry.type === "parallel";
  const durationSec = ((entry.ended_ms - entry.started_ms) / 1000).toFixed(1);

  return (
    <div className="group flex items-center gap-3 py-[3px]">
      <div className="w-40 shrink-0 truncate text-right text-[11px] text-[var(--color-text-soft)]">
        {entry.agent}
      </div>
      <div className="relative h-5 flex-1 rounded-sm bg-[var(--color-surface-2)]">
        <div
          className="absolute top-0 h-full rounded-sm transition-all"
          style={{
            left:       `${left}%`,
            width:      `${width}%`,
            background: isParallel
              ? "linear-gradient(90deg,#3b82f6,#6366f1)"
              : "linear-gradient(90deg,#8b5cf6,#a78bfa)",
            opacity: 0.85,
          }}
        />
        <span className="pointer-events-none absolute -top-7 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded bg-[var(--color-surface-3)] px-2 py-1 text-[10px] font-medium text-[var(--color-text)] shadow group-hover:block">
          {entry.agent} · {durationSec}s
        </span>
      </div>
      <div className="w-10 shrink-0 text-right font-mono text-[10px] text-[var(--color-text-faint)]">
        {durationSec}s
      </div>
    </div>
  );
}

function ExecutionTimeline({ timeline, totalMs }) {
  const sequential = timeline.filter((e) => e.type === "sequential");
  const parallel   = timeline.filter((e) => e.type === "parallel");

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => ({
    pct:   f * 100,
    label: `${(f * totalMs / 1000).toFixed(0)}s`,
  }));

  return (
    <section
      className="overflow-hidden rounded-xl p-5"
      style={{ border: "1px solid rgba(255,255,255,0.06)", background: "rgba(255,255,255,0.018)" }}
    >
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">
          Execution Timeline
        </h3>
        <div className="flex items-center gap-4 text-[10px] text-[var(--color-text-faint)]">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-sm bg-gradient-to-r from-[#8b5cf6] to-[#a78bfa]" /> Sequential
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-sm bg-gradient-to-r from-[#3b82f6] to-[#6366f1]" /> Parallel
          </span>
        </div>
      </div>

      <div className="mb-1 flex items-center gap-3">
        <div className="w-40 shrink-0" />
        <div className="relative flex-1">
          {ticks.map((t) => (
            <span key={t.pct} className="absolute -translate-x-1/2 text-[10px] text-[var(--color-text-faint)]" style={{ left: `${t.pct}%` }}>
              {t.label}
            </span>
          ))}
        </div>
        <div className="w-10 shrink-0" />
      </div>
      <div className="mb-2 flex items-center gap-3">
        <div className="w-40 shrink-0" />
        <div className="relative h-px flex-1 bg-[var(--color-border)]">
          {ticks.map((t) => (
            <span key={t.pct} className="absolute top-0 h-1.5 w-px -translate-x-px bg-[var(--color-border-strong)]" style={{ left: `${t.pct}%` }} />
          ))}
        </div>
        <div className="w-10 shrink-0" />
      </div>

      {sequential.filter((e) => e.started_ms < (parallel[0]?.started_ms ?? Infinity)).map((e) => (
        <TimelineBar key={e.agent} entry={e} totalMs={totalMs} />
      ))}

      {parallel.length > 0 && (
        <div className="my-1 rounded-md border border-[rgba(59,130,246,.15)] bg-[rgba(59,130,246,.04)] py-1">
          <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-widest text-[#3b82f6]">
            ⚡ Parallel — {parallel.length} agents
          </div>
          {parallel.map((e) => (
            <TimelineBar key={e.agent} entry={e} totalMs={totalMs} />
          ))}
        </div>
      )}

      {sequential.filter((e) => e.started_ms >= (parallel[0]?.started_ms ?? Infinity)).map((e) => (
        <TimelineBar key={e.agent} entry={e} totalMs={totalMs} />
      ))}
    </section>
  );
}

// ─── Event log ──────────────────────────────────────────────────────────────────

function LogEntry({ event }) {
  const [expanded, setExpanded] = useState(false);
  const cfg      = LOG_TYPE[event.type] || LOG_TYPE.agent_started;
  const canExpand = event.message?.length > 80 || event.type === "tool_called";
  const time     = new Date(event.ts).toLocaleTimeString("en-US", {
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });

  return (
    <div
      className={`flex gap-3 rounded-md px-3 py-2 transition-colors ${canExpand ? "cursor-pointer hover:bg-[var(--color-surface-2)]" : ""}`}
      onClick={canExpand ? () => setExpanded((v) => !v) : undefined}
    >
      <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded" style={{ background: cfg.bg }}>
        <Icon name={cfg.icon} size={10} color={cfg.color} />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-mono text-[10px] text-[var(--color-text-faint)]">{time}</span>
          <span className="rounded px-1 py-px text-[10px] font-semibold uppercase tracking-wide" style={{ color: cfg.color, background: cfg.bg }}>
            {cfg.label}
          </span>
          {event.agent_name && (
            <span className="text-[var(--text-xs)] font-semibold text-[var(--color-text-muted)]">{event.agent_name}</span>
          )}
          {event.tool && (
            <span className="rounded border border-[rgba(245,158,11,.25)] bg-[rgba(245,158,11,.08)] px-1.5 py-px text-[10px] font-medium text-[#f59e0b]">
              {event.tool}
            </span>
          )}
          {event.duration_ms && (
            <span className="ml-auto font-mono text-[10px] text-[var(--color-text-faint)]">
              {event.duration_ms >= 1000 ? `${(event.duration_ms / 1000).toFixed(2)}s` : `${event.duration_ms}ms`}
            </span>
          )}
          {canExpand && (
            <span className="ml-auto transition-transform" style={{ transform: expanded ? "rotate(180deg)" : "none" }}>
              <Icon name="chevron" size={10} color="var(--color-text-faint)" />
            </span>
          )}
        </div>
        <p className={`mt-0.5 text-[var(--text-xs)] text-[var(--color-text-soft)] ${!expanded && canExpand ? "truncate" : ""}`}>
          {event.message}
        </p>
      </div>
    </div>
  );
}

function EventLog({ logs, isLive = false }) {
  const [filter, setFilter] = useState("all");
  const filtered = logs.filter(LOG_FILTER[filter]);
  const bottomRef = useRef(null);

  // Auto-scroll to bottom when new events arrive during live streaming
  useEffect(() => {
    if (isLive) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs.length, isLive]);

  const filters = [
    { id: "all",    label: "All",    count: logs.length },
    { id: "agents", label: "Agents", count: logs.filter(LOG_FILTER.agents).length },
    { id: "tools",  label: "Tools",  count: logs.filter(LOG_FILTER.tools).length },
    { id: "flow",   label: "Flow",   count: logs.filter(LOG_FILTER.flow).length },
  ];

  return (
    <section
      className="overflow-hidden rounded-xl"
      style={{ border: "1px solid rgba(255,255,255,0.06)", background: "rgba(255,255,255,0.018)" }}
    >
      <div
        className="flex items-center justify-between border-b px-5 py-3"
        style={{ borderColor: "rgba(255,255,255,0.05)" }}
      >
        <div className="flex items-center gap-2.5">
          <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">
            Event Log
          </h3>
          {isLive && (
            <span className="flex items-center gap-1.5 text-[10px] font-semibold text-[var(--color-info)]">
              <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--color-info)]" />
              LIVE
            </span>
          )}
        </div>
        <div className="flex gap-0.5 overflow-hidden rounded-lg border border-white/[0.07] bg-white/[0.03] p-0.5">
          {filters.map((f) => (
            <button
              key={f.id}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide transition ${
                filter === f.id
                  ? "bg-white/[0.08] text-white/80"
                  : "text-white/25 hover:text-white/50"
              }`}
              onClick={() => setFilter(f.id)}
              type="button"
            >
              {f.label}
              <span className={`font-mono text-[9px] ${
                filter === f.id ? "text-[var(--color-accent)]" : "text-white/20"
              }`}>
                {f.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-0.5 p-2">
        {filtered.map((event) => (
          <LogEntry key={event.id} event={event} />
        ))}
        <div ref={bottomRef} />
      </div>
    </section>
  );
}

// ─── Agent performance ──────────────────────────────────────────────────────────

function AgentPerfCard({ row, maxTokens }) {
  const total    = row.input_tokens + row.output_tokens;
  const barWidth = Math.round((total / maxTokens) * 100);
  const inputPct = Math.round((row.input_tokens / total) * 100);

  return (
    <div className="surface-raised flex flex-col gap-2 p-3">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[var(--text-xs)] font-semibold leading-tight text-[var(--color-text-muted)]">{row.agent_name}</span>
        <span className="font-mono text-[var(--text-xs)] font-semibold text-[var(--color-success)]">${row.cost_usd.toFixed(4)}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-surface-3)]">
        <div className="flex h-full overflow-hidden rounded-full" style={{ width: `${barWidth}%` }}>
          <div className="h-full bg-[var(--color-accent)]"       style={{ width: `${inputPct}%` }} />
          <div className="h-full bg-[var(--color-accent-muted)]" style={{ width: `${100 - inputPct}%` }} />
        </div>
      </div>
      <div className="flex items-center justify-between text-[10px] text-[var(--color-text-faint)]">
        <span className="font-mono">{total.toLocaleString()} tok</span>
        <span className="font-mono text-[var(--color-text-soft)]">{row.latency_ms}ms</span>
      </div>
    </div>
  );
}

function AgentPerformance({ tokenUsage, totals }) {
  const maxTokens = Math.max(...tokenUsage.map((r) => r.input_tokens + r.output_tokens), 1);
  return (
    <section
      className="overflow-hidden rounded-xl p-5"
      style={{ border: "1px solid rgba(255,255,255,0.06)", background: "rgba(255,255,255,0.018)" }}
    >
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">Agent Performance</h3>
        <div className="flex items-center gap-3 text-[10px] text-[var(--color-text-faint)]">
          <span className="flex items-center gap-1"><span className="h-2 w-4 rounded-sm bg-[var(--color-accent)]" /> Input</span>
          <span className="flex items-center gap-1"><span className="h-2 w-4 rounded-sm bg-[var(--color-accent-muted)]" /> Output</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 tab:grid-cols-3 desktop:grid-cols-4">
        {tokenUsage.map((row) => (
          <AgentPerfCard key={row.agent_id} row={row} maxTokens={maxTokens} />
        ))}
      </div>

      <div className="mt-4 flex flex-wrap gap-4 border-t border-[var(--color-border)] pt-4">
        {[
          { label: "Total Tokens", value: totals.total_tokens.toLocaleString() },
          { label: "Total Cost",   value: `$${totals.total_cost_usd.toFixed(4)}`, color: "var(--color-success)" },
          { label: "Duration",     value: `${(totals.total_duration_ms / 1000).toFixed(1)}s` },
          { label: "Agents",       value: tokenUsage.length },
        ].map((stat) => (
          <div key={stat.label}>
            <p className="text-[10px] uppercase tracking-wide text-[var(--color-text-faint)]">{stat.label}</p>
            <p className="font-mono text-[var(--text-sm)] font-semibold" style={{ color: stat.color || "var(--color-text)" }}>
              {stat.value}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

// ─── Conversation ───────────────────────────────────────────────────────────────

function ConversationMessage({ message }) {
  const isUser = message.role === "user";
  // Backend uses `created_at`; fall back to `timestamp` for safety
  const ts = message.created_at || message.timestamp;
  return (
    <div className={`flex flex-col gap-1 ${isUser ? "items-end" : "items-start"}`}>
      <div className={`flex items-center gap-2 text-[10px] text-[var(--color-text-faint)] ${isUser ? "flex-row-reverse" : ""}`}>
        <span className={`h-4 w-4 rounded-full text-[9px] font-bold flex items-center justify-center ${isUser ? "bg-[var(--color-surface-3)] text-[var(--color-text-muted)]" : "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"}`}>
          {isUser ? "U" : "B"}
        </span>
        <span>{isUser ? "User" : "Bot"}</span>
        <time className="font-mono">
          {ts ? new Date(ts).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) : ""}
        </time>
      </div>
      <div className={`max-w-[82%] whitespace-pre-wrap rounded-lg px-3 py-2 text-[var(--text-sm)] leading-6 ${
        isUser
          ? "rounded-br-sm bg-[var(--color-accent)] text-white"
          : "rounded-bl-sm border border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-text-muted)]"
      }`}>
        {message.content}
      </div>
    </div>
  );
}

// ─── Run detail ─────────────────────────────────────────────────────────────────

function RunDetail({ run, liveLogs }) {
  // Merge stored logs with live SSE events (de-duplicate by id)
  const storedLogs = run?.logs || [];
  const allLogs    = liveLogs.length
    ? [...storedLogs, ...liveLogs.filter((e) => !storedLogs.some((s) => s.id === e.id))]
    : storedLogs;
  const isStreaming = liveLogs.length > 0;

  if (!run) {
    // Show only the live log stream while the run detail hasn't loaded yet
    if (allLogs.length > 0) {
      return (
        <div className="mx-auto flex max-w-[1180px] flex-col gap-4">
          <EventLog logs={allLogs} isLive={isStreaming} />
        </div>
      );
    }
    return (
      <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 text-center">
        <div className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--color-info)]" />
        <p className="text-[var(--text-sm)] text-[var(--color-text-soft)]">Waiting for run to start…</p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-mono text-[var(--text-sm)] font-semibold text-[var(--color-text)]">{run.id}</h2>
              <StatusBadge status={run.status} />
              <TriggerBadge trigger={run.triggered_by} />
            </div>
            <p className="mt-0.5 text-[10px] text-[var(--color-text-faint)]">
              {new Date(run.started_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { label: "Duration", value: run.duration },
            { label: "Cost",     value: `$${run.totals?.total_cost_usd?.toFixed(4) ?? "0.0000"}`, color: "var(--color-success)" },
            { label: "Tokens",   value: run.totals?.total_tokens?.toLocaleString() ?? "0" },
            { label: "Agents",   value: run.token_usage?.length ?? 0 },
          ].map((stat) => (
            <div key={stat.label} className="flex items-center gap-2 rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1">
              <span className="text-[10px] uppercase tracking-wide text-[var(--color-text-faint)]">{stat.label}</span>
              <span className="font-mono text-[var(--text-xs)] font-semibold" style={{ color: stat.color || "var(--color-text)" }}>
                {stat.value}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Timeline */}
      {run.timeline?.length > 0 && (
        <ExecutionTimeline timeline={run.timeline} totalMs={run.totals.total_duration_ms} />
      )}

      {/* Event log (merged with live events) */}
      {allLogs.length > 0 && <EventLog logs={allLogs} isLive={isStreaming} />}

      {/* Agent performance */}
      {run.token_usage?.length > 0 && (
        <AgentPerformance tokenUsage={run.token_usage} totals={run.totals} />
      )}

      {/* Conversation */}
      {run.conversation?.length > 0 && (
        <section
          className="overflow-hidden rounded-xl p-5"
          style={{ border: "1px solid rgba(255,255,255,0.06)", background: "rgba(255,255,255,0.018)" }}
        >
          <h3 className="mb-4 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">
            User ↔ Bot Conversation
          </h3>
          <div className="flex flex-col gap-4">
            {run.conversation.map((message, i) => (
              <ConversationMessage key={`${message.created_at || message.timestamp}-${i}`} message={message} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

// ─── Trigger run form ────────────────────────────────────────────────────────────

function TriggerForm({ workflowId, onTriggerRun }) {
  const [open,    setOpen]    = useState(false);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!message.trim() || loading) return;
    setLoading(true);
    try {
      await onTriggerRun(workflowId, message.trim());
      setMessage("");
      setOpen(false);
    } catch (err) {
      alert(`Failed to trigger run: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  if (!open) {
    return (
      <button
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-[11px] font-semibold uppercase tracking-wide text-black transition hover:opacity-90"
        onClick={() => setOpen(true)}
        style={{ background: "#00d4ff", boxShadow: "0 0 12px rgba(0,212,255,0.3)" }}
        type="button"
      >
        ▶ RUN
      </button>
    );
  }

  return (
    <form className="flex items-center gap-2" onSubmit={submit}>
      <input
        autoFocus
        className="control h-8 min-w-0 px-3 text-[var(--text-xs)]"
        disabled={loading}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="Trigger message…"
        value={message}
      />
      <button
        className="flex h-8 items-center rounded-lg px-3 text-[11px] font-semibold uppercase tracking-wide text-black transition hover:opacity-90 disabled:opacity-40"
        disabled={loading || !message.trim()}
        style={{ background: "#00d4ff" }}
        type="submit"
      >
        {loading ? "…" : "SEND"}
      </button>
      <button
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.10] text-white/40 transition hover:border-white/20 hover:text-white/65"
        onClick={() => setOpen(false)}
        type="button"
      >
        ✕
      </button>
    </form>
  );
}

// ─── Main export ────────────────────────────────────────────────────────────────

export function MonitorScreen({
  workflow,
  runs,
  runDetail,
  selectedRunId,
  onSelectRun,
  onBack,
  onRefreshRuns,
  onTriggerRun,
  agents,   // eslint-disable-line no-unused-vars — kept for future agent name resolution
}) {
  const isLive = workflow?.status === "active";

  // ── SSE live stream ─────────────────────────────────────────────────────────
  const [liveLogs, setLiveLogs] = useState([]);
  const sseCleanupRef = useRef(null);

  useEffect(() => {
    // Clean up any previous SSE connection
    if (sseCleanupRef.current) {
      sseCleanupRef.current();
      sseCleanupRef.current = null;
    }
    setLiveLogs([]);

    if (!selectedRunId || !workflow?.id) return;

    // Only open SSE for "running" runs (status in the runs list)
    const selectedRun = runs.find((r) => r.id === selectedRunId);
    if (selectedRun?.status !== "running") return;

    const cleanup = streamRun(
      workflow.id,
      selectedRunId,
      (event) => {
        setLiveLogs((current) => [...current, event]);
      },
      async () => {
        // Stream closed — reload run list + detail to get final state
        sseCleanupRef.current = null;
        await onRefreshRuns();
        onSelectRun(selectedRunId);
      },
    );

    sseCleanupRef.current = cleanup;
    return () => {
      cleanup?.();
      sseCleanupRef.current = null;
    };
  }, [selectedRunId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Topbar */}
      <header
        className="flex h-[var(--topbar-height)] shrink-0 items-center gap-3 border-b px-[var(--app-shell-padding)]"
        style={{ borderColor: "rgba(255,255,255,0.06)", background: "rgba(0,0,0,0.72)", backdropFilter: "blur(24px)" }}
      >
        <button
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/35 transition hover:bg-white/[0.06] hover:text-white/65"
          onClick={onBack}
          title="Back to workflows"
          type="button"
        >
          <svg fill="none" height="14" viewBox="0 0 14 14" width="14">
            <path d="M9 2L4 7l5 5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
          </svg>
        </button>

        <div className="h-4 w-px shrink-0 bg-white/[0.08]" />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-[var(--text-sm)] font-semibold text-white/80">
              {workflow?.name || "Workflow Monitor"}
            </h1>
            <span className="shrink-0 font-mono text-[10px] uppercase tracking-widest text-white/20">· MONITOR</span>
          </div>
        </div>

        {isLive && (
          <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[rgba(34,197,94,0.22)] bg-[rgba(34,197,94,0.08)] px-2.5 py-1.5">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--color-success)]" style={{ boxShadow: "0 0 5px var(--color-success)" }} />
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--color-success)]">Live</span>
          </div>
        )}

        {/* Trigger Run button (only for active workflows) */}
        {isLive && workflow?.id && onTriggerRun && (
          <TriggerForm workflowId={workflow.id} onTriggerRun={onTriggerRun} />
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden laptop:flex-row">
        {/* Run history sidebar */}
        <aside
          className="max-h-60 shrink-0 overflow-y-auto border-b laptop:max-h-none laptop:w-[var(--run-list-width)] laptop:border-b-0 laptop:border-r"
          style={{ borderColor: "rgba(255,255,255,0.06)", background: "rgba(0,0,0,0.18)" }}
        >
          <div
            className="sticky top-0 z-10 flex items-center justify-between border-b px-3 py-2.5"
            style={{ borderColor: "rgba(255,255,255,0.05)", background: "rgba(0,0,0,0.45)", backdropFilter: "blur(12px)" }}
          >
            <h2 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">
              RUN HISTORY
            </h2>
            <button
              className="text-[10px] font-semibold uppercase tracking-wide text-white/25 transition hover:text-white/55"
              onClick={onRefreshRuns}
              type="button"
            >
              ↻ REFRESH
            </button>
          </div>
          {runs.length === 0 ? (
            <div className="p-4 text-center text-[var(--text-xs)] text-white/25">
              No runs yet
            </div>
          ) : (
            runs.map((run) => (
              <RunListItem
                isSelected={run.id === selectedRunId}
                key={run.id}
                onSelect={onSelectRun}
                run={run}
              />
            ))
          )}
        </aside>

        {/* Detail panel */}
        <section className="min-h-0 flex-1 overflow-y-auto p-[var(--app-shell-padding)]">
          {selectedRunId ? (
            <RunDetail run={runDetail} liveLogs={liveLogs} />
          ) : (
            <div className="flex min-h-[320px] flex-col items-center justify-center gap-4 text-center">
              <div
                className="flex h-12 w-12 items-center justify-center rounded-2xl border"
                style={{ borderColor: "rgba(255,255,255,0.07)", background: "rgba(255,255,255,0.025)" }}
              >
                <svg fill="none" height="24" viewBox="0 0 24 24" width="24">
                  <rect height="14" rx="2" stroke="rgba(255,255,255,0.2)" strokeWidth="1.5" width="18" x="3" y="5" />
                  <path d="M7 9h10M7 13h6" stroke="rgba(255,255,255,0.2)" strokeLinecap="round" strokeWidth="1.5" />
                </svg>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/45">Select a run to inspect</p>
                <p className="mt-1.5 text-[var(--text-xs)] text-white/20">Timeline · logs · tokens · conversation</p>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
