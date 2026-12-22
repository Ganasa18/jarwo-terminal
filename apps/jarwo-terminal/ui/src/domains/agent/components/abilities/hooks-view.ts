// Setelan › Hook: Jarwo's hook relay in Claude Code and Codex (tab status,
// Izinkan / Tolak in Chat). Pasang / Lepas first shows the change to the
// file, then writes exactly that (after a backup). Backend: domains/agent/hooks.
import type { Store } from "@app/state/store";
import type { HooksPlan, HooksStatus } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { badge } from "@shared/ui/atoms/badge/badge";
import { pill } from "@shared/ui/atoms/pill/pill";
import { tile } from "@shared/ui/molecules/tile/tile";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { toast } from "@shared/ui/organisms/toast/toast";

export interface HooksPanel {
  main: HTMLElement;
  enter(): void;
  leave(): void;
  refresh(): void;
  word(): string;
}

export function hooksPanel(store: Store, changed: () => void): HooksPanel {
  const { root, body } = viewMain("Hook", "Status tab dan Izinkan / Tolak di Chat datang dari hook di CLI");
  let hooks: HooksStatus | null = null;
  let plan: HooksPlan | null = null;
  let busy = "";

  const draw = () => {
    const rows: HTMLElement[] = [];
    for (const a of hooks?.agents ?? []) {
      const row = el("div", "minst");
      row.append(badge(store.agent(a.id), true), el("span", "", a.name), el("code", "", a.file));
      const right = el("span", "r");
      if (a.error) right.append(pill("tidak terbaca", "off"));
      else {
        if (a.installed) right.append(pill("terpasang", "ok"));
        const shown = plan?.agent === a.id;
        const b = el("button", `btn${a.installed ? " ghost" : " pri"}`, busy === a.id ? "…" : shown ? "Tulis" : a.installed ? "Lepas" : "Pasang");
        b.type = "button";
        b.disabled = !!busy || (!a.installed && !hooks?.relay_ready);
        b.addEventListener("click", () => {
          busy = a.id;
          draw();
          // First click shows the diff; the second writes exactly that (after a backup).
          const step = shown && plan
            ? store.backend.hooksApply(a.id, plan.install, plan.fingerprint).then(async (backup) => {
                toast(`${a.name}: hook ${plan?.install ? "terpasang" : "dilepas"}${backup ? ` · cadangan ${backup}` : ""}`);
                plan = null;
                hooks = await store.backend.hooksStatus();
              })
            : store.backend.hooksPreview(a.id, !a.installed).then((p) => { plan = p; });
          void step.catch((e) => { plan = null; toast(String(e)); }).finally(() => { busy = ""; draw(); changed(); });
        });
        right.append(b);
      }
      row.append(right);
      rows.push(row);
      if (a.error) rows.push(el("p", "err", a.error));
      if (plan?.agent === a.id) rows.push(el("p", "", `Perubahan di ${plan.preview.path} (+${plan.preview.added} −${plan.preview.removed}):`), el("pre", "vpre", plan.preview.diff));
    }
    if (hooks && !hooks.relay_ready) rows.push(el("p", "err", `jarwo-terminal-hook.exe belum ada di ${hooks.relay} — jalankan scripts/build-windows.ps1 dulu.`));
    rows.push(el("p", "", "Hook lain di file itu tidak disentuh."));
    body.replaceChildren(hooks ? tile("Hook agen · Claude Code dan Codex", rows) : el("p", "ab-note", "Memeriksa…"));
  };

  const refresh = () => {
    void store.backend.hooksStatus().then((h) => {
      hooks = h;
      draw();
      changed();
    }, (e) => toast(String(e)));
  };

  return {
    main: root,
    enter() {
      draw();
      refresh();
    },
    leave() {
      plan = null;
    },
    refresh,
    word() {
      const n = hooks?.agents.filter((a) => a.installed).length ?? 0;
      return hooks ? (n ? `${n} CLI` : "mati") : "";
    },
  };
}
