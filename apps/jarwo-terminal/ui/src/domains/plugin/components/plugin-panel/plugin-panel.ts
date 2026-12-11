// A plugin's panel as a view of its own: the page in the middle, the side
// column with what it is and the other panels.
import type { Backend } from "@app/backend";
import type { View } from "@app/layout/rail/rail";
import { el } from "@shared/helpers/dom";
import { sideHead, sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { contributions } from "../../hooks/use-plugin-content";
import type { Panel } from "../../model/contributions";
import { PluginFrame } from "../plugin-frame/plugin-frame";

export interface PanelView extends View {
  dispose(): void;
}

export function panelView(backend: Backend, panel: Panel, act: { show(key: string): void; manage(): void }): PanelView {
  const { root, body } = viewMain("");
  const title = root.querySelector<HTMLElement>(".vmh b")!;
  title.classList.add("no-i18n");
  title.textContent = panel.title;
  if (panel.title !== panel.pluginName) title.after(el("small", "no-i18n", panel.pluginName));
  body.classList.add("full", "plg-panel");
  const side = el("div");
  let frame: PluginFrame | null = null;

  const end = (): void => {
    frame?.dispose();
    frame = null;
  };
  const drawSide = (): void => {
    const rows = contributions.value.panels.map((p) => {
      const row = sideRow(p.title, "", p.key === panel.key, () => act.show(p.key));
      row.classList.add("no-i18n");
      return row;
    });
    side.replaceChildren(sideHead("Plugin"), sideSection("Panel"), ...rows, sideRow("Atur plugin", "", false, act.manage));
  };
  return {
    side,
    main: root,
    enter() {
      drawSide();
      frame ??= new PluginFrame({ backend, plugin: panel.plugin, pluginName: panel.pluginName, origin: panel.origin, entry: panel.entry, id: panel.id, title: panel.title });
      if (!frame.root.isConnected) body.replaceChildren(frame.root);
    },
    leave() {
      if (!panel.keep) end();
    },
    dispose: end,
  };
}
