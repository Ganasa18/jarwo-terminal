// The Urutan text coloured as it is typed: keywords, arrows, the message after ":".
import { el } from "@shared/helpers/dom";

/** One line of text, coloured: keywords, arrows, the message after ":". */
export function colour(line: string): HTMLElement {
  const row = el("div");
  const m = line.match(/^(\s*)(title|participant|rparticipant|actor|database|boundary|control|entity|activate|deactivate|deactivateafter|note\s+(?:left of|right of|over)|alt|else|opt|loop|par|break|critical|group|end|autonumber|space)\b(.*)$/i);
  if (/^\s*(\/\/|#)/.test(line)) row.append(el("span", "c", line));
  else if (m) {
    const rest = m[3].replace(/\bas\b/, "\u0000");
    row.append(m[1], el("span", "k", m[2]));
    const parts = rest.split("\u0000");
    row.append(parts[0]);
    if (parts.length > 1) row.append(el("span", "k", "as"), parts[1]);
  } else {
    const a = line.match(/^(.*?)(<<--|<--|-->>|->>|-->|->|--x|-x)([+-]?)([^:]*)(:?)(.*)$/);
    if (a) row.append(a[1], el("span", "a", a[2] + a[3]), a[4], el("span", "s", a[5] + a[6]));
    else row.append(line);
  }
  if (!line) row.append("​");
  return row;
}
