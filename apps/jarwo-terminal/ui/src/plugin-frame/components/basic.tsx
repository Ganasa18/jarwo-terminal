// The catalog: layout, text, buttons and small marks.
import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { BRIDGE, type Bridge } from "../bridge";
import { markdown } from "@shared/ui/organisms/markdown/markdown";
import { cls, fire, gap, Icon, MAX_HEIGHT, tone, type Children, type Tone } from "./bits";
import { Banner } from "./banner";

const bridge = (): Bridge => (window as unknown as Record<symbol, Bridge>)[BRIDGE];
const openUrl = (url: string): void => void bridge().call("shell.openExternal", { url }).catch((e) => Banner.show(e));

interface Line extends Children {
  gap?: string;
  align?: string;
  justify?: string;
  wrap?: boolean;
}

export const Stack = (p: Line): JSX.Element => <div class={cls("o-stack", gap(p.gap), p.align && `a-${p.align}`)}>{p.children}</div>;
export const Row = (p: Line): JSX.Element => <div class={cls("o-row", gap(p.gap), p.align && `a-${p.align}`, p.justify && `j-${p.justify}`, p.wrap && "wrap")}>{p.children}</div>;

export const Text = (p: Children & { tone?: Tone; muted?: boolean; size?: string; weight?: string; truncate?: boolean }): JSX.Element => (
  <span class={cls("o-text", tone(p.tone), p.muted && "muted", p.size && `s-${p.size}`, p.weight && `w-${p.weight}`, p.truncate && "truncate")}>{p.children}</span>
);

export const Heading = (p: Children & { level?: number }): JSX.Element => {
  const level = Math.min(3, Math.max(1, p.level ?? 1));
  return (
    <div class={`o-heading h-${level}`} role="heading" aria-level={level + 1}>
      {p.children}
    </div>
  );
};

interface Press extends Children {
  variant?: string;
  tone?: Tone;
  size?: string;
  icon?: string;
  label?: string;
  tooltip?: string;
  disabled?: boolean;
  onPress?: () => unknown;
}

export const Button = (p: Press): JSX.Element => (
  <button type="button" class={cls("o-btn", `v-${p.variant ?? "outline"}`, tone(p.tone), p.size && `s-${p.size}`)} disabled={p.disabled} title={p.tooltip} onClick={() => fire(p.onPress)}>
    <Icon name={p.icon} />
    <span>{p.children}</span>
  </button>
);

export const IconButton = (p: Press): JSX.Element => (
  <button
    type="button"
    class={cls("o-btn", "only", `v-${p.variant ?? "ghost"}`, tone(p.tone), p.size && `s-${p.size}`)}
    disabled={p.disabled}
    title={p.tooltip ?? p.label}
    aria-label={p.label}
    onClick={() => fire(p.onPress)}
  >
    <Icon name={p.icon ?? "puzzle"} />
  </button>
);

export const Badge = (p: Children & { tone?: Tone }): JSX.Element => <span class={cls("o-badge", tone(p.tone ?? "neutral"))}>{p.children}</span>;

export const Card = (p: Children & { title?: string; description?: string }): JSX.Element => (
  <section class="o-card">
    {(p.title || p.description) && (
      <header>
        {p.title && <b>{p.title}</b>}
        {p.description && <span class="o-text muted">{p.description}</span>}
      </header>
    )}
    <div class="o-stack g-sm">{p.children}</div>
  </section>
);

export const List = (p: Children & { label?: string }): JSX.Element => (
  <div class="o-list" role="list" aria-label={p.label}>
    {p.children}
  </div>
);

export const ListItem = (p: Children & { title?: string; description?: string; icon?: string; current?: boolean; disabled?: boolean; onPress?: () => unknown }): JSX.Element => {
  const body = (
    <>
      <Icon name={p.icon} />
      <span class="o-li-text">
        {p.title && <b>{p.title}</b>}
        {p.description && <span class="muted">{p.description}</span>}
      </span>
      {p.children && <span class="o-li-end">{p.children}</span>}
    </>
  );
  return (
    <div role="listitem" class={cls("o-li", p.current && "current")}>
      {p.onPress ? (
        <button type="button" disabled={p.disabled} aria-current={p.current || undefined} onClick={() => fire(p.onPress)}>
          {body}
        </button>
      ) : (
        <div class="o-li-body">{body}</div>
      )}
    </div>
  );
};

export const Separator = (p: { orientation?: string }): JSX.Element => <hr class={cls("o-sep", p.orientation === "vertical" && "vertical")} />;

export const Progress = (p: { label: string; labelHidden?: boolean; value?: number }): JSX.Element => (
  <div class="o-progress">
    {!p.labelHidden && <span class="o-label">{p.label}</span>}
    <progress aria-label={p.label} max={100} value={p.value} />
  </div>
);

export const Spinner = (p: { label: string; labelHidden?: boolean }): JSX.Element => (
  <span class="o-spinner" role="status" aria-label={p.label}>
    <i />
    {!p.labelHidden && <span class="o-text muted">{p.label}</span>}
  </span>
);

export const EmptyState = (p: Children & { title: string; description?: string; icon?: string }): JSX.Element => (
  <div class="o-empty">
    <Icon name={p.icon} />
    <b>{p.title}</b>
    {p.description && <span class="muted">{p.description}</span>}
    {p.children && <div class="o-row g-sm">{p.children}</div>}
  </div>
);

export const Link = (p: Children & { href?: string; onPress?: () => unknown }): JSX.Element => (
  <button type="button" class="o-link" title={p.href} onClick={() => (p.href ? openUrl(p.href) : fire(p.onPress))}>
    {p.children}
  </button>
);

export const Code = (p: Children & { block?: boolean }): JSX.Element =>
  p.block ? (
    <pre class="o-code">
      <code>{p.children}</code>
    </pre>
  ) : (
    <code class="o-code-in">{p.children}</code>
  );

export const Field = (p: Children & { label: string; description?: string; error?: string; required?: boolean }): JSX.Element => (
  <div class="o-field">
    <span class="o-label">
      {p.label}
      {p.required && <span class="t-danger"> *</span>}
    </span>
    {p.children}
    {p.description && <span class="o-text muted s-xs">{p.description}</span>}
    {p.error && (
      <span class="o-text t-danger s-xs" role="alert">
        {p.error}
      </span>
    )}
  </div>
);

const MIN: Record<string, string> = { xs: "96px", sm: "140px", md: "200px", lg: "280px" };
export const Grid = (p: Children & { columns?: number; minItemWidth?: string; gap?: string }): JSX.Element => (
  <div
    class={cls("o-grid", gap(p.gap))}
    style={{ gridTemplateColumns: p.minItemWidth ? `repeat(auto-fill, minmax(min(100%, ${MIN[p.minItemWidth] ?? MIN.sm}), 1fr))` : `repeat(${Math.min(6, Math.max(1, p.columns ?? 2))}, minmax(0, 1fr))` }}
  >
    {p.children}
  </div>
);

export const Toolbar = (p: Children & { label: string; gap?: string }): JSX.Element => {
  const onKeyDown = (e: KeyboardEvent): void => {
    const all = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("button:not(:disabled), select, input")];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined || document.activeElement instanceof HTMLInputElement) return;
    e.preventDefault();
    all[(to + all.length) % all.length]?.focus();
  };
  return (
    <div class={cls("o-row", "wrap", gap(p.gap, "xs"))} role="toolbar" aria-label={p.label} onKeyDown={onKeyDown}>
      {p.children}
    </div>
  );
};

export const Callout = (p: Children & { tone?: Tone; title?: string; icon?: string }): JSX.Element => (
  <div class={cls("o-callout", tone(p.tone ?? "neutral"))}>
    <Icon name={p.icon ?? ({ success: "check", warning: "warning", danger: "error" } as Record<string, string>)[p.tone ?? ""] ?? "info"} />
    <div class="o-stack g-xs">
      {p.title && <b>{p.title}</b>}
      {p.children}
    </div>
  </div>
);

export const KeyValue = (p: { items: { label: string; value: unknown; tone?: Tone; code?: boolean }[]; label?: string }): JSX.Element => (
  <dl class="o-kv" aria-label={p.label}>
    {p.items.map((x) => (
      <div key={x.label}>
        <dt>{x.label}</dt>
        <dd class={cls(tone(x.tone), x.code && "o-code-in")}>{String(x.value ?? "")}</dd>
      </div>
    ))}
  </dl>
);

export const Skeleton = (p: { shape?: string; lines?: number; label?: string }): JSX.Element => (
  <div class={`o-skeleton sh-${p.shape ?? "text"}`} role="status" aria-label={p.label ?? "Loading"}>
    {Array.from({ length: p.shape && p.shape !== "text" ? 1 : Math.min(10, Math.max(1, p.lines ?? 1)) }, (_, i) => (
      <i key={i} />
    ))}
  </div>
);

export function timeAgo(at: number, format: string | undefined, locale: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  const [n, unit] = s < 60 ? [s, "second"] : s < 3600 ? [Math.floor(s / 60), "minute"] : s < 86400 ? [Math.floor(s / 3600), "hour"] : [Math.floor(s / 86400), "day"];
  if (format === "duration") return new Intl.NumberFormat(locale, { style: "unit", unit: unit as string, unitDisplay: "narrow" }).format(n as number);
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: format === "long" ? "long" : "narrow" }).format(-(n as number), unit as Intl.RelativeTimeFormatUnit);
}

export const RelativeTime = (p: { at: number; format?: string; tone?: Tone; muted?: boolean }): JSX.Element => {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), Date.now() - p.at < 3_600_000 ? 10_000 : 60_000);
    return () => clearInterval(timer);
  }, [p.at]);
  return (
    <time class={cls("o-text", tone(p.tone), p.muted && "muted")} title={new Date(p.at).toLocaleString(bridge().init.locale)}>
      {timeAgo(p.at, p.format, bridge().init.locale)}
    </time>
  );
};

const inPlugin = (src: string): string => (/^[a-z]+:|^\/|(^|\/)\.\./i.test(src) ? "" : `/${src.replace(/^\.\//, "")}`);

export const Image = (p: { src: string; alt: string; size?: string; fit?: string; rounded?: boolean }): JSX.Element => {
  const src = inPlugin(p.src);
  return src ? <img class={cls("o-image", `z-${p.size ?? "md"}`, p.rounded && "rounded")} style={{ objectFit: p.fit === "cover" ? "cover" : "contain" }} src={src} alt={p.alt} /> : <Unknown name={p.alt || "Image"} />;
};

export const Markdown = (p: { content: string }): JSX.Element => (
  <div class="o-md" ref={(box) => box?.replaceChildren(markdown(String(p.content).slice(0, 65_536)))} />
);

export const CodeView = (p: { code: string; language?: string; label?: string; lineNumbers?: boolean; wrap?: boolean; maxHeight?: string }): JSX.Element => (
  <pre class={cls("o-code", p.wrap && "wrap", p.lineNumbers && "numbered")} aria-label={p.label} tabIndex={0} style={{ maxHeight: MAX_HEIGHT[p.maxHeight ?? "md"] }}>
    {String(p.code)
      .split("\n")
      .map((line, i) => (
        <code key={i}>{`${line}\n`}</code>
      ))}
  </pre>
);

const SPACE: Record<string, string> = { none: "0", xs: "4px", sm: "8px", md: "12px", lg: "20px" };
const RADIUS: Record<string, string> = { none: "0", sm: "4px", md: "8px", lg: "12px", full: "999px" };
const ALIGN: Record<string, string> = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch", between: "space-between" };
const size = (v: unknown): string | undefined => (typeof v === "number" && v >= 0 && v <= 4096 ? `${v}px` : typeof v === "string" && /^(100|\d{1,2})%$/.test(v) ? v : undefined);

export const Box = (p: Children & Record<string, unknown>): JSX.Element => {
  const word = (key: string): string => String(p[key] ?? "");
  const row = p.direction === "row";
  const columns = Number(p.columns);
  return (
    <div
      class={cls(
        "o-box",
        row ? "row" : "column",
        p.background === "muted" && "bg-muted",
        p.background === "card" && "bg-card",
        typeof p.background === "string" && tone(p.background) && `bg-tint ${tone(p.background)}`,
        Boolean(p.border) && "border",
        typeof p.border === "string" && `border-tone ${tone(p.border)}`,
      )}
      style={{
        ...(columns >= 1 ? { display: "grid", gridTemplateColumns: `repeat(${Math.min(6, columns)}, minmax(0, 1fr))` } : { flexDirection: row ? "row" : "column" }),
        gap: SPACE[word("gap")],
        padding: p.padding || p.paddingX || p.paddingY ? `${SPACE[word("paddingY")] ?? SPACE[word("padding")] ?? 0} ${SPACE[word("paddingX")] ?? SPACE[word("padding")] ?? 0}` : undefined,
        margin: SPACE[word("margin")],
        alignItems: ALIGN[word("align")],
        justifyContent: ALIGN[word("justify")],
        flexWrap: p.wrap ? "wrap" : undefined,
        flexGrow: p.grow ? 1 : undefined,
        flexShrink: p.shrink === false ? 0 : undefined,
        width: size(p.width),
        height: size(p.height),
        minWidth: size(p.minWidth),
        minHeight: size(p.minHeight),
        maxWidth: size(p.maxWidth),
        maxHeight: size(p.maxHeight),
        overflowX: p.scroll === "x" || p.scroll === "both" ? "auto" : undefined,
        overflowY: p.scroll === "y" || p.scroll === "both" ? "auto" : undefined,
        borderRadius: RADIUS[word("radius")],
      }}
    >
      {p.children}
    </div>
  );
};

/** In the place of a component Jarwo does not have. */
export const Unknown = (p: Children & { name: string }): JSX.Element => (
  <div class="o-unknown">
    <span class="muted">{p.name}</span>
    {p.children}
  </div>
);
