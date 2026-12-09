package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.AnalysisReport
import app.checkfirst.shield.core.domain.BillingCycle
import app.checkfirst.shield.core.domain.CareSummary
import app.checkfirst.shield.core.domain.CheckKind
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DeadlineStatus
import app.checkfirst.shield.core.domain.DeadlineType
import app.checkfirst.shield.core.domain.DocType
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.domain.ExtractedDeadlineHint
import app.checkfirst.shield.core.domain.MathLineItem
import app.checkfirst.shield.core.domain.MerchantSpendStat
import app.checkfirst.shield.core.domain.RiskLevel
import app.checkfirst.shield.core.domain.ScoredDocument
import app.checkfirst.shield.core.domain.SpendPulseSummary
import app.checkfirst.shield.core.domain.UserTrustLists
import app.checkfirst.shield.core.utils.Formatters
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToLong

object RadarEngine {
    private data class MerchantPolicy(val regex: Regex, val name: String, val returnDays: Int, val warrantyDays: Int? = null)

    private val MERCHANT_POLICIES = listOf(
        MerchantPolicy(Regex("""\bamazon\b""", RegexOption.IGNORE_CASE), "Amazon", 10),
        MerchantPolicy(Regex("""\bflipkart\b""", RegexOption.IGNORE_CASE), "Flipkart", 7),
        MerchantPolicy(Regex("""\bcroma\b""", RegexOption.IGNORE_CASE), "Croma", 7, 365),
        MerchantPolicy(Regex("""\bapple\b""", RegexOption.IGNORE_CASE), "Apple", 14, 365),
        MerchantPolicy(Regex("""\bmyntra\b|\bajio\b|\bzara\b|\bh&m\b""", RegexOption.IGNORE_CASE), "Fashion Retail", 14),
        MerchantPolicy(Regex("""\bdecathlon\b""", RegexOption.IGNORE_CASE), "Decathlon", 30),
    )

    private val ICS_FMT = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC)

    fun extractDeadlineHints(rawText: String, refDate: LocalDate = LocalDate.now(ZoneOffset.UTC)): List<ExtractedDeadlineHint> {
        val text = rawText.trim().take(20_000)
        if (text.isEmpty()) return emptyList()

        val policyMatch = MERCHANT_POLICIES.firstOrNull { it.regex.containsMatchIn(text) }
        val merchant = policyMatch?.name
            ?: Regex("""^from:\s*(.+)$""", setOf(RegexOption.IGNORE_CASE, RegexOption.MULTILINE))
                .find(text)?.groupValues?.getOrNull(1)?.let { Formatters.formatCleanMerchant(it) }?.takeIf { it.isNotEmpty() }
            ?: text.lines().firstOrNull { l ->
                val t = l.trim()
                t.length in 3..42 && t.any { it.isLetter() } && "@" !in t
            }?.let { Formatters.formatCleanMerchant(it) }?.takeIf { it.isNotEmpty() }

        val currency = Formatters.detectCurrencySymbol(text)
        val amountMinor = Regex(
            """(?:total|amount|paid|price|plan|@|rs\.?|inr|usd|\$|₹|€|£)\s*[:-]?\s*([₹$€£]?\s*\d[\d,]*(?:\.\d{1,2})?)""",
            RegexOption.IGNORE_CASE
        ).find(text)?.groupValues?.getOrNull(1)?.let { Formatters.parseAmountToMinor(it) }

        val hints = mutableListOf<ExtractedDeadlineHint>()

        // 1. Trial
        val trialDateMatch = Regex("""\btrial\s+(?:ends|expires|converts)\s+(?:on\s+)?([^\n,.]{4,30})""", RegexOption.IGNORE_CASE).find(text)
        val trialDaysMatch = Regex("""\b(\d{1,2})[- ]?day\s+free\s+trial\b""", RegexOption.IGNORE_CASE).find(text)
        val trialDue: LocalDate? = when {
            trialDateMatch != null -> Formatters.parseFlexibleDate(trialDateMatch.groupValues[1], refDate)
            trialDaysMatch != null -> refDate.plusDays(trialDaysMatch.groupValues[1].toLongOrNull() ?: 7L)
            else -> null
        }
        if (trialDue != null) {
            val cycle = if (Regex("""year|annual""", RegexOption.IGNORE_CASE).containsMatchIn(text)) BillingCycle.YEARLY else BillingCycle.MONTHLY
            hints.add(
                ExtractedDeadlineHint(
                    deadlineType = DeadlineType.TRIAL,
                    title = "${merchant?.plus(" ") ?: ""}Free Trial Ends",
                    merchant = merchant,
                    dueAtUtc = trialDue.atTime(9, 0).toInstant(ZoneOffset.UTC).toString(),
                    amountMinor = amountMinor,
                    currency = currency,
                    billingCycle = cycle,
                    highConfidence = true,
                )
            )
        }

        // 2. Return window
        val returnDateMatch = Regex("""\b(?:returnable|return|exchange)\s+(?:until|by|before)\s+([^\n,.]{4,30})""", RegexOption.IGNORE_CASE).find(text)
        val returnDaysMatch = Regex("""\b(?:return|exchange)(?:\s+window|\s+policy)?\s*(?:within|of)?\s*(\d{1,2})\s*days?\b""", RegexOption.IGNORE_CASE).find(text)
        val returnDuePair: Pair<LocalDate, Boolean>? = when {
            returnDateMatch != null -> Formatters.parseFlexibleDate(returnDateMatch.groupValues[1], refDate)?.let { it to true }
            returnDaysMatch != null -> refDate.plusDays(returnDaysMatch.groupValues[1].toLongOrNull() ?: 7L) to true
            policyMatch != null -> refDate.plusDays(policyMatch.returnDays.toLong()) to false
            else -> null
        }
        if (returnDuePair != null) {
            hints.add(
                ExtractedDeadlineHint(
                    deadlineType = DeadlineType.RETURN,
                    title = "${merchant?.plus(" ") ?: ""}Return Window Closes",
                    merchant = merchant,
                    dueAtUtc = returnDuePair.first.atTime(9, 0).toInstant(ZoneOffset.UTC).toString(),
                    amountMinor = amountMinor,
                    currency = currency,
                    billingCycle = BillingCycle.ONCE,
                    highConfidence = returnDuePair.second,
                )
            )
        }

        // 3. Warranty
        val warYrMatch = Regex("""\b(\d{1,2})[- ]?(?:year|yr)s?\s+(?:manufacturer\s+)?warranty\b""", RegexOption.IGNORE_CASE).find(text)
        val warMoMatch = Regex("""\b(\d{1,2})[- ]?months?\s+(?:manufacturer\s+)?warranty\b""", RegexOption.IGNORE_CASE).find(text)
        val warDays = when {
            warYrMatch != null -> (warYrMatch.groupValues[1].toLongOrNull() ?: 1L) * 365L
            warMoMatch != null -> (warMoMatch.groupValues[1].toLongOrNull() ?: 12L) * 30L
            else -> null
        }
        if (warDays != null) {
            hints.add(
                ExtractedDeadlineHint(
                    deadlineType = DeadlineType.WARRANTY,
                    title = "${merchant?.plus(" ") ?: ""}Warranty Expiry",
                    merchant = merchant,
                    dueAtUtc = refDate.plusDays(warDays).atTime(9, 0).toInstant(ZoneOffset.UTC).toString(),
                    amountMinor = amountMinor,
                    currency = currency,
                    billingCycle = BillingCycle.ONCE,
                    highConfidence = true,
                )
            )
        }

        // 4. Subscription fallback
        if (hints.isEmpty() && Regex("""\b(?:renews|subscription|next\s+billing|membership)\b""", RegexOption.IGNORE_CASE).containsMatchIn(text)) {
            val isYearly = Regex("""year|annual""", RegexOption.IGNORE_CASE).containsMatchIn(text)
            val cycle = if (isYearly) BillingCycle.YEARLY else BillingCycle.MONTHLY
            val due = refDate.plusDays(if (isYearly) 365L else 30L)
            hints.add(
                ExtractedDeadlineHint(
                    deadlineType = DeadlineType.SUBSCRIPTION,
                    title = "${merchant?.plus(" ") ?: ""}Subscription Renewal",
                    merchant = merchant,
                    dueAtUtc = due.atTime(9, 0).toInstant(ZoneOffset.UTC).toString(),
                    amountMinor = amountMinor,
                    currency = currency,
                    billingCycle = cycle,
                    highConfidence = false,
                )
            )
        }

        return hints
    }

    fun buildIcsContent(deadline: DeadlineRecord): String {
        val ms = Formatters.parseUtcMillis(deadline.dueAtUtc) ?: System.currentTimeMillis()
        val dueDay = Instant.ofEpochMilli(ms).atZone(ZoneOffset.UTC).toLocalDate()
        val start = dueDay.atTime(9, 0).toInstant(ZoneOffset.UTC)
        val end = start.plusSeconds(1800)
        val summary = deadline.title.replace("\n", " ").replace(",", "\\,")
        return listOf(
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//ClearLedger//Radar//EN",
            "BEGIN:VEVENT",
            "UID:${deadline.id}@clearledger.local",
            "DTSTAMP:${ICS_FMT.format(Instant.now())}",
            "DTSTART:${ICS_FMT.format(start)}",
            "DTEND:${ICS_FMT.format(end)}",
            "SUMMARY:$summary",
            "DESCRIPTION:CheckFirst Radar reminder (${deadline.deadlineType.label})",
            "BEGIN:VALARM",
            "TRIGGER:-P2D",
            "ACTION:DISPLAY",
            "DESCRIPTION:2 days left: $summary",
            "END:VALARM",
            "BEGIN:VALARM",
            "TRIGGER:-PT4H",
            "ACTION:DISPLAY",
            "DESCRIPTION:4 hours left: $summary",
            "END:VALARM",
            "END:VEVENT",
            "END:VCALENDAR",
        ).joinToString("\r\n")
    }
}

object SpendPulseEngine {
    private val STRIP_TITLE_WORDS = Regex("""\b(?:receipt|invoice|bill|statement|order|#\d+)\b""", RegexOption.IGNORE_CASE)
    private val FEE_TEXT_REGEX = Regex("""\b(?:service\s*charge|convenience\s*fee|platform\s*fee|late\s*fee|surcharge)\b""", RegexOption.IGNORE_CASE)

    fun compute(
        documents: List<DocumentRecord>,
        deadlines: List<DeadlineRecord>,
        nowMs: Long = System.currentTimeMillis(),
    ): SpendPulseSummary {
        val liveDocs = documents.filter { it.deletedAtUtc == null }
        val liveDeadlines = deadlines.filter { it.deletedAtUtc == null && it.status == DeadlineStatus.ACTIVE }

        val recentPaidDocs = liveDocs.filter { doc ->
            val amt = doc.amountMinor ?: 0L
            if (amt <= 0L) return@filter false
            val t = Formatters.parseUtcMillis(doc.docDateUtc ?: doc.createdAtUtc) ?: return@filter false
            val diff = nowMs - t
            diff in -86_400_000L..(30L * 86_400_000L)
        }

        val currencyCounts = mutableMapOf<String, Int>()
        recentPaidDocs.forEach { d -> currencyCounts[d.currency] = (currencyCounts[d.currency] ?: 0) + 1 }
        liveDeadlines.filter { (it.amountMinor ?: 0L) > 0L }.forEach { d -> currencyCounts[d.currency] = (currencyCounts[d.currency] ?: 0) + 1 }
        val primaryCurrency = currencyCounts.maxByOrNull { it.value }?.key ?: "INR"

        val primaryDocs = recentPaidDocs.filter { it.currency == primaryCurrency }
        val monthSpendMinor = primaryDocs.sumOf { it.amountMinor ?: 0L }

        val merchantMap = mutableMapOf<String, Pair<Long, Int>>()
        for (doc in primaryDocs) {
            val label = doc.merchant?.trim()?.takeIf { it.length >= 2 }
                ?: doc.title.replace(STRIP_TITLE_WORDS, "").trim().ifEmpty { doc.docType.label }.take(32)
            val prev = merchantMap[label] ?: (0L to 0)
            merchantMap[label] = (prev.first + (doc.amountMinor ?: 0L)) to (prev.second + 1)
        }
        val topMerchants = merchantMap.entries
            .sortedByDescending { it.value.first }
            .take(4)
            .map { MerchantSpendStat(it.key, it.value.first, it.value.second) }

        val feeDocs = recentPaidDocs.count { FEE_TEXT_REGEX.containsMatchIn(it.rawText) }

        val monthlyRecurringMinor = liveDeadlines
            .filter { it.deadlineType == DeadlineType.SUBSCRIPTION && it.currency == primaryCurrency }
            .sumOf { d ->
                val a = d.amountMinor ?: 0L
                if (d.billingCycle == BillingCycle.YEARLY) (a / 12.0).roundToLong() else a
            }
        val annualized = monthlyRecurringMinor * 12L

        val trialRisk = liveDeadlines
            .filter { it.deadlineType == DeadlineType.TRIAL && it.currency == primaryCurrency }
            .sumOf { it.amountMinor ?: 0L }

        val warnings = mutableListOf<String>()
        if (monthlyRecurringMinor > 0L) {
            warnings.add("Active subscriptions cost ~${Formatters.formatMinorCurrency(monthlyRecurringMinor, primaryCurrency)}/mo (${Formatters.formatMinorCurrency(annualized, primaryCurrency)}/yr).")
        }
        if (trialRisk > 0L) {
            warnings.add("${Formatters.formatMinorCurrency(trialRisk, primaryCurrency)} in free trials will auto-charge if not cancelled on time.")
        }
        if (feeDocs > 0) {
            warnings.add("$feeDocs recent bill${if (feeDocs == 1) "" else "s"} mentioned extra service, platform, or late fees.")
        }
        topMerchants.firstOrNull()?.let { top ->
            if (monthSpendMinor > 0L) {
                val sharePct = ((top.totalMinor.toDouble() / monthSpendMinor.toDouble()) * 100.0).toInt()
                warnings.add("${top.merchant} represents $sharePct% of your 30-day tracked spend.")
            }
        }

        return SpendPulseSummary(
            primaryCurrency = primaryCurrency,
            monthSpendMinor = monthSpendMinor,
            monthlyRecurringMinor = monthlyRecurringMinor,
            annualizedRecurringMinor = annualized,
            trialConversionRiskMinor = trialRisk,
            feeMentionDocs = feeDocs,
            topMerchants = topMerchants,
            leakWarnings = warnings.take(4),
        )
    }
}

object ActionDraftEngine {
    fun buildBillDisputeDraft(
        report: AnalysisReport,
        items: List<MathLineItem>,
        fairTotalMinor: Long,
        merchantHint: String = "Billing Team",
    ): String {
        val currency = report.mathSummary?.currency ?: "INR"
        val issues = report.findings.filter { it.severity != RiskLevel.LOW }.map { "• ${it.title}: ${it.detail}" }
        val removed = items.filter { !it.included }.map { "• Excluded charge: ${it.label} (${Formatters.formatMinorCurrency(it.totalMinor, currency)})" }
        val printed = report.mathSummary?.printedTotalMinor
        return buildString {
            appendLine("Hi $merchantHint,")
            appendLine("Please review the bill calculation below before finalizing payment:")
            (issues + removed).forEach { appendLine(it) }
            appendLine("Verified Fair Total: ${Formatters.formatMinorCurrency(fairTotalMinor, currency)}")
            if (printed != null) {
                appendLine("Printed Billed Total: ${Formatters.formatMinorCurrency(printed, currency)}")
                if (printed > fairTotalMinor) {
                    appendLine("Requested Adjustment / Refund: ${Formatters.formatMinorCurrency(printed - fairTotalMinor, currency)}")
                }
            }
            append("Thank you.")
        }
    }

    fun buildBillSplitShareText(
        title: String,
        items: List<MathLineItem>,
        taxMinor: Long,
        discountMinor: Long,
        fairTotalMinor: Long,
        splitWays: Int,
        perPersonMinor: Long,
        currency: String,
    ): String {
        val kept = items.filter { it.included }
        val excluded = items.filter { !it.included }
        return buildString {
            appendLine("$title — Split Summary")
            kept.forEach { appendLine("• ${it.qty}x ${it.label}: ${Formatters.formatMinorCurrency(it.totalMinor, currency)}") }
            if (taxMinor > 0L) appendLine("Tax: ${Formatters.formatMinorCurrency(taxMinor, currency)}")
            if (discountMinor > 0L) appendLine("Discount: -${Formatters.formatMinorCurrency(discountMinor, currency)}")
            if (excluded.isNotEmpty()) {
                appendLine("Removed fees/items: ${excluded.joinToString(", ") { it.label }}")
            }
            appendLine("Fair Total: ${Formatters.formatMinorCurrency(fairTotalMinor, currency)}")
            if (splitWays > 1) {
                append("Split $splitWays ways: ${Formatters.formatMinorCurrency(perPersonMinor, currency)} / person")
            }
        }
    }

    fun buildDeadlineActionDraft(deadline: DeadlineRecord): String {
        val dateStr = deadline.dueAtUtc.take(10)
        val amtStr = deadline.amountMinor?.let { " (${Formatters.formatMinorCurrency(it, deadline.currency)})" }.orEmpty()
        val to = deadline.merchant ?: "Support Team"
        return when (deadline.deadlineType) {
            DeadlineType.TRIAL, DeadlineType.SUBSCRIPTION -> """
                Subject: Cancellation Request — ${deadline.title}
                
                Hi $to,
                Please cancel auto-renewal for "${deadline.title}"$amtStr effective immediately before the $dateStr billing date, and confirm cancellation ID in reply.
                Thank you.
            """.trimIndent()
            DeadlineType.RETURN -> """
                Subject: Return / Exchange Request — ${deadline.title}
                
                Hi $to,
                I would like to initiate a return/exchange for "${deadline.title}"$amtStr within the policy window ending $dateStr. Please share pickup details.
                Thank you.
            """.trimIndent()
            DeadlineType.REFILL -> """
                Reminder: ${deadline.title} scheduled around $dateStr. Check remaining doses and confirm with your doctor or pharmacy.
            """.trimIndent()
            DeadlineType.WARRANTY -> """
                Subject: Warranty Support Claim — ${deadline.title}
                
                Hi $to,
                My product "${deadline.title}" is under warranty through $dateStr. Please advise authorized inspection steps.
            """.trimIndent()
        }
    }

    fun buildCareShareText(care: CareSummary, refillDateIso: String?, headline: String): String {
        return buildString {
            appendLine(headline)
            if (care.decodedInstructions.isNotEmpty()) {
                appendLine("\nDaily Medicine Schedule:")
                care.decodedInstructions.forEach { appendLine("• ${it.code}: ${it.meaning}${it.context?.let { c -> " ($c)" }.orEmpty()}") }
            }
            if (care.labHighlights.isNotEmpty()) {
                appendLine("\nLab Notes:")
                care.labHighlights.forEach { appendLine("• ${it.marker}: ${it.summary}") }
            }
            if (!refillDateIso.isNullOrEmpty()) {
                appendLine("\nRefill / Review Reminder: ${refillDateIso.take(10)}")
            }
            appendLine("\nQuestions for Doctor:")
            care.doctorQuestions.forEach { appendLine("• $it") }
            append("\n${care.disclaimer}")
        }
    }

    fun buildHtmlClaimPacket(docs: List<DocumentRecord>, deadlines: List<DeadlineRecord>): String {
        fun esc(s: String): String = s
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
            .replace("'", "&#39;")

        return buildString {
            append("<!doctype html><html><head><meta charset='utf-8'><title>CheckFirst Claim Packet</title>")
            append("<style>body{font-family:sans-serif;max-width:760px;margin:24px auto;padding:0 16px;color:#191c20} .card{border:1px solid #e0e5ec;border-radius:12px;padding:14px;margin:12px 0}</style>")
            append("</head><body><h1>CheckFirst Vault Claim Packet</h1>")
            append("<p>Generated ${esc(Formatters.nowUtcIso())} · ${docs.size} document(s), ${deadlines.size} deadline(s)</p>")
            docs.forEach { d ->
                append("<div class='card'><h3>${esc(d.title)} (${esc(d.docType.label)})</h3>")
                d.merchant?.let { append("<p><strong>Merchant:</strong> ${esc(it)}</p>") }
                d.amountMinor?.let { append("<p><strong>Amount:</strong> ${esc(Formatters.formatMinorCurrency(it, d.currency))}</p>") }
                append("<pre style='white-space:pre-wrap;font-family:inherit'>${esc(d.rawText)}</pre></div>")
            }
            deadlines.forEach { dl ->
                append("<div class='card'><h3>${esc(dl.title)} (${esc(dl.deadlineType.label)})</h3>")
                append("<p><strong>Due:</strong> ${esc(Formatters.formatShortDate(dl.dueAtUtc))}</p></div>")
            }
            append("</body></html>")
        }
    }
}

object VaultSearchEngine {
    private val SYNONYMS: Map<String, List<String>> = mapOf(
        "bill" to listOf("invoice", "receipt", "payment", "electricity", "water", "gas", "gst"),
        "invoice" to listOf("bill", "receipt", "gst"),
        "receipt" to listOf("bill", "invoice", "order"),
        "ticket" to listOf("pnr", "boarding", "flight", "train", "bus", "seat", "booking"),
        "flight" to listOf("boarding", "ticket", "pnr", "airline"),
        "train" to listOf("irctc", "pnr", "coach", "ticket"),
        "lease" to listOf("rent", "agreement", "deposit", "contract", "landlord"),
        "contract" to listOf("agreement", "terms", "policy", "lease"),
        "medical" to listOf("blood", "lab", "doctor", "prescription", "apollo", "report", "vitamin"),
    )

    private val TYPE_HINTS = listOf(
        DocType.TICKET to Regex("""\b(?:ticket|tickets|flight|train|boarding)\b""", RegexOption.IGNORE_CASE),
        DocType.BILL to Regex("""\b(?:bill|bills|electricity|internet|recharge)\b""", RegexOption.IGNORE_CASE),
        DocType.RECEIPT to Regex("""\b(?:receipt|receipts|order|purchase)\b""", RegexOption.IGNORE_CASE),
        DocType.CONTRACT to Regex("""\b(?:contract|contracts|lease|agreement|terms)\b""", RegexOption.IGNORE_CASE),
        DocType.MESSAGE to Regex("""\b(?:sms|message|whatsapp|link)\b""", RegexOption.IGNORE_CASE),
    )

    fun search(
        documents: List<DocumentRecord>,
        query: String,
        filterType: DocType? = null,
        pinnedOnly: Boolean = false,
        nowMs: Long = System.currentTimeMillis(),
    ): List<ScoredDocument> {
        val base = documents.filter { d ->
            d.deletedAtUtc == null &&
                (!pinnedOnly || d.pinned) &&
                (filterType == null || d.docType == filterType)
        }
        val trimmed = query.trim()
        if (trimmed.isEmpty()) {
            return base
                .sortedWith(compareByDescending<DocumentRecord> { it.pinned }.thenByDescending { it.createdAtUtc })
                .map { ScoredDocument(it, 0.0) }
        }

        val today = Instant.ofEpochMilli(nowMs).atZone(ZoneOffset.UTC).toLocalDate()
        var cleaned = trimmed
        var afterIso: String? = null
        Regex("""\blast\s+week\b""", RegexOption.IGNORE_CASE).find(cleaned)?.let {
            afterIso = today.minusDays(7).atStartOfDay().toInstant(ZoneOffset.UTC).toString()
            cleaned = cleaned.replace(it.value, " ")
        } ?: Regex("""\blast\s+month\b""", RegexOption.IGNORE_CASE).find(cleaned)?.let {
            afterIso = today.minusDays(31).atStartOfDay().toInstant(ZoneOffset.UTC).toString()
            cleaned = cleaned.replace(it.value, " ")
        }

        val inferredType = TYPE_HINTS.firstOrNull { it.second.containsMatchIn(cleaned) }?.first
        val rawTokens = cleaned.lowercase(Locale.ENGLISH)
            .split(Regex("""[^a-z0-9₹$]+"""))
            .filter { it.length >= 2 }
        val expanded = LinkedHashSet<String>(rawTokens)
        rawTokens.forEach { t -> SYNONYMS[t]?.forEach { expanded.add(it) } }

        val scored = mutableListOf<ScoredDocument>()
        for (doc in base) {
            val docDate = doc.docDateUtc ?: doc.createdAtUtc
            if (afterIso != null && docDate < afterIso!!) continue

            val titleLow = doc.title.lowercase(Locale.ENGLISH)
            val merchLow = doc.merchant.orEmpty().lowercase(Locale.ENGLISH)
            val tagsLow = doc.tags.joinToString(" ").lowercase(Locale.ENGLISH)
            val rawLow = doc.rawText.lowercase(Locale.ENGLISH)

            var score = 0.0
            if (inferredType != null && inferredType == doc.docType) score += 4.0
            for (tok in rawTokens) {
                if (tok in titleLow) score += 10.0
                if (tok in merchLow) score += 8.0
                if (tok in tagsLow) score += 6.0
                if (tok in rawLow) score += 4.0
            }
            for (syn in expanded) {
                if (syn in rawTokens) continue
                if (syn in titleLow) score += 4.0
                if (syn in rawLow) score += 2.0
            }
            if (rawTokens.isEmpty() && (inferredType != null || afterIso != null)) score += 1.0
            if (score > 0.0) scored.add(ScoredDocument(doc, score))
        }

        return scored.sortedWith(
            compareByDescending<ScoredDocument> { it.score }
                .thenByDescending { it.document.createdAtUtc }
        )
    }
}

object UnifiedAnalyzer {
    private val PRICE_LINE = Regex("""(-?\s*[₹$€£]?\s*\d[\d,]*(?:\.\d{1,2})?)\s*$""")
    private val BILL_CUE = Regex("""\b(?:subtotal|grand\s*total|cgst|sgst|service\s*charge)\b""", RegexOption.IGNORE_CASE)
    private val SCAM_SIGNAL = Regex(
        """(?:https?|upi|intent)://|www\.|\b(?:otp|kyc|cvv|suspended|blocked|claim\s+prize|customs\s+fee|anydesk|teamviewer|quicksupport|rustdesk|trai|digital\s+arrest|customer\s*care)\b""",
        RegexOption.IGNORE_CASE
    )
    private val FINE_PRINT_SIGNAL = Regex(
        """\b(?:auto[- ]?renew|non[- ]?refundable|lock[- ]?in|sole\s+discretion|arbitration|security\s+deposit|terms\s+and\s+conditions|unless\s+cancelled)\b""",
        RegexOption.IGNORE_CASE
    )
    private val CARE_CUE_CI = Regex(
        """\b(?:rx|tablet|capsule|syrup|dosage|mg|mcg|hba1c|tsh|creatinine|hemoglobin|ldl|cholesterol|vitamin\s*d|refill|bd|tds|bid|tid)\b""",
        RegexOption.IGNORE_CASE
    )
    private val CARE_CUE_CS = Regex("""\b(?:OD|HS|AC|PC)\b""")

    fun detectCheckKind(text: String): CheckKind {
        val priceLines = text.lines().count { PRICE_LINE.containsMatchIn(it.trim()) }
        val hasScam = SCAM_SIGNAL.containsMatchIn(text)
        val hasFinePrint = FINE_PRINT_SIGNAL.containsMatchIn(text)
        val careMatches = CARE_CUE_CI.findAll(text).count() + CARE_CUE_CS.findAll(text).count()

        return when {
            priceLines >= 3 || BILL_CUE.containsMatchIn(text) -> CheckKind.BILL_MATH
            careMatches >= 2 && !hasScam -> CheckKind.CARE
            hasFinePrint && text.length > 90 -> CheckKind.FINE_PRINT
            hasScam -> CheckKind.SCAM
            text.length > 260 -> CheckKind.FINE_PRINT
            else -> CheckKind.SCAM
        }
    }

    fun analyze(
        rawText: String,
        preferredKind: CheckKind? = null,
        isKnownThreatDomain: (String) -> Boolean = { it.lowercase(Locale.ENGLISH) in ThreatSeedList.SEED_THREAT_DOMAINS },
        trustLists: UserTrustLists = UserTrustLists(),
    ): AnalysisReport {
        val kind = preferredKind ?: detectCheckKind(rawText)
        return when (kind) {
            CheckKind.BILL_MATH -> BillMathEngine.analyzeBillMath(rawText)
            CheckKind.CARE -> CareEngine.analyzeCareDocument(rawText)
            CheckKind.FINE_PRINT -> FinePrintEngine.analyzeFinePrint(rawText)
            CheckKind.SCAM -> ScamEngine.analyzeScamMessage(
                rawText = rawText,
                isKnownThreatDomain = isKnownThreatDomain,
                trustLists = trustLists,
            )
        }
    }
}
