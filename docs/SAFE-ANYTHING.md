# Safe Anything integration

[Safe Anything](https://github.com/erkamyaman/safe-anything) (MIT, Erkam Yaman) is an optional, offline source and configuration scanner. Jarwo runs one reviewed release of its CLI and treats its output as an untrusted observation. The scanner never moves a Kanban card, rejects work, starts an agent, opens an issue, edits code or resets a budget. Paths below are relative to `apps/jarwo-terminal/src/domains/` unless indicated.

The methodology for judging observations (relevance, novelty, applicability, existing controls, impact, evidence sufficiency, value of more verification) is adapted from [Claude-BugHunter](https://github.com/elementalsouls/Claude-BugHunter). Nothing from that repository is installed or run.

## Setup and modes

1. Download `safe-anything-v1.2.1-x86_64-pc-windows-msvc.zip` from the v1.2.1 release and place `safe-anything.exe` at `%LOCALAPPDATA%\JarwoTerminal\safe-anything.exe`.
2. Settings › Save tokens (Hemat token) › Safe Anything: pick a mode. The tile sits beside RTK and Ponytail.

| Mode | Behaviour |
|---|---|
| Off (default, also when `safe-anything.json` is missing) | No automatic scan. Existing behaviour, including all Kanban gates, is unchanged. |
| Advisory | Scan after an interactive edit batch and at Kanban transitions. Add a summary to the session or card. Never hold work. |
| Enforce | As Advisory. A Kanban card also needs a complete scan before completion, and a high or critical observation needs owner review. |

The mode is stored in `security.rs`'s `safe-anything.json` in the app config folder, written atomically. An unreadable mode file counts as Enforce inside the pipeline, so a corrupt setting never relaxes a gate. There is one global mode. Project-specific policy is deferred.

The executable must match SHA-256 `8279bbbf67fc2d47e24c7eb6bf0787ee00edfc70dc17d6cbd00ea73da055afb1`. The file is opened without write sharing while it runs, so it cannot be swapped between the check and the launch. Other platforms report `unsupported`.

## Execution

`security/cli.rs` runs `safe-anything . --offline --json --fail-on high` with an empty environment and `PATH`, no console window, no stdin and discarded stderr. Output is capped at 4 MiB and the run at 15 seconds, and the run stops when the owner cancels. It runs on a staged copy (`security/snapshot.rs`), never on the workspace itself. The copy holds only regular text files with known source, configuration, manifest, mobile, infrastructure and agent or skill extensions, and it excludes the following:

- `.git`, `.jarwo`, dependency and build folders, and Claude worktrees
- `docs/spec/*/pipeline.json` and `spec.json`, Jarwo's own board data
- `.safe-anything-ignore`, `.gitignore` and other ignore files
- links, reparse points and hard-linked files, which make the scan `unsupported` instead of reading outside the workspace

The scan stops at 10,000 files, 2 MiB per file or 64 MiB in total. Inputs are hashed before staging, after staging and after the run. A difference makes the result `stale`. One scan runs per workspace and two at most in total. Another request returns `busy` rather than queueing.

RTK and Ponytail never see this output. The scanner is a child process of the desktop backend, not a command run by an agent, so its JSON and exit code reach the parser unchanged.

### Result contract (verified against v1.2.1)

Exit `0` means a clean scan, `1` means a finding at or above `high`, and `2` means the scan did not finish. Any other code, malformed JSON, an unknown field, a rule outside the pinned list (`security/rules.txt`, 112 rules), a mismatched rule family, a path that was not staged or a line `0` makes the result `invalid`. The exit code must agree with the findings.

| Status | Meaning | Counts as verification |
|---|---|---|
| `complete` | finished, nothing at or above high | yes |
| `threshold` | finished, high or critical observations | yes, needs owner review under Enforce |
| `incomplete` | exit 2, unreadable or unlisted files, a file count that does not match the staged inputs, an inline `safe-anything:ignore`, or an empty scope | no |
| `invalid`, `limit` | output broke the contract or exceeded a bound | no |
| `missing`, `untrusted_version`, `unsupported` | no binary, a different binary, or this platform or file layout is unsupported | no |
| `advisory_unavailable` | the dependency lookup failed. This should not occur offline | no |
| `environment`, `permission` | process or filesystem failure | no |
| `timeout`, `cancelled`, `stale`, `busy`, `budget` | stopped, inputs changed, already running, or the card's shared recovery budget is used up | no |

Dependency advisories are excluded. `--offline` sends nothing to OSV.dev, and a `dependency` finding in offline output counts as invalid. A clean result therefore says nothing about vulnerable packages. The UI states this.

### Evidence hygiene

A stored observation holds severity, rule ID, a 64-hex SHA-256 of the workspace-relative path, the line number and whether it was seen before. The scanner's message and matched text are dropped. The SHA-256 of the file's content is kept in memory only and never serialised. Summaries and prompts show at most five observations, with a 12-hex path prefix. Identical observations are removed and counted. Board JSON stores only `security_revision`, a lookup key and never a verdict.

## Where it runs

- **Interactive sessions** (`security/interactive.rs`, called from `routes/hook/mod.rs`): a successful `Edit`, `Write`, `apply_patch` or equivalent hook in a session the owner started marks the session. The next `Stop` scans once in the background. Read-only turns never scan. The result replaces the session's status detail unless the turn, state or session changed meanwhile. Settings › Safe Anything › Scan now scans one workspace on request and lists up to 100 observations.
- **Kanban** (`pipeline/security.rs`): when the assigned worker, reviewer or tester reports a move to review, qa or selesai, or the owner moves a card to qa or selesai, the scan runs in `prepare`. It runs before the board lock and in the card's own worktree. Under the lock, `apply` checks that the card, assignment, worktree, HEAD and inputs are still the ones scanned. If not, the result is `stale`. It then writes one deduplicated note starting with `Safe Anything `. The worker's report stays the note that Review and QA read. The route the orchestrator chose stays unless Enforce holds it:
  - A pass from `dikerjakan`, `review` or `selesai` returns to owner **Review**. A pass from `qa` goes to **terblokir**. Neither costs a recovery, starts an agent or adds rework.
  - The owner moving the card to qa or selesai needs a complete scan of committed changes. A `threshold` result can only be approved from review or qa. Approving one carries through one QA run on the same inputs. The grant is kept in memory and lost on restart.
  - The merge uses the scanned commit (`security_head`). `branches.rs::checked_change` refuses a different HEAD. It also sends changes to `.safe-anything-ignore`, `.safe-anything-baseline.json` or `.gitignore` to owner review, so an agent cannot silence the scanner to pass.
- **Reviewer and QA prompts** (`objective`): only when the card's scanned revision still has observations. Review gets one batched instruction to judge relevance, history, the actual data flow and controls, and impact, and to call a false positive only after disproving the specific claim. QA gets one targeted runtime question to answer with an approved local regression on synthetic data in the VM. If coverage is missing, the environment is unavailable, the check is out of scope or the result is inconclusive, QA reports `terblokir` with REQUIREMENT or ENVIRONMENT, never a pass. A run that does not reproduce the finding does not make it a false positive. A clean scan adds nothing to any prompt and causes no model call.

## Reuse and invalidation

Revision means the SHA-256 over every staged path and its content. A complete report is cached in memory, at most 16, keyed by scope and revision. An identical revision returns the cached report (`reused: true`) without launching the scanner. Any change to any staged file, including an unchanged finding's caller, a manifest or a configuration file, produces a new revision and a new scan. A change outside the staged set, such as documentation, keeps the result. An observation with the same rule, location and file content as the previous report of that scope is marked `seen before`. This is information only: it never suppresses, downgrades or approves the observation. Nothing is persisted between restarts, and no project baseline or ignore file is honoured.

## Convergence safeguards

- A scan has a fixed scope (one workspace or worktree), purpose (one transition or edit batch), a 15-second bound and cancellation.
- Scanner output alone never sends a card back, reruns a role or schedules another scan. Under Enforce it only holds a pass for the owner.
- Duplicate reports on the same state make no change, and a replayed completion causes no extra save, as in `pipeline::tests::convergence`.
- A card at the shared 12-recovery ceiling (`MAX_LIMIT_TRIES`) gets `budget` instead of a scan.
- An unfinished scan is never reported as success. Advisory never blocks on it. Enforce keeps the card with the owner.

## Validation

From `apps/jarwo-terminal`, the results on 2026-12-21:

| Command | Result |
|---|---|
| `cargo test --locked --offline` | 284 passed, 0 failed, 5 ignored |
| `$env:JARWO_TEST_SAFE_EXE=<pinned exe>; cargo test --locked --offline -- --ignored security` | 2 passed: the real v1.2.1 binary found all six seeded cases (source code, credential, Android, Docker, MCP, skill) and the full flow ran from worker to owner review to independent QA to done with 0 recoveries |
| `cargo test` in `apps/jarwo-terminal-hook` | 32 passed |
| `ui`: `npx tsc --noEmit`, `node --import tsx --test scripts/*.test.ts` | clean, 212 passed |
| `node scripts/check-file-size.mjs` | OK |

The offline tests cover these cases:

- Off, Advisory and Enforce modes
- output validation, minimisation and deduplication
- incomplete results that must never count as clean
- reuse, and invalidation when a caller or configuration changes
- cancellation, stale results and concurrent scans
- hard links, and missing or unpinned binaries
- an Enforce hold that does not retry or reset the budget

The repository has no issue-level token or duration traces, so efficiency gains are expected rather than measured. A clean or reused scan adds no model call and no QA request by construction.

## Rollback

Choose Off in Settings or delete `safe-anything.json` from the config folder. Board JSON keeps `security_revision`, which older builds ignore. Removing `safe-anything.exe` makes any remaining mode report `missing` and does not touch the workspace.

## Deferred

- Online dependency lookup, which needs a network policy for package names
- Per-project or Dark-Factory-specific policy
- Persisted history across restarts
- Honouring a reviewed baseline
- Builds for platforms other than Windows x64
- Scanning skills and MCP configuration at install time. It is currently covered only when they live in the workspace.
