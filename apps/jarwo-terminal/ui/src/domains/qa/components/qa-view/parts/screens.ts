// Several workers of an automatic test at once: their screens side by side. A
// press on one fills the page with it, the others beside or below it, as the
// owner likes; "Layar penuh" leaves only that one, over the whole window. Esc
// goes back a step. Tiles are kept between draws and belong to a worker, so a
// screen changes in place, also when its worker goes on to another scenario.
import type { FeatureTest } from "@shared/api/feature-test-types";
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { pill } from "@shared/ui/atoms/pill/pill";
import type { FeatureTestsHook } from "../../../hooks/use-feature-tests";
import { hold, type Held } from "../../../model/auto-test";
import { clock } from "../../../model/feature-test";

interface Tile {
  root: HTMLButtonElement;
  img: HTMLImageElement;
  name: HTMLElement;
  step: HTMLElement;
  shown: string;
  /** Width by height of its picture. */
  ratio: number;
}

/** Where the small screens stand: "bawah" or beside. */
const PLACE = "jarwo.terminal.qa-thumbs";

function below(): boolean {
  try { return localStorage.getItem(PLACE) === "bawah"; } catch { return false; }
}

export class Screens {
  readonly root = el("div", "ft-multi");
  private readonly grid = el("div", "ft-screens");
  private readonly bar = el("div", "ft-bar");
  private readonly about = el("span", "ft-now");
  private readonly time = el("b", "no-i18n");
  private readonly all: HTMLButtonElement;
  private readonly place: HTMLButtonElement;
  private readonly whole: HTMLButtonElement;
  private low = below();
  /** Only the big one, over the whole window. */
  private solo = false;
  private held: Held[] = [];
  private readonly tiles = new Map<number, Tile>();

  constructor(private readonly hook: FeatureTestsHook) {
    this.all = button("Semua layar", () => this.hook.enlarge(null));
    this.whole = button("Layar penuh", () => this.fill(!this.solo));
    this.place = button("Thumbnail di bawah", () => {
      this.low = !this.low;
      try { localStorage.setItem(PLACE, this.low ? "bawah" : "samping"); } catch { /* kept until the page closes */ }
      this.arrange();
    });
    this.arrange();
    this.root.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || this.hook.state.value.screen === null) return;
      e.stopPropagation();
      if (this.solo) this.fill(false);
      else this.hook.enlarge(null);
    });
    this.bar.append(pill("LIVE", "info"), this.about, this.place, this.whole, this.all, this.time);
    this.root.append(this.grid, this.bar);
  }

  /** False when there are not several to show: the player does it then. */
  draw(run: FeatureTest, big: number | null): boolean {
    const screens = this.held = hold(this.held, run, Date.now());
    if (!screens.length) return false;
    const one = screens.find((s) => s.worker === big);
    if (!one && this.solo) this.fill(false);
    const newest = Math.max(...screens.map((s) => s.stamp));
    for (const worker of [...this.tiles.keys()]) if (!screens.some((s) => s.worker === worker)) this.tiles.delete(worker);
    const nodes = screens.map((s) => {
      const t = this.tile(s.worker);
      t.root.classList.toggle("big", s === one);
      t.root.classList.toggle("on", s.stamp === newest);
      t.root.setAttribute("aria-pressed", String(s === one));
      if (t.name.textContent !== s.name) t.name.textContent = t.name.title = s.name;
      t.step.textContent = `langkah ${s.step}`;
      const key = `${s.file}/${s.stamp}`;
      if (key !== t.shown) {
        t.shown = key;
        // One still being written fails to load: the last stays, the next draw asks again.
        this.hook.url(run.id, s.file, s.stamp).then((url) => { if (t.shown === key) t.img.src = url; }, () => { t.shown = ""; });
      }
      return t.root;
    });
    this.grid.classList.toggle("one", !!one);
    this.shape();
    this.root.classList.toggle("full", !!one);
    this.root.classList.toggle("solo", this.solo);
    if (nodes.length !== this.grid.childNodes.length || nodes.some((n, i) => this.grid.childNodes[i] !== n)) this.grid.replaceChildren(...nodes);
    const about = one?.name ?? `${screens.length} pekerja bersamaan`;
    this.about.classList.toggle("no-i18n", !!one);
    if (this.about.dataset.said !== about) {
      this.about.dataset.said = about;
      this.about.textContent = about;
    }
    this.all.hidden = this.whole.hidden = !one;
    this.place.hidden = !one || this.solo;
    this.time.textContent = clock(Date.now() - run.started);
    return true;
  }

  private fill(solo: boolean): void {
    this.solo = solo;
    this.root.classList.toggle("solo", solo);
    this.place.hidden = solo;
    this.whole.textContent = solo ? "Kembali ke fokus" : "Layar penuh";
  }

  private arrange(): void {
    this.root.classList.toggle("low", this.low);
    this.place.textContent = this.low ? "Thumbnail di samping" : "Thumbnail di bawah";
  }

  /** The big one takes the width of its picture, the others fill the rest. */
  private shape(): void {
    const one = this.hook.state.value.screen;
    const others = this.tiles.size - 1;
    const ratio = (one === null ? undefined : this.tiles.get(one))?.ratio ?? 1.6;
    this.grid.style.setProperty("--others", String(others));
    const columns = ratio < 1 && others > 2 ? 2 : 1;
    this.grid.style.setProperty("--ratio", String(ratio));
    this.grid.style.setProperty("--columns", String(columns));
    this.grid.style.setProperty("--rows", String(Math.ceil(others / columns)));
    // An odd one out takes the whole row.
    const last = [...this.tiles].filter(([worker]) => worker !== one).pop()?.[1].root;
    for (const { root } of this.tiles.values()) root.classList.toggle("wide", root === last && others % columns === 1);
  }

  private tile(worker: number): Tile {
    let t = this.tiles.get(worker);
    if (t) return t;
    const root = el("button", "ft-screen");
    root.type = "button";
    const head = el("span", "ft-screen-h");
    const step = el("small");
    const name = el("b", "no-i18n");
    head.append(el("i"), name, step);
    const img = el("img");
    img.alt = "";
    img.addEventListener("load", () => {
      t!.ratio = img.naturalWidth / img.naturalHeight;
      root.classList.toggle("tall", t!.ratio < 1);
      this.shape();
    });
    root.append(head, img);
    root.addEventListener("click", () => {
      if (this.solo) this.fill(false);
      else this.hook.enlarge(this.hook.state.value.screen === worker ? null : worker);
    });
    t = { root, img, name, step, shown: "", ratio: 1.6 };
    this.tiles.set(worker, t);
    return t;
  }
}
