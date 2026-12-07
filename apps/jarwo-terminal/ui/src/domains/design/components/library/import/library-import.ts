import type { Backend } from "@app/backend";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "../../menus/menus";
import { newId } from "../../../model/document";
import { field } from "../../inspector/fields/fields";
import { pictureFromFile } from "../../references/picture-drop";
import { TAGS, type LibraryItem } from "../../../references/refs";
import { groupOf, tagsForGroup, saveLibraryImports, type ImportPlatform, type LibraryImport } from "../../../references/library-model";

export function platformPicker(
  value: ImportPlatform,
  change: (group: ImportPlatform) => void,
  unassigned = false,
): HTMLElement {
  const group = el("div", "dl-platform-picker");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", "Kelompok platform");
  const choices: [ImportPlatform, string][] = [["mobile", "Mobile"], ["desktop", "Desktop"], ["both", "Keduanya"]];
  if (unassigned) choices.push(["unassigned", "Belum dikelompokkan"]);
  for (const [key, label] of choices) {
    const button = el("button", value === key ? "on" : "", label);
    button.type = "button";
    button.dataset.libraryFocus = `platform-${key}`;
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(value === key));
    button.tabIndex = value === key || (value === "unassigned" && key === "mobile" && !unassigned) ? 0 : -1;
    button.addEventListener("click", () => {
      group.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
        const on = b === button;
        b.classList.toggle("on", on);
        b.setAttribute("aria-checked", String(on));
        b.tabIndex = on ? 0 : -1;
      });
      change(key);
    });
    group.append(button);
  }
  group.addEventListener("keydown", (event) => {
    const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>("button"));
    const at = buttons.indexOf(event.target as HTMLButtonElement);
    if (at < 0 || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    const next = buttons[(at + step + buttons.length) % buttons.length];
    next.click();
    next.focus();
  });
  return group;
}

export interface LibraryImporter {
  el: HTMLElement;
  busy(): boolean;
  addFiles(files: File[]): Promise<void>;
  destroy(): void;
}

export function libraryImporter(
  backend: Backend,
  initial: ImportPlatform,
  hooks: { cancel(): void; saved(items: LibraryItem[]): void; done(): void },
): LibraryImporter {
  const root = el("div", "dli");
  const heading = el("div", "dli-heading");
  heading.append(el("h2", "", "Impor desain ke pustaka"), el("p", "", "Periksa gambar, lalu pilih kelompok Mobile atau Desktop."));
  const input = el("input");
  input.type = "file";
  input.multiple = true;
  input.accept = "image/png,image/jpeg,image/webp";
  input.hidden = true;
  const add = el("button", "btn", "Tambah gambar");
  add.type = "button";
  add.addEventListener("click", () => input.click());
  const drop = el("div", "dli-drop");
  const description = el("div");
  description.append(el("b", "", "Seret gambar ke sini atau pilih file"), el("p", "", "PNG, JPG, WebP · Bisa beberapa gambar sekaligus"));
  drop.append(icon(ICONS.image), description, add, input);
  const status = el("div", "dli-status");
  status.setAttribute("role", "status");
  const rows = el("div", "dli-rows");
  const foot = el("div", "dli-foot");
  const cancel = el("button", "btn", "Batal");
  cancel.type = "button";
  cancel.addEventListener("click", hooks.cancel);
  const save = el("button", "btn pri", "Impor desain");
  save.type = "button";
  const actions = el("div", "dli-actions");
  actions.append(cancel, save);
  foot.append(el("p", "", "Keduanya menempatkan gambar di Mobile dan Desktop."), actions);
  root.append(heading, drop, status, rows, foot);

  const drafts: LibraryImport[] = [];
  let saving = false;
  let active = true;

  const paint = () => {
    if (!active) return;
    const focused = root.contains(document.activeElement) ? document.activeElement as HTMLInputElement : null;
    const focusId = focused?.dataset.draft;
    const focusKey = focused?.dataset.libraryFocus;
    const caret = focused?.selectionStart;
    const pending = drafts.filter((d) => d.image && d.state !== "saved" && d.state !== "saving");
    const reading = drafts.filter((d) => d.state === "reading").length;
    const saved = drafts.filter((d) => d.state === "saved").length;
    status.textContent = saving ? "Menyimpan gambar ke pustaka…" : reading ? `Membaca ${reading} gambar…` :
      saved ? `${saved} desain ditambahkan ke pustaka` : `${pending.length} gambar siap diimpor`;
    rows.replaceChildren(...drafts.map(row));
    save.textContent = saving ? "Mengimpor…" : `Impor ${pending.length} desain`;
    save.disabled = saving || !pending.length || !!reading;
    add.disabled = saving;
    input.disabled = saving;
    cancel.disabled = saving;
    cancel.textContent = saved ? "Kembali ke pustaka" : "Batal";
    if (focusId) {
      const next = Array.from(rows.querySelectorAll<HTMLElement>("[data-draft]")).find((e) => e.dataset.draft === focusId && e.dataset.libraryFocus === focusKey);
      next?.focus();
      if (next instanceof HTMLInputElement && caret !== null && caret !== undefined) next.setSelectionRange(caret, caret);
    }
  };

  const row = (draft: LibraryImport): HTMLElement => {
    const box = el("div", `dli-row ${draft.state}`);
    const preview = el("div", "dli-preview");
    if (draft.image) {
      const img = el("img");
      img.src = draft.image;
      img.alt = draft.name;
      preview.append(img);
    } else preview.append(icon(ICONS.image));
    const content = el("div", "dli-content");
    const title = el("div", "dli-file");
    title.append(el("b", "no-i18n", draft.filename));
    const remove = el("button", "dl-icon");
    remove.type = "button";
    remove.dataset.draft = draft.id;
    remove.dataset.libraryFocus = "remove";
    remove.title = "Hapus dari antrean impor";
    remove.setAttribute("aria-label", remove.title);
    remove.textContent = "×";
    remove.disabled = saving || draft.state === "saved";
    remove.addEventListener("click", () => {
      drafts.splice(drafts.indexOf(draft), 1);
      paint();
    });
    title.append(remove);
    const fields = el("div", "dli-fields");
    const name = el("input", "vin");
    name.value = draft.name;
    name.maxLength = 120;
    name.dataset.draft = draft.id;
    name.dataset.libraryFocus = "name";
    name.addEventListener("input", () => { draft.name = name.value; });
    const nameField = field("Nama desain", name);
    nameField.classList.add("dl-field");
    const picker = platformPicker(groupOf(draft.tags), (group) => {
      draft.tags = tagsForGroup(group, draft.tags);
      if (draft.error === "Pilih kelompok platform.") {
        draft.error = "";
        draft.state = "ready";
        box.classList.remove("error");
        content.querySelector(".dli-error")?.remove();
      }
    });
    const platform = field("Kelompok platform", picker);
    picker.querySelectorAll<HTMLButtonElement>("button").forEach((button) => { button.dataset.draft = draft.id; });
    platform.classList.add("dl-field");
    const category = el("select", "vin");
    category.append(new Option("Tanpa kategori", ""), ...TAGS.product.map((value) => new Option(value[0].toUpperCase() + value.slice(1), value)));
    category.value = draft.tags.product?.[0] ?? "";
    category.dataset.draft = draft.id;
    category.dataset.libraryFocus = "category";
    category.addEventListener("change", () => {
      if (category.value) draft.tags.product = [category.value];
      else delete draft.tags.product;
    });
    const product = field("Kategori", category);
    product.classList.add("dl-field");
    fields.append(nameField, platform, product);
    if (saving || draft.state === "saved") {
      name.disabled = true;
      category.disabled = true;
      picker.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.disabled = true; });
    }
    content.append(title, fields);
    if (draft.error) {
      const error = el("p", "dli-error", draft.error);
      error.setAttribute("role", "alert");
      content.append(error);
    }
    if (draft.state === "saved") content.append(el("small", "dli-saved", "Tersimpan di pustaka"));
    box.append(preview, content);
    return box;
  };

  const addFiles = async (files: File[]): Promise<void> => {
    if (saving || !active) return;
    const added = files.map((file) => ({
      file,
      draft: {
        id: newId(), filename: file.name || "Gambar dari clipboard", name: file.name.replace(/\.[^.]+$/, "").trim().slice(0, 120) || "Gambar dari clipboard",
        tags: tagsForGroup(initial), state: "reading" as LibraryImport["state"], error: "",
      } as LibraryImport,
    }));
    drafts.push(...added.map((x) => x.draft));
    paint();
    for (const { file, draft } of added) {
      try {
        const mime = /^image\/(png|jpeg|webp)$/.test(file.type) ? file.type : !file.type ? ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" } as Record<string, string>)[file.name.split(".").pop()?.toLowerCase() ?? ""] : "";
        if (!mime) throw new Error("Pilih gambar PNG, JPG, atau WebP.");
        const picture = await pictureFromFile(file.type ? file : new File([file], file.name, { type: mime }));
        draft.image = picture.url;
        draft.state = "ready";
      } catch (error) {
        draft.state = "error";
        draft.error = error instanceof Error ? error.message : String(error);
      }
      if (!active) return;
      paint();
    }
  };

  input.addEventListener("change", () => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    void addFiles(files);
  });
  drop.addEventListener("dragover", (event) => { event.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    event.stopPropagation();
    drop.classList.remove("over");
    void addFiles(Array.from(event.dataTransfer?.files ?? []));
  });
  save.addEventListener("click", () => {
    if (saving) return;
    for (const draft of drafts.filter((d) => d.image && d.state !== "saved" && groupOf(d.tags) === "unassigned")) {
      draft.state = "error";
      draft.error = "Pilih kelompok platform.";
    }
    saving = true;
    paint();
    void saveLibraryImports(drafts.filter((d) => groupOf(d.tags) !== "unassigned"), backend.designRefSave, paint).then((saved) => {
      if (saved.length) hooks.saved(saved);
      saving = false;
      paint();
      if (drafts.length && drafts.every((d) => d.state === "saved")) hooks.done();
    });
  });

  paint();
  return { el: root, busy: () => saving, addFiles, destroy: () => { active = false; } };
}
