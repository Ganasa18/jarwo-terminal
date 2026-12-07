// The Pull request tab: from this branch into one chosen, a title and a
// description (the agent's summary can write it), the commits it holds, the
// checks before it is made (conflicts, unpushed commits, gh signed in), then
// "Push & buat pull request". Afterwards: its number and link. A PR already
// open for the branch is shown instead of the form.
import type { GitView } from "../../../hooks/use-git";
import type { GitPr } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { icon, ICONS } from "@shared/ui/atoms/icon/icon";
import type { GitCtx } from "../context";
import { authorMark } from "../../../helpers/author-mark";

const PR = "M6 3v12|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M18 15V8a3 3 0 0 0-3-3h-4|M13 2l-2 3 2 3";
const CHECK = "M5 12l5 5 9-10";
const UP = "M12 19V5|M6 11l6-6 6 6";
const WARN = "M12 3l10 18H2z|M12 10v5|M12 18h.01";
const SPARK = "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z";
const EXT = "M14 4h6v6|M20 4l-9 9|M18 14v6H4V6h6";
const COPY = "M8 8h12v12H8z|M4 16V4h12";

function line(path: string, tone: string, text: string): HTMLElement {
  const row = el("div", `gitp-check-line ${tone}`);
  row.append(icon(path), el("span", "", text));
  return row;
}

export function pullRequestPart(ctx: GitCtx) {
  const { hook } = ctx;
  const root = el("div", "gitp-body gitp-pr");
  const form = el("div", "gitp-pr-form");
  const flow = el("div", "gitp-row gitp-flow");
  const base = el("select", "gitp-input mono no-i18n");
  base.addEventListener("change", () => hook.setPrBase(base.value));
  const title = el("input", "gitp-input no-i18n");
  title.placeholder = "Judul pull request";
  title.spellcheck = false;
  title.addEventListener("input", () => hook.setPr({ prTitle: title.value }));
  const descHead = el("div", "gitp-row");
  const fromAgent = el("button", "gitp-link");
  fromAgent.type = "button";
  fromAgent.append(icon(SPARK), el("span", "", "Tulis dari ringkasan agen"));
  fromAgent.addEventListener("click", () => void hook.prFromAgent());
  descHead.append(el("span", "gitp-label", "Deskripsi"), el("span", "fill"), fromAgent);
  const body = el("textarea", "gitp-msg tall no-i18n");
  body.spellcheck = false;
  body.addEventListener("input", () => hook.setPr({ prBody: body.value }));
  const holds = el("div", "gitp-card");
  const checks = el("div", "gitp-checks");
  const opts = el("div", "gitp-row");
  const draft = el("label", "gitp-opt");
  const draftBox = el("input");
  draftBox.type = "checkbox";
  draftBox.addEventListener("change", () => hook.setPr({ draft: draftBox.checked }));
  draft.append(draftBox, el("span", "", "Draft"));
  opts.append(draft);
  const create = el("button", "btn pri gitp-main");
  create.type = "button";
  create.addEventListener("click", () => void hook.createPr());
  const titleField = el("label", "gitp-field");
  titleField.append(el("span", "gitp-label", "Judul"), title);
  const baseField = el("div", "gitp-field");
  baseField.append(el("span", "gitp-label", "Gabung ke"), flow);
  form.append(baseField, titleField, descHead, body, holds, checks, opts, create);
  const done = el("div", "gitp-done");
  const note = el("div", "gitp-empty");
  root.append(form, done, note);

  function update(v: GitView): void {
    const info = v.pr;
    const shown: GitPr | null = v.created ?? info?.open ?? null;
    const onBase = !!info && info.branch === info.base;
    form.hidden = !info || !!shown || onBase;
    done.hidden = !shown;
    note.hidden = !!info && !onBase;
    if (!info) note.replaceChildren(el("b", "", v.error || "Memuat…"));
    else if (onBase && !shown) note.replaceChildren(el("b", "", `Kamu sedang di ${info.branch}`), el("span", "", "Pull request butuh branch sendiri. Commit ke branch baru dari tab Perubahan, atau pindah branch lewat nama branch di atas."));
    if (shown) return drawDone(v, shown);
    if (!info || onBase) return;

    flow.replaceChildren(el("span", "gitp-bchip no-i18n", info.branch), icon("M5 12h14|M13 6l6 6-6 6", "icon arr"), base);
    const options = [...new Set([v.prBase, ...v.branches.filter((b) => b !== info.branch)])].filter(Boolean);
    if (base.options.length !== options.length || [...base.options].some((o, i) => o.value !== options[i])) {
      base.replaceChildren(...options.map((b) => Object.assign(el("option", "", b), { value: b })));
    }
    base.value = v.prBase;
    if (document.activeElement !== title && title.value !== v.prTitle) title.value = v.prTitle;
    if (document.activeElement !== body && body.value !== v.prBody) body.value = v.prBody;
    body.rows = 7;
    draftBox.checked = v.draft;

    const head = el("div", "gitp-label");
    head.append(el("span", "", `Yang masuk · ${info.commits.length} commit · ${info.files} file`), el("span", "add no-i18n", ` +${info.add}`), el("span", "del no-i18n", ` −${info.del}`));
    holds.replaceChildren(head);
    for (const c of info.commits.slice(0, 8)) {
      const row = el("div", "gitp-crow");
      row.append(authorMark(ctx.store, c), el("span", "cm no-i18n", c.subject), el("code", "no-i18n", c.hash.slice(0, 7)));
      holds.append(row);
    }
    if (info.commits.length > 8) holds.append(el("small", "gitp-hint", `dan ${info.commits.length - 8} commit lagi`));
    if (!info.commits.length) holds.append(el("small", "gitp-hint", `Belum ada commit yang tidak ada di ${info.base}.`));

    checks.replaceChildren(
      info.conflicts === true ? line(WARN, "warn", `Ada konflik dengan ${info.base}`) : info.conflicts === false ? line(CHECK, "ok", `Tanpa konflik dengan ${info.base}`) : line(CHECK, "", "Konflik dicek GitHub"),
      info.unpushed ? line(UP, "busy", `${info.unpushed} commit di-push dulu`) : line(CHECK, "ok", "Semua commit sudah di-push"),
      info.gh === "ok" ? line(CHECK, "ok", "GitHub CLI (gh) sudah masuk") : line(WARN, "warn", info.gh === "login" ? "gh belum masuk: jalankan gh auth login" : "GitHub CLI (gh) belum terpasang"),
    );
    create.replaceChildren(icon(PR), el("span", "", info.unpushed ? "Push & buat pull request" : "Buat pull request"));
    create.disabled = !!v.busy || !info.commits.length || !v.prTitle.trim() || info.gh !== "ok";
    create.title = info.gh !== "ok" ? "Butuh GitHub CLI yang sudah masuk" : !info.commits.length ? "Belum ada commit untuk diajukan" : "";
  }

  function drawDone(v: GitView, pr: GitPr): void {
    const big = el("span", "gitp-big");
    big.append(icon(CHECK));
    const head = el("div", "gitp-done-t");
    head.append(el("b", "", v.created ? `Pull request #${pr.number} dibuat` : `Pull request #${pr.number} sudah terbuka`), el("span", "no-i18n", pr.title));
    const link = el("div", "gitp-linkbox");
    const copy = el("button", "btn");
    copy.type = "button";
    copy.append(icon(COPY), el("span", "", "Salin"));
    copy.addEventListener("click", () => void navigator.clipboard.writeText(pr.url));
    link.append(el("span", "u no-i18n", pr.url.replace(/^https?:\/\//, "")), copy);
    const state = el("span", `gitp-pill ${pr.state === "OPEN" ? "ok" : ""}`, pr.state === "MERGED" ? "Sudah digabung" : pr.state === "CLOSED" ? "Ditutup" : "Terbuka");
    const acts = el("div", "gitp-row center");
    const open = el("button", "btn pri");
    open.type = "button";
    open.append(icon(EXT), el("span", "", "Buka di GitHub"));
    open.addEventListener("click", () => hook.openPr());
    const hist = el("button", "btn");
    hist.type = "button";
    hist.append(icon(ICONS.clock), el("span", "", "Lihat riwayat"));
    hist.addEventListener("click", () => hook.setTab("history"));
    acts.append(open, hist);
    const card = el("div", "gitp-done-card");
    card.append(big, head, link, state, acts);
    const tip = el("div", "gitp-tip");
    tip.append(icon(PR), el("span", "", `Commit berikutnya di ${branchOf(v)} ikut masuk ke PR #${pr.number}.`));
    done.replaceChildren(card, tip);
  }

  const branchOf = (v: GitView) => v.pr?.branch ?? v.status?.branch ?? "";
  return { root, update };
}
