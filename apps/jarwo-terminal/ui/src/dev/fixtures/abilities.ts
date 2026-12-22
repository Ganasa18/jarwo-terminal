// Setelan › Skill and MCP in the browser preview: a few skills and servers,
// switched in memory (domains/agent/skills.rs and mcp_servers.rs on the PC).
import type { McpServersStatus, SkillsFound, SkillsStatus } from "@domains/agent/api";

const AGENTS = [
  { id: "claude", name: "Claude Code" },
  { id: "codex", name: "Codex" },
  { id: "opencode", name: "OpenCode" },
  { id: "pi", name: "Pi" },
];
const ALL = AGENTS.map((a) => a.id);
const STITCH = "https://github.com/google-labs-code/stitch-skills";

export class SampleAbilities {
  private skills: SkillsStatus = {
    agents: AGENTS,
    skills: [
      { name: "ui-craft", description: "Rules for type, colour, spacing and hierarchy when building UI.", source: "", pack: "", on: [...ALL] },
      { name: "reverse-engineer-anything", description: "Reverse engineer binaries, bundles and runtimes with REA.", source: "", pack: "", on: ["claude"] },
      { name: "typesafe-ai", description: "Typed AI judgments as programming primitives.", source: "", pack: "", on: ["claude", "codex"] },
      { name: "stitch-design", description: "", source: "stitch-skills", pack: "stitch-design", on: [...ALL] },
      { name: "stitch-screens", description: "", source: "stitch-skills", pack: "stitch-design", on: [...ALL] },
      { name: "stitch-react", description: "", source: "stitch-skills", pack: "stitch-to-code", on: [] },
    ],
    sources: [{
      id: "stitch-skills",
      url: STITCH,
      packs: [
        { name: "stitch-design", description: "Design screens in Stitch from a prompt", skills: ["stitch-design", "stitch-screens"] },
        { name: "stitch-to-code", description: "Turn a Stitch design into React", skills: ["stitch-react"] },
      ],
    }],
    errors: [],
  };

  private mcp: McpServersStatus = {
    agents: AGENTS.map((a) => ({ ...a, any: a.id !== "pi" })),
    servers: [
      { name: "jarwo-terminal", builtin: true, target: "jarwo-terminal-hook.exe mcp-design", on: [...ALL], has_key: false },
      { name: "context7", builtin: false, target: "npx -y @upstash/context7-mcp", on: ["claude"], has_key: false },
      { name: "stitch", builtin: false, target: "https://stitch.googleapis.com/mcp", on: ["claude", "codex", "opencode"], has_key: true },
    ],
    errors: [],
  };

  status = async () => this.skills;

  set = async (names: string[], agent: string | null, on: boolean) => {
    const targets = agent ? [agent] : ALL;
    this.skills = {
      ...this.skills,
      skills: this.skills.skills.map((k) => !names.includes(k.name) ? k : { ...k, on: on ? [...new Set([...k.on, ...targets])] : k.on.filter((a) => !targets.includes(a)) }),
    };
    return this.skills;
  };

  check = async (source: string): Promise<SkillsFound> => ({
    id: "skills",
    url: source,
    packs: [{ name: "skills", description: "", skills: [{ name: "example", description: "" }] }],
  });

  install = async () => this.skills;

  removeSource = async (id: string) => {
    this.skills = { ...this.skills, skills: this.skills.skills.filter((k) => k.source !== id), sources: this.skills.sources.filter((s) => s.id !== id) };
    return this.skills;
  };

  servers = async () => this.mcp;

  serverSet = async (name: string, agent: string | null, on: boolean) => {
    const can = this.mcp.agents.filter((a) => a.any || name === "jarwo-terminal").map((a) => a.id);
    const targets = agent ? [agent] : can;
    this.mcp = {
      ...this.mcp,
      servers: this.mcp.servers.map((v) => v.name !== name ? v : { ...v, on: on ? [...new Set([...v.on, ...targets])] : v.on.filter((a) => !targets.includes(a)) }),
    };
    return this.mcp;
  };

  serverAdd = async (name: string, target: string, key: string) => {
    this.mcp = { ...this.mcp, servers: [...this.mcp.servers, { name, builtin: false, target, on: ["claude", "codex", "opencode"], has_key: !!key }] };
    return this.mcp;
  };

  serverRemove = async (name: string) => {
    this.mcp = { ...this.mcp, servers: this.mcp.servers.filter((v) => v.name !== name) };
    return this.mcp;
  };
}
