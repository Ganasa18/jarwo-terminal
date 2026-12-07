// MCP: the tools Jarwo Terminal gives the agents, and the hook relay. For now one server, jarwo-terminal
// (jarwo-terminal-hook mcp-design: the agent draws on the canvas), put into Claude Code, Codex, OpenCode and Pi (domains/agent/mcp_install.rs);
// what will be done is shown before it runs. Other MCP servers come with Tahap 3.
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import type { HooksPlan, HooksStatus, McpStatus } from "@shared/api/types";
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { pill } from "@shared/ui/atoms/pill/pill";
import { sideHead, sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { tile } from "@shared/ui/molecules/tile/tile";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { toast } from "@shared/ui/organisms/toast/toast";

const TOOLS: [string, string][] = [
  ["kanvas_baca", "Isi desain di Kanvas: layar, komponen, warna; satu layar sebagai markup."],
  ["kanvas_tulis", "Ubah desain: token, komponen, layar. Satu batch = satu undo, semua atau tidak sama sekali."],
  ["kanvas_lihat", "Gambar satu layar, terang atau gelap."],
  ["kanvas_ekspor", "Tulis desain ke jarwo-export/: satu HTML atau React."],
  ["tampilkan_desain", "Layar sebagai gambar untuk pemilik, juga di HP."],
];

export function mcpView(store: Store): View {
  const side = el("div");
  const { root, body } = viewMain("MCP", "Alat dari Jarwo Terminal untuk agen di PC ini");
  let status: McpStatus | null = null;
  let busy = "";
  let confirm = "";
  let hooks: HooksStatus | null = null;
  let plan: HooksPlan | null = null;

  const hookRows = (): HTMLElement[] => {
    const rows: HTMLElement[] = [];
    for (const a of hooks?.agents ?? []) {
      const row = el("div", "minst");
      row.append(badge(store.agent(a.id), true), el("span", "", a.name), el("code", "", a.file));
      const right = el("span", "r");
      if (a.error) right.append(pill("tidak terbaca", "off"));
      else {
        if (a.installed) right.append(pill("terpasang", "ok"));
        const shown = plan?.agent === a.id;
        const b = el("button", `btn${a.installed ? " ghost" : " pri"}`, busy === `hook:${a.id}` ? "…" : shown ? "Tulis" : a.installed ? "Lepas" : "Pasang");
        b.type = "button";
        b.disabled = !!busy || (!a.installed && !hooks?.relay_ready);
        b.addEventListener("click", () => {
          busy = `hook:${a.id}`;
          draw();
          // First click shows the diff; the second writes exactly that (after a backup).
          const step = shown && plan
            ? store.backend.hooksApply(a.id, plan.install, plan.fingerprint).then(async (backup) => {
                toast(`${a.name}: hook ${plan?.install ? "terpasang" : "dilepas"}${backup ? ` · cadangan ${backup}` : ""}`);
                plan = null;
                hooks = await store.backend.hooksStatus();
              })
            : store.backend.hooksPreview(a.id, !a.installed).then((p) => { plan = p; });
          void step.catch((e) => { plan = null; toast(String(e)); }).finally(() => { busy = ""; draw(); });
        });
        right.append(b);
      }
      row.append(right);
      rows.push(row);
      if (a.error) rows.push(el("p", "err", a.error));
      if (plan?.agent === a.id) rows.push(el("p", "", `Perubahan di ${plan.preview.path} (+${plan.preview.added} −${plan.preview.removed}):`), el("pre", "vpre", plan.preview.diff));
    }
    if (hooks && !hooks.relay_ready) rows.push(el("p", "err", `jarwo-terminal-hook.exe belum ada di ${hooks.relay} — jalankan scripts/build-windows.ps1 dulu.`));
    rows.push(el("p", "", "Status tab (kerja / menunggu / selesai) dan Izinkan / Tolak di Chat datang dari hook ini. Hook lain di file itu tidak disentuh."));
    return rows;
  };

  const draw = () => {
    const on = status?.targets.filter((t) => t.installed).length ?? 0;
    side.replaceChildren(
      sideHead("MCP"),
      sideSection("Dari Jarwo Terminal"),
      sideRow("jarwo-terminal", `${on ? "●" : "○"} 7 alat`, true),
      sideSection("Server lain"),
      el("p", "none", "github, filesystem, dll. menyusul di Tahap 3."),
    );
    const tools = TOOLS.map(([name, text]) => {
      const row = el("div", "mtool");
      row.append(el("b", "", name), el("span", "", text));
      return row;
    });
    const targets: HTMLElement[] = [];
    for (const t of status?.targets ?? []) {
      const row = el("div", "minst");
      const agent = store.agent(t.agent);
      row.append(badge(agent, true), el("span", "", t.name), el("code", "", t.config));
      const right = el("span", "r");
      if (!t.found) right.append(pill("tidak ada di PC", "off"));
      else {
        if (t.installed) right.append(pill("terpasang", "ok"));
        const b = el("button", `btn${t.installed ? " ghost" : " pri"}`, busy === t.agent ? "…" : confirm === t.agent ? "Jalankan" : t.installed ? "Lepas" : "Pasang");
        b.type = "button";
        b.disabled = !!busy || (!t.installed && !status?.relay);
        b.addEventListener("click", () => {
          // First click shows the command; the second runs it.
          if (confirm !== t.agent) {
            confirm = t.agent;
            return draw();
          }
          busy = t.agent;
          confirm = "";
          draw();
          void store.backend.mcpInstall(t.agent, !t.installed).then(
            (s) => {
              status = s;
              toast(`${t.name}: jarwo-terminal ${t.installed ? "dilepas" : "terpasang"} — berlaku untuk sesi baru.`);
            },
            (e) => toast(String(e)),
          ).finally(() => {
            busy = "";
            draw();
          });
        });
        right.append(b);
      }
      row.append(right);
      targets.push(row);
      if (confirm === t.agent) {
        const cmd = el("pre", "vpre", t.installed ? t.remove : t.add);
        targets.push(el("p", "", "Perintah yang akan dijalankan (CLI-nya sendiri yang mengubah config):"), cmd);
      }
    }
    if (status && !status.relay) targets.push(el("p", "err", `jarwo-terminal-hook.exe belum ada di ${status.relay_path} — jalankan scripts/build-windows.ps1 dulu.`));
    targets.push(el("p", "", "Berlaku untuk sesi baru. Sesi yang sudah jalan: tutup lalu Lanjutkan."));
    body.replaceChildren(
      tile("jarwo-terminal · agen melihat halaman yang dibuatnya", tools, pill("hanya membaca", "info")),
      tile("Terpasang di CLI", targets),
      tile("Hook agen · Claude Code dan Codex", hookRows()),
      tile("Batas", "Hanya halaman di folder workspace sesi itu (terdaftar di Jarwo Terminal) · tidak bisa klik, mengetik, atau membuka alamat lain · paling sering 1 render per 2 detik · dirender di PC ini (Edge headless), tanpa layanan luar · Jarwo Terminal mati = alat menjawab \"Jarwo Terminal tidak aktif\" dan agen tetap bekerja."),
    );
  };

  return {
    side,
    main: root,
    enter() {
      draw();
      void store.backend.mcpStatus().then((s) => {
        status = s;
        draw();
      }, (e) => toast(String(e)));
      void store.backend.hooksStatus().then((h) => {
        hooks = h;
        draw();
      }, (e) => toast(String(e)));
    },
    leave() {
      confirm = "";
      plan = null;
    },
  };
}
