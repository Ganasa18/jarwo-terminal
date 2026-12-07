// Spec → Diagram: the `flowchart` blocks an agent writes in USER_FLOW.md,
// as ordinary diagrams for the existing Diagram view — one per flow, named
// after the heading above it, laid out top to bottom in layers. Mermaid's
// common shapes: A[step], A(round), A([start/end]), A{choice}, A[(data)],
// edges --> and -- label --> / -->|label|.
import type { DiagEdge, DiagNode, Diagram } from "@shared/api/types";
import type { Backend } from "@app/backend";

const W = 160;
const H = 56;
const GAP_X = 70;
const GAP_Y = 70;

export interface Flow {
  /** The heading above the block, e.g. "Alur 3 · Reimburse dengan approval". */
  title: string;
  diagram: Diagram;
}

export function flows(markdown: string): Flow[] {
  const out: Flow[] = [];
  let title = "";
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i].match(/^#{1,4}\s+(.*)$/);
    if (head) title = head[1].trim();
    if (!/^```\s*mermaid/.test(lines[i])) continue;
    const block: string[] = [];
    for (i++; i < lines.length && !lines[i].startsWith("```"); i++) block.push(lines[i]);
    if (!/^\s*(flowchart|graph)\b/.test(block[0] ?? "")) continue;
    const diagram = parse(block.slice(1));
    if (diagram.nodes.length) out.push({ title: title || `Alur ${out.length + 1}`, diagram });
  }
  return out;
}

/** A diagram name the Diagram view accepts: letters, digits, spaces, - and _. */
function diagramName(blueprint: string, title: string): string {
  const clean = (s: string) => s.replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim();
  return `spec ${clean(blueprint)} - ${clean(title)}`.slice(0, 80).trim();
}

export async function prepareFlowDiagrams(backend: Backend, root: string, blueprint: string, text: string): Promise<string[]> {
  const existing = new Set((await backend.diagrams(root)).map(({ name }) => name));
  const names: string[] = [];
  for (const flow of flows(text)) {
    const name = diagramName(blueprint, flow.title);
    if (!existing.has(name)) {
      await backend.diagramSave(root, name, flow.diagram);
      existing.add(name);
    }
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

const NODE = /([A-Za-z0-9_]+)\s*(\(\[(.*?)\]\)|\[\((.*?)\)\]|\[(.*?)\]|\(\((.*?)\)\)|\((.*?)\)|\{(.*?)\})?/y;

function parse(lines: string[]): Diagram {
  const nodes = new Map<string, DiagNode>();
  const edges: DiagEdge[] = [];
  const node = (id: string, shape?: DiagNode["shape"], text?: string) => {
    const n = nodes.get(id) ?? { id, x: 0, y: 0, w: W, h: H, shape: "rect" as DiagNode["shape"], text: id };
    if (shape) n.shape = shape;
    if (text !== undefined) n.text = text.replace(/^"|"$/g, "");
    if (n.shape === "diamond") n.h = 80;
    if (n.shape === "stadium") n.h = 48;
    nodes.set(id, n);
    return id;
  };
  /** One node with its optional shape, at `at`; the index after it. */
  const read = (line: string, at: number): [string, number] | null => {
    NODE.lastIndex = at;
    const m = NODE.exec(line);
    if (!m || m.index !== at) return null;
    const [, id, , stadium, data, rect, circle, round, choice] = m;
    if (stadium !== undefined) node(id, "stadium", stadium);
    else if (data !== undefined) node(id, "cylinder", data);
    else if (rect !== undefined) node(id, "rect", rect);
    else if (circle !== undefined) node(id, "ellipse", circle);
    else if (round !== undefined) node(id, "rounded", round);
    else if (choice !== undefined) node(id, "diamond", choice);
    else node(id);
    return [id, NODE.lastIndex];
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("%%") || /^(classDef|class|style|linkStyle|subgraph|end|direction)\b/.test(line)) continue;
    const first = read(line, 0);
    if (!first) continue;
    let [from, at] = first;
    // A --> B -- label --> C -->|label| D …
    while (at < line.length) {
      const arrow = /\s*(--\s*(.*?)\s*-->|-->\|(.*?)\||-\.->|-->|---|==>)\s*/y;
      arrow.lastIndex = at;
      const a = arrow.exec(line);
      if (!a) break;
      const label = (a[2] || a[3] || "").trim();
      const next = read(line, arrow.lastIndex);
      if (!next) break;
      edges.push({ from, to: next[0], route: "orthogonal", end: a[1] === "---" ? "none" : "arrow", ...(label ? { label } : {}), ...(a[1] === "-.->" ? { dashed: true } : {}) });
      [from, at] = next;
    }
  }
  layout([...nodes.values()], edges);
  return { nodes: [...nodes.values()], edges };
}

/** Layers by distance from the start (so the two ways out of a choice sit
 *  side by side), each layer centred; a loop back does not move anything. */
function layout(nodes: DiagNode[], edges: DiagEdge[]): void {
  const into = new Set(edges.map((e) => e.to));
  const starts = nodes.filter((n) => !into.has(n.id)).map((n) => n.id);
  const depth = new Map<string, number>();
  const queue = starts.length ? starts : nodes.slice(0, 1).map((n) => n.id);
  for (const id of queue) depth.set(id, 0);
  for (let k = 0; k < queue.length; k++) {
    for (const e of edges) {
      if (e.from !== queue[k] || depth.has(e.to)) continue;
      depth.set(e.to, depth.get(queue[k])! + 1);
      queue.push(e.to);
    }
  }
  for (const n of nodes) if (!depth.has(n.id)) depth.set(n.id, 0);
  const layers = new Map<number, DiagNode[]>();
  for (const n of nodes) layers.set(depth.get(n.id)!, [...(layers.get(depth.get(n.id)!) ?? []), n]);
  const widest = Math.max(...[...layers.values()].map((l) => l.length));
  let y = 0;
  for (const d of [...layers.keys()].sort((a, b) => a - b)) {
    const layer = layers.get(d)!;
    const span = layer.length * W + (layer.length - 1) * GAP_X;
    let x = ((widest * W + (widest - 1) * GAP_X) - span) / 2;
    const tallest = Math.max(...layer.map((n) => n.h));
    for (const n of layer) {
      n.x = Math.round(x);
      n.y = Math.round(y + (tallest - n.h) / 2);
      x += W + GAP_X;
    }
    y += tallest + GAP_Y;
  }
}
