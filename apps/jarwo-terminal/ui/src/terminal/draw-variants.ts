// A component's variants side by side while it is edited: one board per
// combination of its variant properties. The first is the component itself; the
// others are expanded from it, and a change made on one is stored as what that
// variant changes (`variants[value][layer]`) on its first property that is not
// at its default, never in the component.
import { componentOf, expand } from "./draw-components";
import type { Component, DrawDoc, DrawNode } from "./draw-model";

const GAP = 40;
const PREFIX = "v|";

const encode = (values: Record<string, string>) => encodeURIComponent(JSON.stringify(values));
const decode = (text: string): Record<string, string> => JSON.parse(decodeURIComponent(text));

export function variantProps(c: Component) {
  return (c.props ?? []).filter((p) => p.type === "variant" && Object.keys(p.variants ?? {}).length);
}

/** Every combination, defaults first. */
export function combinations(c: Component): Record<string, string>[] {
  let out: Record<string, string>[] = [{}];
  // The first property changes fastest: its values are the columns.
  for (const p of [...variantProps(c)].reverse()) {
    const values = Object.keys(p.variants!);
    const ordered = [String(p.default), ...values.filter((v) => v !== String(p.default))];
    out = out.flatMap((base) => ordered.map((v) => ({ ...base, [p.name]: v })));
  }
  return out;
}

export const isCell = (id: string) => id.startsWith(PREFIX);
const cellId = (c: Component, values: Record<string, string>) => `${PREFIX}${c.id}|${encode(values)}`;

/** Which combination a board shows ("" props: none). */
export function cellValues(id: string): { component: string; values: Record<string, string> } | null {
  if (!isCell(id)) return null;
  const [, component, values] = id.split("/")[0].split("|");
  return { component, values: decode(values) };
}

/** The boards after the first: instances showing each other combination, in a grid. */
export function variantBoards(c: Component): DrawNode[] {
  const all = combinations(c);
  const columns = variantProps(c)[0] ? Object.keys(variantProps(c)[0].variants!).length : 1;
  const w = c.root.w;
  const h = c.root.h;
  return all.slice(1).map((values, i) => {
    const at = i + 1;
    return { id: cellId(c, values), type: "instance", name: variantProps(c).map((p) => values[p.name]).join(" · "), component: c.id, props: values, x: (at % columns) * (w + GAP), y: Math.floor(at / columns) * (h + GAP + 24), w, h, sizeW: c.root.sizeW, sizeH: c.root.sizeH };
  });
}

/** Where a change on a board goes. */
export function changeTarget(c: Component, values: Record<string, string>): { prop: string; value: string } | null {
  for (const p of variantProps(c)) if (values[p.name] !== undefined && values[p.name] !== String(p.default)) return { prop: p.name, value: values[p.name] };
  return null;
}

function inTree(n: DrawNode, id: string): DrawNode | null {
  if (n.id === id) return n;
  for (const k of n.children ?? []) {
    const hit = inTree(k, id);
    if (hit) return hit;
  }
  return null;
}

/** A layer on a variant's board, to read and write. */
export function variantNode(doc: DrawDoc, id: string): DrawNode | null {
  const cell = cellValues(id);
  if (!cell) return null;
  const c = doc.components?.find((x) => x.id === cell.component);
  if (!c) return null;
  const board: DrawNode = { id: id.split("/")[0], type: "instance", name: Object.values(cell.values).join(" · "), component: c.id, props: cell.values, x: 0, y: 0, w: c.root.w, h: c.root.h, sizeW: c.root.sizeW, sizeH: c.root.sizeH };
  const shown = id.includes("/") ? inTree(expand(doc, board), id) : expand(doc, board);
  const target = changeTarget(c, cell.values);
  if (!shown || !target || !componentOf(doc, board)) return null;
  const p = c.props!.find((q) => q.name === target.prop)!;
  const layer = id.includes("/") ? shown.name : c.root.name;
  return new Proxy(shown, {
    set(node, key, value) {
      Object.assign(node, { [key]: value });
      const values = (p.variants ??= {});
      const patch = (values[target.value] ??= {});
      Object.assign((patch[layer] ??= {}), { [key]: value });
      return true;
    },
  });
}
