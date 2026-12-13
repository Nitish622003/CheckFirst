package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.CheckHistoryRecord
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DeadlineStatus
import app.checkfirst.shield.core.domain.DocType
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.utils.Formatters
import java.time.Instant
import java.time.YearMonth
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale

/** One month bucket for the spend trend chart (primary-currency spend only). */
data class MonthlySpendPoint(
    val yearMonth: String,
    val label: String,
    val totalMinor: Long,
    val docCount: Int,
)

/** One insight with its evidence, so numbers are never unexplained. */
data class InsightItem(
    val title: String,
    val detail: String,
    val evidence: String,
    val severity: String, // "info" | "warn" | "high"
)

data class InsightsSummary(
    val primaryCurrency: String,
    val monthlyTrend: List<MonthlySpendPoint>,
    val merchantShares: List<MerchantShare>,
    val docTypeCounts: List<DocTypeCount>,
    val riskCounts: Map<String, Int>,
    val radarDueSoonCount: Int,
    val radarProtectedMinor: Long,
    val activeSubscriptionMonthlyMinor: Long,
    val totalDocs: Int,
    val totalDeadlines: Int,
    val totalChecks: Int,
    val insights: List<InsightItem>,
)

data class MerchantShare(
    val merchant: String,
    val totalMinor: Long,
    val count: Int,
    val sharePct: Int,
)

data class DocTypeCount(
    val docType: DocType,
    val count: Int,
    val totalMinor: Long,
)

/**
 * On-device analytics over the encrypted Vault snapshot (no LLM, no network).
 *
 * Everything here is a pure function of stored records with the evidence
 * attached, so the UI can explain every number. Reuses SpendPulseEngine's
 * currency + merchant conventions and adds: 6-month trend, merchant share,
 * document mix, check risk mix, Radar urgency, and plain-language insights.
 */
object InsightsEngine {
    private val MONTH_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("MMM", Locale.ENGLISH)
    private val STRIP_TITLE_WORDS = Regex("""\b(?:receipt|invoice|bill|statement|order|#\d+)\b""", RegexOption.IGNORE_CASE)
    private val FEE_TEXT_REGEX = Regex("""\b(?:service\s*charge|convenience\s*fee|platform\s*fee|late\s*fee|surcharge)\b""", RegexOption.IGNORE_CASE)
    private val ANOMALY_WORDS = listOf("duplicate", "price hike", "overcharge")

    fun compute(
        documents: List<DocumentRecord>,
        deadlines: List<DeadlineRecord>,
        checkHistory: List<CheckHistoryRecord>,
        nowMs: Long = System.currentTimeMillis(),
    ): InsightsSummary {
        val liveDocs = documents.filter { it.deletedAtUtc == null }
        val liveDeadlines = deadlines.filter { it.deletedAtUtc == null }
        val liveHistory = checkHistory.filter { it.deletedAtUtc == null }

        // Primary currency = most common among docs with amounts (+ deadlines).
        val currencyCounts = mutableMapOf<String, Int>()
        liveDocs.filter { (it.amountMinor ?: 0L) > 0L }.forEach { d -> currencyCounts[d.currency] = (currencyCounts[d.currency] ?: 0) + 1 }
        liveDeadlines.filter { (it.amountMinor ?: 0L) > 0L }.forEach { d -> currencyCounts[d.currency] = (currencyCounts[d.currency] ?: 0) + 1 }
        val primaryCurrency = currencyCounts.maxByOrNull { it.value }?.key ?: "INR"

        val paidDocs = liveDocs.filter { it.currency == primaryCurrency && (it.amountMinor ?: 0L) > 0L }
        val nowYm = YearMonth.from(Instant.ofEpochMilli(nowMs).atZone(ZoneOffset.UTC))
        val months = (5 downTo 0).map { nowYm.minusMonths(it.toLong()) }

        val monthlyTrend = months.map { ym ->
            val inMonth = paidDocs.filter { doc ->
                val t = Formatters.parseUtcMillis(doc.docDateUtc ?: doc.createdAtUtc) ?: return@filter false
                YearMonth.from(Instant.ofEpochMilli(t).atZone(ZoneOffset.UTC)) == ym
            }
            MonthlySpendPoint(
                yearMonth = ym.toString(),
                label = ym.format(MONTH_FMT),
                totalMinor = inMonth.sumOf { it.amountMinor ?: 0L },
                docCount = inMonth.size,
            )
        }

        val totalAllTime = paidDocs.sumOf { it.amountMinor ?: 0L }
        val merchantMap = mutableMapOf<String, Pair<Long, Int>>()
        for (doc in paidDocs) {
            val label = doc.merchant?.trim()?.takeIf { it.length >= 2 }
                ?: doc.title.replace(STRIP_TITLE_WORDS, "").trim().ifEmpty { doc.docType.label }.take(32)
            val prev = merchantMap[label] ?: (0L to 0)
            merchantMap[label] = (prev.first + (doc.amountMinor ?: 0L)) to (prev.second + 1)
        }
        val merchantShares = merchantMap.entries
            .sortedByDescending { it.value.first }
            .take(6)
            .map { (name, v) ->
                MerchantShare(
                    merchant = name,
                    totalMinor = v.first,
                    count = v.second,
                    sharePct = if (totalAllTime > 0) ((v.first.toDouble() / totalAllTime.toDouble()) * 100.0).toInt() else 0,
                )
            }

        val byType = liveDocs.groupBy { it.docType }
        val docTypeCounts = DocType.entries.map { dt ->
            val list = byType[dt].orEmpty()
            DocTypeCount(
                docType = dt,
                count = list.size,
                totalMinor = list.filter { it.currency == primaryCurrency }.sumOf { it.amountMinor ?: 0L },
            )
        }.filter { it.count > 0 }.sortedByDescending { it.count }

        val riskCounts = mutableMapOf<String, Int>()
        liveHistory.forEach { h -> riskCounts[h.riskLevel.wireId] = (riskCounts[h.riskLevel.wireId] ?: 0) + 1 }

        val activeDeadlines = liveDeadlines.filter { it.status == DeadlineStatus.ACTIVE }
        val dueSoon = activeDeadlines.filter { Formatters.formatCountdownLabel(it.dueAtUtc, nowMs).urgent }
        val radarProtected = activeDeadlines
            .filter { it.deadlineType.wireId == "return" || it.deadlineType.wireId == "warranty" }
            .sumOf { it.amountMinor ?: 0L }
        val subsMonthly = activeDeadlines
            .filter { it.deadlineType.wireId == "subscription" && it.currency == primaryCurrency }
            .sumOf { d ->
                val a = d.amountMinor ?: 0L
                if (d.billingCycle.wireId == "yearly") a / 12L else a
            }

        val insights = buildInsights(
            monthlyTrend = monthlyTrend,
            merchantShares = merchantShares,
            docTypeCounts = docTypeCounts,
            riskCounts = riskCounts,
            dueSoonCount = dueSoon.size,
            radarProtectedMinor = radarProtected,
            subsMonthlyMinor = subsMonthly,
            paidDocs = paidDocs,
            liveHistory = liveHistory,
            primaryCurrency = primaryCurrency,
        )

        return InsightsSummary(
            primaryCurrency = primaryCurrency,
            monthlyTrend = monthlyTrend,
            merchantShares = merchantShares,
            docTypeCounts = docTypeCounts,
            riskCounts = riskCounts,
            radarDueSoonCount = dueSoon.size,
            radarProtectedMinor = radarProtected,
            activeSubscriptionMonthlyMinor = subsMonthly,
            totalDocs = liveDocs.size,
            totalDeadlines = liveDeadlines.size,
            totalChecks = liveHistory.size,
            insights = insights,
        )
    }

    private fun buildInsights(
        monthlyTrend: List<MonthlySpendPoint>,
        merchantShares: List<MerchantShare>,
        docTypeCounts: List<DocTypeCount>,
        riskCounts: Map<String, Int>,
        dueSoonCount: Int,
        radarProtectedMinor: Long,
        subsMonthlyMinor: Long,
        paidDocs: List<DocumentRecord>,
        liveHistory: List<CheckHistoryRecord>,
        primaryCurrency: String,
    ): List<InsightItem> {
        val out = mutableListOf<InsightItem>()
        fun money(minor: Long): String = Formatters.formatMinorCurrency(minor, primaryCurrency)

        val recent = monthlyTrend.takeLast(2)
        if (recent.size == 2) {
            val prev = recent[0]
            val curr = recent[1]
            if (prev.totalMinor > 0 && curr.totalMinor > 0) {
                val deltaPct = ((curr.totalMinor - prev.totalMinor).toDouble() / prev.totalMinor.toDouble() * 100.0).toInt()
                if (kotlin.math.abs(deltaPct) >= 20) {
                    out += InsightItem(
                        title = if (deltaPct > 0) "Spend up $deltaPct% vs last month" else "Spend down ${-deltaPct}% vs last month",
                        detail = "Tracked spend moved from ${money(prev.totalMinor)} (${prev.label}) to ${money(curr.totalMinor)} (${curr.label}).",
                        evidence = "${curr.docCount} paid document(s) this month vs ${prev.docCount} last month.",
                        severity = if (deltaPct > 0) "warn" else "info",
                    )
                }
            }
        }

        merchantShares.firstOrNull()?.let { top ->
            if (top.sharePct >= 25) {
                out += InsightItem(
                    title = "${top.merchant} is ${top.sharePct}% of tracked spend",
                    detail = "${money(top.totalMinor)} across ${top.count} document(s).",
                    evidence = "Top merchant by amountMinor (primary currency $primaryCurrency, all-time Vault).",
                    severity = "info",
                )
            }
        }

        if (dueSoonCount > 0) {
            out += InsightItem(
                title = "$dueSoonCount reminder(s) due soon",
                detail = "Trials, renewals or return windows need attention within days.",
                evidence = "Urgent = due within 3 days, today, or overdue.",
                severity = "high",
            )
        }

        if (radarProtectedMinor > 0) {
            out += InsightItem(
                title = "${money(radarProtectedMinor)} protected by return windows",
                detail = "Active return/warranty deadlines cover this value if acted on in time.",
                evidence = "Sum of amountMinor on active RETURN/WARRANTY deadlines.",
                severity = "info",
            )
        }

        if (subsMonthlyMinor > 0) {
            out += InsightItem(
                title = "Subscriptions cost ${money(subsMonthlyMinor)}/mo",
                detail = "${money(subsMonthlyMinor * 12)} per year if every active subscription renews.",
                evidence = "Active SUBSCRIPTION deadlines; yearly plans divided by 12.",
                severity = "warn",
            )
        }


        val feeDocs = paidDocs.count { FEE_TEXT_REGEX.containsMatchIn(it.rawText) }
        if (feeDocs > 0) {
            out += InsightItem(
                title = "$feeDocs bill(s) mention extra fees",
                detail = "Service/platform/late fees appear in documents — worth toggling in Bill Audit.",
                evidence = "Regex over rawText: service charge | convenience/platform/late fee | surcharge.",
                severity = "warn",
            )
        }

        val highChecks = riskCounts["high"] ?: 0
        val totalChecks = riskCounts.values.sum()
        if (totalChecks > 0 && highChecks > 0) {
            out += InsightItem(
                title = "$highChecks high-risk check(s) in history",
                detail = "Of $totalChecks checks, $highChecks were scored High Risk. Review the Scan Log for domains to block.",
                evidence = "CheckHistoryRecord.riskLevel == high.",
                severity = if (highChecks >= 3) "high" else "warn",
            )
        }

        val anomalyHits = liveHistory.count { h ->
            val hay = (h.headline + " " + h.summary).lowercase(Locale.ENGLISH)
            ANOMALY_WORDS.any { it in hay }
        }
        if (anomalyHits > 0) {
            out += InsightItem(
                title = "$anomalyHits possible duplicate / overcharge signal(s)",
                detail = "History mentions duplicates, price hikes or overcharges — open Vault bills to verify.",
                evidence = "Headline/summary keyword scan over Check Log.",
                severity = "warn",
            )
        }

        docTypeCounts.firstOrNull()?.let { top ->
            if (top.count >= 3) {
                out += InsightItem(
                    title = "Vault is mostly ${top.docType.label.lowercase(Locale.ENGLISH)}s",
                    detail = "${top.count} of ${docTypeCounts.sumOf { it.count }} documents are ${top.docType.label.lowercase(Locale.ENGLISH)}s (${money(top.totalMinor)} tracked).",
                    evidence = "DocumentRecord.docType counts (primary currency for values).",
                    severity = "info",
                )
            }
        }

        if (out.isEmpty()) {
            out += InsightItem(
                title = "Not enough data yet",
                detail = "Scan a bill, ticket or message and add Radar reminders — insights appear here with evidence.",
                evidence = "Insights need paid documents or check history in Vault.",
                severity = "info",
            )
        }

        return out.take(6)
    }
}
