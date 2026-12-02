// Diagram → Urutan: sequence diagrams written as text, in the syntax
// websequencediagrams.com and sequencediagram.org read — so the text can be
// copied to either, and an agent can write it. This reads the text into
// participants and steps (messages, notes, activations, fragments,
// dividers); a line it does not understand is reported with its number,
// and the rest is still drawn.

export type Kind = "participant" | "actor" | "database" | "boundary" | "control" | "entity";

export interface Participant {
  id: string;
  label: string;
  kind: Kind;
}

export type Step =
  | { t: "msg"; line: number; from: string; to: string; text: string; dashed: boolean; open: boolean; lost: boolean; n?: number }
  | { t: "note"; line: number; side: "left" | "right" | "over"; who: string[]; text: string }
  | { t: "on" | "off"; line: number; who: string }
  | { t: "frag"; line: number; kind: string; label: string }
  | { t: "else"; line: number; label: string }
  | { t: "end"; line: number }
  | { t: "divider"; line: number; text: string }
  | { t: "space"; line: number; size: number };

export interface Sequence {
  title: string;
  participants: Participant[];
  steps: Step[];
  errors: { line: number; text: string }[];
}

const KINDS = ["participant", "rparticipant", "actor", "database", "boundary", "control", "entity"];
const FRAGS = ["alt", "opt", "loop", "par", "break", "critical", "group", "ref", "neg", "seq", "strict"];
/** Longest first, so "-->>" is not read as "-->". */
const ARROWS = ["<<--", "<--", "-->>", "->>", "-->", "->", "--x", "-x"];

/** An example for a new Urutan diagram. */
export const STARTER = `title Login
participant Pengguna
participant "App web" as App
participant API

Pengguna->App: buka halaman login
App->+API: POST /login
alt sandi benar
  API-->App: token
else sandi salah
  API-->App: 401
end
deactivate API
note right of API: dicatat di log
App-->Pengguna: hasil login
`;

const unquote = (s: string) => s.trim().replace(/^"(.*)"$/, "$1");
const text = (s: string) => s.trim().replace(/\\n/g, "\n");

export function parse(source: string): Sequence {
  const seq: Sequence = { title: "", participants: [], steps: [], errors: [] };
  const byId = new Map<string, Participant>();
  const who = (name: string): string => {
    const id = unquote(name);
    if (!byId.has(id)) {
      const p: Participant = { id, label: id, kind: "participant" };
      byId.set(id, p);
      seq.participants.push(p);
    }
    return id;
  };
  let number = 0;
  let counting = false;
  let open = 0;
  source.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const s = raw.trim();
    if (!s || s.startsWith("//") || s.startsWith("#")) return;
    const word = s.split(/\s+/)[0].toLowerCase();
    const rest = s.slice(word.length).trim();
    if (word === "title") return void (seq.title = rest);
    if (KINDS.includes(word)) {
      const m = rest.match(/^("[^"]+"|\S+)(?:\s+as\s+(\S+))?$/i);
      if (!m) return void seq.errors.push({ line, text: `nama ${word} tidak terbaca` });
      const id = m[2] ?? unquote(m[1]);
      const p = byId.get(id) ?? { id, label: unquote(m[1]), kind: "participant" as Kind };
      p.label = unquote(m[1]);
      p.kind = (word === "rparticipant" ? "participant" : word) as Kind;
      if (!byId.has(id)) {
        byId.set(id, p);
        seq.participants.push(p);
      }
      return;
    }
    if (word === "activate" || word === "deactivate" || word === "deactivateafter") {
      if (!rest) return void seq.errors.push({ line, text: `${word} tanpa nama` });
      return void seq.steps.push({ t: word === "activate" ? "on" : "off", line, who: who(rest) });
    }
    if (word === "autonumber") {
      counting = rest.toLowerCase() !== "off";
      if (/^\d+$/.test(rest)) number = Number(rest) - 1;
      return;
    }
    if (word === "space") return void seq.steps.push({ t: "space", line, size: Number(rest) || 1 });
    if (/^==.*==$/.test(s)) return void seq.steps.push({ t: "divider", line, text: s.slice(2, -2).trim() });
    if (word === "note") {
      const m = rest.match(/^(left of|right of|over)\s+([^:]+):(.*)$/i);
      if (!m) return void seq.errors.push({ line, text: "note: tulis note left of / right of / over A: teks" });
      const side = m[1].toLowerCase().startsWith("left") ? "left" : m[1].toLowerCase().startsWith("right") ? "right" : "over";
      return void seq.steps.push({ t: "note", line, side, who: m[2].split(",").map((w) => who(w)), text: text(m[3]) });
    }
    if (FRAGS.includes(word)) {
      open++;
      return void seq.steps.push({ t: "frag", line, kind: word, label: rest });
    }
    if (word === "else") {
      if (!open) return void seq.errors.push({ line, text: "else di luar alt/par" });
      return void seq.steps.push({ t: "else", line, label: rest });
    }
    if (word === "end") {
      if (!open) return void seq.errors.push({ line, text: "end tanpa blok yang dibuka" });
      open--;
      return void seq.steps.push({ t: "end", line });
    }
    // A message: A->B: text, with + / - before the target to (de)activate.
    const colon = s.indexOf(":");
    const head = colon < 0 ? s : s.slice(0, colon);
    const arrow = ARROWS.map((a) => ({ a, at: head.indexOf(a) })).filter((x) => x.at > 0).sort((x, y) => x.at - y.at || y.a.length - x.a.length)[0];
    if (!arrow) return void seq.errors.push({ line, text: "tidak dikenal (pesan: A->B: teks)" });
    let left = head.slice(0, arrow.at).trim();
    let right = head.slice(arrow.at + arrow.a.length).trim();
    if (left.startsWith("[") || right.endsWith("]")) return void seq.errors.push({ line, text: "pesan dari/ke luar diagram belum didukung" });
    const mark = right.match(/^([+-])\s*/);
    right = right.slice(mark ? mark[0].length : 0);
    if (!left || !right) return void seq.errors.push({ line, text: "pesan butuh pengirim dan penerima" });
    const backwards = arrow.a.startsWith("<");
    if (backwards) [left, right] = [right, left];
    const from = who(left);
    const to = who(right);
    const msg: Step = { t: "msg", line, from, to, text: colon < 0 ? "" : text(s.slice(colon + 1)), dashed: arrow.a.includes("--"), open: arrow.a.includes(">>") || arrow.a.includes("<<"), lost: arrow.a.endsWith("x") };
    if (counting) msg.n = ++number;
    seq.steps.push(msg);
    if (mark?.[1] === "+") seq.steps.push({ t: "on", line, who: to });
    if (mark?.[1] === "-") seq.steps.push({ t: "off", line, who: from });
  });
  for (let k = 0; k < open; k++) seq.errors.push({ line: source.split(/\r?\n/).length, text: "blok belum ditutup dengan end" });
  return seq;
}

/** For the agent: the text with a word on which syntax it is. */
export function toMarkdown(source: string, name: string): string {
  return `# Diagram urutan: ${name}\n\nSintaks websequencediagrams.com / sequencediagram.org.\n\n\`\`\`\n${source.trim()}\n\`\`\`\n`;
}
