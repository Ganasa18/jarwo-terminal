import type { FlowCard } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";
import { pipelineProgress } from "../../../model/progress";
import { stages, type Page } from "../../../model/stages";
import { LANES, type KanbanCtx } from "../context";

type NodeState = "waiting" | "active" | "done" | "blocked";
type Action = [label: string, run: () => void];
interface WorkflowNode {
  key: string;
  title: string;
  state: NodeState;
  status: string;
  detail: string;
  card?: FlowCard;
  action?: Action;
}

const statusLabels = Object.fromEntries(LANES);
const marks: Record<NodeState, string> = {
  waiting: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  active: "M8 5v14l11-7z",
  done: "M5 12l4 4L19 6",
  blocked: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z|M12 7v6m0 3h.01",
};

export function workflowMap(ctx: KanbanCtx, openPage: (page: Page) => void, openIssue: (card: FlowCard) => void): HTMLElement {
  const { flow, ui } = ctx;
  const { cards } = flow.pipeline;
  const progress = pipelineProgress(flow);
  const reviewing = progress.phase === "review";
  const approved = !reviewing;
  const complete = cards.length > 0 && cards.every((card) => card.status === "selesai");
  const inReview = cards.filter((card) => card.status === "review").length;
  const showReview = ctx.orchestration?.after_done !== "selesai" || inReview > 0;
  const blueprint: WorkflowNode = { key: "blueprint", title: "Blueprint", state: approved ? "done" : "active", status: approved ? "Disetujui" : "Menunggu review", detail: reviewing ? stages[progress.next].label : "Review blueprint selesai.", action: ["Buka review blueprint", () => openPage("spec")] };
  const generator: WorkflowNode = {
    key: "issues", title: "Issue Generator", state: cards.length ? "done" : approved ? "active" : "waiting",
    status: cards.length ? "Selesai" : flow.issue_running ? "Berjalan" : approved && !flow.gates.issues ? "Siap" : "Menunggu",
    detail: cards.length ? `${cards.length} issue dibuat` : flow.gates.issues || (flow.issue_running ? "Issue Generator berjalan" : "Menunggu pembuatan issue"),
    action: ["Lihat generator", () => openPage("issues")],
  };
  const branch: WorkflowNode[] = cards.map((card) => ({
    key: `issue:${card.id}`, title: card.title, card,
    state: card.status === "selesai" ? "done" : card.status === "terblokir" ? "blocked" : card.status === "backlog" ? "waiting" : "active",
    status: card.status === "backlog" && flow.ready.includes(card.id) ? "Siap" : statusLabels[card.status],
    detail: card.body || "Deskripsi kosong",
    action: ["Buka detail issue", () => openIssue(card)],
  }));
  const review: WorkflowNode = {
    key: "review", title: "Review kode", state: inReview ? "active" : complete ? "done" : "waiting",
    status: inReview ? `${inReview} dalam review` : complete ? "Selesai" : "Menunggu",
    detail: "Issue masuk review setelah pengerjaannya selesai.",
    action: ["Buka pekerjaan", () => openPage("tasks")],
  };
  const done: WorkflowNode = {
    key: "selesai", title: "Selesai", state: complete ? "done" : "waiting", status: complete ? "Selesai" : "Menunggu",
    detail: "Workflow selesai setelah semua issue selesai.", action: ["Buka pekerjaan", () => openPage("tasks")],
  };
  const nodes = [blueprint, generator, ...branch, ...(showReview ? [review] : []), done];
  const current = reviewing ? blueprint : !cards.length ? generator : complete ? done
    : branch.find((node) => node.card?.status === "dikerjakan") ?? (inReview ? review
      : branch.find((node) => node.card?.status !== "selesai") ?? done);
  const picked = nodes.find((node) => node.key === ui.workflowNode) ?? current;
  const graph = el("div", "flow-workflow-graph");
  graph.classList.toggle("no-review", !showReview);
  const pick = (key: string) => { ui.workflowNode = key; ctx.redraw(); };
  const add = (node: WorkflowNode) => {
    const btn = ctx.button("", () => pick(node.key));
    btn.classList.add("flow-node");
    btn.dataset.node = node.key;
    btn.dataset.state = node.state;
    btn.dataset.flowFocus = `workflow-node-${node.key}`;
    btn.setAttribute("aria-pressed", String(node === picked));
    if (node === current) btn.setAttribute("aria-current", "step");
    const mark = icon(marks[node.state]);
    mark.setAttribute("aria-hidden", "true");
    const text = el("span", "flow-node-text");
    if (node.card) text.append(el("span", "flow-code no-i18n", node.card.id));
    text.append(el("strong", node.card ? "no-i18n" : "", node.title), el("small", "", node.status));
    btn.append(mark, text);
    return btn;
  };
  const branches = el("div", "flow-workflow-branches");
  if (branch.length) branches.append(...branch.map(add));
  else branches.append(el("p", "sp-dim", "Belum ada tugas"));
  graph.append(add(blueprint), add(generator), branches, ...(showReview ? [add(review)] : []), add(done));

  const map = el("section", "flow-workflow-map");
  const header = el("div", "flow-workflow-map-head");
  header.append(el("h3", "", "Alur pengerjaan"), el("p", "sp-dim", "Pilih node untuk melihat detail."));
  map.append(header, graph, el("p", "sp-dim flow-workflow-map-note", "Issue berjalan paralel jika dependensinya sudah selesai."));
  const layout = el("div", "flow-workflow-map-layout");
  const next: Action | undefined = picked === blueprint ? ["Lihat generator", () => pick(generator.key)]
    : picked === generator && branch.length ? ["Lihat issue pertama", () => pick(branch[0].key)]
    : picked.card && showReview ? ["Lihat review kode", () => pick(review.key)]
    : picked === review ? ["Lihat syarat selesai", () => pick(done.key)] : undefined;
  layout.append(map, inspector(ctx, picked, next));
  return layout;
}

function inspector(ctx: KanbanCtx, node: WorkflowNode, next?: Action): HTMLElement {
  const out = el("section", "flow-workflow-inspector");
  out.setAttribute("aria-label", "Detail node");
  out.dataset.node = node.key;
  const card = node.card;
  const detail = el("dl");
  const fact = (label: string, value: string, literal = false) => {
    detail.append(el("dt", "", label), el("dd", literal ? "no-i18n" : "", value));
  };
  out.append(el("p", "sp-dim", "Detail node"));
  if (card) out.append(el("span", "flow-code no-i18n", card.id));
  out.append(el("h3", card ? "no-i18n" : "", node.title), el("p", "flow-workflow-node-status", node.status));
  out.append(el("p", card?.body ? "no-i18n" : "", node.detail));
  if (card) {
    const session = ctx.store.session(card.session);
    if (session?.agent) fact("Penanggung jawab", ctx.store.agent(session.agent)?.name || session.agent, true);
    if (session?.branch) fact("Branch", session.branch, true);
    fact("Dependensi", card.deps.join(", ") || "Tidak ada", card.deps.length > 0);
    const note = card.notes.at(-1);
    if (note) fact("Catatan terakhir", note, true);
  }
  if (detail.childElementCount) out.append(detail);
  const actions = el("div", "flow-actions");
  if (next) {
    const nextNode = ctx.button(...next);
    nextNode.dataset.flowFocus = "workflow-next-node";
    actions.append(nextNode);
  }
  if (node.action && node.action[0] !== next?.[0]) actions.append(ctx.button(...node.action));
  if (card?.session) actions.append(ctx.button("Buka sesi tugas", () => ctx.openSession(card.session)));
  out.append(actions);
  return out;
}
