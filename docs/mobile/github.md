# Phone contract: GitHub

Capability: `github_v1` (in the `capabilities` of the `sessions` frame). PC side: `apps/jarwo-terminal/src/domains/workspace/github/`.

The phone reads and answers the pull requests and issues of a workspace. The PC does it with its own GitHub CLI (`gh`), as the account signed in there: the phone never holds a GitHub token. The repository is the one `gh repo view` names for the workspace.

## Requests

All take `root` (a known workspace). Failures are `{ "type": "error", "request_id", "message" }`, with a sentence for the owner in Indonesian: no `gh`, not signed in, not on GitHub, or what GitHub refused.

| Request | Extra fields | Reply |
|---|---|---|
| `github_list` | `kind`: `pr` or `issue`; `state`: `open` or `closed` (of pull requests: the merged ones); or `query` instead of `state` | `{ "repo", "me", "items", "counts" }`, the newest 50 |
| `github_pr` | `number` | `{ "me", "pr" }` |
| `github_issue` | `number` | `{ "me", "issue" }` |
| `github_files` | `number` (a pull request) or `sha` (a commit) | `{ "items": [file, …] }` |
| `github_comment` | `number`, `text` | `{}`; on the pull request or issue as a whole |
| `github_review` | `number`, `sha`, `verdict`: `approve`, `changes` or `comment`; `text`; `comments`: `[{ "path", "line", "side": "old" \| "new", "text" }]` | `{}`; all of it as one review |
| `github_reply` | `number`, `comment` (the thread's first comment), `text` | `{}` |
| `github_solve` | `thread`, `solved` | `{}` |
| `github_merge` | `number`, `sha`, `method`: `merge`, `squash` or `rebase` | `{}` |
| `github_issue_new` | `title`, `text` | `{ "number" }` |

`sha` is the commit the owner read. GitHub refuses a merge once the pull request has a newer one, so nothing unread is merged.

A pull request closed without merging is only found with `query`.

## A row of a list

```json
{ "number": 128, "title": "…", "state": "open", "author": "rani-dev", "mine": false,
  "updated": "2026-12-28T09:56:00Z", "talk": 4,
  "draft": false, "asked": true, "review": "needed", "conflicts": false, "checks": "pass" }
```

- `state`: `open`, `merged`, `closed`.
- `talk`: how many comments.
- `asked`: a review is asked of this account.
- `review`: `approved`, `changes`, `needed`, or empty when the repository asks for none.
- `conflicts`: `null` while GitHub has not worked it out. The PC asks once more before it answers so.
- `checks`: `pass`, `fail`, `wait`, or empty without checks.
- An issue has `assigned` (to this account) in place of the last five.

`counts`: `pulls`, `merged`, `issues`, `closed`, of the whole repository.

## A pull request

The fields of a row, and:

- `text`, `url`, `at`, `base`, `head`, `sha`.
- `checks`: `{ "pass": 5, "wait": 0, "failed": ["lint"] }`.
- `blocked`: a rule of the repository is not met yet. `ways`: the merge methods it allows, empty when this account may not merge.
- `files` and `commits_total` are counts. `commits`: `sha`, `title`, `author`, `at`, `add`, `del`.
- `comments`: `id`, `author`, `mine`, `text`, `at`. `reviews`: the same with `verdict` (`approved`, `changes`, `comment`).
- `threads`: comments on a line: `id`, `path`, `line` (`null` once that line is gone), `old` (on a removed line), `solved`, `outdated`, `can_solve`, `hunk`, `at`, `comments`.

An issue has `number`, `title`, `text`, `url`, `state`, `author`, `mine`, `at`, `labels`, `comments`.

## A file

`path`, `was` (before a rename), `status`, `add`, `del`, `patch`, `large`. A patch over 120 KB is left out, and so is what remains once all patches together reach 400 KB: `large` is then `true` and `patch` empty.

## On the phone

The GitHub tab: pull requests and issues, what needs the owner first. A pull request has its comments, commits and files. A tap on a line writes a comment that stays on the phone until the review is sent. Merging asks first.
