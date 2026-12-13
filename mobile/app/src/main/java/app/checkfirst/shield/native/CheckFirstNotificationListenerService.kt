package app.checkfirst.shield.native

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import app.checkfirst.shield.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.util.Collections

class CheckFirstNotificationListenerService : NotificationListenerService() {
    companion object {
        private const val ALERT_CHANNEL_ID = "checkfirst_shield_alerts"
        private const val ALERT_COOLDOWN_MS = 120_000L

        private val WATCHED_PACKAGES = setOf(
            "com.whatsapp",
            "com.whatsapp.w4b",
            "com.google.android.apps.messaging",
            "com.android.mms",
            "com.android.mms.service",
            "com.samsung.android.messaging",
            "org.telegram.messenger",
            "org.telegram.messenger.web",
            "com.oneplus.mms",
            "com.miui.mms",
            "com.coloros.mms",
            "com.oplus.mms",
            "com.google.android.gm",
            "com.microsoft.office.outlook",
            "com.truecaller",
        )
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private val recentAlerts: MutableMap<Int, Long> = Collections.synchronizedMap(
        object : LinkedHashMap<Int, Long>(32, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Int, Long>?): Boolean = size > 32
        }
    )

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        if (pkg == packageName || pkg !in WATCHED_PACKAGES) return

        val enabled = NativeUrlFastGuard.prefs(this)
            .getBoolean(NativeUrlFastGuard.KEY_NOTIF_SCANNER, false)
        if (!enabled) return

        val extras = sbn.notification?.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
        val body = (bigText ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()).orEmpty().trim()
        if (body.isEmpty()) return

        val sigHash = "$pkg|$title|$body".hashCode()
        val now = System.currentTimeMillis()
        val last = recentAlerts[sigHash]
        if (last != null && now - last < ALERT_COOLDOWN_MS) return

        serviceScope.launch {
            val combined = if (title.isNotEmpty()) "$title: $body" else body
            val verdict = NativeUrlFastGuard.evaluateNotificationText(this@CheckFirstNotificationListenerService, combined)
            if (!verdict.suspicious) return@launch

            recentAlerts[sigHash] = System.currentTimeMillis()
            val tag = "notif:$pkg:${kotlin.math.abs(sigHash)}"
            NativeUrlFastGuard.appendAutoCaptureItem(
                context = this@CheckFirstNotificationListenerService,
                kind = "scam_alert",
                title = if (title.isNotEmpty()) "Alert: $title" else "Suspicious Notification",
                text = combined,
                sourceTag = tag,
                imageUri = null,
            )
            postScamAlertNotification(title, verdict.reason, combined, kotlin.math.abs(sigHash))
        }
    }

    override fun onDestroy() {
        serviceScope.cancel()
        super.onDestroy()
    }

    private fun postScamAlertNotification(sender: String, reason: String, fullText: String, notifId: Int) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val nm = getSystemService(NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(
                NotificationChannel(ALERT_CHANNEL_ID, "CheckFirst Scam Alerts", NotificationManager.IMPORTANCE_HIGH)
            )
        }
        val tapIntent = Intent(this, MainActivity::class.java).apply {
            action = Intent.ACTION_SEND
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, fullText)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        val pi = PendingIntent.getActivity(
            this,
            notifId and 0x7FFF,
            tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val header = if (sender.isNotEmpty()) "CheckFirst Warning · $sender" else "CheckFirst Scam Warning"
        val n = NotificationCompat.Builder(this, ALERT_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            // Lockscreen privacy (audit P2-7): private visibility + redacted
            // public version — never leak the flagged message on the lockscreen.
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(
                NotificationCompat.Builder(this, ALERT_CHANNEL_ID)
                    .setSmallIcon(android.R.drawable.ic_dialog_alert)
                    .setContentTitle("CheckFirst Scam Warning")
                    .setContentText("Suspicious message flagged — open CheckFirst to review.")
                    .build()
            )
            .setContentTitle(header)
            .setContentText(reason)
            .setStyle(NotificationCompat.BigTextStyle().bigText("$reason\nTap to verify inside CheckFirst before replying or paying."))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()
        nm.notify(5000 + (notifId and 0x0FFF), n)
    }
}
