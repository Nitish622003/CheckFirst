package app.checkfirst.shield.native

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.view.WindowManager
import androidx.core.view.WindowCompat
import app.checkfirst.shield.core.domain.AutoCapturedItem
import app.checkfirst.shield.data.KeystoreEnvelope
import app.checkfirst.shield.core.domain.ThemeCatalog
import app.checkfirst.shield.core.domain.ThemeId
import app.checkfirst.shield.core.engines.ThreatSeedList
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.Locale
import kotlin.math.abs

/**
 * Pure threat-feed freshness/rollback decision (residual F11, unit-tested).
 * Returns a human-readable rejection reason, or null to accept the feed.
 *
 * Rules: reject >24h future-dated feeds (clock-skew/signer poison) and
 * >30d stale feeds (indefinite replay). Rollback: an incoming timestamp
 * strictly older than the stored one is rejected; equal timestamps are
 * accepted (idempotent re-sync). A stored timestamp implausibly far in the
 * future (>24h ahead) is ignored so one bad signer run can't brick updates.
 */
internal fun feedRejectionReason(incomingGenMs: Long, storedGenMs: Long?, nowMs: Long): String? {
    val dayMs = 24L * 60L * 60L * 1000L
    if (incomingGenMs > nowMs + dayMs) return "feed dated in the future"
    if (nowMs - incomingGenMs > 30L * dayMs) return "feed stale"
    val prev = storedGenMs?.takeIf { it <= nowMs + dayMs }
    if (prev != null && incomingGenMs < prev) return "feed rollback"
    return null
}

/** Auto-capture queue item retention (residual F12): unknown age = expired. */
internal fun queueItemKept(createdAtMsPresent: Boolean, createdAtMs: Long, nowMs: Long, ttlMs: Long): Boolean {
    if (!createdAtMsPresent || createdAtMs <= 0L) return false
    return nowMs - createdAtMs <= ttlMs
}

/**
 * Certificate hostname matching for the pinned-IP DoH socket (residual F8,
 * pure + unit-tested). Standard rules: if dNS SANs exist, ONLY they count
 * (CN ignored); a `*.example.com` SAN matches exactly one left-most label;
 * CN is consulted only when there are no dNS SANs.
 */
internal fun certHostnameMatches(expectedHost: String, sanDnsNames: List<String>, commonName: String?): Boolean {
    val host = expectedHost.lowercase(java.util.Locale.US).trim().removeSuffix(".")
    if (host.isEmpty()) return false
    fun nameMatches(patternRaw: String): Boolean {
        val pattern = patternRaw.lowercase(java.util.Locale.US).trim().removeSuffix(".")
        if (pattern.isEmpty()) return false
        if (pattern.startsWith("*.")) {
            val suffix = pattern.substring(1) // ".example.com"
            if (!host.endsWith(suffix)) return false
            val leftmost = host.removeSuffix(suffix)
            return leftmost.isNotEmpty() && !leftmost.contains('.')
        }
        return pattern == host
    }
    if (sanDnsNames.isNotEmpty()) return sanDnsNames.any(::nameMatches)
    val cn = commonName?.trim()
    return cn != null && nameMatches(cn)
}

object NativeUrlFastGuard {
    const val PREFS_NAME = "checkfirst_shield_prefs"
    const val KEY_BLOCKED_DOMAINS = "blocked_domains_set"
    const val KEY_ALLOWED_DOMAINS = "allowed_domains_set"
    const val KEY_SILENT_PASS = "silent_pass_enabled"
    const val KEY_NOTIF_SCANNER = "notif_scanner_enabled"
    const val KEY_SCREENSHOT_WATCHER = "screenshot_watcher_enabled"
    const val KEY_FEED_SYNC = "feed_sync_enabled"
    const val KEY_FEED_URL = "threat_feed_url"
    const val KEY_AUTO_QUEUE = "auto_captured_json"
    /** Set when the stored queue failed to decode/decrypt (residual F12); surfaced in Guard. */
    const val KEY_AUTO_QUEUE_CORRUPT = "auto_captured_json_corrupt"
    const val KEY_LAST_SCREENSHOT_SEC = "last_screenshot_sec"
    const val KEY_FLAG_SECURE = "flag_secure_enabled"
    const val KEY_BLOOM_B64 = "threat_bloom_b64"
    const val KEY_BLOOM_BITS = "threat_bloom_bits"
    const val KEY_BLOOM_HASHES = "threat_bloom_hashes"
    const val KEY_FEED_VERIFIED_COUNT = "threat_feed_verified_count"

    const val EXTRA_FROM_GATEKEEPER = "checkfirst_from_gatekeeper"

    private val pendingGatekeeperNonces: MutableSet<String> =
        java.util.Collections.synchronizedSet(java.util.HashSet())

    fun issueGatekeeperNonce(): String {
        val token = java.util.UUID.randomUUID().toString()
        pendingGatekeeperNonces.add(token)
        if (pendingGatekeeperNonces.size > 16) pendingGatekeeperNonces.clear()
        return token
    }

    fun consumeGatekeeperNonce(token: String?): Boolean {
        if (token.isNullOrBlank()) return false
        return pendingGatekeeperNonces.remove(token)
    }

    const val THREAT_FEED_PUBLIC_KEY_B64 =
        "MCowBQYDK2VwAyEAtoew1NOEA7REtuKLxu9BVc546TQHwYr9lvH3QbQQYdw="

    val BASE_SEED_DOMAINS: Set<String> = ThreatSeedList.SEED_THREAT_DOMAINS.toSet()

    private val SHORTENERS = setOf(
        "bit.ly", "tinyurl.com", "t.co", "rb.gy", "cutt.ly", "is.gd", "ow.ly", "tiny.cc", "shorturl.at"
    )
    private val RISKY_TLDS = setOf(
        "xyz", "top", "click", "loan", "buzz", "support", "tk", "ml", "ga", "cf", "gq", "vip"
    )
    private val TRACKING_QUERY_KEYS = setOf(
        "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
        "fbclid", "gclid", "mc_cid", "mc_eid", "igshid"
    )

    private data class BrandEntry(val canonical: String, val keyword: String, val officialDomains: Set<String>)
    private val PROTECTED_BRANDS = listOf(
        BrandEntry("hdfcbank", "hdfc", setOf("hdfcbank.com", "hdfc.com")),
        BrandEntry("onlinesbi", "sbi", setOf("sbi.co.in", "onlinesbi.sbi", "onlinesbi.com")),
        BrandEntry("icicibank", "icici", setOf("icicibank.com")),
        BrandEntry("paypal", "paypal", setOf("paypal.com")),
        BrandEntry("amazon", "amazon", setOf("amazon.in", "amazon.com")),
        BrandEntry("netflix", "netflix", setOf("netflix.com")),
        BrandEntry("icloud", "apple", setOf("apple.com", "icloud.com")),
        BrandEntry("uidai", "uidai", setOf("uidai.gov.in")),
        BrandEntry("paytm", "paytm", setOf("paytm.com")),
        BrandEntry("phonepe", "phonepe", setOf("phonepe.com")),
        BrandEntry("incometax", "incometax", setOf("incometax.gov.in")),
        BrandEntry("indiapost", "indiapost", setOf("indiapost.gov.in")),
    )

    private const val KEY_FEED_GENERATED_AT = "feed_generated_at_utc"

    private val QUEUE_LOCK = Any()
    @Volatile
    private var cachedAllowedSet: Set<String>? = null
    @Volatile
    private var cachedBlockedSet: Set<String>? = null
    @Volatile
    private var cachedBloomKey: String? = null
    @Volatile
    private var cachedBloomBytes: ByteArray? = null

    private val REMOTE_ACCESS_PATTERN = Regex(
        """\b(anydesk|teamviewer|quicksupport|quick\s*support|rustdesk|hoptodesk|awesun|ultraviewer|alpemix|zoho\s*assist|screen\s*shar(?:e|ing)|9[-\s]?digit\s*(?:code|id))\b""",
        setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL),
    )
    private val FAKE_HELPLINE_PATTERN = Regex(
        """(?:\b(?:digital\s+arrest|trai|cbi|ncb|cyber\s+crime\s+cell)\b.*?\b(?:disconnect|warrant|aadhaar|police|video\s+call|skype)\b|\b(?:hdfc|sbi|icici|paytm|phonepe|amazon|helpline|customer\s*care)\b.*?(?:\+?91[-\s]?)?[6-9]\d{9})""",
        setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL),
    )
    private val URGENCY_PATTERN = Regex(
        """\b(otp|kyc|blocked|suspended|deactivated|immediately|verify\s+pan|urgent|customs\s+fee|parcel\s+hold)\b""",
        setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL),
    )
    private val URL_IN_TEXT_PATTERN = Regex("""(?:https?|upi|intent)://[^\s<>"')]+""", RegexOption.IGNORE_CASE)

    data class FastVerdict(
        val shouldInterrupt: Boolean,
        val reason: String,
        val cleanUrl: String,
        val matchedDomain: String = "",
    )

    data class NotifVerdict(
        val suspicious: Boolean,
        val reason: String,
    )

    @Volatile
    private var cachedPrefs: SharedPreferences? = null

    fun prefs(context: Context): SharedPreferences =
        cachedPrefs ?: synchronized(this) {
            cachedPrefs ?: context.applicationContext
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .also { cachedPrefs = it }
        }

    fun applySecurityFlags(activity: Activity, themeId: ThemeId) {
        val flagSecure = prefs(activity).getBoolean(KEY_FLAG_SECURE, true)
        if (flagSecure) {
            activity.window.setFlags(
                WindowManager.LayoutParams.FLAG_SECURE,
                WindowManager.LayoutParams.FLAG_SECURE,
            )
        } else {
            activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
        val meta = ThemeCatalog.metaFor(themeId)
        val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
        controller.isAppearanceLightStatusBars = !meta.isDark
        controller.isAppearanceLightNavigationBars = !meta.isDark
    }

    fun getBlockedDomains(context: Context): Set<String> {
        cachedBlockedSet?.let { return it }
        val p = prefs(context)
        val allowed = p.getStringSet(KEY_ALLOWED_DOMAINS, emptySet())?.map { it.lowercase(Locale.US) }?.toSet() ?: emptySet()
        val custom = p.getStringSet(KEY_BLOCKED_DOMAINS, emptySet()) ?: emptySet()
        val combined = LinkedHashSet<String>()
        BASE_SEED_DOMAINS.filterTo(combined) { it !in allowed }
        custom.forEach { combined.add(it.lowercase(Locale.US)) }
        val immutable = java.util.Collections.unmodifiableSet(combined)
        cachedAllowedSet = allowed
        cachedBlockedSet = immutable
        return immutable
    }

    fun syncTrustDomains(context: Context, allowlist: List<String>, blocklist: List<String>) {
        val allowSet = allowlist.map { it.lowercase(Locale.US) }.filter { "." in it && "@" !in it }.toSet()
        val blockSet = blocklist.map { it.lowercase(Locale.US) }.filter { "." in it && "@" !in it }.toSet()
        val effective = LinkedHashSet<String>()
        BASE_SEED_DOMAINS.filterTo(effective) { it !in allowSet }
        effective.addAll(blockSet)
        prefs(context).edit()
            .putStringSet(KEY_ALLOWED_DOMAINS, allowSet)
            .putStringSet(KEY_BLOCKED_DOMAINS, effective)
            .apply()
        cachedAllowedSet = allowSet
        cachedBlockedSet = java.util.Collections.unmodifiableSet(effective)
    }

    fun isHostAllowed(context: Context, hostRaw: String): Boolean {
        val allowed = cachedAllowedSet ?: (prefs(context).getStringSet(KEY_ALLOWED_DOMAINS, emptySet())?.map { it.lowercase(Locale.US) }?.toSet() ?: emptySet()).also {
            cachedAllowedSet = it
        }
        return matchesDomainSet(hostRaw, allowed)
    }

    fun isHostBlocked(context: Context, hostRaw: String): Boolean {
        val host = hostRaw.lowercase(Locale.US).trim().removeSuffix(".")
        if (host.isEmpty() || isHostAllowed(context, host)) return false
        if (matchesDomainSet(host, getBlockedDomains(context))) return true
        return isBlockedByBloom(context, host)
    }

    fun matchesDomainSet(hostRaw: String, domains: Set<String>): Boolean {
        val host = hostRaw.lowercase(Locale.US).trim().removeSuffix(".")
        if (host.isEmpty() || domains.isEmpty()) return false
        if (host in domains) return true
        var idx = host.indexOf('.')
        while (idx != -1) {
            val parent = host.substring(idx + 1)
            if (parent in domains) return true
            idx = host.indexOf('.', idx + 1)
        }
        return false
    }

    private fun fnv1a32(value: String, seed: Int): Int {
        var h = seed
        for (ch in value) {
            h = h xor (ch.code and 0xFFFF)
            h *= 0x01000193
        }
        return h
    }

    private fun checkBloomBits(bloomBytes: ByteArray, bitCount: Int, hashCount: Int, domain: String): Boolean {
        if (bitCount <= 0 || hashCount <= 0 || bloomBytes.size * 8 < bitCount) return false
        val h1 = fnv1a32(domain, 0x811c9dc5.toInt())
        val h2 = fnv1a32(domain, 0x9e3779b1.toInt()) or 1
        for (k in 0 until hashCount) {
            val combined = h1 + k * h2
            val idx = Integer.remainderUnsigned(combined, bitCount)
            val byteIdx = idx ushr 3
            val bitMask = 1 shl (idx and 7)
            if ((bloomBytes[byteIdx].toInt() and bitMask) == 0) return false
        }
        return true
    }

    private fun isBlockedByBloom(context: Context, hostRaw: String): Boolean {
        val p = prefs(context)
        val b64 = p.getString(KEY_BLOOM_B64, null) ?: return false
        val bitCount = p.getInt(KEY_BLOOM_BITS, 0)
        val hashCount = p.getInt(KEY_BLOOM_HASHES, 0)
        if (bitCount < 1024 || hashCount < 1) return false
        val cacheKey = "$bitCount:$hashCount:$b64"
        val bytes = if (cachedBloomKey == cacheKey && cachedBloomBytes != null) {
            cachedBloomBytes!!
        } else {
            val decoded = runCatching { Base64.decode(b64, Base64.DEFAULT) }.getOrNull() ?: return false
            cachedBloomKey = cacheKey
            cachedBloomBytes = decoded
            decoded
        }
        var label = hostRaw.lowercase(Locale.US).trim().removeSuffix(".")
        while (label.contains(".")) {
            if (checkBloomBits(bytes, bitCount, hashCount, label)) return true
            label = label.substringAfter('.')
        }
        return false
    }

    fun verifyAndStoreSignedFeed(context: Context, jsonRaw: String): Boolean {
        val obj = runCatching { JSONObject(jsonRaw) }.getOrNull() ?: return false
        val algo = obj.optString("algorithm")
        val schemaVersion = obj.optInt("schemaVersion", 0)
        val generatedAtUtc = obj.optString("generatedAtUtc")
        val sourceCount = obj.optInt("sourceCount", -1)
        val domainCount = obj.optInt("domainCount", -1)
        val bitCount = obj.optInt("bitCount", 0)
        val hashCount = obj.optInt("hashCount", 0)
        val bloomB64 = obj.optString("bloomBase64")
        val signatureB64 = obj.optString("signatureB64")

        if (algo != "Ed25519" || schemaVersion != 1 || generatedAtUtc.isEmpty() ||
            sourceCount < 0 || domainCount < 0 || bitCount !in 1024..4_194_304 || hashCount !in 1..12 ||
            bloomB64.isEmpty() || signatureB64.isEmpty()
        ) {
            return false
        }
        val bloomBytes = runCatching { Base64.decode(bloomB64, Base64.DEFAULT) }.getOrNull() ?: return false
        if (bloomBytes.size < (bitCount + 7) / 8) return false

        val p = prefs(context)
        val incomingGenMs = app.checkfirst.shield.core.utils.Formatters.parseUtcMillis(generatedAtUtc) ?: return false
        val storedGenMs = p.getString(KEY_FEED_GENERATED_AT, null)?.let {
            app.checkfirst.shield.core.utils.Formatters.parseUtcMillis(it)
        }
        // Freshness/rollback decision (residual F11, pure + unit-tested).
        val feedReason = feedRejectionReason(incomingGenMs, storedGenMs, System.currentTimeMillis())
        if (feedReason != null) {
            app.checkfirst.shield.core.utils.DiagnosticLog.record(
                app.checkfirst.shield.core.utils.DiagnosticCategory.FEED_REJECTED,
                feedReason,
            )
            return false
        }

        val canonical = buildString {
            append("{\"schemaVersion\":").append(schemaVersion)
            append(",\"generatedAtUtc\":").append(JSONObject.quote(generatedAtUtc))
            append(",\"sourceCount\":").append(sourceCount)
            append(",\"domainCount\":").append(domainCount)
            append(",\"bitCount\":").append(bitCount)
            append(",\"hashCount\":").append(hashCount)
            append(",\"bloomBase64\":").append(JSONObject.quote(bloomB64))
            append(",\"algorithm\":\"Ed25519\"}")
        }

        val verified = runCatching {
            val pubBytes = Base64.decode(THREAT_FEED_PUBLIC_KEY_B64, Base64.DEFAULT)
            val kf = KeyFactory.getInstance("Ed25519")
            val pub = kf.generatePublic(X509EncodedKeySpec(pubBytes))
            val sig = Signature.getInstance("Ed25519")
            sig.initVerify(pub)
            sig.update(canonical.toByteArray(Charsets.UTF_8))
            sig.verify(Base64.decode(signatureB64, Base64.DEFAULT))
        }.getOrDefault(false)

        if (!verified) return false

        // Note: Only signed bloomBase64 + metadata are committed here; unsigned JSON "domains" arrays are never merged into blocked domains.
        cachedBloomKey = "$bitCount:$hashCount:$bloomB64"
        cachedBloomBytes = bloomBytes
        p.edit()
            .putString(KEY_BLOOM_B64, bloomB64)
            .putInt(KEY_BLOOM_BITS, bitCount)
            .putInt(KEY_BLOOM_HASHES, hashCount)
            .putString(KEY_FEED_GENERATED_AT, generatedAtUtc)
            .putInt(KEY_FEED_VERIFIED_COUNT, domainCount.coerceAtLeast(BASE_SEED_DOMAINS.size))
            .apply()
        return true
    }

    fun evaluateUrl(context: Context, rawUrl: String?): FastVerdict {
        val raw = rawUrl?.trim().orEmpty()
        if (raw.isEmpty()) return FastVerdict(false, "Empty URL", "")
        if (raw.length > 4096) return FastVerdict(true, "Oversized obfuscated URL", raw.take(256))

        val uri = runCatching { Uri.parse(raw) }.getOrNull() ?: return FastVerdict(true, "Malformed URL", raw)
        val scheme = uri.scheme?.lowercase(Locale.US).orEmpty()
        val host = uri.host?.lowercase(Locale.US).orEmpty()
        val path = uri.path?.lowercase(Locale.US).orEmpty()
        val cleanUrl = stripTrackers(raw, uri)

        if (scheme == "upi") return FastVerdict(true, "UPI payment / AutoPay link — inspect payee before confirming", cleanUrl)
        if (scheme == "intent") return FastVerdict(true, "Android intent:// deep link can launch hidden screens", cleanUrl)
        if (!uri.userInfo.isNullOrEmpty() || (uri.encodedAuthority?.contains("@") == true)) {
            return FastVerdict(true, "Credentials/authority '@' spoof in URL", cleanUrl, host)
        }
        if (host.isEmpty()) return FastVerdict(true, "Missing hostname", cleanUrl)
        if (isHostAllowed(context, host)) return FastVerdict(false, "Trusted by personal allowlist", cleanUrl, host)
        if (isHostBlocked(context, host)) return FastVerdict(true, "Blocked phishing domain ($host)", cleanUrl, host)
        if (path.endsWith(".apk")) return FastVerdict(true, "Direct Android .APK download link", cleanUrl, host)
        if ("xn--" in host || host.any { it.code < 0x20 || it.code > 0x7E }) {
            return FastVerdict(true, "IDN punycode / non-ASCII homograph host", cleanUrl, host)
        }
        if (Regex("""^\d{1,3}(?:\.\d{1,3}){3}$""").matches(host) || host.startsWith("[")) {
            return FastVerdict(true, "Raw numeric IP destination", cleanUrl, host)
        }
        val root = host.removePrefix("www.")
        val parent = root.split('.').takeLast(2).joinToString(".")
        if (root in SHORTENERS || parent in SHORTENERS) {
            return FastVerdict(true, "Shortened link masks final site ($parent)", cleanUrl, host)
        }
        for (entry in PROTECTED_BRANDS) {
            if (entry.keyword in root && !matchesDomainSet(root, entry.officialDomains)) {
                return FastVerdict(true, "Possible ${entry.keyword.uppercase(Locale.US)} brand impersonation ($root)", cleanUrl, host)
            }
            val sld = root.substringBefore('.')
            val norm = sld.replace("rn", "m").replace("vv", "w").replace("0", "o").replace("1", "l").replace("3", "e").replace("4", "a").replace("5", "s")
            if (sld.length >= 4 && !matchesDomainSet(root, entry.officialDomains) &&
                (norm == entry.canonical || damerauLevenshteinOne(norm, entry.canonical))
            ) {
                return FastVerdict(true, "Lookalike typosquat domain of ${entry.canonical}", cleanUrl, host)
            }
        }
        val tld = host.substringAfterLast('.', "")
        if (tld in RISKY_TLDS) return FastVerdict(true, "High-abuse .$tld domain", cleanUrl, host)
        if (scheme == "http") return FastVerdict(true, "Unencrypted HTTP connection", cleanUrl, host)

        return FastVerdict(false, "Clean HTTPS destination", cleanUrl, host)
    }

    private fun damerauLevenshteinOne(a: String, b: String): Boolean {
        if (a == b) return true
        if (abs(a.length - b.length) > 1) return false
        if (a.length == b.length) {
            val diffs = a.indices.filter { a[it] != b[it] }
            if (diffs.size == 1) return true
            return diffs.size == 2 && diffs[1] == diffs[0] + 1 && a[diffs[0]] == b[diffs[1]] && a[diffs[1]] == b[diffs[0]]
        }
        val s = if (a.length < b.length) a else b
        val l = if (a.length < b.length) b else a
        var i = 0; var j = 0; var skip = false
        while (i < s.length && j < l.length) {
            if (s[i] == l[j]) { i++; j++ }
            else if (skip) return false
            else { skip = true; j++ }
        }
        return true
    }

    private fun stripTrackers(raw: String, uri: Uri): String {
        val scheme = uri.scheme ?: return raw
        if (scheme != "http" && scheme != "https") return raw
        val names = runCatching { uri.queryParameterNames }.getOrNull() ?: return raw
        if (names.none { it.lowercase(Locale.US) in TRACKING_QUERY_KEYS }) return raw
        val builder = uri.buildUpon().clearQuery()
        for (name in names) {
            if (name.lowercase(Locale.US) !in TRACKING_QUERY_KEYS) {
                uri.getQueryParameters(name).forEach { v -> builder.appendQueryParameter(name, v) }
            }
        }
        return builder.build().toString()
    }

    fun evaluateNotificationText(context: Context, textRaw: String?): NotifVerdict {
        val text = textRaw?.trim().orEmpty()
        if (text.isEmpty()) return NotifVerdict(false, "")
        val lower = text.lowercase(Locale.US)
        if (".apk" in lower && listOf("kyc", "update", "invite", "bank", "install").any { it in lower }) {
            return NotifVerdict(true, "Mentions .apk file with urgent/bank prompt")
        }
        for (m in URL_IN_TEXT_PATTERN.findAll(text)) {
            val v = evaluateUrl(context, m.value)
            if (v.shouldInterrupt) return NotifVerdict(true, v.reason)
        }
        if (REMOTE_ACCESS_PATTERN.containsMatchIn(text)) {
            return NotifVerdict(true, "Screen-sharing / remote support scam indicator")
        }
        if (FAKE_HELPLINE_PATTERN.containsMatchIn(text)) {
            return NotifVerdict(true, "Fake helpline or authority arrest scam alert")
        }
        if (URGENCY_PATTERN.containsMatchIn(text) && ("http" in lower || ("otp" in lower && "share" in lower))) {
            return NotifVerdict(true, "Urgent OTP/KYC pressure trap")
        }
        return NotifVerdict(false, "")
    }

    fun openInExternalBrowser(context: Context, cleanUrl: String): Boolean {
        val uri = runCatching { Uri.parse(cleanUrl) }.getOrNull() ?: return false
        val scheme = uri.scheme?.lowercase(Locale.US)
        if ((scheme != "http" && scheme != "https") || !uri.userInfo.isNullOrEmpty()) return false
        val baseIntent = Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)
        val handlers = context.packageManager.queryIntentActivities(baseIntent, 0)
        val ext = handlers.firstOrNull { it.activityInfo.packageName != context.packageName } ?: return false
        val launch = Intent(baseIntent).apply {
            setPackage(ext.activityInfo.packageName)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching { context.startActivity(launch); true }.getOrDefault(false)
    }

    // Auto-capture queue TTL (audit P1-3): stale captures are pruned on
    // append/drain so queued OCR/notification text never lingers at rest.
    private const val AUTO_QUEUE_TTL_MS = 7L * 24L * 60L * 60L * 1000L
    private const val AUTO_QUEUE_KEY_PREFIX = "CF_KSTORE_v1:"
    private const val AUTO_QUEUE_ENC_PREFIX = AUTO_QUEUE_KEY_PREFIX

    /**
     * Decodes the stored auto-capture queue. New writes are Keystore-sealed
     * (audit P1-3). Legacy plaintext migrates one final time: it is returned
     * here and the immediate re-seal on append (or drain-clear) removes it.
     *
     * Corruption handling (residual F12): an undecryptable sealed payload is
     * NEVER silently overwritten — it is preserved untouched and a diagnostic
     * marker is recorded so Guard can surface "queued captures need review".
     * Callers treat [AutoQueueDecode.corrupt] as an empty queue for processing
     * but must not destroy the stored bytes.
     */
    private data class AutoQueueDecode(val json: String, val corrupt: Boolean = false)

    private fun decodeAutoQueue(context: Context, p: SharedPreferences, raw: String?): AutoQueueDecode {
        val stored = raw?.takeIf { it.isNotBlank() } ?: return AutoQueueDecode("[]")
        val plain = if (stored.startsWith(AUTO_QUEUE_ENC_PREFIX)) {
            runCatching { KeystoreEnvelope.unseal(stored) }.getOrNull() ?: run {
                p.edit().putBoolean(KEY_AUTO_QUEUE_CORRUPT, true).apply()
                return AutoQueueDecode("[]", corrupt = true)
            }
        } else {
            stored // legacy plaintext migration path (removed after first append/drain)
        }
        val looksJson = plain.trimStart().startsWith("[")
        if (!looksJson) {
            p.edit().putBoolean(KEY_AUTO_QUEUE_CORRUPT, true).apply()
            app.checkfirst.shield.core.utils.DiagnosticLog.record(
                app.checkfirst.shield.core.utils.DiagnosticCategory.QUEUE_CORRUPT,
                "invalid_json",
            )
            return AutoQueueDecode("[]", corrupt = true)
        }
        p.edit().putBoolean(KEY_AUTO_QUEUE_CORRUPT, false).apply()
        return AutoQueueDecode(plain)
    }

    private fun pruneStaleQueue(arr: JSONArray, nowMs: Long): JSONArray {
        val kept = JSONArray()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            // Residual F12: items WITHOUT createdAtMs are expired (see policy fn).
            if (queueItemKept(o.has("createdAtMs"), o.optLong("createdAtMs", 0L), nowMs, AUTO_QUEUE_TTL_MS)) {
                kept.put(o)
            }
        }
        return kept
    }

    fun appendAutoCaptureItem(
        context: Context,
        kind: String,
        title: String,
        text: String,
        sourceTag: String,
        imageUri: String?,
    ) {
        synchronized(QUEUE_LOCK) {
            val p = prefs(context)
            val nowMs = System.currentTimeMillis()
            val decode = decodeAutoQueue(context, p, p.getString(KEY_AUTO_QUEUE, null))
            // Corrupt preserved payload (F12): never overwrite/destroy it by
            // appending; surface via the diagnostic marker instead.
            if (decode.corrupt) return
            val existing = pruneStaleQueue(
                runCatching { JSONArray(decode.json) }.getOrNull() ?: JSONArray(),
                nowMs,
            )
            for (i in 0 until existing.length()) {
                if (existing.optJSONObject(i)?.optString("sourceTag") == sourceTag) return
            }
            val item = JSONObject().apply {
                put("kind", kind)
                put("title", title.take(120))
                put("text", text.take(4000))
                put("sourceTag", sourceTag)
                put("createdAtMs", nowMs)
                if (!imageUri.isNullOrEmpty()) put("imageUri", imageUri)
            }
            existing.put(item)
            val trimmed = if (existing.length() > 30) {
                JSONArray().apply { for (i in (existing.length() - 30) until existing.length()) put(existing.get(i)) }
            } else {
                existing
            }
            // Fail closed (audit P1-3): if Keystore sealing fails, drop the
            // capture entirely — never fall back to plaintext at rest.
            val sealed = runCatching { KeystoreEnvelope.seal(trimmed.toString()) }.getOrNull() ?: return
            p.edit().putString(KEY_AUTO_QUEUE, sealed).apply()
        }
    }

    fun clearAutoCaptureQueue(context: Context) {
        synchronized(QUEUE_LOCK) {
            prefs(context).edit()
                .remove(KEY_AUTO_QUEUE)
                .remove(KEY_AUTO_QUEUE_CORRUPT)
                .apply()
        }
    }

    /** Non-destructive peek (audit follow-up #3); call [popFirstAutoCaptureItem] after handling. */
    fun peekAutoCaptureItems(context: Context): List<AutoCapturedItem> {
        val decode = synchronized(QUEUE_LOCK) {
            val p = prefs(context)
            decodeAutoQueue(context, p, p.getString(KEY_AUTO_QUEUE, null))
        }
        if (decode.corrupt) return emptyList()
        val nowMs = System.currentTimeMillis()
        val arr = pruneStaleQueue(
            runCatching { JSONArray(decode.json) }.getOrNull() ?: return emptyList(),
            nowMs,
        )
        return parseQueueItems(arr)
    }

    fun popFirstAutoCaptureItem(context: Context) {
        synchronized(QUEUE_LOCK) {
            val p = prefs(context)
            val decode = decodeAutoQueue(context, p, p.getString(KEY_AUTO_QUEUE, null))
            if (decode.corrupt) return
            val arr = pruneStaleQueue(
                runCatching { JSONArray(decode.json) }.getOrNull() ?: return,
                System.currentTimeMillis(),
            )
            val rest = JSONArray()
            for (i in 1 until arr.length()) rest.put(arr.get(i))
            if (rest.length() == 0) {
                p.edit().putString(KEY_AUTO_QUEUE, "[]").apply()
            } else {
                val sealed = runCatching { KeystoreEnvelope.seal(rest.toString()) }.getOrNull() ?: return
                p.edit().putString(KEY_AUTO_QUEUE, sealed).apply()
            }
        }
    }

    /**
     * Atomic match-and-pop (Audit #5 B3): pops index 0 ONLY if its identity matches
     * [expected], preventing a concurrent append from shifting/losing the wrong item.
     */
    fun popFirstIfMatches(context: Context, expected: AutoCapturedItem): Boolean {
        synchronized(QUEUE_LOCK) {
            val p = prefs(context)
            val decode = decodeAutoQueue(context, p, p.getString(KEY_AUTO_QUEUE, null))
            if (decode.corrupt) return false
            val arr = pruneStaleQueue(
                runCatching { JSONArray(decode.json) }.getOrNull() ?: return false,
                System.currentTimeMillis(),
            )
            if (arr.length() == 0) return false
            val head = arr.optJSONObject(0) ?: return false
            val matches = head.optLong("createdAtMs", -1L) == expected.createdAtMs &&
                head.optString("kind") == expected.kind &&
                head.optString("title") == expected.title
            if (!matches) return false
            val rest = JSONArray()
            for (i in 1 until arr.length()) rest.put(arr.get(i))
            if (rest.length() == 0) {
                p.edit().putString(KEY_AUTO_QUEUE, "[]").apply()
            } else {
                val sealed = runCatching { KeystoreEnvelope.seal(rest.toString()) }.getOrNull() ?: return false
                p.edit().putString(KEY_AUTO_QUEUE, sealed).apply()
            }
            return true
        }
    }

    fun drainAutoCaptureItems(context: Context): List<AutoCapturedItem> {
        val decode = synchronized(QUEUE_LOCK) {
            val p = prefs(context)
            val current = decodeAutoQueue(context, p, p.getString(KEY_AUTO_QUEUE, null))
            if (!current.corrupt) {
                p.edit().putString(KEY_AUTO_QUEUE, "[]").apply()
            }
            current
        }
        if (decode.corrupt) return emptyList()
        val nowMs = System.currentTimeMillis()
        val arr = pruneStaleQueue(
            runCatching { JSONArray(decode.json) }.getOrNull() ?: return emptyList(),
            nowMs,
        )
        return parseQueueItems(arr)
    }

    private fun parseQueueItems(arr: JSONArray): List<AutoCapturedItem> {
        val out = mutableListOf<AutoCapturedItem>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val t = o.optString("text").trim()
            if (t.isNotEmpty()) {
                out.add(
                    AutoCapturedItem(
                        kind = o.optString("kind", "screenshot_ocr"),
                        title = o.optString("title", "Captured item"),
                        text = t,
                        sourceTag = o.optString("sourceTag", ""),
                        createdAtMs = o.optLong("createdAtMs", System.currentTimeMillis()),
                        imageUri = o.optString("imageUri").takeIf { it.isNotEmpty() },
                    )
                )
            }
        }
        return out
    }
}
