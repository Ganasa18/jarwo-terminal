// Mockup: "Pengetahuan produk" (product knowledge shared across linked repos),
// injected into the real Orkestrasi page so it uses the app's own styles.
window.__mock = (lang, screen) => {
  const en = lang === "en";
  const T = (id, e) => (en ? e : id);
  const css = `
  .kn-repo { display: grid; grid-template-columns: 22px minmax(0,1fr) auto; gap: 10px; align-items: center; padding: 8px 0; border-top: 1px solid var(--border); }
  .kn-repo:first-of-type { border-top: 0; }
  .kn-ic { width: 22px; height: 22px; border-radius: 6px; display: grid; place-items: center; font: 700 10px var(--font); background: var(--surface); border: 1px solid var(--border); color: var(--text-muted); }
  .kn-t { display: grid; gap: 2px; min-width: 0; }
  .kn-t b { font-size: 12.5px; font-weight: 600; }
  .kn-t small { color: var(--text-muted); font-size: 11px; }
  .kn-side { display: flex; gap: 6px; align-items: center; }
  .kn-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.55fr); gap: 12px; align-items: start; }
  .kn-col { display: grid; gap: 12px; min-width: 0; }
  .kn-tools { display: flex; gap: 8px; align-items: center; }
  .kn-tools .vin { flex: 1; width: auto; }
  .kn-note { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 4px 10px; padding: 9px 0; border-top: 1px solid var(--border); }
  .kn-note.hit { border-left: 2px solid var(--accent); padding-left: 10px; }
  .kn-note.open { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; margin: 4px 0; }
  .kn-note b { font-size: 12.5px; font-weight: 600; }
  .kn-note .kn-src { grid-column: 1; color: var(--text-muted); font-size: 11px; }
  .kn-note .tags { grid-row: 1 / 3; grid-column: 2; display: flex; gap: 6px; align-items: center; }
  .kn-note .body { grid-column: 1 / -1; margin: 4px 0 0; color: var(--text) !important; font-size: 11.5px; line-height: 1.55; }
  .kn-warn { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 8px; align-items: center; margin-top: 6px; padding: 8px 10px; border-radius: 7px; border: 1px solid color-mix(in srgb, var(--ask) 45%, transparent); font-size: 11.5px; color: var(--ask); }
  .kn-warn .acts, .kn-acts { display: flex; gap: 6px; }
  .kn-used { grid-column: 1 / -1; display: flex; gap: 8px; align-items: center; margin-top: 6px; color: var(--text-muted); font-size: 11px; }
  .kn-prop { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 4px 10px; padding: 9px 0; border-top: 1px solid var(--border); align-items: center; }
  .kn-prop:first-of-type { border-top: 0; }
  .kn-prop b { font-size: 12.5px; font-weight: 600; }
  .kn-prop small { grid-column: 1; color: var(--text-muted); font-size: 11px; }
  .kn-prop .kn-acts { grid-row: 1 / 3; grid-column: 2; }
  .kn-hint { color: var(--text-muted); font-size: 11px; }
  .kn-back { position: absolute; inset: 0; background: rgb(0 0 0 / .55); z-index: 10; }
  .kn-dlg { top: 90px; width: 560px; padding: 16px 18px; display: grid; gap: 12px; }
  .kn-dlg h2 { margin: 0; font-size: 14px; }
  .kn-dlg > p { margin: 0; color: var(--text-muted); font-size: 11.5px; line-height: 1.5; }
  .kn-pick { display: grid; grid-template-columns: 16px minmax(0,1fr) 150px; gap: 10px; align-items: center; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; }
  .kn-pick.on { border-color: var(--accent); }
  .kn-box { width: 14px; height: 14px; border-radius: 4px; border: 1px solid var(--border); display: grid; place-items: center; font-size: 10px; }
  .kn-pick.on .kn-box { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  .kn-role { height: 28px; display: flex; align-items: center; justify-content: space-between; padding: 0 8px; border-radius: 7px; border: 1px solid var(--border); background: var(--surface); font-size: 11.5px; }
  .kn-set { top: 60px; width: 600px; gap: 10px; }
  .kn-set .orch-opt { padding: 8px 0; border-top: 1px solid var(--border); }
  .kn-row { display: grid; grid-template-columns: 170px minmax(0,1fr); gap: 10px; align-items: center; padding: 8px 0; border-top: 1px solid var(--border); font-size: 12px; }
  .kn-row > span:first-child { font-weight: 600; }
  .kn-chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .kn-chip { display: inline-flex; gap: 6px; align-items: center; height: 24px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--border); font: 11.5px var(--mono, monospace); }
  .kn-chip i { font-style: normal; color: var(--text-muted); }
  .kn-danger { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 10px; align-items: center; padding: 10px 12px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--err) 45%, transparent); }
  .kn-danger b { font-size: 12.5px; }
  .kn-danger small { display: block; color: var(--text-muted); font-size: 11px; margin-top: 2px; }
  .kn-danger .btn { color: var(--err-text); }
  .kn-choice { display: grid; grid-template-columns: 16px minmax(0,1fr); gap: 2px 10px; padding: 9px 10px; border: 1px solid var(--border); border-radius: 8px; }
  .kn-choice.on { border-color: var(--accent); }
  .kn-radio { width: 14px; height: 14px; border-radius: 50%; border: 1px solid var(--border); margin-top: 1px; box-sizing: border-box; }
  .kn-choice.on .kn-radio { border: 4px solid var(--accent); }
  .kn-choice b { font-size: 12.5px; }
  .kn-choice small { grid-column: 2; color: var(--text-muted); font-size: 11px; line-height: 1.45; }
  .kn-list { margin: 0; padding-left: 18px; color: var(--text-muted); font-size: 11.5px; line-height: 1.6; }
  .kn-foot { display: flex; justify-content: flex-end; gap: 8px; }
  `;
  document.getElementById("kn-css")?.remove();
  const st = document.createElement("style");
  st.id = "kn-css";
  st.textContent = css;
  document.head.append(st);

  // Side list: a new row under Pengaturan, picked.
  const rows = [...document.querySelectorAll(".vrow")];
  rows.forEach((r) => r.classList.remove("on"));
  document.querySelector(".kn-siderow")?.remove();
  const memRow = rows.find((r) => /Memori agen|Agent memory/.test(r.textContent));
  const mine = memRow.cloneNode(true);
  mine.classList.add("kn-siderow", "on");
  mine.setAttribute("data-no-i18n", "");
  mine.querySelector(".l").textContent = T("Pengetahuan produk", "Product knowledge");
  memRow.after(mine);

  const pill = (t, tone = "off") => `<span class="pill2 ${tone}">${t}</span>`;
  const btn = (t, cls = "ghost") => `<button class="btn ${cls} mem-act" type="button">${t}</button>`;
  const repo = (ic, name, role, idx, tone) => `<div class="kn-repo"><span class="kn-ic">${ic}</span><div class="kn-t"><b>${name}</b><small>${role}</small></div><div class="kn-side">${pill(idx, tone)}${btn(T("Atur", "Settings"))}</div></div>`;

  const product = `<div class="tile"><div class="h"><span>${T("Produk: Jarwo", "Product: Jarwo")}</span>${btn(T("+ Tautkan repo", "+ Link repo"))}</div>
    ${repo("PC", "jarwo-terminal", T("Aplikasi PC · Rust + TypeScript · main", "PC app · Rust + TypeScript · main"), T("terindeks · 2 menit lalu", "indexed · 2 min ago"), "ok")}
    ${repo("HP", "jarwo-mobile", T("Aplikasi HP · Flutter · develop", "Phone app · Flutter · develop"), T("terindeks · 1 jam lalu", "indexed · 1 hr ago"), "ok")}
    ${repo("HK", "jarwo-terminal-hook", T("Hook & MCP · Rust · main", "Hook & MCP · Rust · main"), T("mengindeks 214 file berubah", "indexing 214 changed files"), "info")}
  </div>`;

  const toggleTile = (on) => `<div class="tile"><div class="h"><span>${T("Untuk agen", "For agents")}</span></div>
    <div class="orch-opt"><div><b>${T("Agen bisa membaca pengetahuan produk", "Agents can read product knowledge")}</b><small>${T("Agen di repo mana pun dalam produk ini bisa mencari catatan bersama dan file repo lain. Hanya petunjuk: kode tetap dibaca langsung dari repo.", "Agents in any repo of this product can search shared notes and the other repos' files. A hint only: code is still read from the repo itself.")}</small></div><button class="tgl${on ? " on" : ""}" type="button" role="switch" aria-checked="${on}"></button></div></div>`;

  const proposals = `<div class="tile"><div class="h"><span>${T("Usulan dari agen", "Proposed by agents")}</span>${pill(T("2 menunggu", "2 waiting"), "warn")}</div>
    <div class="kn-prop"><b>${T("Kontrak: tool_output punya field next_match", "Contract: tool_output has a next_match field")}</b><small>jarwo-terminal · ISS-021 · ${T("selesai Review", "passed Review")}</small><div class="kn-acts">${btn(T("Simpan", "Keep"), "sm")}${btn(T("Tolak", "Reject"))}</div></div>
    <div class="kn-prop"><b>${T("Keputusan: video QA dikirim per 384 KiB", "Decision: QA video is sent in 384 KiB chunks")}</b><small>jarwo-terminal · ISS-018 · ${T("selesai QA", "passed QA")}</small><div class="kn-acts">${btn(T("Simpan", "Keep"), "sm")}${btn(T("Tolak", "Reject"))}</div></div>
    <p class="kn-hint">${T("Agen mengusulkan catatan saat kartu selesai. Agen lain baru melihatnya setelah kamu simpan.", "Agents propose a note when a card finishes. Other agents see it only after you keep it.")}</p>
  </div>`;

  const kinds = (on) => `<span class="seg">${[["Semua", "All"], ["Kontrak", "Contracts"], ["Keputusan", "Decisions"], ["Aturan", "Rules"]].map(([i, e], n) => `<button type="button" class="${n === on ? "on" : ""}">${T(i, e)}</button>`).join("")}</span>`;
  const kind = (k) => pill(({ k: T("kontrak", "contract"), d: T("keputusan", "decision"), r: T("aturan", "rule") })[k], "info");
  const note = ({ k, title, src, used, stale, hit, open, body, forgotten }) => `<div class="kn-note${hit ? " hit" : ""}${open ? " open" : ""}">
      <b${forgotten ? ' style="opacity:.55;text-decoration:line-through"' : ""}>${title}</b>
      <span class="kn-src">${src}</span>
      <div class="tags">${kind(k)}${stale && !open ? pill(T("sumber berubah", "source changed"), "warn") : ""}${forgotten ? pill(T("dilupakan", "forgotten")) : ""}${btn(forgotten ? T("Pulihkan", "Restore") : T("Lupakan", "Forget"))}</div>
      ${open ? `<p class="body">${body}</p>` : ""}
      ${open && stale ? `<div class="kn-warn"><span>${stale}</span><div class="acts">${btn(T("Perbarui dari sumber", "Update from source"), "sm")}${btn(T("Tetap pakai", "Keep as is"))}</div></div>` : ""}
      ${open ? `<div class="kn-used">${used}</div>` : ""}
    </div>`;

  const notes = {
    tool: {
      k: "k",
      title: T("Kontrak: membaca hasil tool yang panjang (tool_output)", "Contract: reading long tool results (tool_output)"),
      src: T("jarwo-terminal · docs/mobile/tool-output.md · dipakai jarwo-mobile", "jarwo-terminal · docs/mobile/tool-output.md · used by jarwo-mobile"),
      body: T("HP meminta tool_output dengan session_id, row, part dan offset. Balasan: text (maks 8 KiB), offset, bytes, partial, next_offset, next_match. Tombol HP: Buka hasil, Lanjut, Temuan berikutnya.", "The phone asks tool_output with session_id, row, part and offset. Reply: text (max 8 KiB), offset, bytes, partial, next_offset, next_match. Phone buttons: Open result, Continue, Next match."),
      stale: T("Sumber berubah sejak catatan ini dibuat: tool-output.md diubah di commit 94acb3f.", "The source changed after this note was made: tool-output.md was edited in commit 94acb3f."),
      used: T("Dibaca agen: Codex di jarwo-mobile, 2 kali hari ini", "Read by agents: Codex in jarwo-mobile, twice today"),
    },
    qa: { k: "k", title: T("Kontrak: tes QA dari chat HP (qa_chat_v1)", "Contract: QA tests from phone chat (qa_chat_v1)"), src: "jarwo-terminal · docs/mobile/qa-chat.md · " + T("dipakai jarwo-mobile", "used by jarwo-mobile") },
    lang: { k: "r", title: T("Aturan: semua teks UI punya versi Inggris", "Rule: every UI text has an English version"), src: T("ditulis pemilik · berlaku di semua repo", "written by the owner · applies to all repos") },
    ws: { k: "d", title: T("Keputusan: HP terhubung lewat WebSocket, satu frame error untuk semua", "Decision: the phone connects over WebSocket, one error frame for all"), src: "jarwo-terminal · routes/ws/mod.rs · ISS-007" },
    hook: { k: "d", title: T("Keputusan: hook dan aplikasi dibangun bersama", "Decision: the hook and the app are built together"), src: "jarwo-terminal-hook · ISS-012" },
  };

  const notesTile = (search, list, count) => `<div class="tile"><div class="h"><span>${T("Catatan bersama", "Shared notes")}</span>${pill(count)}</div>
    <div class="kn-tools"><input class="vin" type="search" value="${search}" placeholder="${T("Cari di semua repo produk: kontrak, keputusan, nama file", "Search all product repos: contracts, decisions, file names")}">${kinds(0)}</div>
    ${list}</div>`;

  let html;
  let head = [T("Pengetahuan produk", "Product knowledge"), T("Dibagi ke agen di semua repo yang tertaut", "Shared with agents in every linked repo")];
  if (screen !== 3) {
    html = `<div class="kn-cols"><div class="kn-col">${product}${toggleTile(true)}</div><div class="kn-col">${proposals}${notesTile("", [note(notes.tool), note(notes.qa), note(notes.lang), note(notes.ws), note(notes.hook)].join(""), T("12 catatan", "12 notes"))}</div></div>`;
  } else {
    const fileHit = `<div class="kn-note"><b>lib/remote/tool_output.dart</b><span class="kn-src">${T("jarwo-mobile · file kode · 3 baris cocok", "jarwo-mobile · code file · 3 matching lines")}</span><div class="tags">${pill(T("file", "file"))}</div></div>`;
    html = `<div class="kn-cols"><div class="kn-col">${product}${toggleTile(true)}</div><div class="kn-col">${notesTile("tool_output", [note({ ...notes.tool, hit: true, open: true }), fileHit, note({ ...notes.hook, title: T("Keputusan: hasil tool dipotong kepala + ekor", "Decision: tool results keep the head and the tail"), src: "jarwo-terminal · ISS-019", hit: true })].join(""), T("3 cocok dari 12", "3 of 12 match"))}</div></div>`;
  }
  const root = document.querySelector(".orch-root");
  root.setAttribute("data-no-i18n", "");
  root.querySelector(".vmh").innerHTML = `<b>${head[0]}</b><small>${head[1]}</small>`;
  root.querySelector(".orch-page").innerHTML = html;
  document.querySelector(".kn-back")?.remove();
  document.querySelector(".kn-dlg")?.remove();
  if (screen === 2) {
    const pick = (on, ic, name, path, role) => `<div class="kn-pick${on ? " on" : ""}"><span class="kn-box">${on ? "✓" : ""}</span><div class="kn-t"><b>${name}</b><small>${path}</small></div><span class="kn-role">${role}<span style="color:var(--text-muted)">▾</span></span></div>`;
    const back = document.createElement("div");
    back.className = "kn-back";
    const dlg = document.createElement("div");
    dlg.className = "dlg kn-dlg";
    dlg.setAttribute("data-no-i18n", "");
    dlg.innerHTML = `<h2>${T("Tautkan repo ke Jarwo", "Link repos to Jarwo")}</h2>
      <p>${T("Pilih repo yang satu produk. Jarwo mengindeksnya di PC ini, hanya file yang berubah yang dibaca ulang. Tidak ada yang dikirim ke luar.", "Pick the repos that make up this product. Jarwo indexes them on this PC and rereads only changed files. Nothing is sent anywhere.")}</p>
      ${pick(true, "PC", "jarwo-terminal", "D:\\Dev\\Rust\\jarwo-terminal", T("Aplikasi PC", "PC app"))}
      ${pick(true, "HP", "jarwo-mobile", "D:\\Dev\\Flutter\\jarwo-mobile", T("Aplikasi HP", "Phone app"))}
      ${pick(true, "HK", "jarwo-terminal-hook", "D:\\Dev\\Rust\\jarwo-terminal\\apps\\jarwo-terminal-hook", T("Hook & MCP", "Hook & MCP"))}
      ${pick(false, "TK", "toko-kopi-api", "D:\\Dev\\Go\\toko-kopi-api", T("Backend", "Backend"))}
      <div class="kn-foot"><button class="btn ghost" type="button">${T("Batal", "Cancel")}</button><button class="btn pri" type="button">${T("Tautkan 3 repo", "Link 3 repos")}</button></div>`;
    document.body.append(back, dlg);
  }
  if (screen === 4 || screen === 5) {
    const back = document.createElement("div");
    back.className = "kn-back";
    const dlg = document.createElement("div");
    dlg.className = "dlg kn-dlg kn-set";
    dlg.setAttribute("data-no-i18n", "");
    const tg = (on) => `<button class="tgl${on ? " on" : ""}" type="button" role="switch" aria-checked="${on}"></button>`;
    const opt = (b, sm, on) => `<div class="orch-opt"><div><b>${b}</b><small>${sm}</small></div>${tg(on)}</div>`;
    const chip = (t) => `<span class="kn-chip">${t}<i>✕</i></span>`;
    if (screen === 4) {
      dlg.innerHTML = `<h2>${T("Atur jarwo-mobile di Jarwo", "jarwo-mobile in Jarwo")}</h2>
        <p>D:\\Dev\\Flutter\\jarwo-mobile</p>
        <div class="kn-row"><span>${T("Peran", "Role")}</span><span class="kn-role" style="width:200px">${T("Aplikasi HP", "Phone app")}<span style="color:var(--text-muted)">▾</span></span></div>
        ${opt(T("Agen di repo ini membaca pengetahuan produk", "Agents in this repo read product knowledge"), T("Catatan bersama dan file repo lain bisa dicari dari sesi di jarwo-mobile.", "Sessions in jarwo-mobile can search shared notes and the other repos' files."), true)}
        ${opt(T("Repo lain boleh membaca repo ini", "Other repos may read this repo"), T("Mati: file dan catatan dari jarwo-mobile tidak muncul untuk agen di repo lain.", "Off: files and notes from jarwo-mobile don't show up for agents in other repos."), true)}
        ${opt(T("Agen boleh mengusulkan catatan dari repo ini", "Agents may propose notes from this repo"), T("Usulan tetap menunggu kamu simpan.", "Proposals still wait for you to keep them."), false)}
        <div class="kn-row"><span>${T("Indeks", "Index")}</span><span><span class="seg"><button type="button" class="on">${T("Otomatis", "Automatic")}</button><button type="button">${T("Jeda", "Paused")}</button></span><button class="btn ghost mem-act" type="button">${T("Indeks ulang semua", "Reindex everything")}</button></span></div>
        <div class="kn-row"><span>${T("Jangan diindeks", "Don't index")}</span><span class="kn-chips">${chip("build/")}${chip(".dart_tool/")}${chip("ios/Pods/")}${chip("*.g.dart")}<button class="btn ghost mem-act" type="button">${T("+ Tambah", "+ Add")}</button></span></div>
        <div class="kn-danger"><div><b>${T("Lepas dari produk", "Unlink from product")}</b><small>${T("Folder dan repo tidak dihapus. Kamu bisa menautkannya lagi kapan saja.", "The folder and repo are not deleted. You can link it again any time.")}</small></div><button class="btn ghost" type="button">${T("Lepas…", "Unlink…")}</button></div>
        <div class="kn-foot"><button class="btn ghost" type="button">${T("Batal", "Cancel")}</button><button class="btn pri" type="button">${T("Simpan", "Save")}</button></div>`;
    } else {
      dlg.style.width = "520px";
      dlg.style.top = "110px";
      dlg.innerHTML = `<h2>${T("Lepas jarwo-mobile dari Jarwo?", "Unlink jarwo-mobile from Jarwo?")}</h2>
        <ul class="kn-list"><li>${T("Agen di repo lain tidak bisa lagi mencari file jarwo-mobile.", "Agents in other repos can no longer search jarwo-mobile's files.")}</li><li>${T("Agen di jarwo-mobile tidak lagi membaca pengetahuan produk.", "Agents in jarwo-mobile no longer read product knowledge.")}</li><li>${T("Indeks repo ini di PC dihapus. Folder dan kode tidak disentuh.", "This repo's index on the PC is deleted. The folder and code are not touched.")}</li></ul>
        <b style="font-size:12.5px">${T("4 catatan bersama berasal dari repo ini", "4 shared notes come from this repo")}</b>
        <div class="kn-choice on"><span class="kn-radio"></span><b>${T("Arsipkan", "Archive")}</b><small>${T("Tetap terlihat di sini dengan tanda arsip, tapi agen tidak membacanya. Aktif lagi kalau repo ditautkan lagi.", "Still listed here, marked archived, but agents don't read them. Active again if the repo is linked again.")}</small></div>
        <div class="kn-choice"><span class="kn-radio"></span><b>${T("Tetap dipakai agen", "Keep for agents")}</b><small>${T("Untuk kontrak yang masih berlaku walau repo-nya dilepas.", "For contracts that still hold after the repo is unlinked.")}</small></div>
        <div class="kn-choice"><span class="kn-radio"></span><b>${T("Hapus catatannya", "Delete the notes")}</b><small>${T("Tidak bisa dibatalkan.", "Can't be undone.")}</small></div>
        <div class="kn-foot"><button class="btn ghost" type="button">${T("Batal", "Cancel")}</button><button class="btn dmg-danger-solid" type="button">${T("Lepas jarwo-mobile", "Unlink jarwo-mobile")}</button></div>`;
    }
    document.body.append(back, dlg);
  }
  return "ok";
};
