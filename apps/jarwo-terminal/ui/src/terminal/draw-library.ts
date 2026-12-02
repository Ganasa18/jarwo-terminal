// The reference library (mockup kanvas-referensi-library.png, B): the pictures
// kept on this PC, filtered by product tag or source, with their tags fixed by
// hand and Jarwo's own examples listed after. Opened from the Inspector's
// Design section; it lies over the canvas until closed.
import type { Backend } from "./api";
import { el } from "./dom";
import { tagEditor, updateItem } from "./draw-props-ref";
import { BUILT_IN, TAGS, tagsText, type LibraryItem } from "./draw-refs";
import { BANK, type BankLink } from "./draw-ref-bank";
import { pictureFromFile, pictureIn } from "./draw-picture-in";

type Filter = { kind: "all" } | { kind: "product"; value: string } | { kind: "source"; value: "owner" | "jarwo" | "untagged" | "bank" };

/** One tile: a picture of the owner's, Jarwo's, the bank's, or a bank link without one. */
interface Entry {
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
  dim.append(card);
  host.append(dim);
  const close = () => {
    dim.remove();
    document.removeEventListener("keydown", esc, true);
    document.removeEventListener("paste", onPaste, true);
  };
  // Esc closes the full-size view first, the library only after.
  const esc = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    const shown = dim.querySelector(".dl-lightbox");
    if (shown) shown.remove();
    else close();
  };
  document.addEventListener("keydown", esc, true);
  dim.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    if (e.target === dim) close();
  });
  let items: LibraryItem[] = [];
  let filter: Filter = { kind: "all" };
  let word = "";
  let picked = "";
  const pictures = new Map<string, string>();
  const builtIn: LibraryItem[] = BUILT_IN.map(({ file: _file, ...rest }) => rest);
  const untagged = (x: LibraryItem) => x.source === "owner" && !Object.keys(x.tags ?? {}).length;

  const load = () => backend.designRefs().then((list) => {
    items = list.map((x) => ({ ...x, source: "owner" as const }));
    paint();
  }, (e) => toast(String(e)));

  const entries = (): Entry[] => [
    ...items.map((x) => ({ id: x.id, name: x.name, tags: x.tags, source: "owner" as const, note: x.note, item: x })),
    ...builtIn.map((x) => ({ id: x.id, name: x.name, tags: x.tags, source: "jarwo" as const, item: x })),
    // Bank pictures first, then links.
    ...[...BANK].sort((a, b) => Number(!!b.file) - Number(!!a.file)).map((b) => ({ id: b.url + (b.file ?? ""), name: b.name, tags: b.tags, source: "bank" as const, link: b })),
  ];

  const shown = (): Entry[] => entries().filter((x) => {
    if (filter.kind === "product" && !(x.tags.product ?? []).includes(filter.value)) return false;
    if (filter.kind === "source" && (filter.value === "untagged" ? !(x.item && untagged(x.item)) : x.source !== filter.value)) return false;
    const w = word.trim().toLowerCase();
    return !w || `${x.name} ${tagsText(x.tags)} ${x.note ?? ""} ${x.link?.by ?? ""}`.toLowerCase().includes(w);
  });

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

  const row = (label: string, count: number, f: Filter, cls = "") => {
    const on = JSON.stringify(f) === JSON.stringify(filter);
    const b = el("button", `dl-f${on ? " on" : ""}${cls ? ` ${cls}` : ""}`);
    b.type = "button";
    b.append(el("span", "", label), el("em", "", String(count)));
    b.addEventListener("click", () => {
      filter = f;
      paint();
    });
    return b;
  };

  const paint = () => {
    const all = entries();
    const side = el("div", "dl-side");
    side.append(el("b", "dl-h", "Product"), row("All", all.length, { kind: "all" }));
    for (const p of TAGS.product) {
      const n = all.filter((x) => (x.tags.product ?? []).includes(p)).length;
      if (n) side.append(row(p[0].toUpperCase() + p.slice(1), n, { kind: "product", value: p }));
    }
    side.append(el("b", "dl-h", "Source"), row("Yours", items.length, { kind: "source", value: "owner" }), row("Jarwo examples", builtIn.length, { kind: "source", value: "jarwo" }), row("Reference bank", BANK.length, { kind: "source", value: "bank" }));
    side.append(el("p", "dl-side-note", "Bank links: Open, take a screenshot (Win+Shift+S), Paste screenshot."));
    const needs = items.filter(untagged).length;
    if (needs) side.append(row("Needs tags", needs, { kind: "source", value: "untagged" }, "warn"));

    const main = el("div", "dl-main");
    const top = el("div", "dl-top");
    const search = el("input", "vin dl-search");
    search.placeholder = "Search tags or notes";
    search.value = word;
    search.addEventListener("input", () => {
      word = search.value;
      paintTiles();
    });
    search.addEventListener("keydown", (e) => e.stopPropagation());
    const shut = el("button", "btn", "Close");
    shut.type = "button";
    shut.addEventListener("click", close);
    top.append(el("b", "", "Library"), search, shut);
    const tiles = el("div", "dl-tiles");
    const paintTiles = () => {
      const list = shown();
      tiles.replaceChildren();
      if (!list.length) tiles.append(el("p", "none", "Nothing matches."));
      for (const x of list) tiles.append(x.link ? (x.link.file ? bankPicture(x.link) : bankLink(x.link)) : ownTile(x));
    };
    paintTiles();
    main.append(top, tiles);
    const more = detail();
    card.classList.toggle("wide", !more);
    card.replaceChildren(side, main, ...(more ? [more] : []));
  };

  const ownTile = (x: Entry) => {
    const item = x.item!;
    const t = el("button", `dl-tile${x.id === picked ? " on" : ""}`);
    t.type = "button";
    const pic = el("span", "dl-pic");
    picture(item, pic);
    const meta = el("span", "dl-meta");
    meta.append(el("b", "", x.name));
    if (x.source === "jarwo") meta.append(el("small", "", "Jarwo example"));
    else if (untagged(item)) meta.append(el("small", "warn", "Needs tags"));
    else meta.append(el("small", "", [...(x.tags.product ?? []), ...(x.tags.mood ?? [])].slice(0, 3).join(" · ")));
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
    meta.append(el("b", "", b.name), el("small", "", `${b.by} · ${(b.tags.platform ?? []).join(", ")}`));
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
    meta.append(el("b", "", b.name), el("small", "", `${b.by} · ${(b.tags.platform ?? []).join(", ")}`));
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
    // Not waiting for one: the canvas behind must not take it either (typing in a field still pastes).
    if (!b) {
      if (!(e.target as HTMLElement | null)?.closest?.("input, textarea")) e.stopImmediatePropagation();
      return;
    }
    const file = pictureIn(e.clipboardData);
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
    box.append(el("b", "", x.name));
    if (x.source === "jarwo") {
      box.append(el("p", "dwp-note", "Jarwo's own screen that passes kanvas_nilai. Shown here as an example only: agents are no longer sent it, because every design came out looking like it."), el("p", "dwp-note", tagsText(x.tags)));
      return box;
    }
    const name = el("input", "vin");
    name.value = x.name;
    name.addEventListener("keydown", (e) => e.stopPropagation());
    name.addEventListener("change", () => void updateItem({ backend, toast }, x.id, { name: name.value.trim() || x.name }).then(load));
    const note = el("textarea", "vin");
    note.rows = 2;
    note.placeholder = "Note for the agent (optional)";
    note.value = x.note ?? "";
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
    box.append(name, note, tagEditor(x, (patch) => void updateItem({ backend, toast }, x.id, patch).then(load)), remove);
    return box;
  };

  paint();
  void load();
}
