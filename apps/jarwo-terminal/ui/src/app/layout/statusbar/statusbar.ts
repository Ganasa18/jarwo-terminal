// Bottom bar: usage per agent (from the panel's own usage reader), how many
// sessions need the owner, and where the sessions live.
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import type { Store } from "../../state/store";

/** `added`: the plugins' items of one side. Returns what draws the bar anew. */
export function initStatusbar(root: HTMLElement, store: Store, added: (left: boolean) => HTMLElement[]): () => void {
  const refresh = () => void store.backend.usage().then((usage) => store.update((s) => (s.usage = usage)), () => undefined);
  refresh();
  window.setInterval(refresh, 60_000);

  const draw = (): void => {
    const { state } = store;
    const parts: HTMLElement[] = [];
    for (const u of state.usage) {
      if (u.fiveHour === null && u.week === null) continue;
      const use = el("span", "use");
      use.append(badge(store.agent(u.agent), true));
      if (u.fiveHour !== null) use.append(meter(u.fiveHour), el("span", "", `${u.fiveHour}% 5j`));
      if (u.week !== null) use.append(meter(u.week), el("span", "", `${u.week}% mg`));
      parts.push(use);
    }
    const live = state.sessions.filter((s) => s.alive);
    const busy = live.filter((s) => s.state === "busy").length;
    const ask = live.filter((s) => s.state === "ask").length;
    const count = el("span", "", `${live.length} sesi jalan · `);
    count.append(el("span", "busy", `${busy} bekerja`), " · ", el("span", "ask", `${ask} minta izin`));
    parts.push(count, ...added(true));
    const right = el("span", "r");
    right.append(...added(false));
    if (state.sample) {
      const sample = el("span", "sample", "Data contoh — dibuka di luar aplikasi");
      sample.title = "Pratinjau di browser: tidak ada proses CLI. Di aplikasi, sesi sungguhan yang tampil.";
      right.append(sample);
    } else {
      if (state.conpty === false) {
        const warn = el("span", "sample", "ConPTY bawaan Windows");
        warn.title = "conpty.dll + OpenConsole.exe dari Microsoft belum ada di samping jarwo-terminal.exe (scripts/install-conpty.ps1, dijalankan oleh build-windows.ps1). Dengan ConPTY bawaan, sebagian CLI (Claude Code) bisa tampil kosong.";
        right.append(warn);
      }
      right.append(el("span", "", "sesi tetap jalan saat jendela ditutup"));
    }
    parts.push(right);
    root.replaceChildren(...parts);
  };
  store.subscribe(draw);
  return draw;
}

function meter(percent: number): HTMLElement {
  const m = el("span", "meter");
  const fill = el("i", percent >= 75 ? "w" : "");
  fill.style.width = `${Math.min(100, percent)}%`;
  m.append(fill);
  m.setAttribute("role", "img");
  m.setAttribute("aria-label", `${percent}% terpakai`);
  return m;
}
