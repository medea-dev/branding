import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { optimize } from "svgo";
import config from "../brand.config";
import { bytes, dim, log, ms } from "./log";
import type { Background, BrandConfig, Colourway, Layout, Recolour } from "./types";

const cfg: BrandConfig = config;
const ROOT = resolve(import.meta.dir, "..");
const DIST = join(ROOT, "dist");

// --- svg parsing -------------------------------------------------------------

interface Part {
  name: string;
  attrs: Record<string, string>;
  inner: string;
  vb: { x: number; y: number; w: number; h: number };
}

function parseRoot(svg: string, name: string) {
  const m = svg.trim().match(/^<svg\b([^>]*?)\/?>([\s\S]*?)(?:<\/svg>)?$/);
  if (!m) throw new Error(`${name}: couldn't find a root <svg> element`);
  const attrs = Object.fromEntries([...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]));
  return { attrs, inner: m[2] };
}

function viewBoxOf(attrs: Record<string, string>, name: string): Part["vb"] {
  if (attrs.viewBox) {
    const [x, y, w, h] = attrs.viewBox.split(/[\s,]+/).map(Number);
    return { x, y, w, h };
  }
  const w = parseFloat(attrs.width);
  const h = parseFloat(attrs.height);
  if (!w || !h) throw new Error(`${name}: needs a viewBox or width/height`);
  return { x: 0, y: 0, w, h };
}

async function loadPart(name: string, path: string): Promise<Part> {
  const file = Bun.file(join(ROOT, path));
  if (!(await file.exists())) throw new Error(`part "${name}": ${path} doesn't exist`);
  // Prefix ids per part so gradients/clipPaths don't collide once composed.
  const { data } = optimize(await file.text(), {
    multipass: true,
    plugins: ["preset-default", { name: "prefixIds", params: { prefix: name, delim: "-" } }],
  });
  const { attrs, inner } = parseRoot(data, name);
  return { name, attrs, inner, vb: viewBoxOf(attrs, name) };
}

// --- colours -----------------------------------------------------------------

const NAMED: Record<string, string> = { white: "#ffffff", black: "#000000" };
const SKIP = new Set(["none", "transparent", "currentcolor", "inherit"]);
const PROPS = "fill|stroke|stop-color|flood-color|lighting-color|color";
const attrColourRe = new RegExp(`(?<![\\w-])(${PROPS})="([^"]*)"`, "g");
const cssColourRe = new RegExp(`(?<![\\w-])(${PROPS})(\\s*:\\s*)([^;"}]+)`, "g");
// Mask luminance is structural, not brand colour: never recolour inside one.
const maskRe = /<mask\b[\s\S]*?<\/mask>/g;

function normalise(colour: string): string | null {
  const c = colour.trim().toLowerCase();
  if (SKIP.has(c) || c.startsWith("url(")) return null;
  if (NAMED[c]) return NAMED[c];
  let m = c.match(/^#([0-9a-f]{3})$/);
  if (m) return "#" + [...m[1]].map((d) => d + d).join("");
  m = c.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/);
  if (m) return "#" + m[1];
  m = c.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  if (m) return "#" + m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, "0")).join("");
  return c;
}

function recolour(svg: string, rc: Recolour): string {
  if (!rc.map && !rc.mono) return svg;
  const map = new Map(Object.entries(rc.map ?? {}).map(([k, v]) => [normalise(k), v]));
  const swap = (value: string) => {
    if (rc.mono && value.trim().startsWith("url(")) return rc.mono; // gradient paint -> flat
    const n = normalise(value);
    if (n === null) return value;
    return rc.mono ?? map.get(n) ?? value;
  };
  const masks: string[] = [];
  return svg
    .replace(maskRe, (m) => `\0${masks.push(m) - 1}\0`)
    .replace(attrColourRe, (_, prop, v) => `${prop}="${swap(v)}"`)
    .replace(cssColourRe, (_, prop, sep, v) => `${prop}${sep}${swap(v)}`)
    .replace(/\0(\d+)\0/g, (_, i) => masks[+i]);
}

function coloursIn(svg: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const re of [attrColourRe, cssColourRe]) {
    for (const m of svg.matchAll(re)) {
      const n = normalise(m[m.length - 1]);
      if (n) found.set(n, (found.get(n) ?? 0) + 1);
    }
  }
  return found;
}

// --- composition -------------------------------------------------------------

interface Composed {
  w: number;
  h: number;
  body: string;
  xlink: boolean;
}

const DROP_ATTRS = new Set(["xmlns", "xmlns:xlink", "version", "width", "height", "x", "y"]);
const r = (n: number) => +n.toFixed(3);

function compose(layout: Layout, parts: Map<string, Part>, cw: Colourway): Composed {
  const dir = layout.direction ?? "row";
  const gap = layout.gap ?? 0;
  const align = layout.align ?? "center";

  const items = layout.items.map((item) => {
    const spec = typeof item === "string" ? { part: item } : item;
    const part = parts.get(spec.part);
    if (!part) throw new Error(`layout references unknown part "${spec.part}"`);
    const scale = spec.scale ?? 1;
    return { part, offset: spec.offset ?? {}, w: part.vb.w * scale, h: part.vb.h * scale };
  });

  type Item = (typeof items)[number];
  const main = (i: Item) => (dir === "row" ? i.w : i.h);
  const cross = (i: Item) => (dir === "row" ? i.h : i.w);
  const mainTotal = items.reduce((s, i) => s + main(i), 0) + gap * (items.length - 1);
  const crossMax = Math.max(...items.map(cross));

  let cursor = 0;
  const body = items
    .map((i) => {
      const slack = crossMax - cross(i);
      const off = align === "start" ? 0 : align === "end" ? slack : slack / 2;
      const [x, y] = dir === "row" ? [cursor, off] : [off, cursor];
      cursor += main(i) + gap;
      const keep = Object.entries(i.part.attrs)
        .filter(([k]) => !DROP_ATTRS.has(k))
        .map(([k, v]) => ` ${k}="${v}"`)
        .join("");
      const svg =
        `<svg x="${r(x + (i.offset.x ?? 0))}" y="${r(y + (i.offset.y ?? 0))}" ` +
        // overflow: the viewBox is a tight bbox; don't shave anti-aliased edges.
        `width="${r(i.w)}" height="${r(i.h)}" overflow="visible"${keep}>${i.part.inner}</svg>`;
      return recolour(svg, cw.parts?.[i.part.name] ?? cw);
    })
    .join("");

  const [w, h] = dir === "row" ? [mainTotal, crossMax] : [crossMax, mainTotal];
  return { w, h, body, xlink: items.some((i) => "xmlns:xlink" in i.part.attrs) };
}

/**
 * Final document: padding, optional background, root <svg>.
 *
 * With `pxHeight`, the canvas is widened (centred, background included) so it
 * rasterises to a whole number of px wide. Otherwise resvg rounds the width and
 * stretches the art to fit, smearing every edge by up to half a pixel.
 */
function wrap(c: Composed, padding: number, bg?: Background, pxHeight?: number): string {
  const p = c.h * padding;
  let [x, y, w, h] = [-p, -p, c.w + p * 2, c.h + p * 2];
  let size = `width="${r(w)}" height="${r(h)}"`;
  if (pxHeight) {
    const scale = pxHeight / h;
    const pxW = Math.max(1, Math.ceil(w * scale - 1e-6));
    x -= (pxW / scale - w) / 2;
    w = pxW / scale;
    size = `width="${pxW}" height="${pxHeight}"`;
  }
  [x, y, w, h] = [x, y, w, h].map((n) => +n.toFixed(6));
  let back = "";
  if (typeof bg === "string") {
    back = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${bg}"/>`;
  } else if (bg) {
    const { stops, x1 = 0.5, y1 = 0, x2 = 0.5, y2 = 1 } = bg;
    const stopEls = stops
      .map((s, i) => `<stop offset="${r(i / Math.max(stops.length - 1, 1))}" stop-color="${s}"/>`)
      .join("");
    back =
      `<defs><linearGradient id="bg" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stopEls}</linearGradient></defs>` +
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#bg)"/>`;
  }
  const xlink = c.xlink ? ` xmlns:xlink="http://www.w3.org/1999/xlink"` : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg"${xlink} ${size} ` +
    `viewBox="${x} ${y} ${w} ${h}">${back}${c.body}</svg>`
  );
}

// Rendering uses resvg's wasm build, not the napi one: napi pixmaps are only
// freed by finalisers that Bun runs lazily, so RSS grew ~15MB per 1024px render
// (≈1GB a build). Wasm lets us free() deterministically and reuses its heap.
await initWasm(Bun.file(require.resolve("@resvg/resvg-wasm/index_bg.wasm")).arrayBuffer());

function renderPng(svg: string): Uint8Array {
  // Masters are outlined, so skip resvg's (slow, syscall-heavy) system font scan.
  const resvg = new Resvg(svg, { font: { loadSystemFonts: false } });
  const img = resvg.render();
  try {
    return img.asPng();
  } finally {
    img.free();
    resvg.free();
  }
}

// --- main --------------------------------------------------------------------

const parts = new Map<string, Part>();
await log.time(`loaded ${Object.keys(cfg.parts).length} parts`, async () => {
  for (const [name, path] of Object.entries(cfg.parts)) {
    const p = await loadPart(name, path);
    parts.set(name, p);
    log.debug(`${name} ← ${path}  ${r(p.vb.w)}×${r(p.vb.h)}  ${coloursIn(p.inner).size} colours`);
  }
});

if (process.argv.includes("--colours")) {
  for (const p of parts.values()) {
    console.log(`${p.name}:`);
    for (const [c, n] of coloursIn(p.inner)) console.log(`  ${c}  ×${n}`);
  }
  process.exit(0);
}

// Catch config typos before they silently do nothing.
const allColours = new Set([...parts.values()].flatMap((p) => [...coloursIn(p.inner).keys()]));
for (const [name, cw] of Object.entries(cfg.colourways)) {
  for (const rc of [cw, ...Object.values(cw.parts ?? {})]) {
    for (const k of Object.keys(rc.map ?? {})) {
      if (!allColours.has(normalise(k)!)) log.warn(`colourway "${name}" maps ${k}, which isn't in src/`);
    }
  }
  for (const p of Object.keys(cw.parts ?? {})) {
    if (!parts.has(p)) throw new Error(`colourway "${name}" overrides unknown part "${p}"`);
  }
  for (const b of cw.backgrounds ?? []) {
    if (!(b in cfg.backgrounds)) throw new Error(`colourway "${name}" uses unknown background "${b}"`);
  }
}

await log.time("cleaned dist/", async () => {
  await rm(DIST, { recursive: true, force: true });
  await mkdir(join(DIST, "svg"), { recursive: true });
  await mkdir(join(DIST, "png"), { recursive: true });
});

interface Entry {
  layout: string;
  colourway: string;
  padding?: string;
  background?: string;
  svg: string;
  png: Record<number, string>;
}
const manifest: Record<string, Entry> = {};
const stats = { svgBytes: 0, pngBytes: 0, pngs: 0, optimise: 0, render: 0, write: 0, skipped: 0 };

for (const [layoutName, layout] of Object.entries(cfg.layouts)) {
  const t = performance.now();
  const before = Object.keys(manifest).length;
  const seen = new Set<string>(); // skip colourways that are no-ops for this layout

  for (const [cwName, cw] of Object.entries(cfg.colourways)) {
    const composed = compose(layout, parts, cw);
    if (seen.has(composed.body)) {
      log.debug(`${layoutName}-${cwName}: identical to an earlier colourway, skipped`);
      stats.skipped++;
      continue;
    }
    seen.add(composed.body);

    const variants: { suffix: string; padding: number; meta: Partial<Entry>; bg?: Background }[] = [
      ...Object.entries(cfg.paddings).map(([name, amount]) => ({
        suffix: name === "none" ? "" : `-${name}`,
        padding: amount,
        meta: { padding: name },
      })),
      ...(cw.backgrounds ?? []).map((name) => ({
        suffix: `-bg-${name}`,
        padding: cfg.backgroundPadding,
        meta: { background: name },
        bg: cfg.backgrounds[name],
      })),
    ];

    for (const v of variants) {
      const id = `${layoutName}-${cwName}${v.suffix}`;
      const vt = performance.now();

      let t0 = performance.now();
      const svg = optimize(wrap(composed, v.padding, v.bg), { multipass: true, plugins: ["preset-default"] }).data;
      stats.optimise += performance.now() - t0;

      t0 = performance.now();
      await Bun.write(join(DIST, "svg", `${id}.svg`), svg);
      stats.write += performance.now() - t0;
      stats.svgBytes += svg.length;

      const entry: Entry = { layout: layoutName, colourway: cwName, ...v.meta, svg: `svg/${id}.svg`, png: {} };
      let pngBytes = 0;
      for (const height of cfg.png.heights) {
        t0 = performance.now();
        const png = renderPng(wrap(composed, v.padding, v.bg, height));
        stats.render += performance.now() - t0;

        const file = `png/${id}@${height}h.png`;
        t0 = performance.now();
        await Bun.write(join(DIST, file), png);
        stats.write += performance.now() - t0;

        pngBytes += png.length;
        entry.png[height] = file;
      }
      stats.pngBytes += pngBytes;
      stats.pngs += cfg.png.heights.length;
      manifest[id] = entry;
      log.debug(`${id}  svg ${bytes(svg.length)}  png ×${cfg.png.heights.length} ${bytes(pngBytes)}  ${ms(performance.now() - vt)}`);
    }
  }
  log.info(`${layoutName}: ${Object.keys(manifest).length - before} variants ${dim(`(${ms(performance.now() - t)})`)}`);
}

await Bun.write(join(DIST, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

const n = Object.keys(manifest).length;
log.info(
  `time: optimise ${ms(stats.optimise)} · render ${ms(stats.render)} · write ${ms(stats.write)}` +
    ` · rss ${bytes(process.memoryUsage.rss())}`,
);
log.done(
  `${n} SVGs (${bytes(stats.svgBytes)}), ${stats.pngs} PNGs (${bytes(stats.pngBytes)}) → dist/` +
    (stats.skipped ? `  · ${stats.skipped} duplicate colourway(s) skipped` : ""),
);

