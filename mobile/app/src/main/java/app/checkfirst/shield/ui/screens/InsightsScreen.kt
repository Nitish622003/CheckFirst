package app.checkfirst.shield.ui.screens

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.TrendingUp
import androidx.compose.material.icons.rounded.AutoGraph
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.checkfirst.shield.core.engines.InsightsEngine
import app.checkfirst.shield.core.engines.InsightsSummary
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.ui.components.AppCard
import app.checkfirst.shield.ui.components.EmptyState
import app.checkfirst.shield.ui.components.MoneyText
import app.checkfirst.shield.ui.components.SectionLabel
import app.checkfirst.shield.ui.components.SheetScaffold
import app.checkfirst.shield.ui.state.CheckFirstUiState
import app.checkfirst.shield.ui.theme.LocalCheckFirstPalette
import com.patrykandpatrick.vico.compose.cartesian.CartesianChartHost
import com.patrykandpatrick.vico.compose.cartesian.axis.rememberBottom
import com.patrykandpatrick.vico.compose.cartesian.axis.rememberStart
import com.patrykandpatrick.vico.compose.cartesian.layer.rememberColumnCartesianLayer
import com.patrykandpatrick.vico.compose.cartesian.layer.rememberLineCartesianLayer
import com.patrykandpatrick.vico.compose.cartesian.rememberCartesianChart
import com.patrykandpatrick.vico.core.cartesian.axis.HorizontalAxis
import com.patrykandpatrick.vico.core.cartesian.axis.VerticalAxis
import com.patrykandpatrick.vico.core.cartesian.data.CartesianChartModelProducer
import com.patrykandpatrick.vico.core.cartesian.data.CartesianValueFormatter
import com.patrykandpatrick.vico.core.cartesian.data.columnSeries
import com.patrykandpatrick.vico.core.cartesian.data.lineSeries
import java.util.Locale

private data class DonutSlice(
    val label: String,
    val value: Float,
    val valueLabel: String,
    val subLabel: String,
    val color: Color,
)

/**
 * Insights 2.0 (on-device analytics, zero LLM):
 * - KPI strip (6-mo spend + MoM delta, burn-rate forecast, Radar urgency)
 * - Vico Spend + 3-mo Rolling Baseline Forecast combo chart
 * - Animated Compose Canvas Donut charts (Merchants, Vault Mix, Risk Mix)
 * - Z-score statistical outliers & explainable evidence cards
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InsightsScreen(
    ui: CheckFirstUiState,
    onDismiss: () -> Unit,
    onRemoveOlderDuplicate: (String, String) -> Unit = { _, _ -> },
    onDismissDuplicate: (String, String) -> Unit = { _, _ -> },
) {
    val p = LocalCheckFirstPalette.current
    val snap = ui.snapshot
    val summary = remember(snap?.documents, snap?.deadlines, snap?.checkHistory) {
        InsightsEngine.compute(
            documents = snap?.documents.orEmpty(),
            deadlines = snap?.deadlines.orEmpty(),
            checkHistory = snap?.checkHistory.orEmpty(),
        )
    }

    SheetScaffold(
        onDismiss = onDismiss,
        title = "Insights 2.0",
        subtitle = "On-device statistical & neural analysis · every number shows its evidence",
    ) {
        if (summary.totalDocs == 0 && summary.totalChecks == 0 && summary.totalDeadlines == 0) {
            EmptyState(
                icon = Icons.AutoMirrored.Rounded.TrendingUp,
                title = "No data to analyse yet",
                subtitle = "Scan a bill, ticket or message, then return here. Insights are computed locally from your encrypted Vault — nothing leaves the device.",
            )
        } else {
            InsightsBody(
                summary = summary,
                dismissedDuplicateKeys = ui.dismissedDuplicateKeys,
                onRemoveOlderDuplicate = onRemoveOlderDuplicate,
                onDismissDuplicate = onDismissDuplicate,
            )
            Text(
                "How to read this: charts use documents in ${summary.primaryCurrency}. Forecast blends current-month burn rate (55%) with your 3-month rolling baseline (45%). Outliers flag bills ≥ 1.6σ above your mean.",
                style = MaterialTheme.typography.bodySmall,
                color = p.textMuted,
            )
        }
    }
}

@Composable
private fun InsightsBody(
    summary: InsightsSummary,
    dismissedDuplicateKeys: Set<String> = emptySet(),
    onRemoveOlderDuplicate: (String, String) -> Unit = { _, _ -> },
    onDismissDuplicate: (String, String) -> Unit = { _, _ -> },
) {
    val p = LocalCheckFirstPalette.current
    val sixMonthTotal = summary.monthlyTrend.sumOf { it.totalMinor }
    val chartColors = remember(p) {
        listOf(
            p.accent,
            p.safeFg,
            p.warnFg,
            p.dangerFg,
            Color(0xFF7C3AED),
            Color(0xFF0891B2),
        )
    }

    // 0. Weekly Vault Health Summary (P3 #10, zero-permission)
    if (summary.weeklyHealthSummary.isNotBlank()) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(14.dp),
            color = p.accentSoft,
        ) {
            Text(
                text = summary.weeklyHealthSummary,
                style = MaterialTheme.typography.bodySmall,
                fontWeight = FontWeight.Medium,
                color = p.textMain,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            )
        }
    }

    // 0b. On-Device Recap Card (Monthly / Lifetime offline summary)
    AppCard(containerColor = p.subtle) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("On-Device Recap", style = MaterialTheme.typography.titleSmall, color = p.textMain)
            val protectedStr = Formatters.formatMinorCurrency(summary.radarProtectedMinor, summary.primaryCurrency)
            val topMerchant = summary.topMerchantName ?: "—"
            Text(
                "Protected return/warranty value: $protectedStr · Closed reminders: ${summary.closedRemindersCount} · Flagged checks: ${summary.scamsFlaggedCount} · Top merchant: $topMerchant",
                style = MaterialTheme.typography.bodySmall,
                color = p.textMuted,
            )
        }
    }

    // 1. KPI Summary Strip
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Surface(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp), color = p.subtle) {
            Column(modifier = Modifier.padding(11.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text("Tracked (6 mo)", fontSize = 11.sp, color = p.textMuted, maxLines = 1)
                MoneyText(
                    text = Formatters.formatMinorCurrency(sixMonthTotal, summary.primaryCurrency),
                    fontSize = 15,
                )
                val mom = summary.momDeltaPct
                Text(
                    when {
                        mom == null -> "${summary.monthlyTrend.sumOf { it.docCount }} paid docs"
                        mom > 0 -> "▲ $mom% MoM"
                        mom < 0 -> "▼ ${-mom}% MoM"
                        else -> "0% MoM"
                    },
                    fontSize = 11.sp,
                    color = when {
                        mom != null && mom >= 20 -> p.warnFg
                        mom != null && mom <= -10 -> p.safeFg
                        else -> p.textMuted
                    },
                    fontWeight = if (mom != null) FontWeight.SemiBold else FontWeight.Normal,
                    maxLines = 1,
                )
            }
        }
        Surface(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp), color = p.subtle) {
            Column(modifier = Modifier.padding(11.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text("Month Forecast", fontSize = 11.sp, color = p.textMuted, maxLines = 1)
                MoneyText(
                    text = if (summary.forecastNextMonthMinor > 0) {
                        Formatters.formatMinorCurrency(summary.forecastNextMonthMinor, summary.primaryCurrency)
                    } else "—",
                    fontSize = 15,
                )
                Text(
                    if (summary.dailyBurnMinor > 0) {
                        "${Formatters.formatMinorCurrency(summary.dailyBurnMinor, summary.primaryCurrency)}/day burn"
                    } else {
                        "Needs this-mo data"
                    },
                    fontSize = 11.sp,
                    color = p.textMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Surface(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp), color = p.subtle) {
            Column(modifier = Modifier.padding(11.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text("Due soon", fontSize = 11.sp, color = p.textMuted, maxLines = 1)
                MoneyText(
                    text = "${summary.radarDueSoonCount}",
                    fontSize = 15,
                    color = if (summary.radarDueSoonCount > 0) p.dangerFg else p.textMain,
                )
                Text(
                    if (summary.radarProtectedMinor > 0) {
                        "${Formatters.formatMinorCurrency(summary.radarProtectedMinor, summary.primaryCurrency)} covered"
                    } else {
                        "Radar alerts"
                    },
                    fontSize = 11.sp,
                    color = p.textMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }

    // 1b. Global vaults: lifetime totals grouped by currency (never mixed).
    // Shown only when the Vault actually spans multiple currencies.
    if (summary.currencyTotals.size > 1) {
        SectionLabel("Lifetime totals by currency")
        AppCard {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                summary.currencyTotals.forEachIndexed { idx, total ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .clip(CircleShape)
                                    .background(chartColors[idx % chartColors.size]),
                            )
                            Column {
                                Text(
                                    text = total.currency + if (total.isPrimary) " · primary" else "",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = p.textMain,
                                    maxLines = 1,
                                )
                                Text(
                                    text = "${total.docCount} paid doc(s)",
                                    fontSize = 11.sp,
                                    color = p.textMuted,
                                    maxLines = 1,
                                )
                            }
                        }
                        MoneyText(
                            text = Formatters.formatMinorCurrency(total.totalMinor, total.currency),
                            fontSize = 14,
                        )
                    }
                    if (idx < summary.currencyTotals.lastIndex) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(1.dp)
                                .background(p.subtle),
                        )
                    }
                }
                Text(
                    text = "Evidence: live Vault documents grouped by currency; amounts are never summed across currencies.",
                    style = MaterialTheme.typography.bodySmall,
                    color = p.textMuted,
                )
            }
        }
    }

    // 2. Vico Spend + 3-Mo Moving Average Combo Chart
    SectionLabel("Spend trend & 3-mo baseline")
    AppCard {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val producer = remember { CartesianChartModelProducer() }
            val barValues = summary.monthlyTrend.map { (it.totalMinor / 100.0).coerceAtLeast(0.0) }
            val lineValues = summary.monthlyTrend.map { (it.movingAvgMinor / 100.0).coerceAtLeast(0.0) }
            LaunchedEffect(summary.monthlyTrend) {
                producer.runTransaction {
                    columnSeries { series(barValues.map { if (it <= 0.0) 0.01 else it }) }
                    lineSeries { series(lineValues.map { if (it <= 0.0) 0.01 else it }) }
                }
            }
            val bottomFormatter = remember(summary.monthlyTrend) {
                CartesianValueFormatter { _, value, _ ->
                    summary.monthlyTrend.getOrNull(value.toInt())?.label ?: ""
                }
            }
            val startFormatter = remember(summary.primaryCurrency) {
                CartesianValueFormatter { _, value, _ ->
                    when {
                        value >= 1000.0 -> String.format(Locale.ENGLISH, "%.1fk", value / 1000.0)
                        value >= 1.0 -> "${value.toInt()}"
                        else -> "0"
                    }
                }
            }

            CartesianChartHost(
                chart = rememberCartesianChart(
                    rememberColumnCartesianLayer(),
                    rememberLineCartesianLayer(),
                    startAxis = VerticalAxis.rememberStart(valueFormatter = startFormatter),
                    bottomAxis = HorizontalAxis.rememberBottom(valueFormatter = bottomFormatter),
                ),
                modelProducer = producer,
                modifier = Modifier.fillMaxWidth().height(185.dp),
            )

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                LegendPill(color = p.accent, label = "Monthly spend")
                LegendPill(color = p.warnFg, label = "3-mo rolling avg")
            }

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                summary.monthlyTrend.forEach { pt ->
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(pt.label, fontSize = 11.sp, color = p.textMuted)
                        Text(
                            if (pt.totalMinor > 0) Formatters.formatMinorCurrency(pt.totalMinor, summary.primaryCurrency) else "—",
                            fontSize = 10.sp,
                            color = p.textMain,
                            maxLines = 1,
                        )
                    }
                }
            }
            Text(
                "Evidence: DocumentRecord.amountMinor grouped by month (${summary.primaryCurrency}) with 3-month rolling baseline.",
                style = MaterialTheme.typography.bodySmall,
                color = p.textMuted,
            )
        }
    }

    // 3. Merchant Spend Donut Chart
    if (summary.merchantShares.isNotEmpty()) {
        SectionLabel("Where the money goes")
        val merchantSlices = summary.merchantShares.mapIndexed { idx, m ->
            DonutSlice(
                label = m.merchant,
                value = m.totalMinor.toFloat().coerceAtLeast(1f),
                valueLabel = Formatters.formatMinorCurrency(m.totalMinor, summary.primaryCurrency),
                subLabel = "${m.sharePct}% · ${m.count} doc(s)",
                color = chartColors[idx % chartColors.size],
            )
        }
        DonutChartCard(
            centerTitle = "Top ${summary.merchantShares.size}",
            centerSubtitle = Formatters.formatMinorCurrency(
                summary.merchantShares.sumOf { it.totalMinor },
                summary.primaryCurrency,
            ),
            slices = merchantSlices,
            evidence = "Evidence: grouped by merchant (fallback: cleaned title), primary currency only.",
        )
    }

    // 4. Vault Mix Donut Chart
    if (summary.docTypeCounts.isNotEmpty()) {
        SectionLabel("Vault mix")
        val totalDocs = summary.docTypeCounts.sumOf { it.count }.coerceAtLeast(1)
        val docSlices = summary.docTypeCounts.mapIndexed { idx, c ->
            DonutSlice(
                label = c.docType.label,
                value = c.count.toFloat(),
                valueLabel = "${c.count} (${c.count * 100 / totalDocs}%)",
                subLabel = if (c.totalMinor > 0) Formatters.formatMinorCurrency(c.totalMinor, summary.primaryCurrency) else "No amount",
                color = chartColors[(idx + 1) % chartColors.size],
            )
        }
        DonutChartCard(
            centerTitle = "$totalDocs",
            centerSubtitle = "Documents",
            slices = docSlices,
            evidence = "Evidence: live DocumentRecord.docType distribution in your Vault.",
        )
    }

    // 5. Check Verdicts & Exposure Donut
    val totalChecks = summary.riskCounts.values.sum()
    if (totalChecks > 0) {
        SectionLabel("Check verdicts & exposure")
        val riskSlices = listOf(
            Triple("high", "High risk", p.dangerFg),
            Triple("warn", "Caution", p.warnFg),
            Triple("low", "Looks safe", p.safeFg),
        ).mapNotNull { (key, label, color) ->
            val cnt = summary.riskCounts[key] ?: 0
            if (cnt == 0) null else DonutSlice(
                label = label,
                value = cnt.toFloat(),
                valueLabel = "$cnt (${cnt * 100 / totalChecks}%)",
                subLabel = "Scan Log",
                color = color,
            )
        }
        DonutChartCard(
            centerTitle = "${summary.scamExposurePct}%",
            centerSubtitle = "Risk rate",
            slices = riskSlices,
            evidence = "Evidence: Scan Log verdicts (CheckHistoryRecord.riskLevel). Fee mentions: ${summary.feeExposurePct}% of paid docs.",
        )
    }

    // 6. Statistical Spend Outliers (Z-Score)
    if (summary.outliers.isNotEmpty()) {
        SectionLabel("Statistical spend anomalies")
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            summary.outliers.forEach { spike ->
                AppCard(containerColor = p.warnBg) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.AutoGraph,
                            contentDescription = null,
                            tint = p.warnFg,
                            modifier = Modifier.size(20.dp),
                        )
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(spike.title, style = MaterialTheme.typography.titleSmall, color = p.textMain, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                "${Formatters.formatMinorCurrency(spike.amountMinor, summary.primaryCurrency)} · ${String.format(Locale.ENGLISH, "%.1f", spike.zScore)}σ above your Vault mean",
                                style = MaterialTheme.typography.bodySmall,
                                color = p.textMain,
                            )
                        }
                    }
                }
            }
        }
    }

    // 6b. Neural Near-Duplicate Receipt/Bill Clusters
    val visibleDuplicates = remember(summary.duplicateClusters, dismissedDuplicateKeys) {
        summary.duplicateClusters.filterNot { dup ->
            listOf(dup.firstDocId, dup.secondDocId).sorted().joinToString("|") in dismissedDuplicateKeys
        }
    }
    if (visibleDuplicates.isNotEmpty()) {
        SectionLabel("Possible duplicate scans (Neural)")
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            visibleDuplicates.forEach { dup ->
                AppCard(containerColor = p.subtle) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(
                                "${dup.firstTitle} ↔ ${dup.secondTitle}",
                                style = MaterialTheme.typography.titleSmall,
                                color = p.textMain,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f).padding(end = 8.dp),
                            )
                            Text(
                                "${dup.similarityPct}% match",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = p.warnFg,
                            )
                        }
                        val amtText = dup.amountMinor?.let { "Amount: ${Formatters.formatMinorCurrency(it, summary.primaryCurrency)} · " }.orEmpty()
                        Text(
                            "${amtText}128-dim neural embedding similarity ≥ 78% — check if billed twice.",
                            style = MaterialTheme.typography.bodySmall,
                            color = p.textMuted,
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
                        ) {
                            TextButton(onClick = { onDismissDuplicate(dup.firstDocId, dup.secondDocId) }) {
                                Text("Keep both")
                            }
                            TextButton(onClick = { onRemoveOlderDuplicate(dup.firstDocId, dup.secondDocId) }) {
                                Text("Remove older", color = p.dangerFg)
                            }
                        }
                    }
                }
            }
        }
    }

    // 7. Evidence-backed Insights
    SectionLabel("What changed / needs attention")
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        summary.insights.forEach { insight ->
            val (bg, fg) = when (insight.severity) {
                "high" -> p.dangerBg to p.dangerFg
                "warn" -> p.warnBg to p.warnFg
                else -> p.subtle to p.textMain
            }
            AppCard(containerColor = bg) {
                Row(modifier = Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Icon(
                        imageVector = if (insight.severity == "info") Icons.Rounded.Info else Icons.Rounded.WarningAmber,
                        contentDescription = null,
                        tint = if (insight.severity == "info") p.accent else fg,
                        modifier = Modifier.size(20.dp),
                    )
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(insight.title, style = MaterialTheme.typography.titleSmall, color = p.textMain)
                        Text(insight.detail, style = MaterialTheme.typography.bodySmall, color = p.textMain)
                        Text("Why: ${insight.evidence}", fontSize = 11.sp, color = p.textMuted)
                    }
                }
            }
        }
    }
}

@Composable
private fun LegendPill(color: Color, label: String) {
    val p = LocalCheckFirstPalette.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(modifier = Modifier.size(8.dp).clip(CircleShape).background(color))
        Text(label, fontSize = 11.sp, color = p.textMuted)
    }
}

@Composable
private fun DonutChartCard(
    centerTitle: String,
    centerSubtitle: String,
    slices: List<DonutSlice>,
    evidence: String,
) {
    val p = LocalCheckFirstPalette.current
    val total = slices.sumOf { it.value.toDouble() }.toFloat().coerceAtLeast(1f)
    val sweepProgress by animateFloatAsState(
        targetValue = 1f,
        animationSpec = tween(durationMillis = 650, easing = FastOutSlowInEasing),
        label = "donutSweep",
    )

    AppCard {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(modifier = Modifier.size(124.dp), contentAlignment = Alignment.Center) {
                    Canvas(modifier = Modifier.size(116.dp)) {
                        val strokePx = 18.dp.toPx()
                        val diameter = size.minDimension - strokePx
                        val topLeft = Offset(strokePx / 2f, strokePx / 2f)
                        val arcSize = Size(diameter, diameter)

                        drawArc(
                            color = p.subtle,
                            startAngle = 0f,
                            sweepAngle = 360f,
                            useCenter = false,
                            topLeft = topLeft,
                            size = arcSize,
                            style = Stroke(width = strokePx),
                        )

                        var startAngle = -90f
                        val gap = if (slices.size > 1) 2.5f else 0f
                        slices.forEach { slice ->
                            val rawSweep = (slice.value / total) * 360f * sweepProgress
                            val drawSweep = (rawSweep - gap).coerceAtLeast(1f)
                            drawArc(
                                color = slice.color,
                                startAngle = startAngle,
                                sweepAngle = drawSweep,
                                useCenter = false,
                                topLeft = topLeft,
                                size = arcSize,
                                style = Stroke(width = strokePx, cap = StrokeCap.Butt),
                            )
                            startAngle += rawSweep
                        }
                    }
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(centerTitle, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = p.textMain, maxLines = 1)
                        Text(centerSubtitle, fontSize = 10.sp, color = p.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }

                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                    slices.forEach { slice ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Row(
                                modifier = Modifier.weight(1f).padding(end = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Box(modifier = Modifier.size(8.dp).clip(CircleShape).background(slice.color))
                                Spacer(modifier = Modifier.width(6.dp))
                                Column {
                                    Text(
                                        slice.label,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = p.textMain,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(slice.subLabel, fontSize = 10.sp, color = p.textMuted, maxLines = 1)
                                }
                            }
                            Text(slice.valueLabel, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = p.textMain, maxLines = 1)
                        }
                    }
                }
            }

            Text(evidence, style = MaterialTheme.typography.bodySmall, color = p.textMuted)
        }
    }
}
