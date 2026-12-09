package app.checkfirst.shield.native

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.TimeUnit

class ThreatFeedSyncWorker(
    context: Context,
    params: WorkerParameters,
) : Worker(context, params) {

    companion object {
        private const val WORK_NAME = "checkfirst_daily_threat_feed_sync"
        private const val MAX_FEED_CHARS = 512_000

        fun scheduleDaily(context: Context) {
            val constraints = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            val req = PeriodicWorkRequestBuilder<ThreatFeedSyncWorker>(24, TimeUnit.HOURS)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                req,
            )
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
        }
    }

    override fun doWork(): Result {
        val ctx = applicationContext
        val rawUrl = NativeUrlFastGuard.prefs(ctx).getString(NativeUrlFastGuard.KEY_FEED_URL, null)?.trim().orEmpty()
        if (!rawUrl.lowercase(Locale.US).startsWith("https://")) return Result.success()

        val host = runCatching { Uri.parse(rawUrl).host?.lowercase(Locale.US) }.getOrNull().orEmpty()
        if (host.isEmpty() || host == "localhost" || host.startsWith("127.") || host.startsWith("10.")) {
            return Result.success()
        }

        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(rawUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 6000
                readTimeout = 8000
                instanceFollowRedirects = false
                requestMethod = "GET"
            }
            if (conn.responseCode != 200) return Result.retry()

            val sb = StringBuilder()
            BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { reader ->
                val buf = CharArray(4096)
                while (sb.length < MAX_FEED_CHARS) {
                    val n = reader.read(buf)
                    if (n <= 0) break
                    sb.append(buf, 0, minOf(n, MAX_FEED_CHARS - sb.length))
                }
            }
            val verified = NativeUrlFastGuard.verifyAndStoreSignedFeed(ctx, sb.toString())
            if (verified && LocalDnsShieldVpnService.IS_RUNNING.get()) {
                val domains = ArrayList(NativeUrlFastGuard.getBlockedDomains(ctx))
                ctx.startService(Intent(ctx, LocalDnsShieldVpnService::class.java).apply {
                    action = LocalDnsShieldVpnService.ACTION_START
                    putStringArrayListExtra(LocalDnsShieldVpnService.EXTRA_DOMAINS, domains)
                })
            }
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        } finally {
            conn?.disconnect()
        }
    }
}
