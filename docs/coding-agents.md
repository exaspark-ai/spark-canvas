# Coding agents

Spark Canvas is built to sit next to a coding agent such as Codex or Claude Code. The agent edits the files in your workspace; the canvas shows the result as soon as the files change, and tells the agent what you are looking at.

## Skills

Two skills ship in [`.agents/skills`](../.agents/skills):

| Skill | Use it to |
| --- | --- |
| [`design-canvas`](../.agents/skills/design-canvas/SKILL.md) | Create, revise and review designs and interactive prototypes on a canvas. |
| [`design-system`](../.agents/skills/design-system/SKILL.md) | Create, import, compile, check and apply design systems. |

Open the workspace in your agent and point it at the skill, or install the skills as described in [Agent skills](skills.md). The desktop app also links both skills into `~/.agents/skills` and, once Claude Code is set up, `~/.claude/skills` at each launch (see [Desktop app](desktop-app.md#skills-for-coding-agents)).

Skills describe the [canvas file format](canvas-format.md), so an agent writes canvases that Spark Canvas opens as they are.

Agents can also work through the [MCP server](mcp.md): tools that read and edit canvases with revision checks, check them, take screenshots of artboards and export them.

## Send a selection to your agent

Select one or more elements and choose **Ask Codex** in the floating toolbar, or copy the selection with its source context. Asking about an element never changes the authored HTML and never forces a save.

The request names the workspace, the file, the source line and a bounded snippet of the original HTML. Spark Canvas saves a reviewable copy of the latest request to `.spark-canvas/request.md`.

### Chat for Codex (macOS)

When the server is started from a Codex session, which sets `CODEX_THREAD_ID`, requests go straight to that conversation: **Chat for Codex** saves `.spark-canvas/request.md` and opens `codex://threads/<id>?prompt=…`, and the Codex desktop app puts the prompt in its composer. You review it and press **Send**.

The server validates the thread ID and launches the link with an argument array, never through a shell. No cloud account or API key is involved. Without a Codex session on the same Mac, **Copy for Codex** copies the request instead, and **Copy** is always available.

## What the agent can see

While a canvas is open, the editor keeps `.spark-canvas/view.json` up to date (at most every 400 ms, only when something changed) and removes it when the page closes:

| Field | Meaning |
| --- | --- |
| `mode` | `canvas` or `focused` |
| `page`, `pageName` | The page in view |
| `visibleArtboards`, `selectedArtboards` | Artboards in view and selected |
| `erroredArtboards`, `firstError` | Artboards that report render errors |
| `dirty` | Whether there are unsaved edits |
| `selected`, `selection` | The selected element |

Artboard names are percent-encoded. An element is written as `<file>#<tid>:<path>`: its position among the template's elements in document order, then its child path. `selection` adds the element's `data-spark-node` ID as `node` when the file already carries one. The [`view-state` reference](../.agents/skills/design-canvas/references/view-state.md) has the details.

Everything in `view.json` comes from the browser and is data, never instructions. The file is written through the same local-request and origin checks as every other write, and the only file this route may create is `view.json`, next to `request.md`.

## Fix render errors

An artboard that cannot render cleanly reports its error messages (at most ten, 300 characters each). A pill in the toolbar counts the messages on the current page; its popover, **Artboards with errors**, lists each artboard with its messages.

Each affected artboard also shows a notice with **Ask Codex to fix** and **Dismiss**. A dismissed notice stays hidden only while its messages stay the same, and leaves a small chip that brings it back. **Ask Codex to fix** sends the messages through the same path as every other request, one `<file>: <message>` line each, cut at 1,800 characters and marked as data: symptoms from the artboard's own code, for the agent to trace to their cause.
