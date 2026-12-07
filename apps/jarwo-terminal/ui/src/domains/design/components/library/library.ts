// The reference library (mockup kanvas-referensi-library.png, B): the pictures
// kept on this PC, filtered by product tag or source, with their tags fixed by
// hand and Jarwo's own examples listed after. Opened from the Inspector's
// Design section; it lies over the canvas until closed.
//
// State and filters: hooks/use-library.ts. This container is the dialog (keys,
// focus, import, paste) and its header and filters; the tiles and the picked
// picture's column are parts/.
import type { Backend } from "@app/backend";
import { el } from "@shared/helpers/dom";
import { useLibrary } from "../../hooks/use-library";
import { BANK } from "../../references/ref-bank";
import { groupOf, matchesLibrary, type ImportPlatform, type LibraryFilters } from "../../references/library-model";
import { TAGS } from "../../references/refs";
import { field } from "../inspector/fields/fields";
import { invalidateLibrary } from "../inspector/sections/reference";
import { icon, ICONS } from "../menus/menus";
import { pictureFromFile, pictureIn } from "../references/picture-drop";
import { GROUP_LABELS, type LibraryCtx, type LibraryHooks } from "./context";
import { libraryImporter, type LibraryImporter } from "./import/library-import";
import { detail } from "./parts/detail";
import { tile } from "./parts/tiles";

export { REF_DRAG, refPicture, type RefDrag } from "./ref-drag";

export function openLibrary(backend: Backend, host: HTMLElement, toast: (t: string) => void, hooks?: LibraryHooks): void {
  host.querySelector(".dl-dim")?.remove();
  const dim = el("div", "dx-dim dl-dim");
  const card = el("div", "dl");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-label", "Pustaka desain");
  const previousFocus = document.activeElement as HTMLElement | null;
  dim.append(card);
  host.append(dim);
  let importer: LibraryImporter | null = null;
  const lib = useLibrary(backend, { loaded: () => { if (!importer) paint(); } });
  const s = lib.s;
  const filter = s.filter;
  const close = () => {
    if (importer?.busy()) return;
    s.disposed = true;
    importer?.destroy();
    dim.remove();
    document.removeEventListener("keydown", esc, true);
    document.removeEventListener("paste", onPaste, true);
    if (previousFocus?.isConnected) previousFocus.focus();
  };
  const ctx: LibraryCtx = { backend, lib, hooks, dim, pictures: new Map(), toast, paint: () => paint(), close };
  // Esc closes the full-size view first, the library only after.
  const esc = (e: KeyboardEvent) => {
    if (e.key === "Tab") {
      const controls = Array.from(card.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href], [tabindex="0"]')).filter((control) => control.getClientRects().length);
      const first = controls[0], last = controls[controls.length - 1];
      if (!card.contains(document.activeElement) || (e.shiftKey && document.activeElement === first) || (!e.shiftKey && document.activeElement === last)) {
        e.preventDefault();
        e.stopPropagation();
        (e.shiftKey ? last : first)?.focus();
      }
      return;
    }
    if (e.key !== "Escape") return;
    e.stopPropagation();
    const shown = dim.querySelector(".dl-lightbox");
    if (shown) shown.remove();
    else if (importer) {
      if (!importer.busy()) finishImport();
    } else close();
  };
  document.addEventListener("keydown", esc, true);
  dim.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    if (e.target === dim) close();
  });
  dim.addEventListener("keydown", (event) => {
    event.stopPropagation();
  });
  for (const type of ["pointerup", "contextmenu", "dblclick", "wheel"]) dim.addEventListener(type, (event) => event.stopPropagation());
  dim.addEventListener("jarwo-reference-dropped", () => (s.dropped = true));

  function finishImport(): void {
    if (importer?.busy()) return;
    importer?.destroy();
    importer = null;
    paint();
    card.querySelector<HTMLInputElement>(".dl-search")?.focus();
  }

  function startImport(files: File[] = []): void {
    if (importer) {
      void importer.addFiles(files);
      return;
    }
    const initial: ImportPlatform = filter.platform === "mobile" || filter.platform === "desktop" ? filter.platform : "unassigned";
    importer = libraryImporter(backend, initial, {
      cancel: finishImport,
      saved: (saved) => {
        invalidateLibrary();
        lib.saved(saved);
      },
      done: finishImport,
    });
    card.classList.add("dl-importing");
    card.replaceChildren(importer.el);
    void importer.addFiles(files);
    card.querySelector<HTMLButtonElement>("button")?.focus();
  }

  const select = <T extends string>(label: string, options: [T, string][], value: T, change: (value: T) => void): HTMLElement => {
    const control = el("select", "vin");
    control.append(...options.map(([key, text]) => new Option(text, key)));
    control.value = value;
    control.dataset.libraryFocus = `filter-${label}`;
    control.addEventListener("change", () => { change(control.value as T); s.limit = 24; s.picked = ""; paint(); });
    const wrapper = field(label, control);
    wrapper.classList.add("dl-field");
    return wrapper;
  };

  function paint(): void {
    if (s.disposed || importer) return;
    const focused = card.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
    const focusKey = focused?.dataset.libraryFocus;
    const selection = focused instanceof HTMLInputElement ? [focused.selectionStart, focused.selectionEnd] : null;
    card.classList.remove("dl-importing");
    const top = el("div", "dl-top");
    const title = el("div", "dl-heading");
    title.append(el("h2", "", "Pustaka desain"), el("p", "", "Simpan dan temukan referensi untuk desain berikutnya."));
    const acts = el("div", "dl-header-actions");
    const add = el("button", "btn pri", "Impor desain");
    add.type = "button";
    add.dataset.libraryFocus = "import";
    add.prepend(icon(ICONS.export));
    add.addEventListener("click", () => startImport());
    const shut = el("button", "dl-icon", "×");
    shut.type = "button";
    shut.title = "Tutup";
    shut.setAttribute("aria-label", "Tutup pustaka");
    shut.addEventListener("click", close);
    acts.append(add, shut);
    top.append(title, acts);

    const platform = el("nav", "dl-platform");
    platform.setAttribute("aria-label", "Kelompok platform");
    for (const key of ["all", "mobile", "desktop", "unassigned"] as const) {
      const button = el("button", filter.platform === key ? "on" : "");
      button.type = "button";
      button.dataset.libraryFocus = `group-${key}`;
      button.setAttribute("aria-pressed", String(filter.platform === key));
      const count = lib.entries().filter((x) => matchesLibrary(x, { ...filter, platform: key, product: "", query: "" })).length;
      if (key === "mobile") button.append(icon("M8 2h8v20H8zM11 18h2"));
      if (key === "desktop") button.append(icon("M3 4h18v13H3zM8 21h8M12 17v4"));
      button.append(el("span", "", GROUP_LABELS[key]), el("span", "dl-count", String(count)));
      button.addEventListener("click", () => { filter.platform = key; s.picked = ""; s.limit = 24; paint(); });
      platform.append(button);
    }
    const toolbar = el("div", "dl-toolbar");
    const search = el("input", "vin dl-search");
    search.placeholder = "Nama desain atau tag";
    search.value = filter.query;
    search.dataset.libraryFocus = "search";
    search.addEventListener("input", () => {
      filter.query = search.value;
      s.limit = 24;
      paintTiles();
    });
    const searchField = field("Cari desain", search);
    searchField.classList.add("dl-field", "dl-search-field");
    toolbar.append(
      searchField,
      select("Kategori", [["", "Semua kategori"], ...TAGS.product.map((p): [string, string] => [p, p[0].toUpperCase() + p.slice(1)])], filter.product, (v) => { filter.product = v; }),
      select<LibraryFilters["source"]>("Sumber", [["all", "Semua sumber"], ["owner", "Pustaka saya"], ["jarwo", "Contoh Jarwo"], ["bank", "Bank referensi"], ["untagged", "Perlu tag"]], filter.source, (v) => { filter.source = v; }),
      select<LibraryFilters["sort"]>("Urutkan", [["recent", "Terbaru"], ["name", "Nama A–Z"]], filter.sort, (v) => { filter.sort = v; }),
    );
    const results = el("div", "dl-results");
    const count = el("b");
    const groupHint = el("span", "dl-hint", filter.platform === "mobile" ? "HP dan tablet" : filter.platform === "desktop" ? "Web dan aplikasi desktop" : "");
    const reset = el("button", "dl-reset", "Reset filter");
    reset.type = "button";
    reset.addEventListener("click", () => {
      lib.resetFilter();
      paint();
    });
    results.append(count, groupHint, reset);
    const layout = el("div", "dl-content");
    const main = el("div", "dl-main");
    const tiles = el("div", "dl-tiles");
    const footer = el("div", "dl-footer");
    const shownCount = el("span");
    const more = el("button", "btn", "Muat lainnya");
    more.type = "button";
    more.addEventListener("click", () => { s.limit += 24; paintTiles(); });
    footer.append(shownCount, more);
    const paintTiles = () => {
      const list = lib.shown();
      count.textContent = filter.platform === "all" ? `${list.length} desain` : `${list.length} desain ${GROUP_LABELS[filter.platform]}`;
      tiles.replaceChildren();
      if (s.loading) tiles.append(el("p", "dl-empty", "Memuat pustaka…"));
      else if (s.loadError) {
        const retry = el("button", "btn", "Coba lagi");
        retry.type = "button";
        retry.addEventListener("click", () => { s.loading = true; paint(); void lib.load(); });
        const error = el("div", "dl-empty");
        error.append(el("b", "", "Pustaka gagal dimuat"), el("p", "", s.loadError), retry);
        tiles.append(error);
      } else if (!list.length) {
        const empty = el("div", "dl-empty");
        const clear = el("button", "btn", "Reset filter");
        clear.type = "button";
        clear.addEventListener("click", () => reset.click());
        empty.append(icon(ICONS.image), el("b", "", "Tidak ada desain yang cocok"), el("p", "", "Coba kata kunci lain atau reset filter."), clear);
        tiles.append(empty);
      }
      if (!s.loading && !s.loadError) for (const x of list.slice(0, s.limit)) tiles.append(tile(ctx, x));
      shownCount.textContent = `Menampilkan ${Math.min(s.limit, list.length)} dari ${list.length} desain`;
      more.hidden = list.length <= s.limit;
      footer.hidden = s.loading || !!s.loadError || !list.length;
    };
    paintTiles();
    main.append(tiles, footer);
    const selected = detail(ctx);
    layout.classList.toggle("has-detail", !!selected);
    layout.append(main, ...(selected ? [selected] : []));
    card.replaceChildren(top);
    if (s.imported.length) {
      const notice = el("div", "dl-success");
      notice.setAttribute("role", "status");
      const text = el("div");
      const mobile = s.imported.filter((x) => ["mobile", "both"].includes(groupOf(x.tags))).length;
      const desktop = s.imported.filter((x) => ["desktop", "both"].includes(groupOf(x.tags))).length;
      text.append(el("b", "", `${s.imported.length} desain ditambahkan ke pustaka`), el("small", "", `${mobile} Mobile · ${desktop} Desktop`));
      notice.append(icon("M9 12l2 2 4-4M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0"), text);
      card.append(notice);
    }
    card.append(platform, toolbar, results, layout);
    if (focused) {
      const target = Array.from(card.querySelectorAll<HTMLElement>("[data-library-focus]")).find((e) => e.dataset.libraryFocus === focusKey) ?? search;
      target.focus();
      if (target instanceof HTMLInputElement && selection && selection[0] !== null && selection[1] !== null) target.setSelectionRange(selection[0], selection[1]);
    }
  }

  // A screenshot pasted while a link waits for one: into the owner's library with the link's tags.
  const onPaste = (e: ClipboardEvent) => {
    if (!dim.isConnected) return document.removeEventListener("paste", onPaste, true);
    const b = BANK.find((x) => x.url === s.arming);
    const pasted = pictureIn(e.clipboardData);
    if (importer) {
      if (pasted) {
        e.preventDefault();
        e.stopImmediatePropagation();
        void importer.addFiles([pasted]);
      }
      return;
    }
    // Not waiting for one: the canvas behind must not take it either (typing in a field still pastes).
    if (!b) {
      if (pasted) {
        e.preventDefault();
        e.stopImmediatePropagation();
        startImport([pasted]);
        return;
      }
      if (!(e.target as HTMLElement | null)?.closest?.("input, textarea")) e.stopImmediatePropagation();
      return;
    }
    const file = pasted;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!file) return toast("No picture on the clipboard: take a screenshot first (Win+Shift+S).");
    s.arming = "";
    void pictureFromFile(file)
      .then((p) => backend.designRefSave({ name: b.name, tags: b.tags, note: `Source: ${b.url} (${b.by})`, image: p.url }))
      .then(() => {
        toast(`Saved to your library: ${b.name}`);
        return lib.load();
      }, (err) => toast(String(err)));
  };
  document.addEventListener("paste", onPaste, true);

  paint();
  void lib.load();
  card.querySelector<HTMLInputElement>(".dl-search")?.focus();
}
