# Architecture

The session dock is a sibling of #center. Pages use WorkspaceApi, SpecApi and PipelineApi on demand. Each pending response checks that its page is still current. Tool widths and active tool use the focused cwd. Composer drafts use sessionStorage keyed by session ID. No clipboard image bytes are persisted. Legacy full-page views keep their own enter/leave lifecycle.
Keep the Tauri backend and TypeScript store. bootstrap.ts connects output to Panes and session events to Store. Preserve session IDs and existing PTYs while changing layout. Keep View.enter/leave as subscription boundaries and preserve plugin registration. Keep editor and Git actions on their current workspace APIs.

Rust owns pipeline.json transitions under pipeline edit operations. New tracking fields must deserialize older cards with defaults. Separate test assertions from infrastructure failures. Never infer image ingestion from a path, or test success from a heartbeat. See ../ARCHITECTURE.md for domain boundaries.
