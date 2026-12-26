# Produksi Video — draft issues

Input for the Issue Generator. One issue is one agent session. Every UI issue follows the canvas design "Produksi Video" and ships Indonesian and English text. Rust paths are under `apps/jarwo-terminal/src/`, UI paths under `apps/jarwo-terminal/ui/src/`.

Screens, PC: 1 ask, 2 result, 3 editor, 4 frame by frame, 5 storyboard, 6 quality, 7 versions, 8 export, 9 assets, 10 paid service, 11 HyperFrames settings. Phone: 1 ask, 2 files, 3 storyboard, 4 watch, 5 result, 6 edit (6b layer picked, 6c its settings), 7 quality, 8 download, 9 paid service.

| Code | P | Title | Depends on | Done when |
|---|---|---|---|---|
| ISS-001 | P0 | Production domain: schemas, versions, storage, state machine | — | All states persist; illegal transitions are refused; a killed process resumes from the last state; time is stored in frames |
| ISS-002 | P0 | Renderer adapter with pinned HyperFrames | — | `doctor` result shown; a fixture renders to a real MP4 that FFprobe reads; commands used are covered by a compatibility test |
| ISS-003 | P0 | Render worker: limits, cancel, no network, only allowed files | 002 | A composition reading outside its folder or calling the network fails; cancel leaves no process behind |
| ISS-004 | P0 | Asset intake: copy, type by content, hash, metadata, thumbnail, proxy | 001 | Wrong types, path escapes and archive bombs are refused; duplicates share one file; originals are unchanged |
| ISS-005 | P0 | Agent tools `produksi_*` in the MCP relay | 001 | An agent can start, plan, build and report; a session cannot touch another production |
| ISS-006 | P1 | Asset roles, confidence and protection policies | 004, 005 | The five-file example gets the expected roles; an override sticks |
| ISS-007 | P1 | Brief, storyboard, shot list and cost estimate | 005, 006 | Output passes the schema; assumptions are recorded; a paid step without permission is refused |
| ISS-008 | P1 | Scene build, preview and final render | 002, 003, 007 | Benchmark A gives a playable 15 s file; an unchanged scene comes from cache |
| ISS-009 | P1 | Technical checks | 008 | Seeded black frames, overflow, missing media, clipping and wrong length are each found with a frame range |
| ISS-010 | P1 | PC: production cards and video in chat | 005, 008 | Matches screens PC 1 and PC 2; the video plays in the chat |
| ISS-011 | P1 | PC: Produksi page with its tabs and the storyboard | 008, 009 | Matches the frame of PC 3 and all of PC 5; follows the agents without a reload |
| ISS-012 | P1 | Phone contract `production_v1` and `docs/mobile/production.md`: ask, files and roles, storyboard, watch, play | 005, 008 | Contract test for each request; an old phone app is not affected |
| ISS-013 | — | Phone repository, not for this factory: ask, watch and play | 012 | Matches phone screens 1 to 5 on the emulator (separate Flutter repo) |
| ISS-014 | P1 | Creative knowledge base and intent interpreter | 007 | "Less boring" yields a diagnosis before a change; entries are retrieved one by one |
| ISS-015 | P1 | Reviewers for picture, motion, sound and fidelity | 009 | Works on frames and clips; a missing evaluator shows as not checked; the builder cannot review its own scene |
| ISS-016 | P1 | Targeted repair with limits | 015 | Benchmark F; stops at 3 tries or the ceiling; a repair that breaks a neighbour is reverted |
| ISS-017 | P1 | Revision by scene or moment, with versions | 008, 009 | Benchmark E; other scenes are identical; going back works |
| ISS-018 | P1 | PC: quality report and revision | 016, 017 | Matches screens PC 6 and PC 7 |
| ISS-019 | P2 | Asset library | 006 | Matches PC 9; finds an asset from another production by its use |
| ISS-020 | P1 | Export sizes with new layout | 009, 017 | Benchmark G; matches PC 8 |
| ISS-021 | — | Phone repository, not for this factory: revise, quality, download, paid service | 013, 035 | Matches phone screens 5, 7, 8 and 9; the sizes download to the phone |
| ISS-022 | P2 | Application to video | 008 | Benchmark D with demo data; a planted secret does not appear |
| ISS-023 | P2 | Reference video analysis | 014 | Benchmark C; only the requested traits are taken |
| ISS-024 | P2 | Several concepts, one picked | 015 | Off by default; gain against one concept is recorded |
| ISS-025 | P2 | Production limits | 001, 031 | The lower part of PC 11: repairs, preview size, renders at once and graphics card are saved and enforced |
| ISS-026 | P2 | Recovery and security benchmarks H and I | 016, 004 | Interrupted render resumes; no paid step runs twice; embedded instructions are ignored |
| ISS-027 | P3 | Blender adapter | 008 | Hidden when Blender is absent; blocked until the owner installs it |
| ISS-028 | P1 | Composition model for editing: layers, clips, keyframes, one set of commands with undo | 001, 002 | HyperFrames `sdk` and `studio` are evaluated in writing first; load, change and save keep everything not touched identical; the agent tools use the same commands |
| ISS-029 | P1 | PC: layered editor, core | 011, 028 | Matches PC 3: move, trim, split, text, layers on and off, undo; a change shows in the preview within one second |
| ISS-030 | P1 | PC: frame by frame and keyframes | 029 | Matches PC 4: a step is exactly one frame; the frame shown equals the rendered one; a check result opens at its frames |
| ISS-031 | P1 | HyperFrames install and settings per agent | 002 | Matches PC 11; the pinned version is installed, updated and removed; an ability switched off is not offered and is refused |
| ISS-032 | P1 | Paid-service permission | 007 | Matches PC 10; no request leaves the PC before the answer, also in dark factory; the answer covers one step |
| ISS-033 | — | Phone repository, not for this factory: editor | 013, 035 | Matches phone 6, 6b and 6c: the timeline is dragged under a fixed playhead, tools change with what is picked, settings come up from the bottom; pick a layer, step a frame, split, text, keyframe, undo; every target at least 44 px |
| ISS-034 | P3 | Editor, next round: masks, speed, colour, curves | 030 | Decided with the owner after the core has been used |
| ISS-035 | P1 | Phone contract, second part: revise, quality report, download of each size, answer to a paid service, and the editor's commands with single frames as pictures | 012, 018, 020, 030, 032 | Contract test for each request; an edit from the phone and one from the PC cannot overwrite each other unseen; everything phone screens 5 to 9 show can be asked for |

## Already built

ISS-001, ISS-002, ISS-003, ISS-005, ISS-010 and ISS-031 are in the code (`docs/PRODUCTION.md`). The Issue Generator leaves them out and takes them as done where another issue depends on them. The one tool is `produksi_video`; later issues add to it instead of making more tools. Not in it yet: render checkpoints and reuse of unchanged scenes (ISS-008, ISS-026); on the chat card, the table of files and roles (ISS-006), pictures in the storyboard (ISS-009) and the buttons to the Produksi page, the editor and the quality report, which come with those pages; on the settings page, everything below the table of abilities (ISS-025, ISS-032).
