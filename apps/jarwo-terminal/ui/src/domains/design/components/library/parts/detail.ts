// The picked picture's column: view it, use it as a reference, rename it,
// its platform group, a note for the agent, other tags, delete. Only for a
// picture of the owner's or Jarwo's; otherwise the tiles take the room.
import { el } from "@shared/helpers/dom";
import { tagsForGroup, groupOf } from "../../../references/library-model";
import { tagsText } from "../../../references/refs";
import { field } from "../../inspector/fields/fields";
import { tagEditor, updateItem } from "../../inspector/sections/reference";
import type { LibraryCtx } from "../context";
import { platformPicker } from "../import/library-import";
import { picture, view } from "./tiles";

export function detail(ctx: LibraryCtx): HTMLElement | null {
  const { backend, toast, lib } = ctx;
  const load = () => lib.load();
  const x = lib.pickedItem();
  if (!x) return null;
  const box = el("div", "dl-detail");
  const head = el("div", "dl-detail-head");
  const dismiss = el("button", "dl-icon", "×");
  dismiss.type = "button";
  dismiss.title = "Tutup detail";
  dismiss.setAttribute("aria-label", dismiss.title);
  dismiss.addEventListener("click", () => { lib.s.picked = ""; ctx.paint(); });
  head.append(el("b", "no-i18n", x.name), dismiss);
  box.append(head);
  if (x.source === "jarwo") {
    box.append(el("p", "dwp-note", "Jarwo's own screen that passes kanvas_nilai. Shown here as an example only: agents are no longer sent it, because every design came out looking like it."), el("p", "dwp-note", tagsText(x.tags)));
    return box;
  }
  const name = el("input", "vin");
  name.value = x.name;
  name.dataset.libraryFocus = "detail-name";
  name.addEventListener("keydown", (e) => e.stopPropagation());
  name.addEventListener("change", () => void updateItem({ backend, toast }, x.id, { name: name.value.trim() || x.name }).then(load));
  const note = el("textarea", "vin");
  note.rows = 2;
  note.placeholder = "Note for the agent (optional)";
  note.value = x.note ?? "";
  note.dataset.libraryFocus = "detail-note";
  note.addEventListener("keydown", (e) => e.stopPropagation());
  note.addEventListener("change", () => void updateItem({ backend, toast }, x.id, { note: note.value.trim() }).then(load));
  const shot = el("button", "dl-preview");
  shot.type = "button";
  shot.title = "View full size";
  picture(ctx, x, shot);
  shot.addEventListener("click", () => void backend.designRefImage(x.id).then((u) => view(ctx, u, x.name), (e) => toast(String(e))));
  const acts = el("div", "dwp-two");
  const look = el("button", "btn", "View");
  look.type = "button";
  look.addEventListener("click", () => shot.click());
  const use = el("button", "btn", "Use as reference");
  use.type = "button";
  use.disabled = !ctx.hooks;
  use.addEventListener("click", () => {
    ctx.hooks?.use({ name: x.name, note: x.note, id: x.id });
    ctx.close();
  });
  acts.append(look, use);
  box.prepend(shot, acts);
  const remove = el("button", "btn dl-remove", "Delete from library");
  remove.type = "button";
  remove.addEventListener("click", () => void backend.designRefRemove(x.id).then(() => {
    lib.s.picked = "";
    return load();
  }, (e) => toast(String(e))));
  const platform = field("Kelompok platform", platformPicker(groupOf(x.tags), (group) => {
    void updateItem({ backend, toast }, x.id, { tags: tagsForGroup(group, x.tags) }).then(load);
  }, true));
  platform.classList.add("dl-field");
  const advanced = el("details", "dl-advanced");
  advanced.append(el("summary", "", "Tag lainnya"), tagEditor(x, (patch) => void updateItem({ backend, toast }, x.id, patch).then(load)));
  const named = field("Nama desain", name);
  named.classList.add("dl-field");
  const noted = field("Catatan untuk agen", note);
  noted.classList.add("dl-field");
  box.append(named, platform, noted, advanced, remove);
  return box;
}
