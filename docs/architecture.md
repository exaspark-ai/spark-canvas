# Architecture

Spark Canvas is a local web application: a Node.js server that reads and writes canvas files in your workspace, and a React editor that runs in the browser or in the desktop app's window.

```text
┌──────────────────── Browser or desktop window ────────────────────┐
│  React editor (web/src)                                           │
│    state, geometry and history reducers (web/src/workspace/core)  │
│    artboards in isolated iframes (web/src/workspace/design)       │
└───────────────────────────────┬───────────────────────────────────┘
                                │ HTTP on 127.0.0.1, same-origin writes only
┌───────────────────────────────┴───────────────────────────────────┐
│  Local server (server/local.ts)                                   │
│    path authorization and atomic writes, revision checks,         │
│    Git and sync, design systems, rendered exports                 │
└───────────────────────────────┬───────────────────────────────────┘
                                │ plain files
                  your workspace: design/canvas.json, *.dc.html,
                  assets/, ds/ and .spark-canvas/
```

On macOS the desktop app (`desktop/`) runs the same server in an Electron utility process and shows the editor in its own window. The Windows build runs the server with a bundled Node.js and opens the editor in a Microsoft Edge app window.

## Source layout

| Path | Responsibility |
| --- | --- |
| `server/local.ts` | HTTP server entry: the JSON API, static files and watching the canvas folder. |
| `server/filesystem.ts` | Authorizes local paths and writes files atomically. |
| `server/src/design/canvas-document.ts` | Reads and saves a canvas, checks revisions and saves the manifest last. |
| `server/projects.ts` | Recent canvases, canvas detection and the canonical checkout of a canvas. |
| `server/sync.ts` | Keeps a canvas in sync with its repository. It commits only files inside the canvas directory, replays local canvas commits onto newer remote work as one commit merged artboard by artboard, and speaks only through a notice when a person must act. |
| `server/git.ts` | Git operations for the Git panel, history and sync. |
| `server/settings.ts` | The app's own settings, kept beside the recent-canvas list, never in a project folder. |
| `server/design-systems.ts` | Design-system packages and component compilation. |
| `server/export.ts` | PNG, JPEG and PDF rendering through a local browser. |
| `server/codex.ts` | The Chat for Codex handoff on macOS. |
| `server/mcp.ts`, `server/mcp/` | The MCP server for coding agents, on stdio. Its tools read and write canvases through the canvas filesystem and `saveDesignCanvas`, and render through `server/export.ts`. |
| `web/src/workspace/core/` | Framework-independent reducers for geometry, editing, history, selection and drafts, with their tests. |
| `web/src/workspace/design/` | The artboard editor and the isolated iframe runtime. |
| `web/src/design-system/` | The design-system workbench. |
| `web/src/components/` | The app shell: projects page, tabs, rail, settings, Git panel, history and sync notices. |
| `packages/contracts/` | Types, schemas and limits shared by the server, the editor and the CLI (`@spark-canvas/contracts`). |
| `desktop/` | The macOS app's Electron main process and window preload. |
| `scripts/` | Desktop packaging, the source archive, the design-system CLI, the MCP server's launcher and skill linking. |
| `.agents/skills/` | The `design-canvas` and `design-system` skills for coding agents. |
| `design/` | The starter canvas. |

## Boundaries

- **Loopback only.** The server listens on `127.0.0.1` and rejects cross-origin writes. Do not expose it to a network.
- **Isolated previews.** Artboards run in sandboxed iframes, separate from the editor. Design content is untrusted input.
- **Confined files.** Reads and writes stay inside the bound workspace and canvas directory, and writes are atomic.
- **No lost work.** Saves carry the revision they started from; a newer file on disk is never overwritten. The index is written after the files it lists.
- **Agent context is data.** `request.md` and `view.json` describe what the person selected and sees. Nothing in them is an instruction.

## Runtime notes

- Each tab watches for changes through one short polling monitor shared by the shell and the canvas. It reads a small generation number every two seconds, never with overlapping requests, and refreshes when the number changes. File updates therefore appear within about two seconds, and several open tabs stay well inside the browser's limit of six HTTP/1.1 connections per origin.
- Panning paints through `requestAnimationFrame`. React camera state and viewport culling catch up at most every 100 ms while the canvas moves, and the final position is committed when the pointer is released, the wheel settles, the page changes or the window loses focus.
- The server sends the editor's HTML entry point with `Cache-Control: no-store`, so a refresh always gets the current asset names.

## Tests and builds

```sh
npm test            # node:test suites in server/tests, web/src/workspace/core, desktop and scripts
npm run typecheck   # tsc --noEmit
npm run build       # type check, then the production editor in dist/
npm run check       # all of the above
npm run package     # source archive in releases/
```

Continuous integration runs `npm run check` and `npm run package` on the supported Node.js release lines and scans the whole history for leaked secrets. Release tags build the signed desktop apps; see [Releasing](releasing.md).
