# Produksi Video — capability audit

Read at commit `c050b66`. Paths are under `apps/jarwo-terminal/src/`. Classes: A reusable, B partial, C needs extension, D new, E external. The evidence is source that was read or listed for this audit; nothing was run for it, except the tool checks marked "run".

| Capability | Class | Evidence |
|---|---|---|
| Orchestrator, dependency queue, parallel limits | A | `domains/pipeline/orchestrator.rs`, `issues.rs` (`check_deps`) |
| Modes, blocked and quota stops | A | `domains/pipeline/orchestration.rs` (`preset`, `quota_pause`, `stop_after_blocked`) |
| Independent review of a card | A | `domains/pipeline/tool.rs` (`report_as` refuses the worker's own review) |
| Restart recovery | B | `domains/pipeline/recovery.rs`, `waits.rs`: cards only, no render checkpoints |
| Model per task | A | `domains/pipeline/levels.rs` |
| Agent sessions and CLI adapters | A | `domains/session/adapters.rs`, `launch.rs` |
| Tool registration (MCP) | C | `domains/agent/mcp_install.rs`, `apps/jarwo-terminal-hook`: needs `produksi_*` tools |
| Skills per agent | C | `domains/agent/skills.rs`: needs the reviewed HyperFrames skills |
| Attachments on the PC | B | `domains/session/attach.rs`: hands paths over, 50 MB a drop, temp folder for a week, no library |
| Attachments from the phone | C | `routes/ws/files.rs`, `docs/mobile/files.md`: 25 MB, documents and pictures only |
| Files back to the phone | A | `file_get`, up to 200 MB, MP4 included |
| Events to the window and the phone | A | `infra/events.rs` |
| Evidence player for video | B | `domains/qa/feature.rs`, `ui/src/domains/qa/components/qa-view/parts/player.ts` |
| Isolated runs | B | `domains/qa/docker.rs`: QA desktop only, not a render worker |
| Browser automation | B | `domains/qa/auto`, `qa/cdp.rs`: base for application-to-video |
| Product knowledge, card history | B | `domains/knowledge`, `pipeline/history.rs`: no creative knowledge or brand profile |
| Token and cost records | B | `domains/usage`: agent use only, no provider or render cost |
| Asset library, roles, policies, lineage | D | no module found |
| Storyboard, timeline, render jobs | D | no module found |
| Rendered video checks and repair | D | no module found |
| FFmpeg and FFprobe 7.1.1 | E | run: on PATH |
| HyperFrames 0.10.70, Node 22.19+ | E | upstream `packages/cli/package.json`; Node 22.19.0 run here |
| Blender | E | run: not on PATH, no install folder found |
| Paid image, video and voice services | E | none configured |

HyperFrames commands seen in its source (`packages/cli/src/commands`) that the adapter can build on: `init`, `lint`, `check`, `validate`, `inspect`, `snapshot`, `timeline`, `layout`, `render`, `compare`, `diff`, `doctor`, `transcribe`, `tts`, `normalize-audio`. Their options and output are not verified yet; ISS-002 does that before anything depends on them.
