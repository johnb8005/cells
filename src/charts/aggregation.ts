import type { AggregationType, ColumnData } from "./types";

export interface AggregatedDataPoint {
  key: string | number;
  value: number;
  count: number;
}

export function aggregateData(
  columns: ColumnData[],
  groupByColumn: string,
  aggregateColumn: string,
  aggregationType: AggregationType,
): AggregatedDataPoint[] {
  const groupCol = columns.find((c) => c.name === groupByColumn);
  const aggCol = columns.find((c) => c.name === aggregateColumn);

  if (!groupCol || !aggCol) {
    return [];
  }

  const groups = new Map<string | number, number[]>();

  groupCol.values.forEach((groupValue, idx) => {
    const aggValue = aggCol.values[idx];
    const key = groupValue ?? "null";

    if (!groups.has(key)) {
      groups.set(key, []);
    }

    if (aggregationType === "count") {
      groups.get(key)!.push(1);
    } else {
      const numValue = parseFloat(aggValue);
      if (!isNaN(numValue)) {
        groups.get(key)!.push(numValue);
      }
    }
  });

  const results: AggregatedDataPoint[] = [];

  groups.forEach((values, key) => {
    let aggregatedValue: number;

    switch (aggregationType) {
      case "sum":
        aggregatedValue = values.reduce((sum, val) => sum + val, 0);
        break;
      case "avg":
        aggregatedValue =
          values.length > 0
            ? values.reduce((sum, val) => sum + val, 0) / values.length
            : 0;
        break;
      case "count":
        aggregatedValue = values.length;
        break;
      case "min":
        aggregatedValue = values.length > 0 ? Math.min(...values) : 0;
        break;
      case "max":
        aggregatedValue = values.length > 0 ? Math.max(...values) : 0;
        break;
      default:
        aggregatedValue = 0;
    }

    results.push({
      key,
      value: aggregatedValue,
      count: values.length,
    });
  });

  return results.sort((a, b) => {
    if (typeof a.key === "number" && typeof b.key === "number") {
      return a.key - b.key;
    }
    return String(a.key).localeCompare(String(b.key));
  });
}

export function getAggregationLabel(
  aggregationType: AggregationType,
  columnName: string,
): string {
  switch (aggregationType) {
    case "sum":
      return `Sum of ${columnName}`;
    case "avg":
      return `Average ${columnName}`;
    case "count":
      return `Count of ${columnName}`;
    case "min":
      return `Min ${columnName}`;
    case "max":
      return `Max ${columnName}`;
    default:
      return columnName;
  }
}
