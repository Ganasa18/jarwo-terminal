// References on the Kanvas (mockup kanvas-referensi.png, B and C): marking and
// unmarking (Ctrl+Shift+F, the right-click menu, the Inspector switch, the flag
// in Layers), the amber "Reference" label over each, selecting them all, and
// the agent's brief as a note beside the screens that the owner can edit or
// delete. In window pixels, over the canvas, like comment pins.
import { groupSelected } from "../design-page/actions";
import type { DrawCanvas } from "../canvas/canvas";
import { pageOf, screenOf, type DrawDoc, type DrawNode } from "../../model/document";
import { systemSheet } from "./brief-system";
import { briefText, isReferencePage, referenceNodes, type Brief } from "../../references/refs";
import { el } from "@shared/helpers/dom";

/** In canvas units: the note is a thing on the canvas. */
const NOTE_W = 320;
/** With the design system under it the column is wider (the owner's example, 2026-11-10). */
const SYSTEM_W = 640;
const NOTE_GAP = 60;
/** Smaller than this, the note would be unreadable. */
const NOTE_MIN_ZOOM = 0.2;
/** What fit() leaves left of the screens for the note. */
export const BRIEF_ROOM = SYSTEM_W + NOTE_GAP;

/** Whether the column left of the screens shows: a brief, or colours to show as a system. */
export const briefShown = (doc: DrawDoc) => !!doc.brief || !!doc.tokens?.accent;

/** Marked layers among the selection: all marked when any is not, else all unmarked. */
export function toggleReference(c: DrawCanvas): void {
  const nodes = c.all().filter((id) => !id.includes("/")).map((id) => c.node(id)).filter((n): n is DrawNode => !!n);
  if (!nodes.length) return;
  const on = nodes.some((n) => !n.ref);
  c.remember();
  for (const n of nodes) setReference(n, on);
  c.commit();
}

export function setReference(n: DrawNode, on: boolean): void {
  if (on) n.ref = true;
  else {
    delete n.ref;
    delete n.refNote;
  }
}

/** The References row: every marked layer selected, the camera on them. */
export function selectReferences(c: DrawCanvas): void {
  const all = referenceNodes(c.doc);
  if (!all.length) return;
  const page = pageOf(c.doc, all[0].screen);
  const here = all.filter((r) => pageOf(c.doc, r.screen) === page);
  c.setPage(page);
  c.selectOnly(here.map((r) => r.node.id));
  requestAnimationFrame(() => {
    const b = c.unionBox(here.map((r) => r.node.id));
    if (b) c.fitBox(b.x - 40, b.y - 60, b.x + b.w + 40, b.y + b.h + 40);
  });
}

/** The labels over references on this page, and the brief beside the screens. */
export function referenceMarks(c: DrawCanvas): HTMLElement[] {
  if (c.scope) return [];
  const v = c.view;
  const out: HTMLElement[] = [];
  for (const { node, screen } of referenceNodes(c.doc)) {
    if (pageOf(c.doc, screen) !== c.page) continue;
    const b = c.box(node.id);
    if (!b) continue;
    const ring = el("div", `dw-ref-ring${node === screen ? " screen" : ""}`);
    Object.assign(ring.style, { left: `${v.x + b.x * v.s}px`, top: `${v.y + b.y * v.s}px`, width: `${b.w * v.s}px`, height: `${b.h * v.s}px` });
    const tag = el("span", "dw-ref-tag", "Reference");
    if (node.refNote) tag.title = node.refNote;
    ring.append(tag);
    out.push(ring);
  }
  // The brief sits on the canvas left of the screens, like a sticky note: it moves and zooms with them.
  const brief = c.doc.brief;
  const screens = c.roots().filter((s) => !s.ref && !isReferencePage(pageOf(c.doc, s)));
  const sheet = screens.length && v.s >= NOTE_MIN_ZOOM ? systemSheet(c.doc) : null;
  if ((brief || sheet) && screens.length && v.s >= NOTE_MIN_ZOOM) {
    const w = sheet ? SYSTEM_W : NOTE_W;
    const x = Math.min(...screens.map((s) => s.x)) - w - NOTE_GAP;
    const y = Math.min(...screens.map((s) => s.y));
    out.push(briefNote(c, brief, sheet, w, v.x + x * v.s, v.y + y * v.s, v.s));
  }
  return out;
}

/** The note, then the design system (domains/design/components/references/brief-system.ts). The reference pictures are no
 *  longer lettered under it: the owner found them confusing, the result is not meant to look like them. */
function briefNote(c: DrawCanvas, brief: Brief | undefined, sheet: HTMLElement | null, width: number, left: number, top: number, scale: number): HTMLElement {
  const holder = el("div", "dw-brief-at");
  Object.assign(holder.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, transform: `scale(${scale})` });
  holder.addEventListener("pointerdown", (e) => e.stopPropagation());
  holder.addEventListener("dblclick", (e) => e.stopPropagation());
  if (brief) holder.append(briefCard(c, brief));
  if (sheet) holder.append(sheet);
  return holder;
}

function briefCard(c: DrawCanvas, brief: Brief): HTMLElement {
  const note = el("div", "dw-brief");
  const title = c.hooks.title?.() ?? "";
  const head = () => el("h4", "", title ? `Brief · ${title}` : "Brief");
  const show = () => {
    const rows = el("div", "dw-brief-rows");
    const row = (k: string, v: string, hint = "") => {
      const key = el("span", "k", k);
      if (hint) key.title = hint;
      rows.append(key, el("span", "v", v));
    };
    brief.from.forEach((f) => row("From", f.take, f.ref));
    if (brief.skip) row("Not taken", brief.skip);
    row("Its own", brief.own);
    const acts = el("div", "dw-brief-acts");
    acts.append(textButton("Edit", edit), textButton("Delete", () => {
      c.remember();
      delete c.doc.brief;
      c.commit();
    }));
    note.replaceChildren(head(), rows, acts);
  };
  const edit = () => {
    const box = el("textarea", "vin dw-brief-edit");
    box.value = briefText(brief);
    box.rows = Math.max(4, brief.from.length + 3);
    box.addEventListener("keydown", (e) => e.stopPropagation());
    const acts = el("div", "dw-brief-acts on");
    acts.append(textButton("Save", () => {
      c.remember();
      c.doc.brief = parseBriefText(box.value, brief);
      c.commit();
    }), textButton("Cancel", show));
    note.replaceChildren(head(), box, acts);
    box.focus();
  };
  show();
  return note;
}

/** "From A: …", "Not taken: …", "Its own: …", one per line, as briefText writes them. */
function parseBriefText(text: string, was: Brief): Brief {
  const out: Brief = { from: [], skip: "", own: "" };
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const from = /^from\s+(.+?):\s*(.+)$/i.exec(line);
    if (from) out.from.push({ ref: from[1].trim(), take: from[2].trim() });
    else if (/^not taken:/i.test(line)) out.skip = line.replace(/^not taken:\s*/i, "");
    else if (/^its own:/i.test(line)) out.own = line.replace(/^its own:\s*/i, "");
    else out.own = out.own ? `${out.own} ${line}` : line;
  }
  return { ...out, own: out.own || was.own };
}

function textButton(label: string, run: () => void): HTMLButtonElement {
  const b = el("button", "dw-brief-btn", label);
  b.type = "button";
  b.addEventListener("click", run);
  return b;
}

/** Right-click on the canvas: the few things done to what is under the pointer. */
export function contextMenu(c: DrawCanvas, e: MouseEvent): void {
  if (c.scope) return;
  e.preventDefault();
  document.querySelectorAll(".dw-ctx").forEach((m) => m.remove());
  const hit = c.under(e.clientX, e.clientY).node;
  if (hit && !c.all().includes(hit.id)) c.select(hit.id);
  const ids = c.all().filter((id) => !id.includes("/"));
  const menu = el("div", "dw-ctx");
  const close = () => {
    menu.remove();
    document.removeEventListener("pointerdown", away, true);
  };
  const away = (ev: Event) => {
    if (!menu.contains(ev.target as Node)) close();
  };
  const item = (label: string, keys: string, run: () => void, enabled = true) => {
    const b = el("button", "", "");
    b.type = "button";
    b.disabled = !enabled;
    b.append(el("span", "", label), el("em", "", keys));
    b.addEventListener("click", () => {
      close();
      run();
    });
    menu.append(b);
  };
  const marked = ids.length > 0 && ids.every((id) => c.node(id)?.ref);
  item("Copy", "Ctrl+C", () => c.copy(), ids.length > 0);
  item("Paste", "Ctrl+V", () => c.paste());
  item("Group", "Ctrl+G", () => groupSelected(c), ids.length > 0 && !!screenOf(c.doc, ids[0]) && screenOf(c.doc, ids[0])?.id !== ids[0]);
  menu.append(el("hr"));
  item(marked ? "Unmark reference" : "Mark as reference", "Ctrl+Shift+F", () => toggleReference(c), ids.length > 0);
  menu.append(el("hr"));
  item("Delete", "Del", () => c.remove(), ids.length > 0);
  const r = c.root.getBoundingClientRect();
  Object.assign(menu.style, { left: `${Math.min(e.clientX - r.left, r.width - 230)}px`, top: `${Math.min(e.clientY - r.top, r.height - 200)}px` });
  c.root.append(menu);
  document.addEventListener("pointerdown", away, true);
}
