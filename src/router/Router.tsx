import React, {
  useState,
  useEffect,
  useLayoutEffect,
  Suspense,
  lazy,
} from "react";
import { Home } from "./Home";
import { Terms } from "./Terms";
import "./Router.css";
import { detectBase } from "../config";
import { pwaAppForRoute } from "../pwa/apps";
import { applyAppHead } from "../pwa/client";
import { UpdateToast } from "../pwa/PwaControls";

// Lazy load the apps for better performance
const SheetsApp = lazy(() =>
  import("../App").then((m) => ({ default: m.App })),
);
const DocsApp = lazy(() =>
  import("../docs/DocsApp").then((m) => ({ default: m.DocsApp })),
);
const DrawersApp = lazy(() =>
  import("../drawers/DrawersApp").then((m) => ({ default: m.DrawersApp })),
);
const BoardsApp = lazy(() =>
  import("../boards/BoardsApp").then((m) => ({ default: m.BoardsApp })),
);

type Route = "home" | "cells" | "docs" | "drawers" | "boards" | "terms";

// Detect base path for subdirectory deployments (e.g., /desk or /p/<uuid>/<secret>)
function getBasePath(): string {
  return detectBase(window.location.pathname);
}

const BASE_PATH = getBasePath();

function getRouteFromPath(path: string): Route {
  // Remove base path prefix for route matching
  const routePath = BASE_PATH ? path.replace(BASE_PATH, "") : path;

  if (routePath.startsWith("/cells")) return "cells";
  if (routePath.startsWith("/docs")) return "docs";
  if (routePath.startsWith("/drawers")) return "drawers";
  if (routePath.startsWith("/boards")) return "boards";
  if (routePath.startsWith("/terms")) return "terms";
  return "home";
}

function LoadingSpinner() {
  return (
    <div className="loading-container">
      <div className="loading-spinner" />
      <p>Loading...</p>
    </div>
  );
}

export function Router() {
  const [route, setRoute] = useState<Route>(() =>
    getRouteFromPath(window.location.pathname),
  );

  // Each app has its own manifest, so the browser installs the app on screen
  useLayoutEffect(() => {
    const path = window.location.pathname;
    applyAppHead(
      pwaAppForRoute(BASE_PATH ? path.replace(BASE_PATH, "") : path),
    );
  }, [route]);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(getRouteFromPath(window.location.pathname));
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const navigate = (path: string) => {
    const fullPath = BASE_PATH + path;
    window.history.pushState({}, "", fullPath);
    setRoute(getRouteFromPath(fullPath));
  };

  return (
    <Suspense fallback={<LoadingSpinner />}>
      {route === "home" && <Home onNavigate={navigate} />}
      {route === "terms" && <Terms onNavigate={navigate} />}
      {route === "cells" && <SheetsApp />}
      {route === "docs" && <DocsApp />}
      {route === "drawers" && <DrawersApp />}
      {route === "boards" && <BoardsApp onNavigate={navigate} />}
      <UpdateToast />
    </Suspense>
  );
}

// Export for use by other components (e.g., ProductSwitcher)
export { BASE_PATH };
