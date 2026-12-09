// Spec → Diagram: the `flowchart` blocks an agent writes in USER_FLOW.md,
// as ordinary diagrams for the existing Diagram view — one per flow, named
// after the heading above it (the shapes from the Diagram domain's Mermaid
// reader, domains/diagram/model/mermaid.ts).
import type { Diagram } from "@shared/api/types";
import type { Backend } from "@app/backend";
import { flowchartLines } from "@domains/diagram";

export interface Flow {
  /** The heading above the block, e.g. "Alur 3 · Reimburse dengan approval". */
  title: string;
  diagram: Diagram;
}

export function flows(markdown: string): Flow[] {
  const out: Flow[] = [];
  let title = "";
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i].match(/^#{1,4}\s+(.*)$/);
    if (head) title = head[1].trim();
    if (!/^```\s*mermaid/.test(lines[i])) continue;
    const block: string[] = [];
    for (i++; i < lines.length && !lines[i].startsWith("```"); i++) block.push(lines[i]);
    if (!/^\s*(flowchart|graph)\b/.test(block[0] ?? "")) continue;
    const diagram = flowchartLines(block.slice(1));
    if (diagram.nodes.length) out.push({ title: title || `Alur ${out.length + 1}`, diagram });
  }
  return out;
}

/** A diagram name the Diagram view accepts: letters, digits, spaces, - and _. */
function diagramName(blueprint: string, title: string): string {
  const clean = (s: string) => s.replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim();
  return `spec ${clean(blueprint)} - ${clean(title)}`.slice(0, 80).trim();
}

export async function prepareFlowDiagrams(backend: Backend, root: string, blueprint: string, text: string): Promise<string[]> {
  const existing = new Set((await backend.diagrams(root)).map(({ name }) => name));
  const names: string[] = [];
  for (const flow of flows(text)) {
    const name = diagramName(blueprint, flow.title);
    if (!existing.has(name)) {
      await backend.diagramSave(root, name, flow.diagram);
      existing.add(name);
    }
    if (!names.includes(name)) names.push(name);
  }
  return names;
}
