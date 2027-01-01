// Desk service worker, bundled by scripts/build.ts into dist/sw.js with the
// precache list and version injected. One worker at the deployment base
// serves every app (Cells, Letters, Boards, Drawers and the Desk home).
//
// - The build output is precached under a cache named after its content
//   hash, so a new deploy installs a new worker in the background.
// - The new worker waits until the page asks it to take over (the update
//   toast), so a running app never mixes old and new bundles.
// - Navigations get the cached app shell; the router picks the app.
// - WASM (jsDelivr in production, same origin in local dev) is cached on
//   first use and precached when possible, so Cells works offline.
import {
  CDN_CACHE,
  PRECACHE_PREFIX,
  isCacheableCdnUrl,
  isPrecacheEntry,
  type PrecacheEntry,
} from "./precache";

declare const __PRECACHE__: PrecacheEntry[];
declare const __CDN_PRECACHE__: string[];
declare const __VERSION__: string;

// The DOM lib is in scope for the rest of the app, so describe the bits of
// the service worker global we use instead of pulling in lib.webworker.
interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  request: Request;
  respondWith(response: Response | Promise<Response>): void;
}
interface ExtendableMessageEvent extends ExtendableEvent {
  data: unknown;
}
interface ServiceWorkerScope {
  location: Location;
  registration: ServiceWorkerRegistration;
  clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(
    type: "install" | "activate",
    cb: (e: ExtendableEvent) => void,
  ): void;
  addEventListener(type: "fetch", cb: (e: FetchEvent) => void): void;
  addEventListener(
    type: "message",
    cb: (e: ExtendableMessageEvent) => void,
  ): void;
  addEventListener(
    type: "notificationclick",
    cb: (e: NotificationClickEvent) => void,
  ): void;
}
interface NotificationClickEvent extends ExtendableEvent {
  notification: { data: unknown; close(): void };
}
interface WindowClientLike {
  url: string;
  frameType?: string;
  focus(): Promise<unknown>;
  postMessage(message: unknown): void;
}
interface ClientsLike {
  matchAll(options: {
    type: "window";
    includeUncontrolled: boolean;
  }): Promise<WindowClientLike[]>;
  openWindow(url: string): Promise<unknown>;
}

const sw = self as unknown as ServiceWorkerScope;
const CACHE = `${PRECACHE_PREFIX}${__VERSION__}`;
const MANIFEST_KEY = "__precache-manifest__";
const SHELL = "index.html";

const scopeUrl = new URL(sw.registration.scope);
const toUrl = (path: string) => new URL(path, scopeUrl).href;

async function previousManifests(): Promise<Map<string, [Cache, string]>> {
  // url -> [cache holding it, revision], from older precaches
  const found = new Map<string, [Cache, string]>();
  for (const name of await caches.keys()) {
    if (!name.startsWith(PRECACHE_PREFIX) || name === CACHE) continue;
    const cache = await caches.open(name);
    const res = await cache.match(MANIFEST_KEY);
    if (!res) continue;
    const entries: unknown = await res.json().catch(() => []);
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (isPrecacheEntry(entry)) found.set(entry.url, [cache, entry.revision]);
    }
  }
  return found;
}

async function precache() {
  const cache = await caches.open(CACHE);
  const previous = await previousManifests();
  await Promise.all(
    __PRECACHE__.map(async ({ url, revision }) => {
      const key = toUrl(url);
      // Unchanged files (most hashed chunks) are copied, not downloaded
      const old = previous.get(url);
      if (old && old[1] === revision) {
        const res = await old[0].match(key);
        if (res) return cache.put(key, res);
      }
      const res = await fetch(key, { cache: "reload" });
      if (!res.ok) throw new Error(`Precache failed for ${url}: ${res.status}`);
      await cache.put(key, res);
    }),
  );
  await cache.put(MANIFEST_KEY, Response.json(__PRECACHE__));

  // Best effort: a blocked CDN must not stop the app shell from installing
  const cdn = await caches.open(CDN_CACHE);
  await Promise.all(
    __CDN_PRECACHE__.map(async (url) => {
      if (await cdn.match(url)) return;
      try {
        const res = await fetch(url, { mode: "cors" });
        if (res.ok) await cdn.put(url, res);
      } catch {
        // Cached on first use instead
      }
    }),
  );
}

sw.addEventListener("install", (event) => {
  event.waitUntil(precache());
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(PRECACHE_PREFIX) && name !== CACHE) {
          await caches.delete(name);
        }
      }
      // Drop WASM from package versions this build no longer uses
      const cdn = await caches.open(CDN_CACHE);
      for (const request of await cdn.keys()) {
        const url = new URL(request.url);
        if (isCacheableCdnUrl(url) && !__CDN_PRECACHE__.includes(url.href)) {
          await cdn.delete(request);
        }
      }
      // First install: control the open page right away so it works offline.
      // Updates only get here after the page asked for skipWaiting.
      await sw.clients.claim();
    })(),
  );
});

// A tapped notification (Messages shows them from here where the page
// can't, as in Chrome on Android): bring Desk forward on that route
sw.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data as { path?: unknown } | null;
  const path =
    typeof data?.path === "string" && data.path.startsWith("/")
      ? data.path
      : "/";
  const clients = (sw as unknown as { clients: ClientsLike }).clients;
  event.waitUntil(
    (async () => {
      const open = await clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      // The window itself, not a tab's frame: it's the one that opens routes
      const client = open.find((c) => c.frameType === "top-level") ?? open[0];
      if (client) {
        await client.focus().catch(() => {});
        client.postMessage({ type: "desk-notification-click", path });
      } else await clients.openWindow(toUrl(path.slice(1)));
    })(),
  );
});

sw.addEventListener("message", (event) => {
  const data = event.data as { type?: string } | null;
  if (data?.type === "SKIP_WAITING") event.waitUntil(sw.skipWaiting());
});

async function fromPrecache(url: string): Promise<Response | undefined> {
  const cache = await caches.open(CACHE);
  return cache.match(url, { ignoreSearch: true });
}

async function cacheFirst(request: Request, cacheName: string) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

sw.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.origin === scopeUrl.origin) {
    if (!url.pathname.startsWith(scopeUrl.pathname)) return;
    const path = url.origin + url.pathname;

    if (request.mode === "navigate") {
      event.respondWith(
        (async () => {
          // A real file (e.g. an icon opened in a tab) wins over the shell
          const file =
            path === scopeUrl.href ? undefined : await fromPrecache(path);
          return file ?? (await fromPrecache(toUrl(SHELL))) ?? fetch(request);
        })(),
      );
      return;
    }

    event.respondWith(
      (async () => {
        const hit = await fromPrecache(path);
        if (hit) return hit;
        // Local dev serves the WASM from the origin root instead of the CDN
        if (url.pathname.endsWith(".wasm"))
          return cacheFirst(request, CDN_CACHE);
        return fetch(request);
      })(),
    );
    return;
  }

  // jsDelivr URLs are pinned to a package version, so they never change
  if (isCacheableCdnUrl(url)) {
    event.respondWith(cacheFirst(request, CDN_CACHE));
  }
});
