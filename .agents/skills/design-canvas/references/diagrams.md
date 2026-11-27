# Diagrams

One method covers every box-and-line drawing: process flows, org charts, architecture maps, swimlanes, message sequences and timelines. Build the diagram from separate HTML elements, not one large `<svg>`. People drag HTML boxes on the canvas and retype their labels in place; the shapes inside an SVG sit at fixed coordinates, so nobody can drag them, and SVG text does not wrap. A single `<svg>` is still right for what nobody edits piece by piece: an icon, a logo, an illustration, the plot area of a chart. Labels people will retype go on top of it as their own elements. Steps in a row that only need chevrons between them can be a plain flex row.

## Contents

- [The host](#the-host)
- [The parts](#the-parts)
- [The numbers](#the-numbers)
- [Example](#example)

## The host

Diagrams break the usual flex-and-grid habit on purpose: arrow coordinates come from where the cards sit in pixels, and a flex child has no such position. Put the whole diagram in one host `div` with `position: relative` and a pixel `width` and `height`, and place every part inside it with inline `position: absolute` and `left` and `top` in px. People can drag absolutely placed parts anywhere; parts in normal flow can only be reordered.

If the diagram fills the artboard, make the host the root element and treat the title as one more placed element, so every card and arrow is one click from the root. Keep each part at least 64 px inside the root's edges; padding has no effect on placed elements.

Write every part out by hand. Cards generated with `<sc-for>`, or `left` and `top` bound to a hole, are one template element, so a drag moves all of them at once. Order in the file decides stacking and which element a click reaches where boxes overlap, the later one winning: write background bands first, then all arrows, then the cards, then the labels.

## The parts

- **Card.** A `div` with its own inline `width`, `height` and `box-sizing: border-box`, so the arrow arithmetic can use outer sizes. Its label is text with inline tags only (`<b>`, `<span>`, `<br>`), no child `div`, so a click selects the whole card and a drag carries the label. A card is a flex box, so a label that contains any tag goes in one `<span>`; otherwise its pieces line up side by side and the spaces between them vanish. An icon goes inside the card before that `<span>`, with `gap: 8px` on the card. Size one kind of card from its longest label once wrapped (at 16 px, roughly 9 px per character, 11 in capitals, and 24 px per line, plus padding) and use even numbers. When the diagram does not fit, enlarge the artboard rather than shrink the text.
- **Decision.** A card roughly twice its label's size in both directions, clipped with `clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%)`. Give it a fill, since a border would be clipped away. Its four points are the middles of the card's edges. Do not rotate a square instead.
- **Arrow.** One small `<svg>` per straight run, built exactly like the example. The svg spans from the tail to the tip, and its path stops two stroke widths short of the tip, under the head. Color, width and dashes live in the svg's `style` (`stroke`, `stroke-width`, `stroke-dasharray: 6 6`); the head follows the color and width and is never dashed. The marker's own path repeats the color in its `fill` attribute and first `fill` declaration, for browsers without `context-stroke`. Each arrow carries its own `<defs>` with a marker `id` unique in the file (`arrow-head-1`, `arrow-head-2`, ... continuing after those already there), so deleting one arrow never changes another's head. A line without a head is the same svg without `<defs>` and `marker-end`.
- **Bent arrow.** Several straight arrows in a chain, each starting exactly where the previous one ends, with a head on the last one only. A multi-point path or a curve would select as one box and stretch when resized.
- **One to many.** A line from the parent to the middle of the gap, a crossbar from the first child's center x to the last child's, and from the bar an arrow into every child (in an org chart, plain lines that end on the edge). Merging several sources into one target is the same drawing reversed.
- **Arrow label** ("yes", "retry"). A small `div` of its own, `font-size: 13px; line-height: 16px`, at least 8 px from every line and card. Above a horizontal line at y its `top` is y − 28; below it, y + 12. Beside a vertical line at x, `left` is x + 12 and `top` is the segment's midpoint − 8. Put "yes" or "no" at the end of the segment that leaves the decision. The label's box catches clicks, so make it barely wider than its text (about 8 px per character), center the text, and set `left` to the gap's middle minus half the width.
- **Lane or background band.** An empty `div`, written first. Its name is a separate label in a corner, clear of lines and cards. Lifelines and a timeline's rail are just lines.

When someone restyles an arrow in the inspector, the change can land on its `<path>` and override the svg's style. Check both before you restyle an arrow, and keep existing heads as they are.

## The numbers

Decide every card's `left`, `top`, `width` and `height` before writing markup, on a grid: the cards of a row share one center y, those of a column one center x; gaps are at least 48 px (96 when a line runs along the gap, and the label's width plus 16 when a label sits in it); all numbers are whole pixels.

Each arrow leaves from the middle of one card's edge, and its tip lands 1 px before the middle of the target's edge. The middle of a right edge is (`left + width`, `top + height/2`); of a bottom edge, (`left + width/2`, `top + height`). Give each arrow an edge of its own. When two arrows must share an edge (typically a pair running there and back between neighbors), put them at one third and two thirds of its length, with the same y (or x) on both cards; edge lengths divisible by 3 keep the positions whole. When a return path has no free gap, route it around the outside: leave by a free edge, run along an empty lane 48 px beyond the cards, and enter a free edge of the earlier card. Every segment is straight, horizontal or vertical, runs through gaps or empty cells, and never crosses a card.

Size each svg to its own segment: as long as the distance from tail to tip and 8 px thick, with the line through its middle. Let (x, y) be the segment's LEFT end (its TOP end when vertical), whichever way the arrow points; n its length; and h two stroke widths when the segment ends in a head (4 at `stroke-width: 2`), else 0.

- Horizontal: `left: x; top: y − 4`, `width="n" height="8"`. The path `M 0 4 L n−h 4` points right; `M n 4 L h 4` points left.
- Vertical: `left: x − 4; top: y`, `width="8" height="n"`. The path `M 4 0 L 4 n−h` points down; `M 4 n L 4 h` points up.

The 1 px comes off the tip, so an arrow pointing left or up has its box start 1 px away from the card it targets. The `width` and `height` attributes, the `viewBox`, and the style's `width` and `height` always repeat the same two numbers.

Arrows are not attached to cards. Moving or resizing a card means recomputing every arrow that touches it, which a person editing by hand must do too, so keep bends to a minimum.

## Example

Two cards joined by arrows in both directions. The first arrow runs from (264, 160) to a tip at (423, 160), one pixel before the second card, at the one-third point of the facing edges: n is 159 and the path ends at 155. The return arrow, at the two-thirds point, points left from (424, 184) to a tip at (265, 184), so its box starts at the tip, x = 265. Its label sits below it, centered on the gap at x = 344.

```html
<div style="position: relative; width: 688px; height: 276px">
<svg width="159" height="8" viewBox="0 0 159 8" preserveAspectRatio="none" style="position: absolute; left: 264px; top: 156px; width: 159px; height: 8px; overflow: visible; fill: none; stroke: #8a8378; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round"><defs><marker id="arrow-head-1" orient="auto" markerWidth="5" markerHeight="5" refX="2" refY="2" overflow="visible"><path d="M0 0 L4 2 L0 4 Z" fill="#8a8378" stroke="none" style="stroke: none; fill: #8a8378; fill: context-stroke"/></marker></defs><path d="M 0 4 L 155 4" marker-end="url(#arrow-head-1)"></path></svg>
<svg width="159" height="8" viewBox="0 0 159 8" preserveAspectRatio="none" style="position: absolute; left: 265px; top: 180px; width: 159px; height: 8px; overflow: visible; fill: none; stroke: #8a8378; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round"><defs><marker id="arrow-head-2" orient="auto" markerWidth="5" markerHeight="5" refX="2" refY="2" overflow="visible"><path d="M0 0 L4 2 L0 4 Z" fill="#8a8378" stroke="none" style="stroke: none; fill: #8a8378; fill: context-stroke"/></marker></defs><path d="M 159 4 L 4 4" marker-end="url(#arrow-head-2)"></path></svg>
<div style="position: absolute; left: 64px; top: 64px; font-size: 24px; font-weight: 600">Invoices</div>
<div style="position: absolute; left: 64px; top: 136px; width: 200px; height: 72px; box-sizing: border-box; padding: 8px; display: flex; align-items: center; justify-content: center; text-align: center; background: #ffffff; border: 1px solid #d6d2c4; border-radius: 10px">Draft the invoice</div>
<div style="position: absolute; left: 424px; top: 136px; width: 200px; height: 72px; box-sizing: border-box; padding: 8px; display: flex; align-items: center; justify-content: center; text-align: center; background: #ffffff; border: 1px solid #d6d2c4; border-radius: 10px"><span><b>Approve</b><br>Finance signs off</span></div>
<div style="position: absolute; left: 304px; top: 196px; width: 80px; text-align: center; font-size: 13px; line-height: 16px; color: #6b6a65">sent back</div>
</div>
```
