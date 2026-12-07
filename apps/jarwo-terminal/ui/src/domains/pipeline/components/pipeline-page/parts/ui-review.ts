// The UI gate's context for review/review-ui.ts: the brief the agent designs
// from, the linked design and what can be done with it.
import { previewDesign } from "@domains/design/components/share";
import { pageOf } from "@domains/design";
import type { FlowOpened } from "@shared/api/types";
import { field } from "@shared/ui/molecules/field/field";
import type { UiCtx } from "../../review/review-ui";
import type { PageCtx } from "../context";

export function uiContext(ctx: PageCtx, opened: FlowOpened): UiCtx {
  const { store, s, hook } = ctx;
  if (s.brief.blueprint !== s.name) s.brief = { blueprint: s.name, design: opened.design, platform: opened.platform ?? opened.pipeline.ui.platform ?? "", session: "" };
  return {
    store,
    workspace: s.workspace,
    blueprint: s.name,
    flow: opened,
    designs: s.designs,
    busy: s.busy,
    brief: s.brief,
    doc: s.designDoc && s.designDoc.name === opened.design ? s.designDoc.doc : null,
    filter: s.galleryFilter,
    setFilter: (f) => hook.state.set({ galleryFilter: f }),
    button: ctx.btn,
    field,
    makeDesign: (design, session, platform) => {
      if (!platform) return hook.state.set({ error: "Pilih target platform desain terlebih dahulu." });
      void hook.run(() => store.backend.flowDesignUi(s.workspace, s.name, session, design, platform)).then((ok) => { if (ok) ctx.open.design(design); });
    },
    useDesign: (design) => void hook.run(() => store.backend.flowLinkDesign(s.workspace, s.name, design)),
    openDesign: ctx.open.design,
    preview: (doc) => {
      const first = doc.screens[0];
      previewDesign(store, s.workspace, opened.design, doc, first ? pageOf(doc, first) : "", undefined, (text) => hook.state.set({ info: text }));
    },
    refresh: () => void hook.select(s.name, false),
  };
}
