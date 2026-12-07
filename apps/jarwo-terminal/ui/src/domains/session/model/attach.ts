// Files handed to an agent as text: a local file's path, a workspace file as
// "@path" (Claude Code, Codex and the others read it), and the "@query"
// being typed in the chat box that the file list completes.

const spaced = (s: string) => /\s/.test(s);

/** A local path as the agent reads it: quoted when it has spaces. */
export function pathForAgent(path: string): string {
  return spaced(path) ? `"${path}"` : path;
}

/** A workspace file pointed at: "@src/a.rs", or "@\"my docs/a.md\"". */
export function mentionOf(path: string): string {
  return spaced(path) ? `@"${path}"` : `@${path}`;
}

/** The message with the attached files after it. */
export function withAttachments(text: string, paths: string[]): string {
  return [text.trim(), ...paths.map(pathForAgent)].filter(Boolean).join(" ");
}

/** "@que" just before the caret (at the start or after a space): where it starts and what is typed. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([^\s@"]*)$/.exec(before);
  return m ? { start: caret - m[2].length - 1, query: m[2] } : null;
}

/** `text` with the "@query" at `start` replaced by the file's mention (and a space after). */
export function insertMention(text: string, start: number, caret: number, path: string): { text: string; caret: number } {
  const mention = `${mentionOf(path)} `;
  return { text: text.slice(0, start) + mention + text.slice(caret), caret: start + mention.length };
}

/** Bytes as base64, in chunks (a large file would overflow one String.fromCharCode call). */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
