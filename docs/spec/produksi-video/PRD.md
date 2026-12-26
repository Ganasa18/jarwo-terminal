# Produksi Video — PRD

## Goal

The owner asks for a video in plain Indonesian or English, attaches their own files, and gets back a checked, playable, editable video. Jarwo plans it, builds it, inspects the real rendered frames and sound, repairs what fails and stops at set limits. Software work in Jarwo keeps working as before.

## Who uses it

- **Owner**: needs no design or editing knowledge to get a video from chat, on the PC or the phone. Who wants to can open the editor and change any layer.
- **Production agent**: any agent CLI Jarwo already runs. Plans and builds.
- **Independent reviewer**: a different session from the one that built the scene. Reads rendered output, never the builder's own verdict.

## Scope of this blueprint

Phases 1 to 4 of the master prompt. Phase 5 (films, character and location continuity) gets its own blueprint once benchmarks A to I pass.

| Area | In |
|---|---|
| Ask | Text plus attachments in the existing chat, PC and phone |
| Assets | Library per workspace, roles, protection policies, lineage |
| Plan | Brief, storyboard, shot list, cost estimate |
| Build | HyperFrames behind a renderer adapter; FFmpeg for encode and probe |
| Edit | Layered editor: tracks, keyframes, frame by frame; the core first (DEC-013). A smaller one on the phone |
| Check | Technical, visual, motion, sound and asset fidelity |
| Repair | Smallest change, only the affected scene, with limits |
| Revise | By chat, by scene or by timestamp, with versions |
| Deliver | 16:9, 9:16, 4:5, 1:1; MP4, SRT, project, reports |
| Watch | Production page on the PC, monitor on the phone |
| Settings | HyperFrames abilities per agent, preview size, renders at once, repair limit, paid services |

Out: publishing to social media, cloud rendering as a requirement, masks, speed changes and colour tools in the first version of the editor.

## Requirements

- **R1** A request with files in chat becomes a production. Originals are never changed.
- **R2** Every file gets a role with a confidence value. The owner can correct it in one step.
- **R3** Protected assets (logo, product) are never redrawn. A scene that breaks this cannot be delivered.
- **R4** The plan shows scenes, length and cost. Each paid step asks first: needed or not, possible or not, price, what is sent, and the result without it.
- **R5** Rendering works on this PC with no cloud account.
- **R6** The state survives closing Jarwo. Finished scenes are not rendered or paid for again.
- **R7** A check that could not run is shown as "not checked", never as passed.
- **R8** Repairs stop at the limit (3 per scene by default) and at the cost ceiling, then the owner decides.
- **R9** A revision names what it changes. Everything else stays identical, and that is verified.
- **R10** Each output size is laid out again and checked on its own, not cropped from the centre.
- **R11** Nothing leaves the PC without a provider permission set by the owner.
- **R12** All new text exists in Indonesian and English, as in `COPY.md`.
- **R13** The editor steps by exactly one frame and shows that frame as it will be rendered.
- **R14** A change by hand and a change by an agent are both undoable, and neither overwrites the other unseen.
- **R15** An ability switched off for an agent is not offered to it and is refused when it is called.

## For the Issue Generator

`WORK_BREAKDOWN.md` holds the draft issues: keep their order, codes and "done when", and correct them only where the code says otherwise. Leave out the ones marked "phone repository". `CAPABILITIES.md` says what exists already, `COPY.md` has the wording, `screens/` the approved screens (`pc-1-…` to `pc-11-…`, `hp-1-…` to `hp-9-…`); name the screen in each UI issue. Rules for every issue are in `DECISIONS.md`.

## Acceptance

Benchmarks A to I of the master prompt, each with a real rendered file kept as evidence through `uji_fitur`. Quality scores are advice until calibrated against videos the owner has judged; hard failures always block delivery.

## Constraints found in the audit

- PC: Ryzen 7 5800H, 16 GB RAM, RTX 3060 Laptop, Windows 11. The master prompt names Linux Mint with an Intel GPU, so encoder and GPU use must be detected, not assumed.
- FFmpeg 7.1.1 and Node 22.19.0 are installed. HyperFrames 0.10.70 asks for Node 22.19 or newer, so there is no slack.
- Blender is not installed. 3D scenes start with Three.js inside HyperFrames.
- Phone uploads stop at 25 MB and accept no video today; larger footage needs a contract change.
