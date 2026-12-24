// The big picture of a feature test: live while it runs, then its pictures
// and its video with a mark for every step. One player per run, kept between
// draws, so a video that plays goes on.
import type { FeatureTest } from "@shared/api/feature-test-types";
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import type { FeatureTestsHook } from "../../../hooks/use-feature-tests";
import { clock, onVideo, stepRows } from "../../../model/feature-test";

export class Player {
  readonly root = el("div", "ft-stage");
  private readonly img = el("img");
  private readonly text = el("pre", "ft-text");
  private readonly none = el("p", "ft-none");
  private readonly bar = el("div", "ft-bar");
  private readonly play = el("button", "ft-play");
  private readonly track = el("div", "ft-track");
  private readonly fill = el("u");
  private readonly time = el("span", "no-i18n");
  private video: HTMLVideoElement | null = null;
  private loading = false;
  private shown = "";
  private marked = "";
  private run!: FeatureTest;

  constructor(private readonly hook: FeatureTestsHook) {
    this.play.type = "button";
    this.play.addEventListener("click", () => void this.toggle());
    this.track.addEventListener("click", (e) => {
      const box = this.track.getBoundingClientRect();
      const part = (e.clientX - box.left) / box.width;
      void this.open().then(() => this.seek(part * this.length()));
    });
  }

  draw(run: FeatureTest, picture: string): void {
    this.run = run;
    const live = run.state === "berjalan";
    const chosen = run.pictures.find((p) => p.file === picture) ?? run.pictures[run.pictures.length - 1];
    const key = chosen ? `${chosen.file}/${chosen.stamp}` : "";
    if (key && key !== this.shown) {
      this.shown = key;
      this.img.alt = caption(chosen.file);
      // A picture still being written fails to load: the last one stays, the next draw asks again.
      this.hook.url(run.id, chosen.file, chosen.stamp).then((url) => { if (this.shown === key) this.img.src = url; }, () => { this.shown = ""; });
    }
    const lines = run.output.join("\n");
    if (this.text.textContent !== lines) {
      this.text.textContent = lines;
      // A runner's verdict stands at the end.
      requestAnimationFrame(() => { this.text.scrollTop = this.text.scrollHeight; });
    }
    this.none.textContent = live || run.state === "menunggu" ? "Menunggu layar pertama…" : "Uji ini tidak menyimpan gambar.";
    const watching = this.video !== null && !picture && !live;
    if (!watching) this.video?.pause();
    const parts: HTMLElement[] = [watching ? this.video! : chosen ? this.img : lines ? this.text : this.none];
    if (live) {
      const doing = stepRows(run).find((r) => r.kind === "now");
      const now = el("span", "ft-now");
      now.append(el("span", "no-i18n", doing?.name || run.line));
      if (doing?.notes?.length) now.append(" · ", el("span", "", doing.notes[0]));
      this.bar.className = "ft-bar";
      this.bar.replaceChildren(pill("LIVE", "info"), now, el("b", "no-i18n", clock(Date.now() - run.started)));
      parts.push(this.bar);
    } else if (run.video) {
      this.bar.className = "ft-bar ft-video";
      if (this.track.parentElement !== this.bar) this.bar.replaceChildren(this.play, this.track, this.time);
      this.paint();
      parts.push(this.bar);
    }
    if (parts.length !== this.root.childNodes.length || parts.some((p, i) => this.root.childNodes[i] !== p)) this.root.replaceChildren(...parts);
  }

  dispose(): void {
    this.video?.pause();
  }

  /** Seconds: the video's own once it is loaded. */
  private length(): number {
    const own = this.video?.duration;
    if (own && Number.isFinite(own)) return own;
    return this.run.video?.ended === null ? ((this.run.ended ?? this.run.started) - this.run.started) / 1000 : 0;
  }

  private paint(): void {
    const total = this.length();
    const at = this.video?.currentTime ?? 0;
    const playing = this.video !== null && !this.video.paused;
    this.play.textContent = playing ? "❚❚" : "▶";
    this.play.disabled = this.loading;
    this.play.setAttribute("aria-label", playing ? "Jeda" : "Putar");
    this.fill.style.width = total ? `${Math.min(100, (at / total) * 100)}%` : "0";
    this.time.textContent = total ? `${clock(at * 1000)} / ${clock(total * 1000)}` : "";
    // Marks only when they change: a hovered one keeps its hint.
    const key = `${total}/${this.run.steps.length}`;
    if (key === this.marked) return;
    this.marked = key;
    const marks = this.run.steps.flatMap((step) => {
      const t = this.run.video && total ? onVideo(step.at, this.run.video, total) : null;
      if (t === null) return [];
      const mark = el("i", step.ok ? "" : "bad");
      mark.style.left = `${Math.min(100, (t / total) * 100)}%`;
      mark.title = step.name;
      return [mark];
    });
    this.track.replaceChildren(this.fill, ...marks);
  }

  private async open(): Promise<HTMLVideoElement | null> {
    if (this.video || this.loading || !this.run.video) return this.video;
    this.loading = true;
    this.paint();
    try {
      const src = await this.hook.url(this.run.id, this.run.video.file);
      const video = el("video");
      video.playsInline = true;
      const ready = new Promise<void>((done, failed) => {
        video.addEventListener("loadeddata", () => done(), { once: true });
        video.addEventListener("error", () => failed(new Error("Video ini tidak bisa diputar di sini. Buka dari folder bukti.")), { once: true });
      });
      video.src = src;
      await ready;
      for (const name of ["timeupdate", "seeked", "play", "pause", "ended"]) video.addEventListener(name, () => this.paint());
      video.addEventListener("click", () => void this.toggle());
      this.video = video;
    } catch (e) {
      this.hook.failed(e);
    } finally {
      this.loading = false;
      this.paint();
    }
    return this.video;
  }

  /** The video in the picture's place. */
  private watch(): void {
    this.hook.look("");
    this.draw(this.run, "");
  }

  private async toggle(): Promise<void> {
    const video = await this.open();
    if (!video) return;
    const hidden = !video.isConnected;
    this.watch();
    if (hidden || video.paused) await video.play().catch(this.hook.failed);
    else video.pause();
  }

  private async seek(seconds: number): Promise<void> {
    const video = await this.open();
    if (!video) return;
    this.watch();
    video.currentTime = Math.max(0, Math.min(seconds, video.duration || seconds));
  }

  /** To the moment of a step, when the video has it. */
  async seekStep(at: number): Promise<void> {
    if (!(await this.open()) || !this.run.video) return;
    const t = onVideo(at, this.run.video, this.length());
    if (t !== null) await this.seek(t);
  }
}

/** "03-banyak-pilihan.png" → "Banyak pilihan". */
export function caption(file: string): string {
  const name = file.replace(/\.[^.]+$/, "").replace(/^\d+[-_. ]*/, "").replace(/[-_]+/g, " ").trim() || file;
  return name[0].toUpperCase() + name.slice(1);
}
