import { describe, expect, test } from "bun:test";
import {
  type Axis,
  boundaryAt,
  freezeCountAt,
  frozenEdge,
  indexAt,
  screenSpan,
  screenStart,
  scrollToReveal,
  visibleScrollRange,
} from "../engine/viewport";

// Rows of 20px under a 24px header; row 3 is hidden by a filter
const axis = (frozen: number, scroll: number): Axis => ({
  header: 24,
  frozen,
  scroll,
  size: (i) => (i === 3 ? 0 : 20),
  max: 1000,
});

describe("frozen panes", () => {
  test("frozen rows don't scroll, the rest do", () => {
    const a = axis(2, 100);
    expect(frozenEdge(a)).toBe(64);
    expect(screenStart(a, 0)).toBe(24);
    expect(screenStart(a, 1)).toBe(44);
    // Row 8 sits at 24 + 7 * 20 = 164 unscrolled (row 3 is hidden)
    expect(screenStart(a, 8)).toBe(64);
  });

  test("hit-testing respects the frozen part", () => {
    const a = axis(2, 100);
    expect(indexAt(a, 30)).toBe(0);
    expect(indexAt(a, 50)).toBe(1);
    expect(indexAt(a, 70)).toBe(8);
  });

  test("hidden rows are never hit", () => {
    const a = axis(0, 0);
    // Rows 0-2 cover 24..84, row 3 is hidden, row 4 starts at 84
    expect(indexAt(a, 85)).toBe(4);
  });

  test("a scrolled span is clipped at the frozen edge", () => {
    const a = axis(2, 110);
    // Row 8 starts 10px under the frozen rows
    expect(screenSpan(a, 8, 8)).toEqual({ start: 64, end: 74 });
    // Fully scrolled away
    expect(screenSpan(a, 4, 4)).toBeNull();
    // A range from a frozen row into scrolled rows covers both
    expect(screenSpan(a, 1, 9)).toEqual({ start: 44, end: 94 });
  });

  test("the visible scrolling rows start after the frozen ones", () => {
    const a = axis(2, 100);
    const { first, last } = visibleScrollRange(a, 200);
    expect(first).toBe(8);
    expect(last).toBeGreaterThanOrEqual(14);
  });

  test("scrolling reveals rows below the frozen part", () => {
    const a = axis(2, 0);
    // Row 20 ends at 24 + 19 * 20 + 20 = 424; viewport 300px tall
    expect(scrollToReveal(a, 20, 300)).toBe(124);
    // Frozen rows never need scrolling
    expect(scrollToReveal(axis(2, 50), 1, 300)).toBe(50);
    // Scrolled past: scroll back so row 5 (at 104, hidden row 3 takes no
    // space) sits right under the frozen part
    expect(scrollToReveal(axis(2, 200), 5, 300)).toBe(40);
  });

  test("resize handles are found on visible boundaries only", () => {
    const a = axis(0, 0);
    expect(boundaryAt(a, 44)).toBe(0);
    expect(boundaryAt(a, 84)).toBe(2);
    expect(boundaryAt(a, 54)).toBeNull();
  });

  test("dragging the freeze bar snaps to the nearest boundary", () => {
    expect(freezeCountAt(axis(0, 0), 26)).toBe(0);
    expect(freezeCountAt(axis(0, 0), 47)).toBe(1);
    expect(freezeCountAt(axis(0, 0), 60)).toBe(2);
    // With 1 frozen and the rest scrolled by 40px, the next visible boundary
    // is row 4's end (2 rows scrolled away plus hidden row 3)
    expect(freezeCountAt(axis(1, 40), 66)).toBe(5);
  });
});
