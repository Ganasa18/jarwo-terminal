# Video production

A video is asked for in chat, planned in scenes, written as one HTML composition and rendered on this PC. The blueprint, with everything still to come, is `docs/spec/produksi-video/`.

## What works now

| Part | Where |
|---|---|
| State, scenes in frames, versions | `domains/production/model.rs`, `store.rs`; `.jarwo/productions/<id>/production.json` |
| Install, doctor, render with HyperFrames 0.10.70 | `domains/production/engine/` |
| Render queue, stop, check of the result | `domains/production/render.rs` |
| Agent tool `produksi_video` | `domains/production/tool.rs` |
| Which agent may use what | `domains/production/abilities.rs` |
| HyperFrames' own guides, looks and sounds for the agents | `domains/production/engine/guide.rs` |
| Owner's calls `production_*` | `routes/ipc/production.rs` |
| The card in the chat, Settings › HyperFrames | `ui/src/domains/production/` |

## In the window

**Chat.** Every answer of `produksi_video` starts with `[video:<id>]`. The chat finds it and draws one card per video, where it was last mentioned: the storyboard with "Start production", the render with "Stop", what went wrong with "Ask the agent to fix it", or the video. The card reads the state itself, only while it is on screen. "Change scene 2" puts that scene in the message box; the agent gets its number, name and times before the owner's words. "Save video" copies the file to Downloads.

![A scene changed from the chat](screenshots/production/scene-changed.png)

**Settings › HyperFrames.** Install, remove, look for a newer version, and one switch per agent and ability. Only what is off is stored (`hyperframes/abilities.json` in Jarwo's data folder). The tool itself refuses what is off, so it holds at once, also in a session already running. "Ready-made components" and "Learn from an example video" are listed but cannot be switched on: they come with ISS-023 and with a registry that needs no network.

![Settings per agent](screenshots/production/hyperframes-settings.png)

Not there yet: the files with their roles (ISS-006), pictures in the storyboard, the Produksi page and the editor (ISS-011, 027 and on), and the lower half of the settings page: preview size, renders at once, the repair limit, paid services (ISS-025, 032).

## Guides for the agents

Nothing is copied into the agents' skill folders. `aksi panduan` serves the reference texts that come with HyperFrames, one topic per call, without the lines that would tell an agent to run its command line, sign in, download, use a paid service, or send a usage note. `aksi bunyi` lists the sound effects in the package and copies one into the composition.

## A render

1. The composition's folder is checked: known kinds of files, nothing linked in from outside.
2. HyperFrames runs with its own temp folder, cache and settings, and with only the few environment variables a program needs to start.
3. FFprobe counts the frames of the result. A size, rate or length unlike the plan is a failure.
4. The file becomes a version, with its SHA-256. A failed or stopped render leaves no file and no process.

## No network

HyperFrames' own switch, `PRODUCER_RESTRICT_PAGE_NETWORK`, closes private addresses only: with it on, a page still loaded a file from a public server (tried on 2026-12-26). So all addresses are named private through `PRODUCER_NON_PUBLIC_CIDRS`, which closes the page, and `engine/guard.mjs` refuses every connection the renderer opens itself, which it does for fonts and pictures. Both are needed; the live tests cover both. Only loopback stays open.

HyperFrames asks Google for each font before it takes its bundled one. The guard refuses that quietly. A font that is not bundled and not in the composition is a failure.

Usage data and update checks are off. The skills that come with HyperFrames tell an agent to send a usage note and to keep the owner's preferences in HyperFrames; `guide.rs` takes that out, and a live test reads every topic for what slipped through.

## Install

`npm ci --ignore-scripts` from the lock file in `engine/`, then HyperFrames fetches its Chrome headless shell. About 420 MB under Jarwo's data folder. It needs Node.js 22.19 or newer, FFmpeg and FFprobe on the PATH.

## Tests

`cargo test production` needs nothing. The live ones install and render for real:

```
JARWO_HYPERFRAMES_DIR=<a folder> cargo test production -- --include-ignored --test-threads=1
```
