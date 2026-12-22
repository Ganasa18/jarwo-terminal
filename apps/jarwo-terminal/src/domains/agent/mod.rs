//! The agent CLIs on this PC: which are installed (scan, host), the MCP
//! server they are given (mcp_install) and the hook relay in their config
//! (hooks), the token savers they can be given (token_tools), their skills
//! (skills) and the other MCP servers in their config (mcp_servers).

pub mod hooks;
pub mod host;
pub mod mcp_install;
pub mod mcp_servers;
pub mod models;
pub mod scan;
pub mod skills;
pub mod token_tools;
