//! The owner's workspaces: the list and git (projects), safe paths inside one
//! (files), the IDE's file access (ide_files), designs and diagrams kept in
//! the workspace (docs), the import graph, isolated worktrees, the Git
//! pane's git (git/), pull requests and issues for the phone (github/), and the repos inside a parent folder (repos).

pub mod docs;
pub mod files;
pub mod git;
pub mod github;
pub mod ide_files;
pub mod previews;
pub mod import_graph;
pub mod projects;
pub mod repos;
pub mod worktrees;
