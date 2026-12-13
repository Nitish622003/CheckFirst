package app.checkfirst.shield.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.TrendingUp
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.checkfirst.shield.core.engines.InsightsEngine
import app.checkfirst.shield.core.engines.InsightsSummary
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.ui.components.AppCard
import app.checkfirst.shield.ui.components.EmptyState
import app.checkfirst.shield.ui.components.GroupDivider
import app.checkfirst.shield.ui.components.GroupedCard
import app.checkfirst.shield.ui.components.MoneyText
import app.checkfirst.shield.ui.components.SectionLabel
import app.checkfirst.shield.ui.components.SheetScaffold
import app.checkfirst.shield.ui.state.CheckFirstUiState
import app.checkfirst.shield.ui.theme.LocalCheckFirstPalette
import androidx.compose.foundation.shape.RoundedCornerShape
import com.patrykandpatrick.vico.compose.cartesian.CartesianChartHost
import com.patrykandpatrick.vico.compose.cartesian.axis.rememberBottom
import com.patrykandpatrick.vico.compose.cartesian.axis.rememberStart
import com.patrykandpatrick.vico.compose.cartesian.layer.rememberColumnCartesianLayer
import com.patrykandpatrick.vico.compose.cartesian.rememberCartesianChart
import com.patrykandpatrick.vico.core.cartesian.axis.HorizontalAxis
import com.patrykandpatrick.vico.core.cartesian.axis.VerticalAxis
import com.patrykandpatrick.vico.core.cartesian.data.CartesianChartModelProducer
import com.patrykandpatrick.vico.core.cartesian.data.columnSeries

/**
 * On-device analytics (no LLM): spend trend, merchant share, vault mix,
 * check risk mix, Radar urgency — every number carries its evidence.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InsightsScreen(
    ui: CheckFirstUiState,
    onDismiss: () -> Unit,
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
        title = "Insights",
        subtitle = "On-device analysis of your Vault · every number shows its evidence",
    ) {
        if (summary.totalDocs == 0 && summary.totalChecks == 0 && summary.totalDeadlines == 0) {
            EmptyState(
                icon = Icons.AutoMirrored.Rounded.TrendingUp,
                title = "No data to analyse yet",
                subtitle = "Scan a bill, ticket or message, then return here. Insights are computed locally from your encrypted Vault — nothing leaves the device.",
            )
        } else {
            InsightsBody(summary = summary)
            Text(
                "How to read this: charts use only documents with amounts in ${summary.primaryCurrency}. Merchants come from saved merchant fields (or cleaned titles). Risk counts come from your Scan Log verdicts.",
                style = MaterialTheme.typography.bodySmall,
                color = p.textMuted,
            )
        }
    }
}


@Composable
private fun InsightsBody(summary: InsightsSummary) {
    val p = LocalCheckFirstPalette.current

    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Surface(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp), color = p.subtle) {
            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Tracked (6 mo)", fontSize = 11.sp, color = p.textMuted)
                MoneyText(
                    text = Formatters.formatMinorCurrency(summary.monthlyTrend.sumOf { it.totalMinor }, summary.primaryCurrency),
                    fontSize = 16,
                )
                Text("${summary.monthlyTrend.sumOf { it.docCount }} paid docs", fontSize = 11.sp, color = p.textMuted)
            }
        }
        Surface(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp), color = p.subtle) {
            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Due soon", fontSize = 11.sp, color = p.textMuted)
                MoneyText(
                    text = "${summary.radarDueSoonCount}",
                    fontSize = 16,
                    color = if (summary.radarDueSoonCount > 0) p.dangerFg else p.textMain,
                )
                Text(
                    if (summary.radarProtectedMinor > 0) {
                        "${Formatters.formatMinorCurrency(summary.radarProtectedMinor, summary.primaryCurrency)} protected"
                    } else {
                        "Radar reminders"
                    },
                    fontSize = 11.sp,
                    color = p.textMuted,
                )
            }
        }
    }

    SectionLabel("Spend trend — last 6 months")
    AppCard {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val producer = remember { CartesianChartModelProducer() }
            val values = summary.monthlyTrend.map { (it.totalMinor / 100.0).coerceAtLeast(1.0) }
            LaunchedEffect(summary.monthlyTrend) {
                producer.runTransaction { columnSeries { series(values) } }
            }
            CartesianChartHost(
                chart = rememberCartesianChart(
                    rememberColumnCartesianLayer(),
                    startAxis = VerticalAxis.rememberStart(),
                    bottomAxis = HorizontalAxis.rememberBottom(),
                ),
                modelProducer = producer,
                modifier = Modifier.fillMaxWidth().height(170.dp),
            )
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
                "Evidence: sum of DocumentRecord.amountMinor per month (primary currency ${summary.primaryCurrency}).",
                style = MaterialTheme.typography.bodySmall,
                color = p.textMuted,
            )
        }
    }


    if (summary.merchantShares.isNotEmpty()) {
        SectionLabel("Where the money goes")
        AppCard {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                val maxAmt = summary.merchantShares.maxOf { it.totalMinor }.coerceAtLeast(1L)
                summary.merchantShares.forEach { m ->
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(
                                m.merchant,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium,
                                color = p.textMain,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f).padding(end = 8.dp),
                            )
                            MoneyText(text = Formatters.formatMinorCurrency(m.totalMinor, summary.primaryCurrency), fontSize = 13)
                        }
                        LinearProgressIndicator(
                            progress = { (m.totalMinor.toFloat() / maxAmt.toFloat()).coerceIn(0f, 1f) },
                            modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(999.dp)),
                            color = p.accent,
                            trackColor = p.subtle,
                        )
                        Text("${m.sharePct}% · ${m.count} doc(s)", fontSize = 11.sp, color = p.textMuted)
                    }
                }
                Text(
                    "Evidence: grouped by merchant (fallback: cleaned title), primary currency only.",
                    style = MaterialTheme.typography.bodySmall,
                    color = p.textMuted,
                )
            }
        }
    }

    if (summary.docTypeCounts.isNotEmpty()) {
        SectionLabel("Vault mix")
        GroupedCard {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                val total = summary.docTypeCounts.sumOf { it.count }.coerceAtLeast(1)
                val maxCount = summary.docTypeCounts.maxOf { it.count }.coerceAtLeast(1)
                summary.docTypeCounts.forEachIndexed { idx, c ->
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("${c.docType.label} — ${c.count} (${(c.count * 100 / total)}%)", fontSize = 13.sp, color = p.textMain)
                            if (c.totalMinor > 0) {
                                MoneyText(text = Formatters.formatMinorCurrency(c.totalMinor, summary.primaryCurrency), fontSize = 13)
                            }
                        }
                        LinearProgressIndicator(
                            progress = { (c.count.toFloat() / maxCount.toFloat()).coerceIn(0f, 1f) },
                            modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(999.dp)),
                            color = p.accent,
                            trackColor = p.subtle,
                        )
                    }
                    if (idx < summary.docTypeCounts.lastIndex) GroupDivider()
                }
            }
        }
    }

    val totalChecks = summary.riskCounts.values.sum()
    if (totalChecks > 0) {
        SectionLabel("Check verdicts")
        AppCard {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                listOf("high" to "High risk", "warn" to "Caution", "low" to "Looks safe").forEach { (key, label) ->
                    val count = summary.riskCounts[key] ?: 0
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(label, fontSize = 13.sp, color = p.textMain)
                            Text("$count (${if (totalChecks > 0) count * 100 / totalChecks else 0}%)", fontSize = 13.sp, color = p.textMuted)
                        }
                        LinearProgressIndicator(
                            progress = { (count.toFloat() / totalChecks.toFloat()).coerceIn(0f, 1f) },
                            modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(999.dp)),
                            color = when (key) {
                                "high" -> p.dangerFg
                                "warn" -> p.warnFg
                                else -> p.safeFg
                            },
                            trackColor = p.subtle,
                        )
                    }
                }
                Text(
                    "Evidence: Scan Log verdicts (CheckHistoryRecord.riskLevel).",
                    style = MaterialTheme.typography.bodySmall,
                    color = p.textMuted,
                )
            }
        }
    }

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
