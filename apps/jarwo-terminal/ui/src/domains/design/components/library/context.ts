// What the library dialog's parts (parts/*.ts) share.
import type { Backend } from "@app/backend";
import type { Library } from "../../hooks/use-library";
import type { RefDrag } from "./ref-drag";

export interface LibraryHooks {
  /** Put this picture on the canvas as a reference (centre of the view). */
  use(d: RefDrag): void;
}

export const GROUP_LABELS = { all: "Semua", mobile: "Mobile", desktop: "Desktop", unassigned: "Belum dikelompokkan", both: "Mobile + Desktop" };

export interface LibraryCtx {
  readonly backend: Backend;
  readonly lib: Library;
  readonly hooks?: LibraryHooks;
  /** The dim layer over the canvas that holds the dialog. */
  readonly dim: HTMLElement;
  /** Pictures already read, by id. */
  readonly pictures: Map<string, string>;
  toast(text: string): void;
  paint(): void;
  close(): void;
}
