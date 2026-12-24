// What "/" offers in the chat box: the session's agent's own commands, as its
// CLI lists them (descriptions are the CLI's own words), then Jarwo's.
// `tui`: the command opens a picker or panel inside the CLI's screen. A plain
// list to choose from shows in the chat (PICKERS, model/cli-menu.ts); for the
// others the session switches to Terminal once it is sent.
// No DOM.
//
// Read from the installed CLIs: Claude Code 2.1.334, Codex 0.179.0,
// Pi 0.85.1 (dist/core/slash-commands.js), OpenCode 1.19.6.
// shortcut: built-in commands only; a project's own (.claude/commands, skills,
// ~/.codex/prompts) are not listed yet, nor does a CLI update refresh this list.

export interface SlashCommand {
  name: string;
  description: string;
  tui?: boolean;
  /** It only shows something: read from the CLI's screen and shown in the chat (model/cli-screen.ts). */
  view?: boolean;
  /** Jarwo's own command (handled by the app, never sent to the CLI). */
  app?: boolean;
}

/** Commands that open a list the chat can show. */
export const PICKERS = new Set(["model", "permissions", "approvals", "trust"]);

const cmd = (name: string, description: string, tui = false): SlashCommand => ({ name, description, ...(tui ? { tui } : {}) });

const view = (name: string, description: string): SlashCommand => ({ name, description, view: true });

const CLAUDE: SlashCommand[] = [
  cmd("plan", "Turn on plan mode or view the plan", true),
  cmd("model", "Switch model", true),
  cmd("effort", "Set the model's effort level", true),
  view("usage", "Show session cost, plan usage, and activity stats"),
  view("context", "Show what fills the context"),
  cmd("compact", "Free up context by summarizing the conversation so far"),
  cmd("clear", "Start a new session with empty context"),
  cmd("resume", "Resume a previous session", true),
  cmd("rewind", "Go back to an earlier point in the conversation", true),
  cmd("remote-control", "Control this session from your phone or claude.ai/code", true),
  cmd("review", "Review a pull request"),
  cmd("ultrareview", "Find and verify bugs in your branch using a cloud session"),
  cmd("security-review", "Complete a security review of the pending changes"),
  cmd("init", "Initialize a new CLAUDE.md file with codebase documentation"),
  cmd("memory", "Edit CLAUDE.md files and memory settings", true),
  cmd("permissions", "Manage allow and deny rules for tools", true),
  cmd("mcp", "Manage MCP servers", true),
  cmd("hooks", "View hook configurations for tool events", true),
  cmd("agents", "Manage subagents", true),
  cmd("skills", "List available skills", true),
  cmd("plugin", "Manage plugins", true),
  cmd("btw", "Ask a side question without interrupting Claude", true),
  cmd("goal", "Set a goal Claude checks before stopping", true),
  cmd("fork", "Copy this conversation into a new background session and keep working here", true),
  cmd("branch", "Create a branch of the current conversation at this point", true),
  cmd("tasks", "List and manage background tasks", true),
  cmd("schedule", "Create and manage scheduled routines", true),
  cmd("add-dir", "Add a working directory"),
  cmd("cd", "Move this session to a new working directory", true),
  cmd("copy", "Copy the last response to clipboard", true),
  cmd("export", "Export this session to a file or clipboard", true),
  cmd("rename", "Rename this session"),
  view("status", "Show version, account, model, MCP servers, and setup warnings"),
  cmd("config", "Open settings", true),
  cmd("output-style", "Set the output style", true),
  cmd("fast", "Toggle fast mode"),
  cmd("theme", "Change the theme", true),
  cmd("doctor", "Check the installation", true),
  view("help", "Show help and available commands"),
  cmd("feedback", "Send feedback to Anthropic or report a bug", true),
  cmd("login", "Sign in to your Anthropic account", true),
  cmd("logout", "Sign out from your Anthropic account", true),
  cmd("exit", "Exit Claude Code"),
];

const CODEX: SlashCommand[] = [
  cmd("plan", "switch to Plan mode"),
  cmd("model", "choose what model and reasoning effort to use", true),
  cmd("permissions", "choose what Codex is allowed to do", true),
  view("usage", "view account usage or use a usage limit reset"),
  view("status", "show current session configuration and token usage"),
  cmd("compact", "summarize conversation to prevent hitting the context limit"),
  cmd("new", "start a new chat during a conversation"),
  cmd("resume", "resume a saved chat", true),
  cmd("fork", "fork the current chat", true),
  cmd("review", "review my current changes and find issues", true),
  cmd("diff", "show git diff (including untracked files)"),
  cmd("mention", "mention a file", true),
  cmd("init", "create an AGENTS.md file with instructions for Codex"),
  cmd("goal", "set or view the goal for a long-running task"),
  cmd("side", "start a side conversation"),
  cmd("skills", "use skills to improve how Codex performs specific tasks", true),
  cmd("mcp", "list MCP tools; /mcp verbose or /mcp login <name>"),
  cmd("hooks", "view and manage lifecycle hooks", true),
  cmd("rename", "rename the current thread"),
  cmd("copy", "copy the last response or part of it"),
  cmd("export", "export the conversation as markdown"),
  cmd("statusline", "configure which items appear in the status line", true),
  cmd("theme", "choose a syntax highlighting theme", true),
  cmd("experimental", "toggle experimental features", true),
  cmd("feedback", "send logs to maintainer", true),
  cmd("logout", "log out of Codex"),
  cmd("quit", "exit Codex"),
];

const PI: SlashCommand[] = [
  cmd("model", "Select model (opens selector UI)", true),
  cmd("thinking", "Set thinking level", true),
  cmd("scoped-models", "Enable/disable models for Ctrl+P cycling", true),
  cmd("settings", "Open settings menu", true),
  view("session", "Show session info and stats"),
  cmd("compact", "Manually compact the session context"),
  cmd("new", "Start a new session"),
  cmd("resume", "Resume a different session", true),
  cmd("tree", "Navigate session tree (switch branches)", true),
  cmd("fork", "Create a new fork from a previous user message", true),
  cmd("clone", "Duplicate the current session at the current position"),
  cmd("name", "Set session display name"),
  cmd("copy", "Copy last agent message to clipboard"),
  cmd("export", "Export session (HTML default, or specify path: .html/.jsonl)"),
  cmd("import", "Import and resume a session from a JSONL file"),
  cmd("share", "Share session as a secret GitHub gist"),
  cmd("reload", "Reload keybindings, extensions, skills, prompts, themes, and context files"),
  cmd("trust", "Save project trust decision for future sessions"),
  view("hotkeys", "Show all keyboard shortcuts"),
  view("changelog", "Show changelog entries"),
  cmd("login", "Configure provider authentication", true),
  cmd("logout", "Remove provider authentication", true),
  cmd("quit", "Quit pi"),
];

const OPENCODE: SlashCommand[] = [
  cmd("models", "Choose a model", true),
  cmd("agents", "Choose an agent", true),
  cmd("thinking", "Toggle thinking"),
  cmd("new", "Start a new session"),
  cmd("sessions", "Switch to another session", true),
  cmd("compact", "Compact session"),
  cmd("undo", "Undo previous message"),
  cmd("redo", "Redo"),
  cmd("fork", "Fork session"),
  cmd("timeline", "Jump to message", true),
  cmd("rename", "Rename session", true),
  cmd("copy", "Copy session transcript"),
  cmd("export", "Export session transcript"),
  cmd("share", "Share session"),
  cmd("init", "Create or update AGENTS.md"),
  cmd("timestamps", "Toggle timestamps"),
  cmd("themes", "Choose a theme", true),
  cmd("help", "Show help", true),
  cmd("exit", "Exit OpenCode"),
];

/** Jarwo's own: open a tool or a page beside the session. */
const JARWO: SlashCommand[] = [
  { name: "context", description: "Konteks sesi di panel alat", app: true },
  { name: "tasks", description: "Tugas pipeline di panel alat", app: true },
  { name: "diff", description: "Perubahan di panel alat", app: true },
  { name: "files", description: "File workspace di panel alat", app: true },
  { name: "git", description: "Pane Git sesi ini", app: true },
  { name: "handoff", description: "Lanjutkan pekerjaan di agen lain", app: true },
  { name: "qa", description: "Buka halaman QA", app: true },
  { name: "spec", description: "Buka halaman Spec", app: true },
  { name: "design", description: "Buka halaman Desain", app: true },
];

const BY_AGENT: Record<string, SlashCommand[]> = { claude: CLAUDE, codex: CODEX, pi: PI, opencode: OPENCODE };

/** The agent's commands, then Jarwo's (a name both have goes to the agent: Jarwo's is in Ctrl+K). */
export function slashCommands(agent: string): SlashCommand[] {
  const own = BY_AGENT[agent] ?? [];
  const taken = new Set(own.map((c) => c.name));
  return [...own, ...JARWO.filter((c) => !taken.has(c.name))];
}

/** Commands for what is typed after "/": names that start with it first, then names that contain it. */
export function matchSlash(all: SlashCommand[], query: string): SlashCommand[] {
  const q = query.toLowerCase();
  const starts = all.filter((c) => c.name.startsWith(q));
  // Descriptions only from a word's worth of typing: "/re" would match half of them.
  const inside = all.filter((c) => !c.name.startsWith(q) && (c.name.includes(q) || (q.length >= 4 && c.description.toLowerCase().includes(q))));
  return [...starts, ...inside];
}

/** The command a message runs, when it is one ("/model gpt-5" → "model"). */
export function slashOf(text: string): string {
  return /^\/([\w-]+)/.exec(text.trim())?.[1] ?? "";
}
