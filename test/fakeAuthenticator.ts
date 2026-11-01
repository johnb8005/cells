// A stand-in for the browser's passkey prompt: makes credentials and, when
// asked, returns a PRF output tied to the credential and salt, like a real
// PRF-capable authenticator would.
import { base64urlToBuffer, bufferToBase64url } from "@nexys/zk-store";
import type { WebAuthnApi } from "../packages/zk/zkPasskey";

export interface FakeAuthenticator extends WebAuthnApi {
  /** Whether new credentials support PRF. */
  prf: boolean;
  /** Next get() picks this credential (default: the newest). */
  choose: string | null;
  ids(): string[];
}

const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

async function prfOutput(
  secret: string,
  salt: BufferSource,
): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, salt);
}

export function fakeAuthenticator(prf = true): FakeAuthenticator {
  const creds = new Map<string, { secret: string; prf: boolean }>();
  const auth: FakeAuthenticator = {
    prf,
    choose: null,
    ids: () => [...creds.keys()],
    async create() {
      const id = bufferToBase64url(
        crypto.getRandomValues(new Uint8Array(16)).buffer,
      );
      creds.set(id, { secret: crypto.randomUUID(), prf: auth.prf });
      const cred = creds.get(id)!;
      return {
        id,
        rawId: base64urlToBuffer(id),
        type: "public-key",
        authenticatorAttachment: "platform",
        response: {
          clientDataJSON: bytes("{}"),
          attestationObject: bytes("att"),
          getTransports: () => ["internal"],
        },
        getClientExtensionResults: () => ({ prf: { enabled: cred.prf } }),
      } as unknown as Credential;
    },
    async get(options) {
      const allowed = options.publicKey?.allowCredentials ?? [];
      const id =
        auth.choose ??
        (allowed.length
          ? bufferToBase64url(allowed[0].id as ArrayBuffer)
          : [...creds.keys()].at(-1));
      const cred = id ? creds.get(id) : undefined;
      if (!id || !cred) throw new DOMException("No passkey", "NotAllowedError");
      const salt = (
        options.publicKey?.extensions as {
          prf?: { eval?: { first: BufferSource } };
        }
      )?.prf?.eval?.first;
      const first =
        cred.prf && salt ? await prfOutput(cred.secret, salt) : undefined;
      return {
        id,
        rawId: base64urlToBuffer(id),
        type: "public-key",
        authenticatorAttachment: "platform",
        response: {
          clientDataJSON: bytes("{}"),
          authenticatorData: bytes("ad"),
          signature: bytes("sig"),
          userHandle: null,
        },
        getClientExtensionResults: () =>
          first ? { prf: { results: { first } } } : {},
      } as unknown as Credential;
    },
  };
  return auth;
}
