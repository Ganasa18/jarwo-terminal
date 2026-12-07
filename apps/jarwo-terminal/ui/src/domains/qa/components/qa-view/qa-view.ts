// QA: the playground (one VM on demand to try one thing at a time), the VMs
// the Pipeline's tests run in, live, and the recordings. When cards are
// tested and the VM's size are set in Orkestrasi › QA. State lives in
// hooks/use-qa.ts; this container lays the page out from parts/.
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { pill } from "@shared/ui/atoms/pill/pill";
import { sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { tile } from "@shared/ui/molecules/tile/tile";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { currentWorkspace, workspacePicker } from "@domains/workspace/components/workspace-picker";
import { useQa, type QaHook, type QaState } from "../../hooks/use-qa";
import { playground } from "./parts/playground";
import { recordings, runs, vmLabel } from "./parts/runs";

function side(hook: QaHook, s: QaState, store: Store, el_: HTMLElement): void {
  const head = el("div", "vh");
  head.append(el("span", "", "QA"));
  const picker = workspacePicker(store, (path) => hook.setWorkspace(path));
  picker.classList.add("orch-ws");
  const status = s.status;
  const rows: HTMLElement[] = [head, picker, sideSection("Coba sendiri")];
  rows.push(sideRow("Playground", status?.playground.running ? pill("VM jalan", "ok") : "", s.section === "playground", () => hook.setSection("playground")));
  rows.push(sideSection("Tes Pipeline"));
  const vms = status?.vms.filter((v) => v.name !== status.playground.name) ?? [];
  rows.push(sideRow("VM jalan", vms.length ? pill(String(vms.length), "info") : "", s.section === "vm" && !s.vm, () => hook.setSection("vm")));
  for (const v of vms) {
    const row = sideRow(vmLabel(v, status!), v.since, s.section === "vm" && s.vm === v.name, () => hook.setSection("vm", v.name));
    row.classList.add("sub");
    row.querySelector(".l")?.setAttribute("data-no-i18n", "");
    rows.push(row);
  }
  rows.push(sideRow("Rekaman", status?.recordings.length ? String(status.recordings.length) : "", s.section === "rekaman", () => hook.setSection("rekaman")));
  el_.replaceChildren(...rows);
}

export function qaView(store: Store, openSettings: () => void): View {
  const sideEl = el("div");
  const { root, body } = viewMain("QA");
  root.classList.add("qa-root");
  body.classList.add("qa-page");
  const head = root.querySelector<HTMLElement>(".vmh")!;
  const hook = useQa(store);
  hook.state.subscribe(() => draw());

  function draw(): void {
    const s = hook.state.value;
    side(hook, s, store, sideEl);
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
      if (!s.status.qa.enabled && s.section !== "playground") {
        out.push(tile("QA Pipeline belum aktif", [el("p", "", "Kartu yang lulus review belum dites di VM. Nyalakan di Orkestrasi › QA."), button("Buka Orkestrasi", openSettings)]));
      }
      if (s.section === "playground") out.push(...playground(hook, s, head));
      else if (s.section === "vm") out.push(...runs(hook, s, head));
      else out.push(...recordings(hook, s, head));
    }
    body.replaceChildren(...out);
  }

  draw();
  return {
    side: sideEl,
    main: root,
    enter: () => hook.enter(currentWorkspace(store)),
    leave: () => hook.leave(),
  };
}
