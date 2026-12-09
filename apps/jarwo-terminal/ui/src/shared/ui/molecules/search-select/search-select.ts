// A select for long lists (a CLI's models can be hundreds): a button showing
// the value that opens a search box over the list. Only one page of matches is
// drawn; the next page is added as the list is scrolled to its end. With
// `free`, what was typed can be used as it is. Views that draw themselves anew
// on every change pass `key`: an open list then stays open, with its search.
import { el } from "../../../helpers/dom";

export interface SearchOption {
  value: string;
  /** Shown beside the value when it differs. */
  label?: string;
}

export interface SearchSelectOptions {
  value: string;
  /** For screen readers, and the button's tip. */
  label: string;
  /** Shown on the button when there is no value. */
  empty: string;
  /** The list, or "loading" while it is asked for. */
  options(): SearchOption[] | "loading";
  change(value: string): void;
  /** Asked when the list opens (to load it). */
  opened?(): void;
  /** What was typed may be picked though it is not listed. */
  free?: boolean;
  /** Stays open across redraws of the same key. */
  key?: string;
  /** Rows drawn at a time. */
  page?: number;
}

/** The list left open when the view drew itself again. */
let kept: { key: string; query: string } | null = null;

export function searchSelect(o: SearchSelectOptions): HTMLElement {
  const page = o.page ?? 40;
  const wrap = el("div", "ssel");
  const button = el("button", "ssel-btn");
  button.type = "button";
  button.setAttribute("aria-label", o.label);
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  button.dataset.tip = o.value || o.label;
  const shown = el("span", o.value ? "ssel-val" : "ssel-val none", o.value || o.empty);
  if (o.value) shown.dataset.noI18n = "";
  button.append(shown, el("span", "ssel-chev"));
  wrap.append(button);

  let pop: HTMLElement | null = null;
  let close = () => {};

  function open(query = ""): void {
    if (pop) return;
    o.opened?.();
    pop = el("div", "ssel-pop");
    const input = el("input", "ssel-q");
    input.value = query;
    input.placeholder = o.free ? "Cari atau ketik nama…" : "Cari…";
    input.spellcheck = false;
    input.setAttribute("aria-label", o.label);
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-expanded", "true");
    const list = el("div", "ssel-list");
    list.setAttribute("role", "listbox");
    list.id = `ssel-${Math.random().toString(36).slice(2, 9)}`;
    input.setAttribute("aria-controls", list.id);
    const count = el("small", "ssel-count");
    pop.append(input, list, count);
    wrap.append(pop);
    wrap.classList.add("open");
    button.setAttribute("aria-expanded", "true");

    let matches: SearchOption[] = [];
    let drawn = 0;
    let at = 0;
    const rows = () => [...list.querySelectorAll<HTMLElement>(".ssel-opt")];
    const mark = (i: number) => {
      const all = rows();
      at = Math.max(0, Math.min(i, all.length - 1));
      all.forEach((r, j) => r.setAttribute("aria-selected", String(j === at)));
      all[at]?.scrollIntoView({ block: "nearest" });
    };
    const row = (value: string, text: HTMLElement[], cls = "") => {
      const r = el("div", `ssel-opt${cls}`);
      r.setAttribute("role", "option");
      r.dataset.value = value;
      r.append(...text);
      r.addEventListener("pointerdown", (e) => e.preventDefault());
      r.addEventListener("click", () => pick(value));
      return r;
    };
    const more = () => {
      const next = matches.slice(drawn, drawn + page);
      for (const m of next) {
        // An option without a value (the default) shows its label instead.
        const text = [m.value ? el("span", "ssel-id no-i18n", m.value) : el("span", "ssel-id ssel-plain", m.label ?? "")];
        if (m.value && m.label && m.label !== m.value) text.push(el("small", "no-i18n", m.label));
        list.append(row(m.value, text, m.value === o.value ? " on" : ""));
      }
      drawn += next.length;
      count.textContent = matches.length > drawn ? `${drawn} dari ${matches.length} · gulir untuk lebih` : matches.length > page ? `${matches.length} pilihan` : "";
    };
    const draw = () => {
      const all = o.options();
      const q = input.value.trim().toLowerCase();
      list.replaceChildren();
      drawn = 0;
      at = 0;
      let typedRow = false;
      if (all === "loading") {
        matches = [];
        list.append(el("p", "ssel-none", "Memuat daftar…"));
      } else {
        matches = q ? all.filter((m) => `${m.value} ${m.label ?? ""}`.toLowerCase().includes(q)) : all;
        const typed = input.value.trim();
        typedRow = o.free === true && !!typed && !all.some((m) => m.value === typed);
        if (typedRow) list.append(row(typed, [el("span", "ssel-id", `Pakai "${typed}"`)], " typed"));
        if (!matches.length && !(o.free && typed)) list.append(el("p", "ssel-none", all.length ? "Tidak ada yang cocok" : o.free ? "Tidak ada daftar; ketik nama lalu Enter" : "Daftar kosong"));
      }
      more();
      // Enter takes the first match; the typed name is one ↑ away.
      mark(typedRow && matches.length ? 1 : 0);
    };
    const pick = (value: string) => {
      close();
      if (value !== o.value) o.change(value);
    };
    list.addEventListener("scroll", () => {
      if (drawn < matches.length && list.scrollTop + list.clientHeight >= list.scrollHeight - 40) more();
    });
    input.addEventListener("input", () => {
      if (o.key) kept = { key: o.key, query: input.value };
      draw();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (at >= rows().length - 1 && drawn < matches.length) more();
        mark(at + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        mark(at - 1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const value = rows()[at]?.dataset.value ?? (o.free ? input.value.trim() : "");
        if (value || o.free) pick(value);
      } else if (e.key === "Escape") {
        e.preventDefault();
        close();
        button.focus();
      }
    });
    const outside = (e: PointerEvent) => {
      // A list whose view was drawn anew only lets go (the new one is open now).
      if (!wrap.isConnected) document.removeEventListener("pointerdown", outside, true);
      else if (!wrap.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside, true);
    close = () => {
      document.removeEventListener("pointerdown", outside, true);
      pop?.remove();
      pop = null;
      wrap.classList.remove("open");
      button.setAttribute("aria-expanded", "false");
      if (wrap.isConnected && o.key && kept?.key === o.key) kept = null;
    };
    if (o.key) kept = { key: o.key, query };
    draw();
    queueMicrotask(() => {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }

  button.addEventListener("click", () => (pop ? close() : open()));
  button.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)) {
      e.preventDefault();
      open(e.key.length === 1 ? e.key : "");
    }
  });
  // Drawn again while open (the list came in, the settings saved): open again.
  if (o.key && kept?.key === o.key) {
    const query = kept.query;
    queueMicrotask(() => {
      if (wrap.isConnected) open(query);
      else if (kept?.key === o.key) kept = null;
    });
  }
  return wrap;
}
