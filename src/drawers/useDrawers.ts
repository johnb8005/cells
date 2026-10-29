import { useEffect, useState, useSyncExternalStore } from "react";
import { drawersStore } from "./drawersStore";

/** Re-render whenever the Drawers store changes. */
export function useDrawers(): number {
  return useSyncExternalStore(
    (listener) => drawersStore.subscribe(listener),
    () => drawersStore.getVersion(),
  );
}

const urlCache = new Map<string, Promise<string | null>>();

/** Object URL for a stored file body (cached for the session; ids never change content). */
export function getObjectUrl(id: string): Promise<string | null> {
  let url = urlCache.get(id);
  if (!url) {
    url = drawersStore
      .getBlob(id)
      .then((blob) => (blob ? URL.createObjectURL(blob) : null))
      .catch(() => null);
    urlCache.set(id, url);
  }
  return url;
}

export function useObjectUrl(id: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setUrl(null);
    if (id) getObjectUrl(id).then((u) => !cancelled && setUrl(u));
    return () => {
      cancelled = true;
    };
  }, [id]);
  return url;
}
