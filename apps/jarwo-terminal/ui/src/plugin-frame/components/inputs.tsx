// The catalog: what a person fills in, picks or unfolds.
import { toChildArray, type JSX, type TargetedEvent, type VNode } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { cls, fire, Icon, newId, useHeld, type Children } from "./bits";

interface Typed {
  label: string;
  labelHidden?: boolean;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  type?: string;
  maxLength?: number;
  rows?: number;
  invalid?: boolean;
  disabled?: boolean;
  onChange?: (value: string) => unknown;
  onSubmit?: (value: string) => unknown;
}

/** What is typed stays ours: the panel's `value` replaces it only when it really says another. */
function useTyped(p: Typed) {
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    const box = ref.current;
    if (box && p.value !== undefined && box.value !== p.value) box.value = p.value;
  });
  return {
    ref,
    defaultValue: p.value ?? p.defaultValue ?? "",
    placeholder: p.placeholder,
    maxLength: p.maxLength,
    disabled: p.disabled,
    readOnly: p.value !== undefined && !p.onChange,
    "aria-label": p.label,
    "aria-invalid": p.invalid || undefined,
    onInput: (e: TargetedEvent<HTMLInputElement | HTMLTextAreaElement>) => fire(p.onChange, e.currentTarget.value),
  };
}

const Labelled = (p: Children & { label: string; hidden?: boolean }): JSX.Element => (
  <label class="o-field">
    {!p.hidden && <span class="o-label">{p.label}</span>}
    {p.children}
  </label>
);

export const Input = (p: Typed): JSX.Element => {
  const box = useTyped(p);
  return (
    <Labelled label={p.label} hidden={p.labelHidden}>
      <input class="o-input" type={(p.type === "search" || p.type === "password" ? p.type : "text") as "text"} spellcheck={false} {...box} onKeyDown={(e) => e.key === "Enter" && !e.isComposing && fire(p.onSubmit, e.currentTarget.value)} />
    </Labelled>
  );
};

export const Textarea = (p: Typed): JSX.Element => {
  const box = useTyped(p);
  return (
    <Labelled label={p.label} hidden={p.labelHidden}>
      <textarea
        class="o-input"
        rows={Math.min(20, Math.max(2, p.rows ?? 4))}
        {...box}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          fire(p.onSubmit, e.currentTarget.value);
        }}
      />
    </Labelled>
  );
};

interface Checked {
  label: string;
  description?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  disabled?: boolean;
  onChange?: (checked: boolean) => unknown;
}

const tick = (role: "switch" | "checkbox") =>
  function Tick(p: Checked): JSX.Element {
    const [on, setOn] = useHeld(p.checked, p.defaultChecked ?? false);
    const change = (next: boolean): void => {
      if (p.checked !== undefined && !p.onChange) return;
      setOn(next);
      fire(p.onChange, next);
    };
    return (
      <label class={cls("o-check", role, p.disabled && "off")}>
        <input type="checkbox" role={role} checked={on} disabled={p.disabled} onChange={(e) => { const next = e.currentTarget.checked; e.currentTarget.checked = on; change(next); }} />
        <span>
          {p.label}
          {p.description && <span class="muted">{p.description}</span>}
        </span>
      </label>
    );
  };
export const Switch = tick("switch");
export const Checkbox = tick("checkbox");

interface Option {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}
interface Picked {
  label: string;
  labelHidden?: boolean;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  options: Option[];
  orientation?: string;
  disabled?: boolean;
  onChange?: (value: string) => unknown;
}

export const Select = (p: Picked): JSX.Element => {
  const [value, setValue] = useHeld(p.value, p.defaultValue ?? "");
  const known = p.options.some((o) => o.value === value);
  return (
    <Labelled label={p.label} hidden={p.labelHidden}>
      <select
        class="o-input"
        aria-label={p.label}
        disabled={p.disabled || (p.value !== undefined && !p.onChange)}
        value={value}
        onChange={(e) => {
          setValue(e.currentTarget.value);
          fire(p.onChange, e.currentTarget.value);
        }}
      >
        {!known && <option value={value}>{p.placeholder ?? ""}</option>}
        {p.options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </Labelled>
  );
};

export const RadioGroup = (p: Picked): JSX.Element => {
  const [value, setValue] = useHeld(p.value, p.defaultValue ?? "");
  const [name] = useState(newId);
  return (
    <div class="o-field" role="radiogroup" aria-label={p.label}>
      {!p.labelHidden && <span class="o-label">{p.label}</span>}
      <div class={cls(p.orientation === "horizontal" ? "o-row wrap g-md" : "o-stack g-xs")}>
        {p.options.map((o) => (
          <label key={o.value} class={cls("o-check", (p.disabled || o.disabled) && "off")}>
            <input
              type="radio"
              name={name}
              checked={o.value === value}
              disabled={p.disabled || o.disabled || (p.value !== undefined && !p.onChange)}
              onChange={() => {
                setValue(o.value);
                fire(p.onChange, o.value);
              }}
            />
            <span>
              {o.label}
              {o.description && <span class="muted">{o.description}</span>}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
};

export const Slider = (p: { label: string; labelHidden?: boolean; value?: number; defaultValue?: number; min?: number; max?: number; step?: number; showValue?: boolean; disabled?: boolean; onChange?: (v: number) => unknown }): JSX.Element => {
  const [value, setValue] = useHeld(p.value, p.defaultValue ?? p.min ?? 0);
  return (
    <label class="o-field">
      <span class="o-row j-between">
        {!p.labelHidden && <span class="o-label">{p.label}</span>}
        {p.showValue && <span class="muted">{value}</span>}
      </span>
      <input
        type="range"
        aria-label={p.label}
        min={p.min ?? 0}
        max={p.max ?? 100}
        step={p.step ?? 1}
        value={value}
        disabled={p.disabled}
        onInput={(e) => {
          const next = Number(e.currentTarget.value);
          setValue(next);
          fire(p.onChange, next);
        }}
      />
    </label>
  );
};

interface TabProps extends Children {
  value: string;
  label: string;
  icon?: string;
  disabled?: boolean;
}
/** Drawn by its Tabs. */
export const Tab = (p: TabProps): JSX.Element => <>{p.children}</>;

export const Tabs = (p: Children & { label: string; value?: string; defaultValue?: string; onChange?: (v: string) => unknown }): JSX.Element => {
  const tabs = toChildArray(p.children).flatMap((c) => (typeof c === "object" ? [(c as VNode<TabProps>).props] : []));
  const [value, setValue] = useHeld(p.value, p.defaultValue ?? tabs.find((t) => !t.disabled)?.value ?? "");
  const now = tabs.find((t) => t.value === value) ?? tabs[0];
  const pick = (next: string): void => {
    setValue(next);
    fire(p.onChange, next);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    const open = tabs.filter((t) => !t.disabled);
    const at = open.findIndex((t) => t.value === now?.value);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: open.length - 1 }[e.key];
    if (to === undefined || !open.length) return;
    e.preventDefault();
    const list = e.currentTarget as HTMLElement;
    pick(open[(to + open.length) % open.length].value);
    requestAnimationFrame(() => list.querySelector<HTMLElement>("[aria-selected=true]")?.focus());
  };
  return (
    <div class="o-stack g-sm">
      <div class="o-tabs" role="tablist" aria-label={p.label} onKeyDown={onKeyDown}>
        {tabs.map((t) => (
          <button key={t.value} type="button" role="tab" aria-selected={t === now} tabIndex={t === now ? 0 : -1} disabled={t.disabled} onClick={() => pick(t.value)}>
            <Icon name={t.icon} />
            {t.label}
          </button>
        ))}
      </div>
      <div key={now?.value} role="tabpanel" class="o-stack g-sm">
        {now?.children}
      </div>
    </div>
  );
};

export const Collapsible = (p: Children & { title: string; description?: string; open?: boolean; defaultOpen?: boolean; disabled?: boolean; onChange?: (open: boolean) => unknown }): JSX.Element => {
  const [open, setOpen] = useHeld(p.open, p.defaultOpen ?? false);
  return (
    <div class={cls("o-fold", open && "open")}>
      <button
        type="button"
        aria-expanded={open}
        disabled={p.disabled}
        onClick={() => {
          setOpen(!open);
          fire(p.onChange, !open);
        }}
      >
        <Icon name="next" />
        <span class="o-li-text">
          <b>{p.title}</b>
          {p.description && <span class="muted">{p.description}</span>}
        </span>
      </button>
      {open && <div class="o-stack g-sm">{p.children}</div>}
    </div>
  );
};
