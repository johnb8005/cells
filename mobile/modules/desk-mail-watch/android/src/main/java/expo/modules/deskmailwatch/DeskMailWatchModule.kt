package expo.modules.deskmailwatch

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject

// What Desk's JavaScript asks of the background mail check
// (mobile/modules/desk-mail-watch/index.ts).
class DeskMailWatchModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext
      ?: throw IllegalStateException("No application context")

  private fun status(watch: JSONObject?): String? {
    if (watch == null) return null
    val boxes = watch.getJSONArray("mailboxes")
    val addresses = JSONArray()
    var previews = false
    for (i in 0 until boxes.length()) {
      val box = boxes.getJSONObject(i)
      addresses.put(box.getString("address"))
      if (box.optString("secret", "").isNotEmpty()) previews = true
    }
    return JSONObject()
      .put("addresses", addresses)
      .put("tokenId", watch.getString("tokenId"))
      .put("expiresAt", watch.getLong("expiresAt"))
      .put("previews", previews)
      .put("paused", watch.optBoolean("paused", false))
      .toString()
  }

  override fun definition() = ModuleDefinition {
    Name("DeskMailWatch")

    // Every start: make sure the check is scheduled (a force stop cancels it)
    OnCreate {
      val ctx = appContext.reactContext?.applicationContext
      if (ctx != null) {
        try {
          // Left by the previous version's expo-background-task, whose worker is gone
          androidx.work.WorkManager.getInstance(ctx).cancelUniqueWork("EXPO_BACKGROUND_WORKER")
          if (WatchStore.load(ctx) != null) MailWatch.schedule(ctx)
        } catch (e: Exception) {
          // Not fatal: Mail sets it up again
        }
      }
    }

    AsyncFunction("start") { json: String ->
      val watch = JSONObject(json)
      if (!MailCheck.isWatch(watch)) throw IllegalArgumentException("Not a mail watch")
      val next = MailCheck.merge(WatchStore.load(context), watch)
      WatchStore.save(context, next)
      MailWatch.schedule(context)
      status(next)
    }

    AsyncFunction("stop") {
      MailWatch.cancel(context)
      WatchStore.clear(context)
      MailNotifier.dismiss(context, "mail:")
    }

    AsyncFunction("status") { ->
      status(WatchStore.load(context))
    }

    AsyncFunction("markSeen") { json: String ->
      WatchStore.update(context) { watch ->
        MailCheck.markSeen(watch, JSONObject(json))
        watch
      }
      Unit
    }

    AsyncFunction("dismiss") { prefix: String ->
      MailNotifier.dismiss(context, prefix)
    }

    AsyncFunction("checkNow") { ->
      MailWatch.runCheck(context)
    }
  }
}
