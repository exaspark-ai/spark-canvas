# Agent skills

Spark Canvas ships two skills that teach coding agents how to work with canvases and design systems. They follow the open [Agent Skills](https://agentskills.io) format: each skill is a folder with a `SKILL.md` file and reference pages the agent reads when a task needs them. Any agent that supports Agent Skills can use them, including Claude Code, Codex, Cursor and GitHub Copilot in VS Code.

## What the skills do

| Skill | What it teaches the agent | Ask for things like |
| --- | --- | --- |
| [`design-canvas`](../.agents/skills/design-canvas/SKILL.md) | Create, revise and review designs and clickable prototypes on a canvas: the `canvas.json` and `.dc.html` format, layout and design rules, diagrams, print, and what you have selected on the canvas | "Add a pricing page next to the home page", "Make the selected button match the others", "Turn these three screens into a clickable prototype" |
| [`design-system`](../.agents/skills/design-system/SKILL.md) | Create, import, check, compile and apply design systems (tokens, React components, fonts and assets) and use their components on artboards | "Create a design system from our app's styles", "Add a Badge component to the Ember system", "Use the system's buttons on the checkout screens" |

Agents load a skill by themselves when a task matches its description. You can also name it: see [Check that your agent has them](#check-that-your-agent-has-them).

## With the desktop app

Each time it starts, the Spark Canvas desktop app links both skills into the folders coding agents read:

| Folder | Created | Read by |
| --- | --- | --- |
| `~/.agents/skills/` | Always | Codex, Cursor, GitHub Copilot in VS Code |
| `~/.claude/skills/` | Only when `~/.claude` exists, that is, once Claude Code has been set up | Claude Code, Cursor |

On Windows the folders are in your user profile (`%USERPROFILE%\.agents\skills`), and the links are directory junctions, which need no administrator rights.

- The links point into the app, so the skills update with the app. When you move or replace the app, its next launch moves the links too.
- Through these links, the `design-system` skill runs its command-line tool from the app, with the app's own Node.js when none is installed.
- A folder with the same name, or a link to anything other than a Spark Canvas app, is left as it is. That is how you keep your own copy in place.
- If you set up Claude Code after installing Spark Canvas, quit and reopen Spark Canvas once to add the Claude Code link.
- Codex and Claude Code document that they follow linked skill folders. Cursor's and VS Code's documentation does not say so; if the skills do not show up there, [install a copy](#install-by-hand) instead.

## Install by hand

Install by hand when you run Spark Canvas from source, use an agent that does not read the folders above, or want the skills in one project only.

### Where each agent looks

| Agent | For all your projects | For one project | Source |
| --- | --- | --- | --- |
| Claude Code | `~/.claude/skills/` | `.claude/skills/` | [Claude Code: skills](https://code.claude.com/docs/en/skills) |
| Codex | `~/.agents/skills/` | `.agents/skills/` in the folder you start Codex in, or in any folder above it up to the repository root | [Codex: skills](https://developers.openai.com/codex/skills) |
| Cursor | `~/.agents/skills/` or `~/.cursor/skills/` | `.agents/skills/` or `.cursor/skills/` | [Cursor: Agent Skills](https://cursor.com/docs/skills) |
| GitHub Copilot in VS Code | `~/.copilot/skills/` or `~/.agents/skills/` | `.github/skills/` or `.agents/skills/` | [VS Code: Agent Skills](https://code.visualstudio.com/docs/agent-customization/agent-skills), [VS Code: native locations](https://code.visualstudio.com/docs/agent-customization/migrate-customizations), [GitHub: about agent skills](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills) |
| Any other agent that supports Agent Skills | Its user skills folder, often `~/.agents/skills/` | Its project skills folder, often `.agents/skills/` | Your agent's documentation |

Cursor also reads `~/.claude/skills/`, `~/.codex/skills/`, `.claude/skills/` and `.codex/skills/`. VS Code's other agent harnesses have their own folders; see its documentation. An agent without skills support can still use them: point it at `design-canvas/SKILL.md` and ask it to follow that file.

Inside a checkout of Spark Canvas itself, Codex, Cursor and VS Code already find both skills in the repository's `.agents/skills/` folder.

### Link or copy the folders

Get the skills from a clone of the repository, or from a ZIP of it (**Code → Download ZIP** on GitHub). Each skill is a whole folder: `.agents/skills/design-canvas` and `.agents/skills/design-system`.

Link the folders rather than copy them where you can: `git pull` then updates them, and the `design-system` skill can run its command-line tool, which lives in the Spark Canvas checkout (run `npm ci` there once). A copied `design-system` folder still guides the agent, but its tool cannot run; use the design-system workbench in the app instead.

macOS and Linux, for Codex, Cursor and VS Code:

```sh
git clone https://github.com/exaspark-ai/spark-canvas.git ~/spark-canvas
cd ~/spark-canvas && npm ci
mkdir -p ~/.agents/skills
ln -s ~/spark-canvas/.agents/skills/design-canvas ~/.agents/skills/design-canvas
ln -s ~/spark-canvas/.agents/skills/design-system ~/.agents/skills/design-system
```

For Claude Code, make the same two links in `~/.claude/skills`. To copy instead of link, use `cp -R ~/spark-canvas/.agents/skills/design-canvas ~/.agents/skills/` and the same for `design-system`.

Windows PowerShell:

```powershell
git clone https://github.com/exaspark-ai/spark-canvas.git "$HOME\spark-canvas"
Set-Location "$HOME\spark-canvas"; npm ci
New-Item -ItemType Directory -Force "$HOME\.agents\skills"
New-Item -ItemType Junction -Path "$HOME\.agents\skills\design-canvas" -Target "$HOME\spark-canvas\.agents\skills\design-canvas"
New-Item -ItemType Junction -Path "$HOME\.agents\skills\design-system" -Target "$HOME\spark-canvas\.agents\skills\design-system"
```

To install for one project, put the two folders in the project's skills folder from the table, for example `.agents/skills/` or `.claude/skills/`. Committing them there shares them with everyone who works in the repository. The skills are licensed under Apache-2.0, like the rest of Spark Canvas.

## Check that your agent has them

Start a new session after installing, then:

| Agent | How to check | How to call a skill by name |
| --- | --- | --- |
| Claude Code | Run `/skills`, or ask "What skills are available?". If a new skill is missing, run `/reload-skills` | `/design-canvas` |
| Codex | Run `/skills`, or type `$` in the composer to list skills. Codex picks up new skills by itself; restart it if one does not appear | `$design-canvas` |
| Cursor | Open **Customize** in the sidebar, then **Skills**, or type `/` in Agent chat | `/design-canvas` |
| GitHub Copilot in VS Code | Run **Chat: Open Customizations** from the Command Palette and select **Skills**, or type `/` in chat. A response's references show when a skill was used | `/design-canvas` |
| Other agents | Ask the agent to list its skills, or to summarize the `design-canvas` skill | See its documentation |

On macOS and Linux, `ls -l ~/.agents/skills ~/.claude/skills` shows where each link points.

Then try a real task. Open a project with a canvas and ask for a small change, such as "Add a sticky note above the first artboard that says Draft". An agent that loaded `design-canvas` edits the canvas files directly, and the open canvas redraws.

## Update

- **Desktop app**: update the app. The links follow it, so the skills update with it.
- **Linked checkout**: run `git pull` in the checkout, and `npm ci` when its dependencies changed.
- **Copies**: delete the old folders and copy the new ones, so that files removed upstream go too.

Claude Code and Codex notice changed skill files during a session. Other agents may need a new chat or a restart.

## Remove

Delete the two folders or links from every skills folder you installed them in, such as `~/.agents/skills/` and `~/.claude/skills/`, and from any project skills folders. Remove a link with `rm ~/.agents/skills/design-canvas`, which leaves the app or checkout it points to untouched. Never add a trailing slash to a link: `rm -r ~/.agents/skills/design-canvas/` deletes the files it points to.

The desktop app puts its links back at its next launch. To keep the skills turned off while you use the app:

- Put an empty folder with the same name in place of each link. The app leaves a folder of the same name alone, and agents skip a folder without a `SKILL.md`:

  ```sh
  rm ~/.agents/skills/design-canvas && mkdir ~/.agents/skills/design-canvas
  ```

- Or turn a skill off in the agent. In Codex, add an entry per skill to `~/.codex/config.toml` and restart Codex:

  ```toml
  [[skills.config]]
  name = "design-canvas"
  enabled = false
  ```

  In Claude Code, set `"skillOverrides": { "design-canvas": "off" }` in `~/.claude/settings.json`. For the current project only, select the skill in `/skills`, press Space until it is off, and press Esc to save.

After you delete the desktop app, remove the links it left behind; they point nowhere.
