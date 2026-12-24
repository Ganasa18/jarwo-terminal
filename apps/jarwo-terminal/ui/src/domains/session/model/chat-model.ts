// Reading a conversation's tool steps for the Chat view and the Agen view:
// what each step did in one line, the plan, the files written, the shell
// commands and the sub-agents. Tool inputs are the CLI's own JSON (Claude
// Code, Codex, Pi, OpenCode), capped at 2 KB by Buddy, so a cut-off input
// falls back to its raw text.
import type { ChatItem } from "@shared/api/types";

export type ToolItem = Extract<ChatItem, { k: "tool" }>;

/** Phone uploads travel as prompt lines. Keep the raw transcript for the CLI,
 * but show the same clickable pictures as desktop pastes in the chat, and
 * documents by their name. */
export function ownerMessage(text: string, saved: readonly string[] = []) {
  const pics = new Set(saved);
  const marker = /^Gambar terlampir dari HP: "([^"\r\n]*[\\/]\.jarwo[\\/]attachments[\\/][^"\\/\r\n]+\.(?:png|jpe?g|webp|gif|bmp))"[ \t]*$/gim;
  const files = new Set<string>();
  const words = text.replace(marker, (_, path: string) => {
    pics.add(path);
    return "";
  }).replace(/^File terlampir dari HP: "((?:[A-Za-z]:[\\/]|\/)[^"\r\n]+)"[ \t]*$/gm, (_, path: string) => {
    files.add(path);
    return "";
  });
  return { words: words === text ? text : words.trim(), pictures: [...pics], files: [...files] };
}

/** A file kept as "<time>-<name>" by the name its owner knows. */
export function sentName(path: string): string {
  return (path.split(/[\\/]/).pop() ?? path).replace(/^\d{13}-/, "");
}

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
const FILE_WRITE = new Set(["write", "edit", "multiedit", "notebookedit", "apply_patch", "write_file", "edit_file", "patch", "file_change"]);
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

/** The path in an input cut short (a long Write's content is cut, so it no longer parses as JSON). */
function pathIn(text: string): string {
  const m = /"(?:file_path|path|notebook_path|filePath)"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(text);
  try { return m ? String(JSON.parse(m[1])) : ""; } catch { return ""; }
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
    return { verb: FILE_READ.has(name) ? "read" : name === "write" || name === "write_file" ? "write" : "edit", target: pick("file_path", "path", "notebook_path", "filePath") || pathIn(item.text) || item.text, kind: "file" };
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

function filePaths(item: ToolItem, action = step(item)): string[] {
  const name = item.name.toLowerCase();
  if (name === "apply_patch" || name === "patch") return patchFiles(item.text);
  // An input cut off before its path leaves only raw text: that names no file.
  return action.target && !(action.target === item.text && /^\s*[{["]/.test(item.text)) ? [action.target] : [];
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
    for (const f of filePaths(item)) {
      const at = out.indexOf(f);
      if (at >= 0) out.splice(at, 1);
      out.push(f);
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

/** Lines a file step added and removed, when its input says (a cut-off input does not). */
export interface Delta {
  add: number;
  del: number;
}

const lineCount = (s: string): number => (s ? s.replace(/\n$/, "").split("\n").length : 0);

export function delta(item: ToolItem): Delta | null {
  const name = item.name.toLowerCase();
  if (!FILE_WRITE.has(name)) return null;
  if (name === "apply_patch" || name === "patch") {
    const raw = parseInput(item.text);
    const body = str(raw?.input ?? raw?.patch) || item.text;
    let add = 0;
    let del = 0;
    for (const line of body.split("\n")) {
      if (line.startsWith("+") && !line.startsWith("+++")) add++;
      else if (line.startsWith("-") && !line.startsWith("---")) del++;
    }
    return add || del ? { add, del } : null;
  }
  const input = parseInput(item.text);
  if (!input) return null;
  if (name === "file_change") return { add: Number(input.add) || 0, del: Number(input.del) || 0 };
  if (name === "write" || name === "write_file") return { add: lineCount(str(input.content)), del: 0 };
  const edits = Array.isArray(input.edits) ? (input.edits as Record<string, unknown>[]) : [input];
  let add = 0;
  let del = 0;
  for (const e of edits) {
    const before = str(e.old_string ?? e.oldString ?? e.old_str);
    const after = str(e.new_string ?? e.newString ?? e.new_str);
    if (!before && !after) continue;
    add += lineCount(after);
    del += lineCount(before);
  }
  return add || del ? { add, del } : null;
}

const marked = (mark: string, s: string): string[] => (s ? s.replace(/\n$/, "").split("\n").map((line) => mark + line) : []);

/** What the agent changed in one file, as diff lines; "" when a step's input was cut off or does not say. */
export function editDiff(items: ChatItem[], path: string): string {
  const out: string[] = [];
  for (const item of items) {
    if (item.k !== "tool" || !FILE_WRITE.has(item.name.toLowerCase()) || !filePaths(item).includes(path)) continue;
    const name = item.name.toLowerCase();
    const input = parseInput(item.text);
    const lines: string[] = [];
    if (name === "write" || name === "write_file") lines.push(...marked("+", str(input?.content)));
    else {
      for (const e of Array.isArray(input?.edits) ? (input.edits as Record<string, unknown>[]) : [input]) {
        lines.push(...marked("-", str(e?.old_string ?? e?.oldString ?? e?.old_str)), ...marked("+", str(e?.new_string ?? e?.newString ?? e?.new_str)));
      }
    }
    if (!lines.length) return "";
    if (out.length) out.push("");
    out.push(...lines);
  }
  return out.join("\n");
}

/** A run of steps in one line: how many of each kind, and the lines changed. */
export interface Summary {
  steps: number;
  read: number;
  edited: number;
  shell: number;
  search: number;
  agents: number;
  looks: number;
  add: number;
  del: number;
}

export function summarize(items: ToolItem[]): Summary {
  const out: Summary = { steps: items.length, read: 0, edited: 0, shell: 0, search: 0, agents: 0, looks: 0, add: 0, del: 0 };
  const read = new Set<string>();
  const edited = new Set<string>();
  for (const item of items) {
    const s = step(item);
    if (s.kind === "file") {
      const files = filePaths(item, s);
      if (s.verb === "read") files.forEach((f) => read.add(f));
      else {
        files.forEach((f) => edited.add(f));
        const d = delta(item);
        if (d) {
          out.add += d.add;
          out.del += d.del;
        }
      }
    } else if (s.kind === "shell") out.shell++;
    else if (s.kind === "search") out.search++;
    else if (s.kind === "agent") out.agents++;
    else if (s.kind === "look") out.looks++;
  }
  out.read = read.size;
  out.edited = edited.size;
  return out;
}

/** Files the agent wrote with the lines changed in each (as far as the inputs tell), newest last. */
export function fileDeltas(items: ChatItem[]): { path: string; add: number; del: number }[] {
  const out = new Map<string, { path: string; add: number; del: number }>();
  for (const item of items) {
    if (item.k !== "tool" || !FILE_WRITE.has(item.name.toLowerCase())) continue;
    const files = filePaths(item);
    const d = files.length === 1 ? delta(item) : null;
    for (const f of files) {
      const row = out.get(f) ?? { path: f, add: 0, del: 0 };
      out.delete(f);
      if (d) {
        row.add += d.add;
        row.del += d.del;
      }
      out.set(f, row);
    }
  }
  return [...out.values()];
}
