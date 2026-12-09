package app.checkfirst.shield

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Archive
import androidx.compose.material.icons.rounded.DocumentScanner
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import app.checkfirst.shield.core.domain.ThemeId
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.native.NativeUrlFastGuard
import app.checkfirst.shield.ui.components.OnboardingBottomSheet
import app.checkfirst.shield.ui.components.PinLockScreen
import app.checkfirst.shield.ui.components.QrScannerDialog
import app.checkfirst.shield.ui.screens.CheckScreen
import app.checkfirst.shield.ui.screens.ChooseThemeBottomSheet
import app.checkfirst.shield.ui.screens.GuardScreen
import app.checkfirst.shield.ui.screens.ProfileBottomSheet
import app.checkfirst.shield.ui.screens.ProfileSettingsScreen
import app.checkfirst.shield.ui.screens.RadarScreen
import app.checkfirst.shield.ui.screens.VaultScreen
import app.checkfirst.shield.ui.state.CheckFirstViewModel
import app.checkfirst.shield.ui.state.MainTab
import app.checkfirst.shield.ui.state.ProfileSubView
import app.checkfirst.shield.ui.theme.CheckFirstTheme
import app.checkfirst.shield.ui.theme.LocalCheckFirstPalette

class MainActivity : AppCompatActivity() {
    private val vm: CheckFirstViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        vm.handleIncomingIntent(intent)

        setContent {
            val ui by vm.ui.collectAsState()
            val themeId = ui.snapshot?.preferences?.themeId ?: ThemeId.THEME
            val flagSecure = ui.nativeShield?.flagSecureEnabled ?: true

            LaunchedEffect(themeId, flagSecure) {
                NativeUrlFastGuard.applySecurityFlags(this@MainActivity, themeId)
            }

            CheckFirstTheme(themeId = themeId) {
                CheckFirstRootScreen(
                    activity = this@MainActivity,
                    vm = vm,
                    onTriggerBiometric = { promptBiometricUnlock() },
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        vm.handleIncomingIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        vm.refreshNativeShield()
        vm.drainNativeAutoCaptures()
    }

    private fun promptBiometricUnlock() {
        val manager = BiometricManager.from(this)
        if (manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.BIOMETRIC_WEAK) != BiometricManager.BIOMETRIC_SUCCESS) {
            return
        }
        val executor = ContextCompat.getMainExecutor(this)
        val prompt = BiometricPrompt(
            this,
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    vm.unlockWithBiometric()
                }
            },
        )
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Unlock CheckFirst")
            .setSubtitle("Verify fingerprint or face to open your private Vault")
            .setNegativeButtonText("Use PIN")
            .build()
        prompt.authenticate(info)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CheckFirstRootScreen(
    activity: Activity,
    vm: CheckFirstViewModel,
    onTriggerBiometric: () -> Unit,
) {
    val ui by vm.ui.collectAsState()
    val p = LocalCheckFirstPalette.current
    val haptic = LocalHapticFeedback.current
    val snackbarHostState = remember { SnackbarHostState() }

    var showRadarAddSheet by remember { mutableStateOf(false) }
    var pendingDocSaveToVault by remember { mutableStateOf(false) }
    var pendingBackupPassphrase by remember { mutableStateOf("") }

    val docPickerLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) vm.inspectPickedFileUri(uri, saveIntoVault = pendingDocSaveToVault)
    }
    val qrImageLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) vm.inspectPickedQrImageUri(uri)
    }
    val apkPickerLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) vm.inspectPickedApkUri(uri)
    }
    val vpnConsentLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        if (res.resultCode == Activity.RESULT_OK) {
            MediaAndApkBridge.startOrStopDnsVpn(activity, true) {}
            vm.refreshNativeShield()
            vm.showMessage("DNS Shield Active")
        }
    }
    val exportBackupLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) {
            vm.createEncryptedBackup(pendingBackupPassphrase).onSuccess { json ->
                runCatching { activity.contentResolver.openOutputStream(uri)?.use { it.write(json.toByteArray(Charsets.UTF_8)) } }
                vm.showMessage("Encrypted .vaultbak exported cleanly.")
            }.onFailure {
                vm.showMessage(it.message ?: "Export failed")
            }
        }
    }
    val restoreBackupLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            val content = runCatching {
                activity.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
            }.getOrNull()
            if (content != null) vm.restoreEncryptedBackup(content, pendingBackupPassphrase)
        }
    }

    LaunchedEffect(ui.snackbar?.id) {
        val req = ui.snackbar ?: return@LaunchedEffect
        val result = snackbarHostState.showSnackbar(
            message = req.message,
            actionLabel = req.undoLabel,
            duration = SnackbarDuration.Short,
        )
        if (result == SnackbarResult.ActionPerformed) req.onUndo?.invoke()
        vm.clearSnackbar()
    }

    BackHandler(enabled = ui.profileSubView != ProfileSubView.NONE || (ui.activeTab == MainTab.CHECK && ui.activeReport != null)) {
        vm.navigateBack()
    }

    if (ui.isLocked) {
        PinLockScreen(
            biometricAvailable = ui.snapshot?.preferences?.biometricEnabled ?: true,
            onPinAttempt = { vm.unlockWithPin(it) },
            onRequestBiometric = onTriggerBiometric,
        )
        return
    }

    val inSubView = ui.profileSubView != ProfileSubView.NONE || (ui.activeTab == MainTab.CHECK && ui.activeReport != null)
    val topBarTitle = when {
        ui.profileSubView == ProfileSubView.OVERVIEW -> "Profile & Settings"
        ui.profileSubView == ProfileSubView.PERMISSIONS -> "Permissions & Shield"
        ui.profileSubView == ProfileSubView.BACKUPS -> "Security & Backups"
        ui.activeTab == MainTab.CHECK && ui.activeReport != null -> "Scan Result"
        ui.activeTab == MainTab.CHECK -> "CheckFirst"
        ui.activeTab == MainTab.RADAR -> "Radar"
        ui.activeTab == MainTab.GUARD -> "Device Guard"
        else -> "Vault"
    }

    val urgentRadarCount = ui.snapshot?.deadlines
        ?.count { it.deletedAtUtc == null && it.status.wireId == "active" && Formatters.formatCountdownLabel(it.dueAtUtc).urgent }
        ?: 0

    Scaffold(
        modifier = Modifier.fillMaxSize(),
        containerColor = p.canvas,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        topBar = {
            TopAppBar(
                title = { Text(topBarTitle, fontWeight = FontWeight.Bold) },
                navigationIcon = {
                    if (inSubView) {
                        IconButton(onClick = { vm.navigateBack() }) {
                            Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Go back", tint = p.textMain)
                        }
                    }
                },
                actions = {
                    if (ui.profileSubView == ProfileSubView.NONE) {
                        IconButton(onClick = { vm.setProfileSheetVisible(true) }) {
                            Surface(shape = CircleShape, color = p.subtle, modifier = Modifier.size(36.dp)) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(Icons.Rounded.AccountCircle, contentDescription = "Profile menu", tint = p.textMain, modifier = Modifier.size(22.dp))
                                }
                            }
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = p.nav,
                    titleContentColor = p.textMain,
                ),
            )
        },
        bottomBar = {
            if (ui.profileSubView == ProfileSubView.NONE) {
                NavigationBar(containerColor = p.nav, tonalElevation = 0.dp) {
                    val navColors = NavigationBarItemDefaults.colors(
                        selectedIconColor = p.accent,
                        selectedTextColor = p.accent,
                        indicatorColor = p.accentSoft,
                        unselectedIconColor = p.textMuted,
                        unselectedTextColor = p.textMuted,
                    )
                    NavigationBarItem(
                        selected = ui.activeTab == MainTab.CHECK,
                        onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); vm.selectTab(MainTab.CHECK) },
                        icon = { Icon(Icons.Rounded.VerifiedUser, contentDescription = null) },
                        label = { Text("Check") },
                        colors = navColors,
                    )
                    NavigationBarItem(
                        selected = ui.activeTab == MainTab.RADAR,
                        onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); vm.selectTab(MainTab.RADAR) },
                        icon = {
                            BadgedBox(badge = { if (urgentRadarCount > 0) Badge(containerColor = p.dangerFg) }) {
                                Icon(Icons.Rounded.Schedule, contentDescription = null)
                            }
                        },
                        label = { Text("Radar") },
                        colors = navColors,
                    )
                    NavigationBarItem(
                        selected = ui.activeTab == MainTab.GUARD,
                        onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); vm.selectTab(MainTab.GUARD) },
                        icon = {
                            BadgedBox(badge = { Badge(containerColor = p.safeFg) }) {
                                Icon(Icons.Rounded.Security, contentDescription = null)
                            }
                        },
                        label = { Text("Guard") },
                        colors = navColors,
                    )
                    NavigationBarItem(
                        selected = ui.activeTab == MainTab.VAULT,
                        onClick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove); vm.selectTab(MainTab.VAULT) },
                        icon = { Icon(Icons.Rounded.Archive, contentDescription = null) },
                        label = { Text("Vault") },
                        colors = navColors,
                    )
                }
            }
        },
        floatingActionButton = {
            if (ui.profileSubView == ProfileSubView.NONE) {
                when (ui.activeTab) {
                    MainTab.RADAR -> {
                        ExtendedFloatingActionButton(
                            onClick = { showRadarAddSheet = true },
                            containerColor = p.accent,
                            contentColor = p.accentInk,
                            shape = RoundedCornerShape(16.dp),
                        ) {
                            Icon(Icons.Rounded.Add, contentDescription = null)
                            Spacer(Modifier.size(8.dp))
                            Text("Add", fontWeight = FontWeight.SemiBold)
                        }
                    }
                    MainTab.VAULT -> {
                        ExtendedFloatingActionButton(
                            onClick = {
                                pendingDocSaveToVault = true
                                docPickerLauncher.launch(arrayOf("image/*", "application/pdf"))
                            },
                            containerColor = p.accent,
                            contentColor = p.accentInk,
                            shape = RoundedCornerShape(16.dp),
                        ) {
                            Icon(Icons.Rounded.DocumentScanner, contentDescription = null)
                            Spacer(Modifier.size(8.dp))
                            Text("Scan", fontWeight = FontWeight.SemiBold)
                        }
                    }
                    else -> Unit
                }
            }
        },
    ) { innerPadding ->
        Box(modifier = Modifier.fillMaxSize().padding(innerPadding).background(p.canvas)) {
            if (ui.profileSubView != ProfileSubView.NONE) {
                ProfileSettingsScreen(
                    ui = ui,
                    onNavigateSub = { vm.openProfileSubView(it) },
                    onOpenThemeSheet = { vm.setThemeSheetVisible(true) },
                    onSetPin = { vm.setAppPin(it) },
                    onToggleBiometric = { vm.setBiometricEnabled(it) },
                    onExportBackup = { pass ->
                        pendingBackupPassphrase = pass
                        exportBackupLauncher.launch("checkfirst_vault.vaultbak")
                    },
                    onRestoreBackup = { pass ->
                        pendingBackupPassphrase = pass
                        restoreBackupLauncher.launch(arrayOf("*/*"))
                    },
                    onOpenOnboarding = { vm.openProfileSubView(ProfileSubView.NONE); vm.selectTab(MainTab.CHECK) },
                )
            } else {
                when (ui.activeTab) {
                    MainTab.CHECK -> CheckScreen(
                        ui = ui,
                        onInputChange = vm::setCheckInput,
                        onModeChange = vm::setPreferredMode,
                        onScanNow = { vm.runAnalysis() },
                        onRunSample = { text, kind ->
                            vm.setPreferredMode(kind)
                            vm.runAnalysis(text, kind)
                        },
                        onPickPhotoOrPdf = {
                            pendingDocSaveToVault = false
                            docPickerLauncher.launch(arrayOf("image/*", "application/pdf"))
                        },
                        onOpenQr = { vm.setQrScannerVisible(true) },
                        onPasteClipboard = {
                            val clip = MediaAndApkBridge.readClipboardText(activity)
                            if (clip == null) vm.showMessage("Clipboard is empty.") else vm.runAnalysis(clip, null)
                        },
                        onPickApk = { apkPickerLauncher.launch(arrayOf("application/vnd.android.package-archive", "*/*")) },
                        onOpenHistoryItem = { h -> vm.runAnalysis(h.fullText ?: h.snippet, h.kind) },
                        onClearHistory = { vm.clearCheckHistory(null) },
                        onSaveToVault = vm::saveActiveReportToVault,
                        onTrackDeadlines = vm::trackHintsToRadar,
                        onTrustOrBlockTarget = vm::addTrustRule,
                        onToast = vm::showMessage,
                    )

                    MainTab.RADAR -> RadarScreen(
                        ui = ui,
                        showAddSheet = showRadarAddSheet,
                        onDismissAddSheet = { showRadarAddSheet = false },
                        onScanBill = {
                            pendingDocSaveToVault = true
                            docPickerLauncher.launch(arrayOf("image/*", "application/pdf"))
                        },
                        onSaveDeadline = vm::saveDeadline,
                        onToggleDone = vm::toggleDeadlineDone,
                        onDeleteDeadlines = vm::deleteDeadlines,
                        onToast = vm::showMessage,
                    )

                    MainTab.GUARD -> GuardScreen(
                        ui = ui,
                        onOpenPermissions = { vm.openProfileSubView(ProfileSubView.PERMISSIONS) },
                        onToggleDnsVpn = { enable ->
                            val ok = MediaAndApkBridge.startOrStopDnsVpn(activity, enable) { consentIntent ->
                                vpnConsentLauncher.launch(consentIntent)
                            }
                            if (ok) {
                                vm.refreshNativeShield()
                                vm.showMessage(if (enable) "DNS Shield On" else "DNS Shield Off")
                            }
                        },
                        onToggleFlag = vm::setNativeBooleanFlag,
                        onToggleAutoFile = vm::setAutoFileEnabled,
                        onSweepScreenshots = vm::sweepScreenshotsNow,
                        onPickApk = { apkPickerLauncher.launch(arrayOf("application/vnd.android.package-archive", "*/*")) },
                        onAddTrustRule = vm::addTrustRule,
                        onRemoveTrustRule = vm::removeTrustRule,
                        onSaveFeedUrl = vm::setCustomFeedUrl,
                    )

                    MainTab.VAULT -> VaultScreen(
                        ui = ui,
                        onQueryChange = vm::setVaultQuery,
                        onFilterChange = vm::setVaultFilter,
                        onTogglePinnedOnly = vm::toggleVaultPinnedOnly,
                        onSaveDocument = vm::saveDocument,
                        onDeleteDocuments = vm::deleteDocuments,
                        onSendToCheck = { txt -> vm.runAnalysis(txt, null) },
                        onSweepAutoInbox = vm::sweepScreenshotsNow,
                        onClearHistory = { vm.clearCheckHistory(null) },
                    )
                }
            }
        }
    }

    if (ui.showProfileSheet) {
        ProfileBottomSheet(
            onDismiss = { vm.setProfileSheetVisible(false) },
            onOpenThemeSheet = { vm.setThemeSheetVisible(true) },
            onOpenSettings = { vm.openProfileSubView(ProfileSubView.OVERVIEW) },
        )
    }

    if (ui.showThemeSheet) {
        ChooseThemeBottomSheet(
            activeTheme = ui.snapshot?.preferences?.themeId ?: ThemeId.THEME,
            onSelectTheme = vm::selectTheme,
            onDismiss = { vm.setThemeSheetVisible(false) },
        )
    }

    if (ui.showQrScanner) {
        QrScannerDialog(
            onDismiss = { vm.setQrScannerVisible(false) },
            onDecodedPayload = vm::inspectDecodedQr,
            onPickQrImage = { qrImageLauncher.launch(arrayOf("image/*")) },
        )
    }

    if (ui.showOnboarding) {
        OnboardingBottomSheet(
            onDismiss = vm::dismissOnboarding,
            onTrySampleScan = vm::tryOnboardingSampleScan,
        )
    }
}
