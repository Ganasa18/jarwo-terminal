# Phone contract: files to and from a session

Capability: `files_v1` (in the `capabilities` of the `sessions` frame). PC side: `apps/jarwo-terminal/src/routes/ws/files.rs`. Pictures keep their own way (`upload`, `image`).

Files travel in pieces of at most 384 KB (before base64). Every request waits for its answer before the next one goes out. Any failure is `{ "type": "error", "request_id", "message" }`.

## Sending: `file_put`

First piece:

```json
{ "type": "file_put", "request_id": "m1", "id": "<session>", "name": "Data toko.xlsx", "size": 3002533, "offset": 0, "data": "<base64>" }
```

Answer: `{ "type": "file_put", "upload": "<key>", "got": 393216 }`. The next pieces carry `upload` and `offset` instead of `name` and `size`. The last answer also has `path`, the file's place on the PC (`<workspace>/.jarwo/attachments/<time>-<name>`). `cancel: true` with `upload` drops what was sent.

- At most 25 MB. Only documents, text and pictures by their extension; programs are refused.
- A piece out of order ends the upload; start again. One left for 10 minutes is removed.

The message then names each file on a line of its own, after the words:

```
File terlampir dari HP: "D:\toko\.jarwo\attachments\1798122885495-Data toko.xlsx"
```

A file that is on the PC already goes the same way, without an upload.

## What a message carries: `files` on transcript items

`user` and `agent` items may have:

```json
"files": [{ "path": "…", "name": "Data toko.xlsx", "size": 3002533, "at": 1798122885495, "stamp": "1798122885495-3002533" }]
```

- `user`: what the message sent. `name` is without the time in front.
- `agent`: documents the reply names that exist on the PC, once per turn at the last mention, at most 6. Office files, PDF, CSV, ZIP, APK and MP4 count when named; Markdown, text and HTML only when this session's agent wrote them.

## Fetching: `file_get`

```json
{ "type": "file_get", "request_id": "m2", "id": "<session>", "path": "…", "offset": 0, "stamp": "" }
```

Answer: `{ "type": "file_get", "offset": 0, "size": 15677794, "stamp": "…", "data": "<base64>" }`. Go on with `offset` plus the length received and the same `stamp`, until `size` is reached. A file saved anew in between is refused ("File berubah…"): start over with an empty `stamp`. At most 200 MB.

Only a file in the session's workspace, or one its agent wrote, can be fetched; never keys or credentials (`platform::refused`).

## Every file: `file_list`

`{ "type": "file_list", "request_id": "m3", "id": "<session>" }` answers `{ "agent": [...], "sent": [...] }`, newest first, with the same fields as above.

## On the phone

Downloads go to the phone's Downloads through MediaStore (no storage permission) and open or share from the card. An APK's button is "Pasang"; Android asks before it installs. A download that broke off goes on from its last piece.
