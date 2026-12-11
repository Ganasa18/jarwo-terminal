// Text on the Workflow page that follows a session live (what its agent is doing,
// how long it has run) without redrawing the page: the elements are registered
// here and updated on every store change, and once a minute for the clock.
import type { Store } from "@app/state/store";

type Field = "detail" | "since";
interface Live { el: HTMLElement; session: string; field: Field }

const watched = new Set<Live>();
let store: Store | null = null;

function refresh(): void {
  for (const live of watched) {
    if (!live.el.isConnected) { watched.delete(live); continue; }
    const s = store?.session(live.session);
    if (!s) continue;
    const text = live.field === "detail" ? s.detail : `${Math.max(0, Math.round((Date.now() - s.started_ms) / 60000))}m`;
    if (text && live.el.textContent !== text) live.el.textContent = text;
  }
}

/** Fill `el` from the session now and keep it current; keeps its own text when there is no session. */
export function liveText<E extends HTMLElement>(from: Store, session: string, field: Field, el: E): E {
  if (!store) {
    store = from;
    from.subscribe(refresh);
    setInterval(refresh, 30_000);
  }
  if (session) {
    // Registered elements are dropped once they leave the page (refresh above).
    watched.add({ el, session, field });
    const s = from.session(session);
    if (s) el.textContent = field === "detail" ? s.detail || el.textContent || "" : `${Math.max(0, Math.round((Date.now() - s.started_ms) / 60000))}m`;
  }
  return el;
}
