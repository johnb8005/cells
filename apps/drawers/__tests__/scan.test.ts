import { describe, expect, test } from "bun:test";
import {
  createPixels,
  detectQuad,
  enhance,
  flatten,
  flattenedSize,
  homography,
  INSET_QUAD,
  isUsableQuad,
  luminance,
  rotate,
  type Pixels,
  type Quad,
} from "../scan/scanImage";
import { buildPdf } from "../scan/scanPdf";

function fill(
  p: Pixels,
  f: (x: number, y: number) => [number, number, number],
) {
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      const [r, g, b] = f(x, y);
      const i = (y * p.width + x) * 4;
      p.data[i] = r;
      p.data[i + 1] = g;
      p.data[i + 2] = b;
      p.data[i + 3] = 255;
    }
  return p;
}

/** A point inside the triangle-split quad (pixels). */
function inside(q: { x: number; y: number }[], x: number, y: number) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x));
    if (!c) continue;
    if (!sign) sign = c;
    else if (c !== sign) return false;
  }
  return true;
}

// A tilted sheet of paper on a dark table, as a phone would see it
const PAGE = [
  { x: 70, y: 40 },
  { x: 330, y: 60 },
  { x: 350, y: 460 },
  { x: 50, y: 440 },
];
function photo(): Pixels {
  return fill(createPixels(400, 500), (x, y) =>
    inside(PAGE, x, y) ? [235, 232, 225] : [60, 45, 30],
  );
}

describe("finding the page", () => {
  test("finds the corners of a sheet on a dark table", () => {
    const quad = detectQuad(photo());
    const px = quad.map((q) => ({ x: q.x * 400, y: q.y * 500 }));
    px.forEach((p, i) => {
      expect(Math.abs(p.x - PAGE[i].x)).toBeLessThan(8);
      expect(Math.abs(p.y - PAGE[i].y)).toBeLessThan(8);
    });
  });

  test("falls back to an inset frame when nothing stands out", () => {
    const flat = fill(createPixels(120, 160), () => [128, 128, 128]);
    expect(detectQuad(flat)).toEqual(INSET_QUAD);
  });

  test("rejects crossed or tiny corner sets", () => {
    const crossed: Quad = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ];
    expect(isUsableQuad(crossed)).toBe(false);
    expect(isUsableQuad(INSET_QUAD)).toBe(true);
  });
});

describe("flattening", () => {
  test("the homography lands each corner where it should", () => {
    const to = [
      { x: 10, y: 20 },
      { x: 300, y: 5 },
      { x: 320, y: 400 },
      { x: 0, y: 380 },
    ];
    const [a, b, c, d, e, f, g, h] = homography(200, 300, to);
    const map = (x: number, y: number) => {
      const z = g * x + h * y + 1;
      return { x: (a * x + b * y + c) / z, y: (d * x + e * y + f) / z };
    };
    const corners = [map(0, 0), map(200, 0), map(200, 300), map(0, 300)];
    corners.forEach((p, i) => {
      expect(p.x).toBeCloseTo(to[i].x, 6);
      expect(p.y).toBeCloseTo(to[i].y, 6);
    });
  });

  test("a page shot at an angle comes out at its real shape", () => {
    // An A4 page (1 : 1.414) seen by a camera with a 3000 px focal length,
    // tilted back 35 degrees and turned a little
    const f = 3000;
    const tilt = (35 * Math.PI) / 180;
    const turn = (10 * Math.PI) / 180;
    const project = (x: number, y: number) => {
      // Rotate in the page plane, tilt about the x axis, push away, project
      const rx = x * Math.cos(turn) - y * Math.sin(turn);
      const ry = x * Math.sin(turn) + y * Math.cos(turn);
      const Y = ry * Math.cos(tilt);
      const Z = 1800 + ry * Math.sin(tilt);
      return { x: 1512 + (f * rx) / Z, y: 2016 + (f * Y) / Z };
    };
    const corners = [
      project(-500, -707),
      project(500, -707),
      project(500, 707),
      project(-500, 707),
    ];
    const quad = corners.map((p) => ({ x: p.x / 3024, y: p.y / 4032 })) as Quad;
    const { width, height } = flattenedSize(quad, 3024, 4032, 2000);
    expect(height / width).toBeCloseTo(1.414, 1);
    // Square on, it's the edge lengths
    const square = flattenedSize(INSET_QUAD, 1000, 1414, 2000);
    expect(square.height / square.width).toBeCloseTo(1.414, 2);
  });

  test("the flattened page is all paper, with no table left in it", () => {
    const src = photo();
    const page = flatten(src, detectQuad(src), 300);
    expect(Math.max(page.width, page.height)).toBe(300);
    expect(page.height).toBeGreaterThan(page.width);
    const lum = luminance(page);
    // Allow a pixel of blur along the edge
    let dark = 0;
    for (let y = 2; y < page.height - 2; y++)
      for (let x = 2; x < page.width - 2; x++)
        if (lum[y * page.width + x] < 150) dark++;
    expect(dark).toBe(0);
  });

  test("rotating a quarter turn swaps the sides and moves the pixels", () => {
    const p = fill(createPixels(3, 2), (x, y) => [x * 10 + y, 0, 0]);
    const r = rotate(p, 1);
    expect([r.width, r.height]).toEqual([2, 3]);
    // The top-left pixel ends up top right
    expect(r.data[(0 * 2 + 1) * 4]).toBe(0);
    // The bottom-left pixel ends up top left
    expect(r.data[0]).toBe(1);
    expect(rotate(rotate(rotate(r, 1), 1), 1).data).toEqual(p.data);
  });
});

describe("cleaning up", () => {
  // Paper in a shadow that darkens towards the right, with a dark ink line
  const shaded = () =>
    fill(createPixels(200, 200), (x, y) => {
      const light = 230 - x * 0.6;
      const ink = y >= 98 && y <= 102 ? 0.2 : 1;
      const v = light * ink;
      return [v, v * 0.98, v * 0.95];
    });

  test("evens out the shadow so the paper reads white", () => {
    const out = luminance(enhance(shaded(), "gray"));
    expect(out[50 * 200 + 10]).toBeGreaterThan(245);
    expect(out[50 * 200 + 190]).toBeGreaterThan(245);
    expect(out[100 * 200 + 190]).toBeLessThan(80);
  });

  test("black and white is only black and white", () => {
    const out = enhance(shaded(), "bw");
    const values = new Set<number>();
    for (let i = 0; i < out.data.length; i += 4) values.add(out.data[i]);
    expect([...values].sort((a, b) => a - b)).toEqual([0, 255]);
    expect(out.data[(100 * 200 + 150) * 4]).toBe(0);
    expect(out.data[(20 * 200 + 150) * 4]).toBe(255);
  });

  test("original leaves the colours alone", () => {
    const src = shaded();
    expect(enhance(src, "original").data).toEqual(src.data);
  });
});

describe("the PDF", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  const pdf = buildPdf(
    [
      { jpeg, width: 1000, height: 1414 },
      { jpeg, width: 1414, height: 1000 },
    ],
    { title: "Scan – reçu", date: new Date(Date.UTC(2026, 11, 4, 9, 5, 0)) },
  );
  const text = new TextDecoder("latin1").decode(pdf);

  test("is a PDF with one page per scan", () => {
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("/Count 2");
    expect(text.match(/\/Type \/Page /g)?.length).toBe(2);
    expect(text).toContain("/CreationDate (D:20261204090500Z)");
  });

  test("pages are A4 wide and keep the scan's shape", () => {
    expect(text).toContain("/MediaBox [0 0 595.28 841.73]");
    expect(text).toContain("/MediaBox [0 0 595.28 420.99]");
  });

  test("the cross-reference table points at each object", () => {
    const startxref = Number(text.match(/startxref\n(\d+)/)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
    const lines = text.slice(startxref).split("\n");
    const count = Number(lines[1].split(" ")[1]);
    for (let id = 1; id < count; id++) {
      const offset = Number(lines[2 + id].slice(0, 10));
      expect(text.slice(offset, offset + `${id} 0 obj`.length)).toBe(
        `${id} 0 obj`,
      );
    }
  });

  test("the JPEG goes in untouched, with its length", () => {
    expect(text).toContain(`/Filter /DCTDecode /Length ${jpeg.length}`);
    expect(text).toContain("stream\n\xff\xd8\x01\x02\x03\xff\xd9\nendstream");
  });

  test("refuses an empty scan", () => {
    expect(() => buildPdf([])).toThrow();
  });
});
