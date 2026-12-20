// Dragging a session to split the panes, as Windows snaps a window: a tab, a
// lower pane's name line or a sidebar card ([data-session-drag]) is picked up
// past a few pixels; over a pane its edge lights the half it would take (left,
// right, bottom) and its middle joins its tabs; over a tab strip a marker
// shows the place among the tabs. Shift shows Snap Layouts instead. Esc
// cancels. The layout itself changes in the store (app/state/layout.ts).
import { gitTabFolder, gitTabName, isGitTab } from "@domains/workspace";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { DropTarget, Edge, LayoutName } from "../../../state/layout";
import type { Store } from "../../../state/store";
import { isViewTab } from "../../../state/view-id";
import { layoutPicker } from "./snap-layouts";

/** Past this many pixels a press becomes a drag. */
const THRESHOLD = 6;
/** How far in from a pane's side its edge zone reaches (share of the pane). */
const EDGE = 0.28;

const LABEL: Record<Edge, string> = { left: "Bagi ke kiri", right: "Bagi ke kanan", bottom: "Bagi ke bawah", center: "Jadikan tab di pane ini" };
const LABEL_ICON: Record<Edge, string> = { left: ICONS.splitRight, right: ICONS.splitRight, bottom: ICONS.splitDown, center: "M4 6h7v4H4z|M4 10h16v10H4z" };

interface Drag {
  id: string;
  source: HTMLElement;
  ghost: HTMLElement;
  hint: HTMLElement;
  snap: HTMLElement;
  marker: HTMLElement;
  picker: HTMLElement | null;
  target: DropTarget | null;
  layout: [LayoutName, number] | null;
}

export function sessionDrag(store: Store, root: HTMLElement, focusTerminal: () => void): void {
  let press: { id: string; source: HTMLElement; x: number; y: number; pointer: number } | null = null;
  let drag: Drag | null = null;

  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    const source = target.closest<HTMLElement>("[data-session-drag]");
    if (!source || target.closest("button:not([data-session-drag]), input, .x, .card-act")) return;
    press = { id: source.dataset.sessionDrag!, source, x: e.clientX, y: e.clientY, pointer: e.pointerId };
  });

  window.addEventListener("pointermove", (e) => {
    if (!press || e.pointerId !== press.pointer) return;
    if (!drag) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < THRESHOLD) return;
      if (!store.session(press.id) && !isGitTab(press.id) && !isViewTab(press.id)) return void (press = null);
      drag = start(press.id, press.source);
    }
    move(drag, e.clientX, e.clientY, e.shiftKey);
  });

  const finish = (commit: boolean) => {
    const done = drag;
    press = null;
    drag = null;
    if (!done) return;
    end(done);
    // The click that follows the release is not a click on the tab or the card.
    const swallow = (e: Event) => {
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    if (!commit) return;
    if (done.layout) store.applyLayout(done.layout[0], done.layout[1], done.id);
    else if (done.target) store.drop(done.id, done.target);
    else return;
    focusTerminal();
  };
  window.addEventListener("pointerup", (e) => press && e.pointerId === press.pointer && finish(true));
  window.addEventListener("pointercancel", () => finish(false));
  window.addEventListener("blur", () => finish(false));
  window.addEventListener("keydown", (e) => {
    if (drag && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    } else if (drag && e.key === "Shift") {
      move(drag, lastX, lastY, true);
    }
  }, true);
  window.addEventListener("keyup", (e) => drag && e.key === "Shift" && move(drag, lastX, lastY, false), true);

  let lastX = 0;
  let lastY = 0;

  /** What a dragged tab is called: a session's title, or "Git · my-app". */
  function label(id: string, source: HTMLElement): { title: string; sub: string; mark: Element } {
    const session = store.session(id);
    if (session) return { title: session.title, sub: session.workspace, mark: badge(store.agent(session.agent), true) };
    if (isViewTab(id)) return { title: source.title, sub: "", mark: icon("M4 4h16v16H4z|M4 9h16") };
    const folder = gitTabFolder(id);
    return { title: `Git · ${gitTabName(folder, store.state.workspaces)}`, sub: folder, mark: icon(ICONS.git) };
  }

  function start(id: string, source: HTMLElement): Drag {
    document.body.classList.add("session-dragging");
    source.classList.add("lifted");
    const { title, sub, mark } = label(id, source);
    const ghost = el("div", "drag-tab");
    ghost.append(mark, el("b", "no-i18n", title), el("small", "no-i18n", sub));
    const hint = el("div", "drag-hint");
    hint.append(el("b", "no-i18n", title), el("span", "sep"), el("span", "", "Tepi pane: bagi"), el("span", "", "Tengah: jadi tab"), el("span", "", "Shift: tata letak"), el("span", "sep"), el("span", "", "Esc: batal"));
    const snap = el("div", "snap-zone");
    const marker = el("div", "snap-marker");
    document.body.append(snap, marker, ghost, hint);
    const area = root.getBoundingClientRect();
    hint.style.left = `${area.left + area.width / 2}px`;
    hint.style.top = `${area.top + 46}px`;
    return { id, source, ghost, hint, snap, marker, picker: null, target: null, layout: null };
  }

  function end(d: Drag): void {
    document.body.classList.remove("session-dragging");
    d.source.classList.remove("lifted");
    for (const node of [d.ghost, d.hint, d.snap, d.marker, d.picker]) node?.remove();
    root.querySelectorAll(".tabs.drop").forEach((n) => n.classList.remove("drop"));
  }

  function move(d: Drag, x: number, y: number, shift: boolean): void {
    lastX = x;
    lastY = y;
    d.ghost.style.transform = `translate(${x + 12}px, ${y + 14}px) rotate(-1.5deg)`;
    root.querySelectorAll(".tabs.drop").forEach((n) => n.classList.remove("drop"));
    d.target = null;
    d.layout = null;
    d.snap.className = "snap-zone";
    d.marker.className = "snap-marker";
    if (shift) return layoutsAt(d, x, y);
    d.picker?.remove();
    d.picker = null;
    d.hint.hidden = false;
    const under = document.elementFromPoint(x, y) as HTMLElement | null;
    const group = under?.closest<HTMLElement>("#center > .grp");
    if (!group) return;
    const index = [...root.children].indexOf(group);
    const strip = under!.closest<HTMLElement>(".tabs");
    if (strip) return stripAt(d, strip, index, x);
    const pane = under!.closest<HTMLElement>(".pane, .assist");
    if (!pane) return;
    const below = pane.classList.contains("below") || pane.dataset.below === "1";
    const r = pane.getBoundingClientRect();
    const fx = (x - r.left) / r.width;
    const fy = (y - r.top) / r.height;
    const waiting = pane.classList.contains("assist");
    const wanted: Edge = waiting ? "center" : fx < EDGE ? "left" : fx > 1 - EDGE ? "right" : !below && fy > 1 - EDGE ? "bottom" : "center";
    // An edge that cannot split (three columns already, a lower pane taken) falls back to the middle.
    const edge = [wanted, "center" as Edge].find((e) => store.canDrop(d.id, { group: index, below, edge: e }));
    if (!edge) return;
    d.target = { group: index, below, edge };
    const box = edge === "left" ? [r.left, r.top, r.width / 2, r.height] : edge === "right" ? [r.left + r.width / 2, r.top, r.width / 2, r.height] : edge === "bottom" ? [r.left, r.top + r.height / 2, r.width, r.height / 2] : [r.left, r.top, r.width, r.height];
    show(d, box, waiting ? "Taruh di sisi ini" : LABEL[edge], LABEL_ICON[edge], edge === "center" && !waiting);
  }

  function stripAt(d: Drag, strip: HTMLElement, group: number, x: number): void {
    const tabs = [...strip.querySelectorAll<HTMLElement>(".tab[data-session-drag]")];
    const bounds = (strip.querySelector(".pane-tab-list") ?? strip).getBoundingClientRect();
    const limit = (left: number) => Math.max(bounds.left, Math.min(left, bounds.right - 2));
    const rects = tabs.map((tab) => tab.getBoundingClientRect());
    let index = rects.findIndex((r) => limit(x) < r.left + r.width / 2);
    if (index < 0) index = tabs.length;
    const to: DropTarget = { group, below: false, edge: "center", index };
    if (!store.canDrop(d.id, to)) return;
    d.target = to;
    strip.classList.add("drop");
    const s = strip.getBoundingClientRect();
    const at = rects[index]?.left ?? rects.at(-1)?.right ?? s.left + 4;
    Object.assign(d.marker.style, { left: `${limit(at - 1)}px`, top: `${s.top + 6}px`, height: `${s.height - 12}px` });
    d.marker.className = "snap-marker on";
  }

  function show(d: Drag, [left, top, width, height]: number[], label: string, path: string, tab: boolean): void {
    const inset = 6;
    Object.assign(d.snap.style, { left: `${left + inset}px`, top: `${top + inset}px`, width: `${width - inset * 2}px`, height: `${height - inset * 2}px` });
    d.snap.className = `snap-zone on${tab ? " tab" : ""}`;
    const pill = el("span", "snap-label");
    pill.append(icon(path), el("span", "", label));
    d.snap.replaceChildren(pill);
  }

  /** Shift held: the Snap Layouts picker over the panes; the side under the pointer is where the session goes. */
  function layoutsAt(d: Drag, x: number, y: number): void {
    d.hint.hidden = true;
    if (!d.picker) {
      d.picker = layoutPicker(label(d.id, d.source).title, null);
      d.picker.classList.add("floating", "dragging");
      document.body.append(d.picker);
      const area = root.getBoundingClientRect();
      d.picker.style.left = `${area.left + area.width / 2 - d.picker.offsetWidth / 2}px`;
      d.picker.style.top = `${area.top + 46}px`;
    }
    d.picker.querySelectorAll(".hot").forEach((n) => n.classList.remove("hot"));
    // Over a tile (its gaps too): the side nearest the pointer.
    const tile = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>(".lay");
    if (!tile || !d.picker.contains(tile)) return;
    const near = (n: HTMLElement) => {
      const r = n.getBoundingClientRect();
      return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    };
    const zone = [...tile.querySelectorAll<HTMLElement>("[data-zone]")].sort((a, b) => near(a) - near(b))[0];
    if (!zone) return;
    zone.classList.add("hot");
    d.layout = [zone.dataset.layout as LayoutName, Number(zone.dataset.zone)];
  }
}
