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

export function header(ctx: GitCtx, v: GitView): HTMLElement {
  const { hook } = ctx;
  const head = el("div", "gitp-head");
  const row = el("div", "gitp-top");
  const s = v.status;
  const branch = el("button", "gitp-branch");
  branch.type = "button";
  branch.title = "Pindah branch";
  branch.append(icon(ICONS.branch), el("span", "no-i18n", s ? s.branch || "HEAD terlepas" : "…"), icon(CARET, "icon caret"));
  branch.addEventListener("click", () => void branchMenu(ctx, branch));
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

/** The branches to switch to, under the branch chip. */
async function branchMenu(ctx: GitCtx, anchor: HTMLElement): Promise<void> {
  document.querySelector(".gitp-menu")?.remove();
  const branches = await ctx.hook.loadBranches();
  const current = ctx.hook.state.value.status?.branch ?? "";
  const menu = el("div", "gitp-menu pane-menu");
  menu.append(el("div", "pm-head", "Pindah ke branch"));
  for (const b of branches.slice(0, 30)) {
    const item = el("button", `pm-item${b === current ? " on" : ""}`);
    item.type = "button";
    item.disabled = b === current;
    item.append(icon(ICONS.branch), el("span", "t no-i18n", b));
    item.addEventListener("click", () => {
      menu.remove();
      void ctx.hook.switchBranch(b);
    });
    menu.append(item);
  }
  if (!branches.length) menu.append(el("div", "pm-head", "Tidak ada branch lain."));
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  Object.assign(menu.style, { left: `${r.left}px`, top: `${r.bottom + 4}px` });
  const away = (e: PointerEvent) => {
    if (menu.contains(e.target as Node)) return;
    menu.remove();
    document.removeEventListener("pointerdown", away, true);
  };
  document.addEventListener("pointerdown", away, true);
}
