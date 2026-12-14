import { useEffect, useState, useSyncExternalStore } from "react";
import { drawersStore } from "./drawersStore";
import { resolveMimeType } from "./drawersUtils";

/** Re-render whenever the Drawers store changes. */
export function useDrawers(): number {
  return useSyncExternalStore(
    (listener) => drawersStore.subscribe(listener),
    () => drawersStore.getVersion(),
  );
}

/**
 * The body with its real content type. A blob URL is served with the blob's
 * type, and without one browsers won't render a PDF inline (an <img> mostly
 * sniffs, but an SVG needs its type too).
 */
function withType(id: string, blob: Blob): Blob {
  const file = drawersStore.getFile(id);
  if (!file) return blob;
  const type = resolveMimeType({
    name: file.name,
    mimeType: blob.type || file.mimeType,
  });
  return type && type !== blob.type ? new Blob([blob], { type }) : blob;
}

const urlCache = new Map<string, Promise<string | null>>();

/**
 * Object URL for a stored file body, cached for the session. Keyed by when
 * the file last changed: a synced file can get new content under its id.
 */
export function getObjectUrl(id: string): Promise<string | null> {
  const key = `${id}:${drawersStore.getFile(id)?.updatedAt ?? ""}`;
  let url = urlCache.get(key);
  if (!url) {
    url = drawersStore
      .getBlob(id)
      .then((blob) => (blob ? URL.createObjectURL(withType(id, blob)) : null))
      .catch(() => null);
    urlCache.set(key, url);
  }
  return url;
}

export function useObjectUrl(id: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const changed = id ? drawersStore.getFile(id)?.updatedAt : undefined;
  useEffect(() => {
    let cancelled = false;
    setUrl(null);
    if (id) getObjectUrl(id).then((u) => !cancelled && setUrl(u));
    return () => {
      cancelled = true;
    };
  }, [id, changed]);
  return url;
}
