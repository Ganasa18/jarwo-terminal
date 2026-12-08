// The viewer's top: the file (folder dimmed, name bold) and who changed it,
// Edit di Kode and the state badge; then File / Diff view, Blame, History
// and the ✓ that keeps the file in the commit. It wraps onto two rows when
// the pane is narrow.
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";
import type { DiffView } from "../../../hooks/use-diff-view";
import type { ViewerCtx, ViewerInput } from "../context";
import { segment, tool } from "./controls";

const FILE = "M6 3h9l4 4v14H6z|M14 3v5h5";
const CODE = "M8 6l-6 6 6 6|M16 6l6 6-6 6";
const EDIT = "M4 20h4L19 9l-4-4L4 16z|M13 7l4 4";
const BLAME = "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z|M4 21a8 8 0 0 1 16 0";
const HISTORY = "M3 12a9 9 0 1 0 3-6.7|M3 4v4h4|M12 7v5l3 2";
const CHECK = "M5 12l5 5 9-10";
const PLUS = "M12 5v14|M5 12h14";
const COMMIT = "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z|M2 12h6|M16 12h6";

/** Opens the file in Kode, at the first changed line (app/bootstrap.ts listens). */
function editInKode(input: ViewerInput, line: number): void {
  const path = `${input.root.replace(/[\\/]+$/, "")}/${input.path}`;
  window.dispatchEvent(new CustomEvent("jarwo-open-file", { detail: { path, line: line || undefined } }));
}

export function headRow(ctx: ViewerCtx, input: ViewerInput, v: DiffView, line: number): HTMLElement[] {
  const { view } = ctx;
  const cut = input.path.lastIndexOf("/");
  const path = el("div", "dv-path no-i18n");
  path.title = input.path;
  const dir = el("span", "dir");
  dir.append(el("bdi", "", cut >= 0 ? input.path.slice(0, cut + 1) : ""));
  path.append(icon(FILE), dir, el("b", "", input.path.slice(cut + 1)));
  if (input.who) path.append(input.who);
  const badge = el("span", `dv-badge${input.commit ? " commit no-i18n" : ""}`);
  if (input.commit) badge.append(icon(COMMIT));
  badge.append(el("span", "", input.badge));
  const left = el("div", "dv-file");
  left.append(path, tool(EDIT, "Edit di Kode", () => editInKode(input, line), { cls: "dv-edit", title: "Buka file ini di Kode, di baris yang berubah" }), badge);

  const right = el("div", "dv-tools");
  right.append(segment([
    { label: "Lihat file", path: FILE, on: v.look === "file", run: () => view.setLook("file") },
    { label: "Lihat diff", path: CODE, on: v.look === "diff", run: () => view.setLook("diff") },
  ]));
  const pastNote = "Blame membaca file yang sekarang, bukan commit lama";
  right.append(
    tool(BLAME, "Blame", () => view.toggleBlame(), { on: v.blame && v.look === "file", off: !input.tools || !!v.past, title: v.past ? pastNote : "Siapa terakhir mengubah tiap baris" }),
    tool(HISTORY, "Riwayat", () => view.toggleHistory(), { on: v.history, off: !input.tools, title: "Commit yang pernah mengubah file ini" }),
  );
  if (input.include) {
    const on = input.include.on;
    right.append(tool(on ? CHECK : PLUS, "", input.include.toggle, { on, cls: "dv-include", title: on ? "Ikut di commit · klik untuk melepas" : "Tidak ikut di commit · klik untuk mengikutkan" }));
  }
  return [left, right];
}
