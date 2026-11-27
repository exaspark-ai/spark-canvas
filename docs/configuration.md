# Configuration

## Command-line options

```sh
npm start -- --workspace /path/to/project --canvas-directory design/project --port 4317
```

| Option | Default | Description |
| --- | --- | --- |
| `--workspace <path>` | The Spark Canvas checkout | Folder to open. An empty folder starts with an empty canvas; the first save creates `design/`. |
| `--canvas-directory <path>` | Detected | Canvas directory inside the workspace, such as `design/project`. |
| `--port <number>` | `4317` | Port on `127.0.0.1`. Use another one, such as `4318`, when it is taken. |
| `--help` | | Print usage. |

`npm run dev` accepts the same options and serves the editor from source. The MCP server has options of its own; see [MCP server](mcp.md#options).

## Environment variables

| Variable | Read by | Description |
| --- | --- | --- |
| `SPARK_CANVAS_CHROME_PATH` | Server | Browser executable for PNG, JPEG and PDF export, when Chrome, Chromium or Edge is not found automatically. |
| `SPARK_CANVAS_STATE_PATH` | Server | File for the recent-canvas list. App settings are kept next to it in `settings.json`. |
| `XDG_CONFIG_HOME` | Server | Base folder of the default state path. |
| `CODEX_THREAD_ID` | Server | Set by Codex. On macOS it sends requests to that Codex conversation. |
| `SPARK_CANVAS_PORT` | Desktop app | Port for the app's server. By default the app uses `4317` or the next free port. |
| `SPARK_CANVAS_WORKSPACE` | Desktop app | Workspace the app opens. Defaults to `~/Documents/Spark Canvas`. |
| `SPARK_CANVAS_USER_DATA` | Desktop app | Folder for the app's own data; the log is written there too. |
| `SPARK_CANVAS_SIGNING_IDENTITY` | `npm run app` | Code-signing identity for the macOS build; `-` signs ad hoc. See [Desktop app](desktop-app.md#code-signing-on-macos). |

## Files and storage

| Location | Contents |
| --- | --- |
| `<canvas directory>/` (default `design/`) | Your designs: `canvas.json`, `.dc.html` artboards, `assets/` and design systems in `ds/`. |
| `<workspace>/.spark-canvas/request.md` | The latest request handed to a coding agent. |
| `<workspace>/.spark-canvas/view.json` | What the open canvas shows; removed when the page closes. |
| `<workspace>/.spark-canvas/workspace-id` | Optional. Keeps draft identity when a workspace moves (see below). |
| `~/.config/spark-canvas/projects.json` | The last 20 canvas locations. |
| `~/.config/spark-canvas/settings.json` | App settings, such as sync and advanced options. |
| Browser storage | Editor preferences, open tabs, recovery drafts and local copies of recently read canvases. |

`.spark-canvas/` is local metadata, not design source: keep it out of version control. In a Git repository Spark Canvas adds it to `.git/info/exclude` for you.

Each canvas location has its own draft and view identity. To move a workspace and keep its drafts, create `.spark-canvas/workspace-id` containing the original 24-character hexadecimal workspace ID. Browser storage belongs to the page's origin, so keep the same address and port when upgrading.

### Earlier names

Pre-release builds used `vv`-prefixed names: the `vv:` browser storage prefix, the `.vv-canvas/` folder and `VV_CANVAS_CHROME_PATH`. Spark Canvas still reads them and migrates browser preferences, view state and recovery drafts on first use.
