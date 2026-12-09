// Setelan › Bahasa: the interface language and the language the agents are
// instructed in. A choice applies at once; the backend uses it for prompts.
import { el } from "@shared/helpers/dom";
import { getAgentLang, getLang, setAgentLang, setLang, type AgentLang, type Lang } from "@shared/i18n/index";
import type { Store } from "@app/state/store";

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

/** The two language settings; `saved` reports the save's state in words. */
export function languageSection(store: Store, saved: (text: string) => void): HTMLElement[] {
  let latestSave = 0;
  const box = el("div", "set-page");
  const save = (group: string) => {
    draw();
    box.querySelector<HTMLButtonElement>(`${group} [aria-checked="true"]`)?.focus();
    const mark = ++latestSave;
    saved("Menyimpan setelan bahasa…");
    void syncLanguage(store).then(
      () => { if (mark === latestSave) saved("Tersimpan otomatis"); },
      () => { if (mark === latestSave) saved("Setelan bahasa agen gagal disimpan."); },
    );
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
  const draw = () => {
    box.replaceChildren(...general());
  };
  draw();
  return [box];
}
