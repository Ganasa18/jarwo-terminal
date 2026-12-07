/** A short id that is unique enough on this PC: prefix, time, then randomness. */
export function uniqueId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
