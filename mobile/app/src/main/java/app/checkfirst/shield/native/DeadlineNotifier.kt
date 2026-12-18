package app.checkfirst.shield.native

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import app.checkfirst.shield.MainActivity
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DeadlineStatus
import app.checkfirst.shield.core.utils.Formatters
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Radar deadline notifications (2026-12-12). Inexact alarms at
 * `dueAtUtc + remindOffsetsSec` for ACTIVE deadlines + boot re-arm.
 */
object DeadlineNotifier {

    const val CHANNEL_ID = "checkfirst_radar_alerts"
    const val ACTION_FIRE = "app.checkfirst.shield.DEADLINE_FIRE"
    const val ACTION_SNOOZE_1D = "app.checkfirst.shield.DEADLINE_SNOOZE_1D"
    const val ACTION_MARK_DONE = "app.checkfirst.shield.DEADLINE_MARK_DONE"
    const val EXTRA_DEADLINE_ID = "deadline_id"
    const val EXTRA_TITLE = "deadline_title"
    const val EXTRA_BODY = "deadline_body"

    private fun requestCode(deadlineId: String, offsetSec: Long): Int =
        ((deadlineId.hashCode() * 31) + (offsetSec % 100_000).toInt()) and 0x7fffffff

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Deadline reminders", NotificationManager.IMPORTANCE_DEFAULT)
                    .apply { description = "Free-trial, return-window and renewal reminders" },
            )
        }
    }

    fun canPostNotifications(context: Context): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context, android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    /** (Re)schedule one deadline's reminders; cancels first so edits never double-fire. */
    fun schedule(context: Context, deadline: DeadlineRecord) {
        cancel(context, deadline.id)
        if (deadline.status != DeadlineStatus.ACTIVE || deadline.deletedAtUtc != null) return
        val dueMs = Formatters.parseUtcMillis(deadline.dueAtUtc) ?: return
        val now = System.currentTimeMillis()
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val offsets = deadline.remindOffsetsSec.ifEmpty { listOf(-172800L, -14400L) }
        for (offset in offsets) {
            val triggerMs = dueMs + offset * 1000L
            if (triggerMs <= now) continue
            val intent = fireIntent(context, deadline).apply { putExtra("offsetSec", offset) }
            val pi = PendingIntent.getBroadcast(
                context, requestCode(deadline.id, offset), intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            // Inexact: no SCHEDULE_EXACT_ALARM needed; minute-level batching is fine for reminders.
            am.set(AlarmManager.RTC_WAKEUP, triggerMs, pi)
        }
    }

    fun cancel(context: Context, deadlineId: String) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        for (offset in listOf(-172800L, -14400L, -86400L, -3600L, 0L)) {
            val pi = PendingIntent.getBroadcast(
                context, requestCode(deadlineId, offset),
                Intent(context, DeadlineAlarmReceiver::class.java).setAction(ACTION_FIRE),
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
            )
            if (pi != null) { am.cancel(pi); pi.cancel() }
        }
    }

    /** Re-arm everything after boot / app upgrade (off main thread). */
    fun rescheduleAll(context: Context) {
        ensureChannel(context)
        CoroutineScope(Dispatchers.IO).launch {
            runCatching {
                val snap = app.checkfirst.shield.data.CheckFirstRepository.getInstance(context).loadOrInit()
                snap.deadlines
                    .filter { it.status == DeadlineStatus.ACTIVE && it.deletedAtUtc == null }
                    .forEach { schedule(context, it) }
            }
        }
    }

    private fun fireIntent(context: Context, deadline: DeadlineRecord): Intent =
        Intent(context, DeadlineAlarmReceiver::class.java).setAction(ACTION_FIRE).apply {
            putExtra(EXTRA_DEADLINE_ID, deadline.id)
            putExtra(EXTRA_TITLE, deadline.title)
            putExtra(EXTRA_BODY, buildBody(deadline))
        }
    private fun buildBody(deadline: DeadlineRecord): String {
        val amt = deadline.amountMinor?.let { " · ${Formatters.formatMinorCurrency(it, deadline.currency)}" }.orEmpty()
        val whenLabel = Formatters.formatCountdownLabel(deadline.dueAtUtc).label
        return "${deadline.deadlineType.label} · $whenLabel$amt"
    }

    fun buildNotification(context: Context, title: String, body: String, deadlineId: String? = null): Notification {
        ensureChannel(context)
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPi = PendingIntent.getActivity(
            context, 77001, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            // Lockscreen privacy (audit P2-7): hide body on the lockscreen.
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(contentPi)
        if (!deadlineId.isNullOrBlank()) {
            val snoozeIntent = Intent(context, DeadlineAlarmReceiver::class.java).apply {
                action = ACTION_SNOOZE_1D
                putExtra(EXTRA_DEADLINE_ID, deadlineId)
            }
            val snoozePi = PendingIntent.getBroadcast(
                context,
                requestCode(deadlineId, 9001L),
                snoozeIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val doneIntent = Intent(context, DeadlineAlarmReceiver::class.java).apply {
                action = ACTION_MARK_DONE
                putExtra(EXTRA_DEADLINE_ID, deadlineId)
            }
            val donePi = PendingIntent.getBroadcast(
                context,
                requestCode(deadlineId, 9002L),
                doneIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            builder.addAction(0, "Snooze +1d", snoozePi)
            builder.addAction(0, "Done", donePi)
        }
        return builder.build()
    }
}

class DeadlineAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            DeadlineNotifier.ACTION_FIRE -> {
                val title = intent.getStringExtra(DeadlineNotifier.EXTRA_TITLE) ?: "Deadline reminder"
                val body = intent.getStringExtra(DeadlineNotifier.EXTRA_BODY) ?: "Check your Radar deadlines."
                val id = intent.getStringExtra(DeadlineNotifier.EXTRA_DEADLINE_ID)
                if (!DeadlineNotifier.canPostNotifications(context)) return
                val notifId = (id?.hashCode() ?: title.hashCode()) and 0x7fffffff
                try {
                    NotificationManagerCompat.from(context)
                        .notify(notifId, DeadlineNotifier.buildNotification(context, title, body, id))
                } catch (_: SecurityException) {
                    // Permission revoked concurrently.
                }
            }
            DeadlineNotifier.ACTION_SNOOZE_1D, DeadlineNotifier.ACTION_MARK_DONE -> {
                val id = intent.getStringExtra(DeadlineNotifier.EXTRA_DEADLINE_ID) ?: return
                val notifId = id.hashCode() and 0x7fffffff
                NotificationManagerCompat.from(context).cancel(notifId)
                val pending = goAsync()
                val isDone = intent.action == DeadlineNotifier.ACTION_MARK_DONE
                CoroutineScope(Dispatchers.IO).launch {
                    try {
                        val repo = app.checkfirst.shield.data.CheckFirstRepository.getInstance(context)
                        val snap0 = repo.loadOrInit()
                        val dl = snap0.deadlines.firstOrNull { it.id == id && it.deletedAtUtc == null }
                        if (dl != null) {
                            if (isDone) {
                                repo.updateDeadlineStatus(id, DeadlineStatus.DONE)
                                DeadlineNotifier.cancel(context, id)
                            } else {
                                val baseMs = Formatters.parseUtcMillis(dl.dueAtUtc) ?: System.currentTimeMillis()
                                val nextDue = java.time.Instant.ofEpochMilli(maxOf(baseMs, System.currentTimeMillis()) + 86_400_000L).toString()
                                repo.snoozeDeadline(id, nextDue)
                                DeadlineNotifier.schedule(context, dl.copy(dueAtUtc = nextDue, status = DeadlineStatus.ACTIVE))
                            }
                            RadarAppWidgetProvider.requestRefresh(context)
                        }
                    } finally {
                        pending.finish()
                    }
                }
            }
        }
    }
}

class BootRescheduleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED ||
            intent.action == Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            DeadlineNotifier.rescheduleAll(context)
        }
    }
}
