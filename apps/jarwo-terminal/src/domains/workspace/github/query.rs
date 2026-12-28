//! The GraphQL asked of GitHub. One question answers one page of the phone.

/// A pull request as a row.
macro_rules! pull_row {
    () => {
        "
fragment pullRow on PullRequest {
  __typename number title state isDraft updatedAt viewerDidAuthor totalCommentsCount
  mergeable reviewDecision
  author { login }
  viewerLatestReviewRequest { id }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
}"
    };
}

macro_rules! issue_row {
    () => {
        "
fragment issueRow on Issue {
  __typename number title state updatedAt viewerDidAuthor
  author { login }
  assignees(first: 10) { nodes { login } }
  comments { totalCount }
}"
    };
}

/// How many there are, for the switch and the folded part.
macro_rules! counts {
    () => {
        "
  viewer { login }
  counts: repository(owner: $owner, name: $name) {
    pulls: pullRequests(states: OPEN) { totalCount }
    merged: pullRequests(states: MERGED) { totalCount }
    issues: issues(states: OPEN) { totalCount }
    closed: issues(states: CLOSED) { totalCount }
  }"
    };
}

pub const PULLS: &str = concat!(
    "query($owner: String!, $name: String!, $states: [PullRequestState!]) {",
    counts!(),
    "
  repository(owner: $owner, name: $name) {
    rows: pullRequests(states: $states, first: 50, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ...pullRow } }
  }
}",
    pull_row!()
);

pub const ISSUES: &str = concat!(
    "query($owner: String!, $name: String!, $states: [IssueState!]) {",
    counts!(),
    "
  repository(owner: $owner, name: $name) {
    rows: issues(states: $states, first: 50, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ...issueRow } }
  }
}",
    issue_row!()
);

pub const SEARCH: &str = concat!(
    "query($owner: String!, $name: String!, $q: String!) {",
    counts!(),
    "
  rows: search(query: $q, type: ISSUE, first: 50) { nodes { ...pullRow ...issueRow } }
}",
    pull_row!(),
    issue_row!()
);

pub const PULL: &str = "
query($owner: String!, $name: String!, $n: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    viewerPermission mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed
    pullRequest(number: $n) {
      number title body url state isDraft createdAt viewerDidAuthor
      mergeable mergeStateStatus reviewDecision changedFiles
      baseRefName headRefName headRefOid
      author { login }
      viewerLatestReviewRequest { id }
      last: commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
        __typename
        ... on CheckRun { name status conclusion }
        ... on StatusContext { context state }
      } } } } } }
      commits(last: 100) { totalCount nodes { commit { oid messageHeadline committedDate additions deletions author { name user { login } } } } }
      comments(last: 100) { nodes { databaseId body createdAt viewerDidAuthor author { login } } }
      reviews(last: 100) { nodes { databaseId body state submittedAt viewerDidAuthor author { login } } }
      reviewThreads(last: 100) { nodes {
        id isResolved isOutdated path line diffSide viewerCanResolve
        comments(first: 50) { nodes { databaseId body createdAt diffHunk viewerDidAuthor author { login } } }
      } }
    }
  }
}";

pub const ISSUE: &str = "
query($owner: String!, $name: String!, $n: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    issue(number: $n) {
      number title body url state createdAt viewerDidAuthor
      author { login }
      labels(first: 20) { nodes { name } }
      comments(last: 100) { nodes { databaseId body createdAt viewerDidAuthor author { login } } }
    }
  }
}";

pub const SOLVE: &str = "mutation($id: ID!) { resolveReviewThread(input: { threadId: $id }) { thread { id } } }";
pub const UNSOLVE: &str = "mutation($id: ID!) { unresolveReviewThread(input: { threadId: $id }) { thread { id } } }";
