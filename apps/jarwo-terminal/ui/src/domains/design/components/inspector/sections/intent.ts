// The Inspector's usability fields (docs/buddy/PERANCANGAN-UX.md §3): a layer's role (the main
// action, key info…) and a screen's intent (what it is for, its main action, what must be seen
// first). The agent fills them in; the owner reads and corrects them here.
import { field, section, select } from "../fields/fields";
import { ROLES, type DrawNode, type Role } from "../../../model/document";
import { PATTERNS, guessType } from "../../../agent/patterns";
import { el } from "@shared/helpers/dom";

interface IntentHost {
  change(run: () => void): void;
}

const ROLE_LABEL: Record<Role, string> = {
  primary: "Main action", secondary: "Second action", tertiary: "Quiet action", destructive: "Destructive action",
  nav: "Navigation", title: "Title", key: "Key info", meta: "Small print", status: "Status", input: "Input", media: "Picture",
};

export function roleRow(h: IntentHost, n: DrawNode): HTMLElement {
  return field("Role", select([["none", "No role"], ...ROLES.map((r): [string, string] => [r, ROLE_LABEL[r]])], n.role ?? "none", (v) => h.change(() => (n.role = v === "none" ? undefined : (v as Role)))));
}

function text(value: string, placeholder: string, key: string, set: (v: string) => void): HTMLInputElement {
  const input = el("input", "vin");
  input.value = value;
  input.placeholder = placeholder;
  input.dataset.k = key;
  input.addEventListener("keydown", (e) => e.stopPropagation());
  input.addEventListener("change", () => set(input.value.trim()));
  return input;
}

export function intentSection(h: IntentHost, s: DrawNode): HTMLElement {
  const i = s.intent ?? { type: guessType(s.name), guessed: true };
  const keep = (patch: Partial<typeof i>) => h.change(() => {
    const { guessed: _guessed, ...rest } = { ...i, ...patch };
    s.intent = rest;
  });
  const rows = [
    field("Kind", select(Object.entries(PATTERNS).map(([k, p]): [string, string] => [k, p.label]), i.type, (v) => keep({ type: v }))),
    field("For", text(i.user ?? "", "who uses it", "intentUser", (v) => keep({ user: v || undefined }))),
    field("Goal", text(i.goal ?? "", "what they came to do", "intentGoal", (v) => keep({ goal: v || undefined }))),
    field("Main action", text(i.primary ?? "", "the button's words", "intentPrimary", (v) => keep({ primary: v || undefined }))),
    field("Seen first", text((i.priority ?? []).join(", "), "in order, comma separated", "intentPriority", (v) => keep({ priority: v ? v.split(",").map((x) => x.trim()).filter(Boolean) : undefined }))),
  ];
  if (i.guessed) rows.unshift(el("p", "dwp-note", "Guessed from the screen's name: correct it, and kanvas_nilai checks the screen against it."));
  if (i.state) rows.unshift(el("p", "dwp-note", `The "${i.state}" state of another screen.`));
  return section("Intent", rows, undefined, `${PATTERNS[i.type]?.label ?? i.type}${i.guessed ? " (guessed)" : ""}`);
}
