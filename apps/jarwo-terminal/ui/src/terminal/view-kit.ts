// Pieces the rail's views share: the side list's head and rows, the tiles
// in the middle, a status pill, the workspace and session pickers.
import { badge, el } from "./dom";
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
    o.dataset.noI18n = "";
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

const normalized = (path: string) => path.replace(/^\\\\\?\\/, "").replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();
const inside = (path: string, parent: string) => normalized(path) === normalized(parent) || normalized(path).startsWith(`${normalized(parent)}/`);

/** Where a session runs, for telling sessions apart: its workspace (the
 *  deepest one it is inside, else its folder's name), branch and a short id.
 *  Never its title: every new session is called "Codex baru" or "Claude". */
export function sessionWhere(store: Store, s: Session): { workspace: string; branch: string; id: string } {
  const ws = [...store.state.workspaces].sort((a, b) => b.path.length - a.path.length).find((w) => inside(s.cwd, w.path));
  const folder = s.cwd.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
  return { workspace: ws?.name || s.workspace || folder || "Folder lokal", branch: s.branch ?? "", id: s.id.slice(-6) };
}

/** "todo-harian · main · #1a2b3c": a session in words, the agent left to its logo. */
export function sessionText(store: Store, s: Session): string {
  const w = sessionWhere(store, s);
  return [w.workspace, w.branch, `#${w.id}`].filter(Boolean).join(" · ");
}

/** The agent's logo, the workspace, then branch and id quieter. */
export function sessionLabel(store: Store, s: Session | undefined, fallback = "Sesi agen"): HTMLElement {
  const box = el("span", "sess-label");
  if (!s) {
    box.append(el("b", "", fallback));
    return box;
  }
  const w = sessionWhere(store, s);
  const name = store.agent(s.agent)?.name ?? s.agent;
  box.dataset.noI18n = "";
  const logo = badge(store.agent(s.agent), true);
  logo.title = name;
  logo.setAttribute("aria-label", name);
  box.title = `${name} · ${sessionText(store, s)} · ${s.cwd}`;
  box.append(logo, el("b", "", w.workspace), el("small", "", [w.branch, `#${w.id}`].filter(Boolean).join(" · ")));
  return box;
}

/** A session picker with the chosen session's logo in front: the <select>
 *  stays the state, so callers read and set `.value` as before. */
export function sessionField(store: Store, select: HTMLSelectElement): HTMLElement {
  const box = el("span", "sess-pick");
  const logo = el("span", "sess-pick-logo");
  const show = () => {
    const s = store.session(select.value);
    logo.replaceChildren(...(s ? [badge(store.agent(s.agent), true)] : []));
    box.classList.toggle("none", !s);
  };
  select.addEventListener("change", show);
  show();
  box.append(logo, select);
  return box;
}

/** Running agent sessions for "Kirim ke agen": the focused one first, then
 *  those in `root`; ones already handed off to another agent last. */
export function sessionPicker(store: Store, root: string): HTMLSelectElement {
  const select = el("select", "vsel");
  const inRoot = (s: Session) => !root || inside(s.cwd, root);
  const focused = store.state.focused;
  // Typed into the CLI: any agent will do, a readable transcript is not needed
  // (OpenCode has none). Plain shells are not agents.
  const live = store.state.sessions.filter((s) => {
    const agent = store.agent(s.agent);
    return s.alive && !!agent && !agent.shell;
  });
  const old = new Set(live.filter((s) => handedOff(s, live)).map((s) => s.id));
  live.sort((a, b) => Number(inRoot(b)) - Number(inRoot(a)) || Number(old.has(a.id)) - Number(old.has(b.id)) || Number(b.id === focused) - Number(a.id === focused) || b.last_ms - a.last_ms);
  const available = live.some(inRoot);
  if (!available) {
    const empty = el("option", "", "Tidak ada sesi agen aktif di workspace ini");
    empty.value = "";
    select.append(empty);
  }
  for (const s of live) {
    // A native option cannot carry the logo: sessionField shows it beside the box.
    const label = `${sessionText(store, s)}${old.has(s.id) ? " (dialihkan)" : ""}`;
    const o = el("option", "", label);
    o.value = s.id;
    o.title = `${store.agent(s.agent)?.name ?? s.agent} · ${label} · ${s.cwd}`;
    o.disabled = !inRoot(s);
    select.append(o);
  }
  select.disabled = !available;
  select.style.maxWidth = "100%";
  select.style.minWidth = "0";
  const describe = () => { select.title = select.selectedOptions[0]?.textContent ?? "Sesi agen"; };
  select.addEventListener("change", describe);
  describe();
  return select;
}

/** Typed into the session's CLI, then Enter on its own (else it is a paste). */
export async function sendToSession(store: Store, id: string, text: string): Promise<void> {
  await store.backend.submit(id, text.replace(/\s*\n\s*/g, " ").trim());
}
