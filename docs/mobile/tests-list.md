# Phone contract: every test of a workspace

Capability: `tests_list_v1`. PC side: `apps/jarwo-terminal/src/domains/qa/feature_phone.rs`.

The requests of [feature-tests.md](feature-tests.md) with `root` (a known workspace) instead of `id`. They are then about every feature test of that workspace, whichever session started it, also a session that is gone, and also the ones without a plan (a script, by hand).

`uji_runs` with `root`, without `run`:

```json
{
  "items": [{ "id": "t1…", "session": "…", "auto": true, "brief": true, "title": "…",
              "state": "lulus", "passed": 4, "failed": 0, "total": 4, "steps": [], "defects": [] }],
  "chat": [],
  "cards": [{ "blueprint": "Toko", "id": "ISS-002", "title": "…", "status": "qa", "tester": "…",
              "qa_fails": 1, "recordings": ["ISS-002-1766380000000.mp4"], "updated": 1766380000000 }]
}
```

- `items`: the last 30, oldest first. `auto`: walked from a plan. `passed`, `failed`, `total` count the steps.
- `brief`: an ended run comes without its `steps` and `defects`. Ask again with `run` when it is opened.
- `chat`: the tests that chats run in the QA VM, as `qa_runs` gives them.
- `cards`: the tasks that QA tests or tested in the VM. Their pictures and videos come from `qa_media`.

With `run`, the reply is that one run in full. `uji_again` is refused for a run without a plan: a script is run again only on the PC, where its command shows.
