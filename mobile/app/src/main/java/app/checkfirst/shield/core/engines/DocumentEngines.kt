package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.AnalysisReport
import app.checkfirst.shield.core.domain.BillMathSummary
import app.checkfirst.shield.core.domain.CareDecodedItem
import app.checkfirst.shield.core.domain.CareDocRole
import app.checkfirst.shield.core.domain.CareSummary
import app.checkfirst.shield.core.domain.CheckKind
import app.checkfirst.shield.core.domain.DeadlineType
import app.checkfirst.shield.core.domain.EnsembleBreakdown
import app.checkfirst.shield.core.domain.ExtractedDeadlineHint
import app.checkfirst.shield.core.domain.FindingItem
import app.checkfirst.shield.core.domain.LabHighlight
import app.checkfirst.shield.core.domain.MathLineItem
import app.checkfirst.shield.core.domain.RiskLevel
import app.checkfirst.shield.core.utils.Formatters
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.roundToLong

object BillMathEngine {
    private const val MAX_LINES = 250
    // Tier 2: tolerate OCR digit confusions in the trailing numeric token
    // (O/o→0, l/I→1, S→5, B→8, Z→2). parseAmountToMinor repairs them; the
    // char class only widens what may END a line, labels stay untouched.
    private val TRAILING_AMOUNT_REGEX = Regex("""(-?\s*[₹$€£¥₩]?\s*[0-9OolISBZ.,]+)\s*$""")
    // Tier 2: table rows "Item 2 x 210 = 420" (qty × rate [= amount]).
    private val TABLE_ROW_REGEX = Regex(
        """^(.+?)\s+(\d{1,3})\s*[x×*]\s*([₹$€£¥₩]?\s*[0-9OolISBZ.,]+)\s*(?:=\s*([₹$€£¥₩]?\s*[0-9OolISBZ.,]+))?$""",
        RegexOption.IGNORE_CASE,
    )
    private val QTY_FRONT_REGEX = Regex("""^(\d{1,3})\s*[x×]\s+(.+)$""", RegexOption.IGNORE_CASE)
    private val QTY_BACK_REGEX = Regex("""^(.+?)\s+[x×]\s*(\d{1,3})$""", RegexOption.IGNORE_CASE)

    private val TOTAL_KEYWORD = Regex("""\b(?:grand\s*total|net\s*(?:total|payable|amount)|total\s*(?:payable|due|amount)?|amount\s*payable|balance\s*due)\b""", RegexOption.IGNORE_CASE)
    private val SUBTOTAL_KEYWORD = Regex("""\b(?:sub\s*-?\s*total|item\s*total)\b""", RegexOption.IGNORE_CASE)
    private val DISCOUNT_KEYWORD = Regex("""(?:^|\b)(?:discount|coupon|promo(?:\s*code)?|savings|cashback)(?:\b|$)|^(?:less|offer)\b""", RegexOption.IGNORE_CASE)
    private val TAX_KEYWORD = Regex("""\b(?:gst|cgst|sgst|igst|vat|hst|pst|qst|tva|mwst|iva|sales\s*tax|consumption\s*tax|tax)\b""", RegexOption.IGNORE_CASE)
    private val FEE_KEYWORD = Regex("""\b(?:service\s*charge|convenience\s*fee|platform\s*fee|admin\s*fee|handling\s*fee|packaging(?:\s*charge)?|late\s*fee|surcharge|delivery\s*fee)\b""", RegexOption.IGNORE_CASE)
    private val SERVICE_CHARGE_REGEX = Regex("""service\s*charge""", RegexOption.IGNORE_CASE)
    private val SENTENCE_SPLIT_REGEX = Regex("""(?<=[.!?])\s+|\r?\n+""")

    fun analyzeBillMath(
        rawText: String,
        rulepackVersion: String = ThreatSeedList.DEFAULT_RULEPACK_VERSION,
    ): AnalysisReport {
        val currency = Formatters.detectCurrencySymbol(rawText)
        val lines = rawText.lines().map { it.trim() }.filter { it.isNotEmpty() }.take(MAX_LINES)
        val findings = mutableListOf<FindingItem>()
        val items = mutableListOf<MathLineItem>()

        var printedTotalMinor: Long? = null
        var printedSubtotalMinor: Long? = null
        var discountMinor = 0L
        var taxMinor = 0L
        var feesMinor = 0L

        // Tier 2: orphan label lines (columnar OCR splits label/price onto
        // separate lines) are held one line and paired with a bare-amount line.
        var pendingLabel: String? = null
        var pendingLabelIdx = -1
        loop@ for ((idx, line) in lines.withIndex()) {
            if (line.length > 160) continue

            // Tier 2: "Item 2 x 210 = 420" table rows.
            val tableMatch = TABLE_ROW_REGEX.find(line)
            if (tableMatch != null) {
                val qty = tableMatch.groupValues[2].toIntOrNull() ?: 1
                val rate = Formatters.parseAmountToMinor(tableMatch.groupValues[3])
                val printedAmount = tableMatch.groupValues[4].takeIf { it.isNotBlank() }
                    ?.let { Formatters.parseAmountToMinor(it) }
                val amount = printedAmount ?: rate?.let { it * qty }
                val label = tableMatch.groupValues[1].trim().trimEnd('-', ':', '.', ' ', '\t')
                if (rate != null && amount != null && label.isNotEmpty() && qty in 1..999) {
                    if (printedAmount != null && abs(qty.toLong() * rate - amount) > 100L) {
                        findings.add(
                            FindingItem(
                                "LINE MATH OFF", "rule", RiskLevel.WARN,
                                "$label: $qty x rate does not equal printed line amount",
                                "Rate x quantity differs from the printed line total — verify this row.",
                            )
                        )
                    }
                    items.add(MathLineItem("item_${idx + 1}", label, qty, rate, amount, isFee = false, included = true))
                    pendingLabel = null
                    continue@loop
                }
            }

            val m = TRAILING_AMOUNT_REGEX.find(line)
            if (m == null) {
                // No trailing amount: possible orphan label for the next line.
                val candidate = line.trim().trimEnd('-', ':', '.', ' ', '\t')
                if (candidate.length in 3..80 && candidate.any { it.isLetter() }) {
                    pendingLabel = candidate
                    pendingLabelIdx = idx
                } else {
                    pendingLabel = null
                }
                continue@loop
            }
            val amountStr = m.groupValues[1]
            var amountMinor = Formatters.parseAmountToMinor(amountStr) ?: continue
            if (amountMinor == 0L) continue
            if (amountStr.trimStart().startsWith("-")) {
                amountMinor = -abs(amountMinor)
            }
            var labelRaw = line.substring(0, m.range.first).trimEnd('-', ':', '.', ' ', '\t')
            if (labelRaw.isEmpty()) {
                // Orphan amount: pair with the immediately preceding label line.
                val pending = pendingLabel
                if (pending != null && pendingLabelIdx == idx - 1) {
                    labelRaw = pending
                    pendingLabel = null
                } else {
                    continue
                }
            } else {
                pendingLabel = null
            }

            val qtyFront = QTY_FRONT_REGEX.find(labelRaw)
            val qtyBack = QTY_BACK_REGEX.find(labelRaw)
            val (qty, label) = when {
                qtyFront != null -> max(1, qtyFront.groupValues[1].toIntOrNull() ?: 1) to qtyFront.groupValues[2].trim()
                qtyBack != null -> max(1, qtyBack.groupValues[2].toIntOrNull() ?: 1) to qtyBack.groupValues[1].trim()
                else -> 1 to labelRaw
            }

            when {
                TOTAL_KEYWORD.containsMatchIn(label) && !SUBTOTAL_KEYWORD.containsMatchIn(label) -> {
                    printedTotalMinor = abs(amountMinor)
                }
                SUBTOTAL_KEYWORD.containsMatchIn(label) -> {
                    printedSubtotalMinor = abs(amountMinor)
                }
                DISCOUNT_KEYWORD.containsMatchIn(label) || amountMinor < 0 -> {
                    discountMinor += abs(amountMinor)
                }
                TAX_KEYWORD.containsMatchIn(label) -> {
                    taxMinor += amountMinor
                }
                FEE_KEYWORD.containsMatchIn(label) -> {
                    feesMinor += amountMinor
                    items.add(MathLineItem("item_${idx + 1}", label, 1, amountMinor, amountMinor, isFee = true, included = true))
                    val tag = if (SERVICE_CHARGE_REGEX.containsMatchIn(label)) "OPTIONAL FEE" else "EXTRA FEE"
                    findings.add(FindingItem(tag, "rule", RiskLevel.WARN, "$label (${Formatters.formatMinorCurrency(amountMinor, currency)})", "Review if optional or undisclosed — tap to toggle off below."))
                }
                else -> {
                    // Integer division matching the old Double rounding for
                    // non-negative amounts: (a + q/2) / q truncation.
                    val unitMinor = if (amountMinor >= 0L) {
                        (amountMinor + qty / 2L) / qty
                    } else {
                        -((-amountMinor + qty / 2L) / qty)
                    }
                    items.add(MathLineItem("item_${idx + 1}", label, qty, unitMinor, amountMinor, isFee = false, included = true))
                }
            }
        }

        val productItems = items.filter { !it.isFee }
        val computedItemsSubtotal = productItems.sumOf { it.totalMinor }
        val effectiveSubtotal = if (productItems.isNotEmpty()) computedItemsSubtotal else (printedSubtotalMinor ?: 0L)
        val expectedTotalMinor = max(0L, effectiveSubtotal + taxMinor + feesMinor - discountMinor)

        // Duplicate line check
        val dupGroups = productItems.groupBy { "${it.label.lowercase(Locale.ENGLISH)}::${it.totalMinor}" }
        dupGroups.values.filter { it.size > 1 }.forEach { group ->
            val first = group.first()
            findings.add(FindingItem("DUPLICATE LINE", "rule", RiskLevel.WARN, "Possible duplicate: \"${first.label}\" appears ${group.size}x", "Verify you weren't billed twice for ${Formatters.formatMinorCurrency(first.totalMinor, currency)}."))
        }

        if (productItems.isNotEmpty() && printedSubtotalMinor != null && abs(printedSubtotalMinor - computedItemsSubtotal) > 100L) {
            findings.add(
                FindingItem(
                    "SUBTOTAL OFF",
                    "rule",
                    RiskLevel.HIGH,
                    "Printed subtotal ${Formatters.formatMinorCurrency(printedSubtotalMinor, currency)} vs items ${Formatters.formatMinorCurrency(computedItemsSubtotal, currency)}",
                    "Items do not add up to the printed subtotal.",
                )
            )
        }

        if (effectiveSubtotal > 0L && taxMinor > 0L) {
            if (taxMinor * 1000L > 280L * effectiveSubtotal) {
                val taxPctRounded = ((taxMinor * 100L + effectiveSubtotal / 2L) / effectiveSubtotal).toInt()
                findings.add(FindingItem("HIGH TAX %", "rule", RiskLevel.WARN, "Tax rate looks high ($taxPctRounded%)", "Verify GST/VAT slab applied."))
            }
        }

        val discrepancyMinor = printedTotalMinor?.let { it - expectedTotalMinor }
        if (discrepancyMinor != null && abs(discrepancyMinor) > 100L) {
            if (discrepancyMinor > 0L) {
                findings.add(0, FindingItem("OVERCHARGE", "rule", RiskLevel.HIGH, "Billed ${Formatters.formatMinorCurrency(discrepancyMinor, currency)} MORE than item sum", "Printed total ${Formatters.formatMinorCurrency(printedTotalMinor, currency)} vs calculated ${Formatters.formatMinorCurrency(expectedTotalMinor, currency)}."))
            } else {
                findings.add(0, FindingItem("MATH MISMATCH", "rule", RiskLevel.WARN, "Printed total differs by ${Formatters.formatMinorCurrency(abs(discrepancyMinor), currency)}", "Calculated ${Formatters.formatMinorCurrency(expectedTotalMinor, currency)}."))
            }
        }

        if (findings.isEmpty()) {
            val noLines = productItems.isEmpty()
            findings.add(
                FindingItem(
                    if (noLines) "NEED CLEARER LINES" else "MATH VERIFIED",
                    "rule",
                    RiskLevel.LOW,
                    if (noLines) "Could not detect itemized prices" else "Line-item math and total match cleanly",
                    if (noLines) "Include prices at line ends (e.g. Coffee 180)." else "Expected total ${Formatters.formatMinorCurrency(expectedTotalMinor, currency)}.",
                )
            )
        }

        val hasHigh = findings.any { it.severity == RiskLevel.HIGH }
        val hasWarn = findings.any { it.severity == RiskLevel.WARN }
        val riskLevel = when {
            hasHigh -> RiskLevel.HIGH
            hasWarn -> RiskLevel.WARN
            else -> RiskLevel.LOW
        }
        val detScore = when (riskLevel) {
            RiskLevel.HIGH -> 84
            RiskLevel.WARN -> 46
            RiskLevel.LOW -> 8
        }
        val mlScore = ((MlClassifier.classify(rawText).probs[MlClass.BILL] ?: 0.5) * 100.0).roundToInt()

        val headline = when {
            discrepancyMinor != null && discrepancyMinor > 100L -> "Possible Overcharge — ${Formatters.formatMinorCurrency(discrepancyMinor, currency)} extra"
            feesMinor > 0L -> "Caution — Fees & charges total ${Formatters.formatMinorCurrency(feesMinor, currency)}"
            else -> "Bill math verified (${Formatters.formatMinorCurrency(expectedTotalMinor, currency)})"
        }

        return AnalysisReport(
            id = Formatters.newId(),
            kind = CheckKind.BILL_MATH,
            riskLevel = riskLevel,
            score = detScore,
            headline = headline,
            summary = findings.first().title,
            findings = findings,
            ensemble = EnsembleBreakdown(detScore, mlScore, "bill", detScore),
            urlXRay = emptyList(),
            mathSummary = BillMathSummary(
                currency = currency,
                itemsSubtotalMinor = effectiveSubtotal,
                taxMinor = taxMinor,
                feesMinor = feesMinor,
                discountMinor = discountMinor,
                expectedTotalMinor = expectedTotalMinor,
                printedTotalMinor = printedTotalMinor,
                discrepancyMinor = discrepancyMinor,
                items = items,
            ),
            rulepackVersion = rulepackVersion,
            analyzedAtUtc = Formatters.nowUtcIso(),
        )
    }
}

/**
 * Tier 2 arithmetic referee: picks the OCR variant whose bill math
 * reconciles best (printed subtotal/total match). Pure scoring over
 * [BillMathEngine] summaries — no model, no network. Ties keep the
 * first (preferred) variant.
 */
object OcrVariantChooser {

    /** Lower is better: 0 = perfect reconciliation. */
    fun score(summary: BillMathSummary?): Int {
        if (summary == null) return Int.MAX_VALUE
        val items = summary.items.count { !it.isFee }
        if (items == 0) return 1_000_000
        var score = 0
        val subtotalGap = summary.printedTotalMinor?.let { printed ->
            val implied = summary.expectedTotalMinor
            abs(printed - implied)
        } ?: 0L
        // Expected-total gap dominates; then reward item coverage.
        score += (subtotalGap / 100L).toInt().coerceAtMost(100_000)
        if (summary.printedTotalMinor != null && subtotalGap <= 100L) score -= 500
        score += maxOf(0, 8 - items) * 25
        return score
    }

    fun chooseBest(candidates: List<String>): String {
        if (candidates.isEmpty()) return ""
        var best = candidates.first()
        var bestScore = score(runCatching { BillMathEngine.analyzeBillMath(best).mathSummary }.getOrNull())
        for (candidate in candidates.drop(1)) {
            val s = score(runCatching { BillMathEngine.analyzeBillMath(candidate).mathSummary }.getOrNull())
            if (s < bestScore) {
                best = candidate
                bestScore = s
            }
        }
        return best
    }
}

object FinePrintEngine {
    private val SENTENCE_SPLIT_REGEX = Regex("""(?<=[.!?;\n])\s+|\n+""")

    private data class ClauseRule(
        val id: String,
        val tag: String,
        val severity: RiskLevel,
        val title: String,
        val detail: String,
        val question: String,
        val pattern: Regex,
        val negationGuard: Regex? = null,
    )

    private val CLAUSE_RULES = listOf(
        ClauseRule(
            id = "auto_renew",
            tag = "AUTO-RENEW TRAP",
            severity = RiskLevel.WARN,
            title = "Subscription/lease renews automatically",
            detail = "May charge the next billing cycle unless cancelled in advance.",
            question = "Can auto-renewal be disabled immediately after signup without losing access?",
            pattern = Regex("""\b(?:automatically\s+renew|auto[- ]?renew(?:s|al)?)\b""", RegexOption.IGNORE_CASE),
            negationGuard = Regex("""\b(?:does\s+not|will\s+not|no)\s+auto[- ]?renew""", RegexOption.IGNORE_CASE),
        ),
        ClauseRule(
            id = "notice_window",
            tag = "ADVANCE NOTICE",
            severity = RiskLevel.WARN,
            title = "Strict advance cancellation notice required",
            detail = "Missing the notice window can lock in extra fees/rent.",
            question = "What happens if cancellation notice is given slightly after the notice window?",
            pattern = Regex("""\b(?:cancel(?:led)?|notice)\b.{0,35}\b\d{1,3}\s*days?\s*(?:prior|before|in\s+advance)\b""", RegexOption.IGNORE_CASE),
        ),
        ClauseRule(
            id = "non_refundable",
            tag = "NO REFUNDS",
            severity = RiskLevel.WARN,
            title = "Non-refundable fees / no pro-rata refund",
            detail = "You forfeit unused months/fees if you leave early.",
            question = "Is a pro-rata refund available if service is disrupted or cancelled early?",
            pattern = Regex("""\b(?:non[- ]?refundable|no\s+refunds?|waives?\s+all\s+pro[- ]?rata\s+refunds?)\b""", RegexOption.IGNORE_CASE),
        ),
        ClauseRule(
            id = "lock_in",
            tag = "LOCK-IN / EXIT FEE",
            severity = RiskLevel.HIGH,
            title = "Early termination fee or mandatory lock-in",
            detail = "Exiting early triggers penalty charges or remaining term balance.",
            question = "Can the early termination penalty / lock-in clause be removed or capped?",
            pattern = Regex("""\b(?:early\s+termination\s+fee|lock[- ]?in\s+period|minimum\s+commitment|liquidated\s+damages)\b""", RegexOption.IGNORE_CASE),
        ),
        ClauseRule(
            id = "unilateral",
            tag = "ONE-SIDED CHANGES",
            severity = RiskLevel.WARN,
            title = "Provider can change terms/fees unilaterally",
            detail = "Allows price hikes or rule changes without consent.",
            question = "Will fee changes require at least 30 days' written opt-out notice?",
            pattern = Regex("""\b(?:at\s+(?:our|its)\s+sole\s+discretion|without\s+prior\s+notice|modify\s+(?:fees|terms)\s+at\s+any\s+time)\b""", RegexOption.IGNORE_CASE),
        ),
        ClauseRule(
            id = "deposit_trap",
            tag = "DEPOSIT DEDUCTION",
            severity = RiskLevel.HIGH,
            title = "Security deposit forfeiture or landlord deductions",
            detail = "Watch painting deductions, deposit forfeiture, or unannounced entry.",
            question = "Will standard wear-and-tear painting deductions be excluded from my security deposit?",
            pattern = Regex("""\b(?:forfeit\s+(?:the\s+)?security\s+deposit|deduct\s+painting|enter\s+(?:the\s+premises\s+)?without\s+notice)\b""", RegexOption.IGNORE_CASE),
        ),
        ClauseRule(
            id = "arbitration",
            tag = "LEGAL WAIVER",
            severity = RiskLevel.WARN,
            title = "Mandatory arbitration / rights waiver",
            detail = "Limits consumer court recourse and shifts legal indemnity.",
            question = "Can mutual liability and consumer forum rights be preserved?",
            pattern = Regex("""\b(?:binding\s+arbitration|waive\s+(?:your\s+)?right\s+to|indemnify\s+and\s+hold\s+harmless)\b""", RegexOption.IGNORE_CASE),
        ),
    )

    fun analyzeFinePrint(
        rawText: String,
        rulepackVersion: String = ThreatSeedList.DEFAULT_RULEPACK_VERSION,
    ): AnalysisReport {
        val text = rawText.trim().take(40_000)
        val sentences = text.split(SENTENCE_SPLIT_REGEX)
            .map { it.trim() }
            .filter { it.length >= 9 }
            .take(400)

        val findings = mutableListOf<FindingItem>()
        val matchedIds = hashSetOf<String>()
        val questions = mutableListOf<String>()

        for (sentence in sentences) {
            for (rule in CLAUSE_RULES) {
                if (rule.id in matchedIds) continue
                if (rule.pattern.containsMatchIn(sentence)) {
                    if (rule.negationGuard != null && rule.negationGuard.containsMatchIn(sentence)) continue
                    matchedIds.add(rule.id)
                    findings.add(FindingItem(rule.tag, "rule", rule.severity, rule.title, rule.detail, sentence.take(220)))
                    if (questions.size < 3) questions.add(rule.question)
                }
            }
        }

        val ml = MlClassifier.classify(text)
        val mlScore = ml.trapRiskScore
        if (mlScore >= 55 && ml.topFeatures.isNotEmpty()) {
            findings.add(FindingItem("ML CLAUSE PATTERN", "ml", if (mlScore >= 75) RiskLevel.HIGH else RiskLevel.WARN, "Dense trap/lock-in phrasing detected", "Key tokens: ${ml.topFeatures.joinToString(", ")}"))
        }

        val deadlineHints = RadarEngine.extractDeadlineHints(text)
        val hasHigh = findings.any { it.severity == RiskLevel.HIGH }
        val detScore = when {
            hasHigh -> 78
            findings.isNotEmpty() -> 48
            else -> 8
        }
        val finalScore = min(100, (detScore * 0.72 + mlScore * 0.28).roundToInt())
        val riskLevel = when {
            hasHigh || finalScore >= 58 -> RiskLevel.HIGH
            findings.isNotEmpty() || finalScore >= 32 -> RiskLevel.WARN
            else -> RiskLevel.LOW
        }

        if (findings.isEmpty()) {
            findings.add(FindingItem("NO OBVIOUS TRAPS", "rule", RiskLevel.LOW, "No classic lock-in, deposit forfeiture, or auto-renew traps found", "Read payment terms carefully before signing."))
        }

        val suggestedReply = if (questions.isNotEmpty()) {
            "Before I sign, could you clarify:\n" + questions.joinToString("\n") { "• $it" }
        } else null

        val headline = when (riskLevel) {
            RiskLevel.HIGH -> "High-impact fine print — ${findings.count { it.severity != RiskLevel.LOW }} clause trap${if (findings.count { it.severity != RiskLevel.LOW } == 1) "" else "s"}"
            RiskLevel.WARN -> "Caution — ${findings.count { it.severity != RiskLevel.LOW }} clause${if (findings.count { it.severity != RiskLevel.LOW } == 1) "" else "s"} to verify"
            RiskLevel.LOW -> "Clean terms — zero classic trap clauses"
        }

        return AnalysisReport(
            id = Formatters.newId(),
            kind = CheckKind.FINE_PRINT,
            riskLevel = riskLevel,
            score = finalScore,
            headline = headline,
            summary = findings.first().title,
            findings = findings,
            ensemble = EnsembleBreakdown(detScore, mlScore, "trap", finalScore),
            urlXRay = emptyList(),
            suggestedReply = suggestedReply,
            deadlineHints = deadlineHints,
            rulepackVersion = rulepackVersion,
            analyzedAtUtc = Formatters.nowUtcIso(),
        )
    }
}

object CareEngine {
    private data class RxPattern(val regex: Regex, val code: String, val meaning: String)
    private val RX_SHORTHAND = listOf(
        RxPattern(Regex("""\bOD\b"""), "OD", "Take ONCE daily"),
        RxPattern(Regex("""\b(?:BD|BID)\b""", RegexOption.IGNORE_CASE), "BD / BID", "Take TWICE daily (e.g. morning & night)"),
        RxPattern(Regex("""\b(?:TDS|TID)\b""", RegexOption.IGNORE_CASE), "TDS / TID", "Take 3 TIMES daily (about every 8 hrs)"),
        RxPattern(Regex("""\bQID\b""", RegexOption.IGNORE_CASE), "QID", "Take 4 TIMES daily"),
        RxPattern(Regex("""\bHS\b"""), "HS", "Take at BEDTIME"),
        RxPattern(Regex("""\b(?:SOS|PRN)\b""", RegexOption.IGNORE_CASE), "SOS / PRN", "Take ONLY when symptoms occur (as needed)"),
        RxPattern(Regex("""\bAC\b"""), "AC", "Take BEFORE meals"),
        RxPattern(Regex("""\bPC\b"""), "PC", "Take AFTER meals"),
        RxPattern(Regex("""\bSTAT\b""", RegexOption.IGNORE_CASE), "STAT", "Take IMMEDIATELY as first urgent dose"),
        RxPattern(Regex("""\bBBF\b""", RegexOption.IGNORE_CASE), "BBF", "Take BEFORE breakfast (empty stomach)"),
    )

    private val LAB_MARKERS = listOf(
        Regex("""\bhba1c\b""", RegexOption.IGNORE_CASE) to "HbA1c (3-Month Sugar Avg)",
        Regex("""\btsh\b""", RegexOption.IGNORE_CASE) to "TSH (Thyroid Screen)",
        Regex("""\bcreatinine\b|\begfr\b""", RegexOption.IGNORE_CASE) to "Creatinine / eGFR (Kidney Filtration)",
        Regex("""\b(?:hemoglobin|hb\b|cbc)\b""", RegexOption.IGNORE_CASE) to "Hemoglobin / CBC",
        Regex("""\b(?:ldl|triglycerides|cholesterol|lipid)\b""", RegexOption.IGNORE_CASE) to "Lipid Profile (Cholesterol / LDL)",
        Regex("""\bvitamin\s*d|25[-\s]?oh\b|\bb12\b""", RegexOption.IGNORE_CASE) to "Vitamin D / B12",
    )

    private val DOSE_LINE_REGEX = Regex("""\b\d+(?:\.\d+)?\s*(?:mg|mcg|ml|iu|tab|caps?)\b""", RegexOption.IGNORE_CASE)
    private val CAUTION_REGEX = Regex("""\b(?:sos|steroid|antibiotic|insulin|warfarin|blood\s+thinner)\b""", RegexOption.IGNORE_CASE)
    private val REFILL_REGEX = Regex("""\b(?:refill|course|supply|continue|follow[- ]?up|review|next\s+visit)\s*(?:for|in|after)?\s*(\d{1,3})\s*(days?|weeks?|months?)\b""", RegexOption.IGNORE_CASE)
    private val FOLLOW_UP_HINT_REGEX = Regex("""follow[- ]?up|review|visit""", RegexOption.IGNORE_CASE)

    fun analyzeCareDocument(
        rawText: String,
        rulepackVersion: String = ThreatSeedList.DEFAULT_RULEPACK_VERSION,
    ): AnalysisReport {
        val text = rawText.trim().take(25_000)
        val lines = text.lines().map { it.trim() }.filter { it.isNotEmpty() }

        val decoded = mutableListOf<CareDecodedItem>()
        for (rx in RX_SHORTHAND) {
            val hitLine = lines.firstOrNull { rx.regex.containsMatchIn(it) }
            if (hitLine != null) {
                decoded.add(CareDecodedItem(rx.code, rx.meaning, hitLine.take(72)))
            }
        }

        val labs = mutableListOf<LabHighlight>()
        for ((pat, label) in LAB_MARKERS) {
            val hitLine = lines.firstOrNull { pat.containsMatchIn(it) }
            if (hitLine != null) {
                labs.add(LabHighlight(label, hitLine.take(72)))
            }
        }

        val doseCount = lines.count { DOSE_LINE_REGEX.containsMatchIn(it) }
        val role = when {
            labs.isNotEmpty() && decoded.isEmpty() -> CareDocRole.LAB_REPORT
            decoded.isNotEmpty() || doseCount > 0 || Regex("""\brx\b""", RegexOption.IGNORE_CASE).containsMatchIn(text) -> CareDocRole.PRESCRIPTION
            else -> CareDocRole.CARE_NOTE
        }

        val findings = mutableListOf<FindingItem>()
        if (decoded.isNotEmpty()) {
            findings.add(FindingItem("RX DECODED", "rule", RiskLevel.LOW, "Decoded ${decoded.size} prescription shorthand code${if (decoded.size == 1) "" else "s"}", decoded.joinToString(" · ") { "${it.code}: ${it.meaning}" }))
        }
        if (labs.isNotEmpty()) {
            findings.add(FindingItem("LAB MARKERS", "rule", RiskLevel.LOW, "Detected ${labs.size} key lab marker${if (labs.size == 1) "" else "s"}", labs.joinToString(", ") { it.marker }))
        }

        val hasCaution = CAUTION_REGEX.containsMatchIn(text)
        val questions = mutableListOf<String>()
        if (hasCaution) {
            findings.add(FindingItem("CARE CAUTION", "rule", RiskLevel.WARN, "Contains high-precision medicine / SOS instruction", "Do not skip doses or alter steroid/antibiotic/anticoagulant courses without doctor guidance."))
            questions.add("Are there food interactions or stopping rules I should watch for with this dose?")
        }
        if (labs.isNotEmpty()) questions.add("Which lab values need follow-up testing and when?")
        if (decoded.isNotEmpty()) questions.add("Which doses must be strictly spaced before/after food?")
        if (questions.isEmpty()) questions.add("When should my next follow-up or refill happen?")

        val deadlineHints = mutableListOf<ExtractedDeadlineHint>()
        REFILL_REGEX.find(text)?.let { m ->
            val qty = m.groupValues[1].toIntOrNull() ?: 0
            val unit = m.groupValues[2].lowercase(Locale.ENGLISH)
            val days = when {
                unit.startsWith("week") -> qty * 7
                unit.startsWith("month") -> qty * 30
                else -> qty
            }
            if (days in 1..365) {
                val earlyDays = max(1, days - 2).toLong()
                val dueIso = LocalDate.now(ZoneOffset.UTC).plusDays(earlyDays).atTime(9, 0).toInstant(ZoneOffset.UTC).toString()
                val isFollowUp = FOLLOW_UP_HINT_REGEX.containsMatchIn(m.groupValues[0])
                deadlineHints.add(
                    ExtractedDeadlineHint(
                        deadlineType = DeadlineType.REFILL,
                        title = if (isFollowUp) "Doctor Follow-Up / Review" else "Medicine Refill Due ($qty $unit)",
                        merchant = "Pharmacy / Clinic",
                        dueAtUtc = dueIso,
                        highConfidence = true,
                    )
                )
                findings.add(FindingItem("REFILL / VISIT RADAR", "rule", RiskLevel.WARN, deadlineHints.first().title, "Reminder set ~2 days early (${Formatters.formatShortDate(dueIso)})."))
            }
        }

        if (findings.isEmpty()) {
            findings.add(FindingItem("CARE NOTE READY", "rule", RiskLevel.LOW, "Care note saved cleanly for reference", "Keep medication questions handy before visiting."))
        }

        val score = if (hasCaution) 35 else 10
        val riskLevel = if (hasCaution) RiskLevel.WARN else RiskLevel.LOW
        val careSummary = CareSummary(
            documentRole = role,
            decodedInstructions = decoded,
            labHighlights = labs,
            doctorQuestions = questions.distinct().take(4),
            disclaimer = "Guide only: Always confirm doses and timing with your doctor or pharmacist.",
        )

        return AnalysisReport(
            id = Formatters.newId(),
            kind = CheckKind.CARE,
            riskLevel = riskLevel,
            score = score,
            headline = if (role == CareDocRole.LAB_REPORT) "Lab Summary — ${labs.size} marker${if (labs.size == 1) "" else "s"} spotted" else "Rx Schedule Decoded (${decoded.size} cue${if (decoded.size == 1) "" else "s"})",
            summary = findings.first().title,
            findings = findings,
            ensemble = EnsembleBreakdown(score, 10, "Care Document", if (hasCaution) 30 else 10),
            urlXRay = emptyList(),
            careSummary = careSummary,
            deadlineHints = deadlineHints,
            rulepackVersion = rulepackVersion,
            analyzedAtUtc = Formatters.nowUtcIso(),
        )
    }
}
