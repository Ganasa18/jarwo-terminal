// Setelan › Skill: every skill of the CLIs that have them, one switch each,
// for every agent ("Semua agen") or the one picked. Skills from GitHub come
// in packs, switched together. Backend: domains/agent/skills.rs.
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { toast } from "@shared/ui/organisms/toast/toast";
import type { SkillItem, SkillsFound, SkillsStatus } from "../../api";
import { agentPicker } from "./agent-picker";
import { abilityRow, drawer, field, groupHead, linkButton, where } from "./parts";

export interface SkillsPanel {
  main: HTMLElement;
  enter(): void;
  refresh(): void;
  /** For the side list: how many are on. */
  word(): string;
}

const said = (e: unknown) => String(e).replace(/^Error:\s*/, "");
/** "github.com/owner/repo" for a link; a folder as given. */
const shownUrl = (url: string) => url.replace(/^https?:\/\//, "").replace(/\.git$/, "");

export function skillsPanel(store: Store, changed: () => void): SkillsPanel {
  const root = el("div", "vmain");
  const head = el("div", "vmh");
  head.dataset.drag = "";
  head.append(el("b", "", "Skill"), el("small", "", "Nyalakan atau matikan skill, untuk semua agen atau satu agen"));
  const body = el("div", "vbody ab-body");
  root.append(head, body);

  let status: SkillsStatus | null = null;
  let failed = "";
  let agent = "";
  let query = "";
  let busy = false;

  const search = el("input", "vin ab-find");
  search.placeholder = "Cari skill";
  search.setAttribute("aria-label", "Cari skill");
  search.addEventListener("input", () => {
    query = search.value.trim().toLowerCase();
    draw();
  });

  const slot = el("span", "ab-slot");
  const add = el("button", "btn pri", "Tambah skill");
  add.type = "button";
  add.addEventListener("click", () => openAdd());
  const bar = el("div", "ab-bar");
  bar.append(search, slot, el("span", "ab-fill"), add);
  const list = el("div", "ab-list");
  const note = el("p", "ab-note");

  const apply = (p: Promise<SkillsStatus>) => {
    busy = true;
    draw();
    void p.then(
      (s) => {
        status = s;
        for (const e of s.errors) toast(e);
      },
      (e) => toast(said(e)),
    ).finally(() => {
      busy = false;
      draw();
      changed();
    });
  };

  /** A row's skills on for `id`: all of them for a pack. */
  const isOn = (skills: SkillItem[], id: string) => skills.some((s) => s.on.includes(id));
  const agentsOn = (skills: SkillItem[]) => (status?.agents ?? []).filter((a) => isOn(skills, a.id)).length;

  const row = (name: string, what: string, skills: SkillItem[], count = ""): HTMLElement => {
    const n = status!.agents.length;
    const on = agent ? isOn(skills, agent) : agentsOn(skills) > 0;
    return abilityRow({
      name,
      what,
      count,
      on,
      side: agent ? undefined : where(agentsOn(skills), n),
      disabled: busy,
      change: (next) => apply(store.backend.skillSet(skills.map((s) => s.name), agent || null, next)),
    });
  };

  const matches = (s: SkillItem) => !query || s.name.toLowerCase().includes(query) || s.description.toLowerCase().includes(query) || s.pack.toLowerCase().includes(query);

  function draw(): void {
    if (!status) {
      body.replaceChildren(el("p", "ab-note", failed || "Memeriksa…"));
      return;
    }
    if (bar.parentElement !== body) body.replaceChildren(bar, list, note);
    const s = status;
    const counts = (id: string) => s.skills.filter((k) => k.on.includes(id)).length;
    const picker = agentPicker(store, s.agents.map((a) => ({ id: a.id, name: a.name, note: `${counts(a.id)} nyala` })), agent, `${s.agents.length} agen`, (id) => {
      agent = id;
      draw();
    });
    slot.replaceChildren(picker);

    list.replaceChildren();
    const local = s.skills.filter((k) => !k.source && matches(k));
    if (local.length) {
      list.append(groupHead("Di PC ini"));
      for (const k of local) list.append(row(k.name, k.description, [k]));
    }
    for (const src of s.sources) {
      const packs = src.packs
        .map((p) => ({ p, skills: s.skills.filter((k) => k.source === src.id && k.pack === p.name) }))
        .filter(({ p, skills }) => skills.length && (!query || p.name.toLowerCase().includes(query) || skills.some(matches)));
      if (!packs.length) continue;
      list.append(groupHead(src.id, shownUrl(src.url), linkButton("Lepas", () => removeSource(src.id))));
      for (const { p, skills } of packs) {
        list.append(row(p.name, p.description, skills, `${skills.length} skill`));
      }
    }
    if (!list.childElementCount) list.append(el("p", "ab-empty", query ? "Tidak ada skill yang cocok." : "Belum ada skill. Tambah dari GitHub atau folder di PC."));
    note.textContent = agent
      ? `Hanya untuk ${s.agents.find((a) => a.id === agent)?.name ?? agent}. Berlaku untuk sesi baru.`
      : "Di Semua agen, satu tombol menyalakan atau mematikan skill itu di setiap agen.";
  }

  function removeSource(id: string): void {
    if (!window.confirm(`Lepas semua skill dari ${id}? Skill itu dihapus dari setiap agen.`)) return;
    apply(store.backend.skillSourceRemove(id));
  }

  function openAdd(): void {
    const d = drawer("Tambah skill", () => {});
    const input = el("input", "vin");
    input.placeholder = "https://github.com/… atau D:\\skills";
    const check = el("button", "btn", "Periksa");
    check.type = "button";
    const line = el("div", "ab-line");
    line.append(input, check);
    const found = el("div", "ab-found");
    const cancel = el("button", "btn ghost", "Batal");
    cancel.type = "button";
    cancel.addEventListener("click", d.close);
    const install = el("button", "btn pri", "Pasang");
    install.type = "button";
    install.disabled = true;
    d.body.append(field("Link GitHub atau folder di PC", line), found);
    d.foot.append(cancel, install);
    let result: SkillsFound | null = null;
    const chosen = new Set<string>();

    const drawFound = () => {
      install.disabled = !result || !chosen.size;
      if (!result) return;
      const box = el("div", "ab-box");
      for (const p of result.packs) {
        const item = el("label", "ab-pk");
        const cb = el("input");
        cb.type = "checkbox";
        cb.checked = chosen.has(p.name);
        cb.addEventListener("change", () => {
          if (cb.checked) chosen.add(p.name);
          else chosen.delete(p.name);
          drawFound();
        });
        const words = el("span", "");
        const what = el("small", "");
        what.append(el("span", "", `${p.skills.length} skill`));
        if (p.description) what.append(" · ", el("span", "no-i18n", p.description));
        words.append(el("b", "no-i18n", p.name), what);
        item.append(cb, words);
        box.append(item);
      }
      found.replaceChildren(field("Pilih yang dipasang", box, "Langsung nyala di semua agen. Atur per agen lewat pilihan agen di halaman Skill."));
    };

    const runCheck = () => {
      const source = input.value.trim();
      if (!source) return input.focus();
      check.disabled = true;
      check.textContent = "Memeriksa…";
      result = null;
      found.replaceChildren();
      drawFound();
      void store.backend.skillCheck(source).then(
        (r) => {
          result = r;
          chosen.clear();
          for (const p of r.packs) chosen.add(p.name);
          drawFound();
        },
        (e) => found.replaceChildren(el("p", "err", said(e))),
      ).finally(() => {
        check.disabled = false;
        check.textContent = "Periksa";
      });
    };
    check.addEventListener("click", runCheck);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") runCheck();
    });
    install.addEventListener("click", () => {
      if (!result) return;
      install.disabled = true;
      install.textContent = "Memasang…";
      void store.backend.skillInstall(result.url, [...chosen]).then(
        (s) => {
          status = s;
          for (const e of s.errors) toast(e);
          d.close();
          draw();
          changed();
        },
        (e) => {
          found.append(el("p", "err", said(e)));
          install.disabled = false;
          install.textContent = "Pasang";
        },
      );
    });
    input.focus();
  }

  const refresh = () => {
    if (busy) return;
    void store.backend.skills().then(
      (s) => {
        status = s;
        failed = "";
      },
      (e) => (failed = said(e)),
    ).finally(() => {
      draw();
      changed();
    });
  };

  return {
    main: root,
    enter() {
      draw();
      refresh();
    },
    refresh,
    word() {
      if (!status) return "";
      const on = status.skills.filter((k) => k.on.length).length;
      return on ? `${on} nyala` : "mati";
    },
  };
}
