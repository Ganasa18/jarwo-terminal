// Which sessions are shown as a conversation (Chat) instead of their
// terminal, remembered per PC. No DOM.

const CHAT_KEY = "jarwo.terminal.chat";

export function useChatModes() {
  let ids = new Set<string>();
  try {
    ids = new Set(JSON.parse(localStorage.getItem(CHAT_KEY) ?? "[]"));
  } catch {
    // All sessions in Terminal.
  }
  return {
    /** Chosen as Chat (whether the CLI keeps a transcript is the caller's question). */
    has: (id: string) => ids.has(id),
    set(id: string, chat: boolean) {
      if (chat) ids.add(id);
      else ids.delete(id);
      try {
        localStorage.setItem(CHAT_KEY, JSON.stringify([...ids]));
      } catch {
        // Only the choice is lost.
      }
    },
  };
}
