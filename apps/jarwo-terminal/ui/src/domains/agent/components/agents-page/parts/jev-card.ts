// Setelan › Model & kunci: Jev, TypeSafe's quick decision model, which a design
// agent asks through jev_putuskan. Two cards: where it is and its key (typed
// once, kept encrypted on this PC by domains/jev with Windows DPAPI, never
// shown again), then whether design agents use it and how much a day.
import type { JevStatus } from "../../../api";
import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n/index";
import type { Store } from "@app/state/store";
import { pill, type Tone } from "@shared/ui/atoms/pill/pill";

const STATUS: Record<string, [string, Tone, string]> = {
  connected: ["terhubung", "ok", "Uji terakhir berhasil."],
  invalid_key: ["key ditolak", "warn", "TypeSafe menolak key ini. Periksa lalu simpan key yang benar."],
  rate_limited: ["kena batas", "warn", "TypeSafe sedang membatasi permintaan. Coba lagi sebentar lagi."],
  network_error: ["tidak terjangkau", "warn", "Alamat Jev tidak bisa dihubungi dari PC ini."],
  provider_error: ["galat layanan", "warn", "TypeSafe membalas dengan galat. Coba uji lagi nanti."],
};

export function jevWords(s: JevStatus | null): [string, Tone] {
  if (!s) return ["memeriksa", "off"];
  if (!s.has_key) return ["belum ada key", "off"];
  const known = STATUS[s.status];
  return known ? [known[0], known[1]] : ["belum diuji", "info"];
}

const num = (n: number) => n.toLocaleString("id-ID");

function input(cls: string, label: string): HTMLInputElement {
  const i = el("input", `vin ${cls}`);
  i.spellcheck = false;
  i.autocomplete = "off";
  i.setAttribute("aria-label", label);
  return i;
}

function field(label: string, ...row: HTMLElement[]): HTMLElement {
  const f = el("label", "ag-field");
  const line = el("div", "ag-line");
  line.append(...row);
  f.append(el("span", "", label), line);
  return f;
}

/** The two Jev cards; made once so typing survives the page redrawing around them. */
export function jevCards(store: Store, onStatus: (s: JevStatus) => void): { el: HTMLElement; refresh(): void } {
  const root = el("div", "ag-jev");
  const conn = el("section", "ag-card ag-pad");
  const use = el("section", "ag-card ag-pad");
  root.append(conn, use);
  let status: JevStatus | null = null;
  let busy = false;
  let message = "";
  let failed = false;

  const url = input("mono", "Alamat API Jev");
  const key = input("", "API key Jev");
  key.type = "password";
  const cap = input("mono ag-cap", "Batas token per hari");
  cap.type = "number";
  cap.min = "1000";
  cap.step = "1000";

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
  const fail = (text: string) => {
    message = text;
    failed = true;
    draw();
  };

  const button = (text: string, run: () => void, cls = "btn") => {
    const b = el("button", cls, text);
    b.type = "button";
    b.disabled = busy;
    b.addEventListener("click", run);
    return b;
  };

  const saveKey = () => {
    const value = key.value.trim();
    if (!value) return fail("Tempel API key dari TypeSafe dulu.");
    void act(() => store.backend.jevSaveKey(value), () => {
      key.value = "";
      return "Key tersimpan terenkripsi. Uji koneksi untuk memastikan key-nya diterima.";
    });
  };
  const saveUrl = () => {
    const value = url.value.trim();
    if (!value.startsWith("https://")) return fail("Alamat harus https://…");
    void act(() => store.backend.jevSetUrl(value), () => "Alamat tersimpan. Uji koneksi untuk memastikannya.");
  };
  const saveCap = () => {
    const n = Math.round(Number(cap.value));
    if (!Number.isFinite(n) || n < 1000) return fail("Batas harian minimal 1.000 token.");
    void act(() => store.backend.jevSetCap(n), (s) => `Batas harian sekarang ${num(s.cap_tokens)} token.`);
  };
  key.addEventListener("keydown", (e) => { if (e.key === "Enter") saveKey(); });
  url.addEventListener("keydown", (e) => { if (e.key === "Enter") saveUrl(); });
  cap.addEventListener("keydown", (e) => { if (e.key === "Enter") saveCap(); });

  function draw(): void {
    const [word, tone] = jevWords(status);
    const head = el("div", "ag-ch");
    head.append(el("b", "", "Jev · TypeSafe"), pill(word, tone));
    const intro = el("p", "", "Memilih satu dari beberapa pilihan saat permintaan kurang jelas (jev_putuskan). Key disimpan terenkripsi di PC ini dan tidak pernah ditampilkan lagi.");

    if (document.activeElement !== url) url.value = status?.base_url ?? "";
    url.disabled = busy;
    const urlField = field("Alamat API", url, button("Simpan alamat", saveUrl));
    urlField.append(el("small", "", "Hanya https. Alamat baru perlu diuji ulang."));

    key.placeholder = status?.has_key ? "Key tersimpan · tempel key baru untuk mengganti" : "Tempel API key dari TypeSafe";
    key.disabled = busy;
    const keyField = field("API key", key, button(status?.has_key ? "Ganti key" : "Simpan key", saveKey, "btn pri"));

    const acts = el("div", "ag-acts");
    const test = button(busy ? "Menguji…" : "Uji koneksi", () => void act(() => store.backend.jevTest(), (s) => (s.status === "connected" ? "Terhubung. Jev siap dipakai agen." : STATUS[s.status]?.[2] ?? "Uji selesai.")));
    test.disabled ||= !status?.has_key;
    acts.append(test);
    if (status?.has_key) {
      acts.append(button("Hapus key", () => {
        if (!confirm(t("Hapus API key Jev dari PC ini? Agen tidak bisa bertanya ke Jev sampai key baru disimpan."))) return;
        void act(() => store.backend.jevRemove(), () => "Key dihapus dari PC ini.");
      }, "btn ghost ag-danger"));
    }
    const note = el("p", `ag-msg${failed ? " bad" : ""}`, message);
    note.setAttribute("role", failed ? "alert" : "status");
    note.hidden = !message;
    conn.replaceChildren(head, intro, urlField, keyField, acts, note);

    const box = el("input");
    box.type = "checkbox";
    box.className = "tg-box";
    box.checked = !!status?.has_key && !!status.use_in_design;
    box.disabled = busy || !status?.has_key;
    box.addEventListener("change", () => void act(() => store.backend.jevSetUse(box.checked), (s) => (s.use_in_design ? "Agen desain boleh bertanya ke Jev." : "Agen desain memutuskan sendiri, tanpa Jev.")));
    const toggle = el("label", `ag-use${box.checked ? " on" : ""}`);
    const words = el("span", "");
    words.append(el("b", "", "Pakai Jev di agen desain"), el("small", "", status?.has_key ? "Untuk semua desain: agen boleh bertanya ke Jev saat tidak bisa memilih. Mati = agen memutuskan sendiri." : "Simpan API key dulu untuk menyalakannya."));
    toggle.append(box, words);
    const usage: HTMLElement[] = [];
    if (status) {
      const used = Math.min(status.used_today, status.cap_tokens);
      const bar = el("div", "ag-bar");
      const fill = el("i");
      fill.style.width = `${status.cap_tokens ? Math.round((used / status.cap_tokens) * 100) : 0}%`;
      bar.append(fill);
      bar.setAttribute("role", "meter");
      bar.setAttribute("aria-valuemin", "0");
      bar.setAttribute("aria-valuemax", String(status.cap_tokens));
      bar.setAttribute("aria-valuenow", String(used));
      bar.setAttribute("aria-label", "Token terpakai hari ini");
      const meter = el("div", "ag-meter");
      meter.append(el("small", "", `Terpakai hari ini ${num(status.used_today)} dari ${num(status.cap_tokens)} token`), bar);
      if (document.activeElement !== cap) cap.value = String(status.cap_tokens);
      cap.disabled = busy;
      usage.push(meter, field("Batas token per hari", cap, button("Simpan batas", saveCap)));
    }
    const useHead = el("div", "ag-ch");
    useHead.append(el("b", "", "Pemakaian Jev"));
    use.replaceChildren(useHead, toggle, ...usage);
  }

  const refresh = () => {
    void store.backend.jevStatus().then((s) => {
      status = s;
      onStatus(s);
      draw();
    }, (e) => fail(String(e)));
  };
  draw();
  return { el: root, refresh };
}
