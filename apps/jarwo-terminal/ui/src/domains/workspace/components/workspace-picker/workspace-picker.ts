// Which workspace the Desain / Diagram / Spec / Pipeline / Import Graph views
// read, remembered per PC.
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";

const WORKSPACE_KEY = "jarwo.terminal.view-workspace";

/** The last one picked, else the focused session's, else the first. */
export function currentWorkspace(store: Store): string {
  const list = store.state.workspaces;
  let saved = "";
  try {
    saved = localStorage.getItem(WORKSPACE_KEY) ?? "";
  } catch {
    // The focused session's below.
  }
  if (list.some((w) => w.path === saved)) return saved;
  const focused = store.focused();
  return list.find((w) => focused?.cwd.toLowerCase().startsWith(w.path.toLowerCase()))?.path ?? list[0]?.path ?? "";
}

export function workspacePicker(store: Store, onChange: (path: string) => void): HTMLSelectElement {
  const select = el("select", "vsel");
  select.title = "Workspace";
  const current = currentWorkspace(store);
  for (const w of store.state.workspaces) {
    const o = el("option", "", w.name);
    o.dataset.noI18n = "";
    o.value = w.path;
    o.selected = w.path === current;
    select.append(o);
  }
  select.addEventListener("change", () => {
    try {
      localStorage.setItem(WORKSPACE_KEY, select.value);
    } catch {
      // Picked again next time.
    }
    onChange(select.value);
  });
  return select;
}
