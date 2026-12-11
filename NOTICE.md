# Third-party notices

## Code

- **Coucou** (https://github.com/Louis-CFM/coucou), Copyright (c) 2026 Louis Raillé, MIT License. The hook relay (`apps/jarwo-terminal-hook`) and the app's pipe server (`apps/jarwo-terminal/src/infra/hook_pipe`) and hook installer (`apps/jarwo-terminal/src/domains/agent/hooks`) are adapted from it. See `apps/jarwo-terminal-hook/LICENSE-COUCOU` and `apps/jarwo-terminal-hook/NOTICE.md`. Coucou's names, characters and artwork are not used.

## Libraries

- **portable-pty** (wezterm), MIT: the ConPTY sessions.
- **xterm.js**, MIT: the terminal view.
- **Monaco Editor**, MIT: the Code view.
- **vscode-textmate**, MIT; **vscode-oniguruma**, MIT, with Oniguruma, BSD-2-Clause: code languages from plugins.
- **Preact**, MIT: the components of plugin panels. **sucrase**, MIT: plugin panels written in TypeScript.
- **polygon-clipping**, MIT; **qrcode-generator**, MIT.
- **Tauri**, MIT / Apache-2.0.
- **Microsoft.Windows.Console.ConPTY** (https://github.com/microsoft/terminal), MIT: downloaded at build time by `scripts/install-conpty.ps1`, not stored in this repository.

## Design references

- **Koma** (https://github.com/aula-id/koma), Apache-2.0: the menu set and the view layout follow Koma's (Explore, Code, Diagram, Design, Git, MCP, …). Koma's diagram shape set follows draw.io's.
- **Orca** (https://github.com/stablyai/orca): the session / pane / explorer layout. Flows only, no code. Its plugin format and API names are followed so that its plugins run here.
- **FigCraft**: feature ideas for the canvas only, no code.

## Pictures

- `apps/jarwo-terminal/ui/public/design-bank`: shadcn/ui examples and Actual Budget screenshots, both MIT. See `apps/jarwo-terminal/ui/public/design-bank/NOTICE.md`.
