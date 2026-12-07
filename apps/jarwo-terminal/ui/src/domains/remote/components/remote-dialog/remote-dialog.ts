// "Remote HP": the phone link. A session server on this PC's loopback,
// reached from anywhere through `tailscale serve` (tailnet only), and the
// phones paired to it. Works without the Orange Pi.
import qrcode from "qrcode-generator";
import type { RemoteStatus } from "../../api";
import { ago } from "@shared/helpers/time";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { Modal } from "@shared/ui/organisms/modal/modal";
import type { Store } from "@app/state/store";

export function openRemote(modal: Modal, store: Store): void {
  const backend = store.backend;
  const box = el("div", "dlg rm-dlg");
  const head = el("div", "dh");
  const titles = el("div", "");
  titles.append(el("b", "", "Remote HP"), el("small", "", "Pantau dan kendalikan sesi dari HP, dari mana saja, lewat Tailscale — tanpa Orange Pi"));
  head.append(icon(ICONS.phone, "icon big"), titles);
  const body = el("div", "rm-body");
  const foot = el("div", "df");
  const close = el("button", "btn ghost", "Tutup");
  close.type = "button";
  close.addEventListener("click", () => modal.close());
  foot.append(el("span", "sp", "Server hanya di 127.0.0.1; HP masuk lewat tailscale serve (bukan funnel)."), close);
  box.append(head, body, foot);
  let pairing: { code: string; until_ms: number } | null = null;
  let busy = false;

  const act = (label: string, run: () => Promise<RemoteStatus | void>, primary = false) => {
    const b = el("button", `btn${primary ? " pri" : ""}`, label);
    b.type = "button";
    b.disabled = busy;
    b.addEventListener("click", () => {
      busy = true;
      void run().then(
        (s) => {
          busy = false;
          if (s) draw(s);
          else void backend.remoteStatus().then(draw);
        },
        (e) => {
          busy = false;
          void backend.remoteStatus().then((s) => draw(s, String(e)));
        },
      );
    });
    return b;
  };

  const draw = (s: RemoteStatus, error = "") => {
    const rows: HTMLElement[] = [];
    // 1. The server on this PC.
    const server = el("div", "rm-row");
    server.append(
      step(1, "Server sesi di PC", s.running ? `jalan di 127.0.0.1:${s.port}` : s.enabled ? "dinyalakan, belum jalan" : "mati"),
      act(s.enabled ? "Matikan" : "Nyalakan", () => backend.remoteEnable(!s.enabled), !s.enabled),
    );
    rows.push(server);
    // 2. Tailscale: this PC's tailnet name, and the forward to our port.
    const ts = el("div", "rm-row");
    const t = s.tailscale;
    if (!t.installed) {
      ts.append(step(2, "Tailscale", "belum terpasang — pasang Tailscale di PC dan HP, login dengan akun yang sama"));
    } else {
      ts.append(
        step(2, "Tailscale serve", t.error || (t.serving ? `${t.https_url} → 127.0.0.1:${s.port}` : t.https_url ? `belum diteruskan · ${t.https_url}` : "Tailscale belum login")),
        act(t.serving ? "Hentikan" : "Aktifkan", () => backend.remoteServe(!t.serving), !t.serving && s.running),
      );
    }
    rows.push(ts);
    // 3. Pairing a phone.
    const pair = el("div", "rm-row");
    pair.append(
      step(3, "Pasangkan HP", "kode sekali pakai, berlaku 10 menit"),
      act(pairing ? "Kode baru" : "Buat kode", async () => {
        pairing = await backend.remotePair();
      }),
    );
    rows.push(pair);
    if (pairing && pairing.until_ms > Date.now()) {
      const url = t.https_url ? `${t.https_url.replace(/^https:/, "wss:")}/` : `ws://127.0.0.1:${s.port}/`;
      const card = el("div", "rm-pair");
      card.append(qr(JSON.stringify({ app: "jarwo-terminal", url, code: pairing.code })));
      const info = el("div", "rm-pinfo");
      info.append(el("small", "", "Di app Jarwo (HP): Pasangkan PC → pindai QR, atau ketik:"), el("b", "rm-code", pairing.code.replace(/(\d{4})(\d{4})/, "$1 $2")), el("small", "", url));
      card.append(info);
      rows.push(card);
    }
    // Paired phones.
    rows.push(el("div", "sec", `HP terpasang · ${s.devices.length}`));
    if (!s.devices.length) rows.push(el("p", "none", "Belum ada."));
    for (const d of s.devices) {
      const r = el("div", "rm-dev");
      r.append(icon(ICONS.phone), el("span", "", d.name), el("small", "", `${d.login || "—"} · terakhir ${ago(d.last_ms)}`), act("Cabut", () => backend.remoteRemove(d.id)));
      rows.push(r);
    }
    if (error) rows.push(el("p", "err", error));
    body.replaceChildren(...rows);
  };

  modal.open(box);
  body.append(el("p", "none", "Memeriksa…"));
  void backend.remoteStatus().then((s) => draw(s), (e) => body.replaceChildren(el("p", "err", String(e))));
}

function step(n: number, title: string, detail: string): HTMLElement {
  const s = el("div", "rm-step");
  s.append(el("span", "rm-n", String(n)));
  const t = el("div", "");
  t.append(el("b", "", title), el("small", "", detail));
  s.append(t);
  return s;
}

/** The pairing QR, drawn as SVG cells (no HTML strings). */
function qr(text: string): SVGSVGElement {
  const code = qrcode(0, "M");
  code.addData(text);
  code.make();
  const n = code.getModuleCount();
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `-2 -2 ${n + 4} ${n + 4}`);
  svg.setAttribute("class", "rm-qr");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "QR pairing");
  const bg = document.createElementNS(ns, "rect");
  bg.setAttribute("x", "-2");
  bg.setAttribute("y", "-2");
  bg.setAttribute("width", String(n + 4));
  bg.setAttribute("height", String(n + 4));
  bg.setAttribute("fill", "#fff");
  svg.append(bg);
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", d);
  path.setAttribute("fill", "#000");
  svg.append(path);
  return svg;
}
