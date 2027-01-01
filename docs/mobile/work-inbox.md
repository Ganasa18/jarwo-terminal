# Inbox and tasks on the phone

How far a task is, in stations and steps: [pipeline-road.md](pipeline-road.md).

Capability: `work_inbox_v1` (in the `capabilities` of the `sessions` frame). The phone's Work tab lists every task of every project without opening a blueprint, tells what happened to it, and decides on it.

## Tasks in `pipeline_list`

Each blueprint's `pipeline` object has `cards`, one entry per task in the order of the board:

| Field | Meaning |
| --- | --- |
| `id`, `title`, `status`, `priority`, `updated` | As on the board. `updated` names the version for a decision. |
| `session`, `reviewer`, `tester`, `ai_waiting` | Who works on it. In `review` with no reviewer and no `ai_waiting`, the owner decides. |
| `with` | Title of the last task of its chain. Such a task is decided there and refused here. |
| `revisions`, `qa_fails`, `recordings` | Counts, and the QA recordings. |
| `result` | The worker's last report. |
| `after`, `unlocks` | Titles: unfinished tasks it waits for, and tasks that wait for it. |
| `steps` | Its story, oldest first, at most 24. |

A step is `{who, what, text, at}`:

- `who`: `worker`, `reviewer`, `qa`, `owner`, `jarwo`
- `what`: `done`, `agreed`, `passed`, `approved`, `changes`, `blocked`, `conflict`, `tests_failed`, `moved`
- `text`: what was made, what has to change, or the status it was moved to; at most 400 characters
- `at`: milliseconds

These are kinds, not sentences: the phone writes them in its own language. A task from before steps were kept has one step at most, taken from its last report.

## Decisions

| Message | Does |
| --- | --- |
| `pipeline_card_move` with `status: "selesai"` | Approves a task in Review. It goes to QA first when it needs a test, and back to its worker when it conflicts. |
| `pipeline_card_move` with `status: "dikerjakan"` | Tries a blocked task again. |
| `pipeline_card_revise` with `notes` | Sends a task in Review or Blocked back with what has to change. |

Both take `root`, `name`, `id`, `operation_id` and `expected_updated`. With `expected_updated` the PC refuses the decision when that task changed since the phone showed it. Changes to other tasks do not matter, so a busy board does not refuse every decision. `expected_revision` is ignored then.
