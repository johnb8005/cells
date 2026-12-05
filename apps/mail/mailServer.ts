// Client for ZK Store's mail endpoints (zk-store
// packages/backend-rs/src/routes/mail.rs; docs/MAIL_ZK_STORE.md says how
// Desk uses them). Every call uses the open vault session's token, which
// reaches every address the vault has claimed.
//
// Plain HTTP only: making, wrapping and opening keys is mailStore.ts's job.
// When a server has no mail endpoints, `mailboxes()` answers null ("this
// server has no mail") and the app runs on what's in the vault: .eml files
// the Postbox Worker or Drawers put there.
import { getBaseUrl, vaultAuth } from "@nexys/zk-store";

export interface RemoteMailbox {
  address: string;
  /** X25519 public key mail to it is sealed to, base64. */
  publicKey: string;
  /** Its private key wrapped by the vault key, base64. */
  wrappedSecret: string;
  /** ms since epoch. */
  createdAt: number;
}

export interface Mailboxes {
  /** The domains addresses can be claimed on (nexys.io on zk.nexys.io). */
  domains: string[];
  mailboxes: RemoteMailbox[];
}

export interface RemoteMessage {
  id: string;
  folder: "inbox" | "sent";
  /** ms since epoch. */
  at: number;
  size: number;
}

export interface SendRequest {
  /** One of the vault's addresses. */
  from: string;
  fromName?: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  text?: string;
  html?: string;
  /** `<message-id>` this answers. */
  inReplyTo?: string;
  /** `<id> <id> ...` */
  references?: string;
}

export interface SendResult {
  /** The server's sealed copy in the mailbox's `sent` folder ("" if none). */
  id: string;
  /** The mail provider's message id. */
  messageId: string;
}

export interface MailToken {
  tokenId: string;
  token: string;
  /** Unix seconds. */
  expiresAt: number;
}

export class MailServerError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface MailServerEnv {
  baseUrl?: () => string;
  auth?: () => Record<string, string>;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
}

const at = (address: string) => encodeURIComponent(address);

export class MailServer {
  private baseUrl: () => string;
  private auth: () => Record<string, string>;
  private fetchImpl: (input: string, init?: RequestInit) => Promise<Response>;

  constructor(env: MailServerEnv = {}) {
    this.baseUrl = env.baseUrl ?? getBaseUrl;
    this.auth = env.auth ?? vaultAuth;
    this.fetchImpl = env.fetch ?? ((input, init) => fetch(input, init));
  }

  private async call(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Response> {
    const headers: Record<string, string> = { ...this.auth() };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await this.fetchImpl(`${this.baseUrl()}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      let message = `${method} ${path} failed (${res.status})`;
      try {
        const err = (await res.json()) as { error?: string };
        if (err.error) message = err.error;
      } catch {
        /* not JSON */
      }
      throw new MailServerError(message, res.status);
    }
    return res;
  }

  /** The vault's addresses and the claimable domains, or null when this server has no mail. */
  async mailboxes(): Promise<Mailboxes | null> {
    let res: Response;
    try {
      res = await this.call("GET", "/mail/mailboxes");
    } catch (e) {
      if (
        e instanceof MailServerError &&
        (e.status === 404 || e.status === 405)
      )
        return null;
      throw e;
    }
    const data = (await res.json()) as {
      domains: string[];
      mailboxes: (Omit<RemoteMailbox, "createdAt" | "wrappedSecret"> & {
        createdAt: number;
        wrappedSecret?: string;
      })[];
    };
    return {
      domains: data.domains,
      mailboxes: data.mailboxes.map((m) => ({
        address: m.address,
        publicKey: m.publicKey,
        wrappedSecret: m.wrappedSecret ?? "",
        createdAt: m.createdAt * 1000,
      })),
    };
  }

  /** Claim an address: first come, first served. */
  async claim(
    address: string,
    publicKey: string,
    wrappedSecret: string,
  ): Promise<void> {
    await this.call("POST", "/vault/mailbox", {
      address,
      publicKey,
      wrappedSecret,
    });
  }

  /** Give an address up: its mail on the server goes, and anyone can claim it. */
  async release(address: string): Promise<void> {
    await this.call("DELETE", `/vault/mailbox/${at(address)}`);
  }

  /** Where ZK Store is, as an absolute address (no trailing slash). */
  serverUrl(): string {
    return new URL(this.baseUrl() || "/", location.href).href.replace(
      /\/+$/,
      "",
    );
  }

  /**
   * A mail token for some of the vault's addresses: it lists and reads their
   * sealed mail and, unless `send` or `delete` say so, nothing more.
   */
  async createToken(options: {
    addresses: string[];
    ttlSeconds: number;
    label: string;
    send?: boolean;
    delete?: boolean;
  }): Promise<MailToken> {
    const res = await this.call("POST", "/vault/mail-token", {
      addresses: options.addresses,
      ttlSeconds: options.ttlSeconds,
      label: options.label,
      send: options.send ?? false,
      delete: options.delete ?? false,
    });
    return (await res.json()) as MailToken;
  }

  async revokeToken(tokenId: string): Promise<void> {
    try {
      await this.call(
        "DELETE",
        `/vault/mail-token/${encodeURIComponent(tokenId)}`,
      );
    } catch (e) {
      // Already gone: fine
      if (!(e instanceof MailServerError && e.status === 404)) throw e;
    }
  }

  /** A mailbox's messages, newest first (headers not opened: Desk reads the whole message). */
  async list(
    address: string,
    options: { folder?: "inbox" | "sent"; since?: number } = {},
  ): Promise<RemoteMessage[]> {
    const q = new URLSearchParams();
    if (options.folder) q.set("folder", options.folder);
    if (options.since !== undefined)
      q.set("since", String(Math.floor(options.since / 1000)));
    const res = await this.call(
      "GET",
      `/mail/${at(address)}/messages${q.size ? `?${q}` : ""}`,
    );
    const { messages } = (await res.json()) as {
      messages: RemoteMessage[];
    };
    return messages.map((m) => ({
      id: m.id,
      folder: m.folder,
      at: m.at * 1000,
      size: m.size,
    }));
  }

  /** One message, still sealed to its mailbox's key. */
  async getSealed(address: string, id: string): Promise<Uint8Array> {
    const res = await this.call(
      "GET",
      `/mail/${at(address)}/messages/${encodeURIComponent(id)}`,
    );
    return new Uint8Array(await res.arrayBuffer());
  }

  async remove(address: string, id: string): Promise<void> {
    try {
      await this.call(
        "DELETE",
        `/mail/${at(address)}/messages/${encodeURIComponent(id)}`,
      );
    } catch (e) {
      // Already gone (another device took it): fine
      if (!(e instanceof MailServerError && e.status === 404)) throw e;
    }
  }

  async send(request: SendRequest): Promise<SendResult> {
    const res = await this.call("POST", "/mail/send", request);
    return (await res.json()) as SendResult;
  }
}
