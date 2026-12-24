import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { cliMenu } from "../src/domains/session/model/cli-menu.ts";
import { useCliMenu } from "../src/domains/session/hooks/use-cli-menu.ts";
import { feedOutput } from "../src/domains/session/hooks/output-feed.ts";

const { Terminal } = createRequire(import.meta.url)("@xterm/xterm") as typeof import("@xterm/xterm");
const open = (cols: number, rows: number) => new Terminal({ cols, rows });

const rule = "─".repeat(100);
const question = (on = 1) => [
  rule, "←  ☐ Tugas  ☐ Target  ✔ Submit  →", "",
  "│ Pekerjaan mana yang saya ambil berikutnya, dan kenapa itu yang", "│ paling penting sekarang?", "",
  `${on === 1 ? "❯" : " "} 1. Uji pipeline (Recommended)`, "     Jalankan satu kartu kecil, lalu catat waktu di", "     setiap langkahnya.",
  `${on === 2 ? "❯" : " "} 2. Uji Skill`, "     Uji nyala dan mati skill.",
  `${on === 3 ? "❯" : " "} 3. Type something.`, rule, `${on === 4 ? "❯" : " "} 4. Chat about this`, "",
  "Enter to select · Tab/Arrow keys to navigate · Esc to cancel",
];
const multiple = [
  rule, "←  ☒ Tugas  ☒ Target  ✔ Submit  →", "", "Target mana saja?", "",
  "  1. [✔] PC", "         Windows", "  2. [ ] HP", "         Android", "❯ 3. [ ] Type something", "     Submit", rule, "  4. Chat about this", "",
  "Enter to select · Tab/Arrow keys to navigate · Esc to cancel",
];

test("an agent's question keeps every option, with its description", () => {
  const menu = cliMenu(question())!;
  assert.equal(menu.kind, "choice");
  assert.equal(menu.title, "Pekerjaan mana yang saya ambil berikutnya, dan kenapa itu yang paling penting sekarang?");
  assert.deepEqual(menu.options.map((o) => [o.name, o.about, o.tag, o.role]), [
    ["Uji pipeline", "Jalankan satu kartu kecil, lalu catat waktu di setiap langkahnya.", "recommended", ""],
    ["Uji Skill", "Uji nyala dan mati skill.", "", ""],
    ["Type something.", "", "", "typed"],
    ["Chat about this", "", "", "chat"],
  ]);
});

test("a multiple choice: ticks, and the Submit row among the options", () => {
  const menu = cliMenu(multiple)!;
  assert.equal(menu.kind, "multiple");
  assert.equal(menu.selected, 2);
  assert.deepEqual(menu.options.map((o) => [o.name, o.ticked, o.role]), [["PC", true, ""], ["HP", false, ""], ["Type something", false, "typed"], ["Submit", false, "submit"], ["Chat about this", false, "chat"]]);
});

test("the answers are listed before they are sent", () => {
  const menu = cliMenu([rule, "←  ☒ Tugas  ✔ Submit  →", "", "Review your answers", "", " │ ● Pekerjaan mana?", "   → ungu tua", "", "❯ 1. Submit answers", "  2. Cancel"])!;
  assert.deepEqual([menu.title, menu.about], ["Review your answers", "● Pekerjaan mana?\n→ ungu tua"]);
});

test("a folder to trust is a yes or no", () => {
  const menu = cliMenu([rule, " Accessing workspace:", "", " D:\\Dev\\my-app", "", " Quick safety check: Is this a project you created or one you trust?", "", " Security guide", "", " ❯ No, exit", "   Yes, I trust this folder", "", " Enter to confirm · Esc to cancel"])!;
  assert.deepEqual([menu.kind, menu.title, menu.selected, menu.yes], ["confirm", "Accessing workspace: D:\\Dev\\my-app", 0, 1]);
  assert.equal(cliMenu(["  Do you trust the contents of this directory?", "", "› 1. Yes, continue", "  2. No, quit", "", "  Press enter to continue"])!.kind, "confirm");
});

test("a permission shows what it is for", () => {
  const dashes = "╌".repeat(60);
  // Claude Code 2.1.334, recorded.
  const live = cliMenu([rule, " Bash command", " Tip: auto mode handles these prompts for you", "", " Create directory named satu", dashes, " mkdir satu", " > log.txt", dashes, " Do you want to proceed?", " ❯ 1. Yes", "   2. Yes, and always allow access to D:\\satu from this", "      project", "   3. No", "", " Esc to cancel · Tab to amend"])!;
  assert.deepEqual([live.title, live.about], ["Do you want to proceed?", "Bash command\nCreate directory named satu\nmkdir satu\n> log.txt"]);
  assert.equal(live.options[1].name, "Yes, and always allow access to D:\\satu from this project");
  // A command taller than the screen.
  const tall = cliMenu([...Array.from({ length: 40 }, (_, i) => ` step ${i}`), dashes, " Do you want to proceed?", " ❯ 1. Yes", "   2. No", "", " Esc to cancel"])!;
  assert.equal(tall.about.split("\n").length, 40);
  const menu = cliMenu([rule, " Bash command", "", "   cargo test", "   Run the tests", "", " Do you want to proceed?", " ❯ 1. Yes", "   2. Yes, and don't ask again for cargo test", "   3. No", "", " Esc to cancel · Tab to amend"])!;
  assert.deepEqual([menu.kind, menu.title, menu.about, menu.options.length], ["choice", "Do you want to proceed?", "Bash command\ncargo test\nRun the tests", 3]);
});

test("a picker without numbers, one option wrapped", () => {
  const menu = cliMenu([rule, "", " Deploy where?", "", "   Staging", " → Production, with a long", " explanation", "", " ↑↓ navigate  enter select  escape cancel"])!;
  assert.deepEqual([menu.title, menu.options.map((o) => o.name), menu.selected], ["Deploy where?", ["Staging", "Production, with a long explanation"], 1]);
});

test("the model in use, ticked after its name or its description", () => {
  const menu = cliMenu([rule, " Select model", "", " ❯ 1. Default (recommended)  Opus 5.6", "   2. Sonnet  Balanced ✔", "   3. Haiku ✔  Fast", "", " Enter to confirm · Esc to exit"])!;
  assert.deepEqual(menu.options.map((o) => [o.name, o.about, o.tag]), [["Default", "Opus 5.6", "recommended"], ["Sonnet", "Balanced", "current"], ["Haiku", "Fast", "current"]]);
});

test("numbered prose, a sent message and an agent at work are no menu", () => {
  assert.equal(cliMenu(["❯ 1. Perbaiki build", "  2. Jalankan tes", "", "● Baik.", rule, "❯", rule]), null);
  assert.equal(cliMenu(["› 1. Perbaiki build", "  2. Jalankan tes", "", "• Working (3s • esc to interrupt)", "", "› Ask Codex"]), null);
  assert.equal(cliMenu(["● 1. satu", "  2. dua", rule, "❯", rule]), null);
});

/** A CLI with the question open: arrows move, anything else is recorded. */
function cli(start: string[]) {
  let rows = start;
  let at = 1;
  const typed: string[] = [];
  const shows = () => `\x1b[2J\x1b[H${rows.join("\r\n")}`;
  let seq = 1;
  return {
    typed,
    set(next: string[]) { rows = next; feedOutput({ id: "s", seq: ++seq, data: shows() }); },
    snapshot: async () => ({ seq, data: shows(), cols: 120, rows: 30 }),
    write: async (_id: string, data: string) => {
      typed.push(data);
      if (data !== "\x1b[B" && data !== "\x1b[A") return;
      at += data === "\x1b[B" ? 1 : -1;
      if (start !== multiple) rows = question(at);
      feedOutput({ id: "s", seq: ++seq, data: shows() });
    },
  };
}
const settle = () => new Promise((r) => setTimeout(r, 260));

test("choosing moves the CLI's cursor from where it is, then presses Enter", async () => {
  const fake = cli(question());
  const menu = useCliMenu(fake, "s", () => undefined, open);
  await menu.start();
  await settle();
  assert.equal(menu.shown?.selected, 0);
  await menu.move(1);
  await settle();
  assert.equal(menu.shown?.selected, 1);
  await menu.choose(0);
  assert.deepEqual(fake.typed, ["\x1b[B", "\x1b[A", "\r"]);
  menu.stop();
});

test("own words go to the text row; Enter only where one answer is taken", async () => {
  const one = cli(question());
  const first = useCliMenu(one, "s", () => undefined, open);
  await first.start();
  await settle();
  assert.equal(await first.say("ungu\n tua"), true);
  assert.deepEqual(one.typed, ["\x1b[B", "\x1b[B", "ungu tua", "\r"]);
  assert.equal(await first.say("  "), false);
  first.stop();

  const many = cli(multiple);
  const second = useCliMenu(many, "s", () => undefined, open);
  await second.start();
  await settle();
  await second.say("ungu");
  assert.deepEqual(many.typed, ["ungu"]);
  second.stop();
});

test("nothing is typed into a screen that moved on", async () => {
  const fake = cli(question());
  const menu = useCliMenu(fake, "s", () => undefined, open);
  await menu.start();
  await settle();
  fake.set(["● Done.", rule, "❯", rule]);
  assert.equal(await menu.choose(1), false);
  assert.deepEqual(fake.typed, []);
  assert.equal(menu.shown, null);
  menu.stop();
});
