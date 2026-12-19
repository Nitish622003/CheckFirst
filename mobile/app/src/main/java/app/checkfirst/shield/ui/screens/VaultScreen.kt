package app.checkfirst.shield.ui.screens

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.material.icons.rounded.FolderOpen
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Gavel
import androidx.compose.material.icons.rounded.MailOutline
import androidx.compose.material.icons.rounded.MedicalServices
import androidx.compose.material.icons.rounded.PushPin
import androidx.compose.material.icons.rounded.RequestQuote
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Sms
import androidx.compose.material3.AlertDialog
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
import app.checkfirst.shield.core.domain.CheckKind
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DocType
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.domain.SpendPulseSummary
import app.checkfirst.shield.core.engines.ActionDraftEngine
import app.checkfirst.shield.core.engines.CsvExportEngine
import app.checkfirst.shield.core.engines.SpendPulseEngine
import app.checkfirst.shield.core.engines.VaultSearchEngine
import app.checkfirst.shield.core.engines.VaultSortEngine
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.ui.components.AppCard
import app.checkfirst.shield.ui.components.CfChip
import app.checkfirst.shield.ui.components.CfTextField
import app.checkfirst.shield.ui.components.CheckFirstCard
import app.checkfirst.shield.ui.components.ConfirmClearAction
import app.checkfirst.shield.ui.components.EmptyState
import app.checkfirst.shield.ui.components.GroupDivider
import app.checkfirst.shield.ui.components.GroupedCard
import app.checkfirst.shield.ui.components.ListRow
import app.checkfirst.shield.ui.components.MoneyText
import app.checkfirst.shield.ui.components.ScreenScaffold
import app.checkfirst.shield.ui.components.SheetScaffold
import app.checkfirst.shield.ui.components.StaggerItem
import app.checkfirst.shield.ui.components.cfButton
import app.checkfirst.shield.ui.components.pressScale
import androidx.compose.foundation.interaction.MutableInteractionSource
import app.checkfirst.shield.ui.state.CheckFirstUiState
import app.checkfirst.shield.ui.state.SavedVaultPreset
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.text.input.PasswordVisualTransformation
import app.checkfirst.shield.ui.theme.CheckFirstMonoFont
import app.checkfirst.shield.ui.theme.LocalCheckFirstPalette
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.request.crossfade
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
    onRecordSearchQuery: (String) -> Unit = {},
    onClearRecentQueries: () -> Unit = {},
    onCycleSortMode: () -> Unit = {},
    onRemoveOlderDuplicate: (String, String) -> Unit = { _, _ -> },
    onDismissDuplicate: (String, String) -> Unit = { _, _ -> },
    onExportBackupIds: (String, Set<String>) -> Unit = { _, _ -> },
    onSavePreset: (String) -> Unit = {},
    onApplyPreset: (SavedVaultPreset) -> Unit = {},
    onDeletePreset: (String) -> Unit = {},
    initialOpenDocId: String? = null,
    onConsumeOpenDocId: () -> Unit = {},
    onShareClaimPdf: (List<DocumentRecord>, List<DeadlineRecord>) -> Unit = { _, _ -> },
    onShareAccountantZip: (List<DocumentRecord>, List<DeadlineRecord>) -> Unit = { _, _ -> },
) {
    val p = LocalCheckFirstPalette.current
    val allDocs = ui.snapshot?.documents.orEmpty()
    val allDeadlines = ui.snapshot?.deadlines.orEmpty()
    val history = remember(ui.snapshot?.checkHistory) {
        ui.snapshot?.checkHistory?.filter { it.deletedAtUtc == null }.orEmpty()
    }

    val searchResults = remember(allDocs, ui.vaultQuery, ui.vaultFilter, ui.vaultPinnedOnly, ui.vaultSortMode) {
        val qTrim = ui.vaultQuery.trim()
        val qVec = if (qTrim.length >= 2) app.checkfirst.shield.core.engines.NeuralHybridEngine.embedText(qTrim) else null
        val ranked = VaultSearchEngine.search(
            documents = allDocs,
            query = ui.vaultQuery,
            filterType = ui.vaultFilter,
            pinnedOnly = ui.vaultPinnedOnly,
            queryEmbedding = qVec,
        )
        if (qTrim.isBlank()) {
            val sortedDocs = VaultSortEngine.sort(ranked.map { it.document }, ui.vaultSortMode)
            val scoreById = ranked.associate { it.document.id to it.score }
            sortedDocs.map { doc -> app.checkfirst.shield.core.domain.ScoredDocument(doc, scoreById[doc.id] ?: 0.0) }
        } else {
            ranked
        }
    }
    val spendPulse = remember(allDocs, allDeadlines) {
        SpendPulseEngine.compute(allDocs, allDeadlines)
    }

    var showHistoryLog by rememberSaveable { mutableStateOf(false) }
    var selectMode by rememberSaveable { mutableStateOf(false) }
    val selectedIds = remember { mutableStateListOf<String>() }
    var activeDoc by remember { mutableStateOf<DocumentRecord?>(null) }
    var showPulseSheet by rememberSaveable { mutableStateOf(false) }
    var selectedTag by rememberSaveable { mutableStateOf<String?>(null) }
    var showSavePresetDialog by remember { mutableStateOf(false) }
    var presetNameDraft by remember { mutableStateOf("") }
    var exportFilterIds by remember { mutableStateOf<Set<String>?>(null) }
    var exportPassDraft by remember { mutableStateOf("") }

    LaunchedEffect(initialOpenDocId, allDocs) {
        if (initialOpenDocId != null) {
            allDocs.firstOrNull { it.id == initialOpenDocId && it.deletedAtUtc == null }?.let {
                activeDoc = it
            }
            onConsumeOpenDocId()
        }
    }

    val availableTags = remember(allDocs) {
        allDocs.filter { it.deletedAtUtc == null }
            .flatMap { it.tags }
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
            .sorted()
            .take(16)
    }
    val displayResults = remember(searchResults, selectedTag) {
        if (selectedTag == null) searchResults else searchResults.filter { selectedTag in it.document.tags }
    }
    val topMerchants = remember(allDocs) {
        allDocs.filter { it.deletedAtUtc == null }
            .mapNotNull { it.merchant?.trim()?.takeIf { m -> m.length >= 2 } }
            .groupingBy { it }
            .eachCount()
            .entries
            .sortedByDescending { it.value }
            .take(6)
            .map { it.key }
    }
    val isWide = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp >= 840

    val filterChoices: List<Pair<DocType?, String>> = listOf(
        null to "All",
        DocType.RECEIPT to "Receipts",
        DocType.BILL to "Bills",
        DocType.TICKET to "Tickets",
        DocType.CONTRACT to "Contracts",
        DocType.MESSAGE to "Messages",
    )

    val renderVaultList: @Composable () -> Unit = {
        ScreenScaffold {
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                CfTextField(
                    value = ui.vaultQuery,
                    onValueChange = onQueryChange,
                    modifier = Modifier.weight(1f),
                    placeholder = { Text("Search bills, receipts, tickets...", fontSize = 14.sp, color = p.textMuted) },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, tint = p.textMuted) },
                    trailingIcon = {
                        if (ui.vaultQuery.isNotEmpty()) {
                            IconButton(onClick = {
                                onRecordSearchQuery(ui.vaultQuery)
                                onQueryChange("")
                            }) {
                                Icon(Icons.Rounded.Close, contentDescription = "Clear search", tint = p.textMuted)
                            }
                        }
                    },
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

        if (ui.vaultQuery.isBlank() && ui.vaultRecentQueries.isNotEmpty()) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Recent:", fontSize = 11.sp, color = p.textMuted)
                    ui.vaultRecentQueries.forEach { rq ->
                        CfChip(label = rq, selected = false, onClick = { onQueryChange(rq) })
                    }
                    TextButton(onClick = onClearRecentQueries) { Text("Clear", fontSize = 11.sp) }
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
                    CfChip(
                        label = label,
                        selected = active,
                        onClick = { showHistoryLog = false; onFilterChange(docType) },
                    )
                }
                CfChip(
                    label = "Pinned",
                    selected = !showHistoryLog && ui.vaultPinnedOnly,
                    icon = Icons.Rounded.PushPin,
                    onClick = { showHistoryLog = false; onTogglePinnedOnly() },
                )
                CfChip(
                    label = "Log (${history.size})",
                    selected = showHistoryLog,
                    onClick = { showHistoryLog = !showHistoryLog },
                )
                CfChip(
                    label = "Sort: ${ui.vaultSortMode.label}",
                    selected = false,
                    onClick = { showHistoryLog = false; onCycleSortMode() },
                )
                CfChip(
                    label = "+ Save Filter",
                    selected = false,
                    onClick = { showSavePresetDialog = true },
                )
            }
        }

        if (availableTags.isNotEmpty() && !showHistoryLog) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Tags:", fontSize = 11.sp, color = p.textMuted)
                    availableTags.forEach { tag ->
                        CfChip(
                            label = "#$tag",
                            selected = selectedTag == tag,
                            onClick = { selectedTag = if (selectedTag == tag) null else tag },
                        )
                    }
                }
            }
        }

        if (topMerchants.isNotEmpty() && !showHistoryLog) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Merchants:", fontSize = 11.sp, color = p.textMuted)
                    topMerchants.forEach { m ->
                        val active = ui.vaultQuery.equals(m, ignoreCase = true)
                        CfChip(
                            label = m,
                            selected = active,
                            onClick = { onQueryChange(if (active) "" else m) },
                        )
                    }
                }
            }
        }

        if (ui.savedVaultPresets.isNotEmpty() && !showHistoryLog) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Saved:", fontSize = 11.sp, color = p.textMuted)
                    ui.savedVaultPresets.forEach { preset ->
                        CfChip(
                            label = preset.name,
                            selected = ui.vaultQuery == preset.query && ui.vaultFilter == preset.filter && ui.vaultPinnedOnly == preset.pinnedOnly && ui.vaultSortMode == preset.sortMode,
                            onClick = { onApplyPreset(preset) },
                        )
                    }
                }
            }
        }

        if (!showHistoryLog) {
            item {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    AppCard(modifier = Modifier.weight(1f), onClick = { showPulseSheet = true }) {
                        Row(modifier = Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                            Surface(shape = RoundedCornerShape(12.dp), color = p.accentSoft, modifier = Modifier.size(38.dp)) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(Icons.AutoMirrored.Rounded.TrendingUp, contentDescription = null, tint = p.accent, modifier = Modifier.size(20.dp))
                                }
                            }
                            Column {
                                Text(Formatters.formatMinorCurrency(spendPulse.monthSpendMinor, spendPulse.primaryCurrency), fontWeight = FontWeight.Bold, fontSize = 15.sp, color = p.textMain)
                                Text("Insights · 30d Spend", fontSize = 11.sp, color = p.textMuted)
                            }
                        }
                    }
                    AppCard(modifier = Modifier.weight(1f), onClick = onSweepAutoInbox) {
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
                    AppCard(containerColor = p.accentSoft) {
                        Column(modifier = Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("${activeSelectedIds.size} selected", fontWeight = FontWeight.Bold, color = p.accent)
                            Row(
                                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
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
                                        val linked = allDeadlines.filter { it.documentId in activeSelectedIds && it.deletedAtUtc == null }
                                        onShareClaimPdf(chosen, linked)
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                                ) {
                                    Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("PDF", fontSize = 12.sp)
                                }
                                OutlinedButton(
                                    enabled = activeSelectedIds.isNotEmpty(),
                                    onClick = {
                                        val chosen = allDocs.filter { it.id in activeSelectedIds }
                                        val linked = allDeadlines.filter { it.documentId in activeSelectedIds && it.deletedAtUtc == null }
                                        onShareAccountantZip(chosen, linked)
                                    },
                                ) {
                                    Text("ZIP", fontSize = 12.sp)
                                }
                                OutlinedButton(
                                    enabled = activeSelectedIds.isNotEmpty(),
                                    onClick = {
                                        val chosen = allDocs.filter { it.id in activeSelectedIds }
                                        val html = ActionDraftEngine.buildHtmlClaimPacket(chosen, allDeadlines.filter { it.documentId in activeSelectedIds && it.deletedAtUtc == null })
                                        onShareFile("checkfirst_claim_packet.html", "text/html", html)
                                    },
                                ) {
                                    Text("HTML", fontSize = 12.sp)
                                }
                                OutlinedButton(
                                    enabled = activeSelectedIds.isNotEmpty(),
                                    onClick = {
                                        val chosen = allDocs.filter { it.id in activeSelectedIds }
                                        onShareFile(
                                            "checkfirst_vault.csv",
                                            "text/csv",
                                            CsvExportEngine.buildCsv(chosen),
                                        )
                                    },
                                ) {
                                    Icon(Icons.Rounded.Description, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("CSV", fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
            }

            item {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("${displayResults.size} items", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (displayResults.isNotEmpty()) {
                            TextButton(onClick = {
                                exportPassDraft = ""
                                exportFilterIds = displayResults.map { it.document.id }.toSet()
                            }) {
                                Text("Export .vaultbak", fontSize = 12.sp)
                            }
                        }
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
            }

            if (displayResults.isEmpty()) {
                item {
                    EmptyState(
                        icon = Icons.Rounded.FolderOpen,
                        title = "No saved items match",
                        subtitle = "Tap Scan below to save receipts, tickets, or bills via ML Kit OCR.",
                    )
                }
            } else {
                item {
                    GroupedCard {
                        Column {
                            displayResults.forEachIndexed { idx, scored ->
                                val doc = scored.document
                                val isChecked = doc.id in selectedIds
                                val docIcon = when (doc.docType) {
                                    DocType.RECEIPT -> Icons.AutoMirrored.Rounded.ReceiptLong
                                    DocType.BILL -> Icons.Rounded.RequestQuote
                                    DocType.CONTRACT -> Icons.Rounded.Gavel
                                    DocType.MESSAGE -> Icons.Rounded.Sms
                                    DocType.TICKET -> Icons.Rounded.ConfirmationNumber
                                    DocType.OTHER -> Icons.Rounded.Description
                                }
                                val metaText = buildString {
                                    append(doc.docType.label)
                                    if (doc.pinned) append(" · Pinned")
                                    val merchantDate = "${doc.merchant ?: ""} · ${Formatters.formatShortDate(doc.docDateUtc ?: doc.createdAtUtc)}".trimStart(' ', '·', ' ')
                                    if (merchantDate.isNotBlank()) append(" · $merchantDate")
                                }
                                val interaction = remember(doc.id) { MutableInteractionSource() }
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .pressScale(interaction)
                                        .semantics {
                                            if (selectMode) stateDescription = if (isChecked) "Selected" else "Not selected"
                                        }
                                        .clickable(interactionSource = interaction, indication = null) {
                                            if (selectMode) {
                                                if (isChecked) selectedIds.remove(doc.id) else selectedIds.add(doc.id)
                                            } else {
                                                activeDoc = doc
                                            }
                                        }
                                        .padding(horizontal = 14.dp, vertical = 13.dp),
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
                                        DocThumbnail(doc, docIcon)
                                    }
                                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                            Text(doc.title, style = MaterialTheme.typography.titleMedium, fontSize = 15.sp, color = p.textMain, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                            doc.amountMinor?.let { amt ->
                                                MoneyText(
                                                    text = Formatters.formatMinorCurrency(amt, doc.currency),
                                                    fontSize = 14,
                                                    modifier = Modifier.padding(start = 8.dp),
                                                )
                                            }
                                        }
                                        Text(metaText, fontSize = 12.sp, color = p.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                }
                                if (idx < displayResults.lastIndex) {
                                    GroupDivider()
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
                    EmptyState(
                        icon = Icons.Rounded.History,
                        title = "No scan history yet",
                        subtitle = "Run any check in the Check tab and it will appear here.",
                    )
                }
            } else {
                item {
                    GroupedCard {
                        Column {
                            history.forEachIndexed { idx, h ->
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
                                    subtitle = "${h.kind.label} · ${Formatters.formatShortDate(h.analyzedAtUtc)}",
                                    onClick = { onSendToCheck(h.fullText ?: h.snippet) },
                                    trailing = {
                                        MoneyText(text = "${h.score}%", fontSize = 13, color = fg)
                                    },
                                )
                                if (idx < history.lastIndex) {
                                    GroupDivider()
                                }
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
            Box(modifier = Modifier.weight(1f)) { renderVaultList() }
            Box(modifier = Modifier.weight(0.85f).padding(16.dp)) {
                val doc = activeDoc
                if (doc == null) {
                    EmptyState(
                        icon = Icons.Rounded.FolderOpen,
                        title = "Select a Vault item",
                        subtitle = "Tap any receipt, bill, contract, or ticket on the left to inspect it here.",
                    )
                } else {
                    AppCard {
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(16.dp).verticalScroll(rememberScrollState()),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Text(doc.title, style = MaterialTheme.typography.titleLarge, color = p.textMain)
                            Text(
                                "${doc.docType.label}${doc.merchant?.let { " · $it" }.orEmpty()}",
                                style = MaterialTheme.typography.bodySmall,
                                color = p.textMuted,
                            )
                            doc.amountMinor?.let { amt ->
                                MoneyText(text = Formatters.formatMinorCurrency(amt, doc.currency), fontSize = 18, color = p.accent)
                            }
                            Surface(shape = RoundedCornerShape(14.dp), color = p.subtle) {
                                Text(doc.rawText, fontSize = 13.sp, color = p.textMain, modifier = Modifier.fillMaxWidth().padding(12.dp))
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(onClick = { onSaveDocument(doc.copy(pinned = !doc.pinned, updatedAtUtc = Formatters.nowUtcIso())) }) {
                                    Text(if (doc.pinned) "Unpin" else "Pin")
                                }
                                Button(
                                    onClick = { onSendToCheck(doc.rawText) },
                                    colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                                ) { Text("Analyze") }
                                TextButton(onClick = { onDeleteDocuments(setOf(doc.id)); activeDoc = null }) {
                                    Text("Delete", color = p.dangerFg)
                                }
                            }
                        }
                    }
                }
            }
        }
    } else {
        renderVaultList()
    }

    if (!isWide) {
        activeDoc?.let { doc ->
            DocumentDetailBottomSheet(
                doc = doc,
                onDismiss = { activeDoc = null },
                onSave = { updated -> onSaveDocument(updated); activeDoc = null },
                onDelete = { onDeleteDocuments(setOf(doc.id)); activeDoc = null },
                onSendToCheck = { onSendToCheck(doc.rawText); activeDoc = null },
            )
        }
    }

    if (showPulseSheet) {
        // Full on-device analytics replaces the thin pulse-only sheet.
        InsightsScreen(
            ui = ui,
            onDismiss = { showPulseSheet = false },
            onRemoveOlderDuplicate = onRemoveOlderDuplicate,
            onDismissDuplicate = onDismissDuplicate,
        )
    }

    if (showSavePresetDialog) {
        AlertDialog(
            onDismissRequest = { showSavePresetDialog = false },
            title = { Text("Save Filter Preset") },
            text = {
                CfTextField(
                    value = presetNameDraft,
                    onValueChange = { presetNameDraft = it },
                    label = { Text("Preset name (e.g. Q4 Receipts)") },
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                TextButton(
                    enabled = presetNameDraft.trim().isNotEmpty(),
                    onClick = {
                        onSavePreset(presetNameDraft.trim())
                        presetNameDraft = ""
                        showSavePresetDialog = false
                    },
                ) { Text("Save") }
            },
            dismissButton = {
                TextButton(onClick = { showSavePresetDialog = false }) { Text("Cancel") }
            },
        )
    }

    exportFilterIds?.let { ids ->
        AlertDialog(
            onDismissRequest = { exportFilterIds = null },
            title = { Text("Export ${ids.size} filtered item(s)") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Enter an 8+ character passphrase to encrypt this filtered .vaultbak export.", style = MaterialTheme.typography.bodySmall)
                    CfTextField(
                        value = exportPassDraft,
                        onValueChange = { exportPassDraft = it },
                        label = { Text("Passphrase (8+ chars)") },
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            confirmButton = {
                TextButton(
                    enabled = exportPassDraft.length >= 8,
                    onClick = {
                        onExportBackupIds(exportPassDraft, ids)
                        exportPassDraft = ""
                        exportFilterIds = null
                    },
                ) { Text("Export") }
            },
            dismissButton = {
                TextButton(onClick = { exportFilterIds = null }) { Text("Cancel") }
            },
        )
    }
}

/** 56dp rounded thumbnail from [DocumentRecord.previewPath] via Coil, falling back to the type icon tile. */
@Composable
private fun DocThumbnail(doc: DocumentRecord, fallbackIcon: androidx.compose.ui.graphics.vector.ImageVector) {
    val p = LocalCheckFirstPalette.current
    val context = LocalContext.current
    if (!doc.previewPath.isNullOrBlank()) {
        AsyncImage(
            model = ImageRequest.Builder(context)
                .data(doc.previewPath)
                .crossfade(true)
                .size(112) // 56dp @ ~2x — Coil downsamples to the request size, no full-res decode
                .build(),
            contentDescription = "Preview of ${doc.title}",
            contentScale = androidx.compose.ui.layout.ContentScale.Crop,
            modifier = Modifier.size(56.dp).clip(RoundedCornerShape(14.dp)),
        )
    } else {
        Surface(shape = RoundedCornerShape(12.dp), color = p.accentSoft, modifier = Modifier.size(40.dp)) {
            Box(contentAlignment = Alignment.Center) {
                Icon(fallbackIcon, contentDescription = null, tint = p.accent, modifier = Modifier.size(20.dp))
            }
        }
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
    var docType by remember(doc.id) { mutableStateOf(doc.docType) }
    var tagsText by remember(doc.id) { mutableStateOf(doc.tags.joinToString(", ")) }

    SheetScaffold(
        onDismiss = onDismiss,
        sheetState = sheetState,
        title = if (editing) "Edit Vault Item" else doc.title,
        subtitle = "${doc.docType.label}${doc.merchant?.let { " · $it" }.orEmpty()}",
        trailing = {
            if (!editing) {
                doc.amountMinor?.let { amt ->
                    MoneyText(
                        text = Formatters.formatMinorCurrency(amt, doc.currency),
                        fontSize = 18,
                        color = p.accent,
                    )
                }
            }
        },
    ) {
            if (!editing) {
                if (!doc.previewPath.isNullOrBlank()) {
                    AsyncImage(
                        model = ImageRequest.Builder(context)
                            .data(doc.previewPath)
                            .crossfade(true)
                            .size(1080) // detail preview — capped decode, no full-res bitmap
                            .build(),
                        contentDescription = "Document preview",
                        contentScale = androidx.compose.ui.layout.ContentScale.FillWidth,
                        modifier = Modifier.fillMaxWidth().heightIn(max = 220.dp).clip(RoundedCornerShape(14.dp)),
                    )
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
                CfTextField(value = title, onValueChange = { title = it }, label = { Text("Title") }, modifier = Modifier.fillMaxWidth())
                CfTextField(value = merchant, onValueChange = { merchant = it }, label = { Text("Merchant") }, modifier = Modifier.fillMaxWidth())
                CfTextField(value = tagsText, onValueChange = { tagsText = it }, label = { Text("Tags (comma-separated)") }, modifier = Modifier.fillMaxWidth())
                Text("Document Type", style = MaterialTheme.typography.labelMedium, color = p.textMuted)
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    DocType.entries.forEach { dt ->
                        CfChip(label = dt.label, selected = docType == dt, onClick = { docType = dt })
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { editing = false }, modifier = Modifier.weight(1f)) { Text("Cancel") }
                    Button(
                        onClick = {
                            onSave(
                                doc.copy(
                                    title = title.trim().ifEmpty { doc.title },
                                    merchant = merchant.trim().ifEmpty { null },
                                    docType = docType,
                                    tags = tagsText.split(",").map { it.trim() }.filter { it.isNotEmpty() }.distinct(),
                                    updatedAtUtc = Formatters.nowUtcIso(),
                                ),
                            )
                            editing = false
                        },
                        modifier = Modifier.weight(1f),
                    ) { Text("Save") }
                }
            }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SpendPulseBottomSheet(pulse: SpendPulseSummary, onDismiss: () -> Unit) {
    val p = LocalCheckFirstPalette.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    SheetScaffold(
        onDismiss = onDismiss,
        sheetState = sheetState,
        title = "30-Day Spend Pulse",
        subtitle = "Tracked spend, subscriptions, and merchant signals.",
    ) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Surface(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp), color = p.subtle) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text("30d Tracked", fontSize = 11.sp, color = p.textMuted)
                        MoneyText(text = Formatters.formatMinorCurrency(pulse.monthSpendMinor, pulse.primaryCurrency), fontSize = 17)
                    }
                }
                Surface(modifier = Modifier.weight(1f), shape = RoundedCornerShape(14.dp), color = p.subtle) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text("Yearly Subs", fontSize = 11.sp, color = p.textMuted)
                        MoneyText(text = Formatters.formatMinorCurrency(pulse.annualizedRecurringMinor, pulse.primaryCurrency), fontSize = 17)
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
                            MoneyText(text = Formatters.formatMinorCurrency(m.totalMinor, pulse.primaryCurrency), fontSize = 13)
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
