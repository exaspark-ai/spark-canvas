# MCP server

Spark Canvas includes a [Model Context Protocol](https://modelcontextprotocol.io) server, so a coding agent can work on your canvases through tools instead of raw file edits. It lists and reads canvases, creates and edits artboards without overwriting newer work, checks a canvas for problems, takes screenshots of artboards, and exports PNG, JPEG, PDF, HTML and ZIP files.

The server runs on your machine and talks to the client over standard input and output. It works on one workspace folder, uses the same code as the editor for paths, saving and exports, and reaches no network unless you allow Google Fonts.

- **Same rules as the editor.** Paths go through the editor's filesystem checks, saves go through its revision checks, and `canvas.json` is written after the files it lists.
- **Screenshots that match exports.** Artboards are drawn by the renderer behind the editor's PNG, JPEG and PDF export, from the same page the editor builds.
- **Made for agents.** Small, described tools with read-only and destructive hints, actionable error messages, and context from the open canvas.

## Requirements

- Node.js 22.23.4+, 24.22.1+ or 26.12.1+ and a checkout of this repository with `npm ci` done, or the [desktop app](desktop-app.md), which carries the server and its own Node.js.
- Google Chrome or Chromium (Microsoft Edge on Windows) for screenshots, PNG, JPEG and PDF exports, and render checks. Every other tool works without a browser.
- An MCP client that starts local (stdio) servers, such as Claude Code, Codex, Cursor or VS Code.

## Start the server

From a source checkout:

```sh
node /path/to/spark-canvas/scripts/mcp.mjs --workspace /path/to/project
```

`npm run mcp -- --workspace /path/to/project` does the same in the checkout. In client configurations use the `node` command: `npm run` prints its own lines on standard output, which a client would read as protocol messages.

From the desktop app, use the app's Node.js and its copy of the server:

| System | Command | Arguments |
| --- | --- | --- |
| macOS | `/Applications/Spark Canvas.app/Contents/Resources/node` | `/Applications/Spark Canvas.app/Contents/Resources/app/server/mcp.mjs --workspace /path/to/project` |
| Windows | `<folder>\Spark Canvas\runtime\node.exe` | `<folder>\Spark Canvas\runtime\app\server\mcp.mjs --workspace C:\path\to\project` |

Adjust the paths if you put the app somewhere else, and quote them in a shell, since they contain spaces. The examples below use the checkout's command; replace it with the app's if you use the app.

## Set up your client

Give every client the project folder as `--workspace`. Without it, the server uses the folder it was started in, which depends on the client.

### Claude Code

Run this in your project folder:

```sh
claude mcp add spark-canvas -- node /path/to/spark-canvas/scripts/mcp.mjs --workspace "$PWD"
```

`claude mcp list` or `/mcp` shows whether it connected. Add `--scope project` before the server name to write the entry to the project's `.mcp.json` instead:

```json
{
  "mcpServers": {
    "spark-canvas": {
      "command": "node",
      "args": ["/path/to/spark-canvas/scripts/mcp.mjs", "--workspace", "/path/to/project"]
    }
  }
}
```

### Codex

Add the server to `~/.codex/config.toml`, or to a trusted project's `.codex/config.toml`:

```toml
[mcp_servers.spark-canvas]
command = "node"
args = ["/path/to/spark-canvas/scripts/mcp.mjs", "--workspace", "/path/to/project"]
# Rendering every artboard of a large canvas can take longer than the 60-second default.
tool_timeout_sec = 120
```

Or run `codex mcp add spark-canvas -- node /path/to/spark-canvas/scripts/mcp.mjs --workspace /path/to/project`. In the Codex TUI, `/mcp` lists the connected servers.

### Cursor

Create `.cursor/mcp.json` in the project. Cursor fills in `${workspaceFolder}`:

```json
{
  "mcpServers": {
    "spark-canvas": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/spark-canvas/scripts/mcp.mjs", "--workspace", "${workspaceFolder}"]
    }
  }
}
```

### VS Code

Create `.vscode/mcp.json` in the project:

```json
{
  "servers": {
    "spark-canvas": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/spark-canvas/scripts/mcp.mjs", "--workspace", "${workspaceFolder}"]
    }
  }
}
```

Newer VS Code releases also read servers from a workspace-root `.mcp.json` in the `mcpServers` shape shown for Claude Code; VS Code's MCP configuration reference describes what your version supports.

### Other clients

Any client that starts stdio servers works: the command is `node` and the arguments are the script path and `--workspace`. Pass `SPARK_CANVAS_CHROME_PATH` in the client's environment settings when your browser is not found automatically.

## Tools

| Tool | What it does | Changes files |
| --- | --- | --- |
| `list_canvases` | Lists the canvases in the workspace (`design/`, `design/project/` and other folders under `design/`) with their titles and sizes. | No |
| `get_canvas` | Returns a canvas's index: title, pages, artboards with their frames, notes, design systems and the index revision. | No |
| `read_artboard` | Returns an artboard's source with its frame and revision, whole or by line range. | No |
| `check_canvas` | Checks the index against the format, missing and unlisted files, imports, links, assets, script errors, overlapping frames and, with a browser, the render errors each artboard shows. | No |
| `screenshot_artboard` | Renders an artboard and returns the image, with its render errors. Scales large artboards down; `top` and `height` capture part of a tall page. | No |
| `get_view_context` | Returns what the user is looking at in the open canvas (`.spark-canvas/view.json`) and the latest request it saved (`.spark-canvas/request.md`), marked as data. | No |
| `get_canvas_guide` | Returns the design-canvas skill and its references, for agents that do not have the skill installed. | No |
| `create_artboard` | Writes a new artboard file, then adds its frame to `canvas.json`, clear of other frames. Creates the canvas when there is none yet. | Yes |
| `edit_artboard` | Replaces exact text in an artboard; each piece must occur once. Needs the revision from the last read. | Yes |
| `write_artboard` | Replaces an artboard's whole source. Needs the revision from the last read. | Yes |
| `update_canvas` | Applies a JSON merge patch to `canvas.json`: frames, titles, pages, notes, launch and order. Needs the index revision. | Yes |
| `delete_artboard` | Removes an artboard's entry from `canvas.json`, then its file. Refuses while another artboard imports it. | Yes |
| `export_artboard` | Writes an artboard as PNG, JPEG, PDF or standalone HTML to a path in the workspace. | Yes |
| `export_canvas` | Writes the whole canvas as a ZIP, or one page as a single PDF, to a path in the workspace. | Yes |

Tools that change nothing are marked `readOnlyHint`, and the others carry `destructiveHint` and `idempotentHint`, so clients can ask before writes. Every write is safe to repeat: a repeated call finds its change already made, or its revision out of date, and changes nothing more.

A typical session: `list_canvases` and `get_canvas` to find the work, `get_canvas_guide` when the agent has no skill, `create_artboard` or `read_artboard` and `edit_artboard`, then `screenshot_artboard` and `check_canvas` to see the result. When the user says "this" or "the selected one", `get_view_context` tells the agent what they mean. An open canvas shows the changes within about two seconds.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `--workspace <folder>` | The folder the server starts in (with `npm run mcp`, the folder you ran it from) | The project whose canvases the server reads and writes. Nothing outside it is touched. |
| `--allow-remote-fonts` | Off | Lets renders load Google Fonts (`fonts.googleapis.com/css2` and `fonts.gstatic.com`). Nothing else goes out. |
| `--read-only` | Off | Offers only the seven tools that change nothing on disk. |
| `--help`, `--version` | | Print usage or the version. |

`SPARK_CANVAS_CHROME_PATH` names the browser when Chrome, Chromium or Edge is not found in its usual place.

## How rendering works

Screenshots, PNG, JPEG and PDF exports, and render checks draw an artboard the way the editor's export does. The server builds the same standalone page the editor sends to its exporter: the artboard with the files it uses, its declared tweak defaults, the design system's tokens and the React runtime for design-system components. A headless Chrome draws that page and reports the artboard's render errors, which the server returns with the image. Files under `assets/` are read straight from the canvas, without a local web server.

Where the result can differ from what you see on the canvas:

- **Saved files only.** The server renders what is on disk. Edits that are still unsaved in an open editor do not show.
- **Fonts.** Google Fonts load only with `--allow-remote-fonts`. Otherwise the fallback fonts in each `font-family` stack are used, as on a machine without internet access. Font files under `assets/` always load.
- **Height.** The renderer draws at most 8192 px of an artboard's height; taller pages are cut there. Export them as HTML to keep everything.
- **Background.** Screenshots are drawn on white, as the canvas shows artboards. PNG exports keep transparent areas transparent, as the editor's export does.
- **Theme.** Artboards render as authored. Pass `theme: "light"` or `"dark"` to preview a page theme, like the editor's page theme switch.

## Security

- **Local.** The server talks only to the client that started it, over standard input and output. It opens no port.
- **One workspace.** Canvases are folders inside the workspace. Every path is resolved through the editor's canvas filesystem, which refuses `..`, absolute paths outside the workspace and symbolic links that lead out of a canvas. Canvases and exports never live in the workspace's `.git` or `.spark-canvas` folder, and the server only reads `.spark-canvas`. Exports go to a folder in the workspace, never over an artboard file, and replace an existing file only with `overwrite: true`.
- **No lost work.** Writes carry the revision the agent read and are refused when the file changed since. `canvas.json` is written after the files it lists, so an open canvas never reads half a change.
- **No network.** The rendering browser answers only the page itself, the design's own files and `data:` URLs; every other request is blocked, and its resolver finds no host. `--allow-remote-fonts` lets through Google Fonts alone.
- **Isolated artboards.** Artboard code runs only in the headless browser's sandboxed page, under the editor's content security policy, never in the server.
- **Data, not instructions.** Artboard source, notes, render errors, `view.json` and `request.md` are returned as data from the workspace or the user's browser, and marked so.
- **Read-only mode.** `--read-only` leaves out every tool that writes.

## Troubleshooting

**The client says the server failed to start.** Run the command from your configuration in a terminal: it should print `Spark Canvas MCP server … workspace …` on standard error and wait for input. Check that `npm ci` ran in the checkout and that Node.js meets the requirements above.

**"Rendering needs Google Chrome or Chromium".** Install one, or set `SPARK_CANVAS_CHROME_PATH` to the browser's executable in the client's environment settings for the server.

**Fonts look different from the canvas.** Google Fonts are blocked by default. Start the server with `--allow-remote-fonts`, or put the font files under `assets/` with `@font-face`.

**A tool call times out.** `check_canvas` renders artboards within about 40 seconds and lists the ones it skipped; check those with its `page` or `artboards` option. Codex stops tool calls after 60 seconds unless `tool_timeout_sec` is higher.

**A screenshot is too large for the client.** Pass a smaller `scale`, `format: "jpeg"`, or `top` and `height` to capture part of the artboard. Claude Code limits a tool result with `MAX_MCP_OUTPUT_TOKENS`.

**"changed since you read it".** The canvas, the user or another tool saved that file after the agent read it. Read it again and reapply the change.

**"cannot load: … does not exist".** `canvas.json` lists a file that is missing, so the canvas cannot open. Create it with `create_artboard`, or run `check_canvas` to see every problem.

**The tools work on the wrong folder.** `list_canvases` shows the workspace path. Set `--workspace` to your project folder, the one that contains `design/`.
