// Diagram (Koma's diagram view, draw.io level): flows with fifteen shapes,
// groups, lines that go straight, at right angles or curved, database
// tables with their columns (CREATE TABLE pasted in becomes tables and
// relations), notes. Saved in the project (.jarwo/diagrams/<name>.diag) as
// it changes. "Tambahkan ke chat" writes the diagram as Markdown (Mermaid
// blocks and the notes) and as a picture next to it and tells the agent
// where — line breaks would reach a terminal as Enter, so it goes by file.
import { DiagramCanvas } from "./diagram-canvas";
import { empty, fromSql, normalize, shapePath, SHAPES, toMarkdown, type Kind, type Route } from "./diagram-model";
import { DiagramProps } from "./diagram-props";
import { STARTER, toMarkdown as sequenceMarkdown } from "./seq-model";
import { SequenceView } from "./seq-view";
import { el } from "./dom";
import type { View } from "./rail";
import type { Store } from "./store";
import { currentWorkspace, sendToSession, sessionField, sessionPicker, sideHead, sideRow, sideSection, viewMain, workspacePicker } from "./view-kit";

const SVG = "http://www.w3.org/2000/svg";
const SAVE_AFTER = 700;

/** Asked for by another view (Spec): opened the next time Diagram is shown. */
let wanted = "";
export function openDiagramNext(name: string): void {
  wanted = name;
}

export function diagramView(store: Store, toast: (text: string) => void): View {
  const side = el("div");
  const { root, body } = viewMain("Diagram", "Alur, skema database, catatan — disimpan di .jarwo/diagrams");
  const tools = el("div", "dtools");
  const foot = el("div", "gfoot");
  const stage = el("div", "gstage");
  let workspace = currentWorkspace(store);
  let names: string[] = [];
  let name = "";
  let naming = false;
  let saveTimer = 0;
  let status = "";
  /** The open diagram: shapes on a canvas, or an Urutan written as text. */
  let sequence = false;
  /** What + makes. */
  let makeSequence = false;

  const canvas = new DiagramCanvas({
    changed: (commit) => {
      if (commit && name) save();
      drawTools();
      // The foot's counts follow the drawing.
      if (commit) drawFoot();
    },
    selection: () => props.paint(),
    editEdge: () => props.focusLabel(),
  });
  const props = new DiagramProps(canvas);
  const sql = sqlDialog();
  // Urutan: text left, picture right, in the canvas's place (seq-view.ts).
  const seq = new SequenceView(() => {
    if (name && sequence) save();
    drawFoot();
  });
  stage.append(canvas.root, props.root, seq.root, sql.root);
  body.classList.add("full");
  body.append(tools, stage, foot);

  const save = () => {
    window.clearTimeout(saveTimer);
    status = "menyimpan…";
    saveTimer = window.setTimeout(() => {
      void store.backend.diagramSave(workspace, name, sequence ? { nodes: [], edges: [], sequence: seq.text } : canvas.doc).then(
        () => (status = "tersimpan"),
        (e) => (status = `gagal: ${e}`),
      ).finally(drawTools);
    }, SAVE_AFTER);
  };

  const drawSide = () => {
    const picker = workspacePicker(store, (path) => {
      workspace = path;
      name = "";
      void loadList();
    });
    side.replaceChildren(sideHead("Diagram", { label: "+", title: "Diagram baru", run: () => {
      naming = true;
      drawSide();
    } }), picker);
    if (naming) {
      const input = el("input", "vin vfilter");
      input.placeholder = "Nama diagram, lalu Enter";
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") create(input.value);
        else if (e.key === "Escape") {
          naming = false;
          drawSide();
        }
      });
      const kinds = el("div", "segb gkind");
      for (const [on, label, tip] of [[false, "Alur", "Bentuk dan garis di kanvas"], [true, "Urutan", "Sequence diagram dari teks (sintaks websequencediagrams / sequencediagram.org)"]] as const) {
        const b = el("button", on === makeSequence ? "on" : "", label);
        b.type = "button";
        b.title = tip;
        b.addEventListener("click", () => {
          makeSequence = on;
          kinds.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
          input.focus();
        });
        kinds.append(b);
      }
      side.append(input, kinds);
      window.setTimeout(() => input.focus());
    }
    if (name && !sequence) {
      side.append(sideSection("Bentuk (seret ke kanvas)"));
      const palette = el("div", "gpal");
      for (const s of [...SHAPES, { kind: "group" as Kind, label: "Grup", w: 0, h: 0 }]) {
        const b = el("button", "gpal-i");
        b.type = "button";
        b.title = s.label;
        b.draggable = true;
        b.append(icon(s.kind));
        b.addEventListener("dragstart", (e) => DiagramCanvas.dragShape(e, s.kind));
        b.addEventListener("click", () => canvas.add(s.kind));
        palette.append(b);
      }
      side.append(palette);
    }
    side.append(sideSection("Diagram"));
    for (const n of names) side.append(sideRow(n, n === name ? "✎" : "", n === name, () => void open(n)));
    if (!names.length) side.append(el("p", "none", "Belum ada diagram. Tekan + untuk membuat."));
    if (!name) return;
    if (!sequence) {
      side.append(sideSection("Impor"));
      side.append(sideRow("Tempel SQL (CREATE TABLE)", "", false, () => sql.open()));
    }
    const remove = el("button", "btn ghost", "Hapus diagram ini");
    remove.type = "button";
    remove.addEventListener("click", () => {
      if (!remove.classList.contains("sure")) {
        remove.classList.add("sure");
        remove.textContent = `Yakin hapus "${name}"?`;
        return;
      }
      void store.backend.diagramRemove(workspace, name).then(() => {
        name = "";
        void loadList();
      }, (e) => toast(String(e)));
    });
    side.append(el("div", "gside-gap"), remove);
  };

  const drawTools = () => {
    const btn = (label: string, title: string, on: boolean, run: () => void) => {
      const b = el("button", `ti${on ? " on" : ""}`, label);
      b.type = "button";
      b.title = title;
      b.addEventListener("click", run);
      return b;
    };
    if (sequence) {
      tools.replaceChildren(
        btn("Salin teks", "Tempel di websequencediagrams.com atau sequencediagram.org", false, () => {
          void navigator.clipboard.writeText(seq.text).then(() => toast("Teks diagram disalin."), (e) => toast(String(e)));
        }),
        btn("Simpan PNG", "Gambar diagram ke .jarwo/diagrams", false, () => void exportPicture().then((p) => p && toast(`PNG disimpan: ${p}`))),
        el("span", "dscale-n", `${name}.diag · urutan${status ? ` · ${status}` : ""}`),
      );
      return;
    }
    const route = (r: Route, label: string) => btn(label, `Garis baru: ${label}`, canvas.route === r, () => {
      canvas.route = r;
      drawTools();
    });
    tools.replaceChildren(
      btn("↖", "Pilih (V)", canvas.tool === "select", () => {
        canvas.tool = "select";
        drawTools();
      }),
      btn("✋", "Geser kanvas (spasi + seret)", canvas.tool === "hand", () => {
        canvas.tool = "hand";
        drawTools();
      }),
      el("span", "gsep"),
      btn("↶", "Urungkan (Ctrl+Z)", false, () => canvas.undo()),
      btn("↷", "Ulangi (Ctrl+Y)", false, () => canvas.redo()),
      el("span", "gsep"),
      route("straight", "─"), route("orthogonal", "┐"), route("curved", "⌒"),
      el("span", "gsep"),
      btn("⊞", canvas.snapOn ? "Snap ke grid: nyala" : "Snap ke grid: mati", canvas.snapOn, () => {
        canvas.snapOn = !canvas.snapOn;
        drawTools();
      }),
      btn("−", "Perkecil (Ctrl −)", false, () => canvas.zoomBy(1 / 1.2)),
      btn(`${Math.round(canvas.view.s * 100)}%`, "Pas semua (Ctrl 0)", false, () => canvas.fit()),
      btn("+", "Perbesar (Ctrl +)", false, () => canvas.zoomBy(1.2)),
      el("span", "dscale-n", name ? `${name}.diag${status ? ` · ${status}` : ""}` : "Pilih atau buat diagram"),
    );
  };

  const drawFoot = () => {
    foot.replaceChildren();
    if (!name) return;
    const target = sessionPicker(store, workspace);
    const send = el("button", "btn pri", "Tambahkan ke chat");
    send.type = "button";
    send.disabled = target.disabled || (sequence ? !seq.text.trim() : !canvas.doc.nodes.length);
    send.title = sequence ? "Teks + gambar disimpan di samping diagram; agen diberi tahu tempatnya" : "Mermaid + gambar disimpan di samping diagram; agen diberi tahu tempatnya";
    send.addEventListener("click", async () => {
      send.disabled = true;
      try {
        const png = sequence ? await seq.png() : await canvas.png();
        const paths = await store.backend.diagramExport(workspace, name, sequence ? sequenceMarkdown(seq.text, name) : toMarkdown(canvas.doc, name), png);
        await sendToSession(store, target.value, `Lihat diagram "${name}": ${paths.mermaid} (${sequence ? "teks urutan, sintaks websequencediagrams" : "Mermaid + catatan"})${paths.png ? ` dan ${paths.png} (gambar)` : ""}.`);
        toast("Diagram dikirim ke agen.");
      } catch (e) {
        toast(String(e));
      } finally {
        send.disabled = false;
      }
    });
    foot.append(el("span", "gcount", sequence ? seq.counts() : `${canvas.doc.nodes.length} bentuk · ${canvas.doc.edges.length} garis`), sessionField(store, target), send);
  };

  /** The picture beside the diagram (diagram_export); its path. */
  const exportPicture = async (): Promise<string> => {
    try {
      const paths = await store.backend.diagramExport(workspace, name, sequence ? sequenceMarkdown(seq.text, name) : toMarkdown(canvas.doc, name), sequence ? await seq.png() : await canvas.png());
      return paths.png;
    } catch (e) {
      toast(String(e));
      return "";
    }
  };

  const show = (isSequence: boolean) => {
    sequence = isSequence;
    stage.classList.toggle("gseq", isSequence);
    canvas.active = !isSequence;
  };

  const create = (value: string) => {
    const typed = value.trim();
    if (!typed) return;
    if (!/^[\p{L}\p{N} _-]{1,80}$/u.test(typed)) return toast("Nama hanya huruf, angka, spasi, - dan _.");
    naming = false;
    if (names.includes(typed)) return void open(typed);
    name = typed;
    names = [typed, ...names];
    show(makeSequence);
    if (makeSequence) seq.set(STARTER);
    else canvas.set(empty());
    save();
    refresh();
  };

  const open = async (n: string) => {
    try {
      const doc = normalize(await store.backend.diagramLoad(workspace, n));
      name = n;
      status = "";
      show(typeof doc.sequence === "string");
      if (sequence) seq.set(doc.sequence ?? "");
      else {
        canvas.set(doc);
        window.requestAnimationFrame(() => canvas.fit());
      }
    } catch (e) {
      toast(String(e));
    }
    refresh();
  };

  const loadList = async () => {
    names = workspace ? (await store.backend.diagrams(workspace).catch(() => [])).map((d) => d.name) : [];
    const want = wanted;
    wanted = "";
    if (want && names.includes(want)) await open(want);
    else if (!name && names.length) await open(names[0]);
    else refresh();
  };

  const refresh = () => {
    drawSide();
    drawTools();
    drawFoot();
    props.paint();
    canvas.render();
  };

  /** Paste CREATE TABLE statements; tables and relations are drawn. */
  function sqlDialog() {
    const box = el("div", "gsql");
    box.hidden = true;
    const text = el("textarea", "vin dp-in mono");
    text.rows = 12;
    text.placeholder = "CREATE TABLE notes (\n  id INTEGER PRIMARY KEY,\n  title TEXT\n);";
    text.spellcheck = false;
    const found = el("p", "gsql-n", "");
    const draw = el("button", "btn pri", "Gambar");
    draw.type = "button";
    const cancel = el("button", "btn ghost", "Batal");
    cancel.type = "button";
    const acts = el("div", "vacts");
    acts.append(found, cancel, draw);
    const card = el("div", "gsql-card");
    card.append(el("b", "", "Tempel SQL"), el("p", "", "CREATE TABLE apa saja; tabel, kolom, kunci, dan relasi digambar otomatis."), text, acts);
    box.append(card);
    const parse = () => fromSql(text.value, { x: 0, y: 0 });
    text.addEventListener("input", () => {
      const r = parse();
      const relations = r.edges.length;
      found.textContent = r.tables.length ? `Terbaca: ${r.tables.length} tabel · ${r.columns} kolom · ${relations} relasi` : "Belum ada CREATE TABLE";
      draw.disabled = !r.tables.length;
    });
    const close = () => {
      box.hidden = true;
      canvas.root.focus();
    };
    cancel.addEventListener("click", close);
    draw.addEventListener("click", () => {
      const nodes = canvas.doc.nodes;
      const below = nodes.length ? Math.max(...nodes.map((n) => n.y + (n.shape === "table" ? 400 : n.h))) + 64 : 0;
      const r = fromSql(text.value, { x: nodes.length ? Math.min(...nodes.map((n) => n.x)) : 0, y: below });
      canvas.addMany(r.tables, r.edges);
      close();
    });
    return {
      root: box,
      open: () => {
        box.hidden = false;
        draw.disabled = !parse().tables.length;
        text.focus();
      },
    };
  }

  return {
    side,
    main: root,
    enter() {
      canvas.active = !sequence;
      workspace = currentWorkspace(store);
      void loadList();
    },
    leave() {
      canvas.active = false;
    },
  };
}

/** A palette button's little picture of its shape. */
function icon(kind: Kind): SVGSVGElement {
  const s = document.createElementNS(SVG, "svg");
  s.setAttribute("viewBox", "-2 -2 32 24");
  const path = document.createElementNS(SVG, "path");
  const d = kind === "table" ? "M0 0H28V20H0Z M0 6H28 M0 13H28" : kind === "group" ? "M0 0H28V20H0Z" : kind === "text" ? "" : shapePath(kind, 28, 20);
  path.setAttribute("d", d);
  if (kind === "group") path.setAttribute("stroke-dasharray", "3 2");
  s.append(path);
  if (kind === "text") {
    const t = document.createElementNS(SVG, "text");
    t.setAttribute("x", "14");
    t.setAttribute("y", "15");
    t.setAttribute("text-anchor", "middle");
    t.textContent = "T";
    s.append(t);
  }
  return s;
}
