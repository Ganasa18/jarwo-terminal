// Setelan (the gear): the settings that hold for the whole app, on one page.
// Umum › Bahasa; Agen & model › CLI di PC, Model & kunci; Kemampuan agen › Skill,
// MCP, HyperFrames, Hook, Hemat token; Keamanan › Safe Anything; Integrasi › Plugin; Desain ›
// Gaya desain. What a workspace runs with (executors, Model per
// tugas, QA) stays on the Orkestrasi page. The side list can be searched.
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { getLang, t } from "@shared/i18n";
import { dot, pill, type Tone } from "@shared/ui/atoms/pill/pill";
import { sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { cliCount, cliList, modelKeys, type AgentsCtx } from "@domains/agent/components/agents-page";
import { hooksPanel, mcpServersPanel, skillsPanel } from "@domains/agent/components/abilities";
import { safePanel, tokenTools } from "@domains/agent/components/token-tools";
import type { Session } from "@shared/api/types";
import { hyperframesPanel } from "@domains/production/components/hyperframes-page";
import { pluginPage } from "@domains/plugin/components/plugin-page";
import { useDesignStyles } from "../../hooks/use-design-styles";
import { languageSection } from "./parts/language";
import { stylesSection } from "./parts/styles-section";

export type SettingsSection = "bahasa" | "cli" | "model" | "skill" | "mcp" | "hyperframes" | "hook" | "hemat" | "aman" | "plugin" | "gaya";

/** Setelan's view, and a way to open it at one section. */
export interface SettingsPage extends View {
  select(section: SettingsSection): void;
}

interface Section {
  key: SettingsSection;
  group: string;
  label: string;
  /** Other words the side list's search finds it by. */
  words: string;
}

const SECTIONS: Section[] = [
  { key: "bahasa", group: "Umum", label: "Bahasa", words: "language english indonesia antarmuka interface instruksi" },
  { key: "cli", group: "Agen & model", label: "CLI di PC", words: "agen agent claude codex opencode pi login ctrl t pindai scan path" },
  { key: "model", group: "Agen & model", label: "Model & kunci", words: "jev key kunci api model lokal local ollama loopback" },
  { key: "skill", group: "Kemampuan agen", label: "Skill", words: "skill skills stitch ui craft github paket pack agen agent" },
  { key: "mcp", group: "Kemampuan agen", label: "MCP", words: "mcp server alat tools kanvas stitch context7 kunci key" },
  { key: "hyperframes", group: "Kemampuan agen", label: "HyperFrames", words: "video hyperframes render produksi iklan film storyboard ffmpeg" },
  { key: "hook", group: "Kemampuan agen", label: "Hook", words: "hook relay izinkan tolak status tab" },
  { key: "hemat", group: "Kemampuan agen", label: "Hemat token", words: "rtk ponytail token hemat irit saving biaya cost plugin" },
  { key: "aman", group: "Keamanan", label: "Safe Anything", words: "safe anything keamanan security scan pindai rahasia secret" },
  { key: "plugin", group: "Integrasi", label: "Plugin", words: "plugin orca tema theme ikon icon bahasa syntax tim team extension ekstensi" },
  { key: "gaya", group: "Desain", label: "Gaya desain", words: "style look tampilan design desain spec mix campur warna font" },
];
const SECTION_KEY = "jarwo.terminal.settings-section";

/** A page of the settings: its main area, and what to do when it is shown or left. */
interface Panel {
  main: HTMLElement;
  enter(): void;
  leave?(): void;
}

/** The right of a side row: a dot, then the state (its own node, so it is translated on its own). */
function trail([word, tone]: [string, Tone], prefix = ""): HTMLElement {
  const r = el("span", "r");
  r.append(dot(tone));
  if (prefix) r.append(`${prefix} `);
  r.append(el("span", "", word));
  return r;
}

/** `opened`: a session was started from here. */
export function settingsPage(store: Store, opened: (s: Session) => void): SettingsPage {
  const side = el("div");
  const host = el("div", "set-host");
  let saved: string;
  try {
    saved = localStorage.getItem(SECTION_KEY) ?? "";
  } catch {
    saved = "";
  }
  let section: SettingsSection = SECTIONS.find((s) => s.key === saved)?.key ?? "bahasa";
  let active = false;
  let query = "";

  // Side: the head and the search stay; the rows under them are drawn again.
  const head = el("div", "vh");
  head.append(el("span", "", "Setelan"));
  const search = el("input", "vin set-find");
  search.placeholder = "Cari setelan…";
  search.setAttribute("aria-label", "Cari setelan");
  search.addEventListener("input", () => {
    query = search.value.trim().toLowerCase();
    drawSide();
  });
  const rows = el("div", "set-side");
  side.append(head, search, rows);

  const ctx: AgentsCtx = { store, changed: () => drawSide() };
  const cli = cliList(ctx);
  const keys = modelKeys(ctx);
  const tokens = tokenTools(store, () => drawSide());
  const skills = skillsPanel(store, () => drawSide());
  const servers = mcpServersPanel(store, () => drawSide());
  const video = hyperframesPanel(store, () => drawSide());
  const hooks = hooksPanel(store, () => drawSide());
  const safe = safePanel(store);
  const plugins = pluginPage(store, () => drawSide(), opened);
  const styles = useDesignStyles(store.backend);

  const language = (): Panel => {
    const { root, body } = viewMain("Bahasa", "Bahasa antarmuka dan bahasa instruksi ke agen");
    const status = el("small", "set-saved", "Tersimpan otomatis");
    status.setAttribute("role", "status");
    root.querySelector(".vmh")!.append(status);
    const saved = (text: string) => {
      status.textContent = text;
      drawSide();
    };
    // Drawn on each visit: the language may have changed since.
    return { main: root, enter: () => body.replaceChildren(...languageSection(store, saved)) };
  };

  const agents = (part: typeof cli): Panel => {
    const { root, body } = viewMain("Agen", "CLI di PC ini dan kunci model yang dipakai Jarwo");
    body.classList.add("ag-body");
    body.append(part.el);
    return { main: root, enter: part.enter };
  };

  const looks = (): Panel => {
    const { root, body } = viewMain("Gaya desain", "Daftar gaya yang dipakai agen desain dan interview Spec");
    const vmh = root.querySelector<HTMLElement>(".vmh")!;
    let shown = false;
    const draw = () => {
      if (!shown) return;
      const s = styles.state.value;
      vmh.querySelector(".set-saved")?.remove();
      const status = s.error ? pill("gagal menyimpan", "warn") : s.saving ? pill("menyimpan…", "off") : s.saved ? pill("✓ tersimpan", "ok") : null;
      if (status) {
        status.classList.add("set-saved");
        vmh.append(status);
      }
      body.replaceChildren(...stylesSection(styles, s));
    };
    styles.state.subscribe(() => {
      draw();
      drawSide();
    });
    return {
      main: root,
      enter() {
        shown = true;
        draw();
      },
      leave() {
        shown = false;
      },
    };
  };

  const panels: Record<SettingsSection, Panel> = {
    bahasa: language(),
    cli: agents(cli),
    model: agents(keys),
    skill: skills,
    mcp: servers,
    hyperframes: video,
    hook: hooks,
    hemat: tokens,
    aman: safe,
    plugin: plugins,
    gaya: looks(),
  };

  function stateOf(key: SettingsSection): HTMLElement | string {
    if (key === "bahasa") return el("span", "r no-i18n", getLang() === "en" ? "English" : "Indonesia");
    if (key === "cli") return trail(cliCount(store.state.agents));
    if (key === "model") return trail(keys.word(), "Jev");
    if (key === "hemat") return trail(tokens.word());
    if (key === "skill") return el("span", "r", skills.word());
    if (key === "mcp") return el("span", "r", servers.word());
    if (key === "hyperframes") return el("span", "r", video.word());
    if (key === "hook") return el("span", "r", hooks.word());
    if (key === "plugin") {
      const n = plugins.count();
      return n === null ? "" : el("span", "r", `${n} terpasang`);
    }
    if (key === "gaya") {
      const c = styles.state.value.catalog;
      return c ? el("span", "r", `${c.styles.filter((e) => !e.hidden).length} gaya`) : "";
    }
    return "";
  }

  function drawSide(): void {
    if (!active) return;
    const found = SECTIONS.filter((s) => !query || [s.label, t(s.label), s.group, t(s.group), s.words].join(" ").toLowerCase().includes(query));
    const out: HTMLElement[] = [];
    let group = "";
    for (const s of found) {
      if (s.group !== group) out.push(sideSection((group = s.group)));
      out.push(sideRow(s.label, stateOf(s.key), s.key === section, () => select(s.key)));
    }
    if (!found.length) out.push(el("p", "none", "Tidak ada setelan yang cocok."));
    out.push(el("p", "set-side-note", "Setelan per workspace (agen eksekutor, Model per tugas, QA) ada di halaman Orkestrasi."));
    rows.replaceChildren(...out);
  }

  function show(): void {
    const panel = panels[section];
    host.replaceChildren(panel.main);
    panel.enter();
    drawSide();
  }

  function select(key: SettingsSection): void {
    if (active && key !== section) panels[section].leave?.();
    section = key;
    try {
      localStorage.setItem(SECTION_KEY, key);
    } catch {
      // Only the choice is lost.
    }
    if (active) show();
  }

  store.subscribe(() => drawSide());

  return {
    side,
    main: host,
    select,
    enter() {
      active = true;
      // The side list shows every section's state: Jev's, the token savers' and the looks' too.
      if (section !== "model") keys.enter();
      if (section !== "hemat") tokens.refresh();
      if (section !== "skill") skills.refresh();
      if (section !== "mcp") servers.refresh();
      if (section !== "hyperframes") video.refresh();
      if (section !== "hook") hooks.refresh();
      if (section !== "plugin") plugins.refresh();
      if (!styles.state.value.catalog) styles.enter();
      show();
    },
    leave() {
      panels[section].leave?.();
      active = false;
    },
  };
}
