// The Inspector's Reference section (mockups kanvas-referensi.png B,
// kanvas-referensi-library.png A) and, with nothing selected, the Design
// section: use as reference with a note for the agent, save to the library on
// this PC with tags from the fixed lists (the agent's suggestions in purple, a
// click confirms or removes), the references row and Jev for this design.
import type { Backend, JevStatus } from "./api";
import { el } from "./dom";
import type { DrawDoc, DrawNode } from "./draw-model";
import { pictureOf } from "./draw-picture";
import { button, redrawInspector, section } from "./draw-props-ui";
import { TAG_GROUPS, TAGS, pictureOnly, referenceNodes, type LibraryItem, type TagGroup, type Tags } from "./draw-refs";
import { setReference } from "./draw-refs-ui";

export interface RefHost {
  change(run: () => void): void;
  doc(): DrawDoc;
  backend(): Backend;
  toast(text: string): void;
  library(): void;
  selectReferences(): void;
}

const LIBRARY_PICTURE = 1440;
const GROUP_NAMES: Record<TagGroup, string> = { product: "Product", platform: "Platform", mood: "Mood", style: "Style", density: "Density", boldness: "Boldness (1 calm - 5 loud)", archetype: "Layout" };

/** The library as last read, by id; read again after each change. */
let library: Map<string, LibraryItem> | null = null;
let reading = false;
let libraryRevision = 0;
let jev: JevStatus | null = null;
let jevAt = 0;
/** Settings may have changed the key: read again after this long. */
const JEV_FRESH = 5000;

export function readLibrary(backend: Backend): void {
  if (reading) return;
  reading = true;
  const revision = libraryRevision;
  void backend.designRefs().then((list) => {
    if (revision !== libraryRevision) return;
    library = new Map(list.map((x) => [x.id, x]));
  }, () => { if (revision === libraryRevision) library = new Map(); }).finally(() => {
    reading = false;
    redrawInspector();
  });
}

/** A separate library dialog changed storage while the Inspector was open. */
export function invalidateLibrary(): void {
  libraryRevision++;
  library = null;
  redrawInspector();
}

function checkbox(label: string, on: boolean, set: (v: boolean) => void, disabled = false): HTMLElement {
  const row = el("label", `dwp-chk${disabled ? " dim" : ""}`);
  const box = el("input");
  box.type = "checkbox";
  box.checked = on;
  box.disabled = disabled;
  box.addEventListener("change", () => set(box.checked));
  row.append(box, el("span", "", label));
  return row;
}

export function referenceSection(h: RefHost, n: DrawNode): HTMLElement {
  const rows: HTMLElement[] = [];
  const use = checkbox("Use as reference", !!n.ref, (v) => h.change(() => setReference(n, v)));
  use.classList.add("dwp-ref-on");
  rows.push(use);
  if (n.ref) {
    const note = el("textarea", "vin dwp-ref-note");
    note.placeholder = "Note for the agent (optional)";
    note.value = n.refNote ?? "";
    note.rows = 2;
    note.dataset.k = "refNote";
    note.addEventListener("change", () => h.change(() => (n.refNote = note.value.trim() || undefined)));
    rows.push(note);
    rows.push(...librarySwitch(h, n));
    rows.push(el("span", "dwp-note", "Sent to the agent, left out of exports and reviews; the agent cannot change it."));
  }
  return section("Reference", rows, undefined, n.ref ? "Marked" : "");
}

function librarySwitch(h: RefHost, n: DrawNode): HTMLElement[] {
  if (library === null) readLibrary(h.backend());
  const item = n.lib ? library?.get(n.lib) : undefined;
  const saved = !!item;
  const out: HTMLElement[] = [];
  const row = checkbox("Save to library", saved, (v) => {
    if (v) void saveToLibrary(h, n);
    else if (n.lib) {
      const id = n.lib;
      void h.backend().designRefRemove(id).then((list) => {
        library = new Map(list.map((x) => [x.id, x]));
        h.change(() => delete n.lib);
      }, (e) => h.toast(String(e)));
    }
  });
  row.classList.add("dwp-lib-on");
  out.push(row);
  if (item) out.push(tagEditor(item, (patch) => updateItem({ backend: h.backend(), toast: h.toast }, item.id, patch)));
  else if (n.lib && library) out.push(el("span", "dwp-note", "Removed from the library elsewhere."));
  return out;
}

async function saveToLibrary(h: RefHost, n: DrawNode): Promise<void> {
  try {
    const image = pictureOnly(n) ?? (await pictureOf(h.doc(), { ...n, x: 0, y: 0 }, Math.min(LIBRARY_PICTURE, Math.round(n.w * 2))));
    const item = await h.backend().designRefSave({ name: n.name, tags: {}, note: n.refNote, image });
    (library ??= new Map()).set(item.id, item);
    h.change(() => (n.lib = item.id));
  } catch (e) {
    h.toast(`Not saved to the library: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export async function updateItem(h: { backend: Backend; toast(t: string): void }, id: string, patch: { tags?: Tags; suggested?: Tags; name?: string; note?: string }): Promise<void> {
  try {
    const list = await h.backend.designRefUpdate(id, patch);
    library = new Map(list.map((x) => [x.id, x]));
    redrawInspector();
  } catch (e) {
    h.toast(String(e));
  }
}

/** Tags from the fixed lists: confirmed in blue (click removes), suggested in purple (click confirms), + adds. */
export function tagEditor(item: LibraryItem, save: (patch: { tags: Tags; suggested: Tags }) => void): HTMLElement {
  const box = el("div", "dwp-tags");
  const tags: Tags = structuredClone(item.tags ?? {});
  const suggested: Tags = structuredClone(item.suggested ?? {});
  const commit = () => save({ tags, suggested });
  for (const g of TAG_GROUPS) {
    const line = el("div", "dwp-tag-line");
    line.append(el("span", "dwp-tag-g", GROUP_NAMES[g]));
    const chips = el("div", "dwp-chips");
    for (const t of tags[g] ?? []) chips.append(chip(t, "on", `Remove ${t}`, () => {
      tags[g] = (tags[g] ?? []).filter((x) => x !== t);
      commit();
    }));
    for (const t of (suggested[g] ?? []).filter((x) => !(tags[g] ?? []).includes(x))) chips.append(chip(t, "agent", `Suggested by the agent: click to confirm ${t}`, () => {
      tags[g] = [...(tags[g] ?? []), t];
      suggested[g] = (suggested[g] ?? []).filter((x) => x !== t);
      commit();
    }));
    const left = TAGS[g].filter((t) => !(tags[g] ?? []).includes(t));
    if (left.length) {
      const add = el("select", "dwp-chip add");
      add.setAttribute("aria-label", `Add a ${GROUP_NAMES[g].toLowerCase()} tag`);
      add.append(new Option("+", ""), ...left.map((t) => new Option(t, t)));
      add.addEventListener("change", () => {
        if (!add.value) return;
        tags[g] = [...(tags[g] ?? []), add.value];
        commit();
      });
      chips.append(add);
    }
    line.append(chips);
    box.append(line);
  }
  return box;
}

function chip(text: string, kind: string, title: string, run: () => void): HTMLButtonElement {
  const b = el("button", `dwp-chip ${kind}`, text);
  b.type = "button";
  b.title = title;
  b.addEventListener("click", run);
  return b;
}

/** Nothing selected: the design's references, the library, Jev. */
export function designSection(h: RefHost): HTMLElement {
  const doc = h.doc();
  if (jev === null || Date.now() - jevAt > JEV_FRESH) {
    jev ??= { has_key: false, cap_tokens: 0, used_today: 0, status: "untested" };
    jevAt = Date.now();
    void h.backend().jevStatus().then((s) => {
      const changed = JSON.stringify(s) !== JSON.stringify(jev);
      jev = s;
      if (changed) redrawInspector();
    }, () => undefined);
  }
  const rows: HTMLElement[] = [];
  const refs = referenceNodes(doc).length;
  const two = el("div", "dwp-two");
  const pick = button(`References · ${refs}`, () => h.selectReferences());
  pick.disabled = !refs;
  two.append(pick, button("Library", () => h.library()));
  rows.push(two);
  const hasKey = !!jev?.has_key;
  rows.push(checkbox("Use Jev decisions", !!doc.useJev && hasKey, (v) => h.change(() => {
    if (v) doc.useJev = true;
    else delete doc.useJev;
  }), !hasKey && !doc.useJev));
  rows.push(el("span", "dwp-note", hasKey ? "The agent may call jev_putuskan when it cannot decide. Off by default." : "Add the Jev API key in Connector to use it here."));
  return section("Design", rows, undefined, doc.useJev ? "Jev on" : "");
}

/** The next Design section reads Jev's status again (after Settings changed it). */
export function forgetJevStatus(): void {
  jev = null;
}
