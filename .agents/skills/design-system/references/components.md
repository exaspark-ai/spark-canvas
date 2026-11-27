# Components and preview cards

How components are written and compiled, how their preview cards work, and how a card becomes an artboard on a canvas.

## Contents

- [Component files](#component-files)
- [Compiling](#compiling)
- [Preview cards](#preview-cards)
- [Canvas templates](#canvas-templates)

## Component files

Keep each reusable component in `components/<Name>/`:

| File | Contents |
| --- | --- |
| `<Name>.jsx` or `<Name>.tsx` | The component, as a named export. The file name starts with a capital letter |
| `<Name>.d.ts` | The props contract: every prop, its type and its allowed values |
| `<Name>.prompt.md` | Usage notes: when to use it, labels and content rules, states |
| `preview.html` | The preview card |

```jsx
import React from "react";
export function Button({ children, variant = "primary", disabled = false, onClick }) {
  return <button className={`ember-button ember-button--${variant}`} disabled={disabled} onClick={onClick}>{children}</button>;
}
```

- Take component names and props from real source, never from thumbnails. When importing an existing package, keep its folder layout.
- A component may import `react`, `react-dom` and files inside the package: other modules, CSS, images and fonts. Nothing else resolves; there are no npm packages.
- Use named exports. A default export also needs a named one, since only named exports reach the bundle's global.
- Show meaningful states where they exist (default, hover, active, disabled, error, loading), keep keyboard focus visible and text readable, and give working interactions rather than labels that imply them.
- `check` reports a `.jsx` or `.tsx` file that lacks its `.d.ts` or `.prompt.md`.

## Compiling

`compile` (the workbench's **Compile** button) bundles every `.jsx` and `.tsx` file whose name starts with a capital letter, and needs at least one:

- `components/bundle.js` defines the global `SparkDesign_<id>`, the system id with hyphens turned into underscores, holding every named export. It also sets `window.SparkDesignSystem` to the same object, which always means the bundle loaded last; on a canvas, refer to components by `SparkDesign_<id>`.
- React and ReactDOM come from the page that loads the bundle; they are never bundled. CSS that components import is added to the page when the bundle loads, and images and fonts they import are inlined.
- `manifest.json` records the `namespace`, the `components` (path and name) and the package's files.
- Compiling never runs component code on the server. Compile after every JSX or TSX change, then look at the cards.

## Preview cards

A card is an HTML file under `components/`, or any HTML file that declares itself with a comment such as:

```html
<!-- @dsCard group="Components" name="Button" viewport="640x240" -->
```

`name` labels the card (the folder name by default) and `viewport` sets its size (700 × 300 by default). The workbench shows the `<Name>.prompt.md` beside the folder's card as its usage notes.

- A card can be static HTML, or load the real bundle and mount the component. Link `../../tokens.css`, then `../bundle.css`; for a live card, load `../bundle.js` and render through the bundle's global with `ReactDOM.createRoot`.
- The card runs in a sandboxed frame that supplies React and ReactDOM and compiles inline `<script type="text/babel">` JSX. It has no network access and cannot reach the editor's page, so every resource must be in the package.
- The workbench sets `data-theme` on the card's `<html>` to the theme chosen in its preview, so theme styles written against `[data-theme]` show in every theme.
- `preview` writes `preview.html`, a review page of the README and every card, into the system folder; open it in the workbench's **Files** section.
- `check` warns about missing local files and about remote resources in cards and CSS. Repair or report a missing script, font or preview dependency.

## Canvas templates

**Use on canvas** in the workbench, or `apply --starter components/<Name>/preview.html`, turns a card into a new artboard on the canvas. A card that mounts components with React needs a `<template data-spark-canvas>` holding an editable `<x-dc>` and its logic script, mounting the components through `<x-import>` with their documented props; without one, the card stays a workbench preview only. A static card is used as it is.

```html
<template data-spark-canvas>
  <x-dc>
    <div style="padding: 32px; display: flex; gap: 16px; align-items: center">
      <x-import component-from-global-scope="SparkDesign_ember.Button" on-click="{{activate}}">Continue</x-import>
      <x-import component-from-global-scope="SparkDesign_ember.Button" disabled="{{yes}}">Unavailable</x-import>
    </div>
  </x-dc>
  <script type="text/x-dc" data-dc-script>
    class Component extends DCLogic {
      renderVals() { return { yes: true, activate: (event) => { event.currentTarget.textContent = "Done"; } }; }
    }
  </script>
</template>
```

The new artboard keeps the card's `<head>` and external scripts, points their relative paths at the applied copy, embeds the system's token CSS, and is sized to the card's viewport, to the right of the current page's artboards, with Play turned on. It applies the system first.
