// What the board shows as one card: the issues worked as one package by one
// agent, with one review and one QA run (domains/pipeline/{package,grouping}.rs),
// or an issue on its own. No DOM.
import type { CastAgent, CastEntry } from "@shared/api/package-types";
import type { CardStatus, FlowCard, FlowOpened, FlowPackage, Session } from "@shared/api/types";
import { revising, several } from "./versions";
import { reviewRetry, waitReason } from "./wait-reason";

export interface Unit {
  /** The package's name, or the issue's title. */
  name: string;
  /** In the board's order. */
  cards: FlowCard[];
  status: CardStatus;
  /** The issue at work, or the one to decide on or to start next. */
  lead: FlowCard;
}

type Board = Pick<FlowOpened, "packages" | "holds" | "cast" | "alone"> & { pipeline: { cards: FlowCard[] } };

/** The later card this one is reviewed together with, or whose QA run tests it too. */
export function goesWith(card: FlowCard, cards: FlowCard[]): FlowCard | undefined {
  if (card.status === "review") return cards.find((c) => c.status !== "selesai" && c.chain?.includes(card.id));
  if (card.status === "qa") return cards.find((c) => c.status === "qa" && c.qa_with?.includes(card.id));
  return undefined;
}

/** Its own work is done: it may still wait for the package's review or QA. */
export const worked = (card: FlowCard) => ["review", "qa", "selesai"].includes(card.status);

/** A package is in one lane: what needs the owner first, then what an agent does now. */
function stage(cards: FlowCard[]): CardStatus {
  for (const status of ["terblokir", "dikerjakan", "review", "qa", "backlog"] as const) {
    if (cards.some((c) => c.status === status)) return status;
  }
  return "selesai";
}

function leadOf(cards: FlowCard[], status: CardStatus, all: FlowCard[]): FlowCard {
  const here = cards.filter((c) => c.status === status);
  if (status === "dikerjakan") return here.find((c) => c.session) ?? here[0];
  if (status === "backlog") return here.find((c) => c.deps.every((d) => all.some((x) => x.id === d && x.status === "selesai"))) ?? here[0];
  if (status === "terblokir") return here[0];
  return here.filter((c) => !goesWith(c, all)).at(-1) ?? here[here.length - 1];
}

function unit(cards: FlowCard[], pack: FlowPackage | undefined, all: FlowCard[]): Unit {
  const status = stage(cards);
  return { name: pack && cards.length > 1 ? pack.name : cards[0].title, cards, status, lead: leadOf(cards, status, all) };
}

/** The whole board, a package at the place of its first issue. */
export function units(flow: Board): Unit[] {
  const all = flow.pipeline.cards;
  const seen = new Set<string>();
  const out: Unit[] = [];
  for (const card of all) {
    if (seen.has(card.id)) continue;
    const pack = flow.packages?.find((p) => p.cards.includes(card.id));
    const cards = pack ? all.filter((c) => pack.cards.includes(c.id)) : [card];
    for (const c of cards) seen.add(c.id);
    out.push(unit(cards, pack, all));
  }
  return out;
}

export function unitOf(flow: Board, id: string): Unit | undefined {
  return units(flow).find((u) => u.cards.some((c) => c.id === id));
}

/** The issues a move takes along: a card back in the queue, or done by hand, is so as a whole. */
export function moved(u: Unit, status: CardStatus): FlowCard[] {
  const same = u.cards.filter((c) => c.status === u.status);
  // The last one of a review first: the ones before it wait for it.
  if (status === "backlog" && u.status !== "backlog") return [u.lead, ...same.filter((c) => c !== u.lead).reverse()];
  if (status === "selesai" && u.status === "backlog") return same;
  return [u.lead];
}

export interface Note {
  text: string;
  /** Names in it are the owner's: `text` is a pattern of the dictionary. */
  tone: "" | "ask" | "err" | "warn" | "busy" | "rev";
  why?: string;
}

/** What the card waits for, only when it does not go on by itself. */
export function note(flow: Board, u: Unit): Note | null {
  const { lead, status } = u;
  const all = flow.pipeline.cards;
  const say = (text: string, tone: Note["tone"] = "", why = ""): Note => ({ text, tone, ...(why ? { why } : {}) });
  if (status === "backlog" || (status === "dikerjakan" && !lead.session)) {
    if (lead.decision && status === "backlog" && !flow.alone) return say("Butuh keputusanmu", "ask");
    const own = (id: string) => u.cards.some((c) => c.id === id);
    const open = lead.deps.filter((d) => !own(d) && !all.some((c) => c.id === d && c.status === "selesai"));
    const list = units(flow);
    const names = [...new Set(open.map((d) => list.find((x) => x.cards.some((c) => c.id === d))?.name ?? d))];
    const hold = flow.holds?.[lead.id];
    if (!names.length && hold?.file) {
      const pack = flow.packages?.find((p) => p.name === hold.package);
      names.push(list.find((x) => pack && x.cards.some((c) => pack.cards.includes(c.id)))?.name ?? hold.package);
    }
    if (names.length) return say(`Menunggu ${names.join(", ")}`);
    if (status === "dikerjakan") return say("Menunggu sesi kosong");
    return lead.decision ? say("Agen memilih dulu, bisa kamu ganti") : null;
  }
  if (status === "terblokir") return say("Butuh keputusanmu", "ask", waitReason(lead)?.short);
  if (status === "review") {
    if (lead.reviewer) return several(lead) ? say(`Membandingkan ${lead.versions!.length} versi`, "rev") : null;
    return lead.ai_waiting ? say("Antre review AI", "", reviewRetry(lead)) : say(several(lead) ? "Pilih versi yang dipakai" : "Menunggu persetujuanmu", "ask", waitReason(lead)?.short);
  }
  if (status === "qa") return lead.tester ? null : say("Antre QA");
  if (status !== "dikerjakan") return null;
  if (lead.approved) return say("Sudah kamu setujui, bentroknya sedang digabung");
  if (lead.settled) return say("Versi terpilih sedang digabung", "busy");
  if (lead.qa_fails) return say(`Memperbaiki temuan QA, percobaan ${lead.qa_fails}`, "warn");
  if (lead.revisions) return say(revising(lead), "busy");
  return lead.retries ? say("Dicoba lagi", "warn") : null;
}

export type Role = CastEntry["role"];
export interface Run extends CastAgent {
  role: Role;
  /** Its session is at work now, since then. */
  live: boolean;
  /** Not started: who it would be. */
  planned: boolean;
  at: number;
  after: string;
  from: string;
}

const SESSION: Record<Role, "session" | "reviewer" | "tester"> = { worker: "session", review: "reviewer", qa: "tester" };
const AT_WORK: Record<Role, CardStatus> = { worker: "dikerjakan", review: "review", qa: "qa" };

/** The one who did, or does, `role` on this issue. */
export function runOf(card: FlowCard, role: Role, session: (id: string) => Session | undefined): Run | null {
  const id = card[SESSION[role]] ?? "";
  const live = card.status === AT_WORK[role] && Boolean(id);
  const cast = card.cast?.filter((x) => x.role === role && (!live || x.session === id)).at(-1);
  if (cast) return { role, agent: cast.agent, model: cast.model ?? "", effort: cast.effort ?? "", live, planned: false, at: cast.at, after: cast.after ?? "", from: cast.from ?? "" };
  // A card from before its sessions were written down.
  const s = id ? session(id) : undefined;
  return s ? { role, agent: s.agent, model: s.model ?? "", effort: s.effort ?? "", live, planned: false, at: s.started_ms, after: "", from: "" } : null;
}

/** Who works on the card, reviews it and tests it: those who did, and for the rest who would. */
export function people(flow: Board, u: Unit, session: (id: string) => Session | undefined): Run[] {
  const order = [u.lead, ...u.cards.filter((c) => c !== u.lead).reverse()];
  return (["worker", "review", "qa"] as const).flatMap((role): Run[] => {
    // The next issue of a package is not begun yet: the one before it tells who did it.
    const plan = flow.cast?.[u.lead.id]?.[role];
    const known = u.status === "backlog" && plan ? undefined : order.map((c) => runOf(c, role, session)).find(Boolean);
    if (known) return [known];
    return plan ? [{ ...plan, role, live: false, planned: true, at: 0, after: "", from: "" }] : [];
  });
}

/** The cards `u` may be merged with: neither needs the owner, one has not begun, six issues at most. */
export function mergeable(flow: Board, u: Unit): Unit[] {
  const waits = (x: Unit) => x.cards.every((c) => c.status === "backlog");
  const plain = (x: Unit) => !x.cards.some((c) => c.decision);
  if (!plain(u) || !["backlog", "dikerjakan"].includes(u.status)) return [];
  return units(flow).filter((x) => x.lead.id !== u.lead.id && plain(x) && x.cards.length + u.cards.length <= 6
    && (waits(x) || (waits(u) && x.status === "dikerjakan")));
}

/** The files more than one of its issues changes. */
export function sharedFiles(cards: FlowCard[]): string[] {
  const plain = (f: string) => f.replaceAll("\\", "/");
  const inside = (a: string, b: string) => a === b || (b.endsWith("/") && a.startsWith(b));
  const all = cards.map((c) => (c.files ?? []).map(plain));
  const shared = all.flatMap((files, i) => files.filter((f) => all.some((other, j) => j !== i && other.some((g) => inside(g, f)))));
  return [...new Set(shared)];
}
