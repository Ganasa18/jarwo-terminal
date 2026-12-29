// Orkestrasi agen: how agents run a workspace's issues, on a page of its own.
// Every blueprint's Pipeline and Kanban follow it. State and saving live in
// hooks/use-orchestration.ts; this container lays the page out from parts/.
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import { button } from "@shared/ui/atoms/button/button";
import { tile } from "@shared/ui/molecules/tile/tile";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { currentWorkspace } from "@domains/workspace/components/workspace-picker";
import { useOrchestration, type OrchSection } from "../../hooks/use-orchestration";
import { useKnowledge } from "../../hooks/use-knowledge";
import type { OrchCtx } from "./context";
import { advancedPanel } from "./parts/advanced-panel";
import { agentsPanel } from "./parts/agents-panel";
import { flowPanel } from "./parts/flow-panel";
import { modeCards } from "./parts/mode-cards";
import { memorySection } from "./parts/memory-section";
import { knowledgeSection } from "./parts/knowledge-section";
import { knowledgeDialog } from "./parts/knowledge-dialogs";
import { modelSection } from "./parts/model-section";
import { qaSection } from "./parts/qa-section";
import { packagePanel } from "./parts/package-panel";
import { queuesPanel } from "./parts/queues-panel";
import { generatorSection, reviewersSection } from "./parts/other-sections";
import { drawSide } from "./parts/side-list";

const HEADS: Record<OrchSection, [string, string]> = {
  eksekusi: ["Eksekusi issue", "Semua blueprint di workspace ini mengikuti pengaturan ini"],
  model: ["Model per tugas", "Kartu ringan memakai model murah, kartu berat memakai model kuat"],
  qa: ["QA · computer use", "Kartu yang lulus review dicoba agen di VM Docker sebelum Selesai"],
  memori: ["Memori agen", "Apa yang bisa diingat agen dari kartu yang sudah selesai"],
  pengetahuan: ["Pengetahuan produk", "Dibagi ke agen di semua repo yang tertaut"],
  reviewer: ["Reviewer blueprint", "Siapa yang mereview PRD, alur, dan UI saat voting AI"],
  generator: ["Issue generator", "Siapa yang memecah blueprint menjadi issue"],
};

export function orchestrationView(store: Store, openPipeline: (name: string) => void, openMcp: () => void): View {
  const side = el("div");
  const { root, body } = viewMain("Orkestrasi agen");
  root.classList.add("orch-root");
  body.classList.add("orch-page");
  const hook = useOrchestration(store);
  const ctx: OrchCtx = { store, hook, s: hook.state.value };
  hook.state.subscribe(() => draw());
  const knowledge = useKnowledge(store);
  const kctx = { hook: knowledge, s: knowledge.state.value };
  knowledge.state.subscribe(() => { if (ctx.s.section === "pengetahuan") draw(); });
  /** Load the product when its section shows, or the workspace changed under it. */
  function knowledgeFor(): void {
    if (ctx.s.section === "pengetahuan" && ctx.s.workspace && kctx.s.root !== ctx.s.workspace) void knowledge.load(ctx.s.workspace);
  }

  function draw(): void {
    const { s } = ctx;
    knowledgeFor();
    // Redrawing replaces the inputs: keep the caret where the owner types.
    const focused = document.activeElement instanceof HTMLInputElement && root.contains(document.activeElement) ? document.activeElement : null;
    const refocus = focused ? { label: focused.getAttribute("aria-label"), at: focused.selectionStart } : null;
    drawSide(ctx, side, openPipeline);
    const [title, sub] = HEADS[s.section];
    const head = root.querySelector<HTMLElement>(".vmh")!;
    head.replaceChildren(el("b", "", title), el("small", "", sub));
    const status = s.error ? pill("gagal menyimpan", "warn") : s.saving ? pill("menyimpan…", "off") : s.saved ? pill("✓ tersimpan", "ok") : null;
    if (status) {
      status.classList.add("orch-saved");
      head.append(status);
    }
    const out: HTMLElement[] = [];
    if (s.error) {
      const notice = el("p", "flow-error", s.error);
      notice.setAttribute("role", "alert");
      out.push(notice);
    }
    if (!s.workspace) out.push(tile("Belum ada workspace", "Buka sesi agen di sebuah folder dulu."));
    else if (!s.settings) out.push(el("p", "sp-dim", "Memuat pengaturan…"));
    else {
      if (s.agentsKnown && !s.agents.length) out.push(tile("Agen MCP belum tersedia", [el("p", "sp-dim", "Pasang MCP jarwo-terminal pada CLI yang akan dipakai."), button("Buka MCP", openMcp)]));
      if (s.section === "eksekusi") {
        const cols = el("div", "orch-cols");
        const left = el("div", "orch-col");
        const right = el("div", "orch-col");
        left.append(agentsPanel(ctx));
        right.append(flowPanel(ctx), advancedPanel(ctx));
        cols.append(left, right);
        out.push(modeCards(ctx), queuesPanel(ctx), packagePanel(ctx), cols);
      } else if (s.section === "model") out.push(...modelSection(ctx));
      else if (s.section === "qa") out.push(qaSection(ctx));
      else if (s.section === "memori") out.push(...memorySection(ctx));
      else if (s.section === "pengetahuan") out.push(...knowledgeSection(kctx));
      else if (s.section === "reviewer") out.push(reviewersSection(ctx));
      else out.push(generatorSection(ctx));
    }
    body.replaceChildren(...out);
    root.querySelectorAll(":scope > .scrim, :scope > .kn-dlg").forEach((n) => n.remove());
    if (s.section === "pengetahuan") root.append(...knowledgeDialog(kctx));
    if (refocus?.label) {
      const again = root.querySelector<HTMLInputElement>(`input[aria-label="${CSS.escape(refocus.label)}"]`);
      again?.focus();
      if (again && refocus.at !== null) again.setSelectionRange(refocus.at, refocus.at);
    }
  }

  draw();
  return {
    side,
    main: root,
    enter: () => {
      hook.enter(currentWorkspace(store));
      if (ctx.s.section === "pengetahuan") void knowledge.load(currentWorkspace(store));
    },
    leave: () => undefined,
  };
}
