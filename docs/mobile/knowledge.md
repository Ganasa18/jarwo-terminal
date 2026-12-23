# Phone contract: proposals of Pengetahuan produk

Capability: `knowledge_v1` (in the `capabilities` of the `sessions` frame). When it is listed, the phone can show the notes agents proposed and the owner can keep or reject each one.

A proposal is a contract, decision or rule an agent wants to share with the other repos of a product. Other agents see it only after the owner keeps it. Writing or editing notes, linking repos and the switches stay on the PC.

## List

```json
{ "type": "knowledge_proposals", "request_id": "k1" }
```

Reply:

```json
{ "type": "knowledge_proposals", "request_id": "k1", "count": 1, "products": [
  { "id": "p3f…", "name": "jarwo", "enabled": true, "proposals": [
    { "id": "n8a…", "kind": "contract", "title": "tool_output paging", "body": "next_offset pages 8 KiB",
      "repo": "jarwo-terminal", "file": "docs/mobile/tool-output.md", "card": "ISS-021", "by": "claude", "at": 1797950000000 } ] } ] }
```

- Only products with waiting proposals are listed, newest proposal first. `count` is the total, for a badge.
- `kind`: `contract`, `decision` or `rule`.
- `file` (relative to the repo) and `card` may be empty.
- `enabled` is `false` when the owner turned the product off: a kept note reaches agents once it is on again.
- `title` (200 bytes at most) and `body` (4000 bytes at most) are an agent's text. Show them as plain text.

## Decide

```json
{ "type": "knowledge_decide", "request_id": "k2", "product": "p3f…", "note": "n8a…", "action": "keep" }
```

`action`: `keep` (agents in the linked repos can read it from now on) or `reject` (the proposal is deleted and cannot be brought back).

The reply has the type `knowledge_decide` and the same `count` and `products` as the list, as they are after the decision.

Errors arrive as `{ "type": "error", "request_id": "k2", "message": "…" }`. `Catatan sudah berubah. Muat ulang.` and `catatan tidak ditemukan` mean it was decided already, on the PC or by an earlier request whose reply was lost. Ask for the list again instead of retrying.

## Phone behaviour

- Show the whole body before the owner decides, with the repo, the file and the agent it came from.
- Ask for confirmation before `reject`.
- No event is sent when an agent proposes something. Ask for the list after connecting, when the screen opens and on pull to refresh.

## Without the capability

An older PC answers `tidak dikenal: …`. Hide the screen and the badge.
