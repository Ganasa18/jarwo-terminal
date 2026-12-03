import { badge, el } from "./dom";
import { markdown } from "./md-view";
import type { FlowOpened, McpStatus, ReviewStage, ReviewVerdict, ReviewVote } from "./model";
import type { View } from "./rail";
import { prepareFlowDiagrams } from "./spec-flow";
import { pipelineWork, workLabels } from "./pipeline-work";
import type { Store } from "./store";
import { currentWorkspace, pill, sessionField, sessionPicker, sessionText, sideHead, sideRow, sideSection, tile, viewMain, workspacePicker } from "./view-kit";
import type { DesignInfo } from "./api";
import type { DrawDoc } from "./draw-model";
import { pageOf } from "./draw-model";
import { previewDesign } from "./draw-share";
import { uiBanner, uiBrief, uiCoverage, uiGallery, uiNext, uiSaved, type GalleryFilter, type UiCtx } from "./pipeline-ui";

const stages = {
  prd: { label: "Review PRD", document: "PRD.md", approve: "Setujui PRD" },
  alur: { label: "Review alur", document: "USER_FLOW.md", approve: "Setujui alur" },
  ui: { label: "Review UI", document: "", approve: "Setujui UI" },
} as const;
const labels = { prd: stages.prd.label, alur: stages.alur.label, ui: stages.ui.label, ...workLabels };
type Page = keyof typeof labels;
const statusText: Record<string, string> = {
  berjalan: "Menunggu suara", disetujui: "Disetujui", revisi: "Perlu revisi", ditolak: "Ditolak", seri: "Seri", setuju: "Setuju", tolak: "Tolak", dilewati: "Dilewati",
};

export function pipelineView(store: Store, openSpec: () => void, openMcp: () => void, openSession: (id: string) => void, openDiagram: (name: string) => void, openDesign: (name: string) => void): View {
  const side = el("div");
  const { root, body } = viewMain("Pipeline");
  root.classList.add("pipeline-root");
  body.classList.add("flow-page");
  let workspace = "";
  let name = "";
  let stage: ReviewStage = "prd";
  let page: Page = "prd";
  let blueprints: Awaited<ReturnType<typeof store.backend.specList>> = [];
  let flow: FlowOpened | null = null;
  let mcp: McpStatus | null = null;
  let active = false;
  let busy = false;
  let loading = true;
  let request = 0;
  let error = "";
  let notes = "";
  let revisionSession = "";
  let showAi = false;
  let agents: string[] = [];
  let preview: string | null = null;
  let mcpChecked = false;
  let info = "";
  let designs: DesignInfo[] = [];
  let designDoc: { name: string; doc: DrawDoc } | null = null;
  let galleryFilter: GalleryFilter = "all";
  let brief = { blueprint: "", design: "", platform: "", session: "" };
  const work = pipelineWork(store, button, field, openSession, openMcp, go);

  function button(text: string, run: () => void, primary = false): HTMLButtonElement {
    const b = el("button", `btn${primary ? " pri" : ""}`, text);
    b.type = "button";
    b.disabled = busy;
    b.addEventListener("click", run);
    return b;
  }

  async function run(action: () => Promise<FlowOpened>): Promise<boolean> {
    if (busy) return false;
    busy = true;
    error = "";
    draw();
    try {
      flow = await action();
      notes = "";
      revisionSession = "";
      return true;
    } catch (e) {
      error = String(e);
      return false;
    } finally {
      busy = false;
      draw();
      if (active && name) void select(name, false);
    }
  }

  async function select(next: string, reset: boolean): Promise<void> {
    const seq = ++request;
    name = next;
    if (reset) {
      flow = null;
      stage = "prd";
      page = "prd";
      work.reset();
      notes = "";
      preview = null;
      showAi = false;
      agents = [];
      error = "";
      loading = Boolean(next);
      draw();
    }
    try {
      const opened = next ? await store.backend.flowOpen(workspace, next) : null;
      if (seq === request) flow = opened;
      if (seq === request && opened && page === "ui") await loadUi(opened, seq);
    } catch (e) {
      if (seq === request) error = String(e);
    } finally {
      if (seq === request) {
        loading = false;
        draw();
      }
    }
  }

  /** Review UI's extras: the saved designs, and the linked one's screens. */
  async function loadUi(opened: FlowOpened, seq = request): Promise<void> {
    const path = workspace;
    const [list, doc] = await Promise.all([
      store.backend.designOverview(path).catch(() => designs),
      opened.design_ready ? store.backend.designDocLoad(path, opened.design).catch(() => null) : Promise.resolve(null),
    ]);
    if (seq !== request || path !== workspace) return;
    designs = list;
    designDoc = doc ? { name: opened.design, doc } : null;
  }

  function go(key: Page): void {
    page = key;
    if (key === "prd" || key === "alur" || key === "ui") stage = key;
    notes = "";
    revisionSession = "";
    preview = null;
    agents = [];
    showAi = false;
    error = "";
    info = "";
    draw();
    if (!(key in stages) && !mcpChecked) loadMcp();
    if (key === "ui" && flow) void loadUi(flow).then(() => { if (active) draw(); });
  }

  function loadMcp(): void {
    mcpChecked = true;
    void store.backend.mcpStatus().then((status) => { mcp = status; draw(); }, (e) => { error = String(e); mcpChecked = false; draw(); });
  }

  async function list(path: string): Promise<void> {
    const seq = ++request;
    workspace = path;
    loading = true;
    flow = null;
    error = "";
    blueprints = [];
    designs = [];
    designDoc = null;
    draw();
    try {
      const entries = path ? await store.backend.specList(path) : [];
      if (seq !== request) return;
      blueprints = entries;
      await select(entries.find((entry) => entry.name === name)?.name ?? entries[0]?.name ?? "", true);
    } catch (e) {
      if (seq !== request) return;
      error = String(e);
      loading = false;
      draw();
    }
  }

  function voteRow(vote: ReviewVote, reviewer: string): HTMLElement {
    const item = el("div", "flow-vote");
    const heading = el("div", "flow-line");
    if (vote.agent) heading.append(badge(store.agent(vote.agent)));
    heading.append(el("b", "flow-reviewer-name", reviewer), pill(statusText[vote.verdict], vote.verdict === "setuju" ? "ok" : "warn"));
    item.append(heading);
    if (vote.notes) item.append(el("p", "sp-dim no-i18n", vote.notes));
    if (vote.findings.length) {
      const findings = el("ul");
      findings.append(...vote.findings.map((finding) => el("li", "no-i18n", finding)));
      item.append(findings);
    }
    return item;
  }

  function draw(): void {
    root.dataset.page = page;
    body.dataset.page = page;
    const picker = workspacePicker(store, (path) => void list(path));
    picker.disabled = busy;
    side.replaceChildren(sideHead("Pipeline"), picker, sideSection("Blueprint"));
    for (const blueprint of blueprints) {
      const row = sideRow(blueprint.name, "", blueprint.name === name, busy ? undefined : () => void select(blueprint.name, true));
      row.querySelector(".l")?.setAttribute("data-no-i18n", "");
      side.append(row);
    }
    const reviewers = flow?.pipeline[stage].reviewers ?? [];
    if (reviewers.length) {
      side.append(sideSection("Reviewer aktif"));
      for (const [index, id] of reviewers.entries()) {
        const vote = flow?.pipeline[stage].votes.find((vote) => vote.reviewer === id);
        const session = store.session(id);
        const row = sideRow(`${stages[stage].label} #${index + 1}`, vote ? "✓" : "baca", false, session ? () => openSession(id) : undefined);
        row.prepend(badge(store.agent(vote?.agent || session?.agent || ""), true));
        side.append(row);
      }
    }
    body.replaceChildren();
    if (error) {
      const notice = el("p", "flow-error", error);
      notice.setAttribute("role", "alert");
      body.append(notice);
    }
    if (loading) return void body.append(el("p", "sp-dim", "Memuat review…"));
    if (!flow) {
      if (!error) body.append(tile("Belum ada blueprint", [button("Buka Spec", openSpec, true)]));
      return;
    }

    const pageHead = root.querySelector<HTMLElement>(".vmh")!;
    pageHead.replaceChildren(el("b", "no-i18n", flow.pipeline.name), el("small", "", page === "tasks" ? `${flow.pipeline.cards.length} issue · eksekusi berdasarkan dependensi` : `docs/spec/${flow.pipeline.name} · putaran ${flow.pipeline[stage].round || 1}`));
    pageHead.append(button(page === "tasks" ? "Buka Spec" : "Buka blueprint", openSpec));
    const prd = flow.pipeline[stage];
    const current = stages[stage];
    const tabs = el("nav", "flow-actions flow-stages");
    tabs.setAttribute("aria-label", "Tahapan pipeline");
    for (const [index, key] of (Object.keys(labels) as Page[]).entries()) {
      const tab = button(labels[key], () => go(key));
      const approved = key in stages && ["disetujui", "dilewati"].includes(flow.pipeline[key as ReviewStage].status);
      tab.prepend(el("span", `flow-step-number${approved ? " complete" : ""}`, approved ? "✓" : String(index + 1)));
      tab.setAttribute("aria-current", page === key ? "step" : "false");
      tabs.append(tab);
    }
    body.append(tabs);
    const heading = el("div", "flow-line flow-heading");
    const identity = el("div");
    identity.append(el("h2", "", labels[page]), el("p", "sp-dim", page === "agents" ? "Siapa yang mereview, memecah issue, dan mengerjakan" : ""));
    if (page === "issues" || page === "tasks" || page === "agents") {
      heading.append(identity);
      body.append(heading, work.draw(page, flow, mcp, workspace, run, draw));
      return;
    }
    const noScreens = stage === "ui" && !flow.design_ready && !prd.status;
    heading.append(identity, pill(noScreens ? "Belum ada layar" : statusText[prd.status] ?? "Belum direview", prd.status === "disetujui" ? "ok" : prd.status ? "warn" : "off"));
    if (stage === "ui") {
      heading.classList.add("pu-heading");
      if (prd.status !== "dilewati" && !flow.gates.ui) {
        const skip = button("Lewati review UI", () => void run(() => store.backend.flowReviewSkip(workspace, name)).then((ok) => { if (ok) go("issues"); }));
        skip.classList.add("ghost");
        heading.append(skip);
      }
    }
    body.append(heading);
    if (info) body.append(el("p", "sp-dim pu-info", info));
    const gate = flow.gates[stage];
    if (gate) {
      body.append(tile("Review belum bisa dimulai", [el("p", "sp-dim", gate), button("Buka Spec", openSpec, true)]));
      return;
    }

    const grid = el("div", "flow-columns");
    const main = el("div", "flow-stack");
    const controls = el("aside", "flow-stack");
    const latest = new Map(prd.votes.map((vote) => [vote.reviewer, vote]));
    const received = prd.reviewers.filter((id) => latest.has(id)).length;
    if (prd.mode === "ai") {
      const summary = prd.status === "seri" ? "Voting seri. Pemilik perlu memberi keputusan." : `${received} dari ${prd.reviewers.length} suara masuk`;
      const feed = el("div", "flow-stack");
      for (const [i, id] of prd.reviewers.entries()) {
        const vote = latest.get(id);
        const session = store.session(id);
        const profile = store.agent(vote?.agent || session?.agent || "");
        const reviewer = profile ? `${profile.name} · Reviewer ${i + 1}` : `Reviewer ${i + 1}`;
        feed.append(vote ? voteRow(vote, reviewer) : sideRow(reviewer, session && !session.alive ? "Sesi berakhir tanpa suara" : "Menunggu suara", false, session ? () => openSession(id) : undefined));
      }
      const banner = el("div", `flow-review-banner ${prd.status === "disetujui" ? "approved" : ""}`);
      banner.append(el("b", "", summary), el("p", "sp-dim", "Setiap reviewer bekerja di sesi terpisah. Mayoritas menentukan, pemilik memutuskan saat seri."), pill("Voting AI", "info"));
      main.append(banner);
      const votes = tile("Suara reviewer", [feed]);
      votes.classList.add("flow-review-feed");
      main.append(votes);
    }
    const owner = latest.get("pemilik");
    if (owner) {
      const decision = tile("Keputusan terakhir", [voteRow(owner, "Pemilik")]);
      decision.classList.add("flow-review-banner", "approved");
      main.append(decision);
    }
    if (prd.history.length) {
      const log = el("details", "tile");
      log.append(el("summary", "", "Riwayat review"));
      for (const round of [...prd.history].reverse()) {
        log.append(el("p", "sp-dim", `Putaran ${round.round} · ${statusText[round.status] ?? round.status}`));
        const votes = new Map(round.votes.map((vote) => [vote.reviewer, vote]));
        for (const vote of votes.values()) log.append(voteRow(vote, vote.reviewer === "pemilik" ? "Pemilik" : store.agent(vote.agent)?.name ?? "Reviewer AI"));
      }
      main.append(log);
    }
    const canReview = stage !== "ui" || flow.design_ready;
    const draft = el("textarea", "vin sp-desc");
    draft.rows = 3;
    draft.disabled = busy;
    draft.value = notes;
    draft.placeholder = "Jelaskan perubahan yang diminta…";
    draft.addEventListener("input", () => { notes = draft.value; });
    const revisionTarget = sessionPicker(store, workspace);
    if ([...revisionTarget.options].some((option) => option.value === revisionSession && !option.disabled)) revisionTarget.value = revisionSession;
    revisionSession = revisionTarget.value;
    revisionTarget.disabled ||= busy;
    const actions = el("div", "flow-actions");
    for (const [verdict, label] of [["setuju", current.approve], ["revisi", "Minta revisi"], ["tolak", "Tolak"]] as const) {
      const action = button(label, () => void decide(verdict, revisionTarget.value), verdict === "setuju");
      action.disabled ||= verdict === "revisi" && revisionTarget.disabled;
      actions.append(action);
    }
    const sendNote = el("p", "sp-dim");
    const describeTarget = () => {
      const target = store.session(revisionTarget.value);
      sendNote.textContent = target ? `Minta revisi langsung mengirim catatan ke sesi ${sessionText(store, target)}.` : "Minta revisi langsung mengirim catatan ke agen yang dipilih.";
    };
    describeTarget();
    revisionTarget.addEventListener("change", () => { revisionSession = revisionTarget.value; describeTarget(); });
    const decision = canReview ? tile("Keputusanmu", [field("Catatan review (wajib untuk revisi)", draft), field("Agen penerima revisi", sessionField(store, revisionTarget)), actions, sendNote]) : null;
    let revision: HTMLElement | null = null;
    if (canReview && ["revisi", "ditolak"].includes(prd.status)) {
      if (prd.revision_sent_to) {
        const sent = store.session(prd.revision_sent_to);
        revision = tile("Revisi terkirim", [el("p", "sp-dim", `Instruksi revisi sudah dikirim ke sesi ${sent ? sessionText(store, sent) : prd.revision_sent_to}.`), ...(sent ? [button("Buka sesi penerima", () => openSession(sent.id))] : [])], pill("Terkirim", "ok"));
      } else {
        const send = button("Kirim temuan ke agen", () => void run(() => store.backend.flowRevise(workspace, name, stage, revisionTarget.value, notes)));
        send.disabled ||= revisionTarget.disabled;
        revision = tile("Revisi belum terkirim", [el("p", "sp-dim", "Keputusan sudah tersimpan. Kirim temuan ke agen yang dipilih di atas."), send]);
      }
    }

    if (stage === "ui") {
      const ctx = uiContext(flow);
      if (!flow.design_ready) {
        main.prepend(uiBrief(ctx));
        controls.append(uiNext(ctx), uiSaved(ctx));
      } else {
        main.prepend(uiBanner(ctx), uiGallery(ctx));
        if (decision) controls.append(decision);
        if (revision) controls.append(revision);
        if (flow.flows?.length) controls.append(uiCoverage(ctx));
        if (prd.status !== "berjalan") controls.append(drawAi());
      }
      grid.classList.add("pu-columns");
      grid.append(main, controls);
      body.append(grid);
      return;
    }

    const material: HTMLElement[] = [button(`${preview === null ? "Baca" : "Tutup"} ${current.document}`, () => void togglePreview(current.document)), ...(preview === null ? [] : [markdown(preview)])];
    if (stage === "alur") {
      material.push(button("Buka alur di Diagram", () => void prepareDiagrams()));
      for (const diagram of flow.diagrams) material.push(button(diagram, () => openDiagram(diagram)));
    }
    const materials = tile("Bahan review", material);
    materials.classList.add("flow-review-material");
    if (decision) controls.append(decision);
    if (!prd.votes.length && prd.mode !== "ai") {
      const empty = el("div", "flow-review-intro");
      empty.append(el("span", "flow-intro-number", String(Object.keys(stages).indexOf(stage) + 1)), el("h3", "", current.label), el("p", "sp-dim", "Periksa bahan blueprint, beri keputusan sendiri atau minta pendapat dua reviewer independen."));
      main.append(empty);
    }
    if (preview !== null || stage === "alur") main.append(materials);
    else controls.append(materials);
    if (prd.status !== "berjalan") controls.append(drawAi());
    if (revision) controls.append(revision);
    grid.append(main, controls);
    body.append(grid);
  }

  function uiContext(opened: FlowOpened): UiCtx {
    if (brief.blueprint !== name) brief = { blueprint: name, design: opened.design, platform: opened.platform ?? opened.pipeline.ui.platform ?? "", session: "" };
    return {
      store, workspace, blueprint: name, flow: opened, designs, busy, brief,
      doc: designDoc && designDoc.name === opened.design ? designDoc.doc : null,
      filter: galleryFilter,
      setFilter: (f) => { galleryFilter = f; draw(); },
      button, field,
      makeDesign: (design, session, platform) => {
        if (!platform) { error = "Pilih target platform desain terlebih dahulu."; draw(); return; }
        void run(() => store.backend.flowDesignUi(workspace, name, session, design, platform)).then((ok) => { if (ok) openDesign(design); });
      },
      useDesign: (design) => void run(() => store.backend.flowLinkDesign(workspace, name, design)),
      openDesign,
      preview: (doc) => {
        const first = doc.screens[0];
        previewDesign(store, workspace, opened.design, doc, first ? pageOf(doc, first) : "", undefined, (text) => { info = text; draw(); });
      },
      refresh: () => void select(name, false),
    };
  }

  function drawAi(): HTMLElement {
    if (!showAi) return tile("Review independen", [button("Siapkan voting AI", () => {
      showAi = true;
      draw();
      loadMcp();
    })]);
    const options = mcp?.relay ? mcp.targets.filter((agent) => agent.found && agent.installed) : [];
    if (!options.length) return tile("Voting AI", [el("p", "sp-dim", mcp ? "Pasang MCP jarwo-terminal pada minimal satu CLI reviewer." : "Memeriksa MCP…"), button("Buka MCP", openMcp)]);
    const fields = [0, 1].map((i) => {
      const select = el("select", "vsel");
      for (const agent of options) {
        const option = el("option", "", agent.name);
        option.value = agent.agent;
        select.append(option);
      }
      const preferred = agents[i] || flow?.pipeline.settings.reviewers[stage]?.[i];
      agents[i] = preferred && options.some((agent) => agent.agent === preferred) ? preferred : options[i % options.length].agent;
      select.value = agents[i];
      select.disabled = busy;
      select.addEventListener("change", () => { agents[i] = select.value; });
      return field(`Reviewer ${i + 1}`, select);
    });
    return tile("Voting AI", [...fields, button("Mulai voting AI", () => void run(() => store.backend.flowReviewStart(workspace, name, stage, [...agents])), true)]);
  }

  function field(label: string, input: HTMLElement): HTMLElement {
    const wrapper = el("label", "sp-field", label);
    wrapper.append(input);
    return wrapper;
  }

  async function togglePreview(file: string): Promise<void> {
    const current = name;
    const path = workspace;
    const currentStage = stage;
    try {
      const text = preview === null ? await store.backend.specDoc(path, current, file) : null;
      if (name !== current || workspace !== path || stage !== currentStage) return;
      preview = text;
      draw();
    } catch (e) {
      if (name !== current || workspace !== path || stage !== currentStage) return;
      error = String(e);
      draw();
    }
  }

  async function prepareDiagrams(): Promise<void> {
    const current = name;
    const path = workspace;
    try {
      const diagrams = await prepareFlowDiagrams(store.backend, path, current, await store.backend.specDoc(path, current, stages.alur.document));
      if (!diagrams.length) throw new Error("USER_FLOW.md belum berisi blok Mermaid flowchart.");
      if (active && current === name && path === workspace && stage === "alur") openDiagram(diagrams[0]);
    } catch (e) {
      error = String(e);
      draw();
    }
  }

  async function decide(verdict: ReviewVerdict, session = ""): Promise<boolean> {
    const reviewed = stage;
    const feedback = notes.trim();
    if (verdict === "revisi" && !feedback) { error = "Tuliskan catatan perubahan yang diminta sebelum meminta revisi."; draw(); return false; }
    const ok = await run(async () => {
      const result = await store.backend.flowReviewDecide(workspace, name, reviewed, verdict, feedback);
      return verdict === "revisi" ? store.backend.flowRevise(workspace, name, reviewed, session, feedback) : result;
    });
    if (ok && verdict === "setuju") go(({ prd: "alur", alur: "ui", ui: "issues" } as const)[reviewed]);
    return ok;
  }

  const normalized = (path: string) => path.replace(/^\\\\\?\\/, "").replaceAll("\\", "/").toLowerCase();
  store.backend.onFlow((event) => {
    if (active && !busy && name === event.name && normalized(workspace) === normalized(event.root)) void select(name, false);
  });
  store.subscribe(() => {
    const generator = flow?.pipeline.issue_session;
    if (active && !busy && flow?.issue_running && generator && store.session(generator)?.alive === false) void select(name, false);
  });

  return {
    side, main: root,
    enter() {
      active = true;
      if (!(page in stages)) loadMcp();
      const path = currentWorkspace(store);
      if (path === workspace && name && flow) void select(name, false);
      else void list(path);
    },
    leave() { active = false; },
  };
}
