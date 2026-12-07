// A file of a workspace dragged inside the window (Kode's file tree) onto a
// chat or a terminal: it goes as "@path" for the agent. Files dragged in
// from Explorer are plain `Files` on the drop.

const TYPE = "application/x-jarwo-file";

export interface DraggedFile {
  /** The workspace it belongs to. */
  root: string;
  /** Relative to `root`, with "/". */
  path: string;
}

export function setFileDrag(data: DataTransfer, file: DraggedFile): void {
  data.setData(TYPE, JSON.stringify(file));
  data.setData("text/plain", `@${file.path}`);
  data.effectAllowed = "copy";
}

/** The workspace file being dragged, if this drag is one. */
export function fileDragOf(data: DataTransfer | null): DraggedFile | null {
  const raw = data?.getData(TYPE);
  if (!raw) return null;
  try {
    const f = JSON.parse(raw);
    return typeof f?.path === "string" && typeof f?.root === "string" ? f : null;
  } catch {
    return null;
  }
}

/** Whether a drag carries something a chat or a terminal takes (a workspace file, or files). */
export function dragsFiles(data: DataTransfer | null): boolean {
  const types = [...(data?.types ?? [])];
  return types.includes(TYPE) || types.includes("Files");
}
