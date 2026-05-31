"use client";

import { useEffect, useRef, useState } from "react";
import { StatusBadge, TriggerBadge } from "@/components/common/Badges";

// ── Kebab menu ────────────────────────────────────────────────────────────────

function KebabMenu({ isActive, onToggleStatus, onDelete }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        aria-label="More options"
        className="flex h-6 w-6 items-center justify-center rounded-md text-white/25 transition hover:bg-white/[0.06] hover:text-white/55"
        onClick={() => setOpen((v) => !v)}
        type="button"
      >
        <svg fill="currentColor" height="13" viewBox="0 0 13 13" width="13">
          <circle cx="6.5" cy="2"   r="1.1" />
          <circle cx="6.5" cy="6.5" r="1.1" />
          <circle cx="6.5" cy="11" r="1.1" />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 top-8 z-20 min-w-[152px] overflow-hidden rounded-xl border border-white/[0.08] shadow-[0_12px_36px_rgba(0,0,0,0.55)] backdrop-blur-xl" style={{ background: "rgba(12,12,18,0.9)" }}>
          <button
            className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-[11px] font-medium tracking-wide text-white/60 transition hover:bg-white/[0.05] hover:text-white/90"
            onClick={() => { onToggleStatus(); setOpen(false); }}
            type="button"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${isActive ? "bg-white/30" : "bg-[var(--color-success)]"}`} style={!isActive ? { boxShadow: "0 0 5px var(--color-success)" } : {}} />
            {isActive ? "DEACTIVATE" : "ACTIVATE"}
          </button>

          <div className="mx-3.5 h-px bg-white/[0.06]" />

          <button
            className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-[11px] font-medium tracking-wide text-[var(--color-danger)] transition hover:bg-[var(--color-danger-soft)]"
            onClick={() => { onDelete(); setOpen(false); }}
            type="button"
          >
            <svg fill="none" height="11" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" viewBox="0 0 11 11" width="11">
              <path d="M1.5 2.5h8M4 2.5V1.5h3v1M3.5 2.5v6M7.5 2.5v6M2.5 2.5l.5 6.5h5l.5-6.5" />
            </svg>
            DELETE
          </button>
        </div>
      )}
    </div>
  );
}

// ── Workflow card ─────────────────────────────────────────────────────────────

function WorkflowCard({
  workflow,
  editingId,
  editingName,
  onEditStart,
  onEditingNameChange,
  onEditCommit,
  onOpenBuilder,
  onOpenMonitor,
  onToggleStatus,
  onDelete,
}) {
  const isEditing = editingId === workflow.id;
  const isActive  = workflow.status === "active";

  return (
    <article
      className="relative overflow-hidden rounded-xl border transition-all duration-200 hover:-translate-y-[2px]"
      style={{
        borderColor: isActive ? "rgba(0,212,255,0.14)" : "rgba(255,255,255,0.06)",
        background: "rgba(255,255,255,0.025)",
        backdropFilter: "blur(14px)",
        boxShadow: isActive
          ? "0 0 28px rgba(0,212,255,0.07), 0 2px 12px rgba(0,0,0,0.4)"
          : "0 2px 12px rgba(0,0,0,0.35)",
      }}
      onMouseEnter={(e) => { e.currentTarget.style.boxShadow = isActive ? "0 0 32px rgba(0,212,255,0.12), 0 10px 28px rgba(0,0,0,0.5)" : "0 10px 28px rgba(0,0,0,0.5)"; }}
      onMouseLeave={(e) => { e.currentTarget.style.boxShadow = isActive ? "0 0 28px rgba(0,212,255,0.07), 0 2px 12px rgba(0,0,0,0.4)" : "0 2px 12px rgba(0,0,0,0.35)"; }}
    >
      {/* Left status strip */}
      <div
        className="absolute inset-y-0 left-0 w-[2px]"
        style={{
          background: isActive
            ? "linear-gradient(to bottom, transparent, var(--color-success), transparent)"
            : "rgba(255,255,255,0.07)",
          boxShadow: isActive ? "0 0 8px var(--color-success)" : "none",
        }}
      />

      {/* Top shimmer line */}
      <div className="absolute inset-x-0 top-0 h-px" style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.06), transparent)" }} />

      <div className="px-5 py-4 pl-[1.25rem]">

        {/* Header */}
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            {isEditing ? (
              <input
                autoFocus
                className="control w-full px-2 text-[var(--text-sm)] font-semibold"
                onBlur={onEditCommit}
                onChange={(e) => onEditingNameChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter")  onEditCommit();
                  if (e.key === "Escape") onEditCommit(workflow.name);
                }}
                value={editingName}
              />
            ) : (
              <button
                className="block max-w-full border-0 bg-transparent p-0 text-left leading-tight"
                onDoubleClick={() => onEditStart(workflow)}
                style={{ fontSize: "var(--text-md)", fontWeight: 600, color: "var(--color-text)", letterSpacing: "-0.02em" }}
                title="Double-click to rename"
                type="button"
              >
                <span className="block truncate">{workflow.name}</span>
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <StatusBadge status={workflow.status} />
            <KebabMenu
              isActive={isActive}
              onDelete={() => onDelete(workflow.id)}
              onToggleStatus={() => onToggleStatus(workflow.id)}
            />
          </div>
        </div>

        {/* Meta row */}
        <div className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-white/55">
          <span>{workflow.agent_count ?? 0} agents</span>

          {workflow.last_run && (
            <>
              <span className="text-white/15">·</span>
              <span>{workflow.last_run}</span>
            </>
          )}

          {workflow.triggered_by && workflow.triggered_by !== "none" && (
            <>
              <span className="text-white/15">·</span>
              <TriggerBadge trigger={workflow.triggered_by} />
            </>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          <button
            className="flex flex-1 items-center justify-center rounded-lg px-3 py-1.5 text-[11px] font-semibold tracking-wide text-black transition-all"
            style={{
              background: "var(--color-accent)",
              boxShadow: "0 0 10px rgba(0,212,255,0.3)",
              letterSpacing: "0.04em",
            }}
            onClick={() => onOpenBuilder(workflow)}
            type="button"
          >
            OPEN BUILDER
          </button>
          <button
            className="flex flex-1 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold tracking-wide text-white/60 transition hover:bg-white/[0.07] hover:text-white/90"
            onClick={() => onOpenMonitor(workflow)}
            style={{ letterSpacing: "0.04em" }}
            type="button"
          >
            MONITOR
          </button>
        </div>
      </div>
    </article>
  );
}

// ── Empty state ───────────────────────────────────────────────────────────────

function EmptyState({ onCreateWorkflow, onOpenTemplates }) {
  return (
    <section className="flex min-h-[340px] flex-col items-center justify-center gap-5 text-center">
      <svg fill="none" height="52" opacity="0.3" viewBox="0 0 80 52" width="80">
        <rect height="16" rx="3" stroke="#00d4ff" strokeWidth="1.5" width="18" x="1" y="18" />
        <rect height="12" rx="3" stroke="#818cf8" strokeWidth="1.5" width="18" x="31" y="4" />
        <rect height="12" rx="3" stroke="#818cf8" strokeWidth="1.5" width="18" x="31" y="20" />
        <rect height="12" rx="3" stroke="#818cf8" strokeWidth="1.5" width="18" x="31" y="36" />
        <rect height="16" rx="3" stroke="#00d4ff" strokeWidth="1.5" width="18" x="61" y="18" />
        <line stroke="#444" strokeDasharray="2 2" x1="19" x2="31" y1="26" y2="10" />
        <line stroke="#444" strokeDasharray="2 2" x1="19" x2="31" y1="26" y2="26" />
        <line stroke="#444" strokeDasharray="2 2" x1="19" x2="31" y1="26" y2="42" />
        <line stroke="#444" strokeDasharray="2 2" x1="49" x2="61" y1="10" y2="26" />
        <line stroke="#444" strokeDasharray="2 2" x1="49" x2="61" y1="26" y2="26" />
        <line stroke="#444" strokeDasharray="2 2" x1="49" x2="61" y1="42" y2="26" />
      </svg>

      <div>
        <h2 className="text-[var(--text-md)] font-semibold tracking-wide text-white/50" style={{ letterSpacing: "0.06em" }}>
          NO WORKFLOWS YET
        </h2>
        <p className="mt-1.5 font-mono text-[12px] text-white/25">
          Build one from scratch or start from a template
        </p>
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        <button
          className="rounded-lg px-5 py-2 text-[12px] font-semibold tracking-wide text-black transition-all"
          onClick={onCreateWorkflow}
          style={{ background: "var(--color-accent)", boxShadow: "0 0 14px rgba(0,212,255,0.35)", letterSpacing: "0.05em" }}
          type="button"
        >
          + CREATE WORKFLOW
        </button>
        <button
          className="rounded-lg border border-white/[0.08] bg-white/[0.04] px-5 py-2 text-[12px] font-semibold tracking-wide text-white/55 transition hover:bg-white/[0.07]"
          onClick={onOpenTemplates}
          style={{ letterSpacing: "0.05em" }}
          type="button"
        >
          BROWSE TEMPLATES
        </button>
      </div>
    </section>
  );
}

// ── Home screen ───────────────────────────────────────────────────────────────

export function HomeScreen({
  workflows,
  editingId,
  editingName,
  onEditStart,
  onEditingNameChange,
  onEditCommit,
  onCreateWorkflow,
  onOpenTemplates,
  onOpenBuilder,
  onOpenMonitor,
  onToggleStatus,
  onDelete,
}) {
  const activeCount = workflows.filter((w) => w.status === "active").length;

  return (
    <main className="flex-1 overflow-y-auto py-8">
      <div className="app-container">

        {/* Page header */}
        <div className="mb-8 flex flex-col gap-4 tab:flex-row tab:items-start tab:justify-between">
          <div>
            <h1
              className="font-bold leading-none tracking-[0.12em] text-white/90"
              style={{ fontSize: "var(--text-xl)", letterSpacing: "0.1em" }}
            >
              WORKFLOWS
            </h1>
            {workflows.length > 0 ? (
              <div className="mt-2.5 flex items-center gap-2 font-mono text-[11px]">
                <span className="text-white/50">{workflows.length} total</span>
                <span className="text-white/20">·</span>
                <span className="flex items-center gap-1.5 text-white/50">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: activeCount > 0 ? "var(--color-success)" : "rgba(255,255,255,0.2)", boxShadow: activeCount > 0 ? "0 0 5px var(--color-success)" : "none" }}
                  />
                  {activeCount} active
                </span>
              </div>
            ) : (
              <p className="mt-2 font-mono text-[11px] text-white/35">
                Build and orchestrate multi-agent AI pipelines
              </p>
            )}
          </div>
        </div>

        {/* Cards / empty state */}
        {workflows.length === 0 ? (
          <EmptyState onCreateWorkflow={onCreateWorkflow} onOpenTemplates={onOpenTemplates} />
        ) : (
          <section className="grid grid-cols-1 gap-3 tab:grid-cols-2 desktop:grid-cols-3">
            {workflows.map((workflow) => (
              <WorkflowCard
                key={workflow.id}
                editingId={editingId}
                editingName={editingName}
                onDelete={onDelete}
                onEditCommit={onEditCommit}
                onEditStart={onEditStart}
                onEditingNameChange={onEditingNameChange}
                onOpenBuilder={onOpenBuilder}
                onOpenMonitor={onOpenMonitor}
                onToggleStatus={onToggleStatus}
                workflow={workflow}
              />
            ))}
          </section>
        )}
      </div>
    </main>
  );
}
