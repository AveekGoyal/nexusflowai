import { StarCanvas } from "@/components/StarCanvas";

export function AppShell({ currentView, onNavigate, onCreateWorkflow, onGoToLanding, children }) {
  return (
    <div className="app-shell flex flex-col">
      <StarCanvas count={180} seed={42} />

      {/* ── Floating glass navbar ─────────────────────────────────── */}
      <div className="relative z-50 shrink-0 px-4 pt-3 pb-2">
        <header
          className="mx-auto flex w-full items-center gap-4 rounded-2xl border border-white/[0.07] px-5 backdrop-blur-2xl"
          style={{
            maxWidth: "1120px",
            height: "3.125rem",
            background: "rgba(6, 6, 10, 0.72)",
            boxShadow: "0 4px 24px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.04)",
          }}
        >
          {/* Logo */}
          <button
            className="flex shrink-0 items-center gap-2 border-0 bg-transparent p-0 text-left"
            onClick={onGoToLanding}
            type="button"
          >
            <span
              className="flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold text-black"
              style={{
                background: "var(--color-accent)",
                boxShadow: "0 0 12px rgba(0,212,255,0.5)",
              }}
            >
              N
            </span>
            <span className="text-[13px] font-semibold tracking-tight text-white/90">
              Nexus Flow AI
            </span>
          </button>

          {/* Divider */}
          <div className="h-4 w-px shrink-0 bg-white/[0.08]" />

          {/* Nav links */}
          <nav className="flex flex-1 items-center gap-0.5">
            {[
              { label: "Workflows", view: "home"      },
              { label: "Templates", view: "templates" },
            ].map(({ label, view }) => (
              <button
                key={view}
                className="rounded-lg px-3 py-1.5 text-[12px] font-medium tracking-wide transition-colors"
                style={{
                  color: currentView === view
                    ? "var(--color-text)"
                    : "rgba(255,255,255,0.38)",
                  background: currentView === view
                    ? "rgba(255,255,255,0.07)"
                    : "transparent",
                  letterSpacing: "0.04em",
                }}
                onClick={() => onNavigate(view)}
                type="button"
              >
                {label.toUpperCase()}
              </button>
            ))}
          </nav>

          {/* CTA */}
          <button
            className="shrink-0 rounded-lg px-4 py-1.5 text-[12px] font-semibold text-black transition-all"
            style={{
              background: "var(--color-accent)",
              boxShadow: "0 0 14px rgba(0,212,255,0.35)",
              letterSpacing: "0.03em",
            }}
            onClick={onCreateWorkflow}
            type="button"
          >
            + NEW
          </button>
        </header>
      </div>

      {children}
    </div>
  );
}
