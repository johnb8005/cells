package expo.modules.deskmailwatch

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * The background mail check, as a plain WorkManager job: Android runs it
 * about every 15 minutes (its shortest period; Doze can stretch it) whether
 * Desk is open, in the background or closed, and after a restart. It needs
 * no JavaScript: the check, the decryption and the notifications are all here.
 */
object MailWatch {
  private const val WORK = "desk-mail-check"
  private const val TAG = "DeskMailWatch"
  /** Most notifications one check posts: more than that become one summary. */
  private const val MAX_SHOWN = 5

  fun schedule(context: Context) {
    val request = PeriodicWorkRequestBuilder<MailCheckWorker>(15, TimeUnit.MINUTES)
      .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
      .build()
    WorkManager.getInstance(context)
      .enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, request)
  }

  fun cancel(context: Context) {
    WorkManager.getInstance(context).cancelUniqueWork(WORK)
  }

  private fun httpGet(url: String, token: String): MailCheck.Response {
    val connection = URL(url).openConnection() as HttpURLConnection
    try {
      connection.connectTimeout = 15_000
      connection.readTimeout = 30_000
      connection.setRequestProperty("Authorization", "Bearer $token")
      connection.setRequestProperty("Accept", "application/json")
      val status = connection.responseCode
      val body = if (status == 200) connection.inputStream.bufferedReader().use { it.readText() } else ""
      return MailCheck.Response(status, body)
    } finally {
      connection.disconnect()
    }
  }

  /** One check: notify new mail, remember what was seen. Returns its status ("none" without a watch). */
  fun runCheck(context: Context): String {
    var result: MailCheck.Result? = null
    var wasPaused = false
    WatchStore.update(context) { watch ->
      wasPaused = watch.optBoolean("paused", false)
      val r = MailCheck.check(watch) { url, token -> httpGet(url, token) }
      result = r
      r.watch
    } ?: return "none"
    val r = result ?: return "none"
    // Oldest first, so the newest ends up on top
    for (m in r.mail.take(MAX_SHOWN).reversed()) MailNotifier.show(context, "mail:${m.id}", m.title, m.body)
    if (r.mail.size > MAX_SHOWN) {
      MailNotifier.show(context, "mail:more", "New email", "${r.mail.size - MAX_SHOWN} more new emails")
    }
    if (r.status == "unauthorized" && !wasPaused) {
      MailNotifier.show(
        context,
        "mail:paused",
        "Mail notifications paused",
        "Open Mail in Desk to turn them back on."
      )
    }
    Log.i(TAG, "Checked mail: ${r.status}, ${r.mail.size} new")
    return r.status
  }
}

class MailCheckWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  override fun doWork(): Result {
    try {
      MailWatch.runCheck(applicationContext)
    } catch (e: Exception) {
      Log.w("DeskMailWatch", "Mail check failed", e)
    }
    // Always success: a failed check just waits for the next period
    return Result.success()
  }
}
