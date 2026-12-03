// The reference library (mockup kanvas-referensi-library.png, B): the pictures
// kept on this PC, filtered by product tag or source, with their tags fixed by
// hand and Jarwo's own examples listed after. Opened from the Inspector's
// Design section; it lies over the canvas until closed.
import type { Backend } from "./api";
import { el } from "./dom";
import { tagEditor, updateItem, invalidateLibrary } from "./draw-props-ref";
import { BUILT_IN, TAGS, tagsText, type LibraryItem } from "./draw-refs";
import { BANK, type BankLink } from "./draw-ref-bank";
import { pictureFromFile, pictureIn } from "./draw-picture-in";
import { field } from "./draw-props-ui";
import { groupOf, matchesLibrary, tagsForGroup, type ImportPlatform, type LibraryFilters, type LibraryEntry } from "./draw-library-model";
import { libraryImporter, platformPicker, type LibraryImporter } from "./draw-library-import";
import { icon, ICONS } from "./draw-menus";

/** One tile: a picture of the owner's, Jarwo's, the bank's, or a bank link without one. */
interface Entry extends LibraryEntry {
  id: string;
  name: string;
  tags: LibraryItem["tags"];
  source: "owner" | "jarwo" | "bank";
  note?: string;
  item?: LibraryItem;
  link?: BankLink;
}

/** What a library tile carries when dragged onto the canvas. */
export const REF_DRAG = "application/x-jarwo-reference";
export interface RefDrag {
  name: string;
  note?: string;
  /** A picture in the owner's library … */
  id?: string;
  /** … or a file shipped with Buddy. */
  file?: string;
}

/** The dragged picture as a data: URL. */
export async function refPicture(backend: Backend, d: RefDrag): Promise<string> {
  if (d.id) return backend.designRefImage(d.id);
  const blob = await (await fetch(`/${d.file}`)).blob();
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(blob);
  });
}

export interface LibraryHooks {
  /** Put this picture on the canvas as a reference (centre of the view). */
  use(d: RefDrag): void;
}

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
  const close = () => {
    if (importer?.busy()) return;
    disposed = true;
    importer?.destroy();
    dim.remove();
    document.removeEventListener("keydown", esc, true);
    document.removeEventListener("paste", onPaste, true);
    if (previousFocus?.isConnected) previousFocus.focus();
  };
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
  let items: LibraryItem[] = [];
  const filter: LibraryFilters = { platform: "all", product: "", source: "owner", query: "", sort: "recent" };
  let picked = "";
  let importer: LibraryImporter | null = null;
  let disposed = false;
  let loading = true;
  let loadError = "";
  let readId = 0;
  let limit = 24;
  let imported: LibraryItem[] = [];
  const pictures = new Map<string, string>();
  const builtIn: LibraryItem[] = BUILT_IN.map(({ file: _file, ...rest }) => rest);
  const untagged = (x: LibraryItem) => x.source === "owner" && !Object.keys(x.tags ?? {}).length;

  const load = async () => {
    const current = ++readId;
    try {
      const list = await backend.designRefs();
      if (disposed || current !== readId) return;
      items = list.map((x) => ({ ...x, source: "owner" as const }));
      if (loading && !items.length) filter.source = "all";
      loadError = "";
    } catch (error) {
      if (disposed || current !== readId) return;
      loadError = String(error);
    }
    loading = false;
    if (!importer) paint();
  };

  const entries = (): Entry[] => [
    ...[...items].reverse().map((x) => ({ id: x.id, name: x.name, tags: x.tags, source: "owner" as const, note: x.note, item: x })),
    ...builtIn.map((x) => ({ id: x.id, name: x.name, tags: x.tags, source: "jarwo" as const, item: x })),
    // Bank pictures first, then links.
    ...[...BANK].sort((a, b) => Number(!!b.file) - Number(!!a.file)).map((b) => ({ id: b.url + (b.file ?? ""), name: b.name, tags: b.tags, source: "bank" as const, link: b, author: b.by })),
  ];

  const shown = (): Entry[] => {
    const list = entries().filter((x) => matchesLibrary(x, filter));
    return filter.sort === "name" ? list.sort((a, b) => a.name.localeCompare(b.name)) : list;
  };

  const picture = (x: LibraryItem, into: HTMLElement) => {
    const show = (url: string) => {
      const img = el("img");
      img.src = url;
      img.alt = "";
      img.draggable = false;
      into.replaceChildren(img);
    };
    const have = pictures.get(x.id);
    if (have) return show(have);
    const file = BUILT_IN.find((b) => b.id === x.id)?.file;
    const url = file ? Promise.resolve(`/${file}`) : backend.designRefImage(x.id);
    void url.then((u) => {
      pictures.set(x.id, u);
      show(u);
    }, () => undefined);
  };

  /** Dragged out: the dialog fades and lets the drop reach the canvas below. */
  const draggable = (t: HTMLElement, d: RefDrag) => {
    t.draggable = true;
    t.title = "Drag onto the canvas to use as a reference · double-click to view";
    t.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData(REF_DRAG, JSON.stringify(d));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
      window.setTimeout(() => dim.classList.add("dl-dragging"));
    });
    t.addEventListener("dragend", () => {
      dim.classList.remove("dl-dragging");
      if (dropped) close();
    });
  };
  let dropped = false;
  dim.addEventListener("jarwo-reference-dropped", () => (dropped = true));

  /** The picture at full size over everything; Esc or a click closes it. */
  const view = (url: string, title: string) => {
    const box = el("div", "dl-lightbox");
    const img = el("img");
    img.src = url;
    img.alt = title;
    box.append(img, el("span", "", `${title} · Esc to close`));
    const shut = () => box.remove();
    box.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      shut();
    });
    dim.append(box);
  };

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
        readId++;
        items.push(...saved);
        imported.push(...saved);
        invalidateLibrary();
        filter.source = "owner";
        filter.sort = "recent";
        filter.query = "";
        filter.product = "";
        limit = 24;
        loading = false;
        loadError = "";
        if (filter.platform === "unassigned") filter.platform = "all";
        void load();
      },
      done: finishImport,
    });
    card.classList.add("dl-importing");
    card.replaceChildren(importer.el);
    void importer.addFiles(files);
    card.querySelector<HTMLButtonElement>("button")?.focus();
  }

  const groupLabels = { all: "Semua", mobile: "Mobile", desktop: "Desktop", unassigned: "Belum dikelompokkan", both: "Mobile + Desktop" };
  const select = <T extends string>(label: string, options: [T, string][], value: T, change: (value: T) => void): HTMLElement => {
    const control = el("select", "vin");
    control.append(...options.map(([key, text]) => new Option(text, key)));
    control.value = value;
    control.dataset.libraryFocus = `filter-${label}`;
    control.addEventListener("change", () => { change(control.value as T); limit = 24; picked = ""; paint(); });
    const wrapper = field(label, control);
    wrapper.classList.add("dl-field");
    return wrapper;
  };

  const paint = () => {
    if (disposed || importer) return;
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
      const count = entries().filter((x) => matchesLibrary(x, { ...filter, platform: key, product: "", query: "" })).length;
      if (key === "mobile") button.append(icon("M8 2h8v20H8zM11 18h2"));
      if (key === "desktop") button.append(icon("M3 4h18v13H3zM8 21h8M12 17v4"));
      button.append(el("span", "", groupLabels[key]), el("span", "dl-count", String(count)));
      button.addEventListener("click", () => { filter.platform = key; picked = ""; limit = 24; paint(); });
      platform.append(button);
    }
    const toolbar = el("div", "dl-toolbar");
    const search = el("input", "vin dl-search");
    search.placeholder = "Nama desain atau tag";
    search.value = filter.query;
    search.dataset.libraryFocus = "search";
    search.addEventListener("input", () => {
      filter.query = search.value;
      limit = 24;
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
      Object.assign(filter, { platform: "all", product: "", query: "", source: "all", sort: "recent" });
      limit = 24;
      picked = "";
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
    more.addEventListener("click", () => { limit += 24; paintTiles(); });
    footer.append(shownCount, more);
    const paintTiles = () => {
      const list = shown();
      count.textContent = filter.platform === "all" ? `${list.length} desain` : `${list.length} desain ${groupLabels[filter.platform]}`;
      tiles.replaceChildren();
      if (loading) tiles.append(el("p", "dl-empty", "Memuat pustaka…"));
      else if (loadError) {
        const retry = el("button", "btn", "Coba lagi");
        retry.type = "button";
        retry.addEventListener("click", () => { loading = true; paint(); void load(); });
        const error = el("div", "dl-empty");
        error.append(el("b", "", "Pustaka gagal dimuat"), el("p", "", loadError), retry);
        tiles.append(error);
      } else if (!list.length) {
        const empty = el("div", "dl-empty");
        const clear = el("button", "btn", "Reset filter");
        clear.type = "button";
        clear.addEventListener("click", () => reset.click());
        empty.append(icon(ICONS.image), el("b", "", "Tidak ada desain yang cocok"), el("p", "", "Coba kata kunci lain atau reset filter."), clear);
        tiles.append(empty);
      }
      if (!loading && !loadError) for (const x of list.slice(0, limit)) tiles.append(x.link ? (x.link.file ? bankPicture(x.link) : bankLink(x.link)) : ownTile(x));
      shownCount.textContent = `Menampilkan ${Math.min(limit, list.length)} dari ${list.length} desain`;
      more.hidden = list.length <= limit;
      footer.hidden = loading || !!loadError || !list.length;
    };
    paintTiles();
    main.append(tiles, footer);
    const selected = detail();
    layout.classList.toggle("has-detail", !!selected);
    layout.append(main, ...(selected ? [selected] : []));
    card.replaceChildren(top);
    if (imported.length) {
      const notice = el("div", "dl-success");
      notice.setAttribute("role", "status");
      const text = el("div");
      const mobile = imported.filter((x) => ["mobile", "both"].includes(groupOf(x.tags))).length;
      const desktop = imported.filter((x) => ["desktop", "both"].includes(groupOf(x.tags))).length;
      text.append(el("b", "", `${imported.length} desain ditambahkan ke pustaka`), el("small", "", `${mobile} Mobile · ${desktop} Desktop`));
      notice.append(icon("M9 12l2 2 4-4M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0"), text);
      card.append(notice);
    }
    card.append(platform, toolbar, results, layout);
    if (focused) {
      const target = Array.from(card.querySelectorAll<HTMLElement>("[data-library-focus]")).find((e) => e.dataset.libraryFocus === focusKey) ?? search;
      target.focus();
      if (target instanceof HTMLInputElement && selection && selection[0] !== null && selection[1] !== null) target.setSelectionRange(selection[0], selection[1]);
    }
  };

  const ownTile = (x: Entry) => {
    const item = x.item!;
    const t = el("button", `dl-tile${x.id === picked ? " on" : ""}`);
    t.type = "button";
    t.dataset.libraryFocus = `tile-${x.id}`;
    const pic = el("span", "dl-pic");
    picture(item, pic);
    const meta = el("span", "dl-meta");
    const name = el("b", "no-i18n", x.name);
    name.title = x.name;
    const tags = el("span", "dl-card-tags");
    tags.append(el("span", "dl-badge", groupLabels[groupOf(x.tags)]), el("span", "dl-category", (x.tags.product ?? []).join(" · ")));
    meta.append(name, tags);
    if (x.source === "jarwo") meta.append(el("small", "", "Jarwo example"));
    else if (untagged(item)) meta.append(el("small", "warn", "Needs tags"));
    t.append(pic, meta);
    t.addEventListener("click", () => {
      picked = x.id === picked ? "" : x.id;
      paint();
    });
    const file = BUILT_IN.find((b) => b.id === x.id)?.file;
    const d: RefDrag = file ? { name: x.name, file } : { name: x.name, note: x.note, id: x.id };
    draggable(t, d);
    t.addEventListener("dblclick", () => void refPicture(backend, d).then((u) => view(u, x.name), (e) => toast(String(e))));
    return t;
  };

  const bankPicture = (b: BankLink) => {
    const t = el("div", "dl-tile");
    const pic = el("span", "dl-pic");
    const img = el("img");
    img.src = `/${b.file}`;
    img.alt = "";
    pic.append(img);
    const meta = el("span", "dl-meta");
    meta.append(el("b", "no-i18n", b.name), el("span", "dl-badge", groupLabels[groupOf(b.tags)]), el("small", "no-i18n", b.by));
    t.title = b.license ?? "";
    t.append(pic, meta);
    return t;
  };

  const savedFrom = (url: string) => items.some((x) => (x.note ?? "").includes(url));

  const bankLink = (b: BankLink) => {
    const t = el("div", `dl-tile dl-linktile${arming === b.url ? " arming" : ""}`);
    const pic = el("span", "dl-pic dl-nopic");
    pic.append(el("span", "", arming === b.url ? "Press Ctrl+V to keep your screenshot" : savedFrom(b.url) ? "In your library" : b.kind === "collection" ? "Dribbble tag page, many shots" : "Dribbble shot, no picture kept"));
    const meta = el("span", "dl-meta");
    meta.append(el("b", "no-i18n", b.name), el("span", "dl-badge", groupLabels[groupOf(b.tags)]), el("small", "no-i18n", b.by));
    const acts = el("span", "dl-link-acts");
    const open = el("button", "dwp-chip", "Open");
    open.type = "button";
    open.addEventListener("click", () => void backend.designRefOpen(b.url).catch((e) => toast(String(e))));
    const paste = el("button", "dwp-chip on", arming === b.url ? "Cancel" : "Paste screenshot");
    paste.type = "button";
    paste.addEventListener("click", () => {
      arming = arming === b.url ? "" : b.url;
      paint();
    });
    acts.append(open, paste);
    meta.append(acts);
    t.append(pic, meta);
    return t;
  };

  // A screenshot pasted while a link waits for one: into the owner's library with the link's tags.
  let arming = "";
  const onPaste = (e: ClipboardEvent) => {
    if (!dim.isConnected) return document.removeEventListener("paste", onPaste, true);
    const b = BANK.find((x) => x.url === arming);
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
    arming = "";
    void pictureFromFile(file)
      .then((p) => backend.designRefSave({ name: b.name, tags: b.tags, note: `Source: ${b.url} (${b.by})`, image: p.url }))
      .then(() => {
        toast(`Saved to your library: ${b.name}`);
        return load();
      }, (err) => toast(String(err)));
  };
  document.addEventListener("paste", onPaste, true);

  /** Only for a picked picture of the owner's or Jarwo's; otherwise the tiles take the room. */
  const detail = (): HTMLElement | null => {
    const x = items.find((i) => i.id === picked) ?? builtIn.find((i) => i.id === picked);
    if (!x) return null;
    const box = el("div", "dl-detail");
    const head = el("div", "dl-detail-head");
    const dismiss = el("button", "dl-icon", "×");
    dismiss.type = "button";
    dismiss.title = "Tutup detail";
    dismiss.setAttribute("aria-label", dismiss.title);
    dismiss.addEventListener("click", () => { picked = ""; paint(); });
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
    picture(x, shot);
    shot.addEventListener("click", () => void backend.designRefImage(x.id).then((u) => view(u, x.name), (e) => toast(String(e))));
    const acts = el("div", "dwp-two");
    const look = el("button", "btn", "View");
    look.type = "button";
    look.addEventListener("click", () => shot.click());
    const use = el("button", "btn", "Use as reference");
    use.type = "button";
    use.disabled = !hooks;
    use.addEventListener("click", () => {
      hooks?.use({ name: x.name, note: x.note, id: x.id });
      close();
    });
    acts.append(look, use);
    box.prepend(shot, acts);
    const remove = el("button", "btn dl-remove", "Delete from library");
    remove.type = "button";
    remove.addEventListener("click", () => void backend.designRefRemove(x.id).then(() => {
      picked = "";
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
  };

  paint();
  void load();
  card.querySelector<HTMLInputElement>(".dl-search")?.focus();
}
