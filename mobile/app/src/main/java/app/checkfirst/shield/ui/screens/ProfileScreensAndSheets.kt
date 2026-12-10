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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Backup
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Palette
import androidx.compose.material.icons.rounded.Restore
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.checkfirst.shield.core.domain.ThemeCatalog
import app.checkfirst.shield.core.domain.ThemeId
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.ui.components.CheckFirstCard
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
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = p.card) {
        Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 28.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Surface(shape = CircleShape, color = p.accent, modifier = Modifier.size(44.dp)) {
                    Box(contentAlignment = Alignment.Center) {
                        Text("CF", color = p.accentInk, fontWeight = FontWeight.Bold)
                    }
                }
                Column {
                    Text("Local Profile", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                    Text("Offline Keystore Vault", fontSize = 12.sp, color = p.textMuted)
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
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChooseThemeBottomSheet(
    activeTheme: ThemeId,
    onSelectTheme: (ThemeId) -> Unit,
    onDismiss: () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = p.card) {
        LazyColumn(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp),
            contentPadding = PaddingValues(bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            item {
                Row(modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Palette, contentDescription = null, tint = p.accent, modifier = Modifier.size(18.dp))
                        Text("Choose Theme", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                    }
                    Text("${ThemeCatalog.ALL.size} styles", fontSize = 12.sp, color = p.textMuted)
                }
            }
            items(ThemeCatalog.ALL, key = { it.id.wireId }) { meta ->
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
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = p.subtle,
                                border = BorderStroke(1.dp, p.borderLine),
                            ) {
                                Column(modifier = Modifier.padding(3.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(2.dp)).background(Color(meta.swatches[0])))
                                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(2.dp)).background(Color(meta.swatches[1])))
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(2.dp)).background(Color(meta.swatches[2])))
                                        Box(Modifier.size(10.dp).clip(RoundedCornerShape(2.dp)).background(Color(meta.swatches[3])))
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
) {
    val context = LocalContext.current
    val p = LocalCheckFirstPalette.current
    val prefs = ui.snapshot?.preferences
    val native = ui.nativeShield

    var pinDraft by remember { mutableStateOf("") }
    var backupPassphrase by remember { mutableStateOf("") }
    var passphraseVisible by remember { mutableStateOf(false) }
    var confirmRemovePin by remember { mutableStateOf(false) }

    DisposableEffect(Unit) {
        onDispose { backupPassphrase = "" }
    }

    val mediaPermLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        onRefreshNativeShield()
        if (!granted) MediaAndApkBridge.openAppDetailsSettings(context)
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().imePadding(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 36.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        when (ui.profileSubView) {
            ProfileSubView.PERMISSIONS -> {
                item { Text("Native Android Permissions", style = MaterialTheme.typography.titleLarge, color = p.textMain) }
                item {
                    CheckFirstCard {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            PermissionStatusRow("Default Link App", native?.isDefaultBrowserRole == true) {
                                (context as? Activity)?.let { MediaAndApkBridge.openDefaultLinkHandlerSettings(it) }
                            }
                            HorizontalDivider(color = p.borderLine)
                            PermissionStatusRow("Alert Guard Notification Access", native?.notificationAccessGranted == true) {
                                MediaAndApkBridge.openNotificationListenerSettings(context)
                            }
                            HorizontalDivider(color = p.borderLine)
                            PermissionStatusRow("Photos & Media (Screenshot OCR)", native?.mediaPermissionGranted == true) {
                                if (native?.mediaPermissionGranted == true) {
                                    MediaAndApkBridge.openAppDetailsSettings(context)
                                } else {
                                    val perm = if (Build.VERSION.SDK_INT >= 33) {
                                        Manifest.permission.READ_MEDIA_IMAGES
                                    } else {
                                        Manifest.permission.READ_EXTERNAL_STORAGE
                                    }
                                    mediaPermLauncher.launch(perm)
                                }
                            }
                        }
                    }
                }
            }

            ProfileSubView.BACKUPS -> {
                item { Text("App PIN & Encrypted Backups", style = MaterialTheme.typography.titleLarge, color = p.textMain) }
                item {
                    CheckFirstCard {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Rounded.Lock, contentDescription = null, tint = p.accent)
                                Text(if (prefs?.pinHash != null) "App PIN Lock Active" else "Set Local App PIN (4–8 digits)", fontWeight = FontWeight.SemiBold, color = p.textMain)
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                OutlinedTextField(
                                    value = pinDraft,
                                    onValueChange = { pinDraft = it.filter { c -> c.isDigit() }.take(8) },
                                    label = { Text("PIN (4–8 digits)") },
                                    visualTransformation = PasswordVisualTransformation(),
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                                    modifier = Modifier.weight(1f),
                                    singleLine = true,
                                )
                                Button(
                                    enabled = pinDraft.length >= 4,
                                    onClick = { onSetPin(pinDraft); pinDraft = "" },
                                ) { Text("Save") }
                            }
                            if (prefs?.pinHash != null) {
                                TextButton(onClick = { confirmRemovePin = true }) { Text("Remove PIN Lock", color = p.dangerFg) }
                            }
                            HorizontalDivider(color = p.borderLine)
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                    Icon(Icons.Rounded.Fingerprint, contentDescription = null, tint = p.accent)
                                    Column {
                                        Text("Fingerprint / Biometric Unlock", fontWeight = FontWeight.Medium, color = p.textMain)
                                        Text("Hardware-backed Android BiometricPrompt", fontSize = 12.sp, color = p.textMuted)
                                    }
                                }
                                Switch(checked = prefs?.biometricEnabled ?: true, onCheckedChange = onToggleBiometric)
                            }
                        }
                    }
                }
                item {
                    CheckFirstCard {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text("PBKDF2 AES-256-GCM .vaultbak", style = MaterialTheme.typography.titleMedium, color = p.textMain)
                            OutlinedTextField(
                                value = backupPassphrase,
                                onValueChange = { backupPassphrase = it },
                                label = { Text("Backup passphrase (min 4 chars)") },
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
                                singleLine = true,
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Button(
                                    enabled = backupPassphrase.length >= 4,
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
                        }
                    }
                }
            }

            else -> {
                item {
                    CheckFirstCard {
                        Column {
                            SettingsNavRow(Icons.Rounded.Palette, "Appearance & Theme", "${ThemeCatalog.metaFor(prefs?.themeId ?: ThemeId.THEME).name} · ${ThemeCatalog.ALL.size} styles", onOpenThemeSheet)
                            HorizontalDivider(color = p.borderLine)
                            SettingsNavRow(Icons.Rounded.Lock, "Security & Backups", "App PIN, Fingerprint & .vaultbak export") {
                                onNavigateSub(ProfileSubView.BACKUPS)
                            }
                            HorizontalDivider(color = p.borderLine)
                            SettingsNavRow(Icons.Rounded.Shield, "Permissions & Shield", "Link Gatekeeper, Alert Guard & Media access") {
                                onNavigateSub(ProfileSubView.PERMISSIONS)
                            }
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
        AlertDialog(
            onDismissRequest = { confirmRemovePin = false },
            containerColor = p.card,
            title = { Text("Remove App PIN Lock?", color = p.textMain) },
            text = { Text("Anyone with unlocked access to your phone will be able to open CheckFirst without a PIN.", color = p.textMuted) },
            confirmButton = {
                Button(
                    onClick = { confirmRemovePin = false; onSetPin(null) },
                    colors = ButtonDefaults.buttonColors(containerColor = p.dangerSolidBg, contentColor = Color.White),
                ) { Text("Remove PIN") }
            },
            dismissButton = {
                TextButton(onClick = { confirmRemovePin = false }) { Text("Cancel", color = p.textMuted) }
            },
        )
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
    Row(
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick).padding(16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Surface(shape = RoundedCornerShape(12.dp), color = p.accentSoft, modifier = Modifier.size(40.dp)) {
            Box(contentAlignment = Alignment.Center) {
                Icon(icon, contentDescription = null, tint = p.accent, modifier = Modifier.size(20.dp))
            }
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontSize = 15.sp, color = p.textMain)
            Text(subtitle, fontSize = 12.sp, color = p.textMuted)
        }
        Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = p.textMuted)
    }
}

@Composable
private fun PermissionStatusRow(label: String, granted: Boolean, onAction: () -> Unit) {
    val p = LocalCheckFirstPalette.current
    Row(modifier = Modifier.fillMaxWidth().clickable(onClick = onAction), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Column(modifier = Modifier.weight(1f)) {
            Text(label, fontWeight = FontWeight.SemiBold, color = p.textMain)
            Text(if (granted) "Granted" else "Tap to configure", fontSize = 12.sp, color = if (granted) p.safeFg else p.textMuted)
        }
        Surface(shape = RoundedCornerShape(999.dp), color = if (granted) p.safeBg else p.subtle) {
            Text(if (granted) "Active" else "Setup", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = if (granted) p.safeFg else p.textMain, modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp))
        }
    }
}
