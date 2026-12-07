// Setelan (backend: routes/ipc/settings.rs).
import type { ApiClient } from "@shared/api";

export interface SettingsApi {
  /** The interface language and the agents', for prompts and the phone. */
  uiLanguageSet(ui: string, agent: string): Promise<void>;
}

export function createSettingsApi(client: ApiClient): SettingsApi {
  return {
    uiLanguageSet: (ui, agent) => client.call("ui_language_set", { ui, agent }),
  };
}
