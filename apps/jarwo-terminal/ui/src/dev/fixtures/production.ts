// The browser preview's video (dev/sample-backend.ts): a storyboard to
// approve in the "Iklan tumbler" chat, a render that takes a few seconds, then
// the video. Its file is served by the dev server only (tests/fixtures), so
// none of it is in the built window. localStorage "jarwo.sample.video" starts
// it at another state: rendering, ready, failed.
import type { ChatItem } from "@shared/api/types";
import type { AbilityTable, EngineStatus, Production, ProductionState } from "@domains/production";

export const SAMPLE_VIDEO_SESSION = "s7";
const ID = "video1";
const FILE = "/tests/fixtures/video.mp4";
const said = (aksi: string, result: string): ChatItem => ({ k: "tool", name: "mcp__jarwo-terminal__produksi_video", text: JSON.stringify({ aksi }), result: `[video:${ID}]\n${result}` });

export const SAMPLE_VIDEO_CHAT: ChatItem[] = [
  { k: "user", text: "Buat iklan 10 detik untuk tumbler ini. Kesannya mahal, jangan ramai.", at: Date.now() - 5 * 60_000 },
  said("mulai", `id: ${ID}`),
  said("rencana", "Iklan tumbler · menunggu persetujuan"),
  { k: "agent", text: "Storyboard-nya tiga adegan: tumbler muncul dari gelap, satu janji tentang panasnya, lalu logo.", at: Date.now() - 4 * 60_000 },
];

const SCENES = [
  { name: "Pembuka", about: "Tumbler muncul pelan dari gelap. Tulisan: Bawa hangatnya.", from: 0, frames: 90 },
  { name: "Panas", about: "Tumbler di kanan, uap tipis. Tulisan: 12 jam tetap panas.", from: 90, frames: 120 },
  { name: "Penutup", about: "Logo di tengah, musik selesai.", from: 210, frames: 90 },
];

export class SampleProductions {
  private one: Production = {
    id: ID, title: "Iklan tumbler", state: "waiting", size: "16:9", fps: 30, scenes: SCENES, versions: [], problem: "", updated: 1,
  };
  private engine: EngineStatus = { version: "0.10.70", installed: true, installing: false, problem: "" };
  private table: AbilityTable = {
    agents: [{ id: "claude", name: "Claude Code" }, { id: "codex", name: "Codex" }, { id: "opencode", name: "OpenCode" }, { id: "pi", name: "Pi" }],
    rows: [
      { id: "video", name: "Membuat video", skill: "hyperframes", ready: true, on: ["claude", "codex", "opencode"] },
      { id: "render", name: "Render dan periksa", skill: "hyperframes-cli", ready: true, on: ["claude", "codex", "opencode"] },
      { id: "komponen", name: "Komponen siap pakai", skill: "hyperframes-registry", ready: false, on: [] },
      { id: "media", name: "Gambar, suara, dan musik", skill: "media-use", ready: true, on: ["claude", "codex"] },
      { id: "contoh", name: "Pelajari video contoh", skill: "reverse-any-video", ready: false, on: [] },
      { id: "gaya", name: "Gaya siap pakai", skill: "style-sampling", ready: true, on: ["claude"] },
    ],
  };

  constructor() {
    const start = localStorage.getItem("jarwo.sample.video") as ProductionState | null;
    if (start === "ready") this.finish();
    else if (start === "failed") Object.assign(this.one, { state: start, problem: "Hasilnya 270 frame, rencananya 300 (10 detik). Samakan data-duration dengan rencana." });
    else if (start) this.one.state = start;
    if (localStorage.getItem("jarwo.sample.hyperframes") === "none") this.engine = { ...this.engine, installed: false, problem: "HyperFrames belum dipasang." };
  }

  private finish(): void {
    const n = this.one.versions.length + 1;
    this.one = { ...this.one, state: "ready", versions: [...this.one.versions, { n, draft: false, width: 1920, height: 1080, frames: 300, sound: true, bytes: 2_400_000, at: Date.now() }] };
  }

  production = async (): Promise<Production> => structuredClone(this.one);
  productionApprove = async (): Promise<Production> => {
    this.one.state = "building";
    window.setTimeout(() => { this.one.state = "rendering"; }, 2500);
    window.setTimeout(() => { if (this.one.state === "rendering") this.finish(); }, 7000);
    return this.production();
  };
  productionCancel = async (): Promise<void> => { this.one.state = "stopped"; };
  productionFile = async (_session: string, _id: string, _n: number, offset: number): Promise<{ size: number; data: string }> => {
    const got = await fetch(FILE);
    if (!got.ok) throw new Error("Berkas video ini sudah tidak ada.");
    const all = new Uint8Array(await got.arrayBuffer());
    let text = "";
    for (const b of all.subarray(offset, offset + 60_000)) text += String.fromCharCode(b);
    return { size: all.length, data: btoa(text) };
  };
  productionSave = async (): Promise<string> => "C:\\Users\\owner\\Downloads\\iklan-tumbler.mp4";
  hyperframes = async (): Promise<EngineStatus> => this.engine;
  hyperframesInstall = async (): Promise<void> => {
    this.engine = { ...this.engine, installing: true, problem: "HyperFrames sedang dipasang." };
    window.setTimeout(() => { this.engine = { ...this.engine, installing: false, installed: true, problem: "" }; }, 5000);
  };
  hyperframesRemove = async (): Promise<void> => { this.engine = { ...this.engine, installed: false, problem: "HyperFrames belum dipasang." }; };
  hyperframesLatest = async (): Promise<string> => "0.10.70";
  hyperframesAbilities = async (): Promise<AbilityTable> => structuredClone(this.table);
  hyperframesAbilitySet = async (agent: string, ability: string, on: boolean): Promise<AbilityTable> => {
    const row = this.table.rows.find((r) => r.id === ability)!;
    row.on = on ? [...row.on, agent] : row.on.filter((a) => a !== agent);
    return this.hyperframesAbilities();
  };
}
