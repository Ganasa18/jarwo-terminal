// What the tidy left panel groups (mockup kanvas-sidebar-rapi.png): screens by page with
// their copies under the original, and components by family with the redundant ones marked
// (look alike, unused), plus merging look-alikes into one. Pure, so it is tested and the
// agent's kanvas_baca can say the same.
import { walk, type Component, type DrawDoc, type DrawNode } from "./draw-model";

/** "Welcome copy", "Cart 2", "Home v2", "Card copy 3" → the base name. */
const COPY = /^(.*?)(?:\s+copy(?:\s*\d+)?|\s+v?\d+)$/i;

/** The screen a name copies, when that name is another screen's plus copy, 2 or v2. */
export function copyOf(name: string, names: Set<string>): string | null {
  const m = name.trim().match(COPY);
  return m && m[1] && m[1] !== name && names.has(m[1]) ? m[1] : null;
}

export interface ScreenGroup { screen: DrawNode; copies: DrawNode[] }

/** The screens of a page in order, each with the copies of it under it. */
export function screenGroups(screens: DrawNode[]): ScreenGroup[] {
  const names = new Set(screens.map((s) => s.name));
  const groups = new Map<string, ScreenGroup>();
  const out: ScreenGroup[] = [];
  for (const s of screens) {
    const base = copyOf(s.name, names);
    if (base) continue;
    const g = { screen: s, copies: [] };
    groups.set(s.name, g);
    out.push(g);
  }
  for (const s of screens) {
    const base = copyOf(s.name, names);
    if (!base) continue;
    // A copy of a copy sits under the first original.
    let root = base;
    for (let i = 0; i < 8 && !groups.has(root); i++) root = copyOf(root, names) ?? root;
    const g = groups.get(root);
    if (g) g.copies.push(s);
    else out.push({ screen: s, copies: [] });
  }
  return out;
}

const STOP = new Set(["copy", "the", "a", "new"]);

/** A name's words without numbers or "copy": what a family is told by. */
export function words(name: string): string[] {
  return [...new Set(name.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w && !STOP.has(w)))].sort();
}

export interface Family {
  name: string;
  members: { c: Component; uses: number; alike: boolean }[];
  alike: boolean;
}

/** Components by family: one whose words hold a smaller set's words joins it (Button,
 *  Primary button, Button 2 → Button). Look alike: the same words, or the same size and fill.
 *  Most used first; families of one gathered as "Others". */
export function families(comps: Component[], uses: Map<string, number>): { groups: Family[]; others: Family | null } {
  const sets = comps.map((c) => ({ c, w: words(c.name) }));
  const subset = (a: string[], b: string[]) => a.length > 0 && a.every((x) => b.includes(x));
  // Bases: no other set is strictly smaller and inside it.
  const bases = sets.filter((s) => !sets.some((o) => o !== s && o.w.length < s.w.length && subset(o.w, s.w)));
  const byKey = new Map<string, { name: string; w: string[]; members: Component[] }>();
  for (const b of bases) {
    const key = b.w.join(" ");
    if (!byKey.has(key)) byKey.set(key, { name: b.c.name, w: b.w, members: [] });
  }
  for (const s of sets) {
    // The smallest base it holds; with none, its own.
    const fit = [...byKey.values()].filter((f) => subset(f.w, s.w)).sort((x, y) => y.w.length - x.w.length)[0];
    (fit ?? byKey.get(s.w.join(" ")) ?? { members: [] as Component[] }).members.push(s.c);
  }
  const look = (a: Component, b: Component) => {
    if (words(a.name).join() === words(b.name).join()) return true;
    const [x, y] = [a.root, b.root];
    return Math.round(x.w) === Math.round(y.w) && Math.round(x.h) === Math.round(y.h) && (x.fill ?? "") === (y.fill ?? "") && x.type === y.type;
  };
  const groups: Family[] = [];
  const singles: Family["members"] = [];
  for (const f of byKey.values()) {
    const members = f.members
      .map((c) => ({ c, uses: uses.get(c.id) ?? 0, alike: f.members.some((o) => o !== c && look(c, o)) }))
      .sort((a, b) => b.uses - a.uses || a.c.name.localeCompare(b.c.name));
    if (members.length === 1) singles.push(members[0]);
    else groups.push({ name: f.name, members, alike: members.some((m) => m.alike) });
  }
  groups.sort((a, b) => b.members.length - a.members.length || a.name.localeCompare(b.name));
  return { groups, others: singles.length ? { name: "Others", members: singles.sort((a, b) => b.uses - a.uses || a.c.name.localeCompare(b.c.name)), alike: false } : null };
}

/** Every use of `drop` now points at `keep`, and `drop` is gone. Returns how many uses moved. */
export function mergeComponents(doc: DrawDoc, keep: string, drop: string[]): number {
  let moved = 0;
  const repoint = (n: DrawNode) => {
    if (n.component && drop.includes(n.component)) {
      n.component = keep;
      // Overrides named for the old component's layers do not fit the kept one.
      n.over = undefined;
      moved++;
    }
  };
  walk(doc.screens, repoint);
  walk((doc.components ?? []).map((c) => c.root), repoint);
  doc.components = (doc.components ?? []).filter((c) => !drop.includes(c.id));
  return moved;
}

/** One line for kanvas_baca: copies, look-alike and unused components. */
export function tidyText(doc: DrawDoc, uses: Map<string, number>): string {
  const copies = screenGroups(doc.screens).reduce((n, g) => n + g.copies.length, 0);
  const { groups } = families(doc.components ?? [], uses);
  const alike = groups.filter((g) => g.alike);
  const unused = (doc.components ?? []).filter((c) => !(uses.get(c.id) ?? 0)).length;
  if (!copies && !alike.length && !unused) return "";
  const parts = [copies ? `${copies} screen copies` : "", alike.length ? `components that look alike: ${alike.map((g) => `${g.name} ×${g.members.length}`).join(", ")}` : "", unused ? `${unused} components unused` : ""].filter(Boolean);
  return `Tidy: ${parts.join("; ")}. Reuse or merge these instead of adding another.`;
}
