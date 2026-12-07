// The Git pane of a parent folder: "Semua" (every repo's changes, one
// commit message for all) or one repo — then the ordinary Git pane of that
// repo (its history, pull requests). Built like GitPane: a tab beside the
// terminals, reading git while it is on screen.
import type { Store } from "@app/state/store";
import type { Repo } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";
import { useParentGit, type ParentGitHook } from "../../hooks/use-parent-git";
import { GitPane } from "./git-pane";
import { parentChanges } from "./parts/parent-changes";

const STACK = "M12 3l9 5-9 5-9-5z|M3 13l9 5 9-5";
const EVERY = 5000;

export class ParentGitPane {
  readonly host = el("div", "gitp");
  private readonly hook: ParentGitHook;
  private readonly bar = el("div", "gitp-pbar");
  private readonly all;
  private readonly panes = new Map<string, GitPane>();
  /** The repo shown ("" = Semua). */
  private shown = "";
  private timer = 0;
  private running = false;

  constructor(private readonly store: Store, readonly folder: string, name: string, private readonly repos: Repo[], private readonly notify: (text: string) => void) {
    this.hook = useParentGit(store, folder, repos, notify);
    this.all = parentChanges(this.hook, repos, (r) => this.show(r.path));
    const chip = el("span", "gitp-stack no-i18n");
    chip.append(icon(STACK), el("span", "", `${name} · ${repos.length} repo`));
    this.host.append(this.bar, this.all.root);
    this.hook.state.subscribe((v) => {
      this.drawBar(chip);
      if (!this.shown) this.all.update(v);
    });
    this.drawBar(chip);
    this.all.update(this.hook.state.value);
  }

  private drawBar(chip: HTMLElement): void {
    const tabs = el("div", "gitp-tabs");
    const tab = (path: string, label: string, count?: number) => {
      const b = el("button", this.shown === path ? "on" : "");
      b.type = "button";
      b.append(el("span", path ? "no-i18n" : "", label));
      if (count) b.append(el("b", "no-i18n", String(count)));
      b.addEventListener("click", () => this.show(path));
      tabs.append(b);
    };
    const v = this.hook.state.value;
    tab("", "Semua", this.repos.reduce((n, r) => n + (v.status[r.path]?.files.length ?? 0), 0));
    for (const r of this.repos) tab(r.path, r.name, v.status[r.path]?.files.length);
    const top = el("div", "gitp-top");
    top.append(chip);
    this.bar.replaceChildren(top, tabs);
  }

  /** "Semua", or one repo's own Git pane. */
  private show(path: string): void {
    this.shown = path;
    for (const [p, pane] of this.panes) {
      pane.host.hidden = p !== path;
      if (p !== path) pane.stop();
    }
    this.all.root.hidden = !!path;
    if (path) {
      let pane = this.panes.get(path);
      if (!pane) {
        pane = new GitPane(this.store, path, this.notify);
        pane.host.classList.add("gitp-inner");
        this.panes.set(path, pane);
        this.host.append(pane.host);
      }
      pane.host.hidden = false;
      if (this.running) pane.start();
    } else {
      this.all.update(this.hook.state.value);
      void this.hook.refresh();
    }
    this.drawBar(this.bar.querySelector(".gitp-stack")!);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.hook.refresh();
    if (this.shown) this.panes.get(this.shown)?.start();
    const tick = () => {
      if (!this.running) return;
      if (!document.hidden && !this.shown && !this.hook.state.value.busy) void this.hook.refresh();
      this.timer = window.setTimeout(tick, EVERY);
    };
    this.timer = window.setTimeout(tick, EVERY);
  }

  stop(): void {
    this.running = false;
    window.clearTimeout(this.timer);
    for (const pane of this.panes.values()) pane.stop();
  }

  destroy(): void {
    this.stop();
    for (const pane of this.panes.values()) pane.destroy();
    this.host.remove();
  }
}
