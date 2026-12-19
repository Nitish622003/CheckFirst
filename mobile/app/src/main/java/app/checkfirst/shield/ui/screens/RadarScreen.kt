package app.checkfirst.shield.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.AssignmentReturn
import androidx.compose.material.icons.rounded.Autorenew
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.CheckCircleOutline
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Medication
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Subscriptions
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.checkfirst.shield.core.domain.BillingCycle
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DeadlineStatus
import app.checkfirst.shield.core.domain.DeadlineType
import app.checkfirst.shield.core.domain.RiskLevel
import app.checkfirst.shield.core.engines.ActionDraftEngine
import app.checkfirst.shield.core.engines.RadarEngine
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.ui.components.AppCard
import app.checkfirst.shield.ui.components.CheckFirstCard
import app.checkfirst.shield.ui.components.CfChip
import app.checkfirst.shield.ui.components.CfTextField
import app.checkfirst.shield.ui.components.ConfirmClearAction
import app.checkfirst.shield.ui.components.EmptyState
import app.checkfirst.shield.ui.components.GroupDivider
import app.checkfirst.shield.ui.components.GroupedCard
import app.checkfirst.shield.ui.components.HeroMetric
import app.checkfirst.shield.ui.components.ListRow
import app.checkfirst.shield.ui.components.MoneyText
import app.checkfirst.shield.ui.components.ScreenScaffold
import app.checkfirst.shield.ui.components.SheetScaffold
import app.checkfirst.shield.ui.components.StaggerItem
import app.checkfirst.shield.ui.components.pressScale
import androidx.compose.foundation.interaction.MutableInteractionSource
import app.checkfirst.shield.ui.state.CheckFirstUiState
import app.checkfirst.shield.ui.theme.CheckFirstMonoFont
import app.checkfirst.shield.ui.theme.JakartaDisplayFont
import app.checkfirst.shield.ui.theme.LocalCheckFirstPalette
import kotlin.math.roundToLong

private enum class RadarFilter(val label: String) {
    ALL("All"),
    URGENT("Due Soon"),
    SUBS("Trials & Subs"),
    RETURNS("Returns"),
    REFILL("Refills"),
}

@Composable
fun RadarScreen(
    ui: CheckFirstUiState,
    showAddSheet: Boolean,
    onDismissAddSheet: () -> Unit,
    onScanBill: () -> Unit,
    onSaveDeadline: (DeadlineRecord) -> Unit,
    onToggleDone: (DeadlineRecord) -> Unit,
    onDeleteDeadlines: (Set<String>?) -> Unit,
    onShareFile: (String, String, String) -> Unit,
    onToast: (String) -> Unit,
    onRolloverDeadline: (DeadlineRecord, String) -> Unit = { _, _ -> },
    onSnoozeDeadline: (DeadlineRecord, Long) -> Unit = { _, _ -> },
    onMarkDeadlinesDone: (Set<String>) -> Unit = {},
    onOpenDocument: (String) -> Unit = {},
) {
    val p = LocalCheckFirstPalette.current
    val deadlines = remember(ui.snapshot?.deadlines) {
        ui.snapshot?.deadlines?.filter { it.deletedAtUtc == null }.orEmpty()
    }
    val active = remember(deadlines) { deadlines.filter { it.status == DeadlineStatus.ACTIVE } }
    val urgentCount = remember(active) { active.count { Formatters.formatCountdownLabel(it.dueAtUtc).urgent } }
    val subsCount = remember(active) {
        active.count { it.deadlineType == DeadlineType.SUBSCRIPTION || it.deadlineType == DeadlineType.TRIAL }
    }
    val monthlySubMinor = remember(active) {
        active
            .filter { it.deadlineType == DeadlineType.SUBSCRIPTION }
            .sumOf { d ->
                val a = d.amountMinor ?: 0L
                Formatters.monthlyEquivalentMinor(a, d.billingCycle == BillingCycle.YEARLY)
            }
    }
    val protectedValueMinor = remember(active) {
        active
            .filter { it.deadlineType == DeadlineType.RETURN || it.deadlineType == DeadlineType.WARRANTY }
            .sumOf { it.amountMinor ?: 0L }
    }

    var filter by remember { mutableStateOf(RadarFilter.ALL) }
    var selectedItem by remember { mutableStateOf<DeadlineRecord?>(null) }
    var selectMode by remember { mutableStateOf(false) }
    var selectedIds by remember { mutableStateOf(emptySet<String>()) }
    var rolloverCandidate by remember { mutableStateOf<DeadlineRecord?>(null) }

    fun handleToggleDone(dl: DeadlineRecord) {
        if (dl.status != DeadlineStatus.DONE && dl.billingCycle != BillingCycle.ONCE &&
            Formatters.nextBillingDue(dl.dueAtUtc, dl.billingCycle) != null
        ) {
            rolloverCandidate = dl
        } else {
            onToggleDone(dl)
        }
    }

    val filtered = remember(deadlines, filter) {
        deadlines
            .filter { d ->
                when (filter) {
                    RadarFilter.ALL -> true
                    RadarFilter.URGENT -> d.status == DeadlineStatus.ACTIVE && Formatters.formatCountdownLabel(d.dueAtUtc).urgent
                    RadarFilter.SUBS -> d.deadlineType == DeadlineType.SUBSCRIPTION || d.deadlineType == DeadlineType.TRIAL
                    RadarFilter.RETURNS -> d.deadlineType == DeadlineType.RETURN || d.deadlineType == DeadlineType.WARRANTY
                    RadarFilter.REFILL -> d.deadlineType == DeadlineType.REFILL
                }
            }
            .sortedWith(compareBy<DeadlineRecord> { it.status != DeadlineStatus.ACTIVE }.thenBy { it.dueAtUtc })
    }

    val isWide = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp >= 840

    // Extra bottom clearance: the extended Add FAB was covering the last
    // card's amount (screenshot). 128dp clears FAB(56) + gap + nav bar.
    val renderRadarList: @Composable () -> Unit = {
        ScreenScaffold(bottom = 128.dp) {
        item {
            StaggerItem(0) {
                AppCard {
                    Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        HeroMetric(
                            label = "Monthly subscriptions",
                            value = Formatters.formatMinorCurrency(monthlySubMinor) + " /mo",
                            // Honest caption: header is subscriptions-only while the
                            // list below also holds returns/warranties/refills.
                            subCaption = "$subsCount subscriptions · ${active.size} reminders tracked",
                            trailing = {
                                CfChip(
                                    label = "Scan Bill",
                                    icon = Icons.Rounded.UploadFile,
                                    onClick = onScanBill,
                                )
                            },
                        )
                        Text(
                            buildString {
                                append("$urgentCount due soon")
                                if (protectedValueMinor > 0) append(" · ${Formatters.formatMinorCurrency(protectedValueMinor)} protected by return windows")
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = if (urgentCount > 0) p.dangerFg else p.textMuted,
                        )
                    }
                }
            }
        }

        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(end = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                RadarFilter.entries.forEach { f ->
                    val label = if (f == RadarFilter.ALL) "All (${deadlines.size})" else f.label
                    CfChip(
                        label = label,
                        selected = filter == f,
                        onClick = { filter = f },
                    )
                }
            }
        }

        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("${filtered.size} reminders", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (selectMode && selectedIds.isNotEmpty()) {
                        TextButton(
                            onClick = {
                                onMarkDeadlinesDone(selectedIds)
                                selectedIds = emptySet()
                                selectMode = false
                            },
                        ) { Text("Done (${selectedIds.size})") }
                        TextButton(
                            onClick = {
                                onDeleteDeadlines(selectedIds)
                                selectedIds = emptySet()
                                selectMode = false
                            },
                        ) { Text("Delete (${selectedIds.size})", color = p.dangerFg) }
                    }
                    if (filtered.isNotEmpty()) {
                        TextButton(
                            onClick = {
                                selectMode = !selectMode
                                if (!selectMode) selectedIds = emptySet()
                            },
                        ) { Text(if (selectMode) "Cancel" else "Select") }
                    }
                    if (!selectMode && deadlines.isNotEmpty()) {
                        ConfirmClearAction(
                            label = "Clear All",
                            dialogTitle = "Clear All Reminders?",
                            dialogMessage = "This removes all active and completed Radar deadlines.",
                            onConfirm = { onDeleteDeadlines(null) },
                        )
                    }
                }
            }
        }

        if (filtered.isEmpty()) {
            item {
                EmptyState(
                    icon = Icons.Rounded.Schedule,
                    title = if (deadlines.isEmpty()) "No reminders tracked yet" else "No reminders in \"${filter.label}\"",
                    subtitle = "Tap + Add below or Scan Bill to track free trials, return windows, or refills.",
                    ctaLabel = "Scan Bill",
                    onCta = onScanBill,
                )
            }
        } else {
            item {
                GroupedCard {
                    Column {
                        filtered.forEachIndexed { idx, item ->
                            val cd = Formatters.formatCountdownLabel(item.dueAtUtc)
                            val done = item.status == DeadlineStatus.DONE
                            // 3-tier urgency (screenshot: "Tomorrow" was danger-pink,
                            // indistinguishable from overdue): overdue/today = HIGH,
                            // 1–3 days = WARN, later = LOW (safe). Done = subtle.
                            val overdueTier = cd.overdue || cd.daysRemaining <= 0L
                            val warnColors = p.riskColors(RiskLevel.WARN)
                            val urgentColors = p.riskColors(RiskLevel.HIGH)
                            val safeColors = p.riskColors(RiskLevel.LOW)
                            val pillBg = when {
                                done -> p.subtle
                                overdueTier -> urgentColors.first
                                cd.urgent -> warnColors.first
                                else -> safeColors.first
                            }
                            val pillFg = when {
                                done -> p.textMuted
                                overdueTier -> urgentColors.second
                                cd.urgent -> warnColors.second
                                else -> safeColors.second
                            }
                            val typeIcon = when (item.deadlineType) {
                                DeadlineType.SUBSCRIPTION -> Icons.Rounded.Subscriptions
                                DeadlineType.TRIAL -> Icons.Rounded.Autorenew
                                DeadlineType.RETURN -> Icons.AutoMirrored.Rounded.AssignmentReturn
                                DeadlineType.WARRANTY -> Icons.Rounded.VerifiedUser
                                DeadlineType.REFILL -> Icons.Rounded.Medication
                            }
                            val countdownText = if (done) "Done" else cd.label
                            val subtitleText = "${item.merchant ?: item.deadlineType.label} · ${Formatters.formatShortDate(item.dueAtUtc)}"
                            val isSelected = item.id in selectedIds
                            ListRow(
                                icon = typeIcon,
                                iconContainerColor = if (done) p.subtle else pillBg,
                                iconTint = if (done) p.textMuted else pillFg,
                                title = item.title,
                                subtitle = subtitleText,
                                titleColor = if (done) p.textMuted else p.textMain,
                                titleTextDecoration = if (done) TextDecoration.LineThrough else TextDecoration.None,
                                onClick = {
                                    if (selectMode) {
                                        selectedIds = if (isSelected) selectedIds - item.id else selectedIds + item.id
                                    } else {
                                        selectedItem = item
                                    }
                                },
                                trailing = {
                                    if (selectMode) {
                                        Checkbox(
                                            checked = isSelected,
                                            onCheckedChange = { checked ->
                                                selectedIds = if (checked) selectedIds + item.id else selectedIds - item.id
                                            },
                                        )
                                    } else {
                                        Column(
                                            horizontalAlignment = Alignment.End,
                                            verticalArrangement = Arrangement.spacedBy(4.dp),
                                        ) {
                                            Surface(shape = RoundedCornerShape(999.dp), color = pillBg) {
                                                Text(
                                                    countdownText,
                                                    color = pillFg,
                                                    fontSize = 11.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                                )
                                            }
                                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                                item.amountMinor?.let { amt ->
                                                    MoneyText(
                                                        text = Formatters.formatMinorCurrency(amt, item.currency),
                                                        fontSize = 13,
                                                    )
                                                }
                                                IconButton(
                                                    onClick = { handleToggleDone(item) },
                                                    modifier = Modifier.size(36.dp),
                                                ) {
                                                    Icon(
                                                        if (done) Icons.Rounded.CheckCircle else Icons.Rounded.CheckCircleOutline,
                                                        contentDescription = if (done) "Reopen ${item.title}" else "Mark ${item.title} done",
                                                        tint = if (done) p.safeFg else p.accent,
                                                        modifier = Modifier.size(22.dp),
                                                    )
                                                }
                                            }
                                        }
                                    }
                                },
                            )
                            if (idx < filtered.lastIndex) {
                                GroupDivider()
                            }
                        }
                    }
                }
            }
        }
        }
    }

    if (isWide) {
        Row(modifier = Modifier.fillMaxSize()) {
            Box(modifier = Modifier.weight(1f)) { renderRadarList() }
            Box(modifier = Modifier.weight(0.85f).padding(16.dp)) {
                val dl = selectedItem
                if (dl == null) {
                    EmptyState(
                        icon = Icons.Rounded.Schedule,
                        title = "Select a reminder",
                        subtitle = "Tap any Radar item on the left to view its action draft, snooze, or mark done.",
                    )
                } else {
                    val draft = remember(dl.id) { ActionDraftEngine.buildDeadlineActionDraft(dl) }
                    AppCard {
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(16.dp).verticalScroll(rememberScrollState()),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Text(dl.title, style = MaterialTheme.typography.titleLarge, color = p.textMain)
                            Text(
                                "${dl.deadlineType.label} · Due ${Formatters.formatShortDate(dl.dueAtUtc)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = p.textMuted,
                            )
                            Surface(shape = RoundedCornerShape(14.dp), color = p.subtle) {
                                Text(draft, style = MaterialTheme.typography.bodySmall, color = p.textMain, modifier = Modifier.fillMaxWidth().padding(12.dp))
                            }
                            if (dl.status == DeadlineStatus.ACTIVE) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text("Snooze:", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                                    listOf(1L to "+1d", 3L to "+3d", 7L to "+7d").forEach { (days, label) ->
                                        OutlinedButton(onClick = { onSnoozeDeadline(dl, days); selectedItem = null }) { Text(label) }
                                    }
                                }
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = { handleToggleDone(dl); selectedItem = null },
                                    colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                                ) { Text(if (dl.status == DeadlineStatus.DONE) "Reopen" else "Mark Done") }
                                if (!dl.documentId.isNullOrBlank()) {
                                    OutlinedButton(onClick = { onOpenDocument(dl.documentId); selectedItem = null }) {
                                        Text("Open Doc")
                                    }
                                }
                                TextButton(onClick = { onDeleteDeadlines(setOf(dl.id)); selectedItem = null }) {
                                    Text("Delete", color = p.dangerFg)
                                }
                            }
                        }
                    }
                }
            }
        }
    } else {
        renderRadarList()
    }

    if (showAddSheet) {
        AddReminderBottomSheet(
            onDismiss = onDismissAddSheet,
            onSave = { dl ->
                onSaveDeadline(dl)
                onDismissAddSheet()
            },
        )
    }

    if (!isWide) {
        selectedItem?.let { current ->
            DeadlineDetailBottomSheet(
                deadline = current,
                onDismiss = { selectedItem = null },
                onToggleDone = {
                    selectedItem = null
                    handleToggleDone(current)
                },
                onSnooze = { days ->
                    onSnoozeDeadline(current, days)
                    selectedItem = null
                },
                onSaveUpdated = { updated ->
                    onSaveDeadline(updated)
                    selectedItem = null
                },
                onDelete = {
                    onDeleteDeadlines(setOf(current.id))
                    selectedItem = null
                },
                onShareIcs = { name, mime, content -> onShareFile(name, mime, content) },
                onToast = onToast,
                onOpenDocument = { docId ->
                    selectedItem = null
                    onOpenDocument(docId)
                },
            )
        }
    }

    rolloverCandidate?.let { dl ->
        val nextDue = Formatters.nextBillingDue(dl.dueAtUtc, dl.billingCycle)
        AlertDialog(
            onDismissRequest = { rolloverCandidate = null },
            title = { Text("Schedule next cycle?") },
            text = {
                val nextText = nextDue?.let { Formatters.formatShortDate(it) } ?: "next cycle"
                Text("\"${dl.title}\" repeats ${dl.billingCycle.name.lowercase()}. Schedule the next reminder for $nextText, or mark it done without repeating?")
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        if (nextDue != null) onRolloverDeadline(dl, nextDue) else onToggleDone(dl)
                        rolloverCandidate = null
                    },
                ) { Text("Done — schedule next") }
            },
            dismissButton = {
                TextButton(
                    onClick = {
                        onToggleDone(dl)
                        rolloverCandidate = null
                    },
                ) { Text("Mark done (stop)") }
            },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddReminderBottomSheet(
    onDismiss: () -> Unit,
    onSave: (DeadlineRecord) -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var title by remember { mutableStateOf("") }
    var merchant by remember { mutableStateOf("") }
    var type by remember { mutableStateOf(DeadlineType.TRIAL) }
    var daysLeft by remember { mutableStateOf("7") }
    var amountText by remember { mutableStateOf("") }

    SheetScaffold(
        onDismiss = onDismiss,
        sheetState = sheetState,
        title = "Add Expiry / Renewal",
        subtitle = "Track trials, renewals, returns, warranties, and refills.",
    ) {
            CfTextField(value = title, onValueChange = { title = it }, label = { Text("Title (e.g. Adobe Trial)") }, modifier = Modifier.fillMaxWidth())
            CfTextField(value = merchant, onValueChange = { merchant = it }, label = { Text("Merchant (optional)") }, modifier = Modifier.fillMaxWidth())
            Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DeadlineType.entries.forEach { dt ->
                    CfChip(
                        label = dt.label,
                        selected = type == dt,
                        onClick = { type = dt },
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                CfTextField(
                    value = daysLeft,
                    onValueChange = { daysLeft = it.filter { c -> c.isDigit() } },
                    label = { Text("Days left") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f),
                )
                CfTextField(
                    value = amountText,
                    onValueChange = { amountText = it },
                    label = { Text("Amount") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f),
                )
            }
            Button(
                onClick = {
                    val d = (daysLeft.toLongOrNull() ?: 7L).coerceIn(0L, 1825L)
                    val amt = amountText.trim().takeIf { it.isNotEmpty() }?.let { Formatters.parseAmountToMinor(it) }
                    val now = Formatters.nowUtcIso()
                    onSave(
                        DeadlineRecord(
                            id = Formatters.newId(),
                            deadlineType = type,
                            title = title.trim().ifEmpty { "${type.label} Reminder" },
                            merchant = merchant.trim().takeIf { it.isNotEmpty() },
                            amountMinor = amt,
                            currency = "INR",
                            billingCycle = if (type == DeadlineType.SUBSCRIPTION || type == DeadlineType.TRIAL) BillingCycle.MONTHLY else BillingCycle.ONCE,
                            dueAtUtc = Formatters.daysFromNowIso(d),
                            status = DeadlineStatus.ACTIVE,
                            createdAtUtc = now,
                            updatedAtUtc = now,
                        )
                    )
                },
                modifier = Modifier.fillMaxWidth().height(48.dp),
                colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
            ) {
                Text("Save Reminder")
            }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DeadlineDetailBottomSheet(
    deadline: DeadlineRecord,
    onDismiss: () -> Unit,
    onToggleDone: () -> Unit,
    onSnooze: (Long) -> Unit = {},
    onSaveUpdated: (DeadlineRecord) -> Unit,
    onDelete: () -> Unit,
    onShareIcs: (String, String, String) -> Unit,
    onToast: (String) -> Unit,
    onOpenDocument: (String) -> Unit = {},
) {
    val context = LocalContext.current
    val p = LocalCheckFirstPalette.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var editing by remember(deadline.id) { mutableStateOf(false) }
    var editTitle by remember(deadline.id) { mutableStateOf(deadline.title) }
    var editMerchant by remember(deadline.id) { mutableStateOf(deadline.merchant.orEmpty()) }
    var editType by remember(deadline.id) { mutableStateOf(deadline.deadlineType) }
    var editAmount by remember(deadline.id) { mutableStateOf(deadline.amountMinor?.let { Formatters.formatMinorInputString(it) }.orEmpty()) }
    val draft = remember(deadline.id) { ActionDraftEngine.buildDeadlineActionDraft(deadline) }

    SheetScaffold(
        onDismiss = onDismiss,
        sheetState = sheetState,
        title = if (editing) "Edit Reminder" else deadline.title,
        subtitle = "${deadline.deadlineType.label} · Due ${Formatters.formatShortDate(deadline.dueAtUtc)}",
    ) {
            if (!editing) {
                Surface(shape = RoundedCornerShape(14.dp), color = p.subtle) {
                    Text(draft, style = MaterialTheme.typography.bodySmall, color = p.textMain, modifier = Modifier.fillMaxWidth().padding(12.dp))
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = {
                            if (!MediaAndApkBridge.insertCalendarEvent(context, deadline)) {
                                onShareIcs("reminder.ics", "text/calendar", RadarEngine.buildIcsContent(deadline))
                            }
                        },
                        modifier = Modifier.weight(1f),
                    ) {
                        Icon(Icons.Rounded.CalendarMonth, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Calendar", fontSize = 12.sp)
                    }
                    OutlinedButton(
                        onClick = {
                            MediaAndApkBridge.copyToClipboard(context, "Cancel Draft", draft)
                            onToast("Copied action draft")
                        },
                        modifier = Modifier.weight(1f),
                    ) {
                        Icon(Icons.Rounded.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Copy Draft", fontSize = 12.sp)
                    }
                    Button(
                        onClick = { MediaAndApkBridge.sharePlainText(context, deadline.title, draft) },
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                    ) {
                        Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Send", fontSize = 12.sp)
                    }
                }
                if (deadline.status == DeadlineStatus.ACTIVE) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Snooze:", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                        listOf(1L to "+1d", 3L to "+3d", 7L to "+7d").forEach { (days, label) ->
                            OutlinedButton(
                                onClick = { onSnooze(days) },
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                            ) {
                                Text(label, fontSize = 12.sp)
                            }
                        }
                    }
                }
                if (!deadline.documentId.isNullOrBlank()) {
                    OutlinedButton(
                        onClick = { onOpenDocument(deadline.documentId) },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("Open Source Document in Vault", fontSize = 12.sp)
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(onClick = { editing = true }) { Text("Edit") }
                    TextButton(onClick = onToggleDone) { Text(if (deadline.status == DeadlineStatus.DONE) "Reopen" else "Mark Done") }
                    TextButton(onClick = onDelete) { Text("Delete", color = p.dangerFg) }
                }
            } else {
                CfTextField(value = editTitle, onValueChange = { editTitle = it }, label = { Text("Title") }, modifier = Modifier.fillMaxWidth())
                CfTextField(value = editMerchant, onValueChange = { editMerchant = it }, label = { Text("Merchant") }, modifier = Modifier.fillMaxWidth())
                Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    DeadlineType.entries.forEach { dt ->
                        CfChip(
                            label = dt.label,
                            selected = editType == dt,
                            onClick = { editType = dt },
                        )
                    }
                }
                CfTextField(
                    value = editAmount,
                    onValueChange = { editAmount = it },
                    label = { Text("Amount (optional)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { editing = false }, modifier = Modifier.weight(1f)) { Text("Cancel") }
                    Button(
                        onClick = {
                            val parsedAmt = editAmount.trim().takeIf { it.isNotEmpty() }?.let { Formatters.parseAmountToMinor(it) }
                            onSaveUpdated(
                                deadline.copy(
                                    title = editTitle.trim().ifEmpty { deadline.title },
                                    merchant = editMerchant.trim().ifEmpty { null },
                                    deadlineType = editType,
                                    amountMinor = parsedAmt,
                                    updatedAtUtc = Formatters.nowUtcIso(),
                                )
                            )
                        },
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                    ) { Text("Save") }
                }
            }
    }
}
