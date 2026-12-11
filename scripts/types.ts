export type LayoutItem =
  | string
  | {
      part: string;
      /** Multiplier on the part's natural (viewBox) size. */
      scale?: number;
      /** Nudge after alignment, in SVG user units. */
      offset?: { x?: number; y?: number };
    };

export interface Layout {
  items: LayoutItem[];
  direction?: "row" | "column";
  /** Space between items, in SVG user units. */
  gap?: number;
  /** Cross-axis alignment. */
  align?: "start" | "center" | "end";
}

export interface Recolour {
  /** Source colour -> replacement. Hex, rgb() or white/black. */
  map?: Record<string, string>;
  /** Flatten every colour (gradients included) to this one. Applied after `map`. */
  mono?: string;
}

export interface Colourway extends Recolour {
  /** Per-part overrides; a listed part ignores the top-level map/mono. */
  parts?: Record<string, Recolour>;
  /** Backgrounds (keys of `backgrounds`) this colourway is legible on. */
  backgrounds?: string[];
}

export type Background =
  | string
  | {
      /** Linear gradient, coordinates relative to the canvas (0..1). */
      stops: string[];
      x1?: number;
      y1?: number;
      x2?: number;
      y2?: number;
    };

export interface BrandConfig {
  parts: Record<string, string>;
  layouts: Record<string, Layout>;
  colourways: Record<string, Colourway>;
  backgrounds: Record<string, Background>;
  /** Clear-space presets for transparent variants, as a fraction of artwork height per side. */
  paddings: Record<string, number>;
  /** Clear-space for variants with a background, as a fraction of artwork height per side. */
  backgroundPadding: number;
  png: { heights: number[] };
}
