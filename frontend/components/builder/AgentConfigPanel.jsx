import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  providerModels,
  toolOptions,
  getDocuments,
  uploadDocument,
  deleteDocument,
  streamTestAgent,
} from "@/lib/api";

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

function getWorkflowDefault(workflowDefaults, provider) {
  return (workflowDefaults || []).find((item) => item.provider === provider);
}

function defaultModelForProvider(workflowDefaults, provider) {
  return getWorkflowDefault(workflowDefaults, provider)?.default_model || providerModels[provider][0];
}

export function AgentConfigPanel({
  agent,
  isOpen,
  onClose,
  onDeleteAgent,
  onSaveAgent,
  workflowDefaults = [],
  workflowId,
}) {
  const [activeTab,    setActiveTab]    = useState("config");
  const [form,         setForm]         = useState(null);
  const [saving,       setSaving]       = useState(false);

  const [docs,         setDocs]         = useState([]);
  const [docsLoading,  setDocsLoading]  = useState(false);
  const [uploading,    setUploading]    = useState(false);
  const fileInputRef = useRef(null);

  const [isChatOpen,   setIsChatOpen]   = useState(false);
  const [chatMessage,  setChatMessage]  = useState("");
  const [chatMessages, setChatMessages] = useState([]);
  const [chatLoading,  setChatLoading]  = useState(false);
  const messagesEndRef = useRef(null);
  const textareaRef    = useRef(null);

  useEffect(() => {
    if (!agent) return;
    setForm({
      ...agent,
      system_prompt:  agent.system_prompt  || "",
      api_key:        agent.api_key        || "",
      tavily_api_key: agent.tavily_api_key || "",
      bot_token:      agent.bot_token      || "",
      guardrails:     agent.guardrails     || "",
      tools:          agent.tools          || [],
      channel:        agent.channel        || "none",
      memory_enabled: Boolean(agent.memory_enabled),
    });
    setActiveTab("config");
    setIsChatOpen(false);
    setChatMessages([]);
    setDocs([]);
  }, [agent]);

  useEffect(() => {
    if (!agent?.id) return;
    setDocsLoading(true);
    getDocuments(agent.id)
      .then(setDocs)
      .catch(console.error)
      .finally(() => setDocsLoading(false));
  }, [agent?.id]);

  // Auto-scroll to bottom whenever messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, chatLoading]);

  // Auto-resize textarea as content grows
  const handleChatInput = useCallback((e) => {
    setChatMessage(e.target.value);
    const el = e.target;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, []);

  if (!isOpen || !agent || !form) return null;

  const hasKB = form.tools.includes("knowledge_base");

  // If KB tab is active but KB tool gets disabled, drop back to config
  const safeTab = activeTab === "upload" && !hasKB ? "config" : activeTab;

  const updateField    = (field, value) => setForm((f) => ({ ...f, [field]: value }));
  const updateProvider = (provider) => setForm((f) => ({ ...f, provider, model: defaultModelForProvider(workflowDefaults, provider) }));
  const toggleTool     = (toolId) => setForm((f) => ({
    ...f,
    tools: f.tools.includes(toolId) ? f.tools.filter((t) => t !== toolId) : [...f.tools, toolId],
  }));

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveAgent(agent.id, { ...form, knowledge_base_enabled: form.tools.includes("knowledge_base") });
    } catch (err) {
      alert(`Failed to save agent: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const doc = await uploadDocument(agent.id, file);
      setDocs((d) => [doc, ...d]);
    } catch (err) {
      alert(`Upload failed: ${err.message}`);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDeleteDoc = async (docId) => {
    try {
      await deleteDocument(agent.id, docId);
      setDocs((d) => d.filter((item) => item.id !== docId));
    } catch (err) {
      alert(`Delete failed: ${err.message}`);
    }
  };

  const openChat = () => {
    setIsChatOpen(true);
    setChatMessages((m) =>
      m.length ? m : [{ role: "agent", content: `Ready to test **${form.name}**. Type a message to run the agent.`, tokens: 0 }],
    );
  };

  const sendTestMessage = async (e) => {
    e.preventDefault();
    if (!chatMessage.trim() || chatLoading) return;
    const userMsg = chatMessage.trim();
    setChatMessage("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    const history = chatMessages
      .filter((msg) => msg.content && !msg.content.startsWith("Ready to test"))
      .map((msg) => ({
        role: msg.role === "agent" ? "assistant" : "user",
        content: msg.content,
      }));
    setChatMessages((m) => [...m, { role: "user", content: userMsg, tokens: 0 }]);
    // Append an empty agent bubble that we'll fill with streaming chunks
    setChatMessages((m) => [...m, { role: "agent", content: "", tokens: 0, streaming: true }]);
    setChatLoading(true);
    try {
      const stream = streamTestAgent(agent.id, userMsg, workflowId, history);
      for await (const event of stream) {
        if (event.type === "chunk") {
          setChatMessages((m) => {
            const updated = [...m];
            const last = updated[updated.length - 1];
            updated[updated.length - 1] = { ...last, content: last.content + event.text };
            return updated;
          });
        } else if (event.type === "error") {
          throw new Error(event.message);
        }
      }
      setChatMessages((m) => {
        const updated = [...m];
        updated[updated.length - 1] = { ...updated[updated.length - 1], streaming: false };
        return updated;
      });
    } catch (err) {
      setChatMessages((m) => {
        const updated = [...m];
        updated[updated.length - 1] = { role: "agent", content: `⚠ Error: ${err.message}`, tokens: 0, streaming: false };
        return updated;
      });
    } finally {
      setChatLoading(false);
    }
  };

  // Tabs: "Upload Files" only shown when KB tool is active
  const tabs = [
    { id: "config", label: "Config" },
    ...(hasKB ? [{ id: "upload", label: "Upload Files" }] : []),
    { id: "test",   label: "Test"   },
  ];

  return (
    <aside
      className="absolute right-0 top-0 z-20 flex h-full flex-col"
      style={{ width: "min(var(--side-panel-width), var(--side-panel-max-width))", borderLeft: "1px solid rgba(255,255,255,0.08)", background: "rgba(8,8,12,0.94)", backdropFilter: "blur(24px)" }}
    >
      {/* Header */}
      <header className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-[14px] font-semibold text-white">{form.name}</h2>
          <p className="text-[12px] text-white/60">Agent Config</p>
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

      {/* Tabs */}
      <div className="shrink-0 border-b border-white/[0.08] px-4 py-2">
        <div className="flex overflow-hidden rounded-lg border border-white/[0.10] bg-white/[0.04] p-0.5">
          {tabs.map((tab) => (
            <button
              className={`flex-1 rounded-md py-1 text-[12px] font-semibold transition ${
                safeTab === tab.id ? "bg-white/[0.10] text-white" : "text-white/55 hover:text-white/80"
              }`}
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              type="button"
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className={`flex min-h-0 flex-1 flex-col px-4 py-3 ${safeTab !== "test" ? "overflow-y-auto" : ""}`}>
        {/* ── Config tab ── */}
        {safeTab === "config" && (
          <div className="space-y-3">
            <label className="block">
              <span className={lbl}>Name</span>
              <input className={inp} onChange={(e) => updateField("name", e.target.value)} value={form.name} />
            </label>

            <label className="block">
              <span className={lbl}>Role</span>
              <input className={inp} onChange={(e) => updateField("role", e.target.value)} value={form.role} />
            </label>

            <label className="block">
              <span className={lbl}>System Prompt</span>
              <textarea className={`${inp} min-h-[88px] resize-y py-2 leading-relaxed`} onChange={(e) => updateField("system_prompt", e.target.value)} value={form.system_prompt} />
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

            {form.tools?.includes("web_search") && (
              <label className="block">
                <span className={lbl}>Tavily API Key</span>
                <input {...secretInputProps} className={inp} onChange={(e) => updateField("tavily_api_key", e.target.value)} placeholder="tvly-xxxxxxxxxxxx" value={form.tavily_api_key || ""} />
                <p className="mt-1 text-[11px] text-white/45">
                  {agent?.has_tavily_api_key ? "Tavily key saved." : "Required for web search. Get your key at tavily.com."}
                </p>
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

          </div>
        )}

        {/* ── Upload Files tab (only when KB tool enabled) ── */}
        {safeTab === "upload" && (
          <div className="space-y-2.5">
            <input accept=".pdf" onChange={handleUpload} ref={fileInputRef} style={{ display: "none" }} type="file" />

            {docsLoading ? (
              <p className="py-4 text-center text-[12px] text-white/60">Loading…</p>
            ) : docs.length === 0 ? (
              <p className="py-4 text-center text-[12px] text-white/60">No documents uploaded yet</p>
            ) : (
              docs.map((doc) => (
                <div
                  className="flex items-center gap-2.5 rounded-lg border px-3 py-2"
                  key={doc.id}
                  style={{ borderColor: "rgba(255,255,255,0.10)", background: "rgba(255,255,255,0.03)" }}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-medium text-white/90">{doc.filename}</p>
                    <p className="text-[12px] text-white/55">{new Date(doc.uploaded_at).toLocaleDateString("en-US")}</p>
                  </div>
                  <span className={`badge ${doc.status === "indexed" ? "badge-success" : doc.status === "failed" ? "badge-danger" : "badge-warning"}`}>
                    {doc.status}
                  </span>
                  <button
                    className="flex h-6 w-6 items-center justify-center rounded text-white/40 transition hover:text-white/80"
                    onClick={() => handleDeleteDoc(doc.id)}
                    title="Delete"
                    type="button"
                  >
                    <svg fill="none" height="9" viewBox="0 0 9 9" width="9">
                      <path d="M1 1l7 7M8 1L1 8" stroke="currentColor" strokeLinecap="round" strokeWidth="1.4" />
                    </svg>
                  </button>
                </div>
              ))
            )}

            <button
              className="flex h-9 w-full items-center justify-center rounded-lg border border-white/[0.12] text-[12px] font-semibold text-white/80 transition hover:border-white/25 hover:text-white disabled:opacity-40"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              type="button"
            >
              {uploading ? "Uploading…" : "+ Upload PDF"}
            </button>
          </div>
        )}

        {/* ── Test tab ── */}
        {safeTab === "test" && (
          <div className="flex h-full flex-col">
            {!isChatOpen ? (
              <button
                className="flex h-9 w-full items-center justify-center rounded-lg text-[12px] font-semibold text-black transition hover:opacity-90"
                onClick={openChat}
                style={{ background: "#00d4ff", boxShadow: "0 0 12px rgba(0,212,255,0.3)" }}
                type="button"
              >
                ▶ Run Test
              </button>
            ) : (
              <div
                className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border"
                style={{ borderColor: "rgba(255,255,255,0.10)", background: "rgba(255,255,255,0.03)" }}
              >
                {/* Chat header */}
                <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-3 py-1.5">
                  <span className="text-[12px] font-semibold text-white/70">Test Chat</span>
                  <button className="text-[12px] text-white/55 transition hover:text-white" onClick={() => setIsChatOpen(false)} type="button">Close</button>
                </div>

                {/* Messages — scrollable */}
                <div className="flex-1 space-y-3 overflow-y-auto p-3">
                  {chatMessages.map((msg, i) => (
                    <div className={msg.role === "user" ? "text-right" : "text-left"} key={`${msg.role}-${i}`}>
                      <div
                        className={`inline-block max-w-[86%] rounded-lg px-3 py-2 text-[12px] leading-relaxed ${
                          msg.role === "user"
                            ? "bg-[var(--color-accent)] text-black"
                            : "border border-white/[0.10] bg-white/[0.04] text-white/85"
                        }`}
                      >
                        {msg.role === "user" ? (
                          <span className="whitespace-pre-wrap">{msg.content}</span>
                        ) : msg.streaming && !msg.content ? (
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
                        ) : (
                          <div className="prose prose-invert prose-sm max-w-none [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-white/[0.06] [&_pre]:p-2 [&_code]:rounded [&_code]:bg-white/[0.08] [&_code]:px-1 [&_p]:mb-1 last:[&_p]:mb-0">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>
                              {msg.content}
                            </ReactMarkdown>
                          </div>
                        )}
                      </div>
                      {msg.tokens > 0 && (
                        <p className="mt-0.5 text-[11px] text-white/40">
                          {msg.tokens} tok{msg.cost ? ` · $${msg.cost.toFixed(5)}` : ""}
                        </p>
                      )}
                    </div>
                  ))}
                  {/* Sentinel for auto-scroll */}
                  <div ref={messagesEndRef} />
                </div>

                {/* Input — pinned to bottom, auto-sizing textarea */}
                <form className="flex shrink-0 gap-2 border-t border-white/[0.08] p-2.5" onSubmit={sendTestMessage}>
                  <textarea
                    ref={textareaRef}
                    className={`${inp} flex-1 resize-none overflow-hidden leading-relaxed`}
                    disabled={chatLoading}
                    onChange={handleChatInput}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        sendTestMessage(e);
                      }
                    }}
                    placeholder="Send a test message (Shift+Enter for newline)"
                    rows={1}
                    value={chatMessage}
                  />
                  <button
                    className="flex shrink-0 items-center self-end rounded-lg px-3 py-1.5 text-[12px] font-semibold text-black transition hover:opacity-90 disabled:opacity-40"
                    disabled={chatLoading}
                    style={{ background: "#00d4ff" }}
                    type="submit"
                  >
                    Send
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </div>

      {safeTab === "config" && (
        <footer className="flex shrink-0 gap-2 border-t border-white/[0.08] px-4 py-3">
          <button
            className="flex h-9 flex-1 items-center justify-center rounded-lg text-[12px] font-semibold text-black transition hover:opacity-90 disabled:opacity-40"
            disabled={saving}
            onClick={handleSave}
            style={{ background: "#00d4ff", boxShadow: "0 0 12px rgba(0,212,255,0.3)" }}
            type="button"
          >
            {saving ? "Saving…" : "Save Changes"}
          </button>
          <button
            className="flex h-9 items-center rounded-lg border px-3 text-[12px] font-semibold transition hover:bg-[rgba(239,68,68,0.1)]"
            onClick={() => onDeleteAgent(agent.id)}
            style={{ borderColor: "rgba(239,68,68,0.25)", color: "var(--color-danger)" }}
            type="button"
          >
            Delete
          </button>
        </footer>
      )}
    </aside>
  );
}
