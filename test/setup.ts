// Test preload (bunfig.toml): minimal browser globals for engine modules
// (the locale store reads localStorage when it is created), and the
// IronCalc WASM loaded from disk so tests can check real formula results.

import init from "@ironcalc/wasm";

if (typeof globalThis.localStorage === "undefined") {
  const items = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    clear: () => items.clear(),
    key: (index: number) => [...items.keys()][index] ?? null,
    get length() {
      return items.size;
    },
  };
}

await init({
  module_or_path: await Bun.file(
    "node_modules/@ironcalc/wasm/wasm_bg.wasm",
  ).arrayBuffer(),
});
