// Jarwo Terminal window (src/app): wires the sidebar, pane
// groups, status bar and dialogs to one store (the workspace's files live
// in the Kode view, not beside the terminals). Inside Buddy the
// sessions are real (app/backend.ts); opened in a plain browser the page shows
// the sample data instead (dev/sample-backend.ts) and says so.
import { feedOutput } from "@domains/session/hooks/output-feed";
import { addFolder } from "@domains/workspace/components/add-folder";
import { openWorktreeReview } from "@domains/workspace/components/worktrees";
import "@shared/styles/base.css";
import "@shared/styles/dialogs.css";
import "@domains/session/components/chat/chat.css";
import "@domains/session/components/chat/edits.css";
import "@domains/production/components/video-card/video-card.css";
import "./styles/views";
import "@domains/spec/components/spec-page/spec.css";
import "@domains/pipeline/components/pipeline-page/pipeline.css";
import "@domains/pipeline/components/review/review.css";
import "@domains/pipeline/components/kanban/kanban.css";
import "@domains/pipeline/components/kanban/cards.css";
import "@domains/pipeline/components/kanban/metrics.css";
import "@domains/pipeline/components/kanban/workflow.css";
import "@domains/orchestration/components/orchestration-page/orchestration.css";
import "@domains/qa/components/qa-view/qa.css";
import "@domains/design/components/design-manager/design-manager.css";
import "@domains/design/components/design-page/design.css";
import "@domains/design/components/design-page/chrome.css";
import "@domains/design/components/references/refs.css";
import "@domains/design/components/library/library.css";
import { openSpecNext, specView } from "@domains/spec/components/spec-page";
import { rememberWorkspace } from "@domains/workspace/components/workspace-picker";
import { openPipelineNext, pipelineView } from "@domains/pipeline/components/pipeline-page";
import { orchestrationView } from "@domains/orchestration/components/orchestration-page";
import { openQaNext, qaView } from "@domains/qa/components/qa-view";
import { diagramView, openDiagramNext } from "@domains/diagram/components/diagram-page";
import { drawView, openDesignNext } from "@domains/design/components/design-page";
import { ideView } from "@domains/workspace/components/ide";
import { createTauriBackend, type Backend, type WindowAction } from "./backend";
import { openHandoff } from "@domains/session/components/handoff-dialog";
import { Modal } from "@shared/ui/organisms/modal/modal";
import { Panes } from "./layout/panes/panes";
import { initRail, railLabels } from "./layout/rail/rail";
import { followPluginTheme } from "./plugin-theme";
import { startPlugins } from "./plugins";
import { contributions } from "@domains/plugin";
import { ViewTabs } from "./layout/view-tabs/view-tabs";
import { openRemote } from "@domains/remote/components/remote-dialog";
import { remoteView } from "@domains/remote/components/remote-view";
import { Requests } from "@domains/session";
import { SampleBackend } from "@dev/sample-backend";
import { sampleState } from "@dev/fixtures/sample";
import { openFindSession, openNewSession } from "@domains/session/components/session-dialogs";
import { initSidebar } from "./layout/sidebar/sidebar";
import { tools } from "./layout/tools";
import { initStatusbar } from "./layout/statusbar/statusbar";
import { Store, type Split } from "./state/store";
import { usageView } from "@domains/agent/components/usage";
import { missing, setLang, startTranslating } from "@shared/i18n/index";
import { settingsPage, syncLanguage } from "@domains/settings/components/settings-page";
import { useNamedStyles } from "@domains/design";
import { toast } from "@shared/ui/organisms/toast/toast";

const $ = (id: string) => document.getElementById(id)!;
// The chosen interface language, from the first paint on (shared/i18n/index.ts).
startTranslating();
// In the browser preview: the words on screen that have no translation yet.
(window as unknown as { jarwoMissing: typeof missing }).jarwoMissing = missing;
// And a switch of the interface language, for checks that look at both.
(window as unknown as { jarwoLang: typeof setLang }).jarwoLang = setLang;

async function backendAndState(): Promise<{ backend: Backend; store: Store }> {
  if ("__TAURI_INTERNALS__" in window) {
    const backend = createTauriBackend();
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


const { backend, store } = await backendAndState();
await syncLanguage(store).catch((error: unknown) => console.warn("Unable to sync the language preference", error));
// The design looks the owner keeps (Setelan › Gaya desain), for the canvas agent and Spec.
void backend.designStyles().then((c) => useNamedStyles(c.styles, c.mix), (error: unknown) => console.warn("Unable to load the design styles", error));
const modal = new Modal(document.querySelector<HTMLElement>(".win")!, () => panes.focusTerminal());
const size = () => panes.size();
const handoff = () => openHandoff(modal, store, size);
const newSession = (split?: Split) => openNewSession({ modal, store, size, split, toast, carry: (agent) => openHandoff(modal, store, size, agent) });
const splitPane = (split: Split) => store.canSplit(split) && newSession(split);
const findSession = () => openFindSession(modal, store);

const requests = new Requests(backend);
/** A Chat picture card's page, in its workspace, on that diagram or blueprint (and document). */
function openCard(card: { kind: "diagram" | "spec"; name: string; root: string; docs?: string[] }): void {
  rememberWorkspace(store, card.root);
  if (card.kind === "diagram") {
    openDiagramNext(card.name);
    showView("diagram");
  } else {
    openSpecNext(card.name, card.docs?.[0] ?? "");
    showView("spec");
  }
}
initSidebar($("side"), store, { newSession: () => newSession(), findSession, addFolder: () => void addFolder(modal, store, toast), focusTerminal: () => panes.focusTerminal(), worktree: (wt) => openWorktreeReview(modal, store, wt, toast) });
// Sessions and the views opened from the rail share one row of tabs.
const viewTabs = new ViewTabs(store, railLabels());
const panes = new Panes($("center"), store, newSession, requests, {
  edits: (id, paths) => kode.followEdits(id, paths),
  files: (s) => {
    showView("kode");
    kode.openChanged(s.cwd);
  },
  review: (s) => openWorktreeReview(modal, store, { path: s.cwd, branch: s.branch }, toast),
  handoff: (s) => {
    store.focus(s.id);
    handoff();
  },
  openCard: (card) => openCard(card),
});
// A phone's "Buka di PC" on a picture card: the window comes forward on that page.
backend.onOpenCard((card) => {
  void backend.window("focus");
  openCard(card);
});
panes.viewTabs = viewTabs;
// The orchestrator needs the owner (a card in Review or blocked, the queue stopped): a toast.
backend.onAttention((e) => toast(e.text));

// The rail (Koma's activity bar): Sesi is the panes above; the others are views.
const openInSesi = (id: string) => {
  showView("sesi");
  store.focus(id);
  panes.focusTerminal();
};
const kode = ideView(store, requests);
const settings = settingsPage(store, (s) => {
  showView("sesi");
  store.place(s);
  panes.focusTerminal();
});
const openMcp = () => {
  settings.select("mcp");
  showView("setelan");
};
const rail = initRail($("rail"), store, requests, {
  kode,
  desain: drawView(store, requests),
  diagram: diagramView(store),
  // Spec's flows open in Diagram, on the one asked for.
  spec: specView(store, (name) => {
    openDiagramNext(name);
    showView("diagram");
  }, openInSesi),
  pipeline: pipelineView(store, () => showView("spec"), openMcp, openInSesi, (name) => {
    openDiagramNext(name);
    showView("diagram");
  }, (name) => {
    openDesignNext(name);
    showView("desain");
  }, () => showView("orkestrasi"), (tester, vm) => {
    openQaNext(tester, vm);
    showView("qa");
  }),
  orkestrasi: orchestrationView(store, (name) => {
    openPipelineNext(name);
    showView("pipeline");
  }, openMcp),
  qa: qaView(store, requests, () => showView("orkestrasi")),
  pemakaian: usageView(store),
  setelan: settings,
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
  waiting: () => {
    const waiting = store.state.sessions.find((s) => s.alive && (s.state === "ask" || requests.of(s.id)));
    if (waiting) openInSesi(waiting.id);
  },
  git: () => openGit(),
});
const showView = rail.show;

const plugins = startPlugins({
  store,
  modal,
  rail,
  session: (id) => openInSesi(id),
  code: (workspace, path) => {
    showView("kode");
    if (path) kode.open(`${workspace}/${path}`);
    else kode.openChanged(workspace);
  },
  git: () => openGit(),
  manage: () => {
    settings.select("plugin");
    showView("setelan");
  },
});
contributions.subscribe(initStatusbar($("status"), store, plugins.status));

backend.onOutput((o) => {
  panes.output(o);
  feedOutput(o);
});
backend.onSession((s) => store.upsert(s));
backend.onForgot((id) => store.removed(id));

/** Ctrl+Shift+G: the focused session's folder in a Git pane beside it. */
const openGit = () => {
  const session = store.focused();
  if (!session) return;
  showView("sesi");
  store.openGit(session.cwd);
};

const win = document.querySelector<HTMLElement>(".win")!;
const dock = tools(win, store, {
  show: showView, session: openInSesi,
  edit: (path, line) => { showView("kode"); kode.open(path, line); },
  board: name => { openPipelineNext(name); showView("pipeline"); },
  commands: {
    "Sesi baru": () => newSession(), "Cari sesi": findSession,
    "Git · perubahan dan diff": openGit, "Handoff": handoff,
    "MCP": openMcp, "Skill": () => { settings.select("skill"); showView("setelan"); }, "Perintah plugin": plugins.palette,
    "Panel sesi": rail.toggleSide,
    ...Object.fromEntries(Object.entries(railLabels()).map(([key, name]) => [name, () => showView(key)])),
  },
});
const shortcuts: Record<string, () => void> = {
  k: dock.menu, p: () => dock.open("files", true), b: rail.toggleSide,
  j: dock.toggle, n: () => newSession(), t: () => newSession(),
};
// Splits use Windows Terminal's keys.
document.addEventListener("keydown", (e) => {
  const key = e.key.toLowerCase();
  if (e.defaultPrevented || e.isComposing || document.querySelector(".scrim, dialog[open]")) return;
  if ((e.target as Element).closest?.(".monaco-editor, .xterm") && !e.shiftKey && key !== "t") return;
  const run = (e.ctrlKey || e.metaKey) && !e.altKey
    ? e.shiftKey ? (key === "f" ? () => dock.open("search", true) : key === "h" ? handoff : key === "e" ? () => showView("kode") : key === "g" ? openGit : key === "p" ? plugins.palette : null) : shortcuts[key]
    : e.altKey && e.shiftKey && !e.ctrlKey
      ? e.code === "Equal" ? () => splitPane("right") : e.code === "Minus" ? () => splitPane("down") : e.code === "Digit0" && store.isSplit() ? () => { store.unsplit(); panes.focusTerminal(); } : null
      : null;
  if (!run && !plugins.key(e)) return;
  e.preventDefault();
  e.stopPropagation();
  run?.();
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
// Window buttons sit in the top-right corner of the whole window, so they
// stay whatever view is open.
const caps = document.createElement("div");
caps.className = "caps";
caps.dataset.drag = "";
for (const [cap, label, text] of [["minimize", "Minimalkan", "—"], ["maximize", "Maksimalkan", "☐"], ["close", "Sembunyikan ke tray", "✕"]]) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cap === "close" ? "cap-close" : "";
  b.textContent = text;
  b.dataset.cap = cap;
  b.title = label;
  b.setAttribute("aria-label", label);
  caps.append(b);
}
win.append(caps);

// A file path in a chat step (or anywhere that asks) opens in Kode.
window.addEventListener("jarwo-open-file", (e) => {
  const { path, line, changes, beside, diff } = (e as CustomEvent<{ path: string; line?: number; changes?: boolean; beside?: string; diff?: string }>).detail;
  if (beside && !win.dataset.view) {
    store.focus(beside);
    dock.preview(path, diff);
    return;
  }
  showView("kode");
  kode.open(path, line, changes);
});
document.addEventListener("click", (e) => {
  const cap = (e.target as HTMLElement).closest<HTMLElement>("[data-cap]");
  if (cap) void backend.window(cap.dataset.cap as WindowAction);
});

// Light/dark follows Windows; update xterm's own theme.
window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => panes.retheme());
// A plugin's theme (Setelan › Plugin) over it.
followPluginTheme(backend, () => panes.retheme());
