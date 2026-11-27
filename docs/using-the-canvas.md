# Using the canvas

A canvas is a folder of plain files: `canvas.json` lists the pages, artboards and notes, and each artboard is one `.dc.html` file. Spark Canvas draws them on an infinite canvas, lets you edit them in place and writes your changes back to the same files. The format is described in [Canvas file format](canvas-format.md).

## The window

- **Top bar**: the open canvases as tabs, the branch of the shown canvas (it opens Git changes), refresh, **Export** and the inspector toggle.
- **Rail** on the left: projects, design systems, history and, at the foot, **Settings**.
- **Canvas**: the page menu at the top left, the page theme at the top right, the drawing tools at the bottom, save state with undo and redo at the bottom left, and zoom at the bottom right.
- **Inspector** beside the canvas, with **Layers**, **Properties**, **Code** and **Tweaks**. The Code tab loads the first time you open it.

Fit and fragment navigation take the controls at the top into account, including when they wrap on narrow screens.

## Pages, artboards and notes

A canvas holds one or more pages. Each page arranges artboards (one screen or document each) and notes such as stickies, titles, shapes, arrows, pen strokes and images. Pan, zoom, align and select across the whole page; the minimap, dot grid, artboard names, guides and alignment snapping can be switched in **Settings**.

Artboards marked as interactive show **Play**, which runs their handlers and links. Every artboard renders in an isolated frame, separate from the editor.

## Editing

- Click an artboard to select it, then click an element inside it to select that element.
- Double-click text to edit it in place.
- Drag elements, and change type, color, size, layout and effects in the **Properties** tab.
- Edit the artboard's HTML in the **Code** tab.
- Undo and redo cover canvas and element edits. Unsaved work is kept as a local recovery draft until it is saved.

The artboard menu also has **Fit height to content**. It changes heights only: a frame grows when its content runs more than 4 px past it, and only a page-like (`expand: "fill"`) frame shrinks, when at least 120 px of it are blank. Flow-print pages, locked and frameless artboards and fixed sheet-sized frames are left alone, and a message says why.

## Find

`Cmd+F` (macOS) or `Ctrl+F` opens a find bar over the canvas. It searches notes, artboard titles and artboard text on every page, up to 1,000 matches. Enter and Shift+Enter step through them, and Escape closes the bar. Artboard text is read from the template source, so text that is filled in at run time is not found. Matches are outlined, and the current one is selected and brought into view.

## Page theme

The **Page theme** menu at the top right previews every page in **Original**, **Day** or **Night**, including presentation mode and rendered exports. It is a viewing preference, independent of the editor's own appearance, and it never changes your source files or an artboard's own theme props. Pages supply their theme styles through `theme` props, `data-theme`, or `.light` and `.dark` selectors; fixed colors are not recolored.

## Changes from other editors

Spark Canvas watches the canvas folder, so edits made by a coding agent, a script or another editor appear in the running canvas. Updates that arrive during a read, a save or an active edit are applied once that work settles.

- Independent changes merge with your unsaved edits.
- When the same thing changed in both places, you choose **Keep mine** or **Use file version**, and the other merged updates are kept.

The refresh button in the top bar (`Cmd+R`, `Ctrl+R` or `F5`) reads the shown canvas from disk again. Unsaved edits are saved first, a save conflict keeps a recovery copy of your edits, and the camera stays where it was.

While a canvas opens, Spark Canvas can show the last complete copy it read in this browser, marked **Not synced yet**. That copy is view-only until the read succeeds; if the read fails, the copy stays visible with a retry action. The browser keeps the twelve most recently read canvases. Recovery drafts are kept separately, per workspace and canvas directory.

## Export

**Export** in the top bar downloads every design as a ZIP, or the shown page as a PDF. The artboard menu exports one artboard as HTML, PNG, JPEG or PDF.

| Format | Needs a browser installed |
| --- | --- |
| HTML, ZIP | No |
| PNG, JPEG, PDF | Google Chrome or Chromium; on Windows, Microsoft Edge also works |

When the browser is not found automatically, set `SPARK_CANVAS_CHROME_PATH`. A rendered export is limited to 16 megapixels (width × height × scale²); use a lower scale or export HTML for larger artboards. Exports keep the local files a design uses under `assets/`.

## Settings

**Settings**, at the foot of the rail, holds theme, language, dot grid, artboard guides and names, minimap, alignment snapping, wheel behavior and zoom speed, plus a shortcut reference. Changes apply immediately and are stored in the current browser. **Reset canvas defaults** keeps your theme and language.

Sync and the advanced Git options are app settings kept by the local server; see [Projects, Git and sync](projects-and-sync.md).
