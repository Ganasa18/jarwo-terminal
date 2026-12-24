// Workspace kerja › the tests Jarwo itself runs before a card goes on: the
// switch, the command (only here, on the PC) and a try of it.
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { pill } from "@shared/ui/atoms/pill/pill";
import { toggle } from "@shared/ui/atoms/toggle/toggle";
import { TEST_STATE, testFacts } from "@shared/ui/molecules/test-run/test-run";
import { optionRow, type OrchCtx } from "../context";

const TITLE = "Jarwo menjalankan tes sebelum Selesai";
/** The switch turned on before there is a command: the field shows, and saves both. */
let wanted = "";
/** What is typed and not saved yet, per workspace: the panel is drawn again meanwhile. */
const typed = new Map<string, string>();

export function testGate(ctx: OrchCtx): HTMLElement[] {
  const { gate, workspace } = ctx.s;
  if (!gate) return [];
  const open = gate.on || wanted === workspace;
  const row = optionRow(TITLE, "Kartu hanya Selesai bila perintahmu lulus di folder kartunya. Gagal: kembali ke agen.", toggle(open, TITLE, (on) => {
    wanted = on ? workspace : "";
    void ctx.hook.saveGate(on, typed.get(workspace) ?? gate.command);
  }));
  if (!open) return [row];

  const input = el("input", "vin gate-cmd");
  input.value = typed.get(workspace) ?? gate.command;
  input.placeholder = "npm test";
  // The page finds the field to focus again by this (orchestration-view.ts).
  input.setAttribute("aria-label", "Perintah tes");
  const now = () => input.value.trim();
  const save = () => {
    typed.delete(workspace);
    wanted = workspace;
    if (now() !== gate.command || Boolean(now()) !== gate.on) void ctx.hook.saveGate(true, now());
  };
  const running = gate.trial?.state === "running";
  const attempt = button(running ? "Menjalankan…" : "Coba sekarang", () => {
    typed.delete(workspace);
    void ctx.hook.tryGate(now());
  });
  attempt.disabled = running || !now();
  // The field's own "change" would draw the button away under the pointer.
  attempt.addEventListener("pointerdown", (e) => e.preventDefault());
  input.addEventListener("input", () => { typed.set(workspace, input.value); attempt.disabled = running || !now(); });
  input.addEventListener("change", save);
  const label = el("label", "gate-field");
  label.append(el("span", "", "Perintah tes"), input);
  const line = el("div", "gate-line");
  line.append(label, attempt);
  const out: HTMLElement[] = [row, line, el("p", "gate-note", "Hanya kamu yang bisa mengisi perintah ini, di PC. Agen tidak bisa mengubahnya. Batas waktu 15 menit.")];
  if (gate.trial && !running) {
    const head = el("div", "gate-trial");
    head.append(pill(...TEST_STATE[gate.trial.state]), testFacts(gate.trial));
    out.push(head);
    if (gate.trial.output) out.push(el("pre", "gate-out", gate.trial.output));
  }
  return out;
}
