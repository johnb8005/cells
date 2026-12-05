package expo.modules.deskmailwatch

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/**
 * Where the phone keeps the mail watch (MailCheck.java says what's in it):
 * encrypted with an AES key that lives in the Android keystore and never
 * leaves it, in this app's private preferences.
 */
object WatchStore {
  private const val PREFS = "desk-mail-watch"
  private const val ENTRY = "watch"
  private const val ALIAS = "desk-mail-watch"
  private val lock = Any()

  private fun prefs(context: Context) =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(
      KeyGenParameterSpec.Builder(
        ALIAS,
        KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
      )
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
    )
    return generator.generateKey()
  }

  private fun read(context: Context): JSONObject? {
    val raw = prefs(context).getString(ENTRY, null) ?: return null
    return try {
      val bytes = Base64.decode(raw, Base64.NO_WRAP)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
      JSONObject(String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8))
    } catch (e: Exception) {
      // Restored from a backup without its keystore key, say: start over
      null
    }
  }

  private fun write(context: Context, watch: JSONObject) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val sealed = cipher.iv + cipher.doFinal(watch.toString().toByteArray(Charsets.UTF_8))
    prefs(context).edit().putString(ENTRY, Base64.encodeToString(sealed, Base64.NO_WRAP)).commit()
  }

  fun load(context: Context): JSONObject? = synchronized(lock) { read(context) }

  fun save(context: Context, watch: JSONObject) = synchronized(lock) { write(context, watch) }

  fun clear(context: Context) {
    synchronized(lock) { prefs(context).edit().remove(ENTRY).commit() }
  }

  /** Read, change and save, one change at a time (the worker and the app both change it). */
  fun update(context: Context, change: (JSONObject) -> JSONObject): JSONObject? =
    synchronized(lock) {
      val watch = read(context) ?: return@synchronized null
      val next = change(watch)
      write(context, next)
      next
    }
}
