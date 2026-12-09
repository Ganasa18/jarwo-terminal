// Mermaid flowchart → a diagram: what an agent writes (diagram_tulis, and the
// flows in a blueprint's USER_FLOW.md) as shapes and lines, laid out top to
// bottom in layers. Mermaid's common shapes: A[step], A(round), A([start/end]),
// A{choice}, A[(data)], A((circle)); edges --> and -- label --> / -->|label|,
// --- (no arrow), -.-> (dashed).
import type { DiagEdge, DiagNode, Diagram } from "@shared/api/types";

const W = 160;
const H = 56;
const GAP_X = 70;
const GAP_Y = 70;

/** A flowchart as written: with or without its ```mermaid fence and its `flowchart TD` line. */
export function fromMermaid(source: string): Diagram {
  const lines = source.replace(/\r\n?/g, "\n").split("\n").filter((l) => !/^\s*```/.test(l));
  const start = lines.findIndex((l) => /^\s*(flowchart|graph)\b/.test(l));
  return flowchartLines(start < 0 ? lines : lines.slice(start + 1));
}

/** The lines of a flowchart after its `flowchart TD` line. */
export function flowchartLines(lines: string[]): Diagram {
  return parse(lines);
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
