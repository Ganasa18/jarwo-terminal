# Phone contract: reviewing and undoing one agent turn

Capability: `turn_review_v1` (in the `capabilities` of the `sessions` frame). When it is listed, the transcript carries a card after each agent turn that edited files in the session's folder. From that card the phone can show each file's patch and put chosen files back the way they were before the turn.

Cards come from the agent's own record of its edits, because a working-tree snapshot alone can't tell which changes the agent made:

| Agent | Source | Can restore |
|---|---|---|
| Codex | `FileChange` events | When the PC has a snapshot from before the turn. |
| Claude Code | `toolUseResult` patches | When the file still is as the turn left it. |
| Pi, OpenCode | Edit results | No, patches only. |

A card appears when its turn ends, not while the agent works. Edits made through shell commands are not listed; edits outside the session's folder are only counted (`others`) and listed by [agent-edits.md](agent-edits.md). Sessions started by the pipeline (managed sessions) get cards without `can_restore`: the board decides. Refused folders get no cards. The phone needs no change for the agents other than Codex.

## The card in the transcript

The card comes right after the agent row that ended the turn:

```json
{ "k": "tool", "name": "jarwo_turn_review", "text": "", "review": {
  "turn": "<turn id>", "at": 1797950000000, "partial": false,
  "files": [ { "index": 0, "path": "src/app.rs", "add": 12, "del": 3, "can_restore": true, "restored": false } ] } }
```

- `partial`: `true` when the turn touched more files than the card holds. The card holds at most 1000 files.
- `others`: files the turn changed outside the session's folder.
- `can_restore`: the PC knows the file's content before and after the turn, and the file hasn't been put back yet. Files without it can still show their patch.
- Cards cover the last 30 edited turns. The PC keeps about 60 cards in memory. After a PC restart, older cards answer `expired`.

## Requests

Every request carries `id` (the session id) and `request_id`. Every request except `review_begin` also carries `turn`.

| `type` | Extra fields | Reply |
|---|---|---|
| `review_begin` | none | `{}`. Optional. Call it just before sending a prompt, so the PC snapshots the folder before the turn starts. The PC also snapshots on its own when a turn starts. |
| `turn_review` | `turn` | `{ "review": { …same as the card… } }`. Use it to refresh after a restore. |
| `turn_diff` | `turn`, `index` | `{ "patch": "…unified diff…" }` |
| `turn_compare` | `turn`, `index` | `{ "patch": "…", "newer": "…diff from after the turn to the file now…" }`. `newer` is present only when the PC knows the file after the turn. |
| `turn_restore` | `turn`, `indices: [0, 2]`, `confirm: true` | `{ "review": { … } }`, or `{ "conflicts": [2] }` when those files changed after the turn. When there are conflicts, nothing was written. |

Replies keep the request's `type`, `request_id` and `id`. Errors arrive as `{ "type": "error", "request_id", "message" }`, where `message` is a short code:

| Code | Meaning |
|---|---|
| `unavailable` | Refused folder, or a restore in a managed session. |
| `expired` | The card is no longer held. |
| `selection` | Bad index, a repeated index, or a file that can't be restored. |
| `confirm` | `confirm: true` was missing. |
| `busy` | The agent is working or asking. Restore only when it is idle. |
| `conflict`, `write`, `rollback` | Writing failed. `rollback` means some files could not be put back either. |

Only one review request runs at a time. If another is still running, the reply is the error `Tinjauan lain masih berjalan. Coba lagi.`.

## Phone behaviour

- Show one card per turn: the file list with `+add −del`, and tap to see the patch.
- Before a restore, always ask for confirmation, naming the files. Then send `confirm: true`.
- On `conflicts`, show those files as changed since the turn and offer `turn_compare` for each. Don't retry automatically.

## Without the capability

On an older PC, ignore unknown `jarwo_turn_review` rows. They are not sent by a PC without the capability.
