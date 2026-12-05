package expo.modules.deskmailwatch;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The background mail check: which messages arrived on ZK Store since the
 * last look, and what their notifications say. Desk's Mail hands the phone a
 * "watch" (apps/mail/phoneNotify.ts):
 *
 * <pre>
 * { v: 1, server, token, tokenId, expiresAt,
 *   mailboxes: [{ address, secret? }],   // secret: the address's private key, base64
 *   seen: { address: unix seconds },     // newest message notified or seen
 *   notified: [message id, …],           // so mail in the same second isn't repeated
 *   paused? }                            // ZK Store stopped taking the token
 * </pre>
 *
 * The token is a read-only mail token: it lists and reads those addresses'
 * sealed mail and nothing else. The sender and subject are opened here, on
 * the phone; nothing goes through a push service.
 */
public final class MailCheck {
  private MailCheck() {}

  private static final int KEEP_NOTIFIED = 200;

  public interface Http {
    /** GET with a bearer token: the status code, and the body when it's 200. */
    Response get(String url, String token) throws Exception;
  }

  public static final class Response {
    public final int status;
    public final String body;

    public Response(int status, String body) {
      this.status = status;
      this.body = body;
    }
  }

  public static final class NewMail {
    public final String id;
    public final String address;
    public final long at;
    public final String title;
    public final String body;

    NewMail(String id, String address, long at, String title, String body) {
      this.id = id;
      this.address = address;
      this.at = at;
      this.title = title;
      this.body = body;
    }
  }

  public static final class Result {
    public final JSONObject watch;
    /** Newest first. */
    public final List<NewMail> mail;
    /** "ok", "unauthorized" (token expired, revoked or the vault key changed) or "error". */
    public final String status;

    Result(JSONObject watch, List<NewMail> mail, String status) {
      this.watch = watch;
      this.mail = mail;
      this.status = status;
    }
  }

  /** Whether {@code w} looks like a watch Desk's Mail could have sent. */
  public static boolean isWatch(JSONObject w) {
    try {
      if (w.getInt("v") != 1) return false;
      if (!w.getString("server").startsWith("https://")) return false;
      w.getString("token");
      w.getString("tokenId");
      w.getLong("expiresAt");
      JSONArray boxes = w.getJSONArray("mailboxes");
      for (int i = 0; i < boxes.length(); i++) boxes.getJSONObject(i).getString("address");
      w.getJSONObject("seen");
      w.getJSONArray("notified");
      return true;
    } catch (JSONException e) {
      return false;
    }
  }

  private static String[] openMeta(String secret, String meta) {
    if (secret == null || secret.isEmpty() || meta == null || meta.isEmpty()) return null;
    try {
      byte[] plain = SealedBox.open(SealedBox.fromBase64(secret), SealedBox.fromBase64(meta));
      JSONObject m = new JSONObject(new String(plain, StandardCharsets.UTF_8));
      return new String[] {m.optString("from", ""), m.optString("subject", "")};
    } catch (Exception e) {
      return null;
    }
  }

  /** Lists each watched mailbox's inbox since the last look. */
  public static Result check(JSONObject watch, Http http) throws JSONException {
    JSONObject next = new JSONObject(watch.toString());
    List<NewMail> mail = new ArrayList<>();
    if (watch.optBoolean("paused", false)) return new Result(next, mail, "unauthorized");
    String base = watch.getString("server").replaceAll("/+$", "");
    String token = watch.getString("token");
    JSONObject seen = next.getJSONObject("seen");
    Set<String> notified = new LinkedHashSet<>();
    JSONArray old = watch.getJSONArray("notified");
    for (int i = 0; i < old.length(); i++) notified.add(old.getString(i));
    String status = "ok";
    JSONArray boxes = watch.getJSONArray("mailboxes");
    for (int i = 0; i < boxes.length(); i++) {
      JSONObject box = boxes.getJSONObject(i);
      String address = box.getString("address");
      boolean known = seen.has(address);
      long since = seen.optLong(address, 0);
      String url;
      try {
        url = base + "/mail/" + URLEncoder.encode(address, "UTF-8") + "/messages?folder=inbox"
            + (known ? "&since=" + Math.max(0, since - 1) : "");
      } catch (java.io.UnsupportedEncodingException e) {
        throw new IllegalStateException(e);
      }
      JSONArray entries;
      try {
        Response res = http.get(url, token);
        if (res.status == 401) {
          status = "unauthorized";
          break;
        }
        // Given up on another device: nothing to watch there any more
        if (res.status == 404) continue;
        if (res.status != 200) {
          status = "error";
          continue;
        }
        entries = new JSONObject(res.body).getJSONArray("messages");
      } catch (Exception e) {
        status = "error";
        continue;
      }
      long newest = since;
      for (int j = 0; j < entries.length(); j++) {
        JSONObject e = entries.getJSONObject(j);
        long at = e.getLong("at");
        newest = Math.max(newest, at);
        String id = e.getString("id");
        // An address seen for the first time starts from now, quietly
        if (!known) {
          notified.add(id);
          continue;
        }
        if (!"inbox".equals(e.optString("folder")) || at < since || notified.contains(id)) continue;
        notified.add(id);
        String[] meta = openMeta(box.optString("secret", null), e.optString("meta", null));
        String[] note = MailHeaders.note(meta == null ? null : meta[0], meta == null ? null : meta[1], address);
        mail.add(new NewMail(id, address, at, note[0], note[1]));
      }
      seen.put(address, newest);
    }
    Collections.sort(mail, (a, b) -> Long.compare(b.at, a.at));
    List<String> keep = new ArrayList<>(notified);
    JSONArray kept = new JSONArray();
    for (String id : keep.subList(Math.max(0, keep.size() - KEEP_NOTIFIED), keep.size())) kept.put(id);
    next.put("notified", kept);
    if ("unauthorized".equals(status)) next.put("paused", true);
    return new Result(next, mail, status);
  }

  /** Desk took in everything up to {@code at} (unix seconds): nothing to notify before it. */
  public static void markSeen(JSONObject watch, JSONObject seenUpdate) throws JSONException {
    JSONObject seen = watch.getJSONObject("seen");
    JSONArray boxes = watch.getJSONArray("mailboxes");
    for (int i = 0; i < boxes.length(); i++) {
      String address = boxes.getJSONObject(i).getString("address");
      if (seenUpdate.has(address))
        seen.put(address, Math.max(seen.optLong(address, 0), seenUpdate.getLong(address)));
    }
  }

  /** A new watch from Desk keeps what the phone already saw of the addresses it still watches. */
  public static JSONObject merge(JSONObject before, JSONObject watch) throws JSONException {
    JSONObject next = new JSONObject(watch.toString());
    if (before != null) {
      JSONObject seen = next.getJSONObject("seen");
      JSONObject oldSeen = before.optJSONObject("seen");
      if (oldSeen != null)
        for (Iterator<String> it = oldSeen.keys(); it.hasNext(); ) {
          String a = it.next();
          if (seen.has(a)) seen.put(a, Math.max(seen.getLong(a), oldSeen.getLong(a)));
        }
      JSONArray notified = new JSONArray();
      JSONArray oldNotified = before.optJSONArray("notified");
      if (oldNotified != null) for (int i = 0; i < oldNotified.length(); i++) notified.put(oldNotified.get(i));
      JSONArray newNotified = next.getJSONArray("notified");
      for (int i = 0; i < newNotified.length(); i++) notified.put(newNotified.get(i));
      next.put("notified", notified);
    }
    next.remove("paused");
    return next;
  }
}
