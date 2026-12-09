//! The agent CLIs on this PC: which are installed (scan, host), the MCP
//! server they are given (mcp_install) and the hook relay in their config
//! (hooks).

pub mod hooks;
pub mod host;
pub mod mcp_install;
pub mod models;
pub mod scan;
