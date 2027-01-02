// The Inspector of a box of the layout (domains/design/model/boxes.ts): what it is for, what
// goes in it, when it is seen, how it may leave the grid, and its size and place.
import { el } from "@shared/helpers/dom";
import { boxesOf, BOX_KINDS, FREE, isFree, type BoxKind, type BoxMark, type Free } from "../../../model/boxes";
import { resizeLayer, type DrawNode } from "../../../model/document";
import type { InspectorCtx } from "../context";
import { button, field, num, pair, section, select } from "../fields/fields";

const KIND_LABEL: Record<BoxKind, string> = {
  text: "Text", number: "Number", picture: "Picture", scene: "Scene", chart: "Chart",
  list: "List", choice: "Choices", input: "Input", action: "Button", nav: "Navigation",
};
const FREE_LABEL: Record<Free, string> = { tilt: "Tilted", overlap: "Overlapping", edge: "Off the edge" };
/** A box that may tilt starts here when it stands straight. */
const FIRST_TILT = -6;

function mark(ctx: InspectorCtx, n: DrawNode, patch: Partial<BoxMark>, more?: () => void): void {
  ctx.change(() => {
    n.box = { ...n.box, ...patch };
    more?.();
  });
}

function aboutSection(ctx: InspectorCtx, n: DrawNode, screen: DrawNode): HTMLElement {
  const name = el("input", "vin");
  name.value = n.name;
  name.dataset.k = "boxName";
  name.addEventListener("keydown", (e) => e.stopPropagation());
  name.addEventListener("change", () => {
    const next = name.value.trim();
    // Agents fill a box by its name: two of the same would be one.
    if (!next || boxesOf(screen).some((b) => b !== n && b.name === next)) {
      name.value = n.name;
      if (next) ctx.hooks.toast("This screen has a box with that name already.");
      return;
    }
    ctx.change(() => (n.name = next));
  });
  const count = Math.max(boxesOf(screen).length, n.box?.rank ?? 0);
  const ranks: [string, string][] = [["", "Not set"], ...Array.from({ length: count }, (_, i): [string, string] => [String(i + 1), String(i + 1)])];
  return section("Box", [
    field("For", name),
    field("Holds", select([["", "Not set"], ...BOX_KINDS.map((k): [string, string] => [k, KIND_LABEL[k]])], n.box?.kind ?? "", (v) => mark(ctx, n, { kind: (v || undefined) as BoxKind | undefined }))),
    field("Seen", select(ranks, String(n.box?.rank ?? ""), (v) => mark(ctx, n, { rank: v ? Number(v) : undefined }))),
  ]);
}

function freeSection(ctx: InspectorCtx, n: DrawNode): HTMLElement {
  const rows: HTMLElement[] = FREE.map((how) => {
    const row = el("label", "dwp-chk dwp-loose");
    const check = el("input");
    check.type = "checkbox";
    check.checked = isFree(n, how);
    check.dataset.k = `free-${how}`;
    check.addEventListener("change", () => {
      const next = FREE.filter((f) => (f === how ? check.checked : isFree(n, f)));
      mark(ctx, n, { free: next.length ? next : undefined }, () => {
        if (how === "tilt") n.rotation = check.checked ? n.rotation || FIRST_TILT : undefined;
      });
    });
    row.append(check, el("span", "", FREE_LABEL[how]));
    return row;
  });
  if (isFree(n, "tilt")) rows.push(field("Degrees", num("∠", n.rotation ?? 0, "rot", (v) => ctx.change(() => (n.rotation = v || undefined)))));
  rows.push(el("p", "dwp-note", "The check does not count this as a fault. Text and buttons must still be readable."));
  return section("May leave the grid", rows);
}

function placeSection(ctx: InspectorCtx, n: DrawNode): HTMLElement {
  const at = (key: "x" | "y") => num(key.toUpperCase(), n[key], key, (v) => ctx.change(() => (n[key] = v)));
  return section("Size and place", [
    pair(at("x"), at("y")),
    pair(num("W", n.w, "w", (v) => ctx.change(() => resizeLayer(n, Math.max(1, v), n.h))), num("H", n.h, "h", (v) => ctx.change(() => resizeLayer(n, n.w, Math.max(1, v))))),
  ]);
}

export function boxSections(ctx: InspectorCtx, n: DrawNode, screen: DrawNode): HTMLElement[] {
  return [aboutSection(ctx, n, screen), freeSection(ctx, n), placeSection(ctx, n)];
}

/** A frame on a screen laid out in boxes that is not one of them yet. */
export function makeBoxSection(ctx: InspectorCtx, n: DrawNode): HTMLElement {
  return section("Box", [button("Use as a box of the layout", () => mark(ctx, n, {}))]);
}
