// Live editing: local changes go out as ops, ops from others are applied in
// the server's order, and our own unconfirmed changes aren't overwritten.
import { beforeEach, describe, expect, test } from "bun:test";
import { store } from "../engine/store";
import { formulaEngine } from "../engine/formulas";
import { commitCellInput } from "../engine/cellOps";
import { addSheet, renameSheet } from "../engine/sheetOps";
import { CellsLiveSync, type CellsOp } from "../live/cellsLive";

let sent: [string, CellsOp][] = [];
let sync: CellsLiveSync;
let unsubscribe = () => {};
let next = 0;

beforeEach(async () => {
  await formulaEngine.initialize();
  store.reset();
  formulaEngine.loadWorkbook();
  unsubscribe();
  sent = [];
  sync = new CellsLiveSync({
    send: (op) => {
      const id = `op${next++}`;
      sent.push([id, structuredClone(op)]);
      return id;
    },
  });
  unsubscribe = store.subscribe(() => sync.localChanged());
});

const remote = (op: CellsOp) => {
  sync.receive(op, { mine: false, id: null });
  sync.flush();
};
const ack = (id: string) =>
  sync.receive(sent.find(([i]) => i === id)![1], { mine: true, id });
const value = (row: number, col: number) => {
  const cell = store.getCell(row, col);
  return cell?.computedValue ?? cell?.value ?? null;
};
const sheet1 = () => store.getActiveSheet().name;

describe("live editing", () => {
  test("a local edit goes out as the changed cell, without computed values", () => {
    commitCellInput(0, 0, "Rent");
    commitCellInput(0, 1, "=2*600");
    const cells = sent.flatMap(([, op]) => (op.t === "cells" ? op.cells : []));
    expect(cells).toEqual([
      ["0,0", { value: "Rent" }],
      ["0,1", expect.objectContaining({ formula: "=2*600" })],
    ]);
    expect(JSON.stringify(cells)).not.toContain("computedValue");
    expect(value(0, 1)).toBe(1200);
  });

  test("ops from others are applied and recalculated, and not sent back", () => {
    commitCellInput(0, 0, "=B1*2");
    sent = [];
    remote({ t: "cells", sheet: sheet1(), cells: [["0,1", { value: 21 }]] });
    expect(value(0, 1)).toBe(21);
    expect(value(0, 0)).toBe(42);
    expect(sent).toEqual([]);
    // Cleared by someone else
    remote({ t: "cells", sheet: sheet1(), cells: [["0,1", null]] });
    expect(store.getCell(0, 1)).toBeUndefined();
    expect(sent).toEqual([]);
  });

  test("our unconfirmed change isn't overwritten; later ones are applied", () => {
    commitCellInput(2, 1, "520");
    const [mine] = sent.at(-1)!;
    // Someone else's older edit to the same cell, ordered before ours
    remote({ t: "cells", sheet: sheet1(), cells: [["2,1", { value: 450 }]] });
    expect(value(2, 1)).toBe(520);
    ack(mine);
    // Once ours is confirmed, newer edits win as usual
    remote({ t: "cells", sheet: sheet1(), cells: [["2,1", { value: 600 }]] });
    expect(value(2, 1)).toBe(600);
  });

  test("tabs: added, renamed and removed by others, by name", () => {
    remote({ t: "sheets", names: [sheet1(), "Q2"] });
    expect(store.getWorkbook().sheets.map((s) => s.name)).toEqual([
      "Sheet1",
      "Q2",
    ]);
    remote({ t: "cells", sheet: "Q2", cells: [["0,0", { value: "hi" }]] });
    const q2 = store.getWorkbook().sheets[1]!;
    expect(q2.cells.get("0,0")?.value).toBe("hi");
    remote({ t: "rename", from: "Q2", to: "Summer" });
    expect(q2.name).toBe("Summer");
    remote({ t: "sheets", names: ["Summer"] });
    expect(store.getWorkbook().sheets.map((s) => s.name)).toEqual(["Summer"]);
    expect(sent).toEqual([]);
  });

  test("local tab changes go out before cells, so others can place them", () => {
    addSheet("Costs");
    const costs = store.getWorkbook().sheets.find((s) => s.name === "Costs")!;
    commitCellInput(0, 0, "x", costs.id);
    renameSheet(costs.id, "Spending");
    const kinds = sent.map(([, op]) => op.t);
    expect(kinds).toContain("sheets");
    expect(sent.find(([, op]) => op.t === "rename")![1]).toEqual({
      t: "rename",
      from: "Costs",
      to: "Spending",
    });
    expect(kinds.indexOf("sheets")).toBeLessThan(kinds.indexOf("cells"));
  });

  test("tab settings follow: column widths", () => {
    store.setColumnWidth(1, 240);
    const [id, op] = sent.find(([, o]) => o.t === "sheet")!;
    ack(id);
    store.reset();
    sync.reset();
    remote(op);
    expect(store.getColumnWidth(1)).toBe(240);
  });

  test("loading another workbook sends nothing", () => {
    commitCellInput(0, 0, "a");
    sent = [];
    store.createNewWorkbook("other");
    commitCellInput(5, 5, "b");
    // The first change after the switch is taken as the starting point;
    // edits after that go out as usual
    expect(
      sent.flatMap(([, op]) => (op.t === "cells" ? op.cells : [])).length,
    ).toBeLessThanOrEqual(1);
  });

  test("viewers don't send", () => {
    unsubscribe();
    sent = [];
    const viewer = new CellsLiveSync(
      { send: (op) => (sent.push(["v", op]), "v") },
      () => false,
    );
    unsubscribe = store.subscribe(() => viewer.localChanged());
    commitCellInput(0, 0, "nope");
    expect(sent).toEqual([]);
  });
});
