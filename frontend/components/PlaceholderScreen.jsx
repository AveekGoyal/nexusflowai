const viewTitles = {
  builder: "Workflow Builder",
};

export function PlaceholderScreen({ view, workflow, onBack }) {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <section className="surface max-w-xl p-6 text-center">
        <p className="mb-2 text-[var(--text-xs)] font-semibold uppercase tracking-[0.16em] text-[var(--color-text-faint)]">
          {viewTitles[view] || view}
        </p>
        <h1 className="text-[var(--text-lg)] font-semibold text-[var(--color-text)]">
          {workflow?.name || viewTitles[view] || view}
        </h1>
        <p className="mt-3 text-[var(--text-sm)] text-[var(--color-text-soft)]">
          This view is next in the frontend port.
        </p>
        <button className="btn mt-5" onClick={onBack} type="button">
          Back to Workflows
        </button>
      </section>
    </main>
  );
}
