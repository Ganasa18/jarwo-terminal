// Jarwo Terminal window (src/terminal/mod.rs): wires the sidebar, pane
// groups, status bar and dialogs to one store (the workspace's files live
// in the Kode view, not beside the terminals). Inside Buddy the
// sessions are real (TauriBackend); opened in a plain browser the page shows
// the sample data instead (sample-backend.ts) and says so.
import "./terminal.css";
import "./dialogs.css";
import "./chat.css";
import "./views.css";
import "./spec.css";
import "./pipeline.css";
import "./pipeline-ui.css";
import "./draw-manager.css";
import "./connector.css";
import "./draw.css";
import "./draw-refs.css";
import "./draw-library.css";
import { openAgents } from "./agents-dialog";
import { agentsView } from "./agents-view";
import { connectorView } from "./connector-view";
import { specView } from "./spec-view";
import { pipelineView } from "./pipeline-view";
import { diagramView, openDiagramNext } from "./diagram-view";
import { drawView, openDesignNext } from "./draw-view";
import { graphView } from "./graph-view";
import { ideView } from "./ide-view";
import { mcpView } from "./mcp-view";
import { TauriBackend, type Backend, type WindowAction } from "./api";
import { el } from "./dom";
import { openHandoff } from "./handoff-dialog";
import { Modal } from "./modal";
import { Panes } from "./panes";
import { initRail, railLabels } from "./rail";
import { ViewTabs } from "./view-tabs";
import { openRemote } from "./remote-dialog";
import { remoteView } from "./remote-view";
import { Requests } from "./requests";
import { SampleBackend } from "./sample-backend";
import { sampleState } from "./sample";
import { openFindSession, openNewSession } from "./sessions";
import { initSidebar } from "./sidebar";
import { initStatusbar } from "./statusbar";
import { Store, type Split } from "./store";
import { usageView } from "./usage-view";
import { missing, startTranslating } from "./i18n";
import { openSettings, syncLanguage } from "./settings-dialog";
import "./settings.css";

const $ = (id: string) => document.getElementById(id)!;
// The chosen interface language, from the first paint on (i18n.ts).
startTranslating();
// In the browser preview: the words on screen that have no translation yet.
(window as unknown as { jarwoMissing: () => string[] }).jarwoMissing = missing;

async function backendAndState(): Promise<{ backend: Backend; store: Store }> {
  if ("__TAURI_INTERNALS__" in window) {
    const backend = new TauriBackend();
    try {
      const first = await backend.state();
      if (first) {
        const agents = await backend.agents(false).catch(() => []);
        const store = new Store({ sample: false, scannedAt: clock(), agents, workspaces: first.workspaces, sessions: first.sessions, groups: [], usage: [], focused: "", conpty: first.conpty }, backend);
        store.restoreLayout();
        return { backend, store };
      }
    } catch {
      // Not Buddy (a preview with a mocked bridge): sample data below.
    }
  }
  const backend = new SampleBackend();
  return { backend, store: new Store(sampleState(), backend) };
}

function clock(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function toast(text: string): void {
  document.querySelector(".toast")?.remove();
  const t = el("div", "toast", text);
  document.querySelector(".win")!.append(t);
  window.setTimeout(() => t.remove(), 4000);
}

const { backend, store } = await backendAndState();
await syncLanguage(store).catch((error: unknown) => console.warn("Unable to sync the language preference", error));
const modal = new Modal(document.querySelector<HTMLElement>(".win")!, () => panes.focusTerminal());
const size = () => panes.size();
const handoff = () => openHandoff(modal, store, size);
const newSession = (split?: Split) => openNewSession({ modal, store, size, split, toast, carry: (agent) => openHandoff(modal, store, size, agent) });
const splitPane = (split: Split) => store.canSplit(split) && newSession(split);
const findSession = () => openFindSession(modal, store);

const requests = new Requests(backend);
initSidebar($("side"), store, { newSession: () => newSession(), agents: () => openAgents(modal, store), findSession, remote: () => openRemote(modal, store), toast, focusTerminal: () => panes.focusTerminal() });
// Sessions and the views opened from the rail share one row of tabs.
const viewTabs = new ViewTabs(store, railLabels());
const panes = new Panes($("center"), store, newSession, requests, {
  files: (s) => {
    showView("kode");
    kode.openChanged(s.cwd);
  },
  handoff: (s) => {
    store.focus(s.id);
    handoff();
  },
});
panes.viewTabs = viewTabs;
initStatusbar($("status"), store);

// The rail (Koma's activity bar): Sesi is the panes above; the others are views.
const openInSesi = (id: string) => {
  showView("sesi");
  store.focus(id);
  panes.focusTerminal();
};
const kode = ideView(store, requests, toast);
const showView = initRail($("rail"), store, requests, {
  kode,
  desain: drawView(store, requests, toast),
  diagram: diagramView(store, toast),
  // Spec's flows open in Diagram, on the one asked for.
  spec: specView(store, toast, (name) => {
    openDiagramNext(name);
    showView("diagram");
  }, openInSesi),
  pipeline: pipelineView(store, () => showView("spec"), () => showView("mcp"), openInSesi, (name) => {
    openDiagramNext(name);
    showView("diagram");
  }, (name) => {
    openDesignNext(name);
    showView("desain");
  }),
  graph: graphView(store, toast),
  mcp: mcpView(store, toast),
  agen: agentsView(store, openInSesi),
  pemakaian: usageView(store),
  connector: connectorView(store, () => openAgents(modal, store)),
  remote: remoteView(store, {
    size,
    opened: (s) => {
      showView("sesi");
      store.place(s);
      panes.focusTerminal();
    },
    phone: () => openRemote(modal, store),
    toast,
  }),
}, {
  tabs: viewTabs,
  viewChanged: (key) => panes.setVisible(key === "sesi"),
  waiting: () => {
    const waiting = store.state.sessions.find((s) => s.alive && (s.state === "ask" || requests.of(s.id)));
    if (waiting) openInSesi(waiting.id);
  },
  settings: () => openSettings(modal, store),
});
viewTabs.show = showView;

backend.onOutput((o) => panes.output(o));
backend.onSession((s) => store.upsert(s));
backend.onForgot((id) => store.removed(id));

// Shortcuts win over the terminal (capture phase: xterm would take them).
// Splits use Windows Terminal's keys.
document.addEventListener("keydown", (e) => {
  const key = e.key.toLowerCase();
  const run = e.ctrlKey && !e.altKey
    ? e.shiftKey ? (key === "h" ? handoff : key === "e" ? () => showView("kode") : null) : key === "t" ? () => newSession() : key === "k" ? findSession : null
    : e.altKey && e.shiftKey && !e.ctrlKey
      ? e.code === "Equal" ? () => splitPane("right") : e.code === "Minus" ? () => splitPane("down") : null
      : null;
  if (!run) return;
  e.preventDefault();
  e.stopPropagation();
  run();
}, true);

// No Windows frame: the tab strips and the sidebar title drag the window.
document.addEventListener("mousedown", (e) => {
  const target = e.target as HTMLElement;
  if (e.button !== 0 || e.detail !== 1 || target.closest("button, input, select, textarea, .tab")) return;
  if (target.closest("[data-drag]")) void backend.window("drag");
});
document.addEventListener("dblclick", (e) => {
  const target = e.target as HTMLElement;
  if (target.closest("[data-drag]") && !target.closest("button, .tab")) void backend.window("maximize");
});
const win = document.querySelector<HTMLElement>(".win")!;

// Window buttons sit in the top-right corner of the whole window, so they
// stay whatever view is open.
const caps = document.createElement("div");
caps.className = "caps";
caps.dataset.drag = "";
for (const [cap, label, text] of [["minimize", "Minimalkan", "—"], ["maximize", "Maksimalkan", "☐"], ["close", "Tutup", "✕"]]) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cap === "close" ? "cap-close" : "";
  b.textContent = text;
  b.dataset.cap = cap;
  b.setAttribute("aria-label", label);
  caps.append(b);
}
win.append(caps);

// A file path in a chat step (or anywhere that asks) opens in Kode.
window.addEventListener("jarwo-open-file", (e) => {
  const { path, line } = (e as CustomEvent<{ path: string; line?: number }>).detail;
  showView("kode");
  kode.open(path, line);
});
document.addEventListener("click", (e) => {
  const cap = (e.target as HTMLElement).closest<HTMLElement>("[data-cap]");
  if (cap) void backend.window(cap.dataset.cap as WindowAction);
});

// Light/dark follows Windows; xterm paints on a canvas and is told.
window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => panes.retheme());
