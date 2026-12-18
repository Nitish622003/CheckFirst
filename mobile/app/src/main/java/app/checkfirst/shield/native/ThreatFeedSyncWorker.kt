package app.checkfirst.shield.native

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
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
import java.net.InetAddress
import java.net.URI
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

        /**
         * Pure-JVM feed URL shape check (unit-testable; deliberately NOT
         * android.net.Uri, whose local-unit-test stub throws). Requires
         * https, a parseable host, no userinfo (authority-spoof vector),
         * default port only, and no whitespace/control/backslash tricks.
         * The Ed25519 signature remains the primary trust control; this is
         * defense-in-depth against tricking the worker into fetching from
         * an attacker-chosen origin.
         */
        internal fun isSafeFeedUrl(rawUrl: String): Boolean {
            val trimmed = rawUrl.trim()
            if (trimmed.isEmpty() || trimmed.length > 2048) return false
            if (trimmed.any { it <= ' ' || it == '\u007F' || it == '\\' }) return false
            val uri = runCatching { URI(trimmed) }.getOrNull() ?: return false
            if (!uri.scheme.equals("https", ignoreCase = true)) return false
            if (!uri.userInfo.isNullOrEmpty()) return false
            val host = uri.host ?: return false
            val hostLow = host.lowercase(Locale.US)
            if (hostLow.isEmpty() || '_' in hostLow || hostLow.endsWith('.')) return false
            if (hostLow == "localhost" || hostLow.endsWith(".localhost")) return false
            if (hostLow.startsWith("[") || hostLow.all { it.isDigit() || it == '.' }) return false
            val port = uri.port
            if (port != -1 && port != 443) return false
            return true
        }

        internal fun isSafePublicHost(hostRaw: String): Boolean {
            val host = hostRaw.lowercase(Locale.US).trim().removeSuffix(".")
            if (host.isEmpty() || host == "localhost" || host.endsWith(".localhost")) return false
            val addrs = runCatching { InetAddress.getAllByName(host) }.getOrNull() ?: return false
            if (addrs.isEmpty()) return false
            return addrs.none { a ->
                a.isAnyLocalAddress ||
                    a.isLoopbackAddress ||
                    a.isLinkLocalAddress ||
                    a.isSiteLocalAddress ||
                    a.isMulticastAddress ||
                    isPrivateIpv6(a.address)
            }
        }

        private fun isPrivateIpv6(bytes: ByteArray): Boolean {
            if (bytes.size != 16) return false
            val b0 = bytes[0].toInt() and 0xFF
            return (b0 and 0xFE) == 0xFC || (b0 == 0xFE && (bytes[1].toInt() and 0xC0) == 0x80)
        }
    }

    override fun doWork(): Result {
        val ctx = applicationContext
        val rawUrl = NativeUrlFastGuard.prefs(ctx).getString(NativeUrlFastGuard.KEY_FEED_URL, null)?.trim().orEmpty()
        // Empty = no custom feed configured (offline seed list is used).
        if (rawUrl.isEmpty()) return Result.success()
        // Malformed/unsafe custom URL (incl. plain http, userinfo spoof,
        // non-443 port) fails closed instead of silently fetching.
        if (!isSafeFeedUrl(rawUrl)) return Result.failure()

        val host = runCatching { URI(rawUrl).host?.lowercase(Locale.US) }.getOrNull().orEmpty()
        if (!isSafePublicHost(host)) return Result.failure()

        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(rawUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 6000
                readTimeout = 8000
                instanceFollowRedirects = false
                requestMethod = "GET"
            }
            val code = conn.responseCode
            if (code in 400..499) return Result.failure()
            if (code != 200) return Result.retry()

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
                ContextCompat.startForegroundService(
                    ctx,
                    Intent(ctx, LocalDnsShieldVpnService::class.java).apply {
                        action = LocalDnsShieldVpnService.ACTION_START
                        putStringArrayListExtra(LocalDnsShieldVpnService.EXTRA_DOMAINS, domains)
                    },
                )
            }
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        } finally {
            conn?.disconnect()
        }
    }
}
