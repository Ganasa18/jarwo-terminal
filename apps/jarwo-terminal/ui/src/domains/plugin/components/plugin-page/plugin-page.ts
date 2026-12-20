// Setelan › Plugin: Plugin saya (installed, and what the team's repos and
// folders hold) and Orca (its public lists, by how much of each works here),
// with a page that says why some do not. The bar with the search stays while
// what is under it is drawn again, so typing keeps its place.
import type { Store } from "@app/state/store";
import type { Session } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import { button } from "@shared/ui/atoms/button/button";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { usePlugins } from "../../hooks/use-plugins";
import { askPage } from "./parts/ask";
import { createPage } from "./parts/create";
import { detailPage } from "./parts/detail";
import { minePage } from "./parts/mine";
import { orcaPage, previewPage, scanPage } from "./parts/orca";

export interface PluginPage {
  main: HTMLElement;
  enter(): void;
  leave(): void;
  /** Reads what is installed, for the side list's count. */
  refresh(): void;
  /** How many are installed; null until known. */
  count(): number | null;
}

/** `opened`: an agent began on a new plugin. */
export function pluginPage(store: Store, changed: () => void, opened: (s: Session) => void): PluginPage {
  const { root, body } = viewMain("Plugin", "Tambah tampilan dan kemampuan Jarwo, dari tim sendiri atau dari Orca");
  body.classList.add("plg-body");
  const hook = usePlugins(store.backend, opened);
  const s = hook.state.value;
  let shown = false;

  const bar = el("div", "plg-bar");
  const tabs = el("div", "set-seg");
  tabs.setAttribute("role", "tablist");
  const search = el("input", "vin");
  search.type = "search";
  search.addEventListener("input", () => (s.tab === "mine" ? hook.searchMine(search.value) : hook.filter({ query: search.value })));
  const actions = el("div", "plg-acts");
  bar.append(tabs, search, actions);
  const alert = el("p", "plg-error no-i18n");
  alert.setAttribute("role", "alert");
  const page = el("div", "plg-page");
  body.append(bar, alert, page);

  function drawBar(): void {
    bar.hidden = s.tab !== "mine" && s.tab !== "orca";
    const tab = (key: "mine" | "orca", label: string, count: number | undefined) => {
      const on = s.tab === key;
      const b = el("button", on ? "on" : "");
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(on));
      b.append(el("span", "", label));
      if (count !== undefined) b.append(el("span", "plg-n", String(count)));
      b.addEventListener("click", () => {
        hook.show(key);
        search.value = key === "mine" ? s.mineQuery : s.filter.query;
      });
      return b;
    };
    tabs.replaceChildren(tab("mine", "Plugin saya", s.overview?.installed.length), tab("orca", "Orca", s.catalog?.plugins.length));
    search.placeholder = t(s.tab === "mine" ? "Cari plugin saya" : "Cari plugin Orca");
    search.setAttribute("aria-label", search.placeholder);
    const adding = s.busy.has("+");
    const rescan = button(s.scanning ? "Memindai…" : "Pindai ulang", hook.rescan, { disabled: s.scanning });
    actions.replaceChildren(
      ...(s.tab === "mine" ? [button("Buat plugin", hook.startNew), button("Tambah folder", hook.addFolder, { disabled: adding }), button("Pasang dari Git", () => hook.openAdd(!s.adding), { disabled: adding })] : []),
      rescan,
    );
  }

  function content(): HTMLElement[] {
    switch (s.tab) {
      case "mine":
        return minePage(hook, s);
      case "orca":
        return orcaPage(hook, s, store.backend);
      case "scan":
        return scanPage(hook, s);
      case "preview":
        return previewPage(hook, s, store.backend);
      case "ask":
        return askPage(hook, s);
      case "detail":
        return detailPage(hook, s);
      case "new":
        return createPage(hook, s, store.state.agents.filter((a) => a.found && a.enabled && !a.shell));
    }
  }

  function draw(): void {
    changed();
    if (!shown) return;
    drawBar();
    alert.textContent = t(s.error);
    alert.hidden = !s.error;
    // A Git address being typed stays as it is.
    const typed = page.querySelector<HTMLInputElement>("form.plg-add input")?.value ?? "";
    const at = body.scrollTop;
    page.replaceChildren(...content());
    body.scrollTop = at;
    const input = page.querySelector<HTMLInputElement>("form.plg-add input");
    if (!input) return;
    input.value = typed;
    if (document.activeElement !== search) input.focus();
  }
  let tabShown = s.tab;
  let orcaScroll = 0;
  hook.state.subscribe(() => {
    const switched = tabShown !== s.tab;
    if (switched) {
      if (tabShown === "orca") orcaScroll = body.scrollTop;
      body.scrollTop = 0;
    }
    tabShown = s.tab;
    draw();
    if (switched && s.tab === "orca") body.scrollTop = orcaScroll;
  });

  return {
    main: root,
    enter() {
      shown = true;
      draw();
      hook.enter();
    },
    leave() {
      shown = false;
    },
    refresh: hook.enter,
    count: () => s.overview?.installed.length ?? null,
  };
}
