# Video production

A video is asked for in chat, planned in scenes, written as one HTML composition and rendered on this PC. The blueprint, with everything still to come, is `docs/spec/produksi-video/`.

## What works now

| Part | Where |
|---|---|
| State, scenes in frames, versions | `domains/production/model.rs`, `store.rs`; `.jarwo/productions/<id>/production.json` |
| Install, doctor, render with HyperFrames 0.10.70 | `domains/production/engine/` |
| Render queue, stop, check of the result | `domains/production/render.rs` |
| Agent tool `produksi_video` | `domains/production/tool.rs` |
| Owner's calls `production_*` | `routes/ipc/production.rs` |

There is no screen for it yet (ISS-010, 011, 031). Until then HyperFrames cannot be installed from the window.

## A render

1. The composition's folder is checked: known kinds of files, nothing linked in from outside.
2. HyperFrames runs with its own temp folder, cache and settings, and with only the few environment variables a program needs to start.
3. FFprobe counts the frames of the result. A size, rate or length unlike the plan is a failure.
4. The file becomes a version, with its SHA-256. A failed or stopped render leaves no file and no process.

## No network

HyperFrames' own switch, `PRODUCER_RESTRICT_PAGE_NETWORK`, closes private addresses only: with it on, a page still loaded a file from a public server (tried on 2026-12-26). So all addresses are named private through `PRODUCER_NON_PUBLIC_CIDRS`, which closes the page, and `engine/guard.mjs` refuses every connection the renderer opens itself, which it does for fonts and pictures. Both are needed; the live tests cover both. Only loopback stays open.

HyperFrames asks Google for each font before it takes its bundled one. The guard refuses that quietly. A font that is not bundled and not in the composition is a failure.

Usage data and update checks are off. The skills that come with HyperFrames tell an agent to send a usage note and to keep the owner's preferences in HyperFrames; that has to be taken out before they are given to an agent (ISS-031).

## Install

`npm ci --ignore-scripts` from the lock file in `engine/`, then HyperFrames fetches its Chrome headless shell. About 420 MB under Jarwo's data folder. It needs Node.js 22.19 or newer, FFmpeg and FFprobe on the PATH.

## Tests

`cargo test production` needs nothing. The live ones install and render for real:

```
JARWO_HYPERFRAMES_DIR=<a folder> cargo test production -- --include-ignored --test-threads=1
```
