// Desain → Kanvas, Variabel (mockup kanvas-tools.png, bagian C): colours,
// numbers and text styles with a value per mode, in one table. "$name" uses
// them on a layer; they go along with an export.
import type { DrawCanvas } from "../../canvas/canvas";
import { el } from "@shared/helpers/dom";
import { modesOf, type TextStyle } from "../../../model/document";

const NAME = /^[\p{L}\p{N}_-]{1,40}$/u;
const MODE_LABEL: Record<string, string> = { light: "Light", dark: "Dark" };

export function variablesDialog(canvas: DrawCanvas, host: HTMLElement): void {
  host.querySelector(".dx-dim")?.remove();
  const dim = el("div", "dx-dim");
  const card = el("div", "dx dv");
  dim.append(card);
  host.append(dim);
  const close = () => dim.remove();
  dim.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    if (e.target === dim) close();
  });
  const change = (run: () => void) => {
    canvas.remember();
    run();
    canvas.commit();
    paint();
  };
  const cellInput = (value: string, placeholder: string, set: (v: string) => void) => {
    const i = el("input", "vin");
    i.value = value;
    i.placeholder = placeholder;
    i.addEventListener("change", () => set(i.value.trim()));
    return i;
  };
  const drop = (run: () => void) => {
    const x = el("button", "dwp-x", "−");
    x.type = "button";
    x.title = "Delete";
    x.addEventListener("click", () => change(run));
    return x;
  };

  const paint = () => {
    const doc = canvas.doc;
    const modes = modesOf(doc);
    const scroll = document.activeElement instanceof HTMLElement ? card.querySelector(".dv-table")?.scrollTop ?? 0 : 0;
    card.replaceChildren();
    const head = el("div", "dx-head");
    const addMode = el("input", "vin dv-add");
    addMode.placeholder = "New mode, Enter";
    addMode.addEventListener("keydown", (e) => {
      const name = addMode.value.trim();
      if (e.key !== "Enter" || !NAME.test(name) || modes.includes(name)) return;
      change(() => (doc.modes ??= []).push(name));
    });
    const closeBtn = el("button", "btn", "Close");
    closeBtn.type = "button";
    closeBtn.addEventListener("click", close);
    head.append(el("b", "", "Variables"), el("span", "dx-gap"), addMode, closeBtn);
    const table = el("div", "dv-table");
    table.style.gridTemplateColumns = `minmax(130px,1fr) repeat(${modes.length},minmax(120px,1fr)) 28px`;
    const row = (...cells: (HTMLElement | string)[]) => {
      for (const c of cells) table.append(typeof c === "string" ? el("span", "dv-th", c) : c);
    };
    row("Name", ...modes.map((m) => {
      const label = el("span", "dv-th", MODE_LABEL[m] ?? m);
      if (MODE_LABEL[m]) return label;
      const wrap = el("span", "dv-mode");
      wrap.append(label, drop(() => {
        doc.modes = doc.modes?.filter((x) => x !== m);
      }));
      return wrap;
    }), "");
    const group = (title: string) => table.append(Object.assign(el("div", "dv-group", title), { style: "grid-column:1/-1" }));

    group("Colours");
    for (const [name, values] of Object.entries(doc.tokens ?? {})) {
      row(el("code", "", name), ...modes.map((m) => {
        const box = el("div", "dwp-paint");
        const value = values[m] ?? values.light ?? "";
        const sw = el("input", "dwp-swatch");
        sw.type = "color";
        sw.value = /^#[0-9a-f]{6}/i.test(value) ? value.slice(0, 7) : "#888888";
        sw.style.background = value;
        sw.addEventListener("change", () => change(() => (values[m] = sw.value)));
        box.append(sw, cellInput(value, "#ffffff", (v) => v && change(() => (values[m] = v))));
        return box;
      }), drop(() => delete doc.tokens![name]));
    }
    const newRow = (placeholder: string, add: (name: string) => void) => {
      const i = el("input", "vin dv-new");
      i.placeholder = placeholder;
      i.addEventListener("keydown", (e) => {
        const name = i.value.trim().replace(/^\$/, "");
        if (e.key === "Enter" && NAME.test(name)) change(() => add(name));
      });
      i.style.gridColumn = "1/-1";
      table.append(i);
    };
    newRow("New colour: name, Enter", (name) => ((doc.tokens ??= {})[name] = { light: "#ffffff", dark: "#1c1c22" }));

    group("Numbers");
    for (const [name, values] of Object.entries(doc.numbers ?? {})) {
      row(el("code", "", name), ...modes.map((m) => cellInput(String(values[m] ?? values.light ?? 0), "0", (v) => {
        const n = Number(v);
        if (Number.isFinite(n)) change(() => (values[m] = n));
      })), drop(() => delete doc.numbers![name]));
    }
    newRow("New number: name, Enter (use it by typing $name in a number field)", (name) => ((doc.numbers ??= {})[name] = { light: 8, dark: 8 }));

    group("Text styles");
    for (const [name, st] of Object.entries(doc.styles ?? {})) {
      const set = (patch: TextStyle) => change(() => (doc.styles![name] = { ...st, ...patch }));
      const fields = el("div", "dv-style");
      fields.style.gridColumn = `2/${modes.length + 2}`;
      const f = (label: string, key: "fontSize" | "fontWeight" | "lineHeight" | "letterSpacing") => {
        const cell = el("label", "dwp-num");
        const i = el("input");
        i.value = String(st[key] ?? "");
        i.addEventListener("change", () => {
          const n = Number(i.value);
          if (Number.isFinite(n)) set({ [key]: i.value === "" ? undefined : n });
        });
        cell.append(el("span", "", label), i);
        return cell;
      };
      fields.append(f("Size", "fontSize"), f("Weight", "fontWeight"), f("Line", "lineHeight"), f("Spacing", "letterSpacing"));
      table.append(el("code", "", name), fields, drop(() => delete doc.styles![name]));
    }
    newRow("New text style: name, Enter", (name) => ((doc.styles ??= {})[name] = { fontSize: 16, fontWeight: 400, lineHeight: 1.35 }));
    card.append(head, table);
    table.scrollTop = scroll;
  };
  paint();
}
