// Setelan › HyperFrames: the renderer on this PC (install, remove, is there a
// newer one) and a table of what each agent may do with it.
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { errorMessage } from "@shared/helpers/error";
import { t } from "@shared/i18n";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { toast } from "@shared/ui/organisms/toast/toast";
import type { AbilityTable, EngineStatus } from "../../api";
import { useHyperframes } from "../../hooks/use-hyperframes";

export interface HyperframesPanel {
  main: HTMLElement;
  enter(): void;
  refresh(): void;
  /** For the side list. */
  word(): string;
}

/** After HyperFrames' own name, where that needs a word more. */
const NOTE: Record<string, string> = { media: "baru efek suara" };

export function hyperframesPanel(store: Store, changed: () => void): HyperframesPanel {
  const { root, body } = viewMain("HyperFrames", "Pembuat video di PC ini, dan agen mana yang boleh memakainya");
  body.classList.add("ab-body");
  const hook = useHyperframes(store.backend);
  const failed = (e: unknown) => toast(errorMessage(e));

  const button = (text: string, kind: string, click: () => void): HTMLButtonElement => {
    const b = el("button", `btn${kind}`, text);
    b.type = "button";
    b.disabled = hook.state.value.busy;
    b.addEventListener("click", click);
    return b;
  };

  const engine = (s: EngineStatus): HTMLElement => {
    const row = el("div", "hf-top");
    const words = el("div", "hf-state");
    const ready = s.installed && !s.problem;
    words.append(el("b", "", ready ? `Versi ${s.version} terpasang` : s.installing ? "Sedang dipasang" : "Belum terpasang"));
    words.append(el("small", ready || s.installing || s.problem === "HyperFrames belum dipasang." ? "" : "err",
      ready ? "Node dan FFmpeg siap. Video dirender di PC ini, tanpa biaya."
        : s.installing ? "Mengunduh sekitar 420 MB. Halaman ini boleh ditutup."
          : s.problem === "HyperFrames belum dipasang." ? "Sekitar 420 MB, termasuk Chrome khusus untuk merender. Data pemakaian tidak dikirim." : s.problem));
    row.append(words);
    if (s.installed) {
      row.append(button("Lepas", " ghost hf-off", () => {
        if (window.confirm(t("Lepas HyperFrames dari PC ini? Video yang sudah jadi tetap ada, dan HyperFrames bisa dipasang lagi."))) void hook.remove().catch(failed);
      }));
      row.append(button("Periksa pembaruan", "", () => void hook.latest().then((v) => toast(v === s.version ? "Sudah versi terbaru." : `Versi ${v} sudah ada. Jarwo memakainya setelah versi itu diuji.`), failed)));
    } else if (s.installing) row.append(el("span", "spin"));
    else row.append(button("Pasang", " pri", () => void hook.install().catch(failed)));
    return row;
  };

  const table = (a: AbilityTable, busy: boolean): HTMLElement => {
    const box = el("div", "hf-table");
    box.setAttribute("role", "table");
    box.style.setProperty("--agents", String(a.agents.length));
    const row = (first: HTMLElement, cells: HTMLElement[], head = false): void => {
      const r = el("div", head ? "hf-row hf-head" : "hf-row");
      r.setAttribute("role", "row");
      [first, ...cells].forEach((c, i) => c.setAttribute("role", head ? "columnheader" : i ? "cell" : "rowheader"));
      r.append(first, ...cells);
      box.append(r);
    };
    row(el("span", "", "Boleh dipakai oleh"), a.agents.map((g) => el("span", "no-i18n", g.name)), true);
    for (const r of a.rows) {
      const words = el("div", "ab-words");
      const sub = el("small");
      sub.append(el("span", "no-i18n", r.skill));
      const note = r.ready ? NOTE[r.id] : "belum tersedia";
      if (note) sub.append(", ", el("span", "", note));
      words.append(el("b", "", r.name), sub);
      row(words, a.agents.map((g) => {
        const cell = el("span");
        const label = `${t(r.name)}, ${g.name}`;
        cell.append(toggle(r.on.includes(g.id), label, (on) => void hook.set(g.id, r.id, on).catch(failed), busy || !r.ready));
        return cell;
      }));
    }
    return box;
  };

  const draw = () => {
    const s = hook.state.value;
    const parts: HTMLElement[] = [];
    if (s.engine) parts.push(engine(s.engine));
    if (s.table?.agents.length) parts.push(table(s.table, s.busy), el("p", "ab-note", "Yang dimatikan langsung ditolak, juga di sesi yang sedang berjalan."));
    else if (s.table) parts.push(el("p", "ab-note", "Belum ada CLI agen di PC ini."));
    if (s.error) parts.push(el("p", "ab-note", s.error));
    body.replaceChildren(...(parts.length ? parts : [el("p", "ab-note", "Memeriksa…")]));
    changed();
  };
  hook.state.subscribe(draw);

  return {
    main: root,
    enter() {
      draw();
      void hook.refresh();
    },
    refresh: () => void hook.refresh(),
    word() {
      const { engine: e, table: a } = hook.state.value;
      if (!e) return "";
      if (!e.installed) return e.installing ? "memasang…" : "belum dipasang";
      const on = a?.agents.filter((g) => a.rows.some((r) => r.id === "video" && r.on.includes(g.id))).length ?? 0;
      return on ? `${on} agen` : "mati";
    },
  };
}
