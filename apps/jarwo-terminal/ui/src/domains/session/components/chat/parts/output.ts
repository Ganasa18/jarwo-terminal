import type { OutputHandle, OutputPage, OutputSelection } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import type { ThreadCtx } from "./messages";

export function outputControls(ctx: ThreadCtx, artifact: OutputHandle, detail: HTMLElement): HTMLElement {
  const id = ctx.session()?.id;
  const bar = el("form", "tool-output");
  const mode = el("select");
  mode.setAttribute("aria-label", t("Pilih bagian hasil"));
  for (const [value, label] of [["find", "Cari teks"], ["line", "Baris"], ["pointer", "Kolom JSON"]]) {
    const option = el("option", "", t(label));
    option.value = value;
    mode.append(option);
  }
  const field = el("input");
  field.maxLength = 256;
  field.autocomplete = "off";
  field.spellcheck = false;
  const button = (title: string) => {
    const b = el("button", "", t(title));
    b.type = "button";
    return b;
  };
  const read = button("Buka hasil");
  read.type = "submit";
  const next = button("Lanjut");
  const match = button("Temuan berikutnya");
  const status = el("small", "no-i18n");
  status.setAttribute("role", "status");
  let page: OutputPage | undefined;
  let generation = 0;
  const reset = () => {
    generation++;
    page = undefined;
    next.hidden = match.hidden = true;
    read.disabled = false;
    field.placeholder = mode.value === "line" ? "12-30" : mode.value === "pointer" ? "/tests/0" : t("Kosongkan untuk membaca dari awal");
    field.setAttribute("aria-label", field.placeholder);
    status.textContent = artifact.bytes + " B";
  };
  const load = async (offset: number) => {
    if (!id || read.disabled || ctx.session()?.id !== id) return;
    const value = field.value.trim();
    const query: OutputSelection = { offset };
    if (mode.value === "line") {
      const lines = /^([1-9]\d*)(?:-([1-9]\d*))?$/.exec(value);
      if (!lines || Number(lines[2] ?? lines[1]) < Number(lines[1])) {
        status.textContent = t("Gunakan nomor atau rentang baris");
        return;
      }
      query.line = Number(lines[1]);
      query.end_line = Number(lines[2] ?? lines[1]);
    } else if (mode.value === "pointer") {
      query.pointer = value;
    } else if (value) query.find = value;
    const ticket = ++generation;
    read.disabled = true;
    try {
      const result = await ctx.store.backend.toolOutput(id, artifact, query);
      if (generation !== ticket || ctx.session()?.id !== id || !bar.isConnected) return;
      page = result;
      detail.textContent = result.text;
      detail.scrollTop = 0;
      const end = result.offset + new TextEncoder().encode(result.text).length;
      status.textContent = (result.partial ? t("Cuplikan") + " · " : "") + end + " / " + result.bytes + " B";
      next.hidden = result.next_offset === null;
      match.hidden = result.next_match === null;
    } catch (error) {
      if (generation === ticket) {
        page = undefined;
        next.hidden = match.hidden = true;
        detail.textContent = "";
        status.textContent = String(error);
      }
    } finally {
      if (generation === ticket) read.disabled = false;
    }
  };
  bar.addEventListener("submit", (event) => { event.preventDefault(); void load(0); });
  field.addEventListener("input", reset);
  mode.addEventListener("change", () => { field.value = ""; reset(); field.focus(); });
  next.addEventListener("click", () => { if (page?.next_offset != null) void load(page.next_offset); });
  match.addEventListener("click", () => { if (page?.next_match != null) void load(page.next_match); });
  reset();
  bar.append(mode, field, read, next, match, status);
  return bar;
}
