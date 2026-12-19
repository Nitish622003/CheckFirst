package app.checkfirst.shield

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import app.checkfirst.shield.core.crypto.BiometricUnlockKey
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut

import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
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
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.sp
import app.checkfirst.shield.ui.theme.JakartaDisplayFont
import dev.chrisbanes.haze.HazeStyle
import dev.chrisbanes.haze.HazeTint
import dev.chrisbanes.haze.hazeEffect
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.compose.collectAsStateWithLifecycle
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
import app.checkfirst.shield.ui.theme.CfMotion
import app.checkfirst.shield.ui.theme.CheckFirstTheme
import app.checkfirst.shield.ui.theme.LocalCheckFirstPalette

class MainActivity : AppCompatActivity() {
    private val vm: CheckFirstViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        splash.setKeepOnScreenCondition { !vm.ui.value.ready }
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        vm.handleIncomingIntent(intent)

        setContent {
            val ui by vm.ui.collectAsStateWithLifecycle()
            // Live preview: while the picker is open, paint the previewed theme
            // without persisting; Done commits, swipe-dismiss rolls back.
            val themeId = ui.themePreviewId
                ?: ui.lockedPreferences?.themeId
                ?: ui.snapshot?.preferences?.themeId
                ?: ThemeId.THEME
            val flagSecure = ui.nativeShield?.flagSecureEnabled ?: true
            val largeText = ui.snapshot?.preferences?.largeTextEnabled
                ?: ui.lockedPreferences?.largeTextEnabled
                ?: false
            val baseDensity = androidx.compose.ui.platform.LocalDensity.current
            val effectiveDensity = remember(baseDensity, largeText) {
                androidx.compose.ui.unit.Density(
                    density = baseDensity.density,
                    fontScale = if (largeText) maxOf(baseDensity.fontScale, 1.25f) else baseDensity.fontScale,
                )
            }

            LaunchedEffect(ui.ready, themeId, flagSecure) {
                if (ui.ready) NativeUrlFastGuard.applySecurityFlags(this@MainActivity, themeId)
            }

            androidx.compose.runtime.CompositionLocalProvider(
                androidx.compose.ui.platform.LocalDensity provides effectiveDensity,
            ) {
                CheckFirstTheme(themeId = themeId) {
                    CheckFirstRootScreen(
                        activity = this@MainActivity,
                        vm = vm,
                        ui = ui,
                        onTriggerBiometric = { promptBiometricUnlock() },
                    )
                }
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
        // Auto-relock after 60s in background when a PIN is set (audit P1-1).
        vm.onAppResumed()
        vm.refreshNativeShield()
        vm.drainNativeAutoCaptures()
    }

    override fun onStop() {
        super.onStop()
        vm.onAppBackgrounded()
    }

    private fun promptBiometricUnlock() {
        val manager = BiometricManager.from(this)
        // STRONG-only for vault unlock (audit P2-6): WEAK face-class
        // authenticators are not accepted to open the encrypted Vault.
        if (manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) != BiometricManager.BIOMETRIC_SUCCESS) {
            return
        }
        // Crypto-bound proof (residual F5): bind the prompt to a cipher over
        // the user-auth-required Keystore key. Without this cipher no proof
        // can be minted and the ViewModel refuses to unlock.
        val cipher = BiometricUnlockKey.createCipher(this) ?: return
        val executor = ContextCompat.getMainExecutor(this)
        val prompt = BiometricPrompt(
            this,
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    val authenticatedCipher = result.cryptoObject?.cipher
                    if (authenticatedCipher != null &&
                        BiometricUnlockKey.issueProofFromAuthenticatedCipher(authenticatedCipher)
                    ) {
                        vm.unlockWithBiometric()
                    } else {
                        vm.showMessage("Biometric proof failed. Use PIN.")
                    }
                }

                override fun onAuthenticationFailed() {
                    vm.showMessage("Biometric not recognized. Try again or use PIN.")
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    vm.clearBiometricProof()
                    if (errorCode != BiometricPrompt.ERROR_NEGATIVE_BUTTON &&
                        errorCode != BiometricPrompt.ERROR_USER_CANCELED &&
                        errorCode != BiometricPrompt.ERROR_CANCELED
                    ) {
                        vm.showMessage(errString.toString())
                    }
                }
            },
        )
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Unlock CheckFirst")
            .setSubtitle("Verify fingerprint or face to open your private Vault")
            .setNegativeButtonText("Use PIN")
            .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
            .build()
        prompt.authenticate(info, BiometricPrompt.CryptoObject(cipher))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CheckFirstRootScreen(
    activity: Activity,
    vm: CheckFirstViewModel,
    ui: app.checkfirst.shield.ui.state.CheckFirstUiState,
    onTriggerBiometric: () -> Unit,
) {
    val p = LocalCheckFirstPalette.current
    val haptic = LocalHapticFeedback.current
    val snackbarHostState = remember { SnackbarHostState() }

    var showRadarAddSheet by rememberSaveable { mutableStateOf(false) }
    var pendingDocSaveToVault by rememberSaveable { mutableStateOf(false) }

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
    var pendingExportDocIds by remember { mutableStateOf<Set<String>?>(null) }
    val exportBackupLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        val selectedIds = pendingExportDocIds
        pendingExportDocIds = null
        if (uri != null) {
            vm.exportBackupToUri(uri, selectedIds)
        } else {
            vm.setTransientBackupPassphrase("")
        }
    }
    // Voice dictation (2026-12-12): RECORD_AUDIO permission → RecognizerIntent → append to Check input.
    val speechLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        vm.setDictating(false)
        if (res.resultCode == Activity.RESULT_OK) {
            val texts = res.data?.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS)
            val transcript = texts?.firstOrNull()?.trim().orEmpty()
            if (transcript.isNotEmpty()) vm.appendDictatedText(transcript)
            vm.showMessage(if (transcript.isEmpty()) "No speech recognized — try again." else "Dictated text added.")
        }
    }
    val micPermLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted) {
            vm.setDictating(false)
            vm.showMessage("Microphone permission denied — dictation unavailable.")
        }
    }
    fun launchDictation() {
        if (ui.isDictating) {
            vm.setDictating(false)
            return
        }
        val ctx = activity
        val hasMic = androidx.core.content.ContextCompat.checkSelfPermission(
            ctx, android.Manifest.permission.RECORD_AUDIO,
        ) == android.content.pm.PackageManager.PERMISSION_GRANTED
        if (!hasMic) {
            micPermLauncher.launch(android.Manifest.permission.RECORD_AUDIO)
            return
        }
        val intent = android.content.Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, java.util.Locale.getDefault().toLanguageTag())
            putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, "Speak your bill, message or link…")
            putExtra(android.speech.RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
        }
        vm.setDictating(true)
        runCatching { speechLauncher.launch(intent) }
            .onFailure { vm.setDictating(false); vm.showMessage("Voice input is not available on this device.") }
    }

    val restoreBackupLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            vm.restoreBackupFromUri(uri)
        } else {
            vm.setTransientBackupPassphrase("")
        }
    }

    val docScannerLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartIntentSenderForResult(),
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val scanResult = GmsDocumentScanningResult.fromActivityResultIntent(result.data)
            val targetUri = scanResult?.pdf?.uri ?: scanResult?.pages?.firstOrNull()?.imageUri
            if (targetUri != null) {
                vm.inspectPickedFileUri(targetUri, saveIntoVault = false)
            } else {
                vm.showMessage("No scanned document returned.")
            }
        }
    }

    fun launchDocumentScanner() {
        val options = GmsDocumentScannerOptions.Builder()
            .setGalleryImportAllowed(true)
            .setPageLimit(6)
            .setResultFormats(
                GmsDocumentScannerOptions.RESULT_FORMAT_JPEG,
                GmsDocumentScannerOptions.RESULT_FORMAT_PDF,
            )
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
            .build()
        GmsDocumentScanning.getClient(options)
            .getStartScanIntent(activity)
            .addOnSuccessListener { intentSender ->
                docScannerLauncher.launch(IntentSenderRequest.Builder(intentSender).build())
            }
            .addOnFailureListener {
                vm.showMessage("Document scanner unavailable — opening photo/PDF picker.")
                pendingDocSaveToVault = false
                docPickerLauncher.launch(arrayOf("image/*", "application/pdf"))
            }
    }

    LaunchedEffect(vm) {
        vm.snackbarEvents.collect { req ->
            val result = snackbarHostState.showSnackbar(
                message = req.message,
                actionLabel = req.undoLabel,
                duration = SnackbarDuration.Long,
            )
            if (result == SnackbarResult.ActionPerformed) req.onUndo?.invoke()
        }
    }

    LaunchedEffect(ui.pendingShortcutDocPicker) {
        if (ui.pendingShortcutDocPicker) {
            vm.consumeShortcutDocPicker()
            pendingDocSaveToVault = false
            docPickerLauncher.launch(arrayOf("image/*", "application/pdf"))
        }
    }

    BackHandler(enabled = ui.profileSubView != ProfileSubView.NONE || (ui.activeTab == MainTab.CHECK && (ui.activeReport != null || ui.activeQrResult != null))) {
        vm.navigateBack()
    }

    val biometricHardwareReady = remember(activity) {
        // STRONG-only availability mirrors promptBiometricUnlock (audit P2-6).
        BiometricManager.from(activity).canAuthenticate(
            BiometricManager.Authenticators.BIOMETRIC_STRONG
        ) == BiometricManager.BIOMETRIC_SUCCESS
    }

    if (ui.isLocked) {
        PinLockScreen(
            biometricAvailable = biometricHardwareReady && (ui.lockedPreferences?.biometricEnabled ?: true),
            onPinAttempt = vm::verifyPinAsync,
            onRequestBiometric = onTriggerBiometric,
            lockoutRemainingMs = ui.pinLockoutRemainingMs,
            attemptsLeft = ui.pinAttemptsLeft,
        )
        return
    }

    val inSubView = ui.profileSubView != ProfileSubView.NONE || (ui.activeTab == MainTab.CHECK && (ui.activeReport != null || ui.activeQrResult != null))
    val topBarTitle = when {
        ui.profileSubView == ProfileSubView.OVERVIEW -> "Profile & Settings"
        ui.profileSubView == ProfileSubView.PROTECTION -> "Protection & Shield"
        ui.profileSubView == ProfileSubView.PRIVACY -> "Privacy & Data"
        ui.profileSubView == ProfileSubView.PERMISSIONS -> "Permissions & Revoke"
        ui.profileSubView == ProfileSubView.BACKUPS -> "Security & Backups"
        ui.activeTab == MainTab.CHECK && (ui.activeReport != null || ui.activeQrResult != null) -> "Scan Result"
        ui.activeTab == MainTab.CHECK -> "CheckFirst"
        ui.activeTab == MainTab.RADAR -> "Radar"
        ui.activeTab == MainTab.GUARD -> "Device Guard"
        else -> "Vault"
    }

    val urgentRadarCount = remember(ui.snapshot?.deadlines) {
        ui.snapshot?.deadlines
            ?.count { it.deletedAtUtc == null && it.status.wireId == "active" && Formatters.formatCountdownLabel(it.dueAtUtc).urgent }
            ?: 0
    }
    val guardActive = ui.nativeShield?.let { it.dnsActive || it.notifScannerEnabled || it.screenshotWatcherEnabled } == true
    val hazeState = rememberHazeState()
    val barBlurStyle = remember(p) {
        HazeStyle(
            backgroundColor = p.nav,
            tint = HazeTint(p.nav.copy(alpha = 0.86f)),
            blurRadius = 18.dp,
        )
    }

    Scaffold(
        modifier = Modifier.fillMaxSize(),
        containerColor = p.canvas,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        topBar = {
            TopAppBar(
                title = {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            topBarTitle,
                            style = MaterialTheme.typography.headlineSmall,
                            fontFamily = JakartaDisplayFont,
                            fontWeight = FontWeight.ExtraBold,
                            color = p.textMain,
                        )
                        if (ui.activeTab == MainTab.CHECK && !inSubView) {
                            Surface(
                                shape = RoundedCornerShape(999.dp),
                                color = if (guardActive) p.safeBg else p.accentSoft,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(999.dp))
                                    .clickable { vm.selectTab(MainTab.GUARD) },
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(6.dp)
                                            .clip(CircleShape)
                                            .background(if (guardActive) p.safeFg else p.accent),
                                    )
                                    Text(
                                        if (guardActive) "Shield On" else "On-Device",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = if (guardActive) p.safeFg else p.accent,
                                    )
                                }
                            }
                        }
                    }
                },
                navigationIcon = {
                    if (inSubView) {
                        IconButton(onClick = { vm.navigateBack() }) {
                            Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Go back", tint = p.textMain)
                        }
                    }
                },
                actions = {
                    if (ui.profileSubView == ProfileSubView.NONE) {
                        IconButton(
                            onClick = { vm.setProfileSheetVisible(true) },
                            modifier = Modifier
                                .sizeIn(minWidth = 48.dp, minHeight = 48.dp)
                                .semantics { contentDescription = "Profile and settings menu" },
                        ) {
                            Surface(shape = CircleShape, color = p.accentSoft, modifier = Modifier.size(40.dp)) {
                                Box(contentAlignment = Alignment.Center) {
                                    Text(
                                        "CF",
                                        fontFamily = JakartaDisplayFont,
                                        fontWeight = FontWeight.ExtraBold,
                                        fontSize = 13.sp,
                                        color = p.accent,
                                    )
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
                NavigationBar(
                    modifier = Modifier.hazeEffect(state = hazeState, style = barBlurStyle),
                    containerColor = Color.Transparent,
                    tonalElevation = 0.dp,
                ) {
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
                            BadgedBox(
                                badge = {
                                    if (urgentRadarCount > 0) {
                                        Badge(
                                            containerColor = p.dangerFg,
                                            modifier = Modifier.semantics { contentDescription = "$urgentRadarCount urgent reminders due soon" },
                                        )
                                    }
                                },
                            ) {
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
                            BadgedBox(
                                badge = {
                                    if (guardActive) {
                                        Badge(
                                            containerColor = p.safeFg,
                                            modifier = Modifier.semantics { contentDescription = "Device Guard protections active" },
                                        )
                                    }
                                },
                            ) {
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
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .consumeWindowInsets(innerPadding)
                .imePadding()
                .hazeSource(hazeState)
                .background(p.canvas),
        ) {
            if (ui.storageError != null && ui.snapshot == null) {
                var recoveryPass by remember { mutableStateOf("") }
                var confirmReset by remember { mutableStateOf(false) }
                Surface(
                    modifier = Modifier.align(Alignment.Center).padding(24.dp),
                    shape = RoundedCornerShape(20.dp),
                    color = p.dangerBg,
                ) {
                    androidx.compose.foundation.layout.Column(
                        modifier = Modifier.padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Text("Encrypted Vault Unavailable", fontWeight = FontWeight.Bold, color = p.dangerFg)
                        Text(ui.storageError.orEmpty(), color = p.textMain)
                        androidx.compose.material3.OutlinedTextField(
                            value = recoveryPass,
                            onValueChange = { recoveryPass = it },
                            label = { Text("Backup passphrase (.vaultbak)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        androidx.compose.material3.Button(
                            onClick = {
                                vm.setTransientBackupPassphrase(recoveryPass)
                                restoreBackupLauncher.launch(arrayOf("*/*"))
                            },
                            enabled = recoveryPass.length >= 4,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text("Restore Encrypted Backup (.vaultbak)")
                        }
                        if (!confirmReset) {
                            androidx.compose.material3.TextButton(
                                onClick = { confirmReset = true },
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Reset & Start Fresh (Deletes Corrupt Data)", color = p.dangerFg)
                            }
                        } else {
                            androidx.compose.material3.Button(
                                onClick = { confirmReset = false; vm.resetCorruptVault() },
                                colors = androidx.compose.material3.ButtonDefaults.buttonColors(containerColor = p.dangerFg),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Confirm Vault Reset", color = p.accentInk)
                            }
                        }
                    }
                }
            } else {
                AnimatedContent(
                    targetState = Triple(ui.profileSubView, ui.activeTab, ui.activeReport != null || ui.activeQrResult != null),
                    transitionSpec = {
                        fadeIn(animationSpec = CfMotion.emphasizedDecelTween<Float>(320)) togetherWith
                            fadeOut(animationSpec = CfMotion.emphasizedAccelTween<Float>(180))
                    },
                    label = "screenTransition",
                ) { (targetSubView, targetTab, _) ->
                    if (targetSubView != ProfileSubView.NONE) {
                        ProfileSettingsScreen(
                            ui = ui.copy(profileSubView = targetSubView),
                            onNavigateSub = vm::openProfileSubView,
                            onOpenThemeSheet = { vm.setThemeSheetVisible(true) },
                            onSetPin = vm::setAppPin,
                            onToggleBiometric = vm::setBiometricEnabled,
                            onExportBackup = { pass ->
                                pendingExportDocIds = null
                                vm.setTransientBackupPassphrase(pass)
                                exportBackupLauncher.launch("checkfirst_vault.vaultbak")
                            },
                            onRestoreBackup = { pass ->
                                vm.setTransientBackupPassphrase(pass)
                                restoreBackupLauncher.launch(arrayOf("*/*"))
                            },
                            onOpenOnboarding = vm::reopenOnboarding,
                            onRefreshNativeShield = vm::refreshNativeShield,
                            onToggleFlag = vm::setNativeBooleanFlag,
                            onToggleAutoFile = vm::setAutoFileEnabled,
                            onToggleLargeText = vm::setLargeTextEnabled,
                            onToggleDnsVpn = { enable ->
                                val ok = MediaAndApkBridge.startOrStopDnsVpn(activity, enable) { consentIntent ->
                                    vpnConsentLauncher.launch(consentIntent)
                                }
                                if (ok) {
                                    vm.refreshNativeShield()
                                    vm.showMessage(if (enable) "DNS Shield On" else "DNS Shield Off")
                                }
                            },
                            onSweepScreenshots = vm::sweepScreenshotsNow,
                            onSaveFeedUrl = vm::setCustomFeedUrl,
                            onClearHistory = { vm.clearCheckHistory(null) },
                            onClearDocuments = { vm.deleteDocuments(null) },
                            onClearDeadlines = { vm.deleteDeadlines(null) },
                            onClearCorrections = vm::clearLearnedCorrections,
                            onRestoreTrash = vm::restoreTrashedItems,
                            onPurgeTrash = vm::purgeTrash,
                            onSetPreferredCurrency = vm::setPreferredCurrency,
                            onToggleAutoPurgeTrash30d = vm::setAutoPurgeTrash30d,
                        )
                    } else {
                        when (targetTab) {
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
                                onScanDocument = { launchDocumentScanner() },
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
                                onTrustOrBlockTarget = { target, kind -> vm.addTrustRule(target, kind) },
                                onToast = vm::showMessage,
                                onDictate = { launchDictation() },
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
                                onShareFile = vm::shareCacheFile,
                                onToast = vm::showMessage,
                                onRolloverDeadline = vm::rolloverDeadline,
                                onSnoozeDeadline = vm::snoozeDeadline,
                                onMarkDeadlinesDone = vm::markDeadlinesDone,
                                onOpenDocument = vm::openVaultDocument,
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
                                onClearCorruptQueue = vm::clearCorruptAutoQueue,
                                onExportDiagnostics = { text ->
                                    vm.shareCacheFile("checkfirst_diagnostics.txt", "text/plain", text)
                                },
                                onToggleClipboardAutoCheck = vm::setClipboardAutoCheckEnabled,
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
                                onShareFile = vm::shareCacheFile,
                                onClearHistory = { vm.clearCheckHistory(null) },
                                onRecordSearchQuery = vm::recordVaultSearchQuery,
                                onClearRecentQueries = vm::clearVaultRecentQueries,
                                onCycleSortMode = vm::cycleVaultSortMode,
                                onRemoveOlderDuplicate = vm::removeOlderDuplicate,
                                onDismissDuplicate = vm::dismissDuplicateCluster,
                                onExportBackupIds = { pass, ids ->
                                    pendingExportDocIds = ids
                                    vm.setTransientBackupPassphrase(pass)
                                    exportBackupLauncher.launch("checkfirst_filtered.vaultbak")
                                },
                                onSavePreset = vm::saveVaultPreset,
                                onApplyPreset = vm::applyVaultPreset,
                                onDeletePreset = vm::deleteVaultPreset,
                                initialOpenDocId = ui.pendingOpenVaultDocId,
                                onConsumeOpenDocId = vm::consumePendingOpenVaultDocId,
                                onShareClaimPdf = vm::shareClaimPdf,
                                onShareAccountantZip = vm::shareAccountantZip,
                            )
                        }
                    }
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
            activeTheme = ui.themePreviewId ?: ui.snapshot?.preferences?.themeId ?: ThemeId.THEME,
            onSelectTheme = { vm.previewTheme(it) },
            onDone = { vm.commitThemePreview() },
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

    ui.pendingDuplicateSave?.let { dup ->
        androidx.compose.material3.AlertDialog(
            onDismissRequest = vm::dismissPendingDuplicateSave,
            title = { Text("Already saved (${dup.existingDateLabel})") },
            text = {
                Text(
                    "This looks like an exact copy of “${dup.existingTitle}” (${dup.existingDateLabel}). Save anyway?",
                    style = MaterialTheme.typography.bodyMedium,
                    color = p.textMuted,
                )
            },
            confirmButton = {
                androidx.compose.material3.Button(onClick = vm::confirmPendingDuplicateSave) {
                    Text("Save anyway")
                }
            },
            dismissButton = {
                androidx.compose.material3.TextButton(onClick = vm::dismissPendingDuplicateSave) {
                    Text("Cancel")
                }
            },
        )
    }

    ui.pendingRestorePreview?.let { preview ->
        androidx.compose.material3.AlertDialog(
            onDismissRequest = vm::dismissPendingRestore,
            title = { Text("Restore Backup Preview") },
            text = {
                androidx.compose.foundation.layout.Column(
                    verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        "File: ${preview.fileName}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = p.textMain,
                    )
                    Text(
                        "• ${preview.documentCount} Vault document(s)\n" +
                            "• ${preview.deadlineCount} Expiry Radar deadline(s)\n" +
                            "• ${preview.historyCount} Check history item(s)\n" +
                            "• ${preview.trustRuleCount} Allow/Block rule(s)",
                        style = MaterialTheme.typography.bodySmall,
                        color = p.textMuted,
                    )
                    if (preview.skippedCount > 0) {
                        Text(
                            "${preview.skippedCount} malformed item(s) skipped during preview.",
                            style = MaterialTheme.typography.bodySmall,
                            color = p.warnFg,
                        )
                    }
                    if (preview.hasPinInBackup) {
                        Text(
                            "Includes an App PIN Lock from the backup.",
                            style = MaterialTheme.typography.bodySmall,
                            color = p.warnFg,
                        )
                    }
                    Text(
                        "Merge combines by newest timestamp; Replace overwrites your current local Vault.",
                        style = MaterialTheme.typography.bodySmall,
                        color = p.textMuted,
                    )
                }
            },
            confirmButton = {
                androidx.compose.foundation.layout.Row(
                    horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(8.dp),
                ) {
                    androidx.compose.material3.OutlinedButton(onClick = { vm.confirmPendingRestore(mergeWithExisting = true) }) {
                        Text("Merge")
                    }
                    androidx.compose.material3.Button(onClick = { vm.confirmPendingRestore(mergeWithExisting = false) }) {
                        Text("Replace All")
                    }
                }
            },
            dismissButton = {
                androidx.compose.material3.TextButton(onClick = vm::dismissPendingRestore) {
                    Text("Cancel")
                }
            },
        )
    }
}
