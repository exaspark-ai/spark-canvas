# Projects, Git and sync

Spark Canvas opens canvases where they already live: a folder on your disk, usually a Git repository. It keeps a list of recent canvases, opens them in tabs and, inside a repository, keeps each canvas in sync with its branch.

## Open a folder

- **Open folder…** chooses a local folder. A folder with one canvas opens directly; a folder with several offers them as tiles. A parent folder also lists the projects directly inside it.
- **Open from a path** accepts a folder path. Its **Advanced options** set a custom canvas directory and where it is saved.
- From the command line, `npm start -- --workspace /path/to/project` opens a folder, and `--canvas-directory design/project` chooses the canvas inside it. Without `--canvas-directory`, Spark Canvas detects an existing canvas.

Detection looks at `design/`, `design/project/`, the conventional canvases under `design/` and the directories you opened before. An empty workspace starts with an empty canvas, and the first save creates `design/`.

## The projects page

The projects page shows each canvas as a tile, grouped by repository or folder. A tile shows the canvas title, a picture of where the first page's artboards sit, its pages and artboards, and the branch it opens on.

- A repository lists every canvas in the checkouts you have opened, including canvases nobody has opened yet. A plain folder, which may be cloud-backed, lists only the canvases opened from it.
- A canvas that exists in more than one checkout opens where it was opened last, otherwise in the checkout used last. The branch menu on its tile opens the others.
- Agent worktrees (`.codex/worktrees`, `.claude/worktrees`) and temporary previews are folded under **Temporary locations**, and missing folders under **Unavailable locations**.
- **Remove from the list** on a group forgets its history. Files and recovery drafts are kept.

Spark Canvas remembers the last 20 canvas locations outside your repositories, in `~/.config/spark-canvas/projects.json` (see [Configuration](configuration.md)).

## Tabs

Open canvases sit in the top bar as tabs, like a browser's, each with a small pixel face.

- A tile opens its canvas in a new tab, or shows the tab that already has it. **+**, **Spark Canvas** and **Projects** in the rail return to the projects page.
- A tab in the background keeps its camera, selection and undo history, and saves when you leave it.
- Close a tab with its **×**, a middle click or Delete. Drag tabs, or use `Ctrl+Shift` or `Cmd+Shift` with the arrow keys, to reorder them. Reloading the page reopens the window's tabs.
- When a checkout holds more than one canvas, a selector in the top bar switches the tab to another of them once recovery drafts are saved.

Closing a tab, or switching its canvas, saves it first. When that cannot finish, it waits until recovery and code drafts are stored; unsaved design-system edits keep the tab open until you save or discard them.

## One canvas, always the latest

A canvas inside a Git repository keeps itself in sync with the branch its checkout follows. When you open it, when you come back to the window, and a few quiet seconds after an edit, Spark Canvas fetches the latest work and sends the canvas's own changes:

- It commits **only files inside the canvas directory**, never other work in the folder, and pushes them to the configured upstream.
- If the same artboard changed here and elsewhere, both versions are kept side by side, merged artboard by artboard, so conflict markers never reach your checkout.

Nothing about this shows while it works. A notice appears only when you need to act:

| Notice | What happened | What you can do |
| --- | --- | --- |
| *… was changed here and on another computer* | The same artboard changed in both places. Both versions are on the canvas, the other one marked “other version”. | **Keep mine**, **Keep the other** or **Keep both**. |
| *Offline for a while* | Changes have waited unsent. They stay on this computer and sync once you are back online. | Nothing. |
| *This canvas can’t update* | Other changes in the folder, outside the canvas, stop it from updating. | Finish or set those changes aside, or open the Git panel. |
| *Changes can’t be sent* | The repository refuses the push to that branch. | Turn off sync for this canvas, or open the Git panel. |

A canvas is one tab wherever it is checked out. Opening it from another checkout, such as an agent's worktree or an older branch, opens the checkout on the repository's default branch when that checkout holds the same canvas.

### Turning sync off

**Settings › Sync** turns syncing off for every canvas, or, from a notice, for one canvas. The **Advanced** part shows the branch a canvas follows, can open each checkout of a canvas as its own tab, and opens the Git panel for reviewing, committing, pulling and pushing by hand.

Spark Canvas adds `.spark-canvas/` to the repository's local exclude file (`.git/info/exclude`), so what the open canvas writes there for agents never shows among your changes.

## History

**History** in the rail lists the canvas's changes by time: who, when and which artboards. It can put one artboard back as it was.

A page that holds design proposals can be marked **Adopted** from the page list.

## Git panel

**Git changes**, in the rail or from the branch in the top bar, shows the branch, its upstream, the repository's changes and file diffs.

- Git uses the folder's existing branch. Opening a canvas never creates or switches branches.
- Select saved canvas files and enter a message to commit. Unrelated staged changes block the commit, so your existing staging is preserved.
- Pull requires a clean repository and only fast-forwards. Push uses the configured upstream and never forces.
- Your local Git identity, authentication, hooks and signing settings apply.
- Ahead and behind counts reflect the last fetched state of the remote.
