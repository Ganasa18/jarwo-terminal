// Setelan (backend: routes/ipc/settings.rs).
import type { ApiClient } from "@shared/api";
import type { DesignStyles } from "@shared/api/types";

export interface SettingsApi {
  /** The interface language and the agents', for prompts and the phone. */
  uiLanguageSet(ui: string, agent: string): Promise<void>;
  /** The design looks: built-in, changed, hidden and the owner's own (Gaya desain). */
  designStyles(): Promise<DesignStyles>;
  designStylesSave(s: { decide: boolean; mix: number; styles: (Omit<DesignStyles["styles"][number], "kind">)[] }): Promise<DesignStyles>;
}

export function createSettingsApi(client: ApiClient): SettingsApi {
  return {
    uiLanguageSet: (ui, agent) => client.call("ui_language_set", { ui, agent }),
    designStyles: () => client.call("design_styles"),
    designStylesSave: (s) => client.call("design_styles_save", s),
  };
}
