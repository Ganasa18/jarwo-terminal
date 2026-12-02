// Pieces the rail's views share: the side list's head and rows, the tiles
// in the middle, a status pill, the workspace and session pickers.
import { el } from "./dom";
import type { Session } from "./model";
import type { Store } from "./store";

export function sideHead(title: string, action?: { label: string; title: string; run: () => void }): HTMLElement {
  const head = el("div", "vh");
  head.append(el("span", "", title));
  if (action) {
    const b = el("button", "sh-btn", action.label);
    b.type = "button";
    b.title = action.title;
    b.setAttribute("aria-label", action.title);
    b.addEventListener("click", action.run);
    head.append(b);
  }
  return head;
}

export function sideSection(title: string): HTMLElement {
  return el("div", "vsec", title);
}

/** A row in the side list; `trail` sits on the right. */
export function sideRow(label: string, trail: string | HTMLElement = "", on = false, run?: () => void): HTMLElement {
  const row = el(run ? "button" : "div", `vrow${on ? " on" : ""}`);
  if (row instanceof HTMLButtonElement) {
    row.type = "button";
    row.addEventListener("click", run!);
  }
  row.append(el("span", "l", label));
  if (trail) row.append(typeof trail === "string" ? el("span", "r", trail) : trail);
  return row;
}

export type Tone = "ok" | "warn" | "off" | "info";

export function pill(text: string, tone: Tone): HTMLElement {
  return el("span", `pill2 ${tone}`, text);
}

export function dot(tone: Tone): HTMLElement {
  return el("span", `vdot ${tone}`);
}

export function tile(title: string, body: string | HTMLElement[], status?: HTMLElement): HTMLElement {
  const t = el("div", "tile");
  const h = el("div", "h");
  h.append(el("span", "", title));
  if (status) h.append(status);
  t.append(h);
  if (typeof body === "string") t.append(el("p", "", body));
  else t.append(...body);
  return t;
}

export function viewMain(title: string, sub = ""): { root: HTMLElement; body: HTMLElement } {
  const root = el("div", "vmain");
  const head = el("div", "vmh");
  head.dataset.drag = "";
  head.append(el("b", "", title));
  if (sub) head.append(el("small", "", sub));
  const body = el("div", "vbody");
  root.append(head, body);
  return { root, body };
}

const WORKSPACE_KEY = "jarwo.terminal.view-workspace";

/** The workspace the Desain / Diagram / Import Graph views read: the last
 *  one picked, else the focused session's, else the first. */
export function currentWorkspace(store: Store): string {
  const list = store.state.workspaces;
  let saved = "";
  try {
    saved = localStorage.getItem(WORKSPACE_KEY) ?? "";
  } catch {
    // The focused session's below.
  }
  if (list.some((w) => w.path === saved)) return saved;
  const focused = store.focused();
  return list.find((w) => focused?.cwd.toLowerCase().startsWith(w.path.toLowerCase()))?.path ?? list[0]?.path ?? "";
}

export function workspacePicker(store: Store, onChange: (path: string) => void): HTMLSelectElement {
  const select = el("select", "vsel");
  select.title = "Workspace";
  const current = currentWorkspace(store);
  for (const w of store.state.workspaces) {
    const o = el("option", "", w.name);
    o.value = w.path;
    o.selected = w.path === current;
    select.append(o);
  }
  select.addEventListener("change", () => {
    try {
      localStorage.setItem(WORKSPACE_KEY, select.value);
    } catch {
      // Picked again next time.
    }
    onChange(select.value);
  });
  return select;
}

/** Continued in another CLI by a handoff that left it running: a later
 *  session with the same title whose chain goes on from this one's. */
function handedOff(s: Session, all: Session[]): boolean {
  return all.some((t) => t !== s && t.alive && t.title === s.title && t.started_ms > s.started_ms && t.chain.length > s.chain.length && s.chain.every((a, i) => t.chain[i] === a));
}

/** Running agent sessions for "Kirim ke agen": the focused one first, then
 *  those in `root`; ones already handed off to another agent last. */
export function sessionPicker(store: Store, root: string): HTMLSelectElement {
  const select = el("select", "vsel");
  const inRoot = (s: Session) => s.cwd.toLowerCase().startsWith(root.toLowerCase());
  const focused = store.state.focused;
  // Typed into the CLI: any agent will do, a readable transcript is not needed
  // (OpenCode has none). Plain shells are not agents.
  const live = store.state.sessions.filter((s) => {
    const agent = store.agent(s.agent);
    return s.alive && !!agent && !agent.shell;
  });
  const old = new Set(live.filter((s) => handedOff(s, live)).map((s) => s.id));
  live.sort((a, b) => Number(old.has(a.id)) - Number(old.has(b.id)) || Number(b.id === focused) - Number(a.id === focused) || Number(inRoot(b)) - Number(inRoot(a)) || b.last_ms - a.last_ms);
  for (const s of live) {
    const o = el("option", "", `${store.agent(s.agent)?.short ?? "?"} · ${s.title}${old.has(s.id) ? " (handed off)" : ""}`);
    o.value = s.id;
    select.append(o);
  }
  if (!live.length) {
    const o = el("option", "", "No agent session is running");
    o.value = "";
    select.append(o);
    select.disabled = true;
  }
  return select;
}

/** Typed into the session's CLI, then Enter on its own (else it is a paste). */
export async function sendToSession(store: Store, id: string, text: string): Promise<void> {
  await store.backend.write(id, text.replace(/\s*\n\s*/g, " ").trim());
  await new Promise((r) => window.setTimeout(r, 120));
  await store.backend.write(id, "\r");
}
