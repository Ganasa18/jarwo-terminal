// Designs: documents, exports, the reference library, outside pictures and
// the agents' canvas tools (backend: routes/ipc/design.rs, domains/design/refs.rs).
import { on, type ApiClient } from "@shared/api";
import type { DrawAnswer, DrawRequest } from "./agent/agent";
import type { ExportFile } from "./export/export";
import type { DrawDoc } from "./model/document";
import type { LibraryItem, Tags } from "./references/refs";

/** An Openverse photo found for words (domains/design/assets.rs). */
export interface AssetPhoto { id: string; title?: string; creator?: string; license?: string; license_version?: string; license_url?: string; landing?: string; width?: number; height?: number; tags?: string[] }

/** A design in the list (Desain ▾): its screens, a colour of its own and who reviews it. */
export interface DesignInfo {
  name: string;
  modified_ms: number;
  screens: number;
  /** Screens narrower than 600 px. */
  phone: number;
  pages: number;
  accent: string | null;
  /** Blueprints whose Review UI uses this design. */
  used_by: string[];
}

/** A design put away (.jarwo/arsip/designs/), back with designRestore. */
export interface ArchivedDesign {
  id: string;
  name: string;
  archived_ms: number;
}

export interface DesignApi {
  /** A picture for an agent, into .jarwo/attachments; its workspace-relative path. */
  designAttach(root: string, data: string): Promise<string>;
  /** Designs (Gambar mode), `.jarwo/designs/<name>.jdsgn`. */
  designs(root: string): Promise<{ name: string; modified_ms: number }[]>;
  designDocLoad(root: string, name: string): Promise<DrawDoc>;
  designDocSave(root: string, name: string, doc: DrawDoc): Promise<void>;
  /** Put away in .jarwo/arsip/designs/ (not deleted): the archive id. */
  designDocRemove(root: string, name: string): Promise<string>;
  designOverview(root: string): Promise<DesignInfo[]>;
  designArchived(root: string): Promise<ArchivedDesign[]>;
  /** Back under its old name: the name. */
  designRestore(root: string, id: string): Promise<string>;
  /** Blueprints reviewing it follow the new name. */
  designRename(root: string, from: string, to: string): Promise<void>;
  /** A copy beside it: the copy's name. */
  designDuplicate(root: string, name: string): Promise<string>;
  /** Writes an export to <dest or jarwo-export>/<name>/. */
  designWriteExport(root: string, dest: string, name: string, files: ExportFile[]): Promise<{ dir: string; files: number }>;
  /** Screens in phone frames as a PNG in jarwo-export/: the file written. */
  designPresent(root: string, design: string, html: string, width: number, dark: boolean): Promise<string>;
  /** The Windows folder dialog for where exports go (null: cancelled). */
  designExportPick(): Promise<string | null>;
  /** Explorer at an export folder. */
  designExportReveal(dir: string): Promise<void>;
  /** An exported .html page of that folder in the PC's browser. */
  designExportOpen(dir: string, file: string): Promise<void>;
  /** The reference library on this PC: no pictures in the list. */
  designRefs(): Promise<LibraryItem[]>;
  /** One library picture as a data URL. */
  designRefImage(id: string): Promise<string>;
  designRefSave(item: { name: string; tags: Tags; suggested?: Tags; note?: string; image: string }): Promise<LibraryItem>;
  designRefUpdate(id: string, patch: { name?: string; tags?: Tags; suggested?: Tags; note?: string }): Promise<LibraryItem[]>;
  designRefRemove(id: string): Promise<LibraryItem[]>;
  /** A link of the internet bank in the default browser (dribbble.com only). */
  designRefOpen(url: string): Promise<void>;
  /** A Fluent Emoji 3D object by its repo path, as a data URL. */
  assetObject(path: string): Promise<string>;
  /** Openverse photos for words, licensed for commercial use and changes. */
  assetPhotos(query: string): Promise<AssetPhoto[]>;
  /** One Openverse photo by id, as a data URL. */
  assetPhoto(id: string): Promise<string>;
  /** A capture the agent's design tool saved, base64 PNG. */
  shot(path: string): Promise<string>;
  /** An agent's canvas tool; the answer goes back with drawReply. */
  onDrawRequest(f: (r: DrawRequest) => void): void;
  drawReply(id: number, answer: DrawAnswer): Promise<void>;
}

export function createDesignApi(client: ApiClient): DesignApi {
  const call = client.call;
  return {
    designAttach: (root, data) => call("design_attach", { root, data }),
    designs: (root) => call("designs", { root }),
    designDocLoad: (root, name) => call("design_doc_load", { root, name }),
    designDocSave: (root, name, doc) => call("design_doc_save", { root, name, doc }),
    designDocRemove: (root, name) => call("design_doc_remove", { root, name }),
    designOverview: (root) => call("design_overview", { root }),
    designArchived: (root) => call("design_archived", { root }),
    designRestore: (root, id) => call("design_restore", { root, id }),
    designRename: (root, from, to) => call("design_rename", { root, from, to }),
    designDuplicate: (root, name) => call("design_duplicate", { root, name }),
    designWriteExport: (root, dest, name, files) => call("design_write_export", { root, dest, name, files }),
    designPresent: (root, design, html, width, dark) => call("design_present", { root, design, html, width, dark }),
    designExportPick: () => call("design_export_pick", {}),
    designExportReveal: (dir) => call("design_export_reveal", { dir }),
    designExportOpen: (dir, file) => call("design_export_open", { dir, file }),
    designRefs: () => call("design_refs", {}),
    designRefImage: (id) => call("design_ref_image", { id }),
    designRefSave: (item) => call("design_ref_save", { item }),
    designRefUpdate: (id, patch) => call("design_ref_update", { id, patch }),
    designRefRemove: (id) => call("design_ref_remove", { id }),
    designRefOpen: (url) => call("design_ref_open", { url }),
    assetObject: (path) => call("design_asset_object", { path }),
    assetPhotos: (query) => call("design_asset_photos", { query }),
    assetPhoto: (id) => call("design_asset_photo", { id }),
    shot: (path) => call<{ data: string }>("shot", { path }).then((r) => r.data),
    onDrawRequest: (f) => on<DrawRequest>("draw-request", f),
    drawReply: (id, answer) => call("draw_reply", { id, answer }),
  };
}
