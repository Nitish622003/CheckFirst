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
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.ContentPaste
import androidx.compose.material.icons.rounded.EventAvailable
import androidx.compose.material.icons.rounded.FolderSpecial
import androidx.compose.material.icons.rounded.Gavel
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.MedicalServices
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.Share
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
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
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
import app.checkfirst.shield.core.domain.UserTrustLists
import app.checkfirst.shield.core.engines.ActionDraftEngine
import app.checkfirst.shield.core.engines.TrustRuleKind
import app.checkfirst.shield.core.engines.UserTrustList
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.native.NativeUrlFastGuard
import app.checkfirst.shield.ui.components.CheckFirstCard
import app.checkfirst.shield.ui.components.ConfirmClearAction
import app.checkfirst.shield.ui.components.ExpressiveScallopBadge
import app.checkfirst.shield.ui.components.RiskBadgePill
import app.checkfirst.shield.ui.components.RiskGaugeCanvas
import app.checkfirst.shield.ui.state.CheckFirstUiState
import app.checkfirst.shield.ui.theme.CheckFirstMonoFont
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
) {
    val report = ui.activeReport
    if (report != null) {
        ScanResultView(
            report = report,
            qrResult = ui.activeQrResult,
            trustLists = ui.snapshot?.trustLists ?: UserTrustLists(),
            isGatekeeperInterrupt = ui.isGatekeeperInterrupt,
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
) {
    val p = LocalCheckFirstPalette.current
    val haptic = LocalHapticFeedback.current
    val history = remember(ui.snapshot?.checkHistory) {
        ui.snapshot?.checkHistory?.filter { it.deletedAtUtc == null }.orEmpty()
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                horizontalArrangement = Arrangement.spacedBy(14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                ExpressiveScallopBadge(
                    icon = Icons.Rounded.Security,
                    bgColor = p.accentSoft,
                    iconTint = p.accent,
                    sizeDp = 46,
                )
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text("Check before you act", style = MaterialTheme.typography.titleLarge, color = p.textMain)
                    Text("Paste suspicious texts, links, bills, contracts, or scan QR codes", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                }
            }
        }

        if (ui.isProcessingMedia) {
            item {
                CheckFirstCard(containerColor = p.accentSoft) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(ui.processingLabel, style = MaterialTheme.typography.labelLarge, color = p.accent)
                        LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = p.accent, trackColor = p.card)
                    }
                }
            }
        }

        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                QuickActionTile(
                    icon = Icons.Rounded.UploadFile,
                    label = "Photo / PDF",
                    bg = p.subtle,
                    fg = p.accent,
                    modifier = Modifier.weight(1f),
                    onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); onPickPhotoOrPdf() },
                )
                QuickActionTile(
                    icon = Icons.Rounded.QrCodeScanner,
                    label = "QR Scan",
                    bg = p.subtle,
                    fg = p.accent,
                    modifier = Modifier.weight(1f),
                    onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); onOpenQr() },
                )
                QuickActionTile(
                    icon = Icons.Rounded.ContentPaste,
                    label = "Paste Clip",
                    bg = p.subtle,
                    fg = p.accent,
                    modifier = Modifier.weight(1f),
                    onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); onPasteClipboard() },
                )
                QuickActionTile(
                    icon = Icons.Rounded.WarningAmber,
                    label = ".APK Guard",
                    bg = p.dangerBg,
                    fg = p.dangerFg,
                    modifier = Modifier.weight(1f),
                    onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); onPickApk() },
                )
            }
        }

        item {
            CheckFirstCard {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                        CHECK_MODES.forEachIndexed { idx, (kind, label) ->
                            SegmentedButton(
                                selected = ui.preferredMode == kind,
                                onClick = { onModeChange(kind) },
                                shape = SegmentedButtonDefaults.itemShape(index = idx, count = CHECK_MODES.size),
                                icon = {},
                                colors = SegmentedButtonDefaults.colors(
                                    activeContainerColor = p.accentSoft,
                                    activeContentColor = p.accent,
                                    inactiveContainerColor = p.subtle,
                                    inactiveContentColor = p.textMuted,
                                ),
                            ) {
                                Text(label, fontSize = 12.sp, maxLines = 1)
                            }
                        }
                    }

                    OutlinedTextField(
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
                        shape = RoundedCornerShape(16.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedContainerColor = p.subtle,
                            unfocusedContainerColor = p.subtle,
                            focusedBorderColor = p.accent,
                            unfocusedBorderColor = Color.Transparent,
                            focusedTextColor = p.textMain,
                            unfocusedTextColor = p.textMain,
                        ),
                    )

                    Button(
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                            onScanNow()
                        },
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                    ) {
                        Icon(Icons.Rounded.AutoAwesome, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Scan Now", style = MaterialTheme.typography.labelLarge)
                    }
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
                    AssistChip(
                        onClick = { onRunSample(sample.text, sample.kind) },
                        label = { Text(sample.label, fontSize = 12.sp) },
                        shape = RoundedCornerShape(999.dp),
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
                CheckFirstCard {
                    Column {
                        history.take(5).forEachIndexed { idx, h ->
                            val (bg, fg, _) = p.riskColors(h.riskLevel)
                            val kindIcon = when (h.kind) {
                                CheckKind.SCAM -> Icons.Rounded.Security
                                CheckKind.BILL_MATH -> Icons.AutoMirrored.Rounded.ReceiptLong
                                CheckKind.FINE_PRINT -> Icons.Rounded.Gavel
                                CheckKind.CARE -> Icons.Rounded.MedicalServices
                            }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onOpenHistoryItem(h) }
                                    .padding(horizontal = 16.dp, vertical = 14.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Surface(shape = RoundedCornerShape(12.dp), color = bg, modifier = Modifier.size(40.dp)) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(kindIcon, contentDescription = null, tint = fg, modifier = Modifier.size(20.dp))
                                    }
                                }
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(h.headline, style = MaterialTheme.typography.titleMedium, fontSize = 15.sp, color = p.textMain, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(
                                        "${h.kind.label} · ${Formatters.formatShortDate(h.analyzedAtUtc)} · ${h.snippet}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = p.textMuted,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                Surface(shape = RoundedCornerShape(999.dp), color = bg) {
                                    Text(
                                        "${h.score}%",
                                        fontFamily = CheckFirstMonoFont,
                                        color = fg,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 12.sp,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                    )
                                }
                            }
                            if (idx < minOf(history.size, 5) - 1) {
                                HorizontalDivider(modifier = Modifier.padding(start = 68.dp), color = p.borderLine)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun QuickActionTile(
    icon: ImageVector,
    label: String,
    bg: Color,
    fg: Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    Column(
        modifier = modifier.semantics(mergeDescendants = true) {
            role = Role.Button
            contentDescription = label
        },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth().height(48.dp).clip(RoundedCornerShape(14.dp)).clickable(onClick = onClick),
            shape = RoundedCornerShape(14.dp),
            color = bg,
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(22.dp))
            }
        }
        Text(label, style = MaterialTheme.typography.labelMedium, fontSize = 11.sp, color = p.textMain, maxLines = 1)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ScanResultView(
    report: AnalysisReport,
    qrResult: QrInspectionResult?,
    trustLists: UserTrustLists,
    isGatekeeperInterrupt: Boolean,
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

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (isGatekeeperInterrupt) {
            item {
                CheckFirstCard(containerColor = p.warnBg) {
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

        // HERO VERDICT + ENSEMBLE GAUGE
        item {
            CheckFirstCard {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        RiskBadgePill(report.riskLevel)
                        Text(report.kind.label, style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                    }
                    Text(report.headline, style = MaterialTheme.typography.headlineSmall, color = p.textMain)
                    Surface(shape = RoundedCornerShape(14.dp), color = p.subtle) {
                        Text(report.summary, style = MaterialTheme.typography.bodyMedium, color = p.textMain, modifier = Modifier.fillMaxWidth().padding(12.dp))
                    }
                    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        RiskGaugeCanvas(report.score, report.riskLevel)
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            ScoreRow("Rules", report.ensemble.deterministicScore, p.accent)
                            ScoreRow("Bayes ML (${report.ensemble.mlLabel})", report.ensemble.mlScore, p.warnFg)
                        }
                    }
                }
            }
        }

        // UPI BREAKDOWN CARD
        report.upiSummary?.let { upi ->
            item {
                CheckFirstCard {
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
                                    Text(upi.payeeVpa, fontFamily = CheckFirstMonoFont, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = p.textMain)
                                }
                            }
                            Surface(modifier = Modifier.weight(1f), shape = RoundedCornerShape(12.dp), color = p.subtle) {
                                Column(modifier = Modifier.padding(10.dp)) {
                                    Text("Amount", fontSize = 11.sp, color = p.textMuted)
                                    Text(upi.amount?.let { "₹$it" } ?: "Open / Editable", fontFamily = CheckFirstMonoFont, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = p.textMain)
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
                CheckFirstCard {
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

        // INTERACTIVE BILL MATH & SPLITTER
        report.mathSummary?.let { math ->
            val currentItems = math.items.map { item ->
                item.copy(included = includedMap[item.id] ?: item.included)
            }
            val includedSubtotal = currentItems.filter { !it.isFee && it.included }.sumOf { it.totalMinor }
            val includedFees = currentItems.filter { it.isFee && it.included }.sumOf { it.totalMinor }
            val fairTotal = max(0L, includedSubtotal + includedFees + math.taxMinor - math.discountMinor)
            val perPerson = (fairTotal.toDouble() / splitWays.toDouble()).roundToLong()

            item {
                CheckFirstCard {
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
                                Text(
                                    Formatters.formatMinorCurrency(lineItem.totalMinor, math.currency),
                                    fontWeight = FontWeight.SemiBold,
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
                CheckFirstCard {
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
                CheckFirstCard {
                    Column {
                        report.urlXRay.forEachIndexed { idx, u ->
                            val target = u.upiDetails?.payeeVpa ?: u.rootDomain.ifEmpty { u.rawUrl }
                            val isTrusted = UserTrustList.matchesRuleSet(target, trustLists.allowlist)
                            val isBlocked = UserTrustList.matchesRuleSet(target, trustLists.blocklist)
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(Icons.Rounded.Link, contentDescription = null, tint = p.accent, modifier = Modifier.size(18.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(target, fontFamily = CheckFirstMonoFont, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = p.textMain, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    Text(u.reasons.firstOrNull().orEmpty(), fontSize = 12.sp, color = p.textMuted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                }
                                Surface(
                                    modifier = Modifier
                                        .heightIn(min = 40.dp)
                                        .clip(RoundedCornerShape(999.dp))
                                        .clickable { onTrustOrBlockTarget(target, TrustRuleKind.ALLOW) },
                                    color = if (isTrusted) p.accent else p.safeBg,
                                ) {
                                    Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                                        Text(if (isTrusted) "Trusted" else "Trust", color = if (isTrusted) p.accentInk else p.safeFg, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                                Surface(
                                    modifier = Modifier
                                        .heightIn(min = 40.dp)
                                        .clip(RoundedCornerShape(999.dp))
                                        .clickable { onTrustOrBlockTarget(target, TrustRuleKind.BLOCK) },
                                    color = if (isBlocked) p.dangerSolidBg else p.dangerBg,
                                ) {
                                    Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                                        Text(if (isBlocked) "Blocked" else "Block", color = if (isBlocked) Color.White else p.dangerFg, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                            if (idx < report.urlXRay.size - 1) HorizontalDivider(color = p.borderLine)
                        }
                    }
                }
            }
        }

        // FINDINGS LIST
        item {
            CheckFirstCard {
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
                CheckFirstCard {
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
