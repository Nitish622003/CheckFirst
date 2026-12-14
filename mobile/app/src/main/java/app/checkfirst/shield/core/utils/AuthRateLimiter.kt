package app.checkfirst.shield.core.utils

import android.content.Context
import kotlin.math.ceil

/**
 * Kotlin port of `src/core/utils/authRateLimiter.ts` (2026-12-12).
 * 5 failed attempts → exponentially escalating cooldown (60s → 2m → 4m…, cap 15m).
 * Persistence: SharedPreferences (survives process death — security feature, not a bug).
 */
object AuthRateLimiter {

    const val DEFAULT_MAX_ATTEMPTS = 5
    const val DEFAULT_COOLDOWN_MS = 60_000L
    private const val MAX_COOLDOWN_MS = 15L * 60_000L
    private const val PREFS_NAME = "checkfirst_ratelimit_v1"
    const val PIN_SCOPE = "vault:pin"

    data class RateLimitState(
        val locked: Boolean,
        val failedCount: Int,
        val remainingAttempts: Int,
        val remainingMs: Long,
        val lockedUntilMs: Long,
        val lockoutTier: Int,
    )

    private data class Stored(var failedCount: Int = 0, var lockoutTier: Int = 0, var lockedUntilMs: Long = 0L)

    @Volatile
    private var cachedPrefs: android.content.SharedPreferences? = null

    private fun prefs(context: Context): android.content.SharedPreferences =
        cachedPrefs ?: synchronized(this) {
            cachedPrefs ?: context.applicationContext
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .also { cachedPrefs = it }
        }

    private fun read(context: Context, scope: String): Stored {
        val p = prefs(context)
        val key = "rl.$scope"
        return Stored(
            failedCount = p.getInt("$key.failed", 0),
            lockoutTier = p.getInt("$key.tier", 0),
            lockedUntilMs = p.getLong("$key.lockedUntil", 0L),
        )
    }

    private fun write(context: Context, scope: String, rec: Stored) {
        val key = "rl.$scope"
        // commit() (not apply()) — limiter state must survive process death
        // immediately (audit P2-5); writes are rare. Best-effort: ignore result.
        prefs(context).edit()
            .putInt("$key.failed", rec.failedCount)
            .putInt("$key.tier", rec.lockoutTier)
            .putLong("$key.lockedUntil", rec.lockedUntilMs)
            .commit()
    }

    fun getState(
        context: Context,
        scope: String = PIN_SCOPE,
        maxAttempts: Int = DEFAULT_MAX_ATTEMPTS,
        nowMs: Long = System.currentTimeMillis(),
    ): RateLimitState {
        val rec = read(context, scope)
        val remainingMs = maxOf(0L, rec.lockedUntilMs - nowMs)
        val locked = remainingMs > 0L
        return RateLimitState(
            locked = locked,
            failedCount = rec.failedCount,
            remainingAttempts = if (locked) 0 else maxOf(0, maxAttempts - rec.failedCount),
            remainingMs = remainingMs,
            lockedUntilMs = rec.lockedUntilMs,
            lockoutTier = rec.lockoutTier,
        )
    }
    fun recordFailedAttempt(
        context: Context,
        scope: String = PIN_SCOPE,
        maxAttempts: Int = DEFAULT_MAX_ATTEMPTS,
        baseCooldownMs: Long = DEFAULT_COOLDOWN_MS,
        nowMs: Long = System.currentTimeMillis(),
    ): RateLimitState {
        val curr = read(context, scope)
        if (curr.lockedUntilMs > nowMs) return getState(context, scope, maxAttempts, nowMs)

        val nextFailed = curr.failedCount + 1
        if (nextFailed >= maxAttempts) {
            val cooldownMs = minOf(MAX_COOLDOWN_MS, baseCooldownMs * (1L shl curr.lockoutTier.coerceAtMost(10)))
            write(context, scope, Stored(nextFailed, curr.lockoutTier + 1, nowMs + cooldownMs))
        } else {
            write(context, scope, Stored(nextFailed, curr.lockoutTier, 0L))
        }
        return getState(context, scope, maxAttempts, nowMs)
    }

    fun reset(context: Context, scope: String = PIN_SCOPE) {
        val key = "rl.$scope"
        prefs(context).edit()
            .remove("$key.failed").remove("$key.tier").remove("$key.lockedUntil")
            .commit()
    }

    fun formatCooldownDuration(ms: Long): String {
        val totalSec = maxOf(1L, ceil(ms / 1000.0).toLong())
        val mins = totalSec / 60
        val secs = totalSec % 60
        return when {
            mins == 0L -> "${secs}s"
            secs == 0L -> "${mins}m"
            else -> "${mins}m ${secs}s"
        }
    }

    fun buildAttemptFailureMessage(invalidMessage: String, state: RateLimitState): String {
        if (state.locked) {
            return "Too many failed attempts. Locked for ${formatCooldownDuration(state.remainingMs)}."
        }
        if (state.remainingAttempts <= 2) {
            val word = if (state.remainingAttempts == 1) "attempt" else "attempts"
            return "$invalidMessage (${state.remainingAttempts} $word left before cooldown.)"
        }
        return invalidMessage
    }
}
