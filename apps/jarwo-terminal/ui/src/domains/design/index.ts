// The design domain's public face (no DOM): its API, models and hooks.
// Its components are reached through their own folder's index.ts.

export { type DrawAnswer, type DrawRequest } from "./agent/agent";
export { mixMax, NAMED_STYLES, namedStyles, type NamedStyle, useNamedStyles } from "./agent/named-styles";
export { direction, DIRECTIONS } from "./agent/styles";
export { type AssetPhoto, createDesignApi, type DesignApi, type DesignInfo } from "./api";
export { OBJECTS_COMMIT } from "./data/objects";
export { type ExportFile, toScreenPage } from "./export/export";
export { type DrawDoc, type DrawNode, pageOf } from "./model/document";
export { type LibraryItem, type Tags, withoutReferences } from "./references/refs";
export { fontsUsed, loadFonts } from "./render/fonts";
