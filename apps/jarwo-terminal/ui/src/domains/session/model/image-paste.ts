// Pasting a picture into an agent: the terminal (xterm) only pastes text, so
// a picture on the clipboard reached nothing. The agent CLIs read the
// clipboard themselves when their own "paste image" key comes in; this is
// that key, by CLI. A shell has none.
import type { AgentProfile } from "@shared/api/types";

/** Claude Code on Windows takes a picture on Alt+V; Codex, OpenCode and Pi on Ctrl+V. */
export function imagePasteKey(agent: Pick<AgentProfile, "id" | "shell"> | undefined): string | null {
  if (!agent || agent.shell || agent.id.startsWith("ssh:")) return null;
  const base = agent.id.split("@")[0];
  if (base === "claude") return "\x1bv";
  return "\x16";
}

/** A picture on the clipboard and no text: what the agent should take as an image. */
export function onlyPicture(data: { types: readonly string[]; items: ArrayLike<{ kind: string; type: string }> } | null): boolean {
  if (!data || data.types.includes("text/plain")) return false;
  return Array.from(data.items).some((i) => i.kind === "file" && i.type.startsWith("image/"));
}
