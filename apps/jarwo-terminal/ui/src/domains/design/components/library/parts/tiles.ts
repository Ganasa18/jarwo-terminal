// The library's tiles: the owner's and Jarwo's pictures (picked, dragged onto
// the canvas, viewed full size), the bank's pictures, and bank links that wait
// for a pasted screenshot.
import { el } from "@shared/helpers/dom";
import type { LibraryTile } from "../../../hooks/use-library";
import { groupOf } from "../../../references/library-model";
import type { BankLink } from "../../../references/ref-bank";
import { BUILT_IN, type LibraryItem } from "../../../references/refs";
import { GROUP_LABELS, type LibraryCtx } from "../context";
import { REF_DRAG, refPicture, type RefDrag } from "../ref-drag";

export function picture(ctx: LibraryCtx, x: LibraryItem, into: HTMLElement): void {
  const show = (url: string) => {
    const img = el("img");
    img.src = url;
    img.alt = "";
    img.draggable = false;
    into.replaceChildren(img);
  };
  const have = ctx.pictures.get(x.id);
  if (have) return show(have);
  const file = BUILT_IN.find((b) => b.id === x.id)?.file;
  const url = file ? Promise.resolve(`/${file}`) : ctx.backend.designRefImage(x.id);
  void url.then((u) => {
    ctx.pictures.set(x.id, u);
    show(u);
  }, () => undefined);
}

/** Dragged out: the dialog fades and lets the drop reach the canvas below. */
function draggable(ctx: LibraryCtx, t: HTMLElement, d: RefDrag): void {
  t.draggable = true;
  t.title = "Drag onto the canvas to use as a reference · double-click to view";
  t.addEventListener("dragstart", (e) => {
    e.dataTransfer?.setData(REF_DRAG, JSON.stringify(d));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
    window.setTimeout(() => ctx.dim.classList.add("dl-dragging"));
  });
  t.addEventListener("dragend", () => {
    ctx.dim.classList.remove("dl-dragging");
    if (ctx.lib.s.dropped) ctx.close();
  });
}

/** The picture at full size over everything; Esc or a click closes it. */
export function view(ctx: LibraryCtx, url: string, title: string): void {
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
  ctx.dim.append(box);
}

export function tile(ctx: LibraryCtx, x: LibraryTile): HTMLElement {
  return x.link ? (x.link.file ? bankPicture(x.link) : bankLink(ctx, x.link)) : ownTile(ctx, x);
}

function ownTile(ctx: LibraryCtx, x: LibraryTile): HTMLElement {
  const s = ctx.lib.s;
  const item = x.item!;
  const t = el("button", `dl-tile${x.id === s.picked ? " on" : ""}`);
  t.type = "button";
  t.dataset.libraryFocus = `tile-${x.id}`;
  const pic = el("span", "dl-pic");
  picture(ctx, item, pic);
  const meta = el("span", "dl-meta");
  const name = el("b", "no-i18n", x.name);
  name.title = x.name;
  const tags = el("span", "dl-card-tags");
  tags.append(el("span", "dl-badge", GROUP_LABELS[groupOf(x.tags)]), el("span", "dl-category", (x.tags.product ?? []).join(" · ")));
  meta.append(name, tags);
  if (x.source === "jarwo") meta.append(el("small", "", "Jarwo example"));
  else if (ctx.lib.untagged(item)) meta.append(el("small", "warn", "Needs tags"));
  t.append(pic, meta);
  t.addEventListener("click", () => {
    s.picked = x.id === s.picked ? "" : x.id;
    ctx.paint();
  });
  const file = BUILT_IN.find((b) => b.id === x.id)?.file;
  const d: RefDrag = file ? { name: x.name, file } : { name: x.name, note: x.note, id: x.id };
  draggable(ctx, t, d);
  t.addEventListener("dblclick", () => void refPicture(ctx.backend, d).then((u) => view(ctx, u, x.name), (e) => ctx.toast(String(e))));
  return t;
}

function bankPicture(b: BankLink): HTMLElement {
  const t = el("div", "dl-tile");
  const pic = el("span", "dl-pic");
  const img = el("img");
  img.src = `/${b.file}`;
  img.alt = "";
  pic.append(img);
  const meta = el("span", "dl-meta");
  meta.append(el("b", "no-i18n", b.name), el("span", "dl-badge", GROUP_LABELS[groupOf(b.tags)]), el("small", "no-i18n", b.by));
  t.title = b.license ?? "";
  t.append(pic, meta);
  return t;
}

function bankLink(ctx: LibraryCtx, b: BankLink): HTMLElement {
  const s = ctx.lib.s;
  const t = el("div", `dl-tile dl-linktile${s.arming === b.url ? " arming" : ""}`);
  const pic = el("span", "dl-pic dl-nopic");
  pic.append(el("span", "", s.arming === b.url ? "Press Ctrl+V to keep your screenshot" : ctx.lib.savedFrom(b.url) ? "In your library" : b.kind === "collection" ? "Dribbble tag page, many shots" : "Dribbble shot, no picture kept"));
  const meta = el("span", "dl-meta");
  meta.append(el("b", "no-i18n", b.name), el("span", "dl-badge", GROUP_LABELS[groupOf(b.tags)]), el("small", "no-i18n", b.by));
  const acts = el("span", "dl-link-acts");
  const open = el("button", "dwp-chip", "Open");
  open.type = "button";
  open.addEventListener("click", () => void ctx.backend.designRefOpen(b.url).catch((e) => ctx.toast(String(e))));
  const paste = el("button", "dwp-chip on", s.arming === b.url ? "Cancel" : "Paste screenshot");
  paste.type = "button";
  paste.addEventListener("click", () => {
    s.arming = s.arming === b.url ? "" : b.url;
    ctx.paint();
  });
  acts.append(open, paste);
  meta.append(acts);
  t.append(pic, meta);
  return t;
}
