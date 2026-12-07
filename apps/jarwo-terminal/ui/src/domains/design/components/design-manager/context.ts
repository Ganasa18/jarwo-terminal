// What the parts of one opened design list share.
import type { DesignInfo } from "../../api";
import type { DesignList } from "../../hooks/use-design-list";
import { timeAgo } from "@shared/helpers/time";

export interface ManagerHooks {
  workspace: string;
  current: string;
  workspacePicker: HTMLElement;
  open(name: string): void;
  create(name: string): void;
  /** The list changed on disk: forget, rename or add a name. */
  changed(change: { removed?: string; renamed?: [string, string]; added?: string }): void;
  toast(text: string): void;
}

export interface ListCtx {
  list: DesignList;
  h: ManagerHooks;
  /** The workspace's name, for the dialogs' words. */
  workspaceName: string;
  /** Closes the whole list. */
  close(): void;
  /** The list element (menus are placed in it). */
  pop: HTMLElement;
  openMenu(design: DesignInfo, row: HTMLElement, x: number, y: number): void;
  closeMenu(): void;
}

/** "3 layar · diubah 5 menit lalu". */
export const meta = (d: DesignInfo) => [`${d.screens} layar`, d.modified_ms ? `diubah ${timeAgo(d.modified_ms)}` : ""].filter(Boolean).join(" · ");
