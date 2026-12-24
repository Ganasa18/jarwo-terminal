// Every session's output, for whoever follows a CLI's screen from the chat
// (use-cli-command.ts, use-cli-menu.ts). Fed by app/bootstrap.ts. No DOM.
import type { Output } from "../api";

const feeds = new Set<(o: Output) => void>();

export function feedOutput(o: Output): void {
  for (const feed of feeds) feed(o);
}

/** Hears the output until the returned function is called. */
export function followOutput(feed: (o: Output) => void): () => void {
  feeds.add(feed);
  return () => void feeds.delete(feed);
}
