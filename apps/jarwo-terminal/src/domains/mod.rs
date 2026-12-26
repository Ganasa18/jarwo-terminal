//! The business logic, one folder per bounded context. A domain never
//! imports routes/ or app/; another domain is reached through its mod.rs.

pub mod agent;
pub mod design;
pub mod diagram;
pub mod jev;
pub mod knowledge;
pub mod pipeline;
pub mod plugin;
pub mod production;
pub mod qa;
pub mod remote;
pub mod security;
pub mod session;
pub mod settings;
pub mod spec;
pub mod usage;
pub mod workspace;
