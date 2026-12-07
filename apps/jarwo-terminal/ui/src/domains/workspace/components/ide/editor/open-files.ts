// The files open in the Kode view: one Monaco model each, what was loaded
// (its fingerprint), whether it has unsaved edits, and the committed text
// to compare with. Every two seconds the open files are checked on disk: a
// file the agent changed is reloaded when the owner has not edited it, and
// marked as a conflict when they have — nothing is overwritten silently.
import type { Backend } from "@app/backend";
import { lineDiff } from "../../../model/line-diff";
import { languageOf, type MonacoApi } from "./monaco";
import type * as Monaco from "monaco-editor";

export interface Doc {
  path: string;
  model: Monaco.editor.ITextModel;
  base: string;
  eol: string;
  bom: boolean;
  readonly: boolean;
  /** Model version at the last load / save. */
  saved: number;
  /** The committed text ("" = new file or no git). */
  head: string;
  /** Changed on disk while edited here. */
  conflict: boolean;
}

const POLL = 2000;

export class Docs {
  readonly open = new Map<string, Doc>();
  private timer = 0;

  constructor(private monaco: MonacoApi, private backend: Backend, private root: () => string, private changed: (doc: Doc) => void) {}

  dirty(doc: Doc): boolean {
    return doc.model.getAlternativeVersionId() !== doc.saved;
  }

  async get(path: string): Promise<Doc> {
    const known = this.open.get(path);
    if (known) return known;
    const root = this.root();
    const [file, head] = await Promise.all([this.backend.fileRead(root, path), this.backend.fileHead(root, path).catch(() => "")]);
    const uri = this.monaco.Uri.parse(`jarwo:///${encodeURI(path)}`);
    const model = this.monaco.editor.getModel(uri) ?? this.monaco.editor.createModel(file.text, languageOf(this.monaco, path), uri);
    model.setValue(file.text);
    const doc: Doc = { path, model, base: file.fingerprint, eol: file.eol, bom: file.bom, readonly: file.readonly, saved: model.getAlternativeVersionId(), head, conflict: false };
    this.open.set(path, doc);
    model.onDidChangeContent(() => this.changed(doc));
    this.start();
    return doc;
  }

  close(path: string): void {
    const doc = this.open.get(path);
    if (!doc) return;
    doc.model.dispose();
    this.open.delete(path);
  }

  /** Saves; "konflik" when the disk moved on (unless `force`). */
  async save(doc: Doc, force = false): Promise<void> {
    if (doc.readonly) throw "file hanya-baca";
    const version = doc.model.getAlternativeVersionId();
    doc.base = await this.backend.fileWrite(this.root(), doc.path, doc.model.getValue(), doc.base, doc.eol, doc.bom, force);
    doc.saved = version;
    doc.conflict = false;
    this.changed(doc);
  }

  /** Takes the disk's version (the agent's), dropping unsaved edits. */
  async reload(doc: Doc): Promise<void> {
    const file = await this.backend.fileRead(this.root(), doc.path);
    // An edit, so Ctrl+Z still brings the owner's text back.
    doc.model.pushEditOperations([], [{ range: doc.model.getFullModelRange(), text: file.text }], () => null);
    doc.base = file.fingerprint;
    doc.saved = doc.model.getAlternativeVersionId();
    doc.conflict = false;
    this.changed(doc);
  }

  async diskText(doc: Doc): Promise<string> {
    return (await this.backend.fileRead(this.root(), doc.path)).text;
  }

  /** Lines that differ from the last commit (null: too many to tell;
   *  nothing for a file git does not have yet). */
  hunks(doc: Doc) {
    return doc.head ? lineDiff(doc.head, doc.model.getValue()) : [];
  }

  private start(): void {
    if (this.timer) return;
    this.timer = window.setInterval(() => void this.poll(), POLL);
  }

  stop(): void {
    window.clearInterval(this.timer);
    this.timer = 0;
  }

  private async poll(): Promise<void> {
    for (const doc of this.open.values()) {
      const now = await this.backend.fileStat(this.root(), doc.path).catch(() => doc.base);
      if (!now || now === doc.base || doc.conflict) continue;
      if (!this.dirty(doc)) await this.reload(doc).catch(() => undefined);
      else {
        doc.conflict = true;
        this.changed(doc);
      }
    }
  }
}
