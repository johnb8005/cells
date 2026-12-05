// New-mail notifications on the Android app.
//
// ZK Store has no push for new mail, and a push service (Firebase) would
// mean Google in the loop and a server-side setup. Instead the app checks
// for mail itself in the background (mobile/notifications/), about every
// 15 minutes, and shows notifications it made on the phone. What it needs,
// Mail hands it here once the person turns notifications on:
//   - a read-only mail token for the vault's addresses (no sending, no
//     deleting, no vault): it ends when it expires, is revoked here, or the
//     vault key rotates;
//   - each address's private key, unless previews are off, so the phone can
//     open the sealed sender and subject. They never leave the phone.
// While Desk is open, Mail's own check notifies too (faster), and tells the
// app what's been seen so nothing rings twice.
import {
  askApp,
  dismissNotifications,
  inAndroidApp,
  notificationPrefs,
  notificationStatus,
  notify,
  onScreen,
  setNotificationPrefs,
  tellApp,
  type AppNotificationStatus,
} from "@desk/platform/appNotifications";
import type { IncomingMail, MailStore } from "./mailStore";
import { toBase64 } from "./seal";

/** How long the phone's token lasts; Mail renews it well before. */
const TOKEN_TTL = 90 * 24 * 3600;
const RENEW_WITHIN = 30 * 24 * 3600;
const LABEL = "Desk for Android: new-mail notifications";

export { inAndroidApp as phoneNotificationsAvailable };

/**
 * Hand the app a fresh token (and keys) for every address this vault opens,
 * then revoke the token it had. Throws when there's nothing to watch.
 */
export async function startPhoneMail(
  store: MailStore,
  options: { previews: boolean },
  before?: AppNotificationStatus | null,
): Promise<AppNotificationStatus> {
  const boxes = store.mailboxSecrets();
  if (!boxes.length) throw new Error("Claim an address first.");
  const server = store.server.serverUrl();
  if (!server.startsWith("https://"))
    throw new Error("Notifications need ZK Store over HTTPS.");
  const token = await store.server.createToken({
    addresses: boxes.map((b) => b.address),
    ttlSeconds: TOKEN_TTL,
    label: LABEL,
  });
  const nowSecs = Math.floor(Date.now() / 1000);
  const seen = store.seenTimes();
  let status: AppNotificationStatus;
  try {
    ({ status } = await askApp<{ status: AppNotificationStatus }>({
      type: "notifications:mail-watch",
      watch: {
        v: 1,
        server,
        token: token.token,
        tokenId: token.tokenId,
        expiresAt: token.expiresAt,
        mailboxes: boxes.map((b) => ({
          address: b.address,
          ...(options.previews ? { secret: toBase64(b.secret) } : {}),
        })),
        // From what Mail has already taken in (or now)
        seen: Object.fromEntries(
          boxes.map((b) => [
            b.address,
            seen[b.address] ? Math.floor(seen[b.address]! / 1000) : nowSecs,
          ]),
        ),
        notified: [],
      },
    }));
  } catch (e) {
    await store.server.revokeToken(token.tokenId).catch(() => {});
    throw e;
  }
  const old = before?.mail?.tokenId;
  if (old && old !== token.tokenId)
    await store.server.revokeToken(old).catch(() => {});
  return status;
}

/** Stop the app's background check and revoke its token. */
export async function stopPhoneMail(store: MailStore): Promise<void> {
  const before = await notificationStatus().catch(() => null);
  await askApp({ type: "notifications:mail-off" });
  if (before?.mail?.tokenId)
    await store.server.revokeToken(before.mail.tokenId).catch(() => {});
}

/**
 * With notifications on, keep the app's watch in step: renew a token that
 * runs out soon or stopped working, and follow claimed or released
 * addresses. Mail calls it whenever it has the vault open.
 */
let refreshing: Promise<void> | null = null;

export function keepPhoneMailFresh(store: MailStore): Promise<void> {
  // One at a time, so two quick refreshes don't make two tokens
  refreshing ??= refresh(store).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function refresh(store: MailStore): Promise<void> {
  if (!inAndroidApp() || !notificationPrefs().mail) return;
  const addresses = store
    .mailboxSecrets()
    .map((b) => b.address)
    .sort();
  if (!addresses.length) return;
  const status = await notificationStatus();
  if (!status || status.permission !== "granted") return;
  const watch = status.mail;
  const previews = notificationPrefs().previews;
  const fresh =
    watch &&
    !watch.paused &&
    watch.previews === previews &&
    watch.expiresAt - Date.now() / 1000 > RENEW_WITHIN &&
    [...watch.addresses].sort().join() === addresses.join();
  if (!fresh) await startPhoneMail(store, { previews }, status);
}

/**
 * Mail is on screen: what it took in is seen, and its notifications go.
 * Otherwise, new mail from Mail's own check rings (Desk open in another tab).
 */
export function followMail(store: MailStore): () => void {
  if (!inAndroidApp()) return () => {};
  const seenSecs = () =>
    Object.fromEntries(
      Object.entries(store.seenTimes()).map(([a, ms]) => [
        a,
        Math.floor(ms / 1000),
      ]),
    );
  const stop = store.onIncoming((mail: IncomingMail[]) => {
    if (!notificationPrefs().mail) return;
    if (onScreen()) {
      tellApp({ type: "notifications:mail-seen", seen: seenSecs() });
      return;
    }
    const previews = notificationPrefs().previews;
    for (const m of [...mail].sort((a, b) => b.at - a.at).slice(0, 5))
      notify({
        channel: "mail",
        key: m.remoteId,
        title: (previews && m.from) || "New email",
        body: previews ? m.subject || "(no subject)" : `To ${m.address}`,
        path: "/mail",
      });
    // The background check shouldn't ring for these again
    tellApp({
      type: "notifications:mail-seen",
      seen: seenSecs(),
      dismiss: false,
    });
  });
  return stop;
}

/** Mail came on screen: clear its notifications. */
export function mailOnScreen(store: MailStore): void {
  if (!inAndroidApp() || !notificationPrefs().mail || !onScreen()) return;
  dismissNotifications("mail");
  const seen = Object.fromEntries(
    Object.entries(store.seenTimes()).map(([a, ms]) => [
      a,
      Math.floor(ms / 1000),
    ]),
  );
  if (Object.keys(seen).length)
    tellApp({ type: "notifications:mail-seen", seen, dismiss: false });
}

export { notificationPrefs, setNotificationPrefs, notificationStatus };
