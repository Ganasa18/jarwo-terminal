// One row of tabs for sessions and views (mockup tab-menyatu.png): Desain,
// Diagram, Spec, Kode… opened from the rail become tabs beside the session
// tabs, like an editor's. In Sesi they sit after the first group's session
// tabs; in a view, the same row is drawn above the page (sessions first).
// Back to a session's chat = its tab; × takes a view's tab away (the rail
// opens it again); Ctrl+Tab goes to the next tab. The open views are
// remembered. Above a view the row is the panes' own strip (the active tab
// joins the page and glides between tabs: panes/parts/tab-motion.ts).
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import type { Store } from "../../state/store";
import { PaneTabStrip, type TabItem } from "../panes/parts/tab-motion";

const KEY = "jarwo.terminal.view-tabs";

export class ViewTabs {
  private open: string[] = [];
  /** The row above a view, kept so the active tab moves instead of being redrawn. */
  private row: PaneTabStrip | null = null;
  /** Set by app/bootstrap.ts once the rail exists: shows a view ("sesi" for the sessions). */
  show: (key: string) => void = () => {};

  constructor(private readonly store: Store, private readonly labels: Record<string, string>) {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      if (Array.isArray(saved)) this.open = saved.filter((k) => typeof k === "string");
    } catch {
      // None open.
    }
    document.addEventListener("keydown", (e) => {
      if (!e.ctrlKey || e.key !== "Tab") return;
      e.preventDefault();
      e.stopPropagation();
      this.cycle(e.shiftKey ? -1 : 1);
    }, true);
  }

  /** A plugin's view came, or went (its tab with it, until it is back). */
  name(key: string, label: string | null): void {
    if (label === null) delete this.labels[key];
    else this.labels[key] = label;
    if (this.open.includes(key)) this.changed();
  }

  private shown(): string[] {
    return this.open.filter((k) => k in this.labels);
  }

  /** The rail showed a view: its tab is there. */
  opened(key: string): void {
    if (key === "sesi" || this.open.includes(key)) return;
    this.open.push(key);
    this.changed();
  }

  /** The view tabs, for a strip ("current": the view on screen, "" in Sesi). */
  tabs(current: string): TabItem[] {
    return this.shown().map((key) => ({
      key: `view:${key}`,
      create: () => {
        const t = el("div", `tab vtab${key === current ? " on" : ""}`);
        t.title = this.labels[key];
        t.append(el("span", "l", this.labels[key]));
        const close = el("button", "x", "✕");
        close.type = "button";
        close.title = "Tutup tab — buka lagi dari rel";
        close.addEventListener("click", (e) => {
          e.stopPropagation();
          // The view on screen now (the tab may have been drawn for another one).
          this.close(key, document.querySelector<HTMLElement>(".win")?.dataset.view ?? "");
        });
        t.append(close);
        t.addEventListener("click", () => this.show(key));
        return t;
      },
    }));
  }

  /** Above a view's page: the session tabs (the first group's) and the view tabs, in the panes' strip. */
  strip(current: string): HTMLElement {
    if (!this.row) {
      this.row = new PaneTabStrip();
      this.row.root.classList.add("vtabs");
    }
    const sessions: TabItem[] = (this.store.state.groups[0]?.tabs ?? []).flatMap((id) => {
      const s = this.store.session(id);
      if (!s) return [];
      return [{
        key: `s:${s.id}`,
        revision: JSON.stringify([s.title, s.workspace, s.agent, s.alive && s.state === "busy"]),
        create: () => {
          const t = el("div", "tab");
          t.title = `${s.title} · ${s.workspace} — kembali ke sesi ini`;
          if (s.alive && s.state === "busy") t.append(el("i", "tab-busy"));
          t.append(badge(this.store.agent(s.agent), true), el("span", "l no-i18n", s.title));
          t.addEventListener("click", () => {
            this.store.focus(s.id);
            this.show("sesi");
          });
          return t;
        },
      }];
    });
    const row = this.row;
    row.update([...sessions, ...this.tabs(current)], `view:${current}`);
    // Once the row is on the page: scroll the active tab into sight when the row is full.
    requestAnimationFrame(() => row.reveal());
    return row.root;
  }

  private close(key: string, current: string): void {
    const at = this.shown().indexOf(key);
    this.open = this.open.filter((k) => k !== key);
    this.changed();
    // The view on screen closed: the tab beside it, else the sessions.
    if (key === current) this.show(this.shown()[Math.max(0, Math.min(at, this.shown().length - 1))] ?? "sesi");
  }

  /** Ctrl+Tab: sessions of the first group, then the views, round. */
  private cycle(by: number): void {
    const group = this.store.state.groups[0];
    const sessions = (group?.tabs ?? []).map((id) => `s:${id}`);
    const all = [...sessions, ...this.shown()];
    if (all.length < 2) return;
    const view = document.querySelector<HTMLElement>(".win")?.dataset.view ?? "";
    const now = view ? all.indexOf(view) : all.indexOf(`s:${this.store.state.focused}`);
    const next = all[(now + by + all.length) % all.length];
    if (next.startsWith("s:")) {
      this.store.focus(next.slice(2));
      this.show("sesi");
    } else this.show(next);
  }

  private changed(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.open));
    } catch {
      // Only the list is lost.
    }
    // Sesi's tab rows are drawn from the store: redraw them.
    this.store.update(() => {});
  }
}
