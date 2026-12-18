package app.checkfirst.shield.native

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.checkfirst.shield.MainActivity
import app.checkfirst.shield.R
import app.checkfirst.shield.core.domain.Capabilities
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DeadlineStatus
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.data.CheckFirstRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.util.concurrent.TimeUnit

data class RadarWidgetState(
    val summaryLine: String,
    val shieldLabel: String,
    val lines: List<String>,
    val isRedactedForPin: Boolean,
)

/**
 * Pure widget state formatter (U2, unit-tested).
 * Lockscreen/PIN-safe: when [hasPin] is true, deadline titles and amounts are
 * never exposed on the home-screen widget — only aggregate counts and Shield state.
 */
internal fun buildRadarWidgetState(
    deadlines: List<DeadlineRecord>,
    hasPin: Boolean,
    dnsActive: Boolean,
    nowMs: Long = System.currentTimeMillis(),
): RadarWidgetState {
    val shieldLabel = if (dnsActive) "DNS On" else "Shield Ready"
    if (!Capabilities.current().radarDeadlineReminders) {
        return RadarWidgetState(
            summaryLine = "Expiry Radar disabled",
            shieldLabel = shieldLabel,
            lines = listOf("Enable Expiry Radar in settings"),
            isRedactedForPin = hasPin,
        )
    }

    val active = deadlines
        .filter { it.deletedAtUtc == null && it.status == DeadlineStatus.ACTIVE }
        .sortedBy { Formatters.parseUtcMillis(it.dueAtUtc) ?: Long.MAX_VALUE }

    val urgentCount = active.count { dl ->
        Formatters.formatCountdownLabel(dl.dueAtUtc, nowMs).urgent
    }
    val summary = when {
        active.isEmpty() -> "No upcoming deadlines"
        urgentCount > 0 -> "$urgentCount urgent · ${active.size} active"
        else -> "${active.size} active deadlines"
    }

    if (hasPin) {
        val redactedLines = if (active.isEmpty()) {
            listOf("PIN lock active · tap to open Radar")
        } else {
            listOf("PIN lock active · tap CheckFirst to view details")
        }
        return RadarWidgetState(
            summaryLine = summary,
            shieldLabel = shieldLabel,
            lines = redactedLines,
            isRedactedForPin = true,
        )
    }

    val topLines = if (active.isEmpty()) {
        listOf("Scan a bill or receipt to track due dates.")
    } else {
        active.take(3).map { dl ->
            val countdown = Formatters.formatCountdownLabel(dl.dueAtUtc, nowMs).label
            "${dl.title} · $countdown"
        }
    }

    return RadarWidgetState(
        summaryLine = summary,
        shieldLabel = shieldLabel,
        lines = topLines,
        isRedactedForPin = false,
    )
}

class RadarAppWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        if (appWidgetIds.isEmpty()) return
        val pendingResult = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val state = runCatching {
                    val snap = CheckFirstRepository.getInstance(context).loadOrInit()
                    val hasPin = !snap.preferences.pinHash.isNullOrBlank()
                    val dnsActive = MediaAndApkBridge.readShieldSnapshot(context).dnsActive
                    buildRadarWidgetState(snap.deadlines, hasPin, dnsActive)
                }.getOrElse {
                    RadarWidgetState(
                        summaryLine = "Tap to open Expiry Radar",
                        shieldLabel = "Shield Ready",
                        lines = listOf("Unlock CheckFirst to view deadlines"),
                        isRedactedForPin = true,
                    )
                }

                for (widgetId in appWidgetIds) {
                    updateSingleWidget(context, appWidgetManager, widgetId, state)
                }
            } finally {
                pendingResult.finish()
            }
        }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: android.os.Bundle,
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        onUpdate(context, appWidgetManager, intArrayOf(appWidgetId))
    }

    companion object {
        private const val DAILY_WORK_NAME = "checkfirst_radar_widget_daily"

        private fun isCompactWidget(options: android.os.Bundle?): Boolean {
            if (options == null) return false
            val minH = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110)
            val minW = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 180)
            return minH < 95 || minW < 160
        }

        private fun updateSingleWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            widgetId: Int,
            state: RadarWidgetState,
        ) {
            val compact = isCompactWidget(appWidgetManager.getAppWidgetOptions(widgetId))
            val views = RemoteViews(
                context.packageName,
                if (compact) R.layout.widget_radar_small else R.layout.widget_radar,
            )
            views.setTextViewText(R.id.widget_shield_badge, state.shieldLabel)
            views.setTextViewText(R.id.widget_summary, state.summaryLine)

            if (!compact) {
                val itemIds = intArrayOf(R.id.widget_item_1, R.id.widget_item_2, R.id.widget_item_3)
                for (idx in itemIds.indices) {
                    val line = state.lines.getOrNull(idx)
                    if (line != null) {
                        views.setViewVisibility(itemIds[idx], View.VISIBLE)
                        views.setTextViewText(itemIds[idx], line)
                    } else {
                        views.setViewVisibility(itemIds[idx], View.GONE)
                    }
                }
            }

            val launchIntent = Intent(Intent.ACTION_VIEW, Uri.parse("checkfirst://action?tab=radar")).apply {
                setClass(context, MainActivity::class.java)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingIntent = PendingIntent.getActivity(
                context,
                widgetId,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_root, pendingIntent)
            appWidgetManager.updateAppWidget(widgetId, views)
        }

        fun requestRefresh(context: Context) {
            val appCtx = context.applicationContext
            val manager = AppWidgetManager.getInstance(appCtx)
            val ids = manager.getAppWidgetIds(ComponentName(appCtx, RadarAppWidgetProvider::class.java))
            if (ids.isEmpty()) return
            val intent = Intent(appCtx, RadarAppWidgetProvider::class.java).apply {
                action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
            }
            appCtx.sendBroadcast(intent)
        }

        fun scheduleDailyRefresh(context: Context) {
            val req = PeriodicWorkRequestBuilder<RadarWidgetRefreshWorker>(24, TimeUnit.HOURS)
                .build()
            WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
                DAILY_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                req,
            )
        }

        fun syncDynamicShortcuts(context: Context) {
            val appCtx = context.applicationContext
            runCatching {
                val scanBill = ShortcutInfoCompat.Builder(appCtx, "dynamic_scan_bill")
                    .setShortLabel(appCtx.getString(R.string.shortcut_scan_bill_short))
                    .setLongLabel(appCtx.getString(R.string.shortcut_scan_bill_long))
                    .setIcon(IconCompat.createWithResource(appCtx, R.drawable.ic_shortcut_radar))
                    .setIntent(
                        Intent(Intent.ACTION_VIEW, Uri.parse("checkfirst://action?tab=check&tool=doc")).apply {
                            setClass(appCtx, MainActivity::class.java)
                        },
                    )
                    .build()

                val checkLink = ShortcutInfoCompat.Builder(appCtx, "dynamic_check_link")
                    .setShortLabel(appCtx.getString(R.string.shortcut_check_link_short))
                    .setLongLabel(appCtx.getString(R.string.shortcut_check_link_long))
                    .setIcon(IconCompat.createWithResource(appCtx, R.drawable.ic_shortcut_paste))
                    .setIntent(
                        Intent(Intent.ACTION_VIEW, Uri.parse("checkfirst://action?tab=check&tool=paste")).apply {
                            setClass(appCtx, MainActivity::class.java)
                        },
                    )
                    .build()

                ShortcutManagerCompat.setDynamicShortcuts(appCtx, listOf(scanBill, checkLink))
            }
        }
    }
}

class RadarWidgetRefreshWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        RadarAppWidgetProvider.requestRefresh(applicationContext)
        return Result.success()
    }
}
