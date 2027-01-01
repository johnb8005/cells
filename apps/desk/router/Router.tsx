import React, {
  useState,
  useEffect,
  useLayoutEffect,
  Suspense,
  lazy,
} from "react";
import { Home } from "./Home";
import { Launcher } from "./Launcher";
import { Terms } from "./Terms";
import "./Router.css";
import { ROUTE_BASE as BASE_PATH } from "@desk/platform/config";
import { pwaAppForRoute } from "@desk/platform/pwa/apps";
import { applyAppHead, usePwa } from "@desk/platform/pwa/client";
import { UpdateToast } from "@desk/platform/pwa/PwaControls";
import { DesktopUpdateToast } from "@desk/platform/DesktopUpdateToast";
import { IN_SHELL } from "@desk/platform/shellHost";
import { VaultDialogHost } from "@desk/zk/ui/VaultConnect";

// The Desk shell (tabs) around the apps; each tab loads an app's route in a
// frame, where this same router shows just that app
const Shell = lazy(() =>
  import("../shell/Shell").then((m) => ({ default: m.Shell })),
);

// Lazy load the apps for better performance
const SheetsApp = lazy(() =>
  import("@desk/cells/App").then((m) => ({ default: m.App })),
);
const DocsApp = lazy(() =>
  import("@desk/letter/DocsApp").then((m) => ({ default: m.DocsApp })),
);
const DrawersApp = lazy(() =>
  import("@desk/drawers/DrawersApp").then((m) => ({ default: m.DrawersApp })),
);
const BoardsApp = lazy(() =>
  import("@desk/boards/BoardsApp").then((m) => ({ default: m.BoardsApp })),
);

const NotesApp = lazy(() =>
  import("@desk/notes/NotesApp").then((m) => ({ default: m.NotesApp })),
);

const CalendarApp = lazy(() =>
  import("@desk/calendar/CalendarApp").then((m) => ({
    default: m.CalendarApp,
  })),
);

const MessagesApp = lazy(() =>
  import("@desk/messages/MessagesApp").then((m) => ({
    default: m.MessagesApp,
  })),
);

const ContactsApp = lazy(() =>
  import("@desk/contacts/ContactsApp").then((m) => ({
    default: m.ContactsApp,
  })),
);

const MailApp = lazy(() =>
  import("@desk/mail/MailApp").then((m) => ({
    default: m.MailApp,
  })),
);

const ReaderApp = lazy(() =>
  import("@desk/reader/ReaderApp").then((m) => ({
    default: m.ReaderApp,
  })),
);

type Route =
  | "home"
  | "cells"
  | "docs"
  | "drawers"
  | "boards"
  | "notes"
  | "calendar"
  | "messages"
  | "contacts"
  | "mail"
  | "reader"
  | "apps"
  | "terms";

function getRouteFromPath(path: string): Route {
  // Remove base path prefix for route matching
  const routePath = BASE_PATH ? path.replace(BASE_PATH, "") : path;

  if (routePath.startsWith("/cells")) return "cells";
  if (routePath.startsWith("/docs")) return "docs";
  if (routePath.startsWith("/drawers")) return "drawers";
  if (routePath.startsWith("/boards")) return "boards";
  if (routePath.startsWith("/notes")) return "notes";
  if (routePath.startsWith("/calendar")) return "calendar";
  if (routePath.startsWith("/messages")) return "messages";
  if (routePath.startsWith("/contacts")) return "contacts";
  if (routePath.startsWith("/mail")) return "mail";
  if (routePath.startsWith("/reader")) return "reader";
  if (routePath.startsWith("/terms")) return "terms";
  if (routePath === "/apps" || routePath.startsWith("/apps/")) return "apps";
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
  return IN_SHELL ? <AppRouter /> : <TopRouter />;
}

/**
 * The window itself: the landing page at the root in a browser, and the
 * Desk shell for everything else (and for the root once Desk is installed).
 */
function TopRouter() {
  const [route, setRoute] = useState<Route>(() =>
    getRouteFromPath(window.location.pathname),
  );
  const { standalone } = usePwa();

  useEffect(() => {
    const handlePopState = () =>
      setRoute(getRouteFromPath(window.location.pathname));
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useLayoutEffect(() => {
    if (route === "home" || route === "terms") applyAppHead(pwaAppForRoute(""));
  }, [route]);

  const navigate = (path: string) => {
    const fullPath = BASE_PATH + path;
    window.history.pushState({}, "", fullPath);
    setRoute(getRouteFromPath(fullPath));
  };

  return (
    <Suspense fallback={<LoadingSpinner />}>
      {route === "terms" ? (
        <Terms onNavigate={navigate} />
      ) : route === "home" && !standalone ? (
        <Home onNavigate={navigate} />
      ) : (
        <Shell />
      )}
      <UpdateToast />
      <DesktopUpdateToast />
    </Suspense>
  );
}

/** One app, inside a shell tab. */
function AppRouter() {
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
      {(route === "home" || route === "apps") && (
        <Launcher onNavigate={navigate} />
      )}
      {route === "terms" && <Terms onNavigate={navigate} />}
      {route === "cells" && <SheetsApp />}
      {route === "docs" && <DocsApp />}
      {route === "drawers" && <DrawersApp />}
      {route === "boards" && <BoardsApp onNavigate={navigate} />}
      {route === "notes" && <NotesApp />}
      {route === "calendar" && <CalendarApp />}
      {route === "messages" && <MessagesApp />}
      {route === "contacts" && <ContactsApp />}
      {route === "mail" && <MailApp />}
      {route === "reader" && <ReaderApp />}
      {/* The shell shows the vault dialog; this is for a shell that can't */}
      <VaultDialogHost />
    </Suspense>
  );
}
