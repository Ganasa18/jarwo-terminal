// Setelan (the gear): Umum holds the interface language and the language the
// agents are instructed in; Agen di host is the scanned CLIs (domains/agent/components/agents-dialog/agents-dialog.ts).
// A choice applies at once. The backend uses it for Pipeline prompts.
import { agentsPane, AGENTS_HINT } from "@domains/agent/components/agents-dialog";
import { el } from "@shared/helpers/dom";
import { getAgentLang, getLang, setAgentLang, setLang, type AgentLang, type Lang } from "@shared/i18n/index";
import type { Modal } from "@shared/ui/organisms/modal/modal";
import type { Store } from "@app/state/store";

type Tab = "umum" | "agen";

const NS = "http://www.w3.org/2000/svg";
function glyph(paths: string): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths.split("|")) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}

const LANGS: [Lang, string, string, [string, string]][] = [
  ["id", "Bahasa Indonesia", "Bawaan", ["Minta revisi", "Hapus desain…"]],
  ["en", "English", "Untuk tim dan demo berbahasa Inggris", ["Request changes", "Delete design…"]],
];

let pendingLanguage = Promise.resolve();

export function syncLanguage(store: Store): Promise<void> {
  const ui = getLang();
  const agent = getAgentLang();
  const save = pendingLanguage.then(() => store.backend.uiLanguageSet(ui, agent));
  pendingLanguage = save.catch(() => undefined);
  return save;
}

function radioKeys(group: HTMLElement): void {
  group.addEventListener("keydown", (event) => {
    const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    const at = buttons.findIndex((button) => button === event.target);
    if (at < 0) return;
    const step = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 :
      ["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    buttons[(at + step + buttons.length) % buttons.length].click();
  });
}

export function openSettings(modal: Modal, store: Store, start: Tab = "umum"): void {
  const box = el("div", "dlg set-dlg");
  box.setAttribute("aria-label", "Setelan");
  const top = el("div", "set-top");
  const close = el("button", "btn ghost sm", "Esc");
  close.type = "button";
  close.title = "Tutup";
  close.addEventListener("click", () => modal.close());
  top.append(el("b", "", "Setelan"), close);
  const nav = el("nav", "set-nav");
  nav.setAttribute("role", "tablist");
  const main = el("div", "set-main");
  const foot = el("div", "set-ft");
  const saveStatus = el("small", "", "Tersimpan otomatis");
  saveStatus.setAttribute("role", "status");
  let latestSave = 0;
  let tab = start;

  const save = (group: string) => {
    draw();
    main.querySelector<HTMLButtonElement>(`${group} [aria-checked="true"]`)?.focus();
    const mark = ++latestSave;
    saveStatus.textContent = "Menyimpan setelan bahasa…";
    void syncLanguage(store).then(
      () => { if (mark === latestSave) saveStatus.textContent = "Tersimpan otomatis"; },
      () => { if (mark === latestSave) saveStatus.textContent = "Setelan bahasa agen gagal disimpan."; },
    );
  };

  const tabs: [Tab, string, string][] = [
    ["umum", "Umum", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M12 2v3|M12 19v3|M2 12h3|M19 12h3"],
    ["agen", "Agen di host", "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01"],
  ];

  const draw = () => {
    box.classList.toggle("wide", tab === "agen");
    nav.replaceChildren(...tabs.map(([key, label, icon]) => {
      const b = el("button", `set-tab${tab === key ? " on" : ""}`);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(tab === key));
      b.append(glyph(icon), el("span", "", label));
      b.addEventListener("click", () => { tab = key; draw(); });
      return b;
    }));
    main.replaceChildren(...(tab === "umum" ? general() : agentsPane(store)));
    const done = el("button", "btn", "Tutup");
    done.type = "button";
    done.addEventListener("click", () => modal.close());
    foot.replaceChildren(tab === "umum" ? saveStatus : el("small", "", AGENTS_HINT), el("span", "set-sp"), done);
  };

  const general = (): HTMLElement[] => {
    const lang = el("section", "set-sec");
    lang.append(el("h4", "", "Bahasa antarmuka"), el("p", "set-lead", "Teks menu, tombol dan pesan di Jarwo Terminal. Berlaku langsung, tanpa restart."));
    const cards = el("div", "set-langs");
    cards.setAttribute("role", "radiogroup");
    cards.setAttribute("aria-label", "Bahasa antarmuka");
    radioKeys(cards);
    for (const [code, name, sub, examples] of LANGS) {
      const on = getLang() === code;
      const card = el("button", `set-lang${on ? " on" : ""}`);
      card.type = "button";
      card.setAttribute("role", "radio");
      card.setAttribute("aria-checked", String(on));
      card.tabIndex = on ? 0 : -1;
      const title = el("b", "", name);
      title.dataset.noI18n = "";
      const ex = el("span", "set-ex");
      ex.dataset.noI18n = "";
      ex.append(...examples.map((x) => el("span", "", x)));
      card.append(el("span", `set-radio${on ? " on" : ""}`), title, el("small", "", sub), ex);
      card.addEventListener("click", () => {
        setLang(code);
        save(".set-langs");
      });
      cards.append(card);
    }
    lang.append(cards);

    const agent = el("section", "set-row");
    const text = el("div");
    text.append(el("b", "", "Bahasa instruksi ke agen"), el("small", "", "Prompt yang Jarwo kirim ke agen (review, revisi, issue). Dokumen spec tetap mengikuti bahasa yang kamu tulis."));
    const seg = el("div", "set-seg");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", "Bahasa instruksi ke agen");
    radioKeys(seg);
    for (const [key, label] of [["follow", "Ikuti antarmuka"], ["id", "Indonesia"], ["en", "English"]] as [AgentLang, string][]) {
      const on = getAgentLang() === key;
      const b = el("button", on ? "on" : "", label);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
      b.addEventListener("click", () => {
        setAgentLang(key);
        save(".set-seg");
      });
      seg.append(b);
    }
    agent.append(text, seg);

    const note = el("div", "set-note");
    note.append(glyph("M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z|M12 8v5|M12 16h.01"), el("span", "", "Bahasa aplikasi HP diatur dari menu Bahasa di jarwo-terminal-mobile."));
    return [lang, agent, note];
  };

  box.append(top, nav, main, foot);
  draw();
  modal.open(box);
  box.querySelector<HTMLButtonElement>(".set-tab.on")?.focus();
}
