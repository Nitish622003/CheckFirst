package app.checkfirst.shield.ui.screens

import android.Manifest
import android.app.Activity
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Backup
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Palette
import androidx.compose.material.icons.rounded.PhonelinkLock
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material.icons.rounded.PrivacyTip
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Restore
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.TextFields
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.checkfirst.shield.core.domain.ThemeCatalog
import app.checkfirst.shield.core.domain.ThemeId
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.native.NativeUrlFastGuard
import app.checkfirst.shield.ui.components.CfIconTile
import app.checkfirst.shield.ui.components.CfTextField
import app.checkfirst.shield.ui.components.CheckFirstCard
import app.checkfirst.shield.ui.components.ConfirmClearAction
import app.checkfirst.shield.ui.components.GroupDivider
import app.checkfirst.shield.ui.components.GroupedCard
import app.checkfirst.shield.ui.components.ListRow
import app.checkfirst.shield.ui.components.ScreenScaffold
import app.checkfirst.shield.ui.components.SheetScaffold
import app.checkfirst.shield.ui.state.CheckFirstUiState
import app.checkfirst.shield.ui.state.ProfileSubView
import app.checkfirst.shield.ui.theme.LocalCheckFirstPalette

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileBottomSheet(
    onDismiss: () -> Unit,
    onOpenThemeSheet: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    SheetScaffold(
        onDismiss = onDismiss,
        sheetState = sheetState,
        title = "Local Profile",
        subtitle = "Offline Keystore Vault",
    ) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Surface(shape = CircleShape, color = p.accent, modifier = Modifier.size(44.dp)) {
                    Box(contentAlignment = Alignment.Center) {
                        Text("CF", color = p.accentInk, fontWeight = FontWeight.Bold)
                    }
                }
                Column {
                    Text("CheckFirst stays on this device", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                    Text("No account or cloud sync is required.", fontSize = 12.sp, color = p.textMuted)
                }
            }
            Surface(
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(999.dp)).clickable {
                    onDismiss(); onOpenThemeSheet()
                },
                shape = RoundedCornerShape(999.dp),
                color = p.subtle,
            ) {
                Row(modifier = Modifier.padding(vertical = 13.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Palette, contentDescription = null, tint = p.accent, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Appearance & Theme", fontWeight = FontWeight.SemiBold, color = p.textMain)
                }
            }
            Surface(
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(999.dp)).clickable {
                    onDismiss(); onOpenSettings()
                },
                shape = RoundedCornerShape(999.dp),
                color = p.accentSoft,
            ) {
                Row(modifier = Modifier.padding(vertical = 13.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Settings, contentDescription = null, tint = p.accent, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Settings & Security", fontWeight = FontWeight.SemiBold, color = p.accent)
                }
            }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChooseThemeBottomSheet(
    activeTheme: ThemeId,
    onSelectTheme: (ThemeId) -> Unit,
    onDone: () -> Unit,
    onDismiss: () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    SheetScaffold(
        onDismiss = onDismiss,
        sheetState = sheetState,
        title = "Choose Theme",
        subtitle = "${ThemeCatalog.ALL.size} styles · tap to preview live",
        trailing = {
            Button(
                onClick = onDone,
                colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
            ) { Text("Done") }
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 520.dp)
                .verticalScroll(rememberScrollState())
                .padding(bottom = 8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            ThemeCatalog.ALL.forEach { meta ->
                val isSelected = meta.id == activeTheme
                Surface(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .semantics { role = Role.RadioButton; selected = isSelected }
                        .clickable { onSelectTheme(meta.id) },
                    shape = RoundedCornerShape(16.dp),
                    color = if (isSelected) p.accentSoft else Color.Transparent,
                    border = if (isSelected) BorderStroke(1.5.dp, p.accent) else BorderStroke(0.75.dp, p.borderLine),
                ) {
                    Row(modifier = Modifier.padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                            val sw = meta.swatches
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = p.subtle,
                                border = BorderStroke(1.dp, p.borderLine),
                            ) {
                                Column(modifier = Modifier.padding(3.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(2.dp)).background(Color(sw.getOrElse(0) { 0xFF808080 })))
                                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(2.dp)).background(Color(sw.getOrElse(1) { 0xFF808080 })))
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(2.dp)).background(Color(sw.getOrElse(2) { 0xFF808080 })))
                                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(2.dp)).background(Color(sw.getOrElse(3) { 0xFF808080 })))
                                    }
                                }
                            }
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(meta.name, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = p.textMain, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Surface(shape = RoundedCornerShape(999.dp), color = p.subtle) {
                                        Text(
                                            if (meta.isDark) "Dark" else "Light",
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = p.textMuted,
                                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                        )
                                    }
                                }
                                Text("${meta.tierLabel} · ${meta.tagline}", fontSize = 12.sp, color = p.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        if (isSelected) Icon(Icons.Rounded.Check, contentDescription = "Selected", tint = p.accent)
                    }
                }
            }
        }
    }
}

@Composable
fun ProfileSettingsScreen(
    ui: CheckFirstUiState,
    onNavigateSub: (ProfileSubView) -> Unit,
    onOpenThemeSheet: () -> Unit,
    onSetPin: (String?) -> Unit,
    onToggleBiometric: (Boolean) -> Unit,
    onExportBackup: (String) -> Unit,
    onRestoreBackup: (String) -> Unit,
    onOpenOnboarding: () -> Unit,
    onRefreshNativeShield: () -> Unit,
    onToggleFlag: (String, Boolean, String) -> Unit = { _, _, _ -> },
    onToggleAutoFile: (Boolean) -> Unit = {},
    onToggleLargeText: (Boolean) -> Unit = {},
    onToggleDnsVpn: (Boolean) -> Unit = {},
    onSweepScreenshots: () -> Unit = {},
    onSaveFeedUrl: (String) -> Unit = {},
    onClearHistory: () -> Unit = {},
    onClearDocuments: () -> Unit = {},
    onClearDeadlines: () -> Unit = {},
    onClearCorrections: () -> Unit = {},
    onRestoreTrash: (List<String>, List<String>, List<String>) -> Unit = { _, _, _ -> },
    onPurgeTrash: (Set<String>?, Set<String>?, Set<String>?) -> Unit = { _, _, _ -> },
    onSetPreferredCurrency: (String) -> Unit = {},
    onToggleAutoPurgeTrash30d: (Boolean) -> Unit = {},
) {
    val context = LocalContext.current
    val p = LocalCheckFirstPalette.current
    val prefs = ui.snapshot?.preferences
    val native = ui.nativeShield

    var pinDraft by remember { mutableStateOf("") }
    var backupPassphrase by remember { mutableStateOf("") }
    var passphraseVisible by remember { mutableStateOf(false) }
    var confirmRemovePin by remember { mutableStateOf(false) }
    var feedUrlDraft by remember(native?.feedUrl) { mutableStateOf(native?.feedUrl.orEmpty()) }

    DisposableEffect(Unit) {
        onDispose { backupPassphrase = "" }
    }

    val mediaPermLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->
        onRefreshNativeShield()
        if (results.values.any { !it }) MediaAndApkBridge.openAppDetailsSettings(context)
    }

    val cameraMicPermLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        onRefreshNativeShield()
    }

    fun requestPermissions(permissions: Array<String>) {
        cameraMicPermLauncher.launch(permissions)
    }

    val mediaPerm: String = if (Build.VERSION.SDK_INT >= 33) {
        Manifest.permission.READ_MEDIA_IMAGES
    } else {
        Manifest.permission.READ_EXTERNAL_STORAGE
    }

    val notifPerm: String = Manifest.permission.POST_NOTIFICATIONS

    ScreenScaffold(bottom = 36.dp) {
        when (ui.profileSubView) {
            ProfileSubView.PERMISSIONS -> {
                item { Text("Native Android Permissions", style = MaterialTheme.typography.titleLarge, color = p.textMain) }
                item {
                    Text(
                        "Android controls special access (default apps, notification access, VPN). Tap Revoke / Manage to turn those off in system settings. Runtime permissions (camera, mic, photos, notifications) can be granted here or revoked in App info.",
                        style = MaterialTheme.typography.bodySmall,
                        color = p.textMuted,
                    )
                }
                item {
                    GroupedCard {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            PermissionStatusRow(
                                title = "Default Link App",
                                detail = "Opens tapped links through CheckFirst first",
                                granted = native?.isDefaultBrowserRole == true,
                                onGrantOrRevoke = { (context as? Activity)?.let { MediaAndApkBridge.openDefaultLinkHandlerSettings(it) } },
                            )
                            GroupDivider()
                            PermissionStatusRow(
                                title = "Alert Guard Notification Access",
                                detail = "Screens WhatsApp/SMS alerts privately in RAM",
                                granted = native?.notificationAccessGranted == true,
                                onGrantOrRevoke = { MediaAndApkBridge.openNotificationListenerSettings(context) },
                            )
                            GroupDivider()
                            PermissionStatusRow(
                                title = "Photos & Media (Screenshot OCR)",
                                detail = "Lets Screenshot Auto-Scan read recent screenshots",
                                granted = native?.mediaPermissionGranted == true,
                                onGrantOrRevoke = {
                                    if (native?.mediaPermissionGranted == true) MediaAndApkBridge.openAppDetailsSettings(context)
                                    else mediaPermLauncher.launch(arrayOf(mediaPerm))
                                },
                            )
                            GroupDivider()
                            PermissionStatusRow(
                                title = "Camera (QR Scan)",
                                detail = "Live QR scanning in Check",
                                granted = native?.cameraPermissionGranted == true,
                                onGrantOrRevoke = {
                                    if (native?.cameraPermissionGranted == true) MediaAndApkBridge.openAppDetailsSettings(context)
                                    else requestPermissions(arrayOf(Manifest.permission.CAMERA))
                                },
                            )
                            GroupDivider()
                            PermissionStatusRow(
                                title = "Microphone (Dictation)",
                                detail = "Voice-to-text in Check",
                                granted = native?.micPermissionGranted == true,
                                onGrantOrRevoke = {
                                    if (native?.micPermissionGranted == true) MediaAndApkBridge.openAppDetailsSettings(context)
                                    else requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO))
                                },
                            )
                            GroupDivider()
                            PermissionStatusRow(
                                title = "App Notifications",
                                detail = "Radar due-soon reminders",
                                granted = native?.notificationsGranted ?: true,
                                onGrantOrRevoke = {
                                    if (native?.notificationsGranted == true) MediaAndApkBridge.openNotificationSettings(context)
                                    else requestPermissions(arrayOf(notifPerm))
                                },
                            )
                        }
                    }
                }
            }

            ProfileSubView.PROTECTION -> {
                item { Text("Protection & Shield", style = MaterialTheme.typography.titleLarge, color = p.textMain) }
                item {
                    GroupedCard {
                        Column {
                            SettingsToggleRow(
                                icon = Icons.Rounded.Wifi,
                                title = "DNS Scam Blocker",
                                subtitle = "Blocks scam sites on-device via local loopback VPN",
                                checked = native?.dnsActive == true,
                                onCheckedChange = onToggleDnsVpn,
                            )
                            GroupDivider()
                            SettingsToggleRow(
                                icon = Icons.Rounded.PhonelinkLock,
                                title = "Safe-Link Relay",
                                subtitle = "Checks tapped links before opening a browser",
                                checked = native?.silentPassEnabled ?: true,
                                onCheckedChange = { onToggleFlag(NativeUrlFastGuard.KEY_SILENT_PASS, it, if (it) "Safe-Link Relay On" else "Safe-Link Relay Off") },
                            )
                            GroupDivider()
                            SettingsToggleRow(
                                icon = Icons.Rounded.NotificationsActive,
                                title = "Notification Guard",
                                subtitle = "Screens WhatsApp/SMS alerts privately in RAM",
                                checked = native?.notifScannerEnabled ?: false,
                                onCheckedChange = { onToggleFlag(NativeUrlFastGuard.KEY_NOTIF_SCANNER, it, if (it) "Notification Guard On" else "Notification Guard Off") },
                            )
                            GroupDivider()
                            SettingsToggleRow(
                                icon = Icons.Rounded.CameraAlt,
                                title = "Screenshot Auto-Scan",
                                subtitle = "Extracts bills & trial dates via ML Kit OCR",
                                checked = native?.screenshotWatcherEnabled ?: false,
                                onCheckedChange = { onToggleFlag(NativeUrlFastGuard.KEY_SCREENSHOT_WATCHER, it, if (it) "Screenshot Auto-Scan On" else "Screenshot Auto-Scan Off") },
                            )
                            GroupDivider()
                            SettingsToggleRow(
                                icon = Icons.Rounded.Refresh,
                                title = "Threat-Feed Sync",
                                subtitle = "${native?.verifiedFeedCount ?: 297} signed domains verified · daily background update",
                                checked = native?.feedSyncEnabled ?: true,
                                onCheckedChange = { onToggleFlag(NativeUrlFastGuard.KEY_FEED_SYNC, it, if (it) "Threat-Feed Sync On" else "Threat-Feed Sync Off") },
                            )
                        }
                    }
                }
                item {
                    GroupedCard {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text("Custom signed threat feed", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                CfTextField(
                                    value = feedUrlDraft,
                                    onValueChange = { feedUrlDraft = it },
                                    label = { Text("HTTPS feed URL (optional)") },
                                    modifier = Modifier.weight(1f),
                                )
                                Button(
                                    onClick = { onSaveFeedUrl(feedUrlDraft) },
                                    colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                                ) { Text("Save") }
                            }
                            OutlinedButton(onClick = onSweepScreenshots, modifier = Modifier.fillMaxWidth()) {
                                Icon(Icons.Rounded.PhotoLibrary, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Scan Screenshots Now")
                            }
                        }
                    }
                }
            }

            ProfileSubView.PRIVACY -> {
                item { Text("Privacy & Data", style = MaterialTheme.typography.titleLarge, color = p.textMain) }
                item {
                    GroupedCard {
                        Column {
                            SettingsToggleRow(
                                icon = Icons.Rounded.Bolt,
                                title = "Auto-Save Bills & Dates",
                                subtitle = "Files scanned receipts & trials into Vault automatically",
                                checked = prefs?.autoFileEnabled ?: true,
                                onCheckedChange = onToggleAutoFile,
                            )
                            GroupDivider()
                            SettingsToggleRow(
                                icon = Icons.Rounded.PrivacyTip,
                                title = "Screen Privacy Lock",
                                subtitle = "Hides CheckFirst in Android recents (FLAG_SECURE)",
                                checked = native?.flagSecureEnabled ?: true,
                                onCheckedChange = { onToggleFlag(NativeUrlFastGuard.KEY_FLAG_SECURE, it, if (it) "Screen Privacy Lock On" else "Screen Privacy Lock Off") },
                            )
                            GroupDivider()
                            SettingsToggleRow(
                                icon = Icons.Rounded.Restore,
                                title = "Auto-purge Deleted Items (30d)",
                                subtitle = "Off by default · permanently removes trash older than 30 days",
                                checked = prefs?.autoPurgeTrash30d ?: false,
                                onCheckedChange = onToggleAutoPurgeTrash30d,
                            )
                        }
                    }
                }
                item {
                    GroupedCard {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Privacy Nutrition Summary", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                            Text("• 0 bytes telemetry, crash analytics, or ad SDKs", style = MaterialTheme.typography.bodySmall, color = p.safeFg)
                            Text("• Vault sealed locally with Android Keystore AES-256-GCM", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                            Text("• On-device ML Kit OCR, neural scoring, and DNS filtering", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                            Text("• Cloud backup disabled (only manual .vaultbak exports)", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                        }
                    }
                }
                item {
                    val docCount = ui.snapshot?.documents.orEmpty().count { it.deletedAtUtc == null }
                    val dlCount = ui.snapshot?.deadlines.orEmpty().count { it.deletedAtUtc == null }
                    val histCount = ui.snapshot?.checkHistory.orEmpty().count { it.deletedAtUtc == null }
                    GroupedCard {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text("Your data on this device", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                            Text("$docCount Vault documents · $dlCount Radar reminders · $histCount checks on record", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                            Text("Clears are confirmed and reversible with Undo where available. Export an encrypted backup first if you need a copy.", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                ConfirmClearAction(
                                    label = "Clear Checks",
                                    dialogTitle = "Clear Check History?",
                                    dialogMessage = "Removes $histCount entries from Recent Checks. You can Undo right after.",
                                    onConfirm = onClearHistory,
                                )
                                ConfirmClearAction(
                                    label = "Clear Vault",
                                    dialogTitle = "Clear Vault?",
                                    dialogMessage = "Removes $docCount documents from your Vault. Temporary Undo is offered.",
                                    onConfirm = onClearDocuments,
                                )
                                ConfirmClearAction(
                                    label = "Clear Radar",
                                    dialogTitle = "Clear Radar?",
                                    dialogMessage = "Removes $dlCount reminders. Temporary Undo is offered.",
                                    onConfirm = onClearDeadlines,
                                )
                            }
                            OutlinedButton(
                                onClick = onClearCorrections,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Clear Learned Type Hints")
                            }
                            val trashedDocs = remember(ui.snapshot?.documents) {
                                ui.snapshot?.documents?.filter { it.deletedAtUtc != null }.orEmpty()
                            }
                            val trashedDeadlines = remember(ui.snapshot?.deadlines) {
                                ui.snapshot?.deadlines?.filter { it.deletedAtUtc != null }.orEmpty()
                            }
                            val trashedHistory = remember(ui.snapshot?.checkHistory) {
                                ui.snapshot?.checkHistory?.filter { it.deletedAtUtc != null }.orEmpty()
                            }
                            val trashedCount = trashedDocs.size + trashedDeadlines.size + trashedHistory.size
                            var showTrashDialog by remember { mutableStateOf(false) }
                            OutlinedButton(
                                onClick = { showTrashDialog = true },
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Deleted Items ($trashedCount)")
                            }
                            if (showTrashDialog) {
                                AlertDialog(
                                    onDismissRequest = { showTrashDialog = false },
                                    title = { Text("Deleted Items ($trashedCount)") },
                                    text = {
                                        if (trashedCount == 0) {
                                            Text("Trash is empty. Cleared Vault, Radar, and Check items appear here until purged.")
                                        } else {
                                            Column(
                                                modifier = Modifier.heightIn(max = 320.dp).verticalScroll(rememberScrollState()),
                                                verticalArrangement = Arrangement.spacedBy(8.dp),
                                            ) {
                                                trashedDocs.forEach { d ->
                                                    Row(
                                                        modifier = Modifier.fillMaxWidth(),
                                                        horizontalArrangement = Arrangement.SpaceBetween,
                                                        verticalAlignment = Alignment.CenterVertically,
                                                    ) {
                                                        Text(
                                                            "Doc: ${d.title}",
                                                            maxLines = 1,
                                                            overflow = TextOverflow.Ellipsis,
                                                            modifier = Modifier.weight(1f).padding(end = 8.dp),
                                                            style = MaterialTheme.typography.bodySmall,
                                                        )
                                                        TextButton(onClick = { onRestoreTrash(listOf(d.id), emptyList(), emptyList()) }) {
                                                            Text("Restore")
                                                        }
                                                    }
                                                }
                                                trashedDeadlines.forEach { dl ->
                                                    Row(
                                                        modifier = Modifier.fillMaxWidth(),
                                                        horizontalArrangement = Arrangement.SpaceBetween,
                                                        verticalAlignment = Alignment.CenterVertically,
                                                    ) {
                                                        Text(
                                                            "Radar: ${dl.title}",
                                                            maxLines = 1,
                                                            overflow = TextOverflow.Ellipsis,
                                                            modifier = Modifier.weight(1f).padding(end = 8.dp),
                                                            style = MaterialTheme.typography.bodySmall,
                                                        )
                                                        TextButton(onClick = { onRestoreTrash(emptyList(), listOf(dl.id), emptyList()) }) {
                                                            Text("Restore")
                                                        }
                                                    }
                                                }
                                                trashedHistory.forEach { h ->
                                                    Row(
                                                        modifier = Modifier.fillMaxWidth(),
                                                        horizontalArrangement = Arrangement.SpaceBetween,
                                                        verticalAlignment = Alignment.CenterVertically,
                                                    ) {
                                                        Text(
                                                            "Check: ${h.headline}",
                                                            maxLines = 1,
                                                            overflow = TextOverflow.Ellipsis,
                                                            modifier = Modifier.weight(1f).padding(end = 8.dp),
                                                            style = MaterialTheme.typography.bodySmall,
                                                        )
                                                        TextButton(onClick = { onRestoreTrash(emptyList(), emptyList(), listOf(h.id)) }) {
                                                            Text("Restore")
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    },
                                    confirmButton = {
                                        TextButton(onClick = { showTrashDialog = false }) { Text("Close") }
                                    },
                                    dismissButton = {
                                        if (trashedCount > 0) {
                                            TextButton(
                                                onClick = {
                                                    onPurgeTrash(null, null, null)
                                                    showTrashDialog = false
                                                },
                                            ) { Text("Delete all forever", color = p.dangerFg) }
                                        }
                                    },
                                )
                            }
                        }
                    }
                }
            }

            ProfileSubView.BACKUPS -> {
                item { Text("App PIN & Encrypted Backups", style = MaterialTheme.typography.titleLarge, color = p.textMain) }
                item {
                    GroupedCard {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Rounded.Lock, contentDescription = null, tint = p.accent)
                                Text(if (prefs?.pinHash != null) "App PIN Lock Active" else "Set Local App PIN (4–8 digits)", fontWeight = FontWeight.SemiBold, color = p.textMain)
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                CfTextField(
                                    value = pinDraft,
                                    onValueChange = { pinDraft = it.filter { c -> c.isDigit() }.take(8) },
                                    label = { Text("PIN (4–8 digits)") },
                                    visualTransformation = PasswordVisualTransformation(),
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                                    modifier = Modifier.weight(1f),
                                )
                                Button(
                                    enabled = pinDraft.length >= 4,
                                    onClick = { onSetPin(pinDraft); pinDraft = "" },
                                ) { Text("Save") }
                            }
                            if (prefs?.pinHash != null) {
                                TextButton(onClick = { confirmRemovePin = true }) { Text("Remove PIN Lock", color = p.dangerFg) }
                            }
                            GroupDivider()
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                    Icon(Icons.Rounded.Fingerprint, contentDescription = null, tint = p.accent)
                                    Column {
                                        Text("Fingerprint / Biometric Unlock", fontWeight = FontWeight.Medium, color = p.textMain)
                                        Text("Hardware-backed Android BiometricPrompt", fontSize = 12.sp, color = p.textMuted)
                                    }
                                }
                                app.checkfirst.shield.ui.components.CfSwitch(checked = prefs?.biometricEnabled ?: true, onCheckedChange = onToggleBiometric)
                            }
                        }
                    }
                }
                item {
                    GroupedCard {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text("PBKDF2 AES-256-GCM .vaultbak", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                            Text(
                                "Last backup: ${Formatters.relativeAgeLabel(ui.lastBackupAtIso)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = if (ui.lastBackupAtIso == null) p.warnFg else p.textMuted,
                            )
                            CfTextField(
                                value = backupPassphrase,
                                onValueChange = { backupPassphrase = it },
                                label = { Text("Passphrase (8+ chars export, 4+ restore)") },
                                visualTransformation = if (passphraseVisible) VisualTransformation.None else PasswordVisualTransformation(),
                                trailingIcon = {
                                    IconButton(onClick = { passphraseVisible = !passphraseVisible }) {
                                        Icon(
                                            if (passphraseVisible) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                            contentDescription = if (passphraseVisible) "Hide passphrase" else "Show passphrase",
                                            tint = p.textMuted,
                                        )
                                    }
                                },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            if (backupPassphrase.isNotEmpty()) {
                                val (strengthLabel, strengthColor) = when {
                                    backupPassphrase.length >= 12 -> "Strong passphrase" to p.safeFg
                                    backupPassphrase.length >= 8 -> "Good passphrase (ready to export)" to p.accent
                                    else -> "Too short for new export (need 8+ chars)" to p.warnFg
                                }
                                Text(strengthLabel, fontSize = 11.sp, color = strengthColor)
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Button(
                                    enabled = backupPassphrase.length >= 8,
                                    onClick = {
                                        val pass = backupPassphrase
                                        backupPassphrase = ""
                                        onExportBackup(pass)
                                    },
                                    modifier = Modifier.weight(1f),
                                    colors = ButtonDefaults.buttonColors(containerColor = p.accent, contentColor = p.accentInk),
                                ) {
                                    Icon(Icons.Rounded.Backup, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("Export .bak", fontSize = 12.sp)
                                }
                                OutlinedButton(
                                    enabled = backupPassphrase.length >= 4,
                                    onClick = {
                                        val pass = backupPassphrase
                                        backupPassphrase = ""
                                        onRestoreBackup(pass)
                                    },
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Icon(Icons.Rounded.Restore, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("Restore", fontSize = 12.sp)
                                }
                            }
                            Text(
                                "Transfer to a new phone: Cloud backup is off so Keystore-bound data never leaves your device. Device-to-device transfer copies only display settings; export a .vaultbak above to move your Vault (you'll see a count preview before overwriting).",
                                fontSize = 11.sp,
                                color = p.textMuted,
                            )
                        }
                    }
                }
            }

            else -> {
                item {
                    GroupedCard {
                        Column {
                            SettingsNavRow(Icons.Rounded.Palette, "Appearance & Theme", "${ThemeCatalog.metaFor(prefs?.themeId ?: ThemeId.THEME).name} · ${ThemeCatalog.ALL.size} styles · live preview") { onOpenThemeSheet() }
                            GroupDivider()
                            SettingsToggleRow(
                                icon = Icons.Rounded.TextFields,
                                title = "Large Text (1.25×)",
                                subtitle = "Boosts UI font scale for easier reading without changing system settings",
                                checked = prefs?.largeTextEnabled ?: false,
                                onCheckedChange = onToggleLargeText,
                            )
                            GroupDivider()
                            Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                val activeCur = prefs?.preferredCurrency?.takeIf { it.isNotBlank() } ?: "Auto (${Formatters.defaultCurrencyForLocale()})"
                                Text("Default Currency: $activeCur", fontWeight = FontWeight.Medium, fontSize = 14.sp, color = p.textMain)
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    listOf("" to "Auto", "INR" to "INR", "USD" to "USD", "EUR" to "EUR", "GBP" to "GBP", "JPY" to "JPY").forEach { (code, label) ->
                                        val isSelected = (prefs?.preferredCurrency.orEmpty()) == code
                                        TextButton(onClick = { onSetPreferredCurrency(code) }) {
                                            Text(
                                                label,
                                                fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal,
                                                color = if (isSelected) p.accent else p.textMuted,
                                            )
                                        }
                                    }
                                }
                            }
                            GroupDivider()
                            Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                val currentLocales = androidx.appcompat.app.AppCompatDelegate.getApplicationLocales()
                                val activeTag = if (currentLocales.isEmpty) "" else currentLocales.toLanguageTags()
                                Text("App Language", fontWeight = FontWeight.Medium, fontSize = 14.sp, color = p.textMain)
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    listOf("" to "System", "en" to "English", "hi" to "हिन्दी", "es" to "Español").forEach { (tag, label) ->
                                        val isSelected = if (tag.isEmpty()) activeTag.isEmpty() else activeTag.startsWith(tag)
                                        TextButton(
                                            onClick = {
                                                val list = if (tag.isEmpty()) {
                                                    androidx.core.os.LocaleListCompat.getEmptyLocaleList()
                                                } else {
                                                    androidx.core.os.LocaleListCompat.forLanguageTags(tag)
                                                }
                                                androidx.appcompat.app.AppCompatDelegate.setApplicationLocales(list)
                                            },
                                        ) {
                                            Text(
                                                label,
                                                fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal,
                                                color = if (isSelected) p.accent else p.textMuted,
                                            )
                                        }
                                    }
                                }
                            }
                            GroupDivider()
                            SettingsNavRow(Icons.Rounded.Shield, "Protection & Shield", "DNS shield, Safe-Link Relay, Notification Guard, Screenshot Auto-Scan, Threat-Feed Sync") {
                                onNavigateSub(ProfileSubView.PROTECTION)
                            }
                            GroupDivider()
                            SettingsNavRow(Icons.Rounded.PrivacyTip, "Privacy & Data", "Auto-save, Screen Privacy Lock, clear checks / Vault / Radar") {
                                onNavigateSub(ProfileSubView.PRIVACY)
                            }
                            GroupDivider()
                            SettingsNavRow(Icons.Rounded.Lock, "Security & Backups", "App PIN, Fingerprint & .vaultbak export") {
                                onNavigateSub(ProfileSubView.BACKUPS)
                            }
                            GroupDivider()
                            SettingsNavRow(Icons.Rounded.Settings, "Permissions & Revoke", "Default apps, media, camera, mic, notifications — grant or revoke") {
                                onNavigateSub(ProfileSubView.PERMISSIONS)
                            }
                        }
                    }
                }
                item {
                    val docCount = ui.snapshot?.documents.orEmpty().count { it.deletedAtUtc == null }
                    val dlCount = ui.snapshot?.deadlines.orEmpty().count { it.deletedAtUtc == null }
                    val histCount = ui.snapshot?.checkHistory.orEmpty().count { it.deletedAtUtc == null }
                    GroupedCard {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text("On this device", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                            Text("$docCount documents · $dlCount reminders · $histCount checks", style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                            Text(
                                if (prefs?.pinHash != null) "PIN lock active" else "No PIN set — anyone with your phone can open CheckFirst",
                                style = MaterialTheme.typography.bodySmall,
                                color = if (prefs?.pinHash != null) p.safeFg else p.warnFg,
                            )
                            Text(
                                "${native?.verifiedFeedCount ?: 297} signed threat domains · offline seed list active",
                                style = MaterialTheme.typography.bodySmall,
                                color = p.textMuted,
                            )
                        }
                    }
                }
                item {
                    OutlinedButton(onClick = onOpenOnboarding, modifier = Modifier.fillMaxWidth()) {
                        Text("Replay Intro Walkthrough")
                    }
                }
            }
        }
    }

    if (confirmRemovePin) {
        // ThemedSurface: dialog window must track the live palette/scheme.
        app.checkfirst.shield.ui.components.ThemedSurface {
        AlertDialog(
            onDismissRequest = { confirmRemovePin = false },
            containerColor = p.card,
            title = { Text("Remove App PIN Lock?", color = p.textMain) },
            text = { Text("Anyone with unlocked access to your phone will be able to open CheckFirst without a PIN.", color = p.textMuted) },
            confirmButton = {
                Button(
                    onClick = { confirmRemovePin = false; onSetPin(null) },
                    colors = ButtonDefaults.buttonColors(containerColor = p.dangerSolidBg, contentColor = p.accentInk),
                ) { Text("Remove PIN") }
            },
            dismissButton = {
                TextButton(onClick = { confirmRemovePin = false }) { Text("Cancel", color = p.textMuted) }
            },
        )
        }
    }
}

@Composable
private fun SettingsNavRow(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    ListRow(
        icon = icon,
        title = title,
        subtitle = subtitle,
        onClick = onClick,
        trailing = { Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = p.textMuted) },
    )
}

@Composable
private fun PermissionStatusRow(
    title: String,
    detail: String,
    granted: Boolean,
    onGrantOrRevoke: () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, fontWeight = FontWeight.SemiBold, color = p.textMain, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            Text(detail, fontSize = 12.sp, color = p.textMuted, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            Text(
                if (granted) "Granted" else "Not granted",
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (granted) p.safeFg else p.textMuted,
            )
        }
        Surface(
            shape = RoundedCornerShape(999.dp),
            color = if (granted) p.safeBg else p.subtle,
            modifier = Modifier
                .sizeIn(minHeight = 48.dp)
                .clickable(onClick = onGrantOrRevoke),
        ) {
            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
                Text(
                    if (granted) "Revoke / Manage" else "Grant",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (granted) p.safeFg else p.accent,
                )
            }
        }
    }
}

@Composable
private fun SettingsToggleRow(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {
                stateDescription = if (checked) "On" else "Off"
            }
            .padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CfIconTile(icon = icon)
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, color = p.textMain, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = p.textMuted, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        }
        app.checkfirst.shield.ui.components.CfSwitch(checked = checked, onCheckedChange = onCheckedChange)
    }
}
