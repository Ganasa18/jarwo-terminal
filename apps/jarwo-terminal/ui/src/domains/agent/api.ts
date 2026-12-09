// The agent CLIs, their plan usage, the MCP server and hooks given to them,
// and Jev (backend: routes/ipc/agents.rs, integrations.rs, domains/jev, settings.rs).
import type { ApiClient } from "@shared/api";
import type { AgentProfile, HooksPlan, HooksStatus, LocalModel, McpStatus, ModelList, Usage } from "@shared/api/types";

/** What the page may know of Jev: never the key. */
export interface JevStatus {
  has_key: boolean;
  cap_tokens: number;
  used_today: number;
  /** "connected", "invalid_key", "rate_limited", "network_error", "provider_error", "untested". */
  status: string;
  base_url?: string;
  /** Design agents may ask jev_putuskan (one switch in Setelan › Model & kunci, for every design). */
  use_in_design: boolean;
}

export interface AgentApi {
  agents(rescan: boolean): Promise<AgentProfile[]>;
  setAgentEnabled(id: string, enabled: boolean): Promise<AgentProfile[]>;
  addAgent(path: string): Promise<AgentProfile[]>;
  localModels(): Promise<LocalModel[]>;
  /** The models a CLI offers its login here; `refresh` asks the CLI again. */
  agentModels(agent: string, refresh: boolean): Promise<ModelList>;
  usage(): Promise<Usage[]>;
  mcpStatus(): Promise<McpStatus>;
  mcpInstall(agent: string, on: boolean): Promise<McpStatus>;
  hooksStatus(): Promise<HooksStatus>;
  hooksPreview(agent: string, install: boolean): Promise<HooksPlan>;
  /** Writes exactly the previewed change; the backup's path ("" = there was no file). */
  hooksApply(agent: string, install: boolean, fingerprint: string): Promise<string>;
  /** Jev, set in Setelan › Model & kunci: whether it can be called; never the key. */
  jevStatus(): Promise<JevStatus>;
  /** Stored encrypted for this Windows user; never read back to the page. */
  jevSaveKey(key: string): Promise<JevStatus>;
  jevRemove(): Promise<JevStatus>;
  /** One small request: is the key accepted. */
  jevTest(): Promise<JevStatus>;
  jevSetCap(cap: number): Promise<JevStatus>;
  jevSetUse(on: boolean): Promise<JevStatus>;
  /** Where Jev is asked (https only); a new address is untested. */
  jevSetUrl(url: string): Promise<JevStatus>;
  /** One Jev choice; null when Jev is off, out of budget or did not answer. */
  jevDecide(question: string, choices: Record<string, string>, context: string): Promise<{ choice: string; confidence: number } | null>;
}

export function createAgentApi(client: ApiClient): AgentApi {
  const call = client.call;
  return {
    agents: (rescan) => call("agents", { rescan }),
    setAgentEnabled: (id, enabled) => call("agent_enabled", { id, enabled }),
    addAgent: (path) => call("agent_add", { path }),
    localModels: () => call("local_models"),
    agentModels: (agent, refresh) => call("agent_models", { agent, refresh }),
    usage: () => call("usage"),
    mcpStatus: () => call("mcp_status"),
    mcpInstall: (agent, on) => call("mcp_install", { agent, on }),
    hooksStatus: () => call("hooks_status"),
    hooksPreview: (agent, install) => call("hooks_preview", { agent, install }),
    hooksApply: (agent, install, fingerprint) => call("hooks_apply", { agent, install, fingerprint }),
    jevStatus: () => call("jev_status", {}),
    jevSaveKey: (key) => call("jev_save_key", { key }),
    jevRemove: () => call("jev_remove", {}),
    jevTest: () => call("jev_test", {}),
    jevSetCap: (cap) => call("jev_set_cap", { cap }),
    jevSetUse: (on) => call("jev_set_use", { on }),
    jevSetUrl: (url) => call("jev_set_url", { url }),
    jevDecide: (question, choices, context) => call("jev_decide", { question, choices, context }),
  };
}
