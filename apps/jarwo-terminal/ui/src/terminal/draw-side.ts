// The Kanvas left panel: the designs, then Lapisan (the screens, and the layers
// of the one selected) or Komponen (the components with a picture of each, the
// colour tokens). A component is clicked or dragged onto the canvas; a double
// click opens it to edit.
import { addInstance } from "./draw-actions";
import type { DrawCanvas } from "./draw-canvas";
import { usage } from "./draw-components";
import { pageOf, walk, type Component, type DrawNode } from "./draw-model";
import { families, mergeComponents, screenGroups } from "./draw-side-groups";
import { pictureOf } from "./draw-picture";
import { el } from "./dom";
import { t } from "./i18n";
import { sideRow, sideSection } from "./view-kit";
import { icon } from "./draw-menus";
import { referenceNodes } from "./draw-refs";
import { selectReferences, setReference } from "./draw-refs-ui";
import { deletePage, duplicatePage, moveScreens, pageMenu, renamePage } from "./draw-pages";
import { motionRows } from "./draw-side-motions";
import type { MotionTimeline } from "./draw-timeline";

const FLAG = "M5 21V3h11l-3 4 3 4H5";

const LIST_MAX = 300;
export const DRAG_TYPE = "application/x-jarwo-component";

export class DrawSide {
  tab: "layers" | "components" = "layers";
  private filter = "";
  /** Pictures of components, by what they looked like. */
  private readonly pictures = new Map<string, { key: string; url: string }>();

  /** Headings folded, per design (mockup kanvas-sidebar-rapi.png): kept in this browser only. */
  private folded = new Set<string>();
  private foldedFor = "";
  /** Layers: all screens or only copies; components: all, look-alike or unused. */
  private screenView: "all" | "copies" = "all";
  private compView: "all" | "alike" | "unused" = "all";

  constructor(private readonly canvas: DrawCanvas, private readonly changed: () => void, private readonly variables: () => void, private readonly design: () => string = () => "", private readonly timeline?: () => MotionTimeline) {}

  /** The design's motions, between components and variables. */
  private motions(): HTMLElement[] {
    return motionRows({ canvas: this.canvas, timeline: this.timeline?.(), fold: (...a) => this.fold(...a), isFolded: (k, d) => this.isFolded(k, d) });
  }

  private foldKey(): string {
    return `jarwo.terminal.draw-fold.${this.design()}`;
  }

  private isFolded(key: string, byDefault = false): boolean {
    if (this.foldedFor !== this.design()) {
      this.foldedFor = this.design();
      try {
        this.folded = new Set(JSON.parse(localStorage.getItem(this.foldKey()) ?? "[]") as string[]);
      } catch {
        this.folded = new Set();
      }
    }
    return this.folded.has(key) !== byDefault;
  }

  private toggle(key: string, byDefault = false): void {
    // Stored as "differs from the default", so a default can change later.
    const now = this.isFolded(key, byDefault);
    if (now === byDefault) this.folded.add(key);
    else this.folded.delete(key);
    try {
      localStorage.setItem(this.foldKey(), JSON.stringify([...this.folded]));
    } catch {
      // Private window: folds last until the panel is drawn again.
    }
    this.changed();
  }

  /** Fold or open many headings at once (Collapse all / Expand all). */
  private setFolds(keys: string[], fold: boolean): void {
    this.isFolded("");
    for (const k of keys) {
      if (fold) this.folded.add(k);
      else this.folded.delete(k);
    }
    try {
      localStorage.setItem(this.foldKey(), JSON.stringify([...this.folded]));
    } catch {
      // Private window: folds last until the panel is drawn again.
    }
    this.changed();
  }

  /** A heading that folds: its arrow, title and count; folded it still says what is in it. */
  private fold(key: string, title: string, note: string, folded: boolean, byDefault = false, extra?: HTMLElement): HTMLElement {
    const h = el("button", `dws-fold${folded ? " shut" : ""}`);
    h.type = "button";
    h.setAttribute("aria-expanded", String(!folded));
    h.append(el("i", "", folded ? "▸" : "▾"), el("b", "", title), el("span", "n", note));
    if (extra) h.append(extra);
    h.addEventListener("click", () => this.toggle(key, byDefault));
    return h;
  }

  /** A row of small filters; the one on is dark. */
  private chips<T extends string>(items: [T, string, boolean?][], on: T, set: (v: T) => void): HTMLElement {
    const row = el("div", "dws-chips");
    for (const [v, label, warn] of items) {
      const b = el("button", `${v === on ? "on" : ""}${warn ? " am" : ""}`, label);
      b.type = "button";
      b.addEventListener("click", () => set(v));
      row.append(b);
    }
    return row;
  }

  paint(): HTMLElement[] {
    const seg = el("div", "seg dws-seg");
    for (const [t, label] of [["layers", "Layers"], ["components", "Components"]] as const) {
      const b = el("button", t === this.tab ? "on" : "", label);
      b.type = "button";
      b.addEventListener("click", () => {
        this.tab = t;
        this.filter = "";
        this.changed();
      });
      seg.append(b);
    }
    return [...this.pages(), seg, ...this.agents(), ...(this.tab === "layers" ? this.layers() : this.components())];
  }

  private adding = false;
  /** The page whose name is being typed, and the one whose delete waits for a yes. */
  private renamingPage = "";
  private confirmPage = "";

  private pageActions(page: string, x: number, y: number): void {
    const c = this.canvas;
    pageMenu(c.doc, page, x, y, {
      rename: () => {
        this.renamingPage = page;
        this.changed();
      },
      duplicate: () => {
        c.remember();
        const copy = duplicatePage(c.doc, page);
        c.commit();
        c.setPage(copy);
        this.changed();
      },
      move: (to) => {
        c.remember();
        if (!moveScreens(c.doc, page, to)) return c.dropRemembered();
        c.commit();
        c.setPage(to);
        this.changed();
      },
      remove: () => {
        this.confirmPage = page;
        this.changed();
      },
    });
  }

  private pageRename(page: string): HTMLElement {
    const c = this.canvas;
    const input = el("input", "vin dws-page-new");
    input.value = page;
    input.setAttribute("aria-label", `Nama baru untuk page ${page}`);
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      this.renamingPage = "";
      const name = input.value.trim();
      if (save && name && name !== page) {
        c.remember();
        if (renamePage(c.doc, page, name)) {
          if (c.page === page) c.page = name;
          c.commit();
        } else c.dropRemembered();
      }
      this.changed();
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") finish(true);
      if (e.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
    setTimeout(() => { input.focus(); input.select(); });
    return input;
  }

  private pageConfirm(page: string, screens: number): HTMLElement {
    const c = this.canvas;
    const box = el("div", "dws-confirm");
    box.setAttribute("role", "alertdialog");
    const text = el("p", "", `Hapus page "${page}"?`);
    text.append(el("small", "", `${screens ? `${screens} layar di page ini ikut dihapus.` : "Page ini kosong."} Bisa dibatalkan dengan Ctrl+Z.`));
    const yes = el("button", "btn sm dmg-danger-solid", "Hapus page");
    yes.type = "button";
    yes.addEventListener("click", () => {
      this.confirmPage = "";
      c.remember();
      deletePage(c.doc, page);
      if ((c.doc.pages ?? []).includes(page)) {
        // The last page stays: nothing was deleted.
        c.dropRemembered();
        return this.changed();
      }
      if (c.page === page) c.setPage(c.doc.pages?.[0] ?? "Page 1");
      c.commit();
      this.changed();
    });
    const no = el("button", "btn sm", "Batal");
    no.type = "button";
    no.addEventListener("click", () => {
      this.confirmPage = "";
      this.changed();
    });
    box.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") no.click();
    });
    const acts = el("div", "dws-confirm-acts");
    acts.append(yes, no);
    box.append(text, acts);
    setTimeout(() => yes.focus());
    return box;
  }

  /** Pages split a big product. */
  private pages(): HTMLElement[] {
    const c = this.canvas;
    const doc = c.doc;
    const list = doc.pages?.length ? doc.pages : ["Page 1"];
    const count = (p: string) => doc.screens.filter((s) => pageOf(doc, s) === p).length;
    const out: HTMLElement[] = [];
    const shut = this.isFolded("pages");
    const add = el("button", "dwp-a", "+");
    add.type = "button";
    add.setAttribute("aria-label", "Add page");
    add.addEventListener("click", () => {
      this.adding = true;
      this.changed();
      document.querySelector<HTMLInputElement>(".dws-page-new")?.focus();
    });
    const row = el("div", "dws-head");
    row.append(this.fold("pages", "Pages", shut ? `${list.length} · ${c.page}` : String(list.length), shut), add);
    out.push(row);
    for (const p of shut ? [] : list) {
      if (this.renamingPage === p) {
        out.push(this.pageRename(p));
        continue;
      }
      const r = sideRow(p, String(count(p)), p === c.page, () => {
        c.setPage(p);
        this.changed();
      });
      r.querySelector(".l")?.setAttribute("data-no-i18n", "");
      r.title = "Klik kanan untuk ganti nama, duplikat, pindahkan layar atau hapus";
      r.classList.toggle("ctx", this.confirmPage === p);
      r.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.pageActions(p, e.clientX, e.clientY);
      });
      r.addEventListener("keydown", (e) => {
        if (e.key === "F2") this.renamingPage = p;
        else if (e.key === "Delete" && list.length > 1) this.confirmPage = p;
        else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          const q = r.getBoundingClientRect();
          this.pageActions(p, q.left + 24, q.bottom);
        } else return;
        e.preventDefault();
        e.stopPropagation();
        this.changed();
      });
      out.push(r);
      if (this.confirmPage === p) out.push(this.pageConfirm(p, count(p)));
    }
    if (this.adding) {
      const input = el("input", "vin dws-page-new");
      input.placeholder = "Page name, Enter";
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Escape" || (e.key === "Enter" && !input.value.trim())) {
          this.adding = false;
          return this.changed();
        }
        if (e.key !== "Enter") return;
        const name = input.value.trim();
        this.adding = false;
        if (!list.includes(name)) {
          c.remember();
          doc.pages = [...list, name];
          c.commit();
        }
        c.setPage(name);
        this.changed();
      });
      out.push(input);
    }
    return out;
  }

  /** Who is working, and where: a click goes there. */
  private agents(): HTMLElement[] {
    const c = this.canvas;
    const list = c.working();
    if (!list.length) return [];
    const out: HTMLElement[] = [sideSection("Agents working")];
    for (const a of list) {
      const s = c.doc.screens.find((x) => x.id === a.screen);
      const r = el("button", "vrow dws-agent");
      r.type = "button";
      const dot = el("i");
      dot.style.background = a.color;
      r.append(dot, el("span", "l", `${a.name} · ${s?.name ?? ""}`), el("span", "r", String(a.left)));
      r.addEventListener("click", () => c.focus(a.screen));
      out.push(r);
    }
    return out;
  }

  private search(placeholder: string): HTMLInputElement {
    const box = el("input", "vin vfilter");
    box.placeholder = placeholder;
    box.value = this.filter;
    box.addEventListener("input", () => {
      this.filter = box.value;
      const at = box.selectionStart;
      this.changed();
      // The panel was drawn again.
      const again = document.querySelector<HTMLInputElement>(".dws-find");
      again?.focus();
      again?.setSelectionRange(at, at);
    });
    box.classList.add("dws-find");
    return box;
  }

  private layers(): HTMLElement[] {
    const c = this.canvas;
    const screens = c.doc.screens;
    const word = this.filter.toLowerCase();
    const found = screens.filter((s) => s.name.toLowerCase().includes(word));
    const out: HTMLElement[] = [];
    if (screens.length > 8) out.push(this.search("Find a screen…"));
    const refs = referenceNodes(c.doc).length;
    if (refs) {
      const r = sideRow("References", String(refs), false, () => selectReferences(c));
      r.classList.add("dws-refs");
      r.title = "Select every reference and go to them";
      out.push(r);
    }
    // By page, copies under what they copy (mockup kanvas-sidebar-rapi.png).
    const current = c.currentScreen();
    const pages = c.doc.pages?.length ? c.doc.pages : ["Page 1"];
    const copies = screenGroups(screens).reduce((n, g) => n + g.copies.length, 0);
    if (copies) out.push(this.chips<"all" | "copies">([["all", `All ${screens.length}`], ["copies", `Copies ${copies}`, true]], this.screenView, (v) => {
      this.screenView = v;
      this.changed();
    }));
    let shown = 0;
    const row = (s: DrawNode, copy: boolean) => {
      const r = sideRow(s.name, copy ? el("span", "dws-tag am", "copy") : `${s.w}×${s.h}`, current?.id === s.id, () => {
        c.select(s.id);
        c.focus(s.id);
      });
      r.querySelector(".l")?.setAttribute("data-no-i18n", "");
      r.classList.add(copy ? "dws-in2" : "dws-in");
      if (s.ref) r.prepend(this.flag(s));
      shown++;
      return r;
    };
    for (const page of pages) {
      const mine = found.filter((s) => pageOf(c.doc, s) === page);
      if (!mine.length) continue;
      const groups = screenGroups(mine);
      const nCopies = groups.reduce((n, g) => n + g.copies.length, 0);
      // The page being looked at is open; the others start folded.
      const byDefault = page !== c.page && !word;
      const shut = this.isFolded(`page:${page}`, byDefault);
      out.push(this.fold(`page:${page}`, page, `${mine.length}${nCopies ? ` · ${nCopies} ${nCopies === 1 ? "copy" : "copies"}` : ""}`, shut, byDefault));
      if (shut) continue;
      for (const g of groups) {
        if (shown >= LIST_MAX) break;
        // Copies only: just the copies, to delete or keep.
        if (this.screenView === "all") out.push(row(g.screen, false));
        for (const k of g.copies) out.push(row(k, true));
      }
    }
    if (found.length > LIST_MAX) out.push(el("p", "none", `${found.length - LIST_MAX} more: search for the name.`));
    const root = c.scope ? c.doc.components?.find((x) => x.id === c.scope)?.root : current;
    if (!root) return out;
    // A frame with layers in it folds (its arrow); what holds the selected layer stays open.
    const folding = (n: DrawNode) => (n.children?.length ?? 0) > 0;
    const open = new Set<string>();
    const mark = (list: DrawNode[], path: string[]): boolean => list.some((n) => (n.id === c.selected ? (path.forEach((id) => open.add(id)), true) : mark(n.children ?? [], [...path, n.id])));
    mark(root.children ?? [], []);
    const shut = (n: DrawNode) => folding(n) && !open.has(n.id) && this.isFolded(`layer:${n.id}`);
    const all: DrawNode[] = [];
    walk(root.children ?? [], (n) => void (folding(n) && all.push(n)));
    const head = el("div", "dws-head");
    const anyOpen = all.some((n) => !shut(n));
    const toggleAll = el("button", "dws-lay-all", anyOpen ? "Collapse all" : "Expand all");
    toggleAll.type = "button";
    toggleAll.hidden = !all.length;
    toggleAll.addEventListener("click", () => this.setFolds(all.map((n) => `layer:${n.id}`), anyOpen));
    head.append(sideSection(c.scope ? "Component layers" : `Layers · ${root.name}`), toggleAll);
    out.push(head);
    const tree = el("div", "dlayers");
    const add = (list: DrawNode[], depth: number) => {
      for (const n of list) {
        const r = el("div", `vrow lay${n.id === c.selected ? " on" : ""}${n.type === "instance" ? " inst" : ""}`);
        r.style.paddingLeft = `${depth * 12 + 4}px`;
        const closed = shut(n);
        const arrow = el("button", `dws-lay-fold${folding(n) ? "" : " none"}`, folding(n) ? (closed ? "▸" : "▾") : "");
        arrow.type = "button";
        if (folding(n)) {
          arrow.setAttribute("aria-label", `${closed ? "Expand" : "Collapse"} ${n.name}`);
          arrow.setAttribute("aria-expanded", String(!closed));
          arrow.addEventListener("click", (e) => {
            e.stopPropagation();
            this.toggle(`layer:${n.id}`);
          });
        } else arrow.tabIndex = -1;
        const pickBtn = el("button", "dws-lay-name");
        pickBtn.type = "button";
        if (n.ref) pickBtn.append(this.flag(n));
        pickBtn.append(el("span", "l", `${glyph(n)} ${n.name}`));
        if (closed) pickBtn.append(el("span", "r", String(n.children!.length)));
        pickBtn.addEventListener("click", () => c.select(n.id));
        r.append(arrow, pickBtn);
        tree.append(r);
        if (!closed && n.children?.length) add(n.children, depth + 1);
      }
    };
    add(root.children ?? [], 0);
    out.push(tree);
    return out;
  }

  /** The flag of a reference is its switch: a click unmarks it. */
  private flag(n: DrawNode): HTMLElement {
    const f = el("span", "dws-flag");
    f.setAttribute("role", "button");
    f.title = "Reference: click to unmark";
    f.setAttribute("aria-label", `Unmark ${n.name} as reference`);
    f.append(icon(FLAG));
    f.addEventListener("click", (e) => {
      e.stopPropagation();
      this.canvas.remember();
      setReference(n, false);
      this.canvas.commit();
    });
    return f;
  }

  private components(): HTMLElement[] {
    const c = this.canvas;
    const all = c.doc.components ?? [];
    const uses = usage(c.doc);
    const word = this.filter.toLowerCase();
    const out: HTMLElement[] = [];
    if (all.length > 6) out.push(this.search("Find a component…"));
    if (!all.length) {
      out.push(sideSection("In this document · 0"), el("p", "none", "None yet. Select a frame and press Ctrl+Alt+K, or ask an agent."));
      return [...out, ...this.motions(), ...this.tokens()];
    }
    // By family, redundant ones marked (mockup kanvas-sidebar-rapi.png).
    const { groups, others } = families(all, uses);
    const alike = groups.reduce((n, g) => n + g.members.filter((m) => m.alike).length, 0);
    const unused = all.filter((k) => !(uses.get(k.id) ?? 0)).length;
    out.push(this.chips<"all" | "alike" | "unused">([["all", `All ${all.length}`], ...(alike ? [["alike", `Similar ${alike}`, true] as ["alike", string, boolean]] : []), ...(unused ? [["unused", `Unused ${unused}`] as ["unused", string]] : [])], this.compView, (v) => {
      this.compView = v;
      this.changed();
    }));
    for (const f of others ? [...groups, others] : groups) {
      const members = f.members.filter((m) => m.c.name.toLowerCase().includes(word) && (this.compView === "all" || (this.compView === "alike" ? m.alike : !m.uses)));
      if (!members.length) continue;
      const key = `family:${f.name}`;
      const shut = this.isFolded(key);
      const tag = f.alike ? el("span", "dws-tag am", "look alike") : undefined;
      out.push(this.fold(key, f.name, f === others ? members.map((m) => m.c.name).slice(0, 4).join(" · ") : String(members.length), shut, false, tag));
      if (shut) continue;
      for (const m of members) out.push(this.compRow(m.c, m.uses));
      // Look-alikes: one kept (the most used), every use of the others pointed at it.
      const twins = f.members.filter((m) => m.alike);
      if (twins.length > 1 && this.compView !== "unused") {
        const keep = twins[0].c;
        const merge = el("button", "dws-merge", `Merge into "${keep.name}"…`);
        merge.type = "button";
        merge.addEventListener("click", () => {
          const drop = twins.slice(1).map((t) => t.c);
          if (!window.confirm(t(`Merge ${drop.map((d) => `"${d.name}"`).join(", ")} into "${keep.name}"? Their uses become "${keep.name}" and they are removed (Ctrl+Z undoes it).`))) return;
          c.remember();
          mergeComponents(c.doc, keep.id, drop.map((d) => d.id));
          c.commit();
        });
        out.push(merge);
      }
    }
    out.push(...this.motions(), ...this.tokens());
    return out;
  }

  /** One component, compact: a small picture, its name, how often it is used. */
  private compRow(k: Component, used: number): HTMLElement {
    const c = this.canvas;
    const row = el("button", `dws-comp dws-row${c.scope === k.id ? " on" : ""}${used ? "" : " unused"}`);
    row.type = "button";
    row.draggable = true;
    row.title = "Click or drag to use · double-click to edit";
    const thumb = el("span", "dws-thumb");
    this.picture(k.id, k.root, thumb);
    const variants = (k.props ?? []).filter((p) => p.type === "variant").reduce((n, p) => n + Object.keys(p.variants ?? {}).length, 0);
    row.append(thumb, el("span", "dws-name", k.name), used ? el("span", "r", `${variants ? `${variants} var · ` : ""}${used}×`) : el("span", "dws-tag", "unused"));
    // A second click of a double click must not place one more.
    let waiting = 0;
    row.addEventListener("click", () => {
      window.clearTimeout(waiting);
      waiting = window.setTimeout(() => addInstance(c, k.id), 220);
    });
    row.addEventListener("dblclick", () => {
      window.clearTimeout(waiting);
      c.openComponent(k.id);
    });
    row.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData(DRAG_TYPE, k.id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
    });
    return row;
  }

  private picture(id: string, root: DrawNode, into: HTMLElement): void {
    const key = JSON.stringify([root, this.canvas.doc.components?.length, this.canvas.doc.tokens, this.canvas.doc.numbers, this.canvas.doc.styles]);
    const show = (url: string) => {
      const img = el("img");
      img.src = url;
      img.alt = "";
      img.draggable = false;
      into.replaceChildren(img);
    };
    const have = this.pictures.get(id);
    if (have) show(have.url);
    if (have?.key === key) return;
    void pictureOf(this.canvas.doc, { ...root, x: 0, y: 0 }, 160).then((url) => {
      this.pictures.set(id, { key, url });
      show(url);
    }).catch(() => undefined);
  }

  private tokens(): HTMLElement[] {
    const doc = this.canvas.doc;
    const out: HTMLElement[] = [sideSection("Variables")];
    const sw = el("div", "dws-swatches");
    for (const t of Object.values(doc.tokens ?? {}).slice(0, 14)) {
      const i = el("i");
      i.style.background = t.light ?? "#888";
      sw.append(i);
    }
    const counts = `${Object.keys(doc.tokens ?? {}).length} colours · ${Object.keys(doc.numbers ?? {}).length} numbers · ${Object.keys(doc.styles ?? {}).length} text styles`;
    const open = el("button", "btn dwp-btn", "Manage variables");
    open.type = "button";
    open.addEventListener("click", this.variables);
    out.push(sw, el("p", "none", counts), open);
    return out;
  }
}

function glyph(n: DrawNode): string {
  return n.type === "instance" ? "◆" : n.type === "star" ? "★" : n.type === "vector" ? "✎" : n.type === "polygon" ? "⬡" : n.type === "arrow" ? "→" : n.type === "frame" ? (n.layout ? (n.layout.dir === "row" ? "⇆" : n.layout.dir === "grid" ? "▦" : "⇅") : "▭") : n.type === "text" ? "T" : n.type === "ellipse" ? "◯" : n.type === "line" ? "╱" : "■";
}
