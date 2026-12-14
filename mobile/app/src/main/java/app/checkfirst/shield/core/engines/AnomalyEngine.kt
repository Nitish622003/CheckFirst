package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.AnalysisReport
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.utils.Formatters

enum class AnomalyKind { DUPLICATE_CHARGE, PRICE_HIKE }

data class VaultAnomalyAlert(
    val id: String,
    val kind: AnomalyKind,
    val severity: String, // "warn" | "high"
    val title: String,
    val detail: String,
    val matchedDocId: String? = null,
    val matchedTitle: String,
    val matchedDateUtc: String? = null,
    val previousAmountMinor: Long? = null,
    val currentAmountMinor: Long? = null,
    val deltaPct: Int? = null,
    val currency: String,
)

/**
 * Kotlin port of `src/core/engines/anomalyEngine.ts` (2026-12-12).
 * Compares a newly scanned bill/receipt against Vault documents & Radar subscriptions
 * for 7-day duplicate charges or >= 12% price hikes. Pure logic — unit-testable.
 */
object AnomalyEngine {

    private val GENERIC_TOKENS = setOf(
        "bill", "invoice", "receipt", "statement", "order", "payment", "paid", "total",
        "subtotal", "amount", "grand", "india", "limited", "private", "online", "service",
        "charge", "taxes", "gstin", "cgst", "sgst", "igst", "your", "with", "from", "date",
        "plan", "monthly", "yearly", "renewal", "auto", "trial", "free", "upi", "bank",
        "card", "inr", "usd", "eur", "gbp",
    )

    private const val SEVEN_DAYS_MS = 7L * 86_400_000L

    // Hoisted patterns (were Regex(...) compiled per candidate/baseline).
    private val CANDIDATE_TOTAL_REGEX = Regex(
        """(?:grand\s*total|total\s*(?:payable|due|amount)?|amount\s*(?:paid|debited|due)?|debited(?:\s+for)?|charged|paid|price|plan|bill)\s*[:-]?\s*([₹$€£]?\s*\d[\d,]*(?:\.\d{1,2})?)""",
        RegexOption.IGNORE_CASE,
    )
    private val CANDIDATE_SYMBOL_AMOUNT_REGEX = Regex("""[₹$€£]\s*\d[\d,]*(?:\.\d{1,2})?""")
    private val NON_ALNUM_REGEX = Regex("""[^a-z0-9\s]""")
    private val WHITESPACE_SPLIT_REGEX = Regex("""\s+""")

    fun detectVaultAnomalies(
        candidateText: String,
        candidateReport: AnalysisReport? = null,
        candidateTitle: String? = null,
        existingDocs: List<DocumentRecord>,
        existingDeadlines: List<DeadlineRecord> = emptyList(),
        referenceDateMs: Long = System.currentTimeMillis(),
    ): List<VaultAnomalyAlert> {
        val trimmed = candidateText.trim()
        if (trimmed.isEmpty()) return emptyList()

        val currAmountMinor = extractCandidateAmountMinor(trimmed, candidateReport) ?: return emptyList()
        if (currAmountMinor <= 0L) return emptyList()

        val currency = candidateReport?.mathSummary?.currency ?: Formatters.detectCurrencySymbol(trimmed)
        val candidateHeader = candidateTitle?.trim()?.ifEmpty { null }
            ?: trimmed.lines().take(3).joinToString(" ")
        val candidateTokens = tokenizeVendor(candidateHeader)
        val alerts = mutableListOf<VaultAnomalyAlert>()

        val activeDocs = existingDocs.filter { it.deletedAtUtc == null }

        // 1) 7-day duplicate charge check across Vault documents
        for (doc in activeDocs) {
            if (doc.rawText.trim() == trimmed) continue
            val amt = doc.amountMinor ?: continue
            if (amt <= 0L) continue
            if ((doc.currency.ifBlank { "INR" }) != currency) continue

            val docTimeMs = Formatters.parseUtcMillis(doc.docDateUtc ?: doc.createdAtUtc)
                ?: (referenceDateMs - SEVEN_DAYS_MS - 1)
            if (kotlin.math.abs(referenceDateMs - docTimeMs) > SEVEN_DAYS_MS) continue

            val docTokens = tokenizeVendor("${doc.merchant.orEmpty()} ${doc.title}")
            val (overlap, jaccard) = tokenOverlapRatio(candidateTokens, docTokens)
            val sameMerchant = doc.merchant?.trim()?.takeIf { it.length >= 3 }
                ?.let { trimmed.contains(it, ignoreCase = true) } == true

            if (amt == currAmountMinor && (sameMerchant || jaccard >= 0.45 || overlap >= 1)) {
                val dateStr = (doc.docDateUtc ?: doc.createdAtUtc).take(10)
                val fmt = Formatters.formatMinorCurrency(currAmountMinor, currency)
                alerts += VaultAnomalyAlert(
                    id = "dup-${doc.id}", kind = AnomalyKind.DUPLICATE_CHARGE, severity = "high",
                    title = "Possible Duplicate Charge ($fmt)",
                    detail = "Same $fmt amount already logged in Vault under \"${doc.title}\" on $dateStr.",
                    matchedDocId = doc.id, matchedTitle = doc.title,
                    matchedDateUtc = doc.docDateUtc ?: doc.createdAtUtc,
                    previousAmountMinor = amt, currentAmountMinor = currAmountMinor, currency = currency,
                )
                break
            }
        }
        // 2) Price-hike check (>= 12% and >= 5000 minor units vs prior bills/subscriptions)
        data class Baseline(
            val id: String, val title: String, val merchant: String?,
            val amountMinor: Long, val currency: String, val dateUtc: String?,
        )

        val baselines = mutableListOf<Baseline>()
        activeDocs.forEach { d ->
            val amt = d.amountMinor ?: return@forEach
            if (amt <= 0L || d.rawText.trim() == trimmed) return@forEach
            baselines += Baseline(d.id, d.title, d.merchant, amt, d.currency.ifBlank { "INR" }, d.docDateUtc ?: d.createdAtUtc)
        }
        existingDeadlines.forEach { dl ->
            val amt = dl.amountMinor ?: return@forEach
            if (dl.deletedAtUtc != null || dl.status.wireId == "cancelled" || amt <= 0L) return@forEach
            baselines += Baseline(dl.id, dl.title, dl.merchant, amt, dl.currency.ifBlank { "INR" }, dl.dueAtUtc)
        }

        var bestHike: VaultAnomalyAlert? = null
        for (base in baselines) {
            if (base.currency != currency) continue
            if (currAmountMinor <= base.amountMinor) continue
            val diffMinor = currAmountMinor - base.amountMinor
            val deltaPct = ((diffMinor.toDouble() / base.amountMinor.toDouble()) * 100.0).toInt()
            if (deltaPct < 12 || diffMinor < 5000L) continue

            val baseTokens = tokenizeVendor("${base.merchant.orEmpty()} ${base.title}")
            val (overlap, jaccard) = tokenOverlapRatio(candidateTokens, baseTokens)
            val sameMerchant = base.merchant?.trim()?.takeIf { it.length >= 3 }
                ?.let { trimmed.contains(it, ignoreCase = true) } == true
            if (!sameMerchant && overlap == 0 && jaccard < 0.3) continue
            if (alerts.any { it.matchedDocId == base.id }) continue

            val bestPct = bestHike?.deltaPct ?: -1
            if (deltaPct > bestPct) {
                val vendorLabel = base.merchant?.trim()?.ifEmpty { null }
                    ?: candidateTitle?.trim()?.ifEmpty { null }
                    ?: trimmed.lines().firstOrNull()?.trim()?.take(48)?.ifEmpty { null }
                    ?: "Merchant"
                bestHike = VaultAnomalyAlert(
                    id = "hike-${base.id}", kind = AnomalyKind.PRICE_HIKE,
                    severity = if (deltaPct >= 25) "high" else "warn",
                    title = "Subscription / Bill Price Hike (+$deltaPct%)",
                    detail = "$vendorLabel increased from ${Formatters.formatMinorCurrency(base.amountMinor, currency)} " +
                        "(\"${base.title}\") to ${Formatters.formatMinorCurrency(currAmountMinor, currency)} " +
                        "(+${Formatters.formatMinorCurrency(diffMinor, currency)}).",
                    matchedDocId = base.id, matchedTitle = base.title, matchedDateUtc = base.dateUtc,
                    previousAmountMinor = base.amountMinor, currentAmountMinor = currAmountMinor,
                    deltaPct = deltaPct, currency = currency,
                )
            }
        }

        if (bestHike != null) alerts += bestHike
        return alerts
    }

    private fun extractCandidateAmountMinor(text: String, report: AnalysisReport?): Long? {
        report?.mathSummary?.let { math ->
            val v = math.printedTotalMinor ?: math.expectedTotalMinor
            if (v > 0L) return v
        }
        CANDIDATE_TOTAL_REGEX.find(text)?.let { m ->
            val parsed = Formatters.parseAmountToMinor(m.groupValues[1])
            if (parsed != null && parsed > 0L) return parsed
        }
        CANDIDATE_SYMBOL_AMOUNT_REGEX.find(text)?.let { m ->
            val parsed = Formatters.parseAmountToMinor(m.value)
            if (parsed != null && parsed > 0L) return parsed
        }
        return null
    }

    private fun tokenizeVendor(raw: String): Set<String> =
        raw.lowercase()
            .replace(NON_ALNUM_REGEX, " ")
            .split(WHITESPACE_SPLIT_REGEX)
            .filter { it.length >= 3 && it.any { c -> !c.isDigit() } && it !in GENERIC_TOKENS }
            .take(12)
            .toSet()

    private fun tokenOverlapRatio(a: Set<String>, b: Set<String>): Pair<Int, Double> {
        val overlap = a.count { it in b }
        val union = (a.size + b.size - overlap).coerceAtLeast(1)
        return overlap to (overlap.toDouble() / union.toDouble())
    }
}
