package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.RiskLevel
import app.checkfirst.shield.core.domain.UpiPayDetails
import app.checkfirst.shield.core.domain.UrlXRayReport
import app.checkfirst.shield.core.domain.UserTrustLists
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.Locale
import kotlin.math.abs
import kotlin.math.min

object UrlForensics {
    val SHORTENERS: Set<String> = setOf(
        "bit.ly", "tinyurl.com", "t.co", "rb.gy", "cutt.ly", "is.gd", "ow.ly", "shorturl.at", "tiny.cc"
    )

    val RISKY_TLDS: Set<String> = setOf(
        "xyz", "top", "click", "loan", "buzz", "support", "tk", "ml", "ga", "cf", "gq", "vip"
    )

    val TRACKING_PARAMS: Set<String> = setOf(
        "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
        "fbclid", "gclid", "mc_cid", "mc_eid", "igshid"
    )

    data class BrandEntry(val brand: String, val domains: List<String>)

    val OFFICIAL_BRAND_DOMAINS: List<BrandEntry> = listOf(
        BrandEntry("HDFC Bank", listOf("hdfcbank.com", "hdfc.com")),
        BrandEntry("SBI", listOf("sbi.co.in", "onlinesbi.sbi", "onlinesbi.com")),
        BrandEntry("ICICI Bank", listOf("icicibank.com")),
        BrandEntry("Axis Bank", listOf("axisbank.com")),
        BrandEntry("Kotak Bank", listOf("kotak.com")),
        BrandEntry("Paytm", listOf("paytm.com")),
        BrandEntry("PhonePe", listOf("phonepe.com")),
        BrandEntry("PayPal", listOf("paypal.com")),
        BrandEntry("Amazon", listOf("amazon.in", "amazon.com")),
        BrandEntry("Flipkart", listOf("flipkart.com")),
        BrandEntry("Netflix", listOf("netflix.com")),
        BrandEntry("Apple", listOf("apple.com", "icloud.com")),
        BrandEntry("UIDAI", listOf("uidai.gov.in")),
        BrandEntry("Income Tax", listOf("incometax.gov.in")),
        BrandEntry("India Post", listOf("indiapost.gov.in")),
    )

    private val PERSONAL_UPI_REGEX = Regex(
        """^(?:\d{10}|[a-z0-9._-]+@(?:okicici|okaxis|oksbi|okhdfcbank|ybl|ibl|axl|paytm|apl))$""",
        RegexOption.IGNORE_CASE
    )
    private val URL_EXTRACT_REGEX = Regex(
        """(?:https?|upi|intent)://[^\s<>"')]+|(?:www\.)[^\s<>"')]+""",
        RegexOption.IGNORE_CASE
    )

    fun extractUrls(text: String): List<String> {
        return URL_EXTRACT_REGEX.findAll(text)
            .map { it.value.trimEnd('.', ',', ';', ')', ']') }
            .distinct()
            .take(10)
            .toList()
    }

    fun normalizeHomoglyphs(label: String): String {
        return label.lowercase(Locale.ENGLISH)
            .replace("rn", "m")
            .replace("vv", "w")
            .replace("0", "o")
            .replace("1", "l")
            .replace("3", "e")
            .replace("5", "s")
    }

    fun editDistanceAtMostOne(a: String, b: String): Boolean {
        if (a == b) return true
        val la = a.length
        val lb = b.length
        if (abs(la - lb) > 1) return false

        if (la == lb) {
            var diffs = 0
            var firstIdx = -1
            var secondIdx = -1
            for (i in a.indices) {
                if (a[i] != b[i]) {
                    diffs++
                    if (diffs == 1) firstIdx = i
                    else if (diffs == 2) secondIdx = i
                    else return false
                }
            }
            if (diffs == 1) return true
            return diffs == 2 && secondIdx == firstIdx + 1 &&
                a[firstIdx] == b[secondIdx] && a[secondIdx] == b[firstIdx]
        }

        val shorter = if (la < lb) a else b
        val longer = if (la < lb) b else a
        var i = 0
        var j = 0
        var skipped = false
        while (i < shorter.length && j < longer.length) {
            if (shorter[i] == longer[j]) {
                i++
                j++
            } else {
                if (skipped) return false
                skipped = true
                j++
            }
        }
        return true
    }

    fun rootDomain(host: String): String {
        val parts = host.lowercase(Locale.ENGLISH).removePrefix("www.").split('.').filter { it.isNotEmpty() }
        if (parts.size <= 2) return parts.joinToString(".")
        val lastTwo = "${parts[parts.size - 2]}.${parts.last()}"
        val multiPartSuffix = lastTwo in setOf("co.in", "gov.in", "co.uk", "ac.in", "org.in", "com.au")
        return if (multiPartSuffix && parts.size >= 3) {
            parts.takeLast(3).joinToString(".")
        } else {
            lastTwo
        }
    }

    fun detectTyposquatBrand(rootDom: String): String? {
        val cleanRoot = rootDom.lowercase(Locale.ENGLISH).removePrefix("www.")
        val sld = cleanRoot.substringBefore('.')
        if (sld.length < 4) return null

        val normSld = normalizeHomoglyphs(sld)
        for (entry in OFFICIAL_BRAND_DOMAINS) {
            if (cleanRoot in entry.domains) return null
            for (official in entry.domains) {
                val targetSld = official.substringBefore('.')
                if (targetSld.length < 4) continue
                if (normSld == targetSld || editDistanceAtMostOne(sld, targetSld) || editDistanceAtMostOne(normSld, targetSld)) {
                    return entry.brand
                }
            }
        }
        return null
    }

    fun parseQueryParams(rawUri: String): Map<String, String> {
        val qIdx = rawUri.indexOf('?')
        if (qIdx < 0) return emptyMap()
        val query = rawUri.substring(qIdx + 1).substringBefore('#')
        val out = LinkedHashMap<String, String>()
        for (pair in query.split('&')) {
            if (pair.isEmpty()) continue
            val eqIdx = pair.indexOf('=')
            val k = if (eqIdx >= 0) pair.substring(0, eqIdx) else pair
            val v = if (eqIdx >= 0) pair.substring(eqIdx + 1) else ""
            val decodedK = runCatching { URLDecoder.decode(k, StandardCharsets.UTF_8.name()) }.getOrDefault(k)
            val decodedV = runCatching { URLDecoder.decode(v, StandardCharsets.UTF_8.name()) }.getOrDefault(v)
            if (decodedK.isNotEmpty()) out[decodedK.lowercase(Locale.ENGLISH)] = decodedV
        }
        return out
    }

    fun parseUpiDetails(rawUri: String): UpiPayDetails {
        val lower = rawUri.lowercase(Locale.ENGLISH)
        val params = parseQueryParams(rawUri)
        val pa = params["pa"]?.trim()?.takeIf { it.isNotEmpty() } ?: run {
            Regex("""[?&]pa=([^&]+)""", RegexOption.IGNORE_CASE).find(rawUri)?.groupValues?.getOrNull(1)?.trim()
                ?: "unknown payee"
        }
        val mode = params["mode"]?.trim()
        val mc = params["mc"]?.trim()
        val am = params["am"]?.trim()?.takeIf { it.isNotEmpty() }
        val mam = params["mam"]?.trim()?.takeIf { it.isNotEmpty() }
        val pn = params["pn"]?.trim()?.takeIf { it.isNotEmpty() }
        val tn = params["tn"]?.trim()?.takeIf { it.isNotEmpty() }
        val isCollect = lower.startsWith("upi://collect") ||
            lower.startsWith("upi://mandate") ||
            "orgid=" in lower ||
            mode == "02"
        val isPersonal = PERSONAL_UPI_REGEX.matches(pa) && mc.isNullOrEmpty()
        return UpiPayDetails(
            payeeVpa = pa,
            payeeName = pn,
            amount = am,
            minimumAmount = mam,
            mode = mode,
            note = tn,
            isCollectOrMandate = isCollect,
            isPersonalHandle = isPersonal,
            amountEditable = am.isNullOrEmpty(),
        )
    }

    fun inspectUrl(
        rawUrl: String,
        isKnownThreatDomain: (String) -> Boolean,
        trustLists: UserTrustLists,
    ): UrlXRayReport {
        val trimmed = rawUrl.trim()
        val lower = trimmed.lowercase(Locale.ENGLISH)

        if (lower.startsWith("upi://")) {
            val upi = parseUpiDetails(trimmed)
            val userTrusted = UserTrustList.matchesRuleSet(upi.payeeVpa, trustLists.allowlist)
            val userBlocked = UserTrustList.matchesRuleSet(upi.payeeVpa, trustLists.blocklist)
            val reasons = mutableListOf<String>()
            if (userBlocked) reasons.add("Blocked in your Personal Rules")
            if (upi.isCollectOrMandate) reasons.add("UPI collect / AutoPay mandate debits money once PIN is entered")
            else if (upi.isPersonalHandle) reasons.add("Payee \"${upi.payeeVpa}\" is a personal UPI handle without merchant verification")
            if (upi.amountEditable) reasons.add("Editable payment amount — verify total before entering UPI PIN")

            val risk = when {
                userBlocked || upi.isCollectOrMandate || !userTrusted -> RiskLevel.HIGH
                else -> RiskLevel.LOW
            }
            if (userTrusted && !upi.isCollectOrMandate) {
                reasons.clear()
                reasons.add("Trusted by your personal allowlist")
            }
            return UrlXRayReport(
                rawUrl = trimmed,
                cleanUrl = trimmed,
                strippedTrackers = emptyList(),
                scheme = "upi",
                subdomain = "",
                rootDomain = upi.payeeVpa,
                publicSuffix = "upi",
                isPunycode = false,
                isRawIp = false,
                isShortener = false,
                isUpiCollect = true,
                upiDetails = upi,
                risk = risk,
                reasons = reasons,
            )
        }

        if (lower.startsWith("intent://")) {
            return UrlXRayReport(
                rawUrl = trimmed,
                cleanUrl = trimmed,
                strippedTrackers = emptyList(),
                scheme = "intent",
                subdomain = "",
                rootDomain = "android-intent",
                publicSuffix = "intent",
                isPunycode = false,
                isRawIp = false,
                isShortener = false,
                risk = RiskLevel.HIGH,
                reasons = listOf("Android intent URI can launch hidden app screens or external installers"),
            )
        }

        val normalized = if (lower.startsWith("www.")) "https://$trimmed" else trimmed
        val uri = runCatching { URI(normalized) }.getOrNull()
        val rawAuthority = normalized.substringAfter("://").substringBefore("/").substringBefore("?").substringBefore("#")
        val rawHostPart = rawAuthority.substringAfterLast('@').substringBefore(':').lowercase(Locale.ENGLISH)
        val hasNonAsciiHost = rawHostPart.any { it.code < 0x20 || it.code > 0x7E }
        val asciiHost = runCatching {
            if (hasNonAsciiHost) java.net.IDN.toASCII(rawHostPart).lowercase(Locale.ENGLISH) else rawHostPart
        }.getOrDefault(rawHostPart)
        val host = (uri?.host?.lowercase(Locale.ENGLISH)?.takeIf { it.isNotEmpty() } ?: asciiHost)
        val scheme = uri?.scheme?.lowercase(Locale.ENGLISH).orEmpty().ifEmpty { "https" }
        val userInfo = uri?.userInfo
        val hasAuthoritySpoof = !userInfo.isNullOrEmpty() || rawAuthority.contains("@")
        val isPunycode = host.contains("xn--") || hasNonAsciiHost
        val isRawIp = Regex("""^\d{1,3}(?:\.\d{1,3}){3}$""").matches(host)
        val root = if (isRawIp || host.isEmpty()) host else rootDomain(host)
        val suffix = host.substringAfterLast('.', "")
        val subdomain = if (root.isNotEmpty() && host.length > root.length && host.endsWith(".$root")) {
            host.removeSuffix(".$root")
        } else {
            ""
        }

        val strippedTrackers = mutableListOf<String>()
        val cleanUrl = buildString {
            append(scheme).append("://").append(host)
            if (uri != null && uri.port != -1) append(":").append(uri.port)
            append(uri?.rawPath ?: "")
            val rawQuery = uri?.rawQuery
            if (!rawQuery.isNullOrEmpty()) {
                val kept = rawQuery.split('&').filter { kv ->
                    val k = kv.substringBefore('=').lowercase(Locale.ENGLISH)
                    if (k in TRACKING_PARAMS) {
                        strippedTrackers.add(k)
                        false
                    } else {
                        true
                    }
                }
                if (kept.isNotEmpty()) append('?').append(kept.joinToString("&"))
            }
        }

        val inBloom = isKnownThreatDomain(host) || (root.isNotEmpty() && isKnownThreatDomain(root))
        val isShortener = root in SHORTENERS || host in SHORTENERS
        val spoofedBrand = if (root.isNotEmpty()) detectTyposquatBrand(root) else null
        val userTrusted = UserTrustList.matchesRuleSet(host, trustLists.allowlist) ||
            (root.isNotEmpty() && UserTrustList.matchesRuleSet(root, trustLists.allowlist))
        val userBlocked = UserTrustList.matchesRuleSet(host, trustLists.blocklist) ||
            (root.isNotEmpty() && UserTrustList.matchesRuleSet(root, trustLists.blocklist))

        val reasons = mutableListOf<String>()
        var risk = RiskLevel.LOW

        if (userBlocked) {
            risk = RiskLevel.HIGH
            reasons.add("Blocked in your Personal blocklist")
        }
        if (hasAuthoritySpoof) {
            risk = RiskLevel.HIGH
            reasons.add("Contains '@' credentials-spoof authority in URL")
        }
        if (isPunycode) {
            risk = RiskLevel.HIGH
            reasons.add("Contains IDN punycode or non-ASCII homograph characters")
        }
        if (isRawIp) {
            risk = RiskLevel.HIGH
            reasons.add("Links directly to raw IP address instead of verified domain")
        }
        if (inBloom) {
            risk = RiskLevel.HIGH
            reasons.add("Matches verified phishing/scam threat feed (Bloom feed)")
        }
        if (spoofedBrand != null) {
            risk = RiskLevel.HIGH
            reasons.add("Lookalike domain impersonating $spoofedBrand")
        }
        val subLabels = subdomain.split('.').filter { it.isNotEmpty() }
        val hasCredBaitSub = Regex("""login|verify|kyc|secure|update""", RegexOption.IGNORE_CASE).containsMatchIn(subdomain)
        if (hasCredBaitSub || subLabels.size >= 3) {
            risk = RiskLevel.HIGH
            reasons.add("Suspicious multi-level or credential-trap subdomain ($subdomain)")
        }
        if (scheme == "http") {
            if (risk == RiskLevel.LOW) risk = RiskLevel.WARN
            reasons.add("Unencrypted HTTP link (not HTTPS)")
        }
        if (isShortener) {
            if (risk == RiskLevel.LOW) risk = RiskLevel.WARN
            reasons.add("Shortened redirect URL hides actual destination")
        }
        if (suffix in RISKY_TLDS) {
            if (risk == RiskLevel.LOW) risk = RiskLevel.WARN
            reasons.add("High-abuse top-level domain (.$suffix)")
        }

        if (userTrusted && !hasAuthoritySpoof && !isRawIp && !isPunycode) {
            reasons.clear()
            reasons.add("Trusted by your personal allowlist")
            risk = RiskLevel.LOW
        }

        if (reasons.isEmpty()) {
            reasons.add("Clean HTTPS destination")
        }

        return UrlXRayReport(
            rawUrl = trimmed,
            cleanUrl = cleanUrl,
            strippedTrackers = strippedTrackers,
            scheme = scheme,
            subdomain = subdomain,
            rootDomain = root,
            publicSuffix = suffix,
            isPunycode = isPunycode,
            isRawIp = isRawIp,
            isShortener = isShortener,
            hasAuthoritySpoof = hasAuthoritySpoof,
            spoofedBrand = spoofedBrand,
            risk = risk,
            reasons = reasons,
        )
    }

    fun inspectUrlsXRay(
        text: String,
        isKnownThreatDomain: (String) -> Boolean = { it.lowercase(Locale.ENGLISH) in ThreatSeedList.SEED_THREAT_DOMAINS },
        trustLists: UserTrustLists = UserTrustLists(),
    ): List<UrlXRayReport> {
        return extractUrls(text).map { inspectUrl(it, isKnownThreatDomain, trustLists) }
    }
}
