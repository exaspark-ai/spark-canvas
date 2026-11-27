# Spark Canvas

This repository contains a local HTML design canvas.

For design work, read `.agents/skills/design-canvas/SKILL.md` and edit the target workspace's existing source.

- `web/src/workspace/design/` owns the artboard editor and isolated iframe runtime.
- `web/src/workspace/core/` owns geometry, editing, history, selection and draft reducers.
- `web/src/design-system/` owns the local design-system workbench.
- `server/design-systems.ts` manages bounded packages and component compilation; `.agents/skills/design-system/` describes authoring and consumption.
- `server/filesystem.ts` authorizes local paths and writes files atomically.
- `server/src/design/canvas-document.ts` checks revisions and saves the manifest last.
- `server/mcp/` is the MCP server (`server/mcp.ts` runs it on stdio, `scripts/mcp.mjs` from a checkout). Its tools change canvases only through the canvas filesystem and `saveDesignCanvas`, render through `server/export.ts` with the editor's export page, and keep the network closed unless remote fonts are allowed.
- `server/sync.ts` keeps a canvas in sync with its repository: it commits only files inside the canvas directory, replays local canvas commits onto newer remote work as one commit merged board by board (a board changed on both sides keeps both versions), and speaks only through a notice when a person must act. `server/settings.ts` keeps the app's own settings beside the recent projects, never in a project folder. Opening a canvas resolves to the checkout on the default branch (`canonicalLocation` in `server/projects.ts`) unless Settings › Advanced shows copies.
- `desktop/` owns the macOS app: the Electron main process that runs the server in a utility process, opens canvases handed to the app, and keeps the window on the local server; `scripts/desktop-app.sh` packages it. Its menu shortcuts all include ⌘, so the page handles keys first.
- Read current files before editing. Preserve unrelated fields and manual changes.
- Keep the HTTP server bound to loopback, reject cross-origin writes and preserve iframe isolation.
- Agent context is read-only until an edit is requested. Copy writes `.spark-canvas/request.md`; chat opens the user's composer without sending a message. The open canvas also keeps `.spark-canvas/view.json` (what the user is looking at) and removes it when the page closes.
- Run `npm run check` for application changes. Verify the affected browser behavior when requested.
- Use synthetic examples in tests and documentation. Keep credentials, local workspaces and generated files outside version control and source archives.
