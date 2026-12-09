// The diagram domain's public face (no DOM): its API, models and hooks.
// Its components are reached through their own folder's index.ts.

export { createDiagramApi, type DiagramAnswer, type DiagramApi, type DiagramRequest } from "./api";
export { flowchartLines, fromMermaid } from "./model/mermaid";
