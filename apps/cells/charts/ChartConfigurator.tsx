import { Button } from "@desk/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@desk/ui/card";
import { Input } from "@desk/ui/input";
import { Label } from "@desk/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@desk/ui/select";
import { getAggregationLabel } from "./aggregation";
import type {
  AggregationType,
  ChartConfig,
  ChartType,
  ColorSchemeName,
  ColumnData,
} from "./types";
import { COLOR_SCHEMES } from "./types";
import { X } from "lucide-react";

interface ChartConfiguratorProps {
  columns: ColumnData[];
  config: ChartConfig;
  onConfigChange: (config: ChartConfig) => void;
}

export function ChartConfigurator({
  columns,
  config,
  onConfigChange,
}: ChartConfiguratorProps) {
  const chartTypes: { value: ChartType; label: string }[] = [
    { value: "line", label: "Line Chart" },
    { value: "bar", label: "Bar Chart" },
    { value: "area", label: "Area Chart" },
    { value: "stacked-bar", label: "Stacked Bar Chart" },
    { value: "stacked-area", label: "Stacked Area Chart" },
    { value: "pie", label: "Pie Chart" },
    { value: "donut", label: "Donut Chart" },
    { value: "scatter", label: "Scatter Plot" },
  ];

  const colorSchemes: { value: ColorSchemeName; label: string }[] = [
    { value: "default", label: "Default" },
    { value: "vibrant", label: "Vibrant" },
    { value: "pastel", label: "Pastel" },
    { value: "professional", label: "Professional" },
    { value: "monochrome", label: "Monochrome" },
  ];

  const numericColumns = columns.filter((c) => c.type === "number");
  const allColumns = columns;
  const colors =
    COLOR_SCHEMES[config.colorScheme as ColorSchemeName] ||
    COLOR_SCHEMES.default;

  const aggregationTypes: { value: AggregationType; label: string }[] = [
    { value: "none", label: "None (Raw Data)" },
    { value: "sum", label: "Sum" },
    { value: "avg", label: "Average" },
    { value: "count", label: "Count" },
    { value: "min", label: "Minimum" },
    { value: "max", label: "Maximum" },
  ];

  const updateConfig = (updates: Partial<ChartConfig>) => {
    onConfigChange({ ...config, ...updates });
  };

  const updateAggregation = (updates: Partial<typeof config.aggregation>) => {
    onConfigChange({
      ...config,
      aggregation: { ...config.aggregation, ...updates },
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Configure Chart</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Chart Type */}
        <div className="space-y-2">
          <Label>Chart Type</Label>
          <Select
            value={config.type}
            onValueChange={(value) =>
              updateConfig({ type: value as ChartType })
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {chartTypes.map((type) => (
                <SelectItem key={type.value} value={type.value}>
                  {type.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Chart Title */}
        <div className="space-y-2">
          <Label>Chart Title</Label>
          <Input
            value={config.title}
            onChange={(e) => updateConfig({ title: e.target.value })}
            placeholder="Enter chart title"
          />
        </div>

        {/* Pie and Donut Chart Configuration */}
        {(config.type === "pie" || config.type === "donut") && (
          <>
            <div className="space-y-2">
              <Label>Category Column</Label>
              <Select
                value={config.category || ""}
                onValueChange={(value) => updateConfig({ category: value })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select category column" />
                </SelectTrigger>
                <SelectContent>
                  {allColumns.map((col) => (
                    <SelectItem key={col.name} value={col.name}>
                      {col.name} ({col.type})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Value Column</Label>
              <Select
                value={config.value || ""}
                onValueChange={(value) => updateConfig({ value })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select value column" />
                </SelectTrigger>
                <SelectContent>
                  {numericColumns.map((col) => (
                    <SelectItem key={col.name} value={col.name}>
                      {col.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {numericColumns.length === 0 && (
                <p className="text-xs text-red-500">
                  No numeric columns available
                </p>
              )}
            </div>
          </>
        )}

        {/* Line, Bar, Area, Scatter Configuration */}
        {(config.type === "line" ||
          config.type === "bar" ||
          config.type === "area" ||
          config.type === "stacked-bar" ||
          config.type === "stacked-area" ||
          config.type === "scatter") && (
          <>
            <div className="space-y-2">
              <Label>X-Axis Column</Label>
              <Select
                value={config.xAxis || ""}
                onValueChange={(value) => updateConfig({ xAxis: value })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select X-axis column" />
                </SelectTrigger>
                <SelectContent>
                  {allColumns.map((col) => (
                    <SelectItem key={col.name} value={col.name}>
                      {col.name} ({col.type})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Multi-series support */}
            {(config.type === "line" ||
              config.type === "bar" ||
              config.type === "area" ||
              config.type === "stacked-bar" ||
              config.type === "stacked-area") && (
              <div className="space-y-2">
                <Label>
                  {config.type === "stacked-bar" ||
                  config.type === "stacked-area"
                    ? "Y-Axis Columns (Stack)"
                    : "Y-Axis Columns (Series)"}
                </Label>

                <Select
                  value=""
                  onValueChange={(value) => {
                    const currentYAxes = config.yAxes || [];
                    if (!currentYAxes.includes(value)) {
                      updateConfig({ yAxes: [...currentYAxes, value] });
                    }
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="+ Add series" />
                  </SelectTrigger>
                  <SelectContent>
                    {numericColumns
                      .filter((col) => !(config.yAxes || []).includes(col.name))
                      .map((col) => (
                        <SelectItem key={col.name} value={col.name}>
                          {col.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>

                <div className="flex flex-wrap gap-2 mt-2">
                  {(config.yAxes || []).map((seriesName, idx) => (
                    <div
                      key={seriesName}
                      className="flex items-center gap-1 px-2 py-1 bg-slate-100 border border-slate-200 rounded text-sm"
                    >
                      <div
                        className="w-3 h-3 rounded"
                        style={{ backgroundColor: colors[idx % colors.length] }}
                      />
                      <span>{seriesName}</span>
                      <button
                        onClick={() => {
                          updateConfig({
                            yAxes: (config.yAxes || []).filter(
                              (name) => name !== seriesName,
                            ),
                          });
                        }}
                        className="hover:bg-slate-200 rounded p-0.5"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>

                {(config.yAxes?.length ?? 0) === 0 && (
                  <p className="text-xs text-slate-500">
                    Add one or more numeric columns to display as series
                  </p>
                )}
              </div>
            )}

            {/* Single Y-axis for scatter charts */}
            {config.type === "scatter" && (
              <div className="space-y-2">
                <Label>Y-Axis Column</Label>
                <Select
                  value={config.yAxis || ""}
                  onValueChange={(value) => updateConfig({ yAxis: value })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select Y-axis column" />
                  </SelectTrigger>
                  <SelectContent>
                    {numericColumns.map((col) => (
                      <SelectItem key={col.name} value={col.name}>
                        {col.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </>
        )}

        {/* Color Scheme */}
        <div className="space-y-2">
          <Label>Color Scheme</Label>
          <Select
            value={config.colorScheme}
            onValueChange={(value) => updateConfig({ colorScheme: value })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {colorSchemes.map((scheme) => (
                <SelectItem key={scheme.value} value={scheme.value}>
                  <div className="flex items-center gap-2">
                    <div className="flex gap-1">
                      {COLOR_SCHEMES[scheme.value]
                        .slice(0, 5)
                        .map((color, idx) => (
                          <div
                            key={idx}
                            className="w-4 h-4 rounded"
                            style={{ backgroundColor: color }}
                          />
                        ))}
                    </div>
                    {scheme.label}
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Aggregation Section */}
        {(config.type === "line" ||
          config.type === "bar" ||
          config.type === "area" ||
          config.type === "pie" ||
          config.type === "donut") && (
          <div className="space-y-3 pt-3 border-t">
            <div className="flex items-center justify-between">
              <Label className="text-base font-semibold">
                Data Aggregation (Group By)
              </Label>
              <Button
                variant={config.aggregation.enabled ? "default" : "outline"}
                size="sm"
                onClick={() =>
                  updateAggregation({
                    enabled: !config.aggregation.enabled,
                    aggregationType: config.aggregation.enabled
                      ? "none"
                      : "sum",
                  })
                }
              >
                {config.aggregation.enabled ? "Enabled" : "Disabled"}
              </Button>
            </div>

            {config.aggregation.enabled && (
              <>
                <div className="space-y-2">
                  <Label>Group By Column</Label>
                  <Select
                    value={config.aggregation.groupBy || ""}
                    onValueChange={(value) =>
                      updateAggregation({ groupBy: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select column to group by" />
                    </SelectTrigger>
                    <SelectContent>
                      {allColumns.map((col) => (
                        <SelectItem key={col.name} value={col.name}>
                          {col.name} ({col.type})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Aggregate Column</Label>
                  <Select
                    value={config.aggregation.aggregateColumn || ""}
                    onValueChange={(value) =>
                      updateAggregation({ aggregateColumn: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select column to aggregate" />
                    </SelectTrigger>
                    <SelectContent>
                      {config.aggregation.aggregationType === "count"
                        ? allColumns.map((col) => (
                            <SelectItem key={col.name} value={col.name}>
                              {col.name}
                            </SelectItem>
                          ))
                        : numericColumns.map((col) => (
                            <SelectItem key={col.name} value={col.name}>
                              {col.name}
                            </SelectItem>
                          ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Aggregation Function</Label>
                  <Select
                    value={config.aggregation.aggregationType}
                    onValueChange={(value) =>
                      updateAggregation({
                        aggregationType: value as AggregationType,
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {aggregationTypes
                        .filter((t) => t.value !== "none")
                        .map((type) => (
                          <SelectItem key={type.value} value={type.value}>
                            {type.label}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {config.aggregation.aggregateColumn && (
                    <p className="text-xs text-slate-500">
                      Will calculate:{" "}
                      {getAggregationLabel(
                        config.aggregation.aggregationType,
                        config.aggregation.aggregateColumn,
                      )}
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* Toggle Options */}
        <div className="space-y-2 pt-3 border-t">
          <div className="flex items-center gap-2">
            <Button
              variant={config.showLegend ? "default" : "outline"}
              size="sm"
              onClick={() => updateConfig({ showLegend: !config.showLegend })}
            >
              {config.showLegend ? "Hide" : "Show"} Legend
            </Button>
            <Button
              variant={config.showGrid ? "default" : "outline"}
              size="sm"
              onClick={() => updateConfig({ showGrid: !config.showGrid })}
            >
              {config.showGrid ? "Hide" : "Show"} Grid
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
