// The window's backend, put together from each domain's API (domains/*/shared/api/backend.ts)
// over one request client. Inside the app the calls go through Tauri; in a
// plain browser dev/dev/sample-backend.ts implements the same contract.
import { createClient, defaultMiddleware, tauriTransport, type ApiClient } from "@shared/api";
import { createAgentApi, type AgentApi } from "@domains/agent";
import { createDesignApi, type DesignApi } from "@domains/design";
import { createDiagramApi, type DiagramApi } from "@domains/diagram";
import { createOrchestrationApi, type OrchestrationApi } from "@domains/orchestration";
import { createPluginApi, type PluginApi } from "@domains/plugin";
import { createPipelineApi, type PipelineApi } from "@domains/pipeline";
import { createProductionApi, type ProductionApi } from "@domains/production";
import { createQaApi, type QaApi } from "@domains/qa/api";
import { createRemoteApi, type RemoteApi } from "@domains/remote";
import { createSessionApi, type SessionApi } from "@domains/session";
import { createSettingsApi, type SettingsApi } from "@domains/settings";
import { createSpecApi, type SpecApi } from "@domains/spec";
import { createWorkspaceApi, type WorkspaceApi } from "@domains/workspace";

export type WindowAction = "drag" | "minimize" | "maximize" | "close" | "focus";

/** The window itself (the title bar is drawn by the page). */
export interface AppApi {
  /** True for the browser preview's stand-in. */
  readonly sample: boolean;
  window(action: WindowAction): Promise<void>;
}

/** Everything the window asks of the backend. */
export type Backend = AppApi & SessionApi & AgentApi & WorkspaceApi & RemoteApi & DiagramApi & DesignApi & SpecApi & PipelineApi & OrchestrationApi & ProductionApi & QaApi & SettingsApi & PluginApi;

/** The request client every call goes through: Tauri IPC behind the default middleware. */
export function createTauriClient(): ApiClient {
  return createClient({ transport: tauriTransport, middleware: defaultMiddleware() });
}

export function createTauriBackend(client: ApiClient = createTauriClient()): Backend {
  return {
    sample: false,
    window: (action) => client.call("window", { action }),
    ...createSessionApi(client),
    ...createAgentApi(client),
    ...createWorkspaceApi(client),
    ...createRemoteApi(client),
    ...createDiagramApi(client),
    ...createDesignApi(client),
    ...createSpecApi(client),
    ...createPipelineApi(client),
    ...createOrchestrationApi(client),
    ...createProductionApi(client),
    ...createQaApi(client),
    ...createSettingsApi(client),
    ...createPluginApi(client),
  };
}
