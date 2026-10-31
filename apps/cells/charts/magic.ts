/**
 * Magic Charts / BI Layer - Automatic Data Analysis & Visualization
 *
 * Analyzes data and suggests the optimal visualization
 */

import type {
  ColumnData,
  ChartType,
  ChartConfig,
  ColorSchemeName,
} from "./types";

export interface DataInsight {
  type:
    | "trend"
    | "distribution"
    | "comparison"
    | "composition"
    | "correlation"
    | "timeseries";
  confidence: number;
  description: string;
}

export interface MagicSuggestion {
  chartType: ChartType;
  confidence: number;
  reason: string;
  config: Partial<ChartConfig>;
  insights: DataInsight[];
}

interface DataProfile {
  hasTimeSeries: boolean;
  timeColumn?: string;
  hasCategories: boolean;
  categoryColumn?: string;
  numericColumns: string[];
  uniqueCategoryCount: number;
  rowCount: number;
  hasTrend: boolean;
  trendDirection?: "up" | "down" | "stable";
  hasNegativeValues: boolean;
  totalSum: number;
}

/**
 * Detect if a column contains date/time values
 */
function isDateColumn(col: ColumnData): boolean {
  const datePatterns = [
    /^\d{4}-\d{2}-\d{2}/, // ISO date
    /^\d{2}\/\d{2}\/\d{4}/, // US date
    /^\d{2}\.\d{2}\.\d{4}/, // EU date
    /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i, // Month names
    /^(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i, // Day names
    /^\d{1,2}:\d{2}/, // Time
    /^Q[1-4]\s*\d{4}/i, // Quarters
    /^\d{4}$/, // Year only
  ];

  let matchCount = 0;
  const sampleSize = Math.min(col.values.length, 10);

  for (let i = 0; i < sampleSize; i++) {
    const val = String(col.values[i] || "");
    if (datePatterns.some((p) => p.test(val))) {
      matchCount++;
    }
  }

  return matchCount / sampleSize > 0.7;
}

/**
 * Calculate trend direction from numeric values
 */
function detectTrend(values: number[]): {
  hasTrend: boolean;
  direction?: "up" | "down" | "stable";
} {
  if (values.length < 3) return { hasTrend: false };

  const validValues = values.filter((v) => typeof v === "number" && !isNaN(v));
  if (validValues.length < 3) return { hasTrend: false };

  // Simple linear regression
  const n = validValues.length;
  let sumX = 0,
    sumY = 0,
    sumXY = 0,
    sumX2 = 0;

  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += validValues[i];
    sumXY += i * validValues[i];
    sumX2 += i * i;
  }

  const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
  const avgY = sumY / n;
  const normalizedSlope = slope / (Math.abs(avgY) || 1);

  if (Math.abs(normalizedSlope) < 0.05) {
    return { hasTrend: true, direction: "stable" };
  }
  return { hasTrend: true, direction: normalizedSlope > 0 ? "up" : "down" };
}

/**
 * Profile the data to understand its characteristics
 */
function profileData(columns: ColumnData[], rowCount: number): DataProfile {
  const numericColumns = columns
    .filter((c) => c.type === "number")
    .map((c) => c.name);
  const stringColumns = columns.filter((c) => c.type === "string");

  // Find time series column
  let timeColumn: string | undefined;
  for (const col of stringColumns) {
    if (isDateColumn(col)) {
      timeColumn = col.name;
      break;
    }
  }

  // Find category column (string with reasonable unique values)
  let categoryColumn: string | undefined;
  let uniqueCategoryCount = 0;
  for (const col of stringColumns) {
    if (col.name === timeColumn) continue;
    const uniqueValues = new Set(
      col.values.filter((v) => v != null && v !== ""),
    );
    if (uniqueValues.size > 1 && uniqueValues.size <= rowCount * 0.8) {
      categoryColumn = col.name;
      uniqueCategoryCount = uniqueValues.size;
      break;
    }
  }

  // Analyze numeric trends
  let hasTrend = false;
  let trendDirection: "up" | "down" | "stable" | undefined;
  let hasNegativeValues = false;
  let totalSum = 0;

  if (numericColumns.length > 0) {
    const firstNumericCol = columns.find((c) => c.name === numericColumns[0]);
    if (firstNumericCol) {
      const numValues = firstNumericCol.values
        .map((v) => (typeof v === "number" ? v : parseFloat(String(v))))
        .filter((v) => !isNaN(v));

      const trend = detectTrend(numValues);
      hasTrend = trend.hasTrend;
      trendDirection = trend.direction;
      hasNegativeValues = numValues.some((v) => v < 0);
      totalSum = numValues.reduce((a, b) => a + b, 0);
    }
  }

  return {
    hasTimeSeries: !!timeColumn,
    timeColumn,
    hasCategories: !!categoryColumn,
    categoryColumn,
    numericColumns,
    uniqueCategoryCount,
    rowCount,
    hasTrend,
    trendDirection,
    hasNegativeValues,
    totalSum,
  };
}

/**
 * Generate insights about the data
 */
function generateInsights(
  profile: DataProfile,
  columns: ColumnData[],
): DataInsight[] {
  const insights: DataInsight[] = [];

  if (profile.hasTimeSeries && profile.hasTrend) {
    insights.push({
      type: "timeseries",
      confidence: 0.9,
      description:
        profile.trendDirection === "up"
          ? "Data shows an upward trend over time"
          : profile.trendDirection === "down"
            ? "Data shows a downward trend over time"
            : "Data remains relatively stable over time",
    });
  }

  if (profile.hasCategories && profile.uniqueCategoryCount <= 6) {
    insights.push({
      type: "composition",
      confidence: 0.85,
      description: `Data can be broken down into ${profile.uniqueCategoryCount} categories`,
    });
  }

  if (profile.numericColumns.length >= 2) {
    insights.push({
      type: "correlation",
      confidence: 0.7,
      description:
        "Multiple numeric columns detected - potential for comparison analysis",
    });
  }

  if (profile.hasCategories && profile.numericColumns.length > 0) {
    insights.push({
      type: "comparison",
      confidence: 0.8,
      description: "Data suitable for comparing values across categories",
    });
  }

  return insights;
}

/**
 * Suggest the best chart type based on data profile
 */
function suggestChartType(profile: DataProfile): {
  type: ChartType;
  confidence: number;
  reason: string;
} {
  // Time series data -> Line chart
  if (profile.hasTimeSeries && profile.hasTrend) {
    return {
      type: "line",
      confidence: 0.95,
      reason:
        "Time series data with trend detected - line chart shows progression over time",
    };
  }

  // Few categories, showing parts of whole -> Pie chart
  if (
    profile.hasCategories &&
    profile.uniqueCategoryCount <= 6 &&
    profile.uniqueCategoryCount > 1 &&
    !profile.hasNegativeValues &&
    profile.totalSum > 0
  ) {
    return {
      type: "pie",
      confidence: 0.85,
      reason: `${profile.uniqueCategoryCount} categories detected - pie chart shows composition`,
    };
  }

  // Categories with values -> Bar chart
  if (profile.hasCategories && profile.numericColumns.length > 0) {
    if (profile.numericColumns.length > 1) {
      return {
        type: "stacked-bar",
        confidence: 0.8,
        reason: "Multiple metrics per category - stacked bar shows breakdown",
      };
    }
    return {
      type: "bar",
      confidence: 0.9,
      reason:
        "Categorical data with values - bar chart enables easy comparison",
    };
  }

  // Multiple numeric columns -> Area chart
  if (profile.numericColumns.length >= 2) {
    return {
      type: "area",
      confidence: 0.75,
      reason: "Multiple numeric series - area chart shows cumulative values",
    };
  }

  // Default to bar
  return {
    type: "bar",
    confidence: 0.6,
    reason: "Bar chart selected as versatile default visualization",
  };
}

/**
 * Main magic analysis function - analyzes data and suggests optimal visualization
 */
export function analyzeAndSuggest(
  columns: ColumnData[],
  rowCount: number,
): MagicSuggestion {
  const profile = profileData(columns, rowCount);
  const suggestion = suggestChartType(profile);
  const insights = generateInsights(profile, columns);

  // Build optimal config
  const config: Partial<ChartConfig> = {
    type: suggestion.type,
    colorScheme: "default" as ColorSchemeName,
    showLegend: true,
    showGrid: true,
  };

  // Auto-configure axes based on chart type
  if (suggestion.type === "pie" || suggestion.type === "donut") {
    config.category =
      profile.categoryColumn || columns.find((c) => c.type === "string")?.name;
    config.value = profile.numericColumns[0];
  } else {
    config.xAxis =
      profile.timeColumn ||
      profile.categoryColumn ||
      columns.find((c) => c.type === "string")?.name;
    config.yAxis = profile.numericColumns[0];
    config.yAxes = profile.numericColumns.slice(0, 3); // Limit to 3 series
  }

  // Auto-generate title
  const yName = config.yAxis || config.value || "Values";
  const xName = config.xAxis || config.category || "Categories";
  config.title = `${yName} by ${xName}`;

  return {
    chartType: suggestion.type,
    confidence: suggestion.confidence,
    reason: suggestion.reason,
    config,
    insights,
  };
}

/**
 * Get a human-readable summary of the magic analysis
 */
export function getSuggestionSummary(suggestion: MagicSuggestion): string {
  const confidenceLabel =
    suggestion.confidence > 0.8
      ? "High"
      : suggestion.confidence > 0.6
        ? "Medium"
        : "Low";

  let summary = `**Recommended: ${suggestion.chartType.charAt(0).toUpperCase() + suggestion.chartType.slice(1)} Chart** (${confidenceLabel} confidence)\n\n`;
  summary += `${suggestion.reason}\n\n`;

  if (suggestion.insights.length > 0) {
    summary += "**Insights:**\n";
    for (const insight of suggestion.insights) {
      summary += `• ${insight.description}\n`;
    }
  }

  return summary;
}
