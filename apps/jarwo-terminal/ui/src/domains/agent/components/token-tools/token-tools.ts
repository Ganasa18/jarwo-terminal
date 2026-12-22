// Setelan › Hemat token: RTK and Ponytail, two third-party tools that make the
// agents use fewer tokens. One switch each: on installs it in every agent CLI
// on this PC, off takes it out again (domains/agent/token_tools.rs).
import type { Store } from "@app/state/store";
import { securityTile } from "./security";
import { el } from "@shared/helpers/dom";
import { pill, type Tone } from "@shared/ui/atoms/pill/pill";
import { tile } from "@shared/ui/molecules/tile/tile";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import type { TokenTool, TokenToolId, TokenToolsStatus } from "../../api";

/** Setelan › Hemat token: its page, its state in a word, and when to read it again. */
export interface TokenTools {
  main: HTMLElement;
  enter(): void;
  refresh(): void;
  word(): [string, Tone];
}

const LEVELS: [string, string][] = [["lite", "Ringan"], ["full", "Penuh"], ["ultra", "Ultra"]];
const isOn = (tool: TokenTool) => tool.agents.some((a) => a.on);
const names = (agents: { name: string }[]) => agents.map((a) => a.name).join(", ");
const said = (e: unknown) => String(e).replace(/^Error:\s*/, "");

export function tokenTools(store: Store, changed: () => void): TokenTools {
  const { root, body } = viewMain("Hemat token", "Alat pihak ketiga supaya agen memakai lebih sedikit token");
  const security = securityTile(store);
  let status: TokenToolsStatus | null = null;
  /** The tool being changed, and to what. */
  let busy: { tool: TokenToolId; on: boolean } | null = null;
  let errors: Partial<Record<TokenToolId, string[]>> = {};
  let failed = "";

  const set = (tool: TokenToolId, on: boolean) => {
    if (busy) return;
    busy = { tool, on };
    errors = { ...errors, [tool]: [] };
    draw();
    void store.backend.tokenToolSet(tool, on).then(
      (s) => {
        status = s;
        errors[tool] = s.errors;
      },
      (e) => (errors[tool] = [said(e)]),
    ).finally(() => {
      busy = null;
      draw();
      changed();
    });
  };

  const setLevel = (level: string) => {
    void store.backend.ponytailLevelSet(level).then(
      (s) => {
        status = s;
        errors.ponytail = [];
      },
      (e) => (errors.ponytail = [said(e)]),
    ).finally(draw);
  };

  const card = (id: TokenToolId, title: string, label: string, what: string, missing: string, extra: HTMLElement[]): HTMLElement => {
    const tool = status![id];
    const on = isOn(tool);
    const working = busy?.tool === id ? busy : null;
    const box = el("input", "tg-box");
    box.type = "checkbox";
    box.checked = working ? working.on : on;
    box.disabled = !!busy || (!on && !tool.ready);
    box.addEventListener("change", () => set(id, box.checked));
    const words = el("span", "");
    words.append(el("b", "", label), el("small", "", what));
    const toggle = el("label", `ag-use${box.checked ? " on" : ""}`);
    toggle.append(box, words);

    const parts: HTMLElement[] = [toggle, ...(on ? extra : [])];
    const off = tool.agents.filter((a) => !a.on);
    if (!tool.ready) parts.push(el("p", "err", missing));
    else if (!on) parts.push(el("p", "", `Untuk ${names(tool.agents)}.`));
    else {
      parts.push(el("p", "", `Nyala di ${names(tool.agents.filter((a) => a.on))}.`));
      if (off.length) {
        parts.push(el("p", "", `Belum terpasang di ${names(off)}.`));
        const retry = el("button", "btn tk-retry", "Pasang di sisanya");
        retry.type = "button";
        retry.disabled = !!busy;
        retry.addEventListener("click", () => set(id, true));
        parts.push(retry);
      }
    }
    for (const e of errors[id] ?? []) {
      const line = el("p", "err", e);
      line.setAttribute("role", "alert");
      parts.push(line);
    }
    const state = working ? pill(working.on ? "memasang…" : "melepas…", "info") : pill(on ? "nyala" : "mati", on ? "ok" : "off");
    return tile(title, parts, state);
  };

  const level = (): HTMLElement => {
    const row = el("div", "tk-lv");
    const words = el("div", "");
    words.append(el("b", "", "Tingkat"), el("small", "", "Seberapa ketat agen dibuat hemat kode."));
    const seg = el("div", "set-seg");
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "Tingkat");
    for (const [id, name] of LEVELS) {
      const b = el("button", status!.level === id ? "on" : "", name);
      b.type = "button";
      b.disabled = !!busy;
      b.setAttribute("aria-pressed", String(status!.level === id));
      b.addEventListener("click", () => setLevel(id));
      seg.append(b);
    }
    row.append(words, seg);
    return row;
  };

  const savedRow = (): HTMLElement => {
    const row = el("div", "tk-sum");
    row.append(el("b", "no-i18n", status!.saved.toLocaleString("id-ID")), el("span", "", "token dihemat (perkiraan RTK)"));
    return row;
  };

  function draw(): void {
    if (!status) {
      body.replaceChildren(el("p", "tk-foot", failed || "Memeriksa…"));
      return;
    }
    const codex = status.ponytail.agents.some((a) => a.id === "codex" && a.on);
    body.replaceChildren(
      card("rtk", "RTK", "Pakai RTK", "Meringkas keluaran perintah (git, cargo, npm, tes) sebelum dibaca agen.",
        "RTK belum ada di PC ini. Pasang dengan: winget install rtk-ai.rtk", [savedRow()]),
      card("ponytail", "Ponytail", "Pakai Ponytail", "Agen menulis kode seperlunya. Validasi, keamanan dan tes tetap wajib.",
        "Belum ada CLI agen di PC ini.",
        [level(), ...(codex ? [el("p", "", "Di Codex, buka /hooks sekali dan setujui dua hook Ponytail.")] : [])]),
      el("p", "tk-foot", "Berlaku untuk sesi baru, termasuk worker Kanban."),
      security.root,
    );
  }

  const refresh = () => {
    if (busy) return;
    void store.backend.tokenTools().then(
      (s) => (status = s),
      (e) => (failed = said(e)),
    ).finally(() => {
      draw();
      changed();
    });
  };

  return {
    main: root,
    enter() {
      security.refresh();
      draw();
      refresh();
    },
    refresh,
    word() {
      if (!status) return ["memeriksa", "off"];
      const on = [status.rtk, status.ponytail].filter(isOn).length;
      return on ? [`${on} nyala`, "ok"] : ["mati", "off"];
    },
  };
}
