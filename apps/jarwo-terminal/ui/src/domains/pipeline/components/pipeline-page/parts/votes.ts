// The votes of a review: the AI reviewers' feed, the owner's last decision
// and the rounds before this one.
import type { Store } from "@app/state/store";
import { badge } from "@shared/ui/atoms/badge/badge";
import { el } from "@shared/helpers/dom";
import type { ReviewVote } from "@shared/api/types";
import { pill } from "@shared/ui/atoms/pill/pill";
import { sideRow } from "@shared/ui/molecules/side-list/side-list";
import { tile } from "@shared/ui/molecules/tile/tile";
import { statusText } from "../../../model/stages";
import type { PageCtx } from "../context";

type Review = NonNullable<PageCtx["s"]["flow"]>["pipeline"]["prd"];

export function voteRow(store: Store, vote: ReviewVote, reviewer: string): HTMLElement {
  const item = el("div", "flow-vote");
  const heading = el("div", "flow-line");
  if (vote.agent) heading.append(badge(store.agent(vote.agent)));
  heading.append(el("b", "flow-reviewer-name", reviewer), pill(statusText[vote.verdict], vote.verdict === "setuju" ? "ok" : "warn"));
  item.append(heading);
  if (vote.notes) item.append(el("p", "sp-dim no-i18n", vote.notes));
  if (vote.findings.length) {
    const findings = el("ul");
    findings.append(...vote.findings.map((finding) => el("li", "no-i18n", finding)));
    item.append(findings);
  }
  return item;
}

/** Each reviewer's last vote, by reviewer. */
export const latestVotes = (review: Review) => new Map(review.votes.map((vote) => [vote.reviewer, vote]));

/** AI voting: how many votes are in, then each reviewer's vote or wait. */
export function aiVotes(ctx: PageCtx, review: Review): HTMLElement[] {
  const { store } = ctx;
  const latest = latestVotes(review);
  const received = review.reviewers.filter((id) => latest.has(id)).length;
  const summary = review.status === "seri" ? "Voting seri. Pemilik perlu memberi keputusan." : `${received} dari ${review.reviewers.length} suara masuk`;
  const feed = el("div", "flow-stack");
  for (const [i, id] of review.reviewers.entries()) {
    const vote = latest.get(id);
    const session = store.session(id);
    const profile = store.agent(vote?.agent || session?.agent || "");
    const reviewer = profile ? `${profile.name} · Reviewer ${i + 1}` : `Reviewer ${i + 1}`;
    feed.append(vote ? voteRow(store, vote, reviewer) : sideRow(reviewer, session && !session.alive ? "Sesi berakhir tanpa suara" : "Menunggu suara", false, session ? () => ctx.open.session(id) : undefined));
  }
  const banner = el("div", `flow-review-banner ${review.status === "disetujui" ? "approved" : ""}`);
  banner.append(el("b", "", summary), el("p", "sp-dim", "Setiap reviewer bekerja di sesi terpisah. Mayoritas menentukan, pemilik memutuskan saat seri."), pill("Voting AI", "info"));
  const votes = tile("Suara reviewer", [feed]);
  votes.classList.add("flow-review-feed");
  return [banner, votes];
}

export function ownerDecision(store: Store, vote: ReviewVote): HTMLElement {
  const decision = tile("Keputusan terakhir", [voteRow(store, vote, "Pemilik")]);
  decision.classList.add("flow-review-banner", "approved");
  return decision;
}

export function reviewHistory(store: Store, review: Review): HTMLElement {
  const log = el("details", "tile");
  log.append(el("summary", "", "Riwayat review"));
  for (const round of [...review.history].reverse()) {
    log.append(el("p", "sp-dim", `Putaran ${round.round} · ${statusText[round.status] ?? round.status}`));
    const votes = new Map(round.votes.map((vote) => [vote.reviewer, vote]));
    for (const vote of votes.values()) log.append(voteRow(store, vote, vote.reviewer === "pemilik" ? "Pemilik" : store.agent(vote.agent)?.name ?? "Reviewer AI"));
  }
  return log;
}
