// The Git pane: one folder's git as a tab beside the terminals (it splits
// and drags like a session's). Perubahan commits the chosen files, Riwayat
// draws the history as a graph, Pull request opens one with gh. It reads git
// again every few seconds while it is on screen, and when the window gets
// the focus back.
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { useDiffView } from "../../hooks/use-diff-view";
import { useGit, type GitHook, type GitTabName, type GitView } from "../../hooks/use-git";
import type { GitCtx } from "./context";
import { changesPart } from "./parts/changes";
import { branchPicker, header } from "./parts/header";
import { historyPart } from "./parts/history";
import { pullRequestPart } from "./parts/pull-request";

/** How often git is read again while the pane is on screen. */
const EVERY = 5000;

interface Part {
  root: HTMLElement;
  update(v: GitView): void;
}

export class GitPane {
  readonly host = el("div", "gitp");
  private readonly hook: GitHook;
  private readonly ctx: GitCtx;
  private readonly branches: ReturnType<typeof branchPicker>;
  private readonly head = el("div", "gitp-head-host");
  private readonly parts: Record<GitTabName, Part>;
  private timer = 0;
  private running = false;
  private readonly onFocus = () => this.running && void this.hook.refresh();

  constructor(store: Store, readonly folder: string, notify: (text: string) => void) {
    this.hook = useGit(store, folder, notify);
    this.ctx = { store, hook: this.hook, folder, view: useDiffView(store), detailView: useDiffView(store) };
    this.branches = branchPicker(this.ctx);
    this.parts = { changes: changesPart(this.ctx), history: historyPart(this.ctx), pr: pullRequestPart(this.ctx) };
    this.host.append(this.head, this.branches.root, ...Object.values(this.parts).map((p) => p.root));
    for (const s of [this.hook.state, this.ctx.view.state, this.ctx.detailView.state]) s.subscribe(() => this.draw());
    this.draw();
    window.addEventListener("focus", this.onFocus);
  }

  /** On screen: read git now and every few seconds. */
  start(): void {
    if (this.running) return;
    this.running = true;
    void this.hook.refresh();
    const tick = () => {
      if (!this.running) return;
      if (!document.hidden && !this.hook.state.value.busy) void this.hook.refresh();
      this.timer = window.setTimeout(tick, EVERY);
    };
    this.timer = window.setTimeout(tick, EVERY);
  }

  /** Off screen (or closed): git is no longer read. */
  stop(): void {
    this.running = false;
    window.clearTimeout(this.timer);
    if (this.branches.root.matches(":popover-open")) this.branches.root.hidePopover();
  }

  /** The tab closed: nothing of it stays behind. */
  destroy(): void {
    this.stop();
    window.removeEventListener("focus", this.onFocus);
    this.host.remove();
  }

  private draw(): void {
    const v = this.hook.state.value;
    this.head.replaceChildren(header(this.ctx, v, this.branches));
    for (const [tab, part] of Object.entries(this.parts) as [GitTabName, Part][]) {
      part.root.hidden = v.tab !== tab;
      if (!part.root.hidden) part.update(v);
    }
  }
}
