// The plugin domain's public face (no DOM): its API, what the plugins in use
// put into the window, and how a theme, icons or a language of theirs is read.
// The page (Setelan › Plugin) is reached through components/plugin-page.

export * from "./api";
export { contributions, pluginContent, loadPluginContent, statusChanged } from "./hooks/use-plugin-content";
export { compileScripts, frameWorkspace, startFrames } from "./hooks/use-frames";
export { editorsFor, keyOf, type CustomEditor, type NewFile, type Panel, type PluginCommand, type StatusItem } from "./model/contributions";
export type { DocContent, FrameDoc } from "./model/frame-protocol";
export { pluginIcon } from "./model/icon-paths";
export { fileIcon } from "./model/icons";
export { syntaxFor } from "./model/syntax";
export { codeRules, hex, themeVars, type CodeRule } from "./model/theme";
