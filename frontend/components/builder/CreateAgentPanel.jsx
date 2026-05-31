import { useEffect, useState } from "react";
import { providerModels, toolOptions } from "@/lib/api";

const providerOptions = [
  { id: "openai",    label: "OpenAI"    },
  { id: "anthropic", label: "Anthropic" },
  { id: "gemini",    label: "Gemini"    },
  { id: "groq",      label: "Groq"      },
  { id: "zai",       label: "Z.AI"      },
];

const initialForm = {
  name:           "",
  role:           "",
  system_prompt:  "",
  provider:       "openai",
  model:          providerModels.openai[0],
  api_key:        "",
  tavily_api_key: "",
  tools:          [],
  memory_enabled: false,
  channel:        "none",
  bot_token:      "",
};

const lbl = "mb-1 block text-[12px] font-semibold text-white/80";
const inp = "w-full rounded-lg border border-white/[0.12] bg-white/[0.05] px-2.5 py-1.5 text-[12px] text-white/90 placeholder-white/35 outline-none transition focus:border-[rgba(0,212,255,0.5)] focus:bg-white/[0.07]";
const secretInputProps = {
  autoCapitalize: "none",
  autoComplete: "off",
  autoCorrect: "off",
  spellCheck: false,
  style: { WebkitTextSecurity: "disc" },
  type: "text",
};

function getWorkflowDefault(workflowDefaults, provider) {
  return (workflowDefaults || []).find((item) => item.provider === provider);
}

function defaultModelForProvider(workflowDefaults, provider) {
  return getWorkflowDefault(workflowDefaults, provider)?.default_model || providerModels[provider][0];
}

function buildInitialForm(workflowDefaults) {
  return {
    ...initialForm,
    model: defaultModelForProvider(workflowDefaults, initialForm.provider),
  };
}

export function CreateAgentPanel({ isOpen, onClose, onCreateAgent, workflowDefaults = [] }) {
  const [form,    setForm]    = useState(initialForm);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState(null);

  useEffect(() => {
    if (isOpen) { setForm(buildInitialForm(workflowDefaults)); setError(null); }
  }, [isOpen, workflowDefaults]);

  if (!isOpen) return null;

  const updateField    = (field, value) => setForm((f) => ({ ...f, [field]: value }));
  const updateProvider = (provider) => setForm((f) => ({ ...f, provider, model: defaultModelForProvider(workflowDefaults, provider) }));
  const toggleTool     = (toolId) => setForm((f) => ({
    ...f,
    tools: f.tools.includes(toolId) ? f.tools.filter((t) => t !== toolId) : [...f.tools, toolId],
  }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setLoading(true); setError(null);
    try {
      await onCreateAgent({
        name:           form.name.trim(),
        role:           form.role.trim() || "Custom agent",
        system_prompt:  form.system_prompt,
        provider:       form.provider,
        model:          form.model,
        api_key:        form.api_key || null,
        tavily_api_key: form.tavily_api_key || null,
        tools:          form.tools,
        memory_enabled: form.memory_enabled,
        channel:        form.channel,
        bot_token:      form.bot_token || null,
      });
    } catch (err) {
      setError(err.message || "Failed to create agent");
    } finally {
      setLoading(false);
    }
  };

  return (
    <aside
      className="absolute right-0 top-0 z-20 flex h-full flex-col"
      style={{ width: "min(var(--side-panel-width), var(--side-panel-max-width))", borderLeft: "1px solid rgba(255,255,255,0.08)", background: "rgba(8,8,12,0.94)", backdropFilter: "blur(24px)" }}
    >
      <header className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-4 py-3">
        <div>
          <h2 className="text-[14px] font-semibold text-white">Create Agent</h2>
          <p className="text-[12px] text-white/60">Add a configured node to this workflow</p>
        </div>
        <button
          className="flex h-7 w-7 items-center justify-center rounded-md text-white/50 transition hover:bg-white/[0.08] hover:text-white"
          onClick={onClose}
          type="button"
        >
          <svg fill="none" height="10" viewBox="0 0 10 10" width="10">
            <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
          </svg>
        </button>
      </header>

      <form className="flex flex-1 flex-col overflow-hidden" onSubmit={submit}>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {error && (
            <div className="rounded-lg border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.1)] px-3 py-2 text-[12px] text-red-400">
              {error}
            </div>
          )}

          <label className="block">
            <span className={lbl}>Name</span>
            <input className={inp} onChange={(e) => updateField("name", e.target.value)} placeholder="Investor Analyst" required value={form.name} />
          </label>

          <label className="block">
            <span className={lbl}>Role</span>
            <input className={inp} onChange={(e) => updateField("role", e.target.value)} placeholder="Evaluates market and GTM risk" value={form.role} />
          </label>

          <label className="block">
            <span className={lbl}>System Prompt</span>
            <textarea
              className={`${inp} min-h-[88px] resize-y py-2 leading-relaxed`}
              onChange={(e) => updateField("system_prompt", e.target.value)}
              placeholder="You are an expert analyst..."
              value={form.system_prompt}
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className={lbl}>Provider</span>
              <select className={inp} onChange={(e) => updateProvider(e.target.value)} value={form.provider}>
                {providerOptions.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className={lbl}>Model</span>
              <select className={inp} onChange={(e) => updateField("model", e.target.value)} value={form.model}>
                {providerModels[form.provider].map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
          </div>

          <label className="block">
            <span className={lbl}>API Key</span>
            <input {...secretInputProps} className={inp} onChange={(e) => updateField("api_key", e.target.value)} placeholder="Optional agent override" value={form.api_key} />
            <p className="mt-1 text-[11px] text-white/45">
              {form.api_key
                ? "This agent will use its own override key."
                : getWorkflowDefault(workflowDefaults, form.provider)?.has_api_key
                  ? `Using workflow default key for ${form.provider}.`
                  : `No workflow default key saved for ${form.provider}.`}
            </p>
          </label>

          {form.tools.includes("web_search") && (
            <label className="block">
              <span className={lbl}>Tavily API Key</span>
              <input {...secretInputProps} className={inp} onChange={(e) => updateField("tavily_api_key", e.target.value)} placeholder="tvly-xxxxxxxxxxxx" value={form.tavily_api_key} />
              <p className="mt-1 text-[11px] text-white/45">Required for web search. Get your key at tavily.com.</p>
            </label>
          )}

          <fieldset>
            <legend className={`${lbl} mb-2`}>Tools</legend>
            <div className="grid grid-cols-2 gap-2">
              {toolOptions.map((tool) => {
                const active = form.tools.includes(tool.id);
                return (
                  <label
                    className="flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-[12px] font-medium transition"
                    key={tool.id}
                    style={active
                      ? { borderColor: "rgba(0,212,255,0.35)", background: "rgba(0,212,255,0.08)", color: "#00d4ff" }
                      : { borderColor: "rgba(255,255,255,0.12)", background: "rgba(255,255,255,0.03)", color: "rgba(255,255,255,0.75)" }}
                  >
                    <input checked={active} className="accent-[var(--color-accent)]" onChange={() => toggleTool(tool.id)} type="checkbox" />
                    {tool.label}
                  </label>
                );
              })}
            </div>
          </fieldset>

          <label
            className="flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-2"
            style={{ borderColor: "rgba(255,255,255,0.12)", background: "rgba(255,255,255,0.03)" }}
          >
            <span className="text-[12px] font-medium text-white/80">Memory</span>
            <input checked={form.memory_enabled} className="accent-[var(--color-accent)]" onChange={(e) => updateField("memory_enabled", e.target.checked)} type="checkbox" />
          </label>

          <label className="block">
            <span className={lbl}>Channel</span>
            <select className={inp} onChange={(e) => updateField("channel", e.target.value)} value={form.channel}>
              <option value="none">None</option>
              <option value="telegram">Telegram</option>
            </select>
          </label>

          {form.channel === "telegram" && (
            <label className="block">
              <span className={lbl}>Bot Token</span>
              <input {...secretInputProps} className={inp} onChange={(e) => updateField("bot_token", e.target.value)} placeholder="BotFather token" value={form.bot_token} />
            </label>
          )}
        </div>

        <footer className="flex shrink-0 gap-2 border-t border-white/[0.08] px-4 py-3">
          <button
            className="flex h-8 flex-1 items-center justify-center rounded-lg text-[12px] font-semibold text-black transition hover:opacity-90 disabled:opacity-40"
            disabled={loading}
            style={{ background: "#00d4ff", boxShadow: "0 0 12px rgba(0,212,255,0.3)" }}
            type="submit"
          >
            {loading ? "Creating…" : "Add to Canvas"}
          </button>
          <button
            className="flex h-8 items-center rounded-lg border border-white/[0.12] px-3 text-[12px] font-semibold text-white/70 transition hover:border-white/20 hover:text-white"
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
        </footer>
      </form>
    </aside>
  );
}
