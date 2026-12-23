# Foundation decisions and brownfield backlog

Baseline 0a3ecf6 plus local changes. The supplied audit summary is the comparison point. No standalone dated SwarmEvolve audit was located. The earlier history judgments are in pipeline/tests/history.rs and the results are in CONTEXT-CONTINUITY.md. Git history shows bounded rework and revision checks (f7e17bd), continuity (e507ad4), owner-controlled memory (7e7e9a0), incremental linked indexes (ef08435) and worktree access (625885a). Their order relative to the audit is unknown.

## Decisions before implementation

Use existing blueprint issues and owner decisions. No runtime BMAD roles. A completion decision and an observed exit are distinct facts. Retain the existing report contract and expose its trust level even when automation accepts it. Never run arbitrary commands extracted from notes. The only new execution observation will be of an already requested qa_app build. Do not use mutable pipeline JSON as authority for subsequent approvals.

1. P0. Separate agent claims from build receipts. Bind a receipt to the active job, source archive and attempt. Reject a contradictory successful QA report for an unfinished or failed desktop job. Test malformed results, cancellation isolation and legacy cards.
2. P0. Check stale review and QA reports, dependencies and integration recovery using existing replays. Preserve the verified commit merge, bounded revision policy and owner path. Check required report routing before optional QA classification.
3. P1. After the trust distinction, account for lifecycle time at existing save boundaries. Expose diagnostics in the board response. Test replay, restarts, queue transitions and missing information. No transcript scans or new inference in the write lock.
4. P1. Run the full suite and a reproducible retrieval experiment against repository files and fixtures. Require ranked relevance and cost measurements before changing retrieval defaults.
5. Deferred. Obtain independently attributable provider events and real workload samples before optimizing scheduling or selecting another retrieval backend. Candidate search remains unauthorized.

## Current architecture and changes

Paths below are relative to apps/jarwo-terminal/src/domains. The existing local edits include QA media and session and review changes. The measurements include them.

* pipeline/orchestrator.rs and orchestration.rs retain one active worker per card, queued reviews and testers, optional Dark Factory progression, session limits and owner decisions. issues.rs waits for completed dependencies. review.rs and revise.rs retain blueprint votes, owner decisions and revision prompts. No extra worker, classification, test execution or polling loop was added.
* pipeline/levels.rs selects model levels from labels, JEV or fallback and handles escalation. jev/mod.rs checks the daily allowance before requests and accounts for usage. qa_flow.rs applies explicit policy before consulting JEV on ambiguous VM choices. The design UI in ui/src/domains/design/agent/agent-refs.ts respects the owner's design switch. JEV has no authority over command evidence. agent/token_tools.rs manages RTK hooks and Ponytail plugins. session/launch.rs retains CLI-specific startup, managed sessions and resume checks.
* pipeline/tool.rs checks assignment, owner cancellation, replay and reviewer independence. The session ID may be supplied by the caller when the transport lacks one. This is attribution under the existing local trust model. A PTY exit belongs to the CLI. Neither its screen, a PostToolUse hook, nor a structured PASS establishes an inner process exit. No third-party CLI changes were made.
* pipeline/convergence.rs already rejects contradictory failures, blocking findings, repeated evidence and stale review or QA assignments. A required worker report was checked only on direct automatic completion. Missing reports on the AI-review route now go to owner review too. The compatible automatic workflow still accepts well-formed agent claims where configured. **Done is a workflow state. It does not certify that tests ran.** A strict independent test gate would require a trusted project command manifest or attributable CI results and an explicit policy change. No test runner is inferred from a note.
* pipeline/history.rs now marks retrieved completion reports as agent-reported and unverified. Existing fingerprint, forgetting and historical-only rules stay in force. The earlier independent reviewer designation describes a separate session.

## Evidence boundary

For an already requested desktop QA build, qa/app.rs runs the existing shell command inside the builder. The enclosing shell redirects combined output to the existing temporary build log and emits the numeric result on its own stdout. qa/docker.rs retains the Docker client's process exit separately. A valid matching result gives executed_passed or executed_failed for that **command only**. A transport failure, preparation failure or missing/mismatched marker gives infrastructure_failure. A successful command can still fail packaging or opening. A live failed or unfinished desktop job contradicting tester completion sends the card to the owner with no automatic retry. Missing jobs supply no proof. Browser and CLI testing retain their report workflow.

The latest observed desktop job is sampled at report or teardown while bound to the tester. Completed jobs include card and session IDs, a local invocation ID, assignment commit and tree, container cwd, command and requested-image hashes, wall timestamps, process status and optional archive hashes. Source and built tar files are streamed once each up to 64 MiB per archive. Larger or unreadable archives yield null. The digest identifies bytes, not a retained artifact. Logs remain ephemeral. Existing VM recordings may be available through card.recordings. No raw build command, output, conversation, credential or new test artifact is copied into telemetry. The existing failure response can still include its log tail.

A VM name is reused across attempts. Jobs now retain the initiating tester and an invocation ID, including while running. Polls are pinned to that invocation and cannot inherit another tester's result. The temporary directory and builder container use the invocation ID so late cleanup cannot remove their replacements. Cancellation is checked after packing, after builder startup and before opening. The VM and build cache still use their existing names. An operation already in flight can race teardown. A host crash can leave temporary files or a builder until its sleep limit expires.

Previously any error reading app.exit was interpreted as a successful launch. A single bounded probe now requires a positive process liveness check after the existing five-second delay. An exit file, malformed response or Docker error cannot establish launch success. Process liveness alone does not establish UI readiness or acceptance.

Only a current in-memory job can contradict a pass. Polling reuses it. A replacement job supersedes the previous observation. Running jobs have no final exit. A crash, session loss, early cancellation, concurrent replacement or teardown can lose observations. The builder image and shell are trusted for this protocol. An agent-selected command can do nothing successfully. Image tags, network dependencies, shared build caches, ignored files, app URLs and external service state cannot be attested. No signed or tamper-resistant provenance is claimed.

pipeline/branches.rs compares HEAD and tree plus nonignored local file content, excluding board writes. convergence.rs also checks criteria and relevant blueprint documents. A revision, tracked test, dependency lockfile or configuration change during verification invalidates the assignment. Outside Git the code snapshot can be empty. A snapshot at launch and report cannot detect every intermediate change. The assignment revision is not asserted to be an atomic checkout of the tar. Archive digests are historical only. There is no cross-run reuse where environment or artifact equivalence is unknown. Existing valid reports are not rerun by telemetry.

## Integration, limits and recovery

Managed work starts from the current checkout's branch, creates dev/<blueprint>, then issue/<id> in a worktree. Review merges the approved commit into dev. QA exercises that integration checkout before completion. There is no automatic promotion to the production branch. With worktrees disabled or outside a repository root the fallback shares the owner's workspace and limits writers within the board. It provides no branch isolation.

Failed QA leaves the merge in dev. A bounded correction on the issue branch can merge again. For unrecoverable failures the owner should hold promotion, inspect dependent changes and revert the offending commit on integration or submit a corrective commit, then reverify. Unrelated workers can inherit unverified changes from dev. Concurrent merges can invalidate ongoing QA and cause an owner stop. Completed cards are not recursively re-certified. Scheduling requires completed declared dependencies. Manual moves into QA could previously merge before dependencies finished. kanban.rs now applies the same dependency check to QA and completion. Manual owner decisions remain possible.

The in-process pipeline/store.rs lock, remote guards, revision increments and infra/platform.rs synced temporary-file replacement are retained. Git, Docker and board writes are separate operations. The restart checkpoint charges recovery before restarting. Existing limits include two reviewer revisions, configured QA failures, a combined rework check, two ordinary QA retries and a shared twelve-recovery ceiling. Duplicate blocker evidence cannot buy another automatic revision. Cancellation and stale returns remain guarded. These controls do not guarantee cross-process exclusion.

## Reading the measurements

The existing pipeline open response includes issue_metrics. The corresponding pipeline.cards[].diagnostics in pipeline.json holds stage accounting, the last agent report, most recent VM routing decision, QA claim, observed revision requests and last desktop job. A disabled or declined VM is skipped. Deterministic exclusion of non-app files is not_applicable. Queued is a routing decision, not an outcome. Historical observations can belong to earlier attempts. Inspect session IDs and timestamps. Do not grant approvals from these editable fields.

Stage milliseconds are measured wall time between persisted transitions plus the current interval at read time. They include downtime and waits, not CPU time. Execution combines assigned worker, AI review and QA. Queue combines waiting in progress, AI review queue and QA queue. Backlog and owner review remain separate. Older cards have no backfill. First pass is derived from observed completion, one worker attempt, at most one review and QA attempt, and no observed blocks, returns, recoveries, conflicts or revisions. It can be unknown. Labels and current level are the existing classification. Rejection counts measure recorded returns, not confirmed defects.

PreToolUse counts are sampled on terminal worker, review and QA reports, including rejected stale verdicts. The last report records attempt numbers. The board summary exposes stale_reports, worker_retries, qa_retries and observed_hooks. Hook totals add only the increment since the previous sample for each role and session generation. A new process gets a fresh counter. No more than one cursor per role is needed. The read counters recognize Read and read_file with a file_path or path. Adjacent identical paths use a process-local keyed hash. No path or hash is persisted by these counters. Different line ranges can count as consecutive reads. A session lost before a report supplies no sample. These are counts of observed events. They can include repeats and exclude unhooked tools. Null means unavailable. Model calls, input/output tokens, confirmed defects and actual billed cost are unavailable per card. Existing transcript and usage readers can show partial provider or session usage, but a resumed thread or daily total cannot safely be allocated to an issue. No new transcript reads. PTY command exits are unsupported. No estimated provider consumption is persisted.

No production pipeline.json history was available here. Replays establish the handling of duplicate findings, recovery charges, stale commits and idempotent reports. They do not establish the frequency of wasted effort. Compare queue versus assigned time, QA attempts versus returns, recovery and conflict counts and first-pass outcomes within comparable labels and levels before changing scheduling. Consecutive reads can be productive. Redundant calls, provider delays, context reconstruction failures and model misassignment cannot be inferred from hook volume. Investigate repeated failures with unchanged inputs separately from productive revisions with new evidence.

## Verification and cost

Run from apps/jarwo-terminal on Windows using the locked dependencies.

```text
cargo test --locked --offline
cargo test --locked --offline history:: -- --nocapture
cargo test --locked --offline diagnostics_overhead -- --ignored --nocapture
cargo test --locked --offline repository_retrieval -- --ignored --nocapture
```

The initial sandbox blocked Git sh signal pipes. Outside it the baseline passed 326 with five ignored in 10.37 s. The changed suite passed 337 with seven ignored in 11.45 s. Both new ignored measurements passed separately. Five preexisting live/plugin, Docker and pinned scanner cases remained unrun. The Docker engine pipe was absent. A local Git sh check of the wrapper using a temporary log returned matching statuses 0, 1, 7 and 127 even with misleading output in the log. A second Git sh check exercised a live PID, zero, a malformed PID and a recorded exit 7. The failed-job and reused-name tests use simulated jobs. No commercial CLI, live Docker, provider billing or release performance was verified.

In a debug microbenchmark with 100 minimal active cards, recording an unchanged stage took 2.41 microseconds per board. Pretty JSON grew from 95,419 to 135,519 bytes. Mean serialization took 3.30 versus 5.30 ms over 20 samples. Constructing the summary averaged 2.53 ms. Disk sync, populated receipts, archive hashing and frontend costs are outside this measurement. Suite wall times are descriptive only.

## Retrieval experiments

The existing eight-card history fixture reproduced CONTEXT-CONTINUITY.md exactly. Board order found 4/9, FTS5 8/9 with 8/10 returned precision, lexical 8/9 with 8/8 returned precision. Both search methods had MRR 0.889 and zero hits on two negatives. The Indonesian paraphrase remained a miss. The fixture includes a superseded decision. Separate tests cover changed and forgotten evidence. The 1,100 lexical searches with serialization took 49.4 ms and returned 213,200 bytes.

knowledge/index/evaluation.rs adds 14 manually labeled queries over 132 local source and architecture files. Each has one intended navigation target. Queries cover functions, literal errors, bilingual questions, related failures with different wording and architectural decisions. Historical issue judgments remain synthetic. Repository precision uses five slots including empty ones. Top-one navigation is a usefulness proxy. Real end-to-end task success and provider token counts were unavailable.

| Method | Recall@5 | Precision@5 | MRR | Top one | Median ms | Context characters |
|---|---:|---:|---:|---:|---:|---:|
| Current index | 9/14 | 9/70 | .550 | 7 | 27.760 | 7,718 |
| FTS5 BM25 OR | 12/14 | 12/70 | .732 | 9 | 1.473 | 15,587 |
| Function definitions only | 3/14 | 3/70 | .214 | 3 | .011 | 467 |
| Path components | 2/14 | 2/70 | .143 | 2 | 1.449 | 2,550 |
| Definitions then FTS5 | 12/14 | 12/70 | .821 | 11 | 1.691 | 15,587 |

The production index keeps up to 600 distinct terms per file and requires a strict majority of query terms. Its cold refresh took 1.310 s and 363,993 bytes, unchanged refresh 49.7 ms. Disposable in-memory FTS5 plus a simple Rust definition map took 77.9 ms to build and 1,933,312 SQLite bytes excluding the map. These have different durability and privacy properties. Lexical search reloads JSON and already extracts lines before the common snippet pass. The other methods use warm memory. This is not a controlled backend speedup. Context totals count paths and up to three matching lines per file. At an illustrative four characters per token the lexical and combined outputs would be about 1,930 and 3,897 tokens across all queries. These are estimates only.

The combined method still missed the two paraphrases about crash recovery and repair loops. Test a definition-first fallback with a tighter snippet cap on held-out tasks before changing defaults. FTS5 stores file content, which needs exclusion, consent, deletion and freshness parity. No suitable local embedding runtime or cached model was identified in the checked environment. Semantic and vector hybrid quality remain unmeasured. If paraphrase failures persist, evaluate a local model on opt-in, digest-bound snippets using a disposable table in existing SQLite and a bounded linear scan. Require improved held-out task success at comparable latency and context cost. No vector database or runtime retrieval change was introduced.

## Search index

The product knowledge search moved from the word index above to definitions and then FTS5, with a cut for weak matches and better chosen lines. The limits were chosen on the 14 queries above (tuned). The 14 held-out queries over the UI sources were written before their first run; two of their expected paths were wrong and were corrected before any result was seen, and nothing was changed after it. Run it with `cargo test --offline repository_retrieval -- --ignored --nocapture`.

| Queries | Index | Recall@5 | MRR | Top one | Context characters | Files for 4 absent topics |
|---|---|---:|---:|---:|---:|---:|
| Tuned, 140 files | before | 9/14 | .550 | 7 | 7,715 | 0 |
| Tuned, 140 files | now | 12/14 | .821 | 11 | 14,573 | 2 |
| Held out, 577 files | before | 5/14 | .274 | 3 | 14,729 | 0 |
| Held out, 577 files | now | 9/14 | .560 | 7 | 18,528 | 2 |

The gain costs context: 26% more characters on the held-out set, 89% more on the tuned one. Paraphrases and questions in Indonesian about English code still miss. One person wrote and labelled both sets, and no agent's task success was measured. In a debug build the 577 files took 2.5 to 5.2 s to index the first time, 46 to 51 ms when nothing had changed, 1.4 MB on disk, and a search a median of 3.6 ms.

The table is contentless: the file on disk holds each word and its places, so sentences are not readable in it, but someone with the file could work out much of the word order. It stays on the PC, skips secrets-like and excluded files, is built again when the patterns change and is deleted when a repo is unlinked. An older index is replaced at the first refresh. Rolling back needs no migration: the earlier build makes its own index again and leaves the `.db` files unused.

## Candidate search and rollback

Keep the single-worker baseline. A successful build cannot select the best implementation. There is no reproducible task-level advantage, independent objective evaluator, side-effect containment or shared provider budget demonstrated here. Only after separate approval, compare at most two candidates against one worker on an objective failing test or benchmark. Pin identical starting states, isolate worktrees and external effects, share a time and token budget, apply deterministic acceptance constraints and existing review and QA, cancel and clean up losers, and measure success, latency and total cost. This would be best-of-two search, not native latent SwarmEvolve.

To roll back, stop active runs, preserve pipeline.json and recordings, and redeploy the prior build. The additive fields are optional and older writers may drop them. No settings, index or database migration is required. Revert just the foundation hunks if rolling back source, preserving existing local edits in pipeline/view.rs, qa/tool.rs and qa/mod.rs. A binary rollback does not undo Git merges or external side effects.
