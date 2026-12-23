// Setelan › MCP: every MCP server in the agents' configs, one switch each,
// for every agent ("Semua agen") or the one picked; jarwo-terminal is Jarwo's
// own. Backend: domains/agent/mcp_servers.rs (and mcp_install.rs for Jarwo's).
import type { Store } from "@app/state/store";
import { el } from "@shared/helpers/dom";
import { pill } from "@shared/ui/atoms/pill/pill";
import { toast } from "@shared/ui/organisms/toast/toast";
import type { McpServersStatus } from "../../api";
import { agentPicker } from "./agent-picker";
import { abilityRow, drawer, field, linkButton, where } from "./parts";

export interface McpServersPanel {
  main: HTMLElement;
  enter(): void;
  refresh(): void;
  word(): string;
}

const said = (e: unknown) => String(e).replace(/^Error:\s*/, "");

export function mcpServersPanel(store: Store, changed: () => void): McpServersPanel {
  const root = el("div", "vmain");
  const head = el("div", "vmh");
  head.dataset.drag = "";
  head.append(el("b", "", "MCP"), el("small", "", "Nyalakan atau matikan server, untuk semua agen atau satu agen"));
  const body = el("div", "vbody ab-body");
  root.append(head, body);

  let status: McpServersStatus | null = null;
  let failed = "";
  let agent = "";
  let query = "";
  let busy = false;

  const search = el("input", "vin ab-find");
  search.placeholder = "Cari MCP";
  search.setAttribute("aria-label", "Cari MCP");
  search.addEventListener("input", () => {
    query = search.value.trim().toLowerCase();
    draw();
  });
  const slot = el("span", "ab-slot");
  const add = el("button", "btn pri", "Tambah MCP");
  add.type = "button";
  add.addEventListener("click", () => openAdd());
  const bar = el("div", "ab-bar");
  bar.append(search, slot, el("span", "ab-fill"), add);
  const list = el("div", "ab-list");
  const note = el("p", "ab-note");

  const apply = (p: Promise<McpServersStatus>) => {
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

  function draw(): void {
    if (!status) {
      body.replaceChildren(el("p", "ab-note", failed || "Memeriksa…"));
      return;
    }
    if (bar.parentElement !== body) body.replaceChildren(bar, list, note);
    const s = status;
    const counts = (id: string) => s.servers.filter((v) => v.on.includes(id)).length;
    slot.replaceChildren(agentPicker(store, s.agents.map((a) => ({ id: a.id, name: a.name, note: `${counts(a.id)} nyala` })), agent, `${s.agents.length} agen`, (id) => {
      agent = id;
      draw();
    }));
    const picked = s.agents.find((a) => a.id === agent);
    list.replaceChildren();
    for (const v of s.servers.filter((v) => !query || v.name.toLowerCase().includes(query) || v.target.toLowerCase().includes(query))) {
      // Pi takes no server but Jarwo's.
      const can = (a: { any: boolean }) => v.builtin || a.any;
      const takers = s.agents.filter(can);
      const onFor = v.on.filter((id) => takers.some((a) => a.id === id)).length;
      const unsupported = !!picked && !can(picked);
      list.append(abilityRow({
        name: v.name,
        what: v.builtin ? "Kanvas, QA, Kanban dan review dari Jarwo" : v.target,
        whatIsUi: v.builtin,
        on: picked ? v.on.includes(picked.id) : onFor > 0,
        side: unsupported ? "Tidak didukung" : picked ? undefined : where(onFor, takers.length),
        tag: v.builtin ? pill("bawaan Jarwo", "info") : undefined,
        extra: v.builtin ? undefined : linkButton("Hapus", () => {
          if (window.confirm(`Hapus ${v.name} dari semua agen?`)) apply(store.backend.mcpServerRemove(v.name));
        }),
        disabled: busy || unsupported,
        change: (next) => apply(store.backend.mcpServerSet(v.name, agent || null, next)),
      }));
    }
    if (!list.childElementCount) list.append(el("p", "ab-empty", "Tidak ada server yang cocok."));
    note.textContent = picked ? `Hanya untuk ${picked.name}. Berlaku untuk sesi baru.` : "Berlaku untuk sesi baru.";
  }

  function openAdd(): void {
    const d = drawer("Tambah MCP", () => {});
    const name = el("input", "vin");
    name.placeholder = "stitch";
    const target = el("input", "vin");
    target.placeholder = "https://… atau npx -y paket-mcp";
    const key = el("input", "vin");
    key.type = "password";
    key.autocomplete = "off";
    const error = el("p", "err");
    d.body.append(
      field("Nama", name),
      field("Alamat atau perintah", target),
      field("Kunci API (bila perlu)", key, "Tulis Header: nilai, atau kuncinya saja (dikirim sebagai Bearer). Disimpan aman di Windows dan dipakai sesi yang dibuka di Jarwo; tidak ditulis ke config atau repo."),
      error,
    );
    const cancel = el("button", "btn ghost", "Batal");
    cancel.type = "button";
    cancel.addEventListener("click", d.close);
    const ok = el("button", "btn pri", "Tambah");
    ok.type = "button";
    ok.addEventListener("click", () => {
      ok.disabled = true;
      ok.textContent = "Menambah…";
      error.textContent = "";
      void store.backend.mcpServerAdd(name.value.trim(), target.value.trim(), key.value).then(
        (s) => {
          status = s;
          for (const e of s.errors) toast(e);
          d.close();
          draw();
          changed();
        },
        (e) => {
          error.textContent = said(e);
          ok.disabled = false;
          ok.textContent = "Tambah";
        },
      );
    });
    d.foot.append(cancel, ok);
    name.focus();
  }

  const refresh = () => {
    if (busy) return;
    void store.backend.mcpServers().then(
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
      const on = status.servers.filter((v) => v.on.length).length;
      return on ? `${on} nyala` : "mati";
    },
  };
}
