// "Tambah workspace": the folder dialog, then — when the folder is not a repo
// but holds several — how to add it: as a parent folder (one agent session
// works across the repos; each stays listed under it) or each repo alone.
// Repos left unticked stay out of the sidebar and of the agent's sight.
import type { Store } from "@app/state/store";
import type { FolderScan, Workspace } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { Modal } from "@shared/ui/organisms/modal/modal";

const INFO = "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z|M12 11v5|M12 8h.01";
const REPO = "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z|M5 17a3 3 0 0 1 3-3h11";
const CHECK = "M5 12l5 5 9-10";
/** A repo untouched this long is left unticked at first. */
const STALE_DAYS = 180;

/** The folder dialog; the list of workspaces after it (null: cancelled). */
export async function addFolder(modal: Modal, store: Store, toast: (text: string) => void): Promise<Workspace[] | null> {
  try {
    const picked = await store.backend.pickFolder();
    if (!picked) return null;
    if (picked.workspaces) {
      store.update((s) => (s.workspaces = picked.workspaces!));
      return picked.workspaces;
    }
    return picked.scan ? await chooseRepos(modal, store, picked.scan, toast) : null;
  } catch (e) {
    toast(String(e));
    return null;
  }
}

function chooseRepos(modal: Modal, store: Store, scan: FolderScan, toast: (text: string) => void): Promise<Workspace[] | null> {
  return new Promise((done) => {
    let mode: "parent" | "each" = "parent";
    const picked = new Set(scan.repos.filter((r) => (r.idle_days ?? 0) < STALE_DAYS).map((r) => r.name));
    const box = el("div", "dlg add-folder");
    const body = el("div", "af-body");
    const add = el("button", "btn pri");
    add.type = "button";
    const cancel = el("button", "btn ghost", "Batal");
    cancel.type = "button";
    cancel.addEventListener("click", () => {
      modal.close();
      done(null);
    });
    add.addEventListener("click", () => {
      add.disabled = true;
      void store.backend.workspaceAdd(scan.path, mode, scan.repos.map((r) => r.name).filter((n) => picked.has(n))).then((list) => {
        store.update((s) => (s.workspaces = list));
        modal.close();
        done(list);
      }, (e) => {
        add.disabled = false;
        toast(String(e));
      });
    });

    const option = (value: "parent" | "each", title: string, note: string, recommended = false) => {
      const b = el("button", `af-opt${mode === value ? " on" : ""}`);
      b.type = "button";
      const text = el("span", "t");
      text.append(el("b", "", title), el("small", "", note));
      b.append(el("span", `radio${mode === value ? " on" : ""}`), text);
      if (recommended) b.append(el("span", "af-rec", "disarankan"));
      b.addEventListener("click", () => {
        mode = value;
        draw();
      });
      return b;
    };

    const draw = () => {
      const path = el("div", "af-path");
      path.append(icon(ICONS.folder), el("span", "no-i18n", scan.path));
      const found = el("div", "af-found");
      const words = el("div", "");
      words.append(el("b", "", `Folder ini berisi ${scan.repos.length} repo git`), el("small", "", "Bukan repo sendiri. Pilih cara memakainya."));
      found.append(icon(INFO), words);
      const opts = el("div", "af-opts");
      opts.append(
        option("parent", "Sebagai folder induk", "Satu sesi agen bisa bekerja di semua repo sekaligus. Tiap repo tetap terlihat di bawahnya, dengan branch dan perubahannya.", true),
        option("each", "Tiap repo jadi workspace sendiri", "Seperti biasa: satu sesi per repo."),
      );
      const list = el("div", "af-repos");
      for (const r of scan.repos) {
        const row = el("button", `af-repo${picked.has(r.name) ? " on" : ""}`);
        row.type = "button";
        row.title = r.path;
        const tick = el("span", `af-check${picked.has(r.name) ? " on" : ""}`);
        if (picked.has(r.name)) tick.append(icon(CHECK));
        // What it is (data) and how it stands (words), apart: the words are translated.
        const note = el("small", "");
        if ((r.idle_days ?? 0) >= STALE_DAYS) note.append(el("span", "", `tidak disentuh ${r.idle_days} hari`));
        else {
          if (r.kind) note.append(el("span", "no-i18n", `${r.kind} · `));
          note.append(el("span", "", r.changes ? `${r.changes} file berubah` : "bersih"));
        }
        row.append(tick, icon(REPO), el("b", "no-i18n", r.name), el("span", "chip no-i18n", r.branch || "—"), note);
        row.addEventListener("click", () => {
          if (picked.has(r.name)) picked.delete(r.name);
          else picked.add(r.name);
          draw();
        });
        list.append(row);
      }
      body.replaceChildren(path, found, opts, el("div", "af-label", "Repo di dalamnya"), list);
      add.disabled = !picked.size;
      add.textContent = mode === "parent" ? "Tambah folder induk" : `Tambah ${picked.size} workspace`;
    };

    const head = el("div", "dh");
    head.append(el("b", "", "Tambah workspace"));
    const foot = el("div", "df");
    foot.append(el("span", "sp", "Repo yang tidak dicentang tidak dilihat agen dan tidak muncul di sidebar."), cancel, add);
    box.append(head, body, foot);
    draw();
    modal.open(box);
  });
}
