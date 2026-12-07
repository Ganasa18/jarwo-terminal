// Telling sessions apart and picking one: where a session runs in words, its
// label with the agent's logo, and the picker for "send to an agent".
import type { Store } from "@app/state/store";
import type { Session } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";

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
function sessionWhere(store: Store, s: Session): { workspace: string; branch: string; id: string } {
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
