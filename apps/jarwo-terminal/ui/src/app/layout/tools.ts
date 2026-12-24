import { el } from "@shared/helpers/dom";
import { t } from "@shared/i18n";
import type { Store } from "../state/store";
import { icon } from "@shared/ui/atoms/icon/icon";
import { samePath } from "@domains/workspace";
import "./tools.css";
import { relativePreviewPath } from "./file-preview";

type Actions = {
  show(key: string): void;
  edit(path: string, line?: number): void;
  session(id: string): void;
  board(name: string): void;
  commands: Record<string, () => void>;
};
const names = { files: "File", context: "Konteks", tasks: "Tugas", search: "Cari teks", changes: "Diff" };
type Tool = keyof typeof names;

function button(label: string, action: () => void, title = label) {
  const b = el("button", "", label);
  b.type = "button";
  b.title = title;
  b.setAttribute("aria-label", title);
  b.onclick = action;
  return b;
}

export function tools(win: HTMLElement, store: Store, actions: Actions) {
  const dock = el("aside", "tool-dock");
  dock.setAttribute("aria-label", "Alat sesi");
  const header = el("div", "tool-head");
  const tabs = el("div", "tool-tabs");
  const content = el("div", "tool-body");
  const palette = el("dialog", "tool-menu");
  const query = el("input");
  query.placeholder = "Cari perintah atau alat";
  query.setAttribute("aria-label", query.placeholder);
  const results = el("div");
  palette.append(query, results);
  document.body.append(palette);
  const center = win.querySelector<HTMLElement>("#center")!;
  center.after(dock);
  const side = win.querySelector<HTMLElement>("#side")!;
  const rail = win.querySelector<HTMLElement>("#rail")!;
  let active: Tool = "files";
  let root = "";
  let lastContext = "";
  let dragging: Tool | undefined;
  let pinned = new Set<Tool>();
  let expanded = false;
  let visible = false;
  let generation = 0;
  let previewPath = "";
  /** The change as the agent made it, for a file git has no diff of. */
  let previewDiff = "";
  const pages = new Map<Tool, HTMLElement>();
  const api = store.backend;
  const key = (part: string) => "jarwo.dock." + part + "." + root;
  function read(part: string) {
    try { return localStorage.getItem(key(part)); } catch { return null; }
  }
  function save(part: string, value: string) {
    try { localStorage.setItem(key(part), value); } catch { /* storage disabled */ }
  }

  function resize(target: HTMLElement, part: string, initial: number, min: number, max: number) {
    const grip = el("div", "tool-grip");
    grip.role = "separator";
    grip.tabIndex = 0;
    grip.setAttribute("aria-orientation", "vertical");
    grip.setAttribute("aria-label", part === "left" ? "Lebar sesi" : "Lebar alat");
    grip.setAttribute("aria-valuemin", String(min));
    grip.setAttribute("aria-valuemax", String(max));
    let width = initial;
    const set = (n: number) => {
      width = Math.max(min, Math.min(max, n));
      grip.setAttribute("aria-valuenow", String(width));
      win.style.setProperty("--dock-" + part, width + "px");
    };
    const sign = part === "left" ? 1 : -1;
    let origin = 0;
    grip.onpointerdown = e => {
      origin = width - sign * e.clientX;
      grip.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    grip.onpointermove = e => {
      if (grip.hasPointerCapture(e.pointerId)) set(origin + sign * e.clientX);
    };
    grip.onlostpointercapture = () => save(part, String(width));
    grip.onkeydown = e => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      set(width + sign * (e.key === "ArrowLeft" ? -16 : 16));
      save(part, String(width));
    };
    target.append(grip);
    return () => set(Number(read(part)) || initial);
  }
  const left = resize(side, "left", 240, 196, 380);
  const right = resize(dock, "right", 380, 280, 960);
  function visibility(value: boolean) {
    visible = value;
    win.classList.toggle("tools-open", value);
    win.classList.toggle("tools-wide", value && expanded);
    save("active", value ? active : "");
  }
  function close(tool: Tool) {
    if (pinned.has(tool)) return;
    if (tool === "changes") previewPath = "";
    pages.get(tool)?.remove();
    pages.delete(tool);
    if (!pages.size) { save("tabs", "[]"); visibility(false); }
    else open(active === tool ? [...pages.keys()].pop()! : active);
  }
  function open(tool: Tool, focus = false) {
    if (win.dataset.view) actions.show("sesi");
    active = tool;
    visibility(true);
    if (!pages.has(tool)) {
      const page = el("section");
      pages.set(tool, page);
      content.append(page);
    }
    if (!pages.get(tool)!.childElementCount || tool === "context") refresh(tool);
    tabs.replaceChildren();
    for (const [id, page] of pages) {
      page.hidden = id !== tool;
      const tab = button(names[id], () => open(id));
      tab.draggable = true;
      tab.ondragstart = e => {
        dragging = id;
        e.dataTransfer?.setData("application/x-jarwo-tool", id);
      };
      tab.ondragend = () => { dragging = undefined; };
      tab.ondragover = e => { if (dragging) e.preventDefault(); };
      tab.ondrop = e => {
        if (!dragging || dragging === id) return;
        e.preventDefault();
        const order = [...pages.entries()];
        const from = order.findIndex(([key]) => key === dragging);
        const to = order.findIndex(([key]) => key === id);
        if (from < 0) return;
        order.splice(to, 0, ...order.splice(from, 1));
        pages.clear();
        for (const [k, node] of order) pages.set(k, node);
        dragging = undefined;
        open(active);
      };
      tab.oncontextmenu = e => { e.preventDefault(); pin(id); };
      tab.title = names[id] + " · Klik kanan untuk menyematkan atau melepas";
      tab.setAttribute("aria-pressed", String(!page.hidden));
      tabs.append(tab, pinned.has(id) ? button("•", () => pin(id), "Lepas " + names[id]) : button("×", () => close(id), "Tutup " + names[id]));
      if (!page.hidden) tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    save("tabs", JSON.stringify([...pages.keys()]));
    if (focus) pages.get(tool)?.querySelector("input")?.focus();
  }
  function pin(tool: Tool) {
    if (pinned.has(tool)) pinned.delete(tool);
    else pinned.add(tool);
    save("pinned", JSON.stringify([...pinned]));
    open(active);
  }
  function toggle() {
    if (visible && !win.dataset.view) visibility(false);
    else open(active);
  }
  function refresh(tool: Tool) {
    const page = pages.get(tool);
    if (!page) return;
    const next = el("section");
    next.hidden = page.hidden;
    page.replaceWith(next);
    pages.set(tool, next);
    void render(tool, next);
  }
  function preview(path: string, diff = "") {
    previewPath = path;
    previewDiff = diff;
    expanded = false;
    wide.setAttribute("aria-pressed", "false");
    const loaded = pages.get("changes")?.childElementCount;
    open("changes");
    if (loaded) refresh("changes");
    content.scrollTop = 0;
    content.scrollLeft = 0;
  }
  async function render(tool: Tool, page: HTMLElement) {
    const s = store.focused();
    const cwd = root;
    const current = () => pages.get(tool) === page;
    const note = (msg: string) => el("p", "", msg);
    const error = (e: unknown) => { if (current()) page.append(note(String(e))); };
    if (!s || !cwd) { page.append(note("Pilih sesi proyek terlebih dahulu.")); return; }
    if (tool === "context") {
      for (const [name, value] of Object.entries({
        Sesi: s.title, Agen: s.agent, Model: s.model, Workspace: s.workspace,
        Folder: s.cwd, Cabang: s.branch, Aktivitas: s.detail || s.state,
        "Token sesi": "Tidak tersedia",
      })) page.append(el("strong", "", name), value ? el("p", "no-i18n", value) : note("Tidak tersedia"));
      page.append(button("Pemakaian akun", () => actions.show("pemakaian")));
      return;
    }
    try {
      const disclosure = (label: string, load: () => Promise<string>, wrap = false) => {
        const item = el("details");
        item.append(el("summary", "", label));
        item.ontoggle = async () => {
          if (!item.open || item.childElementCount > 1) return;
          const text = el("pre", wrap ? "tool-doc" : "", "Memuat…");
          item.append(text);
          try { text.textContent = await load() || "Tidak ada konten"; }
          catch (e) { text.textContent = String(e); }
        };
        page.append(item);
      };
      if (tool === "changes") {
        if (previewPath) {
          const full = previewPath;
          const controls = el("div", "tool-preview-actions");
          const code = el("pre", "no-i18n tool-preview-code");
          const status = note("Memuat…");
          const back = button("Semua perubahan", () => { previewPath = ""; refresh("changes"); });
          const edit = button("Buka di Kode", () => actions.edit(full));
          const agentDiff = previewDiff;
          controls.append(back, edit);
          page.append(controls, el("p", "no-i18n", relativePreviewPath(cwd, full) || full), status, code);
          const git = await api.gitStatus(cwd).catch(() => null);
          if (!current()) return;
          const repoFile = git && relativePreviewPath(git.root, full);
          const file = relativePreviewPath(cwd, full);
          const gitDiff = repoFile ? await api.gitDiff(cwd, repoFile).catch(() => "") : "";
          if (!current()) return;
          const diff = gitDiff || agentDiff;
          // The Kode view opens workspace files only.
          edit.hidden = !file && !repoFile;
          let showingFile = false;
          const showDiff = () => {
            showingFile = false;
            status.textContent = gitDiff ? "Diff" : "Perubahan oleh agen di chat ini";
            code.replaceChildren();
            for (const line of diff.split("\n")) {
              const tone = line.startsWith("+") ? "added" : line.startsWith("-") ? "removed" : "";
              code.append(el("span", tone, line + "\n"));
            }
          };
          const showFile = async () => {
            showingFile = true;
            status.textContent = "File";
            code.replaceChildren();
            try {
              const result = file || repoFile ? await api.fileRead(file ? cwd : git!.root, file || repoFile!) : await api.sessionFile(s.id, full);
              if (current() && showingFile) code.textContent = result.text;
            } catch (reason) {
              if (current() && showingFile) code.textContent = String(reason);
            }
          };
          if (diff) {
            const toggleView = button("File", () => {
              toggleView.textContent = showingFile ? "File" : "Diff";
              if (!showingFile) void showFile();
              else showDiff();
            });
            controls.insertBefore(toggleView, edit);
            showDiff();
          } else await showFile();
          return;
        }
        const git = await api.gitStatus(cwd);
        if (!current()) return;
        page.append(el("strong", "", git.branch || "HEAD"), note(git.root),
          button("Buka Git", actions.commands["Git · perubahan dan diff"]));
        if (!git.files.length) page.append(note("Tidak ada perubahan lokal."));
        for (const f of git.files) disclosure(f.status + " · " + f.path, () => api.gitDiff(cwd, f.path));
        return;
      }
      if (tool === "tasks") {
        const specs = await api.specList(cwd);
        if (!current()) return;
        page.append(button("Buka Spec", () => actions.show("spec")));
        if (!specs.length) { page.append(note("Belum ada blueprint.")); return; }
        const pick = el("select");
        pick.setAttribute("aria-label", "Blueprint");
        for (const spec of specs) pick.add(new Option(spec.name, spec.name));
        if (specs.some(x => x.name === read("spec"))) pick.value = read("spec")!;
        pick.onchange = () => { save("spec", pick.value); refresh(tool); };
        const name = pick.value;
        page.append(pick, button("Buka papan lengkap", () => actions.board(name)));
        const [flow, spec] = await Promise.all([api.flowOpen(cwd, name), api.specOpen(cwd, name)]);
        if (!current()) return;
        const { cards, orch } = flow.pipeline;
        page.append(el("strong", "", spec.state.stage), note(spec.state.description));
        for (const doc of spec.files) disclosure(doc.file, () => api.specDoc(cwd, name, doc.file), true);
        for (const stage of ["prd", "alur", "ui"] as const)
          page.append(note(stage.toUpperCase() + " · " + (flow.pipeline[stage].status || "belum")));
        // The next gate waiting on the owner, once its material exists (the backend's gate checks the same);
        // revisions need notes and an agent, so they stay on the board.
        const gate = (["prd", "alur", "ui"] as const).find(g => !["disetujui", "dilewati"].includes(flow.pipeline[g].status));
        const has = (file: string) => spec.files.some(f => f.file === file);
        const ready = gate === "prd" ? has("PRD.md") || has("PROJECT.md") : gate === "alur" ? has("USER_FLOW.md") : flow.design_ready;
        if (gate && ready) {
          const approve = button("Setujui " + (gate === "alur" ? gate : gate.toUpperCase()), async () => {
            approve.disabled = true;
            try { await api.flowReviewDecide(cwd, name, gate, "setuju", ""); refresh(tool); }
            catch (e) { approve.disabled = false; error(e); }
          });
          page.append(approve);
        }
        if (flow.question) page.append(note("Pertanyaan menunggu jawaban di Spec"));
        if (orch.qa_wait) page.append(note(orch.qa_wait));
        page.append(el("strong", "", cards.filter(c => c.status === "selesai").length + " / " + cards.length + " selesai"));
        for (const card of cards.filter(c => c.status !== "selesai")) {
          const group = el("details");
          group.append(el("summary", "", card.status + " · " + card.id + " " + card.title));
          const id = card.tester || card.reviewer || card.session;
          const agent = store.session(id);
          if (agent) group.append(button("Sesi · " + agent.agent, () => actions.session(id)));
          if (card.work_attempts || card.qa_attempts) group.append(note(
            "Pengerjaan " + (card.work_attempts ?? 0) + " · Review " + (card.review_attempts ?? 0) + " · QA " + (card.qa_attempts ?? 0)));
          if (card.qa_revision) group.append(note("HEAD saat QA dimulai · " + card.qa_revision.slice(0, 12)));
          if (card.deps.length) group.append(note("Dependensi · " + card.deps.join(", ")));
          for (const line of card.notes.slice(-4)) group.append(note(line));
          page.append(group);
        }
        if (orch.log.length) disclosure("Log eksekusi", async () => orch.log.slice(-15).join("\n"), true);
        return;
      }
      const input = el("input");
      input.placeholder = tool === "files" ? "Cari file" : "Cari teks lalu tekan Enter";
      input.setAttribute("aria-label", input.placeholder);
      const list = el("div");
      page.append(input, list);
      let request = 0;
      function entry(path: string, label: string, line?: number) {
        return button(label, () => actions.edit(cwd + "/" + path, line));
      }
      input.oninput = () => { ++request; list.replaceChildren(); };
      if (tool === "files") {
        const files = await api.fileList(cwd);
        if (!current()) return;
        const filter = () => {
          const q = input.value.toLowerCase();
          const matches = files.filter(f => f.toLowerCase().includes(q));
          list.replaceChildren(note(matches.length + " file" + (matches.length > 100 ? " · 100 pertama" : "")),
            ...matches.slice(0, 100).map(f => entry(f, f)));
        };
        input.addEventListener("input", filter);
        filter();
      } else input.onkeydown = async e => {
        if (e.key !== "Enter" || !input.value.trim() || e.isComposing) return;
        const seq = ++request;
        list.replaceChildren(note("Mencari…"));
        try {
          const hits = await api.fileSearch(cwd, input.value.trim());
          if (current() && seq === request) list.replaceChildren(note(hits.length + " hasil"),
            ...hits.slice(0, 100).map(h => entry(h.path, h.path + ":" + h.line + " · " + h.text, h.line)));
        } catch (e) { if (seq === request) list.replaceChildren(note(String(e))); }
      };
    } catch (e) { error(e); }
  }

  const commands = new Map(Object.entries(actions.commands));
  document.addEventListener("jarwo-menu", () => menu());
  commands.set("Sematkan / lepas tab alat aktif", () => { if (visible) pin(active); });
  const slash = new Map<string, () => void>([
    ["/context", () => open("context")], ["/tasks", () => open("tasks")],
    ["/diff", () => open("changes")],
    ["/files", () => open("files", true)], ["/git", actions.commands["Git · perubahan dan diff"]],
    ["/handoff", actions.commands.Handoff], ["/qa", () => actions.show("qa")],
    ["/spec", () => actions.show("spec")], ["/design", () => actions.show("desain")],
  ]);
  document.addEventListener("jarwo-command", event => {
    const run = slash.get((event as CustomEvent<string>).detail);
    if (!run) return;
    event.preventDefault();
    run();
  });
  for (const id of Object.keys(names) as Tool[]) commands.set(names[id], () => open(id, true));
  function menu() {
    query.value = "";
    const draw = () => {
      results.replaceChildren();
      // Found by the words on screen (translated) as well as their source.
      for (const [name, run] of commands) if ((name + " " + t(name)).toLowerCase().includes(query.value.toLowerCase()))
        results.append(button(name, () => { palette.close(); run(); }));
      if (query.value.startsWith("/")) for (const [name, run] of slash)
        if (name.startsWith(query.value)) results.append(button(name, () => { palette.close(); run(); }));
      if (!results.childElementCount) results.textContent = "Perintah tidak ditemukan";
    };
    query.oninput = draw;
    draw();
    palette.showModal();
    query.focus();
  }
  palette.onkeydown = e => {
    const rows = [...results.querySelectorAll("button")];
    if (e.key === "Enter" && e.target === query && !e.isComposing) {
      // Closing gives the focus back to the button that opened this: the same Enter would press it again.
      e.preventDefault();
      rows[0]?.click();
    }
    if (["ArrowUp", "ArrowDown"].includes(e.key) && rows.length) {
      e.preventDefault();
      const i = rows.indexOf(document.activeElement as HTMLButtonElement);
      rows[(i < 0 ? (e.key === "ArrowUp" ? rows.length - 1 : 0) : i + (e.key === "ArrowUp" ? -1 : 1) + rows.length) % rows.length].focus();
    }
  };
  const wide = button("↔", () => {
    expanded = !expanded;
    visibility(true);
    wide.setAttribute("aria-pressed", String(expanded));
  }, "Perluas atau pulihkan panel");
  header.append(tabs, button("+", menu, "Buka alat"), button("↻", () => refresh(active), "Muat ulang"), wide,
    button("×", toggle, "Sembunyikan panel"));
  dock.append(header, content);
  const launcher = button("", menu, "Perintah dan alat (Ctrl+K)");
  launcher.className = "ri";
  launcher.append(icon("M4 4h6v6H4z|M14 4h6v6h-6z|M4 14h6v6H4z|M17 14v6|M14 17h6"));
  const panel = button("", toggle, "Panel alat (Ctrl+J)");
  panel.className = "ri";
  panel.append(icon("M4 4h16v16H4z|M15 4v16"));
  rail.firstElementChild?.after(launcher, panel);
  if (!store.state.sample) api.onFlow(e => {
    if (samePath(e.root, root) && visible && active === "tasks" && !win.dataset.view &&
        !pages.get("tasks")?.querySelector("details[open], :focus")) refresh("tasks");
  });
  store.subscribe(() => {
    const s = store.focused();
    const path = s?.cwd ?? "";
    if (root !== path || !generation) {
      generation++;
      root = path;
      previewPath = "";
      pages.clear();
      content.replaceChildren();
      left(); right();
      expanded = false;
      wide.setAttribute("aria-pressed", "false");
      active = "files";
      const list = (part: string): Tool[] => {
        try {
          const ids = JSON.parse(read(part) ?? "[]");
          return Array.isArray(ids) ? ids.filter(id => typeof id === "string" && Object.hasOwn(names, id)) : [];
        } catch { return []; }
      };
      pinned = new Set(list("pinned"));
      for (const tool of list("tabs")) {
        const page = el("section");
        page.hidden = true;
        pages.set(tool, page);
        content.append(page);
      }
      const saved = read("active") as Tool;
      if (saved && Object.hasOwn(names, saved) && !win.dataset.view) open(saved);
      else { visible = false; win.classList.remove("tools-open", "tools-wide"); }
    }
    const context = JSON.stringify([s?.id, s?.title, s?.agent, s?.model, s?.branch, s?.detail, s?.state]);
    if (lastContext !== context && visible && active === "context") refresh("context");
    lastContext = context;
  });
  return { menu, toggle, open, preview };
}
