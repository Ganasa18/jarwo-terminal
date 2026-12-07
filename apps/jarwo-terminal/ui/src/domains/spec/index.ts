// The spec domain's public face (no DOM): its API, models and hooks.
// Its components are reached through their own folder's index.ts.

export { createSpecApi, type SpecApi } from "./api";
export { prepareFlowDiagrams } from "./model/flow";
