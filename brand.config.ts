import type { BrandConfig } from "./scripts/types";

const PURPLE = ["#A684FF", "#C27AFF"];
const DARK = "#18181B";
const LIGHT = "#FFFFFF";

/**
 * Everything in dist/ is generated from this file + the master SVGs in src/.
 *
 *   dist/svg/<layout>-<colourway>[-<padding> | -bg-<background>].svg
 *   dist/png/<same>@<height>h.png
 *   dist/manifest.json
 */
export default {
  // Master artwork, in full colour. Text must be outlined (no font deps).
  parts: {
    icon: "src/icon.svg",
    wordmark: "src/wordmark.svg",
  },

  // How parts are combined. Sizes come from each part's viewBox; `gap` and
  // `offset` are in the same units (Figma px at the 512px master size).
  layouts: {
    icon: { items: ["icon"] },
    wordmark: { items: ["wordmark"] },
    // Matches the Figma lockup exactly.
    logotype: {
      direction: "row",
      gap: 142.848,
      align: "center",
      items: ["icon", { part: "wordmark", offset: { y: -2.52 } }],
    },
    "logotype-stacked": {
      direction: "column",
      gap: 96,
      align: "center",
      items: ["icon", "wordmark"],
    },
  },

  // Colour swaps applied to the full-colour masters.
  // `bun run colours` lists every colour in src/.
  colourways: {
    color: { backgrounds: ["light"] },
    light: { mono: LIGHT, backgrounds: ["dark", "color"] },
    dark: { mono: DARK, backgrounds: ["light"] },
    "mixed-light-text": { parts: { wordmark: { mono: LIGHT } }, backgrounds: ["dark"] },
    "mixed-dark-text": { parts: { wordmark: { mono: DARK } }, backgrounds: ["light"] },
  },

  backgrounds: {
    light: LIGHT,
    dark: DARK,
    // Same ramp Figma uses, relative to the canvas.
    color: { stops: PURPLE, x1: 0.5, y1: -0.10425, x2: 0.5, y2: 0.95367 },
  },

  paddings: { none: 0, safe: 0.125 },
  backgroundPadding: 0.125,

  png: { heights: [16, 32, 64, 128, 256, 512, 1024] },
} satisfies BrandConfig;
