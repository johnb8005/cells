// Passkeys for the ZK Store vault.
//
// zk.nexys.io registers passkeys for the page's own domain (its relying
// party), so Desk gets passkeys only Desk can use. The vault key itself never
// goes to the server in clear: the passkey's PRF output derives a device key
// that wraps the vault key, and the server keeps only that wrapped copy.
// This mirrors the ZK Store web app (same PRF salt and key derivation).
import {
  authenticate,
  authenticateOptions,
  base64urlToBuffer,
  bufferToBase64url,
  deriveKey,
  fromBase64,
  PRF_SALT,
  register,
  registerOptions,
  setWrappedKey,
  unwrapKey,
  wrapKey,
} from "@nexys/zk-store";

/** The browser's WebAuthn calls. Swappable for tests. */
export interface WebAuthnApi {
  create(options: CredentialCreationOptions): Promise<Credential | null>;
  get(options: CredentialRequestOptions): Promise<Credential | null>;
}

export const browserWebAuthn: WebAuthnApi = {
  create: (o) => navigator.credentials.create(o),
  get: (o) => navigator.credentials.get(o),
};

/** Whether this browser can use passkeys here at all. */
export function passkeysSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential !== "undefined" &&
    !!navigator.credentials
  );
}

const DEVICE_KEY_INFO = "device-key";

type PrfResults = {
  prf?: { enabled?: boolean; results?: { first?: BufferSource } };
};

function prfOf(credential: PublicKeyCredential): PrfResults["prf"] {
  return (credential.getClientExtensionResults() as PrfResults).prf;
}

function asBytes(source: BufferSource): ArrayBuffer {
  if (source instanceof ArrayBuffer) return source;
  const view = source as ArrayBufferView;
  return view.buffer.slice(
    view.byteOffset,
    view.byteOffset + view.byteLength,
  ) as ArrayBuffer;
}

/** Turn the browser's own errors into something a person can act on. */
export function describePasskeyError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "AbortError")
    return "The passkey request was cancelled or timed out.";
  if (name === "InvalidStateError")
    return "This device already has a passkey for this vault.";
  if (name === "SecurityError")
    return "Passkeys aren't allowed on this address. Use your recovery phrase.";
  return e instanceof Error ? e.message : String(e);
}

export interface RegisteredPasskey {
  credentialId: string;
  /** Credential token: binds the passkey to a vault and stores its wrapped key. */
  token: string;
  /** Whether the authenticator supports PRF, so it can unlock the vault by itself. */
  prf: boolean;
}

/** Create a passkey on this device (the browser shows its own prompt). */
export async function registerPasskey(
  webauthn: WebAuthnApi = browserWebAuthn,
): Promise<RegisteredPasskey> {
  const { options, challengeId } = await registerOptions();
  const credential = (await webauthn.create({
    publicKey: {
      challenge: base64urlToBuffer(options.challenge),
      rp: { name: options.rp.name, id: options.rp.id },
      user: {
        id: base64urlToBuffer(options.user.id),
        name: options.user.name,
        displayName: options.user.displayName || options.user.name,
      },
      pubKeyCredParams:
        options.pubKeyCredParams as PublicKeyCredentialParameters[],
      authenticatorSelection:
        options.authenticatorSelection as AuthenticatorSelectionCriteria,
      attestation: (options.attestation ||
        "none") as AttestationConveyancePreference,
      extensions: { prf: {} } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("The passkey wasn't created.");

  const response = credential.response as AuthenticatorAttestationResponse;
  const { token, credentialId } = await register(challengeId, {
    id: credential.id,
    rawId: bufferToBase64url(credential.rawId),
    response: {
      clientDataJSON: bufferToBase64url(response.clientDataJSON),
      attestationObject: bufferToBase64url(response.attestationObject),
      transports: response.getTransports?.() || [],
    },
    type: credential.type,
    clientExtensionResults: {},
    authenticatorAttachment: credential.authenticatorAttachment,
  });
  return { credentialId, token, prf: !!prfOf(credential)?.enabled };
}

export interface PasskeySignIn {
  credentialId: string;
  token: string;
  /** The vault key, when the passkey could unwrap it (PRF and a stored wrapped key). */
  userKeyRaw: Uint8Array | null;
  /** The PRF-derived device key, to store a wrapped key after a phrase fallback. */
  deviceKey: CryptoKey | null;
}

/**
 * Sign in with a passkey. `credentialId` limits the prompt to one passkey
 * (right after registering); otherwise the browser offers this site's.
 */
export async function signInWithPasskey(
  webauthn: WebAuthnApi = browserWebAuthn,
  credentialId?: string,
): Promise<PasskeySignIn> {
  const { options, challengeId } = await authenticateOptions();
  const allow = credentialId
    ? [{ id: credentialId }]
    : (options.allowCredentials as { id: string; transports?: string[] }[]);
  const credential = (await webauthn.get({
    publicKey: {
      challenge: base64urlToBuffer(options.challenge),
      rpId: options.rpId,
      userVerification: (options.userVerification ||
        "preferred") as UserVerificationRequirement,
      allowCredentials: allow.map((c) => ({
        id: base64urlToBuffer(c.id),
        type: "public-key" as const,
        transports: c.transports as AuthenticatorTransport[] | undefined,
      })),
      extensions: {
        prf: { eval: { first: PRF_SALT } },
      } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("No passkey was chosen.");

  const response = credential.response as AuthenticatorAssertionResponse;
  const result = await authenticate(challengeId, {
    id: credential.id,
    rawId: bufferToBase64url(credential.rawId),
    response: {
      clientDataJSON: bufferToBase64url(response.clientDataJSON),
      authenticatorData: bufferToBase64url(response.authenticatorData),
      signature: bufferToBase64url(response.signature),
      userHandle: response.userHandle
        ? bufferToBase64url(response.userHandle)
        : null,
    },
    type: credential.type,
    clientExtensionResults: {},
    authenticatorAttachment: credential.authenticatorAttachment,
  });

  const prfOutput = prfOf(credential)?.results?.first;
  const deviceKey = prfOutput
    ? await deriveKey(asBytes(prfOutput), DEVICE_KEY_INFO)
    : null;
  let userKeyRaw: Uint8Array | null = null;
  if (deviceKey && result.wrappedUserPrivKey) {
    try {
      userKeyRaw = await unwrapKey(
        fromBase64(result.wrappedUserPrivKey),
        deviceKey,
      );
    } catch {
      // A key wrapped before a rotation: fall back to the phrase
      userKeyRaw = null;
    }
  }
  return {
    credentialId: result.credentialId,
    token: result.token,
    userKeyRaw,
    deviceKey,
  };
}

/** Store the vault key wrapped by this passkey, so it unlocks the vault next time. */
export async function storeWrappedKey(
  signIn: Pick<PasskeySignIn, "credentialId" | "token" | "deviceKey">,
  userKeyRaw: Uint8Array,
): Promise<boolean> {
  if (!signIn.deviceKey) return false;
  const wrapped = await wrapKey(userKeyRaw, signIn.deviceKey);
  await setWrappedKey(signIn.credentialId, signIn.token, wrapped);
  return true;
}
