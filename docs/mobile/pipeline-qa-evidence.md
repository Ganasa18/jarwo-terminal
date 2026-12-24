# Phone contract: QA evidence on a pipeline card

Capability: `pipeline_qa_media_v1` (in the `capabilities` of the `sessions` frame). When it is listed, the phone can show the tester's live screen and the saved QA recordings of a Kanban card.

The PC reads the card from the saved pipeline. It never opens a path or VM name the phone sends. A phone that only watches never moves the tester's progress forward.

## Request

The envelope matches the other pipeline reads (`root`, `name`, `request_id`).

```json
{ "type": "pipeline_qa_media", "request_id": "q7", "root": "<workspace>", "name": "<pipeline>", "card": "ISS-004", "kind": "screen", "tester": "<tester session id>" }
```

```json
{ "type": "pipeline_qa_media", "request_id": "q8", "root": "<workspace>", "name": "<pipeline>", "card": "ISS-004", "kind": "video", "recording": ".jarwo/qa/recordings/ISS-004-1797950000000.mp4", "offset": 0 }
```

- `kind: "screen"`: the tester's VM screen right now.
  - Only works while the card's `status` is `qa`, and only when `tester` equals the card's `tester`.
  - Take both values from `pipeline_open`.
- `kind: "video"`: one chunk of a recording.
  - `recording` must be one of the card's `recordings` strings, exactly as `pipeline_open` returned it.
  - `offset` is required.

## Reply

```json
{ "type": "pipeline_qa_media", "request_id": "q7", "kind": "screen", "offset": 0, "size": 183422, "data": "<base64 PNG>" }
{ "type": "pipeline_qa_media", "request_id": "q8", "kind": "video", "offset": 0, "size": 9123456, "data": "<base64 MP4 bytes>" }
```

- A screen is one PNG of at most 2 MB.
- A video chunk is at most 384 KiB, starting at `offset`.
  - `size` is the size of the whole file.
  - Request again with `offset + decoded length` until you reach `size`.
  - Recordings over 128 MB are refused; open those from QA on the PC.

Errors come as `{ "type": "error", "request_id": "…", "message": "…" }`. The messages are:

| Message | Meaning |
|---|---|
| `Layar QA tidak aktif.` | The tester is no longer bound to the VM. |
| `Layar QA sedang diambil.` | Another capture is running; retry shortly. |
| `VM tidak cocok dengan kartu.` | The VM does not match the card. |
| `Rekaman tidak cocok dengan kartu.` | The recording does not belong to the card. |
| `Bukti QA tidak tersedia.` | Wrong `kind`, or the card is not in QA. |

When polling the live screen, poll every 1–2 s, only while the card is visible, and stop when its status leaves `qa`. A "sedang diambil" error is normal while polling; skip that frame.

## Issue metrics in `pipeline_open`

`pipeline_open` now also returns `issue_metrics`, with one object per card. Every field is diagnostic history only and never decides a transition. The main fields are:

- `issue_id`, `status`, `level`.
- Counts: `attempts`, `reviews`, `qa_attempts`, `revisions`, `qa_fails`, `recoveries`, `conflicts`, `stale_reports`.
- `first_pass`: `true`, `false` or `null`.
- Time: `stage_ms` (milliseconds per stage), `execution_ms`, `queue_ms`.
- `usage`: what the card's sessions used, from the CLIs' own logs, or `null`: `calls`, `input`, `output`, `cache_read`, `cache_write`, `cost` (USD, `null` when no CLI wrote one down), `roles` (tokens per `worker`, `review`, `qa`), `sessions` and `unread` (sessions without a readable log).
- Fields that are always the literal string `"unavailable"`: `model_calls`, `input_tokens`, `output_tokens`, `provider_cost`.
- `inner_command_exit` is always `"unsupported_by_pty"`.

Show them as plain text, or not at all. Done is a workflow state, not proof that tests ran.

## Without the capability

On an older PC, hide the live screen and the recording player on pipeline cards. QA runs started from chat keep using `qa_media` from `qa_chat_v1` (see `qa-chat.md`).

## Tests Jarwo ran: `test_runs` in `pipeline_open`

When the owner set a test command (Orkestrasi › Eksekusi issue › Workspace kerja), Jarwo runs it in the card's folder after the agent reports done. The card stays `dikerjakan` until the result is known; a failure sends it back to the agent, and the third failure in a row blocks it. `test_runs` maps a card id to its last run:

- `state`: `running`, `passed`, `failed`, `timeout`, `changed` (it passed, but the work changed meanwhile, so it does not count) or `error` (it could not run).
- `command`, `commit` (7 characters), `code` (exit code or `null`), `started` and `ended` (ms), `fails`.
- `output`: the end of what it printed, 1500 characters at most.

The map has no entry for a card whose tests Jarwo never ran. The command can only be set on the PC; the phone shows it and has no call to change it. The tests run on the card's own branch: the result after merging into the dev branch is not tested again.

Feature tests that agents run on the PC itself (QA › Uji fitur, `.jarwo/uji`) have no phone contract yet.
