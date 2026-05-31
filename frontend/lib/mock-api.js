import workflows from "@/mock/workflows.json";
import workflowDetail from "@/mock/workflow_detail.json";
import agents from "@/mock/agents.json";
import agentDetail from "@/mock/agent_detail.json";
import documents from "@/mock/documents.json";
import templates from "@/mock/templates.json";
import runs from "@/mock/runs.json";
import runDetail from "@/mock/run_detail.json";

const clone = (value) => JSON.parse(JSON.stringify(value));

export const mockApi = {
  getWorkflows: async () => clone(workflows),
  getWorkflow: async () => clone(workflowDetail),
  getAgents: async () => clone(agents),
  getAgent: async () => clone(agentDetail),
  getDocuments: async () => clone(documents),
  getTemplates: async () => clone(templates),
  getRuns: async () => clone(runs),
  getRunDetail: async () => clone(runDetail),
};

export const providerModels = {
  openai: ["gpt-4o", "gpt-4o-mini"],
  anthropic: ["claude-sonnet-4-5", "claude-haiku"],
  gemini: ["gemini-1.5-pro", "gemini-1.5-flash"],
  groq: ["llama-3.1-70b"],
};

export const toolOptions = [
  { id: "web_search", label: "Web Search" },
  { id: "pdf_parser", label: "PDF Parser" },
  { id: "knowledge_base", label: "Knowledge Base" },
  { id: "calculator", label: "Calculator" },
];
