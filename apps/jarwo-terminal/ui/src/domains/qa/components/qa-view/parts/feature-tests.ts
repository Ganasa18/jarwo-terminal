// Uji fitur: the tests agents ran on this PC. A row of runs; the chosen one
// live or with its pictures and video (parts/player.ts), its steps, and what
// ran on which code. State lives in hooks/use-feature-tests.ts.
import type { FeatureTest, FeatureTestDefect } from "@shared/api/feature-test-types";
import { el } from "@shared/helpers/dom";
import { getLang } from "@shared/i18n";
import { button } from "@shared/ui/atoms/button/button";
import { pill } from "@shared/ui/atoms/pill/pill";
import { tile } from "@shared/ui/molecules/tile/tile";
import type { FeatureTestsHook } from "../../../hooks/use-feature-tests";
import { dollars } from "../../../model/auto-test";
import { clock, recentRuns, stepRows, TEST_WORD } from "../../../model/feature-test";
import { caption, Player } from "./player";
import { Screens } from "./screens";

const MARK = { ok: "✓", bad: "✕", now: "●", wait: "○" };

export class FeatureTests {
  private player: Player | null = null;
  private screens: Screens | null = null;
  private playing = "";
  private readonly main = el("div", "ft-main");
  private readonly grid = el("div", "ft-grid");
  private readonly side = el("div", "ft-side");
  private readonly thumbs = el("div", "ft-thumbs");
  private drawn = "";
  /** Where the list of steps was scrolled to for the owner. */
  private put = 0;

  constructor(private readonly hook: FeatureTestsHook) {
    this.grid.append(this.main, this.side);
  }

  /** Out of sight: a video does not play on. */
  hide(): void {
    this.player?.dispose();
  }

  draw(head: HTMLElement): HTMLElement[] {
    const s = this.hook.state.value;
    const title = el("div", "qa-h-text");
    title.append(el("b", "", "Uji fitur"), el("small", "", "Agen menguji langsung di PC ini · hasil dan bukti disimpan di sini"));
    const run = s.runs?.find((r) => r.id === s.chosen) ?? s.runs?.[0];
    head.replaceChildren(title, ...(run ? [this.actions(run)] : []));
    const out: HTMLElement[] = [];
    if (s.error) {
      const notice = el("p", "flow-error", s.error);
      notice.setAttribute("role", "alert");
      out.push(notice);
    }
    if (!s.runs) return [...out, el("p", "sp-dim", "Memuat uji…")];
    if (!run) return [...out, tile("Belum ada uji", "Minta agen menguji sebuah fitur. Langkah, layar, dan hasilnya muncul di sini sejak uji mulai.")];

    out.push(this.runs(s.runs, run), this.grid);
    if (!this.player || this.playing !== run.id) {
      this.player?.dispose();
      this.player = new Player(this.hook);
      this.playing = run.id;
      this.drawn = "";
      this.screens = new Screens(this.hook);
      this.main.replaceChildren(this.player.root, this.thumbs);
    }
    const several = this.screens!.draw(run, s.screen);
    if (!several) this.player.draw(run, s.picture);
    const stage = several ? this.screens!.root : this.player.root;
    if (this.main.firstChild !== stage) this.main.replaceChildren(stage, this.thumbs);
    const key = JSON.stringify([run, s.picture]);
    if (key === this.drawn) return out;
    this.drawn = key;
    this.pictures(run, s.picture);
    // While it runs the steps going on stay in sight, unless the owner scrolled.
    const list = this.side.querySelector(".ft-steps");
    const at = list?.scrollTop ?? 0;
    const follow = run.state === "berjalan" && (!list || Math.abs(list.scrollTop - this.put) < 4);
    const defects = run.state === "berjalan" ? [] : (run.auto?.defects ?? []);
    this.side.replaceChildren(...(defects.length ? [this.defects(run, defects)] : []), this.steps(run), this.facts(run));
    const next = this.side.querySelector(".ft-steps")!;
    requestAnimationFrame(() => {
      const now = [...next.querySelectorAll<HTMLElement>(".ft-step.now")].pop();
      const end = now ? now.getBoundingClientRect().bottom - next.getBoundingClientRect().top + next.scrollTop : next.scrollHeight;
      next.scrollTop = follow ? end - next.clientHeight : at;
      if (follow) this.put = next.scrollTop;
    });
    return out;
  }

  private actions(run: FeatureTest): HTMLElement {
    const acts = el("div", "qa-h-acts");
    if (run.state === "berjalan") {
      const held = run.auto?.paused;
      if (run.auto) acts.append(button(held ? "Lanjutkan" : "Jeda", () => void this.hook.pause(run.id, !held)));
      acts.append(button("Hentikan", () => void this.hook.stop(run.id)));
    } else {
      if (run.auto?.report) acts.append(button("Buka laporan", () => void this.hook.open(run.id, "laporan")));
      acts.append(button("Buka folder bukti", () => void this.hook.open(run.id)));
      if (run.command) acts.append(button("Ulangi uji", () => void this.hook.again(run), { primary: true }));
    }
    for (const b of acts.querySelectorAll("button")) b.disabled = this.hook.state.value.busy;
    return acts;
  }

  private runs(runs: FeatureTest[], chosen: FeatureTest): HTMLElement {
    const { all } = this.hook.state.value;
    const recent = recentRuns(runs, chosen.id);
    const row = el("div", `qa-vms ft-runs${all ? " all" : ""}`);
    for (const run of all ? runs : recent) {
      const b = el("button", `qa-vm ft-run${run.id === chosen.id ? " on" : ""}`);
      b.type = "button";
      b.title = run.title;
      const about = el("small");
      about.append(el("span", "", run.state === "lulus" && run.passed > 1 ? `${run.passed} lulus` : TEST_WORD[run.state][0]));
      if (run.state !== "berjalan") about.append(el("span", "no-i18n", ` · ${when(run.ended ?? run.started)}`));
      b.append(el("b", "no-i18n", run.title), about);
      b.addEventListener("click", () => this.hook.choose(run.id));
      row.append(b);
    }
    if (recent.length === runs.length) return row;
    const box = el("div", "ft-list");
    const more = button(all ? "Yang terbaru saja" : `Semua uji (${runs.length})`, () => this.hook.list(!all));
    more.setAttribute("aria-expanded", String(all));
    box.append(row, more);
    return box;
  }

  private pictures(run: FeatureTest, chosen: string): void {
    const all = run.pictures.length > 1 && run.state !== "berjalan" ? run.pictures : [];
    this.thumbs.hidden = !all.length;
    this.thumbs.replaceChildren(...all.map((p) => {
      const b = el("button", `ft-thumb${p.file === chosen ? " on" : ""}`);
      b.type = "button";
      b.title = caption(p.file);
      const img = el("img");
      img.alt = "";
      this.hook.url(run.id, p.file, p.stamp).then((url) => { img.src = url; }, () => undefined);
      b.append(img, el("span", "no-i18n", caption(p.file)));
      b.addEventListener("click", () => this.hook.look(p.file === chosen ? "" : p.file));
      return b;
    }));
  }

  private steps(run: FeatureTest): HTMLElement {
    const box = el("section", "ft-card");
    const head = el("h4");
    const held = run.state === "berjalan" && run.auto?.paused;
    head.append(el("span", "no-i18n", run.title), held ? pill("dijeda", "off") : pill(...TEST_WORD[run.state]));
    const list = el("div", "ft-steps");
    const rows = stepRows(run);
    const more = run.passed + run.failed - run.steps.length;
    if (more > 0) list.append(el("p", "ft-more", `${more} lainnya lulus`));
    for (const step of rows) list.append(this.step(run, step));
    if (!rows.length) list.append(el("p", "ft-more", run.state === "berjalan" ? "Belum ada langkah yang dilaporkan." : "Tidak ada langkah yang dilaporkan."));
    box.append(head, list);
    return box;
  }

  private step(run: FeatureTest, step: ReturnType<typeof stepRows>[number]): HTMLElement {
    const { at } = step;
    const seekable = at !== null && run.video !== null;
    const row = el(seekable ? "button" : "div", `ft-step ${step.kind}`);
    const name = el("span");
    name.append(el("span", "no-i18n", step.name));
    if (step.notes) {
      if (step.notes.length) name.append(notes(step.notes));
    } else if (step.detail && step.kind === "bad") name.append(el("small", "no-i18n", step.detail));
    else if (step.detail) row.title = step.detail;
    row.append(
      el("em", "no-i18n", MARK[step.kind]), name,
      step.kind === "now" ? el("small", "", "sekarang") : el("small", "no-i18n", at === null ? "" : clock(at)),
    );
    if (seekable) row.addEventListener("click", () => void this.player?.seekStep(at));
    return row;
  }

  /** What is wrong with the app; a press shows the moment it was found. */
  private defects(run: FeatureTest, defects: FeatureTestDefect[]): HTMLElement {
    const box = el("section", "ft-card");
    const head = el("h4");
    head.append(el("span", "", "Cacat"), pill(String(defects.length), "warn"));
    const list = el("div", "ft-steps");
    for (const d of defects) {
      const step = stepRows(run).find((r) => d.scenarios.includes(r.name));
      const row = el("button", "ft-step bad");
      row.type = "button";
      const text = el("span");
      text.append(el("b", "no-i18n", d.title), line("Seharusnya", d.expected), line("Terlihat", d.seen));
      if (d.again !== null) text.append(line("Diulang dengan data baru", d.again ? "terjadi lagi" : "tidak terjadi lagi"));
      row.append(el("em", "no-i18n", MARK.bad), text, el("small", "", d.severity));
      row.disabled = !run.video || step?.at == null;
      row.addEventListener("click", () => { if (step?.at != null) void this.player?.seekStep(step.at); });
      list.append(row);
    }
    box.append(head, list);
    return box;
  }

  private facts(run: FeatureTest): HTMLElement {
    const box = el("section", "ft-card");
    const list = el("dl", "ft-facts");
    const fact = (name: string, value: HTMLElement) => {
      const dd = el("dd");
      dd.append(value);
      list.append(el("dt", "", name), dd);
    };
    if (run.auto) {
      const app = el("span");
      app.append(el("span", "no-i18n", run.auto.app));
      if (run.auto.version) app.append(" · ", el("span", "", `versi ${run.auto.version}`));
      fact("Aplikasi", app);
    }
    fact("Dijalankan", run.command ? el("code", "", run.command) : el("span", "", run.state === "menunggu" ? "Belum dijalankan" : "Langsung oleh agen, tanpa skrip"));
    const result = el("b");
    result.append(el("span", "", `${run.passed} dari ${run.passed + run.failed + run.waiting.length} langkah`));
    if (run.code !== null) result.append(" · ", el("span", "", `kode keluar ${run.code}`));
    fact("Hasil", result);
    if (run.auto) {
      const jev = el("span");
      jev.append(el("span", "", run.auto.asked ? `${run.auto.asked} pertanyaan` : "tidak perlu ditanya"));
      if (run.auto.asked) jev.append(" · ", el("span", "no-i18n", dollars(run.auto.cost, getLang())));
      fact("Jev", jev);
    }
    if (run.commit) {
      const code = el("span");
      code.append(el("span", "no-i18n", [run.commit, run.branch].filter(Boolean).join(" · ")));
      if (run.dirty) code.append(" · ", el("span", "", "ada perubahan belum di-commit"));
      fact("Kode", code);
    }
    if (run.log) {
      const open = el("button", "ft-link", "Buka keluaran lengkap");
      open.type = "button";
      open.addEventListener("click", () => void this.hook.open(run.id, "log"));
      fact("Log", open);
    }
    box.append(el("h4", "", "Rincian"), list);
    return box;
  }
}

function notes(all: string[]): HTMLElement {
  const small = el("small");
  all.forEach((n, i) => small.append(...(i ? [" · "] : []), el("span", "", n)));
  return small;
}

function line(name: string, value: string): HTMLElement {
  const small = el("small");
  small.append(el("span", "", name), ": ", el("span", "", value));
  return small;
}

/** The hour today, else the day too. */
function when(at: number): string {
  const d = new Date(at);
  const time = d.toTimeString().slice(0, 5);
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(getLang(), { day: "numeric", month: "short" })} ${time}`;
}
