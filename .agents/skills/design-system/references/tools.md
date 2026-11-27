# The design-system tool

`scripts/system.mjs` runs the Spark Canvas design-system tool. It uses the same store as the workbench: the same path checks, CSS generator, compiler and revision checks.

## Contents

- [Run it](#run-it)
- [Commands](#commands)
- [Output and errors](#output-and-errors)
- [When it cannot run](#when-it-cannot-run)

## Run it

```sh
node <skill>/scripts/system.mjs list    --workspace /path/to/workspace
node <skill>/scripts/system.mjs create  --workspace /path/to/workspace --id ember --name Ember
node <skill>/scripts/system.mjs import  --workspace /path/to/workspace --id ember --from /path/to/unpacked/ember
node <skill>/scripts/system.mjs check   --workspace /path/to/workspace --id ember
node <skill>/scripts/system.mjs compile --workspace /path/to/workspace --id ember
node <skill>/scripts/system.mjs preview --workspace /path/to/workspace --id ember
node <skill>/scripts/system.mjs apply   --workspace /path/to/workspace --id ember
node <skill>/scripts/system.mjs export  --workspace /path/to/workspace --id ember --out /path/to/ember.zip
```

- `<skill>` is this skill's folder. `--help` prints the usage.
- `--workspace` is required: the folder that holds the canvas. The tool works on the canvas in `<workspace>/design/`, with systems in `<workspace>/design/ds/<id>/`. For a canvas kept in another directory, use the workbench instead.
- An id is lowercase letters, digits and `-`, starting with a letter, up to 64 characters.
- Run commands one at a time, and never two that write at once.

## Commands

| Command | What it does |
| --- | --- |
| `list` | Lists the systems as JSON: `id`, `name`, number of `files`, and a `warning` for a folder that does not load. Read-only |
| `create --name <Name>` | Writes the starter package under a new id and compiles it |
| `import --from <folder>` | Copies an unpacked package folder under a new id ([authoring.md](authoring.md#importing)) |
| `check` | Reports issues as JSON (`id`, `files`, `components`, `issues`) and exits non-zero when there are any: token errors, missing local files, remote resources, components without `.d.ts` or `.prompt.md`. Read-only |
| `compile` | Builds `components/bundle.js` and `manifest.json` ([components.md](components.md#compiling)) |
| `preview` | Writes `preview.html`, a review page of the README and every card, into the system folder |
| `apply [--starter <card>]` | Applies the system to the canvas; with `--starter components/<Name>/preview.html` also adds that card as an artboard. Prints the canvas `revision` and the new `board`, if any |
| `export --out <file.zip>` | Writes the whole package, fonts and images included, to a ZIP |

`create` and `import` never replace an existing system, and no command deletes a canvas or writes over a newer revision. To revise a system, edit its files, run `check` and `compile`, then `apply`.

## Output and errors

Results go to standard output, mostly as JSON. An error prints one line to standard error and exits with status 1. Common errors:

- `Specify --workspace explicitly.`, `Specify --id.`, `Specify --from.`, `Specify --out.`: a required option is missing.
- `The design system changed...` or `The canvas changed...`: someone saved in between, or `create` or `import` named an id that already exists. Read the current files, or pick a new id, and run the command again.
- `Add named JSX/TSX components before compiling.`: there is no component file whose name starts with a capital letter.
- `Import at most 12 MiB and 1,500 files.`, `Unsupported resource: <path>`, `Package symlinks are not supported.`: the folder does not fit the import rules.

## When it cannot run

`system.mjs` looks for Spark Canvas three folders above the skill's real folder (the folder that holds `.agents/`), after following links:

- **In a checkout** of Spark Canvas, it runs the tool from source; run `npm ci` in the checkout first, and use a Node.js version the checkout supports (see its README).
- **In the desktop app**, it runs the prebuilt tool. When `node` is not installed, run the script with the app's own Node.js, also four folders above the skill's real folder: `<real folder>/../../../../node` on macOS, `<real folder>\..\..\..\..\node.exe` on Windows.
- **A copy of the skill** outside Spark Canvas has no tool to run. Use the workbench in the app instead, or ask the user to install the skills by linking them from the app or a checkout.
