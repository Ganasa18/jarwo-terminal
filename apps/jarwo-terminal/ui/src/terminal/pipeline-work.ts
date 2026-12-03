import { badge, el } from "./dom";
import type { Backend } from "./api";
import type { CardPriority, CardStatus, FlowCard, FlowOpened, FlowSettings, McpStatus, ReviewStage } from "./model";
import type { Store } from "./store";
import { pill, sessionText, tile } from "./view-kit";

export type WorkPage = "issues" | "tasks" | "agents";
const lanes: [CardStatus, string][] = [["backlog", "Backlog"], ["dikerjakan", "Dikerjakan"], ["review", "Review"], ["selesai", "Selesai"], ["terblokir", "Terblokir"]];
const priorities: CardPriority[] = ["P0", "P1", "P2", "P3"];
export const workLabels: Record<WorkPage, string> = { issues: "Issue Generator", tasks: "Kanban", agents: "Pengaturan Agen" };

type Button = (text: string, run: () => void, primary?: boolean) => HTMLButtonElement;
export function pipelineWork(store: Store, button: Button, field: (label: string, input: HTMLElement) => HTMLElement, openSession: (id: string) => void, openMcp: () => void, openPage: (page: WorkPage) => void) {
  let selected = "";
  let adding = false;
  let query = "";
  let priority = "";
  let assignee = "";
  let generator = "";
  let worker = "";
  let parallel = 0;
  let saved = false;
  const emptyDraft = () => ({ title: "", body: "", criteria: "", dependencies: "", level: "P2" });
  let draft = emptyDraft();
  const reset = () => { selected = ""; adding = false; query = ""; priority = ""; assignee = ""; generator = ""; worker = ""; parallel = 0; saved = false; draft = emptyDraft(); };

  function dropdown(options: [string, string][], value: string): HTMLSelectElement {
    const select = el("select", "vsel");
    for (const [key, text] of options) {
      const entry = el("option", "", text);
      entry.value = key;
      select.append(entry);
    }
    if (options.some(([key]) => key === value)) select.value = value;
    return select;
  }

  function draw(page: WorkPage, flow: FlowOpened, mcp: McpStatus | null, root: string, run: (action: () => Promise<FlowOpened>) => Promise<boolean>, redraw: () => void): HTMLElement {
    const name = flow.pipeline.name;
    const { cards, issue_session: issueSession, settings, orch } = flow.pipeline;
    const backend: Backend = store.backend;
    const eligible = (mcp?.relay ? mcp.targets.filter((agent) => agent.found && agent.installed).map((agent) => [agent.agent, agent.name] as [string, string]) : []);
    const missingMcp = () => tile("Agen MCP belum tersedia", [el("p", "sp-dim", "Pasang MCP jarwo-terminal pada CLI yang akan dipakai."), button("Buka MCP", openMcp)]);
    const agentField = (label: string, select: HTMLSelectElement) => {
      const wrapper = field(label, select);
      wrapper.classList.add("flow-agent-field");
      let mark = badge(store.agent(select.value), true);
      wrapper.append(mark);
      select.addEventListener("change", () => { const next = badge(store.agent(select.value), true); mark.replaceWith(next); mark = next; });
      return wrapper;
    };
    const main = el("div", `flow-stack flow-work flow-work-${page}`);

    if (page === "issues") {
      if (flow.gates.issues) return tile("Issue Generator menunggu review", flow.gates.issues);
      if (cards.length) {
        const link = button("Buka Kanban", () => openPage("tasks"), true);
        main.append(tile(`${cards.length} tugas tercatat di Kanban`, [el("p", "sp-dim", `${flow.ready.length} tugas siap dijalankan.`), link]));
        const summary = el("div", "flow-stack");
        for (const card of cards) summary.append(cardRow(card, () => { selected = card.id; openPage("tasks"); }));
        main.append(tile("Tugas yang dihasilkan", [summary]));
      } else if (flow.issue_running) {
        const actions = issueSession && store.session(issueSession) ? [button("Buka sesi generator", () => openSession(issueSession))] : [];
        main.append(tile("Issue Generator berjalan", [el("p", "sp-dim", "Issue masuk ke Backlog setelah agen mengirim daftar tugas."), ...actions]));
      } else if (eligible.length) {
        const agent = dropdown(eligible, generator || settings.generator);
        agent.addEventListener("change", () => { generator = agent.value; });
        main.append(tile("Buat technical issues", [field("Agen generator", agent), button("Buat issue", () => void run(() => backend.flowIssuesStart(root, name, agent.value)), true)]));
        if (issueSession) main.append(el("p", "sp-dim", "Sesi generator sebelumnya berakhir tanpa membuat issue."));
      } else main.append(missingMcp());
      return main;
    }

    if (page === "agents") {
      if (!eligible.length) return missingMcp();
      const reviewerFields: ReviewStage[] = ["prd", "alur", "ui"];
      const stageNames: Record<ReviewStage, string> = { prd: "Review PRD", alur: "Review alur", ui: "Review UI" };
      const defaults = eligible[0][0];
      const selectFor = (value: string) => dropdown(eligible, value || defaults);
      const roles = el("div", "flow-agent-grid");
      const reviewerInputs = reviewerFields.map((stage, index) => {
        const inputs = [0, 1].map((i) => selectFor(settings.reviewers[stage]?.[i] || eligible[i % eligible.length][0]));
        const role = tile(stageNames[stage], [el("p", "sp-dim", "Dua sesi independen · keputusan pemilik selalu berlaku"), ...inputs.map((input, i) => agentField(`Reviewer ${i + 1}`, input))]);
        role.dataset.number = String(index + 1);
        roles.append(role);
        return [stage, inputs] as const;
      });
      const producer = selectFor(settings.generator);
      const executor = selectFor(settings.worker);
      const concurrent = dropdown([1, 2, 3, 4].map((n) => [`${n}`, `${n}`]), `${settings.parallel || 1}`);
      const generatorRole = tile("Issue generator", [el("p", "sp-dim", "Pecah blueprint yang disetujui menjadi tugas teknis."), agentField("Agen generator", producer)]);
      generatorRole.dataset.number = "4";
      const executorRole = tile("Orchestrator · eksekusi issue", [el("p", "sp-dim", "Dependensi selesai → prioritas P0–P3 → urutan generator"), agentField("Agen eksekusi", executor), field("Paralel maksimal", concurrent)]);
      executorRole.dataset.number = "5";
      executorRole.classList.add("flow-agent-executor");
      roles.append(generatorRole, executorRole);
      main.append(roles);
      const save = button("Simpan pengaturan", () => {
        const value: FlowSettings = { reviewers: Object.fromEntries(reviewerInputs.map(([stage, inputs]) => [stage, inputs.map((input) => input.value)])), generator: producer.value, worker: executor.value, parallel: Number(concurrent.value) };
        void run(() => backend.flowSettingsSave(root, name, value)).then((ok) => { if (ok) { saved = true; redraw(); } });
      }, true);
      const actions = el("div", "flow-actions");
      actions.append(save);
      if (saved) actions.append(pill("Pengaturan tersimpan", "ok"));
      main.append(actions);
      return main;
    }

    const toolbar = el("div", "flow-actions board-toolbar");
    const search = el("input", "vin");
    search.type = "search";
    search.placeholder = "Cari judul atau kode";
    search.setAttribute("aria-label", search.placeholder);
    search.value = query;
    const prioritiesFilter = dropdown([["", "Semua prioritas"], ...priorities.map((p): [string, string] => [p, p])], priority);
    prioritiesFilter.setAttribute("aria-label", "Prioritas");
    const sessions = [...new Set(cards.map((c) => c.session).filter(Boolean))];
    const assignedFilter = dropdown([["", "Semua penanggung jawab"], ["unassigned", "Belum ditugaskan"], ...sessions.map((id): [string, string] => { const s = store.session(id); return [id, s ? sessionText(store, s) : id]; })], assignee);
    assignedFilter.setAttribute("aria-label", "Penanggung jawab");
    const add = button("Tugas baru", () => { adding = !adding; redraw(); }, true);
    add.disabled ||= Boolean(flow.gates.issues) || flow.issue_running;
    toolbar.append(search, assignedFilter, prioritiesFilter, add);

    const board = el("div", "flow-board");
    const drawColumns = () => {
      const needle = query.trim().toLowerCase();
      const visible = cards.filter((card) => `${card.id} ${card.title}`.toLowerCase().includes(needle) && (!priority || card.priority === priority) && (!assignee || (assignee === "unassigned" ? !card.session : assignee === card.session)));
      board.replaceChildren(...lanes.map(([status, title]) => {
        const column = el("section", "flow-lane");
        column.dataset.status = status;
        column.addEventListener("dragover", (event) => {
          if (busyDrag() || !event.dataTransfer?.types.includes("application/x-jarwo-card")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          column.classList.add("flow-drop-target");
        });
        column.addEventListener("dragleave", (event) => {
          if (!(event.relatedTarget instanceof Node) || !column.contains(event.relatedTarget)) column.classList.remove("flow-drop-target");
        });
        column.addEventListener("drop", (event) => {
          event.preventDefault();
          column.classList.remove("flow-drop-target");
          const id = event.dataTransfer?.getData("application/x-jarwo-card");
          const card = cards.find((entry) => entry.id === id);
          if (card && !locked(card) && !busyDrag() && card.status !== status) void run(() => backend.flowCardMove(root, name, card.id, status));
        });
        const items = visible.filter((card) => card.status === status);
        const heading = el("div", "flow-line flow-lane-head");
        heading.append(el("span", "flow-status-dot"), el("b", "", title), el("span", "sp-dim", String(items.length)));
        const ready = items.filter((card) => flow.ready.includes(card.id)).length;
        if (ready) heading.append(pill(`${ready} siap`, "ok"));
        column.append(heading);
        for (const card of items) {
          const row = cardRow(card, () => { selected = card.id; redraw(); });
          row.draggable = !busyDrag() && !locked(card);
          row.title = locked(card) ? "Terkunci selama agen mengerjakan tugas" : "Seret ke kolom lain atau klik untuk membuka detail";
          row.addEventListener("dragstart", (event) => {
            if (!event.dataTransfer || busyDrag() || locked(card)) return event.preventDefault();
            event.dataTransfer.setData("application/x-jarwo-card", card.id);
            event.dataTransfer.effectAllowed = "move";
            row.classList.add("flow-dragging");
          });
          row.addEventListener("dragend", () => {
            row.classList.remove("flow-dragging");
            board.querySelectorAll(".flow-drop-target").forEach((lane) => lane.classList.remove("flow-drop-target"));
          });
          column.append(row);
        }
        if (!items.length) column.append(el("span", "flow-lane-empty", "Belum ada tugas"));
        return column;
      }));
    };
    const busyDrag = () => add.disabled || Boolean(flow.gates.issues);
    search.addEventListener("input", () => { query = search.value; drawColumns(); });
    prioritiesFilter.addEventListener("change", () => { priority = prioritiesFilter.value; drawColumns(); });
    assignedFilter.addEventListener("change", () => { assignee = assignedFilter.value; drawColumns(); });
    drawColumns();
    if (flow.gates.issues) main.append(el("p", "sp-dim", flow.gates.issues));
    main.append(toolbar);
    if (adding) {
      const title = el("input", "vin");
      const body = el("textarea", "vin sp-desc");
      const criteria = el("textarea", "vin sp-desc");
      const dependencies = el("input", "vin");
      const level = dropdown(priorities.map((p) => [p, p]), draft.level);
      for (const [input, key] of [[title, "title"], [body, "body"], [criteria, "criteria"], [dependencies, "dependencies"], [level, "level"]] as const) {
        input.value = draft[key];
        input.addEventListener("input", () => { draft[key] = input.value; });
      }
      const save = button("Tambah ke Backlog", () => void run(() => backend.flowCardAdd(root, name, { judul: draft.title.trim(), deskripsi: draft.body.trim(), kriteria: draft.criteria.split("\n").map((s) => s.trim()).filter(Boolean), prioritas: draft.level as CardPriority, tergantung: draft.dependencies.split(/[,\s]+/).filter(Boolean).map((id) => id.toUpperCase()) })).then((ok) => { if (ok) { adding = false; draft = emptyDraft(); redraw(); } }), true);
      main.append(tile("Tugas baru", [field("Judul", title), field("Deskripsi", body), field("Kriteria penerimaan (satu per baris)", criteria), field("Prioritas", level), field("Kode dependensi", dependencies), save]));
    }
    const workspace = el("div", "flow-board-workspace");
    workspace.append(board);
    const current = cards.find((card) => card.id === selected);
    const lower = el("aside", "flow-board-aside flow-stack");
    let detail: HTMLElement | null = null;
    if (current) {
      const status = dropdown(lanes, current.status);
      const move = button("Pindahkan tugas", () => void run(() => backend.flowCardMove(root, name, current.id, status.value as CardStatus)));
      status.disabled ||= locked(current);
      move.disabled ||= locked(current);
      const details: HTMLElement[] = [el("p", "sp-dim", current.body || "Deskripsi kosong"), el("p", "sp-dim", `Dependensi · ${current.deps.join(", ") || "Tidak ada"}`)];
      if (locked(current)) details.unshift(el("p", "flow-lock-note", "Terkunci · menunggu laporan agen. Menjeda antrean tetap membiarkan tugas ini selesai."));
      if (current.criteria.length) details.push(lines("Kriteria penerimaan", current.criteria));
      if (current.notes.length) details.push(lines("Aktivitas tugas", current.notes));
      details.push(field("Status", status), move);
      if (current.session && store.session(current.session)) details.push(button("Buka sesi tugas", () => openSession(current.session)));
      detail = tile(`${current.id} · ${current.title}`, details);
      detail.classList.add("flow-task-detail");
      detail.append(button("Tutup detail", () => { selected = ""; redraw(); }));
    }

    const agent = dropdown(eligible, worker || settings.worker || orch.agent);
    agent.addEventListener("change", () => { worker = agent.value; });
    const concurrent = dropdown([1, 2, 3, 4].map((n) => [`${n}`, `${n}`]), `${parallel || settings.parallel || orch.parallel || 1}`);
    concurrent.addEventListener("change", () => { parallel = Number(concurrent.value); });
    const control = button(orch.running ? "Jeda Orchestrator" : "Mulai Orchestrator", () => void run(() => backend.flowOrchestrate(root, name, !orch.running, agent.value, Number(concurrent.value))), !orch.running);
    const assignedWork = cards.some((card) => locked(card));
    control.disabled ||= !orch.running && (!eligible.length || (!flow.ready.length && !assignedWork) || Boolean(flow.gates.issues));
    agent.disabled ||= orch.running;
    concurrent.disabled ||= orch.running;
    const options = eligible.length ? [agentField("Agen eksekutor", agent), field("Paralel maksimal", concurrent)] : [button("Buka MCP", openMcp)];
    const stats = el("div", "flow-orch-stats");
    const complete = cards.filter((c) => c.status === "selesai").length;
    for (const [value, label] of [[complete, "selesai"], [cards.filter((c) => c.status === "dikerjakan").length, "jalan"], [flow.ready.length, "siap"]] as const) {
      const stat = el("div");
      stat.append(el("b", "", String(value)), el("span", "sp-dim", label));
      stats.append(stat);
    }
    const progress = el("progress", "flow-progress");
    progress.max = Math.max(1, cards.length);
    progress.value = complete;
    progress.setAttribute("aria-label", "Tugas selesai");
    lower.append(tile("Orchestrator", [stats, progress, ...options, control], pill(orch.running ? "Berjalan" : "Dijeda", orch.running ? "info" : "off")));
    if (detail) lower.append(detail);
    const log = tile("Log eksekusi", orch.log.length ? [lines("Dependensi → prioritas", orch.log.slice(-12).reverse())] : [el("p", "sp-dim", "Aktivitas eksekusi akan muncul di sini.")]);
    log.classList.add("flow-execution-log");
    lower.append(log);
    workspace.append(lower);
    main.append(workspace);
    return main;
  }

  function cardRow(card: FlowCard, open: () => void): HTMLElement {
    const row = button("", open);
    row.classList.add("flow-card");
    row.dataset.cardId = card.id;
    row.dataset.status = card.status;
    row.classList.toggle("chosen", card.id === selected);
    const heading = el("div", "flow-line");
    heading.append(pill(card.priority, card.priority === "P0" || card.priority === "P1" ? "warn" : "off"), el("span", "flow-code", card.id));
    const owner = card.session ? store.session(card.session) : undefined;
    const assigned = card.session ? owner ? sessionText(store, owner) : "Sesi agen" : "Belum ditugaskan";
    row.append(heading, el("b", "", card.title));
    if (card.session) row.append(el("span", "flow-card-session", `${locked(card) ? "Terkunci · " : ""}${assigned}`));
    const meta = el("div", "flow-card-meta");
    for (const label of card.labels) meta.append(el("span", "flow-label", label));
    if (card.deps.length) meta.append(el("span", "flow-code", `↳ ${card.deps.join(" · ")}`));
    if (meta.childElementCount) row.append(meta);
    if (card.estimate) row.append(el("span", "sp-dim", card.estimate));
    return row;
  }

  function lines(title: string, items: string[]): HTMLElement {
    const list = el("div", "flow-stack");
    const entries = el("ul", "flow-notes");
    entries.append(...items.map((item) => el("li", "", item)));
    list.append(el("b", "", title), entries);
    return list;
  }
  function locked(card: FlowCard): boolean { return card.status === "dikerjakan" && Boolean(card.session); }
  return { reset, draw };
}
