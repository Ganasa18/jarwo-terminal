// The video in the chat: the picture, and under it one bar per scene. A bar
// jumps to its scene; the scene now playing is the bright one.
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import { icon } from "@shared/ui/atoms/icon/icon";
import type { Production, VideoVersion } from "../../api";
import { clock, sceneAt, scenesOf, startOf } from "../../model/video";

const ICON = {
  play: "M7 4.5v15l12-7.5z",
  pause: "M8 5v14|M16 5v14",
  sound: "M4 9h4l5-4v14l-5-4H4z|M16.5 9a4 4 0 0 1 0 6|M19 6.5a8 8 0 0 1 0 11",
  mute: "M4 9h4l5-4v14l-5-4H4z|M17 9.5l5 5|M22 9.5l-5 5",
  full: "M4 9V4h5|M15 4h5v5|M20 15v5h-5|M9 20H4v-5",
};

export class Player {
  readonly root = el("div", "vid-player");
  private readonly video = el("video");
  private readonly wait = el("p", "vid-wait", "Memuat video…");
  private readonly play = this.button(() => void this.toggle());
  private readonly time = el("span", "vid-time no-i18n");
  private readonly bars = el("div", "vid-bars");
  private readonly sound = this.button(() => { this.video.muted = !this.video.muted; });
  private readonly full = this.button(() => void this.fullscreen());
  private production!: Production;
  private version!: VideoVersion;
  private drawn = "";
  /** Before the first play a later picture is shown: many videos start black. */
  private poster = -1;

  constructor(private readonly source: (n: number) => Promise<string>, private readonly moved: () => void) {
    const stage = el("div", "vid-stage");
    stage.append(this.video, this.wait);
    const bar = el("div", "vid-bar");
    bar.append(this.play, this.time, this.bars, this.sound, this.full);
    this.root.append(stage, bar);
    this.video.playsInline = true;
    this.video.addEventListener("click", () => void this.toggle());
    for (const name of ["loadeddata", "timeupdate", "seeked", "play", "pause", "ended", "volumechange"]) this.video.addEventListener(name, () => this.paint());
    this.video.addEventListener("loadeddata", () => {
      this.wait.hidden = true;
      const first = scenesOf(this.production, this.version)[0]?.frames ?? this.version.frames;
      this.poster = Math.floor(first / 2) / this.production.fps;
      this.video.currentTime = this.poster;
    });
    this.video.addEventListener("error", () => { if (this.video.src) this.say("Video ini tidak bisa diputar di sini. Simpan dulu, lalu buka dari Downloads."); });
    this.full.append(icon(ICON.full));
    this.name(this.full, "Layar penuh");
  }

  private button(click: () => void): HTMLButtonElement {
    const b = el("button", "vid-b");
    b.type = "button";
    b.addEventListener("click", click);
    return b;
  }

  private name(b: HTMLButtonElement, label: string): void {
    if (b.title === t(label)) return;
    b.title = t(label);
    b.setAttribute("aria-label", b.title);
  }

  private say(text: string): void {
    this.wait.textContent = text;
    this.wait.hidden = false;
  }

  draw(p: Production, v: VideoVersion): void {
    this.production = p;
    const key = `${p.id}/${v.n}`;
    if (key !== this.drawn) {
      this.drawn = key;
      this.version = v;
      this.root.style.setProperty("--ratio", String(v.width / v.height));
      this.say("Memuat video…");
      this.source(v.n).then((url) => { if (this.drawn === key) this.video.src = url; }, (e) => { if (this.drawn === key) this.say(String(e)); });
      this.sound.hidden = !v.sound;
    }
    const scenes = scenesOf(p, v);
    this.bars.replaceChildren(...(scenes.length ? scenes : [null]).map((s, i) => {
      const b = this.button(() => this.seek(s ? startOf(s, p.fps) : 0));
      b.className = "vid-scene";
      b.style.flexGrow = String(s?.frames ?? 1);
      b.append(el("u"));
      if (s) b.title = `${i + 1}. ${s.name}`;
      b.setAttribute("aria-label", b.title || t("Dari awal"));
      return b;
    }));
    this.paint();
  }

  private paint(): void {
    const { fps } = this.production;
    const total = this.version.frames / fps;
    const at = Math.min(this.now, total);
    const playing = !this.video.paused && !this.video.ended;
    this.play.replaceChildren(icon(playing ? ICON.pause : ICON.play));
    this.name(this.play, playing ? "Jeda" : "Putar");
    this.sound.replaceChildren(icon(this.video.muted ? ICON.mute : ICON.sound));
    this.name(this.sound, this.video.muted ? "Nyalakan suara" : "Matikan suara");
    this.time.textContent = `${clock(at)} / ${clock(total)}`;
    const scenes = scenesOf(this.production, this.version);
    const now = this.scene;
    [...this.bars.children].forEach((b, i) => {
      const [from, long] = scenes[i] ? [scenes[i].from / fps, scenes[i].frames / fps] : [0, total];
      b.classList.toggle("on", scenes.length > 0 && i === now);
      (b.firstElementChild as HTMLElement).style.width = `${Math.max(0, Math.min(1, (at - from) / long)) * 100}%`;
    });
    this.moved();
  }

  /** The scene the picture is in (from 0); -1 when the plan changed after this render. */
  get scene(): number {
    return scenesOf(this.production, this.version).length ? sceneAt(this.production, this.now) : -1;
  }

  /** The browser rounds the time it was given. */
  private get onPoster(): boolean {
    return Math.abs(this.video.currentTime - this.poster) < 0.001;
  }

  private get now(): number {
    return this.onPoster ? 0 : this.video.currentTime;
  }

  /** The picture now, small; "" when there is none yet. */
  picture(): string {
    const { videoWidth: w, videoHeight: h } = this.video;
    if (!w) return "";
    const c = el("canvas");
    [c.width, c.height] = [Math.round((w / h) * 64), 64];
    c.getContext("2d")?.drawImage(this.video, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.8);
  }

  private seek(seconds: number): void {
    this.poster = -1;
    this.video.currentTime = seconds;
  }

  private async toggle(): Promise<void> {
    if (this.onPoster) this.seek(0);
    if (this.video.paused || this.video.ended) await this.video.play().catch(() => undefined);
    else this.video.pause();
  }

  private async fullscreen(): Promise<void> {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await this.root.requestFullscreen().catch(() => undefined);
  }

  dispose(): void {
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
  }
}
