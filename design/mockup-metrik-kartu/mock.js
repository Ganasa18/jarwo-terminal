// Mockup: the Metrik view on Pekerjaan, a card's time and attempts in its
// drawer, and "Ubah" on an active shared note. Injected into the real pages
// of the browser preview, so it uses the app's own styles.
window.__mock = (lang, screen) => {
  const T = (id, en) => (lang === "en" ? en : id);
  const h = (tag, cls = "", text) => {
    const e = document.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    e.dataset.noI18n = "";
    return e;
  };
  const add = (p, ...c) => { p.append(...c); return p; };
  if (!document.getElementById("mk-css")) {
    const s = document.createElement("style");
    s.id = "mk-css";
    s.textContent = `
    :root { --st-queue:#8b8b96; --st-work:#2a78d6; --st-review:#1baf7a; --st-qa:#4a3aa7; --st-owner:#eda100; }
    @media (prefers-color-scheme: dark) { :root { --st-queue:#6f6f7b; --st-work:#3987e5; --st-review:#199e70; --st-qa:#9085e9; --st-owner:#c98500; } }
    .fm { display:grid; gap:12px; min-width:0; align-content:start; }
    [class*="toast"] { display:none !important; }
    .fm-tiles { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; }
    .fm-tile { display:grid; gap:4px; padding:12px 14px; border:1px solid var(--border); border-radius:8px; background:var(--side); }
    .fm-tile small { color:var(--text-muted); font-size:11.5px; }
    .fm-tile b { font-size:20px; font-weight:600; }
    .fm-tile b span { font-size:13px; font-weight:500; color:var(--text-muted); }
    .fm-legend { display:flex; flex-wrap:wrap; gap:6px 16px; padding:11px 12px; border-bottom:1px solid var(--border); color:var(--text-muted); font-size:11.5px; }
    .fm-legend > span { display:inline-flex; align-items:center; gap:6px; }
    .fm-dot { width:9px; height:9px; border-radius:3px; flex:none; }
    .fm-bar { display:flex; gap:2px; height:12px; min-width:0; }
    .fm-bar i { display:block; min-width:3px; }
    .fm-bar i:last-child { border-radius:0 4px 4px 0; }
    .fm-time { display:grid; grid-template-columns:minmax(0,1fr) 82px; gap:10px; align-items:center; }
    .fm-time b { font-size:12px; font-weight:600; text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; }
    .fm table { table-layout:fixed; }
    .fm-n { font-size:12px; color:var(--text-muted); }
    .fm-note { margin:0; color:var(--text-muted); font-size:11.5px; line-height:1.5; }
    .fm-box { display:grid; gap:9px; padding:11px 12px; border:1px solid var(--border); border-radius:8px; background:var(--card); }
    .fm-h { display:flex; justify-content:space-between; font-size:12px; }
    .fm-row { display:grid; grid-template-columns:9px minmax(0,1fr) auto; gap:8px; align-items:center; font-size:12px; }
    .fm-row span { color:var(--text-muted); }
    .fm-row b { font-weight:600; font-variant-numeric:tabular-nums; }`;
    document.head.append(s);
  }
  const ST = [
    ["queue", T("Antre", "Queued")],
    ["work", T("Agen bekerja", "Agent working")],
    ["review", T("Review AI", "AI review")],
    ["qa", "QA"],
    ["owner", T("Menunggu kamu", "Waiting for you")],
  ];
  const dot = (k) => { const d = h("i", "fm-dot"); d.style.background = `var(--st-${k})`; return d; };
  const min = T("mnt", "min");
  const dur = (m) => (m < 60 ? `${m} ${min}` : `${Math.floor(m / 60)} ${T("j", "h")}${m % 60 ? ` ${m % 60} ${min}` : ""}`);
  const total = (v) => v.reduce((a, x) => a + x, 0);
  const bar = (v, max) => {
    const b = h("div", "fm-bar");
    b.style.width = `${(total(v) / max) * 100}%`;
    v.forEach((x, i) => {
      if (!x) return;
      const s = h("i");
      s.style.flex = `${x} 1 0`;
      s.style.background = `var(--st-${ST[i][0]})`;
      b.append(s);
    });
    return b;
  };

  if (screen === "metrics") {
    const views = document.querySelector(".flow-view-switch");
    const m = views.lastElementChild.cloneNode(true);
    m.dataset.noI18n = "";
    m.textContent = T("Metrik", "Metrics");
    views.append(m);
    for (const b of views.children) b.setAttribute("aria-pressed", String(b === m));
    const rows = [
      ["ISS-001", T("Siapkan skema data karyawan", "Set up the employee data schema"), [4, 38, 9, 0, 6], [1, 1, 0], 0, "ok"],
      ["ISS-002", T("API pengajuan cuti dan validasi saldo", "Leave request API and balance check"), [12, 74, 21, 18, 35], [2, 2, 1], 1, "again"],
      ["ISS-003", T("Form pengajuan cuti", "Leave request form"), [6, 41, 8, 14, 0], [1, 1, 1], 0, "ok"],
      ["ISS-004", T("Riwayat cuti per karyawan", "Leave history per employee"), [9, 63, 12, 26, 11], [2, 1, 2], 1, "again"],
      ["ISS-005", T("Notifikasi persetujuan", "Approval notifications"), [3, 29, 0, 0, 52], [1, 0, 0], 0, "run"],
      ["ISS-006", T("Ekspor laporan bulanan", "Monthly report export"), [17, 0, 0, 0, 0], [0, 0, 0], 0, "run"],
    ];
    const max = Math.max(...rows.map((r) => total(r[2])));
    const box = h("div", "fm");
    const tile = (label, value, of = "") => {
      const b = h("b", "", value);
      if (of) b.append(h("span", "", ` ${of}`));
      return add(h("div", "fm-tile"), h("small", "", label), b);
    };
    box.append(add(h("div", "fm-tiles"),
      tile(T("Issue selesai", "Issues done"), "4", T("dari 6", "of 6")),
      tile(T("Lolos di percobaan pertama", "Passed on the first try"), "2", T("dari 4 selesai", "of 4 done")),
      tile(T("Waktu tengah sampai selesai", "Median time to done"), dur(95)),
      tile(T("Total menunggu kamu", "Total waiting for you"), dur(104))));
    const legend = h("div", "fm-legend");
    for (const [k, n] of ST) legend.append(add(h("span"), dot(k), h("span", "", n)));
    const tr = h("tr");
    for (const [n, w] of [["Issue", "31%"], [T("Waktu per tahap", "Time per stage"), "31%"], [T("Percobaan", "Attempts"), "17%"], [T("Dikembalikan", "Sent back"), "10%"], [T("Hasil", "Result"), "11%"]]) {
      const th = h("th", "", n);
      th.style.width = w;
      tr.append(th);
    }
    const RES = { ok: ["ok", T("sekali jadi", "first try")], again: ["warn", T("diulang", "retried")], run: ["off", T("berjalan", "ongoing")] };
    const body = h("tbody");
    for (const [id, title, v, a, back, res] of rows) {
      const link = add(h("button", "btn flow-work-link ghost"), h("code", "flow-code", id), h("strong", "", title));
      const time = add(h("div", "fm-time"), bar(v, max), h("b", "", dur(total(v))));
      const tried = [a[0] && `${a[0]} ${T("kerja", "work")}`, a[1] && `${a[1]} review`, a[2] && `${a[2]} QA`].filter(Boolean).join(" · ") || "—";
      body.append(add(h("tr"), add(h("td"), link), add(h("td"), time), h("td", "fm-n", tried), h("td", "fm-n", back ? `${back}×` : "—"), add(h("td"), h("span", `pill2 ${RES[res][0]}`, RES[res][1]))));
    }
    const list = add(h("section", "flow-list"), legend, add(h("table", "flow-issues-table"), add(h("thead"), tr), body));
    box.append(list, h("p", "fm-note", T("Waktu di Backlog tidak dihitung. Token dan biaya per issue belum tersedia.", "Time in Backlog is not counted. Tokens and cost per issue are not available yet.")));
    const space = document.querySelector(".flow-board-workspace");
    space.replaceChildren(box);
    space.classList.add("wide");
  }
  if (screen === "drawer") {
    const v = [12, 74, 21, 18, 35];
    const b = add(h("div", "fm-box"), add(h("div", "fm-h"), h("b", "", T("Waktu & percobaan", "Time & attempts")), h("b", "", dur(total(v)))), bar(v, total(v)));
    v.forEach((m, i) => b.append(add(h("div", "fm-row"), dot(ST[i][0]), h("span", "", ST[i][1]), h("b", "", dur(m)))));
    b.append(h("p", "fm-note", T("2 kali dikerjakan · 2 review · 1 QA · dikembalikan 1 kali", "Worked on twice · 2 reviews · 1 QA · sent back once")));
    document.querySelector(".flow-drawer h3").after(b);
  }
  if (screen === "note") {
    for (const f of document.querySelectorAll(".kn-note:not(.kn-file) .tags .mem-act")) {
      const e = f.cloneNode(true);
      e.dataset.noI18n = "";
      e.textContent = T("Ubah", "Edit");
      f.before(e);
    }
  }
  if (screen === "edit") {
    const dlg = document.querySelector(".kn-dlg");
    const say = (e, text) => { e.dataset.noI18n = ""; e.textContent = text; };
    say(dlg.querySelector("h2"), T("Ubah catatan bersama", "Edit shared note"));
    say(dlg.querySelector(".kn-by"), T("Dari claude · my-app · ISS-021. Agen langsung memakai versi baru, dan catatan ditandai “diubah pemilik”.", "From claude · my-app · ISS-021. Agents use the new version right away, and the note says “edited by the owner”."));
    say([...dlg.querySelectorAll(".btn")].at(-1), T("Simpan catatan", "Save note"));
  }
  return "ok";
};
