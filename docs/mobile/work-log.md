# Contract: the agents' log and one-tap run

Capability: `work_log_v1` (in the `capabilities` of the `sessions` frame).

The phone starts and pauses the agents with the settings made on the PC (Orchestration page, `.jarwo/orchestration.json`). It has no agent settings of its own, and it shows what happened as a log in its own language.

## Run with the PC's settings

`pipeline_orchestrate` `{root, name, run, parallel: 0}`. `parallel` 0 or missing means the PC's number of workers; the phone never sends `agent`. (A PC before this contract read a missing `parallel` as 1, so the phone sends 0.)

`pipeline_list` carries `setup`, only to be shown:

| Field | Meaning |
| --- | --- |
| `mode` | `manual`, `semi` or `dark`. |
| `workers` | Tasks worked on at the same time. |
| `reviewers` | AI reviews at the same time; 0 when no AI reviews. |

## The log of a workspace

`pipeline_log` `{root}` → `{boards: [{name, lines}]}`, blueprints with at least one line, each oldest first, at most 400 lines. Every change of a blueprint sends the usual `pipeline_changed` event: ask again then.

A line is `{at, id, what, args, phone}`:

- `at`: epoch milliseconds. 0 for a line written before this contract.
- `id`: the task, missing when it is about the whole blueprint.
- `what`: the kind. `args`: its values, strings, in the order below; missing when empty. A phone that does not know a kind shows the kind and its values.
- `phone`: true when the owner did it on the phone.

| Kind | Values |
| --- | --- |
| `run`, `run_after`, `review_run`, `qa_run` | agent profile, model ("" when the CLI picks), priority or VM size |
| `done` | "", `queue` (waits for a reviewer), `owner` (the owner reviews), `chain` (goes on with the next task) |
| `takes_over`, `takes_folder` | the task before it |
| `passed`, `approved`, `to`, `moved` | the new status; `moved` also the tasks it waits for |
| `passed_with` | the last task of its chain, the new status |
| `returned`, `qa_returned` | which time, how many are allowed |
| `owner_returned` | the owner's words |
| `retry`, `resumed`, `qa_passed`, `tests_failed`, `tests_run`, `created` | |
| `blocked`, `cannot_run`, `halted`, `requeued`, `new_talk`, `working` | the reason or note |
| `agent_failed` | agent, reason |
| `conflict`, `early_conflict` | dev branch, files |
| `merged` | issue branch, dev branch |
| `folder_gone`, `folder_kept`, `folder_changed` | the branch, or the folder |
| `level` | model level, why |
| `review_again` | why, try, tries allowed |
| `qa_again` | why, minutes to wait, try, tries allowed |
| `qa_waits` | why |
| `started` | workers |
| `stopped`, `all_done`, `quota_back`, `cleared`, `issues_asked` | |
| `paused`, `nothing_left`, `all_in`, `halted_blocked` | the error, the tasks left, the dev branch, how many blocked |
| `quota` | agent, percent used, percent at which it pauses |
| `issues`, `levels` | how many |
| `stages` | flows `on`/`off`, design `on`/`off` |
| `phone` | what the owner did on the phone, in Indonesian (a review, a revision) |
| `line` | a sentence from before this contract, in Indonesian, and its milliseconds of the day in UTC |

## The log of one task

`pipeline_log` `{root, name, id}` → `{id, title, lines}`: the lines of that task and, between them, what its agents did, read from the CLIs' own logs (Claude, Codex, Pi). Nothing of it is stored.

| Kind | Values |
| --- | --- |
| `cmd` | the first line of a command, without the `cd` into the agent's folder |
| `tests_ok`, `tests_bad` | the line in which the test run says how it went |
| `edit` | file, lines added, lines removed |
| `used` | `worker`, `review` or `qa`; milliseconds from first to last step; tokens. Only for a session that ended |

At most 200 such lines per session. A session that went on with the next task of a chain is cut to this task's part.

The PC's own Workflow page keeps reading the sentences in `orch.log`; `pipeline_open` does not carry the events.
