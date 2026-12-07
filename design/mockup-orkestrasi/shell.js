// Template: the window shell around a mock page (rail · side · tabs · status).
// <body data-active="pipeline" data-variant="Kanban · A" data-tabs="Pipeline,Kanban"> with
// <template id="side"> and <template id="page">.
const ICON = (d) => `<svg class="i" viewBox="0 0 24 24">${d.split("|").map((p) => `<path d="${p}"/>`).join("")}</svg>`;
const RAIL = [
  ["sesi", "M4 5h16v14H4z|M7 9l3 3-3 3|M12 15h5"],
  ["kode", "M8 6l-6 6 6 6|M16 6l6 6-6 6"],
  ["diagram", "M3 4h6v5H3z|M15 15h6v5h-6z|M6 9v6h9"],
  ["desain", "M4 4h16v16H4z|M4 9h16|M9 9v11"],
  ["spec", "M6 3h9l4 4v14H6z|M14 3v5h5|M9 12h7|M9 16h7"],
  ["pipeline", "M4 6h4v4H4z|M10 8h4|M16 6h4v4h-4z|M18 10v4|M16 14h4v4h-4z|M14 16h-4|M4 14h4v4H4z"],
  ["kanban", "M4 4h4v16H4z|M10 4h4v10h-4z|M16 4h4v7h-4z"],
  ["mcp", "M8 2v5|M16 2v5|M5 7h14v4a7 7 0 0 1-14 0z|M12 18v4"],
  ["agen", "M12 8V4H8|M4 8h16v12H4z|M9 13h.01|M15 13h.01"],
  ["orkestrasi", "M12 3v4|M12 17v4|M3 12h4|M17 12h4|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z|M5.6 5.6l2.1 2.1|M16.3 16.3l2.1 2.1"],
  ["pemakaian", "M4 19h16|M7 16v-5|M12 16V7|M17 16v-8"],
];
window.ICON = ICON;
const b = document.body;
const active = b.dataset.active;
const tabs = (b.dataset.tabs || "").split(",").filter(Boolean);
const side = b.dataset.noside ? null : document.getElementById("side");
const page = document.getElementById("page");
const win = document.createElement("div");
win.className = `t-win${side ? "" : " noside"}`;
win.innerHTML = `
  <nav class="t-rail">${RAIL.map(([k, d]) => `<div class="ri${k === active ? " on" : ""}">${ICON(d)}${k === "kanban" ? '<i class="badge"></i>' : ""}</div>`).join("")}
    <div class="sp"></div><div class="ri">${ICON("M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z|M10 21h4")}</div><div class="ri" style="margin-bottom:8px">${ICON("M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M12 2v3|M12 19v3|M2 12h3|M19 12h3|M4.9 4.9l2.1 2.1|M17 17l2.1 2.1|M4.9 19.1L7 17|M17 7l2.1-2.1")}</div></nav>
  ${side ? `<aside class="t-side">${side.innerHTML}</aside>` : ""}
  <div style="display:grid;grid-template-rows:36px 1fr;min-width:0;min-height:0;grid-row:1/3">
    <div class="t-tabs">
      <div class="m-tab"><span class="a-agent cc">CC</span>Native dlmodule…</div>
      <div class="m-tab"><span class="a-agent cx">CX</span>Rapikan coding_…</div>
      ${tabs.map((t, i) => `<div class="m-tab${i === 0 ? " on" : ""}">${t}<span style="color:var(--dim);margin-left:4px">✕</span></div>`).join("")}
      <div class="sp"></div><div class="caps"><span>—</span><span>☐</span><span>✕</span></div>
    </div>
    <main class="t-page">${page.innerHTML}</main>
  </div>
  <footer class="t-status"><span class="a-agent cc">CC</span><span>78% 5j</span><span class="a-agent cx">CX</span><span>31% 5j</span><span>7 sesi jalan · 3 orchestrator · 1 minta izin</span><span class="sp"></span><span>OfficeHub · eksekusi 6/14</span></footer>`;
b.prepend(win);
if (b.dataset.variant) {
  const r = document.createElement("div");
  r.className = "ribbon";
  r.innerHTML = `${b.dataset.variant.split("·")[0].trim()}<b>${b.dataset.variant.split("·")[1]?.trim() ?? ""}</b>`;
  b.append(r);
}
document.querySelectorAll("[data-i]").forEach((n) => (n.outerHTML = ICON(n.dataset.i)));
