# Phone contract: automatic web tests of a chat

Capability: `feature_tests_v1` (in the `capabilities` of the `sessions` frame). PC side: `apps/jarwo-terminal/src/domains/qa/feature_phone.rs`. How the tests work: `docs/QA-AUTO.md`.

An agent starts one with the MCP tool `uji_fitur` and a plan (`rencana`). The phone follows the tests of the chat session that started them. It can hold, stop and repeat one. Tests without a plan (a script, by hand) are not listed. The list of a whole workspace has them too: [tests-list.md](tests-list.md).

## News

`{ "type": "uji_changed", "id": "<session>" }` goes to every paired phone when a test of that session was made or repeated. Nothing is pushed while it runs: ask `uji_runs` again, about every second, while a run is `berjalan`. After `lagged`, ask again too.

## Requests

All take `id` (the chat session). All but the first need `run`. A run of another session is refused. Failures are `{ "type": "error", "request_id", "message" }`.

| Request | Extra fields | Reply |
|---|---|---|
| `uji_runs` | `run` (optional) | `{ "items": [run, …] }`, oldest first, the last 20 |
| `uji_media` | `file`, `offset` | `{ "offset", "size", "data": base64 }`, 384 KB at most from `offset`; a picture or the video |
| `uji_pause` | `on` | `{}`; holds between two steps, or goes on |
| `uji_stop` | — | `{}`; the engine still closes its browser and writes the report |
| `uji_again` | — | `{ "run": "<new id>" }`; only once it ended |
| `uji_report` | — | `{ "file": { "path", "name", "size" } }`: the report as one HTML file with its pictures inside, to fetch with `file_get` (`files_v1`) |

`uji_again` runs the plan kept with the run, checked anew, through Jarwo's own runner. The command in the run's files is not used and not sent to the phone, because agents can write there.

## Run

```json
{
  "id": "t1a2…", "title": "Uji pendaftaran merchant", "app": "127.0.0.1:3000",
  "state": "berjalan", "paused": false, "repeating": false,
  "started": 1766380000000, "ended": null, "now": 1766380004000,
  "steps": [{ "name": "Buat merchant", "kind": "now", "detail": "", "at": null }],
  "screens": [{
    "worker": 1, "name": "Buat merchant", "step": 7, "file": "026-w1-….jpg",
    "act": { "aksi": "isi", "di": { "role": "input tel", "name": "Phone number *" } },
    "trail": [{ "apa": { "aksi": "klik", "di": { "role": "link", "name": "New merchant" } }, "at": 2100 }]
  }],
  "defects": [], "poster": "026-w1-….jpg", "video": null, "report": false
}
```

- `state`: `menunggu` (made, not run yet), `berjalan`, `lulus`, `gagal`, `kurang`, `dihentikan`, `terputus`.
- `now` is the PC's clock, so the time passed can be told whatever the phone's clock says.
- `steps`: the scenarios in the plan's order. `kind`: `now`, `wait`, `pass`, `fail`, `blocked`, `inconclusive`, `timeout`, `cancelled`. `detail` is the engine's sentence (Indonesian).
- `screens`: what each worker sees now. A worker has no picture for a moment between two scenarios: keep its last one about 4 seconds.
- `act.aksi`: `klik`, `isi`, `pilih`, `centang`, `gulir`, `kembali`, `tunggu`, `periksa` (the result is being judged). Values typed are never in it.
- `trail`: the last 12 steps, `at` in milliseconds since the run began.
- `repeating`: every scenario ended and failures are tried again with fresh data; there are no screens then.
- `defects` (once it ended): `title`, `severity`, `expected`, `seen`, `again` (happened again; `null`: not tried), `scenarios`, `picture`, `at`.
- `video`: `{ "file", "ended" }` once it ended.

## On the phone

A card in the place of the tool call that made the run (its result starts with `id: <run>` and `folder: …`): the screens, how far it is, "Pantau". The page shows all screens; a press shows one with the others below and its last steps; full screen turns sideways for a page at a computer's size and stays upright for one at a phone's, and a swipe goes to the next worker. Once it ended: the video, the defects, every scenario, the report, "Ulangi uji" and "Kirim ke chat".
