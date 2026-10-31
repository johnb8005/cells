// In-memory stand-in for a ZK Store server, covering the calls a vault
// session and file storage make: sessions, blobs with ETags, recovery blobs.
// It keeps bytes exactly as received, so tests can check nothing readable
// ever reaches the server.

export interface FakeZkServer {
  fetch: (request: Request) => Promise<Response>;
  /** Every blob body the server holds, for all vaults. */
  allBytes(): Uint8Array[];
  blobIds(): string[];
  requests: string[];
  /** While true every call fails like fetch does without a network. */
  offline: boolean;
}

export function fakeZkServer(): FakeZkServer {
  const sessions = new Map<string, string>(); // token -> vaultId
  const blobs = new Map<string, { data: Uint8Array; etag: number }>(); // vaultId/id
  const recovery = new Map<string, Uint8Array>();
  const requests: string[] = [];
  let etags = 0;
  let tokens = 0;

  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const vaultOf = (req: Request) =>
    sessions.get(
      req.headers.get("Authorization")?.replace("Bearer ", "") ?? "",
    );

  const server: FakeZkServer = {
    fetch: async (req) => {
      if (server.offline) throw new TypeError("Failed to fetch");
      return handle(req);
    },
    allBytes: () => [...blobs.values()].map((b) => b.data),
    blobIds: () => [...blobs.keys()].map((k) => k.split("/")[1]),
    requests,
    offline: false,
  };

  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    requests.push(`${req.method} ${path}`);

    if (path === "/vault/session" && req.method === "POST") {
      const { proof } = (await req.json()) as { proof: string };
      const digest = new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(proof)),
      );
      const vaultId = Array.from(digest.slice(0, 8), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      const token = `t${++tokens}`;
      sessions.set(token, vaultId);
      return json({ token, vaultId });
    }

    const recoveryMatch = path.match(/^\/recovery\/([^/]+)$/);
    if (recoveryMatch) {
      const id = recoveryMatch[1];
      if (req.method === "GET") {
        const data = recovery.get(id);
        return data
          ? new Response(data.slice().buffer)
          : json({ error: "Recovery phrase not found" }, 404);
      }
      if (!vaultOf(req)) return json({ error: "Unauthorized" }, 401);
      if (req.method === "PUT") {
        recovery.set(id, new Uint8Array(await req.arrayBuffer()));
        return new Response(null, { status: 204 });
      }
      recovery.delete(id);
      return new Response(null, { status: 204 });
    }

    const blobMatch = path.match(/^\/blob\/([^/]+)$/);
    if (blobMatch) {
      const vault = vaultOf(req);
      if (!vault) return json({ error: "Unauthorized" }, 401);
      const key = `${vault}/${decodeURIComponent(blobMatch[1])}`;
      const current = blobs.get(key);
      if (req.method === "GET") {
        if (!current) return json({ error: "Not found" }, 404);
        return new Response(current.data.slice().buffer, {
          headers: { ETag: `"${current.etag}"` },
        });
      }
      if (req.method === "PUT") {
        const ifMatch = req.headers.get("If-Match");
        const ifNone = req.headers.get("If-None-Match");
        if (ifNone === "*" && current) return json({ error: "Exists" }, 412);
        if (ifMatch && (!current || ifMatch !== `"${current.etag}"`))
          return json({ error: "Changed" }, 412);
        blobs.set(key, {
          data: new Uint8Array(await req.arrayBuffer()),
          etag: ++etags,
        });
        return new Response(null, { status: 204 });
      }
      if (req.method === "DELETE") {
        blobs.delete(key);
        return new Response(null, { status: 204 });
      }
    }

    return json({ error: `No route for ${req.method} ${path}` }, 404);
  }

  return server;
}
