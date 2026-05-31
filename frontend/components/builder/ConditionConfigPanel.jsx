import { useEffect, useMemo, useState } from "react";

const conditionOptions = [
  { id: "always",              label: "Always"                    },
  { id: "output_contains",     label: "If output contains"        },
  { id: "output_not_contains", label: "If output does not contain" },
  { id: "agent_failed",        label: "If agent failed"           },
];

const lbl = "mb-1 block text-[12px] font-semibold text-white/80";
const inp = "w-full rounded-lg border border-white/[0.12] bg-white/[0.05] px-2.5 py-1.5 text-[12px] text-white/90 placeholder-white/35 outline-none transition focus:border-[rgba(0,212,255,0.5)] focus:bg-white/[0.07]";

export function ConditionConfigPanel({ edge, nodes, isOpen, onClose, onDeleteEdge, onSaveEdge }) {
  const [conditionType,  setConditionType]  = useState("always");
  const [conditionValue, setConditionValue] = useState("");
  const [execution,      setExecution]      = useState("sequential");

  const targetNode = useMemo(
    () => nodes.find((n) => n.id === edge?.target),
    [edge?.target, nodes],
  );

  useEffect(() => {
    if (!edge) return;
    setConditionType(edge.data?.condition?.type   || "always");
    setConditionValue(edge.data?.condition?.value || "");
    setExecution(edge.data?.execution             || "sequential");
  }, [edge]);

  if (!isOpen || !edge) return null;

  const needsValue = conditionType === "output_contains" || conditionType === "output_not_contains";

  const save = () => {
    onSaveEdge(edge.id, {
      condition: { type: conditionType, ...(needsValue ? { value: conditionValue } : {}) },
      execution,
    });
  };

  const previewText = conditionType === "always"
    ? "Always route to the target agent."
    : conditionType === "agent_failed"
      ? "Route only if the source agent fails."
      : `${conditionOptions.find((o) => o.id === conditionType)?.label} "${conditionValue || "…"}".`;

  return (
    <aside
      className="absolute right-0 top-0 z-20 flex h-full flex-col"
      style={{ width: "min(var(--side-panel-width), var(--side-panel-max-width))", borderLeft: "1px solid rgba(255,255,255,0.08)", background: "rgba(8,8,12,0.94)", backdropFilter: "blur(24px)" }}
    >
      <header className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold text-white">Edge Condition</h2>
          <p className="font-mono text-[12px] text-white/60">
            {edge.source} <span className="text-[var(--color-accent)]">→</span> {edge.target}
          </p>
        </div>
        <button
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white/50 transition hover:bg-white/[0.08] hover:text-white"
          onClick={onClose}
          type="button"
        >
          <svg fill="none" height="10" viewBox="0 0 10 10" width="10">
            <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
          </svg>
        </button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {/* Route display */}
        <div
          className="flex items-center gap-2 rounded-lg border px-3 py-2"
          style={{ borderColor: "rgba(255,255,255,0.10)", background: "rgba(255,255,255,0.03)" }}
        >
          <span className="text-[12px] font-semibold text-white/60">Route</span>
          <span className="rounded border border-white/[0.10] bg-white/[0.05] px-2 py-0.5 font-mono text-[12px] text-white/80">
            {edge.source}
          </span>
          <span className="text-[12px] text-[var(--color-accent)]">→</span>
          <span className="rounded border border-white/[0.10] bg-white/[0.05] px-2 py-0.5 font-mono text-[12px] text-white/80">
            {targetNode?.data?.agent?.name || edge.target}
          </span>
        </div>

        <label className="block">
          <span className={lbl}>Condition Type</span>
          <select className={inp} onChange={(e) => setConditionType(e.target.value)} value={conditionType}>
            {conditionOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </label>

        {needsValue && (
          <label className="block">
            <span className={lbl}>Keyword / Phrase</span>
            <input className={inp} onChange={(e) => setConditionValue(e.target.value)} placeholder="viable" value={conditionValue} />
          </label>
        )}

        <label className="block">
          <span className={lbl}>Execution Mode</span>
          <div className="flex overflow-hidden rounded-lg border border-white/[0.12] bg-white/[0.04]">
            {[{ id: "sequential", label: "Sequential" }, { id: "parallel", label: "Parallel" }].map((opt) => (
              <button
                className={`flex-1 py-1.5 text-[12px] font-semibold transition ${
                  execution === opt.id ? "bg-white/[0.10] text-white" : "text-white/55 hover:text-white/80"
                }`}
                key={opt.id}
                onClick={() => setExecution(opt.id)}
                type="button"
              >
                {opt.label}
              </button>
            ))}
          </div>
        </label>

        <label className="block">
          <span className={lbl}>Target Agent</span>
          <input className={`${inp} cursor-not-allowed opacity-60`} readOnly value={targetNode?.data?.agent?.name || edge.target} />
        </label>

        {/* Preview */}
        <div
          className="rounded-lg border px-3 py-2.5"
          style={{ borderColor: "rgba(255,255,255,0.10)", background: "rgba(255,255,255,0.03)" }}
        >
          <p className="mb-1 text-[12px] font-semibold text-white/70">Preview</p>
          <p className="text-[12px] leading-relaxed text-white/75">
            {previewText} Execution:{" "}
            <span style={{ color: execution === "parallel" ? "#00d4ff" : "rgba(255,255,255,0.85)" }}>
              {execution}
            </span>.
          </p>
        </div>
      </div>

      <footer className="flex shrink-0 gap-2 border-t border-white/[0.08] px-4 py-3">
        <button
          className="flex h-9 flex-1 items-center justify-center rounded-lg text-[12px] font-semibold text-black transition hover:opacity-90"
          onClick={save}
          style={{ background: "#00d4ff", boxShadow: "0 0 12px rgba(0,212,255,0.3)" }}
          type="button"
        >
          Save Condition
        </button>
        <button
          className="flex h-9 items-center rounded-lg border px-3 text-[12px] font-semibold transition hover:bg-[rgba(239,68,68,0.1)]"
          onClick={() => onDeleteEdge(edge.id)}
          style={{ borderColor: "rgba(239,68,68,0.25)", color: "var(--color-danger)" }}
          type="button"
        >
          Delete
        </button>
      </footer>
    </aside>
  );
}
