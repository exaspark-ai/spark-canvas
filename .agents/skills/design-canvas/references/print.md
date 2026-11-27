# Print and PDF

Read this when the user wants something printed or handed over as a PDF: a poster, flyer, brochure, certificate, report, memo or letter. It is for deliberate print work; do not reshape an app design into a print piece because this page exists.

## Contents

- [Choose a mode](#choose-a-mode)
- [Paper and units](#paper-and-units)
- [Fixed pages](#fixed-pages)
- [Flow documents](#flow-documents)
- [Type, tables and ink](#type-tables-and-ink)
- [Exporting and checking](#exporting-and-checking)

## Choose a mode

Choose before the first artboard. If the brief leaves it open and someone can answer, ask in plain terms: does each page get its own design, or is it text that runs onto as many sheets as it needs, and at what paper size? Without an answer, treat documents as flowing and everything else as fixed pages on Letter or A4.

- **Fixed pages**: no `print` key. Each artboard becomes exactly one PDF page at the frame's own size. Use it for anything laid out as a design (posters, flyers, certificates, résumés, brochure panels, one-pagers) and whenever the brief states a page count.
- **Flow**: `"print": "flow"` with `"paper": "letter"` or `"a4"`. One artboard holds running content, and the export pours it onto as many sheets of that paper as it needs. Use it for reports, memos, letters, papers and guides.

`print`, `paper`, `w` and `h` all belong to the artboard's entry in `boards`. The inspector shows the mode as **Print**: **Whole artboard** or **Paginated content**, with **Paper**.

## Paper and units

All sizes are CSS px at 96 per inch.

- Letter is 816 × 1056 and A4 is 794 × 1123; landscape swaps the numbers (fixed pages only). Use Letter for North American readers and A4 for readers who are plainly metric; when unsure, Letter.
- Other sheets for fixed pages: Legal 816 × 1344, Tabloid 1056 × 1632, A5 559 × 794, A3 1123 × 1587. For a poster size the user gives, multiply inches by 96 (18 × 24 in becomes 1728 × 2304). With no size given, design on Letter or A4; do not make one up.
- PDF, PNG and JPEG export handle at most 8192 px per side and 16,777,216 pixels in all.
- Conversions: 1 in = 96 px, 1 pt = 4/3 px (12 pt = 16 px, 9 pt = 12 px), 0.75 in = 72 px, 1 mm ≈ 3.78 px. Think in points and inches, write px. Do not use `vh`, `vw` or window percentages: they follow a viewport, not the paper.

## Fixed pages

- Pin the root to the frame's `w` × `h` (and `$preview` to the same numbers) and fill it. Whatever overflows is cut off in the PDF and never moves to another page, so plan the heights before writing.
- A page may bleed: backgrounds reach the edge, content does not. Keep content at least 40 px inside every edge, and 72 px (0.75 in) around running text.
- A multi-page piece is a series of artboards, one per page, on a canvas page that holds nothing else, in reading order: left to right, then down. Align each row's artboards on the same `y`; export orders artboards by `y`, then `x`.
- The page menu's **Export page as PDF** joins the current canvas page's artboards into one file, leaving hidden ones out. Selecting two or more artboards offers **Selected artboards · PDF** for just those.
- Draw page numbers, running heads and letterheads on each artboard. A double-sided flyer is two artboards. A trifold is two artboards of three panels each: the outside reads inside flap, back cover, then the FRONT cover on the far right; the inside is a single spread. Write the panels in the order a reader meets them when unfolding: the cover makes a promise, the inside delivers it in three beats, the back carries logistics and contact details.

## Flow documents

- The frame's `w` is 816 for Letter and 794 for A4, portrait only. The root gets `width` equal to `w`, no fixed height and no inner scrolling area: a print document is fixed in width and free in height, unlike a web page, which has no pixel width at all.
- Set the frame's `h` to the content's height so the canvas shows all of it. Export takes frames up to 8192 px tall and still paginates content that runs past the frame, but the canvas shows only the frame, so split a document much longer than seven sheets into several flow artboards.
- Spark Canvas renders the PDF in Chrome with no page margins. Give the root 72 px (0.75 in) of padding on every side; text that continues onto a new sheet still starts at the top edge of that sheet. Put the paper color on `<html>` and `<body>`, not on an inner box. When every sheet needs the same margins, build fixed pages instead.
- Chrome decides where sheets break, between lines of text. It honors `break-before: page`, `break-after: page` and `break-inside: avoid`: start a major section on a new sheet with the first, and keep a figure with its caption, or a short table, together with the last. Keep such blocks shorter than a sheet.
- Spark Canvas adds no running headers, footers or page numbers, and `position: fixed` or `sticky` content does not make reliable ones, so avoid it. When a document needs running heads or page numbers, build fixed pages.

## Type, tables and ink

- A document begins with its own `<h1>` rather than a separate masthead and continues with a clear h2 and h3 hierarchy. Set body text at 16 px (12 pt), line height 1.5 to 1.65 and 60 to 75 characters per line; captions and footnotes no smaller than 12 px (9 pt). Use `text-wrap: balance` on headings and `text-wrap: pretty` on body copy.
- Tables need a header row, rules at least 1 px thick (hairlines disappear on paper) and right-aligned numbers. Give every figure and code block a one-line caption.
- Ink: near-black text on light stock, no large dark floods, no gray lighter than #767676, strokes of at least 1 px, and a result that stays legible in grayscale.
- A flyer gets a glance from across a room. Give it ONE dominant line (six words at most, 80 px and up) with everything else plainly secondary. Keep the essentials together instead of spreading them through paragraphs: what, when, where, what it costs, and one way to act (a short URL or QR code, a phone number, perhaps a row of tear-off tabs). Prefer flat blocks of color and vector shapes to photographs and gradients, and trim the copy until the hierarchy is impossible to miss.

## Exporting and checking

PDF, PNG and JPEG are rendered by the local server in Google Chrome or Chromium (or Microsoft Edge on Windows); HTML and ZIP export need no browser. The export menu also offers PNG, JPEG and standalone HTML for one artboard, and a ZIP of the whole canvas with its index, sources and `assets/` files. When the user asks you to check a PDF, open the produced file; its size or metadata does not prove that the text fits.
