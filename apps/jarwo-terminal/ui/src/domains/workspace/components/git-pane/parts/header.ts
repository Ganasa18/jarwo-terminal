// The Git pane's top: the branch (a menu to switch), push / pull with their
// counts and refresh; under them the three tabs.
import type { GitView } from "../../../hooks/use-git";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { GitCtx } from "../context";

const UP = "M12 19V5|M6 11l6-6 6 6";
const DOWN = "M12 5v14|M6 13l6 6 6-6";
const REFRESH = "M20 11a8 8 0 1 0-2.3 5.7|M20 4v7h-7";
const CARET = "M6 9l6 6 6-6";

function pill(path: string, text: string, title: string, run: (() => void) | null, tone = ""): HTMLElement {
  const b = el(run ? "button" : "span", `gitp-pill ${tone}`);
  if (run) {
    (b as HTMLButtonElement).type = "button";
    b.addEventListener("click", run);
  }
  b.title = title;
  b.append(icon(path), el("span", "", text));
  return b;
}

export function header(ctx: GitCtx, v: GitView, branches: ReturnType<typeof branchPicker>): HTMLElement {
  const { hook } = ctx;
  const head = el("div", "gitp-head");
  const row = el("div", "gitp-top");
  const s = v.status;
  const branch = el("button", "gitp-branch");
  branch.type = "button";
  branch.title = "Pindah branch";
  branch.append(icon(ICONS.branch), el("span", "no-i18n", s ? s.branch || "HEAD terlepas" : "…"), icon(CARET, "icon caret"));
  branch.popoverTargetElement = branches.root;
  branch.addEventListener("click", (event) => {
    event.preventDefault();
    void branches.toggle(branch);
  });
  row.append(branch);
  if (s) {
    const busy = !!v.busy;
    if (s.ahead || !s.upstream) {
      const text = s.ahead ? `${s.ahead} belum di-push` : "Belum di-push";
      const p = pill(UP, text, s.upstream ? `Push ke ${s.upstream}` : "Push branch ini ke origin", busy || !s.branch ? null : () => void hook.push());
      row.append(p);
    } else if (!s.behind) {
      row.append(pill(ICONS.git, "Sinkron", `Sama dengan ${s.upstream}`, null, "ok"));
    }
    if (s.behind) row.append(pill(DOWN, `${s.behind} untuk ditarik`, `Tarik dari ${s.upstream} (fast-forward)`, busy ? null : () => void hook.pull(), "busy"));
  }
  if (v.busy) row.append(el("span", "gitp-busy", v.busy));
  row.append(el("span", "fill"));
  const tabs = el("div", "gitp-tabs");
  tabs.setAttribute("role", "tablist");
  const count = s?.files.length ?? 0;
  for (const [key, label] of [["changes", "Perubahan"], ["history", "Riwayat"], ["pr", "Pull request"]] as const) {
    const b = el("button", v.tab === key ? "on" : "");
    b.type = "button";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(v.tab === key));
    b.append(el("span", "", label));
    if (key === "changes" && count) b.append(el("b", "no-i18n", String(count)));
    b.addEventListener("click", () => hook.setTab(key));
    tabs.append(b);
  }
  const refresh = el("button", "gitp-icon");
  refresh.type = "button";
  refresh.title = "Muat ulang";
  refresh.append(icon(REFRESH));
  refresh.addEventListener("click", () => void hook.refresh());
  row.append(refresh);
  head.append(row, tabs);
  return head;
}

/** The popover stays mounted when Git refreshes and replaces its header. */
export function branchPicker(ctx: GitCtx) {
  const root = el("div", "gitp-menu pane-menu");
  root.popover = "auto";
  const title = el("div", "pm-head", "Pindah ke branch");
  const list = el("div");
  root.append(title, list);
  let request = 0;

  async function toggle(anchor: HTMLButtonElement): Promise<void> {
    if (root.matches(":popover-open")) return root.hidePopover();

    const rect = anchor.getBoundingClientRect();
    const top = rect.bottom + 4;
    const above = top + 160 > window.innerHeight && rect.top > window.innerHeight - top;
    list.replaceChildren();
    root.style.top = above ? "auto" : `${top}px`;
    root.style.bottom = above ? `${window.innerHeight - rect.top + 4}px` : "auto";
    root.style.maxHeight = `min(70vh, ${Math.max(0, above ? rect.top - 12 : window.innerHeight - top - 8)}px)`;
    root.showPopover();
    root.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - root.offsetWidth - 8))}px`;

    const ticket = ++request;
    const branches = await ctx.hook.loadBranches();
    if (ticket !== request || !root.matches(":popover-open")) return;
    const current = ctx.hook.state.value.status?.branch;
    for (const branch of branches.slice(0, 30)) {
      const item = el("button", `pm-item${branch === current ? " on" : ""}`);
      item.type = "button";
      item.disabled = branch === current;
      item.append(icon(ICONS.branch), el("span", "t no-i18n", branch));
      item.addEventListener("click", () => {
        root.hidePopover();
        void ctx.hook.switchBranch(branch);
      });
      list.append(item);
    }
    if (!branches.length) list.append(el("div", "pm-head", "Tidak ada branch lain."));
  }

  return { root, toggle };
}
