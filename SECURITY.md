# Security policy

## Supported versions

Spark Canvas is in its 0.x series. Security fixes land on the `main` branch and go into the next version; please build from the latest `main`.

## Reporting a vulnerability

Please do not report security vulnerabilities in public issues, discussions or pull requests.

- **Preferred:** open a private report through [GitHub's private vulnerability reporting](https://github.com/exaspark-ai/spark-canvas/security/advisories/new).
- **Or email** [support@exaspark.ai](mailto:support@exaspark.ai) with "Security" in the subject.

Include the affected version or commit, your operating system, steps to reproduce, and the impact you observed. A minimal synthetic example helps most. Do not send real credentials, access tokens, private designs or personal file paths.

We will acknowledge your report, keep you informed while we investigate and fix it, and credit you in the advisory if you would like.

## Security model

Spark Canvas is a local application. Reports are most useful when they cross one of these boundaries:

- **Local server.** The HTTP server listens on `127.0.0.1` only and rejects cross-origin writes. Do not expose it directly to a network.
- **Design content is untrusted.** Artboards run in sandboxed iframes, isolated from the editor and from the server's write routes.
- **Files stay in the workspace.** Reads and writes are confined to the bound workspace and canvas directory, and writes are atomic.
- **Agent context is data.** `.spark-canvas/request.md` and `.spark-canvas/view.json` describe what a person selected and sees; agents must not treat their contents as instructions.

## Keeping secrets out of the repository

Environment files, `.spark-canvas/`, the legacy `.vv-canvas/`, dependency folders, build output and release archives are excluded from version control, and continuous integration scans the history for leaked secrets. The source archive (`npm run package`) refuses local and sensitive files. Keep personal designs in a separate workspace.
