<div align="center">

<img src="web/public/icon.svg" width="88" height="88" alt="Spark Canvas icon">

<h1>Spark Canvas</h1>

<h3>The open-source design canvas that keeps your designs as HTML files in your repo.</h3>

<p>Lay out pages on an infinite canvas, edit them in place, and hand the next change to your coding agent.<br>Runs locally, as a desktop app for macOS and Windows or from source with Node.js.</p>

<p>
  <a href="#run-from-source">Run from source</a> ·
  <a href="#build-the-desktop-app">Desktop app</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="https://github.com/exaspark-ai/spark-canvas/discussions">Discussions</a>
</p>

<p>
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
  <a href="https://github.com/exaspark-ai/spark-canvas/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/exaspark-ai/spark-canvas/actions/workflows/ci.yml/badge.svg"></a>
</p>

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/canvas-dark.png">
  <img alt="Spark Canvas showing the starter canvas: a desktop and a phone artboard side by side, with a headline selected and its properties in the inspector" src=".github/assets/canvas-light.png">
</picture>

## Features

- **An infinite canvas for real HTML.** Arrange pages and artboards side by side, then pan, zoom, align and snap. Add stickies, titles, shapes and drawings around them.
- **Edit in place.** Select any element to change its text, type, color, size and layout in the inspector, or edit the artboard's HTML in the Code tab. Undo, redo and local recovery drafts come built in.
- **Interactive prototypes.** Every artboard runs in its own isolated frame. Press **Play** to try its links, buttons and handlers.
- **Plain files you own.** A canvas is `canvas.json` plus one `.dc.html` file per artboard, in your project folder, ready to review, diff and commit like code.
- **Made for coding agents.** Bundled skills teach Codex and Claude Code the format. Send a selection with its source context, and the agent can see which artboards you are looking at.
- **Git built in.** A canvas inside a repository keeps itself in sync with its branch and commits only its own folder. History restores a single artboard, and a Git panel is there when you want control.
- **Design systems.** Build tokens, components, fonts and assets in a local workbench, with a CLI for agents and scripts.
- **Export anywhere.** Download HTML, ZIP, PNG, JPEG or PDF.
- **Local and private.** The server listens only on `127.0.0.1`. There is no account and no telemetry.

## See it in action

Select an element and change it in the inspector, preview every page at night, then play the phone prototype:

<img alt="A short recording: the headline is selected and centered from the inspector, the page theme switches to Night, and the phone prototype's Start today button is pressed in Play mode" src=".github/assets/demo.gif" width="100%">

## Run from source

You need Node.js 22.23.4+, 24.22.1+ or 26.12.1+ (within those release lines) and npm.

```sh
git clone https://github.com/exaspark-ai/spark-canvas.git
cd spark-canvas
npm ci
npm run build
npm start
```

Open <http://127.0.0.1:4317>. The starter canvas has a desktop and a phone example. Press `Ctrl+C` to stop the server.

Open your own project, or pick another port when `4317` is taken:

```sh
npm start -- --workspace /path/to/project --port 4318
```

An empty folder starts with an empty canvas; the first save creates `design/`. PNG, JPEG and PDF export use a local Chrome or Chromium (Microsoft Edge also works on Windows); HTML and ZIP export need nothing extra.

## Build the desktop app

Signed installers will be published on [GitHub Releases](https://github.com/exaspark-ai/spark-canvas/releases). Until then, build the app from your checkout:

```sh
npm run app            # macOS: installs Spark Canvas.app in /Applications and writes a DMG to releases/
npm run app:windows    # Windows: writes a ZIP for 64-bit Windows to releases/ (run it on macOS or Linux)
```

The Mac app is built for the chip of the Mac that builds it, and the DMG runs on Macs with the same chip. A build you make yourself is not notarized by Apple, so on another Mac you confirm the first launch in **System Settings → Privacy & Security**; Windows may also ask you to confirm. [Desktop app](docs/desktop-app.md) explains the details, including how to open canvases from the command line.

## How it works

A canvas is a folder of plain files that you can review, diff and commit like code:

```text
design/
├── canvas.json        # pages, artboard frames and notes
├── Welcome.dc.html    # one artboard: the complete source of one screen
├── Mobile.dc.html
├── assets/            # images, fonts and media the artboards use
└── ds/                # installed design systems
```

Spark Canvas watches the folder. Edit on the canvas and it writes the files; let an agent or a script change the files and the canvas redraws, merging their changes with yours. See the [canvas file format](docs/canvas-format.md).

## Use it with your coding agent

Open your project in Codex or Claude Code and point the agent at the bundled skill, [`.agents/skills/design-canvas/SKILL.md`](.agents/skills/design-canvas/SKILL.md). The desktop app links the skills where both agents look for them, and [Agent skills](docs/skills.md) shows how to install them in Claude Code, Codex, Cursor and VS Code.

On the canvas, select what should change and choose **Ask Codex**: the request carries the file, the source line and a snippet of the HTML. While a canvas is open, `.spark-canvas/view.json` tells the agent which page, artboards and element you are looking at. Read more in [Coding agents](docs/coding-agents.md).

## MCP server

Agents can also work on canvases through tools. The Spark Canvas MCP server lists and reads canvases, creates and edits artboards without overwriting newer work, checks a canvas, takes screenshots of artboards and exports files. It runs locally, stays inside one workspace and reaches no network. In Claude Code, from your project folder:

```sh
claude mcp add spark-canvas -- node /path/to/spark-canvas/scripts/mcp.mjs --workspace "$PWD"
```

[MCP server](docs/mcp.md) covers Codex, Cursor and VS Code, the copy the desktop app carries, and every tool.

## Documentation

- [Desktop app](docs/desktop-app.md): install, open canvases from the command line, build installers
- [Using the canvas](docs/using-the-canvas.md): pages, artboards, editing, find, page themes, export, settings
- [Projects, Git and sync](docs/projects-and-sync.md): opening folders, tabs, sync, history, the Git panel
- [Design systems](docs/design-systems.md): the workbench and the command-line tool
- [Coding agents](docs/coding-agents.md): skills, sending selections, view context, fixing render errors
- [Agent skills](docs/skills.md): installing the bundled skills in your coding agent
- [Canvas file format](docs/canvas-format.md): `canvas.json`, `.dc.html` artboards, resources and limits
- [Configuration](docs/configuration.md): command-line options, environment variables, where files are kept
- [Architecture](docs/architecture.md): how the code is organized

## Contributing

Bug reports, ideas and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) to set up the project, run the checks and send a change:

```sh
npm ci
npm run dev     # editor from source with live reload
npm run check   # tests, type checking and a production build
```

## Community and support

- **Questions and ideas:** [GitHub Discussions](https://github.com/exaspark-ai/spark-canvas/discussions)
- **Bugs:** [GitHub Issues](https://github.com/exaspark-ai/spark-canvas/issues)
- **Security issues:** report privately, as described in [SECURITY.md](SECURITY.md)

Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

Spark Canvas is licensed under the [Apache License 2.0](LICENSE). Third-party components keep their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The ExaSpark name and ring logo are marks of ExaSpark and are not covered by the license. You may refer to the project by name; a fork or redistribution must use its own icon and must not present itself as an ExaSpark product. See [NOTICE](NOTICE).

---

<p align="center">
  Built by <a href="https://exaspark.ai/?utm_source=github&utm_medium=readme&utm_campaign=spark-canvas"><b>ExaSpark</b></a>, which turns one prompt into a live app or website, the video that sells it, and the docs around it.
</p>
