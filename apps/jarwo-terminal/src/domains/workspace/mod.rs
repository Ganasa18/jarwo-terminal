//! The owner's workspaces: the list and git (projects), safe paths inside one
//! (files), the IDE's file access (ide_files), designs and diagrams kept in
//! the workspace (docs) and the import graph.

pub mod docs;
pub mod files;
pub mod ide_files;
pub mod import_graph;
pub mod projects;
