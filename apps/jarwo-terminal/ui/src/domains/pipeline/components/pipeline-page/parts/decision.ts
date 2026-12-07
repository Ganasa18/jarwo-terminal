// The owner's decision on a gate (notes, the agent that gets a revision,
// approve / revise / reject), and whether a revision has been sent.
import { el } from "@shared/helpers/dom";
import type { FlowOpened } from "@shared/api/types";
import { field } from "@shared/ui/molecules/field/field";
import { pill } from "@shared/ui/atoms/pill/pill";
import { sessionField, sessionPicker, sessionText } from "@domains/session/components/session-picker";
import { tile } from "@shared/ui/molecules/tile/tile";
import { stages } from "../../../model/stages";
import type { PageCtx } from "../context";

export function decisionTiles(ctx: PageCtx, flow: FlowOpened): { decision: HTMLElement | null; revision: HTMLElement | null } {
  const { store, s, hook } = ctx;
  const review = flow.pipeline[s.stage];
  const canReview = s.stage !== "ui" || flow.design_ready;
  const draft = el("textarea", "vin sp-desc");
  draft.rows = 3;
  draft.disabled = s.busy;
  draft.value = s.notes;
  draft.placeholder = "Jelaskan perubahan yang diminta…";
  draft.addEventListener("input", () => { s.notes = draft.value; });
  const target = sessionPicker(store, s.workspace);
  if ([...target.options].some((option) => option.value === s.revisionSession && !option.disabled)) target.value = s.revisionSession;
  s.revisionSession = target.value;
  target.disabled ||= s.busy;
  const actions = el("div", "flow-actions");
  for (const [verdict, label] of [["setuju", stages[s.stage].approve], ["revisi", "Minta revisi"], ["tolak", "Tolak"]] as const) {
    const action = ctx.btn(label, () => void hook.decide(verdict, target.value), verdict === "setuju");
    action.disabled ||= verdict === "revisi" && target.disabled;
    actions.append(action);
  }
  const sendNote = el("p", "sp-dim");
  const describeTarget = () => {
    const session = store.session(target.value);
    sendNote.textContent = session ? `Minta revisi langsung mengirim catatan ke sesi ${sessionText(store, session)}.` : "Minta revisi langsung mengirim catatan ke agen yang dipilih.";
  };
  describeTarget();
  target.addEventListener("change", () => { s.revisionSession = target.value; describeTarget(); });
  const decision = canReview ? tile("Keputusanmu", [field("Catatan review (wajib untuk revisi)", draft), field("Agen penerima revisi", sessionField(store, target)), actions, sendNote]) : null;

  let revision: HTMLElement | null = null;
  if (canReview && ["revisi", "ditolak"].includes(review.status)) {
    if (review.revision_sent_to) {
      const sent = store.session(review.revision_sent_to);
      revision = tile("Revisi terkirim", [el("p", "sp-dim", `Instruksi revisi sudah dikirim ke sesi ${sent ? sessionText(store, sent) : review.revision_sent_to}.`), ...(sent ? [ctx.btn("Buka sesi penerima", () => ctx.open.session(sent.id))] : [])], pill("Terkirim", "ok"));
    } else {
      const send = ctx.btn("Kirim temuan ke agen", () => void hook.run(() => store.backend.flowRevise(s.workspace, s.name, s.stage, target.value, s.notes)));
      send.disabled ||= target.disabled;
      revision = tile("Revisi belum terkirim", [el("p", "sp-dim", "Keputusan sudah tersimpan. Kirim temuan ke agen yang dipilih di atas."), send]);
    }
  }
  return { decision, revision };
}
