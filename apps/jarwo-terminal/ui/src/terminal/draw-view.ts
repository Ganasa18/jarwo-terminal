// Design → Canvas: screens and components in one document, drawn by hand or by
// an agent (draw-agent.ts), exported to HTML or React (draw-share.ts). Left: the
// designs, then layers or components (draw-side.ts). Middle: the canvas with its
// tools in a floating bar at the bottom. Right: the inspector, or by its small
// toggle the agent's chat, Send to agent as a small icon on the canvas.
import { MotionTimeline } from "./draw-timeline";
import { addImage, addInstance, alignSelected, changeComment, groupSelected, makeComponentOf, saveComment, tidy, ungroupSelected } from "./draw-actions";
import { openCommands, type Command } from "./draw-command";
import { DesignChat, DesignPanel } from "./design-chat";
import { bindDrawAgent } from "./draw-agent";
import { DrawComposer } from "./draw-composer";
import { icon, iconButton, ICONS, sessionChip } from "./draw-menus";
import { designManager } from "./draw-manager";
import { DrawCanvas, type Tool } from "./draw-canvas";
import { toMarkup } from "./draw-markup";
import { emptyDoc, normalize, PRESETS, switchModes, type DrawComment, type DrawNode } from "./draw-model";
import type { ExportFile } from "./draw-export";
import { imageOf, sliceView, svgOf } from "./draw-picture";
import { DrawProps } from "./draw-props";
import { openLibrary, refPicture, REF_DRAG, type RefDrag } from "./draw-library";
import { ownerAsked } from "./draw-review";
import { agentNotice, BUSY_MS, doing, nextScreen } from "./draw-notice";
import { cancelLayerPaste } from "./draw-keys";
import { pictureFromFile, pictureFromUrl, pictureIn, placePicture } from "./draw-picture-in";
import { exportDesign, previewDesign } from "./draw-share";
import { DRAG_TYPE, DrawSide } from "./draw-side";
import { variablesDialog } from "./draw-vars";
import { el } from "./dom";
import type { View } from "./rail";
import type { Requests } from "./requests";
import type { Store } from "./store";
import { currentWorkspace, sessionPicker, viewMain, workspacePicker } from "./view-kit";

const SVG = "http://www.w3.org/2000/svg";
const SAVE_AFTER = 700;
type ToolItem = [Tool, string, string, string];
const SHAPES: ToolItem[] = [
  ["rect", "Rectangle", "R", "M4 5h16v14H4z"],
  ["ellipse", "Ellipse", "O", "M12 6c4.4 0 8 2.7 8 6s-3.6 6-8 6-8-2.7-8-6 3.6-6 8-6z"],
  ["line", "Line", "L", "M5 19L19 5"],
  ["arrow", "Arrow", "Shift+L", "M5 19L19 5M10 5h9v9"],
  ["star", "Star", "", "M12 3l2.7 5.6 6.1.8-4.5 4.2 1.2 6L12 16.7 6.5 19.6l1.2-6L3.2 9.4l6.1-.8z"],
  ["polygon", "Polygon", "", "M12 3l8 5v8l-8 5-8-5V8z"],
];
const SELECT: ToolItem = ["select", "Select", "V", "M5 3l14 7-6 2-2 6z"];
const FRAME: ToolItem = ["frame", "Frame", "F", "M8 3v18M16 3v18M3 8h18M3 16h18"];
const SECTION: ToolItem = ["section", "Section", "Shift+S", "M3 8V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"];
const PEN: ToolItem = ["pen", "Pen", "P", "M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3"];
const PENCIL: ToolItem = ["pencil", "Pencil", "Shift+P", "M4 18c3-6 5 2 8-4s5 1 8-3"];
const SLICE: ToolItem = ["slice", "Slice", "S", "M4 20L20 4M8 4h12v12"];
const TEXT_PATH: ToolItem = ["textpath", "Text on path", "", "M4 17c4-8 12-8 16 0M9 8l1-3h4l1 3"];
const TEXT: ToolItem = ["text", "Text", "T", "M5 6V4h14v2M12 4v16M9 20h6"];
const COMMENT: ToolItem = ["comment", "Comment", "C", "M5 5h14v11H9l-4 4z"];
const HAND: ToolItem = ["hand", "Pan", "H / space", "M8 12V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7s-5-2-7-5l-1.5-2.5a1.5 1.5 0 0 1 2.5-1.6L8 13"];
const IMAGE = "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4";
const COMPONENT = "M12 3l4 4-4 4-4-4zM5 10l4 4-4 4-4-4zM19 10l4 4-4 4-4-4zM12 17l3 3-3 3-3-3z";
/** How much of the selection's markup goes with a message. */
const MARKUP_MAX = 2500;
const COLUMN_KEY = "jarwo.terminal.draw-column";
/** A picture larger than this is scaled down: the document keeps it. */

let nextDesign = "";
export function openDesignNext(name: string): void { nextDesign = name; }

export function drawView(store: Store, requests: Requests, toast: (text: string) => void): View {
  const side = el("div");
  const { root, body } = viewMain("Design · Canvas", "Screens and components in one document — .jarwo/designs");
  const top = el("div", "dtools");
  const design = el("div", "design dw-design");
  const stage = el("div", "dstage");
  const bar = el("div", "dw-bar");
  let workspace = currentWorkspace(store);
  let names: string[] = [];
  let name = "";
  let status = "";
  let saveTimer = 0;
  let agentsKey = "";

  const canvas = new DrawCanvas({
    title: () => name,
    changed: (commit) => {
      if (commit && name) save();
      drawTop();
      if (commit) drawSide();
      if (commit && timeline?.isOpen) {
        timeline.hold();
        timeline.paint();
      }
    },
    selection: () => {
      props.paint();
      drawSide();
      // The chat's chip names what goes with the next message.
      panel.refresh();
    },
    tool: () => drawBar(),
    comment: (at, existing, place) => commentCard(at, existing, place),
    agents: () => {
      const now = JSON.stringify(canvas.working().map((w) => [w.name, w.screen, w.left]));
      if (now !== agentsKey) {
        agentsKey = now;
        drawSide();
      }
    },
  });
  const openVariables = () => variablesDialog(canvas, host);
  const left = new DrawSide(canvas, () => drawSide(), openVariables, () => name, () => timeline);
  let chosen = "";
  const picker = () => {
    const next = sessionPicker(store, workspace);
    if (chosen && [...next.options].some((o) => o.value === chosen)) next.value = chosen;
    next.addEventListener("change", () => {
      chosen = next.value;
      panel.paint();
      send.refresh();
    });
    return next;
  };
  /** What a message from the canvas is about (composer and side chat): where, and how far the agent looks. */
  const about = (): { where: string; scope: string } => {
    const picked = canvas.node();
    const on = canvas.currentScreen();
    const element = picked && picked.id !== on?.id ? picked : null;
    const where = `On the canvas, design "${name}"${on ? `, screen "${on.name}"` : ""}${element ? `, element "${element.name}" (id ${canvas.selected})` : ""}`;
    // An agent once named the design after the brand ("Kopi Senja") and built it off-screen (2026-11-10).
    if (!on) return { where, scope: `Pass desain "${name}" to every kanvas tool, also for a new product: the brand goes in the screens, not in the design name. Change it with kanvas_tulis.` };
    // What it is about, right here: no need to read anything else.
    const around = (element && canvas.parentOf()) || element || on;
    const markup = toMarkup(canvas.doc, around, 3);
    const shown = markup.length > MARKUP_MAX ? `${markup.slice(0, MARKUP_MAX)}\n…` : markup;
    return { where, scope: `Current markup:\n${shown}\n\nOnly this ${element ? "element and what it needs" : "screen"}: change it with kanvas_tulis, check that one screen with kanvas_lihat. Do not read, look at or change other screens unless the request needs it.` };
  };
  const send = new DrawComposer(store, {
    picker,
    workspace: () => workspace,
    toast,
    sent: () => ownerAsked(name),
    context: about,
  });
  /** A picture from the PC, as a data: URL (the window's CSP allows no other), not too big. */
  const pickImage = (done: (url: string, w: number, h: number) => void) => {
    const input = el("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/gif";
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (file) void pictureFromFile(file).then((p) => done(p.url, p.w, p.h), (e: Error) => toast(e.message));
    });
    input.click();
  };
  const exportLayer = (layer: DrawNode, format: "png" | "jpg" | "webp" | "svg", scale: number) => {
    if (!name) return;
    // A slice exports the area of its screen it covers.
    const n = layer.slice ? sliceView(canvas.doc, layer) : layer;
    if (!n) return toast("A slice exports only on a screen");
    const base = n.name.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "layer";
    const mime = format === "jpg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png";
    const file: Promise<ExportFile> = format === "svg"
      ? Promise.resolve({ path: `${base}.svg`, content: svgOf(canvas.doc, n) })
      : imageOf(canvas.doc, n, scale, mime).then((url) => ({ path: `${base}@${scale}x.${format}`, content: url.slice(url.indexOf(",") + 1), base64: true }));
    void file
      .then((f) => store.backend.designWriteExport(workspace, "", `${name}-layers`, [f]).then((done) => toast(`Saved ${f.path} in ${done.dir}`)))
      .catch((e) => toast(`Export failed: ${e instanceof Error ? e.message : e}`));
  };
  const host = el("div", "dw-host");
  // The motion timeline under the canvas (draw-timeline.ts).
  const timeline: MotionTimeline = new MotionTimeline(canvas, host, {
    changed: () => {
      props.paint();
      drawSide();
    },
  });
  const props = new DrawProps(canvas, { variables: openVariables, pickImage, toast, exportLayer, backend: store.backend, library: () => openLibrary(store.backend, design, toast, { use: (d) => useReference(d) }), timeline });
  const panel = new DesignPanel(props.root, new DesignChat(store, requests, () => picker(), {
    // Only a picked screen or element narrows the message; with none it is about the whole design.
    label: () => {
      const on = canvas.selected ? canvas.currentScreen() : null;
      const picked = canvas.node();
      return on ? `${on.name}${picked && picked.id !== on.id ? ` › ${picked.name}` : ""}` : "";
    },
    wrap: (text) => {
      if (!name) return text;
      if (canvas.selected) {
        const { where, scope } = about();
        return `${where}: ${text}\n\n${scope}`;
      }
      return `On the canvas, design "${name}": ${text}${canvas.doc.screens.length ? "" : `\n\n${about().scope}`}`;
    },
    sent: () => ownerAsked(name),
  }, (pick) => [sessionChip(store, pick), el("span", "dw-gap"), iconButton(ICONS.collapse, "Hide this column", () => setColumn(false))]), design, () => {
    const p = picker();
    return p.disabled ? "" : p.value;
  });
  host.append(canvas.root, timeline.root, bar, send.root);
  top.classList.add("dw-top");
  top.dataset.drag = "";
  stage.append(host);
  root.prepend(top);
  root.classList.add("dw-main");
  design.append(stage, panel.root);
  body.classList.add("full");
  body.append(design);
  // A component dragged from the panel.
  /** A library picture onto the canvas, marked as a reference with its note. */
  const useReference = (d: RefDrag, x?: number, y?: number) => {
    void refPicture(store.backend, d)
      .then((url) => pictureFromUrl(url, d.name))
      .then((p) => placePicture(canvas, p, x, y, { ref: true, ...(d.note ? { refNote: d.note } : {}), ...(d.id ? { lib: d.id } : {}) }), (err: Error) => toast(err.message));
  };
  canvas.root.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types.includes(DRAG_TYPE) || e.dataTransfer?.types.includes(REF_DRAG) || e.dataTransfer?.types.includes("Files")) e.preventDefault();
  });
  canvas.root.addEventListener("drop", (e) => {
    const ref = e.dataTransfer?.getData(REF_DRAG);
    if (ref) {
      e.preventDefault();
      design.querySelector(".dl-dim")?.dispatchEvent(new Event("jarwo-reference-dropped"));
      return useReference(JSON.parse(ref) as RefDrag, e.clientX, e.clientY);
    }
    const id = e.dataTransfer?.getData(DRAG_TYPE);
    const file = id ? null : pictureIn(e.dataTransfer);
    if (!id && !file) return;
    e.preventDefault();
    if (id) return addInstance(canvas, id, e.clientX, e.clientY);
    const at = { x: e.clientX, y: e.clientY };
    void pictureFromFile(file!).then((p) => placePicture(canvas, p, at.x, at.y), (err: Error) => toast(err.message));
  });
  // A picture pasted from outside (a screenshot, a copied image): where the pointer last was.
  let pointer: { x: number; y: number } | null = null;
  canvas.root.addEventListener("pointermove", (e) => (pointer = { x: e.clientX, y: e.clientY }));
  document.addEventListener("paste", (e) => {
    if (!canvas.active || canvas.editing || (e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
    const file = pictureIn(e.clipboardData);
    if (!file) return;
    e.preventDefault();
    cancelLayerPaste();
    const at = pointer;
    void pictureFromFile(file).then((p) => placePicture(canvas, p, at?.x, at?.y), (err: Error) => toast(err.message));
  });

  const save = () => {
    window.clearTimeout(saveTimer);
    status = "saving…";
    saveTimer = window.setTimeout(() => {
      void store.backend.designDocSave(workspace, name, canvas.doc).then(
        () => (status = "saved"),
        (e) => (status = `failed: ${e}`),
      ).finally(drawTop);
    }, SAVE_AFTER);
  };

  const drawSide = () => {
    side.replaceChildren(...(name ? left.paint() : [el("p", "none", "No designs yet. Create one from the dropdown above.")]));
  };

  /** The right column can be put away for a full canvas. */
  let columnOn = true;
  const setColumn = (on: boolean) => {
    columnOn = on;
    design.classList.toggle("dw-nocol", !on);
    try {
      localStorage.setItem(COLUMN_KEY, on ? "1" : "0");
    } catch {
      // Only the choice is lost.
    }
    drawTop();
  };
  const preview = () => {
    if (name) previewDesign(store, workspace, name, canvas.doc, canvas.page, canvas.currentScreen()?.name, toast);
  };
  document.addEventListener("keydown", (e) => {
    if (canvas.active && (e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === "p") {
      e.preventDefault();
      preview();
    }
  });
  const manager = designManager(store, () => ({
    workspace,
    current: name,
    workspacePicker: workspacePicker(store, (path) => {
      workspace = path;
      name = "";
      void loadList();
    }),
    open: (n) => void open(n),
    create,
    toast,
    changed: ({ removed, renamed, added }) => {
      if (removed) {
        names = names.filter((x) => x !== removed);
        if (name === removed) {
          name = "";
          canvas.set(emptyDoc());
        }
      }
      if (renamed) {
        names = names.map((x) => (x === renamed[0] ? renamed[1] : x));
        if (name === renamed[0]) name = renamed[1];
      }
      if (added && !names.includes(added)) names = [added, ...names];
      refresh();
    },
  }));
  const leftPill = el("div", "dw-pill");
  leftPill.dataset.drag = "";
  const drawTop = () => {
    manager.set(name || "Canvas", workspace.split(/[\\/]/).filter(Boolean).pop() ?? "");
    const tools: HTMLElement[] = [
      manager.el,
    ];
    if (name) {
      tools.push(el("span", "dw-sep"), iconButton(ICONS.undo, "Undo (Ctrl+Z)", () => canvas.undo()), iconButton(ICONS.redo, "Redo (Ctrl+Y)", () => canvas.redo()));
      const zoom = el("button", "dw-zoom", `${Math.round(canvas.view.s * 100)}%`);
      zoom.type = "button";
      zoom.title = "Fit all (Ctrl 0)";
      zoom.addEventListener("click", () => canvas.fit());
      const dot = el("i", `dw-saved${status.startsWith("failed") ? " bad" : status === "saving…" ? " busy" : ""}`);
      dot.title = status || "saved";
      tools.push(zoom, dot);
      if (canvas.scope) {
        const back = el("button", "dw-back");
        back.type = "button";
        back.append(icon(ICONS.back), el("span", "", "Back to canvas"));
        back.addEventListener("click", () => canvas.openComponent(""));
        tools.push(back);
      }
    }
    tools.push(Object.assign(el("span", "dw-gap")));
    if (name) {
      if (!canvas.scope) tools.push(iconButton(ICONS.tidy, "Tidy: lay out every screen in rows", () => tidy(canvas)));
      // The switch only for the design's own modes: dark is a screen of its own, not a toggle.
      const modes = switchModes(canvas.doc);
      const shownMode = modes.includes(canvas.doc.preview ?? "light") ? canvas.doc.preview ?? "light" : "light";
      if (modes.length > 1) tools.push(iconButton(ICONS.mode, `Colour mode: ${shownMode}. Click for the next.`, () => {
        canvas.doc.preview = modes[(modes.indexOf(shownMode) + 1) % modes.length];
        canvas.render();
        save();
        drawTop();
      }, shownMode !== "light"));
      tools.push(iconButton(ICONS.variables, "Variables: colours, numbers, text styles, modes", openVariables));
      tools.push(iconButton(ICONS.play, "Preview in the browser: links, motions, hover and press work (Ctrl+Alt+P)", preview));
      tools.push(iconButton(ICONS.export, "Export: one HTML file, or React components", () => exportDesign(store, workspace, name, canvas.doc, host, toast)));
      tools.push(el("span", "dw-sep"));
    }
    const panelIcon = (chat: boolean, d: string, label: string) => iconButton(d, label, () => {
      if (columnOn && panel.chatOn === chat) return setColumn(false);
      panel.choose(chat);
      if (!columnOn) setColumn(true);
      else drawTop();
    }, columnOn && panel.chatOn === chat);
    tools.push(panelIcon(false, ICONS.inspector, "Inspector"), panelIcon(true, ICONS.chat, "Agent chat"));
    const gap = tools.findIndex((t) => t.classList.contains("dw-gap"));
    // The design list stays put: an open list would be lost if it moved.
    while (manager.el.nextSibling) manager.el.nextSibling.remove();
    if (manager.el.parentElement !== leftPill) leftPill.replaceChildren(manager.el);
    leftPill.append(...tools.slice(1, gap));
    const right = el("div", "dw-pill");
    right.append(...tools.slice(gap + 1));
    if (top.firstElementChild !== leftPill) top.replaceChildren(leftPill);
    while (leftPill.nextSibling) leftPill.nextSibling.remove();
    top.append(el("span", "dw-gap"), right);
  };

  /** Tools that belong together share a button (mockup kanvas-toolbar-grup.png, A): the icon
   *  takes the tool shown on it, the small arrow opens the list; the one picked last stays. */
  const GROUPS: { key: string; label: string; items: ToolItem[] }[] = [
    { key: "frame", label: "Frame tools", items: [FRAME, SECTION, SLICE] },
    { key: "shape", label: "Shapes", items: SHAPES },
    { key: "pen", label: "Pen tools", items: [PEN, PENCIL] },
    { key: "text", label: "Text tools", items: [TEXT, TEXT_PATH] },
  ];
  const picked = new Map<string, ToolItem>(GROUPS.map((g) => [g.key, g.items[0]]));
  let openGroup = "";
  const toolButton = ([tool, label, key, d]: ToolItem, on: boolean, run: () => void, cls = "") => {
    const b = el("button", `dw-t${on ? " on" : ""}${cls}`);
    b.type = "button";
    b.setAttribute("aria-label", key ? `${label} (${key})` : label);
    b.dataset.tip = key ? `${label}  ${key}` : label;
    const s = document.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", d);
    s.append(p);
    b.append(s);
    b.addEventListener("click", run);
    void tool;
    return b;
  };
  const drawBar = () => {
    bar.replaceChildren();
    bar.hidden = !name;
    const tool = (item: ToolItem) => toolButton(item, canvas.tool === item[0], () => {
      openGroup = "";
      canvas.setTool(item[0]);
    });
    const group = (key: string) => {
      const g = GROUPS.find((x) => x.key === key)!;
      // A tool of the group chosen elsewhere (a shortcut) shows on its button.
      const active = g.items.find((x) => x[0] === canvas.tool);
      if (active) picked.set(key, active);
      const item = picked.get(key)!;
      const wrap = el("span", "dw-grp");
      const chev = el("button", `dw-chev${openGroup === key ? " on" : ""}`);
      chev.type = "button";
      chev.setAttribute("aria-label", g.label);
      chev.dataset.tip = g.label;
      chev.innerHTML = '<svg viewBox="0 0 10 10"><path d="M2 4l3 3 3-3"/></svg>';
      chev.addEventListener("click", () => {
        openGroup = openGroup === key ? "" : key;
        drawBar();
      });
      wrap.append(tool(item), chev);
      if (openGroup === key) {
        const menu = el("div", "dw-menu");
        for (const it of g.items) {
          const row = el("button", it === item ? "on" : "");
          row.type = "button";
          row.append(el("span", "", it[1]), el("em", "", it[2]));
          row.addEventListener("click", () => {
            picked.set(key, it);
            openGroup = "";
            canvas.setTool(it[0]);
          });
          menu.append(row);
        }
        wrap.append(menu);
      }
      return wrap;
    };
    bar.append(tool(SELECT), group("frame"), group("shape"), group("pen"), group("text"));
    bar.append(toolButton(["select", "Image", "", IMAGE], false, () => pickImage((url, w, h) => addImage(canvas, url, w, h))));
    bar.append(tool(COMMENT), el("span", "dw-bar-sep"));
    bar.append(toolButton(["select", "Create component", "Ctrl+Alt+K", COMPONENT], false, () => makeComponentOf(canvas)));
    bar.append(tool(HAND));
  };

  /** A note on a screen: written, read, finished. */
  const commentCard = (at: { x: number; y: number }, existing: DrawComment | null, place: { screen: string; x: number; y: number } | null) => {
    host.querySelector(".dw-note")?.remove();
    const card = el("div", "dw-note");
    const r = host.getBoundingClientRect();
    Object.assign(card.style, { left: `${Math.min(r.width - 280, Math.max(8, at.x - r.left + 12))}px`, top: `${Math.min(r.height - 180, Math.max(8, at.y - r.top))}px` });
    card.addEventListener("pointerdown", (e) => e.stopPropagation());
    const close = () => card.remove();
    const btn = (label: string, primary: boolean, run: () => void) => {
      const x = el("button", primary ? "btn pri" : "btn", label);
      x.type = "button";
      x.addEventListener("click", run);
      return x;
    };
    const row = el("div", "dw-note-acts");
    if (existing) {
      card.append(el("b", "", existing.author), el("p", "", existing.text));
      row.append(
        btn("Delete", false, () => {
          changeComment(canvas, existing.id, (c, list) => list.splice(list.indexOf(c), 1));
          close();
        }),
        btn("Resolve", true, () => {
          changeComment(canvas, existing.id, (c) => (c.done = true));
          close();
        }),
        btn("Close", false, close),
      );
    } else if (place) {
      const input = el("textarea", "vin");
      input.rows = 3;
      input.placeholder = "Write a comment. Agents can read it with kanvas_baca.";
      card.append(input);
      row.append(btn("Cancel", false, close), btn("Save", true, () => {
        const text = input.value.trim();
        if (!text) return input.focus();
        saveComment(canvas, place, text, "You");
        close();
      }));
      window.setTimeout(() => input.focus());
    }
    card.append(row);
    host.append(card);
  };

  const create = (value: string) => {
    const typed = value.trim();
    if (!typed) return;
    if (!/^[\p{L}\p{N} _-]{1,80}$/u.test(typed)) return toast("Names may use letters, numbers, spaces, - and _.");
    if (names.includes(typed)) return void open(typed);
    name = typed;
    names = [typed, ...names];
    canvas.set(emptyDoc());
    canvas.addScreen(PRESETS[0].name, PRESETS[0].w, PRESETS[0].h);
    refresh();
  };

  const open = async (n: string) => {
    try {
      const doc = await store.backend.designDocLoad(workspace, n);
      name = n;
      status = "";
      canvas.set(normalize(doc));
      window.requestAnimationFrame(() => canvas.fit());
    } catch (e) {
      toast(String(e));
    }
    refresh();
  };

  const loadList = async () => {
    names = workspace ? (await store.backend.designs(workspace).catch(() => [])).map((d) => d.name) : [];
    if (!name && names.length) await open(names[0]);
    else refresh();
  };

  const refresh = () => {
    drawSide();
    drawTop();
    drawBar();
    props.paint();
    canvas.render();
  };

  /** Ctrl+K: every action, screen and page by name. */
  const commands = (): Command[] => {
    const doc = canvas.doc;
    const use = (t: Tool) => () => canvas.setTool(t);
    const list: Command[] = [
      { label: "Select tool", hint: "V", run: use("select") },
      { label: "Create frame", hint: "F", run: use("frame") },
      { label: "Create section", hint: "Shift+S", run: use("section") },
      { label: "Rectangle", hint: "R", run: use("rect") },
      { label: "Ellipse", hint: "O", run: use("ellipse") },
      { label: "Star", run: use("star") },
      { label: "Polygon", run: use("polygon") },
      { label: "Arrow", hint: "Shift+L", run: use("arrow") },
      { label: "Pen", hint: "P", run: use("pen") },
      { label: "Text", hint: "T", run: use("text") },
      { label: "Comment", hint: "C", run: use("comment") },
      { label: "Create component", hint: "Ctrl+Alt+K", run: () => makeComponentOf(canvas) },
      { label: "Group selection", hint: "Ctrl+G", run: () => groupSelected(canvas) },
      { label: "Ungroup", hint: "Ctrl+Shift+G", run: () => ungroupSelected(canvas) },
      ...(["left", "hcenter", "right", "top", "vcenter", "bottom"] as const).map((how) => ({ label: `Align ${how === "hcenter" ? "horizontal centres" : how === "vcenter" ? "vertical centres" : how}`, run: () => alignSelected(canvas, how) })),
      { label: "Tidy screens", run: () => tidy(canvas) },
      { label: "Fit all", hint: "Ctrl+0", run: () => canvas.fit() },
      { label: "Manage variables", run: openVariables },
      { label: "Preview in browser", hint: "Ctrl+Alt+P", run: preview },
      { label: "Export", run: () => exportDesign(store, workspace, name, canvas.doc, host, toast) },
      { label: "Ask an agent about this…", run: () => send.openNow() },
    ];
    for (const p of doc.pages ?? []) list.push({ label: `Go to page: ${p}`, run: () => {
      canvas.setPage(p);
      drawSide();
    } });
    for (const s of doc.screens) list.push({ label: `Go to screen: ${s.name}`, run: () => {
      canvas.select(s.id);
      canvas.focus(s.id);
      drawSide();
    } });
    for (const k of doc.components ?? []) list.push({ label: `Insert component: ${k.name}`, run: () => addInstance(canvas, k.id) });
    return list;
  };
  // Before the window's own Ctrl+K, while the canvas is on screen.
  window.addEventListener("keydown", (e) => {
    if (!shownNow || !name || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k" || e.altKey || e.shiftKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    openCommands(host, commands);
  }, true);

  /** Windows may name one folder as \\\\?\\D:\\Dev and D:\\Dev, in either case. */
  const samePath = (a: string, b: string) => {
    const norm = (p: string) => p.replace(/^\\\\\?\\/, "").replace(/[\\/]+$/, "").toLowerCase();
    return norm(a) === norm(b);
  };
  const sameDesign = (root: string, n: string) => samePath(root, workspace) && n === name;
  const notice = agentNotice(root);
  bindDrawAgent(store, {
    doc: (root, n) => (sameDesign(root, n) ? canvas.doc : null),
    applied: (root, n, a, session) => {
      if (!sameDesign(root, n)) return;
      const who = store.session(session);
      const agent = store.agent(who?.agent ?? "");
      canvas.preparing(null);
      canvas.applyAgent(a, agent?.name ?? "Agent", agent?.color ?? "#e08a5f");
      drawSide();
      // Where it works, said where the owner looks: a screen on another page is otherwise invisible.
      const s = a.screens.map((id) => a.doc.screens.find((x) => x.id === id)).find(Boolean);
      if (s) notice.show(`${agent?.name ?? "Agent"} is designing ${s.name}${s.page && s.page !== canvas.page ? ` on ${s.page}` : ""}`, agent?.color ?? "#e08a5f", "Show", () => canvas.focus(s.id), BUSY_MS);
    },
    activity: (root, n, tool, session, args) => {
      if (!samePath(root, workspace)) return;
      const agent = store.agent(store.session(session)?.agent ?? "");
      const here = !n || sameDesign(root, n);
      notice.show(`${agent?.name ?? "An agent"} ${doing(tool, args)}${n ? ` · ${n}` : ""}`, agent?.color ?? "#e08a5f", here ? "Fit" : "Open", () => (here ? canvas.fit() : void open(n)), BUSY_MS);
      // A skeleton where the next screen will appear while it is prepared; the screen itself replaces it.
      // Nothing (or an empty design) open: the agent's design opens here on its first save, so its skeleton shows here too.
      if (!here && name && canvas.doc.screens.length) return;
      const next = nextScreen(tool, args, here ? canvas.doc : { screens: [] });
      const color = agent?.color ?? "#e08a5f";
      if (next !== null) canvas.preparing({ text: next ? `${agent?.name ?? "Agent"} is drawing ${next}` : `${agent?.name ?? "Agent"} ${doing(tool, args)}`, color }, BUSY_MS);
      else canvas.preparing(null);
    },
    saved: (root, n, session, doc) => {
      if (!samePath(root, workspace)) return;
      if (!names.includes(n)) names = [n, ...names];
      const agent = store.agent(store.session(session ?? "")?.agent ?? "");
      // Nothing open yet: the design the agent is working on, on the canvas at once,
      // so its next batch finds it open and is shown being built.
      // An empty design open counts as nothing open: there is nothing to lose by following the agent.
      if ((!name || (n !== name && !canvas.doc.screens.length)) && shownNow) {
        notice.show(`${agent?.name ?? "An agent"} started "${n}"`, agent?.color ?? "#e08a5f", "Fit", () => canvas.fit());
        if (!doc) return void open(n);
        name = n;
        status = "";
        canvas.set(normalize(doc));
        return refresh();
      }
      drawSide();
      notice.show(`${agent?.name ?? "An agent"} changed "${n}"`, agent?.color ?? "#e08a5f", "Open", () => void open(n), BUSY_MS);
    },
  });

  let shownNow = false;
  const view: View = {
    side,
    main: root,
    enter() {
      canvas.active = true;
      shownNow = true;
      panel.show(true);
      try {
        columnOn = localStorage.getItem(COLUMN_KEY) !== "0";
      } catch {
        // Shown.
      }
      design.classList.toggle("dw-nocol", !columnOn);
      workspace = currentWorkspace(store);
      const requested = nextDesign;
      nextDesign = "";
      if (requested) {
        void store.backend.designs(workspace).then((docs) => {
          names = docs.map((doc) => doc.name);
          return open(requested);
        }).catch((e) => toast(String(e)));
      } else void loadList();
    },
    leave() {
      canvas.active = false;
      shownNow = false;
      panel.show(false);
    },
  };
  store.subscribe(() => {
    if (!shownNow) return;
    panel.refresh();
    send.refresh();
  });
  return view;
}
