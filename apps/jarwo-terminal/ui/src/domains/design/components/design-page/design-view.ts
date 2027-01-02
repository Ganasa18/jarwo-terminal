// Design → Canvas: screens and components in one document, drawn by hand or by
// an agent (domains/design/agent/agent.ts), exported to HTML or React
// (components/share). Left: the designs, then layers or components
// (components/side-panel). Middle: the canvas with its tools in a floating bar
// at the bottom. Right, docked as in Figma: Export on top, then the Design tab
// (the inspector) or the Agent tab (the chat about the selection).
//
// Files and saving: hooks/use-design-files.ts. The canvas, inspector, side
// panel, timeline and chat are their own components; this container puts them
// together with parts/ (bars, comments, commands, drops, agents).
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import type { Requests } from "@domains/session";
import { sessionPicker } from "@domains/session/components/session-picker";
import { currentWorkspace, workspacePicker } from "@domains/workspace/components/workspace-picker";
import { el } from "@shared/helpers/dom";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { toast } from "@shared/ui/organisms/toast/toast";
import { scrollFade } from "../../helpers/scroll-fade";
import { useDesignFiles } from "../../hooks/use-design-files";
import { emptyDoc, normalize, PRESETS } from "../../model/document";
import { ownerAsked } from "../../review/review";
import { DesignChat, DesignPanel } from "../agent-chat/design-chat";
import { DrawCanvas } from "../canvas/canvas";
import { designManager } from "../design-manager/design-manager";
import { DrawProps } from "../inspector/inspector";
import { openLibrary } from "../library/library";
import { openCommands } from "../menus/command-menu";
import { previewDesign } from "../share/share-dialog";
import { variablesDialog } from "../side-panel/sections/variables";
import { DrawSide } from "../side-panel/side-panel";
import { MotionTimeline } from "../timeline/timeline";
import type { PageCtx } from "./context";
import { syncAgents } from "./parts/agent-sync";
import { commands } from "./parts/commands";
import { commentCard } from "./parts/comment-card";
import { acceptDrops, pickImage, useReference } from "./parts/drop-paste";
import { exportLayer } from "./parts/layer-export";
import { chatLabel, wrapMessage } from "./parts/message-context";
import { stepBar } from "./parts/step-bar";
import { toolBar } from "./parts/tool-bar";
import { exportAll, pageChrome } from "./parts/chrome";

export { openDesignNext } from "../../hooks/use-design-files";

const COLUMN_KEY = "jarwo.terminal.draw-column";

export function drawView(store: Store, requests: Requests): View {
  const side = el("div", "dw-side");
  const sideBody = el("div", "dw-side-body");
  scrollFade(sideBody);
  const { root, body } = viewMain("Design · Canvas", "Screens and components in one document — .jarwo/designs");
  const top = el("div", "dtools");
  const design = el("div", "design dw-design");
  const stage = el("div", "dstage");
  const bar = el("div", "dw-bar");
  const host = el("div", "dw-host");
  let agentsKey = "";
  let columnOn = true;
  let shownNow = false;

  const files = useDesignFiles(store, {
    doc: () => canvas.doc,
    show(doc) {
      canvas.set(normalize(doc));
      window.requestAnimationFrame(() => canvas.fit());
    },
    load: (doc) => canvas.set(normalize(doc)),
    fresh() {
      canvas.set(emptyDoc());
      canvas.addScreen(PRESETS[0].name, PRESETS[0].w, PRESETS[0].h);
    },
    clear: () => canvas.set(emptyDoc()),
  }, { notify: toast, workspace: () => currentWorkspace(store) });

  const canvas: DrawCanvas = new DrawCanvas({
    title: () => files.state.value.name,
    changed: (commit) => {
      if (commit && files.state.value.name) files.save();
      drawTop();
      steps.draw();
      if (commit) drawSide();
      if (commit && timeline?.isOpen) {
        timeline.hold();
        timeline.paint();
      }
    },
    selection: () => {
      props.paint();
      drawSide();
      drawBar();
      steps.draw();
      // The chat's chip names what goes with the next message.
      panel.refresh();
    },
    tool: () => {
      drawBar();
      // The Frame tool shows the sizes in the Design tab.
      props.paint();
    },
    comment: (at, existing, place) => commentCard(canvas, host, at, existing, place),
    agents: () => {
      const now = JSON.stringify(canvas.working().map((w) => [w.name, w.screen, w.left]));
      if (now !== agentsKey) {
        agentsKey = now;
        drawSide();
      }
    },
  });
  const openVariables = () => variablesDialog(canvas, host);
  const left = new DrawSide(canvas, () => drawSide(), () => files.state.value.name, () => timeline);
  let chosen = "";
  const picker = () => {
    const next = sessionPicker(store, files.state.value.workspace);
    if (chosen && [...next.options].some((o) => o.value === chosen)) next.value = chosen;
    next.addEventListener("change", () => {
      chosen = next.value;
      panel.paint();
    });
    return next;
  };

  const ctx: PageCtx = {
    store, files, s: files.state.value, canvas, host, design,
    panel: () => panel,
    picker,
    askAgent: () => {
      panel.choose(true);
      if (!columnOn) setColumn(true);
    },
    drawSide: () => drawSide(),
    drawTop: () => drawTop(),
    drawBar: () => drawBar(),
    openVariables,
    preview: () => preview(),
    setColumn: (on) => setColumn(on),
    columnOn: () => columnOn,
    pickImage,
  };

  // The motion timeline under the canvas.
  const timeline: MotionTimeline = new MotionTimeline(canvas, host, {
    changed: () => {
      props.paint();
      drawSide();
    },
  });
  const props = new DrawProps(canvas, {
    variables: openVariables, pickImage, toast,
    exportDesign: () => exportAll(ctx),
    exportLayer: (layer, format, scale) => exportLayer(ctx, layer, format, scale),
    backend: store.backend,
    library: () => openLibrary(store.backend, design, toast, { use: (d) => useReference(ctx, d) }),
    timeline,
  });
  const panel = new DesignPanel(props.root, new DesignChat(store, requests, () => picker(), {
    label: () => chatLabel(canvas),
    wrap: (text) => wrapMessage(canvas, files.state.value.name, text),
    sent: () => ownerAsked(files.state.value.name),
  }, () => []), design, () => {
    const p = picker();
    return p.disabled ? "" : p.value;
  });
  const steps = stepBar(ctx);
  host.append(canvas.root, timeline.root, steps.root, bar);
  top.classList.add("dw-top");
  top.dataset.drag = "";
  stage.append(host);
  root.prepend(top);
  root.classList.add("dw-main");
  design.append(stage, panel.root);
  body.classList.add("full");
  body.append(design);
  acceptDrops(ctx);

  function drawSide(): void {
    sideBody.replaceChildren(...(ctx.s.name ? left.paint() : [el("p", "none", "No designs yet. Create one from the list above.")]));
  }
  /** The right column can be put away for a full canvas. */
  function setColumn(on: boolean): void {
    columnOn = on;
    design.classList.toggle("dw-nocol", !on);
    try {
      localStorage.setItem(COLUMN_KEY, on ? "1" : "0");
    } catch {
      // Only the choice is lost.
    }
    drawTop();
  }
  function preview(): void {
    if (ctx.s.name) previewDesign(store, ctx.s.workspace, ctx.s.name, canvas.doc, canvas.page, canvas.currentScreen()?.name, toast);
  }
  document.addEventListener("keydown", (e) => {
    if (canvas.active && (e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === "p") {
      e.preventDefault();
      preview();
    }
  });
  const manager = designManager(store, () => ({
    workspace: ctx.s.workspace,
    current: ctx.s.name,
    workspacePicker: workspacePicker(store, (path) => files.workspaceChanged(path)),
    open: (n) => void files.open(n),
    create: (value) => files.create(value),
    toast,
    changed: (change) => files.listChanged(change),
  }));
  const chrome = pageChrome(ctx, top, manager);
  const drawTop = chrome.draw;
  panel.header = chrome.head;
  side.append(chrome.file, sideBody);
  const drawBar = toolBar(ctx, bar).draw;
  function refresh(): void {
    drawSide();
    drawTop();
    drawBar();
    steps.draw();
    props.paint();
    canvas.render();
  }
  files.state.subscribe(refresh);
  files.status.subscribe(drawTop);

  // Ctrl+K: before the window's own, while the canvas is on screen. Ctrl+: the right column.
  window.addEventListener("keydown", (e) => {
    if (!shownNow || !ctx.s.name || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    if (e.key === "\\") {
      e.preventDefault();
      return setColumn(!columnOn);
    }
    if (e.key.toLowerCase() !== "k") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    openCommands(host, () => commands(ctx));
  }, true);
  syncAgents(ctx, root, () => shownNow, steps.writer);

  store.subscribe(() => {
    if (!shownNow) return;
    panel.refresh();
    panel.paintHead();
  });
  return {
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
      files.enter();
    },
    leave() {
      canvas.active = false;
      shownNow = false;
      panel.show(false);
    },
  };
}
