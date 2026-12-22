// Mockup: the owner writes a shared note, or edits an agent's proposal before
// keeping it. Injected into the real Pengetahuan produk page (sample backend)
// so it uses the app's own styles. screen: "page" | "write" | "edit".
window.__mockNote = (lang, screen) => {
  const en = lang === "en";
  const T = (id, e) => (en ? e : id);
  const h = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const css = h("style");
  css.textContent = `
  .kn-mock-hl { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 6px; }
  .kn-row .vin.kn-wide { width: 100%; }
  .kn-row textarea.vin { width: 100%; min-height: 112px; resize: vertical; font: 12px/1.5 var(--font); padding: 8px 10px; box-sizing: border-box; }
  .kn-row.kn-top { align-items: start; }
  .kn-count { display: block; margin-top: 4px; color: var(--text-muted); font-size: 11px; text-align: right; }
  .kn-srcrow { display: grid; grid-template-columns: 150px minmax(0, 1fr); gap: 8px; }
  .kn-by { display: flex; gap: 8px; align-items: center; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border); color: var(--text-muted); font-size: 11.5px; }
  `;
  document.head.append(css);

  // The "+ Tulis catatan" button in the shared notes tile header.
  const notesTile = [...document.querySelectorAll(".tile")].find((t) => /Catatan bersama|Shared notes/.test(t.querySelector(".h")?.textContent ?? ""));
  const head = notesTile.querySelector(".h");
  const add = h("button", "btn ghost mem-act", T("+ Tulis catatan", "+ Write a note"));
  head.lastElementChild.before(add);
  // "Ubah" on each proposal, between Simpan and Tolak.
  for (const acts of document.querySelectorAll(".kn-prop .kn-acts")) acts.lastElementChild.before(h("button", "btn ghost mem-act", T("Ubah", "Edit")));

  if (screen === "page") {
    add.classList.add("kn-mock-hl");
    document.querySelector(".kn-prop .kn-acts .btn:nth-child(2)").classList.add("kn-mock-hl");
    return "ok";
  }

  const root = document.querySelector(".orch-root");
  const scrim = h("div", "scrim");
  const box = h("div", "dlg kn-dlg kn-d-note");
  const row = (label, ...control) => {
    const line = h("div", "kn-row" + (control.some((c) => c.tagName === "DIV" && c.querySelector("textarea")) ? " kn-top" : ""));
    const right = h("div");
    right.append(...control);
    line.append(h("span", "", label), right);
    return line;
  };
  const seg = (on) => {
    const s = h("div", "seg");
    for (const [k, id, e] of [["contract", "Kontrak", "Contract"], ["decision", "Keputusan", "Decision"], ["rule", "Aturan", "Rule"]]) s.append(h("button", k === on ? "on" : "", T(id, e)));
    return s;
  };
  const input = (value, ph) => {
    const i = h("input", "vin kn-wide");
    i.value = value;
    i.placeholder = ph;
    return i;
  };
  const area = (value, max) => {
    const wrap = h("div");
    const a = h("textarea", "vin");
    a.value = value;
    a.placeholder = T("Apa yang harus diketahui agen di repo lain. Singkat dan pasti.", "What agents in other repos should know. Short and exact.");
    wrap.append(a, h("small", "kn-count", `${value.length} / ${max}`));
    return wrap;
  };
  const source = (repo, file) => {
    const wrap = h("div", "kn-srcrow");
    const sel = h("select", "vsel");
    for (const [v, id, e] of [["", "Tanpa sumber", "No source"], ["my-app", "my-app", "my-app"], ["jarwo-mobile", "jarwo-mobile", "jarwo-mobile"]]) {
      const o = h("option", "", T(id, e));
      o.value = v;
      sel.append(o);
    }
    sel.value = repo;
    wrap.append(sel, input(file, T("path/ke/file (opsional)", "path/to/file (optional)")));
    return wrap;
  };
  const foot = (label) => {
    const f = h("div", "kn-foot");
    f.append(h("button", "btn ghost", T("Batal", "Cancel")), h("button", "btn pri", label));
    return f;
  };

  if (screen === "write") {
    box.append(
      h("h2", "", T("Tulis catatan bersama", "Write a shared note")),
      h("p", "", T("Langsung dipakai agen di semua repo produk, tanpa menunggu. Dengan sumber, catatan ditandai saat file-nya berubah.", "Agents in every repo of the product use it right away. With a source, the note is flagged when its file changes.")),
      row(T("Jenis", "Kind"), seg("rule")),
      row(T("Judul", "Title"), input(T("Pesan error ke HP selalu bahasa Inggris", "Errors sent to the phone are always in English"), "")),
      row(T("Isi", "Body"), area(T("Backend mengirim teks error dalam bahasa Inggris; aplikasi HP yang menerjemahkan. Jangan kirim teks Indonesia di field error.", "The backend sends error text in English; the phone app translates it. Never put Indonesian text in the error field."), 4000)),
      row(T("Sumber", "Source"), source("my-app", "src/routes/ws/mod.rs")),
      foot(T("Simpan catatan", "Save note")),
    );
  } else {
    const by = h("div", "kn-by");
    by.append(h("span", "", T("Diusulkan claude · my-app · ISS-021. Setelah kamu ubah, tertulis “diubah pemilik”.", "Proposed by claude · my-app · ISS-021. Once you edit it, it says “edited by the owner”.")));
    box.append(
      h("h2", "", T("Ubah usulan sebelum disimpan", "Edit the proposal before keeping it")),
      by,
      row(T("Jenis", "Kind"), seg("contract")),
      row(T("Judul", "Title"), input("tool_output has a next_match field", "")),
      row(T("Isi", "Body"), area("tool_output returns next_offset and next_match. Page with next_offset (8 KiB pages); next_match jumps to the next search hit.", 4000)),
      row(T("Sumber", "Source"), source("my-app", "docs/mobile/tool-output.md")),
      foot(T("Simpan & pakai", "Keep & use")),
    );
  }
  root.append(scrim, box);
  return "ok";
};
