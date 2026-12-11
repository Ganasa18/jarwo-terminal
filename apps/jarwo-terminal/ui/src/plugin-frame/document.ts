// `orca.document`: the file a custom editor has open.
import type { DocContent, FrameDoc } from "@domains/plugin/model/frame-protocol";
import { HostError, textOf, type Bridge, type Disposable } from "./bridge";

export interface SessionOptions<T> {
  decode?: (content: DocContent) => T;
  encode?: (value: T) => DocContent;
  merge?: (base: T, outside: T, mine: T) => T;
  debounceMs?: number;
}

export interface Session<T> {
  readonly value: T;
  readonly readOnly: boolean;
  onReplace(handler: (value: T) => void): Disposable;
  change(value: T): void;
  flush(): Promise<void>;
}

export function documentApi(bridge: Bridge) {
  const get = async (): Promise<FrameDoc> => (bridge.doc = (await bridge.call("document.get")) as FrameDoc);

  const onDidChange = (handler: (doc: FrameDoc) => void): Disposable => {
    const heard = bridge.hear("doc", handler);
    let gone = false;
    void get().then((doc) => !gone && handler(doc), (e) => bridge.fail(textOf(e)));
    return {
      dispose: () => {
        gone = true;
        heard.dispose();
      },
    };
  };

  const applyEdit = async (edit: { baseVersion: number; content: DocContent }): Promise<{ version: number }> => {
    const done = (await bridge.call("document.applyEdit", edit)) as { version: number };
    if (bridge.doc) bridge.doc = { ...bridge.doc, version: done.version, content: edit.content };
    return done;
  };

  async function session<T = string>(options: SessionOptions<T> = {}): Promise<Session<T>> {
    const decode = options.decode ?? ((c: DocContent) => (c.kind === "text" ? c.text : c.bytes) as unknown as T);
    const encode = options.encode ?? ((v: T) => ({ kind: "text", text: String(v) }) as DocContent);
    const { merge, debounceMs = 250 } = options;
    let doc = await get();
    let base = decode(doc.content);
    let value = base;
    let dirty = false;
    let running: Promise<void> | null = null;
    let timer = 0;
    const replaced = new Set<(value: T) => void>();

    const replace = (next: T): void => {
      value = next;
      for (const handler of replaced) handler(next);
    };
    const later = (): void => {
      clearTimeout(timer);
      timer = window.setTimeout(() => void flush().catch(() => {}), debounceMs);
    };
    /** The file as it is now under what was not sent yet. */
    const take = (next: FrameDoc): void => {
      doc = next;
      const outside = decode(next.content);
      if (dirty && merge) {
        replace(merge(base, outside, value));
        base = outside;
        return;
      }
      base = outside;
      dirty = false;
      replace(outside);
    };
    const sendOnce = async (): Promise<void> => {
      const sent = value;
      dirty = false;
      try {
        doc = { ...doc, version: (await applyEdit({ baseVersion: doc.version, content: encode(sent) })).version };
        base = sent;
      } catch (e) {
        dirty = true;
        throw e;
      }
    };
    const push = async (): Promise<void> => {
      let merged = false;
      while (dirty) {
        try {
          await sendOnce();
        } catch (e) {
          if (!(e instanceof HostError) || e.code !== "conflict") throw e;
          take(await get());
          if (!merge || merged) throw e;
          merged = true;
        }
      }
    };
    const flush = async (): Promise<void> => {
      clearTimeout(timer);
      running ??= push().finally(() => (running = null));
      await running;
      if (dirty) await flush();
    };

    bridge.hear("doc", (next: FrameDoc) => {
      if (next.version > doc.version || next.readOnly !== doc.readOnly) take(next);
      if (dirty) later();
    });
    bridge.flushers.add(flush);
    return {
      get value() {
        return value;
      },
      get readOnly() {
        return doc.readOnly;
      },
      onReplace: (handler) => {
        replaced.add(handler);
        return { dispose: () => void replaced.delete(handler) };
      },
      change: (next) => {
        if (doc.readOnly) return;
        value = next;
        dirty = true;
        later();
      },
      flush,
    };
  }

  return { get, onDidChange, applyEdit, session };
}
