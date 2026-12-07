// "Tempat kerja" in the new-session dialog: the folder itself, or an
// isolated worktree on a new branch. When another agent is busy in the
// folder the worktree is picked for the owner (and says why).
import type { Store } from "@app/state/store";
import type { WorktreePlan } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";
import { worktreesChanged } from "../../hooks/use-worktrees";
import { busyIn, defaultBranch, fileList, setupText } from "../../model/worktree";

export const ICON_BRANCH = "M6 3v12|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a9 9 0 0 1-9 9";
const ICON_FOLDER = "M3 6h6l2 2h10v11H3z";
const ICON_LAYERS = "M12 3l9 5-9 5-9-5z|M3 13l9 5 9-5";
const ICON_WARN = "M12 3l10 18H2z|M12 10v5|M12 18h.01";
const ICON_CHECK = "M5 12l5 5 9-10";

export interface PlacePicker {
  readonly el: HTMLElement;
  /** The workspace folder changed in the dialog. */
  setRoot(root: string): void;
  /** Where the session starts: the folder, or a worktree made now for it. */
  resolve(agentName: string): Promise<string>;
}

export function placePicker(store: Store, root: string, toast: (text: string) => void): PlacePicker {
  const box = el("div", "place");
  let plan: WorktreePlan | null = null;
  let isolated = false;
  let branchEdited = false;
  let editing = false;
  const branch = el("input", "place-in no-i18n");
  branch.spellcheck = false;
  branch.addEventListener("input", () => (branchEdited = true));
  const base = el("select", "place-in no-i18n");
  const copy = el("input", "place-in no-i18n");
  const command = el("input", "place-in no-i18n");
  copy.placeholder = ".env, .env.local";
  command.placeholder = "pnpm install";

  const option = (on: boolean, path: string, title: string, note: string, pick: () => void) => {
    const b = el("button", `place-opt${on ? " on" : ""}`);
    b.type = "button";
    const text = el("span", "t");
    text.append(el("b", "", title), el("small", "", note));
    b.append(icon(path), text, el("span", `radio${on ? " on" : ""}`));
    b.addEventListener("click", pick);
    return b;
  };

  const draw = () => {
    if (!plan?.root) return void box.replaceChildren();
    const head = el("div", "place-h");
    head.append(el("b", "", "Tempat kerja"));
    const busy = busyIn(store.state.sessions, root, (a) => !!store.agent(a)?.shell);
    if (busy) {
      const warn = el("span", "place-warn");
      warn.append(icon(ICON_WARN), el("span", "no-i18n", `${store.agent(busy.agent)?.name ?? "Agen lain"} · ${busy.title}`), el("span", "", "sedang bekerja di folder ini"));
      head.append(warn);
    }
    const opts = el("div", "place-opts");
    opts.append(
      option(!isolated, ICON_FOLDER, "Folder utama", plan.current ? `Langsung di ${plan.current}. Bisa bentrok dengan agen lain.` : "Langsung di branch sekarang. Bisa bentrok dengan agen lain.", () => { isolated = false; draw(); }),
      option(isolated, ICON_LAYERS, "Worktree terisolasi", "Salinan kerja sendiri di branch baru. Agen lain tidak terganggu.", () => { isolated = true; draw(); }),
    );
    box.replaceChildren(head, opts);
    if (!isolated) return;
    const fields = el("div", "place-f");
    const field = (label: string, input: HTMLElement) => {
      const f = el("label", "place-field");
      f.append(el("span", "", label), input);
      return f;
    };
    fields.append(field("Branch baru", branch), field("Dari", base));
    const setup = el("div", "place-setup");
    if (editing) {
      const save = el("button", "btn sm", "Simpan");
      save.type = "button";
      save.addEventListener("click", () => {
        void store.backend.worktreeSetupSave(root, { copy: fileList(copy.value), command: command.value.trim() }).then(
          (saved) => { if (plan) plan.setup = saved; editing = false; draw(); },
          (e) => toast(String(e)),
        );
      });
      setup.classList.add("editing");
      setup.append(field("Salin dari repo", copy), field("Lalu jalankan", command), save);
    } else {
      const words = setupText(plan.setup);
      setup.append(icon(ICON_CHECK), el("span", "", words ? `Setelah dibuat: ${words}` : "Tanpa langkah setup"));
      const change = el("button", "link", "Ubah");
      change.type = "button";
      change.addEventListener("click", () => {
        copy.value = plan?.setup.copy.join(", ") ?? "";
        command.value = plan?.setup.command ?? "";
        editing = true;
        draw();
      });
      setup.append(change);
    }
    box.append(fields, setup, el("p", "place-note no-i18n", plan.folder));
  };

  const load = (next: string) => {
    root = next;
    plan = null;
    box.replaceChildren();
    void store.backend.worktreePlan(root).then((p) => {
      if (next !== root) return;
      plan = p;
      if (!branchEdited) branch.value = defaultBranch("sesi");
      base.replaceChildren(...p.branches.map((b) => Object.assign(el("option", "", b), { value: b, selected: b === p.current })));
      // Another agent busy here: the worktree is the safer default.
      isolated = !!busyIn(store.state.sessions, root, (a) => !!store.agent(a)?.shell);
      draw();
    }, () => box.replaceChildren());
  };
  load(root);

  return {
    el: box,
    setRoot: (next) => { if (next !== root) load(next); },
    resolve: async (agentName) => {
      if (!isolated || !plan?.root) return root;
      const name = branchEdited ? branch.value.trim() : defaultBranch(agentName);
      const wt = await store.backend.worktreeCreate(root, name, base.value);
      worktreesChanged();
      toast(wt.setup === "running" ? `Worktree ${wt.branch} dibuat · menyiapkan: ${plan.setup.command}` : `Worktree ${wt.branch} dibuat`);
      return wt.path;
    },
  };
}
