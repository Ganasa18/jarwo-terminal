# Pipeline convergence audit and rollout

Baseline commit `730cea5aa7dc28e543920d68baba19938a36e44a`. Paths below are relative to `apps/jarwo-terminal/src/domains/pipeline/` unless indicated. The checks run in the desktop backend. No new service, queue, schema migration, CLI dependency, model call or board column was added.

## Execution path and retained safeguards

1. The window calls `ui/src/domains/pipeline/api.ts` through `src/routes/ipc/pipeline.rs`. Phones use `src/routes/ws/pipeline.rs` with a revision or round guard. Both reach the same Rust operations. In `review.rs`, `gate`, `review_start`, `tally`, `review_decide` and `review_skip` govern PRD, flow and design approvals. Owner decisions override AI votes. Ties go to the owner. Existing projects can use PROJECT.md and optional stages via `requests.rs::stages_set`. Blueprint voting is separate from code review.
2. `issues_start` or `requests.rs::issues_request` launches a generator. `issue_tulis` reaches `issues.rs::submit_issues` through the hook relay, `src/routes/hook/mod.rs` and `tool.rs::run`. Owners can use `kanban.rs::card_add`. Parsing, ID checks, a limit of 80 cards, dependency validation and Kahn's algorithm precede scheduling. `ready` orders by priority then position. `waiting_ready` handles early manual assignments.
3. `orchestration.rs` loads `.jarwo/orchestration.json`. Manual, semi and dark presets retain owner overrides. `agent_for`, `levels.rs::assign`, `concrete`, `higher` and `untried` select by explicit choice, labels, model level, optional Jev classification, quota and fallback. The existing route is the adaptive strategy. No additional planning or candidates are requested.
4. Issue submission, owner start and eligible manual moves trigger `orchestrator.rs::orchestrate`. `watch` deduplicates the in-process registry. A single 3-second ticker runs `tick`. `view.rs::open` and `resume_all` restore watchers. Pausing dispatch still lets assigned work, manually queued cards, reviews, QA and cleanup proceed. Stopping a session is a separate cancellation.
5. `start_card`, `start_reviewer` and `qa_flow.rs::qa_tick` use `start`, `spec_dir` and ignored `.jarwo/tasks` files. CLIs read scoped instructions, edit files, run tools and report through `kanban_lapor`. `../session/launch.rs` applies plugin hooks, starts the PTY and bounds prompt delivery retries. `../session/sessions.rs` tracks activity, permission waits and terminal history. Reusing a live worker for a focused correction and reviewing the previous diff avoids replaying full history.
6. `tool.rs::report`, `after_worker`, `after_reviewer`, `after_tester` and `advance` implement backlog → dikerjakan → configurable owner review, AI review or direct pass → optional qa → selesai. Unresolved work can enter terblokir. `kanban.rs::card_move` and `card_revise` retain owner control. `branches.rs` uses issue worktrees and a blueprint dev branch when available. Merge precedes QA. `passed` routes by policy, labels, files and optional judgment. QA uses a separate tester and Docker VM. `../qa/progress.rs` bounds display inactivity and total runtime. `end_run` keeps recordings. `tidy` handles finished worktrees.
7. `waits.rs` handles interruptions, stalls, holds and QA recovery. An AI reviewer that ends or goes quiet without a verdict is replaced twice (a usage limit: up to 12 times, after its wait) before the card blocks. A blocked card the owner moves to Review joins the AI review queue in dark factory, unless its rework is used up. Results count as `PASS | check | result` at the start of a line or after a sentence; `FAIL` is read the same way. The ticker stops backlog dispatch on a closed gate, consecutive blocks, launch failure, no runnable work or completion. `store.rs::edit` serializes changes with a process mutex and atomic replacement of `docs/spec/<blueprint>/pipeline.json`. Card notes, counters, findings, recordings, review rounds and the 80-line orchestration log persist. UI and phone events announce saves.

## Baseline, priorities and changes

No representative issue-level durations, billing or token traces were found in the repository. Frequency in production is unknown. Priorities reflect reproduced consequences and implementation risk. The first seven offline tests were run against the original backend before changes. Six failed and the ordinary owner-approved path passed. All seven then passed. The stale QA case was subsequently strengthened to move between two real commits.

| Priority and confirmed path | Before | Implemented behavior |
|---|---|---|
| High · `tool.rs::report`, `branches.rs`, `qa_flow.rs` | QA saved HEAD without comparing it. Review had only a prior diff base. A stale verdict completed the fixture. | Snapshot before launch. Check Git HEAD, tree, local changes and issue inputs on return. Changed or unreadable evidence stops the verdict. Merge the verified commit in managed worktrees. Preserve dirty folders. |
| High · `orchestrator.rs::advance`, `waits.rs::qa_again` | QA still queued at 12 worker recoveries. Review, QA and conflicts had independent allowances. | One card recovery counter covers automated retries, replacements, resume, QA recovery and send-backs. Additional rework limits apply below. |
| High · `tool.rs`, new `convergence.rs` | An empty direct pass with required tests and a pass containing a blocking defect both reached Done. | Missing direct evidence goes to owner Review. Contradictory passes block. Rework needs new evidence. Managed automatic merges route empty changes, dirty work, selected policy changes and test deletions to owner Review. |
| High · `waits.rs`, `../session/launch.rs`, `../session/sessions.rs` | An owner-stopped worker could re-enter the same tick. Separate stall and exit scans could select the same worker. CLI self-update could race recovery. | Cancelled assignments block individually. One recovery decision per assignment. The ticker owns card restarts. Quiet reviewers also time out. Ordinary terminal restart behavior remains available. |
| Medium · `store.rs`, `tool.rs`, `kanban.rs`, `issues.rs` | Three replayed completions made three extra saves. A late hint changed Done. Same-state moves could restart dispatch. Duplicate generation could reach Jev before rejection. | Zero extra saves in the replay. No hint mutation. No same-state restart. Reject known stale submissions before classification and check again under lock. Clearing invalidates the generator. |
| Medium · `issues.rs`, `orchestrator.rs`, `branches.rs` | Waiting cards could fill all slots ahead of their prerequisites. Fallback work shared a checkout. | Allow one ready prerequisite when every worker slot waits. Serialize ordinary worker dispatch in a shared checkout within a board. |
| Supporting · `model.rs`, `mod.rs`, `tests.rs`, `tests/convergence.rs` | Latest findings alone could not identify earlier rejected trees or resolved evidence. | Defaulted card fields reference original notes and record rejection source, tree and resolution. The policy is shared across roles. Offline tests exercise the production decisions. |

## Decisions, evidence and bounds

- Existing MCP arguments and status values remain. Automatic verification now asks for `PASS | check | observed result` in `catatan`. A blocking finding uses `BLOCKING | location | defect | evidence | requirement | expected | recheck`. NON_BLOCKING, SUGGESTION and INFORMATIONAL stay in notes. Repeated location and evidence, including resolved findings, cannot independently trigger rework. A new observation can. A return to an unresolved rejected Git tree stops before another review.
- REQUIREMENT and ENVIRONMENT ask for owner action. TRANSIENT worker failures use the existing retry policy and delayed backlog. IMPLEMENTATION needs a failure, different correction and recheck. Unclassified worker blocks stop. Legacy QA inability to run retains bounded retry. QA readiness has a 15-minute wait bound. Rate limits use the existing reset estimate or fallback hold.
- The existing 12-recovery ceiling now applies across automated paths on one card. The blocked-worker retry limit remains one. Ordinary QA recovery allows two retries. Review and conflict limits remain two each. Combined automatic reviewer, QA and conflict corrections are limited to the larger of two and the configured QA limit, with each role still subject to its own limit. A normal first worker, reviewer and tester are tracked separately. Passing needs no more cycles. Exhaustion never grants approval.
- The existing board and owner controls remain. Older JSON loads with defaults. Legacy in-flight Git reviews lacking a matching revision may require owner intervention. Unstructured reports can require owner review or block. Stopping a worker now leaves it blocked until explicit action. No switch disables safety checks. Existing optional QA, branch, model and review settings still apply.

## Validation and measurement limits

From `apps/jarwo-terminal`, run `cargo test --locked --quiet` or filter with `pipeline::tests::convergence`. From its `ui` folder run `node --import tsx --test scripts/pipeline-workflow.test.ts`. From the repository root run `node scripts/check-file-size.mjs`. Windows sandbox restrictions on Git signal pipes and Node child processes required running the full suites outside that sandbox.

| Offline check | Before | After |
|---|---:|---:|
| Rust passed / failed / ignored | 251 / 0 / 3 | 284 / 0 / 3 |
| Workflow UI passed / failed | 14 / 0 | 14 / 0 |
| Extra saves for three duplicate completions | 3 | 0 |
| Worker / reviewer / tester attempts in owner-approved fixture | 1 / 0 / 0 | 1 / 0 / 0 |

The comparison above uses the original audit checkout. The PR is based on `main` at `c30a100` and excludes three unrelated feature commits. On that base, the Rust suite passed 273 tests with 3 ignored and no failures, including all 33 new tests. All 14 workflow UI tests passed.

The 33 new tests cover the requested scenarios at the applicable boundary. Scenarios 1, 15, 17 and 20 exercise ordinary completion. Cases 2–5 and 7–9 use targeted corrections, repeated evidence, Git proposals, failed checks and contradictory benchmarks. Cases 6, 10–14, 16, 18 and 19 exercise infrastructure, shared limits, cancellation, duplicate delivery, interruption, stale state and clarification. The correction fixture substitutes the CLI handoff. Cancellation injects stopped session IDs. Nested work means pipeline-created follow-up sessions. No population engine, paid model, live PTY or Docker workload was exercised. Ignored tests remain excluded.

These are deterministic safety results. No production success rate, latency or token saving follows from them. The prompts add evidence instructions and Git checks add local work. To compare live runs, pair the same issues, commits, provider versions, settings and environment. Retain every terminal outcome including cancelled, blocked and exhausted cards. Record first-pass acceptance, attempts, duplicate deliveries, elapsed time, calls, tokens and cost per outcome before choosing any new runtime or spending limit.

## Residual risks, rollout and rollback

- The application has no trusted universal test runner. Report formatting cannot prove a command ran. File heuristics do not detect every weakened assertion, disabled test, hardcoded output or changed business rule. For high-impact work keep owner review and independent protected CI. Non-Git workspaces lack source revision proof. Ignored files, deployed URLs and external services can change outside Git.
- The mutex is process-local. Git, VM and CLI actions cannot commit atomically with JSON. Long operations still hold the lock. Cross-blueprint reuse of issue branch names, external edits, simultaneous generator classification and a crash before the cancellation marker is saved remain risks. CLI-internal delegation, tool repetition and spending are outside the card counter. Quota and owner waits can remain idle. No new dollar, token or global elapsed-time cutoff was inferred.
- Start with a disposable workspace and the current approval policy. Preserve pipeline JSON, orchestration settings, worktrees and recordings before rollout. For rollback pause dispatch, finish or explicitly stop assigned sessions, retain evidence and redeploy the baseline binary. Older writers may discard new JSON fields. Restore a saved snapshot only after reconciling later Git and owner actions. Reverting the application does not undo merges.
- [SwarmEvolve](https://github.com/Qile-J/SwarmEvolve) describes latent collaboration on scored scientific programs. This CLI workflow lacks a comparable evaluator and candidate isolation for shared side effects. No measurable adoption benefit was established. Retain the standard path and deterministic deduplication. No shadow runs were warranted.

## SwarmEvolve assessment (2026-12-23)

A read-only audit against the paper ([arXiv 2611.08483](https://arxiv.org/html/2611.08483v1), Appendix A.1 included) and its repository, checked again on `main` at `8cfb94c`. The repository publishes benchmarks and baselines only ("code will be released soon"), so there is no reference implementation to port.

**Classification: not implemented.** The pipeline is conventional multi-agent orchestration: one worker per card, then owner or AI review, QA, and model levels chosen by Jev (`levels.rs`). `parallel` counts different cards at once, never candidates for one card. Jev picks a level (`levels.rs`) and judges whether QA needs a VM (`qa_flow.rs`); it does not decide on swarms, candidates or early stops.

| Capability | Status | Where it stands |
|---|---|---|
| Refinement, hybridization, exploration and fresh-start swarms | Missing | One worker per card; corrections go through revise. |
| Candidate generation, archive and evolutionary selection | Missing | Card history and rejected git trees exist, not a scored population. |
| Novelty filter, diversity and synthesis | Missing | `convergence.rs` deduplicates review findings (location and evidence), not candidates. |
| Parameter tuning agent | Missing | |
| Semantic or embedding similarity | Missing | History and product knowledge search are lexical; no vector runtime. |
| Deterministic evaluation | Partial | Git HEAD/tree checks, `PASS \| check \| result`, risky changes routed to the owner, QA VM. No numeric score that could rank candidates. |
| Compact text communication (A.1) | Partial | Structured, evidence-based lines between roles, not between candidates. |
| Iteration bounds and termination | Present for the normal path | 12 recoveries per card, two revisions per role, rework only with new evidence, owner cancellation. |
| Latent reasoning, KV-cache communication | Not applicable | Needs an open-weight model with KV access; Jarwo drives commercial CLIs through a PTY. |

Prerequisites a swarm would need and the pipeline lacks: several isolated worktrees per card, one shared token budget across candidates, and an objective evaluator. The paper's throughput gain comes from latent communication on a local GPU; in its A.1 study longer text lowered throughput (734 to 402 programs per hour).

**Next step (P1):** record per card the attempts, first-pass acceptance, elapsed time, calls, tokens and outcome, as proposed above. Revisit candidates per card only for cards with an objective evaluator (a reproducible failing test or a benchmark), selected by tests and metrics rather than model opinion, after that data shows a benefit. No new agents, vector store or board stage are recommended.
