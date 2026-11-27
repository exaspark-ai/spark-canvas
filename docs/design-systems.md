# Design systems

A design system gives your canvases shared tokens, real components, fonts and assets. Spark Canvas includes a workbench for building one and a command-line tool for checking, compiling and applying it. Both use the same source files.

## Where systems live

Each system is a folder at `<canvas directory>/ds/<id>/` (`design/ds/<id>/` by default), and the canvases that use it list it under `designSystems` in `canvas.json`. Systems belong to your workspace, not to the Spark Canvas source repository.

`tokens.json` is the source of truth; the generated `tokens.css` holds the matching semantic CSS variables.

## The workbench

Open **Design systems** in the rail to:

- create a new system, or import an unpacked system folder that contains `tokens.json`;
- edit token categories and their usage notes;
- review real components in isolated preview cards;
- upload local fonts and assets, and browse or edit the system's source files;
- add a component that has a canvas template to the canvas as an editable artboard.

**Save** writes the current revision. **Apply** registers a generated resource snapshot for the canvas. **Export** downloads the complete package, binary fonts and assets included.

## Command-line tool

From a checkout, after `npm ci`:

```sh
npm run design-system -- list    --workspace /path/to/workspace
npm run design-system -- create  --workspace /path/to/workspace --id ember --name Ember
npm run design-system -- import  --workspace /path/to/workspace --id ember --from /path/to/unpacked/ember
npm run design-system -- check   --workspace /path/to/workspace --id ember
npm run design-system -- compile --workspace /path/to/workspace --id ember
npm run design-system -- preview --workspace /path/to/workspace --id ember
npm run design-system -- apply   --workspace /path/to/workspace --id ember
npm run design-system -- export  --workspace /path/to/workspace --id ember --out /path/to/ember.zip
```

- `list` and `check` are read-only. `check` exits with a non-zero status on missing references, props contracts or usage notes.
- `create` and `import` need a new ID; they never replace an existing system. To revise a system, edit its source, run `check` and `compile`, then `apply`.
- `apply --starter components/Button/preview.html` also adds that component as an artboard.
- `export` keeps binary fonts and assets. Unpack a ZIP before importing it.

No command silently deletes a canvas or overwrites a newer revision.

Coding agents use the same tool through the bundled `design-system` skill; see [`.agents/skills/design-system/SKILL.md`](../.agents/skills/design-system/SKILL.md) and its [tools reference](../.agents/skills/design-system/references/tools.md).
