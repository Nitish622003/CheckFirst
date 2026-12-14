package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.AnalysisReport
import app.checkfirst.shield.core.domain.CheckKind
import app.checkfirst.shield.core.domain.EnsembleBreakdown
import app.checkfirst.shield.core.domain.FindingItem
import app.checkfirst.shield.core.domain.QrInspectionResult
import app.checkfirst.shield.core.domain.QrPayloadKind
import app.checkfirst.shield.core.domain.RiskLevel
import app.checkfirst.shield.core.domain.UserTrustLists
import app.checkfirst.shield.core.utils.Formatters
import java.io.InputStream
import java.net.URI
import java.nio.charset.StandardCharsets
import java.util.Locale
import java.util.zip.ZipInputStream
import kotlin.math.min
import kotlin.math.roundToInt

object ScamEngine {
    private const val MAX_INPUT_LEN = 25_000

    private val OFFICIAL_BRANDS: Map<String, List<String>> = mapOf(
        "hdfc" to listOf("hdfcbank.com", "hdfc.com"),
        "sbi" to listOf("sbi.co.in", "onlinesbi.sbi", "onlinesbi.com"),
        "icici" to listOf("icicibank.com"),
        "axis" to listOf("axisbank.com"),
        "kotak" to listOf("kotak.com"),
        "paytm" to listOf("paytm.com"),
        "phonepe" to listOf("phonepe.com"),
        "gpay" to listOf("pay.google.com", "google.com"),
        "amazon" to listOf("amazon.in", "amazon.com"),
        "flipkart" to listOf("flipkart.com"),
        "paypal" to listOf("paypal.com"),
        "netflix" to listOf("netflix.com"),
        "apple" to listOf("apple.com", "icloud.com"),
        "dhl" to listOf("dhl.com"),
        "fedex" to listOf("fedex.com"),
        "indiapost" to listOf("indiapost.gov.in"),
        "uidai" to listOf("uidai.gov.in"),
        "incometax" to listOf("incometax.gov.in"),
    )

    private val TYPO_BRAND_PATTERNS: List<Pair<String, Regex>> = listOf(
        "PayPal" to Regex("""\bpaypa[1l]\b""", RegexOption.IGNORE_CASE),
        "Amazon" to Regex("""\barnazon\b|\bamaz0n\b""", RegexOption.IGNORE_CASE),
        "HDFC" to Regex("""\bhdfc[-_a-z0-9]*(kyc|verify|update|pan|login)\b""", RegexOption.IGNORE_CASE),
        "SBI" to Regex("""\bsbi[-_a-z0-9]*(kyc|yono|verify|update|login)\b""", RegexOption.IGNORE_CASE),
        "Netflix" to Regex("""\bnetf[1l]ix\b""", RegexOption.IGNORE_CASE),
        "Apple" to Regex("""\bapp[1l]e[-_a-z0-9]*(id|verify|support)\b""", RegexOption.IGNORE_CASE),
    )

    private val URGENCY_PATTERNS = listOf(
        Regex("""\b(?:blocked|suspended|deactivated|frozen|terminated)\b.{0,35}\b(?:\d+\s*(?:hrs?|hours?|mins?|minutes?|days?)|today|immediately|urgently)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:within|in)\s+\d+\s*(?:hrs?|hours?|minutes?)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:final\s+warning|legal\s+action|arrest\s+warrant|last\s+chance|urgent\s+action)\b""", RegexOption.IGNORE_CASE),
    )

    private val CREDENTIAL_BAIT_PATTERNS = listOf(
        Regex("""\b(?:share|send|verify|enter|update)\b.{0,30}\b(?:otp|pin|cvv|kyc|pan|aadhaar|password|card\s*details)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:won|winner|claim\s+(?:your\s+)?(?:prize|lottery|reward|refund|cashback)|unclaimed\s+package|customs\s+fee)\b""", RegexOption.IGNORE_CASE),
        Regex("""\bpay\s+(?:a\s+)?(?:small|nominal|verification)\s+fee\b""", RegexOption.IGNORE_CASE),
    )

    private val REMOTE_ACCESS_PATTERNS = listOf(
        Regex("""\b(?:anydesk|teamviewer|quicksupport|quick\s*support|rustdesk|hoptodesk|awesun|ultraviewer|alpemix|zoho\s*assist)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:install|download|open)\b.{0,40}\b(?:screen\s*shar(?:e|ing)|remote\s*(?:access|control|desktop)|support\s*app)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b9[-\s]?digit\s*(?:code|id|number|address)\b""", RegexOption.IGNORE_CASE),
    )

    private val FAKE_HELPLINE_PATTERNS = listOf(
        Regex("""\b(?:digital\s+arrest|trai|telecom\s+department|department\s+of\s+telecommunications|cbi|ncb|enforcement\s+directorate|cyber\s+crime\s+cell)\b.{0,80}\b(?:disconnect|blocked|suspend(?:ed)?|warrant|illegal\s+parcel|drugs|money\s+laundering|aadhaar|police|video\s+call|skype)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:call|dial|contact|reach|whatsapp)\b.{0,35}\b(?:helpline|customer\s*(?:care|support)|support\s*desk|refund\s*desk)\b.{0,35}(?:\+?91[-\s]?[6-9]\d{9}|1800[-\s]?\d{3}[-\s]?\d{3,4}|wa\.me/\d+)""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:call|contact|dial)\s+(?:immediately|urgently|now)\s*(?:on|at|:)?\s*(?:\+?91[-\s]?)?[6-9]\d{9}\b""", RegexOption.IGNORE_CASE),
    )

    private val PROTECTED_BANK_OR_APP = Regex(
        """\b(?:hdfc|sbi|icici|axis|kotak|paytm|phonepe|gpay|google\s*pay|amazon|flipkart|uidai|incometax|epfo)\b""",
        RegexOption.IGNORE_CASE
    )
    private val MOBILE_CALLBACK_PATTERN = Regex("""(?:\+?91[-\s]?)?[6-9]\d{9}(?!\d)|wa\.me/\d+""", RegexOption.IGNORE_CASE)

    // Prebuilt brand-mention patterns (were Regex("\b$brandKey\b") compiled
    // per URL × per brand inside the analysis loop — 18 brands × N URLs).
    private val OFFICIAL_BRAND_PATTERNS: List<Triple<String, List<String>, Regex>> =
        OFFICIAL_BRANDS.map { (key, domains) ->
            Triple(key, domains, Regex("""\b$key\b""", RegexOption.IGNORE_CASE))
        }

    fun analyzeScamMessage(
        rawText: String,
        rulepackVersion: String = ThreatSeedList.DEFAULT_RULEPACK_VERSION,
        isKnownThreatDomain: (String) -> Boolean = { it.lowercase(Locale.ENGLISH) in ThreatSeedList.SEED_THREAT_DOMAINS },
        trustLists: UserTrustLists = UserTrustLists(),
    ): AnalysisReport {
        val text = rawText.trim().take(MAX_INPUT_LEN)
        val findings = mutableListOf<FindingItem>()
        var ruleScore = 0

        val urlXRay = UrlForensics.inspectUrlsXRay(text, isKnownThreatDomain, trustLists)
        val primaryUpi = urlXRay.firstOrNull { it.upiDetails != null }?.upiDetails

        for (u in urlXRay) {
            val userTrusted = u.reasons.any { "Personal allowlist" in it || "personal allowlist" in it }
            val userBlocked = u.reasons.any { "Personal blocklist" in it || "Personal Rules" in it }
            val host = runCatching {
                val n = if (u.rawUrl.lowercase(Locale.ENGLISH).startsWith("www.")) "https://${u.rawUrl}" else u.rawUrl
                URI(n).host?.lowercase(Locale.ENGLISH) ?: u.rootDomain
            }.getOrDefault(u.rootDomain)

            if (userBlocked) {
                ruleScore += 65
                findings.add(FindingItem("PERSONAL BLOCKLIST", "rule", RiskLevel.HIGH, "Blocked in your personal guard list", u.rawUrl, u.rawUrl))
            }
            if (u.hasAuthoritySpoof) {
                ruleScore += 55
                findings.add(FindingItem("AUTHORITY SPOOF", "rule", RiskLevel.HIGH, "Embedded '@' credential/host spoof in link", u.reasons.firstOrNull().orEmpty(), u.rawUrl))
            }
            if (u.isUpiCollect && (!userTrusted || (u.upiDetails?.isCollectOrMandate == true))) {
                ruleScore += 50
                val upiTitle = if (u.upiDetails?.isCollectOrMandate == true) {
                    "UPI Collect / AutoPay mandate trap"
                } else {
                    "UPI payment request to personal handle"
                }
                findings.add(FindingItem("UPI TRAP", "rule", RiskLevel.HIGH, upiTitle, u.reasons.joinToString("; "), u.rawUrl))
            }
            if (u.scheme == "intent") {
                ruleScore += 45
                findings.add(FindingItem("INTENT URI", "rule", RiskLevel.HIGH, "Suspicious Android intent:// deep link", u.reasons.firstOrNull().orEmpty(), u.rawUrl))
            }
            if (u.spoofedBrand != null && !userTrusted) {
                ruleScore += 50
                findings.add(FindingItem("TYPOSQUAT DOMAIN", "rule", RiskLevel.HIGH, "Impersonates ${u.spoofedBrand} (${u.rootDomain})", u.reasons.joinToString("; "), u.rawUrl))
            }
            if (u.reasons.any { "Bloom feed" in it } && !userTrusted) {
                ruleScore += 55
                findings.add(FindingItem("THREAT FEED HIT", "rule", RiskLevel.HIGH, "Domain flagged by verified scam feed", u.rootDomain, u.rawUrl))
            }
            if (u.isRawIp) {
                ruleScore += 45
                findings.add(FindingItem("RAW IP LINK", "rule", RiskLevel.HIGH, "Uses numeric IP address instead of domain", u.rawUrl, u.rawUrl))
            }
            if (u.isPunycode) {
                ruleScore += 50
                findings.add(FindingItem("HOMOGRAPH / PUNYCODE", "rule", RiskLevel.HIGH, "Disguised internationalized characters in host", u.rawUrl, u.rawUrl))
            }
            if (u.isShortener) {
                ruleScore += 22
                findings.add(FindingItem("HIDDEN REDIRECT", "rule", RiskLevel.WARN, "URL shortener masks true destination (${u.rootDomain})", "Expand before opening.", u.rawUrl))
            }

            if (!userTrusted) {
                for ((brandName, pat) in TYPO_BRAND_PATTERNS) {
                    if (pat.containsMatchIn(host) || pat.containsMatchIn(u.rawUrl)) {
                        ruleScore += 50
                        findings.add(FindingItem("IMPERSONATION", "rule", RiskLevel.HIGH, "$brandName lookalike domain detected", "Suspicious domain \"$host\" imitates $brandName.", u.rawUrl))
                        break
                    }
                }
                val hostLabels = host.split('.')
                for ((brandKey, officialDomains, brandRegex) in OFFICIAL_BRAND_PATTERNS) {
                    val textMention = brandRegex.containsMatchIn(text) || hostLabels.any { it == brandKey || brandKey in it && it != "taxi" }
                    if (textMention && u.rootDomain.isNotEmpty() && u.rootDomain !in officialDomains && !u.isShortener && !u.isUpiCollect && u.scheme != "intent") {
                        ruleScore += 45
                        findings.add(FindingItem("BRAND DOMAIN MISMATCH", "rule", RiskLevel.HIGH, "Mentions ${brandKey.uppercase(Locale.ENGLISH)} but links to ${u.rootDomain}", "Official sites: ${officialDomains.joinToString(", ")}", u.rawUrl))
                        break
                    }
                }
            }
        }

        URGENCY_PATTERNS.firstOrNull { it.containsMatchIn(text) }?.let { pat ->
            ruleScore += 28
            val m = pat.find(text)?.value
            findings.add(FindingItem("PANIC TRAP", "rule", RiskLevel.HIGH, "Artificial deadline / account-block threat", "Urgency phrases push victims to act before verifying.", m))
        }
        CREDENTIAL_BAIT_PATTERNS.firstOrNull { it.containsMatchIn(text) }?.let { pat ->
            ruleScore += 32
            val m = pat.find(text)?.value
            findings.add(FindingItem("SENSITIVE REQUEST", "rule", RiskLevel.HIGH, "Requests OTP, KYC, PIN, or verification fee", "Genuine banks never ask for OTP/PIN or fees via SMS/chat.", m))
        }
        REMOTE_ACCESS_PATTERNS.firstOrNull { it.containsMatchIn(text) }?.let { pat ->
            ruleScore += 55
            val m = pat.find(text)?.value
            findings.add(FindingItem("REMOTE ACCESS TRAP", "rule", RiskLevel.HIGH, "Asks to install screen-sharing / remote app", "Fraudsters use AnyDesk/TeamViewer to steal OTPs and banking PINs.", m))
        }
        var matchedFakeHelpline = false
        FAKE_HELPLINE_PATTERNS.firstOrNull { it.containsMatchIn(text) }?.let { pat ->
            matchedFakeHelpline = true
            ruleScore += 48
            val m = pat.find(text)?.value
            findings.add(FindingItem("FAKE HELPLINE / SCAM CALL", "rule", RiskLevel.HIGH, "Fake government authority / customer-care trap", "Do not call unverified numbers or join video calls claiming arrest/KYC block.", m))
        }
        if (!matchedFakeHelpline && PROTECTED_BANK_OR_APP.containsMatchIn(text) && MOBILE_CALLBACK_PATTERN.containsMatchIn(text)) {
            ruleScore += 48
            val m = MOBILE_CALLBACK_PATTERN.find(text)?.value
            findings.add(FindingItem("FAKE SUPPORT NUMBER", "rule", RiskLevel.HIGH, "Bank/app message asks to call a private 10-digit mobile", "Official banks only use verified 1800/toll-free numbers inside their official app.", m))
        }

        val ml = MlClassifier.classify(text)
        val mlScore = ml.scamRiskScore
        if (mlScore >= 55 && ml.topFeatures.isNotEmpty()) {
            findings.add(
                FindingItem(
                    tag = "ML PHISHING PATTERN",
                    source = "ml",
                    severity = if (mlScore >= 75) RiskLevel.HIGH else RiskLevel.WARN,
                    title = "Strong scam vocabulary cluster",
                    detail = "Key tokens: ${ml.topFeatures.joinToString(", ")}",
                )
            )
        }

        val detClamped = min(100, ruleScore)
        val finalScore = min(100, (detClamped * 0.72 + mlScore * 0.28).roundToInt())
        val riskLevel = when {
            detClamped >= 45 || finalScore >= 50 -> RiskLevel.HIGH
            detClamped >= 18 || finalScore >= 28 -> RiskLevel.WARN
            else -> RiskLevel.LOW
        }

        if (findings.isEmpty()) {
            findings.add(FindingItem("NO SCAM FLAGS", "rule", RiskLevel.LOW, "No scam patterns or malicious domains found", "Passed local URL forensics, brand checks, and Bayes classifier."))
        }

        val headline = when (riskLevel) {
            RiskLevel.HIGH -> "High risk — ${findings.count { it.severity != RiskLevel.LOW }} warning signal${if (findings.count { it.severity != RiskLevel.LOW } == 1) "" else "s"}"
            RiskLevel.WARN -> "Caution — verify sender before tapping"
            RiskLevel.LOW -> "Looks clean — zero scam triggers detected"
        }

        return AnalysisReport(
            id = Formatters.newId(),
            kind = CheckKind.SCAM,
            riskLevel = riskLevel,
            score = finalScore,
            headline = headline,
            summary = findings.first().title,
            findings = findings,
            ensemble = EnsembleBreakdown(
                deterministicScore = detClamped,
                mlScore = mlScore,
                mlLabel = ml.predicted.wireId,
                finalScore = finalScore,
            ),
            urlXRay = urlXRay,
            upiSummary = primaryUpi,
            rulepackVersion = rulepackVersion,
            analyzedAtUtc = Formatters.nowUtcIso(),
        )
    }
}

object QrGuard {
    private val COLLECT_BAIT_KEYWORDS = Regex(
        """\b(?:refund|cashback|kyc|prize|lottery|reward|customs|blocked|verify|receive|claim)\b""",
        RegexOption.IGNORE_CASE
    )

    fun inspectDecodedQrPayload(
        rawPayload: String,
        isKnownThreatDomain: (String) -> Boolean = { it.lowercase(Locale.ENGLISH) in ThreatSeedList.SEED_THREAT_DOMAINS },
        trustLists: UserTrustLists = UserTrustLists(),
    ): QrInspectionResult {
        val raw = rawPayload.trim()
        val lower = raw.lowercase(Locale.ENGLISH)

        if (lower.startsWith("upi://")) {
            val upi = UrlForensics.parseUpiDetails(raw)
            val kind = if (upi.isCollectOrMandate) QrPayloadKind.UPI_MANDATE else QrPayloadKind.UPI_PAY
            val warnings = mutableListOf<String>()
            val combined = "${upi.payeeName.orEmpty()} ${upi.note.orEmpty()} ${upi.payeeVpa}"
            val baitMatch = COLLECT_BAIT_KEYWORDS.containsMatchIn(combined)
            var risk = RiskLevel.WARN
            if (upi.isCollectOrMandate || baitMatch) risk = RiskLevel.HIGH

            if (upi.isCollectOrMandate) {
                warnings.add("Collect / AutoPay QR debits money immediately on PIN entry.")
            } else {
                warnings.add("Never enter your UPI PIN to receive refunds, cashback, or prizes.")
            }
            if (upi.isPersonalHandle) {
                warnings.add("Destination is a personal VPA (${upi.payeeVpa}), not a verified merchant account.")
            }
            if (upi.amountEditable) {
                warnings.add("Amount is open/editable — confirm amount in your UPI app.")
            }

            return QrInspectionResult(
                rawPayload = raw,
                kind = kind,
                riskLevel = risk,
                headline = if (risk == RiskLevel.HIGH) "High-Risk UPI Collect / Bait QR" else "UPI Payment QR — Verify Payee",
                summary = "Payee: ${upi.payeeVpa}${upi.payeeName?.let { " ($it)" }.orEmpty()}",
                upi = upi,
                actionableWarnings = warnings,
            )
        }

        if (lower.startsWith("intent://")) {
            return QrInspectionResult(
                rawPayload = raw,
                kind = QrPayloadKind.ANDROID_INTENT,
                riskLevel = RiskLevel.HIGH,
                headline = "Dangerous Android Intent QR",
                summary = "Can launch hidden system activities or app sideloads.",
                actionableWarnings = listOf("Avoid opening unknown intent:// QR codes."),
            )
        }

        if (lower.startsWith("http://") || lower.startsWith("https://") || lower.startsWith("www.")) {
            val norm = if (lower.startsWith("www.")) "https://$raw" else raw
            val xray = UrlForensics.inspectUrl(norm, isKnownThreatDomain, trustLists)
            val report = ScamEngine.analyzeScamMessage(norm, isKnownThreatDomain = isKnownThreatDomain, trustLists = trustLists)
            val risk = if (xray.risk == RiskLevel.HIGH || report.riskLevel == RiskLevel.HIGH) RiskLevel.HIGH else xray.risk
            return QrInspectionResult(
                rawPayload = raw,
                kind = QrPayloadKind.URL,
                riskLevel = risk,
                headline = if (risk == RiskLevel.HIGH) "Suspicious Link Inside QR" else if (risk == RiskLevel.WARN) "Check Destination Before Opening" else "Clean Web Link in QR",
                summary = xray.cleanUrl,
                urlXRay = xray,
                actionableWarnings = xray.reasons,
            )
        }

        if (lower.startsWith("wifi:")) {
            val fields = linkedMapOf<String, String>()
            val body = raw.substring(5)
            val sb = StringBuilder()
            var currentKey = ""
            var i = 0
            while (i < body.length) {
                val c = body[i]
                when {
                    c == '\\' && i + 1 < body.length -> {
                        sb.append(body[i + 1])
                        i += 2
                    }
                    c == ':' && currentKey.isEmpty() -> {
                        currentKey = sb.toString().trim().uppercase(Locale.ENGLISH)
                        sb.setLength(0)
                        i++
                    }
                    c == ';' -> {
                        if (currentKey.isNotEmpty()) fields[currentKey] = sb.toString()
                        currentKey = ""
                        sb.setLength(0)
                        i++
                    }
                    else -> {
                        sb.append(c)
                        i++
                    }
                }
            }
            if (currentKey.isNotEmpty()) fields[currentKey] = sb.toString()
            val ssid = fields["S"].orEmpty()
            val enc = fields["T"]?.uppercase(Locale.ENGLISH)?.ifEmpty { "NOPASS" } ?: "UNKNOWN"
            val hidden = fields["H"]?.equals("true", ignoreCase = true) == true
            val isOpen = enc == "NOPASS" || enc == "NONE"
            return QrInspectionResult(
                rawPayload = raw,
                kind = QrPayloadKind.WIFI,
                riskLevel = if (isOpen) RiskLevel.WARN else RiskLevel.LOW,
                headline = if (isOpen) "Unencrypted Open Wi-Fi QR" else "Wi-Fi Network QR ($enc)",
                summary = "Network: ${ssid.ifEmpty { "Unnamed" }}",
                wifiSsid = ssid,
                wifiEncryption = enc,
                wifiHidden = hidden,
                actionableWarnings = if (isOpen) listOf("Open Wi-Fi traffic can be intercepted without HTTPS.") else listOf("Encrypted Wi-Fi QR ($enc)."),
            )
        }

        if (lower.startsWith("tel:") || lower.startsWith("smsto:")) {
            val kind = if (lower.startsWith("tel:")) QrPayloadKind.TEL else QrPayloadKind.SMS
            val rep = ScamEngine.analyzeScamMessage(raw, isKnownThreatDomain = isKnownThreatDomain, trustLists = trustLists)
            return QrInspectionResult(
                rawPayload = raw,
                kind = kind,
                riskLevel = if (rep.riskLevel == RiskLevel.HIGH) RiskLevel.HIGH else RiskLevel.WARN,
                headline = if (kind == QrPayloadKind.TEL) "Phone Call Trigger QR" else "Pre-Filled SMS QR",
                summary = raw,
                actionableWarnings = rep.findings.map { it.title },
            )
        }

        val rep = ScamEngine.analyzeScamMessage(raw, isKnownThreatDomain = isKnownThreatDomain, trustLists = trustLists)
        return QrInspectionResult(
            rawPayload = raw,
            kind = QrPayloadKind.TEXT,
            riskLevel = rep.riskLevel,
            headline = rep.headline,
            summary = raw.take(120),
            actionableWarnings = rep.findings.map { it.detail },
        )
    }
}

object ApkInspector {
    private data class PermRule(val permission: String, val tag: String, val severity: RiskLevel, val weight: Int, val detail: String)

    private val DANGEROUS_PERMS = listOf(
        PermRule("android.permission.READ_SMS", "OTP STEALER RISK", RiskLevel.HIGH, 42, "Reads incoming bank OTP SMS messages silently."),
        PermRule("android.permission.RECEIVE_SMS", "SMS INTERCEPT", RiskLevel.HIGH, 38, "Intercepts incoming OTP & transaction alerts in real time."),
        PermRule("android.permission.BIND_ACCESSIBILITY_SERVICE", "REMOTE TAKEOVER", RiskLevel.HIGH, 48, "Can read screen content and tap banking buttons automatically."),
        PermRule("android.permission.REQUEST_INSTALL_PACKAGES", "DROPPER RISK", RiskLevel.HIGH, 30, "Can download and prompt hidden secondary APK installs."),
        PermRule("android.permission.SYSTEM_ALERT_WINDOW", "SCREEN OVERLAY", RiskLevel.WARN, 22, "Can draw invisible fake login overlays over banking apps."),
        PermRule("android.permission.SEND_SMS", "SPREADS VIA SMS", RiskLevel.WARN, 20, "Can send premium SMS or spam contacts silently."),
        PermRule("android.permission.READ_CONTACTS", "HARVESTS CONTACTS", RiskLevel.WARN, 12, "Reads phonebook for extortion/spam campaigns."),
        PermRule("android.permission.READ_CALL_LOG", "CALL SPYWARE", RiskLevel.WARN, 15, "Reads call history and caller numbers."),
    )

    private data class OfficialPkg(val prefix: String, val label: String, val trustedSigners: List<String>)
    private val OFFICIAL_ANDROID_PACKAGES = listOf(
        OfficialPkg("com.whatsapp", "WhatsApp", listOf("38a0f7d505fe18fe64fbf8e72b7f7c")),
        OfficialPkg("com.sbi", "State Bank of India", emptyList()),
        OfficialPkg("com.snapwork.hdfc", "HDFC Bank", emptyList()),
        OfficialPkg("com.csam.icici", "ICICI iMobile", emptyList()),
        OfficialPkg("in.gov.uidai", "mAadhaar / UIDAI", emptyList()),
        OfficialPkg("com.phonepe", "PhonePe", emptyList()),
        OfficialPkg("net.one97.paytm", "Paytm", emptyList()),
    )

    data class ApkManifestExtraction(
        val permissionsFound: List<String>,
        val hasEmbeddedApk: Boolean,
        val zipBombFlag: Boolean,
        val rawStringsFound: Set<String>,
    )

    fun extractFromApkStream(stream: InputStream): ApkManifestExtraction {
        val rawPermHits = linkedSetOf<String>()
        var hasEmbeddedApk = false
        var zipBombFlag = false
        var entryCount = 0

        runCatching {
            ZipInputStream(stream).use { zis ->
                val buf = ByteArray(8192)
                var totalInflated = 0L
                while (entryCount < 1500) {
                    val entry = zis.nextEntry ?: break
                    entryCount++
                    val lowName = entry.name.lowercase(Locale.ENGLISH)
                    val uncompSize = entry.size
                    val compSize = entry.compressedSize
                    if (uncompSize > 64L * 1024L * 1024L || (compSize > 0L && uncompSize / compSize > 120L)) {
                        zipBombFlag = true
                        // Header sizes can lie (streaming zips report -1), so
                        // once flagged we stop inflating further entries.
                        break
                    }
                    if (lowName != "androidmanifest.xml" &&
                        (lowName.endsWith(".apk") ||
                            (lowName.startsWith("assets/") &&
                                (lowName.endsWith(".dex") || lowName.endsWith(".bin") || lowName.endsWith(".jar"))))
                    ) {
                        hasEmbeddedApk = true
                    }
                    // Purely read-based manifest gate (P1.5): ignore attacker-controlled
                    // ZIP header size (-1 / lying size); bound by actual inflated bytes.
                    if (lowName == "androidmanifest.xml") {
                        val out = java.io.ByteArrayOutputStream()
                        val maxManifestBytes = 4 * 1024 * 1024
                        while (out.size() < maxManifestBytes) {
                            val n = zis.read(buf, 0, min(buf.size, maxManifestBytes - out.size()))
                            if (n <= 0) break
                            out.write(buf, 0, n)
                            totalInflated += n
                        }
                        if (zis.read() != -1 || totalInflated > 32L * 1024L * 1024L) {
                            zipBombFlag = true
                        }
                        val bytes = out.toByteArray()
                        val utf8 = String(bytes, StandardCharsets.UTF_8).replace("\u0000", "")
                        val utf16 = String(bytes, StandardCharsets.UTF_16LE).replace("\u0000", "")
                        val combined = "$utf8\n$utf16"
                        for (p in DANGEROUS_PERMS) {
                            if (p.permission in combined || p.permission.substringAfterLast('.') in combined) {
                                rawPermHits.add(p.permission)
                            }
                        }
                    } else {
                        // Bounded accounting drain: ZipInputStream only
                        // inflates on read, so skipping reads made multi-entry
                        // bombs invisible to every size check. Drain each
                        // non-manifest entry counting inflated bytes (never
                        // storing them); abort the scan past the budget so a
                        // hostile archive can't stall inspection. Header
                        // sizes (-1 for streaming entries) are never trusted.
                        var entryInflated = 0L
                        while (true) {
                            val n = zis.read(buf)
                            if (n <= 0) break
                            entryInflated += n
                            totalInflated += n
                            if (entryInflated > 64L * 1024L * 1024L || totalInflated > 64L * 1024L * 1024L) {
                                zipBombFlag = true
                                break
                            }
                        }
                        if (zipBombFlag) break
                    }
                    zis.closeEntry()
                }
            }
        }
        return ApkManifestExtraction(rawPermHits.toList(), hasEmbeddedApk, zipBombFlag, rawPermHits)
    }

    fun buildApkRiskReport(
        fileName: String,
        permissions: List<String>,
        packageName: String? = null,
        certSha256Hex: String? = null,
        hasEmbeddedApk: Boolean = false,
        zipBombFlag: Boolean = false,
        rulepackVersion: String = ThreatSeedList.DEFAULT_RULEPACK_VERSION,
    ): AnalysisReport {
        val findings = mutableListOf<FindingItem>()
        var score = 15
        findings.add(FindingItem("SIDELOAD APK", "rule", RiskLevel.WARN, "Untrusted outside-Play-Store APK installer", "File: $fileName"))

        if (hasEmbeddedApk) {
            score += 48
            findings.add(FindingItem("HIDDEN DROPPER PAYLOAD", "rule", RiskLevel.HIGH, "APK contains embedded .apk / hidden payload in assets", "Classic banking trojan dropper technique."))
        }
        if (zipBombFlag) {
            score += 40
            findings.add(FindingItem("MALFORMED ZIP / BOMB", "rule", RiskLevel.HIGH, "Abnormal compression ratio / oversized entry", "Archive tries to evade static analysis."))
        }
        if (!packageName.isNullOrBlank()) {
            val pkgLower = packageName.lowercase(Locale.ENGLISH)
            val sigLower = certSha256Hex?.lowercase(Locale.ENGLISH).orEmpty()
            for (official in OFFICIAL_ANDROID_PACKAGES) {
                if (pkgLower.startsWith(official.prefix)) {
                    if (official.trustedSigners.isNotEmpty()) {
                        val signerOk = official.trustedSigners.any { sigLower.startsWith(it) }
                        if (!signerOk) {
                            score += 50
                            findings.add(FindingItem("CLONE / UNVERIFIED SIGNER", "rule", RiskLevel.HIGH, "Impersonates ${official.label} ($packageName) without trusted signature", "Re-signed clone app risk."))
                        }
                    } else {
                        findings.add(FindingItem("SIGNER UNVERIFIED LOCALLY", "rule", RiskLevel.WARN, "Verify ${official.label} installer came only from Google Play Store", "Bank/government certificates must match your official store install."))
                    }
                    break
                }
            }
        }

        val permSet = permissions.map { it.trim() }.toSet()
        for (rule in DANGEROUS_PERMS) {
            if (rule.permission in permSet || rule.permission.substringAfterLast('.') in permSet) {
                score += rule.weight
                findings.add(FindingItem(rule.tag, "rule", rule.severity, rule.permission.substringAfterLast('.'), rule.detail))
            }
        }

        val finalScore = min(100, score)
        val riskLevel = if (findings.any { it.severity == RiskLevel.HIGH } || finalScore >= 55) RiskLevel.HIGH else RiskLevel.WARN
        val summary = if (riskLevel == RiskLevel.HIGH) {
            "Do NOT install \"$fileName\" — high-risk banking/OTP spyware permissions found."
        } else {
            "Sideloaded APK \"$fileName\" — verify source before installing."
        }

        return AnalysisReport(
            id = Formatters.newId(),
            kind = CheckKind.SCAM,
            riskLevel = riskLevel,
            score = finalScore,
            headline = if (riskLevel == RiskLevel.HIGH) "Dangerous .APK Installer — Do Not Install" else "Caution — Unverified .APK Installer",
            summary = summary,
            findings = findings,
            ensemble = EnsembleBreakdown(
                deterministicScore = finalScore,
                mlScore = if (riskLevel == RiskLevel.HIGH) 92 else 45,
                mlLabel = if (riskLevel == RiskLevel.HIGH) "scam" else "caution",
                finalScore = finalScore,
            ),
            urlXRay = emptyList(),
            rulepackVersion = rulepackVersion,
            analyzedAtUtc = Formatters.nowUtcIso(),
        )
    }
}
