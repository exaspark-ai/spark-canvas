# canvas.json

Every key of the canvas index, how Spark Canvas reads and writes it, and the limits.

## Contents

- [Top-level keys](#top-level-keys)
- [How the file is written and read](#how-the-file-is-written-and-read)
- [Pages and launch](#pages-and-launch)
- [Frames](#frames)
- [Layout guides](#layout-guides)
- [Notes](#notes)
- [Limits](#limits)

## Top-level keys

| Key | Meaning |
| --- | --- |
| `v` | Always `3` |
| `createdOnFiles` | `{"v": 1, "at": "<UTC time>"}`, marking an index created as files. Write it in a new index; keep an existing value |
| `title` | The canvas name, as the user calls it |
| `launch` | What opens first; see [Pages and launch](#pages-and-launch) |
| `pages` | `[]` for a single page, or `[{"id", "name"}]` |
| `boards` | Artboard path → frame; see [Frames](#frames) |
| `order` | The same paths, back to front |
| `notes` | Note id → sticky, title or shape; see [Notes](#notes) |
| `designSystems` | Applied design systems, written by the design-system tool's Apply. Do not edit it |
| Anything else | Keep it as it is |

## How the file is written and read

Spark Canvas writes the index in one canonical form: keys sorted at every level with `v` first, two-space indentation and a trailing newline, whole-pixel geometry, default values left out, and a lone default page written as `pages: []`. Key order does not matter when you write the file; Spark rewrites it in that form when it next saves, keeping keys it does not know.

Reading is lenient where it can be:

- A board missing from `order` is drawn on top of the others; an `order` entry without a board is dropped.
- An artboard or note whose `page` names no page moves to the first page, and a `launch` that names a missing page or artboard is ignored.
- A note that Spark cannot show stays in the file untouched.

Reading fails, and the canvas does not open, when a `boards` key is not a valid relative `.dc.html` path (no `..`, backslash, `?`, `#` or leading `/`), or when an artboard's file, or a local stylesheet, script, imported component or SVG it references, is missing. Write files first and the index last.

## Pages and launch

- `pages` is `[{"id": "home", "name": "Home"}]`. Ids are unique and use letters, digits, `_` and `-`, up to 40 characters. Refer to pages by id. With pages, every artboard and note sets `page`; one without it is on the first page.
- `"adopted": true` on a page shows an Adopted badge on it in the page menu, for example on the chosen one of several proposal pages. The user sets it with **Mark as adopted**; remove the key to clear it.
- `launch` is `{"view": "canvas"}`, optionally with a `"page"` id, or `{"view": "focused", "file": "Main.dc.html"}`, which opens straight into that artboard.

## Frames

A `boards` value is the artboard's frame on the canvas:

| Key | Meaning |
| --- | --- |
| `x`, `y` | Top-left corner in canvas coordinates, CSS px |
| `w`, `h` | Size in CSS px: `w` from 1 to 8192, `h` from 1 to 32768 |
| `title` | The name shown with the frame; the file name when absent |
| `page` | The page id; absent means the first page |
| `expand` | `"fill"`: a fluid page that fills the window in full-window preview. `"scroll"`: keeps the frame's width there and scrolls. Absent: the frame scales to fit |
| `is_interactive` | `true` gives the artboard a Play button. Set it only when its controls work |
| `print`, `paper` | `"print": "flow"` with `"paper": "letter"` or `"a4"` paginates the content in PDF export; see [print.md](print.md) |
| `guides` | Layout guides; see below |
| `radius` | Corner radius in px, or four numbers in CSS order (top-left, top-right, bottom-right, bottom-left) |
| `background` | Frame background color |
| `rotation` | Rotation in degrees |
| `locked` | `true` stops the frame and its content from being moved or edited |
| `hidden` | `true` hides the frame; page PDF export leaves it out |
| `frameless` | Keep it as you find it; do not add it |

Place frames on a grid: 80 px between frames in a row, 120 px between rows, and rows aligned on the same `y`.

## Layout guides

```json
"guides": [
  { "kind": "columns", "count": 12, "gutter": 24, "margin": 80 },
  { "kind": "rows", "size": 8, "gutter": 8 },
  { "kind": "grid", "size": 8 }
]
```

- **`columns`**: tracks across the width. Defaults: `count` 12, `gutter` 24, `margin` 0, `align` `"stretch"`. With `"stretch"` the tracks share the width inside `margin`. With `"start"`, `"center"` or `"end"` there are `count` tracks of `size` px (default 64), set against that edge and moved `offset` px inward. `"count": "auto"` fits as many as there is room for.
- **`rows`**: the same keys down the height. Defaults: `count` `"auto"`, `size` 8, `gutter` 8, `align` `"start"`.
- **`grid`**: square cells of `size` px (default 8), shifted by `offset`.
- Any guide can add `color` (a CSS color whose alpha sets its strength; the default is red at 10%) and `"hidden": true`.

Guides are drawn on the canvas only, never in the artboard's markup or in exports. Add one only where a grid really helps. A stretch `columns` guide maps to `display: grid; grid-template-columns: repeat(<count>, minmax(0, 1fr)); column-gap: <gutter>px; padding-inline: <margin>px`, with children spanning tracks.

## Notes

`notes` maps an id (letters, digits, `_` and `-`, up to 40 characters) to `{"x", "y", "text", ...}`. Notes stack in the order of their ids, which Spark sorts when it saves.

**Stickies** have no `kind`. `w` sets the width (default 240). The sticky grows with its text up to `maxH`, by default four thirds of `w` and at least six lines, then scrolls inside. Keep that whole box clear of other things.

```json
"review-1": { "x": 0, "y": -200, "w": 280, "text": "Price row needs the annual option", "fill": "orange" }
```

**Titles** are `"kind": "title1"`: one bold line, 72 px by default, that names a group of artboards, never a single one (a frame already shows its own name). `maxW` (default 2000) limits the width; longer text shrinks first and wraps only below 24 px. Set `maxW` to the width of the row it names, and place it at least 220 px above that row.

```json
"row-checkout": { "kind": "title1", "x": 0, "y": -300, "w": 1800, "maxW": 1800, "text": "Checkout" }
```

Both take:

- `size`: a pixel number, or `s` (14), `m` (24), `l` (40), `xl` (72) or `xxl` (120). Stickies default to 14.
- `bold` and `italic` (titles are bold unless `"bold": false`), `page`, and `rotate` in degrees.
- `color` for the text and, on stickies, `fill` for the paper, each one of `gray`, `red`, `orange`, `green`, `teal`, `blue`, `purple` or `pink`.

**Shapes** are `rect`, `oval`, `line`, `arrow`, `pen` and `image` entries that the user draws. Keep them as they are. Their extra styling sits in `css`, which accepts a fixed set of properties: backgrounds, borders and radii, `opacity`, `box-shadow`, `filter`, `backdrop-filter`, `object-fit`, `object-position`, `stroke` and `stroke-width`.

Dragging a note's resize handle changes `w`, `maxW` and `maxH`, the limits its text lays out in, not a fixed size.

## Limits

| What | Limit |
| --- | --- |
| Pages | 200 |
| Notes and shapes | 1,000 |
| Frame size | 1–8192 px wide, 1–32768 px tall |
| Canvas coordinates | ±1,000,000 px |
| One file or resource | 64 MiB |
| All of a canvas's source | 128 MiB |
| PNG, JPEG and PDF export | 8192 px per side and 16,777,216 pixels in all |

The editor stops adding pages and notes at those limits, so stay within them when you write the index.
