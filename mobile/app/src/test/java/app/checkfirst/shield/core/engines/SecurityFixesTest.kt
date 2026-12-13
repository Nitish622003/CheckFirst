package app.checkfirst.shield.core.engines

import app.checkfirst.shield.native.certHostnameMatches
import app.checkfirst.shield.native.feedRejectionReason
import app.checkfirst.shield.native.queueItemKept
import app.checkfirst.shield.ui.state.shouldRelock
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SecurityFixesTest {

    @Test
    fun autoRelockPolicyEnforcesPinAndGrace() {
        val grace = 60_000L
        assertFalse(shouldRelock(0L, 100_000L, grace, hasPin = true, alreadyLocked = false))
        assertFalse(shouldRelock(50_000L, 100_000L, grace, hasPin = true, alreadyLocked = false))
        assertTrue(shouldRelock(40_000L, 100_000L, grace, hasPin = true, alreadyLocked = false))
        assertFalse(shouldRelock(10_000L, 100_000L, grace, hasPin = false, alreadyLocked = false))
        assertFalse(shouldRelock(10_000L, 100_000L, grace, hasPin = true, alreadyLocked = true))
    }

    @Test
    fun feedFreshnessRejectsFutureStaleAndRollback() {
        val now = 1_797_000_000_000L
        val maxFuture = 24L * 60L * 60L * 1000L
        val maxAge = 30L * 24L * 60L * 60L * 1000L

        assertNull(feedRejectionReason(now - 60_000L, now - 120_000L, now))
        assertNotNull(feedRejectionReason(now + maxFuture + 5_000L, null, now))
        assertNotNull(feedRejectionReason(now - maxAge - 5_000L, null, now))
        assertNotNull(feedRejectionReason(now - 200_000L, now - 100_000L, now))
        // Implausible future stored timestamp must not block a valid current feed.
        assertNull(feedRejectionReason(now - 60_000L, now + maxFuture + 10_000L, now))
    }

    @Test
    fun queueRetentionDropsMissingOrExpiredItems() {
        val now = 1_797_000_000_000L
        val ttl = 7L * 24L * 60L * 60L * 1000L
        assertFalse(queueItemKept(createdAtMsPresent = false, createdAtMs = now, nowMs = now, ttlMs = ttl))
        assertFalse(queueItemKept(createdAtMsPresent = true, createdAtMs = 0L, nowMs = now, ttlMs = ttl))
        assertFalse(queueItemKept(createdAtMsPresent = true, createdAtMs = now - ttl - 1L, nowMs = now, ttlMs = ttl))
        assertTrue(queueItemKept(createdAtMsPresent = true, createdAtMs = now - 60_000L, nowMs = now, ttlMs = ttl))
    }

    @Test
    fun certHostnameMatchesEnforcesSanAndSingleLabelWildcard() {
        assertTrue(certHostnameMatches("cloudflare-dns.com", listOf("cloudflare-dns.com"), null))
        assertTrue(certHostnameMatches("dns.quad9.net", listOf("*.quad9.net"), null))
        assertFalse(certHostnameMatches("a.b.quad9.net", listOf("*.quad9.net"), null))
        // When SANs are present, CN is ignored per RFC 6125.
        assertFalse(certHostnameMatches("cloudflare-dns.com", listOf("other.example.com"), "cloudflare-dns.com"))
        // CN fallback when SANs are absent.
        assertEquals(true, certHostnameMatches("dns.quad9.net", emptyList(), "dns.quad9.net"))
    }
}
