package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.AnalysisReport
import app.checkfirst.shield.core.domain.CheckKind
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DeadlineStatus
import app.checkfirst.shield.core.domain.DocType
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.utils.Formatters

data class AutoFileDecision(
    val shouldSaveDocument: Boolean,
    val shouldTrackDeadlines: Boolean,
    val docType: DocType,
    val title: String,
    val merchant: String? = null,
    val classification: DocumentClassification? = null,
    val needsReview: Boolean = false,
    val reviewReason: String? = null,
)

/**
 * Kotlin port of `src/core/engines/autoFilingEngine.ts` (2026-12-12).
 * Structured auto-file decisions with scam exclusion + dedupe. ([buildAutoDeadlines]
 * additionally stamps Radar reminder offsets so the notifier can schedule them.)
 */
object AutoFilingEngine {

    private val RECEIPT_OR_BILL_KEYWORDS = Regex(
        """\b(invoice|receipt|tax|gst|subtotal|grand\s+total|total\s+paid|order\s*#|order\s+id|pnr|boarding\s+pass|booking\s+id|utr|upi\s+ref|warranty|return\s+window|subscription|membership|free\s+trial|bill\s+no|consumer\s*#)\b""",
        RegexOption.IGNORE_CASE,
    )

    // Hoisted hint patterns (were Regex(...) compiled per call).
    private val TICKET_HINT_REGEX = Regex("""\b(pnr|irctc|flight|boarding\s+pass|train|express|seat\s+\d+|departure|ticket)\b""", RegexOption.IGNORE_CASE)
    private val BILL_CONTEXT_HINT_REGEX = Regex("""\b(subtotal|gst|service\s+charge|electricity|consumer\s*#|water\s+bill|broadband)\b""", RegexOption.IGNORE_CASE)
    private val UTILITY_HINT_REGEX = Regex("""\b(electricity|broadband|utility|rent|gas\s+bill|water\s+bill)\b""", RegexOption.IGNORE_CASE)
    private val CONTRACT_HINT_REGEX = Regex("""\b(lease|agreement|terms|membership|cancellation|warranty|subscription|trial)\b""", RegexOption.IGNORE_CASE)
    private val RECEIPT_HINT_REGEX = Regex("""\b(order\s*#|invoice|receipt|paid|warranty|delivered)\b""", RegexOption.IGNORE_CASE)
    private val SUBJECT_PREFIX_REGEX = Regex("""^Subject:\s*""", RegexOption.IGNORE_CASE)
    private val URL_LINE_PREFIX_REGEX = Regex("""^https?://""", RegexOption.IGNORE_CASE)
    private val WHITESPACE_REGEX = Regex("""\s+""")

    fun inferDocTypeFromText(text: String, kind: CheckKind): DocType =
        inferDocTypeFromText(text, kind, DocumentClassifier.classify(text))

    /** Classification-taking overload: avoids re-classifying when the caller already did. */
    internal fun inferDocTypeFromText(text: String, kind: CheckKind, classification: DocumentClassification): DocType {
        // Evidence-gated: classifier decides first, legacy hints only narrow
        // WITHIN a bill (utility bill vs receipt). kind==BILL_MATH alone no
        // longer forces RECEIPT — that misfiled posters as bills.
        if (classification.isConfident) return classification.toDocType()

        if (TICKET_HINT_REGEX.containsMatchIn(text)) {
            return DocType.TICKET
        }
        if (classification.kind == DetectedContentKind.BILL_OR_RECEIPT ||
            BILL_CONTEXT_HINT_REGEX.containsMatchIn(text)
        ) {
            return if (UTILITY_HINT_REGEX.containsMatchIn(text)) {
                DocType.BILL
            } else {
                DocType.RECEIPT
            }
        }
        if (kind == CheckKind.FINE_PRINT || CONTRACT_HINT_REGEX.containsMatchIn(text)) {
            return DocType.CONTRACT
        }
        if (kind == CheckKind.CARE) return DocType.OTHER
        if (RECEIPT_HINT_REGEX.containsMatchIn(text)) {
            return DocType.RECEIPT
        }
        return DocType.MESSAGE
    }

    fun extractSmartTitle(text: String, fallback: String = "Captured Item"): String {
        // Sequence: stops at the first usable line instead of mapping all lines.
        val line = text.lines().asSequence()
            .map { it.trim().replace(SUBJECT_PREFIX_REGEX, "") }
            .firstOrNull { it.length >= 4 && !URL_LINE_PREFIX_REGEX.containsMatchIn(it) }
        return truncateAtWord(line ?: fallback, 56)
    }

    fun truncateAtWord(raw: String, maxLen: Int = 52): String {
        val clean = raw.trim().replace(WHITESPACE_REGEX, " ")
        if (clean.length <= maxLen) return clean
        val cut = clean.substring(0, maxLen)
        val lastSpace = cut.lastIndexOf(' ')
        val base = if (lastSpace >= maxLen / 2) cut.substring(0, lastSpace) else cut
        return base.trimEnd() + "…"
    }

    fun shouldAutoFileAnalysis(
        text: String,
        report: AnalysisReport,
        correctionMemory: CorrectionMemory? = null,
    ): AutoFileDecision {
        val classification = DocumentClassifier.classify(text)
        // Reuses the classification above (inferDocTypeFromText previously
        // re-classified the same text internally — double regex sweep).
        val baseDocType = inferDocTypeFromText(text, report.kind, classification)
        val merchantHint = report.deadlineHints.firstOrNull()?.merchant
            ?: Formatters.extractMerchantHint(text).takeIf { it.isNotEmpty() }
        // U6: local-only merchant->type correction tiebreak (never overrides confident evidence).
        val docType = correctionMemory?.tiebreakDocType(
            merchant = merchantHint,
            defaultDocType = baseDocType,
            isConfidentEvidence = classification.isConfident,
        ) ?: baseDocType
        val title = extractSmartTitle(text, report.headline)
        val looksTransactional = RECEIPT_OR_BILL_KEYWORDS.containsMatchIn(text)

        // Never auto-save clear scam/phishing lures into the personal Vault (Check Log only)
        val isScamLure = report.kind == CheckKind.SCAM && report.riskLevel.wireId != "low" && !looksTransactional

        // Accuracy gates (user: poster scanned as bill + random output):
        // - BILL_MATH only files when real line items were extracted.
        // - EVENT_OR_POSTER / UNKNOWN / low-confidence never auto-file as bills;
        //   they are flagged needsReview so the UI keeps them out of Vault/Radar
        //   until the user confirms the extracted text.
        val hasBillItems = (report.mathSummary?.items?.isNotEmpty() == true)
        val isEventOrUnknown = classification.kind == DetectedContentKind.EVENT_OR_POSTER ||
            classification.kind == DetectedContentKind.UNKNOWN
        val needsReview = isEventOrUnknown || classification.confidence == ClassificationConfidence.LOW
        val reviewReason = when {
            classification.kind == DetectedContentKind.EVENT_OR_POSTER ->
                "Looks like an event/poster (" + classification.evidence.firstOrNull()?.evidence?.take(60).orEmpty() + "). Not saved as a bill."
            classification.kind == DetectedContentKind.UNKNOWN ->
                "Not enough evidence to classify. Kept out of Vault/Radar — review the extracted text."
            classification.confidence == ClassificationConfidence.LOW ->
                "Low-confidence classification. Review before saving."
            report.kind == CheckKind.BILL_MATH && !hasBillItems ->
                "No itemised bill lines were detected, so nothing was auto-filed."
            else -> null
        }

        val shouldSaveDocument = !isScamLure && !needsReview && (
            (report.kind == CheckKind.BILL_MATH && hasBillItems) ||
                report.kind == CheckKind.FINE_PRINT ||
                report.kind == CheckKind.CARE ||
                (looksTransactional && classification.kind == DetectedContentKind.BILL_OR_RECEIPT) ||
                docType == DocType.TICKET ||
                docType == DocType.RECEIPT ||
                docType == DocType.BILL
            )

        val shouldTrackDeadlines = !isScamLure && !needsReview && report.deadlineHints.isNotEmpty()
        return AutoFileDecision(
            shouldSaveDocument = shouldSaveDocument,
            shouldTrackDeadlines = shouldTrackDeadlines,
            docType = docType,
            title = title,
            // Tier 2: hint/deadline merchant first, then labeled/GSTIN/UPI extraction.
            merchant = merchantHint,
            classification = classification,
            needsReview = needsReview,
            reviewReason = reviewReason,
        )
    }

    fun hasMatchingDocument(existing: List<DocumentRecord>, text: String, sourceTag: String? = null): Boolean {
        if (!sourceTag.isNullOrBlank() && existing.any { d -> d.tags.any { it == sourceTag } }) return true
        fun norm(s: String) = s.trim().replace(WHITESPACE_REGEX, " ").take(160).lowercase()
        val normalized = norm(text)
        if (normalized.length < 16) return false
        return existing.any { norm(it.rawText) == normalized }
    }
    fun buildAutoVaultDocument(
        text: String,
        report: AnalysisReport,
        decision: AutoFileDecision,
        sourceTag: String? = null,
        previewPath: String? = null,
        fallbackCurrency: String? = null,
    ): DocumentRecord {
        val ts = Formatters.nowUtcIso()
        val tags = mutableListOf("auto-filed", decision.docType.wireId)
        if (!sourceTag.isNullOrBlank()) tags += sourceTag
        return DocumentRecord(
            id = Formatters.newId(),
            docType = decision.docType,
            title = decision.title,
            merchant = decision.merchant,
            rawText = text.trim().take(20_000),
            tags = tags,
            mimeType = null,
            amountMinor = report.mathSummary?.printedTotalMinor ?: report.mathSummary?.expectedTotalMinor,
            currency = report.mathSummary?.currency
                ?: fallbackCurrency?.takeIf { it.isNotBlank() }
                ?: Formatters.detectCurrencySymbol(text),
            docDateUtc = ts,
            createdAtUtc = ts,
            updatedAtUtc = ts,
            previewPath = previewPath,
            fileHash = DocumentFingerprintEngine.fingerprintText(text),
        )
    }

    fun buildAutoDeadlines(
        report: AnalysisReport,
        documentId: String?,
        existingDeadlines: List<DeadlineRecord>,
        rawText: String? = null,
    ): List<DeadlineRecord> {
        val hints = when {
            report.deadlineHints.isNotEmpty() -> report.deadlineHints
            !rawText.isNullOrBlank() -> RadarEngine.extractDeadlineHints(rawText)
            else -> emptyList()
        }
        val created = mutableListOf<DeadlineRecord>()
        val seen = (existingDeadlines + created).toMutableList()
        val ts = Formatters.nowUtcIso()
        for (hint in hints) {
            val dayKey = hint.dueAtUtc.take(10)
            val duplicate = seen.any { d ->
                d.status == DeadlineStatus.ACTIVE &&
                    d.title.equals(hint.title, ignoreCase = true) &&
                    d.dueAtUtc.take(10) == dayKey
            }
            if (duplicate) continue
            val record = DeadlineRecord(
                id = Formatters.newId(),
                documentId = documentId,
                deadlineType = hint.deadlineType,
                title = hint.title,
                merchant = hint.merchant,
                amountMinor = hint.amountMinor,
                currency = hint.currency,
                billingCycle = hint.billingCycle,
                dueAtUtc = hint.dueAtUtc,
                status = DeadlineStatus.ACTIVE,
                createdAtUtc = ts,
                updatedAtUtc = ts,
                remindOffsetsSec = listOf(-172800L, -14400L),
            )
            created += record
            seen += record
        }
        return created
    }

    fun buildCheckHistoryEntry(text: String, report: AnalysisReport) =
        app.checkfirst.shield.core.domain.CheckHistoryRecord(
            id = report.id,
            kind = report.kind,
            riskLevel = report.riskLevel,
            score = report.score,
            headline = report.headline,
            summary = report.summary,
            snippet = text.trim().replace(WHITESPACE_REGEX, " ").take(120),
            fullText = text.trim().take(20_000),
            analyzedAtUtc = report.analyzedAtUtc,
        )
}
