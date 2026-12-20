# Discovery · d5f0288
The supplied DeepSeek Harness recording shows a tool picker at 01:38, a project file tree beside the conversation at 01:52 and a context tab at 01:59. Keep the active conversation visible when inspecting project state. Existing screenshots in docs/screenshots are sample fixtures.

- bootstrap.ts registers all domain factories. rail.ts replaces the side content and hides the pane group for every domain. Git already splits beside a running session. ViewTabs and pane tabs both manage navigation.
- Ctrl+K currently searches sessions and Ctrl+Shift+P opens plugin commands. Capture-phase handlers can take input from terminal applications.
- base.css sets fixed 262/236px tracks. Theme declarations overlap tokens.css. Chat already checks proximity to the bottom.
- pipeline/orchestrator.rs clears QA retries on transition. kanban.rs clears revision and retry counters on manual restart. Per-role limits alone cannot prove a lifetime bound.
- qa/vm.rs waits for a responding display. A display response alone cannot prove application readiness or test execution. Docker engine pipe unavailable during discovery. No specific blank-screen incident reproduced.
- No native timing baseline yet. Measure sample and native behavior separately.
- QA startup only tested xdotool geometry. A VM creation, integration directory or tester launch failure left the same card eligible at the next tick. Missing tester configuration was checked after allocating Docker. Agent inactivity relied on output alone. The QA pane called every listed container LIVE before any proof of interaction.
