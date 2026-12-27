// A video in the words and numbers the chat shows. Time is frames; seconds
// only when written for people.
import type { Production, Scene, VideoVersion } from "../api";

/** The video a step of the conversation is about: every answer of the tool names it (production/tool.rs). */
export function videoOf(name: string, result: string): string | null {
  if (!/(^|__|[.:/-])produksi_video$/.test(name)) return null;
  return /^\[video:([A-Za-z0-9]{1,40})\]/.exec(result)?.[1] ?? null;
}

/** 71 → "1:11". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds + 1e-6));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The scene a moment is in; the last one from the end on. */
export function sceneAt(p: Pick<Production, "scenes" | "fps">, seconds: number): number {
  // A player lands a hair before the frame it was sent to.
  const frame = Math.floor(seconds * p.fps + 0.01);
  const at = p.scenes.findIndex((s) => frame < s.from + s.frames);
  return at < 0 ? p.scenes.length - 1 : at;
}

/** Where to jump for a scene: the middle of its first frame, never the frame before. */
export const startOf = (s: Scene, fps: number): number => (s.from + 0.5) / fps;

export const newest = (p: Pick<Production, "versions">): VideoVersion | undefined => p.versions[p.versions.length - 1];

/** The scenes on a version's bar: the plan of now, or none when it changed since. */
export function scenesOf(p: Pick<Production, "scenes" | "versions">, v: VideoVersion): Scene[] {
  return p.scenes.reduce((n, s) => n + s.frames, 0) === v.frames ? p.scenes : [];
}

/** A scene picked for the next message. */
export interface SceneRef {
  title: string;
  /** From 1. */
  number: number;
  name: string;
  from: string;
  to: string;
  /** A small picture of it, or "". */
  thumb: string;
}

export const sceneTime = (ref: SceneRef, lang: "id" | "en"): string => `${ref.from} ${lang === "en" ? "to" : "sampai"} ${ref.to}`;

/** The message as the agent gets it: which scene, then the owner's words. */
export function sceneRequest(ref: SceneRef, text: string, lang: "id" | "en"): string {
  return lang === "en"
    ? `[Video "${ref.title}", scene ${ref.number} "${ref.name}", ${sceneTime(ref, lang)}] ${text}`
    : `[Video "${ref.title}", adegan ${ref.number} "${ref.name}", ${sceneTime(ref, lang)}] ${text}`;
}
