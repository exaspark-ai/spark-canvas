---
name: design-system
description: Creates, imports, revises, checks, compiles and applies Spark Canvas design systems, which are packages of design tokens (tokens.json), React components with props contracts and preview cards, fonts and assets kept in a canvas's ds folder. Use when the user wants to set up or change a design system, theme, color or type tokens, or a component library for a Spark Canvas, when a request names a design system folder such as design/ds/ember, or when canvas artboards should use a system's real components.
license: Apache-2.0
---

# Design system

A Spark Canvas design system is a package folder at `ds/<id>/` inside a canvas directory (`design/ds/<id>/` by default). `tokens.json` is its source of truth. The workbench (**Design systems** in Spark Canvas) and the command-line tool in this skill read and write the same files. A canvas uses a system once it is applied: Apply copies the package into `ds/<id>/canvas-snapshot/` and records it under `designSystems` in `canvas.json`.

## Package layout

| Path in `ds/<id>/` | What it is |
| --- | --- |
| `README.md` | Principles, content rules, and how to load and use the system |
| `tokens.json` | The tokens: color with themes, type, space, radius, shadow, size, layout, leading |
| `tokens.css` | CSS variables generated from `tokens.json` on every save. Never edit it |
| `components/<Name>/<Name>.jsx` or `.tsx` | A component, as a named export |
| `components/<Name>/<Name>.d.ts` | Its props contract |
| `components/<Name>/<Name>.prompt.md` | Its usage notes |
| `components/<Name>/preview.html` | Its preview card |
| `components/bundle.css` | Shared component styles (optional) |
| `components/bundle.js`, `manifest.json` | Written by compile: the browser bundle, its global and its component list |
| `assets/`, `fonts/` | Images, icons and font files with their licenses |
| `canvas-snapshot/` | The copy the canvas uses, written by Apply. Never edit it |

## Choose the workflow

- **New system**: create it from the starter under a new id, then replace the starter's tokens and components with real ones ([authoring.md](references/authoring.md)).
- **Supplied package**, a folder with `tokens.json`: import it under a new id. Unpack a ZIP first.
- **Change a system**: edit its files in place, then check, compile when components changed, look at the previews, and apply.
- **Components and preview cards**: [components.md](references/components.md).
- **Use the system on a canvas**: apply it, then mount its components on artboards ([consuming.md](references/consuming.md), and the companion `design-canvas` skill for the artboard format).

## Run the tool

```sh
node <skill>/scripts/system.mjs check --workspace /path/to/workspace --id ember
```

`<skill>` is this skill's folder. The commands are `list`, `create`, `import`, `check`, `compile`, `preview`, `apply` and `export`; [tools.md](references/tools.md) has their options and output, where to find Node.js, and what to do when the tool cannot run.

## Rules

- Read `README.md`, `tokens.json` and the affected components' `.d.ts` and `.prompt.md` before changing anything. Keep the user's edits, unknown fields, theme ids and component names.
- `create` and `import` always take a new id and never replace a system. Never swap an established system for the starter to make a preview run.
- Components import only React, ReactDOM and files inside the package. Previews run without network access, so nothing may come from a CDN.
- Component names and props come from real source, never from screenshots or thumbnails.
- Keep supplied fonts, images, icon sets and licenses intact. Report a missing resource; never replace it with a guessed URL or an invented API.
- After a change: run `check` (a non-zero exit means issues), `compile` when JSX or TSX changed, look at the affected preview cards, and `apply` when the canvas should get the new version. A successful compile is not visual verification.
- Saves are revision-checked. When the tool reports that the system or the canvas changed, reread the current files and redo your change on them; never write over a newer version.
- A request sent from the workbench starts with "Use the design-system skill." and names the system folder, the open section and any selected file, followed by the requested change.

## References

| Reference | Read it |
| --- | --- |
| [authoring.md](references/authoring.md) | When creating or importing a system, or editing `tokens.json`, fonts or assets |
| [components.md](references/components.md) | When adding or changing components, preview cards or canvas templates |
| [consuming.md](references/consuming.md) | When applying a system to a canvas or using it on artboards |
| [tools.md](references/tools.md) | Before running the command-line tool |
