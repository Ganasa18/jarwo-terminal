// Page tabs use the same pane layout and drag handles as session and Git tabs.
import { el } from "@shared/helpers/dom";
import type { Store } from "../../state/store";
import { isViewTab, viewTabId } from "../../state/view-id";
import type { TabItem } from "../panes/parts/tab-motion";
import type { View } from "../rail/rail";

const LEGACY_TABS = "jarwo.terminal.view-tabs";

interface Page {
  label: string;
  view: View;
  host: HTMLElement;
  footer: HTMLElement;
}

export class ViewTabs {
  private pages = new Map<string, Page>();
  private visible = new Set<string>();
  private legacy = new Set<string>();

  constructor(private readonly store: Store, private readonly labels: Record<string, string>) {
    try {
      const saved = JSON.parse(localStorage.getItem(LEGACY_TABS) ?? "[]");
      if (Array.isArray(saved)) this.legacy = new Set(saved.filter((key) => typeof key === "string" && key !== "sesi"));
    } catch { /* Start without legacy tabs. */ }

    document.addEventListener("keydown", (e) => {
      if (!e.ctrlKey || e.key !== "Tab") return;
      const all = this.store.state.groups.flatMap((group) => [...group.tabs, ...(group.below ? [group.below] : [])])
        .filter((id) => !isViewTab(id) || this.pages.has(id));
      if (all.length < 2) return;
      e.preventDefault();
      e.stopPropagation();
      const current = all.indexOf(this.store.state.focused);
      const offset = e.shiftKey ? -1 : 1;
      this.store.focus(all[(Math.max(0, current) + offset + all.length) % all.length]);
    }, true);
  }

  register(views: Record<string, View>, names: Record<string, string> = this.labels): void {
    const migrate: string[] = [];
    for (const [key, view] of Object.entries(views)) {
      const id = viewTabId(key);
      if (this.visible.delete(id)) this.pages.get(id)?.view.leave();
      const label = names[key] ?? key;
      const host = el("div", "pane page-pane");
      const footer = this.tabNode(id, "termfoot page-foot", label);
      host.addEventListener("mousedown", (e) => {
        if (!(e.target as Element).closest(".x") && this.store.state.focused !== id) this.store.focus(id);
      });
      host.append(view.main);
      this.pages.set(id, { label, view, host, footer });
      if (this.legacy.delete(key) && !this.store.groupOf(id)) migrate.push(id);
    }
    this.store.update((state) => {
      if (!state.groups.length) state.groups.push({ tabs: [], active: "" });
      const group = state.groups.find((candidate) => !candidate.slot) ?? state.groups[0];
      group.tabs.push(...migrate);
      if (!group.active && !group.slot) group.active = group.tabs[0] ?? "";
    });
    try {
      localStorage.setItem(LEGACY_TABS, JSON.stringify([...this.legacy]));
    } catch { /* Only migration is affected. */ }
  }

  forget(key: string): void {
    const id = viewTabId(key);
    const page = this.pages.get(id);
    if (!page) return;
    if (this.visible.delete(id)) page.view.leave();
    this.pages.delete(id);
    this.store.closeTab(id);
  }

  private tabNode(id: string, className: string, label: string): HTMLElement {
    const node = el("div", className);
    node.dataset.sessionDrag = id;
    node.title = label;
    const close = el("button", "x", "×");
    close.type = "button";
    close.title = "Tutup tab — buka lagi dari rel";
    close.onclick = (event) => {
      event.stopPropagation();
      this.store.closeTab(id);
    };
    node.append(el("span", "l", label), close);
    node.onclick = () => this.store.focus(id);
    return node;
  }

  tab(id: string): TabItem | undefined {
    const page = this.pages.get(id);
    return page && { key: id, revision: page.label, create: () => this.tabNode(id, "tab vtab", page.label) };
  }

  title(id: string): string { return this.pages.get(id)?.label ?? ""; }

  pane(id: string, below: boolean, focused: boolean): HTMLElement | undefined {
    const page = this.pages.get(id);
    if (!page) return;
    page.host.classList.toggle("below", below);
    page.host.classList.toggle("focus", focused);
    if (below && page.footer.parentElement !== page.host) page.host.append(page.footer);
    if (!below) page.footer.remove();
    return page.host;
  }

  sync(shown: Set<string>, chats: readonly string[]): void {
    const next = new Set([...shown].filter((id) => this.pages.has(id)));
    for (const id of this.visible) if (!next.has(id)) this.pages.get(id)?.view.leave();
    const was = this.visible;
    this.visible = next;
    for (const id of next) {
      const view = this.pages.get(id)!.view;
      view.pairedChats?.(chats);
      if (!was.has(id)) view.enter();
    }
  }
}
