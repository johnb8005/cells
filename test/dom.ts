// Browser globals (happy-dom) for the Letter tests, which work on real DOM
// trees. Registered per test file and removed afterwards so the other
// suites keep running without a DOM.

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll } from "bun:test";

export function useDom() {
  beforeAll(() => {
    if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register();
  });
  afterAll(async () => {
    if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
  });
}
