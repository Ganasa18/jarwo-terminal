# Architecture

How the code of Jarwo Terminal is organised, and the rules that keep it that
way. Read this before adding a feature: it tells you where each piece goes.

The repository holds two Rust crates and one web UI:

| Path | What |
|---|---|
| `apps/jarwo-terminal/src` | The app's backend (Rust, Tauri 2) |
| `apps/jarwo-terminal/ui/src` | The window (TypeScript, Vite, no framework) |
| `apps/jarwo-terminal-hook/src` | The relay the agent CLIs run (hook events and the MCP server) |

Both the backend and the UI are organised **by domain** (Domain-Driven Design):
each business area lives in its own folder, and layers above and below it have
fixed jobs and fixed directions of dependency.

## Rules for every file

- **At most 800 lines** per source file (`.rs`, `.ts`, `.css`, `.mjs`, `.py`),
  tests included. Generated data is kept as `.json` instead.
  `npm run lint:size` (in `apps/jarwo-terminal/ui`) runs
  `scripts/check-file-size.mjs` over the whole repository and fails when a file
  is longer.
- **One job per file.** A file that grows a second job is split; a folder that
  grows past about eight files gets sub-folders by feature.
- **No dead code.** An export nobody imports is removed, or stops being an
  export when only its own file uses it. A helper is written when it has two
  callers, not in case it might.
- **Dependencies point one way** (below). A module never imports a layer above
  it.

---

## Backend (`apps/jarwo-terminal/src`)

```
src/
├── main.rs        entry: app::run()
├── app/           the Tauri shell
├── routes/        the API: read a request, call a domain, shape the reply
├── domains/       the business logic, one folder per bounded context
├── infra/         OS and I/O adapters
└── helpers/       pure functions shared across modules
```

### Layers and their direction

```
app ──► routes ──► domains ──► infra, helpers
          ▲                      │
          └──────────────────────┘  transports in infra call into routes
```

| Layer | Holds | May use | Must not use |
|---|---|---|---|
| `app/` | building the Tauri app, tray, window, logging, what starts when | everything | — |
| `routes/` | request parsing and reply shaping; no business rules | `domains`, `infra`, `helpers` | `app` (except the window label) |
| `domains/` | the rules: sessions, pipeline, spec, designs, … | other domains (through their `mod.rs`), `infra`, `helpers` | `routes`, `app` |
| `infra/` | named pipe, WebSocket server, event bus, platform paths, folder dialog | `routes` (to hand requests over), `helpers` | `domains`, `app` |
| `helpers/` | pure functions: parameter reading, time, diff | nothing above | everything above |

`infra` reaching `routes` is deliberate: the WebSocket server and the hook pipe
are transports, and a transport hands what it receives to its routes, exactly
as Tauri hands `terminal_call` to `routes/ipc`.

### `app/`

| File | Job |
|---|---|
| `mod.rs` | `run()`: plugins, the three Tauri commands, setup |
| `window.rs` | the window (`LABEL`, `show`) |
| `lifecycle.rs` | `ensure_started` (sessions, pipeline on first use) and `autostart` (phone link) |
| `tray.rs`, `logging.rs` | the tray menu; logging and the PATH a desktop launcher forgets |

### `routes/` — the API, one module per area

There are three ways in, and each has a folder:

| Folder | Who calls | Entry |
|---|---|---|
| `routes/ipc/` | the window, through the Tauri command `terminal_call(method, params)` | `ipc/mod.rs` → `ROUTES` table |
| `routes/ws/` | a paired phone, JSON frames over the WebSocket (`infra/ws_server.rs`); the transcript (also the PC chat's) carries picture cards (`ws/cards.rs`; contract for the phone: `docs/mobile/chat-picture-cards.md`) | `ws/mod.rs` → `handle` |
| `routes/hook/` | the agents' MCP tools and the CLIs' hook events, through the named pipe (`infra/hook_pipe`) | `hook/mod.rs` → `tool`, `event` |

Every IPC module has the same shape: `route` lists the methods it owns and
returns `None` for any other, `call` does the work with plain `?`:

```rust
pub fn route(method: &str, p: &Value) -> Routed {
    match method {
        "diagrams" | "diagram_load" | "diagram_save" => Some(call(method, p)),
        _ => None,
    }
}

fn call(method: &str, p: &Value) -> Result<Value, String> {
    let root = root(p)?;                       // the workspace, checked
    match method {
        "diagrams" => to_value(docs::list(&root, &DIAGRAM)),
        "diagram_load" => docs::load(&root, &DIAGRAM, &arg::<String>(p, "name")?),
        // …
        _ => unreachable!("routed above"),
    }
}
```

The WebSocket modules follow the same idea with `route(kind, &Request)`;
`ws/mod.rs` dispatches by `type`, answers every error with its `request_id`
(`error`), and runs disk or process work off the connection with `blocking`.

**Adding a window method:** pick the module of its area in `routes/ipc/` (or
add one and list it in `ROUTES`), add the name to `route`, implement it in
`call` by calling a domain function, then add the method to that domain's
`api.ts` in the UI (below).

### `domains/` — bounded contexts

| Domain | Owns |
|---|---|
| `session` | the agent CLI sessions: adapters per CLI, ConPTY (`pty`), the session list and output ring (`sessions`), start/resume (`launch`), commands left running in the background (`background`), transcripts, handoff to another CLI |
| `agent` | which CLIs are installed (`scan`, `host`), the MCP server given to them (`mcp_install`), the hook relay in their config (`hooks/`) |
| `workspace` | the owner's workspaces, safe paths inside one (`files`), the IDE's file access, designs/diagrams stored in a workspace (`docs`), the Chat cards' pictures (`previews`: `.jarwo/previews/<stem>.png`, drawn by the window), the import graph, isolated git worktrees per session (`worktrees`: `~/.jarwo/worktrees/<repo>/<branch>`, the base in `branch.<name>.jarwobase`, setup in `<repo>/.jarwo/worktree.json`; merge, pull request, discard), the Git pane's git (`git/`: status, commit of chosen files, push/pull, history for the graph, pull requests with `gh`, blame; only in a listed workspace or a worktree of ours), and parent folders holding several repos (`repos`: what a folder holds; `projects` keeps a parent's `repos`, and `saved()` is the list without asking git, for the path guards) |
| `design` | the canvas tools the agents call (`draw_tool`), design review (`tool`, `review`, `server`, `capture`), pictures and the reference library. A new screen is laid out first: `op layout` makes named boxes (`ui/src/domains/design/model/boxes.ts`, `layout-ops.ts`) that wait for the owner (`waiting`), `op fill` puts the content in them; `draw_tool` sends `alone` when nobody is there to approve (`pipeline::design_alone`: Dark factory, or a blueprint having it designed). Six worked screens (`ui/src/domains/design/data/layout-examples.ts`) show agents the way of working through `kanvas_gaya contoh`; a test holds them to the rules they teach |
| `diagram` | the diagram tools the agents call (`diagram_baca`, `diagram_tulis`), passed to the window and answered there (`domains/diagram/agent` in the UI) |
| `spec` | blueprints and the writer agent's interview; for a project that already exists, no interview: its agent reads the repo and writes `PROJECT.md` |
| `pipeline` | review gates, issues, the Kanban and its orchestrator — split into `model`, `store`, `review`, `designs`, `revise`, `issues`, `requests`, `kanban`, `orchestrator`, `prompts`, `chain`, `package`, `grouping`, `cast`, `stuck`, `test_edits`, `security_review`, `orchestration`, `qa_flow`, `waits`, `limits`, `log`, `behind`, `view`, `tool`. `requests` turns a bug or a feature in the owner's words into more issues on any blueprint, and keeps an existing project's optional stages (flow, design; the PRD review is skipped). `waits` keeps a card waiting and tries again when a QA run or a review ended without a verdict. `limits` knows which accounts met their usage limit and until when: work and reviews go to the next agent of the level, and wait only when all of them are out. `orchestration` is the workspace's settings (`.jarwo/orchestration.json`: a mode — manual, semi, dark — who works and reviews, each queue's sessions at once, QA, what happens after a report, the brakes) and the plain decisions every blueprint's Kanban follows. `prompts` holds what a worker and a reviewer are told. `chain` lets one worker go on with the card that waited for the one it just finished, on the same branch, with one review at the end; a card that starts after a merge takes over the finished card's folder, so its build stays warm. `grouping` decides which issues make one card: those of one module, at most `package_max`, small ones together with a neighbour, and what the owner changed. `package` gives such a package to one agent in a row, holds it back while another one changes the same file, asks for the whole test suite once at its end, tests it in one QA run, adds the final check of a finished board, and tells the issue generator how to divide the work. `cast` keeps who worked on a card (agent, model, effort) and says who would take it next. `stuck` writes down what held a card up, with the cause, the rule, the last command and how it went on (`.jarwo/log/macet.jsonl`; Workflow › Yang macet shows the last day). `test_edits` finds the existing tests a card changed. `security_review` adds the look for holes to a card's AI review and keeps doubtful findings from sending a card back. `log` keeps what happened as kinds with values and a date (`Pipeline::event`, which also writes the sentence the PC's Workflow page shows) for the phone's log (contract: `docs/mobile/work-log.md`); `behind` reads what a card's agents ran, their tests and edits from the CLIs' own logs, only when asked. `qa_flow` sends a card that passed review to the QA queue (by the files it changed and its labels) or to done, and runs that queue |
| `qa` | QA with computer use in Docker: the desktop image (`image`), one VM per run with capped RAM/CPU/disk and nothing of the PC mounted (`vm`), the tester's screen and hands `qa_layar`/`qa_aksi` (`tool`), the web page as text with an id per element, checks read from the page and a stop on actions that do nothing (`page`, run in the VM by `page.py`; `tests/qa-page/run.py` tries it on a real browser), a desktop app built for Linux and opened there `qa_app` (`app`), the playground and the recordings (`playground`), feature tests agents run on this PC with their proof (`feature`), and automatic web tests from a plan, without a model writing steps (`auto`, see [QA-AUTO.md](QA-AUTO.md)) |
| `remote` | the phone link: pairing (`config`), Tailscale (`tailnet`), permission cards for the phone |
| `plugin` | Setelan › Plugin: reads Orca's plugin lists and format (`orca-plugin.json`), says what of a plugin works here, installs from those lists, a team's Git repo or a folder, and runs them once the owner allowed what they ask for. `model`, `catalog`, `store` (what is installed and allowed), `install`, `mine`, `content` (theme, icons, languages); `active` (the plugins in use), `host` (the calls a plugin may make, by Orca's names), `frames` (the loopback server its pages come from, one host per plugin), `worker` + `runtime.mjs` (its code, in a Node process of its own), `events`, `hooks`, `data` (storage, settings, secrets), `mcp`, `desk` (its page in Setelan), `create` ("Buat plugin") |
| `production` | Produksi Video: what a video is (`model`, `store`), its render queue (`render`), HyperFrames behind `engine/`, what each agent may use (`abilities`), the agents' tool; see `docs/PRODUCTION.md` |
| `security` | optional Safe Anything scans (`docs/SAFE-ANYTHING.md`): the Off/Advisory/Enforce mode, the pinned CLI adapter (`cli`), staging a bounded copy of the inputs (`snapshot`), the scan after an edit batch in an interactive session (`interactive`); the Kanban side is `pipeline/security.rs` and never moves a card by itself |
| `usage` | Claude Code / Codex plan usage and tokens |
| `jev`, `settings` | the Jev decision model; the interface language |

A domain's `mod.rs` is its public face; other code reaches it through that.

### `infra/`

| Module | Job |
|---|---|
| `events.rs` | the event bus: a domain calls `events::emit(json)` or `events::output(…)`; the phone server forwards it. Domains never call the phone server themselves. `WINDOW` is the window's label for `emit_to`. |
| `ws_server.rs` | the phone's WebSocket on loopback: listen, pair/hello (through `routes::ws::authenticate`), forward events |
| `hook_pipe/` | the named pipe jarwo-terminal-hook talks to, and the permission requests waiting for a click |
| `media.rs` | a video or picture for the window in pieces, and a copy in Downloads |
| `platform.rs`, `folder_picker.rs` | state and config folders, atomic writes; the folder dialog |

### `helpers/`

`params.rs` (`arg`, `size`, `to_value` for call parameters), `time.rs`
(`now_ms`), `diff.rs`. Pure, no state, no domain knowledge.

---

## UI (`apps/jarwo-terminal/ui/src`)

```
src/
├── main.ts        entry: import "./app/bootstrap"
├── app/           the window shell: wiring, layout, global state, styles order
│                  (the pane layout as data, no DOM: app/state/layout.ts; dragging,
│                  resizing and Snap Layouts on it: app/layout/panes/parts; a pane's
│                  strip is tabs, "+" and "⋯" (parts/pane-menu.ts); a Git pane is a
│                  tab "git:<folder>" like a session's, drawn by
│                  domains/workspace/components/git-pane; the sidebar is one tree,
│                  workspace › repo or branch › session: domains/workspace/model/session-tree.ts)
├── shared/        global and domain-free: UI kit, helpers, API client, state, i18n
├── domains/       one folder per domain, mirroring the backend (orchestration is
│                  its own UI domain: the Orkestrasi agen page; its backend lives in pipeline;
│                  qa is the QA page: the playground, the VMs live, the recordings)
└── dev/           the sample backend for the browser preview (not shipped logic)
```

Import aliases (in `tsconfig.json` and `vite.config.ts`): `@app/…`,
`@shared/…`, `@domains/…`, `@dev/…`. Inside one area (`app`, `shared`, or one
domain) imports are relative; across areas they use an alias.

### Layers and their direction

```
app ──► domains ──► shared
```

- `shared/` imports nothing from `app/` or `domains/`.
- A domain reaches another domain only through its **public entries**:
  - `@domains/<d>` (`domains/<d>/index.ts`): its API, models and hooks — no DOM;
  - `@domains/<d>/components/<c>` (`components/<c>/index.ts`): one component.

  Each entry exports exactly what other code uses. (A single barrel per domain
  was tried and dropped: importing one name evaluated the whole domain, CSS
  included, which also broke the Node tests.)
- Domains may import *types* from `app/` for what `app` injects: `Store`
  (`@app/state/store`), `Backend` (`@app/backend`), `View`.

### A domain's folder

```
domains/<d>/
├── index.ts        public entry (API, models, hooks)
├── api.ts          its backend calls: an interface and createXApi(client)
├── hooks/          state + logic for its views: useX() — no DOM
├── model/          pure logic: no state, no DOM (tested with tsx)
├── helpers/        helpers only this domain needs
└── components/     what is drawn
```

Within a domain:

| Layer | May import | Must not |
|---|---|---|
| `components/` | `hooks/`, `model/`, `shared/ui`, `shared/helpers` | call the backend directly except through a hook or `store.backend` |
| `hooks/` | `api.ts` / `store.backend`, `model/`, `shared/state`, `shared/helpers` | touch the DOM |
| `model/` | `shared/helpers` | state, the backend, the DOM |
| `api.ts` | `shared/api` | state, the DOM |

### Components: one component, one folder

```
components/<component>/
├── index.ts            what other code may use of it
├── <component>.ts      the container: uses the hook, puts the parts together
├── context.ts          (when parts share much) the hook, the store, links out
├── parts/              presentational pieces of this component only
└── <component>.css     its styles
```

- The **container** is the only part that uses the hook. **Parts** get data and
  callbacks and return an element.
- A component used by two domains moves to `shared/ui`; one that knows a
  domain (e.g. `session-picker`) stays in that domain.
- Example: `domains/pipeline/components/pipeline-page/` = `pipeline-view.ts`
  (container) + `context.ts` + `parts/{side-list, stage-tabs, votes, decision,
  ai-review, ui-review}.ts`, with its state in `domains/pipeline/hooks/use-pipeline.ts`.

### State and hooks

The UI has no framework, so a "hook" is a plain function `useX()` that holds a
view's state and its actions and never touches the DOM:

```ts
export function usePipeline(store: Store, options: { onReset(): void }) {
  const state = createState<PipelineState>({ /* … */ });
  const requests = latest();                 // only the newest reply counts
  async function select(name: string) { /* calls store.backend, then state.set(…) */ }
  return { state, select, /* … */ };
}
```

The container subscribes and draws:

```ts
const hook = usePipeline(store, { onReset: () => work.reset() });
hook.state.subscribe(() => draw());
```

`shared/state` provides `createState` (an observable state: `value`, `set`,
`update`, `notify`, `subscribe`) and `latest` (drop replies to replaced
requests). Hooks today: `use-pipeline`, `use-orchestration`, `use-qa`, `use-spec`, `use-design-list`,
`use-design-files`, `use-side-folds`, `use-library`, `use-diagram-files`, `use-diagram-chat`,
`use-transcript`, `use-editor-tabs`, `use-git` (the Git pane), `use-parent-git` (a parent folder's), `use-pr-marks`, `use-attach` (files for an agent), `use-plugins` (Setelan › Plugin), `use-plugin-content` (what the plugins in use put into the window), `use-frames` (their pages on screen), and for the app shell
`app/hooks/use-chat-modes`, `app/hooks/use-changed-files`.

A panel made of many sections (the design Inspector, the design side panel)
keeps them in `sections/` instead of `parts/`; a class-based component (the
diagram canvas, the motion timeline) keeps its state in the class and passes
itself to its parts through the interface in `context.ts`.

Notifications are a side effect of the UI: a hook takes a `notify(text)`
callback, and the container passes `toast` from `@shared/ui/organisms/toast`.

### Requests and middleware (`shared/api`)

Every call to the backend goes through one client and its middleware chain:

```
domain api.ts ─► client.call(method, params, opts)
                    │
       error ─► logger ─► dedupe ─► (your middleware) ─► transport (Tauri IPC)
```

- `client/`: `createClient({ transport, middleware })`, the request types,
  `ApiError` (its `toString()` is the backend's message, so `String(error)`
  reads the same as before).
- `middleware/`: `error` (every failure becomes an `ApiError`), `logger`
  (method, time and outcome in the console when
  `localStorage["jarwo.debug.api"] = "1"`), `dedupe` (identical reads in
  flight share one reply; opt in with `{ dedupe: true }`).
- `middleware/_template.ts`: **copy it to write a middleware** — fill in the
  BEFORE / AFTER / ON ERROR parts, then add it to the chain in
  `app/backend.ts`. Order matters: the first in the list is the outermost.
- `transports/tauri.ts`, `events.ts` (`on(event, handler)` for backend events).

`app/backend.ts` is the composition root: `Backend` is the union of every
domain's API (`SessionApi & AgentApi & …`), and `createTauriBackend()` builds
it over the client. `dev/sample-backend.ts` implements the same `Backend` for
the browser preview.

**Adding a backend call in the UI:** add it to the domain's `api.ts` (the
interface and `createXApi`), then to `dev/sample-backend.ts` so the preview
keeps working. Views reach it through `store.backend`.

### `shared/`

| Folder | Holds |
|---|---|
| `ui/atoms/` | `button`, `icon` (+ `ICONS`), `badge`, `pill`/`dot`, `kbd` |
| `ui/molecules/` | `field`, `side-list` (`sideHead`, `sideSection`, `sideRow`), `tile`, `view-main` |
| `ui/organisms/` | `modal`, `command-palette`, `markdown`, `toast` |
| `helpers/` | `dom` (`el`), `time` (`ago`, `timeAgo`), `id` (`uniqueId`), `error` (`errorMessage`), `capture-cache` |
| `api/`, `state/` | above |
| `i18n/` | the interface language: `index.ts`, dictionaries in `en/` and `id/` |
| `styles/` | global styles only: tokens, base, dialogs, the view kit, full-page views, boards, selects |

### Styles

A component's stylesheet sits beside it. The order in which stylesheets load
decides which rule wins at equal specificity, so the view styles are imported
in one fixed list, `app/styles/views.ts`; add a new view stylesheet there, in
the place it belongs.

---

## jarwo-terminal-hook (`apps/jarwo-terminal-hook/src`)

| Path | Job |
|---|---|
| `main.rs` | the entry: read the hook event, forward it over the pipe, print what the agent expects |
| `relay/` | `payload.rs` (prepare and cap the event), `normalize.rs` (map every agent's names onto Claude Code's), `reply.rs` (each agent's stdout contract) |
| `mcp/` | `jarwo-terminal-hook mcp-design`: the MCP server (`mod.rs`) and its tools' schemas (`tools.rs`) |
| `win.rs` | the Win32 bits: the user's SID, who is on the other end of the pipe |

---

## Checking a change

```sh
cd apps/jarwo-terminal && cargo test
cd apps/jarwo-terminal-hook && cargo test
cd apps/jarwo-terminal/ui && npm run build && npm run lint:size
cd apps/jarwo-terminal/ui && npx tsx scripts/<name>.test.ts      # unit tests, one file each
```

`scripts/verify-pipeline-ui.mjs` drives the Spec and Pipeline flows in headless
Edge against the built UI served on `127.0.0.1:5199` (`npx vite preview --host
127.0.0.1 --port 5199`); set `SHOTS_DIR` to keep its screenshots out of
`design/poc-mockups`.

## Plugins

A plugin is written for Orca (`orca-plugin.json`) and runs here unchanged where Jarwo has a counterpart.

- **Pages** (panels, file editors) are iframes on `http://p<hash>.localhost:<port>`, served by `domains/plugin/frames.rs` to this PC only. The policy on every answer lets a page reach nothing but its plugin's files. `ui/src/plugin-frame/` is the script each page loads first: `frame.ts` (`window.orca`) and `orca.ts` (`import ... from 'orca'`, with the component catalog on Preact). `npm run build` makes both after the window (`vite.frame.config.ts`). Page and window talk by messages (`domains/plugin/model/frame-protocol.ts`); `.ts`/`.tsx` files are compiled in the window (`hooks/use-frames.ts`).
- **Code** (`main`) runs in Node through `runtime.mjs`: JSON lines over stdin and stdout.
- **Every call** goes through `host::call`, which checks who calls and what the owner allowed. A method without a counterpart answers `unknown_method`.
- **Consent** is kept per plugin with a fingerprint of what it asks for (`store.rs`); a version that asks for more waits for the owner again.
- `ui/src/app/plugins.ts` puts panels on the rail, items in the status bar and commands behind Ctrl+Shift+P; `domains/workspace/components/ide/editor/plugin-editors.ts` opens files in plugins' editors.

Not supported: `fonts`, `languagePacks`, `vmRecipes`, the `appearance.*` and `automation.*` calls, and changing a launch command from a hook.
