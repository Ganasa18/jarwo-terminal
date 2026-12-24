import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { useCliMenu } from "../src/domains/session/hooks/use-cli-menu.ts";

const { Terminal } = createRequire(import.meta.url)("@xterm/xterm") as typeof import("@xterm/xterm");
const E = String.fromCharCode(27);
const bg = (hex: string, text: string) => `${E}[48;2;${[0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(";")}m${text}`;
const ROOT = "100f0f";
const PANEL = "1c1b1a";
const on = (text: string) => bg("282726", text) + bg(PANEL, "");

/** OpenCode 1.19.6 as recorded: a panel behind its bar, then the side bar in the same colour. */
function screen(lines: string[], beside: Record<number, string> = {}): string {
  const plain = (s: string) => s.split(E).map((p, i) => (i ? p.slice(p.indexOf("m") + 1) : p)).join("");
  const row = (l: string, i: number) => bg(ROOT, "  ") + bg(PANEL, `┃${l}${" ".repeat(90 - plain(l).length)}`) + bg(ROOT, "  ") + bg(PANEL, (beside[i] ?? "").padEnd(20)) + bg(ROOT, "");
  return ["  ┃  an older message", "", "     → Asked 1 question", ""].map((l) => bg(ROOT, l.padEnd(115))).concat(lines.map(row)).join("\r\n");
}

async function read(data: string) {
  const sent: string[] = [];
  const menu = useCliMenu({ snapshot: async () => ({ seq: 1, data, cols: 120, rows: 24 }), write: async (_: string, keys: string) => void sent.push(keys) } as never, "oc", () => undefined, (cols, rows) => new Terminal({ cols, rows }));
  await menu.start();
  for (let i = 0; i < 40 && !menu.shown; i++) await new Promise((r) => setTimeout(r, 25));
  return { menu, sent };
}

const buttons = (at: number) => `   ${["Allow once", "Allow always", "Reject"].map((b, i) => bg(i === at ? "da702c" : "282726", b)).join(bg("282726", "   "))}${bg("282726", "  ctrl+f fullscreen  ⇆ select  enter confirm")}${bg(PANEL, "")}`;

test("a permission of OpenCode: what for, and its buttons side by side", async () => {
  const { menu, sent } = await read(screen(["", "  △ Permission required", "    # Shell command", "", "  $ mkdir satu", "", buttons(1), ""], { 4: "C:/work/bench" }));
  assert.deepEqual([menu.shown?.title, menu.shown?.about, menu.shown?.selected], ["Permission required", "# Shell command\n$ mkdir satu", 1]);
  assert.deepEqual(menu.shown?.options.map((o) => o.name), ["Allow once", "Allow always", "Reject"]);
  await menu.choose(0);
  await menu.choose(2);
  assert.deepEqual(sent, [`${E}[D`, "\r", `${E}[C`, "\r"]);
  menu.stop();
});

test("a question of OpenCode, with an answer of one's own", async () => {
  const { menu, sent } = await read(screen(["", "  Warna apa?", "", "  1. Merah", "     Hangat", `  ${on("2. Biru")}`, "     Biru", "  3. Type your own answer", "", "  ↑↓ select  enter submit  esc dismiss", ""]));
  assert.deepEqual([menu.shown?.kind, menu.shown?.title, menu.shown?.selected], ["choice", "Warna apa?", 1]);
  assert.deepEqual(menu.shown?.options.map((o) => [o.name, o.about, o.role]), [["Merah", "Hangat", ""], ["Biru", "", ""], ["Type your own answer", "", "typed"]]);
  await menu.say("ungu\ntua");
  assert.deepEqual(sent, [`${E}[B`, "\r", "ungu tua", "\r"]);
  menu.stop();
});

test("several questions of OpenCode: ticks, the next one, and the review", async () => {
  const { menu, sent } = await read(screen(["", `   ${bg("8b7ec8", "Buah")}${bg(PANEL, "   Ukuran   Confirm")}`, "", "  Buah apa? (select all that apply)", "", `  ${on("1. [✓] Apel")}`, "  2. [ ] Jeruk", "  3. [ ] Type your own answer", "", "  ⇆ tab  ↑↓ select  enter toggle  esc dismiss", ""]));
  assert.deepEqual([menu.shown?.kind, menu.shown?.title], ["multiple", "Buah apa?"]);
  assert.deepEqual(menu.shown?.options.map((o) => [o.name, o.ticked, o.role]), [["Apel", true, ""], ["Jeruk", false, ""], ["Type your own answer", false, "typed"], ["Submit", false, "submit"]]);
  await menu.choose(3);
  assert.deepEqual(sent, ["\t"]);
  menu.stop();
  const review = await read(screen(["", `   Buah   Ukuran   ${bg("8b7ec8", "Confirm")}${bg(PANEL, "")}`, "", "  Review", "", "  Buah: Apel", "", "  ⇆ tab  enter submit  esc dismiss", ""]));
  assert.deepEqual([review.menu.shown?.title, review.menu.shown?.about], ["Review your answers", "Buah: Apel"]);
  await review.menu.choose(0);
  assert.deepEqual(review.sent, ["\r"]);
  review.menu.stop();
});

test("OpenCode without a question shows no card", async () => {
  const { menu } = await read(screen(["", "  # Questions", "  Warna apa?", "  Merah", ""]));
  assert.equal(menu.shown, null);
  menu.stop();
});
