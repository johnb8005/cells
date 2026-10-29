export type ColumnType = "string" | "number" | "date" | "boolean";

export interface ColumnData {
  name: string;
  type: ColumnType;
  values: any[];
  sample: any[];
}

export type ChartType =
  | "line"
  | "bar"
  | "pie"
  | "scatter"
  | "stacked-bar"
  | "stacked-area"
  | "area"
  | "donut"
  | "kpi-card";

export type AggregationType = "none" | "sum" | "avg" | "count" | "min" | "max";

export interface AggregationConfig {
  enabled: boolean;
  groupBy?: string;
  aggregateColumn?: string;
  aggregationType: AggregationType;
}

export interface TimeSeriesConfig {
  enabled: boolean;
  timeColumn?: string;
  currentIndex: number;
  isPlaying: boolean;
  playbackSpeed: number;
  cumulativeMode: boolean;
}

export interface HierarchyLevel {
  columnName: string;
  displayName: string;
}

export interface HierarchyConfig {
  enabled: boolean;
  levels: HierarchyLevel[];
  metricColumns: string[];
  aggregationType: AggregationType;
}

export interface ChartConfig {
  type: ChartType;
  title: string;
  xAxis?: string;
  yAxis?: string;
  yAxes?: string[];
  category?: string;
  value?: string;
  colorScheme: string;
  showLegend: boolean;
  showGrid: boolean;
  gridSize?: string;
  aggregation: AggregationConfig;
  timeSeries: TimeSeriesConfig;
  hierarchy: HierarchyConfig;
  kpiColumn?: string;
  kpiAggregation?: "sum" | "avg" | "count" | "count_distinct" | "min" | "max";
  kpiPrefix?: string;
  kpiSuffix?: string;
  kpiDecimals?: number;
}

export interface ParsedData {
  columns: ColumnData[];
  rowCount: number;
  previewRows: any[][];
}

export const COLOR_SCHEMES = {
  default: ["#1e40af", "#0891b2", "#059669", "#d97706", "#475569"],
  vibrant: ["#1d4ed8", "#0284c7", "#047857", "#ea580c", "#0c4a6e"],
  pastel: ["#93c5fd", "#67e8f9", "#6ee7b7", "#fcd34d", "#cbd5e1"],
  professional: ["#1e3a8a", "#075985", "#065f46", "#92400e", "#1e293b"],
  monochrome: ["#1f2937", "#4b5563", "#6b7280", "#9ca3af", "#d1d5db"],
} as const;

export type ColorSchemeName = keyof typeof COLOR_SCHEMES;
