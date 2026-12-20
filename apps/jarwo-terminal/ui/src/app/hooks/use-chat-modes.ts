// Which sessions are shown as a conversation (Chat) instead of their
// terminal, remembered per PC. No DOM.

const CHAT_KEY = "jarwo.terminal.chat";

export function useChatModes() {
  let ids = new Set<string>();
  // Chat is the default: only sessions the owner switched to Terminal are kept
  // (a new key, since the old one listed every session that existed before Chat).
  const terminalKey = "jarwo.terminal.terminal-mode";
  let terminal = new Set<string>();
  try {
    ids = new Set(JSON.parse(localStorage.getItem(CHAT_KEY) ?? "[]"));
    terminal = new Set(JSON.parse(localStorage.getItem(terminalKey) ?? "[]"));
  } catch {
    // All sessions in Terminal.
  }
  return {
    /** Chosen as Chat (whether the CLI keeps a transcript is the caller's question). */
    has: (id: string) => ids.has(id) || !terminal.has(id),
    set(id: string, chat: boolean) {
      if (chat) ids.add(id);
      else ids.delete(id);
      if (chat) terminal.delete(id);
      else terminal.add(id);
      try {
        localStorage.setItem(terminalKey, JSON.stringify([...terminal]));
        localStorage.setItem(CHAT_KEY, JSON.stringify([...ids]));
      } catch {
        // Only the choice is lost.
      }
    },
  };
}
