package expo.modules.deskmailwatch;

import java.io.ByteArrayOutputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * What a mail notification shows: the sender's name and the subject, from
 * the headers ZK Store sealed into its index as the message arrived. They
 * are as written in the message, so RFC 2047 encoded words are decoded here.
 */
public final class MailHeaders {
  private MailHeaders() {}

  private static final Pattern WORD = Pattern.compile("=\\?([^?]+)\\?([bBqQ])\\?([^?]*)\\?=");
  private static final Pattern NAMED = Pattern.compile("^\\s*\"?([^\"<]*?)\"?\\s*<([^>]+)>");

  private static byte[] qDecode(String s) {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c == '_') out.write(0x20);
      else if (c == '=' && i + 2 < s.length() && isHex(s.charAt(i + 1)) && isHex(s.charAt(i + 2))) {
        out.write(Integer.parseInt(s.substring(i + 1, i + 3), 16));
        i += 2;
      } else out.write(c & 0xff);
    }
    return out.toByteArray();
  }

  private static boolean isHex(char c) {
    return Character.digit(c, 16) >= 0;
  }

  private static Charset charset(String name) {
    try {
      return Charset.forName(name.replaceAll("\\*.*$", ""));
    } catch (Exception e) {
      return StandardCharsets.ISO_8859_1;
    }
  }

  /** Decodes RFC 2047 encoded words; text that isn't one stays as is. */
  public static String decodeWords(String value) {
    String joined = value.replaceAll("\\?=\\s+=\\?", "?==?");
    Matcher m = WORD.matcher(joined);
    StringBuffer out = new StringBuffer();
    while (m.find()) {
      String decoded;
      try {
        byte[] bytes = m.group(2).equalsIgnoreCase("b")
            ? SealedBox.fromBase64(m.group(3))
            : qDecode(m.group(3));
        decoded = new String(bytes, charset(m.group(1)));
      } catch (Exception e) {
        decoded = m.group();
      }
      m.appendReplacement(out, Matcher.quoteReplacement(decoded));
    }
    m.appendTail(out);
    return out.toString();
  }

  /** "Ada Lovelace &lt;ada@example.com&gt;" → "Ada Lovelace"; a bare address stays. */
  public static String senderName(String from) {
    String decoded = decodeWords(from).trim();
    Matcher m = NAMED.matcher(decoded);
    if (m.find()) {
      String name = m.group(1).trim();
      return name.isEmpty() ? m.group(2).trim() : name;
    }
    return decoded.replaceAll("^<|>$", "");
  }

  /** The title and text of one new message's notification; {@code from}/{@code subject} null without previews. */
  public static String[] note(String from, String subject, String address) {
    String name = from == null || from.isEmpty() ? "" : senderName(from);
    String subj = subject == null ? "" : decodeWords(subject).trim();
    String title = name.isEmpty() ? "New email" : name;
    String body = !subj.isEmpty() ? subj : (!name.isEmpty() ? "(no subject)" : "To " + address);
    return new String[] {title, body};
  }
}
