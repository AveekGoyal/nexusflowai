function TemplateCard({ template, isUserTemplate = false, onDelete, onUseTemplate }) {
  return (
    <article
      className="relative flex min-h-[240px] flex-col gap-3 overflow-hidden rounded-xl border p-5 transition-all duration-200 hover:-translate-y-[2px]"
      style={{
        borderColor: isUserTemplate ? "rgba(255,255,255,0.07)" : "rgba(0,212,255,0.12)",
        background: "rgba(255,255,255,0.025)",
        backdropFilter: "blur(14px)",
        boxShadow: isUserTemplate
          ? "0 2px 12px rgba(0,0,0,0.35)"
          : "0 0 20px rgba(0,212,255,0.05), 0 2px 12px rgba(0,0,0,0.35)",
      }}
    >
      {/* Top shimmer */}
      <div className="absolute inset-x-0 top-0 h-px" style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.06), transparent)" }} />

      {/* Left accent strip */}
      <div
        className="absolute inset-y-0 left-0 w-[2px]"
        style={{
          background: isUserTemplate
            ? "rgba(255,255,255,0.07)"
            : "linear-gradient(to bottom, transparent, rgba(0,212,255,0.6), transparent)",
          boxShadow: isUserTemplate ? "none" : "0 0 8px rgba(0,212,255,0.4)",
        }}
      />

      {/* Header */}
      <div className="flex items-start justify-between gap-3 pl-1">
        <div className="min-w-0">
          <h2
            className="truncate font-semibold leading-tight text-white/90"
            style={{ fontSize: "var(--text-md)", letterSpacing: "-0.02em" }}
          >
            {template.name}
          </h2>
          <p className="mt-1 font-mono text-[11px] text-white/60">
            {template.agent_count} {template.agent_count === 1 ? "agent" : "agents"}
          </p>
        </div>
        {isUserTemplate
          ? <span className="badge shrink-0 font-mono text-[10px] tracking-wide">MINE</span>
          : <span className="badge badge-info shrink-0 font-mono text-[10px] tracking-wide">BUILT-IN</span>
        }
      </div>

      {/* Description */}
      <p className="flex-1 pl-1 text-[var(--text-sm)] leading-[1.65] text-white/65">
        {template.description}
      </p>

      {/* Tags */}
      {(template.tags || []).length > 0 && (
        <div className="flex flex-wrap gap-1.5 pl-1">
          {template.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium tracking-wide"
              style={{
                borderColor: "rgba(0,212,255,0.2)",
                background: "rgba(0,212,255,0.07)",
                color: "#00d4ff",
              }}
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Saved date */}
      {template.saved_at && (
        <p className="pl-1 font-mono text-[10px] text-white/55">
          Saved {new Date(template.saved_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
        </p>
      )}

      {/* Actions */}
      <div className="mt-1 flex gap-2 pl-1">
        <button
          className="flex flex-1 items-center justify-center rounded-lg px-3 py-2 text-[11px] font-semibold tracking-wide text-black transition-all"
          onClick={() => onUseTemplate(template)}
          style={{
            background: "var(--color-accent)",
            boxShadow: "0 0 10px rgba(0,212,255,0.3)",
            letterSpacing: "0.05em",
          }}
          type="button"
        >
          USE TEMPLATE
        </button>
        {isUserTemplate && (
          <button
            className="rounded-lg border border-white/[0.07] px-3 py-2 text-[11px] font-semibold tracking-wide text-[var(--color-danger)] transition hover:bg-[var(--color-danger-soft)]"
            onClick={() => onDelete(template.id)}
            style={{ letterSpacing: "0.05em" }}
            type="button"
          >
            DELETE
          </button>
        )}
      </div>
    </article>
  );
}

export function TemplatesScreen({ templates, onDeleteTemplate, onUseTemplate }) {
  const builtin = templates?.builtin || [];
  const user    = templates?.user    || [];

  return (
    <main className="flex-1 overflow-y-auto py-8">
      <div className="app-container">

        {/* Page header */}
        <div className="mb-8">
          <h1
            className="font-bold leading-none text-white/90"
            style={{ fontSize: "var(--text-xl)", letterSpacing: "0.1em" }}
          >
            TEMPLATES
          </h1>
          <p className="mt-2 font-mono text-[11px] text-white/60">
            {builtin.length + user.length} available · {user.length} saved by you
          </p>
        </div>

        {/* Built-in */}
        <section className="mb-9">
          <div className="mb-4 flex items-center gap-3">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-white/60">
              Built-in
            </span>
            <div className="h-px flex-1 bg-white/[0.06]" />
            <span className="font-mono text-[10px] text-white/55">{builtin.length}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 tab:grid-cols-2 desktop:grid-cols-3">
            {builtin.map((template) => (
              <TemplateCard key={template.id} onUseTemplate={onUseTemplate} template={template} />
            ))}
          </div>
        </section>

        {/* My Templates */}
        <section>
          <div className="mb-4 flex items-center gap-3">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-white/60">
              My Templates
            </span>
            <div className="h-px flex-1 bg-white/[0.06]" />
            <span className="font-mono text-[10px] text-white/55">{user.length}</span>
          </div>

          {user.length === 0 ? (
            <div
              className="flex min-h-[160px] flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.05] text-center"
              style={{ background: "rgba(255,255,255,0.015)", backdropFilter: "blur(10px)" }}
            >
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-white/55">
                No saved templates yet
              </p>
              <p className="max-w-xs font-mono text-[10px] text-white/50">
                Use "Save as Template" in the builder to store a workflow here
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 tab:grid-cols-2 desktop:grid-cols-3">
              {user.map((template) => (
                <TemplateCard
                  isUserTemplate
                  key={template.id}
                  onDelete={onDeleteTemplate}
                  onUseTemplate={onUseTemplate}
                  template={template}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
