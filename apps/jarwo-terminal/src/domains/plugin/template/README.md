# __NAME__

A Jarwo Terminal plugin. The format is Orca's, so it works in Orca too.

- `orca-plugin.json` says what the plugin brings and which permissions it needs.
- `themes/` colours the app and the terminal; `icons/` are file icons.
- `panel/index.html` is a page with its own icon in Jarwo's left rail. It talks to Jarwo through `window.orca`
  (`orca.host.call`, `orca.on`, `orca.storage`, `orca.settings`, `orca.plugin.request`). It has no network.
- `main.mjs` is the worker: Node.js code with `activate(orca)` (commands, events, hooks, status bar).
- `mcp/server.mjs` gives agents tools; turn it on per agent in Setelan > Plugin.

Edit the files, then press **Pindai ulang** in Setelan > Plugin. A new permission asks again.
To share it, put the folder in a Git repo; the team adds the repo's address in Setelan > Plugin.

Reference: https://github.com/stablyai/orca/tree/main/docs/reference
