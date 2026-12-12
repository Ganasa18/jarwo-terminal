// The Workflow diagram: the stages are hubs on one path (Antrean → Dikerjakan →
// Review → QA → Selesai) and every card at work hangs off the hub of its stage,
// so the parallel work and where each card is stand out. Drawn at its own size on
// a canvas the owner pans and zooms (it opens zoomed out to fit). When a card
// changes stage its node glides to the new hub; the edges follow every frame.
import type { FlowCard } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { hubOf, queueOrder, slot, type Box, type Hub } from "../../../model/diagram";
import type { Page } from "../../../model/stages";
import type { KanbanCtx } from "../context";
import { liveText } from "./workflow-live";

const NODE = { w: 236, h: 76 };
const MID = 330;
const GAP = 150;
const WIDTH: Record<Hub, number> = { q: 230, run: 180, rev: 180, qa: 180, done: 230 };
const COLOR: Record<string, string> = { dikerjakan: "var(--busy)", review: "var(--ask)", qa: "var(--ask)", terblokir: "var(--err-text)" };
const STATUS: Record<string, string> = { dikerjakan: "Dikerjakan", review: "Review", qa: "QA di VM", terblokir: "Terblokir" };

interface View { x: number; y: number; s: number }
interface Node { el: HTMLElement; card: FlowCard; hub: Hub; x: number; y: number; tx: number; ty: number; ghost?: boolean }

// Kept across redraws, per blueprint: the owner's pan and zoom, and where each node was.
const views = new Map<string, View>();
const placed = new Map<string, Map<string, { x: number; y: number; hub: Hub; i: number }>>();

export function workflowDiagram(ctx: KanbanCtx, openPage: (page: Page) => void, pickedId = ""): HTMLElement {
  const { flow } = ctx;
  const { cards, orch } = flow.pipeline;
  const key = `${ctx.root}\n${ctx.name}`;
  const review = ctx.orchestration?.after_done !== "selesai" || cards.some((c) => c.status === "review");
  const qa = Boolean(ctx.orchestration?.qa.enabled) || cards.some((c) => c.status === "qa");
  const hubs: Hub[] = ["q", "run", ...(review ? ["rev" as const] : []), ...(qa ? ["qa" as const] : []), "done"];
  const xs = new Map<Hub, number>();
  let x = 0;
  for (const hub of hubs) { xs.set(hub, x); x += WIDTH[hub] + GAP; }
  const width = x - GAP;
  const height = MID * 2;

  const root = el("div", "wf-diagram");
  const canvas = el("div", "wf-canvas");
  const world = el("div", "wf-world");
  world.style.width = `${width}px`;
  world.style.height = `${height}px`;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.innerHTML = '<defs><marker id="wf-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="context-stroke"/></marker></defs><g></g>';
  const edgesEl = svg.querySelector("g")!;
  world.append(svg);
  canvas.append(world);
  root.append(canvas);

  // Hubs.
  const queue = queueOrder(cards, flow.ready);
  const done = cards.filter((c) => c.status === "selesai").reverse();
  const hubEl = new Map<Hub, HTMLElement>();
  const more = (hidden: number) => {
    if (hidden <= 0) return [];
    const link = ctx.button(`+${hidden} lainnya · Pekerjaan`, () => openPage("tasks"));
    link.classList.add("wf-more");
    return [link];
  };
  const head = (title: string, count: string) => {
    const row = el("div", "wf-hub-head");
    row.append(el("b", "", title), el("em", "no-i18n", count));
    return row;
  };
  for (const hub of hubs) {
    const box = el("div", `wf-hub ${hub}`);
    box.style.left = `${xs.get(hub)}px`;
    box.style.width = `${WIDTH[hub]}px`;
    if (hub === "q") {
      box.append(head("Antrean", String(queue.length)));
      if (!cards.length) box.append(el("p", "sp-dim", flow.issue_running ? "Issue Generator berjalan" : "Menunggu pembuatan issue"));
      for (const item of queue.slice(0, 3)) {
        const chip = el("div", `wf-chip${item.waits ? " waits" : ""}`);
        chip.dataset.q = item.card.id;
        chip.append(el("code", "no-i18n", item.card.id), el("span", item.waits ? "" : "no-i18n", item.waits ? `tunggu ${item.waits}` : item.card.title));
        box.append(chip);
      }
      box.append(...more(queue.length - 3));
    } else if (hub === "done") {
      box.append(head("Selesai", `${done.length}/${cards.length}`));
      const bar = el("div", "wf-bar");
      const fill = el("i");
      fill.style.width = `${cards.length ? (done.length / cards.length) * 100 : 0}%`;
      bar.append(fill);
      box.append(bar);
      for (const card of done.slice(0, 3)) {
        const chip = el("div", "wf-chip ok");
        chip.append(el("code", "no-i18n", card.id), el("span", "no-i18n", card.title));
        box.append(chip);
      }
      box.append(...more(done.length - 3));
    } else {
      const here = cards.filter((c) => hubOf(c.status) === hub);
      const title = hub === "run" ? "Dikerjakan" : hub === "qa" ? "QA di VM" : ctx.orchestration?.after_done === "review" ? "Review pemilik" : "Review AI";
      const label = el("b");
      label.append(el("i", `wf-dot ${hub}`), document.createTextNode(title));
      const busy = cards.filter((c) => c.status === "dikerjakan").length;
      box.append(label, el("small", "", hub === "run" ? `${here.length} issue · ${busy}/${orch.parallel || 1} slot` : `${here.length} issue`));
    }
    hubEl.set(hub, box);
    world.append(box);
  }

  // Card nodes, grouped by hub in board order.
  const nodes = new Map<string, Node>();
  const counts = new Map<Hub, number>();
  for (const card of cards) {
    const hub = hubOf(card.status);
    if (hub === "q" || hub === "done") continue;
    counts.set(hub, (counts.get(hub) ?? 0) + 1);
    const node = cardNode(ctx, card, card.id === pickedId);
    nodes.set(card.id, { el: node, card, hub, x: 0, y: 0, tx: 0, ty: 0 });
    world.append(node);
  }
  if (!nodes.size && cards.length) {
    const quiet = el("p", "sp-dim wf-quiet", "Tidak ada issue yang sedang jalan");
    quiet.style.left = `${xs.get("run")}px`;
    quiet.style.top = `${MID + 60}px`;
    world.append(quiet);
  }

  // Pan and zoom, kept per blueprint.
  const view: View = views.get(key) ?? { x: 0, y: 0, s: 1 };
  const apply = () => {
    world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.s})`;
    root.querySelector(".wf-zoom-level")!.textContent = `${Math.round(view.s * 100)}%`;
    views.set(key, { ...view });
  };
  const zoomAt = (factor: number, px: number, py: number) => {
    const s = Math.min(2, Math.max(0.3, view.s * factor));
    view.x = px - ((px - view.x) * s) / view.s;
    view.y = py - ((py - view.y) * s) / view.s;
    view.s = s;
    apply();
  };
  // What is drawn (hubs and nodes), measured once laid out; fitting frames it, not the empty world.
  const content = { x0: 0, y0: 0, x1: width, y1: height };
  const fit = () => {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    const cw = content.x1 - content.x0 + 40, ch = content.y1 - content.y0 + 60;
    view.s = Math.min(0.9, (r.width - 32) / cw, (r.height - 64) / ch);
    view.x = (r.width - cw * view.s) / 2 - (content.x0 - 20) * view.s;
    view.y = (r.height - 52 - ch * view.s) / 2 - (content.y0 - 30) * view.s;
    apply();
  };
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  let drag: { x: number; y: number; sx: number; sy: number } | null = null;
  let moved = false;
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX - view.x, y: e.clientY - view.y, sx: e.clientX, sy: e.clientY };
    moved = false;
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (!moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 4) {
      moved = true;
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add("grabbing");
    }
    if (moved) { view.x = e.clientX - drag.x; view.y = e.clientY - drag.y; apply(); }
  });
  const release = () => { drag = null; canvas.classList.remove("grabbing"); };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  // A drag is not a click on the node under it.
  canvas.addEventListener("click", (e) => { if (moved) { e.stopPropagation(); moved = false; } }, true);

  function zoomBar(): HTMLElement {
    const bar = el("div", "wf-zoom");
    const centre = (f: number) => () => { const r = canvas.getBoundingClientRect(); zoomAt(f, r.width / 2, r.height / 2); };
    const out = ctx.button("−", centre(1 / 1.2));
    out.setAttribute("aria-label", "Perkecil");
    const inn = ctx.button("+", centre(1.2));
    inn.setAttribute("aria-label", "Perbesar");
    const real = ctx.button("100%", () => { view.s = 1; view.x = 16; view.y = 16; apply(); });
    real.classList.add("no-i18n");
    bar.append(out, el("span", "wf-zoom-level no-i18n", "100%"), inn, real, ctx.button("Pas layar", fit), el("span", "sp-dim", "scroll = zoom · seret = geser"));
    return bar;
  }

  root.append(zoomBar());

  // Lay out once the page is on screen (hub heights), then move nodes to their places.
  const box = (hub: Hub): Box => {
    const h = hubEl.get(hub)!.offsetHeight || 60;
    return { x: xs.get(hub)!, y: MID - h / 2, w: WIDTH[hub], h };
  };
  requestAnimationFrame(() => {
    if (!root.isConnected) return;
    for (const [hub, e] of hubEl) e.style.top = `${box(hub).y}px`;
    const before = placed.get(key);
    const next = new Map<string, { x: number; y: number; hub: Hub; i: number }>();
    // A card that stays at its hub keeps its place; the others take the free places nearest the hub.
    const taken = new Map<Hub, Set<number>>();
    const place = new Map<string, number>();
    for (const [id, n] of nodes) {
      const was = before?.get(id);
      const used = taken.get(n.hub) ?? new Set<number>();
      taken.set(n.hub, used);
      if (was?.hub === n.hub && !used.has(was.i)) { used.add(was.i); place.set(id, was.i); }
    }
    for (const [id, n] of nodes) {
      if (place.has(id)) continue;
      const used = taken.get(n.hub)!;
      let i = 0;
      while (used.has(i)) i++;
      used.add(i);
      place.set(id, i);
    }
    for (const [id, n] of nodes) {
      const i = place.get(id)!;
      const target = slot(box(n.hub), i, NODE);
      const was = before?.get(id);
      // A card new to the diagram comes in from the queue.
      const from = was ?? (before ? { x: box("q").x + box("q").w - NODE.w / 2, y: MID - NODE.h / 2 } : target);
      Object.assign(n, { x: from.x, y: from.y, tx: target.x, ty: target.y });
      next.set(id, { ...target, hub: n.hub, i });
    }
    // A card that left the diagram glides into its hub (Selesai or back to the queue) and fades.
    for (const [id, was] of before ?? []) {
      if (nodes.has(id)) continue;
      const card = cards.find((c) => c.id === id);
      if (!card) continue;
      const hub = hubOf(card.status) === "done" ? "done" : "q";
      const ghost = cardNode(ctx, { ...card, status: was.hub === "qa" ? "qa" : was.hub === "rev" ? "review" : "dikerjakan" }, false);
      ghost.classList.add("wf-leaving");
      ghost.tabIndex = -1;
      world.append(ghost);
      const to = box(hub);
      nodes.set(`ghost:${id}`, { el: ghost, card, hub, x: was.x, y: was.y, tx: to.x + to.w / 2 - NODE.w / 2, ty: MID - NODE.h / 2, ghost: true });
      setTimeout(() => { ghost.remove(); nodes.delete(`ghost:${id}`); }, 900);
    }
    placed.set(key, next);
    const boxes = [...hubs.map(box), ...[...next.values()].map((p) => ({ x: p.x, y: p.y, w: NODE.w, h: NODE.h }))];
    Object.assign(content, {
      x0: Math.min(...boxes.map((b) => b.x)), y0: Math.min(...boxes.map((b) => b.y)),
      x1: Math.max(...boxes.map((b) => b.x + b.w)), y1: Math.max(...boxes.map((b) => b.y + b.h + (b.h === NODE.h ? 30 : 0))),
    });
    if (views.has(key)) apply(); else fit();
    const frame = () => {
      if (!root.isConnected) return;
      let moving = false;
      for (const n of nodes.values()) {
        n.x += (n.tx - n.x) * 0.16;
        n.y += (n.ty - n.y) * 0.16;
        if (Math.abs(n.tx - n.x) + Math.abs(n.ty - n.y) > 0.5) moving = true; else { n.x = n.tx; n.y = n.ty; }
        n.el.style.transform = `translate(${n.x}px, ${n.y}px)`;
      }
      edgesEl.innerHTML = edges();
      if (moving || [...nodes.values()].some((n) => n.ghost)) requestAnimationFrame(frame);
    };
    frame();
  });

  function edges(): string {
    let out = "";
    const path = (d: string, color: string, cls = "") => `<path d="${d}" class="wf-edge ${cls}" style="stroke:${color}" marker-end="url(#wf-arrow)"/>`;
    const across = (x1: number, y1: number, x2: number, y2: number) => { const m = (x1 + x2) / 2; return `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`; };
    for (let i = 1; i < hubs.length; i++) {
      const a = box(hubs[i - 1]), b = box(hubs[i]);
      out += path(across(a.x + a.w, MID - 8, b.x, MID - 8), "var(--text-muted)", "pend");
    }
    if (review && cards.some((c) => (c.revisions ?? 0) > 0 && (c.status === "dikerjakan" || c.status === "review"))) {
      const a = box("rev"), b = box("run");
      out += path(across(a.x, MID + 14, b.x + b.w, MID + 14), "var(--ask)", "pend");
      out += `<text x="${(a.x + b.x + b.w) / 2}" y="${MID + 34}" class="wf-edge-label" fill="var(--ask)">revisi</text>`;
    }
    for (const n of nodes.values()) {
      if (n.ghost) continue;
      const h = box(n.hub);
      const above = n.y + NODE.h / 2 < MID;
      const hx = h.x + h.w / 2, hy = above ? h.y : h.y + h.h, nx = n.x + NODE.w / 2, ny = above ? n.y + NODE.h : n.y;
      const blocked = n.card.status === "terblokir";
      out += path(`M${hx} ${hy}C${hx} ${(hy + ny) / 2} ${nx} ${(hy + ny) / 2} ${nx} ${ny}`, COLOR[n.card.status] ?? "var(--border)", blocked ? "pend" : "flow");
      if (blocked) {
        const lx = n.x + NODE.w - 30, ly = above ? n.y : n.y + NODE.h, d = above ? -26 : 26;
        out += path(`M${lx - 26} ${ly}C${lx - 26} ${ly + d} ${lx} ${ly + d} ${lx} ${ly}`, "var(--err-text)", "pend");
        out += `<text x="${lx - 13}" y="${ly + d + (above ? -6 : 14)}" class="wf-edge-label" fill="var(--err-text)">coba lagi</text>`;
      }
    }
    // A queued card waits on one at work.
    const q = hubEl.get("q")!;
    for (const item of queue.slice(0, 3)) {
      const dep = item.waits && nodes.get(item.waits);
      const chip = dep && q.querySelector<HTMLElement>(`[data-q="${CSS.escape(item.card.id)}"]`);
      if (!dep || !chip) continue;
      const qb = box("q");
      out += path(across(qb.x + qb.w, qb.y + chip.offsetTop + chip.offsetHeight / 2, dep.x, dep.y + NODE.h / 2), "var(--warn)", "pend");
    }
    return out;
  }

  return root;
}

function cardNode(ctx: KanbanCtx, card: FlowCard, chosen: boolean): HTMLElement {
  const session = ctx.store.session(card.status === "qa" && card.tester ? card.tester : card.reviewer && card.status === "review" ? card.reviewer : card.session);
  const node = ctx.button("", () => { ctx.ui.workflowNode = card.id; ctx.redraw(); });
  node.className = "wf-node";
  node.dataset.status = card.status;
  node.dataset.flowFocus = `workflow-node-${card.id}`;
  node.setAttribute("aria-pressed", String(chosen));
  const top = el("span", "wf-node-top");
  top.append(el("code", "no-i18n", card.id), liveText(ctx.store, session?.id ?? "", "since", el("span", "wf-node-time no-i18n")));
  const agent = session ? ctx.store.agent(session.agent)?.name || session.agent : "";
  const extra = [STATUS[card.status], agent, card.revisions ? `revisi ${card.revisions}×` : "", card.retries ? `dicoba ulang ${card.retries}×` : ""].filter(Boolean).join(" · ");
  const meta = el("small");
  meta.append(el("i", `wf-dot ${card.status}`), el("span", "", extra));
  const out = liveText(ctx.store, session?.id ?? "", "detail", el("span", "wf-node-out no-i18n", card.notes.at(-1) ?? ""));
  node.append(top, el("b", "no-i18n", card.title), meta, out);
  return node;
}
