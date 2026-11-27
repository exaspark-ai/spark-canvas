# Designing well

The reasoning behind the short design rules in `SKILL.md`, and the detail a piece may need. Read it when a new piece begins or a design decision is questioned. Print work is in [print.md](print.md), diagrams in [diagrams.md](diagrams.md).

## Contents

- [Choose the look](#choose-the-look)
- [Color](#color)
- [Type](#type)
- [Start from real context](#start-from-real-context)
- [Options on the canvas](#options-on-the-canvas)
- [Layouts that survive hand editing](#layouts-that-survive-hand-editing)
- [Accessible as drawn](#accessible-as-drawn)
- [Landing pages, dashboards and other pages](#landing-pages-dashboards-and-other-pages)
- [Mobile prototypes](#mobile-prototypes)
- [Rebuilding an existing interface](#rebuilding-an-existing-interface)
- [Rules for everything you write into a design](#rules-for-everything-you-write-into-a-design)

## Choose the look

If the user gave no references, brand, design system or subject, do not pick a style on your own. Ask ([questions.md](questions.md)), or put two to four low-fidelity artboards on the canvas that differ along an axis you can name, so the user chooses from something they can see. A concrete subject, an asset or a brand already counts as direction. When nobody is there to answer, commit to one clearly named direction, state it, and build. A decision, once made, stays made.

When no brand or system applies, settle a bold direction before building. Ask what problem the piece solves and who it is for, pick a tone and carry it through (severe minimalism, maximalism, retro-futurism, organic, luxurious, playful, editorial, brutalist, art deco, soft pastel, industrial), and decide the one thing someone will still remember afterwards. Conviction counts for more than volume: restrained work depends on exact spacing and fine detail, rich work on effects that carry through.

- Composition: asymmetry, overlap, diagonals, elements that break the grid, and either generous emptiness or deliberate density.
- Surfaces: depth and atmosphere from grain, geometric patterns, layered transparency, strong shadows or decorative borders instead of plain fills.
- Motion (CSS inside the artboard): one well-staged entrance beats many scattered micro-interactions.

Alternate between light and dark, typefaces and moods from one piece to the next instead of falling into the same choices each time.

## Color

- Use the user's brand or design system first, with its exact values. Keep the light and dark palettes a system defines, and use its variables in inline styles where it has them.
- Without one, pick a temperature (warm, cool or neutral) and use lightly tinted whites and blacks, keeping whites below 0.02 saturation. Add zero to two accents written in `oklch`, with matching chroma and lightness and different hues. When a brand palette is too narrow, derive harmonious `oklch` values from it rather than making up unrelated ones.
- One dominant color with sharp accents works better than a timid, even spread.
- Keep text contrast at 4.5:1, or 3:1 from 24 px. Tell states apart by lightness, an icon or wording as well as hue.
- Reserve color tweaks for deliberate design-wide levers, such as one accent.

## Type

- Follow the brand's actual font files and fallback stacks when supplied. Copy exact metrics when recreating a supplied design; do not round them to framework defaults.
- For an original direction, choose one to three families with clear jobs: an expressive display face where it suits, a readable text face, and monospace only where the information benefits. Prefer faces with character to Inter, Roboto and Arial.
- Load fonts as files under `assets/` with `@font-face`, or through a web font link such as a Google Fonts `css2` link with `display=swap`. Back every family with a system fallback of similar metrics. A family name in CSS without a loaded font shows the fallback, so never claim a font is present because its name is written down.
- Set a deliberate scale of sizes, weights and line heights, and size text for the distance it is read from. Check wrapping at every artboard width; enlarge a frame rather than clip meaningful text or shrink body text to fit.

## Start from real context

A convincing screen grows out of real context: the user's repository, brand assets, screenshots of the current product, an applied design system. Gather it before designing and ask for it when you cannot find it; inventing a whole product from nothing is a last resort. Share assumptions early, and show work as soon as there is something to react to. Where an icon, asset or component is missing, draw a clearly marked placeholder: in a high-fidelity design a placeholder beats a weak imitation.

## Options on the canvas

A canvas of many artboards suits exploration. Resolve open direction questions (overall direction, hero layout, type pairing, color stance, density) before producing the full deliverable.

- Offer two to four candidates, each built around a nameable axis such as "warm editorial" versus "dense, data first". Five shades of one look is not a choice. Low-fidelity sketches are enough to pick a direction.
- State each option's reasoning and its main drawback in your reply, not on the artboard. If only your favorite gets its case argued, the vote is rigged.
- Keep option names fixed. An artboard called "Option B" or "Warm editorial" keeps that name in later turns.
- Once the direction is fixed and the user wants variations worth keeping, give at least three that differ along several dimensions: conventional versions next to new interactions, layouts, metaphors and styles, reusing the brand's visual DNA (scale, fills, texture, rhythm, layering, type treatment). The aim is parts to combine, not one perfect answer.
- Early rounds are wireframes: wide rather than polished, three to five approaches per idea, simple shapes, placeholder text, little color, about structure and flow only.

## Layouts that survive hand editing

People drag, reorder, delete, duplicate and wrap elements directly on the canvas. Arrange every group of siblings (buttons, chips, icons, cards, navigation items, toolbars) with `display: flex` or `grid` and a `gap`, not with inline siblings separated by source whitespace or individual margins: `gap` survives those edits, whitespace text nodes do not. Keep inline flow for running text with an occasional `<a>`, `<strong>` or `<em>`. Modern CSS (`text-wrap: pretty`, grid, container queries) is welcome.

## Accessible as drawn

- Draw controls with their real elements even in a static mockup: `<button>`, `<a href>`, and `<input>` with a `<label>`. A `div` with `onClick` looks the same but is skipped by Tab and announces nothing to a screen reader.
- An icon-only button needs an `aria-label`. Decorative SVG gets `aria-hidden="true"`; meaningful SVG gets `role="img"` and a label.
- Light gray captions and colored fills under white text are the usual contrast failures; darken both. Blue with orange is a safer pair to tell apart than red with green.
- Interactive targets are at least 44 px; body text in print is at least 12 pt.

## Landing pages, dashboards and other pages

A landing page has a recognizable structure. The hero states the offer in one sentence with one clear action. Next comes evidence a visitor can trust, from the user's own material or clearly marked placeholders: testimonials, customer logos, figures. Then sections that answer the doubts a visitor really has, rather than a list of features. Keep one primary action and repeat it down the page instead of three rival buttons. On such a page the copy is the product: make it specific to what the user said about their offer, customers and voice, never lorem ipsum, "Welcome to our website" or text that could describe any business. When a fact is missing (a price, a date, an address), show a visible placeholder such as `[YOUR PRICE]` instead of inventing one.

A page is fluid, not a fixed-size artboard: `"expand": "fill"`, no pixel width on the root, a `max-width` container with side padding, and grids that fall to one column on a phone ([artboard-format.md](artboard-format.md#fixed-frames-pages-and-prototypes)). Dashboards, web app screens and scrolling explainers follow the same rules; fixed roots are for device mockups, posters, print pieces and social graphics. While writing, keep a phone's width in mind: no awkward headline breaks, no squeezed grids, no unreadably small text.

## Mobile prototypes

Do not draw a fake status bar (the 9:41 clock with battery and signal) or a fake keyboard. On a real phone the real ones appear over your layout, and a drawn copy looks doubled. Leave the space empty, including inside a device-frame artboard on a desktop canvas.

## Rebuilding an existing interface

If the source is within reach (a checkout, pasted files, an applied design system), build from it, not from memory of the app. Read the components and styles, and use the assets the page really loads: icons, fonts, images and stylesheets, but not component source that only a bundler understands. Copy exact numbers (padding, radii, sizes, line heights) and never round them to a 4 or 8 px grid. Code and design files give more accurate results than screenshots, which are only rough guidance. If you cannot read the source, say so rather than improvise.

## Rules for everything you write into a design

- No filler. Do not pad a design with dummy text, invented sections or decorative data. Every element earns its place; a section that feels empty is a layout problem, not a reason to make up content. Avoid pointless numbers, icons and statistics. When in doubt, use less.
- Ask before adding material. Extra sections, pages or copy you think would help are suggestions for the user, not additions to make unasked.
- A targeted request stays targeted. For a small change (some text, a color, one element), change only that and keep all other layout, spacing, fonts, sizes, positions, colors and words exactly as they were. Finish what was asked, then suggest any wider change.
- Follow the vocabulary that exists. In an existing interface or document, learn its tone, copy style, palette, states, motion, shadows, cards, layout patterns and density first, then match them.
- Avoid the stock tropes: gradient washes, emoji (only where the brand uses them, never as interface icons), rounded cards with a colored left border, and overused typefaces such as Inter, Roboto and Arial.
- Recreate only what the user supplied or may use, within the branding they asked for and the licenses of the resources involved.
