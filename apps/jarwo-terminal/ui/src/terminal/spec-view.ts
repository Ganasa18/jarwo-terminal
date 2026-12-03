// Spec (after SpecKit's flow, built again here): a project blueprint —
// PRD, requirements, user flows, decisions — written by a coding agent from
// an interview with the owner. The owner describes the app and picks the
// agent; the agent analyses it, asks one multiple-choice question at a time
// (tanya_pengguna, answered here), and writes Markdown to docs/spec/<name>/
// (spec.rs). The flows in USER_FLOW.md open in the existing Diagram view.
import { ago, el } from "./dom";
import { t } from "./i18n";
import { markdown } from "./md-view";
import type { SpecOpened, SpecQuestion } from "./model";
import type { View } from "./rail";
import { prepareFlowDiagrams } from "./spec-flow";
import { platformLabel, platformSelect } from "./spec-platform";
import type { Store } from "./store";
import { currentWorkspace, sendToSession, sessionField, sessionLabel, sessionPicker, sideHead, sideRow, sideSection, viewMain, workspacePicker } from "./view-kit";

const STEPS: [string, string][] = [["analisis", "Analisis"], ["interview", "Interview"], ["stack", "Stack"], ["menulis", "Tulis dokumen"], ["selesai", "Selesai"]];
const STAGE_LABEL: Record<string, string> = { analisis: "analisis", interview: "interview", stack: "stack", menulis: "menulis", selesai: "siap" };

type Mode = "new" | "progress" | "docs";

export function specView(store: Store, toast: (text: string) => void, openDiagram: (name: string) => void, openSession?: (id: string) => void): View {
  const side = el("div");
  const { root, body } = viewMain("Spec", "Blueprint proyek dari interview — docs/spec");
  const bar = el("div", "sp-bar");
  const center = el("div", "sp-center");
  const right = el("aside", "sp-right");
  const page = el("div", "sp-page");
  page.append(center, right);
  body.classList.add("full");
  body.append(bar, page);

  let workspace = currentWorkspace(store);
  let list: { name: string; stage: string; docs: number }[] = [];
  let name = "";
  let spec: SpecOpened | null = null;
  let mode: Mode = "progress";
  let doc = "";
  let docText = "";
  let raw = false;
  let active = false;
  let starting = false;
  let removing = false;
  let updateActivity: (() => void) | null = null;
  /** Questions that came while their blueprint was not open. */
  const waiting = new Map<string, SpecQuestion>();
  let choice = -1;
  let other = "";
  const draft = { title: "", description: "", platform: "" };

  const load = async () => {
    const path = workspace;
    const entries = path ? await store.backend.specList(path).catch(() => []) : [];
    if (path !== workspace) return;
    list = entries;
    if (!list.some((entry) => entry.name === name)) name = list[0]?.name ?? "";
    if (!list.length) mode = "new";
    await openSpec();
  };

  const openSpec = async () => {
    const selected = name;
    const path = workspace;
    const opened = selected ? await store.backend.specOpen(path, selected).catch(() => null) : null;
    if (selected !== name || path !== workspace) return;
    spec = opened;
    if (spec?.question) waiting.set(spec.question.blueprint, spec.question);
    if (spec && mode !== "new" && mode !== "docs") mode = "progress";
    draw();
  };

  const question = () => (spec ? waiting.get(spec.dir.split("/").pop() ?? "") ?? null : null);

  const draw = () => {
    updateActivity = null;
    drawSide();
    drawBar();
    center.replaceChildren();
    right.replaceChildren();
    page.classList.toggle("wide", mode === "docs" || mode === "new" || !spec);
    if (mode === "new" || !spec) return drawNew();
    if (mode === "docs") return drawDoc();
    drawProgress();
    drawPlan();
  };

  const drawSide = () => {
    const ws = workspacePicker(store, (path) => {
      workspace = path;
      name = "";
      void load();
    });
    side.replaceChildren(sideHead("Spec", { label: "+", title: "Blueprint baru", run: () => ((mode = "new"), draw()) }), ws, sideSection("Blueprint"));
    for (const b of list) {
      const row = el("div", "sp-blueprint-row");
      const select = sideRow(b.name, STAGE_LABEL[b.stage] ?? b.stage, b.name === name && mode !== "new", () => ((name = b.name), (mode = "progress"), void openSpec()));
      select.querySelector(".l")?.setAttribute("data-no-i18n", "");
      const remove = button("×", false, () => void removeBlueprint(b.name));
      remove.classList.add("sp-blueprint-remove");
      remove.title = `Hapus blueprint ${b.name}`;
      remove.setAttribute("aria-label", remove.title);
      remove.disabled = removing || starting;
      row.append(select, remove);
      side.append(row);
    }
    if (!list.length) side.append(el("p", "none", "Belum ada blueprint. Tekan + untuk membuat."));
    if (!spec || mode === "new") return;
    if (spec.files.length) {
      side.append(sideSection("Dokumen"));
      for (const f of spec.files) side.append(sideRow(f.file, "", mode === "docs" && doc === f.file, () => void showDoc(f.file)));
    }
    const s = store.session(spec.state.session);
    if (s) {
      side.append(sideSection("Agen"));
      const row = sideRow("", s.alive ? s.state === "busy" ? "bekerja" : "siap" : "selesai");
      row.querySelector(".l")?.replaceWith(sessionLabel(store, s));
      side.append(row);
    }
  };

  const drawBar = () => {
    if (mode === "new" || !spec) return bar.replaceChildren(el("b", "", "Blueprint baru"));
    if (mode === "docs") {
      const tabs = el("div", "sp-tabs");
      for (const [on, label] of [[false, "Pratinjau"], [true, "Markdown"]] as const) {
        const t = el("button", on === raw ? "on" : "", label);
        t.type = "button";
        t.addEventListener("click", () => ((raw = on), draw()));
        tabs.append(t);
      }
      const back = button("Kembali ke ringkasan", false, () => ((mode = "progress"), draw()));
      return bar.replaceChildren(el("b", "", doc), tabs, el("span", "sp-sp"), back);
    }
    const steps = el("div", "sp-steps");
    const at = STEPS.findIndex(([k]) => k === spec!.state.stage);
    STEPS.forEach(([k, label], i) => {
      const q = question();
      const now = k === "interview" && spec!.state.stage === "interview";
      const text = now && (q?.number || spec!.state.answers.length) ? `${label} ${q?.number ?? spec!.state.answers.length}${q?.total ? ` / ${q.total}` : ""}` : label;
      steps.append(el("span", i < at ? "done" : i === at ? "now" : "", text));
    });
    bar.replaceChildren(steps, el("span", "sp-sp"), el("span", "sp-dim no-i18n", spec.state.name));
  };

  const drawNew = () => {
    const box = el("div", "sp-new");
    const title = el("input", "vin sp-name");
    title.value = draft.title;
    title.addEventListener("input", () => { draft.title = title.value; });
    title.placeholder = "Nama, mis. OfficeHub";
    const desc = el("textarea", "vin sp-desc");
    desc.value = draft.description;
    desc.addEventListener("input", () => { draft.description = desc.value; });
    desc.rows = 7;
    desc.placeholder = "Ceritakan aplikasinya: siapa penggunanya, apa yang mereka lakukan, aturan penting. Semakin jelas, semakin sedikit pertanyaan.";
    const agent = sessionPicker(store, workspace);
    const platform = platformSelect(draft.platform);
    const start = button("Mulai interview", true, () => void begin(title.value, desc.value, agent.value, platform.value));
    start.disabled = agent.disabled || starting || !platform.value;
    platform.addEventListener("change", () => { draft.platform = platform.value; start.disabled = agent.disabled || starting || !platform.value; });
    box.append(
      el("h2", "", "Blueprint baru"),
      el("p", "sp-dim", "Agen menganalisis deskripsimu, menanyakan hal yang belum jelas satu per satu di sini, lalu menulis dokumennya ke docs/spec."),
      label("Nama", title), label("Target platform", platform), label("Deskripsi", desc), label("Agen yang menulis", sessionField(store, agent)),
      el("p", "sp-dim sp-small", "Agen memakai alat jarwo-terminal (rencana_spec, tanya_pengguna); pasang lewat menu MCP bila belum."),
    );
    const acts = el("div", "sp-acts");
    if (list.length) acts.append(button("Batal", false, () => ((mode = "progress"), draw())));
    acts.append(start);
    box.append(acts);
    center.append(box);
    window.setTimeout(() => title.focus());
  };

  const begin = async (title: string, desc: string, session: string, platform: string) => {
    if (starting) return;
    const n = title.trim();
    if (!/^[\p{L}\p{N} _-]{1,80}$/u.test(n)) return toast("Nama hanya huruf, angka, spasi, - dan _.");
    if (desc.trim().length < 20) return toast("Deskripsinya terlalu pendek untuk dianalisis.");
    if (!platform) return toast("Pilih target platform terlebih dahulu.");
    starting = true;
    center.querySelectorAll<HTMLButtonElement>("button").forEach((button) => { button.disabled = true; });
    try {
      const opened = await store.backend.specCreate(workspace, n, desc, session, platform);
      name = n;
      mode = "progress";
      await load();
      if (!opened.kickoff) throw new Error("Jarwo Terminal tidak memberi tugas untuk agen.");
      await sendToSession(store, session, opened.kickoff);
      draft.title = ""; draft.description = ""; draft.platform = "";
      toast("Dikirim ke agen. Pertanyaannya muncul di sini.");
    } catch (e) {
      toast(String(e));
    } finally {
      starting = false;
      draw();
    }
  };

  const removeBlueprint = async (target: string) => {
    if (removing || starting || !window.confirm(t(`Hapus blueprint "${target}" dari daftar? Dokumen tetap disimpan di docs/spec/.archive. Interview yang menunggu akan dibatalkan.`))) return;
    const path = workspace;
    removing = true;
    drawSide();
    try {
      const result = await store.backend.specDelete(path, target);
      if (path !== workspace) return;
      waiting.delete(target.trim().toLowerCase().split(/\s+/).join("-"));
      if (name === target) { name = ""; doc = ""; mode = "progress"; }
      await load();
      toast(`Blueprint dihapus dari daftar. Arsip: ${result.archive}`);
    } catch (error) { toast(String(error)); }
    finally { removing = false; drawSide(); }
  };

  const drawProgress = () => {
    const s = spec!.state;
    const pane = el("div", "sp-pane");
    if (s.stage === "selesai") {
      pane.classList.add("mid");
      pane.append(doneCard());
      return center.append(pane);
    }
    if (s.roles.length || s.features.length) {
      const got = el("div", "sp-block");
      const chips = el("div", "sp-chips");
      for (const c of [...s.roles, ...s.features, ...(s.complexity ? [s.complexity] : [])]) chips.append(el("span", "sp-chip", c));
      got.append(el("div", "sp-t", "Dari deskripsimu"), chips);
      pane.append(got);
    }
    const q = question();
    if (q) pane.append(questionCard(q));
    else {
      const wait = el("div", "sp-block");
      const heading = el("div", "sp-t");
      const message = el("p", "sp-wait");
      const activity = el("p", "sp-dim sp-small");
      updateActivity = () => {
        const who = store.session(s.session);
        const running = Boolean(who?.alive);
        wait.classList.toggle("sp-agent-active", running);
        heading.textContent = running ? "Sesi agen aktif" : "Sesi agen tidak berjalan";
        message.textContent = running ? (s.stage === "menulis" ? "Agen sedang menulis dokumen blueprint." : `Menunggu pembaruan ${STAGE_LABEL[s.stage] ?? s.stage} dari agen. Pertanyaan berikutnya akan muncul di sini.`) : "Buka sesi agen untuk memeriksa atau melanjutkan pekerjaan blueprint.";
        const detail = who?.detail && !["ada output", "menunggu input", "no output", "tidak ada output"].includes(who.detail) ? ` · ${who.detail}` : "";
        activity.textContent = who ? `Aktivitas terminal terakhir ${ago(who.last_ms)}${detail}` : "Sesi penulis belum tersedia.";
      };
      updateActivity();
      wait.append(heading, message, activity);
      if (openSession && s.session) wait.append(button("Buka sesi agen", false, () => openSession(s.session)));
      pane.append(wait);
    }
    if (s.answers.length) {
      const done = el("div", "sp-answers");
      done.append(el("div", "sp-t", `Sudah dijawab · ${s.answers.length}`));
      for (const a of s.answers.slice(-4).reverse()) {
        const row = el("div", "sp-answer");
        row.append(el("span", "q no-i18n", a.question), el("span", "a no-i18n", a.answer));
        done.append(row);
      }
      pane.append(done);
    }
    center.append(pane);
  };

  const questionCard = (q: SpecQuestion): HTMLElement => {
    const card = el("div", "sp-block sp-q");
    card.append(el("div", "sp-t", `${q.number ? `Pertanyaan ${q.number}${q.total ? ` dari ${q.total}` : ""}` : "Pertanyaan"}${q.topic ? ` · ${q.topic}` : ""}`), el("div", "sp-qt", q.question));
    const opts = el("div", "sp-opts");
    const all = [...(q.options ?? []), { teks: "Lainnya…", keterangan: "", disarankan: false }];
    if (choice < 0) choice = Math.max(0, (q.options ?? []).findIndex((o) => o.disarankan));
    const own = el("input", "vin sp-own");
    own.placeholder = "Tulis jawabanmu";
    own.value = other;
    own.addEventListener("input", () => (other = own.value));
    all.forEach((o, i) => {
      const b = el("button", `sp-opt${i === choice ? " on" : ""}`);
      b.type = "button";
      b.append(el("span", "rd"), el("span", i < all.length - 1 ? "t no-i18n" : "t", o.teks));
      if (o.keterangan) b.append(el("span", "d no-i18n", o.keterangan));
      if (o.disarankan) b.append(el("span", "tag", "disarankan"));
      b.addEventListener("click", () => {
        choice = i;
        draw();
        if (i === all.length - 1) window.setTimeout(() => center.querySelector<HTMLInputElement>(".sp-own")?.focus());
      });
      opts.append(b);
    });
    card.append(opts);
    if (choice === all.length - 1) card.append(own);
    const who = store.session(q.session);
    const acts = el("div", "sp-acts");
    acts.append(
      el("span", "sp-dim", `Ditanyakan ${store.agent(who?.agent ?? "")?.name ?? "agen"}. Jawaban dicatat sebagai keputusan.`),
      button("Lewati", false, () => void reply(q, "Lewati — pakai pilihan yang disarankan dan catat sebagai asumsi.")),
      button("Lanjut", true, () => {
        const text = choice === all.length - 1 ? other.trim() : all[choice]?.teks ?? "";
        if (!text) return own.focus();
        void reply(q, text);
      }),
    );
    card.append(acts);
    return card;
  };

  const reply = async (q: SpecQuestion, text: string) => {
    try {
      await store.backend.specAnswer(q.id, text);
      waiting.delete(q.blueprint);
      choice = -1;
      other = "";
      await openSpec();
    } catch (e) {
      toast(String(e));
    }
  };

  const doneCard = (): HTMLElement => {
    const s = spec!.state;
    const card = el("div", "sp-block sp-done");
    card.append(el("div", "sp-dt", `Blueprint ${s.name} selesai`), el("p", "sp-dim", `${spec!.files.length} dokumen dan ${s.answers.length} keputusan di ${spec!.dir}/`));
    const flowsBox = el("div", "sp-flows");
    const hasFlow = spec!.files.some((f) => f.file.toUpperCase() === "USER_FLOW.MD");
    flowsBox.append(el("b", "", hasFlow ? "Alur dari USER_FLOW.md" : "Belum ada USER_FLOW.md"), el("p", "sp-dim", hasFlow ? "Tiap blok flowchart dibuka sebagai diagram biasa di menu Diagram." : "Minta agen menulis alurnya dengan blok mermaid flowchart."));
    card.append(flowsBox);
    const acts = el("div", "sp-acts wide");
    const go = button("Buka alur di Diagram", true, () => void toDiagram());
    go.disabled = !hasFlow;
    acts.append(go, button("Buka dokumen", false, () => spec!.files[0] && void showDoc(spec!.files[0].file)));
    card.append(acts);
    return card;
  };

  /** USER_FLOW.md's flowcharts → diagrams in .jarwo/diagrams, the first one opened. */
  const toDiagram = async () => {
    try {
      const file = spec!.files.find((f) => f.file.toUpperCase() === "USER_FLOW.MD")!.file;
      const names = await prepareFlowDiagrams(store.backend, workspace, name, await store.backend.specDoc(workspace, name, file));
      if (!names.length) return toast("USER_FLOW.md belum berisi blok mermaid flowchart.");
      openDiagram(names[0]);
    } catch (e) {
      toast(String(e));
    }
  };

  const drawPlan = () => {
    const s = spec!.state;
    const written = new Set(spec!.files.map((f) => f.file));
    if (s.platform) right.append(el("div", "sp-t", `Target · ${platformLabel(s.platform)}`));
    right.append(el("h3", "", s.docs.length ? `${s.docs.length} dokumen ${s.stage === "selesai" ? "" : "akan "}ditulis` : "Rencana dokumen"));
    right.append(el("p", "sp-dim", s.docs.length ? "Bertambah atau berkurang mengikuti jawaban." : "Muncul setelah agen selesai menganalisis."));
    for (const d of s.docs) {
      const done = written.has(d.file);
      const row = sideRow(d.file, done ? "ditulis" : d.note, false, done ? () => void showDoc(d.file) : undefined);
      if (done) row.classList.add("sp-ok");
      else if (d.note) row.classList.add("sp-new-doc");
      right.append(row);
    }
    if (s.stack.length) {
      right.append(el("div", "sp-t sp-gap", "Stack"));
      const chips = el("div", "sp-chips");
      for (const c of s.stack) chips.append(el("span", "sp-chip", c));
      right.append(chips);
    }
  };

  const showDoc = async (file: string) => {
    try {
      docText = await store.backend.specDoc(workspace, name, file);
      doc = file;
      mode = "docs";
      draw();
    } catch (e) {
      toast(String(e));
    }
  };

  const drawDoc = () => {
    const wrap = el("div", "sp-doc");
    if (raw) wrap.append(el("pre", "sp-raw", docText));
    else wrap.append(markdown(docText));
    center.append(wrap);
  };

  store.backend.onSpec(
    (e) => {
      if (!active || e.root.toLowerCase() !== workspace.toLowerCase()) return;
      // The list too: a blueprint's stage shows there.
      void load().then(() => e.name === name && mode === "docs" && doc && void showDoc(doc));
    },
    (q) => {
      waiting.set(q.blueprint, q);
      if (active && q.name === name) {
        choice = -1;
        other = "";
        draw();
      } else toast(`${q.name}: agen bertanya — buka Spec untuk menjawab.`);
    },
    (id) => {
      for (const [k, q] of waiting) if (q.id === id) waiting.delete(k);
      if (active) draw();
    },
  );
  store.subscribe(() => { if (active) updateActivity?.(); });

  return {
    side,
    main: root,
    enter() {
      active = true;
      workspace = currentWorkspace(store);
      void load();
    },
    leave() {
      active = false;
    },
  };
}

function button(text: string, primary: boolean, run: () => void): HTMLButtonElement {
  const b = el("button", primary ? "btn pri" : "btn", text);
  b.type = "button";
  b.addEventListener("click", run);
  return b;
}

function label(text: string, field: HTMLElement): HTMLElement {
  const l = el("label", "sp-field");
  l.append(el("span", "", text), field);
  return l;
}
