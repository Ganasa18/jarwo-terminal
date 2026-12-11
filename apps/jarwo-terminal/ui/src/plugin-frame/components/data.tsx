// The catalog: tables and trees.
import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { cls, fire, Icon, MAX_HEIGHT, useHeld } from "./bits";
import { RelativeTime } from "./basic";

interface Column {
  key: string;
  label: string;
  align?: string;
  width?: string;
  minWidth?: string;
  hideBelow?: string;
  sortable?: boolean;
}
type Cell = string | number | boolean | null | undefined | { type: "relative"; at: number; format?: string };
interface TableProps {
  label: string;
  columns: Column[];
  rows: { key: string; cells: Record<string, Cell>; disabled?: boolean }[];
  sort?: { column: string; direction: "asc" | "desc" };
  selectionMode?: "none" | "single" | "multiple";
  selected?: string[];
  defaultSelected?: string[];
  hasMore?: boolean;
  loading?: boolean;
  emptyText?: string;
  maxHeight?: string;
  onSortChange?: (sort: { column: string; direction: "asc" | "desc" }) => unknown;
  onSelectionChange?: (selection: { keys: string[] }) => unknown;
  onRowAction?: (row: { key: string }) => unknown;
  onLoadMore?: () => unknown;
}

const ROW = 30;
const WIDTH: Record<string, string> = { xs: "64px", sm: "96px", md: "144px", lg: "224px" };

const cell = (v: Cell): JSX.Element | string => {
  if (v === true) return <Icon name="check" />;
  if (v === null || v === undefined || v === false) return "";
  return typeof v === "object" ? <RelativeTime at={v.at} format={v.format} /> : String(v);
};

export const Table = (p: TableProps): JSX.Element => {
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(320);
  const [at, setAt] = useState(-1);
  const anchor = useRef(-1);
  const [chosen, setChosen] = useHeld(p.selected, p.defaultSelected ?? []);
  const asked = useRef(-1);
  const rows = p.rows.slice(0, 5000);
  const from = Math.max(0, Math.floor(top / ROW) - 8);
  const to = Math.min(rows.length, Math.ceil((top + height) / ROW) + 8);

  useEffect(() => {
    const el = box.current!;
    const watch = new ResizeObserver(() => setHeight(el.clientHeight));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (p.hasMore && !p.loading && to >= rows.length - 10 && asked.current !== rows.length) {
      asked.current = rows.length;
      fire(p.onLoadMore);
    }
  });

  const multiple = p.selectionMode === "multiple";
  const select = (i: number, add: boolean, range: boolean): void => {
    setAt(i);
    if (!p.selectionMode || p.selectionMode === "none" || rows[i]?.disabled) return;
    const key = rows[i].key;
    let keys = [key];
    if (multiple && range && anchor.current >= 0) {
      const [a, b] = [anchor.current, i].sort((x, y) => x - y);
      keys = rows.slice(a, b + 1).filter((r) => !r.disabled).map((r) => r.key);
    } else {
      anchor.current = i;
      if (add) keys = chosen.includes(key) ? chosen.filter((k) => k !== key) : multiple ? [...chosen, key] : [key];
    }
    setChosen(keys);
    fire(p.onSelectionChange, { keys });
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    const go = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (go !== undefined) {
      const i = Math.min(rows.length - 1, Math.max(0, go));
      if (e.shiftKey && multiple) select(i, false, true);
      else setAt(i);
      const el = box.current!;
      if (i * ROW < el.scrollTop) el.scrollTop = i * ROW;
      if ((i + 2) * ROW > el.scrollTop + el.clientHeight) el.scrollTop = (i + 2) * ROW - el.clientHeight;
    } else if (e.key === " " && at >= 0) select(at, true, false);
    else if (e.key === "Enter" && at >= 0 && rows[at] && !rows[at].disabled) fire(p.onRowAction, { key: rows[at].key });
    else return;
    e.preventDefault();
  };
  const sortBy = (c: Column): void => {
    const same = p.sort?.column === c.key;
    fire(p.onSortChange, { column: c.key, direction: same && p.sort?.direction === "asc" ? "desc" : "asc" });
  };
  const span = p.columns.length;
  return (
    <div class="o-table" ref={box} tabIndex={0} style={{ maxHeight: MAX_HEIGHT[p.maxHeight ?? "md"] }} onScroll={(e) => setTop(e.currentTarget.scrollTop)} onKeyDown={onKeyDown}>
      <table aria-label={p.label} aria-rowcount={rows.length}>
        <colgroup>
          {p.columns.map((c) => (
            <col key={c.key} class={c.hideBelow && `hide-${c.hideBelow}`} style={{ width: WIDTH[c.width ?? ""] }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {p.columns.map((c, i) => (
              <th
                key={c.key}
                class={cls(c.align && `al-${c.align}`, i > 0 && c.hideBelow && `hide-${c.hideBelow}`)}
                style={{ minWidth: WIDTH[c.minWidth ?? ""] }}
                aria-sort={p.sort?.column === c.key ? (p.sort.direction === "asc" ? "ascending" : "descending") : undefined}
                title={c.label}
              >
                {c.sortable ? (
                  <button type="button" onClick={() => sortBy(c)}>
                    {c.label}
                    {p.sort?.column === c.key && (p.sort.direction === "asc" ? " ↑" : " ↓")}
                  </button>
                ) : (
                  c.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {from > 0 && <tr style={{ height: `${from * ROW}px` }} />}
          {rows.slice(from, to).map((r, n) => {
            const i = from + n;
            return (
              <tr
                key={r.key}
                class={cls(i === at && "at", r.disabled && "off")}
                aria-selected={chosen.includes(r.key)}
                onClick={(e) => select(i, e.ctrlKey || e.metaKey, e.shiftKey)}
                onDblClick={() => !r.disabled && fire(p.onRowAction, { key: r.key })}
              >
                {p.columns.map((c, ci) => {
                  const v = r.cells?.[c.key];
                  return (
                    <td key={c.key} class={cls(c.align && `al-${c.align}`, ci > 0 && c.hideBelow && `hide-${c.hideBelow}`)} title={typeof v === "string" ? v : undefined}>
                      {cell(v)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {to < rows.length && <tr style={{ height: `${(rows.length - to) * ROW}px` }} />}
          {p.loading && (
            <tr>
              <td colSpan={span}>
                <span class="o-spinner">
                  <i />
                </span>
              </td>
            </tr>
          )}
          {!rows.length && !p.loading && (
            <tr>
              <td colSpan={span} class="muted">
                {p.emptyText ?? "—"}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
};

interface TreeItem {
  key: string;
  label: string;
  description?: string;
  icon?: string;
  disabled?: boolean;
  hasChildren?: boolean;
  children?: TreeItem[];
}
interface TreeProps {
  label: string;
  items: TreeItem[];
  selected?: string | string[] | null;
  defaultSelected?: string | string[] | null;
  expanded?: string[];
  defaultExpanded?: string[];
  maxHeight?: string;
  onSelect?: (item: { key: string }) => unknown;
  onToggle?: (item: { key: string; expanded: boolean }) => unknown;
  onAction?: (item: { key: string }) => unknown;
}

interface Shown {
  item: TreeItem;
  depth: number;
  parent: number;
}

export const Tree = (p: TreeProps): JSX.Element => {
  const [open, setOpen] = useHeld(p.expanded, p.defaultExpanded ?? []);
  const [selected, setSelected] = useHeld(p.selected, p.defaultSelected ?? null);
  const [at, setAt] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const inner = (x: TreeItem): boolean => !!x.hasChildren || !!x.children?.length;
  const isOpen = (x: TreeItem): boolean => inner(x) && open.includes(x.key);

  const shown: Shown[] = [];
  const walk = (items: TreeItem[], depth: number, parent: number): void => {
    if (depth > 16) return;
    for (const item of items) {
      const me = shown.push({ item, depth, parent }) - 1;
      if (!isOpen(item)) continue;
      if (item.children) walk(item.children, depth + 1, me);
      else shown.push({ item: { key: `${item.key}\0…`, label: "…", disabled: true }, depth: depth + 1, parent: me });
    }
  };
  walk(p.items, 0, -1);
  const index = Math.max(0, shown.findIndex((s) => s.item.key === at));

  const toggle = (x: TreeItem): void => {
    const next = !isOpen(x);
    setOpen(next ? [...open, x.key] : open.filter((k) => k !== x.key));
    fire(p.onToggle, { key: x.key, expanded: next });
  };
  const select = (x: TreeItem): void => {
    if (x.disabled) return;
    setAt(x.key);
    setSelected(x.key);
    fire(p.onSelect, { key: x.key });
  };
  const go = (i: number): void => {
    const s = shown[Math.min(shown.length - 1, Math.max(0, i))];
    if (!s) return;
    setAt(s.item.key);
    list.current?.children[shown.indexOf(s)]?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    const now = shown[index];
    if (!now) return;
    const { item } = now;
    if (e.key === "ArrowDown") go(index + 1);
    else if (e.key === "ArrowUp") go(index - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(shown.length - 1);
    else if (e.key === "ArrowRight") isOpen(item) ? go(index + 1) : inner(item) && toggle(item);
    else if (e.key === "ArrowLeft") isOpen(item) ? toggle(item) : now.parent >= 0 && go(now.parent);
    else if (e.key === " ") select(item);
    else if (e.key === "Enter") !item.disabled && fire(p.onAction, { key: item.key });
    else return;
    e.preventDefault();
  };
  const picked = (key: string): boolean => (Array.isArray(selected) ? selected.includes(key) : selected === key);
  return (
    <div class="o-tree" role="tree" aria-label={p.label} tabIndex={0} ref={list} style={{ maxHeight: MAX_HEIGHT[p.maxHeight ?? "none"] }} onKeyDown={onKeyDown}>
      {shown.map(({ item, depth }) => (
        <div
          key={item.key}
          role="treeitem"
          class={cls(item.key === at && "at", item.disabled && "off")}
          aria-level={depth + 1}
          aria-selected={picked(item.key)}
          aria-expanded={inner(item) ? isOpen(item) : undefined}
          style={{ paddingLeft: `${6 + depth * 14}px` }}
          onClick={() => (item.disabled ? undefined : (select(item), inner(item) && !p.onSelect && toggle(item)))}
          onDblClick={() => !item.disabled && fire(p.onAction, { key: item.key })}
        >
          <span
            class={cls("o-twist", isOpen(item) && "open")}
            onClick={(e) => {
              e.stopPropagation();
              if (inner(item)) toggle(item);
            }}
          >
            {inner(item) && <Icon name="next" />}
          </span>
          <Icon name={item.icon} />
          <span class="truncate">{item.label}</span>
          {item.description && <span class="muted truncate">{item.description}</span>}
        </div>
      ))}
    </div>
  );
};
