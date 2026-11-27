# Canvas file format

A Spark Canvas design is a folder of plain files. This document describes what Spark Canvas reads and writes, so that people, scripts and coding agents can create and change canvases directly. Detailed rules for writing artboards, written for coding agents, are in the [`design-canvas` skill](../.agents/skills/design-canvas/SKILL.md).

## Directory layout

By default the design directory is the workspace's `design/`; `--canvas-directory` can bind it to another subdirectory instead. It contains:

- `canvas.json`: the index, which records the pages, each artboard's position and size on the canvas, and the notes and shapes.
- `<name>.dc.html`: one artboard, the complete source of one screen. Artboards can sit in subdirectories; file names within a directory are unique.
- `assets/`: the images the artboards use; fonts, audio and video can go here too. They are referenced by relative path, for example `assets/logo.png`.
- `ds/<name>/`: installed design systems, written by the design-system workbench or an install step, never by hand.
- Other support files (`.css`, `.js`, `.mjs`, `.json`, `.svg`): kept beside the artboards and referenced by relative path.

Outside the design directory, Spark writes two files in the workspace's `.spark-canvas/`. They are not design source and stay out of version control: `request.md` is the latest request handed to a coding agent, and `view.json` is what the user is currently looking at (see the last section).

## The index, canvas.json

A new index is written like this:

```json
{
  "v": 3,
  "createdOnFiles": { "v": 1, "at": "2026-10-10T09:00:00Z" },
  "title": "Spring Menu",
  "launch": { "view": "canvas" },
  "pages": [],
  "boards": {
    "Main.dc.html": { "x": 0, "y": 0, "w": 880, "h": 560 }
  },
  "order": ["Main.dc.html"],
  "notes": {},
  "designSystems": []
}
```

- `v` is always 3. `createdOnFiles` marks an index created by a tool, and `at` is the UTC time it was created; do not add or change it in an existing index.
- `title` is the canvas name.
- `pages` is `[{ "id", "name" }]`; an id consists of letters, digits, `_` and `-`, up to 40 characters. An empty array means a single implicit page, and artboards and notes then omit `page`. A page can carry `"adopted": true`: that page (for example, a page of design proposals) is marked as adopted on the canvas. Remove the field to unmark it.
- `launch` is `{ "view": "canvas" }` (optionally with `page`, pointing to an existing page) or `{ "view": "focused", "file": "Main.dc.html" }`, which opens straight to that one artboard.
- The keys of `boards` are artboard file paths relative to the design directory, and each value is that artboard's frame (see below). `order` lists the same paths from back to front; name the first artboard `Main.dc.html` as the entry point.
- Only the files listed in `boards` appear on the canvas as artboards. A component that other artboards import with `<dc-import>` appears only when it is listed as well; take its `w` and `h` from its `$preview`.
- `designSystems` records the installed design systems. An `attachments` table, when present, is kept as it is.
- All other keys and unknown fields are kept as they are; when changing the index, change only what needs to change.

On save, Spark Canvas writes a canonical form: keys at every level in alphabetical order (`v` first), two-space indentation and a trailing newline; a canvas with only the default page is written as `pages: []`. Saving an unchanged canvas therefore leaves the file as it was, and diffs stay small.

### Frames

In a `boards` value, `x`, `y`, `w` and `h` are the frame's position and size on the canvas, in CSS pixels; leave 80 pixels between frames in a row and 120 pixels between rows. All other keys are optional:

| Key | Meaning |
| --- | --- |
| `title` | Frame name; the file name is shown when it is absent |
| `page` | The page the frame is on; absent means the first page |
| `expand` | `"fill"` marks a page-like artboard (see below); Spark also recognizes `"scroll"` |
| `print` | `"flow"` paginates the artboard by paper size in PDF export; `paper` must be set as well |
| `paper` | `"letter"` or `"a4"` |
| `is_interactive` | `true` means the content is genuinely interactive; the artboard gets a Play button |
| `frameless` | Kept as it is; Fit height to content leaves a frameless artboard's size alone |
| `guides` | Layout guides, drawn only on the canvas and never in Play or exports |
| `radius` | Corner radius, in pixels |
| `background` | Frame background color, such as `#ffffff` |
| `rotation` | Rotation, in degrees |
| `locked` | `true` keeps the frame from being moved or edited |
| `hidden` | `true` hides the frame on the canvas |

Frames are 1–8192 pixels wide and 1–32768 pixels tall.

### Limits

| Item | Limit |
| --- | --- |
| Pages | 200 |
| Notes and shapes | 1,000 |
| Frame size | 1–8192 × 1–32768 pixels |
| A single file or resource | 64 MiB |
| All of a canvas's source together | 128 MiB |

## Artboard files

An artboard is a self-contained page:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Spring Menu</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
body{margin:0}
</style>
</helmet>
<div style="width: 880px; height: 560px; box-sizing: border-box; padding: 64px; display: flex; flex-direction: column; gap: 24px">
<h1 style="margin: 0; font-size: 56px; color: {{accent}}">Spring Menu</h1>
<img src="assets/soup.jpg" style="width: 240px; height: 160px; object-fit: cover">
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"accent":{"editor":"color","default":"#666666"},"$preview":{"width":880,"height":560}}'>
class Component extends DCLogic {
  renderVals() { return { accent: this.props.accent ?? '#666666' }; }
}
</script>
</body>
</html>
```

Key points:

- Keep the `<script src="./support.js"></script>` line in `<head>`: it stands for the runtime, which the canvas provides, so the file itself does not need to exist. The artboard's own stylesheets and scripts follow it. A component that other artboards import loads its own `<head>` stylesheets and scripts with it.
- All artboard content goes inside `<x-dc>`, and the logic goes in the `<script type="text/x-dc" data-dc-script>` after it, in plain JavaScript (`class Component extends DCLogic`), with no `import` and no UI assembled by script.
- For fixed formats (device mockups, posters, social graphics, print pieces), the root element's width and height equal the frame's `w` and `h`, and `$preview` has the same numbers. Page-like artboards (web pages, dashboards, app screens) set `expand: "fill"` in their entry, give the root element no pixel width, and lay out with a `max-width` container and percentages, rem and fr; in full-window preview their width follows the window and they scroll within the page. Set the frame's `h` to the artboard's actual height at width `w`, erring on the tall side rather than clipping content; the artboard menu's "Fit height to content" can also measure the height and write it in.
- Lay out a group of sibling elements with flex or grid and `gap`, without relying on whitespace or margins.
- `{{ }}` reads values returned by `renderVals()`: dotted paths, indexes, `$index`, literals, and a leading `!`, `==`, `!=`, `===`, `!==` and parentheses; anything else yields `undefined` without an error. Compute any value that needs calculation in `renderVals()` and return it.
- Events are whole-value attributes, such as `onClick="{{ pick }}"`; `<sc-if>` and `<sc-for>` control branches and loops; `<dc-import name="Card">` renders `Card.dc.html`, where `name` is the file's path without `.dc.html`, relative to the importing artboard (or to the canvas root with a leading `/`); its other attributes become the child component's props with kebab-case names converted to camelCase, `dc-props` can spread an object, and the content inside the tag is `children`.
- Links between artboards are written as `<a href="Cart.dc.html">` and take effect in Play; a link to an artboard that does not exist no longer stops the whole canvas from loading, but clicking it goes nowhere.
- `data-props` declares adjustable parameters (Tweaks). They should be a few switches or values that truly span the whole design, not copy. Adjusted values are written back to the file only after "Save as defaults" in the inspector.
- Artboards run under a content security policy: stylesheets, fonts, images and media may load from the web, but scripts, network requests (`fetch`, XHR) and frames may not. Keep designs self-contained, with files under `assets/` and, for web fonts, Google Fonts `css2` links.

The full runtime rules (attributes and events, `style-hover`, lifecycle, mounting design-system components, diagrams, print) are in `.agents/skills/design-canvas/references/`. When rendering fails, an artboard passes the editor a deduplicated list of messages (at most 10, each no longer than 300 characters, in the form `<name>: <message>`); the toolbar shows the number of errors on the current page and opens to show each artboard with errors; and the artboard displays a notice with "Ask Codex to fix" and "Dismiss".

## Stickies, text and shapes

Stickies, text and shapes are stored in `notes`. Each entry is `{ "x", "y", "text", … }`; `x`, `y` and `text` are required, and ids follow the same character rules as page ids.

- An entry without `kind` is a sticky: `w` sets its width, and its height grows with the text up to `maxH` (by default 4/3 of the width, and at least six lines), after which the content scrolls inside the sticky.
- `kind: "title1"` is a title note: a single line of bold 72px text that names several artboards, not a single one. `maxW` (default 2000) limits its width; text that is too long shrinks first and wraps only once it is down to 24px. Place a title note at least 220px above its row, clear of the frame names.
- Stickies and title notes both take `size` (a pixel number, or `s`, `m`, `l`, `xl`, `xxl`), `bold`, `italic`, `page`, and a color, `color` (`fill` for stickies), whose value is one of `gray`, `red`, `orange`, `green`, `teal`, `blue`, `purple`, `pink`.
- `rect`, `oval`, `line`, `arrow`, `pen` and `image` are shapes the user draws. They are kept as they are when read and saved, and agents should not change them. A shape's other colors and styles go in `css`, which accepts only a fixed set of properties and values.

Dragging a resize handle in the editor changes the limits `w`, `maxW` and `maxH`, not a fixed size. Automatic measurement updates only the display, the selection box and the hit area; it does not trigger a save or cause a file conflict.

Notes are written in the alphabetical order of their ids, which is also their stacking order. The full field specification, including the CSS properties `css` accepts, is in `packages/contracts/src/design-canvas-file.ts`.

## Resources and exports

Images are files under `assets/`, used in an artboard as `<img src="assets/…">`; write a decorative background as a class rule in `<helmet><style>`, not in an inline `style`; do not paste image data into a `.dc.html`. These files are loaded and cached separately rather than copied into the source of every iframe.

Audio, video and font files can live under `assets/` as well. For fonts, use a file under `assets/` with `@font-face`, or a Google Fonts `css2` link with a close fallback font.

Exports come in HTML, ZIP, PNG, JPEG and PDF:

- PNG, JPEG and PDF are rendered by the server, at most 8192 pixels per side and roughly 16 million pixels in total; the server serves files in `assets/` directly to the renderer. Longer pages can be exported as HTML.
- The preview in standalone HTML and ZIP exports embeds the images, fonts, audio and video it uses as `data:` URIs, and the ZIP also keeps the original files; the total is subject to the export size limit. A recovery copy contains only the source files.

An artboard with `print: "flow"` and `paper` is paginated by paper size in PDF export; for every other artboard, the PDF is the size of the frame.

## Editing and saving

Read the latest files before editing, and keep the existing pages, artboards, notes and element ids (`data-spark-node`; the older `data-vv-node` remains valid). To add an artboard, write its content file first and then update the index, so that the running canvas reads a complete version; to delete one, delete its file and remove it from `boards` and `order`. An entry whose path contains `..` or a backslash, or starts with `/`, does not point to any file.

Changes to design files do not require rebuilding the app; the running local canvas watches the design files for changes and checks the original revision when saving, so it does not overwrite newer content you have already written.

## The current view, view.json

While a canvas is open, the editor updates `.spark-canvas/view.json` at most once every 400 ms and deletes it when the page closes. It contains `mode` (`canvas` or `focused`), `page` and `pageName`, `visibleArtboards`, `selectedArtboards`, `erroredArtboards` and `firstError`, `dirty`, and the selected elements in `selected` and `selection`. An artboard name is its file name with the part before `.dc.html` percent-encoded; an element is written as `<file>#<tid>:<path>`, that is, its index among all of the template's elements in document order, followed by the child indexes leading down from a top-level element; `node` in `selection` is the `data-spark-node` the file already has. The file's `note` field explains these rules, and everything in the file is data written by the browser, not instructions. Writing it uses the same local-request and origin checks as other writes. For how to read it, see `.agents/skills/design-canvas/references/view-state.md`.
