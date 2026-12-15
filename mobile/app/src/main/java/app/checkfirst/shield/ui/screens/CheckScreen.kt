package app.checkfirst.shield.ui.screens

import android.speech.tts.TextToSpeech
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.automirrored.rounded.ReceiptLong
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.ContentPaste
import androidx.compose.material.icons.rounded.DocumentScanner
import androidx.compose.material.icons.rounded.EventAvailable
import androidx.compose.material.icons.rounded.FolderSpecial
import androidx.compose.material.icons.rounded.Gavel
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.MedicalServices
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.checkfirst.shield.core.domain.AnalysisReport
import app.checkfirst.shield.core.domain.CheckHistoryRecord
import app.checkfirst.shield.core.domain.CheckKind
import app.checkfirst.shield.core.domain.QrInspectionResult
import app.checkfirst.shield.core.domain.RiskLevel
import app.checkfirst.shield.core.domain.UserTrustLists
import app.checkfirst.shield.core.engines.ActionDraftEngine
import app.checkfirst.shield.core.engines.DocumentClassifier
import app.checkfirst.shield.core.engines.TrustRuleKind
import app.checkfirst.shield.core.engines.UserTrustList
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.native.NativeUrlFastGuard
import app.checkfirst.shield.ui.components.AppCard
import app.checkfirst.shield.ui.components.CfChip
import app.checkfirst.shield.ui.components.CfTextField
import app.checkfirst.shield.ui.components.CheckFirstCard
import app.checkfirst.shield.ui.components.CfIconTile
import app.checkfirst.shield.ui.components.ConfirmClearAction
import app.checkfirst.shield.ui.components.ExpressiveScallopBadge
import app.checkfirst.shield.ui.components.GroupDivider
import app.checkfirst.shield.ui.components.GroupedCard
import app.checkfirst.shield.ui.components.ListRow
import app.checkfirst.shield.ui.components.MoneyText
import app.checkfirst.shield.ui.components.RiskBadgePill
import app.checkfirst.shield.ui.components.RiskGaugeCanvas
import app.checkfirst.shield.ui.components.ScoreBar
import app.checkfirst.shield.ui.components.ScreenScaffold
import app.checkfirst.shield.ui.components.SectionLabel
import app.checkfirst.shield.ui.components.SegmentedRow
import app.checkfirst.shield.ui.components.StaggerItem
import app.checkfirst.shield.ui.components.cfButton
import app.checkfirst.shield.ui.components.pressScale
import androidx.compose.foundation.interaction.MutableInteractionSource
import app.checkfirst.shield.ui.state.CheckFirstUiState
import app.checkfirst.shield.ui.theme.CheckFirstMonoFont
import app.checkfirst.shield.ui.theme.JakartaDisplayFont
import app.checkfirst.shield.ui.theme.LocalCheckFirstPalette
import kotlin.math.max
import kotlin.math.roundToLong

private data class SamplePrompt(val label: String, val kind: CheckKind, val text: String)

private val SAMPLES = listOf(
    SamplePrompt(
        "Fake Bank SMS",
        CheckKind.SCAM,
        "URGENT: Your HDFC Bank account will be blocked in 2 hrs. Update your PAN & KYC immediately at http://hdfc-kyc-verify.xyz/login?utm_source=sms or share OTP.",
    ),
    SamplePrompt(
        "Overcharged Bill",
        CheckKind.BILL_MATH,
        "Spice Garden Bistro\nPaneer Tikka Masala  420\nButter Naan x2  240\nFresh Lime Soda  180\nService Charge 10%  84\nCGST + SGST 5%  42\nGrand Total  1066",
    ),
    SamplePrompt(
        "Fine Print",
        CheckKind.FINE_PRINT,
        "Your 7-day free trial automatically renews at ₹1,675/month unless cancelled 15 days prior. All fees are non-refundable with an early termination fee and binding arbitration.",
    ),
    SamplePrompt(
        "Rx Care",
        CheckKind.CARE,
        "Tab Metformin 500mg 1 BD PC for 30 days. Tab Vitamin D3 60k 1 OD AC weekly. HbA1c & Lipid Profile review after 4 weeks.",
    ),
)

private val CHECK_MODES: List<Pair<CheckKind?, String>> = listOf(
    null to "Auto",
    CheckKind.SCAM to "Scam",
    CheckKind.BILL_MATH to "Bill",
    CheckKind.FINE_PRINT to "Terms",
    CheckKind.CARE to "Care",
)

@Composable
fun CheckScreen(
    ui: CheckFirstUiState,
    onInputChange: (String) -> Unit,
    onModeChange: (CheckKind?) -> Unit,
    onScanNow: () -> Unit,
    onRunSample: (String, CheckKind) -> Unit,
    onPickPhotoOrPdf: () -> Unit,
    onOpenQr: () -> Unit,
    onPasteClipboard: () -> Unit,
    onPickApk: () -> Unit,
    onOpenHistoryItem: (CheckHistoryRecord) -> Unit,
    onClearHistory: () -> Unit,
    onSaveToVault: () -> Unit,
    onTrackDeadlines: () -> Unit,
    onTrustOrBlockTarget: (String, TrustRuleKind) -> Unit,
    onToast: (String) -> Unit,
    onDictate: () -> Unit = {},
    onScanDocument: () -> Unit = {},
) {
    val report = ui.activeReport
    if (report != null) {
        ScanResultView(
            report = report,
            rawText = ui.checkInputText,
            qrResult = ui.activeQrResult,
            trustLists = ui.snapshot?.trustLists ?: UserTrustLists(),
            isGatekeeperInterrupt = ui.isGatekeeperInterrupt,
            anomalies = ui.vaultAnomalies,
            onSaveToVault = onSaveToVault,
            onTrackDeadlines = onTrackDeadlines,
            onTrustOrBlockTarget = onTrustOrBlockTarget,
            onToast = onToast,
        )
    } else {
        CheckHomeView(
            ui = ui,
            onInputChange = onInputChange,
            onModeChange = onModeChange,
            onScanNow = onScanNow,
            onRunSample = onRunSample,
            onPickPhotoOrPdf = onPickPhotoOrPdf,
            onOpenQr = onOpenQr,
            onPasteClipboard = onPasteClipboard,
            onPickApk = onPickApk,
            onOpenHistoryItem = onOpenHistoryItem,
            onClearHistory = onClearHistory,
            onDictate = onDictate,
            onScanDocument = onScanDocument,
        )
    }
}

@Composable
private fun CheckHomeView(
    ui: CheckFirstUiState,
    onInputChange: (String) -> Unit,
    onModeChange: (CheckKind?) -> Unit,
    onScanNow: () -> Unit,
    onRunSample: (String, CheckKind) -> Unit,
    onPickPhotoOrPdf: () -> Unit,
    onOpenQr: () -> Unit,
    onPasteClipboard: () -> Unit,
    onPickApk: () -> Unit,
    onOpenHistoryItem: (CheckHistoryRecord) -> Unit,
    onClearHistory: () -> Unit,
    onDictate: () -> Unit = {},
    onScanDocument: () -> Unit = {},
) {
    val p = LocalCheckFirstPalette.current
    val haptic = LocalHapticFeedback.current
    val history = remember(ui.snapshot?.checkHistory) {
        ui.snapshot?.checkHistory?.filter { it.deletedAtUtc == null }.orEmpty()
    }
    ScreenScaffold(bottom = 24.dp) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    "Check before you act",
                    style = MaterialTheme.typography.headlineSmall,
                    color = p.textMain,
                )
                Text(
                    "Paste a suspicious message, link, bill, or contract — it never leaves this device.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = p.textMuted,
                )
            }
        }

        if (ui.isProcessingMedia) {
            item {
                AppCard(containerColor = p.accentSoft) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(ui.processingLabel, style = MaterialTheme.typography.labelLarge, color = p.accent)
                        LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = p.accent, trackColor = p.card)
                    }
                }
            }
        }

        item {
            AppCard {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("New check", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                    SegmentedRow(
                        options = CHECK_MODES,
                        selected = ui.preferredMode,
                        onSelect = onModeChange,
                    )

                    CfTextField(
                        value = ui.checkInputText,
                        onValueChange = onInputChange,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 98.dp, max = 180.dp),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        keyboardActions = KeyboardActions(onSearch = {
                            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                            onScanNow()
                        }),
                        placeholder = {
                            Text("Paste SMS, UPI link, bill, or contract...", color = p.textMuted)
                        },
                        trailingIcon = {
                            if (ui.checkInputText.isNotEmpty()) {
                                IconButton(onClick = { onInputChange("") }) {
                                    Icon(Icons.Rounded.Close, contentDescription = "Clear input", tint = p.textMuted)
                                }
                            }
                        },
                        singleLine = false,
                        minLines = 3,
                        maxLines = 6,
                    )

                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        cfButton(
                            label = "Scan Now",
                            onClick = {
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                onScanNow()
                            },
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedButton(
                            onClick = {
                                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                onDictate()
                            },
                            modifier = Modifier.height(50.dp),
                            shape = RoundedCornerShape(16.dp),
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = if (ui.isDictating) p.dangerFg else p.accent),
                        ) {
                            Icon(
                                if (ui.isDictating) Icons.Rounded.Stop else Icons.Rounded.Mic,
                                contentDescription = if (ui.isDictating) "Stop dictation" else "Voice dictation",
                                modifier = Modifier.size(20.dp),
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(if (ui.isDictating) "Listening…" else "Dictate", style = MaterialTheme.typography.labelLarge)
                        }
                    }
                }
            }
        }

        item {
            Text("Other ways to check", style = MaterialTheme.typography.titleSmall, color = p.textMain)
        }

        item {
            GroupedCard {
                Column {
                    SourceRow(
                        icon = Icons.Rounded.DocumentScanner,
                        label = "Smart Doc Scan",
                        subtitle = "Auto-crop, de-skew & OCR bills",
                        onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); onScanDocument() },
                    )
                    GroupDivider()
                    SourceRow(
                        icon = Icons.Rounded.UploadFile,
                        label = "Photo / PDF",
                        subtitle = "OCR a bill or receipt",
                        onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); onPickPhotoOrPdf() },
                    )
                    GroupDivider()
                    SourceRow(
                        icon = Icons.Rounded.QrCodeScanner,
                        label = "QR Scan",
                        subtitle = "Inspect before opening",
                        onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); onOpenQr() },
                    )
                    GroupDivider()
                    SourceRow(
                        icon = Icons.Rounded.ContentPaste,
                        label = "Paste Clip",
                        subtitle = "Analyze clipboard text",
                        onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); onPasteClipboard() },
                    )
                    GroupDivider()
                    SourceRow(
                        icon = Icons.Rounded.WarningAmber,
                        label = ".APK Guard",
                        subtitle = "Permissions & signing certificate",
                        iconContainerColor = p.dangerBg,
                        iconTint = p.dangerFg,
                        onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); onPickApk() },
                    )
                }
            }
        }

        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Samples:", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                SAMPLES.forEach { sample ->
                    CfChip(
                        label = sample.label,
                        onClick = { onRunSample(sample.text, sample.kind) },
                    )
                }
            }
        }

        if (history.isNotEmpty()) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Recent Checks", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                    ConfirmClearAction(
                        label = "Clear All",
                        dialogTitle = "Clear Recent Checks?",
                        dialogMessage = "All recent scan entries will be cleared. You can tap Undo right after if needed.",
                        onConfirm = onClearHistory,
                    )
                }
            }

            item {
                GroupedCard {
                    Column {
                        history.take(5).forEachIndexed { idx, h ->
                            val (bg, fg, _) = p.riskColors(h.riskLevel)
                            val kindIcon = when (h.kind) {
                                CheckKind.SCAM -> Icons.Rounded.Security
                                CheckKind.BILL_MATH -> Icons.AutoMirrored.Rounded.ReceiptLong
                                CheckKind.FINE_PRINT -> Icons.Rounded.Gavel
                                CheckKind.CARE -> Icons.Rounded.MedicalServices
                            }
                            ListRow(
                                icon = kindIcon,
                                iconContainerColor = bg,
                                iconTint = fg,
                                title = h.headline,
                                // Declutter: kind + date only. The snippet used to be
                                // concatenated here and wrapped into a 3-line wall;
                                // tap opens the full extracted text anyway.
                                subtitle = "${h.kind.label} · ${Formatters.formatShortDate(h.analyzedAtUtc)}",
                                onClick = { onOpenHistoryItem(h) },
                                trailing = {
                                    Surface(shape = RoundedCornerShape(999.dp), color = bg) {
                                        MoneyText(
                                            text = "${h.score}%",
                                            fontSize = 12,
                                            color = fg,
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                        )
                                    }
                                },
                            )
                            if (idx < minOf(history.size, 5) - 1) {
                                GroupDivider()
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SourceRow(
    icon: ImageVector,
    label: String,
    subtitle: String,
    iconContainerColor: Color? = null,
    iconTint: Color? = null,
    onClick: () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    ListRow(
        icon = icon,
        iconContainerColor = iconContainerColor,
        iconTint = iconTint,
        title = label,
        subtitle = subtitle,
        onClick = onClick,
        trailing = { Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = p.textMuted) },
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ScanResultView(
    report: AnalysisReport,
    rawText: String = "",
    qrResult: QrInspectionResult?,
    trustLists: UserTrustLists,
    isGatekeeperInterrupt: Boolean,
    anomalies: List<app.checkfirst.shield.core.engines.VaultAnomalyAlert> = emptyList(),
    onSaveToVault: () -> Unit,
    onTrackDeadlines: () -> Unit,
    onTrustOrBlockTarget: (String, TrustRuleKind) -> Unit,
    onToast: (String) -> Unit,
) {
    val context = LocalContext.current
    val p = LocalCheckFirstPalette.current
    var speaking by remember(report.id) { mutableStateOf(false) }
    var ttsInstance by remember(report.id) { mutableStateOf<TextToSpeech?>(null) }

    DisposableEffect(report.id) {
        onDispose {
            ttsInstance?.stop()
            ttsInstance?.shutdown()
            ttsInstance = null
        }
    }

    // Bill math interactive state
    val includedMap = remember(report.id) {
        mutableStateMapOf<String, Boolean>().apply {
            report.mathSummary?.items?.forEach { put(it.id, it.included) }
        }
    }
    var splitWays by remember(report.id) { mutableIntStateOf(1) }

    ScreenScaffold(bottom = 32.dp) {
        if (isGatekeeperInterrupt) {
            item {
                AppCard(containerColor = p.warnBg) {
                    Row(modifier = Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Security, contentDescription = null, tint = p.warnFg)
                        Text("CheckFirst Link Gatekeeper intercepted this link before opening a browser.", style = MaterialTheme.typography.bodySmall, color = p.warnFg)
                    }
                }
            }
        }

        item {
            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedButton(
                    onClick = {
                        if (speaking) {
                            ttsInstance?.stop()
                            speaking = false
                        } else {
                            speaking = true
                            val spoken = "${report.riskLevel.label}. ${report.headline}. ${report.summary}"
                            val tts = ttsInstance
                            if (tts != null) {
                                tts.speak(spoken, TextToSpeech.QUEUE_FLUSH, null, "verdict")
                            } else {
                                ttsInstance = MediaAndApkBridge.createTts(
                                    context = context,
                                    onDoneOrError = { speaking = false },
                                    onReady = { ready -> ready.speak(spoken, TextToSpeech.QUEUE_FLUSH, null, "verdict") },
                                )
                            }
                        }
                    },
                    shape = RoundedCornerShape(999.dp),
                ) {
                    Icon(if (speaking) Icons.Rounded.Stop else Icons.AutoMirrored.Rounded.VolumeUp, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(if (speaking) "Stop" else "Listen", fontSize = 13.sp)
                }

                OutlinedButton(onClick = onSaveToVault, shape = RoundedCornerShape(999.dp)) {
                    Icon(Icons.Rounded.FolderSpecial, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Save", fontSize = 13.sp)
                }

                if (report.deadlineHints.isNotEmpty()) {
                    Button(
                        onClick = onTrackDeadlines,
                        shape = RoundedCornerShape(999.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                    ) {
                        Icon(Icons.Rounded.EventAvailable, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Radar (${report.deadlineHints.size})", fontSize = 13.sp)
                    }
                }

                if (isGatekeeperInterrupt) {
                    val safeLink = report.urlXRay.firstOrNull()?.cleanUrl
                    if (!safeLink.isNullOrEmpty()) {
                        OutlinedButton(
                            onClick = {
                                if (!NativeUrlFastGuard.openInExternalBrowser(context, safeLink)) {
                                    onToast("Cannot open non-HTTP(S) destination safely.")
                                }
                            },
                            shape = RoundedCornerShape(999.dp),
                        ) {
                            Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Open Clean Link", fontSize = 13.sp)
                        }
                    }
                }
            }
        }

        // VERDICT + ENSEMBLE GAUGE — risk color carries the meaning (safe/warn/danger from palette)
        item {
            val (riskBg, riskFg, _) = p.riskColors(report.riskLevel)
            AppCard(containerColor = riskBg) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                if (report.riskLevel == RiskLevel.LOW) Icons.Rounded.CheckCircle else Icons.Rounded.WarningAmber,
                                contentDescription = null,
                                tint = riskFg,
                                modifier = Modifier.size(20.dp),
                            )
                            Text(
                                report.riskLevel.label.uppercase(),
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.Bold,
                                color = riskFg,
                            )
                        }
                        Text(report.kind.label, style = MaterialTheme.typography.labelMedium, color = riskFg.copy(alpha = 0.85f))
                    }
                    Text(report.headline, style = MaterialTheme.typography.headlineSmall, color = p.textMain)
                    Text(report.summary, style = MaterialTheme.typography.bodyMedium, color = p.textMain)
                    HorizontalDivider(color = riskFg.copy(alpha = 0.25f))
                    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        RiskGaugeCanvas(report.score, report.riskLevel)
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            ScoreBar("Rules", report.ensemble.deterministicScore, p.accent)
                            ScoreBar("Bayes ML (${report.ensemble.mlLabel})", report.ensemble.mlScore, p.warnFg)
                        }
                    }
                }
            }
        }

        // VAULT ANOMALY ALERTS (duplicate charge / price hike vs history)
        anomalies.forEach { alert ->
            item {
                val isHigh = alert.severity == "high"
                AppCard(containerColor = if (isHigh) p.dangerBg else p.warnBg) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.Top,
                    ) {
                        Icon(
                            Icons.Rounded.WarningAmber,
                            contentDescription = null,
                            tint = if (isHigh) p.dangerFg else p.warnFg,
                            modifier = Modifier.size(20.dp),
                        )
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(
                                alert.title,
                                style = MaterialTheme.typography.titleSmall,
                                color = if (isHigh) p.dangerFg else p.warnFg,
                            )
                            Text(alert.detail, style = MaterialTheme.typography.bodySmall, color = p.textMain)
                        }
                    }
                }
            }
        }

        // UPI BREAKDOWN CARD
        report.upiSummary?.let { upi ->
            item {
                AppCard {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Rounded.AccountBalanceWallet, contentDescription = null, tint = p.accent)
                                Text("UPI Payment Breakdown", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                            }
                            if (upi.isPersonalHandle) {
                                Surface(shape = RoundedCornerShape(999.dp), color = p.warnBg) {
                                    Text("Personal ID", color = p.warnFg, fontSize = 11.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp))
                                }
                            }
                        }
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Surface(modifier = Modifier.weight(1f), shape = RoundedCornerShape(12.dp), color = p.subtle) {
                                Column(modifier = Modifier.padding(10.dp)) {
                                    Text("Payee UPI ID", fontSize = 11.sp, color = p.textMuted)
                                    MoneyText(text = upi.payeeVpa, fontSize = 13, bold = false)
                                }
                            }
                            Surface(modifier = Modifier.weight(1f), shape = RoundedCornerShape(12.dp), color = p.subtle) {
                                Column(modifier = Modifier.padding(10.dp)) {
                                    Text("Amount", fontSize = 11.sp, color = p.textMuted)
                                    MoneyText(text = upi.amount?.let { "₹$it" } ?: "Open / Editable", fontSize = 13, bold = false)
                                }
                            }
                        }
                        Text("Never enter a UPI PIN to receive refunds, cashback, or prizes — PIN always sends money out.", fontSize = 12.sp, color = p.warnFg)
                    }
                }
            }
        }

        // QR PAYLOAD DETAILS (WI-FI / TEL / SMS / INTENT)
        if (qrResult != null && (qrResult.wifiSsid != null || qrResult.actionableWarnings.isNotEmpty())) {
            item {
                AppCard {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("QR Details · ${qrResult.kind.name}", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                        qrResult.wifiSsid?.let { ssid ->
                            Text("Wi-Fi SSID: ${ssid.ifEmpty { "Unnamed" }} · Security: ${qrResult.wifiEncryption ?: "Unknown"}${if (qrResult.wifiHidden) " (Hidden)" else ""}", fontSize = 13.sp, color = p.textMain)
                        }
                        qrResult.actionableWarnings.forEach { w ->
                            Text("• $w", fontSize = 12.sp, color = p.textMuted)
                        }
                    }
                }
            }
        }

        // WHY THIS TYPE? — classifier evidence (accuracy transparency)
        item {
            val classification = remember(report.id, rawText) {
                DocumentClassifier.classify(rawText.ifBlank { report.summary })
            }
            AppCard {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Info, contentDescription = null, tint = p.accent, modifier = Modifier.size(18.dp))
                        Text("Why this type?", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                    }
                    Text(
                        "${DocumentClassifier.friendlyLabel(classification)} · ${DocumentClassifier.confidenceLabel(classification)}",
                        style = MaterialTheme.typography.titleSmall,
                        color = p.accent,
                    )
                    if (classification.evidence.isEmpty()) {
                        Text("No strong cues found — treated as a message/link check. Review the extracted text below.", fontSize = 12.sp, color = p.textMuted)
                    } else {
                        classification.evidence.forEach { ev ->
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                                Text("•", color = p.accent, fontWeight = FontWeight.Bold)
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(ev.label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = p.textMain)
                                    if (ev.evidence.isNotBlank()) {
                                        Text("\"${ev.evidence}\"", fontSize = 12.sp, color = p.textMuted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    }
                                }
                            }
                        }
                    }
                    if (classification.needsReview) {
                        Text(
                            "Low confidence: this was NOT auto-saved as a bill. Check the extracted text and use Save only if the type looks right.",
                            fontSize = 12.sp,
                            color = p.warnFg,
                        )
                    }
                    Text(
                        "Extracted ${rawText.length} chars · ${classification.priceLineCount} price line(s) · ${classification.itemLineCount} item line(s) · ${classification.billTotalCueCount} total cue(s)",
                        fontSize = 11.sp,
                        color = p.textMuted,
                    )
                }
            }
        }

        // INTERACTIVE BILL MATH & SPLITTER — only when real items were extracted
        // (an empty bill audit on a poster was the "random output" bug).
        report.mathSummary?.takeIf { it.items.isNotEmpty() }?.let { math ->
            val currentItems = math.items.map { item ->
                item.copy(included = includedMap[item.id] ?: item.included)
            }
            val includedSubtotal = currentItems.filter { !it.isFee && it.included }.sumOf { it.totalMinor }
            val includedFees = currentItems.filter { it.isFee && it.included }.sumOf { it.totalMinor }
            val fairTotal = max(0L, includedSubtotal + includedFees + math.taxMinor - math.discountMinor)
            val perPerson = Formatters.splitMinorEvenly(fairTotal, splitWays)

            item {
                AppCard {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Interactive Bill Audit & Split", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                        currentItems.forEach { lineItem ->
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        "${if (lineItem.qty > 1) "${lineItem.qty}× " else ""}${lineItem.label}",
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = if (lineItem.included) p.textMain else p.textMuted,
                                    )
                                    if (lineItem.isFee) {
                                        Text("Optional / Extra Charge", fontSize = 11.sp, color = p.warnFg)
                                    }
                                }
                                MoneyText(
                                    text = Formatters.formatMinorCurrency(lineItem.totalMinor, math.currency),
                                    fontSize = 13,
                                    bold = false,
                                    color = if (lineItem.included) p.textMain else p.textMuted,
                                    modifier = Modifier.padding(end = 8.dp),
                                )
                                Switch(
                                    checked = lineItem.included,
                                    onCheckedChange = { checked -> includedMap[lineItem.id] = checked },
                                )
                            }
                        }
                        HorizontalDivider(color = p.borderLine)
                        if (math.taxMinor > 0L) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("Taxes / GST", fontSize = 13.sp, color = p.textMuted)
                                Text(Formatters.formatMinorCurrency(math.taxMinor, math.currency), fontSize = 13.sp, color = p.textMain)
                            }
                        }
                        if (math.discountMinor > 0L) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("Discount", fontSize = 13.sp, color = p.safeFg)
                                Text("-${Formatters.formatMinorCurrency(math.discountMinor, math.currency)}", fontSize = 13.sp, color = p.safeFg)
                            }
                        }
                        math.printedTotalMinor?.let { printed ->
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("Printed Total", fontSize = 13.sp, color = p.textMuted)
                                Text(Formatters.formatMinorCurrency(printed, math.currency), fontSize = 13.sp, color = p.textMain)
                            }
                        }
                        math.discrepancyMinor?.takeIf { kotlin.math.abs(it) > 100L }?.let { diff ->
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(if (diff > 0L) "Difference (Overcharge)" else "Difference", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = p.dangerFg)
                                Text("${if (diff > 0L) "+" else "-"}${Formatters.formatMinorCurrency(kotlin.math.abs(diff), math.currency)}", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = p.dangerFg)
                            }
                        }
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Fair Total", fontWeight = FontWeight.Bold, color = p.textMain)
                            Text(Formatters.formatMinorCurrency(fairTotal, math.currency), fontWeight = FontWeight.Bold, fontSize = 18.sp, color = p.accent)
                        }
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Split $splitWays ways: ${Formatters.formatMinorCurrency(perPerson, math.currency)}/ea", fontSize = 13.sp, color = p.textMuted)
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedButton(onClick = { if (splitWays > 1) splitWays-- }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 2.dp)) { Text("-") }
                                OutlinedButton(onClick = { if (splitWays < 20) splitWays++ }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 2.dp)) { Text("+") }
                            }
                        }
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(
                                onClick = {
                                    val draft = ActionDraftEngine.buildBillDisputeDraft(report, currentItems, fairTotal)
                                    MediaAndApkBridge.sharePlainText(context, "Bill Review", draft)
                                },
                                modifier = Modifier.weight(1f),
                            ) {
                                Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Dispute Draft", fontSize = 12.sp)
                            }
                            Button(
                                onClick = {
                                    val txt = ActionDraftEngine.buildBillSplitShareText(
                                        "Bill Split",
                                        currentItems,
                                        math.taxMinor,
                                        math.discountMinor,
                                        fairTotal,
                                        splitWays,
                                        perPerson,
                                        math.currency,
                                    )
                                    MediaAndApkBridge.sharePlainText(context, "Bill Split", txt)
                                },
                                modifier = Modifier.weight(1f),
                                colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                            ) {
                                Text("Share Split", fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
        }

        // CARE RX SUMMARY
        report.careSummary?.let { care ->
            item {
                AppCard {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.MedicalServices, contentDescription = null, tint = p.accent)
                            Text("Care & Rx Schedule", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                        }
                        care.decodedInstructions.forEach { d ->
                            Surface(shape = RoundedCornerShape(12.dp), color = p.subtle) {
                                Column(modifier = Modifier.fillMaxWidth().padding(10.dp)) {
                                    Text("${d.code} → ${d.meaning}", fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = p.textMain)
                                    d.context?.let { Text(it, fontSize = 11.sp, color = p.textMuted) }
                                }
                            }
                        }
                        if (care.labHighlights.isNotEmpty()) {
                            Text("Lab Markers", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = p.textMuted)
                            care.labHighlights.forEach { lab ->
                                Surface(shape = RoundedCornerShape(12.dp), color = p.subtle) {
                                    Column(modifier = Modifier.fillMaxWidth().padding(10.dp)) {
                                        Text(lab.marker, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = p.textMain)
                                        Text(lab.summary, fontSize = 11.sp, color = p.textMuted)
                                    }
                                }
                            }
                        }
                        care.doctorQuestions.forEach { q ->
                            Text("• $q", fontSize = 13.sp, color = p.textMain)
                        }
                        Text(care.disclaimer, fontSize = 11.sp, color = p.textMuted)
                        OutlinedButton(onClick = {
                            val txt = ActionDraftEngine.buildCareShareText(care, report.deadlineHints.firstOrNull()?.dueAtUtc, report.headline)
                            MediaAndApkBridge.sharePlainText(context, "Care Schedule", txt)
                        }) {
                            Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Share Schedule")
                        }
                    }
                }
            }
        }

        // URL X-RAY LIST WITH TRUST / BLOCK BUTTONS
        if (report.urlXRay.isNotEmpty()) {
            item {
                GroupedCard {
                    Column {
                        report.urlXRay.forEachIndexed { idx, u ->
                            val target = u.upiDetails?.payeeVpa ?: u.rootDomain.ifEmpty { u.rawUrl }
                            val isTrusted = UserTrustList.matchesRuleSet(target, trustLists.allowlist)
                            val isBlocked = UserTrustList.matchesRuleSet(target, trustLists.blocklist)
                            ListRow(
                                icon = Icons.Rounded.Link,
                                title = target,
                                subtitle = u.reasons.firstOrNull().orEmpty(),
                                trailing = {
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                        CfChip(
                                            label = if (isTrusted) "Trusted" else "Trust",
                                            selected = isTrusted,
                                            onClick = { onTrustOrBlockTarget(target, TrustRuleKind.ALLOW) },
                                        )
                                        CfChip(
                                            label = if (isBlocked) "Blocked" else "Block",
                                            selected = isBlocked,
                                            selectedContainerColor = p.dangerSolidBg,
                                            selectedContentColor = Color.White,
                                            onClick = { onTrustOrBlockTarget(target, TrustRuleKind.BLOCK) },
                                        )
                                    }
                                },
                            )
                            if (idx < report.urlXRay.size - 1) GroupDivider()
                        }
                    }
                }
            }
        }

        // FINDINGS LIST
        item {
            AppCard {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Detected Signals", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                    if (report.findings.isEmpty()) {
                        Text("No suspicious signals detected for this item.", fontSize = 13.sp, color = p.textMuted)
                    } else {
                        report.findings.forEach { f ->
                            val (bg, fg, _) = p.riskColors(f.severity)
                            Surface(shape = RoundedCornerShape(14.dp), color = p.subtle) {
                                Column(modifier = Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Surface(shape = RoundedCornerShape(999.dp), color = bg) {
                                        Text(f.tag, color = fg, fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp))
                                    }
                                    Text(f.title, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = p.textMain)
                                    Text(f.detail, fontSize = 12.sp, color = p.textMuted)
                                    f.excerpt?.takeIf { it.isNotBlank() }?.let { ex ->
                                        Text(
                                            "Matched cue: \"$ex\"",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = fg,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // SUGGESTED REPLY
        report.suggestedReply?.let { reply ->
            item {
                AppCard {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Suggested Clarification Message", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                        Text(reply, fontSize = 13.sp, color = p.textMuted)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = {
                                MediaAndApkBridge.copyToClipboard(context, "CheckFirst Reply", reply)
                                onToast("Copied reply draft")
                            }) {
                                Icon(Icons.Rounded.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Copy")
                            }
                            Button(
                                onClick = { MediaAndApkBridge.sharePlainText(context, "Clarification", reply) },
                                colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                            ) {
                                Text("Send")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ScoreRow(label: String, pct: Int, barColor: Color) {
    val p = LocalCheckFirstPalette.current
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(label, fontSize = 12.sp, color = p.textMuted)
            Text("$pct%", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = p.textMain)
        }
        LinearProgressIndicator(
            progress = { pct.coerceIn(0, 100) / 100f },
            modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(999.dp)),
            color = barColor,
            trackColor = p.subtle,
        )
    }
}
