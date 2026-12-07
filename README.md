# Jarwo Terminal

A desktop workspace (Tauri 2) for the coding agent CLIs that are **already installed and logged in on your PC**: Claude Code, Codex, OpenCode, Pi, plus plain shells. Jarwo Terminal does not log in to anything itself. It starts those CLIs in a real terminal (ConPTY) as your user, so they keep their own accounts, settings and history.

Windows first. It also builds on Linux (WebKitGTK).

## Features

- **Sessions**: tabs and splits for agent CLIs and shells, per workspace folder. Sessions keep running in the tray when the window is closed. Each tab shows the agent's state (working, waiting, done) from its hooks.
- **Chat view**: a Terminal | Chat switch per session. Answer an agent's permission request (Izinkan / Tolak) from the Chat view.
- **Handoff**: carry a session's context to another CLI as a summary file (`.jarwo/handoff/*.md`).
- **Code**: an IDE view (Monaco) with file tree, diff and project docs.
- **Canvas (Desain)**: a design canvas that the agent edits through MCP tools (`kanvas_baca`, `kanvas_tulis`, `kanvas_lihat`, `kanvas_ekspor`, …), with a reference library, export to HTML or React, and page captures in headless Edge.
- **Diagram, Spec and Import Graph**: diagrams, project blueprints the agent writes with `rencana_spec` / `tanya_pengguna`, and a module import graph.
- **Pipeline**: review the PRD, system flows and canvas design by hand or with votes from two independent agent sessions. Generate technical issues, then manage them in Kanban. The Orchestrator starts tasks in dependency and priority order using the selected agent and parallelism.
- **Git, MCP, Agents, Usage**: git state, MCP and hook installation into each CLI, the agent list (PATH, npm, nvm versions), and Claude Code / Codex plan usage and tokens per day.
- **Remote**: open sessions from a phone over Tailscale (`tailscale serve` to a loopback server, with pairing). `tailscale ssh` sessions to other machines on your tailnet.

The UI text is in Indonesian.

## Screenshots

The Pipeline proof of concept as built, with the sample backend:

| Pipeline · PRD review with AI votes | Kanban and Orchestrator |
|---|---|
| ![Pipeline: PRD review](design/poc-mockups/review-prd-hasil.png) | ![Kanban](design/poc-mockups/kanban-revisi-hasil.png) |
| **UI review** | **Issue generator** |
| ![UI review](design/poc-mockups/review-ui-hasil.png) | ![Issue generator](design/poc-mockups/issue-generator.png) |
| **Pipeline agent roles** | **Sending a revision to the writer** |
| ![Agent roles](design/poc-mockups/agents-revisi-hasil.png) | ![Pipeline revision](design/poc-mockups/pipeline-revisi-hasil.png) |

The design variants these were chosen from (Kanban A/B/C, Pipeline A/B, Agents A/B) and the atomic design sheet are in [design/poc-mockups](design/poc-mockups/), with their HTML sources in `src/`.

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
