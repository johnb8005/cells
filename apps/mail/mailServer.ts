// Client for ZK Store's mail endpoints. docs/MAIL_ZK_STORE.md is the contract;
// keep the two in step. Every call uses the open vault session's token.
//
// Until a ZK Store server has these endpoints, `status()` answers null
// ("this server has no mail") and the app runs on what's in the vault: .eml
// files the Postbox Worker or Drawers put there.
import { getBaseUrl, vaultAuth } from "@nexys/zk-store";
import { toBase64 } from "./seal";

export interface MailAddress {
  address: string;
  /** The domain's sending is set up, so it can be a From address. */
  canSend: boolean;
}

export interface MailDomain {
  domain: string;
  status: "pending" | "active" | "failed";
  /** DNS records to add at the domain's DNS host. */
  records: { type: string; name: string; value: string; priority?: number }[];
}

export interface MailStatus {
  /** Base64 X25519 public key mail is sealed to; null until set. */
  publicKey: string | null;
  algorithm: string | null;
  addresses: MailAddress[];
  /** The server can relay outgoing mail for this vault. */
  sending: boolean;
  /** Sealed messages waiting in the inbox. */
  waiting: number;
}

export interface InboxItem {
  id: string;
  size: number;
  receivedAt: number;
}

export interface SendRequest {
  from: string;
  /** Envelope recipients: To, Cc and Bcc together. */
  recipients: string[];
  /** The whole RFC 5322 message, as built on this device. */
  eml: string;
}

export interface SendResult {
  messageId: string;
  delivered: string[];
  queued: string[];
  permanentBounces: string[];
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

  /** The vault's mail setup, or null when this server has no mail endpoints. */
  async status(): Promise<MailStatus | null> {
    try {
      return (await (
        await this.call("GET", "/vault/mail")
      ).json()) as MailStatus;
    } catch (e) {
      if (
        e instanceof MailServerError &&
        (e.status === 404 || e.status === 405)
      )
        return null;
      throw e;
    }
  }

  async setKey(publicKey: Uint8Array, algorithm: string): Promise<MailStatus> {
    const res = await this.call("PUT", "/vault/mail/key", {
      publicKey: toBase64(publicKey),
      algorithm,
    });
    return (await res.json()) as MailStatus;
  }

  async listInbox(
    after?: string,
    limit = 100,
  ): Promise<{ items: InboxItem[]; next: string | null }> {
    const q = new URLSearchParams({ limit: String(limit) });
    if (after) q.set("after", after);
    const res = await this.call("GET", `/vault/mail/inbox?${q}`);
    return (await res.json()) as { items: InboxItem[]; next: string | null };
  }

  async getSealed(id: string): Promise<Uint8Array> {
    const res = await this.call(
      "GET",
      `/vault/mail/inbox/${encodeURIComponent(id)}`,
    );
    return new Uint8Array(await res.arrayBuffer());
  }

  /** Drop a sealed message once it's safely in the vault. */
  async ack(id: string): Promise<void> {
    try {
      await this.call("DELETE", `/vault/mail/inbox/${encodeURIComponent(id)}`);
    } catch (e) {
      // Already gone (another device took it): fine
      if (!(e instanceof MailServerError && e.status === 404)) throw e;
    }
  }

  async send(request: SendRequest): Promise<SendResult> {
    const res = await this.call("POST", "/vault/mail/send", request);
    return (await res.json()) as SendResult;
  }

  async addAddress(address: string): Promise<MailStatus> {
    const res = await this.call("POST", "/vault/mail/addresses", { address });
    return (await res.json()) as MailStatus;
  }

  async removeAddress(address: string): Promise<MailStatus> {
    const res = await this.call(
      "DELETE",
      `/vault/mail/addresses/${encodeURIComponent(address)}`,
    );
    return (await res.json()) as MailStatus;
  }

  async domains(): Promise<MailDomain[]> {
    const res = await this.call("GET", "/vault/mail/domains");
    return ((await res.json()) as { domains: MailDomain[] }).domains;
  }
}
