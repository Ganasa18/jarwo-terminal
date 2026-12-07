// Agen: the sub-agents the running sessions started (Claude Code's Task /
// Agent tool, Codex's equivalents), read from each session's transcript —
// what was asked of them and what they returned.
import { parseInput, tools, type ToolItem } from "@domains/session";
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import type { Session } from "@shared/api/types";
import type { View } from "@app/layout/rail/rail";
import type { Store } from "@app/state/store";
import { sideHead, sideRow, sideSection } from "@shared/ui/molecules/side-list/side-list";
import { tile } from "@shared/ui/molecules/tile/tile";
import { viewMain } from "@shared/ui/molecules/view-main/view-main";

interface Found {
  session: Session;
  item: ToolItem;
  label: string;
  key: string;
}

const POLL = 5000;
const MAX_SESSIONS = 8;

export function agentsView(store: Store, openSession: (id: string) => void): View {
  const side = el("div");
  const { root, body } = viewMain("Agen", "Sub-agen yang dijalankan sesi-sesimu");
  let found: Found[] = [];
  let picked = "";
  let loaded = false;
  let active = false;
  let timer = 0;

  const draw = () => {
    const bySession = new Map<string, Found[]>();
    for (const f of found) bySession.set(f.session.id, [...(bySession.get(f.session.id) ?? []), f]);
    if (!found.some((f) => f.key === picked)) picked = found[found.length - 1]?.key ?? "";
    side.replaceChildren(sideHead("Agen"));
    for (const list of bySession.values()) {
      side.append(sideSection(list[0].session.title));
      for (const f of list) {
        side.append(sideRow(f.label, f.item.result ? "selesai" : "bekerja", f.key === picked, () => {
          picked = f.key;
          draw();
        }));
      }
    }
    if (!found.length) side.append(el("p", "none", loaded ? "Belum ada sub-agen." : "Membaca sesi…"));
    const f = found.find((x) => x.key === picked);
    if (!f) {
      body.replaceChildren(tile("Belum ada sub-agen", "Saat agen memecah pekerjaan (Task / sub-agen), tiap sub-agen muncul di sini dengan tugas dan hasilnya."));
      return;
    }
    const input = parseInput(f.item.text);
    const prompt = String(input?.prompt ?? input?.description ?? f.item.text);
    const head = el("div", "tline");
    head.append(badge(store.agent(f.session.agent), true), el("span", "", f.session.title));
    const go = el("button", "btn", "Buka sesinya");
    go.type = "button";
    go.addEventListener("click", () => openSession(f.session.id));
    const acts = el("div", "vacts");
    acts.append(go);
    body.replaceChildren(
      tile(f.label, [head, el("h4", "vh4", "Tugas"), el("pre", "vpre", prompt), el("h4", "vh4", "Hasil"), el("pre", "vpre", f.item.result || "Masih bekerja…"), acts]),
    );
  };

  const load = async () => {
    const sessions = store.state.sessions
      .filter((s) => s.alive && store.agent(s.agent)?.transcript)
      .sort((a, b) => b.last_ms - a.last_ms)
      .slice(0, MAX_SESSIONS);
    const next: Found[] = [];
    for (const session of sessions) {
      const t = await store.backend.transcript(session.id, "").catch(() => null);
      tools(t?.items ?? [], "agent").forEach(({ item, step }, i) => next.push({ session, item, label: step.target.split("\n")[0].slice(0, 80), key: `${session.id}:${i}` }));
    }
    found = next;
    loaded = true;
    if (active) draw();
  };

  const tick = () => {
    void load().finally(() => {
      if (active) timer = window.setTimeout(tick, POLL);
    });
  };

  return {
    side,
    main: root,
    enter() {
      active = true;
      draw();
      tick();
    },
    leave() {
      active = false;
      window.clearTimeout(timer);
    },
  };
}
