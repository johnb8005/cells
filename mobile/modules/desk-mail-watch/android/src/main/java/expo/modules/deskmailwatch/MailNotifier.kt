package expo.modules.deskmailwatch

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat

/**
 * Mail notifications made on the phone. Tagged "mail:{message id}" with id 0,
 * like expo-notifications tags the ones Desk shows while it's open, so the
 * same message never shows twice and Mail can clear them all.
 */
object MailNotifier {
  const val CHANNEL = "mail"
  private const val ID = 0

  private fun manager(context: Context) =
    context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  private fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager(context).getNotificationChannel(CHANNEL) == null) {
      manager(context).createNotificationChannel(
        NotificationChannel(CHANNEL, "Mail", NotificationManager.IMPORTANCE_HIGH)
      )
    }
  }

  /** Opens Desk on `path` (App.tsx reads desk://open?path=…). */
  private fun openIntent(context: Context, path: String, request: Int): PendingIntent? {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("desk://open?path=" + Uri.encode(path)))
      .setComponent(launch.component)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(
      context,
      request,
      intent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
  }

  fun show(context: Context, tag: String, title: String, body: String) {
    val manager = manager(context)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && !manager.areNotificationsEnabled()) return
    ensureChannel(context)
    val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
      .takeIf { it != 0 } ?: context.applicationInfo.icon
    val notification = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(icon)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setCategory(NotificationCompat.CATEGORY_EMAIL)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setContentIntent(openIntent(context, "/mail", tag.hashCode()))
      .build()
    try {
      manager.notify(tag, ID, notification)
    } catch (e: SecurityException) {
      // Notifications not allowed
    }
  }

  /** Clears the notifications whose tag starts with `prefix` ("mail:"). */
  fun dismiss(context: Context, prefix: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
    val manager = manager(context)
    for (n in manager.activeNotifications) {
      if (n.tag?.startsWith(prefix) == true) manager.cancel(n.tag, n.id)
    }
  }
}
