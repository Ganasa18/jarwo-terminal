// Import Graph (Koma's import graph): which file uses which in a folder of
// the workspace (domains/workspace/import_graph.rs reads Rust, TS/JS and Python imports),
// laid out left to right from the files nothing imports. Files git sees as
// changed are marked; picking one shows what it uses and what uses it, and
// "Tambahkan ke chat" gives that to an agent.
import { el } from "@shared/helpers/dom";
import type { ImportGraph } from "@shared/api/types";
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { currentWorkspace, workspacePicker } from "../workspace-picker/workspace-picker";
import { sendToSession, sessionField, sessionPicker } from "@domains/session/components/session-picker";
import { sideHead, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { toast } from "@shared/ui/organisms/toast/toast";

const SVG = "http://www.w3.org/2000/svg";
const COL = 230;
const ROW = 34;
const NODE_W = 190;
const NODE_H = 24;
const FOLDER_KEY = "jarwo.terminal.graph-folder";

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

export function graphView(store: Store): View {
  const side = el("div");
  const { root, body } = viewMain("Import Graph", "File mana memakai file mana");
  const scroll = el("div", "gcanvas");
  const board = svg("svg", { class: "gboard igraph" });
  scroll.append(board);
  const detail = el("div", "gdetail");
  body.classList.add("full");
  body.append(scroll, detail);

  let workspace = currentWorkspace(store);
  let folder = savedFolder(workspace);
  let graph: ImportGraph | null = null;
  let hot = new Set<string>();
  let picked = "";
  let error = "";
  let active = false;

  const uses = (id: string) => graph?.edges.filter((e) => e[0] === id).map((e) => e[1]) ?? [];
  const usedBy = (id: string) => graph?.edges.filter((e) => e[1] === id).map((e) => e[0]) ?? [];

  const drawSide = () => {
    const picker = workspacePicker(store, (path) => {
      workspace = path;
      folder = savedFolder(path);
      void load();
    });
    const input = el("input", "vin vfilter");
    input.value = folder;
    input.placeholder = "Folder, mis. apps/jarwo-buddy/src (kosong = semua)";
    input.title = "Folder di dalam workspace; Enter untuk membaca";
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      folder = input.value.trim().replace(/^[\\/]+|[\\/]+$/g, "");
      try {
        localStorage.setItem(`${FOLDER_KEY}:${workspace}`, folder);
      } catch {
        // Typed again next time.
      }
      void load();
    });
    side.replaceChildren(sideHead("Import Graph", { label: "⟳", title: "Baca ulang", run: () => void load() }), picker, input);
    if (!graph) {
      side.append(el("p", "none", error || "Membaca impor…"));
      return;
    }
    const langs = new Set(graph.nodes.map((n) => n.lang));
    side.append(sideSection(`${graph.nodes.length} file · ${graph.edges.length} impor · ${[...langs].join(", ") || "—"}`));
    if (graph.truncated) side.append(el("p", "none", "Folder besar: hanya 800 file pertama yang dibaca. Persempit foldernya."));
    const ranked = [...graph.nodes].sort((a, b) => usedBy(b.id).length - usedBy(a.id).length || a.id.localeCompare(b.id));
    for (const n of ranked.slice(0, 300)) {
      const row = el("button", `vrow${n.id === picked ? " on" : ""}${hot.has(n.id) ? " hot" : ""}`);
      row.type = "button";
      row.title = n.id;
      row.append(el("span", "l", n.id.split("/").pop()!), el("span", "r", `←${usedBy(n.id).length} →${uses(n.id).length}`));
      row.addEventListener("click", () => pick(n.id, true));
      side.append(row);
    }
  };

  /** Columns by depth: a file sits right of everything that imports it. */
  const layout = (g: ImportGraph): Map<string, { x: number; y: number }> => {
    const depth = new Map(g.nodes.map((n) => [n.id, 0]));
    for (let round = 0; round < Math.min(g.nodes.length, 40); round++) {
      let changed = false;
      for (const [from, to] of g.edges) {
        const d = depth.get(from)! + 1;
        if (d > depth.get(to)! && d < 12) {
          depth.set(to, d);
          changed = true;
        }
      }
      if (!changed) break;
    }
    const columns = new Map<number, string[]>();
    for (const n of g.nodes) columns.set(depth.get(n.id)!, [...(columns.get(depth.get(n.id)!) ?? []), n.id]);
    const at = new Map<string, { x: number; y: number }>();
    for (const [d, ids] of columns) ids.sort().forEach((id, i) => at.set(id, { x: 20 + d * COL, y: 20 + i * ROW }));
    return at;
  };

  const draw = () => {
    board.replaceChildren();
    if (!graph) return;
    const at = layout(graph);
    const width = Math.max(...[...at.values()].map((p) => p.x), 0) + NODE_W + 40;
    const height = Math.max(...[...at.values()].map((p) => p.y), 0) + NODE_H + 40;
    board.setAttribute("width", String(width));
    board.setAttribute("height", String(height));
    const near = picked ? new Set([picked, ...uses(picked), ...usedBy(picked)]) : null;
    const edges = svg("g", { class: "gedges" });
    for (const [from, to] of graph.edges) {
      const a = at.get(from);
      const b = at.get(to);
      if (!a || !b) continue;
      const lit = picked && (from === picked || to === picked);
      const x1 = a.x + NODE_W;
      const y1 = a.y + NODE_H / 2;
      const x2 = b.x;
      const y2 = b.y + NODE_H / 2;
      const back = x2 <= x1;
      const d = back ? `M${a.x} ${y1}C${a.x - 60} ${y1} ${x2 - 60} ${y2} ${x2} ${y2}` : `M${x1} ${y1}C${x1 + 50} ${y1} ${x2 - 50} ${y2} ${x2} ${y2}`;
      edges.append(svg("path", { d, class: `${lit ? (from === picked ? "out" : "in") : ""}${near && !lit ? " dim" : ""}` }));
    }
    board.append(edges);
    for (const n of graph.nodes) {
      const p = at.get(n.id)!;
      const g = svg("g", { class: `gfile ${n.lang}${hot.has(n.id) ? " hot" : ""}${n.id === picked ? " on" : ""}${near && !near.has(n.id) ? " dim" : ""}`, transform: `translate(${p.x} ${p.y})` });
      g.append(svg("rect", { width: NODE_W, height: NODE_H, rx: 6 }));
      const t = svg("text", { x: 10, y: NODE_H / 2, "dominant-baseline": "middle" });
      const short = n.id.split("/").slice(-2).join("/");
      t.textContent = short.length > 28 ? `…${short.slice(-27)}` : short;
      const tip = svg("title");
      tip.textContent = `${n.id} · ${n.lines} baris`;
      g.append(t, tip);
      g.addEventListener("click", () => pick(n.id === picked ? "" : n.id));
      board.append(g);
    }
  };

  const drawDetail = () => {
    detail.replaceChildren();
    if (!picked || !graph) {
      detail.append(el("p", "none", graph ? "Klik file untuk melihat apa yang dipakainya dan siapa yang memakainya. Oranye = berubah di git." : ""));
      return;
    }
    const node = graph.nodes.find((n) => n.id === picked);
    const list = (title: string, ids: string[]) => {
      const box = el("div", "gd-list");
      box.append(el("b", "", `${title} · ${ids.length}`));
      for (const id of ids.slice(0, 40)) {
        const b = el("button", "gd-item", id);
        b.type = "button";
        b.addEventListener("click", () => pick(id, true));
        box.append(b);
      }
      return box;
    };
    const head = el("div", "gd-head");
    head.append(el("b", "", picked), el("span", "", `${node?.lines ?? 0} baris${hot.has(picked) ? " · berubah" : ""}`));
    const target = sessionPicker(store, workspace);
    const send = el("button", "btn pri", "Tambahkan ke chat");
    send.type = "button";
    send.disabled = target.disabled;
    send.addEventListener("click", () => {
      const where = folder ? `${folder}/` : "";
      const text = `Import graph ${where}${picked}: memakai ${uses(picked).map((x) => where + x).join(", ") || "tidak ada"}; dipakai oleh ${usedBy(picked).map((x) => where + x).join(", ") || "tidak ada"}.`;
      send.disabled = true;
      void sendToSession(store, target.value, text).then(() => toast("Dikirim ke agen."), (e) => toast(String(e))).finally(() => (send.disabled = false));
    });
    const acts = el("div", "vacts");
    acts.append(sessionField(store, target), send);
    detail.append(head, el("div", "gd-cols"), acts);
    detail.querySelector(".gd-cols")!.append(list("Memakai", uses(picked)), list("Dipakai oleh", usedBy(picked)));
  };

  const pick = (id: string, scrollTo = false) => {
    picked = id;
    drawSide();
    draw();
    drawDetail();
    if (scrollTo) board.querySelector(".gfile.on")?.scrollIntoView({ block: "center", inline: "center" });
  };

  const load = async () => {
    graph = null;
    error = "";
    picked = "";
    drawSide();
    draw();
    drawDetail();
    if (!workspace) {
      error = "Tambahkan workspace di Sesi dulu.";
      return drawSide();
    }
    try {
      const [g, git] = await Promise.all([store.backend.importGraph(workspace, folder), store.backend.git(workspace).catch(() => null)]);
      graph = g;
      const base = norm(`${workspace}/${folder}`);
      const changed = new Set((git?.changes ?? []).map(([p]) => norm(`${git!.root}/${p}`)));
      hot = new Set(g.nodes.map((n) => n.id).filter((id) => changed.has(norm(`${base}/${id}`))));
    } catch (e) {
      error = String(e);
    }
    if (active) {
      drawSide();
      draw();
      drawDetail();
    }
  };

  return {
    side,
    main: root,
    enter() {
      active = true;
      const now = currentWorkspace(store);
      if (now !== workspace || !graph) {
        workspace = now;
        folder = savedFolder(now);
        void load();
      }
    },
    leave() {
      active = false;
    },
  };
}

function savedFolder(workspace: string): string {
  try {
    return localStorage.getItem(`${FOLDER_KEY}:${workspace}`) ?? "";
  } catch {
    return "";
  }
}
