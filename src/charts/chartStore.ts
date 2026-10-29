import type { ChartConfig } from "./types";

export interface StoredChart {
  id: string;
  sheetId: string;
  config: ChartConfig;
  position: {
    col: number;
    row: number;
    width: number;
    height: number;
  };
}

class ChartStore {
  private charts: Map<string, StoredChart> = new Map();
  private listeners: Set<() => void> = new Set();

  addChart(chart: StoredChart): void {
    this.charts.set(chart.id, chart);
    this.notifyListeners();
  }

  removeChart(id: string): void {
    this.charts.delete(id);
    this.notifyListeners();
  }

  updateChart(id: string, updates: Partial<StoredChart>): void {
    const chart = this.charts.get(id);
    if (chart) {
      this.charts.set(id, { ...chart, ...updates });
      this.notifyListeners();
    }
  }

  getChart(id: string): StoredChart | undefined {
    return this.charts.get(id);
  }

  getChartsForSheet(sheetId: string): StoredChart[] {
    return Array.from(this.charts.values()).filter(
      (c) => c.sheetId === sheetId,
    );
  }

  getAllCharts(): StoredChart[] {
    return Array.from(this.charts.values());
  }

  clearCharts(): void {
    this.charts.clear();
    this.notifyListeners();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyListeners(): void {
    this.listeners.forEach((fn) => fn());
  }

  // Serialize for storage/export
  toJSON(): StoredChart[] {
    return Array.from(this.charts.values());
  }

  // Load from storage/import
  fromJSON(data: StoredChart[]): void {
    this.charts.clear();
    data.forEach((chart) => this.charts.set(chart.id, chart));
    this.notifyListeners();
  }
}

export const chartStore = new ChartStore();
