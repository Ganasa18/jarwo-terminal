// "Buat plugin": a folder with a working plugin of the parts that were
// picked, for the owner or an agent to go on with.
import { el } from "@shared/helpers/dom";
import { button } from "@shared/ui/atoms/button/button";
import type { PluginsHook, PluginsState } from "../../../hooks/use-plugins";
import { iconOf } from "../../plugin-icon";
import { box, line } from "./bits";

const PARTS: [part: string, icon: string, title: string, text: string][] = [
  ["panel", "blocks", "Panel", "Halaman sendiri di menu kiri"],
  ["mcp", "wrench", "Alat agen", "Kemampuan baru untuk semua agen"],
  ["worker", "bell", "Reaksi otomatis", "Jalan saat agen mulai atau selesai"],
  ["theme", "lightbulb", "Tema", "Warna aplikasi dan terminal"],
  ["icons", "file", "Ikon file", "Gambar di daftar file"],
];

const FILES: Record<string, string[]> = {
  panel: ["panel/index.html"],
  mcp: ["mcp/server.mjs"],
  worker: ["main.mjs"],
  theme: ["themes/main.json", "themes/terminal.json"],
  icons: ["icons/icons.json"],
};

/** The name as the folder has it. */
const slug = (name: string): string => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "plugin-saya";

function labelled(text: string, control: HTMLElement): HTMLElement {
  const l = el("label", "plg-field");
  l.append(el("span", "", text), control);
  return l;
}

export function createPage(hook: PluginsHook, s: PluginsState, agents: { id: string; name: string }[]): HTMLElement[] {
  const d = s.draft;
  const busy = s.busy.has("+");
  const back = button("‹ Kembali", hook.back);
  back.classList.add("ghost", "plg-back");

  const steps = el("div", "plg-steps");
  for (const [part, icon, title, text] of PARTS) {
    const on = d.parts.includes(part);
    const b = el("button", `plg-step${on ? " on" : ""}`);
    b.type = "button";
    b.setAttribute("aria-pressed", String(on));
    b.append(line(iconOf(icon), title, text));
    b.addEventListener("click", () => hook.draft({ parts: on ? d.parts.filter((p) => p !== part) : [...d.parts, part] }));
    steps.append(b);
  }

  const tree = el("pre", "plg-log no-i18n");
  const made = box("Yang akan dibuat", [
    tree,
    line(iconOf("refresh"), "Langsung dipakai", "Plugin terpasang dari foldernya. Ubah file, buka ulang panelnya, dan hasilnya terlihat"),
    line(iconOf("branch"), "Bagikan lewat Git", "Push ke repo tim, plugin muncul di Plugin saya tiap anggota"),
    line(iconOf("check"), "Formatnya sama dengan Orca", "Bisa dipakai di Jarwo dan Orca"),
  ]);

  const name = el("input", "vin no-i18n");
  name.value = d.name;
  name.maxLength = 60;
  const wish = el("textarea", "vin no-i18n");
  wish.value = d.wish;
  const at = el("input", "vin no-i18n");
  at.value = d.folder;
  at.readOnly = true;
  at.title = d.folder;
  const folder = el("div", "plg-add");
  folder.append(at, button("Pilih folder", hook.pickFolder, { disabled: busy }));
  const agent = el("select", "vsel no-i18n");
  agent.append(...agents.map((a) => new Option(a.name, a.id)));
  agent.value = agents.some((a) => a.id === d.agent) ? d.agent : (agents[0]?.id ?? "");
  agent.addEventListener("change", () => hook.typed({ agent: agent.value }));

  const plain = button("Buat kerangka saja", () => void hook.create(""));
  const withAgent = button(busy ? "Membuat…" : "Buat dengan agen", () => void hook.create(agent.value), { primary: true });
  const check = (): void => {
    const ok = !busy && !!name.value.trim() && !!d.folder && d.parts.length > 0;
    plain.disabled = !ok;
    withAgent.disabled = !ok || !agent.value || !wish.value.trim();
    const files = ["orca-plugin.json", ...d.parts.flatMap((p) => FILES[p] ?? []), "README.md"];
    tree.textContent = [`${slug(name.value)}/`, ...files.map((f) => `  ${f}`)].join("\n");
  };
  name.addEventListener("input", () => {
    hook.typed({ name: name.value });
    check();
  });
  wish.addEventListener("input", () => {
    hook.typed({ wish: wish.value });
    check();
  });
  check();

  const form = el("div", "plg-col");
  const acts = el("div", "plg-acts wide");
  acts.append(plain, ...(agents.length ? [withAgent] : []));
  form.append(labelled("Nama plugin", name), labelled("Disimpan di folder", folder));
  if (agents.length) form.append(labelled("Jelaskan yang kamu mau (untuk agen)", wish), labelled("Dikerjakan oleh", agent));
  form.append(acts);
  const two = el("div", "plg-two");
  two.append(form, made);
  return [back, steps, two];
}
