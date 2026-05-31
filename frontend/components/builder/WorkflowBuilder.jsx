"use client";

import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgentConfigPanel } from "@/components/builder/AgentConfigPanel";
import { ConditionConfigPanel } from "@/components/builder/ConditionConfigPanel";
import { CreateAgentPanel } from "@/components/builder/CreateAgentPanel";
import { WorkflowDefaultsPanel } from "@/components/builder/WorkflowDefaultsPanel";
import { WorkflowRunView } from "@/components/builder/WorkflowRunView";
import { applyWorkflowDefaultToAgents, clearWorkflowDefaultKey, clearWorkflowTelegramToken, getWorkflowDefaults, saveWorkflowDefault, setWorkflowTelegramToken, toggleWorkflowStatus } from "@/lib/api";

const providerColors = {
  openai:    "var(--provider-openai)",
  anthropic: "var(--provider-anthropic)",
  gemini:    "var(--provider-gemini)",
  groq:      "var(--provider-groq)",
  zai:       "#06b6d4",
};

const toolLabels = {
  web_search: "Web Search",
  pdf_parser: "PDF Parser",
  knowledge_base: "Knowledge Base",
  calculator: "Calculator",
};

function formatCondition(condition) {
  if (!condition || condition.type === "always") return "Always";
  if (condition.type === "output_contains") return `Contains "${condition.value}"`;
  if (condition.type === "output_not_contains") return `Not contains "${condition.value}"`;
  if (condition.type === "agent_failed") return "If agent failed";
  return condition.type;
}

const EDGE_COLOR_SEQ = "#888888";
const EDGE_COLOR_PAR = "#00d4ff";

function getEdgePresentation(condition, execution) {
  const isParallel = execution === "parallel";
  const strokeColor = isParallel ? EDGE_COLOR_PAR : EDGE_COLOR_SEQ;
  return {
    animated: isParallel,
    label: isParallel ? `${formatCondition(condition)} · Parallel` : formatCondition(condition),
    style: { stroke: strokeColor, strokeWidth: 2 },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: strokeColor,   // must be a plain hex — CSS vars don't resolve inside SVG markers
      width: 16,
      height: 16,
    },
    labelStyle: {
      fill: "#cccccc",
      fontSize: 10,
      fontWeight: 700,
    },
    labelBgStyle: {
      fill: "#1a1a1a",
      stroke: "#3a3a3a",
    },
    labelBgPadding: [10, 5],
    labelBgBorderRadius: 12,
  };
}

function AgentNode({ data, selected }) {
  const agent = data.agent;
  const providerColor = providerColors[agent?.provider] || "#555";

  return (
    <article
      className="relative rounded-xl transition-all duration-200"
      style={{
        width: "var(--node-width)",
        minHeight: "var(--node-min-height)",
        border: selected
          ? "1px solid rgba(0,212,255,0.5)"
          : "1px solid rgba(255,255,255,0.07)",
        background: "rgba(255,255,255,0.028)",
        backdropFilter: "blur(20px)",
        boxShadow: selected
          ? "0 0 0 1px rgba(0,212,255,0.25), 0 0 24px rgba(0,212,255,0.14), 0 16px 40px rgba(0,0,0,0.45)"
          : "0 12px 32px rgba(0,0,0,0.38), 0 1px 0 rgba(255,255,255,0.04) inset",
      }}
    >
      {/* Handles sit outside overflow clipping so they render fully on the border */}
      <Handle
        className="!h-3.5 !w-3.5 !border-[rgba(255,255,255,0.22)] !bg-[rgba(20,20,20,0.9)]"
        position={Position.Left}
        type="target"
        style={{ zIndex: 10 }}
      />
      <Handle
        className="!h-3.5 !w-3.5 !border-[rgba(255,255,255,0.22)] !bg-[rgba(20,20,20,0.9)]"
        position={Position.Right}
        type="source"
        style={{ zIndex: 10 }}
      />

      {/* Decorative elements clipped to card bounds */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl">
        {/* Left provider strip */}
        <div
          className="absolute inset-y-0 left-0 w-[3px]"
          style={{ background: providerColor, opacity: 0.85 }}
        />
        {/* Top shimmer */}
        <div
          className="absolute inset-x-0 top-0 h-px"
          style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.10), transparent)" }}
        />
      </div>

      <div className="p-3 pl-5">
        <div className="mb-1.5 min-w-0">
          <h3 className="truncate text-[var(--text-sm)] font-semibold leading-tight text-white/90">
            {agent?.name || data.label}
          </h3>
          <p className="mt-0.5 truncate text-[10px] font-semibold uppercase tracking-[0.07em] text-white/30">
            {agent?.role || "Unconfigured"}
          </p>
        </div>

        <div className="mb-2 h-px bg-white/[0.06]" />

        <div className="mb-2 flex items-center gap-1.5">
          <span className="truncate font-mono text-[var(--text-xs)] text-white/55">
            {agent?.model || "No model"}
          </span>
          <span className="ml-auto shrink-0 text-[10px] font-semibold uppercase tracking-wider text-white/20">
            {agent?.provider || ""}
          </span>
        </div>

        <div className="flex flex-wrap gap-1">
          {(agent?.tools || []).slice(0, 3).map((tool) => (
            <span
              className="rounded border border-[rgba(0,212,255,0.22)] bg-[rgba(0,212,255,0.07)] px-1.5 py-0.5 text-[10px] font-medium text-[#00d4ff]"
              key={tool}
            >
              {toolLabels[tool] || tool}
            </span>
          ))}
          {agent?.channel && agent.channel !== "none" ? (
            <span className="rounded border border-[rgba(96,165,250,0.22)] bg-[rgba(59,130,246,0.08)] px-1.5 py-0.5 text-[10px] font-medium text-[#60a5fa]">
              {agent.channel}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}

const nodeTypes = {
  agent: AgentNode,
};

function buildNodes(graphDefinition, agentsById) {
  return (graphDefinition?.nodes || []).map((node) => {
    const agent = agentsById.get(node.agent_id);

    return {
      id: node.id,
      type: "agent",
      position: node.position || { x: 0, y: 0 },
      data: {
        agent,
        graphNode: node,
        label: node.id,
      },
    };
  });
}

function buildEdges(graphDefinition) {
  return (graphDefinition?.edges || [])
    .filter((edge) => edge.to !== "END")
    .map((edge) => ({
      id: edge.id,
      source: edge.from,
      target: edge.to,
      type: "smoothstep",
      data: {
        condition: edge.condition,
        execution: edge.execution || "sequential",
      },
      ...getEdgePresentation(edge.condition, edge.execution || "sequential"),
    }));
}

function createGraphDefinition(nodes, edges, baseDefinition) {
  const baseNodesById = new Map((baseDefinition?.nodes || []).map((node) => [node.id, node]));

  return {
    entry_node: baseDefinition?.entry_node || nodes[0]?.id || null,
    nodes: nodes.map((node) => ({
      ...(baseNodesById.get(node.id) || {}),
      id: node.id,
      agent_id: node.data?.agent?.id || node.data?.graphNode?.agent_id || "",
      position: node.position,
    })),
    edges: edges.map((edge) => ({
      id: edge.id,
      from: edge.source,
      to: edge.target,
      condition: edge.data?.condition || { type: "always" },
      execution: edge.data?.execution || "sequential",
    })),
  };
}

export function WorkflowBuilder({ workflow, agents, onAgentsUpdated, onBack, onSaveWorkflow, onCreateAgent, onSaveAgent, onDeleteAgent }) {
  const canvasRef = useRef(null);
  const [localAgents, setLocalAgents] = useState(agents);
  const agentsById = useMemo(() => new Map(localAgents.map((agent) => [agent.id, agent])), [localAgents]);

  // Stable reference — only recompute when the workflow object itself changes
  const graphDefinition = useMemo(
    () => workflow?.graph_definition,
    [workflow],
  );

  const prevGraphDefinitionRef = useRef(null);

  // Lazy-initialize from props so React Flow gets nodes + edges on the very first render
  // (avoids the flash of empty canvas that can prevent edge routing from wiring up)
  const [nodes, setNodes] = useState(() =>
    buildNodes(
      workflow?.graph_definition,
      new Map(agents.map((a) => [a.id, a])),
    ),
  );
  const [edges, setEdges] = useState(() =>
    buildEdges(workflow?.graph_definition),
  );

  const [workflowName, setWorkflowName] = useState(workflow?.name || "Untitled Workflow");
  const [isActive, setIsActive] = useState(workflow?.status === "active");
  const [saveState, setSaveState] = useState("idle");
  const [bgVariant, setBgVariant] = useState("dots");
  const [isCreatePanelOpen, setIsCreatePanelOpen] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState(null);
  const [isDefaultsPanelOpen, setIsDefaultsPanelOpen] = useState(false);
  const [workflowDefaults, setWorkflowDefaults] = useState([]);
  const [hasTelegramToken, setHasTelegramToken] = useState(Boolean(workflow?.has_telegram_bot_token));
  const [templateModal, setTemplateModal] = useState({ open: false, name: "", description: "", saved: false });
  const [runMode, setRunMode] = useState(false);

  // Sync when the loaded agents list or active graph definition changes
  useEffect(() => {
    setLocalAgents(agents);
  }, [agents]);

  useEffect(() => {
    if (prevGraphDefinitionRef.current === graphDefinition) return;
    prevGraphDefinitionRef.current = graphDefinition;
    setNodes(buildNodes(graphDefinition, agentsById));
    setEdges(buildEdges(graphDefinition));
    setWorkflowName(workflow?.name || "Untitled Workflow");
    setIsActive(workflow?.status === "active");
  }, [agentsById, graphDefinition]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!workflow?.id) return;
    setHasTelegramToken(Boolean(workflow?.has_telegram_bot_token));
    getWorkflowDefaults(workflow.id)
      .then(setWorkflowDefaults)
      .catch((err) => {
        console.error("Failed to load workflow defaults:", err);
        setWorkflowDefaults([]);
      });
  }, [workflow?.id]);

  const onNodesChange = useCallback((changes) => {
    setNodes((current) => applyNodeChanges(changes, current));
  }, []);

  const onEdgesChange = useCallback((changes) => {
    setEdges((current) => applyEdgeChanges(changes, current));
  }, []);

  const onConnect = useCallback((connection) => {
    const defaultCondition = { type: "always" };
    const defaultExecution = "sequential";
    setEdges((current) =>
      addEdge(
        {
          ...connection,
          id: `edge-${connection.source}-${connection.target}-${Date.now()}`,
          type: "smoothstep",
          data: { condition: defaultCondition, execution: defaultExecution },
          ...getEdgePresentation(defaultCondition, defaultExecution),
        },
        current,
      ),
    );
  }, []);

  const saveGraph = () => {
    const graph = createGraphDefinition(nodes, edges, graphDefinition);
    setSaveState("saved");
    onSaveWorkflow?.({
      ...workflow,
      name: workflowName,
      status: isActive ? "active" : "inactive",
      agent_count: nodes.length,
      updated_at: new Date().toISOString(),
      graph_definition: graph,
    });
    window.setTimeout(() => setSaveState("idle"), 1400);
  };

  const createAgent = async (formData) => {
    try {
      // Call parent handler which hits the real API; returns agent with backend-assigned UUID
      const agent = await onCreateAgent(formData);
      const nodeId = agent.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "") || `agent_${Date.now()}`;
      const uniqueNodeId = nodes.some((node) => node.id === nodeId) ? `${nodeId}_${Date.now()}` : nodeId;
      const nodeX = 80 + nodes.length * 420;
      const nodeY = 200;
      const newNode = {
        id: uniqueNodeId,
        type: "agent",
        position: { x: nodeX, y: nodeY },
        data: {
          agent,
          graphNode: {
            id: uniqueNodeId,
            agent_id: agent.id,
            position: { x: nodeX, y: nodeY },
          },
          label: uniqueNodeId,
        },
      };

      setLocalAgents((current) => [...current, agent]);
      setNodes((current) => [...current, newNode]);
      setIsCreatePanelOpen(false);
      setSelectedAgentId(agent.id);
      setSelectedEdgeId(null);
    } catch (err) {
      alert(`Failed to create agent: ${err.message}`);
    }
  };

  const saveAgent = async (agentId, changes) => {
    try {
      const agent = await onSaveAgent(agentId, changes);
      setLocalAgents((current) => current.map((item) => (item.id === agent.id ? agent : item)));
      setNodes((current) =>
        current.map((node) =>
          node.data?.agent?.id === agent.id
            ? { ...node, data: { ...node.data, agent } }
            : node,
        ),
      );
    } catch (err) {
      alert(`Failed to save agent: ${err.message}`);
    }
  };

  const deleteAgent = async (agentId) => {
    try {
      await onDeleteAgent(agentId);
      const nodeIds = nodes.filter((node) => node.data?.agent?.id === agentId).map((node) => node.id);
      setLocalAgents((current) => current.filter((agent) => agent.id !== agentId));
      setNodes((current) => current.filter((node) => !nodeIds.includes(node.id)));
      setEdges((current) => current.filter((edge) => !nodeIds.includes(edge.source) && !nodeIds.includes(edge.target)));
      setSelectedAgentId(null);
    } catch (err) {
      alert(`Failed to delete agent: ${err.message}`);
    }
  };

  const selectedAgent = localAgents.find((agent) => agent.id === selectedAgentId);
  const selectedEdge = edges.find((edge) => edge.id === selectedEdgeId);

  const openNodeConfig = (_, node) => {
    setSelectedAgentId(node.data?.agent?.id || null);
    setSelectedEdgeId(null);
    setIsCreatePanelOpen(false);
    setIsDefaultsPanelOpen(false);
  };

  const openEdgeConfig = (_, edge) => {
    setSelectedEdgeId(edge.id);
    setSelectedAgentId(null);
    setIsCreatePanelOpen(false);
    setIsDefaultsPanelOpen(false);
  };

  const openCreatePanel = () => {
    setIsCreatePanelOpen(true);
    setIsDefaultsPanelOpen(false);
    setSelectedAgentId(null);
    setSelectedEdgeId(null);
  };

  const openDefaultsPanel = () => {
    setIsDefaultsPanelOpen(true);
    setIsCreatePanelOpen(false);
    setSelectedAgentId(null);
    setSelectedEdgeId(null);
  };

  const saveWorkflowProviderDefault = async (provider, payload) => {
    const saved = await saveWorkflowDefault(workflow.id, provider, payload);
    setWorkflowDefaults((current) => {
      const exists = current.some((item) => item.provider === provider);
      return exists
        ? current.map((item) => (item.provider === provider ? saved : item))
        : [...current, saved];
    });
    return saved;
  };

  const clearWorkflowProviderKey = async (provider) => {
    const saved = await clearWorkflowDefaultKey(workflow.id, provider);
    setWorkflowDefaults((current) => current.map((item) => (item.provider === provider ? saved : item)));
    return saved;
  };

  const applyWorkflowDefaultsToAgents = async (provider) => {
    const updatedAgents = await applyWorkflowDefaultToAgents(workflow.id, provider);
    if (!updatedAgents.length) {
      throw new Error("No agents found in this workflow.");
    }

    const updatedById = new Map(updatedAgents.map((agent) => [agent.id, agent]));
    setLocalAgents((current) => current.map((agent) => updatedById.get(agent.id) || agent));
    setNodes((current) =>
      current.map((node) => {
        const agentId = node.data?.agent?.id;
        const agent = updatedById.get(agentId);
        return agent ? { ...node, data: { ...node.data, agent } } : node;
      }),
    );
    onAgentsUpdated?.(updatedAgents);
  };

  const saveEdge = (edgeId, updates) => {
    setEdges((current) =>
      current.map((edge) =>
        edge.id === edgeId
          ? {
              ...edge,
              data: updates,
              ...getEdgePresentation(updates.condition, updates.execution),
            }
          : edge,
      ),
    );
    setSelectedEdgeId(null);
  };

  const deleteEdge = (edgeId) => {
    setEdges((current) => current.filter((edge) => edge.id !== edgeId));
    setSelectedEdgeId(null);
  };

  const logReactFlowInit = useCallback(() => {
    if (process.env.NODE_ENV === "production") return;

    const rect = canvasRef.current?.getBoundingClientRect();
    console.info("[WorkflowBuilder] React Flow mounted", {
      canvas: rect
        ? {
            width: rect.width,
            height: rect.height,
          }
        : null,
      edges: edges.length,
      nodes: nodes.length,
    });
  }, [edges.length, nodes.length]);

  const logReactFlowError = useCallback((code, message) => {
    if (process.env.NODE_ENV === "production") return;

    console.warn("[WorkflowBuilder] React Flow error", { code, message });
  }, []);

  if (runMode) {
    return (
      <main className="flex min-h-0 flex-1 overflow-hidden">
        <WorkflowRunView
          workflowId={workflow?.id}
          workflowName={workflowName}
          onBack={() => setRunMode(false)}
        />
      </main>
    );
  }

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header
        className="flex min-h-[var(--builder-toolbar-height)] items-center gap-2 border-b px-4"
        style={{ borderColor: "rgba(255,255,255,0.06)", background: "rgba(0,0,0,0.72)", backdropFilter: "blur(24px)" }}
      >
        {/* Back */}
        <button
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/35 transition hover:bg-white/[0.06] hover:text-white/65"
          onClick={onBack}
          title="Back to Workflows"
          type="button"
        >
          <svg fill="none" height="14" viewBox="0 0 14 14" width="14">
            <path d="M9 2L4 7l5 5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
          </svg>
        </button>

        <div className="h-4 w-px shrink-0 bg-white/[0.08]" />

        {/* Workflow name */}
        <input
          className="min-w-0 flex-1 bg-transparent text-[var(--text-sm)] font-semibold text-white/80 placeholder-white/20 focus:outline-none"
          onChange={(event) => setWorkflowName(event.target.value)}
          placeholder="Untitled Workflow"
          value={workflowName}
        />

        <div className="hidden h-4 w-px bg-white/[0.08] tab:block" />

        {/* Canvas background toggle */}
        <div className="hidden overflow-hidden rounded-lg border border-white/[0.08] bg-white/[0.03] tab:flex">
          {[
            { id: "dots", title: "Dots", icon: "·" },
            { id: "lines", title: "Grid", icon: "#" },
            { id: "plain", title: "Plain", icon: "—" },
          ].map(({ id, title, icon }) => (
            <button
              key={id}
              className={`px-3 py-1.5 text-[11px] font-semibold transition ${
                bgVariant === id
                  ? "bg-white/[0.08] text-white/80"
                  : "text-white/25 hover:text-white/50"
              }`}
              onClick={() => setBgVariant(id)}
              title={title}
              type="button"
            >
              {icon}
            </button>
          ))}
        </div>

        {/* + AGENT — primary */}
        <button
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-[11px] font-semibold uppercase tracking-wide text-black transition hover:opacity-90"
          onClick={openCreatePanel}
          style={{ background: "#00d4ff", boxShadow: "0 0 12px rgba(0,212,255,0.3)" }}
          type="button"
        >
          + AGENT
        </button>

        <button
          className="hidden h-8 shrink-0 items-center rounded-lg border border-white/[0.10] px-3.5 text-[11px] font-semibold uppercase tracking-wide text-white/45 transition hover:border-white/20 hover:text-white/75 tab:flex"
          onClick={() => {
          openDefaultsPanel();
          if (workflow?.id) {
            getWorkflowDefaults(workflow.id).then(setWorkflowDefaults).catch(console.error);
          }
        }}
          type="button"
        >
          DEFAULTS
        </button>

        {/* RUN — secondary accent */}
        <button
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3.5 text-[11px] font-semibold uppercase tracking-wide transition hover:opacity-90"
          onClick={() => setRunMode(true)}
          style={{ borderColor: "rgba(0,212,255,0.3)", color: "#00d4ff", background: "rgba(0,212,255,0.08)" }}
          type="button"
          title="Run workflow"
        >
          <svg fill="none" height="10" viewBox="0 0 10 10" width="10">
            <polygon fill="currentColor" points="2,1 9,5 2,9" />
          </svg>
          RUN
        </button>

        {/* SAVE — ghost */}
        <button
          className="flex h-8 shrink-0 items-center rounded-lg border px-3.5 text-[11px] font-semibold uppercase tracking-wide transition"
          onClick={saveGraph}
          style={{
            borderColor: saveState === "saved" ? "rgba(34,197,94,0.35)" : "rgba(255,255,255,0.10)",
            color: saveState === "saved" ? "var(--color-success)" : "rgba(255,255,255,0.55)",
            background: saveState === "saved" ? "rgba(34,197,94,0.08)" : "transparent",
          }}
          type="button"
        >
          {saveState === "saved" ? "SAVED ✓" : "SAVE"}
        </button>

        {/* TEMPLATE — ghost */}
        <button
          className="hidden h-8 shrink-0 items-center rounded-lg border border-white/[0.10] px-3.5 text-[11px] font-semibold uppercase tracking-wide text-white/45 transition hover:border-white/20 hover:text-white/75 tab:flex"
          onClick={() => setTemplateModal({ open: true, name: workflowName, description: "", saved: false })}
          type="button"
        >
          TEMPLATE
        </button>

        {/* ACTIVATE / DEACTIVATE */}
        <button
          className="flex h-8 shrink-0 items-center rounded-lg border px-3.5 text-[11px] font-semibold uppercase tracking-wide transition"
          onClick={async () => {
            const next = !isActive;
            setIsActive(next);
            try {
              await toggleWorkflowStatus(workflow.id, next);
            } catch (err) {
              setIsActive(!next);
            }
          }}
          style={isActive
            ? { borderColor: "rgba(34,197,94,0.3)", background: "rgba(34,197,94,0.1)", color: "var(--color-success)" }
            : { borderColor: "rgba(255,255,255,0.10)", color: "rgba(255,255,255,0.45)" }}
          type="button"
        >
          {isActive ? "● ACTIVE" : "ACTIVATE"}
        </button>
      </header>

      <section className="canvas-shell relative min-h-0 flex-1" ref={canvasRef}>
        <ReactFlow
          colorMode="dark"
          defaultEdgeOptions={{ type: "smoothstep" }}
          edges={edges}
          fitView
          fitViewOptions={{ maxZoom: 0.9 }}
          maxZoom={1.6}
          minZoom={0.25}
          nodeTypes={nodeTypes}
          nodes={nodes}
          onConnect={onConnect}
          onEdgesChange={onEdgesChange}
          onEdgeClick={openEdgeConfig}
          onError={logReactFlowError}
          onInit={logReactFlowInit}
          onNodeClick={openNodeConfig}
          onNodesChange={onNodesChange}
        >
          {bgVariant !== "plain" && (
            <Background
              color={bgVariant === "lines" ? "#454545" : "#606060"}
              gap={28}
              size={bgVariant === "lines" ? 1 : 1.8}
              variant={bgVariant === "lines" ? BackgroundVariant.Lines : BackgroundVariant.Dots}
            />
          )}

          {nodes.length === 0 && (
            <Panel position="top-center">
              <div className="mt-[20vh] flex flex-col items-center gap-5 text-center">
                <div
                  className="flex h-14 w-14 items-center justify-center rounded-2xl border"
                  style={{ borderColor: "rgba(255,255,255,0.07)", background: "rgba(255,255,255,0.025)" }}
                >
                  <svg fill="none" height="28" viewBox="0 0 28 28" width="28">
                    <rect height="10" rx="2" stroke="rgba(255,255,255,0.25)" strokeWidth="1.4" width="8" x="2" y="9" />
                    <rect height="10" rx="2" stroke="rgba(255,255,255,0.25)" strokeWidth="1.4" width="8" x="18" y="9" />
                    <path d="M10 14h8" stroke="rgba(255,255,255,0.25)" strokeLinecap="round" strokeWidth="1.4" />
                    <circle cx="14" cy="14" fill="rgba(255,255,255,0.25)" r="1.5" />
                  </svg>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/50">
                    No agents yet
                  </p>
                  <p className="mt-1.5 text-[var(--text-xs)] text-white/25">
                    Add your first agent to start building the workflow
                  </p>
                </div>
                <button
                  className="flex items-center gap-2 rounded-lg px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-black transition hover:opacity-90"
                  onClick={openCreatePanel}
                  style={{ background: "#00d4ff", boxShadow: "0 0 14px rgba(0,212,255,0.35)" }}
                  type="button"
                >
                  + ADD AGENT
                </button>
              </div>
            </Panel>
          )}
          <MiniMap
            maskColor="rgba(0,0,0,.36)"
            nodeColor="var(--color-surface-3)"
            nodeStrokeColor="var(--color-border-strong)"
            pannable
            zoomable
          />
          <Controls showInteractive={false} />
        </ReactFlow>
        <CreateAgentPanel
          isOpen={isCreatePanelOpen}
          onClose={() => setIsCreatePanelOpen(false)}
          onCreateAgent={createAgent}
          workflowDefaults={workflowDefaults}
        />
        <AgentConfigPanel
          agent={selectedAgent}
          isOpen={Boolean(selectedAgent)}
          onClose={() => setSelectedAgentId(null)}
          onDeleteAgent={deleteAgent}
          onSaveAgent={saveAgent}
          workflowDefaults={workflowDefaults}
          workflowId={workflow?.id}
        />
        <WorkflowDefaultsPanel
          defaults={workflowDefaults}
          isOpen={isDefaultsPanelOpen}
          onApplyToAgents={applyWorkflowDefaultsToAgents}
          onClearKey={clearWorkflowProviderKey}
          onClearTelegramToken={async () => {
            await clearWorkflowTelegramToken(workflow.id);
            setHasTelegramToken(false);
          }}
          onClose={() => setIsDefaultsPanelOpen(false)}
          onSaveDefault={saveWorkflowProviderDefault}
          onSaveTelegramToken={async (token) => {
            await setWorkflowTelegramToken(workflow.id, token);
            setHasTelegramToken(true);
          }}
          workflow={{ ...workflow, has_telegram_bot_token: hasTelegramToken }}
        />
        <ConditionConfigPanel
          edge={selectedEdge}
          isOpen={Boolean(selectedEdge)}
          nodes={nodes}
          onClose={() => setSelectedEdgeId(null)}
          onDeleteEdge={deleteEdge}
          onSaveEdge={saveEdge}
        />
      </section>
      {/* Save as Template modal */}
      {templateModal.open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-sm"
          style={{ background: "rgba(0,0,0,0.72)" }}
          onClick={(e) => e.target === e.currentTarget && setTemplateModal((m) => ({ ...m, open: false }))}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl p-6"
            style={{ border: "1px solid rgba(255,255,255,0.07)", background: "rgba(12,12,18,0.92)", backdropFilter: "blur(24px)", boxShadow: "0 24px 64px rgba(0,0,0,0.6)" }}
          >
            {/* Top shimmer */}
            <div className="absolute inset-x-0 top-0 h-px" style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.08), transparent)" }} />

            <h2 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/80">
              Save as Template
            </h2>
            <p className="mb-5 text-[var(--text-xs)] text-white/35">
              This workflow will be saved to My Templates and can be reused to start new workflows.
            </p>

            <div className="mb-4 flex flex-col gap-1.5">
              <label className="text-[10px] font-semibold uppercase tracking-[0.1em] text-white/40">
                Template name <span className="text-[var(--color-danger)]">*</span>
              </label>
              <input
                autoFocus
                className="control px-3 text-[var(--text-sm)]"
                maxLength={80}
                onChange={(e) => setTemplateModal((m) => ({ ...m, name: e.target.value }))}
                placeholder="e.g. Pitch Deck Analyzer"
                type="text"
                value={templateModal.name}
              />
            </div>

            <div className="mb-6 flex flex-col gap-1.5">
              <label className="text-[10px] font-semibold uppercase tracking-[0.1em] text-white/40">
                Description <span className="text-white/20">(optional)</span>
              </label>
              <textarea
                className="control resize-none px-3 py-2 text-[var(--text-sm)]"
                maxLength={200}
                onChange={(e) => setTemplateModal((m) => ({ ...m, description: e.target.value }))}
                placeholder="What does this workflow do?"
                rows={3}
                value={templateModal.description}
              />
            </div>

            {templateModal.saved ? (
              <div className="flex items-center gap-2 rounded-xl border border-[rgba(34,197,94,0.25)] bg-[rgba(34,197,94,0.1)] px-3 py-2.5 text-[var(--text-sm)] font-semibold text-[var(--color-success)]">
                <svg fill="none" height="16" viewBox="0 0 16 16" width="16">
                  <path d="M3 8l3.5 3.5L13 4.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
                </svg>
                Saved to My Templates
              </div>
            ) : (
              <div className="flex gap-2">
                <button
                  className="flex h-9 flex-1 items-center justify-center rounded-lg border border-white/[0.10] text-[11px] font-semibold uppercase tracking-wide text-white/50 transition hover:border-white/20 hover:text-white/75"
                  onClick={() => setTemplateModal((m) => ({ ...m, open: false }))}
                  type="button"
                >
                  Cancel
                </button>
                <button
                  className="flex h-9 flex-1 items-center justify-center rounded-lg text-[11px] font-semibold uppercase tracking-wide text-black transition hover:opacity-90 disabled:opacity-40"
                  disabled={!templateModal.name.trim()}
                  onClick={() => {
                    const graph = createGraphDefinition(nodes, edges, graphDefinition);
                    onSaveWorkflow?.({
                      ...workflow,
                      _saveAsTemplate: {
                        name: templateModal.name.trim(),
                        description: templateModal.description.trim(),
                        graph_definition: graph,
                        agent_count: nodes.length,
                      },
                    });
                    setTemplateModal((m) => ({ ...m, saved: true }));
                    window.setTimeout(() => setTemplateModal({ open: false, name: "", description: "", saved: false }), 1600);
                  }}
                  style={{ background: "#00d4ff", boxShadow: "0 0 14px rgba(0,212,255,0.3)" }}
                  type="button"
                >
                  SAVE TEMPLATE
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
