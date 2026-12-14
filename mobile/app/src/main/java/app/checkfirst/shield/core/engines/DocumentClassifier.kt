package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.CheckKind
import app.checkfirst.shield.core.domain.DocType
import java.util.Locale

/** Coarse content kind used BEFORE engine routing / filing. */
enum class DetectedContentKind {
    BILL_OR_RECEIPT,
    TICKET,
    CONTRACT_OR_TERMS,
    PRESCRIPTION_OR_CARE,
    SCAM_OR_MESSAGE,
    EVENT_OR_POSTER,
    UNKNOWN,
}

enum class ClassificationConfidence {
    HIGH,
    MEDIUM,
    LOW,
}

/**
 * One human-readable reason a classifier chose a kind.
 * [evidence] is the exact snippet/keyword that fired, so the UI can show
 * "why this verdict" instead of a black-box label.
 */
data class ClassificationEvidence(
    val label: String,
    val evidence: String,
    val weight: Int,
)

data class DocumentClassification(
    val kind: DetectedContentKind,
    val confidence: ClassificationConfidence,
    val evidence: List<ClassificationEvidence>,
    val priceLineCount: Int = 0,
    val billTotalCueCount: Int = 0,
    val itemLineCount: Int = 0,
) {
    val isBillLike: Boolean get() = kind == DetectedContentKind.BILL_OR_RECEIPT
    val isConfident: Boolean get() = confidence != ClassificationConfidence.LOW
    val needsReview: Boolean get() = confidence == ClassificationConfidence.LOW || kind == DetectedContentKind.UNKNOWN

    fun toDocType(): DocType = when (kind) {
        DetectedContentKind.BILL_OR_RECEIPT -> DocType.RECEIPT
        DetectedContentKind.TICKET -> DocType.TICKET
        DetectedContentKind.CONTRACT_OR_TERMS -> DocType.CONTRACT
        DetectedContentKind.PRESCRIPTION_OR_CARE -> DocType.OTHER
        DetectedContentKind.EVENT_OR_POSTER -> DocType.OTHER
        DetectedContentKind.SCAM_OR_MESSAGE -> DocType.MESSAGE
        DetectedContentKind.UNKNOWN -> DocType.OTHER
    }

    /** Engine/mode label shown in Scan Result. UNKNOWN routes to SCAM scoring only. */
    fun toCheckKind(): CheckKind = when (kind) {
        DetectedContentKind.BILL_OR_RECEIPT -> CheckKind.BILL_MATH
        DetectedContentKind.TICKET -> CheckKind.BILL_MATH
        DetectedContentKind.CONTRACT_OR_TERMS -> CheckKind.FINE_PRINT
        DetectedContentKind.PRESCRIPTION_OR_CARE -> CheckKind.CARE
        DetectedContentKind.EVENT_OR_POSTER -> CheckKind.SCAM
        DetectedContentKind.SCAM_OR_MESSAGE -> CheckKind.SCAM
        DetectedContentKind.UNKNOWN -> CheckKind.SCAM
    }
}


/**
 * Deterministic, explainable document classifier (no LLM, no network).
 *
 * The old router treated ">=3 lines ending in a number" as a bill, so event
 * posters with prices/dates were misclassified as bills. This classifier
 * requires convergent evidence:
 *  - a bill needs a total/subtotal/tax/invoice cue AND item-like lines
 *  - event/poster cues (venue, date/time, "join us", speakers) veto bill routing
 *  - tickets need PNR/booking/seat/flight evidence
 *  - low evidence => UNKNOWN + LOW confidence => "needs review", never guessed
 */
object DocumentClassifier {

    // Tier 2: tolerate OCR digit confusions in trailing price tokens
    // (O→0, l/I→1, S→5, B→8, Z→2) so noisy bills still count as price lines.
    private val PRICE_LINE = Regex("""(-?\s*[₹$€£]?\s*[0-9OolISBZ][0-9OolISBZ.,]*)\s*$""")
    private val BILL_TOTAL_CUE = Regex(
        """\b(?:grand\s*total|total\s*(?:payable|paid|amount|due)?|amount\s*payable|balance\s*due|net\s*payable|sub\s*-?\s*total|invoice\s*(?:no|number|#)?|bill\s*(?:no|number|#)|tax\s*invoice|gstin)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val BILL_TAX_CUE = Regex("""\b(?:cgst|sgst|igst|gst|vat|service\s*charge)\b""", RegexOption.IGNORE_CASE)
    private val INVOICE_WORD = Regex("""\b(?:invoice|receipt)\b""", RegexOption.IGNORE_CASE)
    private val QUANTITY_LINE = Regex("""\b\d+\s*[x×]\b""", RegexOption.IGNORE_CASE)

    private val TICKET_CUE = Regex(
        """\b(?:pnr|booking\s*id|boarding\s*pass|flight|train|coach|seat\s*\d+|departure|arrival|ticket\s*(?:no|#{0,1}\s*\d)|e-?ticket)\b""",
        RegexOption.IGNORE_CASE,
    )

    private val EVENT_CUE = Regex(
        """\b(?:event|poster|webinar|workshop|conference|seminar|summit|meetup|fest(?:ival)?|concert|show|exhibition|rsvp|register\s*(?:now|today|here)?|join\s+us|speaker|agenda|venue|organized\s+by|hosted\s+by|doors\s+open)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val EVENT_PRICE_CUE = Regex(
        """\b(?:early\s+bird|student\s+(?:pass|ticket|price)|general\s+(?:pass|admission|ticket)|vip\s+pass|online\s+session|entry\s+fee|registration\s+fee)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val DATE_CUE = Regex(
        """\b(?:\d{1,2}\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*\d{0,4}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})\b""",
        RegexOption.IGNORE_CASE,
    )
    private val TIME_CUE = Regex("""\b\d{1,2}:\d{2}\s*(?:am|pm)?\b""", RegexOption.IGNORE_CASE)

    private val SCAM_CUE = Regex(
        """(?:https?|upi|intent)://|www\.|\b(?:otp|kyc|cvv|suspended|blocked|claim\s+prize|customs\s+fee|anydesk|teamviewer|quicksupport|rustdesk|trai|digital\s+arrest|customer\s*care)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val SCAM_LURE = Regex(
        """\b(?:blocked\s+in|account\s+will\s+be\s+(?:blocked|suspended)|verify\s+(?:kyc|pan|otp)|share\s+(?:your\s+)?otp|claim\s+(?:your\s+)?(?:prize|reward)|won\s+(?:a\s+)?lottery|customs\s+fee\s+to\s+release|digital\s+arrest)\b""",
        RegexOption.IGNORE_CASE,
    )

    private val FINE_PRINT_CUE = Regex(
        """\b(?:auto[- ]?renew|non[- ]?refundable|lock[- ]?in|sole\s+discretion|arbitration|security\s+deposit|terms\s+and\s+conditions|unless\s+cancelled|early\s+termination\s+fee|liquidated\s+damages)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val LEGAL_CUE = Regex(
        """\b(?:agreement|contract|lease|membership\s+terms|this\s+agreement|party\s+hereby|jurisdiction|governing\s+law)\b""",
        RegexOption.IGNORE_CASE,
    )

    private val CARE_CUE_CI = Regex(
        """\b(?:rx|prescription|tab\.?|tablet|capsule|syrup|dosage|mg|mcg|hba1c|tsh|creatinine|hemoglobin|ldl|cholesterol|vitamin\s*d|refill|bd|tds|bid|tid)\b|\b\d+\s*(?:mg|mcg)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val CARE_CUE_CS = Regex("""\b(?:OD|HS|AC|PC)\b""")

    // Hoisted patterns (were Regex(...) compiled per snippet/classify call).
    private val WHITESPACE_REGEX = Regex("""\s+""")
    private val TOTALISH_LINE_REGEX = Regex(
        """\b(?:grand\s*total|total|subtotal|amount\s*payable|balance\s*due|cgst|sgst|igst|gst|tax|discount|coupon|service\s*charge)\b""",
        RegexOption.IGNORE_CASE,
    )

    private fun snippet(text: String, match: MatchResult?, maxLen: Int = 72): String {
        if (match == null) return ""
        val start = match.range.first.coerceAtLeast(0)
        val end = (match.range.last + 1).coerceAtMost(text.length)
        val raw = text.substring(start, end).replace(WHITESPACE_REGEX, " ").trim()
        return if (raw.length > maxLen) raw.take(maxLen - 1) + "…" else raw
    }



    fun classify(rawText: String): DocumentClassification {
        val text = rawText.trim().take(40_000)
        if (text.isEmpty()) {
            return DocumentClassification(DetectedContentKind.UNKNOWN, ClassificationConfidence.LOW, emptyList())
        }

        val lines = text.lines().map { it.trim() }.filter { it.isNotEmpty() }
        val priceLines = lines.filter { PRICE_LINE.containsMatchIn(it) }
        val priceLineCount = priceLines.size

        val itemLines = priceLines.filter { !TOTALISH_LINE_REGEX.containsMatchIn(it) }
        val qtyLines = lines.count { QUANTITY_LINE.containsMatchIn(it) }
        val itemLineCount = itemLines.size + qtyLines

        // Bounded match capture: counts stay exact (they are stored on the
        // result and gate confidence), but only the first match of each cue
        // is retained for evidence. A "total total total..." payload no
        // longer materializes a MatchResult list per cue.
        var billTotalCueCount = 0
        var firstBillTotalMatch: MatchResult? = null
        for (m in BILL_TOTAL_CUE.findAll(text)) {
            billTotalCueCount++
            if (firstBillTotalMatch == null) firstBillTotalMatch = m
        }
        var billTaxMatchCount = 0
        var firstBillTaxMatch: MatchResult? = null
        for (m in BILL_TAX_CUE.findAll(text)) {
            billTaxMatchCount++
            if (firstBillTaxMatch == null) firstBillTaxMatch = m
        }

        val scam = SCAM_CUE.find(text)
        val lure = SCAM_LURE.find(text)
        val ticket = TICKET_CUE.find(text)
        val event = EVENT_CUE.find(text)
        val eventPrice = EVENT_PRICE_CUE.find(text)
        val fine = FINE_PRINT_CUE.find(text)
        val legal = LEGAL_CUE.find(text)
        // Care cues: exact count preserved (evidence weight uses it), only
        // the first match of each list retained for the snippet.
        var careCiCount = 0
        var firstCareCi: MatchResult? = null
        for (m in CARE_CUE_CI.findAll(text)) {
            careCiCount++
            if (firstCareCi == null) firstCareCi = m
        }
        var careCsCount = 0
        var firstCareCs: MatchResult? = null
        for (m in CARE_CUE_CS.findAll(text)) {
            careCsCount++
            if (firstCareCs == null) firstCareCs = m
        }
        val careCount = careCiCount + careCsCount
        val dateCue = DATE_CUE.find(text)
        val timeCue = TIME_CUE.find(text)

        val evidence = mutableListOf<ClassificationEvidence>()

        // Strong scams always win: credential bait / bad links are never bills.
        if (lure != null || scam != null) {
            lure?.let { evidence += ClassificationEvidence("Scam lure", snippet(text, it), 5) }
            scam?.let { evidence += ClassificationEvidence("Link / credential bait", snippet(text, it), 4) }
            return DocumentClassification(
                DetectedContentKind.SCAM_OR_MESSAGE,
                if (lure != null) ClassificationConfidence.HIGH else ClassificationConfidence.MEDIUM,
                evidence,
                priceLineCount,
                billTotalCueCount,
                itemLineCount,
            )
        }

        // Care: needs at least 2 cues (a single "mg" in marketing copy must not win).
        if (careCount >= 2) {
            evidence += ClassificationEvidence(
                "Prescription / care cues ($careCount)",
                snippet(text, firstCareCi ?: firstCareCs),
                3 + careCount,
            )
            return DocumentClassification(
                DetectedContentKind.PRESCRIPTION_OR_CARE,
                if (careCount >= 3) ClassificationConfidence.HIGH else ClassificationConfidence.MEDIUM,
                evidence,
                priceLineCount,
                billTotalCueCount,
                itemLineCount,
            )
        }

        // Tickets: PNR/booking/flight evidence beats generic price lines.
        if (ticket != null) {
            evidence += ClassificationEvidence("Ticket / booking cue", snippet(text, ticket), 4)
            if (priceLineCount > 0) {
                evidence += ClassificationEvidence("Fare / price line", priceLines.firstOrNull().orEmpty(), 1)
            }
            return DocumentClassification(
                DetectedContentKind.TICKET,
                ClassificationConfidence.HIGH,
                evidence,
                priceLineCount,
                billTotalCueCount,
                itemLineCount,
            )
        }

        // Event/poster veto: event language + date/time, or pass-pricing language.
        // This is the user-reported bug: posters show prices like "Early Bird 499".
        if ((event != null || eventPrice != null) && (dateCue != null || timeCue != null || eventPrice != null)) {
            event?.let { evidence += ClassificationEvidence("Event cue", snippet(text, it), 3) }
            eventPrice?.let { evidence += ClassificationEvidence("Pass / entry pricing", snippet(text, it), 3) }
            dateCue?.let { evidence += ClassificationEvidence("Event date", snippet(text, it), 2) }
            timeCue?.let { evidence += ClassificationEvidence("Event time", snippet(text, it), 2) }
            return DocumentClassification(
                DetectedContentKind.EVENT_OR_POSTER,
                if (event != null && (dateCue != null || timeCue != null)) ClassificationConfidence.HIGH else ClassificationConfidence.MEDIUM,
                evidence,
                priceLineCount,
                billTotalCueCount,
                itemLineCount,
            )
        }

        // Bill gate (the accuracy fix): require a total/tax/invoice cue AND
        // at least 2 item-like lines. Prices alone are NOT a bill.
        val invoiceWord = INVOICE_WORD.find(text)
        val billGate = (billTotalCueCount >= 1 || billTaxMatchCount >= 1 || invoiceWord != null) && itemLineCount >= 2
        if (billGate) {
            firstBillTotalMatch?.let {
                evidence += ClassificationEvidence("Bill total cue", snippet(text, it), 4)
            } ?: firstBillTaxMatch?.let {
                evidence += ClassificationEvidence("Tax cue", snippet(text, it), 3)
            } ?: invoiceWord?.let {
                evidence += ClassificationEvidence("Invoice / receipt cue", snippet(text, it), 3)
            }
            evidence += ClassificationEvidence("Item lines ($itemLineCount)", itemLines.firstOrNull().orEmpty(), 3)
            val conf = if (billTotalCueCount >= 1 && itemLineCount >= 3) {
                ClassificationConfidence.HIGH
            } else {
                ClassificationConfidence.MEDIUM
            }
            return DocumentClassification(
                DetectedContentKind.BILL_OR_RECEIPT,
                conf,
                evidence,
                priceLineCount,
                billTotalCueCount,
                itemLineCount,
            )
        }

        // Fine print / contracts.
        if (fine != null || legal != null) {
            fine?.let { evidence += ClassificationEvidence("Trap / renewal clause", snippet(text, it), 4) }
            legal?.let { evidence += ClassificationEvidence("Legal document cue", snippet(text, it), 3) }
            return DocumentClassification(
                DetectedContentKind.CONTRACT_OR_TERMS,
                if (fine != null && legal != null) ClassificationConfidence.HIGH else ClassificationConfidence.MEDIUM,
                evidence,
                priceLineCount,
                billTotalCueCount,
                itemLineCount,
            )
        }
        // Long unstructured text is more likely terms than a scam message,
        // but only as a low-confidence route — never auto-filed as a bill.
        if (text.length > 260) {
            evidence += ClassificationEvidence(
                "Long-form text (${text.length} chars)",
                text.take(72).replace(WHITESPACE_REGEX, " "),
                1,
            )
            return DocumentClassification(
                DetectedContentKind.CONTRACT_OR_TERMS,
                ClassificationConfidence.LOW,
                evidence,
                priceLineCount,
                billTotalCueCount,
                itemLineCount,
            )
        }

        // Price-only fallback kept ONLY when there is no competing evidence
        // at all and at least 3 price lines, but explicitly LOW confidence.
        if (priceLineCount >= 3 && event == null && ticket == null && fine == null && careCount == 0) {
            evidence += ClassificationEvidence(
                "Price lines ($priceLineCount) — no total cue",
                priceLines.firstOrNull().orEmpty(),
                1,
            )
            return DocumentClassification(
                DetectedContentKind.BILL_OR_RECEIPT,
                ClassificationConfidence.LOW,
                evidence,
                priceLineCount,
                billTotalCueCount,
                itemLineCount,
            )
        }

        // Not enough evidence: say so instead of guessing.
        if (priceLineCount > 0) {
            evidence += ClassificationEvidence(
                "Price lines ($priceLineCount) but no bill total",
                priceLines.firstOrNull().orEmpty(),
                1,
            )
        } else {
            evidence += ClassificationEvidence(
                "No strong document cues",
                text.take(72).replace(WHITESPACE_REGEX, " "),
                1,
            )
        }
        return DocumentClassification(
            DetectedContentKind.UNKNOWN,
            ClassificationConfidence.LOW,
            evidence,
            priceLineCount,
            billTotalCueCount,
            itemLineCount,
        )
    }

    fun friendlyLabel(classification: DocumentClassification): String = when (classification.kind) {
        DetectedContentKind.BILL_OR_RECEIPT -> "Bill / Receipt"
        DetectedContentKind.TICKET -> "Ticket / Booking"
        DetectedContentKind.CONTRACT_OR_TERMS -> "Terms / Contract"
        DetectedContentKind.PRESCRIPTION_OR_CARE -> "Prescription / Care"
        DetectedContentKind.EVENT_OR_POSTER -> "Event / Poster"
        DetectedContentKind.SCAM_OR_MESSAGE -> "Message / Link Check"
        DetectedContentKind.UNKNOWN -> "Unknown — needs review"
    }

    fun confidenceLabel(classification: DocumentClassification): String = when (classification.confidence) {
        ClassificationConfidence.HIGH -> "High confidence"
        ClassificationConfidence.MEDIUM -> "Medium confidence"
        ClassificationConfidence.LOW -> "Low confidence — review extracted text"
    }

    fun kindKey(classification: DocumentClassification): String =
        classification.kind.name.lowercase(Locale.ENGLISH)
}
