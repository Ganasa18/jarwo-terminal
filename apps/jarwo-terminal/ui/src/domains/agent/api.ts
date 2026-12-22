// The agent CLIs, their plan usage, the MCP servers, skills and hooks given to them,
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

export type TokenToolId = "rtk" | "ponytail";

/** One of the token savers: whether it can be turned on here, and which CLIs have it. */
export interface TokenTool {
  ready: boolean;
  agents: { id: string; name: string; on: boolean }[];
}

/** Setelan › Hemat token (domains/agent/token_tools.rs). */
export interface TokenToolsStatus {
  rtk: TokenTool;
  ponytail: TokenTool;
  /** Tokens RTK says it saved (its own estimate). */
  saved: number;
  /** Ponytail's level for new sessions: "lite", "full", "ultra" ("off": set by hand). */
  level: string;
  /** What went wrong in this change, per CLI; the others still went through. */
  errors: string[];
}

/** Setelan › Skill (domains/agent/skills.rs): the skills of the CLIs that have them. */
export interface SkillAgent {
  id: string;
  name: string;
}
export interface SkillItem {
  name: string;
  description: string;
  /** The source it came from ("" = it was on this PC). */
  source: string;
  pack: string;
  /** The agents it is on for. */
  on: string[];
}
export interface SkillPack {
  name: string;
  description: string;
  skills: string[];
}
export interface SkillSource {
  id: string;
  url: string;
  packs: SkillPack[];
}
export interface SkillsStatus {
  agents: SkillAgent[];
  skills: SkillItem[];
  sources: SkillSource[];
  /** What could not be done in this change; the rest went through. */
  errors: string[];
}
/** A GitHub link or folder looked at before installing. */
export interface SkillsFound {
  id: string;
  url: string;
  packs: { name: string; description: string; skills: { name: string; description: string }[] }[];
}

/** Setelan › MCP (domains/agent/mcp_servers.rs): every server in the agents' configs. */
export interface McpServersStatus {
  /** `any`: it takes servers other than Jarwo's (Pi does not). */
  agents: { id: string; name: string; any: boolean }[];
  servers: { name: string; builtin: boolean; target: string; on: string[]; has_key: boolean }[];
  errors: string[];
}

export type SafeMode = "off" | "advisory" | "enforce";
export interface SafeReport {
  version: string;
  revision: string;
  status: string;
  code: number | null;
  elapsed_ms: number;
  at: number;
  files: number;
  reused: boolean;
  findings: { rule: string; severity: string; file: string; line: number; observed_before: boolean }[];
}

export interface AgentApi {
  safeMode(): Promise<SafeMode>;
  safeSet(mode: SafeMode): Promise<SafeMode>;
  safeScan(root: string): Promise<SafeReport>;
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
  tokenTools(): Promise<TokenToolsStatus>;
  /** On or off in every agent CLI on this PC; may take a minute. */
  tokenToolSet(tool: TokenToolId, on: boolean): Promise<TokenToolsStatus>;
  ponytailLevelSet(level: string): Promise<TokenToolsStatus>;
  skills(): Promise<SkillsStatus>;
  /** On or off for one agent, or (agent null) for every agent. */
  skillSet(names: string[], agent: string | null, on: boolean): Promise<SkillsStatus>;
  /** Clones a GitHub link (or reads a folder): its packs. */
  skillCheck(source: string): Promise<SkillsFound>;
  skillInstall(source: string, packs: string[]): Promise<SkillsStatus>;
  skillSourceRemove(id: string): Promise<SkillsStatus>;
  mcpServers(): Promise<McpServersStatus>;
  mcpServerSet(name: string, agent: string | null, on: boolean): Promise<McpServersStatus>;
  /** `target`: an https address or a command; `key`: "Header: value" or a bearer key. */
  mcpServerAdd(name: string, target: string, key: string): Promise<McpServersStatus>;
  mcpServerRemove(name: string): Promise<McpServersStatus>;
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
    safeMode: () => call("safe_mode"),
    safeSet: (mode) => call("safe_set", { mode }),
    safeScan: (root) => call("safe_scan", { root }),
    tokenTools: () => call("token_tools"),
    tokenToolSet: (tool, on) => call("token_tool_set", { tool, on }),
    ponytailLevelSet: (level) => call("ponytail_level_set", { level }),
    skills: () => call("skills"),
    skillSet: (names, agent, on) => call("skill_set", { names, agent, on }),
    skillCheck: (source) => call("skill_check", { source }),
    skillInstall: (source, packs) => call("skill_install", { source, packs }),
    skillSourceRemove: (id) => call("skill_source_remove", { id }),
    mcpServers: () => call("mcp_servers"),
    mcpServerSet: (name, agent, on) => call("mcp_server_set", { name, agent, on }),
    mcpServerAdd: (name, target, key) => call("mcp_server_add", { name, target, key }),
    mcpServerRemove: (name) => call("mcp_server_remove", { name }),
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
