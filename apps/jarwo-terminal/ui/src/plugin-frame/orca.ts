// What `import … from 'orca'` gives a components panel (served as
// /__orca/orca.js): atoms, Jarwo's calls, the catalog, and the start.
import { Component, Fragment, h as draw, render, type ComponentChildren, type ComponentType, type VNode } from "preact";
import { drawing, keepAtoms, onChange, read, redraw } from "./atoms";
import * as atoms from "./atoms";
import { BRIDGE, textOf, type Bridge, type Disposable } from "./bridge";
import { Banner } from "./components/banner";
import * as basic from "./components/basic";
import * as data from "./components/data";
import * as inputs from "./components/inputs";
import css from "./components/style.css?inline";
import { facade } from "./facade";

const bridge = (window as unknown as Record<symbol, Bridge>)[BRIDGE];
const orca = facade(bridge);

export const { atom, derived, set, update } = atoms;
export { read, Fragment };
export const { api, on, host, shell, files, plugin, storage, settings, secrets } = orca;

export const {
  Stack, Row, Text, Heading, Button, IconButton, Badge, Card, List, ListItem, Separator, Progress, Spinner, EmptyState, Link, Code, Field, Grid, Toolbar, Callout, KeyValue, Skeleton,
  RelativeTime, Image, Markdown, CodeView, Box,
} = basic;
export const { Input, Textarea, Switch, Checkbox, Select, RadioGroup, Slider, Tabs, Tab, Collapsible } = inputs;
export const { Table, Tree } = data;

const { Unknown, timeAgo: _, ...plain } = basic;
const CATALOG: Record<string, unknown> = { ...plain, ...inputs, ...data };
export const ui = Object.freeze({ catalog: 4, has: (component: string) => Object.hasOwn(CATALOG, component) });

const theme = atoms.atom({ colorScheme: bridge.scheme });
const visible = atoms.atom(true);
bridge.hear("theme", (now: { colorScheme: "light" | "dark" }) => atoms.set(theme, now));
bridge.hear("visible", (on: boolean) => atoms.set(visible, on));
export const env = Object.freeze({
  locale: bridge.init.locale,
  client: "desktop",
  get theme() {
    return read(theme);
  },
});

type Type = string | ComponentType<never>;
/** A component by name; HTML tags are not there for a panel. */
const component = (type: Type): [ComponentType, object] => {
  if (typeof type !== "string") return [(type ?? Unknown) as ComponentType, type ? {} : { name: "?" }];
  return Object.hasOwn(CATALOG, type) ? [CATALOG[type] as ComponentType, {}] : [Unknown as unknown as ComponentType, { name: type }];
};

export function h(type: Type, props: object | null, ...children: ComponentChildren[]): VNode {
  const [found, more] = component(type);
  return draw(found, { ...props, ...more }, ...children) as VNode;
}
export function jsx(type: Type, props: object, key?: string): VNode {
  const [found, more] = component(type);
  return draw(found, { ...props, ...more, ...(key === undefined ? {} : { key }) }) as VNode;
}
export { jsx as jsxs, jsx as jsxDEV };

interface Run {
  default?: ComponentType;
  setup?: (ctx: { subscriptions: Disposable[]; signal: AbortSignal; visible: unknown }) => unknown;
}

let mounted: ComponentType | null = null;
export function mount(component: ComponentType): void {
  mounted = component;
}

/** Keeps the last good picture when a render throws. */
class Guard extends Component<{ children: ComponentChildren }, { error: string }> {
  state = { error: "" };
  componentDidCatch(e: unknown): void {
    Banner.show(e);
    this.setState({ error: textOf(e) });
  }
  componentWillReceiveProps(): void {
    this.setState({ error: "" });
  }
  render() {
    return this.state.error ? draw("div", { class: "o-failed" }, this.state.error) : this.props.children;
  }
}

/** Runs a panel's module: what it kept, its setup, then its first picture and every next one. */
export async function boot(load: () => Promise<Run>): Promise<void> {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  document.body.classList.add("o-panel");
  const root = document.getElementById("root")!;
  try {
    const run = await load();
    const panel = run.default ?? mounted;
    if (typeof panel !== "function") throw new Error("Panel ini tidak punya komponen (export default)");
    await keepAtoms(bridge, orca);

    const end = new AbortController();
    const subscriptions: Disposable[] = [];
    const cleanup = await run.setup?.({ subscriptions, signal: end.signal, visible });
    window.addEventListener("pagehide", () => {
      end.abort();
      for (const s of subscriptions) s?.dispose?.();
      if (typeof cleanup === "function") cleanup();
    });

    let queued = false;
    const paint = (): void => {
      queued = false;
      try {
        drawing(() => render(draw(Guard, null, draw(panel, null)), root));
      } catch (e) {
        Banner.show(e);
      }
    };
    onChange(() => {
      if (queued) return;
      queued = true;
      // A hidden page gets no frames.
      if (document.hidden) setTimeout(paint, 16);
      else requestAnimationFrame(paint);
    });
    paint();
    redraw();
  } catch (e) {
    bridge.fail(textOf(e));
    root.className = "o-failed";
    root.textContent = textOf(e);
  }
}
