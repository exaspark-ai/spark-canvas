# Desktop app

Spark Canvas ships as a desktop app for macOS and Windows. It bundles its own runtime, so nothing else needs to be installed. You can also [run it from source](../README.md#run-from-source) with Node.js.

## Install

Signed and notarized installers will be published on [GitHub Releases](https://github.com/exaspark-ai/spark-canvas/releases). Until then, build the app from a checkout, as described in [Build the installers](#build-the-installers):

| System | Command | Result |
| --- | --- | --- |
| macOS | `npm run app` | `Spark Canvas.app` in `/Applications`, and `releases/Spark-Canvas-<version>-mac-<arch>.dmg` for Macs with the same chip |
| Windows 10 or 11, 64-bit | `npm run app:windows`, run on macOS or Linux | `releases/Spark-Canvas-<version>-windows-x64.zip` |

### macOS

1. `npm run app` installs the app on the Mac that builds it. To install it on another Mac with the same chip, open the DMG there and drag **Spark Canvas** to **Applications**.
2. Open the app. A build you make yourself is not notarized by Apple, so on another Mac the first launch is blocked: open the app once, then choose **Open Anyway** in **System Settings → Privacy & Security**. Signed release builds will only show macOS's usual prompt for apps downloaded from the internet.
3. The first launch creates `~/Documents/Spark Canvas` with the example canvas. macOS asks whether the app may open that folder; the app waits for your answer.

Quit Spark Canvas before installing a newer version.

### Windows

1. Unzip the archive anywhere.
2. Double-click `Spark Canvas.cmd`. The files are not code-signed yet, so Windows may warn on the first run: choose **More info → Run anyway**.
3. The canvas opens in a Microsoft Edge app window, and `Documents\Spark Canvas` receives the example canvas.

The server runs in a minimized console window named **Spark Canvas**. Closing that window stops Spark Canvas.

## How the app runs

On macOS, Spark Canvas is a regular Mac app with its own window, Dock icon and menus. Its local server runs inside the app on Electron's Node.js, on port `4317`, or on the next free port when another program holds that one. Closing the window keeps the app running (click the Dock icon for a new window); quitting the app stops the server.

The app writes its log to `~/Library/Logs/Spark Canvas.log`.

## Open a canvas from the command line (macOS)

Hand the app a canvas folder, whether it is running or not:

```sh
open -a "Spark Canvas" /path/to/project/design/project
```

A canvas folder, or any path inside one, opens that canvas in its checkout; a project folder opens its first canvas. The canvas opens in a tab and the window comes to the front.

macOS passes `--args` only to an app it starts, so `open -a "Spark Canvas" --args …` does nothing while the app is running. To hand a folder and its canvas directory to the running app, start a new instance:

```sh
open -n -a "Spark Canvas" --args /path/to/project design/project
```

## Run a second copy

To try another build next to the installed app, give it its own port, workspace, recent-canvas list and app data:

```sh
open --env SPARK_CANVAS_PORT=4399 \
     --env SPARK_CANVAS_WORKSPACE=/path/to/workspace \
     --env SPARK_CANVAS_STATE_PATH=/path/to/recents.json \
     --env SPARK_CANVAS_USER_DATA=/path/to/app-data \
     "/path/to/Spark Canvas.app"
```

The log then goes to the app data folder. See [Configuration](configuration.md) for every variable.

## Skills for coding agents

The app carries the `design-canvas` and `design-system` skills and links them at each launch into `~/.agents/skills` (read by Codex) and, once Claude Code is set up, `~/.claude/skills`. On Windows the same folders are used under your user profile. An existing folder with the same name, or a link to anything other than a Spark Canvas app, is left as it is. See [Coding agents](coding-agents.md).

The app also carries the MCP server, which runs on the app's own Node.js. [MCP server](mcp.md#start-the-server) has the command for your client.

## Build the installers

The installers are built from a checkout with Node.js and `npm ci` done (see [Run from source](../README.md#run-from-source)).

```sh
# macOS: build Spark Canvas.app, install it in /Applications and write a DMG
npm run app

# ... or install it somewhere else
npm run app -- ~/Applications

# Windows: write a ZIP for 64-bit Windows (runs on macOS or Linux)
npm run app:windows
```

Both write to `releases/`:

- `npm run app` builds on macOS for the chip of the Mac that runs it and writes `Spark-Canvas-<version>-mac-<arch>.dmg`. Stop a running copy of the app first; the build refuses to replace an app that is running.
- `npm run app:windows` writes `Spark-Canvas-<version>-windows-x64.zip`. It downloads the Node.js runtime for Windows, checked against its published SHA-256 checksum, and esbuild for Windows.

### Code signing on macOS

macOS keeps what a person allowed an app, such as opening the Documents folder, for the identity that signed it. `npm run app` therefore signs with a certificate from your keychain when one is available: a *Developer ID Application* certificate, otherwise an *Apple Development* one. Set `SPARK_CANVAS_SIGNING_IDENTITY` to choose another identity, or to `-` to sign ad hoc; an ad hoc build is asked again for those permissions after every build.

These builds are for your own Mac. An *Apple Development* certificate cannot sign software that other people download, and an app is not notarized unless it is built as a release; [Releasing](releasing.md) explains how releases are signed with a *Developer ID Application* certificate and notarized.
