// The dictionaries of the interface (i18n.ts). EN turns the Indonesian views
// into English (i18n-en-a.ts, i18n-en-b.ts); ID turns the English ones (the
// Kanvas) into Indonesian (i18n-id.ts). Keys are the words exactly as the code
// writes them, trimmed; {0}, {1} stand for a number or a name.
import { EN_A } from "./i18n-en-a";
import { EN_B } from "./i18n-en-b";
import { EN_LIBRARY } from "./i18n-library";
import { ID_KANVAS } from "./i18n-id";

export const EN: Record<string, string> = { ...EN_A, ...EN_B, ...EN_LIBRARY };

// Design metadata contains interface time and usage labels as well as names.
// Spell out those labels so placeholder values can preserve people's names.
for (const [time, english] of [
  ["baru saja", "just now"], ["kemarin", "yesterday"],
  ["{1} menit lalu", "{1} minutes ago"], ["{1} jam lalu", "{1} hours ago"],
  ["{1} hari lalu", "{1} days ago"],
]) {
  for (const [usage, translated] of [
    ["", ""], [" · tidak dipakai", " · unused"],
    [" · dipakai blueprint ini", " · used by this blueprint"],
    [" · dipakai {2}", " · used by {2}"],
  ]) {
    EN[`{0} layar · diubah ${time}${usage}`] = `{0} screens · changed ${english}${translated}`;
    EN[`1 layar · diubah ${time}${usage}`] = `1 screen · changed ${english}${translated}`;
    EN[`{3} · {0} layar · diubah ${time}${usage}`] = `{3} · {0} screens · changed ${english}${translated}`;
  }
  EN[`{0} · diubah ${time}`] = `{0} · changed ${english}`;
}

export const ID: Record<string, string> = {
  ...Object.fromEntries(Object.entries(EN).map(([id, en]) => [en, id])),
  ...ID_KANVAS,
};

// Inspector section names are interface labels inside these tooltips.
for (const label of ["New screen", "Design", "Reference", "Component", "Properties", "Size", "Text", "Align", "Auto layout", "Fill", "Stroke", "Effects", "Keyframe", "Carousel helper"]) {
  for (const [verb, translated] of [["Collapse", "Ciutkan"], ["Expand", "Bentangkan"], ["Add", "Tambah"]]) {
    ID[`${verb} ${label}`] = `${translated} ${ID[label] ?? label}`;
  }
}

