# Use a system on a canvas

How applying works, what it gives the canvas, and how artboards use the system's components.

## Apply

**Apply** in the workbench, or `apply` with the tool, works on the canvas whose `ds/` folder holds the system:

1. It checks that the canvas has not changed since it was read. If it has, read it again and apply again.
2. It copies every text file of the package (HTML, CSS, scripts and component source, JSON, Markdown, plain text and SVG) into `ds/<id>/canvas-snapshot/`, embedding the fonts and images those files reference.
3. It replaces this system's record in `designSystems` in `canvas.json` (`title`, `namespace`, `version` and the copied `files`) and keeps every other system, artboard and note.

The copy never updates itself. Apply again after every change the canvas should get. Never edit the copy or the record by hand.

## What the canvas gets

- The system's tokens become CSS variables in every artboard, using the theme the artboard's `theme` prop names or the first theme, and the `light` or `dark` theme while the canvas previews pages as Day or Night.
- The inspector offers the system's colors and text styles.
- Artboards can load the copied bundle and mount the real components.

## Use the components on an artboard

Load the bundle in the artboard's head, after its `support.js` line, then mount components with `<x-import>` through the global named in `manifest.json`:

```html
<link rel="stylesheet" href="ds/ember/canvas-snapshot/components/bundle.css">
<script src="ds/ember/canvas-snapshot/components/bundle.js"></script>
...
<x-import component-from-global-scope="SparkDesign_ember.Button" variant="primary" on-click="{{save}}">Save</x-import>
```

- Read `README.md`, `manifest.json` and each component's `.d.ts` and `.prompt.md` first, and use only documented components and props.
- Keep page layout and copy as ordinary HTML inside `<x-dc>`, and use components for the controls.
- Mark an artboard with working controls `"is_interactive": true` and try it in Play.
- The full rules (attribute names, children, providers, icons, overlays, an example artboard) are in the `design-canvas` skill's `references/design-system-components.md`.

## Start from a card

**Use on canvas** on a preview card, or `apply --starter components/<Name>/preview.html`, applies the system and adds that card as a new artboard ([components.md](components.md#canvas-templates)). Keep the new artboard's position, id and notes when you then edit it.
