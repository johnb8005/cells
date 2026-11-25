import { beforeEach, describe, expect, test } from "bun:test";
import {
  ZOOM_DEFAULT,
  ZOOM_MAX,
  ZOOM_MIN,
  clampZoom,
  fitPage,
  fitWidth,
  parseZoom,
  sliderToZoom,
  zoomIn,
  zoomOut,
  zoomStore,
  zoomToSlider,
} from "../editor/zoom";

describe("zoom levels", () => {
  test("stay within 10% and 500%, in whole percents", () => {
    expect(clampZoom(3)).toBe(ZOOM_MIN);
    expect(clampZoom(900)).toBe(ZOOM_MAX);
    expect(clampZoom(123.6)).toBe(124);
    expect(clampZoom(NaN)).toBe(ZOOM_DEFAULT);
  });

  test("+ and − step to the next multiple of 10, like Word's slider", () => {
    expect(zoomIn(100)).toBe(110);
    expect(zoomIn(104)).toBe(110);
    expect(zoomOut(100)).toBe(90);
    expect(zoomOut(104)).toBe(100);
    expect(zoomIn(ZOOM_MAX)).toBe(ZOOM_MAX);
    expect(zoomOut(ZOOM_MIN)).toBe(ZOOM_MIN);
  });

  test("a typed level can have a % sign and spaces", () => {
    expect(parseZoom("150")).toBe(150);
    expect(parseZoom(" 80 % ")).toBe(80);
    expect(parseZoom("62,5")).toBe(63);
    expect(parseZoom("9000")).toBe(ZOOM_MAX);
    expect(parseZoom("")).toBeNull();
    expect(parseZoom("big")).toBeNull();
    expect(parseZoom("0")).toBeNull();
  });
});

describe("fitting the page", () => {
  // A4 at 100% is 794 × 1123 CSS pixels
  const a4 = { width: 794, height: 1123 };

  test("Page width fills the width available", () => {
    expect(fitWidth(1588, a4.width)).toBe(200);
    expect(fitWidth(1000, a4.width)).toBe(125);
    expect(fitWidth(0, a4.width)).toBe(ZOOM_DEFAULT);
  });

  test("One page fits the whole page, so the height usually decides", () => {
    expect(fitPage({ width: 1600, height: 800 }, a4)).toBe(71);
    expect(fitPage({ width: 400, height: 2000 }, a4)).toBe(50);
  });
});

describe("the slider", () => {
  test("has 100% in the middle, 10% and 500% at the ends", () => {
    expect(zoomToSlider(100)).toBe(50);
    expect(zoomToSlider(ZOOM_MIN)).toBe(0);
    expect(zoomToSlider(ZOOM_MAX)).toBe(100);
    expect(sliderToZoom(50)).toBe(100);
    expect(sliderToZoom(0)).toBe(ZOOM_MIN);
    expect(sliderToZoom(100)).toBe(ZOOM_MAX);
  });

  test("snaps to 100% near the middle and goes back and forth", () => {
    expect(sliderToZoom(51)).toBe(100);
    for (const z of [25, 50, 75, 150, 200, 300])
      expect(sliderToZoom(zoomToSlider(z))).toBe(z);
  });
});

describe("the zoom setting", () => {
  beforeEach(() => {
    localStorage.clear();
    zoomStore.reload();
  });

  test("is remembered in this browser, and 100% is not stored", () => {
    zoomStore.set(150);
    expect(localStorage.getItem("letters-zoom")).toBe("150");
    zoomStore.set(100);
    expect(localStorage.getItem("letters-zoom")).toBeNull();
  });

  test("tells listeners, once per change", () => {
    const seen: number[] = [];
    const stop = zoomStore.subscribe((z) => seen.push(z));
    zoomStore.set(120);
    zoomStore.set(120);
    zoomStore.set(1000);
    stop();
    zoomStore.set(80);
    expect(seen).toEqual([120, ZOOM_MAX]);
  });

  test("reads a saved level back, ignoring nonsense", () => {
    localStorage.setItem("letters-zoom", "75");
    zoomStore.reload();
    expect(zoomStore.get()).toBe(75);
    localStorage.setItem("letters-zoom", "lots");
    zoomStore.reload();
    expect(zoomStore.get()).toBe(ZOOM_DEFAULT);
  });
});
