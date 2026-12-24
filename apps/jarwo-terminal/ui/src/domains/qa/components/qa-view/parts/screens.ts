// Several workers of an automatic test at once: their screens side by side. A
// press on one fills the whole window with it, the others beside it; Esc or
// "Semua layar" shows them all again. Tiles are kept between draws, so a
// screen changes in place.
import type { FeatureTest } from "@shared/api/feature-test-types";
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import { pill } from "@shared/ui/atoms/pill/pill";
import type { FeatureTestsHook } from "../../../hooks/use-feature-tests";
import type { Screen } from "../../../model/auto-test";
import { clock } from "../../../model/feature-test";

interface Tile {
  root: HTMLButtonElement;
  img: HTMLImageElement;
  step: HTMLElement;
  shown: string;
  /** Width by height of its picture. */
  ratio: number;
}

export class Screens {
  readonly root = el("div", "ft-multi");
  private readonly grid = el("div", "ft-screens");
  private readonly bar = el("div", "ft-bar");
  private readonly about = el("span", "ft-now");
  private readonly time = el("b", "no-i18n");
  private readonly all: HTMLButtonElement;
  private readonly tiles = new Map<string, Tile>();

  constructor(private readonly hook: FeatureTestsHook) {
    this.all = button("Semua layar", () => this.hook.enlarge(""));
    this.root.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !this.hook.state.value.screen) return;
      e.stopPropagation();
      this.hook.enlarge("");
    });
    this.bar.append(pill("LIVE", "info"), this.about, this.all, this.time);
    this.root.append(this.grid, this.bar);
  }

  draw(run: FeatureTest, screens: Screen[], big: string): void {
    const one = screens.some((s) => s.name === big) ? big : "";
    const newest = Math.max(...screens.map((s) => s.stamp));
    for (const name of [...this.tiles.keys()]) if (!screens.some((s) => s.name === name)) this.tiles.delete(name);
    const nodes = screens.map((s) => {
      const t = this.tile(s.name);
      t.root.classList.toggle("big", s.name === one);
      t.root.classList.toggle("on", s.stamp === newest);
      t.root.setAttribute("aria-pressed", String(s.name === one));
      t.step.textContent = `langkah ${s.step}`;
      const key = `${s.file}/${s.stamp}`;
      if (key !== t.shown) {
        t.shown = key;
        // One still being written fails to load: the last stays, the next draw asks again.
        this.hook.url(run.id, s.file, s.stamp).then((url) => { if (t.shown === key) t.img.src = url; }, () => { t.shown = ""; });
      }
      return t.root;
    });
    this.grid.classList.toggle("one", one !== "");
    this.shape(one, screens.length - 1);
    this.root.classList.toggle("full", one !== "");
    if (nodes.length !== this.grid.childNodes.length || nodes.some((n, i) => this.grid.childNodes[i] !== n)) this.grid.replaceChildren(...nodes);
    const about = one || `${screens.length} pekerja bersamaan`;
    this.about.classList.toggle("no-i18n", one !== "");
    if (this.about.dataset.said !== about) {
      this.about.dataset.said = about;
      this.about.textContent = about;
    }
    this.all.hidden = !one;
    this.time.textContent = clock(Date.now() - run.started);
  }

  /** The big one takes the width of its picture, the others fill the rest. */
  private shape(one: string, others: number): void {
    const ratio = this.tiles.get(one)?.ratio ?? 1.6;
    const columns = ratio < 1 && others > 2 ? 2 : 1;
    this.grid.style.setProperty("--ratio", String(ratio));
    this.grid.style.setProperty("--columns", String(columns));
    this.grid.style.setProperty("--rows", String(Math.ceil(others / columns)));
    // An odd one out takes the whole row.
    const last = [...this.tiles].filter(([name]) => name !== one).pop()?.[1].root;
    for (const { root } of this.tiles.values()) root.classList.toggle("wide", root === last && others % columns === 1);
  }

  private tile(name: string): Tile {
    let t = this.tiles.get(name);
    if (t) return t;
    const root = el("button", "ft-screen");
    root.type = "button";
    const head = el("span", "ft-screen-h");
    const step = el("small");
    const said = el("b", "no-i18n", name);
    said.title = name;
    head.append(el("i"), said, step);
    const img = el("img");
    img.alt = "";
    img.addEventListener("load", () => {
      t!.ratio = img.naturalWidth / img.naturalHeight;
      root.classList.toggle("tall", t!.ratio < 1);
      this.shape(this.hook.state.value.screen, this.tiles.size - 1);
    });
    root.append(head, img);
    root.addEventListener("click", () => this.hook.enlarge(this.hook.state.value.screen === name ? "" : name));
    t = { root, img, step, shown: "", ratio: 1.6 };
    this.tiles.set(name, t);
    return t;
  }
}
