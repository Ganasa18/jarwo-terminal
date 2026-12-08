// The playground: one VM on demand. The owner drives it and records an
// example (the steps the VM's browser reports, plus marks on elements: what
// should happen, positif, and what must not, negatif); an agent tries one
// thing or explores from the chosen examples, reporting each try (Temuan).
// Beside it: the VM's size, set here (applies when the VM starts). The
// screen box is kept between draws, so the live view never reloads.
import type { QaElement, QaExample, QaKind, QaMark, QaReport, QaStatus, QaStep } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { icon } from "@shared/ui/atoms/icon/icon";
import { pill } from "@shared/ui/atoms/pill/pill";
import { segment } from "@shared/ui/atoms/segment/segment";
import { tile } from "@shared/ui/molecules/tile/tile";
import type { QaHook, QaState } from "../../../hooks/use-qa";
import { setScreen } from "./screen";
import { sync } from "./sync";

/** `input "End" (10 Dec 2026)`, `button "Ajukan"`: an element as one line. */
export function elementText(e: QaElement | undefined): string {
  if (!e) return "?";
  const kind = e.tag === "a" ? "link" : e.role && e.role !== e.tag ? e.role : e.tag;
  const name = (e.label || e.text || e.id || "").trim().slice(0, 40);
  const value = e.tag === "input" || e.tag === "select" || e.tag === "textarea" ? (e.value ?? "").slice(0, 30) : "";
  return [kind, name ? `"${name}"` : "", value ? `(${value})` : ""].filter(Boolean).join(" ");
}

/** `input` and `End "10 Dec 2026"`: the kind for the chip, the name and value beside it. */
function elementParts(e: QaElement): [string, string] {
  const kind = e.tag === "a" ? "link" : e.role && e.role !== e.tag ? e.role : e.tag;
  const name = (e.label || e.text || e.id || "").trim().slice(0, 60);
  const value = e.tag === "input" || e.tag === "select" || e.tag === "textarea" ? (e.value ?? "").slice(0, 40) : "";
  return [kind, [name, value ? `"${value}"` : ""].filter(Boolean).join(" ") || kind];
}

const MARK = "M4 5h16v11H9l-5 4z|M12 8v5|M9.5 10.5h5";
const CROSSHAIR = "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z|M12 2v4|M12 18v4|M2 12h4|M18 12h4";
const KIND_ICON = { positif: "m5 12 5 5 9-10", negatif: "M6 6l12 12|M18 6 6 18" } as const;

function short(url: string | undefined): string {
  return (url ?? "").replace(/^https?:\/\//, "").slice(0, 60);
}

/** A recorded step as one line, in the page's words. */
export function stepText(st: QaStep): string {
  switch (st.kind) {
    case "buka": return `Buka ${short(st.url)}`;
    case "halaman": return `Pindah ke ${short(st.url)}`;
    case "klik": return `Klik ${elementText(st.el)}`;
    case "ketik": return `Ketik "${(st.value ?? "").slice(0, 40)}" di ${elementText({ ...st.el!, value: "" })}`;
    case "pilih": return `Pilih "${(st.value ?? "").slice(0, 40)}" di ${elementText({ ...st.el!, value: "" })}`;
    case "centang": return `${st.value === "false" ? "Hapus centang" : "Centang"} ${elementText(st.el)}`;
    case "tombol": return `Tekan ${st.value ?? ""} di ${elementText(st.el)}`;
    default: return st.kind;
  }
}

/** The VM's screen size in pixels, as the size setting says. */
function screenSize(status: QaStatus): [number, number] {
  const [w, h] = status.qa.screen.split("x").map(Number);
  return [w || 1280, h || 800];
}

/** Where noVNC (resize=scale) draws the VM in a box: scaled to fit, centred. */
function fit(box: DOMRect | { width: number; height: number }, w: number, h: number): { x: number; y: number; scale: number } {
  const scale = Math.min(box.width / w, box.height / h) || 1;
  return { x: (box.width - w * scale) / 2, y: (box.height - h * scale) / 2, scale };
}

export class Playground {
  readonly root = el("div", "qa-pg");
  private readonly left = el("div", "qa-pg-main");
  private readonly stage = el("div", "qa-stage");
  private readonly screen = el("div", "qa-screen");
  /** Over the screen: the picking layer, the picked outline, the popover. */
  private readonly over = el("div", "qa-over");
  private readonly below = el("div", "qa-below");
  private readonly side = el("div", "qa-side");
  private kind: QaKind = "negatif";
  private pop: HTMLElement | null = null;
  private popFor: object | null = null;

  constructor(private readonly hook: QaHook) {
    this.stage.append(this.screen, this.over);
    this.left.append(this.stage, this.below);
    this.root.append(this.left, this.side);
    new ResizeObserver(() => this.drawOver(this.hook.state.value)).observe(this.stage);
  }

  draw(s: QaState, head: HTMLElement): HTMLElement[] {
    const status = s.status!;
    const p = status.playground;
    const up = status.vm.docker === "jalan";
    this.drawHead(s, head);
    const url = p.running ? (s.driver === "aku" ? p.control : p.view) : null;
    const empty = !up ? "Docker belum jalan. Buka Docker Desktop, lalu nyalakan VM di sini."
      : p.running ? "Live view tampil di sini saat VM jalan di aplikasi."
      : s.busy === "start" ? "Menyalakan VM…"
      : "VM mati. Atur ukurannya di kanan, lalu nyalakan: kamu rekam contoh, atau suruh agen coba.";
    setScreen(this.screen, url, "Layar VM playground", empty);
    const [w, h] = screenSize(status);
    this.stage.style.setProperty("--qa-ar", `${w} / ${h}`);
    this.drawOver(s);
    this.drawBelow(s);
    sync(this.side, this.sideCards(s));
    return [this.root];
  }

  private drawHead(s: QaState, head: HTMLElement): void {
    const p = s.status!.playground;
    const up = s.status!.vm.docker === "jalan";
    const title = el("div", "qa-h-text");
    title.append(el("b", "", "Playground"), el("small", "", "Kamu rekam contoh, agen menjelajah dari situ · tidak masuk antrean Pipeline"));
    const acts = el("div", "qa-h-acts");
    if (p.running) {
      acts.append(pill("● LIVE", "ok"));
      if (s.recording) acts.append(pill("● REC", "warn"));
      const driver = segment([["agen", "Agen"], ["aku", "Aku pegang"]] as const, s.driver, "Yang mengendalikan VM", (d) => this.hook.setDriver(d));
      driver.title = "Agen: layar hanya ditonton. Aku pegang: klik dan ketik langsung di VM.";
      const reset = button(s.busy === "start" ? "Menyalakan…" : "Reset VM", () => void this.hook.reset());
      reset.title = "Nyalakan ulang bersih, dengan ukuran yang dipilih";
      const off = button(s.busy === "stop" ? "Mematikan…" : "Matikan", () => void this.hook.stop());
      reset.disabled = off.disabled = Boolean(s.busy) || Boolean(s.recording);
      if (s.recording) reset.title = off.title = "Simpan atau buang rekaman dulu";
      acts.append(driver, reset, off);
    } else {
      const on = button(s.busy === "start" ? "Menyalakan…" : "Nyalakan VM", () => void this.hook.start(), { primary: true });
      on.disabled = !up || Boolean(s.busy);
      acts.append(on);
    }
    head.replaceChildren(title, acts);
  }

  /** The VM's area of the screen box, in the box's pixels. */
  private area(s: QaState): { x: number; y: number; w: number; h: number; scale: number } | null {
    if (!s.status?.playground.running) return null;
    const [w, h] = screenSize(s.status);
    const r = this.screen.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const f = fit(r, w, h);
    return { x: f.x, y: f.y, w: w * f.scale, h: h * f.scale, scale: f.scale };
  }

  private drawOver(s: QaState): void {
    const a = this.area(s);
    const rec = s.recording;
    this.over.hidden = !a || !rec;
    this.stage.classList.toggle("picking", !!a && !!rec && s.picking);
    if (!a || !rec) {
      this.over.replaceChildren();
      return;
    }
    // Only the VM's area, so a fraction of the screen is a fraction of this layer.
    Object.assign(this.over.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${a.w}px`, height: `${a.h}px` });
    const parts: HTMLElement[] = [];
    const picked = s.picked;
    if (s.picking) {
      // Across the top of the page while an element is being chosen or marked.
      const bar = el("div", "qa-banner");
      const close = el("button", "", "Batal");
      close.type = "button";
      close.addEventListener("click", () => (picked ? this.hook.cancelPick() : this.hook.setPicking(false)));
      const text = picked ? "Beri tanda untuk elemen terpilih." : s.busy === "pick" ? "Membaca elemen…" : "Klik elemen di layar untuk menandainya.";
      bar.append(icon(CROSSHAIR), el("span", "", text), close);
      parts.push(bar);
    } else parts.push(el("span", "qa-recdot", "Merekam langkahmu"));
    if (s.picking) {
      const layer = el("div", "qa-picklayer");
      layer.title = "Klik elemen di layar VM untuk menandainya";
      layer.addEventListener("click", (e) => {
        if (s.busy === "pick") return;
        const r = layer.getBoundingClientRect();
        const [w, h] = screenSize(s.status!);
        void this.hook.pick(((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h, w, h);
      });
      parts.push(layer);
    }
    if (picked?.box) {
      const [x, y, w, h] = picked.box;
      const outline = el("div", "qa-picked");
      Object.assign(outline.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` });
      parts.push(outline);
    }
    // One popover per pick: what is typed in it survives the redraws.
    let fresh = false;
    if (picked && this.popFor !== picked) {
      this.pop = this.popover(s, a.h);
      this.popFor = picked;
      fresh = true;
    }
    if (!picked) this.popFor = this.pop = null;
    if (this.pop) parts.push(this.pop);
    sync(this.over, parts);
    if (fresh) this.pop?.querySelector("textarea")?.focus();
  }

  private popover(s: QaState, areaH: number): HTMLElement {
    const picked = s.picked!;
    const pop = el("form", "qa-pop");
    const [x, y, w, h] = picked.box ?? [0.3, 0.3, 0, 0];
    // Under the element when there is room, else over it, else beside it under
    // the banner (40px); always inside the VM's area.
    const POP = 250;
    const left = (at: number) => `clamp(8px, calc(${at * 100}% - 4px), calc(100% - 348px))`;
    if ((y + h) * areaH + POP < areaH) Object.assign(pop.style, { left: left(x), top: `calc(${(y + h) * 100}% + 8px)` });
    else if (y * areaH - POP > 40) Object.assign(pop.style, { left: left(x), bottom: `calc(${(1 - y) * 100}% + 8px)` });
    else Object.assign(pop.style, { left: left(x + w + 0.012), top: "40px", maxHeight: "calc(100% - 48px)", overflowY: "auto" });
    const top = el("div", "qa-pop-h");
    const [kind, name] = elementParts(picked.el);
    top.append(el("code", "no-i18n", kind), el("b", "no-i18n", name));
    top.title = elementText(picked.el);
    const note = el("textarea");
    note.rows = 4;
    const hint = () => (this.kind === "negatif" ? "Yang salah, mis. \"tanggal selesai sebelum mulai tetap diterima\"" : "Yang benar, mis. \"tombol Ajukan aktif setelah form lengkap\"");
    note.placeholder = hint();
    note.setAttribute("aria-label", "Catatan tanda");
    const kinds = el("div", "qa-pop-seg");
    kinds.setAttribute("role", "radiogroup");
    kinds.setAttribute("aria-label", "Jenis tanda");
    for (const [k, text, tip] of [["positif", "Positif", "Harus begini"], ["negatif", "Negatif", "Tidak boleh"]] as const) {
      const b = el("button", `${k === "positif" ? "pos" : "neg"}${this.kind === k ? " on" : ""}`);
      b.type = "button";
      b.title = tip;
      b.append(icon(KIND_ICON[k]), el("span", "", text));
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(this.kind === k));
      b.addEventListener("click", () => {
        this.kind = k;
        kinds.querySelectorAll("button").forEach((n) => {
          const on = n === b;
          n.classList.toggle("on", on);
          n.setAttribute("aria-checked", String(on));
        });
        note.placeholder = hint();
        note.focus();
      });
      kinds.append(b);
    }
    const acts = el("div", "qa-pop-a");
    const cancel = el("button", "qa-pop-x", "Batal");
    cancel.type = "button";
    cancel.addEventListener("click", () => this.hook.cancelPick());
    const add = el("button", "qa-pop-add");
    add.type = "submit";
    add.append(icon(MARK), el("span", "", "Tambah"), el("kbd", "no-i18n", "Ctrl ↵"));
    acts.append(cancel, add);
    pop.append(top, note, kinds, acts);
    const submit = () => {
      if (!note.value.trim()) {
        note.focus();
        return;
      }
      this.hook.addMark(note.value, this.kind);
    };
    pop.addEventListener("submit", (e) => {
      e.preventDefault();
      submit();
    });
    note.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        submit();
      } else if (e.key === "Escape") this.hook.cancelPick();
    });
    return pop;
  }

  private drawBelow(s: QaState): void {
    if (this.below.querySelector(".qa-recbar input:focus") && s.recording) {
      // The name being typed: only the counts follow.
      const count = this.below.querySelector(".qa-rec-count");
      if (count) count.textContent = `${s.recording.steps.length} langkah · ${s.recording.marks.length} tanda`;
      return;
    }
    const p = s.status!.playground;
    if (!p.running) {
      this.below.replaceChildren();
      return;
    }
    const rec = s.recording;
    if (!rec) {
      const bar = el("div", "qa-recbar idle");
      const start = button("● Rekam contoh", () => void this.hook.recordStart(), { primary: true });
      start.disabled = Boolean(s.busy);
      const hint = el("p", "qa-note", "Kamu pegang VM dan langkahmu dicatat. Tandai elemen yang benar (positif) atau yang salah (negatif); agen lalu menjelajah dari contoh itu.");
      bar.append(start, hint);
      this.below.replaceChildren(bar);
      return;
    }
    const bar = el("form", "qa-recbar");
    const dot = el("span", "qa-dot");
    const count = el("small", "qa-rec-count", `${rec.steps.length} langkah · ${rec.marks.length} tanda`);
    const name = el("input", "vin");
    name.value = rec.name;
    name.maxLength = 80;
    name.placeholder = "Nama contoh, mis. \"Cuti tanpa lampiran ditolak\"";
    name.setAttribute("aria-label", "Nama contoh");
    const pickB = button(s.picking ? "Selesai menandai" : "Tandai elemen", () => this.hook.setPicking(!s.picking));
    pickB.classList.toggle("on", s.picking);
    pickB.title = "Klik elemen di layar VM, lalu tulis yang benar atau salah tentangnya";
    const discard = button("Buang", () => void this.hook.recordDiscard());
    const save = button(s.busy === "save" ? "Menyimpan…" : "Simpan contoh", () => undefined, { primary: true });
    save.type = "submit";
    const canSave = () => name.value.trim().length > 0 && (rec.steps.length > 0 || rec.marks.length > 0) && !s.busy;
    save.disabled = !canSave();
    name.addEventListener("input", () => {
      this.hook.setRecordName(name.value);
      save.disabled = !canSave();
    });
    bar.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!canSave()) return;
      name.blur();
      void this.hook.recordSave();
    });
    bar.append(dot, count, name, pickB, discard, save);
    this.below.replaceChildren(bar);
  }

  private sideCards(s: QaState): HTMLElement[] {
    // The app's address being typed: that card stays as it is.
    const typing = this.side.querySelector<HTMLElement>(".qa-vmcard input:focus")?.closest<HTMLElement>(".qa-vmcard");
    const out = [typing ?? this.vmCard(s)];
    if (s.recording) out.push(this.stepsCard(s.recording.steps, s.recording.marks));
    out.push(this.examplesCard(s));
    const found = this.foundCard(s.status!.log.reports, s.status!.examples);
    if (found) out.push(found);
    return out;
  }

  private vmCard(s: QaState): HTMLElement {
    const status = s.status!;
    const q = status.qa;
    const running = status.playground.running;
    const card = tile("VM playground", []);
    card.classList.add("qa-vmcard");
    if (running && !s.sizeOpen) {
      const line = el("div", "qa-sizes");
      line.append(el("span", "no-i18n", `${q.ram_gb} GB RAM · ${q.cpus} CPU · ${q.disk_gb} GB · ${q.screen.replace("x", "×")}`));
      const change = el("button", "qa-link", "Ubah");
      change.type = "button";
      change.addEventListener("click", () => this.hook.setSizeOpen(true));
      line.append(change);
      const app = el("div", "qa-kv");
      app.append(el("span", "", "App"), el("b", "no-i18n", q.app_url));
      card.append(line, app);
    } else {
      const opt = <T extends number | string>(label: string, values: T[], on: T, text: (v: T) => string, save: (v: T) => void) => {
        const row = el("div", "qa-opt");
        const list = values.includes(on) ? values : [...values, on];
        row.append(el("span", "", label), segment(list.map((v) => [v, text(v)] as const), on, label, (v) => save(v)));
        return row;
      };
      const busy = s.busy === "size";
      card.append(
        opt("RAM", [2, 4, 8, 16], q.ram_gb, (v) => `${v} GB`, (v) => void this.hook.saveSize({ ram_gb: v })),
        opt("CPU", [1, 2, 4], q.cpus, (v) => String(v), (v) => void this.hook.saveSize({ cpus: v })),
        opt("Disk", [10, 20, 40], q.disk_gb, (v) => `${v} GB`, (v) => void this.hook.saveSize({ disk_gb: v })),
        opt("Layar", ["1280x800", "1440x900", "390x844"], q.screen, (v) => v.replace("x", "×"), (v) => void this.hook.saveSize({ screen: v })),
      );
      const url = el("label", "qa-url");
      const input = el("input", "vin");
      input.value = q.app_url;
      input.spellcheck = false;
      input.setAttribute("aria-label", "Alamat app di VM");
      input.addEventListener("change", () => {
        const v = input.value.trim();
        if (v && v !== q.app_url) void this.hook.saveSize({ app_url: v });
      });
      url.append(el("span", "", "App"), input);
      card.append(url);
      const hint = el("p", "qa-note", running ? "Berlaku setelah Reset VM." : "Berlaku saat VM dinyalakan. localhost di PC kamu = host.docker.internal di VM.");
      if (busy) hint.textContent = "Menyimpan…";
      card.append(hint);
      if (running) {
        const done = el("button", "qa-link", "Selesai");
        done.type = "button";
        done.addEventListener("click", () => this.hook.setSizeOpen(false));
        card.append(done);
      }
    }
    const iso = el("p", "qa-note qa-iso-note", "Terpisah dari PC kamu: container Docker sendiri, user tanpa root, tanpa folder atau kunci PC.");
    card.append(iso);
    return card;
  }

  private stepsCard(steps: QaStep[], marks: QaMark[]): HTMLElement {
    const list = el("ol", "qa-steps");
    const markRow = (m: QaMark, i: number) => {
      const li = el("li", `mark ${m.kind === "positif" ? "pos" : "neg"}`);
      const text = el("div");
      const what = el("span", "no-i18n", elementText(m.el));
      text.append(el("b", "", m.kind === "positif" ? "✓ Harus: " : "✕ Tidak boleh: "), what);
      const note = el("span", "qa-step-note no-i18n", m.note);
      text.append(note);
      const x = el("button", "qa-x", "×");
      x.type = "button";
      x.title = "Hapus tanda";
      x.addEventListener("click", () => this.hook.removeMark(i));
      li.append(text, x);
      return li;
    };
    steps.forEach((st, n) => {
      list.append(el("li", "", stepText(st)));
      marks.forEach((m, i) => { if (m.step === n + 1) list.append(markRow(m, i)); });
    });
    marks.forEach((m, i) => { if (m.step === 0 || m.step > steps.length) list.append(markRow(m, i)); });
    const card = tile("Langkah direkam", []);
    if (!steps.length && !marks.length) card.append(el("p", "qa-note", "Mulai klik dan ketik di VM; langkahnya muncul di sini."));
    else card.append(list);
    return card;
  }

  private examplesCard(s: QaState): HTMLElement {
    const examples = s.status!.examples;
    const card = tile("Contoh", []);
    if (!examples.length) {
      const how = el("ol", "qa-how");
      for (const t of ["Rekam contoh: kamu pegang VM, langkahmu dicatat.", "Tandai elemen: yang harus begini (positif) atau tidak boleh (negatif).", "Simpan, centang contohnya, lalu suruh agen menjelajah."]) how.append(el("li", "", t));
      card.append(how);
      return card;
    }
    const list = el("div", "qa-exs");
    for (const ex of examples) list.append(this.exampleRow(s, ex));
    card.append(list);
    const set = el("div", "qa-ex-set");
    const tries = el("div", "qa-opt");
    tries.append(el("span", "", "Percobaan"), segment([[3, "3"], [5, "5"], [10, "10"]] as const, s.tries as 3 | 5 | 10, "Percobaan per contoh", (v) => this.hook.setTries(v)));
    const n = s.chosen.length;
    const go = button(s.busy === "explore" ? "Memulai…" : n ? `Jelajah dari ${n} contoh` : "Centang contoh dulu", () => void this.hook.explore(), { primary: true });
    go.disabled = !n || !s.status!.playground.running || Boolean(s.busy);
    if (!s.status!.playground.running) go.title = "Nyalakan VM playground dulu";
    const note = el("p", "qa-note", "Agen mencoba variasi tiap contoh (nilai batas, urutan lain, isian kosong) dan melaporkan tiap percobaan.");
    set.append(tries, go, note);
    card.append(set);
    return card;
  }

  private exampleRow(s: QaState, ex: QaExample): HTMLElement {
    const row = el("label", "qa-ex");
    const box = el("input");
    box.type = "checkbox";
    box.checked = s.chosen.includes(ex.id);
    box.addEventListener("change", () => this.hook.toggleExample(ex.id));
    const kind = el("span", `qa-kind ${ex.kind === "positif" ? "pos" : "neg"}`, ex.kind === "positif" ? "+" : "−");
    kind.title = ex.kind === "positif" ? "Contoh positif" : "Ada tanda negatif";
    const text = el("span", "qa-ex-text");
    text.append(el("b", "no-i18n", ex.name), el("small", "", `${ex.steps.length} langkah · ${ex.marks.length} tanda`));
    const x = el("button", "qa-x", "×");
    x.type = "button";
    x.title = "Hapus contoh";
    x.addEventListener("click", (e) => {
      e.preventDefault();
      if (window.confirm(`Hapus contoh "${ex.name}"?`)) void this.hook.deleteExample(ex.id);
    });
    row.append(box, kind, text, x);
    return row;
  }

  private foundCard(reports: QaReport[], examples: QaExample[]): HTMLElement | null {
    if (!reports.length) return null;
    const bad = reports.filter((r) => r.hasil === "tidak_sesuai").sort((a, b) => b.at - a.at);
    const ok = reports.length - bad.length;
    const card = tile("Temuan", []);
    card.append(el("p", "qa-note", `${reports.length} percobaan · ${ok} sesuai · ${bad.length} tidak sesuai`));
    const names = new Map(examples.map((e) => [e.id, e.name]));
    for (const r of bad.slice(0, 8)) {
      const f = el("div", "qa-find");
      const from = names.get(r.contoh) ?? r.contoh;
      f.append(el("b", "no-i18n", r.coba));
      if (r.catatan) f.append(el("span", "no-i18n", r.catatan));
      if (from) {
        const src = el("small", "");
        src.append("dari contoh ", el("span", "no-i18n", from));
        f.append(src);
      }
      card.append(f);
    }
    return card;
  }
}
