// Pemakaian: today's sessions and the agents' limits. Only what Buddy
// measures — sessions and turns from its own records, the 5-hour and
// weekly limits from the panel's usage reader. No token or cost figures:
// Buddy does not count those, so none are shown.
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import type { Session } from "@shared/api/types";
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { sideHead, sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { tile } from "@shared/ui/molecules/tile/tile";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";

export function usageView(store: Store): View {
  const side = el("div");
  const { root, body } = viewMain("Pemakaian", "Sesi di PC ini dan sisa batas langganan agen");
  let active = false;

  const draw = () => {
    if (!active) return;
    const state = store.state;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todays = state.sessions.filter((s) => s.last_ms >= today.getTime());
    const live = state.sessions.filter((s) => s.alive);
    const stat = (label: string, value: string | number) => {
      const s = el("div", "stat");
      s.append(el("small", "", label), el("b", "", String(value)));
      return s;
    };
    const stats = el("div", "stats");
    stats.append(
      stat("Sesi hari ini", todays.length),
      stat("Sedang jalan", live.length),
      stat("Bekerja", live.filter((s) => s.state === "busy").length),
      stat("Minta izin", live.filter((s) => s.state === "ask").length),
      stat("Giliran hari ini", todays.reduce((n, s) => n + s.turns, 0)),
    );

    const limits = el("div", "limits");
    for (const u of state.usage) {
      const agent = store.agent(u.agent);
      const rows: HTMLElement[] = [];
      for (const [label, used] of [["Jendela 5 jam", u.fiveHour], ["Mingguan", u.week]] as const) {
        if (used === null) continue;
        const left = Math.max(0, 100 - used);
        const r = el("div", "qrow");
        const bar = el("div", "qbar");
        const fill = el("i", used >= 90 ? "err" : used >= 75 ? "warn" : "");
        fill.style.width = `${Math.min(100, used)}%`;
        bar.append(fill);
        r.append(el("span", "", label), bar, el("b", "", `${left}% tersisa`));
        rows.push(r);
      }
      if (rows.length) limits.append(tile(agent?.name ?? u.agent, rows));
    }
    if (!limits.childElementCount) limits.append(tile("Batas langganan", "Belum terbaca — Jarwo Terminal membacanya dari Claude Code dan Codex yang login di PC ini."));

    const perAgent = new Map<string, Session[]>();
    for (const s of todays) perAgent.set(s.agent, [...(perAgent.get(s.agent) ?? []), s]);
    const table = el("div", "vtable");
    for (const [id, list] of [...perAgent].sort((a, b) => b[1].length - a[1].length)) {
      const row = el("div", "vtr");
      row.append(badge(store.agent(id), true), el("span", "", store.agent(id)?.name ?? id), el("span", "r", `${list.length} sesi · ${list.reduce((n, s) => n + s.turns, 0)} giliran`));
      table.append(row);
    }
    if (!table.childElementCount) table.append(el("p", "none", "Belum ada sesi hari ini."));

    body.replaceChildren(stats, el("h3", "vh3", "Batas langganan"), limits, el("h3", "vh3", "Per agen hari ini"), table);
    side.replaceChildren(
      sideHead("Pemakaian"),
      sideSection("Hari ini"),
      ...[...perAgent].map(([id, list]) => sideRow(store.agent(id)?.name ?? id, `${list.length} sesi`)),
      ...(perAgent.size ? [] : [el("p", "none", "Belum ada sesi.")]),
    );
  };
  store.subscribe(draw);
  return {
    side,
    main: root,
    enter() {
      active = true;
      void store.backend.usage().then((usage) => store.update((s) => (s.usage = usage)), () => draw());
      draw();
    },
    leave() {
      active = false;
    },
  };
}
