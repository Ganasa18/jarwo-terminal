// Over the compose box while the agent asks: Allow / Deny on a permission
// request the window holds, else a way to answer in the terminal.
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { step } from "../../../model/chat-model";
import type { Requests } from "../../../model/requests";

export function drawAsk(ask: HTMLElement, store: Store, requests: Requests, id: string, toTerminal: () => void): void {
  const session = store.session(id);
  const request = requests.of(id);
  ask.replaceChildren();
  ask.hidden = !request && session?.state !== "ask";
  if (ask.hidden) return;
  const agent = store.agent(session?.agent ?? "")?.name ?? "Agent";
  ask.append(el("span", "mark", "!"));
  if (request) {
    const what = request.tool_name ? step({ k: "tool", name: request.tool_name, text: JSON.stringify(request.tool_input ?? {}), result: "" }) : null;
    const line = el("span", "what", `${agent} asks permission ${what ? `to ${what.verb} ` : ""}`);
    if (what) line.append(el("code", "", what.target));
    const allow = el("button", "btn pri", "Allow");
    const deny = el("button", "btn", "Deny");
    for (const [b, d] of [[allow, "allow"], [deny, "deny"]] as const) {
      b.type = "button";
      b.addEventListener("click", () => {
        allow.disabled = deny.disabled = true;
        void requests.answer(id, d);
      });
    }
    ask.append(line, allow, deny);
  } else {
    const b = el("button", "btn", "Answer in Terminal");
    b.type = "button";
    b.addEventListener("click", toTerminal);
    ask.append(el("span", "what", `${agent} is waiting for your answer in the terminal · ${session?.detail ?? ""}`), b);
  }
}
