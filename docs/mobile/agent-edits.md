# Phone contract: accepting and reverting an agent's edits

Capability: `agent_edits_v1` (in the `capabilities` of the `sessions` frame). An agent's edits are in the files the moment it makes them. This is the list of those the owner has not decided on: accept one, or put it back, per part, per file or all of it. Both the PC's Chat and the phone read the same list, so a decision on one shows on the other.

It adds to [turn-review.md](turn-review.md), which is about one turn and keeps working as it was.

## How it looks

On the PC:

| Beside the chat | Some files decided | 40 files in the chat |
|---|---|---|
| ![Edits beside the chat](../screenshots/agent-edits/review-en.png) | ![Some files accepted or reverted](../screenshots/agent-edits/partly-decided.png) | ![Three files shown, the rest a click away](../screenshots/agent-edits/chat-40-files.png) |

On the phone:

| Chat | Waiting | One file decided |
|---|---|---|
| ![One line per turn](../screenshots/agent-edits/phone-chat-en.png) | ![Edits that wait for a decision](../screenshots/agent-edits/phone-review-en.png) | ![One file accepted](../screenshots/agent-edits/phone-partly-decided-id.png) |

## What is listed

Every edit in the agent's own record, over all of its turns: also when the agent committed it, when the file lies outside the session's folder, when a Kanban card's worker made it, and while the turn still runs. What cannot be put back safely is listed to read. Edits that leave a file as it was are not listed.

A decision lasts until the agent edits the file again: then only what is new waits. Which files were decided is kept on disk (`agent-edits.json` in the state folder), so a restart of the PC does not ask again; a file that still waits is read back from the conversation.

Changes made by shell commands or by hand are in no agent's record. `others` counts them; the phone's "all changes" view (`files`) shows them.

## Requests

Every request carries `id` (the session id) and `request_id`. Only one review request runs at a time (see turn-review.md): send the next one after the reply.

| `type` | Extra fields | Reply |
|---|---|---|
| `edits` | `others: true` (optional, asks Git) | the list, below |
| `edit_diff` | `path`, `running` (from the row) | `{ "patch", "stamp", "parts", "truncated", "hidden", "newer" }` |
| `edit_decide` | `action`: `keep`, `revert` or `undo`; `path`; `part`; `stamp`; `force` | the list, with `left` |

```json
{ "locked": false, "others": 2,
  "files": [ { "path": "src/app.rs", "state": "edit", "add": 12, "del": 3, "parts": 2, "stamp": "9f…", "did": "",
               "can_revert": true, "changed": false, "outside": false, "touched": false } ],
  "turns": [ { "turn": "<turn id>", "files": 5, "waiting": 2, "kept": 2, "reverted": 1 } ] }
```

- `state`: `new`, `edit` or `gone`. `did`: `""` (waits), `kept` or `reverted`; decided files stay in the list until the agent's next turn with edits, so they can be undone.
- `can_revert`: the PC knows the file before and after. Without it only `keep` works.
- `changed`: the file is not as the agent left it. `revert` then needs `force: true`, and also removes those newer edits; `newer` in `edit_diff` shows them. `undo` brings them back.
- `touched`: a part of the file was decided; `undo` returns the whole file to where it was before the first decision.
- `running`: made by the turn that is running, to read only.
- `locked`: a card's worker. Read only: the board decides.
- `turns`: how the files of each turn stand, for the line under an answer.

In the patch every part starts with `@@ -a,b +c,d @@ heading`; the heading is the nearest line above that is not indented. `part` counts them from 0. Send the `stamp` you showed: when the change is another by now the reply is `expired`. `parts` says whether parts can be decided one by one. `hidden` means the file may hold secrets and only its name is shown.

`edit_decide` without a `path` is for everything that waits. Files it could not put back are left as they are and counted in `left`.

## Errors

| Code | Meaning |
|---|---|
| `busy` | The agent is working or asking. `keep` works, `revert` and `undo` wait. |
| `changed` | The file changed since. Show `newer` and ask again with `force: true`. |
| `expired` | The change is another by now, or is decided already. Read the list again. |
| `locked` | A card's worker. |
| `unknown` | The PC does not know the file before the change. |
| `write` | The file could not be written. Nothing changed. |
