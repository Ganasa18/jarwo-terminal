# Refactor progress — modular, domain-driven, ≤ 800 lines per file

Status: **done, not committed** (branch `refactor`, to be merged into `main`).
Started and worked on: 2026-12-06. The resulting layout and its rules are
described in [../ARCHITECTURE.md](../ARCHITECTURE.md); this file records what
changed, how it was checked, and what is left.

## Goals

1. Modular folders by domain (Domain-Driven Design), in the backend and the UI.
2. Backend: a `routes/` layer with one module per API area (window IPC, phone
   WebSocket, hook/MCP tools), thin: read the request, call a domain, reply.
3. At most 800 lines per source file, checked by a script.
4. Remove dead code.
5. UI: a request client with middleware and a template for writing new ones;
   helpers in their own folder.
6. UI: view state in hooks (`useX()`), separate from the components that draw.
7. UI: a global atomic component kit (atoms / molecules / organisms) and one
   folder per component (container + parts + its own stylesheet).
8. The app behaves exactly as before.

## Decisions

| | Decision |
|---|---|
| Generated data (`icons`, `objects`, ~1,600 lines each) | moved to `.json` (exempt from the line limit) |
| Folder names | `domains/`, `routes/`, `infra/`, `helpers/` |
| `jarwo-terminal-hook` crate | tidied lightly (`relay/`, `mcp/`) |
| Domains calling the phone server | replaced by an event bus (`infra/events.rs`) |
| UI state primitive | written here (`shared/state`, ~70 lines), no new dependency |
| One barrel per domain | rejected: importing one name evaluated the whole domain (xterm's CSS broke the Node tests). Domains expose `index.ts` (API, models, hooks — no DOM) and one `index.ts` per component instead. |
| A `timeout` middleware | not written: nothing needs it, so it would be dead code. `_template.ts` makes it a few lines when needed. |
| `SampleBackend` as a transport | not done: it implements the same `Backend` contract, which `tsc` now checks against every domain's API |

## Baseline (before the refactor)

| Check | Result |
|---|---|
| `cargo test` app / hook | 132 / 32 passed |
| `npm run build` | ok |
| `tsx` unit tests | 110 passed, **4 failing before the refactor** (draw-concepts #5; draw-ops #21, #27, #29) |
| `scripts/verify-input-queue.ts` | ok |
| `scripts/verify-pipeline-ui.mjs` | **broken before the refactor** (clicked the rail before the page was ready) |
| Python Playwright tests | cannot run here (Playwright is not installed) |

## What changed

### Backend (`apps/jarwo-terminal/src`)

- 41 flat files in `terminal/` (plus `agent_hooks/`, `usage*.rs`, …) →
  `app/ routes/{ipc,ws,hook}/ domains/ infra/ helpers/`.
- `commands.rs` (one `match`, 102 methods) → 15 modules in `routes/ipc/`
  (`route` + `call` each, dispatched through a `ROUTES` table).
- `remote.rs` split by job: the transport became `infra/ws_server.rs`; its
  request handler became 9 modules in `routes/ws/`; pairing moved to
  `routes::ws::authenticate`.
- Hook-pipe dispatch (MCP tools, hook events, permission requests) →
  `routes/hook/`.
- `infra/events.rs`: domains emit, the phone server forwards. `sessions`,
  `pipeline`, `spec`, `design/review` and `remote/permissions` no longer call
  the phone server.
- `pipeline.rs` (1,643 lines) → 11 files, the largest 240.
- `now_ms` existed three times → `helpers/time.rs`. Parameter reading →
  `helpers/params.rs`.
- Dependency direction checked: no domain imports `routes`/`app`; `infra`
  imports no domain.
- Dead code: the Tauri command `terminal_open_window` (its only caller was dead).
- `jarwo-terminal-hook`: `main.rs` 558 → 147 lines (`relay/payload.rs`,
  `relay/normalize.rs`, `relay/reply.rs`), `mcp.rs` → `mcp/{mod,tools}.rs`.

### UI (`apps/jarwo-terminal/ui/src`)

- ~180 files in one folder → `app/ shared/ domains/ dev/` (700 imports
  rewritten), with the aliases `@app @shared @domains @dev`.
- `shared/api`: request client, middleware (`error`, `logger`, `dedupe`,
  `_template.ts`), Tauri transport, events. The 150-method `TauriBackend` →
  one `api.ts` per domain, composed in `app/backend.ts`. Unit tests:
  `scripts/api-client.test.ts`.
- `shared/state` (`createState`, `latest`) and hooks for the large views:
  - Pipeline: `pipelineView` (487 lines in one function) → `hooks/use-pipeline.ts` + container + 6 parts
  - Spec: `specView` (436) → `hooks/use-spec.ts` + container + 7 parts
  - Code/IDE: `ideView` (497) → `hooks/use-editor-tabs.ts` + `model/file-score.ts` + container + 6 parts
  - Design list: `designManager` (421) → `hooks/use-design-list.ts` + container + 4 parts
  - Chat: `ChatView` (482) → `hooks/use-transcript.ts` + container + 4 parts
  - Design canvas page: `drawView` (657) → `hooks/use-design-files.ts` + container (248) + `context.ts` + 8 parts
  - Inspector: `DrawProps` (620) → container (255) + `context.ts` + 7 new sections (`arrange`, `component`, `size`, `text`, `fill`, `effect-list`, `canvas-empty`)
  - Design side panel: `DrawSide` (572) → `hooks/use-side-folds.ts` + container (50) + `context.ts` + 4 new sections (`controls`, `page-list`, `layer-list`, `component-list`)
  - Reference library: `openLibrary` (545) → `hooks/use-library.ts` + container (284) + `context.ts` + `ref-drag.ts` + parts `tiles`, `detail`
  - Motion timeline: `MotionTimeline` (405) → class with the play/scrub/drag state (258) + `context.ts` + parts `header`, `lanes`
  - Diagram page: `diagramView` (367) → `hooks/use-diagram-files.ts` + container (107) + 5 parts
  - Diagram canvas: `DiagramCanvas` (673) → class (309) + parts `svg`, `render`, `input`
  - Sequence view: `SequenceView` (363) → class (117) + parts `syntax`, `sequence-svg`
  - Panes: `panes.ts` (393) → `app/hooks/use-chat-modes.ts`, `app/hooks/use-changed-files.ts` + container (255) + parts `context`, `tab-strip`, `pane-overlays`
- Atomic kit: `dom.ts` / `view-kit.ts` split into atoms (`button`, `icon`,
  `badge`, `pill`, `kbd`), molecules (`field`, `side-list`, `tile`,
  `view-main`), organisms (`modal`, `command-palette`, `markdown`, `toast`).
  `toast` is global: top-level views no longer take it as a parameter.
  `sessionPicker` / `workspacePicker` moved into their domains.
- Helpers: `time.ts` (`ago` short, `timeAgo` long — two different functions
  had the same name), `id.ts` (`uniqueId`, used by both `newId`s),
  `error.ts` (`errorMessage`).
- Public entries: `domains/<d>/index.ts` and `components/<c>/index.ts`; 78
  cross-domain imports point at them.
- Files over 800 lines: `icons`/`objects` → JSON; `markup.ts` (802) → 4 files
  behind a facade; `draw-ops.test.ts` (1,084) → 4 test files +
  `scripts/support/design-fixtures.ts`.
- `views.css` (460 lines, 17 sections) → 17 stylesheets beside their
  components, loaded in the original order from `app/styles/views.ts`.
- Dead code: 9 exports nobody used, the i18n listener set nobody added to, and
  115 exports only their own file used (now local).

### Repository

- `scripts/check-file-size.mjs` + `npm run lint:size`.
- `scripts/verify-pipeline-ui.mjs` fixed (waits for the rail; `SHOTS_DIR`
  keeps its screenshots out of `design/poc-mockups`).
- Two finished planning notes removed (`docs/superpowers/plans/…`: all 35 tasks
  done; the mobile notes superseded by the mobile repository).
- Docs in English: `docs/ARCHITECTURE.md` (new), this file,
  `apps/jarwo-terminal-hook/NOTICE.md`; README and notices point at the new paths.
- Comments naming old files (183 places) point at the new ones.

## How it was checked

Every step ended with the same checks; the final run:

| Check | Result |
|---|---|
| `cargo test` app / hook | 133 / 32 passed, no warnings (one test added) |
| `cargo build` | ok |
| `npm run build`, `tsc` | ok |
| `tsx` unit tests | 118 passed, none failing (4 new client tests; the 4 that failed before were stale and now test the current behaviour) |
| `npm run lint:size` | no file over 800 lines |
| API contract | the 102 window methods and 51 phone requests are all still served |
| Smoke: every rail view (14) in headless Edge, sample backend | no errors; text identical to the baseline |
| Screenshots of the 14 views against the baseline build (`HEAD`, served side by side) | **pixel-identical, 14/14** |
| Interaction checks against the baseline build: Code (Ctrl+P, tab, crumb, close), design list (tabs, search, right-click menu, rename), Chat (thread, tool groups, steps, activity), Diagram (shapes, text, keys, side list, sequence), Panes (split, tabs, overlays), Design canvas (top bar, tool groups, new design, undo, Ctrl+K, right column), Inspector (every layer of a screen, effects, stroke settings, gradient, width, undo, 6-layer align), side panel (layer folds, pages add/rename/delete/menu, components with pictures, motions), reference library (groups, search, filters, detail, load more, Esc), motion timeline (play, loop, length, add property, scrub, add/drag/delete keyframe, rename, Space, Esc) | identical |
| `verify-pipeline-ui.mjs` (Spec + Pipeline flows) | runs to the end: every issue completed |

Not checked here: the Python Playwright tests (not installed), and the app
itself running as a Tauri window with real CLIs (the UI checks use the
browser preview's sample backend; the backend is covered by `cargo test`).

## Remaining work

All of it is optional polish; every file already meets the rules above.

- [x] Hooks and parts for the remaining larger components (design page,
  diagram canvas, inspector, side panel, library, timeline, panes, diagram
  page, sequence view): see the list under UI above. No component container
  is over 310 lines now.
- [x] `verify-pipeline-ui.mjs` runs to the end again: the platform is picked
  from the radio tiles, and the agent's design is linked without a "use this
  design" step.
- [x] The 4 unit tests that failed before the refactor expected older
  behaviour; they now test the current one: no dark token values or dark
  switch unless the design has a dark mode (the owner's rule, 2026-11-10), the
  brief's `main`/`from` message, and a pale tint counting as a light ground.
- [ ] `ui/src/terminal/` holds only a tool's ignored state (`.claude-flow/`);
  remove it if that tool no longer needs it.
