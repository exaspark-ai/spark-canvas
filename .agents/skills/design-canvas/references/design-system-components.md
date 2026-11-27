# Design systems on a canvas

How a canvas uses a design system: what applying one does, what to read first, and how to mount its real components instead of redrawing them in markup. To create, import, compile or change the system itself, use the companion `design-system` skill.

## Contents

- [What applying a system does](#what-applying-a-system-does)
- [Read before you design](#read-before-you-design)
- [Load the components](#load-the-components)
- [Mount a component](#mount-a-component)
- [Example](#example)

## What applying a system does

A design system's source is a package at `ds/<id>/` in the canvas directory. **Apply**, in the design-system workbench or with the design-system tool, copies it into `ds/<id>/canvas-snapshot/` and records it in `canvas.json`:

```json
"designSystems": [
  {
    "files": ["ds/ember/canvas-snapshot/README.md", "ds/ember/canvas-snapshot/components/bundle.js", "ds/ember/canvas-snapshot/tokens.json"],
    "namespace": "ember",
    "title": "Ember",
    "version": 1
  }
]
```

Once a system is applied:

- Its tokens are CSS variables in every artboard (`var(--surface)`, `var(--font-sans)`, `var(--heading-size)`). They take the values of the theme that the artboard's `theme` prop names (for example an `enum` tweak listing the system's theme ids), or else of the system's first theme. While the page theme is Day or Night, the system's `light` or `dark` theme applies instead, if it has one.
- The inspector offers its colors and text styles.
- Its files load with the canvas.

Never write `designSystems` or the `canvas-snapshot/` copy by hand, and change a system's source only through the design-system skill. The copy does not refresh itself: after the system changes, apply it again. If no system is applied but the user names one, apply it with the design-system skill first.

## Read before you design

Read these in the applied copy (`ds/<id>/canvas-snapshot/`), all at once:

- `README.md`: principles, content rules, and anything a consumer must load or wrap.
- `tokens.json`: the actual colors, type styles, spacing, radii and shadows. Use them exactly; do not invent values.
- `manifest.json`: the bundle's global (`namespace`) and its component list, written when the system was compiled.
- For each component you will use, `components/<Name>/<Name>.d.ts` (the props) and `<Name>.prompt.md` (usage notes).

A component, prop or icon that these files do not name does not exist. Do not guess one; draw a marked placeholder and say what is missing.

## Load the components

In the `<head>` of each artboard that mounts components, after the `support.js` line:

```html
<link rel="stylesheet" href="ds/ember/canvas-snapshot/components/bundle.css">
<script src="ds/ember/canvas-snapshot/components/bundle.js"></script>
```

- `components/bundle.js` holds the compiled components; `components/bundle.css` holds shared component styles when the system has them. Follow the README's load order, and link only files that exist.
- The canvas already provides the token variables, so linking `tokens.css` is optional.
- Write `../ds/...` from an artboard in a subfolder.
- React 18 is already on every artboard. Never load another copy of React or ReactDOM.
- A component file that artboards pull in with `<dc-import>` can carry these lines in its own head.

## Mount a component

```html
<x-import component-from-global-scope="SparkDesign_ember.Button" variant="primary" on-click="{{save}}">Save</x-import>
```

- The value is `<global>.<Export>`, at any depth (`SparkDesign_ember.Dialog.Popup`). The global is `namespace` in `manifest.json`: `SparkDesign_` and the system id with hyphens turned into underscores (`brand-kit` becomes `SparkDesign_brand_kit`). A package that ships its own prebuilt bundle names its global in its README.
- Attributes become props, kebab-case turning into camelCase (`default-value` → `defaultValue`, `on-change` → `onChange`); `aria-*` and `data-*` pass through as written. Pass booleans, numbers, arrays, objects and handlers through whole-value holes from `renderVals()`: `disabled="{{yes}}"`, `on-click="{{save}}"`.
- Content inside the element is the component's `children`, and a nested `<x-import>` is a child component.
- A `style` on `<x-import>` styles the wrapper the component renders in: use it to place and size the component, and style the component itself through its props.
- When the README says the system needs a provider or root component, wrap the artboard's content in it. Plain markup inside can use the system's `var(--...)` tokens.
- Icons come from the system's icon component by name, as the README describes. Use inline stroke SVG only when the system has no icon for the job, and never emoji.
- To show an overlay already open (a dialog, a sheet), mount the real component with its open prop. It renders into the artboard's own document, over the board and its backdrop. Keep to one such overlay per artboard; its parts change in the source, not in the inspector.
- Use the system's component wherever it has one, and keep screens, layout and copy as ordinary markup. Never define components of your own in a script (`window.X`): people can neither select nor edit what such code draws. Reuse across artboards is a `.dc.html` component with `<dc-import>`.
- An artboard with working controls gets `"is_interactive": true`. Try it in Play.

## Example

An artboard using a system with the id `ember` whose package provides `Button`, `TextField` and `Icon`; the component names and props are placeholders for what a real system documents.

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Team settings</title>
<script src="./support.js"></script>
<link rel="stylesheet" href="ds/ember/canvas-snapshot/components/bundle.css">
<script src="ds/ember/canvas-snapshot/components/bundle.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>body { margin: 0; }</style>
</helmet>
<div style="width: 880px; height: 560px; box-sizing: border-box; padding: 40px 48px; display: flex; flex-direction: column; gap: 20px; background: var(--surface); color: var(--ink); font-family: var(--font-sans)">
  <h1 style="margin: 0; font-size: var(--heading-size); font-weight: var(--heading-weight)">Team settings</h1>
  <x-import component-from-global-scope="SparkDesign_ember.TextField" label="Team name" default-value="Research" style="width: 420px"></x-import>
  <div style="display: flex; gap: 8px; align-items: center">
    <x-import component-from-global-scope="SparkDesign_ember.Icon" name="Lock"></x-import>
    <span style="flex-grow: 1; font-size: 14px; color: var(--muted)">Single sign-on required</span>
    <x-import component-from-global-scope="SparkDesign_ember.Button" variant="ghost" icon="Settings" icon-only="{{yes}}" aria-label="Settings"></x-import>
    <x-import component-from-global-scope="SparkDesign_ember.Button" variant="primary" on-click="{{save}}">Save</x-import>
  </div>
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":880,"height":560}}'>
class Component extends DCLogic {
  renderVals() {
    return { yes: true, save: () => this.setState({ saved: true }) };
  }
}
</script>
</body>
</html>
```
