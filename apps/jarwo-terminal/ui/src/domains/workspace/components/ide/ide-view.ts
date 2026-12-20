// Kode — the IDE mode (Koma's coding view, Apache-2.0; Monaco as there).
// Files of a workspace in tabs beside a running agent's chat: the lines the
// agent changed since the last commit are marked in the gutter, a diff tab
// compares with that commit (and puts a part back), a file the agent writes
// while the owner edits it raises a banner instead of being overwritten.
// Ctrl+P opens a file, selecting lines offers "Tanya agen" / "Minta ubah".
//
// Tabs are hooks/use-editor-tabs.ts; this container owns Monaco and puts
// the parts/ together.
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import type { Requests } from "@domains/session";
import { errorMessage } from "@shared/helpers/error";
import { el } from "@shared/helpers/dom";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { toast } from "@shared/ui/organisms/toast/toast";
import type * as Monaco from "monaco-editor";
import { followPlugins } from "./editor/plugin-code";
import { useEditorTabs, type TabItem } from "../../hooks/use-editor-tabs";
import { contributions } from "@domains/plugin";
import { currentWorkspace } from "../workspace-picker/workspace-picker";
import type { IdeCtx, IdeEditor } from "./context";
import { loadMonaco, themeName } from "./editor/monaco";
import { Docs, type Doc } from "./editor/open-files";
import { changedSpan, liveDecorations, type ChangedSpan } from "./editor/live-edits";
import { PluginEditors } from "./editor/plugin-editors";
import { IdeSide } from "./file-tree/file-tree";
import { blameLayer } from "./parts/blame";
import { ChatPane } from "./parts/chat-pane";
import { paintChrome } from "./parts/chrome";
import { markChanges, showDiff } from "./parts/diff-view";
import { fileHistory } from "./parts/file-history";
import { quickOpen } from "./parts/quick-open";
import { selectionMenu } from "./parts/selection-menu";
import { paintTabs } from "./parts/tabs-bar";

export interface Kode extends View {
  open(path: string, line?: number, changes?: boolean): void;
  /** The files a session changed: the workspace it runs in, first change open. */
  openChanged(cwd: string): void;
  followEdits(id: string, paths: string[]): void;
}

export function ideView(store: Store, requests: Requests): Kode {
  let workspace = currentWorkspace(store);
  const side = new IdeSide(store, {
    open: (p, line) => void open(p, line),
    diff: (p) => void open(p, undefined, "diff"),
    workspace: () => workspace,
    setWorkspace: (p) => {
      workspace = p;
      closeAll();
    },
  });
  const { root, body } = viewMain("Kode", "File proyek di samping agen");
  const hidden = <T extends HTMLElement>(node: T) => ((node.hidden = true), node);
  const els = {
    tabsBar: el("div", "tabs ide-tabsbar"),
    crumb: el("div", "ide-crumb"),
    banner: hidden(el("div", "ide-banner")),
    diffBar: hidden(el("div", "ide-diffbar")),
    editorHost: el("div", "ide-editor"),
    diffHost: hidden(el("div", "ide-editor")),
    float: hidden(el("div", "ide-float")),
    empty: el("div", "ide-empty"),
    hosts: el("div", "ide-hosts"),
  };
  els.hosts.append(els.editorHost, els.diffHost, els.float, els.empty);
  const center = el("div", "ide-center");
  center.append(els.tabsBar, els.crumb, els.banner, els.diffBar, els.hosts);
  const chatSide = el("aside", "ide-chat");
  const layout = el("div", "ide");
  layout.append(center, chatSide);
  body.classList.add("full");
  body.append(layout);

  const tabs = useEditorTabs();
  const views = new Map<string, Monaco.editor.ICodeEditorViewState | null>();
  const chat = new ChatPane(chatSide, store, requests, () => workspace);
  let paired: readonly string[] = [];
  let editRequest = 0;
  let liveMarks: Monaco.editor.IEditorDecorationsCollection | null = null;
  let liveTimer = 0;
  let ed: IdeEditor | null = null;
  let decoTimer = 0;
  let fileList: string[] | null = null;

  const plugins = new PluginEditors(store, els.hosts, () => workspace, () => ed?.docs ?? null, () => {
    ctx.paintTabs();
    ctx.paintChrome();
  });
  const ctx: IdeCtx = {
    store, els, tabs, plugins,
    ed: () => ed,
    workspace: () => workspace,
    open: (path, line, kind) => open(path, line, kind),
    show: (tab) => show(tab),
    closeTab: (tab) => closeTab(tab),
    save: (force) => save(force),
    compareDisk: (doc) => compareDisk(doc),
    paintTabs: () => paintTabs(ctx),
    paintChrome: () => paintChrome(ctx),
    toChat: (text) => (chat.current ? chat.current.prefill(text) : toast("Pilih sesi agen di kanan dulu.")),
  };
  const blame = blameLayer(ctx);
  const history = fileHistory(ctx);
  ctx.blame = blame;
  ctx.history = history;
  els.hosts.append(history.root);

  // Monaco once, however many callers ask at the same time.
  let starting: Promise<void> | null = null;
  const ready = () => (starting ??= start());
  async function start(): Promise<void> {
    els.empty.textContent = "Memuat editor…";
    const monaco = await loadMonaco();
    followPlugins(monaco);
    const editor = monaco.editor.create(els.editorHost, { automaticLayout: true, theme: themeName(), fontFamily: "Cascadia Code, Cascadia Mono, JetBrains Mono, Consolas, monospace", fontSize: 13, minimap: { enabled: true }, renderLineHighlight: "line", scrollBeyondLastLine: false, model: null });
    const decorations = editor.createDecorationsCollection();
    const docs = new Docs(monaco, store.backend, () => workspace, (doc) => {
      if (tabs.active?.path === doc.path) {
        ctx.paintChrome();
        blame.paint();
        window.clearTimeout(decoTimer);
        decoTimer = window.setTimeout(() => ed && markChanges(ed, doc), 300);
      }
      ctx.paintTabs();
    }, revealDiskEdit);
    ed = { monaco, editor, docs, decorations, diff: null };
    const K = monaco.KeyMod;
    const C = monaco.KeyCode;
    editor.addCommand(K.CtrlCmd | C.KeyS, () => void save());
    editor.addCommand(K.CtrlCmd | C.KeyP, () => void openQuick());
    editor.addCommand(K.CtrlCmd | C.KeyW, () => tabs.active && closeTab(tabs.active));
    editor.onDidChangeCursorPosition(() => {
      ctx.paintChrome();
      blame.paint();
    });
    editor.onDidChangeCursorSelection((e) => selectionMenu(ctx, e.selection));
    editor.onDidScrollChange(() => (els.float.hidden = true));
    els.empty.textContent = "";
  }

  async function open(path: string, line?: number, wanted?: TabItem["kind"]): Promise<void> {
    try {
      await ready();
      const own = plugins.for(path);
      const kind = wanted ?? (own.first && !line ? "plugin" : "file");
      if (kind === "plugin" && own.editor?.bytes) await plugins.load(path);
      else await ed!.docs.get(path);
      show(tabs.tabFor(path, kind));
      if (line && kind === "file") {
        ed!.editor.revealLineInCenter(line);
        ed!.editor.setPosition({ lineNumber: line, column: 1 });
        ed!.editor.focus();
      }
    } catch (e) {
      toast(`${path}: ${errorMessage(e)}`);
    }
  }

  function show(tab: TabItem, focus = true): void {
    const { editor, docs } = ed!;
    const previous = tabs.active;
    if (previous?.kind === "file") views.set(previous.path, editor.saveViewState());
    tabs.active = tab;
    const doc = docs.open.get(tab.path);
    side.setCurrent(tab.path);
    els.float.hidden = true;
    els.empty.hidden = true;
    plugins.hide();
    if (tab.kind === "plugin") {
      els.diffHost.hidden = els.diffBar.hidden = els.editorHost.hidden = true;
      plugins.show(tab.path);
    } else if (!doc) return;
    else if (tab.kind === "file") {
      els.diffHost.hidden = true;
      els.diffBar.hidden = true;
      els.editorHost.hidden = false;
      editor.setModel(doc.model);
      editor.updateOptions({ readOnly: doc.readonly });
      const v = views.get(tab.path);
      if (v) editor.restoreViewState(v);
      markChanges(ed!, doc);
      blame.load(tab.path);
      if (focus) editor.focus();
    } else showDiff(ctx, doc);
    history.follow(tab.path);
    ctx.paintTabs();
    ctx.paintChrome();
  }

  function closeTab(tab: TabItem): void {
    const docs = ed?.docs;
    const doc = docs?.open.get(tab.path);
    // Unsaved: the first ✕ warns, a second within a few seconds closes.
    if (!tabs.mayClose(tab, tab.kind !== "diff" && !tabs.list().some((x) => x !== tab && x.path === tab.path && x.kind !== "diff") && (doc ? docs!.dirty(doc) : !!plugins.bytes(tab.path)?.dirty))) {
      return toast(`${tab.path.split("/").pop()} belum disimpan — Ctrl+S, atau klik ✕ lagi untuk menutup tanpa menyimpan.`);
    }
    const { next, fileStillOpen } = tabs.remove(tab);
    if (tab.kind === "plugin") plugins.close(tab.path);
    if (!fileStillOpen) {
      docs?.close(tab.path);
      views.delete(tab.path);
    }
    if (next) return show(next);
    tabs.active = null;
    ed?.editor.setModel(null);
    els.editorHost.hidden = true;
    els.diffHost.hidden = true;
    els.diffBar.hidden = true;
    els.empty.hidden = false;
    els.empty.textContent = "Buka file dari kiri, atau Ctrl+P.";
    ctx.paintTabs();
    ctx.paintChrome();
  }

  function closeAll(): void {
    for (const t of [...tabs.list()]) ed?.docs.close(t.path);
    plugins.closeAll();
    tabs.clear();
    fileList = null;
    ed?.editor.setModel(null);
    ctx.paintTabs();
    ctx.paintChrome();
  }

  /** The plugins that look at files being saved may change the text, or refuse. */
  async function hooked(doc: Doc): Promise<void> {
    if (!contributions.value.savesHook) return;
    const text = doc.model.getValue();
    const wanted = await store.backend.pluginSave(workspace, doc.path, text);
    if (wanted !== text) doc.model.pushEditOperations([], [{ range: doc.model.getFullModelRange(), text: wanted }], () => null);
  }

  async function save(force = false): Promise<void> {
    const tab = tabs.active;
    if (!tab || !ed) return;
    const refused = tab.kind === "plugin" ? await plugins.flush(tab.path) : "";
    if (refused) return toast(`${tab.path.split("/").pop()}: ${refused}`);
    const bytes = tab.kind === "plugin" ? plugins.bytes(tab.path) : null;
    const doc = bytes ?? ed.docs.open.get(tab.path);
    if (!doc) return;
    try {
      if ("model" in doc) {
        await hooked(doc);
        await ed.docs.save(doc, force);
      } else await plugins.save(doc, force);
      toast(`${doc.path.split("/").pop()} disimpan.`);
      blame.load(doc.path);
      void side.reload();
    } catch (e) {
      if (String(e) === "konflik") {
        doc.conflict = true;
        ctx.paintChrome();
        ctx.paintTabs();
      } else toast(errorMessage(e));
    }
  }

  async function compareDisk(doc: Doc): Promise<void> {
    const disk = await ed!.docs.diskText(doc);
    tabs.active = tabs.tabFor(doc.path, "diff");
    plugins.hide();
    showDiff(ctx, doc, disk, "Kiri: versi di disk (agen) · kanan: punyamu");
    ctx.paintTabs();
    ctx.paintChrome();
  }

  async function openQuick(): Promise<void> {
    fileList ??= await store.backend.fileList(workspace).catch(() => []);
    quickOpen(els.hosts, fileList, (path) => (path ? void open(path) : ed?.editor.focus()));
  }

  let active = false;
  let changesTimer = 0;
  let changesRun = 0;
  document.addEventListener("keydown", (e) => {
    if (!active || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "p" || e.shiftKey) return;
    if ((e.target as HTMLElement).closest(".monaco-editor")) return;
    e.preventDefault();
    void openQuick();
  });
  // In a plugin's editor: the keys Monaco has commands for.
  document.addEventListener("keydown", (e) => {
    if (!active || tabs.active?.kind !== "plugin" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key !== "s" && key !== "w") return;
    e.preventDefault();
    if (key === "s") void save();
    else closeTab(tabs.active);
  });
  store.subscribe(() => active && !paired.length && chat.paint());

  function revealDiskEdit(doc: Doc, span: ChangedSpan): void {
    const editor = ed?.editor;
    if (!active || !paired.length || !editor || editor.getModel() !== doc.model || tabs.active?.kind !== "file") return;
    liveMarks ??= editor.createDecorationsCollection();
    liveMarks.set(liveDecorations(doc.model, span));
    window.clearTimeout(liveTimer);
    liveTimer = window.setTimeout(() => liveMarks?.clear(), 1100);
    if (!editor.hasTextFocus()) editor.revealPositionInCenterIfOutsideViewport(doc.model.getPositionAt(span.start));
  }

  async function followEdits(id: string, paths: string[]): Promise<void> {
    if (!active || !paired.includes(id)) return;
    const session = store.session(id);
    if (!session) return;
    const norm = (path: string) => path.replaceAll("\\", "/").replace(/\/+$/, "");
    const cwd = norm(session.cwd);
    const absolute = paths.map((p) => /^(?:[a-z]:[\\/]|[\\/])/i.test(p) ? norm(p) : `${cwd}/${norm(p).replace(/^\.\//, "")}`);
    const within = (path: string, root: string) => !!root && path.toLowerCase().startsWith(`${norm(root).toLowerCase()}/`);
    if (!tabs.list().length && !absolute.some((path) => within(path, workspace))) {
      workspace = store.state.workspaces.find((w) => absolute.some((path) => within(path, w.path)))?.path ?? session.cwd;
      void side.reload();
    }
    const path = absolute.filter((p) => within(p, workspace)).at(-1);
    if (!path) return;

    const request = ++editRequest;
    const prior = tabs.active;
    const root = workspace;
    const safe = () => {
      const selected = prior && ed?.docs.open.get(prior.path);
      return active && request === editRequest && paired.includes(id) && root === workspace && prior === tabs.active
        && !ed?.editor.hasTextFocus() && !ed?.diff?.getModifiedEditor().hasTextFocus() && !(selected && ed?.docs.dirty(selected));
    };
    try {
      await ready();
      if (!safe()) return;
      const file = side.fromAny(path);
      const known = ed!.docs.open.get(file);
      const doc = await ed!.docs.get(file);
      if (!safe() || ed!.docs.dirty(doc) || doc.conflict) return;
      if (prior?.path !== file || prior.kind !== "file") show(tabs.tabFor(file, "file"), false);
      if (known) await ed!.docs.refresh(doc);
      else {
        const span = changedSpan(doc.head.replace(/\r?\n/g, doc.model.getEOL()), doc.model.getValue());
        if (span) revealDiskEdit(doc, span);
      }
    } catch { /* A changed file may have been removed before it was opened. */ }
  }

  return {
    side: side.root,
    main: root,
    enter() {
      active = true;
      if (!workspace) workspace = currentWorkspace(store);
      side.paint();
      void side.reload();
      const run = ++changesRun;
      window.clearTimeout(changesTimer);
      const pollChanges = async () => {
        if (!document.hidden) await side.refreshChanges();
        if (run === changesRun) changesTimer = window.setTimeout(pollChanges, 2500);
      };
      changesTimer = window.setTimeout(pollChanges, 2500);
      if (!paired.length) chat.paint();
      if (!tabs.list().length) {
        els.empty.hidden = false;
        els.empty.textContent = "Buka file dari kiri, atau Ctrl+P.";
        void ready().then(() => (els.empty.textContent = "Buka file dari kiri, atau Ctrl+P."));
      }
    },
    leave() {
      active = false;
      editRequest++;
      window.clearTimeout(liveTimer);
      liveMarks?.clear();
      changesRun++;
      window.clearTimeout(changesTimer);
      els.float.hidden = true;
      chat.dispose();
    },
    pairedChats(sessions) {
      if (paired.join("\n") === sessions.join("\n")) return;
      const wasPaired = !!paired.length;
      paired = sessions;
      editRequest++;
      layout.classList.toggle("with-paired-chat", !!sessions.length);
      chatSide.hidden = !!sessions.length;
      if (sessions.length) chat.dispose();
      else if (wasPaired && active) chat.paint();
    },
    followEdits: (id, paths) => void followEdits(id, paths),
    open(path, line, changes = false) {
      // A file of another workspace (the Git pane's "Edit di Kode"): that workspace first.
      const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
      const ws = store.state.workspaces.find((w) => norm(path).startsWith(`${norm(w.path)}/`));
      if (changes) side.showChanges();
      if (!ws || norm(ws.path) === norm(workspace)) return void open(side.fromAny(path), line);
      workspace = ws.path;
      closeAll();
      void side.reload().then(() => open(side.fromAny(path), line));
    },
    openChanged(cwd) {
      const ws = store.state.workspaces.find((w) => cwd.toLowerCase().startsWith(w.path.toLowerCase()));
      if (ws && ws.path !== workspace) {
        workspace = ws.path;
        closeAll();
      }
      side.showChanges();
      void side.reload().then(() => {
        const first = side.changes()[0];
        if (first) void open(first, undefined, "diff");
      });
    },
  };
}
