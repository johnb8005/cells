import React, { useState, useMemo, useCallback, useEffect } from "react";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import { colToLetter, parseCellKey } from "../engine/types";
import { ChartRenderer } from "./ChartRenderer";
import { exportChartAsPNG, copyChartToClipboard } from "./export";
import { chartStore } from "./chartStore";
import { analyzeAndSuggest, MagicSuggestion } from "./magic";
import type {
  ChartConfig,
  ColumnData,
  ColumnType,
  ChartType,
  ColorSchemeName,
} from "./types";
import { COLOR_SCHEMES } from "./types";
import {
  X,
  RefreshCw,
  BarChart2,
  LineChart,
  PieChart,
  TrendingUp,
  Layers,
  Save,
  Check,
  Sparkles,
  Lightbulb,
  Circle,
  ScatterChart,
  Activity,
} from "lucide-react";
import { ToastContainer, useToast } from "../components/Toast";

interface ChartPanelProps {
  onClose: () => void;
}

const CHART_TYPES: {
  value: ChartType;
  label: string;
  icon: React.ReactNode;
}[] = [
  { value: "bar", label: "Bar", icon: <BarChart2 size={18} /> },
  { value: "stacked-bar", label: "Stacked Bar", icon: <Layers size={18} /> },
  { value: "line", label: "Line", icon: <LineChart size={18} /> },
  { value: "area", label: "Area", icon: <TrendingUp size={18} /> },
  {
    value: "stacked-area",
    label: "Stacked Area",
    icon: <Activity size={18} />,
  },
  { value: "pie", label: "Pie", icon: <PieChart size={18} /> },
  { value: "donut", label: "Donut", icon: <Circle size={18} /> },
  { value: "scatter", label: "Scatter", icon: <ScatterChart size={18} /> },
  {
    value: "kpi-card",
    label: "KPI",
    icon: <span style={{ fontWeight: 700, fontSize: 16 }}>#</span>,
  },
];

function detectColumnType(values: (string | number | null)[]): ColumnType {
  let numericCount = 0;
  let validCount = 0;

  for (const value of values) {
    if (value === null || value === "" || value === undefined) continue;
    validCount++;
    if (
      typeof value === "number" ||
      (typeof value === "string" &&
        !isNaN(Number(value)) &&
        value.trim() !== "")
    ) {
      numericCount++;
    }
  }

  if (validCount === 0) return "string";
  if (numericCount / validCount > 0.8) return "number";
  return "string";
}

export function ChartPanel({ onClose }: ChartPanelProps) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [chartType, setChartType] = useState<ChartType>("bar");
  const [title, setTitle] = useState("");
  const [xAxis, setXAxis] = useState<string>("");
  const [yAxes, setYAxes] = useState<string[]>([]);
  const [category, setCategory] = useState<string>("");
  const [value, setValue] = useState<string>("");
  const [colorScheme, setColorScheme] = useState<ColorSchemeName>("default");
  const [saved, setSaved] = useState(false);
  const [savedChartId, setSavedChartId] = useState<string | null>(null);
  const [magicSuggestion, setMagicSuggestion] =
    useState<MagicSuggestion | null>(null);
  const [showInsights, setShowInsights] = useState(false);
  const { toasts, addToast, dismissToast } = useToast();

  // Extract data from sheet
  const { columns, rowCount } = useMemo(() => {
    const sheet = store.getActiveSheet();
    const cells = sheet.cells;

    if (cells.size === 0) {
      return { columns: [], rowCount: 0 };
    }

    // Find bounds from all data
    let minRow = Infinity,
      maxRow = -Infinity;
    let minCol = Infinity,
      maxCol = -Infinity;

    cells.forEach((_, key) => {
      const { row, col } = parseCellKey(key);
      minRow = Math.min(minRow, row);
      maxRow = Math.max(maxRow, row);
      minCol = Math.min(minCol, col);
      maxCol = Math.max(maxCol, col);
    });

    if (minRow === Infinity) {
      return { columns: [], rowCount: 0 };
    }

    const columns: ColumnData[] = [];

    for (let col = minCol; col <= maxCol; col++) {
      const headerCell = store.getCell(minRow, col);
      const headerValue = headerCell?.computedValue ?? headerCell?.value;
      const columnName =
        headerValue !== null && headerValue !== undefined && headerValue !== ""
          ? String(headerValue)
          : colToLetter(col);

      const values: (string | number | null)[] = [];

      for (let row = minRow + 1; row <= maxRow; row++) {
        const cell = store.getCell(row, col);
        const cellValue = cell?.computedValue ?? cell?.value ?? null;
        values.push(cellValue);
      }

      columns.push({
        name: columnName,
        type: detectColumnType(values),
        values,
        sample: values.slice(0, 5),
      });
    }

    return { columns, rowCount: maxRow - minRow };
  }, [refreshKey]);

  // Auto-select columns when data loads
  useEffect(() => {
    if (columns.length === 0) return;

    const stringCols = columns.filter((c) => c.type === "string");
    const numericCols = columns.filter((c) => c.type === "number");

    // Auto-select first string column as X-axis or category
    if (stringCols.length > 0 && !xAxis && !category) {
      setXAxis(stringCols[0].name);
      setCategory(stringCols[0].name);
    } else if (columns.length > 0 && !xAxis && !category) {
      setXAxis(columns[0].name);
      setCategory(columns[0].name);
    }

    // Auto-select first numeric column as Y-axis or value
    if (numericCols.length > 0 && yAxes.length === 0 && !value) {
      setYAxes([numericCols[0].name]);
      setValue(numericCols[0].name);
    }
  }, [columns]);

  // Build config from state
  const config: ChartConfig = useMemo(
    () => ({
      type: chartType,
      title:
        title ||
        `${columns.find((c) => c.name === (yAxes[0] || value))?.name || "Data"} by ${xAxis || category || "Category"}`,
      xAxis: chartType !== "pie" && chartType !== "donut" ? xAxis : undefined,
      yAxis: yAxes[0],
      yAxes: yAxes,
      category:
        chartType === "pie" || chartType === "donut" ? category : undefined,
      value: chartType === "pie" || chartType === "donut" ? value : undefined,
      colorScheme,
      showLegend: true,
      showGrid: true,
      aggregation: { enabled: false, aggregationType: "sum" },
      timeSeries: {
        enabled: false,
        currentIndex: 0,
        isPlaying: false,
        playbackSpeed: 1000,
        cumulativeMode: true,
      },
      hierarchy: {
        enabled: false,
        levels: [],
        metricColumns: [],
        aggregationType: "sum",
      },
    }),
    [chartType, title, xAxis, yAxes, category, value, colorScheme, columns],
  );

  const handleExport = useCallback(
    async (format: "png" | "clipboard") => {
      const chartElement = document.querySelector(
        '[data-chart="main-chart"]',
      ) as HTMLElement;
      if (!chartElement) return;
      try {
        if (format === "png") {
          await exportChartAsPNG(
            chartElement,
            `${config.title || "chart"}.png`,
          );
          addToast("success", "Chart downloaded as PNG");
        } else {
          const result = await copyChartToClipboard(chartElement);
          if (result.success) {
            addToast("success", result.message);
          } else {
            addToast("error", result.message);
          }
        }
      } catch (error) {
        console.error("Export error:", error);
        addToast("error", "Failed to export chart");
      }
    },
    [config.title, addToast],
  );

  const handleSaveChart = useCallback(() => {
    const sheet = store.getActiveSheet();
    const chartId = savedChartId || crypto.randomUUID();
    const isNew = !savedChartId;

    chartStore.addChart({
      id: chartId,
      sheetId: sheet.id,
      config: config,
      position: {
        col: 5, // Position to the right of typical data
        row: 0,
        width: 500,
        height: 350,
      },
    });

    setSavedChartId(chartId);
    setSaved(true);
    addToast(
      "success",
      isNew
        ? "Chart saved! Will be included in XLSX export."
        : "Chart updated!",
    );
    setTimeout(() => setSaved(false), 2000);
  }, [config, savedChartId, addToast]);

  // Magic BI Analysis - auto-detect best visualization
  const handleMagicAnalyze = useCallback(() => {
    if (columns.length === 0) return;

    const suggestion = analyzeAndSuggest(columns, rowCount);
    setMagicSuggestion(suggestion);
    setShowInsights(true);

    // Apply the suggestion
    setChartType(suggestion.chartType);
    if (suggestion.config.title) setTitle(suggestion.config.title);
    if (suggestion.config.xAxis) setXAxis(suggestion.config.xAxis);
    if (suggestion.config.yAxes) setYAxes(suggestion.config.yAxes);
    if (suggestion.config.yAxis) setYAxes([suggestion.config.yAxis]);
    if (suggestion.config.category) setCategory(suggestion.config.category);
    if (suggestion.config.value) setValue(suggestion.config.value);
    if (suggestion.config.colorScheme)
      setColorScheme(suggestion.config.colorScheme as ColorSchemeName);
  }, [columns, rowCount]);

  // Reset saved state when config changes
  useEffect(() => {
    if (savedChartId) {
      // Update existing chart when config changes
      chartStore.updateChart(savedChartId, { config });
    }
  }, [config, savedChartId]);

  const numericCols = columns.filter((c) => c.type === "number");
  const allCols = columns;
  const isPieType = chartType === "pie" || chartType === "donut";

  const colors = COLOR_SCHEMES[colorScheme];

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        right: 0,
        bottom: 0,
        width: "520px",
        background: "#fff",
        borderLeft: "1px solid #e0e0e0",
        boxShadow: "-2px 0 12px rgba(0,0,0,0.08)",
        display: "flex",
        flexDirection: "column",
        zIndex: 1000,
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 16px",
          borderBottom: "1px solid #e8e8e8",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <BarChart2 size={20} style={{ color: "#1a73e8" }} />
          <span style={{ fontWeight: 600, fontSize: "15px" }}>BI Layer</span>
        </div>
        <div style={{ display: "flex", gap: "4px", alignItems: "center" }}>
          {columns.length > 0 && (
            <>
              <button
                onClick={handleMagicAnalyze}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "6px 12px",
                  border: "none",
                  borderRadius: "4px",
                  background:
                    "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
                  cursor: "pointer",
                  color: "#fff",
                  fontSize: "12px",
                  fontWeight: 500,
                  transition: "transform 0.2s",
                }}
                title="Auto-analyze data and suggest best visualization"
              >
                <Sparkles size={14} />
                Magic
              </button>
              <button
                onClick={handleSaveChart}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "6px 12px",
                  border: "none",
                  borderRadius: "4px",
                  background: saved ? "#34a853" : "#1a73e8",
                  cursor: "pointer",
                  color: "#fff",
                  fontSize: "12px",
                  fontWeight: 500,
                  transition: "background 0.2s",
                }}
                title="Save chart for XLSX export"
              >
                {saved ? <Check size={14} /> : <Save size={14} />}
                {saved ? "Saved!" : "Save"}
              </button>
            </>
          )}
          <button
            onClick={() => setRefreshKey((k) => k + 1)}
            style={{
              padding: "6px",
              border: "none",
              borderRadius: "4px",
              background: "transparent",
              cursor: "pointer",
              color: "#666",
            }}
            title="Refresh data"
          >
            <RefreshCw size={16} />
          </button>
          <button
            onClick={onClose}
            style={{
              padding: "6px",
              border: "none",
              borderRadius: "4px",
              background: "transparent",
              cursor: "pointer",
              color: "#666",
            }}
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {columns.length === 0 ? (
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "40px",
            color: "#666",
            textAlign: "center",
          }}
        >
          <BarChart2 size={48} style={{ opacity: 0.3, marginBottom: "16px" }} />
          <p style={{ fontSize: "14px", marginBottom: "8px" }}>
            No data in sheet
          </p>
          <p style={{ fontSize: "12px", color: "#999" }}>
            Add data with headers in the first row, then click Refresh
          </p>
        </div>
      ) : (
        <div style={{ flex: 1, overflow: "auto" }}>
          {/* Magic Insights Panel */}
          {showInsights && magicSuggestion && (
            <div
              style={{
                margin: "12px 16px",
                padding: "12px 16px",
                background: "linear-gradient(135deg, #f5f3ff 0%, #ede9fe 100%)",
                borderRadius: "12px",
                border: "1px solid #c4b5fd",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: "10px",
                }}
              >
                <div
                  style={{ display: "flex", alignItems: "center", gap: "8px" }}
                >
                  <Lightbulb size={16} style={{ color: "#7c3aed" }} />
                  <span
                    style={{
                      fontWeight: 600,
                      fontSize: "13px",
                      color: "#5b21b6",
                    }}
                  >
                    BI Insights
                  </span>
                </div>
                <button
                  onClick={() => setShowInsights(false)}
                  style={{
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: "#7c3aed",
                    padding: "2px",
                  }}
                >
                  <X size={14} />
                </button>
              </div>
              <p
                style={{
                  fontSize: "12px",
                  color: "#6b21a8",
                  margin: "0 0 8px 0",
                }}
              >
                {magicSuggestion.reason}
              </p>
              {magicSuggestion.insights.length > 0 && (
                <div style={{ fontSize: "11px", color: "#7c3aed" }}>
                  {magicSuggestion.insights.map((insight, i) => (
                    <div
                      key={i}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "6px",
                        marginTop: "4px",
                      }}
                    >
                      <span>•</span>
                      <span>{insight.description}</span>
                    </div>
                  ))}
                </div>
              )}
              <div
                style={{
                  marginTop: "10px",
                  fontSize: "11px",
                  color: "#8b5cf6",
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                <span
                  style={{
                    background: "#8b5cf6",
                    color: "#fff",
                    padding: "2px 6px",
                    borderRadius: "4px",
                    fontSize: "10px",
                    fontWeight: 600,
                  }}
                >
                  {Math.round(magicSuggestion.confidence * 100)}%
                </span>
                confidence
              </div>
            </div>
          )}

          {/* Chart Type Selector */}
          <div
            style={{ padding: "12px 16px", borderBottom: "1px solid #f0f0f0" }}
          >
            <div
              style={{
                fontSize: "11px",
                fontWeight: 600,
                color: "#666",
                marginBottom: "8px",
                textTransform: "uppercase",
                letterSpacing: "0.5px",
              }}
            >
              Chart Type
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(5, 1fr)",
                gap: "6px",
              }}
            >
              {CHART_TYPES.map((type) => (
                <button
                  key={type.value}
                  onClick={() => setChartType(type.value)}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: "3px",
                    padding: "8px 4px",
                    border:
                      chartType === type.value
                        ? "2px solid #1a73e8"
                        : "1px solid #e0e0e0",
                    borderRadius: "8px",
                    background: chartType === type.value ? "#e8f0fe" : "#fff",
                    cursor: "pointer",
                    color: chartType === type.value ? "#1a73e8" : "#444",
                    transition: "all 0.15s",
                  }}
                  title={type.label}
                >
                  {type.icon}
                  <span
                    style={{
                      fontSize: "9px",
                      fontWeight: 500,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      maxWidth: "100%",
                    }}
                  >
                    {type.label}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Column Configuration */}
          <div
            style={{ padding: "12px 16px", borderBottom: "1px solid #f0f0f0" }}
          >
            <div
              style={{
                fontSize: "11px",
                fontWeight: 600,
                color: "#666",
                marginBottom: "10px",
                textTransform: "uppercase",
                letterSpacing: "0.5px",
              }}
            >
              Data Mapping
            </div>

            {isPieType ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <div>
                  <label
                    style={{
                      fontSize: "12px",
                      color: "#444",
                      display: "block",
                      marginBottom: "4px",
                    }}
                  >
                    Category (Labels)
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "8px 10px",
                      border: "1px solid #ddd",
                      borderRadius: "6px",
                      fontSize: "13px",
                      background: "#fff",
                    }}
                  >
                    {allCols.map((col) => (
                      <option key={col.name} value={col.name}>
                        {col.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    style={{
                      fontSize: "12px",
                      color: "#444",
                      display: "block",
                      marginBottom: "4px",
                    }}
                  >
                    Value (Size)
                  </label>
                  <select
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "8px 10px",
                      border: "1px solid #ddd",
                      borderRadius: "6px",
                      fontSize: "13px",
                      background: "#fff",
                    }}
                  >
                    {numericCols.map((col) => (
                      <option key={col.name} value={col.name}>
                        {col.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <div>
                  <label
                    style={{
                      fontSize: "12px",
                      color: "#444",
                      display: "block",
                      marginBottom: "4px",
                    }}
                  >
                    X-Axis (Horizontal)
                  </label>
                  <select
                    value={xAxis}
                    onChange={(e) => setXAxis(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "8px 10px",
                      border: "1px solid #ddd",
                      borderRadius: "6px",
                      fontSize: "13px",
                      background: "#fff",
                    }}
                  >
                    {allCols.map((col) => (
                      <option key={col.name} value={col.name}>
                        {col.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    style={{
                      fontSize: "12px",
                      color: "#444",
                      display: "block",
                      marginBottom: "4px",
                    }}
                  >
                    Y-Axis (Values)
                  </label>
                  <div
                    style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}
                  >
                    {numericCols.map((col, idx) => (
                      <button
                        key={col.name}
                        onClick={() => {
                          if (yAxes.includes(col.name)) {
                            setYAxes(yAxes.filter((y) => y !== col.name));
                          } else {
                            setYAxes([...yAxes, col.name]);
                          }
                        }}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "6px",
                          padding: "6px 10px",
                          border: yAxes.includes(col.name)
                            ? "2px solid #1a73e8"
                            : "1px solid #ddd",
                          borderRadius: "16px",
                          background: yAxes.includes(col.name)
                            ? "#e8f0fe"
                            : "#fff",
                          cursor: "pointer",
                          fontSize: "12px",
                          color: yAxes.includes(col.name) ? "#1a73e8" : "#444",
                        }}
                      >
                        {yAxes.includes(col.name) && (
                          <span
                            style={{
                              width: "8px",
                              height: "8px",
                              borderRadius: "50%",
                              background:
                                colors[yAxes.indexOf(col.name) % colors.length],
                            }}
                          />
                        )}
                        {col.name}
                      </button>
                    ))}
                  </div>
                  {numericCols.length === 0 && (
                    <p
                      style={{
                        fontSize: "11px",
                        color: "#999",
                        marginTop: "4px",
                      }}
                    >
                      No numeric columns found
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Color Scheme */}
          <div
            style={{ padding: "12px 16px", borderBottom: "1px solid #f0f0f0" }}
          >
            <div
              style={{
                fontSize: "11px",
                fontWeight: 600,
                color: "#666",
                marginBottom: "8px",
                textTransform: "uppercase",
                letterSpacing: "0.5px",
              }}
            >
              Color Scheme
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              {(Object.keys(COLOR_SCHEMES) as ColorSchemeName[]).map(
                (scheme) => (
                  <button
                    key={scheme}
                    onClick={() => setColorScheme(scheme)}
                    style={{
                      display: "flex",
                      gap: "2px",
                      padding: "6px 8px",
                      border:
                        colorScheme === scheme
                          ? "2px solid #1a73e8"
                          : "1px solid #e0e0e0",
                      borderRadius: "6px",
                      background: colorScheme === scheme ? "#e8f0fe" : "#fff",
                      cursor: "pointer",
                    }}
                    title={scheme}
                  >
                    {COLOR_SCHEMES[scheme].slice(0, 4).map((color, i) => (
                      <span
                        key={i}
                        style={{
                          width: "12px",
                          height: "12px",
                          borderRadius: "2px",
                          background: color,
                        }}
                      />
                    ))}
                  </button>
                ),
              )}
            </div>
          </div>

          {/* Chart Title */}
          <div
            style={{ padding: "12px 16px", borderBottom: "1px solid #f0f0f0" }}
          >
            <div
              style={{
                fontSize: "11px",
                fontWeight: 600,
                color: "#666",
                marginBottom: "8px",
                textTransform: "uppercase",
                letterSpacing: "0.5px",
              }}
            >
              Title (Optional)
            </div>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={config.title}
              style={{
                width: "100%",
                padding: "8px 10px",
                border: "1px solid #ddd",
                borderRadius: "6px",
                fontSize: "13px",
              }}
            />
          </div>

          {/* Chart Preview */}
          <div style={{ padding: "16px" }}>
            <div
              style={{
                fontSize: "11px",
                fontWeight: 600,
                color: "#666",
                marginBottom: "10px",
                textTransform: "uppercase",
                letterSpacing: "0.5px",
              }}
            >
              Preview
            </div>
            <div
              data-chart="main-chart"
              style={{
                background: "#fafafa",
                borderRadius: "8px",
                border: "1px solid #e8e8e8",
              }}
            >
              <ChartRenderer
                columns={columns}
                config={config}
                onExport={handleExport}
              />
            </div>
          </div>

          {/* Data Summary */}
          <div style={{ padding: "0 16px 16px" }}>
            <div
              style={{
                background: savedChartId ? "#e8f5e9" : "#f5f5f5",
                borderRadius: "6px",
                padding: "10px 12px",
                fontSize: "11px",
                color: savedChartId ? "#2e7d32" : "#666",
              }}
            >
              <strong>{rowCount}</strong> rows &bull;{" "}
              <strong>{columns.length}</strong> columns &bull;{" "}
              <strong>{numericCols.length}</strong> numeric
              {savedChartId && (
                <span style={{ marginLeft: "8px" }}>
                  &bull; <strong>Chart saved</strong> - will be included in XLSX
                  export
                </span>
              )}
            </div>
          </div>
        </div>
      )}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
