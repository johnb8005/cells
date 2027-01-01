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
  /** While set, every call waits for this promise before it is answered. */
  hold: Promise<void> | null;
  /** Passkeys: credential id -> its token, wrapped key and bound vault. */
  credentials: Map<
    string,
    { token: string; wrapped: string | null; vault: string | null }
  >;
}

export function fakeZkServer(): FakeZkServer {
  const sessions = new Map<string, string>(); // token -> vaultId
  const blobs = new Map<string, { data: Uint8Array; etag: string }>(); // vaultId/id
  // Like the real server: the ETag is the hex SHA-256 of the bytes
  const sha256 = async (data: Uint8Array) =>
    Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", data as BufferSource),
      ),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
  type Role = "viewer" | "editor";
  interface Share {
    owner: string;
    verifier: string | null;
    linkWrappedKey: string | null;
    linkRole: Role;
    manifest: string;
    blobIds: string[];
    members: {
      memberId: string;
      vault: string;
      name: string;
      joinedAt: number;
      role: Role;
    }[];
  }
  const shares = new Map<string, Share>();
  const recovery = new Map<string, Uint8Array>();
  const requests: string[] = [];
  const credentials: FakeZkServer["credentials"] = new Map();
  const b64url = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  const random = () => b64url(crypto.getRandomValues(new Uint8Array(16)));
  let tokens = 0;

  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const vaultOf = (req: Request) =>
    sessions.get(
      req.headers.get("Authorization")?.replace("Bearer ", "") ?? "",
    );

  const server: FakeZkServer = {
    fetch: async (req) => {
      if (server.offline) throw new TypeError("Failed to fetch");
      if (server.hold) await server.hold;
      return handle(req);
    },
    allBytes: () => [...blobs.values()].map((b) => b.data),
    blobIds: () => [...blobs.keys()].map((k) => k.split("/")[1]),
    requests,
    offline: false,
    hold: null,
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
      if (req.method === "GET") {
        const current = blobs.get(key);
        if (!current) return json({ error: "Not found" }, 404);
        return new Response(current.data.slice().buffer, {
          headers: { ETag: `"${current.etag}"` },
        });
      }
      if (req.method === "PUT") {
        // Read and hash first: the check and the write must not be split
        // by an await, or two racing writes would both pass the check
        const data = new Uint8Array(await req.arrayBuffer());
        const etag = await sha256(data);
        const current = blobs.get(key);
        const ifMatch = req.headers.get("If-Match");
        const ifNone = req.headers.get("If-None-Match");
        if (ifNone === "*" && current) return json({ error: "Exists" }, 412);
        if (ifMatch && (!current || ifMatch !== `"${current.etag}"`))
          return json({ error: "Changed" }, 412);
        blobs.set(key, { data, etag });
        return Response.json({ ok: true }, { headers: { ETag: `"${etag}"` } });
      }
      if (req.method === "DELETE") {
        blobs.delete(key);
        return new Response(null, { status: 204 });
      }
    }

    // Share links, as zk-store's routes/share.rs answers them
    const verify = async (proof: string | null) =>
      proof
        ? sha256(Uint8Array.from(atob(proof), (c) => c.charCodeAt(0)))
        : null;
    if (path === "/share" && req.method === "POST") {
      const vault = vaultOf(req);
      if (!vault) return json({ error: "Unauthorized" }, 401);
      const body = (await req.json()) as {
        linkProof: string;
        linkWrappedKey: string;
        manifest: string;
        blobIds: string[];
        linkRole?: Role;
      };
      const id = crypto.randomUUID().replace(/-/g, "");
      shares.set(id, {
        owner: vault,
        verifier: await verify(body.linkProof),
        linkWrappedKey: body.linkWrappedKey,
        linkRole: body.linkRole ?? "viewer",
        manifest: body.manifest,
        blobIds: body.blobIds,
        members: [],
      });
      return json({ shareId: id });
    }
    const shareMatch = path.match(
      /^\/share\/([^/]+)(?:\/(link|join|members|blob)(?:\/([^/]+))?)?$/,
    );
    if (shareMatch) {
      const [, id, sub, arg] = shareMatch;
      const share = shares.get(id!);
      if (!share) return json({ error: "Share not found" }, 404);
      if (sub === "link" && req.method === "GET") {
        const given = await verify(req.headers.get("X-Share-Proof"));
        if (!share.verifier || given !== share.verifier)
          return json({ error: "This link was turned off or reset" }, 404);
        return json({
          linkWrappedKey: share.linkWrappedKey,
          manifest: share.manifest,
          linkRole: share.linkRole,
        });
      }
      const vault = vaultOf(req);
      if (!vault) return json({ error: "Unauthorized" }, 401);
      const isOwner = share.owner === vault;
      const me = share.members.find((m) => m.vault === vault);
      if (!sub) {
        if (req.method === "GET") {
          if (!isOwner && !me)
            return json(
              { error: "You no longer have access to this share" },
              403,
            );
          const members = share.members.filter((m) => isOwner || m === me);
          return json({
            role: isOwner ? "owner" : "member",
            manifest: share.manifest,
            members: members.map((m) => ({
              memberId: m.memberId,
              name: m.name,
              joinedAt: m.joinedAt,
              role: m.role,
            })),
            linkActive: !!share.verifier,
            linkRole: share.linkRole,
            canEdit: isOwner || me?.role === "editor",
            createdAt: 0,
          });
        }
        if (!isOwner) return json({ error: "Share not found" }, 404);
        if (req.method === "PUT") {
          const body = (await req.json()) as {
            manifest: string;
            blobIds: string[];
          };
          share.manifest = body.manifest;
          share.blobIds = body.blobIds;
          return json({ ok: true });
        }
        if (req.method === "DELETE") {
          shares.delete(id!);
          return json({ ok: true });
        }
      }
      if (sub === "link" && req.method === "PUT" && isOwner) {
        const body = (await req.json()) as {
          linkProof: string;
          linkWrappedKey: string;
          linkRole?: Role;
        };
        share.verifier = await verify(body.linkProof);
        share.linkWrappedKey = body.linkWrappedKey;
        if (body.linkRole) share.linkRole = body.linkRole;
        return json({ ok: true });
      }
      if (sub === "join" && req.method === "POST") {
        const body = (await req.json()) as { linkProof: string; name: string };
        if (
          !share.verifier ||
          (await verify(body.linkProof)) !== share.verifier
        )
          return json({ error: "This link was turned off or reset" }, 404);
        if (isOwner) return json({ error: "This is your own share" }, 400);
        const order = (r: Role) => (r === "editor" ? 1 : 0);
        if (me) {
          me.name = body.name;
          if (order(share.linkRole) > order(me.role)) me.role = share.linkRole;
          return json({ memberId: me.memberId, role: me.role });
        }
        const member = {
          memberId: crypto.randomUUID().slice(0, 12),
          vault,
          name: body.name,
          joinedAt: Math.floor(Date.now() / 1000),
          role: share.linkRole,
        };
        share.members.push(member);
        return json({ memberId: member.memberId, role: member.role });
      }
      if (sub === "members" && arg) {
        const member = share.members.find((m) => m.memberId === arg);
        if (!member || (!isOwner && member !== me))
          return json({ error: "Member not found" }, 404);
        if (req.method === "DELETE") {
          share.members = share.members.filter((m) => m !== member);
          return json({ ok: true });
        }
        if (req.method === "PUT" && isOwner) {
          member.role = ((await req.json()) as { role: Role }).role;
          return json({ ok: true });
        }
      }
      if (sub === "blob" && arg) {
        if (!isOwner && !me)
          return json(
            { error: "You no longer have access to this share" },
            403,
          );
        if (!share.blobIds.includes(arg))
          return json({ error: "Not in this share" }, 404);
        const key = `${share.owner}/${arg}`;
        const current = blobs.get(key);
        if (req.method === "GET") {
          if (!current) return json({ error: "Not found" }, 404);
          return new Response(current.data.slice().buffer, {
            headers: { ETag: `"${current.etag}"` },
          });
        }
        if (req.method === "PUT") {
          if (!isOwner && me?.role !== "editor")
            return json({ error: "You can only view this share" }, 403);
          const ifMatch = req.headers.get("If-Match");
          if (!ifMatch) return json({ error: "If-Match is required" }, 428);
          const data = new Uint8Array(await req.arrayBuffer());
          const etag = await sha256(data);
          const latest = blobs.get(key);
          if (!latest) return json({ error: "Not found" }, 404);
          if (ifMatch !== `"${latest.etag}"`)
            return json({ error: "Blob changed" }, 412);
          blobs.set(key, { data, etag });
          return Response.json(
            { ok: true },
            { headers: { ETag: `"${etag}"` } },
          );
        }
      }
    }

    return json({ error: `No route for ${req.method} ${path}` }, 404);
  }

  return server;
}
