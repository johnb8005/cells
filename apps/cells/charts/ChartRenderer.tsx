import { useRef, useMemo } from "react";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  ScatterChart,
  Scatter,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Cell,
} from "recharts";
import type { ChartConfig, ColumnData, ColorSchemeName } from "./types";
import { COLOR_SCHEMES } from "./types";
import { Download, Copy } from "lucide-react";
import { aggregateData, getAggregationLabel } from "./aggregation";
import { filterDataByTime, extractTimePoints } from "./timeseries";

interface ChartRendererProps {
  columns: ColumnData[];
  config: ChartConfig;
  onExport: (format: "png" | "clipboard") => void;
}

export function ChartRenderer({
  columns,
  config,
  onExport,
}: ChartRendererProps) {
  const chartRef = useRef<HTMLDivElement>(null);

  const filteredColumns = useMemo(() => {
    if (!config.timeSeries.enabled || !config.timeSeries.timeColumn) {
      return columns;
    }

    const timeCol = columns.find(
      (c) => c.name === config.timeSeries.timeColumn,
    );
    if (!timeCol) return columns;

    const timePoints = extractTimePoints(timeCol);
    const currentTimePoint = timePoints[config.timeSeries.currentIndex];
    if (!currentTimePoint) return columns;

    const filteredData = filterDataByTime(
      columns,
      config.timeSeries.timeColumn,
      currentTimePoint.value,
      config.timeSeries.cumulativeMode,
    );

    return columns.map((col) => ({
      ...col,
      values: filteredData[col.name] || [],
    }));
  }, [columns, config.timeSeries]);

  const prepareData = () => {
    const dataColumns = filteredColumns;

    if (config.type === "pie" || config.type === "donut") {
      if (!config.category || !config.value) return [];

      if (
        config.aggregation.enabled &&
        config.aggregation.groupBy &&
        config.aggregation.aggregateColumn
      ) {
        const aggregated = aggregateData(
          dataColumns,
          config.aggregation.groupBy,
          config.aggregation.aggregateColumn,
          config.aggregation.aggregationType,
        );

        return aggregated
          .map((d) => ({
            name: String(d.key),
            value: d.value,
          }))
          .slice(0, 5000);
      }

      const categoryCol = dataColumns.find((c) => c.name === config.category);
      const valueCol = dataColumns.find((c) => c.name === config.value);

      if (!categoryCol || !valueCol) return [];

      const dataMap = new Map<string, number>();
      categoryCol.values.forEach((cat, idx) => {
        const val = parseFloat(valueCol.values[idx]) || 0;
        const key = String(cat || "Unknown");
        dataMap.set(key, (dataMap.get(key) || 0) + val);
      });

      return Array.from(dataMap.entries())
        .map(([name, value]) => ({ name, value }))
        .slice(0, 5000);
    }

    if (
      (config.type === "line" ||
        config.type === "bar" ||
        config.type === "area" ||
        config.type === "stacked-bar" ||
        config.type === "stacked-area") &&
      config.yAxes &&
      config.yAxes.length > 0
    ) {
      if (!config.xAxis) return [];

      const xCol = dataColumns.find((c) => c.name === config.xAxis);
      if (!xCol) return [];

      const yColumns = config.yAxes
        .map((yAxisName) => dataColumns.find((c) => c.name === yAxisName))
        .filter(Boolean);

      if (yColumns.length === 0) return [];

      return xCol.values
        .map((x, idx) => {
          const dataPoint: any = { x };
          yColumns.forEach((yCol) => {
            if (yCol) {
              dataPoint[yCol.name] = parseFloat(yCol.values[idx]) || 0;
            }
          });
          return dataPoint;
        })
        .filter((d) => d.x !== null && d.x !== undefined)
        .slice(0, 5000);
    }

    if (!config.xAxis || !config.yAxis) return [];

    if (
      config.aggregation.enabled &&
      config.aggregation.groupBy &&
      config.aggregation.aggregateColumn
    ) {
      const aggregated = aggregateData(
        dataColumns,
        config.aggregation.groupBy,
        config.aggregation.aggregateColumn,
        config.aggregation.aggregationType,
      );

      return aggregated
        .map((d) => ({
          x: d.key,
          y: d.value,
        }))
        .slice(0, 5000);
    }

    const xCol = dataColumns.find((c) => c.name === config.xAxis);
    const yCol = dataColumns.find((c) => c.name === config.yAxis);

    if (!xCol || !yCol) return [];

    return xCol.values
      .map((x, idx) => ({
        x: x,
        y: parseFloat(yCol.values[idx]) || 0,
      }))
      .filter((d) => d.x !== null && d.x !== undefined && !isNaN(d.y))
      .slice(0, 5000);
  };

  const data = prepareData();
  const colors =
    COLOR_SCHEMES[config.colorScheme as ColorSchemeName] ||
    COLOR_SCHEMES.default;

  const getYAxisLabel = () => {
    if (config.aggregation.enabled && config.aggregation.aggregateColumn) {
      return getAggregationLabel(
        config.aggregation.aggregationType,
        config.aggregation.aggregateColumn,
      );
    }
    return config.yAxis || "Value";
  };

  if (data.length === 0) {
    return (
      <div
        style={{
          padding: "24px",
          textAlign: "center",
          color: "#999",
        }}
      >
        <p style={{ fontSize: "13px" }}>Select columns to display the chart</p>
      </div>
    );
  }

  const renderChart = () => {
    const commonProps = {
      data,
      margin: { top: 20, right: 30, left: 20, bottom: 20 },
    };

    const yAxisLabel = getYAxisLabel();

    switch (config.type) {
      case "line":
        if (config.yAxes && config.yAxes.length > 0) {
          return (
            <LineChart {...commonProps}>
              {config.showGrid && (
                <CartesianGrid strokeDasharray="3 3" stroke="#e8e8e8" />
              )}
              <XAxis dataKey="x" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              {config.showLegend && <Legend />}
              {config.yAxes.map((yAxisName, idx) => (
                <Line
                  key={yAxisName}
                  type="monotone"
                  dataKey={yAxisName}
                  stroke={colors[idx % colors.length]}
                  strokeWidth={2}
                  dot={{ fill: colors[idx % colors.length], r: 3 }}
                  name={yAxisName}
                />
              ))}
            </LineChart>
          );
        }
        return (
          <LineChart {...commonProps}>
            {config.showGrid && (
              <CartesianGrid strokeDasharray="3 3" stroke="#e8e8e8" />
            )}
            <XAxis dataKey="x" tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} />
            <Tooltip />
            {config.showLegend && <Legend />}
            <Line
              type="monotone"
              dataKey="y"
              stroke={colors[0]}
              strokeWidth={2}
              dot={{ fill: colors[0], r: 3 }}
              name={yAxisLabel}
            />
          </LineChart>
        );

      case "bar":
        if (config.yAxes && config.yAxes.length > 0) {
          return (
            <BarChart {...commonProps}>
              {config.showGrid && (
                <CartesianGrid strokeDasharray="3 3" stroke="#e8e8e8" />
              )}
              <XAxis dataKey="x" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              {config.showLegend && <Legend />}
              {config.yAxes.map((yAxisName, idx) => (
                <Bar
                  key={yAxisName}
                  dataKey={yAxisName}
                  fill={colors[idx % colors.length]}
                  name={yAxisName}
                  radius={[4, 4, 0, 0]}
                />
              ))}
            </BarChart>
          );
        }
        return (
          <BarChart {...commonProps}>
            {config.showGrid && (
              <CartesianGrid strokeDasharray="3 3" stroke="#e8e8e8" />
            )}
            <XAxis dataKey="x" tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} />
            <Tooltip />
            {config.showLegend && <Legend />}
            <Bar
              dataKey="y"
              fill={colors[0]}
              name={yAxisLabel}
              radius={[4, 4, 0, 0]}
            />
          </BarChart>
        );

      case "stacked-bar":
        if (config.yAxes && config.yAxes.length > 0) {
          return (
            <BarChart {...commonProps}>
              {config.showGrid && (
                <CartesianGrid strokeDasharray="3 3" stroke="#e8e8e8" />
              )}
              <XAxis dataKey="x" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              {config.showLegend && <Legend />}
              {config.yAxes.map((yAxisName, idx) => (
                <Bar
                  key={yAxisName}
                  dataKey={yAxisName}
                  stackId="stack"
                  fill={colors[idx % colors.length]}
                  name={yAxisName}
                />
              ))}
            </BarChart>
          );
        }
        return null;

      case "area":
        if (config.yAxes && config.yAxes.length > 0) {
          return (
            <AreaChart {...commonProps}>
              {config.showGrid && (
                <CartesianGrid strokeDasharray="3 3" stroke="#e8e8e8" />
              )}
              <XAxis dataKey="x" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              {config.showLegend && <Legend />}
              {config.yAxes.map((yAxisName, idx) => (
                <Area
                  key={yAxisName}
                  type="monotone"
                  dataKey={yAxisName}
                  stroke={colors[idx % colors.length]}
                  fill={colors[idx % colors.length]}
                  fillOpacity={0.4}
                  name={yAxisName}
                />
              ))}
            </AreaChart>
          );
        }
        return (
          <AreaChart {...commonProps}>
            {config.showGrid && (
              <CartesianGrid strokeDasharray="3 3" stroke="#e8e8e8" />
            )}
            <XAxis dataKey="x" tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} />
            <Tooltip />
            {config.showLegend && <Legend />}
            <Area
              type="monotone"
              dataKey="y"
              stroke={colors[0]}
              fill={colors[0]}
              fillOpacity={0.4}
              name={yAxisLabel}
            />
          </AreaChart>
        );

      case "stacked-area":
        if (config.yAxes && config.yAxes.length > 0) {
          return (
            <AreaChart {...commonProps}>
              {config.showGrid && (
                <CartesianGrid strokeDasharray="3 3" stroke="#e8e8e8" />
              )}
              <XAxis dataKey="x" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              {config.showLegend && <Legend />}
              {config.yAxes.map((yAxisName, idx) => (
                <Area
                  key={yAxisName}
                  type="monotone"
                  dataKey={yAxisName}
                  stackId="stack"
                  stroke={colors[idx % colors.length]}
                  fill={colors[idx % colors.length]}
                  name={yAxisName}
                />
              ))}
            </AreaChart>
          );
        }
        return null;

      case "pie":
        return (
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              outerRadius={100}
              label={({ name, percent }) =>
                `${name} (${((percent ?? 0) * 100).toFixed(0)}%)`
              }
              labelLine={{ stroke: "#999", strokeWidth: 1 }}
            >
              {data.map((entry, index) => (
                <Cell
                  key={`cell-${index}`}
                  fill={colors[index % colors.length]}
                />
              ))}
            </Pie>
            <Tooltip />
            {config.showLegend && <Legend />}
          </PieChart>
        );

      case "donut":
        return (
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={60}
              outerRadius={100}
              label={({ name, percent }) =>
                `${name} (${((percent ?? 0) * 100).toFixed(0)}%)`
              }
              labelLine={{ stroke: "#999", strokeWidth: 1 }}
            >
              {data.map((entry, index) => (
                <Cell
                  key={`cell-${index}`}
                  fill={colors[index % colors.length]}
                />
              ))}
            </Pie>
            <Tooltip />
            {config.showLegend && <Legend />}
          </PieChart>
        );

      case "scatter":
        return (
          <ScatterChart {...commonProps}>
            {config.showGrid && (
              <CartesianGrid strokeDasharray="3 3" stroke="#e8e8e8" />
            )}
            <XAxis dataKey="x" name={config.xAxis} tick={{ fontSize: 11 }} />
            <YAxis dataKey="y" name={config.yAxis} tick={{ fontSize: 11 }} />
            <Tooltip cursor={{ strokeDasharray: "3 3" }} />
            {config.showLegend && <Legend />}
            <Scatter
              name={`${config.yAxis} vs ${config.xAxis}`}
              data={data}
              fill={colors[0]}
            />
          </ScatterChart>
        );

      case "kpi-card":
        // KPI card shows a single large metric value
        const kpiValue =
          data.length > 0 ? (data[0].y ?? data[0].value ?? 0) : 0;
        const kpiLabel = config.yAxis || config.value || "Value";

        // Calculate change if we have multiple data points
        const prevValue =
          data.length > 1 ? (data[1].y ?? data[1].value ?? 0) : null;
        const change =
          prevValue !== null
            ? ((kpiValue - prevValue) / Math.abs(prevValue || 1)) * 100
            : null;

        // Format the value
        const formatValue = (val: number) => {
          if (Math.abs(val) >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
          if (Math.abs(val) >= 1000) return `${(val / 1000).toFixed(1)}K`;
          return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
        };

        return (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              height: "100%",
              padding: "20px",
              textAlign: "center",
            }}
          >
            <div
              style={{
                fontSize: "48px",
                fontWeight: 700,
                color: colors[0],
                lineHeight: 1.2,
              }}
            >
              {formatValue(kpiValue)}
            </div>
            <div
              style={{
                fontSize: "14px",
                color: "#666",
                marginTop: "8px",
                fontWeight: 500,
              }}
            >
              {kpiLabel}
            </div>
            {change !== null && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                  marginTop: "12px",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: change >= 0 ? "#34a853" : "#ea4335",
                }}
              >
                <span>{change >= 0 ? "↑" : "↓"}</span>
                <span>{Math.abs(change).toFixed(1)}%</span>
                <span style={{ color: "#999", fontWeight: 400 }}>
                  vs previous
                </span>
              </div>
            )}
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div style={{ padding: "16px" }}>
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "12px",
        }}
      >
        <h3
          style={{
            margin: 0,
            fontSize: "14px",
            fontWeight: 600,
            color: "#333",
          }}
        >
          {config.title || "Chart"}
        </h3>
        <div style={{ display: "flex", gap: "4px" }}>
          <button
            onClick={() => onExport("clipboard")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "4px",
              padding: "5px 8px",
              border: "1px solid #ddd",
              borderRadius: "4px",
              background: "#fff",
              cursor: "pointer",
              fontSize: "11px",
              color: "#666",
            }}
          >
            <Copy size={12} />
            Copy
          </button>
          <button
            onClick={() => onExport("png")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "4px",
              padding: "5px 8px",
              border: "1px solid #ddd",
              borderRadius: "4px",
              background: "#fff",
              cursor: "pointer",
              fontSize: "11px",
              color: "#666",
            }}
          >
            <Download size={12} />
            PNG
          </button>
        </div>
      </div>

      {/* Chart */}
      <div ref={chartRef} style={{ width: "100%", height: "320px" }}>
        <ResponsiveContainer width="100%" height="100%">
          {renderChart()}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
