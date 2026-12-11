import type { FlowOpened } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { tile } from "@shared/ui/molecules/tile/tile";
import { pipelineProgress } from "../../../model/progress";
import { reviewComplete, reviewStages, stages, statusText } from "../../../model/stages";
import type { PageCtx } from "../context";
import { latestVotes, reviewHistory, voteRow } from "./votes";

function progressLine(flow: FlowOpened): HTMLElement {
  const progress = pipelineProgress(flow);
  const row = el("div", "flow-overview-progress");
  if (progress.phase === "issues") {
    row.textContent = flow.issue_running ? "Issue Generator berjalan" : "Berikutnya: Issue Generator";
    return row;
  }
  const text = progress.phase === "review" ? `Review ${progress.done}/${progress.total}` : `Issue selesai ${progress.done}/${progress.total}`;
  const meter = el("progress", "flow-progress");
  meter.max = progress.total;
  meter.value = progress.done;
  meter.setAttribute("aria-label", progress.phase === "review" ? "Progres review" : "Issue selesai");
  row.append(el("strong", "", text), meter);
  if (progress.phase === "review") row.append(el("span", "sp-dim", "Berikutnya:"), el("span", "sp-dim", stages[progress.next].label));
  return row;
}

/** The agent is waiting on the owner (tanya_pengguna): answered in Spec, whatever the stage. */
function asking(ctx: PageCtx, flow: FlowOpened): HTMLElement {
  const q = flow.question!;
  const row = el("div", "flow-asking");
  const text = el("div", "flow-stack");
  text.append(el("b", "", "Agen menunggu jawabanmu"), el("span", "sp-dim no-i18n", q.question));
  row.append(el("span", "flow-asking-dot"), text, ctx.btn("Jawab di Spec", ctx.open.spec, true));
  return row;
}

/** Whether the "Ubah tahap" switches are open (one blueprint page at a time). */
let editingStages = false;

/** A project that already exists: turn the flow and design stages on or off. */
function stageSwitches(ctx: PageCtx, flow: FlowOpened): HTMLElement {
  const { pipeline } = flow;
  const agent = pipeline.settings.generator || ctx.s.orchestration?.generator || "";
  const box = el("div", "flow-stack flow-stage-switches");
  const set = (flows: boolean, design: boolean) => void ctx.hook.run(() => ctx.store.backend.flowStagesSet(ctx.s.workspace, ctx.s.name, flows, design, agent));
  const flows = pipeline.alur.status !== "dilewati";
  const design = pipeline.ui.status !== "dilewati";
  for (const [title, sub, on, change] of [
    ["Alur + diagram", "Agen menulis USER_FLOW.md dari kode bila belum ada, lalu kamu review.", flows, (v: boolean) => set(v, design)],
    ["Desain", "Layar baru atau yang berubah dirancang di kanvas dulu, lalu kamu review.", design, (v: boolean) => set(flows, v)],
  ] as const) {
    const input = el("input", "tg-box");
    input.type = "checkbox";
    input.checked = on;
    input.disabled = ctx.s.busy;
    input.addEventListener("change", () => change(input.checked));
    const words = el("span", "");
    words.append(el("b", "", title), el("small", "", sub));
    const row = el("label", `ag-use${on ? " on" : ""}`);
    row.append(input, words);
    box.append(row);
  }
  return box;
}

export function specReview(ctx: PageCtx, flow: FlowOpened): HTMLElement {
  const { pipeline } = flow;
  const existing = Boolean(pipeline.existing);
  const grid = el("div", "flow-columns flow-overview");
  const reviews = el("div", "flow-review-index");
  for (const stage of reviewStages) {
    const row = el("div", "flow-review-index-row");
    const details = el("div", "flow-stack");
    const status = pipeline[stage].status;
    // A project that already exists: PROJECT.md stands for the PRD, written by the agent, not reviewed.
    if (existing && stage === "prd") {
      details.append(el("b", "", "Ringkasan proyek"), el("code", "flow-code no-i18n", "PROJECT.md"));
      const written = !flow.gates.prd;
      row.append(details, el("span", written ? "flow-review-complete" : "sp-dim", written ? "Ditulis" : "Agen sedang membaca repo"));
      reviews.append(row);
      continue;
    }
    details.append(el("b", "", stages[stage].label));
    const source = stages[stage].document || (flow.design_ready ? flow.design : "");
    if (source) details.append(el("code", "flow-code no-i18n", source));
    const readiness = el("span", reviewComplete(status) ? "flow-review-complete" : "sp-dim", statusText[status] ?? "Belum direview");
    row.append(details, readiness);
    if (!(existing && status === "dilewati")) {
      const open = ctx.btn(({ prd: "Buka review PRD", alur: "Buka review alur", ui: "Buka review UI" })[stage], () => ctx.hook.go(stage));
      open.classList.add("ghost");
      row.append(open);
    }
    reviews.append(row);
  }
  if (existing) {
    const change = ctx.btn(editingStages ? "Tutup" : "Ubah tahap", () => { editingStages = !editingStages; ctx.hook.state.set({}); });
    change.classList.add("ghost");
    reviews.append(change);
    if (editingStages) reviews.append(stageSwitches(ctx, flow));
  }
  const generator = el("div", "flow-review-generator");
  generator.append(el("b", "", "Issue Generator"));
  if (pipeline.cards.length) generator.append(el("p", "sp-dim", `${pipeline.cards.length} issue sudah dibuat.`));
  else if (flow.gates.issues) generator.append(el("p", "sp-dim", flow.gates.issues));
  else generator.append(ctx.btn(flow.issue_running ? "Lihat generator" : "Siapkan issue", () => ctx.hook.go("issues"), !flow.issue_running));
  const main = tile(existing ? "Proyek yang sudah ada" : "Review blueprint", [...(flow.question ? [asking(ctx, flow)] : []), progressLine(flow), reviews, generator]);
  const side = el("aside", "flow-stack");
  const last = [...reviewStages].reverse().flatMap((stage) => {
    const vote = latestVotes(pipeline[stage]).get("pemilik");
    return vote ? [{ stage, vote }] : [];
  }).sort((a, b) => (b.vote.at ?? 0) - (a.vote.at ?? 0))[0];
  if (last) side.append(tile("Keputusan terakhir", [voteRow(ctx.store, last.vote, stages[last.stage].label)]));
  const histories = reviewStages.filter((stage) => pipeline[stage].history.length);
  if (histories.length) {
    const history = el("div", "flow-stack");
    for (const stage of histories) {
      const rounds = reviewHistory(ctx.store, pipeline[stage]);
      rounds.querySelector("summary")!.textContent = stages[stage].label;
      history.append(rounds);
    }
    side.append(tile("Riwayat review", [history]));
  }
  const authoring = ctx.btn("Buka di Spec", ctx.open.spec);
  side.append(tile("Blueprint", [authoring]));
  grid.append(main, side);
  return grid;
}
