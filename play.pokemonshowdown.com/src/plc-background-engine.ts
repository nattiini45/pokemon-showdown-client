/**
 * PokéTools background engine, copied from nattiini45/poketools src/lib/backgrounds/engine
 * at 51f4975abc919432563af6d1762eb73c90f83526 by build-tools/plc-backgrounds/sync-engine.mjs.
 * Do not edit: change the engine there and run the script again.
 *
 * MIT License
 *
 * Copyright (c) 2024-2026 PokéTools contributors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

/* eslint-disable */
export namespace PLCBackgroundEngine {
// ---- types.ts ----

	/**
	 * Background engine types. The engine is self-contained: files in this folder import only each
	 * other (no `@/` alias, no React, no DOM, no Node), so the folder can be copied as is into the
	 * Showdown client (docs/backgrounds.md).
	 */

	export type RGB = readonly [number, number, number];

	export interface Point {
	  x: number;
	  y: number;
	}

	export interface Rect {
	  x: number;
	  y: number;
	  w: number;
	  h: number;
	}

	export type Quad = readonly [Point, Point, Point, Point];

	/** A figure plate: straight-alpha RGBA pixels of one Pokémon, trimmed to its silhouette. */
	export interface Plate {
	  width: number;
	  height: number;
	  data: Uint8ClampedArray;
	  /** Centre of the head, in plate pixels. Layouts that crop at an edge keep this point visible. */
	  focus: Point;
	}

	export interface BackgroundFigure {
	  plate: Plate;
	  /** Ink of the Pokémon's first type; drives the effects, the card and the pattern tile. */
	  color: RGB;
	}

	export const ARRANGEMENTS = ['single', 'poster', 'cards', 'peek'] as const;
	/** single = one Pokémon; poster = A (team poster); cards = B (slanted cards); peek = C (edge peeks). */
	export type Arrangement = (typeof ARRANGEMENTS)[number];

	export const EFFECTS = ['rays', 'focus', 'rings', 'offset'] as const;
	export type Effect = (typeof EFFECTS)[number];

	/** C (edge peeks) is the owner's pick for the default; it was shown with rings in the look round. */
	export const DEFAULT_ARRANGEMENT: Arrangement = 'peek';
	export const DEFAULT_EFFECTS: readonly Effect[] = ['rings'];

	export const INKS = ['light', 'dark'] as const;
	export type Ink = (typeof INKS)[number];

	export const MAX_FIGURES = 6;

	/** Where the figures may go. All sizes in CSS pixels; the raster is `width * dpr` by `height * dpr`. */
	export interface Surface {
	  width: number;
	  height: number;
	  dpr: number;
	  /** The free area the layout fills. */
	  zone: Rect;
	  /** Drawing is clipped to this rect (default: the whole surface). */
	  clip?: Rect;
	  /** Areas the host covers with its own UI; only used to measure visibility. */
	  covered?: readonly Rect[];
	  /** `edges`: the centre is covered (a phone home screen), so figures sit at the left and right edges. */
	  fit?: 'zone' | 'edges';
	}

	export type Family = 'portrait' | 'landscape' | 'edges';

	export interface HalftoneSpec {
	  kind: 'halftone';
	  figures: readonly BackgroundFigure[];
	  arrangement: Arrangement;
	  effects: readonly Effect[];
	  ink: Ink;
	  /** The colour the background sits on (page or header ground). */
	  paper: RGB;
	}

	export interface PatternSpec {
	  kind: 'pattern';
	  figures: readonly BackgroundFigure[];
	  ink: Ink;
	  paper: RGB;
	}

	export type BackgroundSpec = HalftoneSpec | PatternSpec;

	export type Anchor = 'foot' | 'head' | 'center';

	/** One figure's place in a layout, in CSS pixels. */
	export interface Placement {
	  figure: number;
	  anchor: Anchor;
	  x: number;
	  y: number;
	  height: number;
	  maxWidth: number;
	  /** Radians, about the anchor point. */
	  rotation: number;
	  /** 0 = full strength; back figures fade toward the paper. */
	  fade: number;
	  /** Draw order: lower first. */
	  layer: number;
	  /** Whether the rings effect draws around this figure. */
	  ring: boolean;
	  /** Arrangement B: the card behind the figure. */
	  card?: Quad;
	}

	/** A placement resolved against its plate, in device pixels. */
	export interface FigureFrame {
	  placement: Placement;
	  plate: Plate;
	  scale: number;
	  /** Top-left of the unrotated plate rectangle. */
	  x0: number;
	  y0: number;
	  w: number;
	  h: number;
	  pivot: Point;
	  cos: number;
	  sin: number;
	  /** The head (plate focus) on the raster. */
	  head: Point;
	}

// ---- color.ts ----

	export function mix(a: RGB, b: RGB, t: number): RGB {
	  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
	}

	export function scale(a: RGB, k: number): RGB {
	  return [a[0] * k, a[1] * k, a[2] * k];
	}

	/** Relative luminance on 0..1 (Rec. 601 weights; good enough for dot sizing). */
	export function luminance(c: RGB): number {
	  return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
	}

	export function complement(c: RGB): RGB {
	  const max = Math.max(c[0], c[1], c[2]);
	  const min = Math.min(c[0], c[1], c[2]);
	  return [max + min - c[0], max + min - c[1], max + min - c[2]];
	}

	export const BLACK: RGB = [0, 0, 0];
	export const WHITE: RGB = [255, 255, 255];
	/** Warm near-black ink, the dot colour of the light ink. */
	export const INK_DARK: RGB = [30, 20, 10];

// ---- raster.ts ----

	/**
	 * A straight-alpha RGBA raster (the layout of ImageData). Every draw call blends source-over and
	 * stays inside `clip`. With `trackOwner`, figure draws record which figure owns each pixel, which
	 * is how visibility is measured.
	 */
	export class Raster {
	  readonly width: number;
	  readonly height: number;
	  readonly data: Uint8ClampedArray;
	  readonly owner: Int16Array | null;
	  clip: Rect;

	  constructor(width: number, height: number, trackOwner = false) {
	    this.width = Math.max(1, Math.round(width));
	    this.height = Math.max(1, Math.round(height));
	    this.data = new Uint8ClampedArray(this.width * this.height * 4);
	    this.owner = trackOwner ? new Int16Array(this.width * this.height) : null;
	    this.clip = { x: 0, y: 0, w: this.width, h: this.height };
	  }

	  /** Clip bounds as integer pixel ranges [x0, x1) and [y0, y1). */
	  bounds(): [number, number, number, number] {
	    const x0 = Math.max(0, Math.floor(this.clip.x));
	    const y0 = Math.max(0, Math.floor(this.clip.y));
	    const x1 = Math.min(this.width, Math.ceil(this.clip.x + this.clip.w));
	    const y1 = Math.min(this.height, Math.ceil(this.clip.y + this.clip.h));
	    return [x0, y0, x1, y1];
	  }

	  blend(x: number, y: number, c: RGB, alpha: number, owner = 0): void {
	    if (alpha <= 0) return;
	    const p = y * this.width + x;
	    const i = p * 4;
	    const d = this.data;
	    const a = alpha >= 1 ? 1 : alpha;
	    const da = d[i + 3] / 255;
	    const oa = a + da * (1 - a);
	    if (oa <= 0) return;
	    const k = da * (1 - a);
	    d[i] = (c[0] * a + d[i] * k) / oa;
	    d[i + 1] = (c[1] * a + d[i + 1] * k) / oa;
	    d[i + 2] = (c[2] * a + d[i + 2] * k) / oa;
	    d[i + 3] = oa * 255;
	    if (owner && this.owner && a >= 0.5) this.owner[p] = owner;
	  }

	  fillRect(r: Rect, c: RGB, alpha: number): void {
	    const [bx0, by0, bx1, by1] = this.bounds();
	    const x0 = Math.max(bx0, Math.round(r.x));
	    const y0 = Math.max(by0, Math.round(r.y));
	    const x1 = Math.min(bx1, Math.round(r.x + r.w));
	    const y1 = Math.min(by1, Math.round(r.y + r.h));
	    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.blend(x, y, c, alpha);
	  }

	  /** Anti-aliased disc. */
	  fillCircle(cx: number, cy: number, r: number, c: RGB, alpha: number, owner = 0): void {
	    if (r <= 0.05) return;
	    const [bx0, by0, bx1, by1] = this.bounds();
	    const x0 = Math.max(bx0, Math.floor(cx - r - 1));
	    const x1 = Math.min(bx1, Math.ceil(cx + r + 1));
	    const y0 = Math.max(by0, Math.floor(cy - r - 1));
	    const y1 = Math.min(by1, Math.ceil(cy + r + 1));
	    for (let y = y0; y < y1; y++) {
	      const dy = y + 0.5 - cy;
	      for (let x = x0; x < x1; x++) {
	        const dx = x + 0.5 - cx;
	        const cov = r + 0.5 - Math.sqrt(dx * dx + dy * dy);
	        if (cov <= 0) continue;
	        this.blend(x, y, c, alpha * (cov >= 1 ? 1 : cov), owner);
	      }
	    }
	  }

	  /** Scanline fill (even-odd) of a polygon; `mask` limits the fill to pixels it accepts. */
	  fillPolygon(points: readonly Point[], c: RGB, alpha: number, mask?: (x: number, y: number) => boolean, owner = 0): void {
	    if (points.length < 3) return;
	    const [bx0, by0, bx1, by1] = this.bounds();
	    let minY = Infinity;
	    let maxY = -Infinity;
	    for (const p of points) {
	      if (p.y < minY) minY = p.y;
	      if (p.y > maxY) maxY = p.y;
	    }
	    const y0 = Math.max(by0, Math.floor(minY));
	    const y1 = Math.min(by1, Math.ceil(maxY));
	    const xs: number[] = [];
	    for (let y = y0; y < y1; y++) {
	      const sy = y + 0.5;
	      xs.length = 0;
	      for (let i = 0; i < points.length; i++) {
	        const a = points[i];
	        const b = points[(i + 1) % points.length];
	        if ((a.y <= sy && b.y > sy) || (b.y <= sy && a.y > sy)) xs.push(a.x + ((sy - a.y) / (b.y - a.y)) * (b.x - a.x));
	      }
	      xs.sort((p, q) => p - q);
	      for (let k = 0; k + 1 < xs.length; k += 2) {
	        const xa = Math.max(bx0, Math.ceil(xs[k] - 0.5));
	        const xb = Math.min(bx1, Math.floor(xs[k + 1] - 0.5) + 1);
	        for (let x = xa; x < xb; x++) if (!mask || mask(x + 0.5, sy)) this.blend(x, y, c, alpha, owner);
	      }
	    }
	  }
	}

	/** Point-in-polygon (even-odd), for masks. */
	export function insidePolygon(points: readonly Point[], x: number, y: number): boolean {
	  let inside = false;
	  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
	    const a = points[i];
	    const b = points[j];
	    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
	  }
	  return inside;
	}

// ---- layout.ts ----

	/** The site's slant: --skew is -10deg. */
	export const SKEW = Math.tan((10 * Math.PI) / 180);

	export function surfaceFamily(s: Surface): Family {
	  if (s.fit === 'edges') return 'edges';
	  return s.zone.w >= s.zone.h ? 'landscape' : 'portrait';
	}

	interface P {
	  anchor?: Placement['anchor'];
	  rotation?: number;
	  fade?: number;
	  layer?: number;
	  ring?: boolean;
	  maxWidth?: number;
	  card?: Quad;
	}

	function place(figure: number, anchor: Placement['anchor'], x: number, y: number, height: number, o: P = {}): Placement {
	  return {
	    figure,
	    anchor,
	    x,
	    y,
	    height,
	    maxWidth: o.maxWidth ?? height * 1.25,
	    rotation: o.rotation ?? 0,
	    fade: o.fade ?? 0,
	    layer: o.layer ?? 0,
	    ring: o.ring ?? true,
	    card: o.card,
	  };
	}

	function cardQuad(x: number, y: number, w: number, h: number): Quad {
	  return [
	    { x: x + SKEW * h, y },
	    { x: x + w + SKEW * h, y },
	    { x: x + w, y: y + h },
	    { x, y: y + h },
	  ];
	}

	function onCard(i: number, x: number, y: number, w: number, h: number, figureScale: number): Placement {
	  return place(i, 'foot', x + w / 2 + SKEW * h * 0.35, y + h * 0.95, h * figureScale, { card: cardQuad(x, y, w, h), layer: i, maxWidth: w * 1.15, ring: true });
	}

	/** A wide landscape zone is a phone header band; a squarer one is a desktop header. */
	function isWide(z: Rect): boolean {
	  return z.w / z.h > 1.8;
	}

	// ---------- single ----------
	function single(Z: Rect, family: Family): Placement[] {
	  if (family === 'portrait') return [place(0, 'foot', Z.x + Z.w * 0.64, Z.y + Z.h * 0.985, Z.h * 0.74, { maxWidth: Z.w * 1.9, layer: 10 })];
	  if (family === 'edges') return [place(0, 'head', Z.x + Z.w * 0.9, Z.y + Z.h * 0.62, Z.h * 0.42, { rotation: -0.12, layer: 10, maxWidth: Z.w * 0.9 })];
	  const h = Z.h * (isWide(Z) ? 0.96 : 1.02);
	  return [place(0, 'foot', Z.x + Z.w * 0.5, Z.y + Z.h + h * 0.04, h, { layer: 10, maxWidth: Z.w * 0.9 })];
	}

	// ---------- A: team poster ----------
	function poster(Z: Rect, n: number, family: Family): Placement[] {
	  const m = n - 1;
	  const out: Placement[] = [];
	  let hl: number;
	  let lead: { x: number; y: number };
	  let path: [[number, number], [number, number]];
	  let fr: [number, number];
	  let zig = 0;
	  if (family === 'portrait') {
	    hl = Math.min(Z.h * 0.56, Z.w * 1.3);
	    lead = { x: Z.x + Z.w * 0.4, y: Z.y + Z.h - 2 };
	    path = m <= 2 ? [[0.9, 0.74], [0.3, 0.4]] : [[0.94, 0.68], [0.16, 0.18]];
	    fr = m <= 2 ? [0.66, 0.54] : [0.5, 0.34];
	    zig = m <= 2 ? 0 : 0.34;
	  } else if (family === 'edges') {
	    hl = Z.h * 0.4;
	    lead = { x: Z.x + Z.w * 0.8, y: Z.y + Z.h + hl * 0.06 };
	    path = m <= 2 ? [[0.9, 0.6], [0.12, 0.38]] : [[0.92, 0.62], [0.88, 0.2]];
	    fr = m <= 2 ? [0.62, 0.55] : [0.56, 0.42];
	  } else if (isWide(Z)) {
	    hl = Z.h * 0.96;
	    lead = { x: Z.x + Z.w * (m <= 2 ? 0.62 : 0.8), y: Z.y + Z.h + hl * 0.04 };
	    // The climb starts behind the lead at the right edge, so the right third keeps a Pokémon when the lead moves.
	    path = m <= 2 ? [[0.95, 0.9], [0.26, 0.8]] : [[0.96, 1.0], [0.14, 0.62]];
	    fr = m <= 2 ? [0.66, 0.54] : [0.6, 0.44];
	  } else {
	    hl = Z.h * 1.02;
	    lead = { x: Z.x + Z.w * 0.76, y: Z.y + Z.h + hl * 0.04 };
	    path = m <= 2 ? [[0.48, 0.92], [0.18, 0.62]] : [[0.54, 1.0], [0.07, 0.38]];
	    fr = m <= 2 ? [0.68, 0.54] : [0.56, 0.36];
	  }
	  for (let i = m; i >= 1; i--) {
	    const t = m === 1 ? 0 : (i - 1) / (m - 1);
	    let x = Z.x + Z.w * (path[0][0] + (path[1][0] - path[0][0]) * t);
	    if (family === 'edges' && m > 2 && i % 2 === 0) x -= Z.w * 0.78;
	    else if (zig) x += (i % 2 ? 1 : -1) * Z.w * zig * 0.5;
	    const y = Z.y + Z.h * (path[0][1] + (path[1][1] - path[0][1]) * t);
	    const h = hl * (fr[0] + (fr[1] - fr[0]) * t);
	    out.push(place(i, 'foot', x, y, h, { fade: 0.1 + 0.36 * t, layer: 1 + (m - i), maxWidth: h * 1.2 }));
	  }
	  out.push(place(0, 'foot', lead.x, lead.y, hl, { layer: 10, maxWidth: family === 'portrait' ? Z.w * 1.6 : hl * 1.3 }));
	  return out;
	}

	// ---------- B: slanted cards ----------
	function cards(Z: Rect, n: number, family: Family): Placement[] {
	  const out: Placement[] = [];
	  if (family === 'portrait') {
	    if (n <= 3) {
	      const w = Z.w * 0.54;
	      const h = Z.h * 0.275;
	      const pos = [[0.05, 0.133], [0.37, 0.452], [0.1, 0.758]];
	      for (let i = 0; i < n; i++) out.push(onCard(i, Z.x + Z.w * pos[i][0], Z.y + Z.h * pos[i][1], w, h, 1.14));
	    } else {
	      const w = Z.w * 0.4;
	      const h = Z.h * 0.22;
	      const xs = [0.03, 0.484];
	      // The rows share the whole height, so four cards reach the bottom as six do.
	      const pitch = 0.56 / (Math.ceil(n / 2) - 1);
	      for (let i = 0; i < n; i++) {
	        const c = i % 2;
	        const r = Math.floor(i / 2);
	        out.push(onCard(i, Z.x + Z.w * xs[c], Z.y + Z.h * (0.114 + r * pitch + c * 0.078), w, h, 1.14));
	      }
	    }
	    return out;
	  }
	  if (family === 'edges') {
	    const w = Z.w * (n <= 3 ? 0.333 : 0.297);
	    const h = Z.h * (n <= 3 ? 0.219 : 0.184);
	    const ys = n <= 3 ? [0.178, 0.491, 0.749] : [0.123, 0.258, 0.43, 0.565, 0.737, 0.823];
	    for (let i = 0; i < n; i++) {
	      const left = i % 2 === 0;
	      out.push(onCard(i, left ? Z.x - Z.w * 0.097 : Z.x + Z.w - w + Z.w * 0.077, Z.y + Z.h * ys[i], w, h, 1.14));
	    }
	    return out;
	  }
	  const wide = isWide(Z);
	  // Two rows of two would leave the middle third of a wide surface empty.
	  const rows = n <= (wide ? 4 : 3) ? 1 : 2;
	  const per = Math.ceil(n / rows);
	  const gap = Math.max(6, Z.h * 0.043);
	  const h = ((Z.h - gap * 1.9 - (rows - 1) * gap * 1.15) / rows) * (wide ? 0.94 : 0.78);
	  const off = rows > 1 ? gap * 2.4 : 0;
	  const w = (Z.w - gap * (per + 1) - SKEW * h - off) / per;
	  for (let i = 0; i < n; i++) {
	    const c = i % per;
	    const r = Math.floor(i / per);
	    const x = Z.x + gap + c * (w + gap) + (r ? off : 0);
	    const y = Z.y + Z.h - gap * 0.7 - (rows - r) * h - (rows > 1 && r === 0 ? gap * 1.15 : 0);
	    out.push(onCard(i, x, y, w, h, wide ? 1.3 : 1.14));
	  }
	  return out;
	}

	// ---------- C: edge peeks ----------
	function peek(Z: Rect, n: number, family: Family): Placement[] {
	  const out: Placement[] = [];
	  if (family === 'portrait' || family === 'edges') {
	    const edge = family === 'edges';
	    // [figure, side (1 right, -1 left, 0 lead from the bottom), head y (of zone h), height (of zone h)]
	    const table: [number, number, number, number][] = edge
	      ? n <= 3
	        ? [[0, 1, 0.66, 0.405], [1, -1, 0.34, 0.295], [2, 1, 0.24, 0.27]]
	        : [[0, 1, 0.74, 0.37], [1, -1, 0.13, 0.258], [2, 1, 0.15, 0.246], [3, -1, 0.44, 0.27], [4, 1, 0.45, 0.258], [5, -1, 0.76, 0.27]]
	      : n <= 3
	        ? [[0, 0, 0, 0.71], [1, 1, 0.3, 0.38], [2, -1, 0.21, 0.355]]
	        : [[0, 0, 0, 0.52], [1, 1, 0.08, 0.27], [2, 1, 0.33, 0.27], [3, -1, 0.14, 0.28], [4, 1, 0.58, 0.26], [5, -1, 0.42, 0.27]];
	    for (const [k, side, hy, hr] of table.slice(0, n)) {
	      const h = Z.h * hr;
	      if (side === 0) {
	        out.push(place(k, 'foot', Z.x + Z.w * 0.5, Z.y + Z.h + h * 0.36, h, { layer: 10, maxWidth: Z.w * 1.6 }));
	        continue;
	      }
	      const inset = edge ? Z.w * 0.06 + h * 0.06 : h * 0.17;
	      const x = side > 0 ? Z.x + Z.w - inset : Z.x + inset;
	      out.push(place(k, 'head', x, Z.y + Z.h * hy, h, { rotation: side * -0.45, layer: k === 0 ? 10 : 5 - h / Z.h, maxWidth: h * 1.1 }));
	    }
	    return out;
	  }
	  const wide = isWide(Z);
	  const H = Z.h;
	  const base = wide ? 1.25 : 1.35;
	  if (n <= 3) {
	    const pos: [number, number, number, number][] = [[1, 0.26, base * 0.72, 0.06], [2, 0.88, base * 0.7, -0.06], [0, 0.57, base, 0]];
	    for (const [k, x, hr, rot] of pos) {
	      if (k >= n) continue;
	      const h = H * hr;
	      out.push(place(k, 'foot', Z.x + Z.w * x, Z.y + H + h * 0.42, h, { rotation: rot, layer: k === 0 ? 10 : 5, maxWidth: h * 1.0 }));
	    }
	    return out;
	  }
	  // Two tiers (round-2 lesson): small heads behind and above, big crops in front from the bottom edge.
	  const fh = wide ? 1.05 : 1.0;
	  const bh = wide ? 0.62 : 0.56;
	  const back = n - 3;
	  const backX = back === 1 ? [0.34] : back === 2 ? [0.3, 0.74] : [0.21, 0.52, 0.82];
	  const backY = back === 3 ? [0.56, 0.5, 0.56] : back === 2 ? [0.54, 0.54] : [0.5];
	  for (let b = 0; b < back; b++) {
	    const h = H * bh;
	    out.push(place(3 + b, 'foot', Z.x + Z.w * backX[b], Z.y + H * backY[b], h, { rotation: (backX[b] - 0.5) * -0.1, layer: 1, ring: false, maxWidth: h * 1.05 }));
	  }
	  const front: [number, number, number, number][] = [[1, 0.15, fh, 0.05], [2, 0.84, fh, -0.05], [0, 0.5, fh * 1.12, 0]];
	  for (const [k, x, hr, rot] of front) {
	    const h = H * hr;
	    out.push(place(k, 'foot', Z.x + Z.w * x, Z.y + H + h * 0.42, h, { rotation: rot, layer: k === 0 ? 10 : 5, maxWidth: h * 1.0 }));
	  }
	  return out;
	}

	/** Places 1..6 figures for an arrangement on a surface, in draw order (back to front). */
	export function layoutFigures(arrangement: Arrangement, n: number, surface: Surface): Placement[] {
	  const family = surfaceFamily(surface);
	  const Z = surface.zone;
	  const out =
	    arrangement === 'single' ? single(Z, family) : arrangement === 'poster' ? poster(Z, n, family) : arrangement === 'cards' ? cards(Z, n, family) : peek(Z, n, family);
	  return out.map((p, i) => ({ p, i })).sort((a, b) => a.p.layer - b.p.layer || a.i - b.i).map((e) => e.p);
	}

// ---- figure.ts ----

	/** Resolves a placement (CSS px) against its plate into device pixels. */
	export function resolveFrame(placement: Placement, plate: Plate, dpr: number): FigureFrame {
	  const s = Math.min(placement.height / plate.height, placement.maxWidth / plate.width) * dpr;
	  const w = plate.width * s;
	  const h = plate.height * s;
	  const ax = placement.x * dpr;
	  const ay = placement.y * dpr;
	  let x0: number;
	  let y0: number;
	  if (placement.anchor === 'foot') {
	    x0 = ax - w / 2;
	    y0 = ay - h;
	  } else if (placement.anchor === 'head') {
	    x0 = ax - plate.focus.x * s;
	    y0 = ay - plate.focus.y * s;
	  } else {
	    x0 = ax - w / 2;
	    y0 = ay - h / 2;
	  }
	  const cos = Math.cos(placement.rotation);
	  const sin = Math.sin(placement.rotation);
	  const frame: FigureFrame = { placement, plate, scale: s, x0, y0, w, h, pivot: { x: ax, y: ay }, cos, sin, head: { x: 0, y: 0 } };
	  frame.head = plateToRaster(frame, plate.focus.x, plate.focus.y);
	  return frame;
	}

	export function plateToRaster(f: FigureFrame, u: number, v: number): Point {
	  const dx = f.x0 + u * f.scale - f.pivot.x;
	  const dy = f.y0 + v * f.scale - f.pivot.y;
	  return { x: f.pivot.x + dx * f.cos - dy * f.sin, y: f.pivot.y + dx * f.sin + dy * f.cos };
	}

	/** Raster pixel -> plate pixel (may fall outside the plate). */
	export function rasterToPlate(f: FigureFrame, x: number, y: number): Point {
	  const dx = x - f.pivot.x;
	  const dy = y - f.pivot.y;
	  const rx = dx * f.cos + dy * f.sin + f.pivot.x;
	  const ry = -dx * f.sin + dy * f.cos + f.pivot.y;
	  return { x: (rx - f.x0) / f.scale, y: (ry - f.y0) / f.scale };
	}

	/** Axis-aligned bounds of the rotated frame, in raster pixels. */
	export function frameBounds(f: FigureFrame, pad = 0): [number, number, number, number] {
	  const corners = [plateToRaster(f, 0, 0), plateToRaster(f, f.plate.width, 0), plateToRaster(f, 0, f.plate.height), plateToRaster(f, f.plate.width, f.plate.height)];
	  let x0 = Infinity;
	  let y0 = Infinity;
	  let x1 = -Infinity;
	  let y1 = -Infinity;
	  for (const c of corners) {
	    x0 = Math.min(x0, c.x);
	    y0 = Math.min(y0, c.y);
	    x1 = Math.max(x1, c.x);
	    y1 = Math.max(y1, c.y);
	  }
	  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
	}

	/** Plate alpha (0..1) at a plate coordinate, nearest sample; 0 outside. */
	export function plateAlpha(p: Plate, u: number, v: number): number {
	  const x = Math.floor(u);
	  const y = Math.floor(v);
	  if (x < 0 || y < 0 || x >= p.width || y >= p.height) return 0;
	  return p.data[(y * p.width + x) * 4 + 3] / 255;
	}

	function sample(p: Plate, u: number, v: number, out: [number, number, number, number]): boolean {
	  const x = Math.floor(u);
	  const y = Math.floor(v);
	  if (x < 0 || y < 0 || x >= p.width || y >= p.height) return false;
	  const i = (y * p.width + x) * 4;
	  out[0] = p.data[i];
	  out[1] = p.data[i + 1];
	  out[2] = p.data[i + 2];
	  out[3] = p.data[i + 3] / 255;
	  return true;
	}

	/** Halftone cell size in device px: scales with the figure, within readable bounds. */
	export function cellFor(heightDevice: number, dpr: number): number {
	  return Math.max(2.4 * dpr, Math.min(9 * dpr, heightDevice / 78));
	}

	const SCREEN_ANGLE = (15 * Math.PI) / 180;

	export interface FigureDrawOptions {
	  ink: Ink;
	  paper: RGB;
	  dpr: number;
	  /** Owner id recorded on the raster (figure index + 1); 0 = none. */
	  owner?: number;
	  /** Overall opacity (the pattern draws quiet figures). */
	  alpha?: number;
	  /** Offset-print plate: dots only, in this colour, shifted by `shift` device px. */
	  plateTint?: RGB;
	  shift?: Point;
	}

	/**
	 * Draws one figure as a halftone: a toned base silhouette plus a dot screen at 15 degrees whose
	 * dot size follows the tone. Light ink: dark dots over the figure's own colours. Dark ink: bright
	 * dots over a darkened base.
	 */
	export function drawHalftoneFigure(r: Raster, f: FigureFrame, o: FigureDrawOptions): void {
	  const plate = f.plate;
	  const fade = f.placement.fade;
	  const alpha = (o.alpha ?? 1) * (1 - fade * 0.35);
	  const owner = o.owner ?? 0;
	  const dark = o.ink === 'dark';
	  const sx = o.shift?.x ?? 0;
	  const sy = o.shift?.y ?? 0;
	  const cell = cellFor(f.h, o.dpr);
	  const [bx0, by0, bx1, by1] = r.bounds();
	  const [fx0, fy0, fx1, fy1] = frameBounds(f, cell);
	  const x0 = Math.max(bx0, Math.floor(fx0 + sx));
	  const y0 = Math.max(by0, Math.floor(fy0 + sy));
	  const x1 = Math.min(bx1, Math.ceil(fx1 + sx));
	  const y1 = Math.min(by1, Math.ceil(fy1 + sy));
	  if (x0 >= x1 || y0 >= y1) return;
	  const px: [number, number, number, number] = [0, 0, 0, 0];

	  if (!o.plateTint) {
	    for (let y = y0; y < y1; y++) {
	      for (let x = x0; x < x1; x++) {
	        const q = rasterToPlate(f, x + 0.5 - sx, y + 0.5 - sy);
	        if (!sample(plate, q.x, q.y, px) || px[3] < 0.5) continue;
	        const c: RGB = [px[0], px[1], px[2]];
	        const tone = dark ? mix(scale(c, 0.42), o.paper, fade * 0.5) : mix(c, o.paper, 0.22 + fade * 0.5);
	        r.blend(x, y, tone, alpha * px[3], owner);
	      }
	    }
	  }

	  // Dot lattice anchored to the figure so it moves with it.
	  const e1x = Math.cos(SCREEN_ANGLE + f.placement.rotation) * cell;
	  const e1y = Math.sin(SCREEN_ANGLE + f.placement.rotation) * cell;
	  const e2x = -e1y;
	  const e2y = e1x;
	  const ox = f.pivot.x + sx;
	  const oy = f.pivot.y + sy;
	  const reach = Math.hypot(x1 - x0, y1 - y0) / cell + 2;
	  const ci = ((x0 + x1) / 2 - ox) * (e1x / (cell * cell)) + ((y0 + y1) / 2 - oy) * (e1y / (cell * cell));
	  const cj = ((x0 + x1) / 2 - ox) * (e2x / (cell * cell)) + ((y0 + y1) / 2 - oy) * (e2y / (cell * cell));
	  const i0 = Math.floor(ci - reach / 2);
	  const j0 = Math.floor(cj - reach / 2);
	  const i1 = Math.ceil(ci + reach / 2);
	  const j1 = Math.ceil(cj + reach / 2);
	  for (let i = i0; i <= i1; i++) {
	    for (let j = j0; j <= j1; j++) {
	      const cx = ox + i * e1x + j * e2x;
	      const cy = oy + i * e1y + j * e2y;
	      if (cx < x0 - cell || cx > x1 + cell || cy < y0 - cell || cy > y1 + cell) continue;
	      const q = rasterToPlate(f, cx - sx, cy - sy);
	      if (!sample(plate, q.x, q.y, px) || px[3] < 0.5) continue;
	      const c: RGB = [px[0], px[1], px[2]];
	      const l = luminance(c);
	      if (o.plateTint) {
	        r.fillCircle(cx, cy, cell * 0.46 * (1 - l * 0.45), o.plateTint, 0.72 * alpha);
	      } else if (dark) {
	        r.fillCircle(cx, cy, cell * (0.12 + 0.46 * Math.sqrt(l)), mix(c, WHITE, 0.3), alpha, owner);
	      } else {
	        const rad = cell * 0.54 * Math.sqrt(Math.max(0, 1 - l));
	        r.fillCircle(cx, cy, rad, mix(c, INK_DARK, 0.55), alpha * 0.92, owner);
	      }
	    }
	  }
	}

// ---- settle.ts ----

	/** Radius of the head disc that must stay on screen, as a share of the figure's drawn height. */
	export const HEAD_RADIUS = 0.16;

	function intersect(a: Rect, b: Rect): Rect {
	  const x = Math.max(a.x, b.x);
	  const y = Math.max(a.y, b.y);
	  return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
	}

	/** Clamps a head centre so its disc of radius `r` stays in [lo, hi] (centred when the span is narrower). */
	function clampInto(v: number, lo: number, hi: number, r: number): number {
	  if (hi - lo > 2 * r) return Math.min(hi - r, Math.max(lo + r, v));
	  return (lo + hi) / 2;
	}

	function shift(p: Placement, dx: number, dy: number): Placement {
	  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return p;
	  return {
	    ...p,
	    x: p.x + dx,
	    y: p.y + dy,
	    card: p.card ? (p.card.map((q) => ({ x: q.x + dx, y: q.y + dy })) as unknown as Placement['card']) : undefined,
	  };
	}

	interface Bounds {
	  rect: Rect;
	  covered: readonly Rect[];
	  dpr: number;
	}

	/**
	 * The least move that puts the head disc on screen, inside the bounds. Covered rects are the host's
	 * see-through plates: a head may sit under one, so they do not push heads into the gaps between
	 * them (pushing them did: on the profile header every head piled into the one free gap).
	 */
	function onScreen(p: Placement, plate: Plate, b: Bounds): Placement {
	  const f: FigureFrame = resolveFrame(p, plate, b.dpr);
	  const hx = f.head.x / b.dpr;
	  const hy = f.head.y / b.dpr;
	  const r = (f.h / b.dpr) * HEAD_RADIUS;
	  const R = b.rect;
	  return shift(p, clampInto(hx, R.x, R.x + R.w, r) - hx, clampInto(hy, R.y, R.y + R.h, r) - hy);
	}

	/** Free x intervals of `row` at height `y`, after removing the covered rects that span it. */
	function freeIntervals(row: Rect, y: number, covered: readonly Rect[]): [number, number][] {
	  let spans: [number, number][] = [[row.x, row.x + row.w]];
	  for (const c of covered) {
	    if (y < c.y || y >= c.y + c.h) continue;
	    const next: [number, number][] = [];
	    for (const [a, b] of spans) {
	      if (c.x + c.w <= a || c.x >= b) next.push([a, b]);
	      else {
	        if (c.x > a) next.push([a, c.x]);
	        if (c.x + c.w < b) next.push([c.x + c.w, b]);
	      }
	    }
	    spans = next;
	  }
	  return spans;
	}

	/** Layouts draw the large lead on this layer. */
	const LEAD_LAYER = 10;

	/**
	 * The lead (figure 0, drawn large in front: single, A and C; B's cards are equals) is the Pokémon the background is
	 * about, so it keeps its head in the open: it
	 * moves sideways the least distance into a free span at its head's height that holds the whole disc.
	 * Where no span is that wide (a phone card covered almost edge to edge), it stays under the plate.
	 */
	function leadIntoOpen(p: Placement, plate: Plate, b: Bounds): Placement {
	  if (p.figure !== 0 || p.layer < LEAD_LAYER || !b.covered.length) return p;
	  const f = resolveFrame(p, plate, b.dpr);
	  const hx = f.head.x / b.dpr;
	  const r = (f.h / b.dpr) * HEAD_RADIUS;
	  const spans = freeIntervals(b.rect, f.head.y / b.dpr, b.covered).filter(([lo, hi]) => hi - lo > 2 * r);
	  if (!spans.length || spans.some(([lo, hi]) => hx >= lo + r && hx <= hi - r)) return p;
	  const dist = (s: [number, number]) => Math.abs(clampInto(hx, s[0], s[1], r) - hx);
	  const best = spans.reduce((x, y) => (dist(y) < dist(x) ? y : x));
	  return shift(p, clampInto(hx, best[0], best[1], r) - hx, 0);
	}

	/** Sample points (device px) of the head disc that the figure's own plate covers. */
	function headSamples(f: FigureFrame): Point[] {
	  const radius = f.h * HEAD_RADIUS;
	  const step = Math.max(1, radius / 6);
	  const out: Point[] = [];
	  for (let dy = -radius; dy <= radius; dy += step) {
	    for (let dx = -radius; dx <= radius; dx += step) {
	      if (dx * dx + dy * dy > radius * radius) continue;
	      const x = f.head.x + dx;
	      const y = f.head.y + dy;
	      const q = rasterToPlate(f, x, y);
	      if (plateAlpha(f.plate, q.x, q.y) >= 0.5) out.push({ x, y });
	    }
	  }
	  return out;
	}

	/** Share of a head that the figures (and cards) drawn after it hide. */
	function hiddenShare(f: FigureFrame, front: readonly FigureFrame[], dpr: number): number {
	  const pts = headSamples(f);
	  if (!pts.length || !front.length) return 0;
	  let hidden = 0;
	  for (const s of pts) {
	    for (const g of front) {
	      const q = rasterToPlate(g, s.x, s.y);
	      const card = g.placement.card;
	      if (plateAlpha(g.plate, q.x, q.y) >= 0.5 || (card && insidePolygon(card, s.x / dpr, s.y / dpr))) {
	        hidden++;
	        break;
	      }
	    }
	  }
	  return hidden / pts.length;
	}

	/** Share of a head under the host's covered plates (seen through them, not hidden). */
	function coveredShare(f: FigureFrame, covered: readonly Rect[], dpr: number): number {
	  const pts = headSamples(f);
	  if (!pts.length || !covered.length) return 0;
	  let n = 0;
	  for (const s of pts) {
	    const x = s.x / dpr;
	    const y = s.y / dpr;
	    if (covered.some((c) => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h)) n++;
	  }
	  return n / pts.length;
	}

	/** Among spots where a head shows equally well, the one more in the open wins by this weight. */
	const COVERED_WEIGHT = 0.1;

	/** A head hidden by less than this share is left where its layout put it. */
	const HIDDEN_OK = 0.2;

	/**
	 * Places every head where it can be seen. Layouts spread the figures over the whole zone, but plates
	 * differ in where the head sits (a tail, wide arms, a long neck), so two passes follow the layout:
	 * 1. each figure moves the least distance that puts its head disc on screen: inside the zone and
	 *    the clip. A head may stay under a covered rect (the host's see-through plates), so the layout's
	 *    spread survives; only the lead moves off the plates into the nearest open span that holds it;
	 * 2. from the front back, a figure whose head the figures in front of it hide moves sideways (or
	 *    up) to the nearest spot where it shows, still on screen, preferring open ground to a plate.
	 * A card (arrangement B) moves with its figure. `placements` are in draw order.
	 */
	export function settleHeads(placements: readonly Placement[], plates: readonly Plate[], surface: Surface): Placement[] {
	  const dpr = surface.dpr;
	  const b: Bounds = {
	    rect: intersect(surface.zone, intersect(surface.clip ?? { x: 0, y: 0, w: surface.width, h: surface.height }, { x: 0, y: 0, w: surface.width, h: surface.height })),
	    covered: surface.covered ?? [],
	    dpr,
	  };
	  const out = placements.map((p) => leadIntoOpen(onScreen(p, plates[p.figure], b), plates[p.figure], b));
	  const frames = out.map((p) => resolveFrame(p, plates[p.figure], dpr));
	  for (let k = out.length - 2; k >= 0; k--) {
	    const front = frames.slice(k + 1);
	    const plate = plates[out[k].figure];
	    const hidden = hiddenShare(frames[k], front, dpr);
	    if (hidden <= HIDDEN_OK) continue;
	    let best = { p: out[k], f: frames[k], score: hidden + COVERED_WEIGHT * coveredShare(frames[k], b.covered, dpr) };
	    const r = (frames[k].h / dpr) * HEAD_RADIUS;
	    for (let step = 1; step <= 12 && best.score > HIDDEN_OK; step++) {
	      for (const [ux, uy] of [[1, 0], [-1, 0], [0, -1], [0.7, -0.7], [-0.7, -0.7]]) {
	        const p = onScreen(shift(out[k], ux * step * r, uy * step * r), plate, b);
	        const f = resolveFrame(p, plate, dpr);
	        const score = hiddenShare(f, front, dpr) + COVERED_WEIGHT * coveredShare(f, b.covered, dpr) + step * 0.004;
	        if (score < best.score) best = { p, f, score };
	      }
	    }
	    out[k] = best.p;
	    frames[k] = best.f;
	  }
	  return out;
	}

// ---- effects.ts ----

	/** Ink of an effect drawn in a figure's colour. */
	export function effectColor(color: RGB, ink: Ink, paper: RGB): RGB {
	  return ink === 'dark' ? mix(color, paper, 0.4) : mix(color, paper, 0.12);
	}

	/**
	 * A hexagonal dot field around (cx, cy). `strength` maps (t = distance / R, angle, distance) to a
	 * dot size of 0..1 of the cell.
	 */
	export function dotField(r: Raster, cx: number, cy: number, R: number, cell: number, color: RGB, alpha: number, strength: (t: number, angle: number, dist: number) => number): void {
	  const [bx0, by0, bx1, by1] = r.bounds();
	  const ys = Math.max(by0, cy - R);
	  const ye = Math.min(by1, cy + R);
	  const rowH = cell * 0.866;
	  const row0 = Math.floor((ys - (cy - R)) / rowH);
	  for (let row = row0; ; row++) {
	    const y = cy - R + row * rowH;
	    if (y > ye) break;
	    const xs = Math.max(bx0, cx - R) - cell;
	    const offset = (row % 2) * (cell / 2);
	    const start = cx - R + offset + Math.ceil((xs - (cx - R + offset)) / cell) * cell;
	    const xe = Math.min(bx1, cx + R);
	    for (let x = start; x <= xe; x += cell) {
	      const dx = x - cx;
	      const dy = y - cy;
	      const d = Math.sqrt(dx * dx + dy * dy);
	      if (d > R) continue;
	      const s = strength(d / R, Math.atan2(dy, dx), d);
	      if (s <= 0.02) continue;
	      r.fillCircle(x, y, cell * 0.5 * Math.min(1, s), color, alpha);
	    }
	  }
	}

	/** Halftone ray burst behind a figure. */
	export function drawRays(r: Raster, center: Point, R: number, color: RGB, ink: Ink, paper: RGB, dpr: number, count = 16): void {
	  const c = effectColor(color, ink, paper);
	  dotField(r, center.x, center.y, R, 7.5 * dpr, c, ink === 'dark' ? 0.55 : 0.6, (t, a) => {
	    const f = (((a / (2 * Math.PI)) * count + 0.25) % 1 + 1) % 1;
	    const band = f < 0.5 ? Math.sin((f / 0.5) * Math.PI) : 0;
	    return band * (0.35 + 0.75 * (1 - t)) * Math.min(1, t * 6);
	  });
	}

	/** Seeded PRNG (mulberry32) so effects are stable across renders. */
	export function seeded(seed: number): () => number {
	  let a = seed >>> 0;
	  return () => {
	    a = (a + 0x6d2b79f5) >>> 0;
	    let t = a;
	    t = Math.imul(t ^ (t >>> 15), t | 1);
	    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	  };
	}

	/** Manga focus lines converging on a point, leaving a clear circle of `inner` around it. */
	export function drawFocusLines(r: Raster, center: Point, inner: number, outer: number, color: RGB, ink: Ink, paper: RGB, dpr: number, seed = 7): void {
	  const rnd = seeded(seed);
	  const c = ink === 'dark' ? mix(color, paper, 0.35) : mix(color, INK_DARK, 0.35);
	  const n = 72;
	  for (let i = 0; i < n; i++) {
	    const a = (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.06;
	    const rin = inner * (0.95 + rnd() * 0.55);
	    const hw = (1.2 + rnd() * 3.6) * dpr * (outer / (600 * dpr) + 0.6);
	    const dx = Math.cos(a);
	    const dy = Math.sin(a);
	    const tip = { x: center.x + dx * rin, y: center.y + dy * rin };
	    const far = { x: center.x + dx * outer, y: center.y + dy * outer };
	    r.fillPolygon([tip, { x: far.x - dy * hw, y: far.y + dx * hw }, { x: far.x + dy * hw, y: far.y - dx * hw }], c, ink === 'dark' ? 0.6 : 0.55);
	  }
	}

	/** Concentric halftone rings around a head. */
	export function drawRings(r: Raster, center: Point, R: number, color: RGB, ink: Ink, paper: RGB, dpr: number): void {
	  const ringW = R / 5;
	  dotField(r, center.x, center.y, R, 6.5 * dpr, effectColor(color, ink, paper), ink === 'dark' ? 0.7 : 0.72, (t, _a, d) => {
	    const f = (d / ringW) % 1;
	    const band = f < 0.42 ? Math.sin((f / 0.42) * Math.PI) : 0;
	    return band * Math.pow(1 - t, 0.6) * 1.1 * Math.min(1, t * 5);
	  });
	}

	const ACCENT: Record<Ink, RGB> = { light: [207, 104, 20], dark: [240, 180, 70] };

	/**
	 * Arrangement B: a slanted card in the figure's colour with halftone speed lines and an accent foot.
	 * The card is opaque, so it records `owner`: a card in front hides what it covers.
	 */
	export function drawCard(r: Raster, quad: Quad, color: RGB, ink: Ink, paper: RGB, dpr: number, seed: number, owner = 0): void {
	  const fill = ink === 'dark' ? mix(color, [0, 0, 0], 0.55) : mix(color, paper, 0.62);
	  r.fillPolygon(quad, fill, 0.95, undefined, owner);
	  const rnd = seeded(seed);
	  const [tl, tr, br, bl] = quad;
	  const h = bl.y - tl.y;
	  const mask = (x: number, y: number) => insidePolygon(quad, x, y);
	  const line = ink === 'dark' ? mix(color, [255, 255, 255], 0.35) : mix(color, INK_DARK, 0.15);
	  const n = 16;
	  for (let i = 0; i < n; i++) {
	    const y = tl.y + h * (0.06 + 0.88 * rnd());
	    const th = (0.8 + rnd() * 2.4) * dpr;
	    const start = bl.x + (tr.x - bl.x) * (0.15 + rnd() * 0.5);
	    const end = Math.max(tr.x, br.x) + 4 * dpr;
	    const lift = (end - start) * Math.tan((10 * Math.PI) / 180) * 0.4;
	    r.fillPolygon([{ x: start, y }, { x: end, y: y - lift }, { x: end, y: y - lift + th }, { x: start, y: y + th }], line, ink === 'dark' ? 0.35 : 0.5, mask);
	  }
	  const bar = Math.max(3 * dpr, h * 0.025);
	  const k = bar / h;
	  const barTop = { l: { x: bl.x + (tl.x - bl.x) * k, y: bl.y - bar }, r: { x: br.x + (tr.x - br.x) * k, y: br.y - bar } };
	  r.fillPolygon([barTop.l, barTop.r, br, bl], ACCENT[ink], 1);
	}

// ---- pattern.ts ----

	/**
	 * The quiet signature pattern: slanted tiles in each Pokémon's muted colour, each with a small,
	 * faded halftone figure. Every signature appears; the tiles cycle through them row by row.
	 */
	export function drawPattern(raster: Raster, spec: PatternSpec, surface: Surface): void {
	  const n = spec.figures.length;
	  if (n === 0) return;
	  const dpr = surface.dpr;
	  const tileW = Math.min(240, Math.max(140, surface.width / 4.5));
	  const tileH = tileW * 1.2;
	  const gap = tileW * 0.06;
	  const cols = Math.ceil(surface.width / tileW) + 2;
	  const rows = Math.ceil(surface.height / tileH) + 1;
	  for (let r = 0; r < rows; r++) {
	    for (let c = -1; c < cols; c++) {
	      const k = (((r * cols + c + r * 2) % n) + n) % n;
	      const fig = spec.figures[k];
	      const x = c * tileW + (r % 2) * (tileW / 2) - SKEW * tileH * 0.5;
	      const y = r * tileH;
	      const h = tileH - gap;
	      const w = tileW - gap;
	      const quad = [
	        { x: (x + SKEW * h) * dpr, y: y * dpr },
	        { x: (x + w + SKEW * h) * dpr, y: y * dpr },
	        { x: (x + w) * dpr, y: (y + h) * dpr },
	        { x: x * dpr, y: (y + h) * dpr },
	      ];
	      const tone = spec.ink === 'dark' ? mix(fig.color, spec.paper, 0.72) : mix(fig.color, spec.paper, 0.7);
	      raster.fillPolygon(quad, tone, spec.ink === 'dark' ? 0.55 : 0.6);
	      const placement: Placement = {
	        figure: k,
	        anchor: 'foot',
	        x: x + w / 2 + SKEW * h * 0.3,
	        y: y + h * 0.94,
	        height: h * 0.78,
	        maxWidth: w * 0.92,
	        rotation: 0,
	        fade: 0.3,
	        layer: 0,
	        ring: false,
	      };
	      drawHalftoneFigure(raster, resolveFrame(placement, fig.plate, dpr), { ink: spec.ink, paper: spec.paper, dpr, alpha: 0.7, owner: k + 1 });
	    }
	  }
	}

// ---- plate-source.ts ----

	/**
	 * Where a plate comes from. `3d` plates are baked offline from the 3D figures
	 * (scripts/backgrounds/bake-plates.mjs); `2d` plates are baked from Pokémon HOME renders for the
	 * species without a 3D figure (scripts/backgrounds/bake-home.mjs). Both land in one manifest.
	 */
	export type PlateKind = '3d' | '2d';

	export interface PlateEntry {
	  /** Species id: the lowercase alphanumeric form of the species name (`toID`). */
	  id: string;
	  species: string;
	  dexId: number;
	  form: string;
	  types: string[];
	  /** Path relative to the manifest. */
	  file: string;
	  width: number;
	  height: number;
	  focus: Point;
	  /** Where this plate was baked from; absent in manifests written before 2D plates existed (read as the manifest's `kind`). */
	  source?: PlateKind;
	}

	export interface PlateManifest {
	  version: 1;
	  /** The primary source ('3d'); each entry's `source` says where that plate came from. */
	  kind: PlateKind;
	  generatedAt: string;
	  plates: PlateEntry[];
	}

	export interface DecodedImage {
	  width: number;
	  height: number;
	  data: Uint8ClampedArray;
	}

	export interface PlateSource {
	  readonly kind: PlateKind;
	  entry(species: string): PlateEntry | null;
	  load(species: string): Promise<Plate | null>;
	}

	export function toID(text: string): string {
	  return text.toLowerCase().replace(/[^a-z0-9]+/g, '');
	}

	export function isPlateManifest(value: unknown): value is PlateManifest {
	  if (!value || typeof value !== 'object') return false;
	  const m = value as Partial<PlateManifest>;
	  return m.version === 1 && (m.kind === '3d' || m.kind === '2d') && Array.isArray(m.plates);
	}

	/**
	 * A plate source backed by a baked manifest. `decode` turns a URL into RGBA pixels and is supplied
	 * by the host (a canvas in the browser, sharp in Node), which keeps this module free of DOM APIs.
	 */
	export function createManifestPlateSource(options: { manifest: PlateManifest; baseUrl: string; decode: (url: string) => Promise<DecodedImage> }): PlateSource {
	  const byId = new Map(options.manifest.plates.map((p) => [p.id, p]));
	  const cache = new Map<string, Promise<Plate | null>>();
	  const base = options.baseUrl.replace(/\/+$/, '');
	  return {
	    kind: options.manifest.kind,
	    entry: (species) => byId.get(toID(species)) ?? null,
	    load(species) {
	      const e = byId.get(toID(species));
	      if (!e) return Promise.resolve(null);
	      let p = cache.get(e.id);
	      if (!p) {
	        p = options.decode(`${base}/${e.file}`).then((img) => ({ width: img.width, height: img.height, data: img.data, focus: { x: (e.focus.x * img.width) / e.width, y: (e.focus.y * img.height) / e.height } }));
	        p.catch(() => cache.delete(e.id));
	        cache.set(e.id, p);
	      }
	      return p;
	    },
	  };
	}

	/** Tries each source in order (the first that has the species wins). */
	export function chainPlateSources(...sources: PlateSource[]): Pick<PlateSource, 'entry' | 'load'> {
	  return {
	    entry: (species) => {
	      for (const s of sources) {
	        const e = s.entry(species);
	        if (e) return e;
	      }
	      return null;
	    },
	    async load(species) {
	      for (const s of sources) if (s.entry(species)) return s.load(species);
	      return null;
	    },
	  };
	}

// ---- compose.ts ----

	export interface ComposeOptions {
	  /** Record which figure owns each pixel (for `measureVisibility`). */
	  trackOwner?: boolean;
	}

	export interface ComposeResult {
	  raster: Raster;
	  frames: FigureFrame[];
	  family: Family;
	}

	export class BackgroundSpecError extends Error {}

	function assertSurface(s: Surface): void {
	  if (!(s.width > 0 && s.height > 0 && s.dpr > 0)) throw new BackgroundSpecError('surface needs a positive size and dpr');
	  if (!(s.zone.w > 0 && s.zone.h > 0)) throw new BackgroundSpecError('surface zone must not be empty');
	}

	/**
	 * Composes a background into a transparent RGBA raster of `width * dpr` by `height * dpr`. The
	 * host paints its own ground (cream or dark) under it.
	 */
	export function composeBackground(spec: BackgroundSpec, surface: Surface, options: ComposeOptions = {}): ComposeResult {
	  assertSurface(surface);
	  const dpr = surface.dpr;
	  const raster = new Raster(surface.width * dpr, surface.height * dpr, options.trackOwner);
	  const clip = surface.clip ?? { x: 0, y: 0, w: surface.width, h: surface.height };
	  raster.clip = { x: clip.x * dpr, y: clip.y * dpr, w: clip.w * dpr, h: clip.h * dpr };
	  const family = surfaceFamily(surface);
	  if (spec.figures.length > MAX_FIGURES) throw new BackgroundSpecError(`at most ${MAX_FIGURES} figures`);
	  if (spec.kind === 'pattern') {
	    drawPattern(raster, spec, surface);
	    return { raster, frames: [], family };
	  }
	  return { raster, frames: drawHalftone(raster, spec, surface), family };
	}

	function drawHalftone(raster: Raster, spec: HalftoneSpec, surface: Surface): FigureFrame[] {
	  const n = spec.figures.length;
	  if (n < 1) throw new BackgroundSpecError('the halftone background needs at least one figure');
	  for (const e of spec.effects) if (!EFFECTS.includes(e)) throw new BackgroundSpecError(`unknown effect ${String(e)}`);
	  const dpr = surface.dpr;
	  const effects = new Set(spec.effects);
	  const laid = layoutFigures(spec.arrangement, spec.arrangement === 'single' ? 1 : n, surface);
	  const placements = settleHeads(laid, spec.figures.map((f) => f.plate), surface);
	  const frames = placements.map((p) => resolveFrame(p, spec.figures[p.figure].plate, dpr));
	  const lead = frames.find((f) => f.placement.figure === 0) ?? frames[frames.length - 1];
	  const leadColor = spec.figures[lead.placement.figure].color;
	  const c = raster.clip;
	  const reach = Math.hypot(c.w, c.h);

	  if (effects.has('rays')) drawRays(raster, lead.head, reach, leadColor, spec.ink, spec.paper, dpr);
	  if (effects.has('focus')) drawFocusLines(raster, lead.head, Math.max(lead.h, lead.w) * 0.42, reach * 1.1, leadColor, spec.ink, spec.paper, dpr);

	  for (const f of frames) {
	    const i = f.placement.figure;
	    const color = spec.figures[i].color;
	    if (f.placement.card) {
	      const q = f.placement.card.map((p) => ({ x: p.x * dpr, y: p.y * dpr })) as unknown as typeof f.placement.card;
	      drawCard(raster, q, color, spec.ink, spec.paper, dpr, 101 + i * 17, i + 1);
	    }
	    if (effects.has('rings') && f.placement.ring) drawRings(raster, f.head, Math.max(f.w, f.h) * (i === 0 ? 0.62 : 0.55), color, spec.ink, spec.paper, dpr);
	    if (effects.has('offset')) {
	      const k = Math.max(6, (f.h / dpr) * 0.03) * dpr;
	      const tint = spec.ink === 'dark' ? complement(color) : mix(complement(color), [0, 0, 0], 0.1);
	      drawHalftoneFigure(raster, f, { ink: spec.ink, paper: spec.paper, dpr, plateTint: tint, shift: { x: k, y: k * 0.62 } });
	    }
	    drawHalftoneFigure(raster, f, { ink: spec.ink, paper: spec.paper, dpr, owner: i + 1 });
	  }
	  return frames;
	}

// ---- visibility.ts ----

	export interface FigureVisibility {
	  figure: number;
	  /**
	   * Share of the head (a disc around the plate focus) that ends up on screen and in front of the other
	   * figures. A covered rect is a see-through plate, so a head under one counts as seen.
	   */
	  head: number;
	  /** Share of the head that is seen in the open: as `head`, and outside every covered rect. */
	  open: number;
	  /** Share of the head that is inside the clip at all, ignoring other figures and covered areas. */
	  onCanvas: number;
	}

	function inRect(r: Rect, x: number, y: number): boolean {
	  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
	}

	/**
	 * Measures how much of each figure's head stays visible: on the raster, inside the clip and not
	 * overdrawn by a later figure (`head`), and of that, outside every `covered` rect (`open`). Needs
	 * `trackOwner` on compose.
	 */
	export function measureVisibility(result: ComposeResult, surface: Surface): FigureVisibility[] {
	  const owner = result.raster.owner;
	  if (!owner) throw new Error('compose with trackOwner to measure visibility');
	  const dpr = surface.dpr;
	  const r = result.raster;
	  const covered = (surface.covered ?? []).map((c) => ({ x: c.x * dpr, y: c.y * dpr, w: c.w * dpr, h: c.h * dpr }));
	  return result.frames.map((f) => {
	    const radius = f.h * HEAD_RADIUS;
	    const step = Math.max(1, radius / 14);
	    let total = 0;
	    let shown = 0;
	    let open = 0;
	    let inside = 0;
	    for (let dy = -radius; dy <= radius; dy += step) {
	      for (let dx = -radius; dx <= radius; dx += step) {
	        if (dx * dx + dy * dy > radius * radius) continue;
	        const x = f.head.x + dx;
	        const y = f.head.y + dy;
	        const q = rasterToPlate(f, x, y);
	        if (plateAlpha(f.plate, q.x, q.y) < 0.5) continue;
	        total++;
	        if (!inRect(r.clip, x, y) || x < 0 || y < 0 || x >= r.width || y >= r.height) continue;
	        inside++;
	        if (owner[Math.floor(y) * r.width + Math.floor(x)] !== f.placement.figure + 1) continue;
	        shown++;
	        if (!covered.some((c) => inRect(c, x, y))) open++;
	      }
	    }
	    return { figure: f.placement.figure, head: total ? shown / total : 0, open: total ? open / total : 0, onCanvas: total ? inside / total : 0 };
	  });
	}

	export interface FigureSpread {
	  /**
	   * How many of the zone's three columns (left, middle, right thirds) hold a head centre. A head within
	   * 4 % of the width of a column boundary counts for both columns it straddles.
	   */
	  columns: number;
	  /** How many of the zone's two rows (top and bottom halves) hold a head centre. */
	  rows: number;
	  /** The widest horizontal stretch of the zone with no head centre, between two heads or a head and a side, as a share of the zone width. */
	  largestGap: number;
	}

	const COLUMN_SLACK = 0.04;

	/** Where the heads sit over the zone, to catch a layout that piles the figures into one spot. */
	export function measureSpread(heads: readonly Point[], zone: Rect): FigureSpread {
	  const cols = new Set<number>();
	  const rows = new Set<number>();
	  const xs: number[] = [];
	  for (const h of heads) {
	    const u = Math.min(1, Math.max(0, (h.x - zone.x) / zone.w));
	    const v = Math.min(1, Math.max(0, (h.y - zone.y) / zone.h));
	    for (const c of [0, 1, 2]) if (u >= c / 3 - COLUMN_SLACK && u <= (c + 1) / 3 + COLUMN_SLACK) cols.add(c);
	    rows.add(Math.min(1, Math.floor(v * 2)));
	    xs.push(u);
	  }
	  xs.sort((a, b) => a - b);
	  let largestGap = xs.length ? Math.max(xs[0], 1 - xs[xs.length - 1]) : 1;
	  for (let i = 1; i < xs.length; i++) largestGap = Math.max(largestGap, xs[i] - xs[i - 1]);
	  return { columns: cols.size, rows: rows.size, largestGap };
	}

	/** The head centres of a composed background, in CSS pixels. */
	export function headCentres(result: ComposeResult, surface: Surface): Point[] {
	  return result.frames.map((f) => ({ x: f.head.x / surface.dpr, y: f.head.y / surface.dpr }));
	}
}
