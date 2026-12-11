// Files open in a plugin's editor instead of Monaco. A text file stays the
// same Doc Monaco has (one set of unsaved edits, seen by both); a file of
// bytes is kept here, checked on disk like the others.
import { contributions, editorsFor, type CustomEditor, type DocContent, type FrameDoc } from "@domains/plugin";
import { PluginFrame, type FrameFile } from "@domains/plugin/components/plugin-frame";
import { fromBase64, toBase64 } from "@shared/helpers/base64";
import type { Store } from "@app/state/store";
import type { Doc, Docs } from "./open-files";

const POLL = 2000;
const refuse = (code: string, message: string) => ({ code, message });

/** A file of bytes. */
export interface BytesDoc {
  path: string;
  bytes: ArrayBuffer;
  base: string;
  dirty: boolean;
  /** Changed on disk while edited here. */
  conflict: boolean;
}

interface Open {
  editor: CustomEditor;
  frame: PluginFrame;
  host: HTMLElement;
  stop(): void;
}

export class PluginEditors {
  private readonly open = new Map<string, Open>();
  private readonly files = new Map<string, BytesDoc>();
  private timer = 0;

  constructor(private store: Store, private hosts: HTMLElement, private root: () => string, private docs: () => Docs | null, private changed: () => void) {}

  /** The editor a file can open in; `first`: by itself. */
  for(path: string): { editor: CustomEditor | null; first: boolean } {
    const { list, first } = editorsFor(contributions.value.editors, path);
    return { editor: list[0] ?? null, first };
  }

  bytes(path: string): BytesDoc | null {
    return this.files.get(path) ?? null;
  }

  /** The plugin's own editor of an open file, for its name. */
  editor(path: string): CustomEditor | null {
    return this.open.get(path)?.editor ?? null;
  }

  async load(path: string): Promise<void> {
    if (this.files.has(path)) return;
    const { data, fingerprint } = await this.store.backend.fileBytes(this.root(), path);
    this.files.set(path, { path, bytes: fromBase64(data).buffer, base: fingerprint, dirty: false, conflict: false });
    this.timer ||= window.setInterval(() => void this.poll(), POLL);
  }

  /** Shows a file in its editor. */
  show(path: string): void {
    this.hide();
    let it = this.open.get(path);
    if (!it) {
      const { editor } = this.for(path);
      if (!editor) return;
      it = this.start(path, editor);
      this.open.set(path, it);
    }
    it.host.hidden = false;
  }

  hide(): void {
    for (const it of this.open.values()) it.host.hidden = true;
  }

  /** The editor hands over its last changes; why it could not, or "". */
  flush(path: string): Promise<string> {
    return this.open.get(path)?.frame.flush() ?? Promise.resolve("");
  }

  async save(doc: BytesDoc, force: boolean): Promise<void> {
    const sent = doc.bytes;
    doc.base = await this.store.backend.fileBytesWrite(this.root(), doc.path, toBase64(new Uint8Array(sent)), doc.base, force);
    doc.dirty = doc.bytes !== sent;
    doc.conflict = false;
    this.changed();
  }

  /** Takes the disk's version. */
  async reload(doc: BytesDoc): Promise<void> {
    const { data, fingerprint } = await this.store.backend.fileBytes(this.root(), doc.path);
    Object.assign(doc, { bytes: fromBase64(data).buffer, base: fingerprint, dirty: false, conflict: false });
    this.told.get(doc.path)?.();
    this.changed();
  }

  close(path: string): void {
    const it = this.open.get(path);
    it?.stop();
    it?.frame.dispose();
    it?.host.remove();
    this.open.delete(path);
    this.files.delete(path);
    this.told.delete(path);
  }

  closeAll(): void {
    for (const path of new Set([...this.open.keys(), ...this.files.keys()])) this.close(path);
  }

  /** The disk's version of a file of bytes was taken: its editor hears it. */
  private readonly told = new Map<string, () => void>();

  private start(path: string, editor: CustomEditor): Open {
    const doc = this.docs()?.open.get(path);
    const bytes = this.files.get(path);
    let stop = (): void => {};
    let file: FrameFile;
    if (editor.bytes && bytes) file = this.bytesFile(bytes);
    else if (doc) {
      const made = textFile(doc, () => frame.docChanged());
      file = made.file;
      stop = made.stop;
    } else throw new Error("file belum terbuka");
    const host = document.createElement("div");
    host.className = "ide-editor ide-plugin";
    const frame: PluginFrame = new PluginFrame({ backend: this.store.backend, plugin: editor.plugin, pluginName: editor.pluginName, origin: editor.origin, entry: editor.entry, id: editor.id, title: editor.title, file });
    if (bytes) this.told.set(path, () => frame.docChanged());
    host.append(frame.root);
    this.hosts.append(host);
    return { editor, frame, host, stop };
  }

  private bytesFile(doc: BytesDoc): FrameFile {
    let version = 1;
    let known = doc.bytes;
    const at = (): number => {
      // Taken anew from disk meanwhile.
      if (known !== doc.bytes) {
        known = doc.bytes;
        version++;
      }
      return version;
    };
    return {
      get: (): FrameDoc => ({ version: at(), readOnly: false, content: { kind: "bytes", bytes: doc.bytes }, fileType: typeOf(doc.path) }),
      edit: (baseVersion: number, content: DocContent): number => {
        if (baseVersion !== at()) throw refuse("conflict", "file sudah berubah");
        if (content?.kind !== "bytes" || !(content.bytes instanceof ArrayBuffer)) throw refuse("invalid_params", "isi harus bytes");
        doc.bytes = known = content.bytes;
        doc.dirty = true;
        version++;
        this.changed();
        return version;
      },
    };
  }

  private async poll(): Promise<void> {
    for (const doc of this.files.values()) {
      if (doc.conflict) continue;
      const now = await this.store.backend.fileStat(this.root(), doc.path).catch(() => doc.base);
      if (!now || now === doc.base) continue;
      if (doc.dirty) {
        doc.conflict = true;
        this.changed();
      } else await this.reload(doc).catch(() => undefined);
    }
  }
}

const typeOf = (path: string): string => /(\.[^./]+)$/.exec(path)?.[1] ?? "";

/** The text of a Doc, for an editor: its own edits go into Monaco's model, others come out of it. */
function textFile(doc: Doc, outside: () => void): { file: FrameFile; stop(): void } {
  const { model } = doc;
  let version = 1;
  let own = false;
  const heard = model.onDidChangeContent(() => {
    version++;
    if (!own) outside();
  });
  return {
    stop: () => heard.dispose(),
    file: {
      get: () => ({ version, readOnly: doc.readonly, content: { kind: "text", text: model.getValue() }, fileType: typeOf(doc.path) }),
      edit(baseVersion, content) {
        if (doc.readonly) throw refuse("not_permitted", "file hanya-baca");
        if (baseVersion !== version) throw refuse("conflict", "file sudah berubah");
        if (content?.kind !== "text" || typeof content.text !== "string") throw refuse("invalid_params", "isi harus teks");
        if (content.text.length > 16 * 1024 * 1024) throw refuse("too_large", "file terlalu besar");
        if (content.text === model.getValue()) return version;
        own = true;
        model.pushEditOperations([], [{ range: model.getFullModelRange(), text: content.text }], () => null);
        own = false;
        return version;
      },
    },
  };
}
