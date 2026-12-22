# Phone contract: sending a message

Capability: `submit_v1` (in the `capabilities` of the `sessions` frame). When it is listed, the PC pastes the message and presses Enter itself.

## Why

Before, the phone wrote the message with `input`, waited until the whole text showed on its terminal screen, then sent `\r`. A message taller than the terminal never showed whole (its start scrolled out of view), so the phone waited the full eight seconds and then reported that the text had not reached the PC, while the text sat unsent in the CLI's input box.

## Request

```json
{ "type": "submit", "request_id": "m12", "id": "<session id>", "text": "…the message…", "paste": true }
```

- `text`: the message as typed, line breaks included. At most 256 KB (UTF-8).
- `paste`: `true` frames it as a bracketed paste and keeps its line breaks (`\r\n` and `\r` become `\n`). `false` puts it on one line, for a shell or a CLI without bracketed paste. Other control bytes become spaces either way.

The PC waits for the paste to settle (400 ms up to 2 s, by size) before Enter, then, for a CLI with hooks, presses Enter again (twice at most) when the prompt was not taken.

## Reply

`{ "type": "submitted", "request_id": "m12", "id": "<session id>" }` once Enter was written, or `{ "type": "error", "request_id": "m12", "message": "…" }` (session not running, empty or too large). Allow about 15 s.

The phone still checks before sending that no permission or menu is open, since Enter would answer it.

## Without the capability

An older PC: keep the `input` path. Its echo check now accepts the last 160 non-space characters of the message on screen when the message is longer than that.
