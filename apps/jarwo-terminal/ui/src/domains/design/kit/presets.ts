// Frame sizes (owner 2026-11-07: "setting frame dan bisa di tambah"): devices by
// group, in logical points, plus sizes the owner adds, kept for this viewer.
// As in Figma, the Frame tool shows them with a search and the sizes used last.
import { el } from "@shared/helpers/dom";

interface FramePreset { name: string; w: number; h: number }

const PRESET_GROUPS: [string, FramePreset[]][] = [
  ["Phone", [
    { name: "iPhone 16", w: 393, h: 852 }, { name: "iPhone 16 Pro", w: 402, h: 874 }, { name: "iPhone 16 Pro Max", w: 440, h: 956 },
    { name: "iPhone 16 Plus", w: 430, h: 932 }, { name: "iPhone 13 & 14", w: 390, h: 844 }, { name: "iPhone SE", w: 375, h: 667 },
    { name: "Android Compact", w: 412, h: 917 }, { name: "Android Medium", w: 700, h: 840 }, { name: "Galaxy S24", w: 360, h: 780 },
  ]],
  ["Tablet", [
    { name: "iPad mini", w: 744, h: 1133 }, { name: "iPad Air 11\"", w: 820, h: 1180 }, { name: "iPad Pro 11\"", w: 834, h: 1210 },
    { name: "iPad Pro 13\"", w: 1032, h: 1376 }, { name: "Android Expanded", w: 1280, h: 800 },
  ]],
  ["Desktop", [
    { name: "Desktop", w: 1440, h: 1024 }, { name: "Desktop HD", w: 1920, h: 1080 }, { name: "MacBook Air", w: 1280, h: 832 },
    { name: "MacBook Pro 14\"", w: 1512, h: 982 }, { name: "MacBook Pro 16\"", w: 1728, h: 1117 },
  ]],
  ["Presentation", [{ name: "Slide 16:9", w: 1920, h: 1080 }, { name: "Slide 4:3", w: 1024, h: 768 }]],
  ["Watch", [{ name: "Watch 41mm", w: 176, h: 215 }, { name: "Watch 45mm", w: 198, h: 242 }, { name: "Wear OS", w: 192, h: 192 }]],
  ["Paper", [{ name: "A4", w: 595, h: 842 }, { name: "A5", w: 420, h: 595 }, { name: "Letter", w: 612, h: 792 }, { name: "Tabloid", w: 792, h: 1224 }]],
  ["Social media", [
    { name: "Instagram post", w: 1080, h: 1350 }, { name: "Instagram story", w: 1080, h: 1920 }, { name: "X post", w: 1200, h: 675 },
    { name: "LinkedIn post", w: 1200, h: 627 }, { name: "Facebook cover", w: 820, h: 312 }, { name: "YouTube thumbnail", w: 1280, h: 720 },
  ]],
];

const KEY = "jarwo.terminal.frame-presets";
const OPEN_KEY = "jarwo.terminal.frame-groups";
const RECENT_KEY = "jarwo.terminal.frame-recent";
const RECENT_MAX = 3;
/** What the search box holds, across redraws. */
let query = "";

function recent(): FramePreset[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((p) => p && typeof p.name === "string" && p.w > 0 && p.h > 0).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

function used(p: FramePreset): void {
  const same = (x: FramePreset) => x.name === p.name && x.w === p.w && x.h === p.h;
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([p, ...recent().filter((x) => !same(x))].slice(0, RECENT_MAX)));
  } catch {
    // Only the Recent list is lost.
  }
}

function sizeRow(p: FramePreset, add: (p: FramePreset) => void): HTMLButtonElement {
  const row = el("button", "dfp-row");
  row.type = "button";
  row.append(el("span", "", p.name), el("em", "", `${p.w}×${p.h}`));
  row.addEventListener("click", () => add(p));
  return row;
}

function customPresets(): FramePreset[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((p) => p && typeof p.name === "string" && p.w > 0 && p.h > 0) : [];
  } catch {
    return [];
  }
}

function saveCustom(list: FramePreset[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Only this viewer's convenience is lost.
  }
}

function openGroups(): string[] {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? '["Phone","Custom"]');
  } catch {
    return ["Phone", "Custom"];
  }
}

/** The frame sizes, grouped, each a button that makes a screen; Custom takes new sizes. */
export function presetList(make: (p: FramePreset) => void, redraw: () => void): HTMLElement {
  const add = (p: FramePreset) => {
    used(p);
    make(p);
  };
  const box = el("div", "dfp");
  const find = el("input", "vin dfp-find");
  find.placeholder = "Search sizes";
  find.setAttribute("aria-label", "Search sizes");
  find.value = query;
  find.addEventListener("input", () => {
    query = find.value;
    const at = find.selectionStart;
    redraw();
    // The list was drawn again.
    const again = document.querySelector<HTMLInputElement>(".dfp-find");
    again?.focus();
    again?.setSelectionRange(at, at);
  });
  find.addEventListener("keydown", (e) => e.stopPropagation());
  box.append(find);
  const open = new Set(openGroups());
  const groups: [string, FramePreset[]][] = [...PRESET_GROUPS, ["Custom", customPresets()]];
  const word = query.trim().toLowerCase();
  if (word) {
    const hits = groups.flatMap(([, list]) => list).filter((p) => `${p.name} ${p.w}×${p.h}`.toLowerCase().includes(word));
    box.append(...hits.map((p) => sizeRow(p, add)));
    if (!hits.length) box.append(el("p", "none", "No size has that name."));
    return box;
  }
  const last = recent();
  if (last.length) box.append(el("div", "dfp-cap", "Recent"), ...last.map((p) => sizeRow(p, add)));
  for (const [group, list] of groups) {
    const head = el("button", `dfp-h${open.has(group) ? " on" : ""}`);
    head.type = "button";
    head.append(el("span", "", group), el("em", "", String(list.length)));
    head.addEventListener("click", () => {
      if (open.has(group)) open.delete(group);
      else open.add(group);
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify([...open]));
      } catch {
        // Folded as it was.
      }
      redraw();
    });
    box.append(head);
    if (!open.has(group)) continue;
    for (const p of list) {
      const row = sizeRow(p, add);
      if (group === "Custom") {
        row.title = "Right-click to remove";
        row.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          saveCustom(customPresets().filter((x) => !(x.name === p.name && x.w === p.w && x.h === p.h)));
          redraw();
        });
      }
      box.append(row);
    }
    if (group === "Custom") {
      const form = el("div", "dfp-add");
      const name = el("input", "vin");
      name.placeholder = "Name (optional)";
      const w = el("input", "vin");
      w.placeholder = "W";
      w.inputMode = "numeric";
      const h = el("input", "vin");
      h.placeholder = "H";
      h.inputMode = "numeric";
      const save = el("button", "btn", "Create");
      save.title = "Make a frame this size; the size stays in Custom for next time";
      save.type = "button";
      for (const i of [name, w, h]) i.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") save.click();
      });
      save.addEventListener("click", () => {
        const W = Math.round(Number(w.value));
        const H = Math.round(Number(h.value));
        if (!(W > 0 && W <= 10000) || !(H > 0 && H <= 10000)) return;
        // A size not in the lists: made at once, and kept (a name is optional).
        const made = { name: name.value.trim().slice(0, 40) || `Custom ${W}×${H}`, w: W, h: H };
        if (!customPresets().some((x) => x.name === made.name && x.w === W && x.h === H)) saveCustom([...customPresets(), made]);
        add(made);
        redraw();
      });
      form.append(name, w, h, save);
      box.append(form);
    }
  }
  return box;
}
