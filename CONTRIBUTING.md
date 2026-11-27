# Contributing to Spark Canvas

Thank you for helping make Spark Canvas better. Bug reports, ideas, documentation and code are all welcome.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Please report security issues privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## Ways to contribute

- **Report a bug** with the [bug report form](https://github.com/exaspark-ai/spark-canvas/issues/new/choose).
- **Suggest an idea or ask a question** in [Discussions](https://github.com/exaspark-ai/spark-canvas/discussions).
- **Improve the documentation** in [`docs/`](docs/README.md).
- **Fix a bug or build a feature.** For substantial behavior changes, open an issue or discussion first so the approach can be agreed before you write code. Small fixes can go straight to a pull request.

## Set up the project

You need Node.js 22.23.4+, 24.22.1+ or 26.12.1+ (within those release lines) and npm. The repository's `.nvmrc` names a supported version.

```sh
git clone https://github.com/exaspark-ai/spark-canvas.git
cd spark-canvas
npm ci
npm run dev
```

`npm run dev` serves the editor from source at <http://127.0.0.1:4317> with the starter canvas. Pass `-- --workspace /path/to/project` to work on another folder, and `--port` when `4317` is taken. [Desktop app](docs/desktop-app.md#build-the-installers) explains how to build the macOS and Windows apps.

[Architecture](docs/architecture.md) describes how the code is organized.

## Make a change

1. Create a branch from `main`.
2. Make your change, with focused tests for any behavior change. Tests use Node's built-in test runner and live next to the code they cover: `server/tests/`, `web/src/workspace/core/`, `desktop/` and `scripts/`.
3. Run the full check, which runs the tests, type checking and a production build:

   ```sh
   npm run check
   ```

4. Open a pull request and fill in the template: what changed, why, and how you verified it. For visible changes, add a screenshot made with the bundled example canvas or other synthetic content.

### Guidelines

- **Keep pull requests focused.** Design edits and editor code are easier to review in separate pull requests.
- **Keep files compatible.** Canvases written by earlier versions must keep opening. Read [Canvas file format](docs/canvas-format.md) before changing how files are read or written.
- **Keep the boundaries.** The server stays bound to `127.0.0.1` and rejects cross-origin writes, artboards stay in isolated iframes, and undo must keep working.
- **Put state changes in reducers.** Editor state transitions belong in the framework-independent reducers in `web/src/workspace/core/`, with tests. Components render state and dispatch actions.
- **Write interface text in both languages.** The editor is available in English and Chinese. Pass both to `text(chinese, english)` from `useLocale()`; if you cannot write one of them, say so in the pull request.
- **Use synthetic content.** Never commit credentials, private designs, personal file paths or logs with user content, in code, tests or screenshots.
- **Write clear commit messages.** Use the imperative mood, optionally prefixed with the area, for example `fix(desktop): reopen the last window after sleep`.

## Reporting bugs

A good report includes the steps to reproduce, what you expected and what happened, the Spark Canvas version, whether you use the desktop app or run from source, your operating system, browser and Node.js version, and a small example that shows the problem. Leave out credentials, private designs, personal paths and logs that contain user content.

## License

Spark Canvas is licensed under the [Apache License 2.0](LICENSE). Unless you state otherwise, any contribution you submit is licensed under the same terms, as described in section 5 of the license. If you add a bundled resource such as a font, icon or library, include its license and update [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
