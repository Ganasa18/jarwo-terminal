// The Kode view's left column: the workspace's files as a tree with git's
// marks (M / A / ?), a search through their text, and the list of what git
// sees changed (each opens as a diff against the last commit). Beside the
// workspace: reload, new file, new folder (a name typed in, inside the
// open file's folder by default). Ctrl+Shift+F goes to the search.
import { el } from "@shared/helpers/dom";
import { setFileDrag } from "@shared/helpers/file-drag";
import { contributions, fileIcon, pluginContent, type NewFile } from "@domains/plugin";
import type { GitState, TreeNode } from "@shared/api/types";
import type { Store } from "@app/state/store";
import { t } from "@shared/i18n";
import { sideHead } from "@shared/ui/molecules/side-list/side-list";
import { workspacePicker } from "../../workspace-picker/workspace-picker";

const SVG = "http://www.w3.org/2000/svg";
const ICONS = {
  reload: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  file: "M14 3H6v18h12V7zM14 3v4h4M12 11v6M9 14h6",
  folder: "M3 6h6l2 2h10v12H3zM12 11v6M9 14h6",
};

export type Tab = "files" | "search" | "git";

interface SideActions {
  open(path: string, line?: number): void;
  diff(path: string): void;
  workspace(): string;
  setWorkspace(path: string): void;
}

const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

export class IdeSide {
  readonly root = el("div");
  private tab: Tab = "files";
  private expanded = new Set<string>();
  private children = new Map<string, TreeNode[]>();
  private git: GitState | null = null;
  private gitRequest = 0;
  private query = "";
  private hits: { path: string; line: number; text: string }[] = [];
  private current = "";
  private searchTimer = 0;
  /** Typing the name of a new file or folder. */
  private making: "file" | "folder" | null = null;

  constructor(private store: Store, private act: SideActions) {
    // A plugin's file icons came, changed or went.
    let icons = pluginContent.value.icons;
    pluginContent.subscribe((c) => {
      if (c.icons === icons) return;
      icons = c.icons;
      if (this.root.childElementCount) this.paint();
    });
    document.addEventListener("keydown", (e) => {
      if (!this.root.isConnected || !e.ctrlKey || !e.shiftKey || e.key.toLowerCase() !== "f") return;
      e.preventDefault();
      this.tab = "search";
      this.paint();
    }, true);
  }

  /** Workspace-relative, forward slashes. */
  rel(abs: string): string {
    const root = norm(this.act.workspace());
    const p = abs.replace(/\\/g, "/");
    return norm(p).startsWith(`${root}/`) ? p.slice(root.length + 1) : p;
  }

  /** A path from a transcript (absolute or relative) as workspace-relative. */
  fromAny(path: string): string {
    return /^([a-z]:[\\/]|\/)/i.test(path) ? this.rel(path) : path.replace(/\\/g, "/").replace(/^\.\//, "");
  }

  /** Git's mark for a workspace-relative file. */
  mark(rel: string): string {
    if (!this.git) return "";
    const abs = norm(`${this.act.workspace()}/${rel}`);
    const hit = this.git.changes.find(([p]) => norm(`${this.git!.root}/${p}`) === abs);
    return hit ? (hit[1] === "??" ? "A" : hit[1].slice(0, 1)) : "";
  }

  changes(): string[] {
    if (!this.git) return [];
    const root = norm(this.act.workspace());
    return this.git.changes.map(([p]) => `${this.git!.root}/${p}`.replace(/\\/g, "/")).filter((abs) => norm(abs).startsWith(`${root}/`)).map((abs) => this.rel(abs));
  }

  setCurrent(path: string): void {
    this.current = path;
    // Its folders open, so the file can be seen in the tree.
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) this.expanded.add(parts.slice(0, i).join("/"));
    void this.loadOpen().then(() => this.paint());
  }

  async reload(): Promise<void> {
    this.children.clear();
    await this.loadGit();
    await this.loadOpen();
    this.paint();
  }

  showChanges(): void {
    if (this.tab === "git") return;
    this.tab = "git";
    this.paint();
  }

  async refreshChanges(): Promise<void> {
    if (!await this.loadGit()) return;
    if (this.tab === "search") {
      this.updateChangesCount();
      return;
    }
    if (this.tab === "files") {
      this.children.clear();
      await this.loadOpen();
    }
    this.paint();
  }

  private async loadGit(): Promise<boolean> {
    const request = ++this.gitRequest;
    const root = this.act.workspace();
    const result = root ? await this.store.backend.git(root).catch(() => null) : null;
    if (request !== this.gitRequest || root !== this.act.workspace()) return false;
    const changed = JSON.stringify(this.git) !== JSON.stringify(result);
    this.git = result;
    return changed;
  }

  private updateChangesCount(): void {
    const count = this.root.querySelector(".ide-changes-count");
    const changed = this.changes().length;
    if (count) count.textContent = changed ? ` · ${changed}` : "";
  }

  private async loadOpen(): Promise<void> {
    const root = this.act.workspace();
    if (!root) return;
    const want = ["", ...this.expanded];
    for (const dir of want) {
      if (this.children.has(dir)) continue;
      const abs = dir ? `${root}\\${dir.replace(/\//g, "\\")}` : root;
      this.children.set(dir, await this.store.backend.tree(abs).catch(() => []));
    }
  }

  paint(): void {
    const ws = workspacePicker(this.store, (path) => {
      this.act.setWorkspace(path);
      this.expanded.clear();
      void this.reload();
    });
    const tabs = el("div", "segb ide-tabs");
    for (const [t, label] of [["files", "File"], ["search", "Cari"], ["git", "Perubahan"]] as const) {
      const b = el("button", t === this.tab ? "on" : "");
      b.type = "button";
      b.append(el("span", "", label));
      if (t === "git") b.append(el("span", "ide-changes-count no-i18n"));
      b.addEventListener("click", () => {
        this.tab = t;
        this.paint();
      });
      tabs.append(b);
    }
    const body = el("div", "ide-side-body");
    if (this.making) body.append(this.nameBox(this.making));
    if (this.tab === "files") this.files(body);
    else if (this.tab === "search") this.search(body);
    else this.gitList(body);
    const top = el("div", "ide-top");
    ws.classList.add("ide-ws");
    top.append(ws, this.iconButton(ICONS.reload, "Muat ulang", () => void this.reload()), this.iconButton(ICONS.file, "File baru", () => this.make("file")), this.iconButton(ICONS.folder, "Folder baru", () => this.make("folder")));
    this.root.replaceChildren(sideHead("Kode"), top, tabs, body);
    this.updateChangesCount();
  }

  private iconButton(d: string, title: string, run: () => void): HTMLButtonElement {
    const b = el("button", "ide-ib");
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    const s = document.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", d);
    s.append(p);
    b.append(s);
    b.addEventListener("click", run);
    return b;
  }

  private make(kind: "file" | "folder"): void {
    this.making = this.making === kind ? null : kind;
    this.tab = "files";
    this.paint();
  }

  /** The name of a new file / folder, workspace-relative; the open file's folder to start with. */
  private nameBox(kind: "file" | "folder"): HTMLElement {
    const input = el("input", "vin vfilter");
    // The files plugins know how to start.
    const types = kind === "file" ? contributions.value.newFiles : [];
    const type = el("select", "vsel no-i18n");
    const folder = this.current.includes("/") ? `${this.current.split("/").slice(0, -1).join("/")}/` : "";
    input.value = folder;
    input.placeholder = kind === "file" ? "Nama file, mis. src/app.ts — Enter" : "Nama folder, mis. src/components — Enter";
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        this.making = null;
        this.paint();
      }
      if (e.key !== "Enter") return;
      let path = input.value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      if (!path) return;
      const kindOf = types[type.value === "" ? -1 : Number(type.value)];
      if (kindOf && !path.toLowerCase().endsWith(kindOf.extension.toLowerCase())) path += kindOf.extension;
      const root = this.act.workspace();
      const done = kindOf ? this.fromTemplate(root, path, kindOf) : kind === "file" ? this.store.backend.fileWrite(root, path, "", "", "lf", false).then(() => undefined) : this.store.backend.dirCreate(root, path);
      void done.then(
        async () => {
          this.making = null;
          // Its folders open, so it shows in the tree.
          const parts = path.split("/");
          for (let i = 1; i < parts.length + (kind === "folder" ? 1 : 0); i++) this.expanded.add(parts.slice(0, i).join("/"));
          await this.reload();
          if (kind === "file") this.act.open(path);
        },
        (err) => {
          input.setCustomValidity(String(err).includes("konflik") ? "Sudah ada file dengan nama itu." : String(err));
          input.reportValidity();
        },
      );
    });
    input.addEventListener("input", () => input.setCustomValidity(""));
    window.setTimeout(() => {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
    if (kind === "folder" || !types.length) return input;
    type.append(new Option(t("File biasa"), ""), ...types.map((x, i) => new Option(`${x.title} (${x.extension})`, String(i))));
    type.addEventListener("change", () => input.focus());
    const box = el("div", "ide-new");
    box.append(type, input);
    return box;
  }

  /** A new file as a plugin starts it. */
  private async fromTemplate(root: string, path: string, type: NewFile): Promise<void> {
    const { backend } = this.store;
    await backend.fileBytesWrite(root, path, type.template ? await backend.pluginTemplate(type.plugin, type.template) : "", "");
  }

  private files(body: HTMLElement): void {
    const draw = (dir: string, depth: number) => {
      for (const n of this.children.get(dir) ?? []) {
        const rel = dir ? `${dir}/${n.name}` : n.name;
        const row = el("button", `vrow ide-node${rel === this.current ? " on" : ""}`);
        row.type = "button";
        row.style.paddingLeft = `${8 + depth * 12}px`;
        row.title = rel;
        const open = this.expanded.has(rel);
        row.append(el("span", "ide-caret", n.dir ? (open ? "⌄" : "›") : ""), ...picture(n.name, n.dir, open), el("span", "l", n.name));
        const m = n.dir ? (this.changes().some((c) => c.startsWith(`${rel}/`)) ? "•" : "") : this.mark(rel);
        if (m) row.append(el("span", `r ide-mark ${m}`, m));
        // A file dragged onto a chat (or a terminal) goes as "@path".
        if (!n.dir) {
          row.draggable = true;
          row.addEventListener("dragstart", (e) => e.dataTransfer && setFileDrag(e.dataTransfer, { root: this.act.workspace(), path: rel }));
        }
        row.addEventListener("click", () => {
          if (!n.dir) return this.act.open(rel);
          if (open) this.expanded.delete(rel);
          else this.expanded.add(rel);
          void this.loadOpen().then(() => this.paint());
        });
        body.append(row);
        if (n.dir && open) draw(rel, depth + 1);
      }
    };
    draw("", 0);
    if (!body.childElementCount) body.append(el("p", "none", this.act.workspace() ? "Folder kosong." : "Tambahkan workspace di Sesi dulu."));
  }

  private search(body: HTMLElement): void {
    const input = el("input", "vin vfilter");
    input.placeholder = "Cari teks di semua file…";
    input.value = this.query;
    input.addEventListener("input", () => {
      this.query = input.value;
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(async () => {
        this.hits = this.query.trim().length >= 2 ? await this.store.backend.fileSearch(this.act.workspace(), this.query).catch(() => []) : [];
        const list = this.root.querySelector(".ide-hits");
        if (list) list.replaceChildren(...this.hitRows());
      }, 250);
    });
    const list = el("div", "ide-hits");
    list.append(...this.hitRows());
    body.append(input, list);
    window.setTimeout(() => input.focus());
  }

  private hitRows(): HTMLElement[] {
    if (!this.hits.length) return [el("p", "none", this.query.trim().length >= 2 ? "Tidak ada yang cocok." : "Minimal 2 huruf.")];
    return this.hits.map((h) => {
      const row = el("button", "ide-hit");
      row.type = "button";
      row.append(el("b", "", `${h.path.split("/").pop()}:${h.line}`), lit(h.text, this.query.trim()));
      row.title = h.path;
      row.addEventListener("click", () => this.act.open(h.path, h.line));
      return row;
    });
  }

  private gitList(body: HTMLElement): void {
    const files = this.changes();
    if (!files.length) {
      body.append(el("p", "none", this.git ? "Tidak ada perubahan." : "Bukan repo git."));
      return;
    }
    for (const f of files) {
      const row = el("button", `vrow ide-node${f === this.current ? " on" : ""}`);
      row.type = "button";
      row.title = `${f} — buka perbandingan dengan commit terakhir`;
      row.append(...picture(f), el("span", "l", f.split("/").pop()!), el("span", "ide-dir", f.split("/").slice(0, -1).join("/")), el("span", `r ide-mark ${this.mark(f)}`, this.mark(f)));
      row.draggable = true;
      row.addEventListener("dragstart", (e) => e.dataTransfer && setFileDrag(e.dataTransfer, { root: this.act.workspace(), path: f }));
      row.addEventListener("click", () => this.act.diff(f));
      body.append(row);
    }
  }
}

/** The icon of a plugin's icon theme, when one is in use. */
function picture(path: string, dir = false, open = false): HTMLElement[] {
  const src = fileIcon(pluginContent.value.icons, path.split("/").pop()!, dir, open);
  if (!src) return [];
  const img = el("img", "ide-fi");
  img.alt = "";
  img.src = src;
  return [img];
}

/** A search hit's line with what was searched lit (case-insensitive). */
function lit(text: string, query: string): HTMLElement {
  const out = el("span");
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at < 0) {
    out.textContent = text;
    return out;
  }
  out.append(text.slice(0, at), el("mark", "", text.slice(at, at + query.length)), text.slice(at + query.length));
  return out;
}
