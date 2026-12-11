// QA: the playground (one VM on demand: the owner records examples, an agent
// tries one thing or explores from them), the VMs the Pipeline's tests run
// in, live, and the recordings. Left: the QA sessions and the chosen one's
// chat (parts/sessions.ts). When cards are tested is set in Orkestrasi › QA.
// State lives in hooks/use-qa.ts; this container lays the page out from parts/.
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import type { Requests } from "@domains/session";
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { tile } from "@shared/ui/molecules/tile/tile";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { currentWorkspace } from "@domains/workspace/components/workspace-picker";
import { useQa, type QaHook, type QaSection, type QaState } from "../../hooks/use-qa";
import { Playground } from "./parts/playground";
import { recordings, runs } from "./parts/runs";
import { QaSessions } from "./parts/sessions";
import { sync } from "./parts/sync";

function tabs(hook: QaHook, s: QaState): HTMLElement {
  const status = s.status!;
  const tests = status.vms.filter((v) => v.name !== status.playground.name).length;
  const row = el("div", "qa-tabs");
  row.setAttribute("role", "tablist");
  const items: [QaSection, string, string][] = [
    ["playground", "Playground", ""],
    ["vm", "VM Pipeline", tests ? String(tests) : ""],
    ["rekaman", "Rekaman", status.recordings.length ? String(status.recordings.length) : ""],
  ];
  for (const [key, text, count] of items) {
    const b = el("button", s.section === key ? "on" : "", text);
    b.type = "button";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(s.section === key));
    if (count) b.append(el("i", "no-i18n", count));
    b.addEventListener("click", () => hook.setSection(key));
    row.append(b);
  }
  return row;
}

/** The tester and VM the QA page shows when it opens next (a Kanban card's test). */
let nextRun: { session: string; vm: string } | null = null;
export function openQaNext(session: string, vm: string): void {
  nextRun = { session, vm };
}

export function qaView(store: Store, requests: Requests, openSettings: () => void): View {
  const { root, body } = viewMain("QA");
  root.classList.add("qa-root");
  body.classList.add("qa-page");
  const head = root.querySelector<HTMLElement>(".vmh")!;
  const hook = useQa(store);
  const side = new QaSessions(store, requests, hook);
  const pg = new Playground(hook);
  let shown = false;
  hook.state.subscribe(() => draw());
  store.subscribe(() => { if (shown) side.refresh(); });

  function draw(): void {
    const s = hook.state.value;
    if (shown) side.paint();
    const out: HTMLElement[] = [];
    if (s.error) {
      const notice = el("p", "flow-error", s.error);
      notice.setAttribute("role", "alert");
      out.push(notice);
    }
    if (!s.workspace) {
      head.replaceChildren(el("b", "", "QA"));
      out.push(tile("Belum ada workspace", "Buka sesi agen di sebuah folder dulu."));
    } else if (!s.status) {
      head.replaceChildren(el("b", "", "QA"));
      out.push(el("p", "sp-dim", "Memeriksa Docker…"));
    } else {
      out.push(tabs(hook, s));
      if (!s.status.qa.enabled && s.section === "vm") {
        out.push(tile("QA Pipeline belum aktif", [el("p", "", "Kartu yang lulus review belum dites di VM. Nyalakan di Orkestrasi › QA."), button("Buka Orkestrasi", openSettings)]));
      }
      if (s.section === "playground") out.push(...pg.draw(s, head));
      else if (s.section === "vm") out.push(...runs(hook, s, head));
      else out.push(...recordings(hook, s, head));
    }
    // The live views stay where they are: an iframe taken out reloads.
    sync(body, out);
  }

  draw();
  return {
    side: side.root,
    main: root,
    enter: () => {
      shown = true;
      hook.enter(currentWorkspace(store));
      if (nextRun) hook.showRun(nextRun.session, nextRun.vm);
      nextRun = null;
      side.paint();
    },
    leave: () => {
      shown = false;
      hook.leave();
      side.dispose();
    },
  };
}
