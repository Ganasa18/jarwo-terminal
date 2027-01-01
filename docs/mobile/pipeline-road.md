# How far a task is

Capability: `pipeline_road_v1` (in the `capabilities` of the `sessions` frame). It is information only: the PC reads it from the board when the phone asks for its list. Agents are asked nothing for it and do not wait for it.

## Roads in `pipeline_list`

Each blueprint's `pipeline` object has `roads`, one per card of the board on the PC. Issues worked as one package are one road.

| Field | Meaning |
| --- | --- |
| `name` | The package's name, or the title of the one issue. |
| `cards` | Codes of its issues, in the order of the board. |
| `lead` | The issue that says how the road stands now. Decisions are made on it. |
| `round` | The revision it is at; 0 is the first result. |
| `used` | The version that was merged, as a round; null before that. |
| `after` | Names of the roads it waits for. |
| `stops` | The stations, in order. |
| `before` | Earlier rounds, oldest first: `{round, met, of, steps}`. `met` of `of` criteria; `met` is null when nobody counted. |

A station is `{key, state, steps, maybe}`:

- `key`: `queue`, `work`, `review`, `qa`, `done`. `qa` is missing when it does not come. `maybe: true`: only if the change needs it.
- `state`: `done`, `now`, `stop` (it stopped here and waits for the owner), `later`
- `steps`: missing for `queue` and `done`

A step has a `kind`, a `state` and what belongs to it:

| `kind` | Station | More |
| --- | --- | --- |
| `issue` | `work`, round 0 | `id`, `text` (title), `ms` it took (0: unknown) |
| `ask` | `work`, later rounds | `text`, `by`: `owner`, `reviewer` or `qa` |
| `report` | `work` | |
| `tests` | `review` | |
| `check` | `review` | `by`: `ai` or `owner`; `of`: versions to compare |
| `pick` | `review` | |
| `merge` | `review` | |
| `ready`, `try` | `qa` | |

A step that is `now` has `since` in milliseconds; 0 when no agent is on it yet. Everything asked for in a revision is `now` at the same time: the worker does not say which of them is finished before its report.

## What a task asks for

A card in `pipeline_open` has `asked`, what its revisions asked for: `{round, by, text, at, replaces}`. `criteria` and `body` stay as the issue generator wrote them. An entry of the `owner` is a criterion; `replaces` has the positions of the criteria it takes the place of. Entries of a `reviewer` or `qa` are what they found.
