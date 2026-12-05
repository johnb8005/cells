package expo.modules.deskmailwatch;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Opens ZK Store's sealed boxes, as its mail index uses them for each
 * message's headers (apps/mail/seal.ts; zk-store packages/crypto, "Sealed boxes"):
 *
 * <pre>
 *   box = ephemeral X25519 public key (32) | iv (12) | AES-256-GCM ciphertext+tag
 *   key = HKDF-SHA256(ikm  = X25519(recipient secret, ephemeral public),
 *                     salt = "zk-store-seal-v1",
 *                     info = "zk-store-seal-v1" | ephemeral public | recipient public)
 * </pre>
 *
 * X25519 is RFC 7748's ladder over BigInteger: Android only ships X25519 from
 * API 31, and this runs once per new message in a background check.
 */
public final class SealedBox {
  private SealedBox() {}

  private static final byte[] LABEL = "zk-store-seal-v1".getBytes(StandardCharsets.US_ASCII);
  private static final BigInteger P = BigInteger.ONE.shiftLeft(255).subtract(BigInteger.valueOf(19));
  private static final BigInteger A24 = BigInteger.valueOf(121665);
  private static final byte[] BASE = new byte[32];

  static {
    BASE[0] = 9;
  }

  /** Opens a box sealed to the mailbox whose 32-byte private key is {@code secret}. */
  public static byte[] open(byte[] secret, byte[] box) throws GeneralSecurityException {
    if (secret.length != 32) throw new GeneralSecurityException("A mailbox private key is 32 bytes");
    if (box.length < 32 + 12 + 16) throw new GeneralSecurityException("Not a sealed box");
    byte[] ephemeral = Arrays.copyOfRange(box, 0, 32);
    byte[] shared = x25519(secret, ephemeral);
    byte[] info = new byte[LABEL.length + 64];
    System.arraycopy(LABEL, 0, info, 0, LABEL.length);
    System.arraycopy(ephemeral, 0, info, LABEL.length, 32);
    System.arraycopy(publicKey(secret), 0, info, LABEL.length + 32, 32);
    byte[] key = hkdf(shared, LABEL, info);
    Cipher aes = Cipher.getInstance("AES/GCM/NoPadding");
    aes.init(
        Cipher.DECRYPT_MODE,
        new SecretKeySpec(key, "AES"),
        new GCMParameterSpec(128, Arrays.copyOfRange(box, 32, 44)));
    return aes.doFinal(box, 44, box.length - 44);
  }

  /** Standard or URL-safe base64, padded or not (java.util.Base64 needs API 26). */
  public static byte[] fromBase64(String s) {
    String alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
    int value = 0;
    int bits = 0;
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c == '-') c = '+';
      else if (c == '_') c = '/';
      if (c == '=' || Character.isWhitespace(c)) continue;
      int v = alphabet.indexOf(c);
      if (v < 0) throw new IllegalArgumentException("Not base64");
      value = (value << 6) | v;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out.write((value >> bits) & 0xff);
      }
    }
    return out.toByteArray();
  }

  public static byte[] publicKey(byte[] secret) {
    return x25519(secret, BASE);
  }

  /** HKDF-SHA256 with a 32-byte output (one block). */
  static byte[] hkdf(byte[] ikm, byte[] salt, byte[] info) throws GeneralSecurityException {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(salt, "HmacSHA256"));
    byte[] prk = mac.doFinal(ikm);
    mac.init(new SecretKeySpec(prk, "HmacSHA256"));
    mac.update(info);
    mac.update((byte) 1);
    return mac.doFinal();
  }

  private static BigInteger fromLittleEndian(byte[] b) {
    byte[] be = new byte[b.length];
    for (int i = 0; i < b.length; i++) be[i] = b[b.length - 1 - i];
    return new BigInteger(1, be);
  }

  private static byte[] toLittleEndian(BigInteger n) {
    byte[] be = n.toByteArray();
    byte[] out = new byte[32];
    for (int i = 0; i < 32 && i < be.length; i++) out[i] = be[be.length - 1 - i];
    return out;
  }

  /** RFC 7748 X25519(k, u). */
  static byte[] x25519(byte[] k, byte[] u) {
    byte[] kc = k.clone();
    kc[0] &= (byte) 248;
    kc[31] &= 127;
    kc[31] |= 64;
    BigInteger scalar = fromLittleEndian(kc);
    byte[] uc = u.clone();
    uc[31] &= 127;
    BigInteger x1 = fromLittleEndian(uc).mod(P);
    BigInteger x2 = BigInteger.ONE, z2 = BigInteger.ZERO, x3 = x1, z3 = BigInteger.ONE;
    boolean swap = false;
    for (int t = 254; t >= 0; t--) {
      boolean bit = scalar.testBit(t);
      if (swap ^ bit) {
        BigInteger tmp = x2; x2 = x3; x3 = tmp;
        tmp = z2; z2 = z3; z3 = tmp;
      }
      swap = bit;
      BigInteger a = x2.add(z2).mod(P);
      BigInteger aa = a.multiply(a).mod(P);
      BigInteger b = x2.subtract(z2).mod(P);
      BigInteger bb = b.multiply(b).mod(P);
      BigInteger e = aa.subtract(bb).mod(P);
      BigInteger c = x3.add(z3).mod(P);
      BigInteger d = x3.subtract(z3).mod(P);
      BigInteger da = d.multiply(a).mod(P);
      BigInteger cb = c.multiply(b).mod(P);
      BigInteger sum = da.add(cb).mod(P);
      BigInteger diff = da.subtract(cb).mod(P);
      x3 = sum.multiply(sum).mod(P);
      z3 = x1.multiply(diff.multiply(diff)).mod(P);
      x2 = aa.multiply(bb).mod(P);
      z2 = e.multiply(aa.add(A24.multiply(e))).mod(P);
    }
    if (swap) {
      x2 = x3;
      z2 = z3;
    }
    return toLittleEndian(x2.multiply(z2.modPow(P.subtract(BigInteger.valueOf(2)), P)).mod(P));
  }
}
