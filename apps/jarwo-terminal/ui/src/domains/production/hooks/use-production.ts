// One video in a chat: read again while something happens to it, quietly
// otherwise, and its file as a URL the player takes.
import { createState } from "@shared/state";
import { errorMessage } from "@shared/helpers/error";
import type { Production, ProductionApi } from "../api";

export interface ProductionView {
  production: Production | null;
  error: string;
  busy: boolean;
}

const LIVE = 1500;
/** An agent may plan anew or render at any time. */
const IDLE = 6000;
/** Out of sight nothing is asked; how soon it is noticed that it is back. */
const HIDDEN = 700;

export type ProductionHook = ReturnType<typeof useProduction>;

export function useProduction(backend: ProductionApi, session: string, id: string, shown: () => boolean) {
  const state = createState<ProductionView>({ production: null, error: "", busy: false });
  let timer = 0;
  let on = false;
  let file: { n: number; url: Promise<string> } | null = null;

  const take = (production: Production): void => {
    const now = state.value;
    if (now.error || JSON.stringify(production) !== JSON.stringify(now.production)) state.set({ production, error: "" });
  };

  async function load(): Promise<void> {
    window.clearTimeout(timer);
    if (!on) return;
    // Asked once before it is on the page, so it comes with its content.
    if (!shown() && (state.value.production || state.value.error)) {
      timer = window.setTimeout(() => void load(), HIDDEN);
      return;
    }
    try {
      take(await backend.production(session, id));
    } catch (e) {
      if (!state.value.production) state.set({ error: errorMessage(e) });
    }
    const live = ["waiting", "building", "rendering"].includes(state.value.production?.state ?? "");
    window.clearTimeout(timer);
    if (on) timer = window.setTimeout(() => void load(), live ? LIVE : IDLE);
  }

  async function read(n: number): Promise<string> {
    const parts: BlobPart[] = [];
    for (let at = 0, size = 1; at < size; ) {
      const part = await backend.productionFile(session, id, n, at);
      const bytes = Uint8Array.from(atob(part.data), (c) => c.charCodeAt(0));
      if (!bytes.length) break;
      size = part.size;
      parts.push(bytes);
      at += bytes.length;
    }
    return URL.createObjectURL(new Blob(parts, { type: "video/mp4" }));
  }

  const drop = (): void => {
    void file?.url.then((url) => URL.revokeObjectURL(url), () => undefined);
    file = null;
  };

  /** Runs one of the owner's actions; what went wrong is thrown on, for the caller to say. */
  async function act<T>(run: () => Promise<T>): Promise<T> {
    state.set({ busy: true });
    try {
      return await run();
    } finally {
      state.set({ busy: false });
      void load();
    }
  }

  return {
    state,
    start(): void {
      if (on) return;
      on = true;
      void load();
    },
    /** The version's video; the one before it is let go. */
    url(n: number): Promise<string> {
      if (file?.n !== n) {
        drop();
        const url = read(n);
        const mine = { n, url };
        file = mine;
        url.catch(() => { if (file === mine) file = null; });
      }
      return file!.url;
    },
    approve: () => act(async () => take(await backend.productionApprove(session, id))),
    cancel: () => act(() => backend.productionCancel(session, id)),
    save: (n: number) => act(() => backend.productionSave(session, id, n)),
    dispose(): void {
      on = false;
      window.clearTimeout(timer);
      drop();
    },
  };
}
