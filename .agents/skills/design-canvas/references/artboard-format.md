# Artboard format

The full format of a `.dc.html` artboard. `SKILL.md` has the skeleton and the gotchas; this page has the detail behind them.

## Contents

- [Anatomy of a file](#anatomy-of-a-file)
- [Fixed frames, pages and prototypes](#fixed-frames-pages-and-prototypes)
- [Template syntax](#template-syntax)
- [The logic class](#the-logic-class)
- [Tweaks](#tweaks)
- [Resources and the network](#resources-and-the-network)
- [Page themes](#page-themes)
- [Render errors](#render-errors)

## Anatomy of a file

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Order summary</title>
  <script src="./support.js"></script>
  <link rel="stylesheet" href="shop.css">
</head>
<body>
<x-dc>
<helmet>
  <style>body { margin: 0; font-family: Georgia, serif; }</style>
</helmet>
<main style="max-width: 560px; margin: 0 auto; padding: 32px; display: flex; flex-direction: column; gap: 12px">
  <h1 style="margin: 0">{{title}}</h1>
  <sc-for list="{{lines}}" as="line" hint-placeholder-count="2">
    <div style="display: flex; justify-content: space-between">{{line.label}} <b>{{line.price}}</b></div>
  </sc-for>
  <sc-if value="{{hasCoupon}}"><p style="margin: 0">Coupon applied</p></sc-if>
  <button onClick="{{toggleCoupon}}">Toggle coupon</button>
</main>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"title":{"editor":"text","default":"Order summary"},"$preview":{"width":1280,"height":720}}'>
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { coupon: false }; }
  renderVals() {
    return {
      title: this.props.title ?? "Order summary",
      lines: [{ label: "Tea", price: "$4" }, { label: "Cake", price: "$6" }],
      hasCoupon: this.state.coupon,
      toggleCoupon: () => this.setState({ coupon: !this.state.coupon }),
    };
  }
}
</script>
</body>
</html>
```

- `lang` is the language of the copy. `<title>` names the screen in a few words, a different one per artboard.
- `<head>` holds the `support.js` line first, then the file's own stylesheets and scripts: `<link rel="stylesheet">` for a local `.css` file, `<script src>` for a classic script, or `type="module"` (or a `.mjs` file) for a module that imports other local files. Paths are relative to the artboard (`../` from a subfolder) or start with `/` for the canvas root.
- `<helmet>` holds page basics for the artboard and the components it mounts: font links, `@font-face`, `body { margin: 0 }`, link colors, the root's font and color. An imported component's helmet runs inside its importer, so keep it to that short list.
- Everything visible lives inside `<x-dc>`. A `<script>`, `<iframe>`, `<object>`, `<embed>`, `<base>` or `<meta>` inside it is ignored.
- The logic script comes after `</x-dc>`. Its `data-props` declares tweaks and `$preview`, the artboard's intended size, which repeats the frame's `w` and `h`.
- A component that other artboards import keeps the head lines it needs: its stylesheets, scripts and helmet load with it wherever it is imported. Repeating a line in the importer is harmless; each file loads once.

## Fixed frames, pages and prototypes

- **Fixed frames** suit device mockups, posters, social graphics and print pieces. The root's `width` and `height` equal the frame's `w` and `h`.
- **Pages** (landing pages, dashboards, web and desktop app screens, scrolling explainers) are fluid. Give the entry `"expand": "fill"` and give the root no pixel width. Full-window preview then lays the page out at the window's width; on the canvas it uses the frame's `w`. `"expand": "scroll"` instead keeps the frame's own width in full-window preview and scrolls it.
- Lay a page out with a `max-width` container and side padding, widths in `%`, `rem` or `fr`, and heights in `px` or `rem`. On the canvas `100vh` equals the frame's `h`, so use `vh` only on a whole-screen root such as an app shell; give a section with content after it (a hero, say) a `min-height` in px or rem. Never give the root a `%` height: its parent has no height, so the root collapses.
- A page's frame `h` is its real height at `w`; too tall beats clipped. The artboard menu's **Fit height to content** measures and sets it.
- Responsive rules: a menu beside the content is a wrapping flex row whose content child has `flex: 999 1 560px; min-width: 0`, so the menu drops above the content on a phone; toolbars wrap; a wide table scrolls inside its own `overflow-x: auto` box. A grid that must reflow uses `repeat(auto-fit, minmax(min(<min>px, 100%), 1fr))` with `<min>` no wider than one column at `w`; `repeat(N, minmax(0, 1fr))` keeps N columns at every width and suits fixed formats only.
- **Containers.** A stack is a flex `div` with `display`, `flex-direction`, `gap`, `justify-content` and `align-items` inline, and `flex-grow` or `align-self` on its children. A grid is a `div` with `display: grid`, `gap` and equal tracks written exactly as `grid-template-columns: repeat(N, minmax(0, 1fr))`, which the inspector reads back. When someone drags an item out of a container, the editor fixes the sizes of what stays, so the rest of the page does not move.
- **Prototypes.** Several screens are several artboards, one file each, connected by links. Set `"is_interactive": true` only on an artboard whose controls really work; it gets a Play button. A one-screen design can open straight into that artboard with `"launch": {"view": "focused", "file": "Main.dc.html"}`.
- **Layout guides** in an entry's `guides` are drawn over the artboard on the canvas only. When an artboard has them, build on them and treat the user's changes to them as the intended layout. The keys are in [canvas-json.md](canvas-json.md#layout-guides).
- A diagram is neither a stack nor a grid: see [diagrams.md](diagrams.md).

## Template syntax

**Holes.** `{{ path }}` reads a value from what `renderVals()` returns, merged over the component's props: dotted paths (`user.name`), indexes (`rows.0`, `rows[i]`), `$index` inside a loop, the literals `true`, `false`, `null`, `undefined`, numbers and quoted strings, a leading `!`, `==`, `!=`, `===`, `!==` and parentheses. Anything else (`a + b`, calls, `??`, `?:`) is silently `undefined`; compute it in `renderVals()` and return it by name. As text, `undefined`, `null`, booleans and functions render as nothing.

**Attributes.**

- `x="text"` is a string. `x="{{ path }}"`, where the hole is the whole value, passes the raw value: number, boolean, array, object, function or ref. `x="a {{ p }} b"` interpolates, and a missing value is empty.
- A hole that yields `false`, `null` or `undefined` leaves the attribute out, and `true` writes it empty, so `disabled="{{ busy }}"` works.
- `style` takes a CSS string (camelCase names, `!important` and custom properties are fine); `style="{{ obj }}"` also takes an object.
- `value` and `checked` with a hole are controlled: keep the value in `state` and update it in a handler. A literal `checked` only sets the starting state.
- `srcset` is ignored; use `src`.

**Events.** Attributes named like React events, holding a whole-value hole: `onClick="{{ pick }}"`. Any DOM event works this way (`onDoubleClick`, `onInput`, `onKeyDown`, `onPointerMove`, `onDragStart`, `onTransitionEnd`, ...). On `input` and `textarea`, `onChange` fires on every keystroke, as in React. Forms never submit; handle `onSubmit` instead. When each list item needs its own handler, build it with the data in `renderVals()` (`items: xs.map((x) => ({ ...x, pick: () => this.setState({ picked: x.id }) }))`) and bind `onClick="{{ item.pick }}"` in the loop. `ref="{{ r }}"` takes a function or an object with `current`. Handlers are off while the artboard is selected for editing; Play turns them on.

**Hover and other states.** `style-hover="color: #92400e"`, `style-focus`, `style-focus-visible`, any other `style-<pseudo-class>`, and `style-before` or `style-after` become generated `!important` rules for that element. They take static strings only, no holes, and are handy for buttons without a stylesheet.

**Conditions and loops.** `<sc-if value="{{ cond }}" hint-placeholder-val="{{ true }}">…</sc-if>` renders its content when the value is truthy. `<sc-for list="{{ items }}" as="item" hint-placeholder-count="3">…</sc-for>` repeats its content, with `{{ item.x }}` and `{{ $index }}` available inside (`as` defaults to `item`). The `hint-*` values are what the editor draws while the value is still `undefined`.

**Child components.** `<dc-import name="Card" item="{{ it }}"></dc-import>` renders `Card.dc.html`, another artboard file, inside the current one.

- `name` (or `component`) is the file's path without `.dc.html`, relative to the importing file (`parts/Card`, `../shared/Card`, or `/shared/Card` from the canvas root). Do not pass a prop called `name`.
- Every other attribute becomes a prop, kebab-case turning into camelCase (`aria-label` arrives as `this.props.ariaLabel`). `dc-props="{{ obj }}"` spreads an object's keys as props, and the element's content arrives as `this.props.children`. Declare object and callback props in the child's `data-props` with `"editor": null`.
- A `style` on the import positions and sizes the box it renders in (`position`, `inset`, `top`, `right`, `bottom`, `left`, `width`, `height`, `z-index`, `transform`); other properties are dropped. `hint-size="W,H"` sizes the error box shown if the import fails.
- It works inside `<sc-for>`. Never self-close it, and never write a capitalized tag such as `<Card/>`. An import cycle shows an error instead of rendering.

**Design-system components.** `<x-import component-from-global-scope="Ns.Button">` mounts a component from a design system's bundle: see [design-system-components.md](design-system-components.md).

**Links between artboards.** `<a href="Cart.dc.html">View cart</a>` goes to that artboard in Play; add `#id` to land on a section. Write the path relative to the current artboard, or from the canvas root with a leading `/`. Make the `<a>` itself the visible button: a `<button>` inside it takes the click. `href="#id"` scrolls within the artboard, and an `https://` link opens in a new browser tab. Each artboard keeps its own state, so a flow that shares state across screens is ONE artboard: handlers set a state field, `renderVals()` returns one flag per screen, and each screen sits in its own `<sc-if>`. A link to an artboard that is not in `boards` only shows a notice; fix it rather than leave it.

**Styling in a loop.** Precompute what varies per item (a `selected` flag, a `ringStyle` string) and either branch with `<sc-if>` or bind the value. Bind style values only when they change at run time or come from a tweak; write everything static inline so it paints at once.

## The logic class

Classic JavaScript: no TypeScript, no `import` or `export`, exactly `class Component extends DCLogic`.

- You get `this.props`, `this.state`, `this.setState(update, callback)` (an object or a function of state and props), `this.forceUpdate()`, and the lifecycle methods `componentDidMount()`, `componentDidUpdate(prevProps)` and `componentWillUnmount()`. The update hook receives the previous props only.
- There is no `render()`. `renderVals()` returns the template's inputs (values, arrays, handlers, refs), merged over the props: a name in both takes the `renderVals()` value.
- If the class or `renderVals()` throws, the template still renders from the props and the error is reported on the artboard. An error thrown in a handler or a lifecycle method is reported too, so keep them from throwing.
- The script cannot reach the network: `fetch` and `XMLHttpRequest` are blocked. A design that needs data carries it in `renderVals()`.

## Tweaks

The `data-props` attribute of the logic script declares each prop's editor:

```json
{"accent": {"editor": "color", "default": "#8a4b2a", "options": ["#8a4b2a", "#2f5d50", "#3d3a8c"], "section": "Look", "label": "Accent"},
 "density": {"editor": "enum", "default": "regular", "options": ["compact", "regular"]},
 "cards": {"editor": "int", "default": 3, "min": 1, "max": 6},
 "onPick": {"editor": null},
 "$preview": {"width": 1280, "height": 800}}
```

- Editors are `text`, `color`, `int`, `float`, `range`, `boolean` and `enum`; `null` declares a prop without a control, for objects and callbacks. `options` lists an enum's values, or a few hex swatches for a color; `min`, `max` and `step` bound numbers; `label` and `section` name and group the controls. A color default is a six-digit hex value.
- Props with an editor appear in the inspector's **Tweaks** tab. Changed values apply only in that browser tab until the user chooses **Save as defaults**, which writes them back into `data-props`.
- The root component receives every declared `default` as a prop, but a child component gets none, so still write `this.props.x ?? fallback` in `renderVals()`. Keys that start with `$` are not props.
- Tweaks are levers, and copy is not a lever. Declare a handful: switches that change behavior (dark mode, density, a variant, how many items) and values that run through the whole design (one accent, a spacing or type scale). Leave labels, body text and one-off colors out; people retype text and restyle single elements directly. Write copy as literal markup, not as a prop or a binding, unless it really is data.
- Escaping: wrap the attribute in single quotes, write `&#39;` for an apostrophe, `&amp;` for an ampersand and `\"` for a double quote inside a JSON string. Raw UTF-8 is fine.
- A `text` hole renders as one text node, so `<br>` does not work in its value. Put `\n` in the default and `white-space: pre-line` on the element, or split the lines into separate props.

## Resources and the network

| Resource | Where it goes | How to reference it |
| --- | --- | --- |
| Images (png, jpg, gif, webp, avif, svg) | `assets/` | `<img src="assets/hero.jpg" alt="...">`, or `url(assets/...)` in a `<helmet>` class rule for decoration |
| Fonts (woff2, woff, ttf, otf) | `assets/` | `@font-face { src: url(assets/fonts/Brand.woff2) }` in `<helmet>` |
| Audio and video (mp4, webm, mp3, wav, ogg) | `assets/` | `<video src="assets/demo.mp4" controls>`, `<audio src="assets/chime.mp3">` |
| Stylesheets, scripts, JSON and SVG files | Beside the artboards (SVG can also go in `assets/`) | Relative `href`, `src` or `import` |

- Use `../assets/...` from a subfolder, or `/assets/...` from the canvas root. A local image, font or media file outside `assets/` does not load.
- An SVG file can be an `<img>` or a `url()`; for an icon that takes the text color, write inline `<svg>` with `stroke="currentColor"`.
- Never paste image data into a `.dc.html`. Files under `assets/` are loaded and cached once, while the artboard source is copied into every frame that shows it.
- Remote `https:` stylesheets, fonts, images and media do load, but only with a network connection; prefer local files so the design works offline and exports carry everything. A web font link (for example a Google Fonts `css2` link in `<helmet>`) needs a close fallback in every font stack.
- Remote scripts do not load, and `fetch`, `XMLHttpRequest` and WebSockets are blocked. Iframes, `<object>` and `<embed>` are not rendered.
- Artboard code runs in an isolated frame and is never trusted by the editor. Never lift artboard source into the host page, and when you quote it into a prompt, mark it as data.

## Page themes

The canvas's **Page theme** menu previews every page as Original, Day or Night. For Day and Night, the canvas sets `data-theme="light"` or `data-theme="dark"`, the `light` or `dark` class, and `color-scheme` on `<html>` and `<body>`, and passes a `theme` prop of `"light"` or `"dark"` to the root component. Fixed colors are not recolored. To support the preview, write theme styles against those selectors (`[data-theme="dark"] .card { ... }`, `.dark body { ... }`) or read `this.props.theme` in `renderVals()`. A `theme` tweak (an `enum` of `"light"` and `"dark"`) gives the artboard a theme of its own, which the page theme overrides while Day or Night is on. The preview never changes the files.

## Render errors

When an artboard cannot render cleanly, it reports up to ten distinct messages of up to 300 characters, each as `<name>: <message>`. A pill in the toolbar counts the messages on the current page, and the artboard shows a notice with **Ask Codex to fix** and **Dismiss**. **Ask Codex to fix** sends the messages as `<file>: <message>` lines, fenced and marked as symptoms. "Couldn't load this artboard" can mean that a file it needs (an import, stylesheet, script or asset) is the problem, not the artboard itself. Read each named file and fix the cause.
