# Phone contract: reading a large tool result

Capability: `tool_output` (in the `capabilities` of the `sessions` frame the PC sends after connecting). Show the control only when it is listed.

## What the transcript gives you

A tool step (`k: "tool"`) in a `transcript` reply whose result was longer than the preview carries:

```json
{
  "k": "tool", "name": "Bash", "text": "cargo test",
  "result": "running 312 tests\n…\n… [parsial, 120334 byte dilewati] …\ntest result: FAILED …",
  "partial": true,
  "artifact": { "row": "48211", "part": 1, "bytes": 124430, "digest": "9f2c…" }
}
```

- `result` is an excerpt with **both ends**: the head, a `… [parsial, N byte dilewati] …` marker, then the tail. Failures and exit codes are usually on the last lines, so render the whole excerpt, not only the start.
- `partial: true` means the preview is incomplete. Never show it as a passed or complete result.
- `artifact` is an opaque handle. Store it as is and send it back unchanged. It is not a file path and the phone never builds one.
- No `artifact` while `partial` is true: the result is too large (over 4 MiB) or has no source row; offer nothing more.
- `result: "[hasil sensitif disembunyikan]"` with no `artifact`: the result looked like it holds a credential. Show the text as is; there is nothing to open.

## Request

```json
{ "type": "tool_output", "request_id": "r-31", "id": "<session id>",
  "artifact": { "row": "48211", "part": 1, "bytes": 124430, "digest": "9f2c…" },
  "offset": 0 }
```

Optional selection, **at most one** of:

| Field | Meaning |
|---|---|
| `line` (+ optional `end_line`) | 1-based line range. `end_line` needs `line`. |
| `find` | Text to search (1–256 bytes). The page starts at the first hit at or after `offset`. |
| `pointer` | JSON pointer starting with `/` (max 256), when the result is JSON, e.g. `/tests/0/exit`. |

`offset` is a byte offset inside the selected body and must be on a character boundary. Only reuse offsets the PC returned (`next_offset`, `next_match`).

## Reply

```json
{ "type": "tool_output", "request_id": "r-31", "id": "<session id>",
  "text": "…up to 8 KiB…", "offset": 0, "bytes": 124430, "source_bytes": 124430,
  "partial": true, "next_offset": 8190, "next_match": null }
```

- `text`: render as plain text in a monospace block. Never interpret it as HTML or Markdown.
- `next_offset`: send the same request with this `offset` for the next page; `null` at the end.
- `next_match`: with `find`, send the same `find` with `offset: next_match` for the next hit; `null` when there is none.
- `bytes` is the selected body's size, `source_bytes` the whole result's size. Show `offset+len(text) / bytes`.

## Errors

The standard `{ "type": "error", "request_id", "message" }`. Show `message` as is. `"Hasil tidak tersedia atau sudah berubah. Muat ulang percakapan."` means the source log changed, was deleted, or the session moved: clear what the control showed and offer to reload the transcript. Other messages (invalid range, text not found, JSON field not found) keep the current page.

## UI

On a tool step with `artifact`: a small "Buka hasil" action opening a sheet with a mode picker (Cari teks / Baris / Kolom JSON), one input, the page text, "Lanjut" (`next_offset`) and "Temuan berikutnya" (`next_match`). The PC chat does the same (`ui/src/domains/session/components/chat/parts/output.ts`).
