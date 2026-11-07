// The desktop app's file state: what counts as an unsaved change
import { beforeEach, describe, expect, test } from "bun:test";
import { store } from "../engine/store";
import { formulaEngine } from "../engine/formulas";
import { addSheet } from "../engine/sheetOps";
import { chartStore } from "../charts/chartStore";
import {
  filePath,
  isBlank,
  isDirty,
  startUntitled,
  workbookIdForFile,
} from "../desktopFile";

beforeEach(async () => {
  await formulaEngine.initialize();
  store.reset();
  chartStore.clearCharts();
  formulaEngine.loadWorkbook();
  startUntitled();
});

describe("unsaved changes", () => {
  test("a new workbook starts blank and clean", () => {
    expect(filePath()).toBeNull();
    expect(isDirty()).toBe(false);
    expect(isBlank()).toBe(true);
  });

  test("edits and new tabs are changes", () => {
    store.setCell(0, 0, 42);
    expect(isDirty()).toBe(true);
    expect(isBlank()).toBe(false);
    startUntitled();
    addSheet("Notes");
    expect(isDirty()).toBe(true);
  });

  test("switching tabs and recalculating are not", () => {
    addSheet("Notes");
    startUntitled();
    store.setActiveSheet(store.getWorkbook().sheets[0].id);
    formulaEngine.loadWorkbook();
    expect(isDirty()).toBe(false);
  });

  test("a new chart is a change", () => {
    chartStore.addChart({ id: "c1" } as any);
    expect(isDirty()).toBe(true);
  });

  test("starting from a workbook kept elsewhere (vault) never asks", () => {
    startUntitled(true);
    store.setCell(0, 0, 1);
    expect(isDirty()).toBe(false);
  });
});

test("each file has its own stable working-copy id", () => {
  const a = workbookIdForFile("/home/ann/Budget.xlsx");
  expect(a).toBe(workbookIdForFile("/home/ann/Budget.xlsx"));
  expect(a).not.toBe(workbookIdForFile("/home/ann/Budget2.xlsx"));
  expect(a).toMatch(/^wb_file_[0-9a-z]+$/);
});
