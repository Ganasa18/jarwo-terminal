// A line over the canvas while an agent works (owner 2026-11-06: "saat agent
// design saya tidak tau karena gk ada notif apapun"): who, on which screen,
// and one action (go there, open the design). It stays while batches keep
// coming and goes a few seconds after the last.
import { el } from "@shared/helpers/dom";
import { opOf, type Op } from "../../model/ops";

const STAY_MS = 8000;
/** While tool calls keep coming the line stays; this long after the last one it goes. */
export const BUSY_MS = 45000;

interface AgentNotice {
  show(text: string, color: string, action: string, run: () => void, stay?: number): void;
}

export function agentNotice(host: HTMLElement): AgentNotice {
  const box = el("div", "dw-notice");
  box.hidden = true;
  box.setAttribute("role", "status");
  const dot = el("i");
  const label = el("span", "l");
  const go = el("button", "", "");
  go.type = "button";
  box.append(dot, label, go);
  let timer = 0;
  let act = () => {};
  go.addEventListener("click", () => {
    box.hidden = true;
    act();
  });
  return {
    show(text, color, action, run, stay = STAY_MS) {
      if (!box.isConnected) host.append(box);
      dot.style.background = color;
      label.textContent = text;
      go.textContent = action;
      act = run;
      box.hidden = false;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => (box.hidden = true), stay);
    },
  };
}

/** This page is empty while others have screens: say where they are (owner saw "3 screens" and a blank canvas). */
export function elsewhereHint(pages: { page: string; count: number }[], go: (page: string) => void): HTMLElement | null {
  const others = pages.filter((p) => p.count > 0);
  if (!others.length) return null;
  const box = el("div", "dw-elsewhere");
  box.append(el("b", "", "Nothing on this page"));
  for (const p of others.slice(0, 4)) {
    const b = el("button", "", `${p.page} · ${p.count} ${p.count === 1 ? "screen" : "screens"}`);
    b.type = "button";
    b.addEventListener("pointerdown", (e) => e.stopPropagation());
    b.addEventListener("click", () => go(p.page));
    box.append(b);
  }
  return box;
}

/** A screen still being prepared (references, concept, tokens): a skeleton instead of a blank canvas,
 *  gone when the first screen is drawn (owner 2026-11-10: "biar tau sedang dibuat"). */
export function prepSkeleton(text: string, color: string): HTMLElement {
  const box = el("div", "dw-prep");
  box.setAttribute("role", "status");
  const phone = el("div", "dw-prep-screen");
  const bars: [string, string][] = [["40%", "8px"], ["70%", "22px"], ["100%", "140px"], ["55%", "12px"], ["85%", "12px"], ["100%", "64px"], ["100%", "64px"], ["100%", "44px"]];
  for (const [w, h] of bars) {
    const b = el("span", "dw-prep-bar");
    b.style.width = w;
    b.style.height = h;
    phone.append(b);
  }
  const line = el("p", "dw-prep-text");
  const dot = el("i");
  dot.style.background = color;
  line.append(dot, el("span", "", text));
  box.append(phone, line);
  return box;
}

/** Whether a tool call prepares a screen not drawn yet: its name, "" while the design is still being set up
 *  (references, style, tokens), or null when it works on what is already there (look, review, fix). */
export function nextScreen(tool: string, args: Record<string, unknown>, doc: { screens: { name: string }[] }): string | null {
  if (tool === "kanvas_referensi" || tool === "kanvas_gaya") return doc.screens.length ? null : "";
  if (tool !== "kanvas_tulis" || !Array.isArray(args.ops)) return null;
  const ops = args.ops as Partial<Op>[];
  const named = ops.filter((o) => o && (opOf(o) === "screen" || o.op === "layout")).map((o) => (o.op === "layout" ? o.screen ?? o.name : o.name));
  const fresh = named.find((name) => typeof name === "string" && !doc.screens.some((s) => s.name === name));
  if (fresh) return fresh;
  return doc.screens.length ? null : "";
}

/** A tool call as the owner reads it. */
export function doing(tool: string, args: Record<string, unknown>): string {
  const screen = typeof args.layar === "string" ? ` ${args.layar}` : "";
  switch (tool) {
    case "kanvas_referensi": return "is looking for references";
    case "kanvas_gaya": return "is choosing a style";
    case "kanvas_tulis": return "is building";
    case "kanvas_lihat": return `is checking${screen}`;
    case "kanvas_nilai": return `is reviewing${screen}`;
    case "kanvas_baca": return "is reading the design";
    case "kanvas_ekspor": return "is exporting";
    case "jev_putuskan": return "is asking Jev";
    default: return "is working";
  }
}
