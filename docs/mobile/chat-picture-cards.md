# Chat picture cards: what the phone app needs

For the session that builds the phone app (`jarwo-terminal-mobile`, Flutter).
The PC side is done (branch `feat/chat-diagram-prd-cards`). This note is the
contract: what the PC sends, what the phone asks for, and what to draw.

Approved look: `design/mockup-chat-artefak/m1-hp-diagram.png`,
`m2-hp-prd.png`, `m3-hp-gambar-besar.png` (the PC version: `a1`–`a3`, and the
built PC result in `hasil/`).

## What it is

When an agent in a session writes a **diagram** (`diagram_tulis`) or **spec
documents** (`docs/spec/<slug>/*.md`, e.g. PRD.md, USER_FLOW.md), the chat
shows a card with the work as a picture (PNG), so the owner sees it without
opening the Diagram or Spec page. The PC draws the PNGs; the phone only shows
them.

## Is the PC new enough?

The `sessions` frame (sent on connect) lists `"picture_cards_v1"` in
`capabilities`. Without it, draw no cards and hide "Buka di PC".

## Where the card comes from

The `transcript` reply you already poll. A tool item (`"k": "tool"`) may now
carry a `card` field. It is on the step that made the work (the
`diagram_tulis` step, or the last spec write in that turn). Draw the card
**after that step**, the same place a design card goes.

```json
{
  "k": "tool", "name": "mcp__jarwo-terminal__diagram_tulis", "text": "…", "result": "…",
  "card": {
    "kind": "diagram",
    "title": "alur backup",
    "name": "alur backup",
    "root": "D:\\Dev\\my-app",
    "images": [{ "path": "D:\\Dev\\my-app\\.jarwo\\previews\\diagram-alur-backup-m4x1.png", "name": "alur backup.diag" }],
    "pending": 0,
    "shapes": 8, "lines": 7, "sequence": false
  }
}
```

```json
"card": {
  "kind": "spec",
  "title": "Backup dengan checksum",
  "name": "Backup dengan checksum",
  "root": "D:\\Dev\\my-app",
  "images": [
    { "path": "D:\\Dev\\my-app\\.jarwo\\previews\\spec-backup-prd-0a1b2c3d4e5f.png", "name": "PRD.md" },
    { "path": "D:\\Dev\\my-app\\.jarwo\\previews\\spec-backup-user_flow-9f8e7d6c5b4a.png", "name": "USER_FLOW.md" }
  ],
  "pending": 0,
  "stage": "menulis",
  "docs": ["PRD.md", "USER_FLOW.md"]
}
```

| Field | Meaning |
|---|---|
| `kind` | `"diagram"` or `"spec"`. Ignore a card with any other kind. |
| `title` | The heading of the card. |
| `name` | The diagram's or blueprint's name, sent back in `open_card`. |
| `root` | The workspace the work is in, sent back in `open_card`. |
| `images` | The pictures, in order: absolute PC paths. Up to 4 on a spec card. |
| `pending` | Pictures the PC is still drawing. Show that many placeholders ("Menyiapkan gambar…"). |
| `shapes`, `lines`, `sequence` | Diagram only. Subtitle: `Diagram · 8 bentuk · 7 garis`, or `Diagram urutan` when `sequence` is true. |
| `stage`, `docs` | Spec only. Subtitle: `Spec · 2 dokumen · tahap menulis` (count = `docs.length`). |

### Pictures that arrive later

A spec page is drawn by the PC window after the document is written, so a card
can first come with `pending > 0` and fewer `images`. Once the picture is
saved, the transcript's `version` changes (it ends in `-p<n>`), so your next
poll with `after` gets the full items again instead of `unchanged`. Keep
polling as you do now; no new request is needed.

The same `path` always holds the same picture. A changed document or a
rewritten diagram gets a **new** path, so caching by path is safe.

## Getting a picture

Use the existing `image` request, exactly as for design cards and pasted
pictures:

```json
{ "type": "image", "request_id": "r1", "path": "<images[i].path>" }
→ { "type": "image", "request_id": "r1", "path": "…", "mime": "image/png", "data": "<base64>", "message": "" }
```

`data` is empty with a `message` when the file is gone. Show the message in
place of the picture.

## "Buka di PC" (new request)

Opens the card's page on the PC: the window comes to the front on the Diagram
page with that diagram, or the Spec page with that blueprint and document.

```json
{ "type": "open_card", "request_id": "r2", "kind": "diagram", "name": "alur backup", "root": "D:\\Dev\\my-app" }
{ "type": "open_card", "request_id": "r3", "kind": "spec", "name": "Backup dengan checksum", "root": "D:\\Dev\\my-app", "doc": "PRD.md" }
→ { "type": "open_card", "request_id": "r2", "ok": true }
→ { "type": "error", "request_id": "r3", "message": "kartu tidak dikenal di PC ini" }
```

Send `kind`, `name` and `root` from the card. For a spec card, send `doc` as the
document whose picture is showing (in the card, the first one; in the full-screen
viewer, the one on screen). Show the error `message` as a snackbar.

## What to draw (from the approved mockup)

In the chat, under the step's Aktivitas rows:

1. A card with a rounded border:
   - an icon on the left (diagram or document);
   - the `title` and, under it, the subtitle;
   - the picture: one for a diagram, and the spec pages side by side for a spec,
     scrolling sideways when they do not fit;
   - two buttons: **Buka di PC** (primary) and **Simpan** (outlined).
2. Tapping a picture opens the full-screen viewer, like the existing design
   viewer: pinch to zoom, swipe through **all** card pictures in this chat
   (`1 / 2`), close with ✕. At the bottom: **Simpan ke HP** and **Buka di PC**.
3. **Simpan** / **Simpan ke HP** saves the PNG bytes you already have from
   `image` to the phone's gallery. The PC is not involved.

## Not changed

- Design cards (`[design:<id>]`, `designs`) work as before.
- An older PC sends no `card` field: the steps show as they do today.
