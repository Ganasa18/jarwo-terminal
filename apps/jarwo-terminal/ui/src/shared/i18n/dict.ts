// The dictionaries of the interface (shared/i18n/index.ts). EN turns the Indonesian views
// into English (shared/i18n/en/shell.ts, shared/i18n/en/workflow.ts, shared/i18n/en/orchestration.ts, shared/i18n/en/settings.ts); ID turns the English ones (the
// Kanvas) into Indonesian (shared/i18n/id/canvas.ts). Keys are the words exactly as the code
// writes them, trimmed; {0}, {1} stand for a number or a name.
import { EN_A } from "./en/shell";
import { EN_B } from "./en/workflow";
import { EN_LIBRARY } from "./en/library";
import { EN_ORCHESTRATION } from "./en/orchestration";
import { EN_KNOWLEDGE } from "./en/knowledge";
import { EN_CARDS } from "./en/cards";
import { EN_CHAT } from "./en/chat";
import { EN_WORKTREE } from "./en/worktree";
import { EN_SPLIT } from "./en/split";
import { EN_GIT } from "./en/git";
import { EN_PARENT } from "./en/parent";
import { EN_QA } from "./en/qa";
import { EN_QA_AUTO } from "./en/qa-auto";
import { EN_DIAGRAM } from "./en/diagram";
import { EN_SETTINGS } from "./en/settings";
import { EN_PRODUCTION } from "./en/production";
import { EN_PLUGIN } from "./en/plugin";
import { EN_TOOLS } from "./en/tools";
import { ID_KANVAS } from "./id/canvas";

export const EN: Record<string, string> = { ...EN_PRODUCTION, ...EN_QA_AUTO, ...EN_QA, ...EN_A, ...EN_B, ...EN_LIBRARY, ...EN_ORCHESTRATION, ...EN_CARDS, ...EN_KNOWLEDGE, ...EN_SPLIT, ...EN_CHAT, ...EN_WORKTREE, ...EN_GIT, ...EN_PARENT, ...EN_DIAGRAM, ...EN_PLUGIN, ...EN_SETTINGS, ...EN_TOOLS };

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

