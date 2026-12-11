package app.checkfirst.shield.ui.screens

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ReceiptLong
import androidx.compose.material.icons.automirrored.rounded.TrendingUp
import androidx.compose.material.icons.rounded.CheckBox
import androidx.compose.material.icons.rounded.CheckBoxOutlineBlank
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ConfirmationNumber
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Gavel
import androidx.compose.material.icons.rounded.MailOutline
import androidx.compose.material.icons.rounded.PushPin
import androidx.compose.material.icons.rounded.RequestQuote
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Sms
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.checkfirst.shield.core.domain.DocType
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.domain.SpendPulseSummary
import app.checkfirst.shield.core.engines.ActionDraftEngine
import app.checkfirst.shield.core.engines.SpendPulseEngine
import app.checkfirst.shield.core.engines.VaultSearchEngine
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.ui.components.CheckFirstCard
import app.checkfirst.shield.ui.components.ConfirmClearAction
import app.checkfirst.shield.ui.state.CheckFirstUiState
import app.checkfirst.shield.ui.theme.CheckFirstMonoFont
import app.checkfirst.shield.ui.theme.LocalCheckFirstPalette
import com.patrykandpatrick.vico.compose.cartesian.CartesianChartHost
import com.patrykandpatrick.vico.compose.cartesian.axis.rememberBottom
import com.patrykandpatrick.vico.compose.cartesian.axis.rememberStart
import com.patrykandpatrick.vico.compose.cartesian.layer.rememberColumnCartesianLayer
import com.patrykandpatrick.vico.compose.cartesian.rememberCartesianChart
import com.patrykandpatrick.vico.core.cartesian.axis.HorizontalAxis
import com.patrykandpatrick.vico.core.cartesian.axis.VerticalAxis
import com.patrykandpatrick.vico.core.cartesian.data.CartesianChartModelProducer
import com.patrykandpatrick.vico.core.cartesian.data.columnSeries

@Composable
fun VaultScreen(
    ui: CheckFirstUiState,
    onQueryChange: (String) -> Unit,
    onFilterChange: (DocType?) -> Unit,
    onTogglePinnedOnly: () -> Unit,
    onSaveDocument: (DocumentRecord) -> Unit,
    onDeleteDocuments: (Set<String>?) -> Unit,
    onSendToCheck: (String) -> Unit,
    onSweepAutoInbox: () -> Unit,
    onShareFile: (String, String, String) -> Unit,
    onClearHistory: () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    val allDocs = ui.snapshot?.documents.orEmpty()
    val allDeadlines = ui.snapshot?.deadlines.orEmpty()
    val history = remember(ui.snapshot?.checkHistory) {
        ui.snapshot?.checkHistory?.filter { it.deletedAtUtc == null }.orEmpty()
    }

    val searchResults = remember(allDocs, ui.vaultQuery, ui.vaultFilter, ui.vaultPinnedOnly) {
        VaultSearchEngine.search(
            documents = allDocs,
            query = ui.vaultQuery,
            filterType = ui.vaultFilter,
            pinnedOnly = ui.vaultPinnedOnly,
        )
    }
    val spendPulse = remember(allDocs, allDeadlines) {
        SpendPulseEngine.compute(allDocs, allDeadlines)
    }

    var showHistoryLog by rememberSaveable { mutableStateOf(false) }
    var selectMode by rememberSaveable { mutableStateOf(false) }
    val selectedIds = remember { mutableStateListOf<String>() }
    var activeDoc by remember { mutableStateOf<DocumentRecord?>(null) }
    var showPulseSheet by rememberSaveable { mutableStateOf(false) }

    val filterChoices: List<Pair<DocType?, String>> = listOf(
        null to "All",
        DocType.RECEIPT to "Receipts",
        DocType.BILL to "Bills",
        DocType.TICKET to "Tickets",
        DocType.CONTRACT to "Contracts",
        DocType.MESSAGE to "Messages",
    )

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = ui.vaultQuery,
                    onValueChange = onQueryChange,
                    modifier = Modifier.weight(1f),
                    singleLine = true,
                    placeholder = { Text("Search bills, receipts, tickets...", fontSize = 14.sp, color = p.textMuted) },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, tint = p.textMuted) },
                    trailingIcon = {
                        if (ui.vaultQuery.isNotEmpty()) {
                            IconButton(onClick = { onQueryChange("") }) {
                                Icon(Icons.Rounded.Close, contentDescription = "Clear search", tint = p.textMuted)
                            }
                        }
                    },
                    shape = RoundedCornerShape(999.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = p.card,
                        unfocusedContainerColor = p.card,
                        focusedBorderColor = p.accent,
                        unfocusedBorderColor = Color.Transparent,
                        focusedTextColor = p.textMain,
                        unfocusedTextColor = p.textMain,
                    ),
                )
                Surface(
                    modifier = Modifier
                        .size(48.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .semantics {
                            role = Role.Button
                            selected = selectMode
                            contentDescription = if (selectMode) "Exit bundle select mode" else "Select items for bundle"
                        }
                        .clickable {
                            selectMode = !selectMode
                            if (!selectMode) selectedIds.clear()
                        },
                    shape = RoundedCornerShape(999.dp),
                    color = if (selectMode) p.accent else p.card,
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(Icons.Rounded.CheckBox, contentDescription = "Select bundle", tint = if (selectMode) p.accentInk else p.textMain, modifier = Modifier.size(20.dp))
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
                filterChoices.forEach { (docType, label) ->
                    val active = !showHistoryLog && !ui.vaultPinnedOnly && ui.vaultFilter == docType
                    FilterChip(
                        selected = active,
                        onClick = { showHistoryLog = false; onFilterChange(docType) },
                        label = { Text(label, fontSize = 12.sp) },
                        shape = RoundedCornerShape(999.dp),
                        colors = FilterChipDefaults.filterChipColors(selectedContainerColor = p.accent, selectedLabelColor = p.accentInk),
                    )
                }
                FilterChip(
                    selected = !showHistoryLog && ui.vaultPinnedOnly,
                    onClick = { showHistoryLog = false; onTogglePinnedOnly() },
                    leadingIcon = { Icon(Icons.Rounded.PushPin, contentDescription = null, modifier = Modifier.size(14.dp)) },
                    label = { Text("Pinned", fontSize = 12.sp) },
                    shape = RoundedCornerShape(999.dp),
                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = p.accent, selectedLabelColor = p.accentInk),
                )
                FilterChip(
                    selected = showHistoryLog,
                    onClick = { showHistoryLog = !showHistoryLog },
                    label = { Text("Log (${history.size})", fontSize = 12.sp) },
                    shape = RoundedCornerShape(999.dp),
                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = p.accent, selectedLabelColor = p.accentInk),
                )
            }
        }

        if (!showHistoryLog) {
            item {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    CheckFirstCard(modifier = Modifier.weight(1f), onClick = { showPulseSheet = true }) {
                        Row(modifier = Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                            Surface(shape = RoundedCornerShape(12.dp), color = p.accentSoft, modifier = Modifier.size(38.dp)) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(Icons.AutoMirrored.Rounded.TrendingUp, contentDescription = null, tint = p.accent, modifier = Modifier.size(20.dp))
                                }
                            }
                            Column {
                                Text(Formatters.formatMinorCurrency(spendPulse.monthSpendMinor, spendPulse.primaryCurrency), fontWeight = FontWeight.Bold, fontSize = 15.sp, color = p.textMain)
                                Text("30d Spend", fontSize = 11.sp, color = p.textMuted)
                            }
                        }
                    }
                    CheckFirstCard(modifier = Modifier.weight(1f), onClick = onSweepAutoInbox) {
                        Row(modifier = Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                            Surface(shape = RoundedCornerShape(12.dp), color = p.accentSoft, modifier = Modifier.size(38.dp)) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(Icons.Rounded.MailOutline, contentDescription = null, tint = p.accent, modifier = Modifier.size(20.dp))
                                }
                            }
                            Column {
                                Text("Auto Inbox", fontWeight = FontWeight.Bold, fontSize = 15.sp, color = p.textMain)
                                Text("Sweep Photos", fontSize = 11.sp, color = p.textMuted)
                            }
                        }
                    }
                }
            }

            if (selectMode) {
                item {
                    val activeSelectedIds = remember(allDocs, selectedIds.toList()) {
                        val valid = allDocs.filter { it.deletedAtUtc == null }.mapTo(hashSetOf()) { it.id }
                        selectedIds.filter { it in valid }.toSet()
                    }
                    CheckFirstCard(containerColor = p.accentSoft) {
                        Row(modifier = Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("${activeSelectedIds.size} selected", fontWeight = FontWeight.Bold, color = p.accent)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                OutlinedButton(
                                    enabled = activeSelectedIds.isNotEmpty(),
                                    onClick = {
                                        onDeleteDocuments(activeSelectedIds)
                                        selectedIds.clear()
                                        selectMode = false
                                    },
                                ) {
                                    Icon(Icons.Rounded.Delete, contentDescription = null, tint = p.dangerFg, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Delete", fontSize = 12.sp, color = p.dangerFg)
                                }
                                Button(
                                    enabled = activeSelectedIds.isNotEmpty(),
                                    onClick = {
                                        val chosen = allDocs.filter { it.id in activeSelectedIds }
                                        val html = ActionDraftEngine.buildHtmlClaimPacket(chosen, allDeadlines.filter { it.documentId in activeSelectedIds && it.deletedAtUtc == null })
                                        onShareFile("checkfirst_claim_packet.html", "text/html", html)
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                                ) {
                                    Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("Claim Packet", fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
            }

            item {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("${searchResults.size} items", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                    if (allDocs.any { it.deletedAtUtc == null }) {
                        ConfirmClearAction(
                            label = "Clear All",
                            dialogTitle = "Clear All Vault Items?",
                            dialogMessage = "All saved receipts, bills, contracts, and tickets will be removed.",
                            onConfirm = { onDeleteDocuments(null) },
                        )
                    }
                }
            }

            if (searchResults.isEmpty()) {
                item {
                    CheckFirstCard {
                        Column(modifier = Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("No saved items match", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                            Text("Tap Scan below to save receipts, tickets, or bills via ML Kit OCR.", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                        }
                    }
                }
            } else {
                items(searchResults, key = { it.document.id }) { scored ->
                    val doc = scored.document
                    val isChecked = doc.id in selectedIds
                    Surface(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(16.dp))
                            .semantics {
                                if (selectMode) stateDescription = if (isChecked) "Selected" else "Not selected"
                            }
                            .clickable {
                                if (selectMode) {
                                    if (isChecked) selectedIds.remove(doc.id) else selectedIds.add(doc.id)
                                } else {
                                    activeDoc = doc
                                }
                            },
                        shape = RoundedCornerShape(16.dp),
                        color = p.card,
                        border = BorderStroke(p.borderWidth.takeIf { it > 0.dp } ?: 0.5.dp, p.borderLine),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 13.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (selectMode) {
                                Icon(
                                    if (isChecked) Icons.Rounded.CheckBox else Icons.Rounded.CheckBoxOutlineBlank,
                                    contentDescription = if (isChecked) "Deselect ${doc.title}" else "Select ${doc.title}",
                                    tint = if (isChecked) p.accent else p.textMuted,
                                )
                            } else {
                                val docIcon = when (doc.docType) {
                                    DocType.RECEIPT -> Icons.AutoMirrored.Rounded.ReceiptLong
                                    DocType.BILL -> Icons.Rounded.RequestQuote
                                    DocType.CONTRACT -> Icons.Rounded.Gavel
                                    DocType.MESSAGE -> Icons.Rounded.Sms
                                    DocType.TICKET -> Icons.Rounded.ConfirmationNumber
                                    DocType.OTHER -> Icons.Rounded.Description
                                }
                                Surface(shape = RoundedCornerShape(12.dp), color = p.accentSoft, modifier = Modifier.size(40.dp)) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(docIcon, contentDescription = null, tint = p.accent, modifier = Modifier.size(20.dp))
                                    }
                                }
                            }
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    Text(doc.title, style = MaterialTheme.typography.titleMedium, fontSize = 15.sp, color = p.textMain, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                    doc.amountMinor?.let { amt ->
                                        Text(Formatters.formatMinorCurrency(amt, doc.currency), fontFamily = CheckFirstMonoFont, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = p.textMain, modifier = Modifier.padding(start = 8.dp))
                                    }
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Surface(shape = RoundedCornerShape(999.dp), color = p.subtle) {
                                        Text(doc.docType.label, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = p.textMain, modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp))
                                    }
                                    if (doc.pinned) {
                                        Surface(shape = RoundedCornerShape(999.dp), color = p.accentSoft) {
                                            Text("Pinned", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = p.accent, modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp))
                                        }
                                    }
                                    Text("${doc.merchant ?: ""} · ${Formatters.formatShortDate(doc.docDateUtc ?: doc.createdAtUtc)}".trimStart(' ', '·', ' '), fontSize = 12.sp, color = p.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                }
            }
        } else {
            item {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Scan Log (${history.size})", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                    if (history.isNotEmpty()) {
                        ConfirmClearAction(
                            label = "Clear Log",
                            dialogTitle = "Clear Scan Log?",
                            dialogMessage = "Recent scan history entries will be removed.",
                            onConfirm = onClearHistory,
                        )
                    }
                }
            }
            if (history.isEmpty()) {
                item {
                    CheckFirstCard {
                        Column(modifier = Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("No scan history yet", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                            Text("Run any check in the Check tab and it will appear here.", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                        }
                    }
                }
            } else {
                items(history, key = { it.id }) { h ->
                    val (_, fg, _) = p.riskColors(h.riskLevel)
                    Surface(
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).clickable { onSendToCheck(h.fullText ?: h.snippet) },
                        shape = RoundedCornerShape(16.dp),
                        color = p.card,
                        border = BorderStroke(p.borderWidth.takeIf { it > 0.dp } ?: 0.5.dp, p.borderLine),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(14.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(h.headline, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = p.textMain, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text("${h.kind.label} · ${Formatters.formatShortDate(h.analyzedAtUtc)}", fontSize = 12.sp, color = p.textMuted)
                            }
                            Text("${h.score}%", color = fg, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        }
                    }
                }
            }
        }
    }

    activeDoc?.let { doc ->
        DocumentDetailBottomSheet(
            doc = doc,
            onDismiss = { activeDoc = null },
            onSave = { updated -> onSaveDocument(updated); activeDoc = null },
            onDelete = { onDeleteDocuments(setOf(doc.id)); activeDoc = null },
            onSendToCheck = { onSendToCheck(doc.rawText); activeDoc = null },
        )
    }

    if (showPulseSheet) {
        SpendPulseBottomSheet(pulse = spendPulse, onDismiss = { showPulseSheet = false })
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DocumentDetailBottomSheet(
    doc: DocumentRecord,
    onDismiss: () -> Unit,
    onSave: (DocumentRecord) -> Unit,
    onDelete: () -> Unit,
    onSendToCheck: () -> Unit,
) {
    val context = LocalContext.current
    val p = LocalCheckFirstPalette.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var editing by remember { mutableStateOf(false) }
    var title by remember(doc.id) { mutableStateOf(doc.title) }
    var merchant by remember(doc.id) { mutableStateOf(doc.merchant.orEmpty()) }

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
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(doc.title, style = MaterialTheme.typography.titleLarge, color = p.textMain)
                        Text("${doc.docType.label}${doc.merchant?.let { " · $it" }.orEmpty()}", fontSize = 13.sp, color = p.textMuted)
                    }
                    doc.amountMinor?.let { amt ->
                        Text(Formatters.formatMinorCurrency(amt, doc.currency), fontWeight = FontWeight.Bold, fontSize = 18.sp, color = p.accent)
                    }
                }
                Surface(shape = RoundedCornerShape(14.dp), color = p.subtle) {
                    Box(modifier = Modifier.fillMaxWidth().heightIn(max = 260.dp).verticalScroll(rememberScrollState())) {
                        Text(doc.rawText, fontSize = 13.sp, color = p.textMain, modifier = Modifier.fillMaxWidth().padding(12.dp))
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        onSave(doc.copy(pinned = !doc.pinned, updatedAtUtc = Formatters.nowUtcIso()))
                    }, modifier = Modifier.weight(1f)) {
                        Text(if (doc.pinned) "Unpin" else "Pin", fontSize = 12.sp)
                    }
                    OutlinedButton(onClick = {
                        MediaAndApkBridge.sharePlainText(context, doc.title, "${doc.title}\n\n${doc.rawText}")
                    }, modifier = Modifier.weight(1f)) {
                        Text("Share", fontSize = 12.sp)
                    }
                    Button(
                        onClick = onSendToCheck,
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                    ) {
                        Icon(Icons.Rounded.Security, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Analyze", fontSize = 12.sp)
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(onClick = { editing = true }) { Text("Edit Details") }
                    TextButton(onClick = onDelete) { Text("Delete", color = p.dangerFg) }
                }
            } else {
                Text("Edit Vault Item", style = MaterialTheme.typography.titleLarge, color = p.textMain)
                OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Title") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = merchant, onValueChange = { merchant = it }, label = { Text("Merchant") }, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { editing = false }, modifier = Modifier.weight(1f)) { Text("Cancel") }
                    Button(
                        onClick = { onSave(doc.copy(title = title.trim().ifEmpty { doc.title }, merchant = merchant.trim().ifEmpty { null }, updatedAtUtc = Formatters.nowUtcIso())) },
                        modifier = Modifier.weight(1f),
                    ) { Text("Save") }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SpendPulseBottomSheet(pulse: SpendPulseSummary, onDismiss: () -> Unit) {
    val p = LocalCheckFirstPalette.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = p.card) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("30-Day Spend Pulse", style = MaterialTheme.typography.titleLarge, color = p.textMain)
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Surface(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp), color = p.subtle) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text("30d Tracked", fontSize = 11.sp, color = p.textMuted)
                        Text(Formatters.formatMinorCurrency(pulse.monthSpendMinor, pulse.primaryCurrency), fontFamily = CheckFirstMonoFont, fontWeight = FontWeight.Bold, fontSize = 17.sp, color = p.textMain)
                    }
                }
                Surface(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp), color = p.subtle) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text("Yearly Subs", fontSize = 11.sp, color = p.textMuted)
                        Text(Formatters.formatMinorCurrency(pulse.annualizedRecurringMinor, pulse.primaryCurrency), fontFamily = CheckFirstMonoFont, fontWeight = FontWeight.Bold, fontSize = 17.sp, color = p.textMain)
                    }
                }
            }
            if (pulse.topMerchants.isEmpty() && pulse.leakWarnings.isEmpty()) {
                Text("Save receipts or add subscriptions to see spend trends and leak alerts.", fontSize = 13.sp, color = p.textMuted)
            }
            if (pulse.topMerchants.isNotEmpty()) {
                val modelProducer = remember { CartesianChartModelProducer() }
                LaunchedEffect(pulse.topMerchants) {
                    val values = pulse.topMerchants.map { (it.totalMinor / 100.0).coerceAtLeast(1.0) }
                    modelProducer.runTransaction {
                        columnSeries { series(values) }
                    }
                }
                Text("Top Merchants Chart", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                Surface(shape = RoundedCornerShape(16.dp), color = p.subtle) {
                    CartesianChartHost(
                        chart = rememberCartesianChart(
                            rememberColumnCartesianLayer(),
                            startAxis = VerticalAxis.rememberStart(),
                            bottomAxis = HorizontalAxis.rememberBottom(),
                        ),
                        modelProducer = modelProducer,
                        modifier = Modifier.fillMaxWidth().height(170.dp).padding(12.dp),
                    )
                }
                Text("Merchant Breakdown", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                val maxAmt = pulse.topMerchants.maxOf { it.totalMinor }.coerceAtLeast(1L)
                pulse.topMerchants.forEach { m ->
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(m.merchant, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = p.textMain, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end = 8.dp))
                            Text(Formatters.formatMinorCurrency(m.totalMinor, pulse.primaryCurrency), fontFamily = CheckFirstMonoFont, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = p.textMain)
                        }
                        LinearProgressIndicator(
                            progress = { (m.totalMinor.toFloat() / maxAmt.toFloat()).coerceIn(0f, 1f) },
                            modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(999.dp)),
                            color = p.accent,
                            trackColor = p.subtle,
                        )
                    }
                }
            }
            if (pulse.leakWarnings.isNotEmpty()) {
                Text("Signals & Leaks", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                pulse.leakWarnings.forEach { w ->
                    Surface(shape = RoundedCornerShape(12.dp), color = p.warnBg) {
                        Text("• $w", fontSize = 12.sp, color = p.warnFg, modifier = Modifier.fillMaxWidth().padding(10.dp))
                    }
                }
            }
        }
    }
}
