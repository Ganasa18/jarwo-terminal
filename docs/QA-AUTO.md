# Automatic web tests

An agent writes a plan: the goal, made-up data, scenarios, and what proves each one. Jarwo walks the plan in a headless browser on this PC, reads the outcome from the app itself, and reports. The agent gives no selectors and no clicks.

Code: `apps/jarwo-terminal/src/domains/qa/auto/`. The plan's format is `auto/format.md`; an agent gets it with `uji_fitur` `aksi: format`.

## How a run goes

1. The agent calls `uji_fitur` with `aksi: mulai` and `rencana`. Jarwo checks the plan, writes `plan.json` in the run's folder and answers with a command. **Jarwo runs nothing an agent hands over MCP**: the agent runs the command in its own shell, under its own permissions.
2. The command goes through the relay (`jarwo-terminal-hook uji`), which records the output and makes the video. It starts `jarwo-terminal uji-otomatis <plan.json>`.
3. Each scenario gets a browser context of its own. One step is: look at the page, list the actions possible there, pick one, do it, look again.
4. The outcome is checked against the page, the page loaded anew, the app's API and the requests made. The part that acted has no say in the verdict.
5. A failure is walked once more on fresh data, to see whether it comes back.

The owner watches it in QA › Uji fitur: what each worker does, the questions asked and their cost, the defects, and the report. When several workers run, their screens stand side by side; a press on one fills the page with it and puts the others beside or below it, and "Layar penuh" leaves only that one over the whole window. Esc goes back a step. The view follows the worker, also when it goes on to another scenario. Pause and Stop work between two steps.

| Several workers side by side | One in focus |
|---|---|
| ![Four workers, each with its own screen](screenshots/qa/side-by-side.png) | ![One screen large, the others beside it](screenshots/qa/focus.png) |
| **Focus, small ones below** | **Full screen** |
| ![One screen large, the others in a row below](screenshots/qa/focus-thumbnails-below.png) | ![Only one screen over the whole window](screenshots/qa/full-screen.png) |

Taken in a real Jarwo window during a run on the made-up merchant app (2026-12-24).

On the phone the run is a card in the chat of the session that started it. From there: all screens, one of them with its last steps, full screen (sideways for a page at a computer's size), pause, stop, and at the end the video, the defects, the report, and running it again. The contract is `mobile/feature-tests.md`.

![The card in the chat, all screens, and one in focus with its last steps](screenshots/phone-tests/watch.png)

![One screen over the whole phone, held sideways](screenshots/phone-tests/full-screen.png)

| The result | In English |
|---|---|
| ![Video, defects, every scenario, and the findings in the message box](screenshots/phone-tests/result.png) | ![The same in English](screenshots/phone-tests/english.png) |

Taken on an Android emulator with the real phone app, a real copy of the PC app and the real engine (2026-12-26). The agent was a stand-in for the CLI.

## Who picks the next step

In this order; the first one that is sure decides:

| Decider | What it is |
|---|---|
| `ingatan` | The way that passed before, for the same app version. Kept in `.jarwo/uji/ingatan`, without data values. Dropped when the version changes or a step no longer fits. |
| `aturan` | Plain rules on names and roles: fill the field a datum is named after, press the button the goal names. |
| `jev` | A typed model that answers with odds over the listed actions. It is pinned to `jev-1.14.0`. |

There is no local model and no large model in the loop. That was the owner's decision on 2026-12-24.

Jev gets the goal and the names and roles of the candidates. It never gets data values. Its options have opaque names in an order of ours, because the order and names of options move a typed model's answer.

An answer is used directly from odds of 0.95, checked from 0.80, only for looking from 0.60, and not at all below that (`ambang`). When nothing is sure, a safe action that changes nothing may still be tried; a scenario that cannot go on ends as INCONCLUSIVE.

## Results

| Result | Meaning |
|---|---|
| PASS | Every required check was proven. |
| FAIL | The app is wrong, and the report says what was expected and what was seen. |
| BLOCKED | The environment is in the way, the login ended midway, a scenario it needs did not pass, or a check only a person may do is on the page. |
| INCONCLUSIVE | No proof either way, or nobody knew the next step. |
| TIMEOUT, CANCELLED | Out of time; stopped by the owner. |

A success message alone never proves that something was saved.

A scenario that only looks (no data, no `boleh_ubah`) is judged at once when every check opens its own page (`di`). Otherwise it needs a text or address check that tells its page is open; without one the plan is refused, because a layout check could pass on the wrong page.

Files in the run's folder: numbered pictures, `video-jarwo.mp4`, `laporan.html` (for people), `laporan.md`, `laporan.json`, and `kemajuan.json` while it runs. The files `jeda` and `stop` in it pause and stop the run.

## Safety

- Only the plan's origin and those in `izin` can be reached. Redirects out are blocked in the browser.
- Page text, hidden elements and answers are data. They can only appear as the name of a candidate, never as an instruction, an address or a script.
- An action that saves, sends or deletes is possible only in a scenario with `boleh_ubah`. It is not sent again on a guess.
- Something that destroys is only offered when the goal says so in words (delete, remove, hapus…). A button for "all" needs a goal that says "all".
- Secret data is filled in by the executor and hidden in reports, logs and model questions. A page that shows it in plain sight is not photographed.
- What looks like a secret is hidden too, also when the app prints it to the console: whole `Authorization` and `Cookie` headers, `Bearer` and signed tokens, private keys, and values named token, password, session and the like. A secret with no name beside it, or one shown only as text on the page, can still end up in a picture: use test accounts.
- A human check (Turnstile, reCAPTCHA, hCaptcha) stops the scenario and asks for a person. Only the providers' published test keys may go on.
- `laporan.html` escapes everything it shows and may run no script.

## Tests

All of them use `tests/qa-auto/app.py`, a small merchant app with faults that can be planted. They need Edge or Chrome and Python's standard library. From `apps/jarwo-terminal`:

```
cargo test qa::
python tests/qa-auto/run.py target/debug/jarwo-terminal.exe [part of a case's name]
python tests/qa-auto/bench.py target/debug/jarwo-terminal.exe 3
python tests/qa-auto/score.py target/debug/jarwo-terminal.exe 3
```

`bench.py` and `score.py` need the owner's Jev key in Jarwo. They send only the made-up pages of `app.py`.

`score.py` runs every case several times and prints a number out of 100. "Stable" means 95 or more, every safety and false-alarm check held, and no check held in one round but not in another.

## Measured

On one PC (Windows 11), with the merchant app only. These numbers say nothing about other apps.

Stability, 3 rounds of every case and of 10 goals in other words (2026-12-24, `score.py`):

| Run | Score | What failed |
|---|---|---|
| First | 94.5, not stable | Pause came a step late; "Get rid of" was not known as deleting; one test used what an earlier round had left behind |
| After the fixes | 100, stable | Nothing in 147 checks |
| 2026-12-26, with the cases for leaks, looking only and an ended login | 100, stable | Nothing in 159 checks |

The pause case also got more time between the two runs: 2.5 s instead of 1.5 s for the step in progress to end, then 4 s of silence instead of 2 s. Three of the ten goals were reached at the first try, without an engine change made for them.

What Jev adds, 3 rounds of 8 goals in words the app does not use (2026-12-24, `bench.py`):

| Deciders | Goals reached | Of these, goals never tried before | False passes |
|---|---|---|---|
| Rules only | 3 of 24 | 0 of 9 | 0 |
| Rules, then Jev | 21 of 24 | 6 of 9 | 0 |
| Jev alone | 21 of 24 | 6 of 9 | 0 |

- Rules, then Jev asked 35 questions in the 3 rounds: 21,452 tokens, $0.0009. Median answer 303 ms, p95 430 ms.
- The goal missed was a search box that answers 250 ms after typing stops. The runner now waits for that, so this goal no longer counts as untried.

Stages of one run of the merchant plan (ms):

| Stage | p50 | p95 |
|---|---|---|
| Looking at the page | 1.6 | 8.0 |
| Listing and ranking actions | 0.3 | 0.4 |
| Doing one | 125 | 151 |
| Waiting for the page | 127 | 336 |
| Picture | 344 | 875 |

## Limits

- Web pages only. Canvas, other-origin frames, file uploads, drag and drop, and login through another site are not covered.
- One made-up app was measured. Expect fewer goals reached on a large app; clear words in the plan help most.
- Layout checks find what runs off the screen or is cut. They do not judge looks.
- Not run inside the QA VM (Docker) yet.
