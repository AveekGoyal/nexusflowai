/**
 * @fileoverview JSDoc type definitions for AgentFlow.
 *
 * These are the NORMALIZED frontend shapes — not the raw backend responses.
 * The api.js layer transforms backend fields (e.g. is_active → status) before
 * returning them, so components always see these shapes.
 */

// ─── Graph ────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} GraphNode
 * @property {string}   id         - Node identifier used to wire edges
 * @property {string}   agent_id   - FK → agents table
 * @property {{ x: number, y: number }} position
 * @property {string[]} [wait_for] - Node IDs this node must wait for (fan-in)
 */

/**
 * @typedef {Object} EdgeCondition
 * @property {"always"|"output_contains"|"output_not_contains"|"agent_failed"} type
 * @property {string} [value] - Required when type is output_contains / output_not_contains
 */

/**
 * @typedef {Object} GraphEdge
 * @property {string}        id
 * @property {string}        from
 * @property {string}        to
 * @property {EdgeCondition} condition
 * @property {"sequential"|"parallel"} execution
 */

/**
 * @typedef {Object} GraphDefinition
 * @property {string|null} entry_node
 * @property {GraphNode[]} nodes
 * @property {GraphEdge[]} edges
 */

// ─── Agent ────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} Agent
 * @property {string}      id
 * @property {string}      name
 * @property {string}      role
 * @property {string}      system_prompt
 * @property {string}      provider          - "openai" | "anthropic" | "gemini" | "groq"
 * @property {string}      model
 * @property {string}      api_key           - always "********" from GET responses
 * @property {string[]}    tools
 * @property {string}      channel           - "none" | "telegram"
 * @property {string|null} bot_token         - masked or null
 * @property {boolean}     memory_enabled
 * @property {string|null} guardrails
 * @property {boolean}     knowledge_base_enabled
 * @property {string}      created_at        - ISO 8601
 * @property {string}      updated_at        - ISO 8601
 */

/**
 * @typedef {Object} AgentTestResult
 * @property {string} response
 * @property {number} tokens_used
 * @property {number} cost
 * @property {string} model
 */

// ─── Workflow ─────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} Workflow
 * @property {string}          id
 * @property {string}          name
 * @property {string|null}     description
 * @property {"active"|"inactive"} status  - normalized from is_active
 * @property {boolean}         is_active
 * @property {number}          agent_count - derived from graph_definition.nodes.length
 * @property {GraphDefinition} graph_definition
 * @property {string}          created_at
 * @property {string}          updated_at
 */

/**
 * @typedef {Object} WorkflowProviderDefault
 * @property {string}      id
 * @property {string}      workflow_id
 * @property {string}      provider
 * @property {string|null} api_key      - masked when present
 * @property {boolean}     has_api_key
 * @property {string|null} default_model
 * @property {string}      created_at
 * @property {string}      updated_at
 */

// ─── Template ─────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} Template
 * @property {string}          id
 * @property {string}          name
 * @property {string|null}     description
 * @property {GraphDefinition} graph_definition
 * @property {boolean}         is_system
 * @property {number}          agent_count  - derived from graph_definition.nodes.length
 * @property {string}          created_at
 */

/**
 * @typedef {Object} TemplateCollection
 * @property {Template[]} builtin
 * @property {Template[]} user
 */

// ─── Documents ────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} Document
 * @property {string} id
 * @property {string} agent_id
 * @property {string} filename
 * @property {string} file_path
 * @property {"indexing"|"indexed"|"failed"} status
 * @property {string} uploaded_at  - ISO 8601
 */

// ─── Runs ─────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} WorkflowRun
 * @property {string}      id
 * @property {string}      workflow_id
 * @property {"running"|"completed"|"failed"} status
 * @property {string}      triggered_by  - "telegram" | "manual"
 * @property {string}      started_at    - ISO 8601
 * @property {string|null} ended_at      - ISO 8601 or null if still running
 * @property {string}      duration      - computed, e.g. "2m 16s" or "running"
 */

/**
 * @typedef {Object} Message
 * @property {string}      id
 * @property {string}      workflow_run_id
 * @property {string|null} agent_id
 * @property {"user"|"agent"|"system"} role
 * @property {string}      content
 * @property {number}      tokens_used
 * @property {number}      cost
 * @property {string}      created_at
 */

/**
 * @typedef {Object} TimelineEntry
 * @property {string}  agent
 * @property {"sequential"|"parallel"} type
 * @property {number}  started_ms
 * @property {number}  ended_ms
 */

/**
 * @typedef {Object} LogEvent
 * @property {string}      id
 * @property {string}      type   - workflow_started | agent_started | tool_called | agent_completed | agent_failed | workflow_completed | workflow_failed | stream_closed
 * @property {string}      ts     - ISO 8601 timestamp
 * @property {string}      [agent_name]
 * @property {string}      [node_id]
 * @property {string}      [model]
 * @property {string}      [tool]
 * @property {number}      [tokens]
 * @property {number}      [cost]
 * @property {string}      [output_preview]
 * @property {string}      [error]
 * @property {string}      [message]  - human-readable label derived for display
 */

/**
 * @typedef {Object} RunDetail
 * @property {string}          id
 * @property {string}          workflow_id
 * @property {"running"|"completed"|"failed"} status
 * @property {string}          triggered_by
 * @property {string}          started_at
 * @property {string|null}     ended_at
 * @property {string}          duration
 * @property {Message[]}       messages
 * @property {LogEvent[]}      logs       - derived from messages for completed runs; streamed live during runs
 * @property {TimelineEntry[]} timeline   - derived from message timestamps
 */
