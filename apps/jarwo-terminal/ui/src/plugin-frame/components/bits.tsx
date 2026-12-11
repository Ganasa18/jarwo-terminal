// What the catalog's components share: icons, tones, handlers that cannot
// take the panel down, and state a panel may hold or leave to us.
import type { ComponentChildren, JSX } from "preact";
import { useState } from "preact/hooks";
import { pluginIcon } from "@domains/plugin/model/icon-paths";
import { Banner } from "./banner";

export type Children = { children?: ComponentChildren };
export type Tone = "neutral" | "accent" | "success" | "warning" | "danger";
export const MAX_HEIGHT: Record<string, string> = { sm: "160px", md: "320px", lg: "520px", none: "none" };

const TONES = ["neutral", "accent", "success", "warning", "danger"];
export const tone = (t: unknown): string => (TONES.includes(t as string) ? `t-${t as string}` : "");
export const cls = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(" ");
const GAPS = ["none", "xs", "sm", "md", "lg"];
export const gap = (g: unknown, or = "sm"): string => `g-${GAPS.includes(g as string) ? (g as string) : or}`;

/** Calls a panel's handler; what it throws is told in the banner. */
export function fire(handler: unknown, ...args: unknown[]): void {
  if (typeof handler !== "function") return;
  try {
    const done = handler(...args) as unknown;
    if (done instanceof Promise) done.catch((e) => Banner.show(e));
  } catch (e) {
    Banner.show(e);
  }
}

/** A value the panel holds (`held`), or one of ours from `start`. */
export function useHeld<T>(held: T | undefined, start: T): [T, (next: T) => void] {
  const [own, setOwn] = useState(start);
  return [held === undefined ? own : held, setOwn];
}

export function Icon({ name }: { name: unknown }): JSX.Element | null {
  if (!name) return null;
  const { d, viewBox } = pluginIcon(String(name));
  return (
    <svg class="o-icon" viewBox={viewBox} aria-hidden="true">
      {d.split("|").map((p) => (
        <path key={p} d={p} />
      ))}
    </svg>
  );
}

let last = 0;
export const newId = (): string => `o${++last}`;
