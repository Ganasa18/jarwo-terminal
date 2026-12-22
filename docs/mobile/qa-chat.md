# Phone contract: QA tests started from a chat

Capability: `qa_chat_v1` (in the `capabilities` of the `sessions` frame). An agent in a chat session can start a short screen-based test (MCP tool `qa_uji`, 1–8 scenarios, target `web` or `desktop`). The PC runs it in a VM with a tester agent. The phone only watches, cancels and views evidence; it never starts a test.

## Run object

```json
{
  "id": "run id", "parent": "<chat session id>", "title": "Checkout",
  "target": "web", "status": "running", "reason": "",
  "cases": [
    { "label": "Voucher", "status": "passed", "expected": "…", "actual": "…", "note": "…", "at_ms": 41200 },
    { "label": "Expired", "status": "pending", "expected": "", "actual": "", "note": "", "at_ms": 0 }
  ],
  "version": 7, "started": 1766380000000, "ended": 0, "video": false, "tester": true
}
```

- `status`: `starting`, `running`, `cancelling`, `saving` (in progress); `passed`, `failed`, `blocked`, `cancelled`, `interrupted` (ended). `interrupted` means the PC restarted mid-run; never show it as success.
- `reason`: why it is blocked or what went wrong; show it when not empty.
- Case `status`: `pending`, `passed`, `failed`. `at_ms` is the time in the recording (ms from `started`) where the case was observed, for seeking the video.
- `version` increases on every change; keep the highest per `id`.
- `video: true` once the recording is saved (after the run ends).

## Live updates

Pushed to every paired phone, no request: `{ "type": "qa_changed", "run": { …run object… } }`. Show it under the chat whose session id equals `run.parent`.

## Requests

All take `id` = the chat session id (`run.parent`) and reply with the same `type` and `request_id`.

| Request | Extra fields | Reply |
|---|---|---|
| `qa_runs` | — | `{ "items": [run, …] }` every run of that chat, oldest first |
| `qa_cancel` | `run` | `{}`; the run then moves through `cancelling` to `cancelled` via `qa_changed` |
| `qa_media` | `run`, `kind: "screen"` | `{ "data": base64 PNG, "size" }` the tester's latest screen while running; `data` may be empty |
| `qa_media` | `run`, `kind: "video"`, `offset` | `{ "data": base64 MP4 bytes, "size": total bytes }`, at most 384 KiB from `offset`; request again with `offset + decoded length` until `size` |

Recordings over 128 MB are refused (`"Rekaman melebihi 128 MB. Buka dari QA di PC."`). Errors use the standard `{ "type": "error", "request_id", "message" }`; show `message` as is.

## UI

In the chat, one card per run: title, status, a progress line (`n / total` cases), each case with its result and, when failed, expected vs actual. While active: a live screen (poll `qa_media` screen every 1–2 s while visible) and "Batalkan". After it ends with `video: true`: play the recording and jump to a case's `at_ms`.
