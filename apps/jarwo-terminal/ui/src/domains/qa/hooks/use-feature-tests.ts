// Uji fitur: the workspace's feature tests, asked again every second while one
// runs; the chosen one, its pictures and its video. No DOM: components/qa-view
// draws it (parts/feature-tests.ts).
import type { Store } from "@app/state/store";
import type { FeatureTestFileKind } from "../api";
import type { FeatureTest } from "@shared/api/feature-test-types";
import { errorMessage } from "@shared/helpers/error";
import { createState, latest } from "@shared/state";

export interface FeatureTestsState {
  workspace: string;
  /** null: not asked yet. */
  runs: FeatureTest[] | null;
  /** The run shown; "" the newest. */
  chosen: string;
  /** Every run listed, not only the latest. */
  all: boolean;
  /** The picture looked at; "" the last one, or the video. */
  picture: string;
  /** The worker whose screen is big while several run; null: all of them. */
  screen: number | null;
  busy: boolean;
  error: string;
}

const IDLE = 4000;
const LIVE = 1000;
/** Pictures kept in memory. */
const KEEP = 60;

export function useFeatureTests(store: Store) {
  const backend = store.backend;
  const state = createState<FeatureTestsState>({ workspace: "", runs: null, chosen: "", all: false, picture: "", screen: null, busy: false, error: "" });
  const s = state.value;
  const requests = latest();
  let timer = 0;
  let on = false;
  /** run/file/stamp → a URL the page can show. */
  const urls = new Map<string, Promise<string>>();

  async function load(): Promise<void> {
    window.clearTimeout(timer);
    const path = s.workspace;
    if (!path) return;
    const ticket = requests.next();
    try {
      const runs = await backend.featureTests(path);
      if (!requests.is(ticket) || path !== s.workspace) return;
      const live = runs.some((r) => r.state === "berjalan");
      // While one runs its clock moves too.
      if (live || JSON.stringify(runs) !== JSON.stringify(s.runs)) state.set({ runs });
    } catch (e) {
      if (requests.is(ticket)) state.set({ runs: s.runs ?? [], error: errorMessage(e) });
    }
    if (on && requests.is(ticket)) timer = window.setTimeout(() => void load(), s.runs?.some((r) => r.state === "berjalan") ? LIVE : IDLE);
  }

  async function read(root: string, id: string, file: string): Promise<string> {
    const parts: BlobPart[] = [];
    let mime = "";
    for (let at = 0, size = 1; at < size; ) {
      const part = await backend.featureTestFile(root, id, file, at);
      const bytes = Uint8Array.from(atob(part.data), (c) => c.charCodeAt(0));
      ({ size, mime } = part);
      if (!bytes.length) break;
      parts.push(bytes);
      at += bytes.length;
    }
    const blob = new Blob(parts, { type: mime });
    if (!mime.startsWith("image/")) return URL.createObjectURL(blob);
    // The page's policy takes pictures as data only.
    return new Promise((done, failed) => {
      const reader = new FileReader();
      reader.onload = () => done(String(reader.result));
      reader.onerror = () => failed(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  const drop = (key: string) => {
    void urls.get(key)?.then((url) => URL.revokeObjectURL(url), () => undefined);
    urls.delete(key);
  };

  async function act(run: () => Promise<unknown>): Promise<void> {
    state.set({ busy: true, error: "" });
    try {
      await run();
    } catch (e) {
      state.set({ error: errorMessage(e) });
    } finally {
      state.set({ busy: false });
      void load();
    }
  }

  return {
    state,
    enter(path: string) {
      on = true;
      if (path !== s.workspace) {
        for (const key of [...urls.keys()]) drop(key);
        state.set({ workspace: path, runs: null, chosen: "", all: false, picture: "", screen: null, error: "" });
      }
      void load();
    },
    leave() {
      on = false;
      window.clearTimeout(timer);
    },
    choose: (chosen: string) => state.set({ chosen, picture: "", screen: null }),
    list: (all: boolean) => state.set({ all }),
    enlarge: (screen: number | null) => state.set({ screen }),
    look: (picture: string) => { if (picture !== s.picture) state.set({ picture }); },
    /** A picture or video of a run; `stamp` tells a file written again apart. */
    url(id: string, file: string, stamp = 0): Promise<string> {
      const key = `${id}/${file}/${stamp}`;
      let url = urls.get(key);
      if (!url) {
        url = read(s.workspace, id, file);
        url.catch(() => urls.delete(key));
        urls.set(key, url);
        // A video in use is not dropped under its player.
        for (const old of [...urls.keys()].slice(0, -KEEP)) if (/\.(png|jpe?g|webp)\//i.test(old)) drop(old);
      }
      return url;
    },
    failed: (e: unknown) => state.set({ error: errorMessage(e) }),
    stop: (id: string) => act(() => backend.featureTestStop(s.workspace, id)),
    again: (run: FeatureTest) => act(async () => {
      await backend.featureTestAgain(s.workspace, run.id, run.command);
      // The new run is the newest.
      state.set({ chosen: "", picture: "", screen: null });
    }),
    pause: (id: string, held: boolean) => act(() => backend.featureTestPause(s.workspace, id, held)),
    open: (id: string, what: FeatureTestFileKind = "") => act(() => backend.featureTestOpen(s.workspace, id, what)),
  };
}

export type FeatureTestsHook = ReturnType<typeof useFeatureTests>;
