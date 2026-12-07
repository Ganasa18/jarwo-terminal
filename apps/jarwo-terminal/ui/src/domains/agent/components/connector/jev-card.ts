// Jev in Connector: TypeSafe's quick decision model, which a design agent asks
// through jev_putuskan. Its API key is typed here once, kept encrypted on this
// PC (domains/jev, Windows DPAPI) and never shown again.
import type { JevStatus } from "../../api";
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n/index";
import type { Store } from "@app/state/store";
import { pill, type Tone } from "@shared/ui/atoms/pill/pill";

const STATUS: Record<string, [string, Tone, string]> = {
  connected: ["terhubung", "ok", "Uji terakhir berhasil."],
  invalid_key: ["key ditolak", "warn", "TypeSafe menolak key ini. Periksa lalu simpan key yang benar."],
  rate_limited: ["kena batas", "warn", "TypeSafe sedang membatasi permintaan. Coba lagi sebentar lagi."],
  network_error: ["tidak terjangkau", "warn", "api.typesafe.ai tidak bisa dihubungi dari PC ini."],
  provider_error: ["galat layanan", "warn", "TypeSafe membalas dengan galat. Coba uji lagi nanti."],
};

export function jevWords(s: JevStatus | null): [string, Tone] {
  if (!s) return ["memeriksa", "off"];
  if (!s.has_key) return ["belum ada key", "off"];
  const known = STATUS[s.status];
  return known ? [known[0], known[1]] : ["belum diuji", "info"];
}

const num = (n: number) => n.toLocaleString("id-ID");

/** The Jev card; made once so typing survives the page redrawing around it. */
export function jevCard(store: Store, onStatus: (s: JevStatus) => void): { el: HTMLElement; refresh(): void } {
  const box = el("section", "jev-card tile");
  let status: JevStatus | null = null;
  let busy = false;
  let message = "";
  let failed = false;

  const key = el("input", "vin");
  key.type = "password";
  key.autocomplete = "off";
  key.spellcheck = false;
  key.setAttribute("aria-label", "API key Jev");
  const cap = el("input", "vin jev-cap");
  cap.type = "number";
  cap.min = "1000";
  cap.step = "1000";
  cap.setAttribute("aria-label", "Batas token per hari");

  const act = async (work: () => Promise<JevStatus>, done: (s: JevStatus) => string) => {
    if (busy) return;
    busy = true;
    message = "";
    draw();
    try {
      status = await work();
      message = done(status);
      failed = false;
      onStatus(status);
    } catch (e) {
      message = String(e).replace(/^Error:\s*/, "");
      failed = true;
    } finally {
      busy = false;
      draw();
    }
  };

  const button = (text: string, run: () => void, cls = "btn") => {
    const b = el("button", cls, text);
    b.type = "button";
    b.disabled = busy;
    b.addEventListener("click", run);
    return b;
  };

  const save = () => {
    const value = key.value.trim();
    if (!value) {
      message = "Tempel API key dari TypeSafe dulu.";
      failed = true;
      return draw();
    }
    void act(() => store.backend.jevSaveKey(value), () => {
      key.value = "";
      return "Key tersimpan terenkripsi. Uji koneksi untuk memastikan key-nya diterima.";
    });
  };
  key.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });

  function draw(): void {
    const [word, tone] = jevWords(status);
    const head = el("div", "h");
    head.append(el("span", "", "Jev · TypeSafe"), pill(word, tone));
    const intro = el("p", "", "Model keputusan cepat untuk agen desain (jev_putuskan): memilih satu dari beberapa pilihan saat permintaan kurang jelas. Key disimpan terenkripsi di PC ini dan tidak pernah ditampilkan lagi.");

    key.placeholder = status?.has_key ? "Key tersimpan · tempel key baru untuk mengganti" : "Tempel API key dari TypeSafe";
    key.disabled = busy;
    const keyRow = el("div", "jev-row");
    keyRow.append(key, button(status?.has_key ? "Ganti key" : "Simpan key", save, "btn pri"));
    const keyField = el("label", "sp-field");
    keyField.append(el("span", "", "API key"), keyRow);

    const acts = el("div", "jev-acts");
    const test = button(busy ? "Menguji…" : "Uji koneksi", () => void act(() => store.backend.jevTest(), (s) => (s.status === "connected" ? "Terhubung. Jev siap dipakai agen." : STATUS[s.status]?.[2] ?? "Uji selesai.")));
    test.disabled ||= !status?.has_key;
    acts.append(test);
    if (status?.has_key) {
      acts.append(button("Hapus key", () => {
        if (!confirm(t("Hapus API key Jev dari PC ini? Agen tidak bisa bertanya ke Jev sampai key baru disimpan."))) return;
        void act(() => store.backend.jevRemove(), () => "Key dihapus dari PC ini.");
      }, "btn ghost jev-remove"));
    }

    const usage = el("div", "jev-usage");
    if (status) {
      const used = Math.min(status.used_today, status.cap_tokens);
      const bar = el("div", "jev-bar");
      const fill = el("i");
      fill.style.width = `${status.cap_tokens ? Math.round((used / status.cap_tokens) * 100) : 0}%`;
      bar.append(fill);
      bar.setAttribute("role", "meter");
      bar.setAttribute("aria-valuemin", "0");
      bar.setAttribute("aria-valuemax", String(status.cap_tokens));
      bar.setAttribute("aria-valuenow", String(used));
      bar.setAttribute("aria-label", "Token terpakai hari ini");
      if (document.activeElement !== cap) cap.value = String(status.cap_tokens);
      cap.disabled = busy;
      const capRow = el("div", "jev-row");
      capRow.append(cap, button("Simpan batas", () => {
        const n = Math.round(Number(cap.value));
        if (!Number.isFinite(n) || n < 1000) {
          message = "Batas harian minimal 1.000 token.";
          failed = true;
          return draw();
        }
        void act(() => store.backend.jevSetCap(n), (s) => `Batas harian sekarang ${num(s.cap_tokens)} token.`);
      }));
      const capField = el("label", "sp-field");
      capField.append(el("span", "", "Batas token per hari"), capRow);
      usage.append(el("small", "", `Terpakai hari ini ${num(status.used_today)} dari ${num(status.cap_tokens)} token`), bar, capField);
    }

    const note = el("p", `jev-msg${failed ? " bad" : ""}`, message);
    note.setAttribute("role", failed ? "alert" : "status");
    note.hidden = !message;
    const where = el("small", "jev-where", status?.base_url ? `Endpoint ${status.base_url}` : "");
    box.replaceChildren(head, intro, keyField, acts, usage, note, where);
  }

  const refresh = () => {
    void store.backend.jevStatus().then((s) => {
      status = s;
      onStatus(s);
      draw();
    }, (e) => {
      message = String(e);
      failed = true;
      draw();
    });
  };
  draw();
  return { el: box, refresh };
}
