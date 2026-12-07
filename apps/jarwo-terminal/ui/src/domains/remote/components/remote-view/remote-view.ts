// Remote: the machines on the owner's tailnet, listed by Tailscale itself
// (no host, port or key typed in). A session on one is `tailscale ssh` in a
// tab like any local one; Tailscale SSH does the login. The phone link
// (Jarwo Mobile through `tailscale serve`) is set up from here too.
import { el } from "@shared/helpers/dom";
import type { Machine, Session, Tailnet } from "@shared/api/types";
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { dot, pill } from "@shared/ui/atoms/pill/pill";
import { sideHead, sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { tile } from "@shared/ui/molecules/tile/tile";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";

const USER_KEY = "jarwo.terminal.ssh-user";

interface RemoteActions {
  /** Pane size for the new session. */
  size(): { cols: number; rows: number };
  /** Show the new session in Sesi. */
  opened(session: Session): void;
  phone(): void;
  toast(text: string): void;
}

function users(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function remoteView(store: Store, actions: RemoteActions): View {
  const side = el("div");
  const { root, body } = viewMain("Remote", "Mesin di tailnet-mu — dari tailscale status, tanpa daftar manual");
  let net: Tailnet | null = null;
  let picked = "";
  let active = false;
  let timer = 0;

  const kind = (m: Machine) => (m.this ? "PC ini" : /android|ios/i.test(m.os) ? "HP" : m.os || "mesin");

  const draw = () => {
    const machines = net?.machines ?? [];
    const others = machines.filter((m) => !m.this);
    if (!picked || !machines.some((m) => m.dns === picked)) picked = (others.find((m) => m.online && m.ssh) ?? others[0] ?? machines[0])?.dns ?? "";
    side.replaceChildren(
      sideHead("Remote · Tailscale", { label: "⟳", title: "Muat ulang daftar", run: () => void load() }),
      sideSection("Tailnet"),
      ...machines.map((m) => sideRow(m.name, (() => {
        const r = el("span", "r");
        r.append(dot(m.online ? "ok" : "off"), document.createTextNode(` ${kind(m)}`));
        return r;
      })(), m.dns === picked, () => {
        picked = m.dns;
        draw();
      })),
    );
    if (!net) {
      body.replaceChildren(el("p", "none", "Membaca tailnet…"));
      return;
    }
    if (!net.installed) {
      body.replaceChildren(tile("Tailscale belum terpasang", "Pasang Tailscale di PC ini dan login ke tailnet yang sama dengan mesin lain."));
      return;
    }
    if (net.error) {
      body.replaceChildren(tile("Tailscale tidak menjawab", net.error, pill("galat", "warn")));
      return;
    }
    const m = machines.find((x) => x.dns === picked);
    body.replaceChildren(...(m ? [machineTile(m)] : []), phoneTile(), el("p", "vnote", "Mesin baru di tailnet muncul sendiri; yang offline muncul lagi saat online."));
  };

  const machineTile = (m: Machine): HTMLElement => {
    const state = m.this ? pill("PC ini", "info") : m.online ? pill("online", "ok") : pill("offline", "off");
    const lines = [el("p", "", `${m.dns} · ${m.ip} · ${m.os}`)];
    if (m.this) {
      lines.push(el("p", "", "Sesi di PC ini ada di Sesi. Mesin lain di tailnet bisa membuka sesi ke sini lewat Tailscale SSH bila diaktifkan."));
      return tile(m.name, lines, state);
    }
    if (!m.online) {
      lines.push(el("p", "", m.last_seen ? `Terakhir terlihat ${new Date(m.last_seen).toLocaleString("id-ID")}.` : "Sedang offline."));
      return tile(m.name, lines, state);
    }
    if (!m.ssh) {
      lines.push(el("p", "", "Tailscale SSH belum aktif di mesin ini. Jalankan 'tailscale set --ssh' di sana, lalu muat ulang."));
      return tile(m.name, lines, state);
    }
    const row = el("div", "vacts");
    const user = el("input", "vin");
    user.placeholder = "user (opsional)";
    user.value = users()[m.dns] ?? "";
    user.title = "Nama login di mesin itu; kosong = nama user Windows-mu";
    user.spellcheck = false;
    const open = el("button", "btn pri", "Buka sesi di sini");
    open.type = "button";
    open.addEventListener("click", () => {
      const name = user.value.trim();
      const saved = users();
      if (name) saved[m.dns] = name;
      else delete saved[m.dns];
      try {
        localStorage.setItem(USER_KEY, JSON.stringify(saved));
      } catch {
        // Typed again next time.
      }
      const { cols, rows } = actions.size();
      open.disabled = true;
      void store.backend.sshOpen(name ? `${name}@${m.dns}` : m.dns, cols, rows).then(
        (s) => actions.opened(s),
        (e) => actions.toast(String(e)),
      ).finally(() => (open.disabled = false));
    });
    row.append(user, open);
    lines.push(el("p", "", "Tailscale SSH aktif — login oleh Tailscale, tanpa kunci atau password di Jarwo Terminal. Sesi tampil sebagai tab seperti sesi lokal."), row);
    return tile(m.name, lines, state);
  };

  const phoneTile = (): HTMLElement => {
    const manage = el("button", "btn", "Atur HP…");
    manage.type = "button";
    manage.addEventListener("click", actions.phone);
    const box = el("div", "vacts");
    box.append(manage);
    const t = tile("HP · Jarwo Mobile", [el("p", "", "Server sesi Jarwo di 127.0.0.1, dibuka ke tailnet lewat tailscale serve (bukan funnel). Pasangkan HP dengan kode."), box]);
    void store.backend.remoteStatus().then((s) => {
      const on = s.enabled && s.running;
      t.querySelector(".h")!.append(pill(on ? (s.tailscale.serving ? "aktif" : "lokal saja") : "mati", on && s.tailscale.serving ? "ok" : on ? "warn" : "off"));
      t.querySelector("p")!.textContent += ` · ${s.devices.length} HP dipasangkan`;
    }, () => undefined);
    return t;
  };

  const load = () => store.backend.tailnet().then((t) => {
    net = t;
    if (active) draw();
  }, (e) => {
    net = { installed: true, machines: [], error: String(e) };
    if (active) draw();
  });

  return {
    side,
    main: root,
    enter() {
      active = true;
      draw();
      void load();
      // Machines come and go: the list follows while the view is open.
      timer = window.setInterval(() => void load(), 20_000);
    },
    leave() {
      active = false;
      window.clearInterval(timer);
    },
  };
}
