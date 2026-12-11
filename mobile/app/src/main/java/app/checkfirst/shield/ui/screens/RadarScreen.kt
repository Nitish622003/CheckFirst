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
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Subscriptions
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import app.checkfirst.shield.core.engines.ActionDraftEngine
import app.checkfirst.shield.core.engines.RadarEngine
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.ui.components.CheckFirstCard
import app.checkfirst.shield.ui.components.ConfirmClearAction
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
) {
    val p = LocalCheckFirstPalette.current
    val deadlines = remember(ui.snapshot?.deadlines) {
        ui.snapshot?.deadlines?.filter { it.deletedAtUtc == null }.orEmpty()
    }
    val active = remember(deadlines) { deadlines.filter { it.status == DeadlineStatus.ACTIVE } }
    val urgentCount = remember(active) { active.count { Formatters.formatCountdownLabel(it.dueAtUtc).urgent } }
    val monthlySubMinor = remember(active) {
        active
            .filter { it.deadlineType == DeadlineType.SUBSCRIPTION }
            .sumOf { d ->
                val a = d.amountMinor ?: 0L
                if (d.billingCycle == BillingCycle.YEARLY) (a / 12.0).roundToLong() else a
            }
    }
    val protectedValueMinor = remember(active) {
        active
            .filter { it.deadlineType == DeadlineType.RETURN || it.deadlineType == DeadlineType.WARRANTY }
            .sumOf { it.amountMinor ?: 0L }
    }

    var filter by remember { mutableStateOf(RadarFilter.ALL) }
    var selectedItem by remember { mutableStateOf<DeadlineRecord?>(null) }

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

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            CheckFirstCard {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                        Column {
                            Text("Monthly Subscriptions", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                            Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    Formatters.formatMinorCurrency(monthlySubMinor),
                                    fontFamily = JakartaDisplayFont,
                                    fontSize = 30.sp,
                                    fontWeight = FontWeight.ExtraBold,
                                    letterSpacing = (-0.8).sp,
                                    color = p.textMain,
                                )
                                Text("/mo", style = MaterialTheme.typography.bodyMedium, color = p.textMuted, modifier = Modifier.padding(bottom = 4.dp))
                            }
                        }
                        Surface(
                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable(onClick = onScanBill),
                            color = p.subtle,
                        ) {
                            Row(modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Rounded.UploadFile, contentDescription = null, tint = p.accent, modifier = Modifier.size(16.dp))
                                Text("Scan Bill", style = MaterialTheme.typography.labelMedium, color = p.textMain)
                            }
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Surface(
                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable {
                                filter = if (filter == RadarFilter.URGENT) RadarFilter.ALL else RadarFilter.URGENT
                            },
                            color = if (urgentCount > 0) p.dangerBg else p.safeBg,
                        ) {
                            Text(
                                "$urgentCount Due Soon",
                                color = if (urgentCount > 0) p.dangerFg else p.safeFg,
                                style = MaterialTheme.typography.labelMedium,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                            )
                        }
                        Surface(
                            modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable {
                                filter = if (filter == RadarFilter.RETURNS) RadarFilter.ALL else RadarFilter.RETURNS
                            },
                            color = p.subtle,
                        ) {
                            Text(
                                "${Formatters.formatMinorCurrency(protectedValueMinor)} Protected",
                                color = p.textMain,
                                style = MaterialTheme.typography.labelMedium,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                            )
                        }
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
            ) {
                RadarFilter.entries.forEach { f ->
                    val label = if (f == RadarFilter.ALL) "All (${deadlines.size})" else f.label
                    FilterChip(
                        selected = filter == f,
                        onClick = { filter = f },
                        label = { Text(label, fontSize = 12.sp) },
                        shape = RoundedCornerShape(999.dp),
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = p.accent,
                            selectedLabelColor = p.accentInk,
                        ),
                    )
                }
            }
        }

        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("${filtered.size} reminders", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                if (deadlines.isNotEmpty()) {
                    ConfirmClearAction(
                        label = "Clear All",
                        dialogTitle = "Clear All Reminders?",
                        dialogMessage = "This removes all active and completed Radar deadlines.",
                        onConfirm = { onDeleteDeadlines(null) },
                    )
                }
            }
        }

        if (filtered.isEmpty()) {
            item {
                CheckFirstCard {
                    Column(modifier = Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            if (deadlines.isEmpty()) "No reminders tracked yet" else "No reminders in \"${filter.label}\"",
                            style = MaterialTheme.typography.titleMedium,
                            color = p.textMain,
                        )
                        Text("Tap + Add below or Scan Bill to track free trials, return windows, or refills.", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                    }
                }
            }
        } else {
            itemsIndexed(filtered, key = { _, item -> item.id }) { idx, item ->
                val cd = Formatters.formatCountdownLabel(item.dueAtUtc)
                val done = item.status == DeadlineStatus.DONE
                val pillBg = if (done) p.subtle else if (cd.urgent) p.dangerBg else p.safeBg
                val pillFg = if (done) p.textMuted else if (cd.urgent) p.dangerFg else p.safeFg
                Surface(
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).clickable { selectedItem = item },
                    shape = RoundedCornerShape(16.dp),
                    color = p.card,
                    border = androidx.compose.foundation.BorderStroke(p.borderWidth.takeIf { it > 0.dp } ?: 0.5.dp, p.borderLine),
                ) {
                    val typeIcon = when (item.deadlineType) {
                        DeadlineType.SUBSCRIPTION -> Icons.Rounded.Subscriptions
                        DeadlineType.TRIAL -> Icons.Rounded.Autorenew
                        DeadlineType.RETURN -> Icons.AutoMirrored.Rounded.AssignmentReturn
                        DeadlineType.WARRANTY -> Icons.Rounded.VerifiedUser
                        DeadlineType.REFILL -> Icons.Rounded.Medication
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 13.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (done) p.subtle else pillBg,
                            modifier = Modifier.size(40.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    typeIcon,
                                    contentDescription = null,
                                    tint = if (done) p.textMuted else pillFg,
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                        }
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                item.title,
                                style = MaterialTheme.typography.titleMedium,
                                fontSize = 15.sp,
                                color = if (done) p.textMuted else p.textMain,
                                textDecoration = if (done) TextDecoration.LineThrough else TextDecoration.None,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Surface(shape = RoundedCornerShape(999.dp), color = pillBg) {
                                    Text(
                                        if (done) "Done" else cd.label,
                                        color = pillFg,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                                    )
                                }
                                Text(
                                    "${item.merchant ?: item.deadlineType.label} · ${Formatters.formatShortDate(item.dueAtUtc)}",
                                    fontSize = 12.sp,
                                    color = p.textMuted,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f, fill = false),
                                )
                            }
                        }
                        item.amountMinor?.let { amt ->
                            Text(
                                Formatters.formatMinorCurrency(amt, item.currency),
                                fontFamily = CheckFirstMonoFont,
                                fontWeight = FontWeight.Bold,
                                fontSize = 14.sp,
                                color = p.textMain,
                            )
                        }
                        IconButton(onClick = { onToggleDone(item) }) {
                            Icon(
                                if (done) Icons.Rounded.CheckCircle else Icons.Rounded.CheckCircleOutline,
                                contentDescription = if (done) "Reopen ${item.title}" else "Mark ${item.title} done",
                                tint = if (done) p.safeFg else p.accent,
                            )
                        }
                    }
                }
            }
        }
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

    selectedItem?.let { current ->
        DeadlineDetailBottomSheet(
            deadline = current,
            onDismiss = { selectedItem = null },
            onToggleDone = {
                onToggleDone(current)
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

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = p.card) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .imePadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Add Expiry / Renewal", style = MaterialTheme.typography.titleLarge, color = p.textMain)
            OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Title (e.g. Adobe Trial)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            OutlinedTextField(value = merchant, onValueChange = { merchant = it }, label = { Text("Merchant (optional)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
            Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DeadlineType.entries.forEach { dt ->
                    FilterChip(
                        selected = type == dt,
                        onClick = { type = dt },
                        label = { Text(dt.label, fontSize = 12.sp) },
                        shape = RoundedCornerShape(999.dp),
                        colors = FilterChipDefaults.filterChipColors(selectedContainerColor = p.accent, selectedLabelColor = p.accentInk),
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = daysLeft,
                    onValueChange = { daysLeft = it.filter { c -> c.isDigit() } },
                    label = { Text("Days left") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f),
                    singleLine = true,
                )
                OutlinedTextField(
                    value = amountText,
                    onValueChange = { amountText = it },
                    label = { Text("Amount") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f),
                    singleLine = true,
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
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DeadlineDetailBottomSheet(
    deadline: DeadlineRecord,
    onDismiss: () -> Unit,
    onToggleDone: () -> Unit,
    onSaveUpdated: (DeadlineRecord) -> Unit,
    onDelete: () -> Unit,
    onShareIcs: (String, String, String) -> Unit,
    onToast: (String) -> Unit,
) {
    val context = LocalContext.current
    val p = LocalCheckFirstPalette.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var editing by remember(deadline.id) { mutableStateOf(false) }
    var editTitle by remember(deadline.id) { mutableStateOf(deadline.title) }
    var editMerchant by remember(deadline.id) { mutableStateOf(deadline.merchant.orEmpty()) }
    var editType by remember(deadline.id) { mutableStateOf(deadline.deadlineType) }
    var editAmount by remember(deadline.id) { mutableStateOf(deadline.amountMinor?.let { String.format(java.util.Locale.US, "%.2f", it / 100.0).removeSuffix(".00") }.orEmpty()) }
    val draft = remember(deadline.id) { ActionDraftEngine.buildDeadlineActionDraft(deadline) }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = p.card) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .imePadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (!editing) {
                Text(deadline.title, style = MaterialTheme.typography.titleLarge, color = p.textMain)
                Text("${deadline.deadlineType.label} · Due ${Formatters.formatShortDate(deadline.dueAtUtc)}", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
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
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(onClick = { editing = true }) { Text("Edit") }
                    TextButton(onClick = onToggleDone) { Text(if (deadline.status == DeadlineStatus.DONE) "Reopen" else "Mark Done") }
                    TextButton(onClick = onDelete) { Text("Delete", color = p.dangerFg) }
                }
            } else {
                Text("Edit Reminder", style = MaterialTheme.typography.titleLarge, color = p.textMain)
                OutlinedTextField(value = editTitle, onValueChange = { editTitle = it }, label = { Text("Title") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                OutlinedTextField(value = editMerchant, onValueChange = { editMerchant = it }, label = { Text("Merchant") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    DeadlineType.entries.forEach { dt ->
                        FilterChip(
                            selected = editType == dt,
                            onClick = { editType = dt },
                            label = { Text(dt.label, fontSize = 12.sp) },
                            shape = RoundedCornerShape(999.dp),
                            colors = FilterChipDefaults.filterChipColors(selectedContainerColor = p.accent, selectedLabelColor = p.accentInk),
                        )
                    }
                }
                OutlinedTextField(
                    value = editAmount,
                    onValueChange = { editAmount = it },
                    label = { Text("Amount (optional)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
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
}
