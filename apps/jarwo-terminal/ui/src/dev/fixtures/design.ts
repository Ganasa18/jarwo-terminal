// Sample data for the Canvas, Diagram and Import Graph views when the page
// runs outside Buddy (browser previews, the Chromium UI checks).
import type { DrawDoc } from "@domains/design";
import type { Diagram, ImportGraph } from "@shared/api/types";

export const SAMPLE_DIAGRAM: Diagram = {
  nodes: [
    { id: "a", x: 300, y: 40, w: 150, h: 44, shape: "stadium", text: "Mulai backup" },
    { id: "b", x: 300, y: 130, w: 150, h: 70, shape: "diamond", text: "Ada file?" },
    { id: "c", x: 540, y: 143, w: 150, h: 44, shape: "rect", text: "Hitung md5" },
    { id: "d", x: 300, y: 250, w: 150, h: 44, shape: "rect", text: "Lewati" },
    { id: "e", x: 540, y: 250, w: 150, h: 44, shape: "rect", text: "Tulis manifest" },
  ],
  edges: [
    { from: "a", to: "b" },
    { from: "b", to: "c", label: "ya" },
    { from: "b", to: "d", label: "tidak" },
    { from: "c", to: "e" },
  ],
};

export const SAMPLE_GRAPH: ImportGraph = {
  truncated: false,
  nodes: [
    ["src/main.rs", 120], ["src/cli.rs", 80], ["src/backup.rs", 212], ["src/manifest.rs", 96], ["src/fs_util.rs", 60], ["src/config.rs", 44], ["src/restore.rs", 150],
  ].map(([id, lines]) => ({ id: id as string, lang: "rust" as const, lines: lines as number })),
  edges: [
    ["src/main.rs", "src/cli.rs"], ["src/main.rs", "src/backup.rs"], ["src/main.rs", "src/restore.rs"], ["src/main.rs", "src/config.rs"],
    ["src/backup.rs", "src/manifest.rs"], ["src/backup.rs", "src/fs_util.rs"], ["src/restore.rs", "src/manifest.rs"], ["src/restore.rs", "src/fs_util.rs"], ["src/cli.rs", "src/config.rs"],
  ],
};

/** A small app design for the Gambar mode preview. */
export const SAMPLE_DRAW: DrawDoc = {
  version: 1,
  screens: [
    {
      id: "s1", type: "frame", name: "Login", x: 0, y: 0, w: 390, h: 844, fill: "#f6f7fb", clip: true,
      layout: { dir: "column", gap: 16, pad: [96, 28, 28, 28], align: "stretch", justify: "start" },
      children: [
        { id: "t1", type: "text", name: "Judul", x: 0, y: 0, w: 200, h: 34, text: "Masuk", fontSize: 30, fontWeight: 700, color: "#1d1f27", sizeW: "hug", sizeH: "hug" },
        { id: "t2", type: "text", name: "Sub", x: 0, y: 0, w: 200, h: 20, text: "Lanjutkan ke Jarwo", fontSize: 15, color: "#5b5f6b", sizeW: "hug", sizeH: "hug" },
        { id: "i1", type: "frame", name: "Email", x: 0, y: 0, w: 334, h: 48, fill: "#ffffff", stroke: "#dcdfe8", strokeW: 1, radius: 10, sizeW: "fill",
          layout: { dir: "row", gap: 8, pad: [0, 14, 0, 14], align: "center", justify: "start" },
          children: [{ id: "i1t", type: "text", name: "Placeholder", x: 0, y: 0, w: 100, h: 20, text: "email@contoh.id", fontSize: 15, color: "#8a8e99", sizeW: "hug", sizeH: "hug" }] },
        { id: "i2", type: "frame", name: "Sandi", x: 0, y: 0, w: 334, h: 48, fill: "#ffffff", stroke: "#dcdfe8", strokeW: 1, radius: 10, sizeW: "fill",
          layout: { dir: "row", gap: 8, pad: [0, 14, 0, 14], align: "center", justify: "start" },
          children: [{ id: "i2t", type: "text", name: "Placeholder", x: 0, y: 0, w: 100, h: 20, text: "••••••••", fontSize: 15, color: "#8a8e99", sizeW: "hug", sizeH: "hug" }] },
        { id: "b1", type: "frame", name: "Tombol masuk", x: 0, y: 0, w: 334, h: 50, fill: "#3d4bd6", radius: 12, sizeW: "fill", shadow: true,
          layout: { dir: "row", gap: 8, pad: [0, 18, 0, 18], align: "center", justify: "center" },
          children: [{ id: "b1t", type: "text", name: "Label", x: 0, y: 0, w: 60, h: 20, text: "Masuk", fontSize: 16, fontWeight: 600, color: "#ffffff", sizeW: "hug", sizeH: "hug" }] },
        { id: "t3", type: "text", name: "Lupa", x: 0, y: 0, w: 334, h: 20, text: "Lupa sandi?", fontSize: 14, color: "#3d4bd6", textAlign: "center", sizeW: "fill", sizeH: "hug" },
      ],
    },
    {
      id: "s2", type: "frame", name: "Dashboard", x: 480, y: 0, w: 1280, h: 800, fill: "#f6f7fb", clip: true,
      children: [
        { id: "n1", type: "rect", name: "Bilah atas", x: 0, y: 0, w: 1280, h: 64, fill: "#ffffff" },
        { id: "n2", type: "text", name: "Logo", x: 32, y: 20, w: 120, h: 24, text: "Jarwo", fontSize: 20, fontWeight: 700, color: "#1d1f27", sizeW: "hug", sizeH: "hug" },
        { id: "c1", type: "rect", name: "Kartu 1", x: 32, y: 96, w: 384, h: 160, fill: "#ffffff", radius: 14, shadow: true },
        { id: "c2", type: "rect", name: "Kartu 2", x: 448, y: 96, w: 384, h: 160, fill: "#ffffff", radius: 14, shadow: true },
        { id: "c3", type: "rect", name: "Kartu 3", x: 864, y: 96, w: 384, h: 160, fill: "#ffffff", radius: 14, shadow: true },
        { id: "c4", type: "ellipse", name: "Avatar", x: 1208, y: 12, w: 40, h: 40, fill: "#3d4bd6" },
      ],
    },
  ],
};
