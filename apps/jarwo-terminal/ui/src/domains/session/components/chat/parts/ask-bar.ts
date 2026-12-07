// On top of the compose box while the agent asks: Allow / Deny on a
// permission request the window holds, else a way to answer in the terminal.
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";
import { step } from "../../../model/chat-model";
import type { Requests } from "../../../model/requests";

const WARN = "M12 3l10 18H2z|M12 10v5|M12 18h.01";
const ASK_VERB: Record<string, string> = { shell: "menjalankan", file: "mengubah file", search: "mencari", agent: "memakai sub-agen", look: "melihat halaman", other: "memakai alat" };

export function drawAsk(ask: HTMLElement, store: Store, requests: Requests, id: string, toTerminal: () => void): void {
  const session = store.session(id);
  const request = requests.of(id);
  ask.replaceChildren();
  ask.hidden = !request && session?.state !== "ask";
  if (ask.hidden) return;
  const agent = store.agent(session?.agent ?? "")?.name ?? "Agen";
  const text = el("div", "what");
  const terminal = el("button", "btn ghost", "Jawab di terminal");
  terminal.type = "button";
  terminal.addEventListener("click", toTerminal);
  if (request) {
    const what = request.tool_name ? step({ k: "tool", name: request.tool_name, text: JSON.stringify(request.tool_input ?? {}), result: "" }) : null;
    text.append(el("b", "", `${agent} minta izin ${what ? ASK_VERB[what.kind] : "melanjutkan"}`));
    if (what?.target) text.append(el("code", "no-i18n", what.target));
    const deny = el("button", "btn", "Tolak");
    const allow = el("button", "btn ok", "Izinkan");
    for (const [b, d] of [[allow, "allow"], [deny, "deny"]] as const) {
      b.type = "button";
      b.addEventListener("click", () => {
        allow.disabled = deny.disabled = true;
        void requests.answer(id, d);
      });
    }
    ask.append(icon(WARN), text, terminal, deny, allow);
  } else {
    text.append(el("b", "", `${agent} menunggu jawabanmu di terminal`));
    if (session?.detail) text.append(el("code", "no-i18n", session.detail));
    terminal.className = "btn";
    ask.append(icon(WARN), text, terminal);
  }
}
