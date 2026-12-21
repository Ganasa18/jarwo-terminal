// An agent's diagram tools, answered in the window (domains/diagram/mod.rs
// asks): diagram_baca reads the workspace's diagrams as text, diagram_tulis
// writes one from Mermaid or Urutan text. The diagram open on the page is
// read as it is on screen and shown again when written; every write is kept
// as an AgentChange so the owner can see it and take it back. One request
// at a time, so two writes cannot overwrite each other. A written diagram is
// also drawn as a PNG for the Chat card (routes/ws/cards.rs reads the
// `[diagram:<name> @ <png>]` marker in the answer).
import type { Store } from "@app/state/store";
import type { Diagram } from "@shared/api/types";
import { errorMessage } from "@shared/helpers/error";
import type { DiagramAnswer, DiagramRequest } from "../api";
import { describe, kindOf, NAME, written, type AgentChange } from "../model/agent-change";
import { normalize, toMarkdown } from "../model/diagram";
import { toMarkdown as sequenceMarkdown } from "../model/sequence";

/** What the agent needs from the Diagram page. */
export interface OpenDiagram {
  /** The diagram as it is on screen, when it is the open one. */
  doc(root: string, name: string): Diagram | null;
  /** A tool call started: the page shows the agent at work. */
  activity(r: DiagramRequest): void;
  /** A diagram was written: the page shows it and the change. */
  written(change: AgentChange): void;
  /** The diagram as a PNG (base64; "" when there is nothing to draw). */
  picture(doc: Diagram): Promise<string>;
}

/** "Alur Backup" → "alur-backup", for the picture's file name. */
const stemPart = (name: string) => name.toLowerCase().replace(/[^a-z0-9_]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "diagram";

const text = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));

export function bindDiagramAgent(store: Store, open: OpenDiagram): void {
  const backend = store.backend;

  async function load(root: string, name: string): Promise<Diagram | null> {
    const live = open.doc(root, name);
    if (live) return live;
    const list = await backend.diagrams(root);
    return list.some((d) => d.name === name) ? normalize(await backend.diagramLoad(root, name)) : null;
  }

  async function read(r: DiagramRequest): Promise<DiagramAnswer> {
    const name = text(r.args.nama).trim();
    if (!name) {
      const list = await backend.diagrams(r.root);
      if (!list.length) return { text: "No diagrams yet. Make one with diagram_tulis." };
      const lines = await Promise.all(list.map(async (d) => {
        const doc = await load(r.root, d.name).catch(() => null);
        if (!doc) return `- ${d.name}`;
        const size = typeof doc.sequence === "string" ? "" : `, ${doc.nodes.length} shapes`;
        return `- ${d.name} (${kindOf(doc)}${size}${doc.from ? `, made from "${doc.from}"` : ""})`;
      }));
      return { text: ["Diagrams:", ...lines].join("\n") };
    }
    const doc = await load(r.root, name);
    if (!doc) return { error: `diagram "${name}" does not exist. There are: ${(await backend.diagrams(r.root)).map((d) => d.name).join(", ") || "none yet"}` };
    const body = typeof doc.sequence === "string" ? sequenceMarkdown(doc.sequence, name) : toMarkdown(doc, name);
    const head = [`Kind: ${kindOf(doc)}.`, doc.from ? `Made from the flow "${doc.from}".` : ""].filter(Boolean).join(" ");
    const locked = kindOf(doc).includes("tables") ? "\n\nIt holds database tables: diagram_tulis cannot rewrite it." : "";
    return { text: `${head}\n\n${body}${locked}` };
  }

  async function write(r: DiagramRequest): Promise<DiagramAnswer> {
    const a = r.args;
    const name = text(a.nama).trim();
    if (!NAME.test(name)) return { error: `invalid diagram name: "${name}" (letters, numbers, spaces, - and _, at most 80)` };
    const before = await load(r.root, name);
    const from = text(a.dari).trim();
    if (from && !(await load(r.root, from))) return { error: `dari: diagram "${from}" does not exist` };
    const made = written(before, { name, mermaid: text(a.mermaid), sequence: text(a.urutan), from: from || undefined });
    if ("error" in made) return { error: made.error };
    await backend.diagramSave(r.root, name, made.doc);
    const what = describe(before, made.doc);
    const change: AgentChange = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      root: r.root,
      name,
      session: r.session,
      before: before ? structuredClone(before) : null,
      after: made.doc,
      ...(from ? { from } : {}),
      ...(text(a.catatan).trim() ? { note: text(a.catatan).trim() } : {}),
      ...(text(a.asumsi).trim() ? { assumption: text(a.asumsi).trim() } : {}),
      ...what,
      at: Date.now(),
    };
    open.written(change);
    const shown = await chatPicture(r.root, name, made.doc);
    const kind = typeof made.doc.sequence === "string" ? "sequence diagram" : `flow (${made.doc.nodes.length} shapes, ${made.doc.edges.length} lines, laid out top to bottom)`;
    return { text: `Saved "${name}" as a ${kind}: ${what.line}. The owner sees it on the Diagram page and can undo it.${from ? ` "${from}" was not changed.` : ""}${shown}` };
  }

  /** The Chat card's picture of what was written, and its marker for the answer ("" when it cannot be drawn). */
  async function chatPicture(root: string, name: string, doc: Diagram): Promise<string> {
    try {
      const png = await open.picture(doc);
      if (!png) return "";
      const stem = `diagram-${stemPart(name)}-${Date.now().toString(36)}`;
      await backend.previewSave(root, stem, png);
      return ` The owner's chat shows it as a picture: [diagram:${name} @ .jarwo/previews/${stem}.png]`;
    } catch {
      return "";
    }
  }

  async function answer(r: DiagramRequest): Promise<DiagramAnswer> {
    r.args ??= {};
    open.activity(r);
    if (r.tool === "diagram_baca") return read(r);
    if (r.tool === "diagram_tulis") return write(r);
    return { error: `unknown diagram tool: ${r.tool}` };
  }

  let queue = Promise.resolve();
  backend.onDiagramRequest((r) => {
    queue = queue.then(async () => {
      const reply = await answer(r).catch((e): DiagramAnswer => ({ error: errorMessage(e) }));
      await backend.diagramReply(r.id, reply).catch(() => undefined);
    });
  });
}
