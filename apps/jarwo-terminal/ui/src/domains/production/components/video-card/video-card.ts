// A video's card in the chat: its storyboard while it waits for the owner,
// what happens to it, and the video once there is one. One card per video,
// kept while the conversation grows, so what plays goes on playing.
import type { Backend } from "@app/backend";
import { el } from "@shared/helpers/dom";
import { errorMessage } from "@shared/helpers/error";
import { t } from "@shared/i18n";
import { pill } from "@shared/ui/atoms/pill/pill";
import { toast } from "@shared/ui/organisms/toast/toast";
import type { Production, VideoVersion } from "../../api";
import { useProduction, type ProductionHook } from "../../hooks/use-production";
import { clock, newest, type SceneRef } from "../../model/video";
import { Player } from "./player";

export interface VideoCardActions {
  /** Sends the owner's message to the agent of this chat. */
  say(text: string): Promise<void>;
  /** The next message is about this scene. */
  pick(scene: SceneRef): void;
}

export class VideoCard {
  readonly root = el("section", "vid-card");
  private readonly hook: ProductionHook;
  private readonly player: Player;
  private readonly change: HTMLButtonElement;

  constructor(backend: Backend, session: string, id: string, private readonly actions: VideoCardActions) {
    this.hook = useProduction(backend, session, id, () => this.root.isConnected && this.root.offsetParent !== null);
    this.player = new Player((n) => this.hook.url(n), () => this.nameChange());
    this.change = this.button("", "", () => this.pick());
    this.hook.state.subscribe(() => this.draw());
    this.draw();
  }

  start(): void {
    this.hook.start();
  }

  dispose(): void {
    this.hook.dispose();
    this.player.dispose();
  }

  private button(text: string, kind: string, click: () => void): HTMLButtonElement {
    const b = el("button", `vid-act${kind ? ` ${kind}` : ""}`, text);
    b.type = "button";
    b.addEventListener("click", click);
    return b;
  }

  private draw(): void {
    const { production: p, error, busy } = this.hook.state.value;
    if (!p) {
      this.root.replaceChildren(el("p", "vid-line", error || "Membaca video…"));
      return;
    }
    this.root.setAttribute("aria-label", p.title);
    const parts: HTMLElement[] = [];
    const v = newest(p);
    if (v) parts.push(this.video(p, v));
    if (p.state === "waiting") parts.push(this.storyboard(p));
    else {
      const line = this.line(p, !!v);
      if (line) parts.push(line);
    }
    if (v) parts.push(this.under(p, v));
    // The player stays where it is: taken out and put back, a video stops.
    if (parts.length !== this.root.children.length || parts.some((n, i) => this.root.children[i] !== n)) {
      const keep = v && this.root.contains(this.player.root) ? this.player.root : null;
      for (const old of [...this.root.children]) if (old !== keep) old.remove();
      const at = keep ? parts.indexOf(keep) : -1;
      parts.forEach((n, i) => { if (n !== keep) (keep && i < at ? keep.before(n) : this.root.append(n)); });
    }
    for (const b of this.root.querySelectorAll<HTMLButtonElement>("button.vid-act")) b.disabled = busy;
  }

  private video(p: Production, v: VideoVersion): HTMLElement {
    this.player.draw(p, v);
    return this.player.root;
  }

  /** Every scene in order, and the button that lets the agent go on. */
  private storyboard(p: Production): HTMLElement {
    const box = el("div", "vid-board");
    const head = el("div", "vid-h");
    head.append(el("b", "", `Storyboard, ${p.scenes.length} adegan`), el("small", "", `Rp0, dirender di PC ini · ${clock(this.seconds(p))}`));
    const grid = el("ol", "vid-scenes");
    p.scenes.forEach((s, i) => {
      const cell = el("li");
      cell.title = s.about;
      cell.append(el("b", "no-i18n", `${i + 1} ${s.name}`), el("small", "", `${Number((s.frames / p.fps).toFixed(1))} detik`));
      if (s.about) cell.append(el("p", "no-i18n", s.about));
      grid.append(cell);
    });
    const foot = el("div", "vid-f");
    foot.append(this.button("Mulai produksi", "pri", () => void this.approve()), el("small", "", "Mau ada yang diubah? Tulis saja di bawah."));
    box.append(head, grid, foot);
    return box;
  }

  private seconds(p: Production): number {
    return p.scenes.reduce((n, s) => n + s.frames, 0) / p.fps;
  }

  /** What happens to it now, when the video itself does not say it. */
  private line(p: Production, seen: boolean): HTMLElement | null {
    const box = el("div", "vid-line");
    const say = (text: string, live = false) => {
      if (live) box.append(el("span", "spin"));
      const words = el("span", "vid-what");
      words.append(el("b", "no-i18n", p.title), " · ", el("span", "", text));
      box.append(words);
      return box;
    };
    switch (p.state) {
      case "draft": return say("sedang direncanakan", true);
      // With a draft to look at, that the agent goes on is said by the chat.
      case "building": return seen ? null : say("sedang disusun", true);
      case "rendering":
        say(seen ? "versi baru sedang dirender" : "sedang dirender", true).append(this.button("Hentikan", "", () => void this.hook.cancel().catch((e) => toast(errorMessage(e)))));
        return box;
      case "failed":
        say("tidak berhasil dirender").append(this.button("Minta agen perbaiki", "sec", () => void this.fix()));
        box.classList.add("bad");
        box.append(el("p", "", p.problem));
        return box;
      case "stopped": return say("dihentikan");
      default: return null;
    }
  }

  private under(p: Production, v: VideoVersion): HTMLElement {
    const row = el("div", "vid-f");
    row.append(this.change, this.button("Simpan video", "", () => void this.save(v.n)));
    if (v.draft) row.append(pill("Draf", "off"));
    row.append(el("small", "no-i18n", `${p.size} · ${v.bytes >= 1e6 ? `${Math.round(v.bytes / 1e6)} MB` : `${Math.max(1, Math.round(v.bytes / 1e3))} KB`}`));
    this.nameChange();
    return row;
  }

  /** "Ubah adegan 3" follows the picture. */
  private nameChange(): void {
    // The player paints once before this card is put together.
    if (!this.change || !this.player) return;
    const at = this.player.scene;
    const text = `Ubah adegan ${at + 1}`;
    this.change.hidden = at < 0;
    if (this.change.dataset.is === text) return;
    this.change.dataset.is = text;
    this.change.className = "vid-act sec";
    this.change.textContent = text;
  }

  private pick(): void {
    const p = this.hook.state.value.production;
    const at = this.player.scene;
    const s = p?.scenes[at];
    if (!p || !s) return;
    this.actions.pick({ title: p.title, number: at + 1, name: s.name, from: clock(s.from / p.fps), to: clock((s.from + s.frames) / p.fps), thumb: this.player.picture() });
  }

  private async approve(): Promise<void> {
    try {
      await this.hook.approve();
    } catch (e) {
      return toast(errorMessage(e));
    }
    await this.actions.say(t("Storyboard disetujui. Lanjutkan produksinya."))
      .catch(() => toast("Sudah disetujui, tetapi agen belum diberi tahu. Tulis \"lanjut\" di chat."));
  }

  private async fix(): Promise<void> {
    await this.actions.say(t("Rendernya tidak berhasil. Cari sebabnya, perbaiki, lalu render lagi.")).catch((e) => toast(errorMessage(e)));
  }

  private async save(n: number): Promise<void> {
    try {
      toast(`Disimpan: ${await this.hook.save(n)}`);
    } catch (e) {
      toast(errorMessage(e));
    }
  }
}
