// Components of a design: defined once (doc.components), used by many
// screens as instances. An instance holds only what differs — its place and
// size, its own look, its properties' values, changes by layer name — and is
// expanded when drawn or exported, so changing the component changes every
// screen using it. Layers inside an expanded instance have ids "instance/layer";
// writing to one (innerNode) writes to the instance, not the component.
import { clone, find, isDrawing, newId, scaleChildren, shape, walk, type Component, type DrawDoc, type DrawNode } from "./draw-model";

/** What an instance may set on the component's root. */
export const OWN: (keyof DrawNode)[] = ["fill", "gradient", "image", "imageFit", "stroke", "strokeW", "strokeSides", "strokeStyle", "strokeDash", "ends", "light", "animate", "sprite", "onPath", "hover", "press", "link", "transition", "slice", "pencil", "credit", "strokeAlign", "radius", "opacity", "effects", "shadow", "rotation", "hidden", "mode", "clip", "layout", "vars", "minW", "maxW", "minH", "maxH", "constraints", "absolute"];
const MAX_DEPTH = 8;

export const componentOf = (doc: DrawDoc, n: DrawNode): Component | undefined => (doc.components ?? []).find((c) => c.id === n.component);

/** The values of an instance's properties, defaults included. */
export function propValues(c: Component, n: DrawNode): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const p of c.props ?? []) out[p.name] = n.props?.[p.name] ?? p.default;
  return out;
}

/** The instance as plain layers. A missing component draws as an empty box. */
export function expand(doc: DrawDoc, inst: DrawNode, depth = 0): DrawNode {
  const c = componentOf(doc, inst);
  if (!c || depth > MAX_DEPTH) return { id: inst.id, type: "rect", name: inst.name, x: inst.x, y: inst.y, w: inst.w, h: inst.h, sizeW: inst.sizeW, sizeH: inst.sizeH, fill: "#d9534f33" };
  const patches = new Map<string, Partial<DrawNode>>();
  const patch = (layer: string, p: Partial<DrawNode>) => patches.set(layer, { ...patches.get(layer), ...p });
  const values = propValues(c, inst);
  for (const p of c.props ?? []) {
    const v = values[p.name];
    if (p.type === "variant") for (const [layer, q] of Object.entries(p.variants?.[String(v)] ?? {})) patch(layer, q);
    else if (p.layer) patch(p.layer, p.type === "text" ? { text: String(v) } : { hidden: !v });
  }
  for (const [layer, q] of Object.entries(inst.over ?? {})) patch(layer, q);
  const copy = (n: DrawNode): DrawNode => {
    const q = patches.get(n.name);
    const out: DrawNode = { ...n, ...q, id: `${inst.id}/${n.id}`, children: n.children?.map(copy) };
    // New text replaces the old runs.
    if (q?.text !== undefined && !q.runs) out.runs = undefined;
    return out.type === "instance" ? expand(doc, out, depth + 1) : out;
  };
  const root = copy(c.root);
  root.id = inst.id;
  // An icon used at another size: its drawing follows.
  if (isDrawing(c.root) && c.root.w && c.root.h && (inst.w !== c.root.w || inst.h !== c.root.h)) scaleChildren(root, inst.w / c.root.w, inst.h / c.root.h);
  Object.assign(root, { name: inst.name, x: inst.x, y: inst.y, w: inst.w, h: inst.h, sizeW: inst.sizeW, sizeH: inst.sizeH });
  for (const k of OWN) if (inst[k] !== undefined) Object.assign(root, { [k]: inst[k] });
  return root;
}

/** A tree with every instance expanded: what is drawn and exported. */
export function resolved(doc: DrawDoc, n: DrawNode): DrawNode {
  if (n.type === "instance") return expand(doc, n);
  return n.children ? { ...n, children: n.children.map((c) => resolved(doc, c)) } : n;
}

function inTree(n: DrawNode, id: string): DrawNode | null {
  if (n.id === id) return n;
  for (const c of n.children ?? []) {
    const hit = inTree(c, id);
    if (hit) return hit;
  }
  return null;
}

/** A layer inside an instance, to read and write: what is written becomes the
 *  instance's change to that layer. Null when it is not there any more. */
export function innerNode(doc: DrawDoc, id: string): DrawNode | null {
  const parts = id.split("/");
  const host = find(doc, parts[0])?.node;
  if (!host || host.type !== "instance") return null;
  let current = expand(doc, host);
  let changes = (host.over ??= {});
  let target: Partial<DrawNode> | null = null;
  for (let i = 1; i < parts.length; i++) {
    const hit = inTree(current, parts.slice(0, i + 1).join("/"));
    if (!hit) return null;
    target = changes[hit.name] ??= {};
    current = hit;
    if (i < parts.length - 1) changes = target.over ??= {};
  }
  if (!target) return null;
  const write = target;
  return new Proxy(current, {
    set(node, key, value) {
      Object.assign(node, { [key]: value });
      Object.assign(write, { [key]: value });
      return true;
    },
  });
}

/** How many instances of each component there are, on screens and in components. */
export function usage(doc: DrawDoc): Map<string, number> {
  const out = new Map<string, number>();
  const count = (n: DrawNode) => {
    if (n.component) out.set(n.component, (out.get(n.component) ?? 0) + 1);
  };
  walk(doc.screens, count);
  walk((doc.components ?? []).map((c) => c.root), count);
  return out;
}

export function newInstance(c: Component, x: number, y: number): DrawNode {
  const fills = (n: "sizeW" | "sizeH") => (c.root[n] === "fill" ? "fill" : c.root[n] === "hug" ? "hug" : "fixed");
  return { ...shape("instance", x, y, c.root.w, c.root.h), name: c.name, component: c.id, sizeW: fills("sizeW"), sizeH: fills("sizeH") };
}

/** A layer becomes a component, and an instance of it where it was. */
export function makeComponent(doc: DrawDoc, id: string, name: string): DrawNode | null {
  const f = find(doc, id);
  if (!f || f.node.type === "instance") return null;
  const c: Component = { id: newId(), name, root: { ...f.node, x: 0, y: 0, name } };
  (doc.components ??= []).push(c);
  const inst: DrawNode = { ...newInstance(c, f.node.x, f.node.y), sizeW: f.node.sizeW, sizeH: f.node.sizeH };
  f.list.splice(f.list.indexOf(f.node), 1, inst);
  return inst;
}

/** An instance becomes plain layers, cut off from its component. */
export function detach(doc: DrawDoc, id: string): DrawNode | null {
  const f = find(doc, id);
  if (!f || f.node.type !== "instance") return null;
  const fresh = (n: DrawNode): DrawNode => ({ ...n, id: newId(), children: n.children?.map(fresh) });
  const plain = fresh(resolved(doc, f.node));
  f.list.splice(f.list.indexOf(f.node), 1, plain);
  return plain;
}

/** Copies a component (from another design, or a duplicate). */
export function copyComponent(c: Component): Component {
  return { ...c, id: newId(), root: clone(c.root) };
}
