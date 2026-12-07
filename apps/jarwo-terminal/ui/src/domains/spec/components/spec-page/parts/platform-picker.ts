import { el } from "@shared/helpers/dom";

export const platforms = [
  ["web-responsive", "Web responsif (desktop + HP)"],
  ["web-desktop", "Web desktop"],
  ["desktop", "Aplikasi desktop"],
  ["mobile", "Mobile / HP"],
] as const;

export function platformSelect(value = ""): HTMLSelectElement {
  const select = el("select", "vsel sp-platform");
  const empty = el("option", "", "Pilih target platform…");
  empty.value = "";
  select.append(empty);
  for (const [key, label] of platforms) {
    const option = el("option", "", label);
    option.value = key;
    select.append(option);
  }
  select.value = value;
  select.required = true;
  return select;
}

export const platformLabel = (value: string) => platforms.find(([key]) => key === value)?.[1] ?? "Belum dipilih";
