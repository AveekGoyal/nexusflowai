import { useEffect, useMemo, useRef, useState } from "react";
import { providerModels } from "@/lib/api";

const providerOptions = [
  { id: "openai",    label: "OpenAI"    },
  { id: "anthropic", label: "Anthropic" },
  { id: "gemini",    label: "Gemini"    },
  { id: "groq",      label: "Groq"      },
  { id: "zai",       label: "Z.AI"      },
];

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

function defaultsByProvider(defaults) {
  return new Map((defaults || []).map((item) => [item.provider, item]));
}

function buildForm(defaults) {
  const byProvider = defaultsByProvider(defaults);
  return Object.fromEntries(
    providerOptions.map((provider) => {
      const saved = byProvider.get(provider.id);
      return [
        provider.id,
        {
          api_key: "",
          default_model: saved?.default_model || providerModels[provider.id]?.[0] || "",
        },
      ];
    }),
  );
}

export function WorkflowDefaultsPanel({
  defaults,
  isOpen,
  onApplyToAgents,
  onClearKey,
  onClose,
  onSaveDefault,
  onSaveTelegramToken,
  onClearTelegramToken,
  workflow,
}) {
  const [form, setForm] = useState(() => buildForm(defaults));
  const [savingProvider, setSavingProvider] = useState(null);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState(null);
  const [savedProvider, setSavedProvider] = useState(null);
  const [appliedProvider, setAppliedProvider] = useState(null);
  const panelWasOpen = useRef(false);

  const [telegramToken, setTelegramToken] = useState("");
  const [telegramSaving, setTelegramSaving] = useState(false);
  const [telegramSaved, setTelegramSaved] = useState(false);

  const byProvider = useMemo(() => defaultsByProvider(defaults), [defaults]);

  useEffect(() => {
    if (!isOpen) {
      panelWasOpen.current = false;
      return;
    }
    if (!panelWasOpen.current) {
      // Panel just opened — full reset including api_key fields
      panelWasOpen.current = true;
      setForm(buildForm(defaults));
      setError(null);
      setSavedProvider(null);
      setAppliedProvider(null);
      setTelegramToken("");
      setTelegramSaved(false);
    } else {
      // defaults updated while panel is open (e.g. after save) — preserve typed api_keys
      setForm((current) => {
        const fresh = buildForm(defaults);
        return Object.fromEntries(
          Object.entries(fresh).map(([id, vals]) => [
            id,
            { ...vals, api_key: current[id]?.api_key ?? "" },
          ]),
        );
      });
    }
  }, [defaults, isOpen]);

  if (!isOpen) return null;

  const updateField = (provider, field, value) => {
    setForm((current) => ({
      ...current,
      [provider]: {
        ...current[provider],
        [field]: value,
      },
    }));
  };

  const payloadForProvider = (provider) => {
    const values = form[provider];
    const payload = { default_model: values.default_model || null };
    if (values.api_key.trim()) payload.api_key = values.api_key.trim();
    return payload;
  };

  const save = async (provider) => {
    setSavingProvider(provider);
    setError(null);
    try {
      await onSaveDefault(provider, payloadForProvider(provider));
      setSavedProvider(provider);
      window.setTimeout(() => setSavedProvider(null), 1400);
    } catch (err) {
      setError(err.message || "Failed to save workflow default");
    } finally {
      setSavingProvider(null);
    }
  };

  const clearKey = async (provider) => {
    setSavingProvider(provider);
    setError(null);
    try {
      await onClearKey(provider);
      setSavedProvider(provider);
      window.setTimeout(() => setSavedProvider(null), 1400);
    } catch (err) {
      setError(err.message || "Failed to clear workflow default key");
    } finally {
      setSavingProvider(null);
    }
  };

  const saveTelegramToken = async () => {
    if (!telegramToken.trim()) return;
    setTelegramSaving(true);
    setError(null);
    try {
      await onSaveTelegramToken(telegramToken.trim());
      setTelegramToken("");
      setTelegramSaved(true);
      window.setTimeout(() => setTelegramSaved(false), 1400);
    } catch (err) {
      setError(err.message || "Failed to save Telegram token");
    } finally {
      setTelegramSaving(false);
    }
  };

  const clearTelegramToken = async () => {
    setTelegramSaving(true);
    setError(null);
    try {
      await onClearTelegramToken();
      setTelegramSaved(true);
      window.setTimeout(() => setTelegramSaved(false), 1400);
    } catch (err) {
      setError(err.message || "Failed to clear Telegram token");
    } finally {
      setTelegramSaving(false);
    }
  };

  const applyToAgents = async (provider) => {
    setApplying(true);
    setSavingProvider(provider);
    setError(null);
    try {
      const saved = await onSaveDefault(provider, payloadForProvider(provider));
      await onApplyToAgents(provider, saved);
      setAppliedProvider(provider);
      window.setTimeout(() => setAppliedProvider(null), 1400);
    } catch (err) {
      setError(err.message || "Failed to apply workflow defaults to agents");
    } finally {
      setApplying(false);
      setSavingProvider(null);
    }
  };

  return (
    <aside
      className="absolute right-0 top-0 z-20 flex h-full flex-col"
      style={{ width: "min(var(--side-panel-width), var(--side-panel-max-width))", borderLeft: "1px solid rgba(255,255,255,0.08)", background: "rgba(8,8,12,0.94)", backdropFilter: "blur(24px)" }}
    >
      <header className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-4 py-3">
        <div>
          <h2 className="text-[14px] font-semibold text-white">Workflow Defaults</h2>
          <p className="text-[12px] text-white/60">Default provider keys and models for this workflow</p>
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

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {error && (
          <div className="rounded-lg border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.1)] px-3 py-2 text-[12px] text-red-400">
            {error}
          </div>
        )}

        {providerOptions.map((provider) => {
          const saved = byProvider.get(provider.id);
          const hasKey = Boolean(saved?.has_api_key);
          const isSaving = savingProvider === provider.id;

          return (
            <section
              className="rounded-xl border px-3 py-3"
              key={provider.id}
              style={{ borderColor: "rgba(255,255,255,0.08)", background: "rgba(255,255,255,0.03)" }}
            >
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-[12px] font-semibold text-white/90">{provider.label}</h3>
                  <p className="mt-0.5 text-[11px] text-white/45">
                    {hasKey ? "Workflow key saved" : "No workflow key saved"}
                  </p>
                </div>
                <span
                  className="rounded border px-2 py-1 text-[10px] font-semibold uppercase tracking-wide"
                  style={hasKey
                    ? { borderColor: "rgba(34,197,94,0.28)", color: "var(--color-success)", background: "rgba(34,197,94,0.08)" }
                    : { borderColor: "rgba(255,255,255,0.10)", color: "rgba(255,255,255,0.40)", background: "rgba(255,255,255,0.03)" }}
                >
                  {hasKey ? "Available" : "Missing"}
                </span>
              </div>

              <div className="space-y-2.5">
                <label className="block">
                  <span className={lbl}>Default Model</span>
                  <select
                    className={inp}
                    onChange={(e) => updateField(provider.id, "default_model", e.target.value)}
                    value={form[provider.id]?.default_model || ""}
                  >
                    {(providerModels[provider.id] || []).map((model) => (
                      <option key={model} value={model}>{model}</option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className={lbl}>API Key</span>
                  <input
                    {...secretInputProps}
                    className={inp}
                    onChange={(e) => updateField(provider.id, "api_key", e.target.value)}
                    placeholder={hasKey ? "Saved encrypted - enter a new key to replace" : "Stored encrypted"}
                    value={form[provider.id]?.api_key || ""}
                  />
                </label>

                <div className="flex gap-2 pt-1">
                  <button
                    className="flex h-8 flex-1 items-center justify-center rounded-lg text-[12px] font-semibold text-black transition hover:opacity-90 disabled:opacity-40"
                    disabled={isSaving || applying}
                    onClick={() => save(provider.id)}
                    style={{ background: "#00d4ff", boxShadow: "0 0 12px rgba(0,212,255,0.24)" }}
                    type="button"
                  >
                    {isSaving && !applying ? "Saving..." : savedProvider === provider.id ? "Saved" : "Save"}
                  </button>
                  <button
                    className="flex h-8 flex-1 items-center justify-center rounded-lg border px-3 text-[12px] font-semibold text-[#00d4ff] transition hover:opacity-90 disabled:opacity-40"
                    disabled={isSaving || applying}
                    onClick={() => applyToAgents(provider.id)}
                    style={{ borderColor: "rgba(0,212,255,0.28)", background: "rgba(0,212,255,0.08)" }}
                    type="button"
                  >
                    {applying && isSaving ? "Applying..." : appliedProvider === provider.id ? "Applied" : "Use for All"}
                  </button>
                  <button
                    className="flex h-8 items-center rounded-lg border px-3 text-[12px] font-semibold text-white/60 transition hover:border-white/20 hover:text-white disabled:opacity-35"
                    disabled={isSaving || applying || !hasKey}
                    onClick={() => clearKey(provider.id)}
                    type="button"
                  >
                    Clear Key
                  </button>
                </div>
              </div>
            </section>
          );
        })}

        {/* ── Telegram ── */}
        <section
          className="rounded-xl border px-3 py-3"
          style={{ borderColor: "rgba(255,255,255,0.08)", background: "rgba(255,255,255,0.03)" }}
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-[12px] font-semibold text-white/90">Telegram</h3>
              <p className="mt-0.5 text-[11px] text-white/45">
                {workflow?.has_telegram_bot_token ? "Bot token saved" : "No bot token saved"}
              </p>
            </div>
            <span
              className="rounded border px-2 py-1 text-[10px] font-semibold uppercase tracking-wide"
              style={workflow?.has_telegram_bot_token
                ? { borderColor: "rgba(34,197,94,0.28)", color: "var(--color-success)", background: "rgba(34,197,94,0.08)" }
                : { borderColor: "rgba(255,255,255,0.10)", color: "rgba(255,255,255,0.40)", background: "rgba(255,255,255,0.03)" }}
            >
              {workflow?.has_telegram_bot_token ? "Connected" : "Not set"}
            </span>
          </div>

          <label className="block">
            <span className={lbl}>Bot Token</span>
            <input
              autoComplete="off"
              className={inp}
              onChange={(e) => setTelegramToken(e.target.value)}
              placeholder={workflow?.has_telegram_bot_token ? "Saved — enter new token to replace" : "Paste bot token from @BotFather"}
              style={{ WebkitTextSecurity: "disc" }}
              type="text"
              value={telegramToken}
            />
          </label>

          <div className="flex gap-2 pt-2">
            <button
              className="flex h-8 flex-1 items-center justify-center rounded-lg text-[12px] font-semibold text-black transition hover:opacity-90 disabled:opacity-40"
              disabled={telegramSaving || !telegramToken.trim()}
              onClick={saveTelegramToken}
              style={{ background: "#00d4ff", boxShadow: "0 0 12px rgba(0,212,255,0.24)" }}
              type="button"
            >
              {telegramSaving ? "Saving..." : telegramSaved ? "Saved" : "Save"}
            </button>
            <button
              className="flex h-8 items-center rounded-lg border px-3 text-[12px] font-semibold text-white/60 transition hover:border-white/20 hover:text-white disabled:opacity-35"
              disabled={telegramSaving || !workflow?.has_telegram_bot_token}
              onClick={clearTelegramToken}
              type="button"
            >
              Clear
            </button>
          </div>
        </section>
      </div>
    </aside>
  );
}
