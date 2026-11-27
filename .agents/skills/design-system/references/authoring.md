# Authoring and importing

How to build a system from what the project already has, the `tokens.json` format and the CSS it generates, fonts and assets, and the limits on importing.

## Contents

- [Start from what exists](#start-from-what-exists)
- [tokens.json](#tokensjson)
- [Generated CSS](#generated-css)
- [Fonts and assets](#fonts-and-assets)
- [Importing](#importing)

## Start from what exists

Inventory the project's real styles, components, screenshots and supplied files first. Extract the roles and behavior it already has before introducing conventions of your own. Read the existing README and tokens, and keep unknown fields, theme ids and component names. The starter that `create` writes (a Light and Dark theme, a few tokens, one `Button`) is only for a system with no foundation yet; replace its content with the real thing.

If only screenshots are available, say which tokens and components you reconstructed and which come from supplied files. Keep unrelated project data and machine configuration out of the package.

## tokens.json

```json
{
  "name": "Ember",
  "version": 1,
  "color": {
    "themes": [{ "id": "light", "name": "Light" }, { "id": "dark", "name": "Dark" }],
    "tokens": [
      { "name": "surface", "group": "Surface", "value": { "light": "#ffffff", "dark": "#171717" }, "notes": "Page and card background." },
      { "name": "ink", "group": "Text", "value": { "light": "#171717", "dark": "#eeeeeb" } },
      { "name": "accent", "group": "Action", "value": "#2f6fe4" },
      { "name": "focus-ring", "group": "Action", "value": "{accent}" }
    ]
  },
  "type": {
    "families": { "sans": "\"Atkinson Hyperlegible\", system-ui, sans-serif" },
    "groups": [
      { "name": "Interface", "family": "sans", "styles": [
        { "name": "heading", "fontSize": 28, "fontWeight": 650, "lineHeight": 1.2, "letterSpacing": -0.2 },
        { "name": "body", "fontSize": 16, "fontWeight": 400, "lineHeight": 1.5 }
      ] }
    ]
  },
  "space": { "tokens": [{ "name": "space-medium", "value": 16 }] },
  "radius": { "tokens": [{ "name": "radius-control", "value": 8 }] },
  "shadow": { "tokens": [{ "name": "shadow-overlay", "value": "0 12px 32px rgba(0, 0, 0, 0.18)" }] },
  "size": { "tokens": [{ "name": "size-button", "value": "44px" }] },
  "layout": { "tokens": [{ "name": "width-content", "value": "640px" }] },
  "leading": { "tokens": [{ "name": "leading-normal", "value": 1.5 }] }
}
```

- `name` is the system's display name and `version` a number (1 when absent).
- Every section except `type` holds `{"tokens": [...]}`, and each token is `{"name", "value", "group", "notes"}`. Token names are CSS identifiers (letters, digits, `_` and `-`, not starting with a digit) and unique across the whole file, type styles included.
- **Color**: `themes` lists `{"id", "name"}` (a single Light theme when absent); ids are CSS identifiers, and the first theme is the default. A value is a string, or a map from theme id to value. `"{accent}"` aliases another token; aliases must resolve, without cycles.
- **Space, radius, size, layout**: numbers become px; strings are used as written.
- **Leading**: numbers stay unitless. **Shadow**: any CSS `box-shadow` value, several comma-separated layers included.
- **Type**: `families` maps a short key to a CSS font stack, never a URL. Each group has a `name`, an optional `family` key, and `styles` with `fontSize`, `fontWeight`, `lineHeight`, `letterSpacing`, `fontStyle` and an optional `family` of their own. Numeric `fontSize` and `letterSpacing` become px; a numeric `lineHeight` stays unitless.
- Write `notes` where usage is not obvious; the workbench shows them, and agents read them.

## Generated CSS

Every save regenerates `tokens.css` from `tokens.json`:

```css
:root, [data-theme="light"] { --surface:#ffffff; --ink:#171717; --accent:#2f6fe4; --focus-ring:#2f6fe4; --space-medium:16px; --font-sans:"Atkinson Hyperlegible", system-ui, sans-serif; --body-size:16px; --body-weight:400; --body-leading:1.5; --body-family:"Atkinson Hyperlegible", system-ui, sans-serif; ... }
[data-theme="dark"] { --surface:#171717; --ink:#eeeeeb; ... }
```

- Each token becomes `--<name>`, with aliases resolved.
- Each font family becomes `--font-<key>`.
- Each type style becomes `--<style>-size`, `--<style>-weight`, `--<style>-leading`, `--<style>-tracking` and `--<style>-style` for the fields it sets, and `--<style>-family`.
- The first theme also applies at `:root`; the other themes apply under `[data-theme="<id>"]`. Name themes `light` and `dark` so canvases can preview them as Day and Night.

## Fonts and assets

- Keep real font files in the package (under `fonts/` or `assets/`) with their licenses, and declare them with `@font-face` rules and relative URLs in the component CSS (`components/bundle.css`). A family name without its font file loads nothing. The workbench's **Upload font** adds font files.
- Keep images and icons under `assets/`. Icons that a component draws by name belong with that component's source.
- When the system is applied to a canvas, the fonts and images that its CSS and HTML reference are embedded in the canvas's copy.

## Importing

Import a folder that contains `tokens.json`, with the workbench's **Import folder** or `import --from`. Files keep their relative paths. An import always creates a new system under a new id; to update an existing system, edit its files in place.

- Allowed file types: `.html`, `.css`, `.js`, `.mjs`, `.jsx`, `.tsx`, `.ts`, `.json`, `.md`, `.txt`, `.svg`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.avif`, `.woff`, `.woff2`, `.ttf` and `.otf`. Any other file stops the import.
- The command-line import skips dotfiles and dot-folders, `node_modules`, `dist` and `build`, refuses symbolic links, and allows folders nested up to 12 levels.
- One import takes at most 12 MiB and 1,500 files, and a package holds at most 32 MiB and 1,500 files. For a package above 12 MiB, import a part and copy the remaining files into the new system's folder, staying within the package limits.
