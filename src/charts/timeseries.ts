import type { ColumnData } from "./types";

export interface TimePoint {
  value: any;
  displayValue: string;
  index: number;
}

export function extractTimePoints(column: ColumnData): TimePoint[] {
  const uniqueValues = new Map<string, TimePoint>();

  column.values.forEach((value, index) => {
    if (value === null || value === undefined || value === "") return;

    const key = String(value);

    if (!uniqueValues.has(key)) {
      uniqueValues.set(key, {
        value,
        displayValue: formatTimeValue(value, column.type),
        index,
      });
    }
  });

  const points = Array.from(uniqueValues.values());

  if (column.type === "date") {
    points.sort(
      (a, b) => new Date(a.value).getTime() - new Date(b.value).getTime(),
    );
  } else if (column.type === "number") {
    points.sort((a, b) => Number(a.value) - Number(b.value));
  } else {
    points.sort((a, b) => String(a.value).localeCompare(String(b.value)));
  }

  return points;
}

function formatTimeValue(value: any, type: string): string {
  if (type === "date") {
    try {
      const date = new Date(value);
      return date.toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    } catch {
      return String(value);
    }
  }

  return String(value);
}

export function filterDataByTime(
  columns: ColumnData[],
  timeColumn: string,
  currentTimeValue: any,
  cumulativeMode: boolean,
): { [columnName: string]: any[] } {
  const timeCol = columns.find((c) => c.name === timeColumn);

  if (!timeCol) {
    return Object.fromEntries(columns.map((c) => [c.name, c.values]));
  }

  const result: { [columnName: string]: any[] } = {};

  if (cumulativeMode) {
    const filteredIndices: number[] = [];

    timeCol.values.forEach((timeValue, idx) => {
      if (timeValue === null || timeValue === undefined || timeValue === "")
        return;
      if (shouldIncludeTime(timeValue, currentTimeValue, timeCol.type)) {
        filteredIndices.push(idx);
      }
    });

    columns.forEach((col) => {
      result[col.name] = filteredIndices.map((idx) => col.values[idx]);
    });
  } else {
    const filteredIndices: number[] = [];

    timeCol.values.forEach((timeValue, idx) => {
      if (timeValue === null || timeValue === undefined || timeValue === "")
        return;

      const normalizedTime = String(timeValue).trim();
      const normalizedCurrent = String(currentTimeValue).trim();

      if (normalizedTime === normalizedCurrent) {
        filteredIndices.push(idx);
      }
    });

    columns.forEach((col) => {
      result[col.name] = filteredIndices.map((idx) => col.values[idx]);
    });
  }

  return result;
}

function shouldIncludeTime(
  timeValue: any,
  currentTimeValue: any,
  columnType: string,
): boolean {
  if (columnType === "date") {
    try {
      const time = new Date(timeValue).getTime();
      const current = new Date(currentTimeValue).getTime();
      return time <= current;
    } catch {
      return String(timeValue) <= String(currentTimeValue);
    }
  }

  if (columnType === "number") {
    return Number(timeValue) <= Number(currentTimeValue);
  }

  return String(timeValue) <= String(currentTimeValue);
}
