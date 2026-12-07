// Reading a conversation's tool steps for the Chat view and the Agen view:
// what each step did in one line, the plan, the files written, the shell
// commands and the sub-agents. Tool inputs are the CLI's own JSON (Claude
// Code, Codex, Pi, OpenCode), capped at 2 KB by Buddy, so a cut-off input
// falls back to its raw text.
import type { ChatItem } from "@shared/api/types";

export type ToolItem = Extract<ChatItem, { k: "tool" }>;

export interface Step {
  /** Short verb: read, edit, bash, grep, agent, web, or the tool's name. */
  verb: string;
  /** Path, command or pattern. */
  target: string;
  kind: "file" | "shell" | "search" | "agent" | "look" | "other";
}

export interface Todo {
  text: string;
  state: "done" | "doing" | "todo";
}

const FILE_READ = new Set(["read", "view", "read_file", "notebookread"]);
const FILE_WRITE = new Set(["write", "edit", "multiedit", "notebookedit", "apply_patch", "write_file", "edit_file", "patch"]);
const SHELL = new Set(["bash", "powershell", "shell", "exec_command", "local_shell", "run_command", "bashoutput"]);
const SEARCH = new Set(["grep", "glob", "search", "find", "ls", "list"]);
const AGENT = new Set(["task", "agent", "subagent"]);
const PLAN = new Set(["todowrite", "update_plan", "todo_write", "todoread"]);

export function parseInput(text: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (v: unknown): string => (typeof v === "string" ? v : Array.isArray(v) ? v.filter((x) => typeof x === "string").join(" ") : "");

/** Codex wraps commands as ["bash", "-lc", "…"]: the script is what counts. */
function command(v: unknown): string {
  if (Array.isArray(v) && v.length === 3 && /^(ba|z)?sh$|powershell|pwsh/.test(String(v[0])) && /^-l?c$|^-Command$/i.test(String(v[1]))) return String(v[2]);
  return str(v);
}

export function isPlan(item: ToolItem): boolean {
  return PLAN.has(item.name.toLowerCase());
}

/** Buddy's design tools (jarwo-terminal-hook mcp-design), whatever prefix the CLI gives them. */
function lookTool(name: string): string {
  return ["lihat_halaman", "info_elemen", "daftar_halaman"].find((t) => name.toLowerCase().endsWith(t)) ?? "";
}

/** The capture a lihat_halaman result names ("tangkapan: <path>"). */
export function shotOf(result: string): string {
  return result.match(/^tangkapan: (.+)$/m)?.[1].trim() ?? "";
}

export function step(item: ToolItem): Step {
  const name = item.name.toLowerCase();
  const input = parseInput(item.text);
  const pick = (...keys: string[]) => keys.map((k) => str(input?.[k])).find(Boolean) ?? "";
  const look = lookTool(name);
  if (look) {
    const width = input?.lebar ? ` · ${input.lebar}px` : "";
    return { verb: look, target: [pick("file"), pick("selector")].filter(Boolean).join("  ") + width || "page", kind: "look" };
  }
  if (SHELL.has(name)) return { verb: "bash", target: command(input?.command ?? input?.cmd) || item.text, kind: "shell" };
  if (name === "exec") return { verb: "Jalankan alat", target: pick("description", "code") || item.text, kind: "other" };
  if (name === "wait") return { verb: "Tunggu hasil", target: pick("cell_id"), kind: "other" };
  if (AGENT.has(name)) return { verb: "agent", target: pick("description", "subagent_type", "prompt") || item.text, kind: "agent" };
  if (name === "apply_patch" || name === "patch") return { verb: "edit", target: patchFiles(item.text).join(", ") || "patch", kind: "file" };
  if (FILE_READ.has(name) || FILE_WRITE.has(name)) {
    return { verb: FILE_READ.has(name) ? "read" : name === "write" || name === "write_file" ? "write" : "edit", target: pick("file_path", "path", "notebook_path", "filePath") || item.text, kind: "file" };
  }
  if (SEARCH.has(name)) return { verb: name === "glob" || name === "ls" ? name : "grep", target: [pick("pattern", "query"), pick("path")].filter(Boolean).join("  ") || item.text, kind: "search" };
  if (name.startsWith("web")) return { verb: "web", target: pick("url", "query") || item.text, kind: "other" };
  return { verb: item.name, target: input ? pick("description", "file_path", "path", "url", "query", "command") : item.text, kind: "other" };
}

function patchFiles(text: string): string[] {
  const raw = parseInput(text);
  const body = str(raw?.input ?? raw?.patch) || text;
  return [...body.matchAll(/\*\*\* (?:Update|Add|Delete) File: (.+)/g)].map((m) => m[1].trim().replace(/\\n.*$/, ""));
}

/** The latest plan the agent kept (TodoWrite / update_plan). */
export function todos(items: ChatItem[]): Todo[] {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.k !== "tool" || !isPlan(item)) continue;
    const input = parseInput(item.text);
    const list = (input?.todos ?? input?.plan) as { content?: string; step?: string; status?: string }[] | undefined;
    if (!Array.isArray(list)) continue;
    return list.map((t) => ({
      text: t.content ?? t.step ?? "",
      state: t.status === "completed" ? "done" : t.status === "in_progress" ? "doing" : "todo",
    }));
  }
  return [];
}

/** Files the agent wrote, newest last, without repeats. */
export function changedFiles(items: ChatItem[]): string[] {
  const out: string[] = [];
  for (const item of items) {
    if (item.k !== "tool" || !FILE_WRITE.has(item.name.toLowerCase())) continue;
    const s = step(item);
    for (const f of s.target.split(", ")) {
      const at = out.indexOf(f);
      if (at >= 0) out.splice(at, 1);
      if (f && f !== "patch") out.push(f);
    }
  }
  return out;
}

export function tools(items: ChatItem[], kind: Step["kind"]): { item: ToolItem; step: Step }[] {
  return items.flatMap((item) => (item.k === "tool" ? [{ item, step: step(item) }] : [])).filter((t) => t.step.kind === kind);
}

/** "D:\\a\\b\\backup.rs" → "backup.rs". */
export function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}
