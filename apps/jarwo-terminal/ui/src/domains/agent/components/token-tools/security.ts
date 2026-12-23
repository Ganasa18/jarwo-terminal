import type { Store } from "@app/state/store";
import type { SafeMode, SafeReport } from "../../api";
import { workspacePicker } from "@domains/workspace/components/workspace-picker";
import { el } from "@shared/helpers/dom";
import { tile } from "@shared/ui/molecules/tile/tile";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";
import { pill } from "@shared/ui/atoms/pill/pill";

export function securityTile(store: Store) {
  const root = el("div", "");
  let mode: SafeMode | undefined;
  let busy = false;
  let error = false;
  let result: SafeReport | undefined;
  let folder = "";

  async function request(action: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error = false;
    draw();
    try { await action(); }
    catch { error = true; }
    finally { busy = false; draw(); }
  }

  function draw() {
    const seg = el("div", "set-seg");
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "Safe Anything");
    for (const value of ["off", "advisory", "enforce"] as const) {
      const b = el("button", mode === value ? "on" : "", value === "off" ? "Off" : value === "advisory" ? "Advisory" : "Enforce");
      b.type = "button";
      b.disabled = busy || value === mode;
      b.setAttribute("aria-pressed", String(value === mode));
      b.onclick = () => void request(async () => { mode = await store.backend.safeSet(value); });
      seg.append(b);
    }
    const parts: HTMLElement[] = [seg, el("p", "", "Pemindaian lokal setelah edit dan saat review Kanban. Tanpa pemeriksaan kerentanan dependensi daring.")];
    if (mode === "enforce") parts.push(el("p", "", "Kanban perlu hasil lengkap. Temuan high atau critical perlu review pemilik."));
    if (mode && mode !== "off") {
      const row = el("div", "tk-lv");
      const picker = workspacePicker(store, () => { result = undefined; draw(); });
      picker.disabled = busy;
      const button = el("button", "btn", "Pindai sekarang");
      button.type = "button";
      button.disabled = busy || !picker.value;
      button.onclick = () => void request(async () => {
        result = undefined;
        folder = picker.value;
        result = await store.backend.safeScan(folder);
      });
      row.append(picker, button);
      parts.push(row);
      if (result && folder === picker.value) {
        const r = result;
        const completed = ["complete", "threshold"].includes(r.status);
        parts.push(el("p", completed ? "" : "err", [r.status, r.files + " files", r.findings.length + " unverified", r.elapsed_ms + " ms", r.reused ? "cached" : "", r.revision.slice(0, 16)].filter(Boolean).join(" · ")));
        if (["missing", "untrusted_version"].includes(r.status)) {
          parts.push(el("p", "", "Safe Anything 1.2.1 · Windows x64 · %LOCALAPPDATA%\\JarwoTerminal\\safe-anything.exe"));
        }
        if (r.findings.length) {
          const details = el("details", "");
          details.append(el("summary", "", "Periksa bukti sebelum mengambil tindakan."));
          for (const f of r.findings.slice(0, 100)) {
            details.append(el("p", "no-i18n", f.severity + " · " + f.rule + " · #" + f.file.slice(0, 12) + ":" + f.line + (f.observed_before ? " · seen before" : "")));
          }
          if (r.findings.length > 100) details.append(el("p", "", "+ " + (r.findings.length - 100)));
          parts.push(details);
        }
      }
    }
    if (error) parts.push(el("p", "err", "Safe Anything tidak tersedia."));
    root.replaceChildren(tile("Safe Anything", parts, pill(busy ? "…" : mode ?? "?", mode && mode !== "off" ? "info" : "off")));
  }

  return { root, refresh: () => request(async () => { mode = await store.backend.safeMode(); }) };
}

/** Setelan › Keamanan › Safe Anything: its own page (was under Hemat token). */
export function safePanel(store: Store): { main: HTMLElement; enter(): void } {
  const { root, body } = viewMain("Safe Anything", "Pemindaian keamanan lokal untuk perubahan agen");
  const tileOf = securityTile(store);
  body.append(tileOf.root);
  return { main: root, enter: () => void tileOf.refresh() };
}
