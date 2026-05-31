"use client";

import { useEffect, useMemo, useState } from "react";
import { LandingPage } from "@/components/landing/LandingPage";
import { AppShell } from "@/components/AppShell";
import { HomeScreen } from "@/components/HomeScreen";
import { MonitorScreen } from "@/components/MonitorScreen";
import { PlaceholderScreen } from "@/components/PlaceholderScreen";
import { TemplatesScreen } from "@/components/TemplatesScreen";
import { WorkflowBuilder } from "@/components/builder/WorkflowBuilder";
import {
  createWorkflow   as apiCreateWorkflow,
  deleteWorkflow   as apiDeleteWorkflow,
  deleteTemplate   as apiDeleteTemplate,
  getWorkflows,
  getWorkflow,
  getTemplates,
  getAgents,
  getRuns,
  getRunDetail,
  triggerRun,
  toggleWorkflowStatus,
  updateWorkflow,
  saveWorkflowAsTemplate,
  createAgent      as apiCreateAgent,
  updateAgent      as apiUpdateAgent,
  deleteAgent      as apiDeleteAgent,
} from "@/lib/api";

export default function HomePage() {
  const [showLanding, setShowLanding]     = useState(true);

  // ─── Global state ──────────────────────────────────────────────────────────
  const [workflows, setWorkflows]         = useState([]);
  const [templates, setTemplates]         = useState({ builtin: [], user: [] });
  const [agents,    setAgents]            = useState([]);
  const [runs,      setRuns]              = useState([]);
  const [runDetail, setRunDetail]         = useState(null);
  const [selectedRunId,  setSelectedRunId]  = useState(null);
  const [currentView,    setCurrentView]    = useState("home");
  const [selectedWorkflow, setSelectedWorkflow] = useState(null);
  const [editingId,   setEditingId]       = useState(null);
  const [editingName, setEditingName]     = useState("");

  /** agents keyed by id — used for run detail name resolution */
  const agentsById = useMemo(
    () => Object.fromEntries(agents.map((a) => [a.id, a])),
    [agents],
  );

  // ─── Initial load ──────────────────────────────────────────────────────────
  useEffect(() => {
    getWorkflows().then(setWorkflows).catch(console.error);
    getTemplates().then(setTemplates).catch(console.error);
    getAgents().then(setAgents).catch(console.error);
  }, []);

  // ─── Navigation ────────────────────────────────────────────────────────────
  const navigate = (view, workflow = null) => {
    setSelectedWorkflow(workflow);
    setCurrentView(view);
  };

  const openBuilder = async (workflow) => {
    try {
      const full = await getWorkflow(workflow.id);
      navigate("builder", full);
    } catch {
      navigate("builder", workflow);
    }
  };

  const openMonitor = async (workflow) => {
    navigate("monitor", workflow);
    setRuns([]);
    setRunDetail(null);
    setSelectedRunId(null);
    try {
      const data = await getRuns(workflow.id);
      setRuns(data);
      if (data.length > 0) {
        const first = data[0];
        setSelectedRunId(first.id);
        const detail = await getRunDetail(workflow.id, first.id, agents);
        setRunDetail(detail);
      }
    } catch (err) {
      console.error("Failed to load runs:", err);
    }
  };

  // ─── Workflow handlers ─────────────────────────────────────────────────────
  const createWorkflow = async () => {
    try {
      const wf = await apiCreateWorkflow({
        name: `Untitled Workflow ${workflows.length + 1}`,
      });
      setWorkflows((c) => [wf, ...c]);
      navigate("builder", wf);
    } catch (err) {
      alert(`Failed to create workflow: ${err.message}`);
    }
  };

  const saveWorkflow = async (workflow) => {
    // "Save as Template" side-effect
    if (workflow._saveAsTemplate) {
      const { name, description, graph_definition } = workflow._saveAsTemplate;
      try {
        const tpl = await saveWorkflowAsTemplate(workflow.id, { name, description });
        // saveWorkflowAsTemplate returns TemplateRead; add agent_count derived field
        setTemplates((c) => ({
          ...c,
          user: [{ ...tpl, agent_count: graph_definition?.nodes?.length ?? 0 }, ...c.user],
        }));
      } catch (err) {
        alert(`Failed to save template: ${err.message}`);
      }
      return;
    }

    try {
      const updated = await updateWorkflow(workflow.id, {
        name:             workflow.name,
        graph_definition: workflow.graph_definition,
        is_active:        workflow.status === "active",
      });
      setSelectedWorkflow(updated);
      setWorkflows((c) => c.map((w) => (w.id === updated.id ? updated : w)));
    } catch (err) {
      alert(`Failed to save workflow: ${err.message}`);
    }
  };

  const toggleStatus = async (workflowId) => {
    const wf = workflows.find((w) => w.id === workflowId);
    if (!wf) return;
    try {
      const updated = await toggleWorkflowStatus(workflowId, wf.status !== "active");
      setWorkflows((c) => c.map((w) => (w.id === workflowId ? updated : w)));
    } catch (err) {
      alert(`Failed to toggle status: ${err.message}`);
    }
  };

  const deleteWorkflow = async (workflowId) => {
    const wf = workflows.find((w) => w.id === workflowId);
    if (!wf) return;
    if (!window.confirm(`Delete "${wf.name}"?`)) return;
    try {
      await apiDeleteWorkflow(workflowId);
      setWorkflows((c) => c.filter((w) => w.id !== workflowId));
    } catch (err) {
      alert(`Failed to delete workflow: ${err.message}`);
    }
  };

  // ─── Inline rename handlers (Home screen) ─────────────────────────────────
  const startEditing = (workflow) => {
    setEditingId(workflow.id);
    setEditingName(workflow.name);
  };

  const commitEditing = async (fallbackName) => {
    const nextName = typeof fallbackName === "string" ? fallbackName : editingName.trim();
    if (editingId && nextName) {
      try {
        const updated = await updateWorkflow(editingId, { name: nextName });
        setWorkflows((c) => c.map((w) => (w.id === editingId ? updated : w)));
      } catch {
        // revert on failure — already updated optimistically above, no-op is fine
      }
    }
    setEditingId(null);
    setEditingName("");
  };

  // ─── Template handlers ─────────────────────────────────────────────────────
  const useTemplate = async (template) => {
    try {
      const wf = await apiCreateWorkflow({
        name:             template.name,
        graph_definition: template.graph_definition,
      });
      setWorkflows((c) => [wf, ...c]);
      navigate("builder", wf);
    } catch (err) {
      alert(`Failed to create workflow from template: ${err.message}`);
    }
  };

  const deleteTemplate = async (templateId) => {
    const tpl = templates.user.find((t) => t.id === templateId);
    if (!tpl) return;
    if (!window.confirm(`Delete "${tpl.name}"?`)) return;
    try {
      await apiDeleteTemplate(templateId);
      setTemplates((c) => ({ ...c, user: c.user.filter((t) => t.id !== templateId) }));
    } catch (err) {
      alert(`Failed to delete template: ${err.message}`);
    }
  };

  // ─── Agent handlers (called from WorkflowBuilder) ─────────────────────────
  const handleCreateAgent = async (formData) => {
    const agent = await apiCreateAgent({
      ...formData,
      knowledge_base_enabled: formData.tools?.includes("knowledge_base") ?? false,
    });
    setAgents((c) => [...c, agent]);
    return agent;
  };

  const handleSaveAgent = async (agentId, changes) => {
    const agent = await apiUpdateAgent(agentId, {
      ...changes,
      knowledge_base_enabled: changes.tools?.includes("knowledge_base") ?? false,
    });
    setAgents((c) => c.map((a) => (a.id === agentId ? agent : a)));
    return agent;
  };

  const handleDeleteAgent = async (agentId) => {
    await apiDeleteAgent(agentId);
    setAgents((c) => c.filter((a) => a.id !== agentId));
  };

  const handleAgentsUpdated = (updatedAgents) => {
    const updatedById = new Map(updatedAgents.map((agent) => [agent.id, agent]));
    setAgents((current) => current.map((agent) => updatedById.get(agent.id) || agent));
  };

  // ─── Monitor handlers ──────────────────────────────────────────────────────
  const selectRun = async (runId) => {
    setSelectedRunId(runId);
    if (!selectedWorkflow) return;
    try {
      const detail = await getRunDetail(selectedWorkflow.id, runId, agents);
      setRunDetail(detail);
    } catch (err) {
      console.error("Failed to load run detail:", err);
    }
  };

  const refreshRuns = async () => {
    if (!selectedWorkflow) return;
    try {
      const data = await getRuns(selectedWorkflow.id);
      setRuns(data);
    } catch (err) {
      console.error("Failed to refresh runs:", err);
    }
  };

  const handleTriggerRun = async (workflowId, message) => {
    const run = await triggerRun(workflowId, { message });
    setRuns((c) => [run, ...c]);
    setSelectedRunId(run.id);
    setRunDetail(null); // will stream via SSE
    return run;
  };

  // ─── Render ────────────────────────────────────────────────────────────────
  if (showLanding) {
    return <LandingPage onEnter={() => setShowLanding(false)} />;
  }

  return (
    <AppShell
      currentView={currentView}
      onCreateWorkflow={createWorkflow}
      onGoToLanding={() => setShowLanding(true)}
      onNavigate={(view) => navigate(view)}
    >
      {currentView === "home" ? (
        <HomeScreen
          editingId={editingId}
          editingName={editingName}
          onCreateWorkflow={createWorkflow}
          onDelete={deleteWorkflow}
          onEditCommit={commitEditing}
          onEditStart={startEditing}
          onEditingNameChange={setEditingName}
          onOpenBuilder={openBuilder}
          onOpenMonitor={openMonitor}
          onOpenTemplates={() => navigate("templates")}
          onToggleStatus={toggleStatus}
          workflows={workflows}
        />
      ) : currentView === "templates" ? (
        <TemplatesScreen
          onDeleteTemplate={deleteTemplate}
          onUseTemplate={useTemplate}
          templates={templates}
        />
      ) : currentView === "monitor" ? (
        <MonitorScreen
          agents={agents}
          onAgentsUpdated={handleAgentsUpdated}
          onBack={() => navigate("home")}
          onRefreshRuns={refreshRuns}
          onSelectRun={selectRun}
          onTriggerRun={handleTriggerRun}
          runDetail={runDetail}
          runs={runs}
          selectedRunId={selectedRunId}
          workflow={selectedWorkflow}
        />
      ) : currentView === "builder" ? (
        <WorkflowBuilder
          agents={agents}
          onBack={() => { getWorkflows().then(setWorkflows).catch(console.error); navigate("home"); }}
          onCreateAgent={handleCreateAgent}
          onDeleteAgent={handleDeleteAgent}
          onSaveAgent={handleSaveAgent}
          onSaveWorkflow={saveWorkflow}
          workflow={selectedWorkflow}
        />
      ) : (
        <PlaceholderScreen
          onBack={() => navigate("home")}
          view={currentView}
          workflow={selectedWorkflow}
        />
      )}
    </AppShell>
  );
}
