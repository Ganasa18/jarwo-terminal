// What the Kode view's parts share: the store, the elements of the page, the
// editor (once Monaco has loaded), the tabs and the view's own actions.
import type { Store } from "@app/state/store";
import type * as Monaco from "monaco-editor";
import type { EditorTabs, TabItem } from "../../hooks/use-editor-tabs";
import type { Doc, Docs } from "./editor/open-files";
import type { PluginEditors } from "./editor/plugin-editors";
import type { MonacoApi } from "./editor/monaco";
import type { BlameLayer } from "./parts/blame";
import type { FileHistory } from "./parts/file-history";

export interface IdeElements {
  tabsBar: HTMLElement;
  crumb: HTMLElement;
  banner: HTMLElement;
  diffBar: HTMLElement;
  editorHost: HTMLElement;
  diffHost: HTMLElement;
  /** The menu over a selection. */
  float: HTMLElement;
  empty: HTMLElement;
  hosts: HTMLElement;
}

/** Set once Monaco has loaded. */
export interface IdeEditor {
  monaco: MonacoApi;
  editor: Monaco.editor.IStandaloneCodeEditor;
  docs: Docs;
  decorations: Monaco.editor.IEditorDecorationsCollection;
  diff: Monaco.editor.IStandaloneDiffEditor | null;
}

export interface IdeCtx {
  store: Store;
  els: IdeElements;
  tabs: EditorTabs;
  /** The files open in plugins' editors. */
  plugins: PluginEditors;
  /** The editor, or null before Monaco has loaded. */
  ed(): IdeEditor | null;
  workspace(): string;
  open(path: string, line?: number, kind?: TabItem["kind"]): Promise<void>;
  show(tab: TabItem): void;
  closeTab(tab: TabItem): void;
  save(force?: boolean): Promise<void>;
  compareDisk(doc: Doc): Promise<void>;
  paintTabs(): void;
  paintChrome(): void;
  /** Text for the agent's chat box beside the code. */
  toChat(text: string): void;
  /** Who changed the cursor's line, and the file's history (set once the view is built). */
  blame?: BlameLayer;
  history?: FileHistory;
}
