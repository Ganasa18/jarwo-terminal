//! What Pengetahuan produk keeps (`terminal-products.json` in the app's
//! config folder) and what it shows the window and the agents.

use serde::{Deserialize, Serialize};

/// A linked repo's role in its product, as the dialog offers them.
pub const ROLES: [&str; 7] = ["pc", "mobile", "backend", "frontend", "web", "library", "other"];
/// A shared note's kind.
pub const KINDS: [&str; 3] = ["contract", "decision", "rule"];
/// Note statuses: an agent's proposal waits for the owner; only `active`
/// notes reach agents.
pub const PROPOSED: &str = "proposed";
pub const ACTIVE: &str = "active";
pub const ARCHIVED: &str = "archived";
pub const FORGOTTEN: &str = "forgotten";

fn yes() -> bool {
    true
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Products {
    #[serde(default)]
    pub products: Vec<Product>,
}

/// Several repos that make one product, and the notes they share.
#[derive(Serialize, Deserialize, Clone)]
pub struct Product {
    pub id: String,
    pub name: String,
    /// Agents can read product knowledge at all.
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub repos: Vec<LinkedRepo>,
    #[serde(default)]
    pub notes: Vec<Note>,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct LinkedRepo {
    pub path: String,
    pub name: String,
    #[serde(default)]
    pub role: String,
    /// Agents in this repo read product knowledge.
    #[serde(default = "yes")]
    pub read: bool,
    /// Agents in the other repos may read this repo's files and notes.
    #[serde(default = "yes")]
    pub shared: bool,
    /// Agents in this repo may propose notes.
    #[serde(default = "yes")]
    pub propose: bool,
    /// Indexing stopped by the owner.
    #[serde(default)]
    pub paused: bool,
    /// Left out of the index: `dir/`, `*.ext`, or a path.
    #[serde(default)]
    pub exclude: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Note {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    /// The repo it came from; "" when the owner wrote it for every repo.
    #[serde(default)]
    pub repo: String,
    /// Its source file, relative to `repo`.
    #[serde(default)]
    pub file: String,
    /// The Kanban card it came from.
    #[serde(default)]
    pub card: String,
    /// sha256 of `file` when the note was made or last confirmed.
    #[serde(default)]
    pub digest: String,
    pub status: String,
    /// Archived because its repo was unlinked: active again when it is linked again.
    #[serde(default)]
    pub parked: bool,
    /// The agent that proposed it; "" when the owner wrote it.
    #[serde(default)]
    pub by: String,
    /// An agent's note the owner changed before or after keeping it.
    #[serde(default)]
    pub edited: bool,
    pub created_ms: u64,
    /// The latest reads by agents, newest last.
    #[serde(default)]
    pub reads: Vec<NoteRead>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct NoteRead {
    pub agent: String,
    pub repo: String,
    pub ms: u64,
}

/// The page: the product the workspace belongs to, and what could be linked.
#[derive(Serialize)]
pub struct View {
    pub product: Option<ProductView>,
    pub candidates: Vec<Candidate>,
}

#[derive(Serialize)]
pub struct ProductView {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub repos: Vec<RepoView>,
    pub proposals: Vec<NoteView>,
    pub notes: Vec<NoteView>,
}

#[derive(Serialize)]
pub struct RepoView {
    #[serde(flatten)]
    pub repo: LinkedRepo,
    pub missing: bool,
    pub files: usize,
    pub indexed_ms: u64,
    pub indexing: bool,
    /// Files being reread while indexing.
    pub pending: usize,
    pub error: String,
}

#[derive(Serialize, Clone)]
pub struct NoteView {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub repo: String,
    pub repo_name: String,
    pub file: String,
    pub card: String,
    pub status: String,
    pub stale: bool,
    pub by: String,
    pub edited: bool,
    pub created_ms: u64,
    pub last_read: Option<NoteRead>,
    pub reads_today: usize,
}

/// A listed folder the dialog offers, and the product it is in already.
#[derive(Serialize)]
pub struct Candidate {
    pub path: String,
    pub name: String,
    pub product: String,
}

#[derive(Serialize)]
pub struct FileHit {
    pub repo: String,
    pub repo_name: String,
    pub file: String,
    /// Up to three matching lines: (line number, text).
    pub lines: Vec<(usize, String)>,
    pub count: usize,
}

#[derive(Serialize)]
pub struct Search {
    pub notes: Vec<NoteView>,
    pub files: Vec<FileHit>,
}

/// What the owner writes: a new note, or a change to one (a proposal is kept by it).
#[derive(Deserialize, Clone, Default)]
pub struct NoteDraft {
    pub kind: String,
    pub title: String,
    pub body: String,
    /// A linked repo's path, or "" for every repo.
    #[serde(default)]
    pub repo: String,
    /// Relative to `repo`.
    #[serde(default)]
    pub file: String,
}
