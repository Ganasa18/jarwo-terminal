// Kode — the IDE mode (Koma's coding view, Apache-2.0; Monaco as there).
// Files of a workspace in tabs beside a running agent's chat: the lines the
// agent changed since the last commit are marked in the gutter, a diff tab
// compares with that commit (and puts a part back), a file the agent writes
// while the owner edits it raises a banner instead of being overwritten.
// Ctrl+P opens a file, selecting lines offers "Tanya agen" / "Minta ubah".
import { ChatView } from "./chat-view";
import { el } from "./dom";
import { Docs, type Doc } from "./ide-docs";
import { loadMonaco, themeName, type MonacoApi } from "./ide-monaco";
import { IdeSide } from "./ide-side";
import type { View } from "./rail";
import type { Requests } from "./requests";
import type { Store } from "./store";
import { currentWorkspace, sessionText, viewMain } from "./view-kit";
import type * as Monaco from "monaco-editor";

interface TabItem { path: string; kind: "file" | "diff" }

export interface Kode extends View {
  open(path: string, line?: number): void;
  /** The files a session changed: the workspace it runs in, first change open. */
  openChanged(cwd: string): void;
}

const GUTTER = { added: ["ide-g-add", "#2f9e6e"], changed: ["ide-g-mod", "#d9a54a"], removed: ["ide-g-del", "#e08a8a"] } as const;

export function ideView(store: Store, requests: Requests, toast: (t: string) => void): Kode {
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
  const tabsBar = el("div", "tabs ide-tabsbar");
  const crumb = el("div", "ide-crumb");
  const banner = el("div", "ide-banner");
  banner.hidden = true;
  const diffBar = el("div", "ide-diffbar");
  diffBar.hidden = true;
  const editorHost = el("div", "ide-editor");
  const diffHost = el("div", "ide-editor");
  diffHost.hidden = true;
  const float = el("div", "ide-float");
  float.hidden = true;
  const empty = el("div", "ide-empty");
  const hosts = el("div", "ide-hosts");
  hosts.append(editorHost, diffHost, float, empty);
  const center = el("div", "ide-center");
  center.append(tabsBar, crumb, banner, diffBar, hosts);
  const chatSide = el("aside", "ide-chat");
  const layout = el("div", "ide");
  layout.append(center, chatSide);
  body.classList.add("full");
  body.append(layout);

  let monaco: MonacoApi | null = null;
  let editor: Monaco.editor.IStandaloneCodeEditor | null = null;
  let diff: Monaco.editor.IStandaloneDiffEditor | null = null;
  let docs: Docs | null = null;
  let decorations: Monaco.editor.IEditorDecorationsCollection | null = null;
  const tabs: TabItem[] = [];
  let active: TabItem | null = null;
  const views = new Map<string, Monaco.editor.ICodeEditorViewState | null>();
  let chat: ChatView | null = null;
  let chatId = "";
  let decoTimer = 0;
  let fileList: string[] | null = null;

  // Once, however many callers ask at the same time.
  let starting: Promise<void> | null = null;
  const ready = () => (starting ??= start());
  const start = async () => {
    empty.textContent = "Memuat editor…";
    monaco = await loadMonaco();
    editor = monaco.editor.create(editorHost, { automaticLayout: true, theme: themeName(), fontFamily: "Cascadia Code, Cascadia Mono, JetBrains Mono, Consolas, monospace", fontSize: 13, minimap: { enabled: true }, renderLineHighlight: "line", scrollBeyondLastLine: false, model: null });
    decorations = editor.createDecorationsCollection();
    docs = new Docs(monaco, store.backend, () => workspace, (doc) => {
      if (active?.path === doc.path) {
        paintChrome();
        window.clearTimeout(decoTimer);
        decoTimer = window.setTimeout(() => mark(doc), 300);
      }
      paintTabs();
    });
    const K = monaco.KeyMod;
    const C = monaco.KeyCode;
    editor.addCommand(K.CtrlCmd | C.KeyS, () => void save());
    editor.addCommand(K.CtrlCmd | C.KeyP, () => quickOpen());
    editor.addCommand(K.CtrlCmd | C.KeyW, () => active && closeTab(active));
    editor.onDidChangeCursorPosition(() => paintChrome());
    editor.onDidChangeCursorSelection((e) => selection(e.selection));
    editor.onDidScrollChange(() => (float.hidden = true));
    window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => monaco?.editor.setTheme(themeName()));
    empty.textContent = "";
  };

  // ---- tabs ----

  const open = async (path: string, line?: number, kind: TabItem["kind"] = "file") => {
    try {
      await ready();
      await docs!.get(path);
      let tab = tabs.find((t) => t.path === path && t.kind === kind);
      if (!tab) {
        tab = { path, kind };
        tabs.push(tab);
      }
      show(tab);
      if (line && kind === "file") {
        editor!.revealLineInCenter(line);
        editor!.setPosition({ lineNumber: line, column: 1 });
        editor!.focus();
      }
    } catch (e) {
      toast(`${path}: ${e}`);
    }
  };

  const show = (tab: TabItem) => {
    if (active && active.kind === "file" && editor) views.set(active.path, editor.saveViewState());
    active = tab;
    const doc = docs!.open.get(tab.path)!;
    side.setCurrent(tab.path);
    float.hidden = true;
    empty.hidden = true;
    if (tab.kind === "file") {
      diffHost.hidden = true;
      diffBar.hidden = true;
      editorHost.hidden = false;
      editor!.setModel(doc.model);
      editor!.updateOptions({ readOnly: doc.readonly });
      const v = views.get(tab.path);
      if (v) editor!.restoreViewState(v);
      mark(doc);
      editor!.focus();
    } else showDiff(doc);
    paintTabs();
    paintChrome();
  };

  let closing: TabItem | null = null;
  const closeTab = (tab: TabItem) => {
    const doc = docs?.open.get(tab.path);
    // Unsaved: the first ✕ warns, a second within a few seconds closes.
    if (tab.kind === "file" && doc && docs!.dirty(doc) && closing !== tab) {
      closing = tab;
      window.setTimeout(() => closing === tab && (closing = null), 4000);
      return toast(`${tab.path.split("/").pop()} belum disimpan — Ctrl+S, atau klik ✕ lagi untuk menutup tanpa menyimpan.`);
    }
    closing = null;
    const i = tabs.indexOf(tab);
    tabs.splice(i, 1);
    if (!tabs.some((t) => t.path === tab.path)) {
      docs?.close(tab.path);
      views.delete(tab.path);
    }
    const next = tabs[Math.min(i, tabs.length - 1)];
    if (next) show(next);
    else {
      active = null;
      editor?.setModel(null);
      editorHost.hidden = true;
      diffHost.hidden = true;
      diffBar.hidden = true;
      empty.hidden = false;
      empty.textContent = "Buka file dari kiri, atau Ctrl+P.";
      paintTabs();
      paintChrome();
    }
  };

  const closeAll = () => {
    for (const t of [...tabs]) docs?.close(t.path);
    tabs.length = 0;
    active = null;
    fileList = null;
    editor?.setModel(null);
    paintTabs();
    paintChrome();
  };

  const paintTabs = () => {
    tabsBar.replaceChildren(...tabs.map((t) => {
      const doc = docs?.open.get(t.path);
      const b = el("div", `tab${t === active ? " on" : ""}`);
      b.title = t.path;
      b.append(el("span", "l", `${t.kind === "diff" ? "Δ " : ""}${t.path.split("/").pop()}`));
      if (doc && t.kind === "file" && docs!.dirty(doc)) b.append(el("i", "ide-dirty"));
      if (doc?.conflict) b.append(el("i", "ide-conflict", "!"));
      const x = el("button", "x", "✕");
      x.type = "button";
      x.title = "Tutup (Ctrl+W)";
      x.addEventListener("click", (e) => {
        e.stopPropagation();
        closeTab(t);
      });
      b.append(x);
      b.addEventListener("click", () => show(t));
      return b;
    }));
  };

  const paintChrome = () => {
    const doc = active ? docs?.open.get(active.path) : null;
    if (!doc || !active) {
      crumb.replaceChildren();
      banner.hidden = true;
      return;
    }
    const pos = editor?.getPosition();
    const parts = active.path.split("/");
    crumb.replaceChildren(
      el("span", "ide-path", parts.slice(0, -1).join(" › ")),
      el("b", "", `${parts.length > 1 ? " › " : ""}${parts[parts.length - 1]}`),
      el("span", "r", `${active.kind === "diff" ? "dibanding commit terakhir · " : pos ? `Ln ${pos.lineNumber}, Kol ${pos.column} · ` : ""}${doc.model.getLanguageId()} · ${doc.eol.toUpperCase()}${doc.readonly ? " · hanya-baca" : ""}${docs!.dirty(doc) ? " · ● belum disimpan (Ctrl+S)" : ""}`),
    );
    banner.hidden = !doc.conflict;
    if (doc.conflict) {
      const btn = (label: string, run: () => void) => {
        const b = el("button", "btn", label);
        b.type = "button";
        b.addEventListener("click", run);
        return b;
      };
      banner.replaceChildren(
        el("b", "ide-warn", "!"),
        el("span", "", `${doc.path.split("/").pop()} diubah di disk (oleh agen?) saat kamu juga mengedit.`),
        btn("Bandingkan", () => void compareDisk(doc)),
        btn("Pakai versi di disk", () => void docs!.reload(doc).then(() => toast("Versi di disk dipakai — Ctrl+Z mengembalikan teksmu."))),
        btn("Simpan versiku", () => void save(true)),
      );
    }
  };

  const save = async (force = false) => {
    const doc = active ? docs?.open.get(active.path) : null;
    if (!doc) return;
    try {
      await docs!.save(doc, force);
      toast(`${doc.path.split("/").pop()} disimpan.`);
      void side.reload();
    } catch (e) {
      if (String(e) === "konflik") {
        doc.conflict = true;
        paintChrome();
        paintTabs();
      } else toast(String(e));
    }
  };

  // ---- the agent's lines, the diff ----

  const mark = (doc: Doc) => {
    if (!decorations || !monaco) return;
    const hunks = docs!.hunks(doc) ?? [];
    decorations.set(hunks.map((h) => {
      const [cls, colour] = GUTTER[h.kind];
      const end = h.kind === "removed" ? h.start : h.start + h.count - 1;
      return { range: new monaco!.Range(h.start, 1, end, 1), options: { isWholeLine: true, linesDecorationsClassName: cls, overviewRuler: { color: colour, position: monaco!.editor.OverviewRulerLane.Left }, minimap: { color: colour, position: monaco!.editor.MinimapPosition.Gutter } } };
    }));
  };

  const showDiff = (doc: Doc, original = doc.head, title = "Perubahan sejak commit terakhir") => {
    editorHost.hidden = true;
    diffHost.hidden = false;
    diffBar.hidden = false;
    diff ??= monaco!.editor.createDiffEditor(diffHost, { automaticLayout: true, theme: themeName(), renderSideBySide: true, originalEditable: false, fontSize: 13 });
    const uri = monaco!.Uri.parse(`jarwo-base:///${encodeURI(doc.path)}`);
    const base = monaco!.editor.getModel(uri) ?? monaco!.editor.createModel(original, doc.model.getLanguageId(), uri);
    base.setValue(original);
    diff.setModel({ original: base, modified: doc.model });
    const btn = (label: string, tip: string, run: () => void) => {
      const b = el("button", "btn", label);
      b.type = "button";
      b.title = tip;
      b.addEventListener("click", run);
      return b;
    };
    diffBar.replaceChildren(
      el("span", "", title),
      btn("↑", "Bagian sebelumnya", () => diff!.goToDiff("previous")),
      btn("↓", "Bagian berikutnya", () => diff!.goToDiff("next")),
      btn("Kembalikan bagian ini", "Bagian di kursor kembali seperti versi kiri", () => revertHere(base, doc)),
      btn("Edit file", "Buka tab editor biasa", () => void open(doc.path)),
    );
  };

  /** The change under the cursor, put back as the left side has it. */
  const revertHere = (base: Monaco.editor.ITextModel, doc: Doc) => {
    const changes = diff?.getLineChanges() ?? [];
    const line = diff?.getModifiedEditor().getPosition()?.lineNumber ?? 0;
    const c = changes.find((x) => line >= x.modifiedStartLineNumber && line <= Math.max(x.modifiedStartLineNumber, x.modifiedEndLineNumber)) ?? changes[0];
    if (!c) return toast("Tidak ada perubahan.");
    const text = c.originalEndLineNumber >= c.originalStartLineNumber ? base.getValueInRange(new monaco!.Range(c.originalStartLineNumber, 1, c.originalEndLineNumber + 1, 1)) : "";
    const range = c.modifiedEndLineNumber >= c.modifiedStartLineNumber
      ? new monaco!.Range(c.modifiedStartLineNumber, 1, c.modifiedEndLineNumber + 1, 1)
      : new monaco!.Range(c.modifiedStartLineNumber + 1, 1, c.modifiedStartLineNumber + 1, 1);
    doc.model.pushEditOperations([], [{ range, text }], () => null);
    toast("Bagian dikembalikan — simpan dengan Ctrl+S di tab editor.");
  };

  const compareDisk = async (doc: Doc) => {
    const disk = await docs!.diskText(doc);
    let tab = tabs.find((t) => t.path === doc.path && t.kind === "diff");
    if (!tab) {
      tab = { path: doc.path, kind: "diff" };
      tabs.push(tab);
    }
    active = tab;
    showDiff(doc, disk, "Kiri: versi di disk (agen) · kanan: punyamu");
    paintTabs();
    paintChrome();
  };

  // ---- selection → the agent ----

  const selection = (sel: Monaco.Selection) => {
    if (!editor || sel.isEmpty() || !active) {
      float.hidden = true;
      return;
    }
    const at = editor.getScrolledVisiblePosition(sel.getEndPosition());
    if (!at) return;
    const lines = sel.startLineNumber === sel.endLineNumber ? `${sel.startLineNumber}` : `${sel.startLineNumber}-${sel.endLineNumber}`;
    const ref = `${active.path}:${lines}`;
    const item = (label: string, run: () => void) => {
      const b = el("button", "", label);
      b.type = "button";
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", () => {
        float.hidden = true;
        run();
      });
      return b;
    };
    float.replaceChildren(
      item("Tanya agen", () => toChat(`${ref} `)),
      item("Minta ubah…", () => toChat(`Di ${ref}, ubah: `)),
      item("Salin path:baris", () => void navigator.clipboard?.writeText(ref)),
    );
    float.style.left = `${Math.min(at.left + 60, editorHost.clientWidth - 280)}px`;
    float.style.top = `${at.top + at.height + 6}px`;
    float.hidden = false;
  };

  const toChat = (text: string) => {
    if (!chat) return toast("Pilih sesi agen di kanan dulu.");
    chat.prefill(text);
  };

  // ---- the agent's chat beside the code ----

  const paintChat = () => {
    const inRoot = (cwd: string) => cwd.toLowerCase().startsWith(workspace.toLowerCase());
    // OpenCode too: its chat is read from its database, not a transcript file.
    const live = store.state.sessions.filter((s) => s.alive && !!store.agent(s.agent) && !store.agent(s.agent)!.shell).sort((a, b) => Number(inRoot(b.cwd)) - Number(inRoot(a.cwd)) || b.last_ms - a.last_ms);
    if (!live.some((s) => s.id === chatId)) chatId = live[0]?.id ?? "";
    const pick = el("select", "vsel ide-chat-pick");
    for (const s of live) {
      const o = el("option", "", `${store.agent(s.agent)?.short ?? "?"} · ${sessionText(store, s)}`);
      o.value = s.id;
      o.selected = s.id === chatId;
      pick.append(o);
    }
    pick.addEventListener("change", () => {
      chatId = pick.value;
      paintChat();
    });
    if (!chat || chat.host.dataset.id !== chatId) {
      chat?.destroy();
      chat = chatId ? new ChatView(chatId, store, requests, () => undefined) : null;
      if (chat) chat.host.dataset.id = chatId;
    }
    // Only the picker is new: the thread taken out and put back would lose its scroll.
    const first = live.length ? pick : el("p", "none", "Tidak ada sesi agen yang jalan.");
    if (chat && chatSide.lastElementChild === chat.host && chatSide.childElementCount === 2) chatSide.firstElementChild!.replaceWith(first);
    else chatSide.replaceChildren(first, ...(chat ? [chat.host] : []));
    chat?.start();
  };

  // ---- Ctrl+P ----

  const quickOpen = async () => {
    fileList ??= await store.backend.fileList(workspace).catch(() => []);
    const box = el("div", "ide-qo");
    const input = el("input");
    input.placeholder = "Ketik nama file… (Ctrl+Shift+P perintah · Ctrl+Shift+O simbol · Ctrl+G baris)";
    const list = el("div", "ide-qo-list");
    let picks: string[] = [];
    let at = 0;
    const draw = () => {
      const q = input.value.toLowerCase();
      picks = (fileList ?? []).map((p) => ({ p, s: score(p.toLowerCase(), q) })).filter((x) => x.s > 0 || !q).sort((a, b) => b.s - a.s).slice(0, 12).map((x) => x.p);
      at = Math.min(at, Math.max(0, picks.length - 1));
      list.replaceChildren(...picks.map((p, i) => {
        const r = el("div", i === at ? "on" : "");
        r.append(el("span", "", p.split("/").pop()!), el("small", "", p.split("/").slice(0, -1).join("/")));
        r.addEventListener("mousedown", (e) => {
          e.preventDefault();
          done(p);
        });
        return r;
      }));
    };
    const done = (p?: string) => {
      box.remove();
      if (p) void open(p);
      else editor?.focus();
    };
    input.addEventListener("input", () => {
      at = 0;
      draw();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") at = Math.min(picks.length - 1, at + 1);
      else if (e.key === "ArrowUp") at = Math.max(0, at - 1);
      else if (e.key === "Enter") return done(picks[at]);
      else if (e.key === "Escape") return done();
      else return;
      e.preventDefault();
      draw();
    });
    input.addEventListener("blur", () => window.setTimeout(() => box.isConnected && done(), 100));
    box.append(input, list);
    hosts.append(box);
    draw();
    input.focus();
  };

  let active_ = false;
  document.addEventListener("keydown", (e) => {
    if (!active_ || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "p" || e.shiftKey) return;
    if ((e.target as HTMLElement).closest(".monaco-editor")) return;
    e.preventDefault();
    void quickOpen();
  });
  store.subscribe(() => active_ && paintChat());

  const enter = () => {
    active_ = true;
    if (!workspace) workspace = currentWorkspace(store);
    side.paint();
    void side.reload();
    paintChat();
    if (!tabs.length) {
      empty.hidden = false;
      empty.textContent = "Buka file dari kiri, atau Ctrl+P.";
      void ready().then(() => (empty.textContent = "Buka file dari kiri, atau Ctrl+P."));
    }
  };

  return {
    side: side.root,
    main: root,
    enter,
    leave() {
      active_ = false;
      float.hidden = true;
      chat?.dispose();
    },
    open(path, line) {
      void open(side.fromAny(path), line);
    },
    openChanged(cwd) {
      const ws = store.state.workspaces.find((w) => cwd.toLowerCase().startsWith(w.path.toLowerCase()));
      if (ws && ws.path !== workspace) {
        workspace = ws.path;
        closeAll();
      }
      void side.reload().then(() => {
        const first = side.changes()[0];
        if (first) void open(first, undefined, "diff");
      });
    },
  };
}

/** Fuzzy: letters in order, the file name counting most. */
function score(path: string, q: string): number {
  if (!q) return 1;
  const name = path.split("/").pop()!;
  if (name.startsWith(q)) return 100 - name.length / 100;
  if (name.includes(q)) return 80 - name.length / 100;
  let i = 0;
  for (const ch of path) if (ch === q[i]) i++;
  return i === q.length ? 40 - path.length / 100 : 0;
}
