// Files handed to an agent, from wherever they come: the file dialog (local
// paths), Kode's file tree dragged in ("@path"), or files dropped from
// Explorer (kept in the temp folder first: the window gets no path for them).
// What comes back is text for the CLI's input. No DOM.
import type { Backend } from "@app/backend";
import { fileDragOf } from "@shared/helpers/file-drag";
import { errorMessage } from "@shared/helpers/error";
import { mentionOf, pathForAgent, toBase64 } from "../model/attach";

/** Larger drops are refused before they are read (the backend keeps 50 MB at most). */
const MAX_DROP = 50 * 1024 * 1024;

export interface Attached {
  /** Local paths (picked or dropped from Explorer). */
  paths: string[];
  /** Workspace files dragged from Kode, as "@path". */
  mentions: string[];
}

export function useAttach(backend: Pick<Backend, "pickFiles" | "attachKeep">, notify: (text: string) => void) {
  const refusedNote = (names: string[]) => names.length && notify(`Tidak dilampirkan (rahasia): ${names.join(", ")}`);
  return {
    /** The file dialog, starting in `dir`. */
    async pick(dir: string): Promise<string[]> {
      try {
        const picked = await backend.pickFiles(dir);
        refusedNote(picked.refused);
        return picked.paths;
      } catch (e) {
        notify(errorMessage(e));
        return [];
      }
    },
    /** What a drop carries, as paths and mentions. */
    async fromDrop(data: DataTransfer | null): Promise<Attached> {
      const out: Attached = { paths: [], mentions: [] };
      const inside = fileDragOf(data);
      if (inside) {
        out.mentions.push(mentionOf(inside.path));
        return out;
      }
      for (const file of [...(data?.files ?? [])]) {
        if (file.size > MAX_DROP) {
          notify(`${file.name} terlalu besar untuk diseret (maks 50 MB). Pakai Lampirkan file.`);
          continue;
        }
        try {
          const kept = await backend.attachKeep(file.name, toBase64(new Uint8Array(await file.arrayBuffer())));
          refusedNote(kept.refused);
          out.paths.push(...kept.paths);
        } catch (e) {
          notify(`${file.name}: ${errorMessage(e)}`);
        }
      }
      return out;
    },
    /** Text for the CLI's input: mentions, then paths, and a space to go on typing. */
    asText(a: Attached): string {
      const parts = [...a.mentions, ...a.paths.map(pathForAgent)];
      return parts.length ? `${parts.join(" ")} ` : "";
    },
  };
}

export type AttachHook = ReturnType<typeof useAttach>;
