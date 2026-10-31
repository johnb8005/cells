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
  /** Passkeys: credential id -> its token, wrapped key and bound vault. */
  credentials: Map<
    string,
    { token: string; wrapped: string | null; vault: string | null }
  >;
}

export function fakeZkServer(): FakeZkServer {
  const sessions = new Map<string, string>(); // token -> vaultId
  const blobs = new Map<string, { data: Uint8Array; etag: number }>(); // vaultId/id
  const recovery = new Map<string, Uint8Array>();
  const requests: string[] = [];
  const credentials: FakeZkServer["credentials"] = new Map();
  const b64url = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  const random = () => b64url(crypto.getRandomValues(new Uint8Array(16)));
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
    credentials,
  };

  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    requests.push(`${req.method} ${path}`);

    // Passkey ceremonies, without verifying signatures (the browser is faked too)
    if (path === "/auth/register/options" && req.method === "POST") {
      return json({
        challengeId: random(),
        options: {
          challenge: random(),
          rp: { id: "localhost", name: "ZK Store" },
          user: { id: random(), name: "vault", displayName: "Vault" },
          pubKeyCredParams: [{ alg: -7, type: "public-key" }],
          authenticatorSelection: { residentKey: "preferred" },
          attestation: "none",
          extensions: {},
          timeout: 60000,
        },
      });
    }
    if (path === "/auth/register" && req.method === "POST") {
      const { attestation } = (await req.json()) as {
        attestation: { id: string };
      };
      const token = `cred-${++tokens}`;
      credentials.set(attestation.id, { token, wrapped: null, vault: null });
      return json({ credentialId: attestation.id, token });
    }
    if (path === "/auth/authenticate/options" && req.method === "POST") {
      return json({
        challengeId: random(),
        options: {
          challenge: random(),
          rpId: "localhost",
          allowCredentials: [],
          timeout: 60000,
          userVerification: "preferred",
        },
      });
    }
    if (path === "/auth/authenticate" && req.method === "POST") {
      const { assertion } = (await req.json()) as { assertion: { id: string } };
      const cred = credentials.get(assertion.id);
      if (!cred) return json({ error: "Unknown credential" }, 400);
      cred.token = `cred-${++tokens}`;
      return json({
        credentialId: assertion.id,
        token: cred.token,
        wrappedUserPrivKey: cred.wrapped,
      });
    }
    const wrappedMatch = path.match(
      /^\/auth\/credential\/([^/]+)\/wrapped-key$/,
    );
    if (wrappedMatch && req.method === "PUT") {
      const cred = credentials.get(decodeURIComponent(wrappedMatch[1]));
      const token = req.headers.get("Authorization")?.replace("Bearer ", "");
      if (!cred || cred.token !== token)
        return json({ error: "Invalid credential token" }, 401);
      cred.wrapped = (
        (await req.json()) as { wrappedUserPrivKey: string }
      ).wrappedUserPrivKey;
      return new Response(null, { status: 204 });
    }

    if (path === "/vault/session" && req.method === "POST") {
      const { proof, credentialToken } = (await req.json()) as {
        proof: string;
        credentialToken?: string;
      };
      const digest = new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(proof)),
      );
      const vaultId = Array.from(digest.slice(0, 8), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      if (credentialToken) {
        const cred = [...credentials.values()].find(
          (c) => c.token === credentialToken,
        );
        if (!cred) return json({ error: "Invalid credential token" }, 401);
        if (cred.vault && cred.vault !== vaultId)
          return json({ error: "Credential belongs to another vault" }, 403);
        cred.vault = vaultId;
      }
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
