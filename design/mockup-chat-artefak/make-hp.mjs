// Mockup (phone): the same diagram and PRD cards in the Jarwo Terminal Mobile chat,
// styled like the app (dark Material, slate primary button). Usage: node make-hp.mjs && node render.mjs
import { writeFileSync } from "node:fs";
const ic = (d) => `<svg viewBox="0 0 24 24">${d.split("|").map((p) => `<path d="${p}"/>`).join("")}</svg>`;
const I = {
  back: "M20 12H4|M10 6l-6 6 6 6", more: "M12 5h.01|M12 12h.01|M12 19h.01", branch: "M6 3v12|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 9a9 9 0 0 1-9 9",
  file: "M6 3h9l4 4v14H6z|M14 3v5h5|M9 13h7|M9 17h7", chev: "M9 6l6 6-6 6", diagram: "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9",
  plus: "M12 5v14|M5 12h14", up: "M12 19V5|M6 11l6-6 6 6", x: "M6 6l12 12|M18 6L6 18", down: "M12 4v11|M7 10l5 5 5-5|M5 20h14", pc: "M3 5h18v11H3z|M8 20h8|M12 16v4",
  chat: "M4 5h16v11H8l-4 4z", tasks: "M4 7l2 2 3-3|M11 8h9|M4 15l2 2 3-3|M11 16h9", bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4z|M10 20h4",
};
const flow = (w) => `<svg class="flow" viewBox="0 0 300 330" style="width:${w}px;height:auto;stroke:none">
  <defs><marker id="ar" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L8 4L0 8z" fill="#8a94a3"/></marker></defs>
  <g stroke="#8a94a3" stroke-width="1.2" fill="none" marker-end="url(#ar)"><path d="M150 34v26"/><path d="M118 84H70v34"/><path d="M182 84h48v34"/><path d="M70 150v20h80v14"/><path d="M118 210H70v32"/><path d="M182 210h48v32"/><path d="M230 274v14h-50v8"/></g>
  <g font-family="Roboto,Segoe UI,sans-serif" font-size="10" fill="#e6e9ee" text-anchor="middle">
    <rect x="100" y="8" width="100" height="26" rx="13" fill="#1b1f26" stroke="#5b6573"/><text x="150" y="25">Mulai backup</text>
    <path d="M150 60l32 24-32 24-32-24z" fill="#1b1f26" stroke="#5b6573"/><text x="150" y="88">Ada file?</text>
    <rect x="22" y="120" width="96" height="30" fill="#1b1f26" stroke="#5b6573"/><text x="70" y="139">Hitung md5</text>
    <rect x="182" y="120" width="96" height="30" fill="#1b1f26" stroke="#5b6573"/><text x="230" y="139">Lewati</text>
    <path d="M150 186l32 24-32 24-32-24z" fill="#1b1f26" stroke="#5b6573"/><text x="150" y="214">md5 cocok?</text>
    <rect x="22" y="244" width="96" height="30" fill="#1b1f26" stroke="#5b6573"/><text x="70" y="263">Tulis manifest</text>
    <rect x="182" y="244" width="96" height="30" fill="#1b1f26" stroke="#7fb7e0"/><text x="230" y="263">Catat file rusak</text>
    <rect x="120" y="298" width="110" height="26" fill="#1b1f26" stroke="#7fb7e0"/><text x="175" y="315">Kirim peringatan</text>
    <g font-size="8.5" fill="#8a94a3"><text x="92" y="78">ya</text><text x="208" y="78">tidak</text><text x="92" y="204">ya</text><text x="208" y="204">tidak</text></g></g></svg>`;
const sheet = (kind, title, rows) => `<div class="sheet"><small>${kind}</small><b>${title}</b>${rows.map(([h, t]) => `<em>${h}</em><p>${t}</p>`).join("")}</div>`;
const prd = sheet("PRD", "Backup dlmodule dengan checksum", [["Tujuan", "Setiap file backup bisa dicek utuh tanpa membuka isinya."], ["Pengguna", "Admin yang memulihkan data setelah server gagal."], ["Fitur", "Manifest md5 per file dan peringatan."]]);
const flowDoc = sheet("USER_FLOW", "Alur pengguna", [["1. Mulai", "Admin menjalankan backup dari menu Data."], ["2. Cek", "Tiap file dihitung md5 lalu dicocokkan."], ["3. Rusak", "File rusak dicatat, admin dapat peringatan."]]);

const css = `
*{box-sizing:border-box}html,body{margin:0;background:#0d0e10;color:#e4e5e8;font-family:Roboto,"Segoe UI",sans-serif}
svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.ph{width:390px;height:844px;display:flex;flex-direction:column;overflow:hidden;position:relative}
.top{display:flex;align-items:center;gap:16px;padding:12px 16px 6px}.top .t{flex:1;min-width:0}.top b{display:block;font-size:17px;font-weight:600}.top small{color:#b4b8bf;font-size:12.5px}
.st{display:flex;align-items:center;gap:8px;padding:6px 16px 10px;font-size:14px;color:#9ccfa8}.st i{width:7px;height:7px;border-radius:50%;background:#7fc08f}.st span{margin-left:auto;display:flex;gap:6px;align-items:center;color:#d6d8dc}.st span svg{width:16px;height:16px}
.th{flex:1;min-height:0;overflow:hidden;padding:12px 16px 8px;display:flex;flex-direction:column;gap:14px}
.you{align-self:flex-end;max-width:82%;background:#34373d;border-radius:20px;padding:11px 15px;font-size:15px;line-height:1.45}
.who{font-size:12.5px;font-weight:600;color:#c3c6cc;margin-bottom:-6px}
.say{font-size:15px;line-height:1.5}.say code{font-family:Consolas,monospace;font-size:13px;background:#24272c;border-radius:4px;padding:0 4px;color:#9fc6e6}
.act{display:flex;flex-direction:column}.act h4{margin:0 0 4px;font-size:12.5px;color:#c3c6cc}
.row{display:flex;align-items:center;gap:12px;padding:10px 4px;font-size:14px;border-bottom:1px solid #2c2f34}.row:last-child{border:0}.row span{flex:1}.row svg{width:18px;height:18px;color:#c3c6cc}
.card{border:1px solid #33363c;border-radius:16px;background:#17191c;padding:12px;display:flex;flex-direction:column;gap:10px}
.ch{display:flex;align-items:center;gap:10px}.ch .ico{width:34px;height:34px;border-radius:10px;background:#1f2b36;color:#8fc0e4;display:grid;place-items:center}.ch .ico svg{width:18px;height:18px}
.ch b{display:block;font-size:14.5px;font-weight:600}.ch small{color:#a8acb3;font-size:12px}
.pic{border-radius:10px;background:#0f1216;border:1px solid #2c2f34;display:grid;place-items:center;padding:8px}
.pics{display:flex;gap:8px;overflow:hidden}.pics .pic{flex:none;padding:6px}
.cap{color:#8b9098;font:11.5px Consolas,monospace;margin-top:-4px}
.btns{display:flex;gap:8px}.b{flex:1;height:40px;border-radius:20px;display:flex;align-items:center;justify-content:center;gap:6px;font-size:14px;font-weight:500;border:1px solid #6b7078;white-space:nowrap}.b.pri{background:#8ea1b3;border-color:transparent;color:#14181d}.b svg{width:16px;height:16px}
.sheet{width:140px;height:172px;padding:11px 11px 0;border-radius:3px;background:#f7f6f2;color:#1d2128;overflow:hidden;display:flex;flex-direction:column;gap:2px}
.sheet small{color:#7a808a;font:600 6.5px Consolas,monospace;letter-spacing:.08em}.sheet b{font-size:10px;line-height:1.25;margin-bottom:4px}.sheet em{font-style:normal;font-weight:600;font-size:7.5px;margin-top:3px}.sheet p{margin:0;font-size:7px;line-height:1.4;color:#474d57}
.cmp{margin:0 12px 10px;border:1px solid #33363c;border-radius:26px;background:#151619;padding:14px 12px 10px}.cmp .p{color:#8b9098;font-size:15px;padding:0 6px 14px}.cmp .bar{display:flex;justify-content:space-between}.cmp .c{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:#2d3a45}.cmp .c.s{background:#2a2c30;color:#6b7078}
.nav{display:flex;background:#1d2024;padding:8px 0 10px}.nav div{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;font-size:12px;color:#c3c6cc}.nav div i{display:grid;place-items:center;width:56px;height:30px;border-radius:15px}.nav .on i{background:#2d3a45}.nav .on{color:#fff;font-weight:600}
.view{position:absolute;inset:0;background:#000;display:flex;flex-direction:column}
.vh{display:flex;align-items:center;gap:16px;padding:14px 16px}.vh b{display:block;font-size:17px}.vh small{color:#a8acb3;font-size:12.5px}
.vimg{flex:1;display:grid;place-items:center;padding:0 10px;background:#0b0d10}
.vdots{display:flex;justify-content:center;gap:6px;padding:12px}.vdots i{width:7px;height:7px;border-radius:50%;background:#4a4e55}.vdots i.on{background:#e4e5e8}
.vf{display:flex;gap:10px;padding:4px 16px 18px}.vf .b{height:48px;border-radius:24px;font-size:15px}
.tag{position:absolute;right:10px;bottom:${0}px}
`;
const head = `<div class="top">${ic(I.back)}<div class="t"><b>my-app</b><small>Claude Code · feat/dlmodule</small></div>${ic(I.more)}</div>
<div class="st"><i></i>Selesai<span>${ic(I.branch)}feat/dlmodule</span></div>`;
const tail = `<div class="cmp"><div class="p">Pesan ke Claude Code…</div><div class="bar"><span class="c">${ic(I.plus)}</span><span class="c s">${ic(I.up)}</span></div></div>
<div class="nav"><div class="on"><i>${ic(I.chat)}</i>Chat</div><div><i>${ic(I.tasks)}</i>Tugas</div><div><i>${ic(I.bell)}</i>Aktivitas</div><div><i>${ic(I.more)}</i>Lainnya</div></div>`;
const activity = (rows) => `<div class="act"><h4>Aktivitas</h4>${rows.map(([i, t]) => `<div class="row">${ic(i)}<span>${t}</span>${ic(I.chev)}</div>`).join("")}</div>`;
const card = (icon, title, meta, body, open) => `<div class="card"><div class="ch"><span class="ico">${ic(icon)}</span><div><b>${title}</b><small>${meta}</small></div></div>${body}
  <div class="btns"><span class="b pri">${ic(I.pc)}${open}</span><span class="b">${ic(I.down)}Simpan</span></div></div>`;
const page = (file, body) => writeFileSync(new URL(file, import.meta.url), `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div class="ph">${body}</div></body></html>`);

page("m1-hp-diagram.html", `${head}<div class="th">
  <div class="you">buatkan diagram alur backup dlmodule</div>
  <div class="who">Claude Code</div>
  ${activity([[I.diagram, "Membaca 2 file, menulis diagram"]])}
  ${card(I.diagram, "Alur backup", "Diagram · 8 bentuk · 7 garis", `<div class="pic">${flow(165)}</div>`, "Buka di PC")}
  <div class="say">Diagram <code>alur-backup</code> sudah dibuat: file rusak dicatat lalu pemilik dapat peringatan.</div>
</div>${tail}`);

page("m2-hp-prd.html", `${head}<div class="th">
  <div class="you">tulis PRD untuk fitur backup dengan checksum</div>
  <div class="who">Claude Code</div>
  ${activity([[I.file, "Membaca 3 file, menulis 2 dokumen"]])}
  ${card(I.file, "Backup dlmodule dengan checksum", "Spec · 2 dokumen · tahap PRD", `<div class="pics"><div class="pic">${prd}</div><div class="pic">${flowDoc}</div></div>`, "Buka di PC")}
  <div class="say">PRD dan alur pengguna sudah ditulis. Peringatan dikirim lewat email atau notifikasi aplikasi?</div>
</div>${tail}`);

page("m3-hp-gambar-besar.html", `<div class="view"><div class="vh">${ic(I.x)}<div><b>Alur backup</b><small>Diagram · 1 / 2</small></div></div>
  <div class="vimg">${flow(360)}</div><div class="vdots"><i class="on"></i><i></i></div>
  <div class="vf"><span class="b">${ic(I.down)}Simpan ke HP</span><span class="b pri">${ic(I.pc)}Buka di PC</span></div></div>`);
