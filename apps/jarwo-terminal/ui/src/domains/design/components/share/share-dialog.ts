// Desain → Kanvas, "Ekspor": which screens, one HTML file or React, the files it
// makes with what is in them, and where they go (jarwo-export in the workspace
// unless a folder is picked, seen before anything is written). Mockup
// kanvas-komponen.png.
import { el } from "@shared/helpers/dom";
import { toPresentationPage, toPrototypePage, toReact, toSinglePage, type ExportFile } from "../../export/export";
import { pageOf, type DrawDoc } from "../../model/document";
import { withoutReferences } from "../../references/refs";
import type { Store } from "@app/state/store";

const DEST_KEY = "jarwo.terminal.draw-export-dest:";
const SHOWN_LINES = 400;

type Format = "html" | "react" | "presentation";
/** Screens in one presentation picture. */
const PRESENTED = 4;

/** The page's screens as a clickable prototype in the PC's browser: links, transitions, motions,
 *  hover and press all work as in the exported HTML. It starts on the screen being looked at. */
export function previewDesign(store: Store, workspace: string, name: string, whole: DrawDoc, page: string, current: string | undefined, toast: (t: string) => void): void {
  const doc = withoutReferences(whole);
  const here = doc.screens.filter((s) => pageOf(doc, s) === page);
  const screens = here.length ? here : doc.screens;
  if (!screens.length) return toast("No screens to preview yet");
  const file = `${name}-preview.html`;
  toast("Opening the preview in your browser…");
  void store.backend.designWriteExport(workspace, "", `${name}-preview`, [{ path: file, content: toPrototypePage(doc, name, screens, current) }])
    .then((done) => store.backend.designExportOpen(done.dir, file))
    .catch((e) => toast(`Preview failed: ${e instanceof Error ? e.message : e}`));
}

export function exportDesign(store: Store, workspace: string, name: string, whole: DrawDoc, host: HTMLElement, toast: (t: string) => void): void {
  // References the owner marked are not part of the design.
  const doc = withoutReferences(whole);
  host.querySelector(".dx-dim")?.remove();
  const dim = el("div", "dx-dim");
  const card = el("div", "dx");
  dim.append(card);
  host.append(dim);
  let format: Format = "react";
  let opened = "";
  let dest = "";
  try {
    dest = localStorage.getItem(DEST_KEY + workspace) ?? "";
  } catch {
    // jarwo-export.
  }
  const close = () => dim.remove();
  dim.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    if (e.target === dim) close();
  });
  const presented = () => doc.screens.slice(0, PRESENTED);
  const files = (): ExportFile[] =>
    format === "react" ? toReact(doc)
    : format === "presentation" ? [false, true].map((dark) => ({ path: `presentasi-${dark ? "gelap" : "terang"}.png`, content: `Screens in phone frames, ${dark ? "dark" : "light"}:\n${presented().map((x) => `- ${x.name}`).join("\n")}` }))
    : [{ path: `${name}.html`, content: toSinglePage(doc, name) }];
  const folder = () => `${name}-${format}`;

  const paint = () => {
    const list = files();
    if (!list.some((f) => f.path === opened)) opened = list.find((f) => f.path.startsWith("components/") && f.path.endsWith(".tsx"))?.path ?? list[0]?.path ?? "";
    card.replaceChildren();
    const seg = el("div", "seg dx-seg");
    for (const [f, label] of [["html", "One HTML file"], ["react", "React"], ["presentation", "Presentation"]] as const) {
      const b = el("button", f === format ? "on" : "", label);
      b.type = "button";
      b.addEventListener("click", () => {
        format = f;
        paint();
      });
      seg.append(b);
    }
    const head = el("div", "dx-head");
    head.append(el("b", "", "Export"), el("span", "dx-count", `${doc.screens.length} screens · ${doc.components?.length ?? 0} components · ${list.length} files`), seg);
    const tree = el("div", "dx-tree");
    let dir = "";
    for (const f of list) {
      const at = f.path.lastIndexOf("/");
      const d = at < 0 ? "" : f.path.slice(0, at + 1);
      if (d && d !== dir) tree.append(el("div", "dx-dir", d));
      dir = d;
      const row = el("button", `dx-file${f.path === opened ? " on" : ""}${d ? " in" : ""}`, f.path.slice(at + 1));
      row.type = "button";
      row.addEventListener("click", () => {
        opened = f.path;
        paint();
      });
      tree.append(row);
    }
    const body = list.find((f) => f.path === opened)?.content ?? "";
    const lines = body.split("\n");
    const code = el("pre", "dx-code", lines.slice(0, SHOWN_LINES).join("\n") + (lines.length > SHOWN_LINES ? `\n… ${lines.length - SHOWN_LINES} more lines` : ""));
    const res = el("div", "dx-res");
    res.append(tree, code);
    const where = `${dest || `${workspace.replace(/[\\/]+$/, "")}\\jarwo-export`}\\${folder()}\\`;
    const path = el("code", "dx-path", where);
    path.title = where;
    const b = (label: string, primary: boolean, run: () => void) => {
      const x = el("button", primary ? "btn pri" : "btn", label);
      x.type = "button";
      x.addEventListener("click", run);
      return x;
    };
    const foot = el("div", "dx-foot");
    foot.append(el("span", "dx-k", "To"), path, b("Change folder", false, () => {
      void store.backend.designExportPick().then((picked) => {
        if (!picked) return;
        dest = picked;
        try {
          localStorage.setItem(DEST_KEY + workspace, picked);
        } catch {
          // Asked again next time.
        }
        paint();
      }, (e) => toast(String(e)));
    }), el("span", "dx-gap"), b("Cancel", false, close), b("Export", true, () => {
      const write = format === "presentation"
        ? Promise.all([false, true].map((dark) => {
            const page = toPresentationPage(doc, presented(), dark, dark ? "#c9d1c3" : "#e7e2d8");
            return store.backend.designPresent(workspace, name, page.html, page.width, dark);
          })).then((made) => ({ files: made.length, dir: made[0].replace(/[\\/][^\\/]+$/, "") }))
        : store.backend.designWriteExport(workspace, dest, folder(), list);
      void write.then((done) => {
        card.replaceChildren(el("b", "", "Export finished"), el("p", "dx-count", `${done.files} files in:`), el("code", "dx-path", done.dir));
        const row = el("div", "dx-foot");
        row.append(el("span", "dx-gap"), b("Open folder", true, () => void store.backend.designExportReveal(done.dir).catch((e) => toast(String(e)))), b("Close", false, close));
        card.append(row);
      }, (e) => toast(`Export failed: ${e}`));
    }));
    card.append(head, res, foot);
  };
  paint();
}
