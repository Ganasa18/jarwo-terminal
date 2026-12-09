// What an agent's diagram_tulis does to a diagram, without the window: the
// new document from its Mermaid or Urutan text (the owner's colours and
// notes kept on shapes with the same words), what it refuses, and the change
// in a line the owner reads ("+2 bentuk · garis 5 → 7").
import type { DiagNode, Diagram } from "@shared/api/types";
import { fromMermaid } from "./mermaid";
import { newId } from "./diagram";
import { parse as parseSequence } from "./sequence";

/** A diagram name the files accept. */
export const NAME = /^[\p{L}\p{N} _-]{1,80}$/u;

/** The name of the sequence made from a flow: "<flow> - sequence", within 80. */
export function sequenceName(flow: string): string {
  return `${flow.slice(0, 80 - " - sequence".length).trimEnd()} - sequence`;
}

/** One write by an agent: enough to show it and to take it back. */
export interface AgentChange {
  id: string;
  root: string;
  name: string;
  session: string;
  /** The diagram before (null: the agent made it). */
  before: Diagram | null;
  after: Diagram;
  /** The flow a sequence was made from. */
  from?: string;
  /** What the agent says it changed. */
  note?: string;
  /** What it guessed, for the owner to check. */
  assumption?: string;
  added: string[];
  removed: string[];
  /** "+2 bentuk · −1 bentuk · garis 5 → 7". */
  line: string;
  at: number;
  undone?: boolean;
}

export interface WriteArgs {
  name: string;
  mermaid?: string;
  sequence?: string;
  from?: string;
}

/** The shapes an agent cannot write back through Mermaid. */
function locked(d: Diagram | null): string {
  if (!d) return "";
  if (d.nodes.some((n) => n.shape === "table")) return "database tables";
  if (d.nodes.some((n) => n.shape === "group")) return "groups";
  return "";
}

/** The diagram diagram_tulis would save, or why it will not. */
export function written(before: Diagram | null, a: WriteArgs): { doc: Diagram } | { error: string } {
  if (!NAME.test(a.name)) return { error: `invalid diagram name: "${a.name}" (letters, numbers, spaces, - and _, at most 80)` };
  if (a.from !== undefined && !NAME.test(a.from)) return { error: `invalid dari: "${a.from}"` };
  if (a.from && a.from === a.name) return { error: `dari names this same diagram: write the sequence as a NEW diagram, e.g. "${sequenceName(a.name)}"` };
  const hasMermaid = !!a.mermaid?.trim();
  const hasSequence = !!a.sequence?.trim();
  if (hasMermaid === hasSequence) return { error: "give exactly one of mermaid (a flowchart) or urutan (a sequence diagram)" };
  const kept = locked(before);
  if (kept) return { error: `"${a.name}" holds ${kept}, which Mermaid cannot carry back; the owner edits it on the canvas. Write a new diagram instead.` };
  const from = a.from ? { from: a.from } : before?.from ? { from: before.from } : {};
  if (hasSequence) {
    if (before && typeof before.sequence !== "string") return { error: `"${a.name}" is a flow; write it with mermaid, or make a new diagram for the sequence` };
    const seq = parseSequence(a.sequence!);
    if (seq.errors.length) return { error: `the urutan text has lines it cannot read:\n${seq.errors.map((e) => `line ${e.line}: ${e.text}`).join("\n")}` };
    if (!seq.steps.length) return { error: "the urutan text has no messages" };
    return { doc: { nodes: [], edges: [], sequence: a.sequence!.replace(/\r\n?/g, "\n").trimEnd() + "\n", ...from } };
  }
  if (before && typeof before.sequence === "string") return { error: `"${a.name}" is a sequence diagram; write it with urutan` };
  const flow = fromMermaid(a.mermaid!);
  // A bare word reads as one shape: a flowchart says so or has a line.
  if (!flow.nodes.length || (!flow.edges.length && !/^\s*(flowchart|graph)\b/m.test(a.mermaid!))) return { error: "no shapes read from the mermaid text: write `flowchart TD` and lines such as A[Step] --> B{Choice}" };
  // Fresh ids (Mermaid's A, B, n0 could meet the window's own), and the
  // owner's colours and notes kept on a shape with the same words.
  const ids = new Map(flow.nodes.map((n) => [n.id, newId()]));
  const old = new Map<string, DiagNode>();
  for (const n of before?.nodes ?? []) if (!old.has(key(n.text))) old.set(key(n.text), n);
  const nodes = flow.nodes.map((n) => {
    const was = old.get(key(n.text));
    return { ...n, id: ids.get(n.id)!, ...(was?.fill ? { fill: was.fill } : {}), ...(was?.stroke ? { stroke: was.stroke } : {}), ...(was?.note ? { note: was.note } : {}) };
  });
  const edges = flow.edges.map((e) => ({ ...e, from: ids.get(e.from)!, to: ids.get(e.to)! }));
  return { doc: { nodes, edges, ...from } };
}

const key = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/** What changed, in words for the owner. */
export function describe(before: Diagram | null, after: Diagram): { added: string[]; removed: string[]; line: string } {
  if (typeof after.sequence === "string") {
    const now = parseSequence(after.sequence);
    const steps = now.steps.filter((s) => s.t === "msg").length;
    const was = typeof before?.sequence === "string" ? parseSequence(before.sequence) : null;
    if (!was) return { added: [], removed: [], line: `urutan baru · ${now.participants.length} peserta · ${steps} pesan` };
    const wasSteps = was.steps.filter((s) => s.t === "msg").length;
    const names = (q: typeof now) => q.participants.map((p) => p.label);
    const added = names(now).filter((p) => !names(was).includes(p));
    const removed = names(was).filter((p) => !names(now).includes(p));
    const parts = [added.length ? `+${added.length} peserta` : "", removed.length ? `−${removed.length} peserta` : "", wasSteps !== steps ? `pesan ${wasSteps} → ${steps}` : ""];
    return { added, removed, line: parts.filter(Boolean).join(" · ") || "teks diperbarui" };
  }
  const texts = (d: Diagram | null) => (d?.nodes ?? []).map((n) => n.text.replace(/\s+/g, " ").trim());
  if (!before) return { added: texts(after), removed: [], line: `alur baru · ${after.nodes.length} bentuk · ${after.edges.length} garis` };
  const wasKeys = new Set(texts(before).map(key));
  const nowKeys = new Set(texts(after).map(key));
  const added = texts(after).filter((t) => !wasKeys.has(key(t)));
  const removed = texts(before).filter((t) => !nowKeys.has(key(t)));
  const parts = [
    added.length ? `+${added.length} bentuk` : "",
    removed.length ? `−${removed.length} bentuk` : "",
    before.edges.length !== after.edges.length ? `garis ${before.edges.length} → ${after.edges.length}` : "",
  ];
  return { added, removed, line: parts.filter(Boolean).join(" · ") || "tata letak dirapikan" };
}

/** The diagram as diagram_baca gives it: the kind, then its text. */
export function kindOf(d: Diagram): string {
  if (typeof d.sequence === "string") return "sequence";
  if (d.nodes.some((n) => n.shape === "table")) return d.nodes.some((n) => n.shape !== "table") ? "flow + tables" : "tables";
  return "flow";
}
