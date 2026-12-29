# Jarwo Terminal

**J**alankan · **A**wasi · **R**eview · **W**ujudkan · **O**rkestrasi  
*Run · Watch · Review · Build · Orchestrate*

A desktop workspace (Tauri 2) for the coding agent CLIs that are **already installed and logged in on your PC**: Claude Code, Codex, OpenCode, Pi, plus plain shells. Jarwo Terminal does not log in to anything itself. It starts those CLIs in a real terminal (ConPTY) as your user, so they keep their own accounts, settings and history.

Windows first. It also builds on Linux (WebKitGTK).

## What JARWO stands for

Each letter is one step of building software with agents, in Indonesian, on the PC and on the phone alike.

| Letter | Meaning | On the PC (Jarwo Terminal) | On the phone ([Jarwo Terminal Mobile](https://github.com/Ganasa18/jarwo-terminal-mobile)) |
|:---:|---|---|---|
| **J** | **Jalankan** (run) | Run agent CLIs and shells in a real terminal. | Start a session on the PC and message the agent. |
| **A** | **Awasi** (watch) | Watch each session's state: working, waiting or done. | Watch sessions and permission requests from anywhere. |
| **R** | **Review** | Review the PRD, flows, designs and code changes. | Review documents, designs and diffs on a small screen. |
| **W** | **Wujudkan** (build) | Turn a spec into issues, code and a pull request. | Answer the interview and follow tasks until they are done. |
| **O** | **Orkestrasi** (orchestrate) | Run many agents by dependency and priority. | Start the orchestrator and set its agents from the phone. |

In the code the name marks what belongs to the app: the crates `jarwo-terminal` and `jarwo-terminal-hook`, the app ID `id.jarwo.terminal`, the MCP server `jarwo-terminal`, the `JARWO_TERMINAL_SESSION` variable, and the `.jarwo/` folder in a project.

## Features

- **Sessions**: tabs for agent CLIs and shells, per workspace folder. Drag a tab to an edge to split, like Windows Snap (Snap Layouts included); "⋯" holds the rest of a pane's actions. Sessions keep running in the tray when the window is closed. Each tab shows the agent's state (working, waiting, done) from its hooks.
- **Chat view**: a Terminal | Chat switch per session. Answer an agent's permission request (Izinkan / Tolak) from the Chat view. Paste a screenshot, attach local files (their paths go to the agent, nothing is uploaded), drop files in, or type `@` to point at a workspace file.
- **Agent edits**: what an agent changed is in your files at once and waits in a list beside the chat, in colour. Accept it or put it back per part, per file or all at once, and undo that. Also on the phone, and also for work an agent committed on its own.
- **Handoff**: carry a session's context to another CLI as a summary file (`.jarwo/handoff/*.md`).
- **Code**: an IDE view (Monaco) with file tree, diff and project docs.
- **Canvas (Desain)**: a design canvas that the agent edits through MCP tools (`kanvas_baca`, `kanvas_tulis`, `kanvas_lihat`, `kanvas_ekspor`, …), with a reference library, export to HTML or React, and page captures in headless Edge.
- **Diagram and Spec**: diagrams, and project blueprints the agent writes with `rencana_spec` / `tanya_pengguna`.
- **Pipeline**: review the PRD, system flows and canvas design by hand or with votes from two independent agent sessions. Generate technical issues, then manage them in Kanban. The Orchestrator starts tasks in dependency and priority order using the selected agent and parallelism.
- **Git**: a Git pane that splits beside a terminal like a session: commit the files you pick, push and pull, the history as a graph (which commits an agent wrote), pull requests with the GitHub CLI, and line blame and file history in the Code view. Isolated worktrees per session.
- **MCP, Agents, Usage**: MCP and hook installation into each CLI, the agent list (PATH, npm, nvm versions), and Claude Code / Codex plan usage and tokens per day.
- **Remote**: open sessions from a phone over Tailscale (`tailscale serve` to a loopback server, with pairing). Send documents to an agent from the phone and download what it made, right in the chat ([contract](docs/mobile/files.md)). Watch an automatic web test from the phone, every screen or one in full screen, and pause, stop or repeat it ([contract](docs/mobile/feature-tests.md)). Follow every task of every project in an inbox, with what happened to it, and approve it or send it back ([contract](docs/mobile/work-inbox.md)). Start or pause the agents with one tap, with the settings made on the PC, and read what they do as a terminal log ([contract](docs/mobile/work-log.md)). `tailscale ssh` sessions to other machines on your tailnet.

In the **Remote** view, enable the server and Tailscale Serve, then scan the pairing QR from Jarwo Terminal Mobile. On the standalone desktop app, the QR uses `wss://<pc>.<tailnet>.ts.net:8443/` and Serve forwards to `127.0.0.1:47822` by default. Phones that used the desktop app's former address need to scan a new pairing QR. Buddy uses its own pairing QR at the existing address.

The UI text is in Indonesian.

## Screenshots

The app with the sample backend (the browser preview); the QA ones are from a real run:

| Terminal · two agents side by side | Chat · a permission request in the conversation |
|---|---|
| ![Terminal split](docs/screenshots/terminal.png) | ![Chat view](docs/screenshots/chat.png) |
| **Design · the canvas the agent edits** | **Pipeline · PRD review** |
| ![Design canvas](docs/screenshots/design.png) | ![Pipeline](docs/screenshots/pipeline.png) |
| **QA: four workers at once** | **QA: one screen in focus** |
| ![Four workers, each with its own screen](docs/screenshots/qa/side-by-side.png) | ![One screen large, the others beside it](docs/screenshots/qa/focus.png) |
| **Agent edits: accept or put back, beside the chat** | **Agent edits: 40 files, three shown and the rest a click away** |
| ![Edits of an agent beside the chat](docs/screenshots/agent-edits/review-en.png) | ![Three changed files and a row that opens the other 37](docs/screenshots/agent-edits/chat-40-files.png) |

The same edits on the phone:

| One line per turn in the chat | Waiting for a decision | One file decided |
|---|---|---|
| ![Phone chat with one line per turn](docs/screenshots/agent-edits/phone-chat-en.png) | ![Phone list of edits with coloured code](docs/screenshots/agent-edits/phone-review-en.png) | ![Phone list with one file accepted](docs/screenshots/agent-edits/phone-partly-decided-id.png) |

The tasks of the board on the phone:

| Inbox: what needs you first | The lanes of the board | A task, its history and the slider that decides |
|---|---|---|
| ![Phone inbox](docs/screenshots/work-inbox/inbox-en.png) | ![Phone list of the board's lanes](docs/screenshots/work-log/tasks-en.png) | ![Phone page of one task](docs/screenshots/work-inbox/task-en.png) |

Running the agents from the phone, and the log behind them:

| The log of all blueprints | One task, with what its agents ran | A blueprint |
|---|---|---|
| ![Phone log drawn as a terminal](docs/screenshots/work-log/log-en.png) | ![Phone log of one task with commands and tests](docs/screenshots/work-log/log-task-en.png) | ![Phone page of a blueprint with its last log lines](docs/screenshots/work-log/blueprint-en.png) |

More of the Pipeline (Kanban, UI review, issue generator, agent roles) is in [design/poc-mockups](design/poc-mockups/), with the design variants they were chosen from and their HTML sources in `src/`.

## Layout

| Path | What |
|---|---|
| `apps/jarwo-terminal` | The app: Rust (`src/`) and the window (`ui/`, TypeScript + Vite) |
| `apps/jarwo-terminal-hook` | The relay the CLIs run: hook events and the MCP server (`mcp-design`), over a named pipe to the app |
| `scripts/build-windows.ps1` | Builds everything on Windows and installs the relay |
| `scripts/install-conpty.ps1` | Puts Microsoft's ConPTY beside the exe (pinned NuGet package, SHA-256 checked) |
| `scripts/check-file-size.mjs` | Fails when a source file is longer than 800 lines (`npm run lint:size`) |
| `docs/ARCHITECTURE.md` | The folder layout, layers and rules of the backend and the UI |

## Build (Windows)

Needs Rust 1.88+ (MSVC), Node.js 20+ and WebView2.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
```

Then start `apps\jarwo-terminal\target\release\jarwo-terminal.exe`. In the app, open **MCP** and install:

- **jarwo-terminal** (MCP) into each CLI, for the canvas, spec and page tools;
- **Hook agen** optionally into Claude Code and Codex, for more precise tab status and Izinkan / Tolak in the Chat view. Pipeline agents send their votes and task reports through MCP.

Both show the exact command or file diff before anything changes. A dated backup is taken before a config file is written.

State lives in `%LOCALAPPDATA%\JarwoTerminal` (Linux: `~/.local/share/jarwo-terminal` and `~/.config/jarwo-terminal`).

## Develop

```sh
cd apps/jarwo-terminal/ui && npm ci && npm run dev     # the window in a browser, with sample data
cd apps/jarwo-terminal && cargo test
cd apps/jarwo-terminal-hook && cargo test
```

Opened in a plain browser, the window runs on a sample backend (`ui/src/dev/sample-backend.ts`), so you can work on the UI without the app.

The code is organised by domain, in the Rust backend and in the UI alike: see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the folder layout, the layers and their rules. `npm run lint:size` (in `apps/jarwo-terminal/ui`) checks that no source file is longer than 800 lines.

## Running it beside Jarwo Buddy

Jarwo Terminal started as a window inside Jarwo Buddy. This standalone app uses its own pipe (`jarwo-terminal-<SID>`), relay (`jarwo-terminal-hook.exe`), MCP name (`jarwo-terminal`) and state folder, so both can be installed at once. Claude Code plan limits are read from Buddy's status line collector (`~/.jarwo-buddy/claude-usage.json`) when it is present.

## Third-party notices

See [NOTICE.md](NOTICE.md).
