/**
 * Pixel work for the document scanner: find the page in a photo, flatten it
 * (perspective correction) and clean it up so it reads like a scan. Plain
 * functions over RGBA buffers, so they run (and are tested) without a DOM.
 */

/** An RGBA image, laid out like the browser's ImageData. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** A point as a fraction of the photo's width and height (0 to 1). */
export interface Point {
  x: number;
  y: number;
}

/** The page's corners: top left, top right, bottom right, bottom left. */
export type Quad = [Point, Point, Point, Point];

/**
 * How the page is cleaned up. "color" and "gray" even out shadows and whiten
 * the paper, "bw" turns it into black ink on white, "original" keeps the
 * photo's colours as they are.
 */
export type ScanFilter = "color" | "gray" | "bw" | "original";

export const FULL_QUAD: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/** A little in from the edges: the guess when no page stands out. */
export const INSET_QUAD: Quad = [
  { x: 0.08, y: 0.08 },
  { x: 0.92, y: 0.08 },
  { x: 0.92, y: 0.92 },
  { x: 0.08, y: 0.92 },
];

export function createPixels(width: number, height: number): Pixels {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/** Perceived brightness of each pixel, 0 to 255. */
export function luminance(p: Pixels): Float32Array {
  const out = new Float32Array(p.width * p.height);
  const d = p.data;
  for (let i = 0, j = 0; i < out.length; i++, j += 4)
    out[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  return out;
}

// ---- Finding the page ----

/**
 * Guess where the page is. Paper is usually the large bright shape in the
 * photo, so: shrink the photo, split bright from dark (Otsu's threshold),
 * keep the biggest bright patch and take its outermost corners. When nothing
 * page-like stands out it falls back to a frame a little in from the edges.
 */
export function detectQuad(p: Pixels): Quad {
  const scale = Math.min(1, 200 / Math.max(p.width, p.height));
  const w = Math.max(1, Math.round(p.width * scale));
  const h = Math.max(1, Math.round(p.height * scale));
  const full = luminance(p);
  let g = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sx = Math.min(p.width - 1, Math.floor((x + 0.5) / scale));
      const sy = Math.min(p.height - 1, Math.floor((y + 0.5) / scale));
      g[y * w + x] = full[sy * p.width + sx];
    }
  g = boxBlur(boxBlur(g, w, h, 1), w, h, 1);

  const threshold = otsu(g);
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) mask[i] = g[i] > threshold ? 1 : 0;

  const component = largestComponent(mask, w, h);
  const total = w * h;
  if (
    !component ||
    component.size < total * 0.12 ||
    component.size > total * 0.97
  )
    return INSET_QUAD;

  // The outermost pixels along the diagonals are the corners
  let tl = Infinity,
    br = -Infinity,
    tr = -Infinity,
    bl = Infinity;
  const corners = [0, 0, 0, 0];
  for (const i of component.pixels) {
    const x = i % w;
    const y = (i - x) / w;
    if (x + y < tl) ((tl = x + y), (corners[0] = i));
    if (x - y > tr) ((tr = x - y), (corners[1] = i));
    if (x + y > br) ((br = x + y), (corners[2] = i));
    if (x - y < bl) ((bl = x - y), (corners[3] = i));
  }
  const quad = corners.map((i) => {
    const x = i % w;
    const y = (i - x) / w;
    // Pixel edges, not centres, so a page that fills the frame reaches 0 and 1
    return {
      x: Math.min(1, Math.max(0, (x + (x > w / 2 ? 1 : 0)) / w)),
      y: Math.min(1, Math.max(0, (y + (y > h / 2 ? 1 : 0)) / h)),
    };
  }) as Quad;
  return isUsableQuad(quad) ? quad : INSET_QUAD;
}

/** Convex, in order, and big enough to be a page. */
export function isUsableQuad(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return sign > 0 && quadArea(q) > 0.05;
}

function quadArea(q: Quad): number {
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = q[i];
    const n = q[(i + 1) % 4];
    a += p.x * n.y - n.x * p.y;
  }
  return Math.abs(a) / 2;
}

function otsu(values: Float32Array): number {
  const hist = new Float64Array(256);
  for (const v of values) hist[Math.max(0, Math.min(255, Math.round(v)))]++;
  const total = values.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0,
    weightB = 0,
    best = 0,
    threshold = 127;
  for (let t = 0; t < 256; t++) {
    weightB += hist[t];
    if (!weightB) continue;
    const weightF = total - weightB;
    if (!weightF) break;
    sumB += t * hist[t];
    const meanB = sumB / weightB;
    const meanF = (sum - sumB) / weightF;
    const between = weightB * weightF * (meanB - meanF) ** 2;
    if (between > best) ((best = between), (threshold = t));
  }
  return threshold;
}

function largestComponent(
  mask: Uint8Array,
  w: number,
  h: number,
): { size: number; pixels: Int32Array } | null {
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let best: Int32Array | null = null;
  let next = 1;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start]) continue;
    const id = next++;
    let top = 0;
    let count = 0;
    const members: number[] = [];
    stack[top++] = start;
    label[start] = id;
    while (top) {
      const i = stack[--top];
      members.push(i);
      count++;
      const x = i % w;
      const neighbours = [
        x > 0 ? i - 1 : -1,
        x < w - 1 ? i + 1 : -1,
        i - w,
        i + w,
      ];
      for (const n of neighbours) {
        if (n < 0 || n >= mask.length || !mask[n] || label[n]) continue;
        label[n] = id;
        stack[top++] = n;
      }
    }
    if (!best || count > best.length) best = Int32Array.from(members);
  }
  return best ? { size: best.length, pixels: best } : null;
}

/** Box blur, separable, radius r, edges clamped. */
function boxBlur(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++)
        s += src[y * w + Math.min(w - 1, Math.max(0, x + k))];
      tmp[y * w + x] = s / n;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++)
        s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x];
      out[y * w + x] = s / n;
    }
  return out;
}

// ---- Flattening the page ----

/**
 * The size the flattened page comes out at. A page photographed at an angle
 * looks shorter than it is, so the real width-to-height ratio is worked out
 * from the perspective (Zhang & He, "Whiteboard scanning and image
 * enhancement", 2007), falling back to the edge lengths when the photo was
 * taken square on. The longer side is the longest edge, shrunk to fit maxSide.
 */
export function flattenedSize(
  quad: Quad,
  srcWidth: number,
  srcHeight: number,
  maxSide: number,
): { width: number; height: number } {
  const px = quad.map((q) => ({ x: q.x * srcWidth, y: q.y * srcHeight }));
  const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const w = Math.max(dist(px[0], px[1]), dist(px[3], px[2]));
  const h = Math.max(dist(px[0], px[3]), dist(px[1], px[2]));
  const ratio = trueAspect(px, srcWidth, srcHeight) ?? w / h;
  const long = Math.max(w, h);
  const [ow, oh] = ratio >= 1 ? [long, long / ratio] : [long * ratio, long];
  const scale = Math.min(1, maxSide / long);
  return {
    width: Math.max(1, Math.round(ow * scale)),
    height: Math.max(1, Math.round(oh * scale)),
  };
}

type Vec3 = [number, number, number];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Width / height of the real rectangle behind the four corners (in pixels:
 * top left, top right, bottom right, bottom left), assuming the camera's
 * centre is the photo's centre. Null when the sides are about parallel
 * (no perspective to undo) or the numbers don't add up.
 */
export function trueAspect(
  px: Point[],
  srcWidth: number,
  srcHeight: number,
): number | null {
  const c = (p: Point): Vec3 => [p.x - srcWidth / 2, p.y - srcHeight / 2, 1];
  const m1 = c(px[0]);
  const m2 = c(px[1]);
  const m3 = c(px[3]);
  const m4 = c(px[2]);
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3);
  const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]) as Vec3;
  const n3 = m3.map((v, i) => k3 * v - m1[i]) as Vec3;
  if (![k2, k3, ...n2, ...n3].every(Number.isFinite)) return null;
  const tilt = Math.abs(n2[2]) + Math.abs(n3[2]);
  if (Math.abs(n2[2] * n3[2]) < 1e-6 || tilt < 1e-3) return null;
  const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
  if (!(f2 > 0)) return null;
  const ratio = Math.sqrt(
    (n2[0] ** 2 + n2[1] ** 2 + f2 * n2[2] ** 2) /
      (n3[0] ** 2 + n3[1] ** 2 + f2 * n3[2] ** 2),
  );
  // A focal length way off what phones have means the guess is noise
  const f = Math.sqrt(f2) / Math.max(srcWidth, srcHeight);
  if (!Number.isFinite(ratio) || ratio <= 0 || f < 0.3 || f > 5) return null;
  return ratio;
}

/**
 * The projective transform taking the rectangle 0..w × 0..h onto the four
 * points (top left, top right, bottom right, bottom left), as the 8
 * coefficients a..h of x' = (ax + by + c) / (gx + hy + 1), y' = (dx + ey + f) / (gx + hy + 1).
 */
export function homography(w: number, h: number, to: Point[]): number[] {
  const from = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  return solve(A, b);
}

/** Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const m = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    const div = m[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / div;
      if (!f) continue;
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[n] / (row[i] || 1e-12));
}

/** Cut the page out of the photo and straighten it into a rectangle. */
export function flatten(src: Pixels, quad: Quad, maxSide: number): Pixels {
  const { width, height } = flattenedSize(quad, src.width, src.height, maxSide);
  const to = quad.map((q) => ({ x: q.x * src.width, y: q.y * src.height }));
  const [a, b, c, d, e, f, g, h] = homography(width, height, to);
  const out = createPixels(width, height);
  const s = src.data;
  const o = out.data;
  const sw = src.width;
  const maxX = src.width - 1;
  const maxY = src.height - 1;
  for (let y = 0; y < height; y++) {
    const yc = y + 0.5;
    for (let x = 0; x < width; x++) {
      const xc = x + 0.5;
      const z = g * xc + h * yc + 1;
      // Sample at pixel centres, bilinear
      const u = Math.min(maxX, Math.max(0, (a * xc + b * yc + c) / z - 0.5));
      const v = Math.min(maxY, Math.max(0, (d * xc + e * yc + f) / z - 0.5));
      const x0 = Math.floor(u);
      const y0 = Math.floor(v);
      const x1 = Math.min(maxX, x0 + 1);
      const y1 = Math.min(maxY, y0 + 1);
      const fx = u - x0;
      const fy = v - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const oi = (y * width + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const top = s[i00 + ch] + (s[i10 + ch] - s[i00 + ch]) * fx;
        const bottom = s[i01 + ch] + (s[i11 + ch] - s[i01 + ch]) * fx;
        o[oi + ch] = top + (bottom - top) * fy;
      }
      o[oi + 3] = 255;
    }
  }
  return out;
}

/** Turn the image a quarter turn clockwise, `turns` times. */
export function rotate(src: Pixels, turns: number): Pixels {
  const t = ((turns % 4) + 4) % 4;
  if (t === 0) return src;
  const { width: w, height: h } = src;
  const out = t === 2 ? createPixels(w, h) : createPixels(h, w);
  const s = src.data;
  const o = out.data;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let nx: number, ny: number;
      if (t === 1) ((nx = h - 1 - y), (ny = x));
      else if (t === 2) ((nx = w - 1 - x), (ny = h - 1 - y));
      else ((nx = y), (ny = w - 1 - x));
      const si = (y * w + x) * 4;
      const oi = (ny * out.width + nx) * 4;
      o[oi] = s[si];
      o[oi + 1] = s[si + 1];
      o[oi + 2] = s[si + 2];
      o[oi + 3] = s[si + 3];
    }
  return out;
}

// ---- Cleaning up ----

/**
 * How bright the paper is around each pixel: the brightest value in each
 * block (which skips over the ink), smoothed and stretched back to full size.
 * Dividing by it evens out shadows and uneven light.
 */
function paperBrightness(
  lum: Float32Array,
  w: number,
  h: number,
): Float32Array {
  const block = Math.max(8, Math.round(Math.max(w, h) / 40));
  const gw = Math.ceil(w / block);
  const gh = Math.ceil(h / block);
  let grid = new Float32Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const gy = Math.floor(y / block);
    for (let x = 0; x < w; x++) {
      const gi = gy * gw + Math.floor(x / block);
      const v = lum[y * w + x];
      if (v > grid[gi]) grid[gi] = v;
    }
  }
  grid = boxBlur(grid, gw, gh, 1);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(gh - 1, Math.max(0, (y + 0.5) / block - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(gh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(gw - 1, Math.max(0, (x + 0.5) / block - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(gw - 1, x0 + 1);
      const tx = fx - x0;
      const top = grid[y0 * gw + x0] * (1 - tx) + grid[y0 * gw + x1] * tx;
      const bottom = grid[y1 * gw + x0] * (1 - tx) + grid[y1 * gw + x1] * tx;
      out[y * w + x] = Math.max(24, top * (1 - ty) + bottom * ty);
    }
  }
  return out;
}

/** The value below which `fraction` of the samples fall. */
function percentile(values: Float32Array, fraction: number): number {
  const hist = new Uint32Array(256);
  for (const v of values) hist[Math.max(0, Math.min(255, Math.round(v)))]++;
  let target = values.length * fraction;
  for (let i = 0; i < 256; i++) {
    target -= hist[i];
    if (target <= 0) return i;
  }
  return 255;
}

/** Apply a clean-up filter. Returns a new image; the input is left as is. */
export function enhance(src: Pixels, filter: ScanFilter): Pixels {
  const { width: w, height: h } = src;
  const out = createPixels(w, h);
  out.data.set(src.data);
  if (filter === "original") return out;

  const lum = luminance(src);
  const paper = paperBrightness(lum, w, h);
  const flat = new Float32Array(lum.length);
  for (let i = 0; i < lum.length; i++)
    flat[i] = Math.min(255, (lum[i] * 255) / paper[i]);

  // Stretch so the darkest ink is black and the paper is white
  const black = Math.min(140, percentile(flat, 0.01));
  const white = 235;
  const range = Math.max(1, white - black);
  const level = (v: number) => ((v - black) * 255) / range;
  const d = out.data;

  if (filter === "bw") {
    const cut = black + 0.72 * (255 - black);
    for (let i = 0, j = 0; i < flat.length; i++, j += 4) {
      const v = flat[i] < cut ? 0 : 255;
      d[j] = d[j + 1] = d[j + 2] = v;
    }
  } else if (filter === "gray") {
    for (let i = 0, j = 0; i < flat.length; i++, j += 4)
      d[j] = d[j + 1] = d[j + 2] = level(flat[i]);
  } else {
    // Each channel against its own paper, which also takes out the warm or
    // blue cast of indoor light
    const s = src.data;
    for (let ch = 0; ch < 3; ch++) {
      const channel = new Float32Array(lum.length);
      for (let i = 0, j = ch; i < channel.length; i++, j += 4)
        channel[i] = s[j];
      const paperCh = paperBrightness(channel, w, h);
      for (let i = 0, j = ch; i < channel.length; i++, j += 4)
        d[j] = level(Math.min(255, (channel[i] * 255) / paperCh[i]));
    }
  }
  return out;
}

/** Shrink to fit within maxSide (box average), or return it as is. */
export function downscale(src: Pixels, maxSide: number): Pixels {
  const scale = maxSide / Math.max(src.width, src.height);
  if (scale >= 1) return src;
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const out = createPixels(w, h);
  const s = src.data;
  const o = out.data;
  for (let y = 0; y < h; y++) {
    const sy0 = Math.floor(y / scale);
    const sy1 = Math.max(
      sy0 + 1,
      Math.min(src.height, Math.floor((y + 1) / scale)),
    );
    for (let x = 0; x < w; x++) {
      const sx0 = Math.floor(x / scale);
      const sx1 = Math.max(
        sx0 + 1,
        Math.min(src.width, Math.floor((x + 1) / scale)),
      );
      let r = 0,
        g = 0,
        b = 0,
        n = 0;
      for (let yy = sy0; yy < sy1; yy++)
        for (let xx = sx0; xx < sx1; xx++) {
          const i = (yy * src.width + xx) * 4;
          r += s[i];
          g += s[i + 1];
          b += s[i + 2];
          n++;
        }
      const oi = (y * w + x) * 4;
      o[oi] = r / n;
      o[oi + 1] = g / n;
      o[oi + 2] = b / n;
      o[oi + 3] = 255;
    }
  }
  return out;
}
