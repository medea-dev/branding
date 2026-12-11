# medea branding

Source of truth for medea's logo assets. Two full-colour masters live in `src/`;
every variant (layouts × colourways × padding/backgrounds) is generated as SVG
plus PNGs at 16–1024px tall.

```sh
bun install
bun run build        # → dist/svg, dist/png, dist/manifest.json
bun run build -v     # per-variant detail (or LOG_LEVEL=debug)
bun run build -q     # warnings/errors only
bun run colours      # list colours used in the masters
```

## How it fits together

| | |
|---|---|
| `src/icon.svg` | the mark, 512×512 |
| `src/wordmark.svg` | outlined "medea" text, viewBox tight to the glyphs (coordinates match the Figma lockup) |
| `brand.config.ts` | layouts, colourways, backgrounds, padding, PNG heights |
| `scripts/build.ts` | the pipeline |

- **Layouts** place parts in a row/column. `logotype` reproduces the Figma lockup exactly.
- **Colourways** recolour the masters: `mono` flattens everything (gradients too),
  `map` swaps specific colours, `parts` overrides per part (e.g. `mixed-light-text`
  keeps the gradient icon but whites out the text). A colourway that renders
  identically to an earlier one for a layout is skipped.
- **Backgrounds** are opt-in per colourway (only the legible pairs get generated)
  and always get `backgroundPadding` (12.5% of height, like Figma).
- **Paddings** apply to transparent variants: `none` and `safe` (12.5%).

Naming matches the original Figma export: `<layout>-<colourway>[-safe|-bg-<bg>]`,
PNGs `…@<height>h.png`. `dist/manifest.json` indexes everything.

## Editing the artwork

Edit the masters in `src/` directly (or re-export from Figma with **outline text**
on) and keep them in full colour; never commit recoloured copies, add a colourway.

## Gotchas

- Rendering uses `@resvg/resvg-wasm`, not `@resvg/resvg-js`: under Bun the napi
  build never frees its pixmaps promptly (~15MB leaked per 1024px render).
- System font loading is off; text in masters must be outlined.
- PNG canvases are widened by < 1px (centred) so the scale stays uniform instead
  of resvg stretching the art to an integer width.
