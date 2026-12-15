package app.checkfirst.shield.ui.state

import android.app.Application
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.work.WorkInfo
import androidx.work.WorkManager
import app.checkfirst.shield.core.crypto.BiometricUnlockKey
import app.checkfirst.shield.core.crypto.VaultBackupCrypto
import app.checkfirst.shield.core.utils.DiagnosticCategory
import app.checkfirst.shield.core.utils.DiagnosticLog
import app.checkfirst.shield.core.domain.AnalysisReport
import app.checkfirst.shield.core.domain.AppPreferences
import app.checkfirst.shield.core.domain.CheckHistoryRecord
import app.checkfirst.shield.core.domain.CheckKind
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DeadlineStatus
import app.checkfirst.shield.core.domain.DocType
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.domain.QrInspectionResult
import app.checkfirst.shield.core.domain.ThemeId
import app.checkfirst.shield.core.domain.UserTrustLists
import app.checkfirst.shield.core.engines.AnomalyEngine
import app.checkfirst.shield.core.engines.AutoFilingEngine
import app.checkfirst.shield.core.engines.DetectedContentKind
import app.checkfirst.shield.core.engines.DocumentClassifier
import app.checkfirst.shield.core.engines.QrGuard
import app.checkfirst.shield.core.engines.TrustRuleKind
import app.checkfirst.shield.core.engines.UnifiedAnalyzer
import app.checkfirst.shield.core.engines.VaultAnomalyAlert
import app.checkfirst.shield.core.utils.AuthRateLimiter
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.data.BackupRestorePreview
import app.checkfirst.shield.data.CheckFirstRepository
import app.checkfirst.shield.data.VaultSnapshot
import app.checkfirst.shield.data.VaultStorageException
import app.checkfirst.shield.native.DeadlineNotifier
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.native.NativeShieldSnapshot
import app.checkfirst.shield.native.NativeUrlFastGuard
import app.checkfirst.shield.native.RadarAppWidgetProvider
import app.checkfirst.shield.native.ScreenshotWatcherWorker
import app.checkfirst.shield.native.ThreatFeedSyncWorker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

enum class MainTab { CHECK, RADAR, GUARD, VAULT }
enum class ProfileSubView { NONE, OVERVIEW, PERMISSIONS, BACKUPS, PROTECTION, PRIVACY }

data class SnackbarRequest(
    val id: Long = System.currentTimeMillis(),
    val message: String,
    val undoLabel: String? = null,
    val onUndo: (() -> Unit)? = null,
)

data class CheckFirstUiState(
    val ready: Boolean = false,
    val storageError: String? = null,
    val snapshot: VaultSnapshot? = null,
    // Preferences-only shell kept while locked (residual F4): the lock screen,
    // biometric availability, and theme need preferences WITHOUT holding the
    // decrypted documents/deadlines/history in UiState. Null when unlocked.
    val lockedPreferences: AppPreferences? = null,
    val activeTab: MainTab = MainTab.CHECK,
    val profileSubView: ProfileSubView = ProfileSubView.NONE,
    val isLocked: Boolean = false,
    val showOnboarding: Boolean = false,
    val showProfileSheet: Boolean = false,
    val showThemeSheet: Boolean = false,
    val showQrScanner: Boolean = false,
    val checkInputText: String = "",
    val preferredMode: CheckKind? = null,
    val activeReport: AnalysisReport? = null,
    val activeQrResult: QrInspectionResult? = null,
    val isGatekeeperInterrupt: Boolean = false,
    val isProcessingMedia: Boolean = false,
    val processingLabel: String = "",
    val vaultQuery: String = "",
    val vaultFilter: DocType? = null,
    val vaultPinnedOnly: Boolean = false,
    val nativeShield: NativeShieldSnapshot? = null,
    val vaultAnomalies: List<VaultAnomalyAlert> = emptyList(),
    val pinLockoutRemainingMs: Long = 0L,
    val pinAttemptsLeft: Int = AuthRateLimiter.DEFAULT_MAX_ATTEMPTS,
    val isDictating: Boolean = false,
    val themePreviewId: ThemeId? = null,
    val pendingRestorePreview: BackupRestorePreview? = null,
    val pendingShortcutDocPicker: Boolean = false,
    val vaultRecentQueries: List<String> = emptyList(),
)

class CheckFirstViewModel(application: Application) : AndroidViewModel(application) {
    private val repo = CheckFirstRepository.getInstance(application)
    private val _ui = MutableStateFlow(CheckFirstUiState())
    val ui: StateFlow<CheckFirstUiState> = _ui.asStateFlow()
    private val _snackbarEvents = MutableSharedFlow<SnackbarRequest>(extraBufferCapacity = 8)
    val snackbarEvents: SharedFlow<SnackbarRequest> = _snackbarEvents.asSharedFlow()

    private var pendingIncomingIntent: Intent? = null
    private var transientBackupPassphrase: CharArray = CharArray(0)
    // P1.4: keep large decrypted restore JSON out of UiState / recompositions.
    private var pendingRestorePayload: String? = null

    // Auto-relock (audit P1-1, web parity 60s grace): set when the app leaves
    // the foreground; a resume after the grace period re-locks if a PIN is set.
    private var backgroundedAtMs: Long = 0L

    companion object {
        private const val AUTO_RELOCK_GRACE_MS = 60_000L
    }

    init {
        viewModelScope.launch {
            try {
                RadarAppWidgetProvider.syncDynamicShortcuts(application)
                RadarAppWidgetProvider.scheduleDailyRefresh(application)
                val savedRecents = application
                    .getSharedPreferences("checkfirst_ui_prefs", android.content.Context.MODE_PRIVATE)
                    .getString("vault_recent_queries", null)
                    ?.lineSequence()
                    ?.map { it.trim() }
                    ?.filter { it.isNotEmpty() }
                    ?.take(5)
                    ?.toList()
                    .orEmpty()
                if (savedRecents.isNotEmpty()) {
                    _ui.update { it.copy(vaultRecentQueries = savedRecents) }
                }
                val snap = repo.loadOrInit()
                val native = withContext(Dispatchers.IO) { MediaAndApkBridge.readShieldSnapshot(application) }
                val locked = !snap.preferences.pinHash.isNullOrBlank()
                if (locked) {
                    // Residual F4: never park the decrypted Vault in UiState or
                    // the repository cache while locked at startup. Keep only
                    // preferences (theme/PIN/biometric flags) for the lock UI.
                    repo.evictInMemorySnapshot()
                    _ui.update {
                        it.copy(
                            ready = true,
                            storageError = null,
                            snapshot = null,
                            lockedPreferences = snap.preferences,
                            isLocked = true,
                            showOnboarding = false,
                            nativeShield = native,
                        )
                    }
                } else {
                    _ui.update {
                        it.copy(
                            ready = true,
                            storageError = null,
                            snapshot = snap,
                            lockedPreferences = null,
                            isLocked = false,
                            showOnboarding = !snap.preferences.onboardingDone,
                            nativeShield = native,
                        )
                    }
                    onUnlockedSideEffects()
                }
            } catch (err: VaultStorageException) {
                val native = withContext(Dispatchers.IO) { MediaAndApkBridge.readShieldSnapshot(application) }
                _ui.update {
                    it.copy(
                        ready = true,
                        storageError = err.message ?: "Unable to unlock encrypted Vault.",
                        nativeShield = native,
                    )
                }
            }
        }
    }

    private fun onUnlockedSideEffects() {
        // Re-arm Radar alarms on every unlock (cheap; covers missed cancel/reschedule paths).
        DeadlineNotifier.ensureChannel(getApplication())
        _ui.value.snapshot?.deadlines
            ?.filter { it.status == DeadlineStatus.ACTIVE && it.deletedAtUtc == null }
            ?.forEach { DeadlineNotifier.schedule(getApplication(), it) }
        drainNativeAutoCaptures()
        val deferred = pendingIncomingIntent
        pendingIncomingIntent = null
        if (deferred != null) handleIncomingIntent(deferred)
    }

    /** Called from `MainActivity.onStop` — starts the auto-relock grace clock. */
    fun onAppBackgrounded() {
        backgroundedAtMs = System.currentTimeMillis()
    }

    /**
     * Called from `MainActivity.onResume` — relocks after the grace period
     * when a PIN is set (audit P1-1). Intents arriving while locked are
     * already deferred by [handleIncomingIntent] and replayed on unlock.
     */
    fun onAppResumed() {
        val bgAt = backgroundedAtMs
        backgroundedAtMs = 0L
        if (bgAt <= 0L) return
        val ui = _ui.value
        val hasPin = !ui.snapshot?.preferences?.pinHash.isNullOrBlank()
        if (!shouldRelock(bgAt, System.currentTimeMillis(), AUTO_RELOCK_GRACE_MS, hasPin, ui.isLocked)) return
        // Residual F4: relock must also evict the decrypted Vault from memory
        // (UiState + repository cache) and drop any biometric proof.
        BiometricUnlockKey.clearProof()
        pendingRestorePayload = null
        repo.evictInMemorySnapshot()
        _ui.update {
            it.copy(
                isLocked = true,
                snapshot = null,
                lockedPreferences = ui.snapshot?.preferences,
                pendingRestorePreview = null,
            )
        }
    }

    /** Preferences source that works in both states (locked shell or live snapshot). */
    private fun lockedPrefs(): AppPreferences? =
        _ui.value.lockedPreferences ?: _ui.value.snapshot?.preferences

    /** Reloads the decrypted snapshot after successful PIN/biometric auth. */
    private suspend fun completeUnlock() {
        try {
            val snap = repo.loadOrInit()
            _ui.update {
                it.copy(
                    snapshot = snap,
                    lockedPreferences = null,
                    isLocked = false,
                    pinLockoutRemainingMs = 0L,
                    pinAttemptsLeft = AuthRateLimiter.DEFAULT_MAX_ATTEMPTS,
                )
            }
            onUnlockedSideEffects()
        } catch (err: VaultStorageException) {
            _ui.update {
                it.copy(storageError = err.message ?: "Unable to unlock encrypted Vault.")
            }
        }
    }

    fun selectTab(tab: MainTab) {
        _ui.update { it.copy(activeTab = tab, profileSubView = ProfileSubView.NONE) }
        if (tab == MainTab.GUARD) refreshNativeShield()
    }

    fun refreshNativeShield() {
        viewModelScope.launch(Dispatchers.IO) {
            val native = MediaAndApkBridge.readShieldSnapshot(getApplication())
            _ui.update { it.copy(nativeShield = native) }
            RadarAppWidgetProvider.requestRefresh(getApplication())
        }
    }

    fun consumeShortcutDocPicker() {
        _ui.update { it.copy(pendingShortcutDocPicker = false) }
    }

    fun showMessage(msg: String, undoLabel: String? = null, onUndo: (() -> Unit)? = null) {
        _snackbarEvents.tryEmit(SnackbarRequest(message = msg, undoLabel = undoLabel, onUndo = onUndo))
    }

    fun setProfileSheetVisible(open: Boolean) {
        _ui.update { it.copy(showProfileSheet = open) }
    }

    fun setThemeSheetVisible(open: Boolean) {
        if (!open) {
            // Leaving the picker: end preview (Done already persisted; swipe-
            // dismiss without Done rolls back to the persisted theme).
            val preview = _ui.value.themePreviewId
            val persisted = _ui.value.snapshot?.preferences?.themeId
            _ui.update { it.copy(showThemeSheet = false, themePreviewId = null) }
            if (preview != null && preview != persisted) {
                val snap = _ui.value.snapshot ?: return
                _ui.update { it.copy(snapshot = snap.copy(preferences = snap.preferences.copy(themeId = persisted ?: ThemeId.THEME))) }
            }
            return
        }
        _ui.update { it.copy(showThemeSheet = true) }
    }

    fun previewTheme(themeId: ThemeId) {
        _ui.update { it.copy(themePreviewId = themeId) }
    }

    fun commitThemePreview() {
        val preview = _ui.value.themePreviewId
        _ui.update { it.copy(themePreviewId = null, showThemeSheet = false) }
        if (preview != null) selectTheme(preview)
    }

    fun setQrScannerVisible(open: Boolean) {
        _ui.update { it.copy(showQrScanner = open) }
    }

    fun openProfileSubView(sub: ProfileSubView) {
        _ui.update { it.copy(profileSubView = sub, showProfileSheet = false) }
    }

    fun navigateBack(): Boolean {
        val cur = _ui.value
        return when {
            cur.profileSubView != ProfileSubView.NONE -> {
                val next = if (cur.profileSubView == ProfileSubView.OVERVIEW) ProfileSubView.NONE else ProfileSubView.OVERVIEW
                _ui.update { it.copy(profileSubView = next) }
                true
            }
            cur.activeTab == MainTab.CHECK && (cur.activeReport != null || cur.activeQrResult != null) -> {
                _ui.update { it.copy(activeReport = null, activeQrResult = null, isGatekeeperInterrupt = false) }
                true
            }
            else -> false
        }
    }

    fun selectTheme(themeId: ThemeId) {
        // Optimistic persist: repaint now, write to Vault async.
        _ui.update { state ->
            val snap = state.snapshot ?: return@update state
            state.copy(snapshot = snap.copy(preferences = snap.preferences.copy(themeId = themeId)))
        }
        viewModelScope.launch {
            val updated = repo.updatePreferences { it.copy(themeId = themeId) }
            _ui.update { it.copy(snapshot = updated) }
        }
    }

    fun reopenOnboarding() {
        _ui.update { it.copy(showOnboarding = true, profileSubView = ProfileSubView.NONE, showProfileSheet = false) }
    }

    fun dismissOnboarding() {
        viewModelScope.launch {
            val updated = repo.updatePreferences { it.copy(onboardingDone = true) }
            _ui.update { it.copy(snapshot = updated, showOnboarding = false) }
        }
    }

    fun tryOnboardingSampleScan() {
        val sample = "URGENT: Your HDFC Bank account will be blocked in 2 hrs. Update your PAN & KYC at http://hdfc-kyc-verify.xyz/login?utm_source=sms or share OTP."
        viewModelScope.launch {
            val updated = repo.updatePreferences { it.copy(onboardingDone = true) }
            _ui.update { it.copy(snapshot = updated, showOnboarding = false, activeTab = MainTab.CHECK, preferredMode = CheckKind.SCAM) }
            runAnalysis(sample, CheckKind.SCAM)
        }
    }

    fun setCheckInput(text: String) {
        _ui.update { it.copy(checkInputText = text) }
    }

    fun setPreferredMode(mode: CheckKind?) {
        _ui.update { it.copy(preferredMode = mode) }
    }

    fun closeReport() {
        _ui.update { it.copy(activeReport = null, activeQrResult = null, isGatekeeperInterrupt = false) }
    }

    fun runAnalysis(
        rawText: String = _ui.value.checkInputText,
        mode: CheckKind? = _ui.value.preferredMode,
        fromGatekeeper: Boolean = false,
        allowAutoFile: Boolean = true,
    ) {
        val trimmed = rawText.trim()
        if (trimmed.isEmpty()) {
            showMessage("Paste text, a link, or scan an item first.")
            return
        }
        val app = getApplication<Application>()
        val trust = _ui.value.snapshot?.trustLists ?: UserTrustLists()
        viewModelScope.launch {
            val report = withContext(Dispatchers.Default) {
                UnifiedAnalyzer.analyze(
                    rawText = trimmed,
                    preferredKind = mode,
                    isKnownThreatDomain = { NativeUrlFastGuard.isHostBlocked(app, it) },
                    trustLists = trust,
                )
            }
            val snap = _ui.value.snapshot
            val anomalies = if (snap != null) {
                AnomalyEngine.detectVaultAnomalies(
                    candidateText = trimmed,
                    candidateReport = report,
                    existingDocs = snap.documents,
                    existingDeadlines = snap.deadlines,
                )
            } else emptyList()
            _ui.update {
                it.copy(
                    activeTab = MainTab.CHECK,
                    profileSubView = ProfileSubView.NONE,
                    checkInputText = trimmed,
                    activeReport = report,
                    activeQrResult = null,
                    isGatekeeperInterrupt = fromGatekeeper,
                    vaultAnomalies = anomalies,
                )
            }
            recordHistory(report, trimmed)
            // Guided auto-file (web parity): file transactional/serviceable items automatically.
            // External exported intents (SEND/PROCESS_TEXT/VIEW from other apps) pass
            // allowAutoFile=false — analysis/history only, never silent Vault writes (audit P1-2).
            val autoFileOn = _ui.value.snapshot?.preferences?.autoFileEnabled ?: true
            if (allowAutoFile && autoFileOn && !fromGatekeeper) {
                maybeAutoFile(trimmed, report)
            }
        }
    }

    fun inspectDecodedQr(rawPayload: String) {
        val app = getApplication<Application>()
        val trust = _ui.value.snapshot?.trustLists ?: UserTrustLists()
        viewModelScope.launch {
            val (qr, report) = withContext(Dispatchers.Default) {
                val decodedQr = QrGuard.inspectDecodedQrPayload(
                    rawPayload = rawPayload,
                    isKnownThreatDomain = { NativeUrlFastGuard.isHostBlocked(app, it) },
                    trustLists = trust,
                )
                val analyzed = UnifiedAnalyzer.analyze(
                    rawText = rawPayload,
                    preferredKind = CheckKind.SCAM,
                    isKnownThreatDomain = { NativeUrlFastGuard.isHostBlocked(app, it) },
                    trustLists = trust,
                ).copy(
                    riskLevel = decodedQr.riskLevel,
                    headline = decodedQr.headline,
                    summary = decodedQr.summary,
                    upiSummary = decodedQr.upi,
                )
                decodedQr to analyzed
            }
            _ui.update {
                it.copy(
                    activeTab = MainTab.CHECK,
                    profileSubView = ProfileSubView.NONE,
                    showQrScanner = false,
                    checkInputText = rawPayload,
                    activeReport = report,
                    activeQrResult = qr,
                )
            }
            recordHistory(report, rawPayload)
        }
    }

    fun inspectPickedFileUri(uri: Uri, saveIntoVault: Boolean = false, allowAutoFile: Boolean = true) {
        val app = getApplication<Application>()
        viewModelScope.launch {
            _ui.update { it.copy(isProcessingMedia = true, processingLabel = "Running on-device ML Kit OCR...") }
            val previewPath = withContext(Dispatchers.IO) { MediaAndApkBridge.savePreviewThumbnail(app, uri) }
            val ocrResult = MediaAndApkBridge.extractDocumentOcr(app, uri)
            _ui.update { it.copy(isProcessingMedia = false, processingLabel = "") }
            if (ocrResult.isOversize) {
                showMessage(ocrResult.guidanceHint ?: "File is too large (max 20 MB). Try a smaller or compressed copy.")
                return@launch
            }
            val extracted = ocrResult.text
            if (extracted.isBlank()) {
                val scenes = withContext(Dispatchers.IO) { MediaAndApkBridge.classifyImageScene(app, uri) }
                val sceneHint = if (scenes.isNotEmpty()) " (detected: ${scenes.joinToString(", ")})" else ""
                val guidance = ocrResult.guidanceHint ?: "Try a sharper image."
                showMessage("No readable text found in \"${ocrResult.fileName}\"$sceneHint. $guidance")
                return@launch
            }
            if (saveIntoVault) {
                saveScannedDocAndReport(extracted, titleHint = ocrResult.fileName.substringBeforeLast('.'), previewPath = previewPath)
            } else {
                // External SEND/VIEW file shares pass allowAutoFile=false (audit P1-2):
                // OCR + analyze only — never silent Vault writes from another app.
                runAnalysis(extracted, _ui.value.preferredMode, allowAutoFile = allowAutoFile)
            }
            if (!ocrResult.guidanceHint.isNullOrBlank()) {
                showMessage("OCR confidence ${ocrResult.confidenceScore}%: ${ocrResult.guidanceHint}")
            }
        }
    }

    fun inspectPickedQrImageUri(uri: Uri) {
        val app = getApplication<Application>()
        viewModelScope.launch {
            _ui.update { it.copy(isProcessingMedia = true, processingLabel = "Scanning QR code from image...") }
            val payload = MediaAndApkBridge.decodeQrFromImageUri(app, uri)
            _ui.update { it.copy(isProcessingMedia = false, processingLabel = "") }
            if (payload == null) {
                showMessage("No QR code found inside that image.")
            } else {
                inspectDecodedQr(payload)
            }
        }
    }

    fun inspectPickedApkUri(uri: Uri) {
        val app = getApplication<Application>()
        viewModelScope.launch {
            _ui.update { it.copy(isProcessingMedia = true, processingLabel = "Inspecting Android APK manifest...") }
            val report = MediaAndApkBridge.inspectApkUri(app, uri)
            _ui.update {
                it.copy(
                    isProcessingMedia = false,
                    processingLabel = "",
                    activeTab = MainTab.CHECK,
                    profileSubView = ProfileSubView.NONE,
                    activeReport = report,
                    activeQrResult = null,
                )
            }
            recordHistory(report, report.summary)
        }
    }

    private fun recordHistory(report: AnalysisReport, rawText: String) {
        viewModelScope.launch {
            val entry = CheckHistoryRecord(
                id = report.id,
                kind = report.kind,
                riskLevel = report.riskLevel,
                score = report.score,
                headline = report.headline,
                summary = report.summary,
                snippet = rawText.replace("\n", " ").take(90),
                fullText = rawText.take(4000),
                analyzedAtUtc = report.analyzedAtUtc,
            )
            val snap = repo.saveCheckHistory(entry)
            _ui.update { it.copy(snapshot = snap) }
        }
    }

    fun saveActiveReportToVault() {
        val rep = _ui.value.activeReport ?: return
        val raw = _ui.value.checkInputText.ifBlank { rep.summary }
        // Classifier-first typing (fixes poster -> bill): only confident bills
        // with real items become receipts/bills; everything else stays OTHER/MESSAGE.
        val classification = DocumentClassifier.classify(raw)
        val docType = when {
            classification.kind == DetectedContentKind.BILL_OR_RECEIPT && classification.isConfident ->
                if ((rep.mathSummary?.items?.size ?: 0) > 0) DocType.RECEIPT else AutoFilingEngine.inferDocTypeFromText(raw, rep.kind)
            classification.kind == DetectedContentKind.TICKET -> DocType.TICKET
            classification.kind == DetectedContentKind.CONTRACT_OR_TERMS -> DocType.CONTRACT
            classification.kind == DetectedContentKind.EVENT_OR_POSTER -> DocType.OTHER
            classification.kind == DetectedContentKind.UNKNOWN -> DocType.OTHER
            rep.kind == CheckKind.BILL_MATH && (rep.mathSummary?.items?.isNotEmpty() == true) -> DocType.RECEIPT
            rep.kind == CheckKind.FINE_PRINT -> DocType.CONTRACT
            rep.kind == CheckKind.CARE -> DocType.OTHER
            else -> DocType.MESSAGE
        }
        val title = rep.mathSummary?.items?.firstOrNull()?.label ?: rep.headline
        val amount = rep.mathSummary?.expectedTotalMinor
        val now = Formatters.nowUtcIso()
        viewModelScope.launch {
            val snap = repo.saveDocument(
                DocumentRecord(
                    id = Formatters.newId(),
                    docType = docType,
                    title = title.take(70),
                    rawText = raw,
                    amountMinor = amount,
                    currency = rep.mathSummary?.currency ?: "INR",
                    createdAtUtc = now,
                    updatedAtUtc = now,
                )
            )
            _ui.update { it.copy(snapshot = snap) }
            showMessage("Saved cleanly into encrypted Vault.")
        }
    }

    private suspend fun saveScannedDocAndReport(text: String, titleHint: String, previewPath: String? = null) {
        val app = getApplication<Application>()
        val trust = _ui.value.snapshot?.trustLists ?: UserTrustLists()
        val rep = withContext(Dispatchers.Default) {
            UnifiedAnalyzer.analyze(
                rawText = text,
                preferredKind = null,
                isKnownThreatDomain = { NativeUrlFastGuard.isHostBlocked(app, it) },
                trustLists = trust,
            )
        }
        // Classifier-first typing for scanned files: never default posters to RECEIPT.
        val classification = DocumentClassifier.classify(text)
        val docType = when {
            classification.kind == DetectedContentKind.BILL_OR_RECEIPT && classification.isConfident -> {
                val inferred = AutoFilingEngine.inferDocTypeFromText(text, rep.kind)
                if (inferred == DocType.BILL || inferred == DocType.RECEIPT) inferred else DocType.RECEIPT
            }
            classification.kind == DetectedContentKind.TICKET -> DocType.TICKET
            classification.kind == DetectedContentKind.CONTRACT_OR_TERMS -> DocType.CONTRACT
            classification.kind == DetectedContentKind.EVENT_OR_POSTER -> DocType.OTHER
            classification.kind == DetectedContentKind.UNKNOWN -> DocType.OTHER
            rep.kind == CheckKind.BILL_MATH && (rep.mathSummary?.items?.isNotEmpty() == true) -> DocType.RECEIPT
            rep.kind == CheckKind.FINE_PRINT -> DocType.CONTRACT
            rep.kind == CheckKind.CARE -> DocType.OTHER
            else -> DocType.OTHER
        }
        val now = Formatters.nowUtcIso()
        val doc = DocumentRecord(
            id = Formatters.newId(),
            docType = docType,
            title = titleHint.ifBlank { rep.headline }.take(70),
            rawText = text,
            amountMinor = rep.mathSummary?.expectedTotalMinor,
            currency = rep.mathSummary?.currency ?: "INR",
            createdAtUtc = now,
            updatedAtUtc = now,
            previewPath = previewPath,
        )
        val deadlines = AutoFilingEngine.buildAutoDeadlines(rep, doc.id, _ui.value.snapshot?.deadlines.orEmpty(), text)
        val snap = repo.saveDocumentAndDeadlines(doc, deadlines)
        deadlines.forEach { DeadlineNotifier.schedule(app, it) }
        _ui.update { it.copy(snapshot = snap) }
        val kindLabel = DocumentClassifier.friendlyLabel(classification)
        val confLabel = DocumentClassifier.confidenceLabel(classification)
        showMessage(
            "Saved to Vault as $kindLabel ($confLabel)" +
                if (deadlines.isNotEmpty()) " (+${deadlines.size} Radar reminder)" else "" +
                if (classification.needsReview) " — please review the extracted text." else "."
        )
    }

    fun trackHintsToRadar() {
        val rep = _ui.value.activeReport ?: return
        val snap0 = _ui.value.snapshot ?: return
        val records = AutoFilingEngine.buildAutoDeadlines(rep, null, snap0.deadlines, _ui.value.checkInputText)
        if (records.isEmpty()) {
            showMessage("Those reminders are already tracked in Radar.")
            return
        }
        viewModelScope.launch {
            val snap = repo.saveDeadlines(records)
            records.forEach { DeadlineNotifier.schedule(getApplication(), it) }
            _ui.update { it.copy(snapshot = snap) }
            RadarAppWidgetProvider.requestRefresh(getApplication())
            showMessage("Added ${records.size} reminder${if (records.size == 1) "" else "s"} to Radar.")
        }
    }

    /**
     * Web-parity guided auto-file: dedupe vs Vault, scam-excluding decision,
     * then save doc + deadlines atomically with alarm scheduling.
     */
    private suspend fun maybeAutoFile(text: String, report: AnalysisReport) {
        val snap = _ui.value.snapshot ?: return
        if (AutoFilingEngine.hasMatchingDocument(snap.documents, text)) return
        val decision = AutoFilingEngine.shouldAutoFileAnalysis(text, report, loadCorrectionMemory())
        if (!decision.shouldSaveDocument && !decision.shouldTrackDeadlines) {
            // Honest feedback instead of silent/random behaviour: tell the user
            // WHY nothing was filed (poster / unknown / no bill lines).
            decision.reviewReason?.let { reason -> showMessage(reason) }
            return
        }
        var docId: String? = null
        var doc: DocumentRecord? = null
        if (decision.shouldSaveDocument) {
            doc = AutoFilingEngine.buildAutoVaultDocument(text, report, decision)
            docId = doc.id
        }
        val newDeadlines = if (decision.shouldTrackDeadlines) {
            AutoFilingEngine.buildAutoDeadlines(report, docId, snap.deadlines, text)
        } else emptyList()
        val updated = when {
            doc != null && newDeadlines.isNotEmpty() -> repo.saveDocumentAndDeadlines(doc, newDeadlines)
            doc != null -> repo.saveDocument(doc)
            newDeadlines.isNotEmpty() -> repo.saveDeadlines(newDeadlines)
            else -> return
        }
        newDeadlines.forEach { DeadlineNotifier.schedule(getApplication(), it) }
        _ui.update { it.copy(snapshot = updated) }
        if (newDeadlines.isNotEmpty()) RadarAppWidgetProvider.requestRefresh(getApplication())
        val parts = mutableListOf<String>()
        if (doc != null) parts += "1 Vault item"
        if (newDeadlines.isNotEmpty()) parts += "${newDeadlines.size} Radar reminder${if (newDeadlines.size == 1) "" else "s"}"
        showMessage("Auto-filed: ${parts.joinToString(" + ")}.")
    }

    fun saveDeadline(dl: DeadlineRecord) {
        viewModelScope.launch {
            val snap = repo.saveDeadline(dl)
            if (dl.status == DeadlineStatus.ACTIVE && dl.deletedAtUtc == null) {
                DeadlineNotifier.schedule(getApplication(), dl)
            } else {
                DeadlineNotifier.cancel(getApplication(), dl.id)
            }
            _ui.update { it.copy(snapshot = snap) }
            RadarAppWidgetProvider.requestRefresh(getApplication())
            showMessage("Reminder saved to Radar.")
        }
    }

    fun toggleDeadlineDone(dl: DeadlineRecord) {
        val next = if (dl.status == DeadlineStatus.DONE) DeadlineStatus.ACTIVE else DeadlineStatus.DONE
        viewModelScope.launch {
            val snap = repo.updateDeadlineStatus(dl.id, next)
            if (next == DeadlineStatus.ACTIVE) {
                DeadlineNotifier.schedule(getApplication(), dl.copy(status = next))
            } else {
                DeadlineNotifier.cancel(getApplication(), dl.id)
            }
            _ui.update { it.copy(snapshot = snap) }
            RadarAppWidgetProvider.requestRefresh(getApplication())
            showMessage(if (next == DeadlineStatus.DONE) "Marked \"${dl.title}\" done." else "Reopened \"${dl.title}\".")
        }
    }

    fun deleteDeadlines(ids: Set<String>? = null) {
        viewModelScope.launch {
            val (deletedIds, snap) = repo.softDeleteDeadlines(ids)
            deletedIds.forEach { DeadlineNotifier.cancel(getApplication(), it) }
            _ui.update { it.copy(snapshot = snap) }
            RadarAppWidgetProvider.requestRefresh(getApplication())
            if (deletedIds.isNotEmpty()) {
                showMessage("Removed ${deletedIds.size} reminder${if (deletedIds.size == 1) "" else "s"}", "Undo") {
                    viewModelScope.launch {
                        val restored = repo.restoreDeadlines(deletedIds)
                        restored.deadlines.filter { it.id in deletedIds && it.status == DeadlineStatus.ACTIVE }
                            .forEach { DeadlineNotifier.schedule(getApplication(), it) }
                        _ui.update { it.copy(snapshot = restored) }
                        RadarAppWidgetProvider.requestRefresh(getApplication())
                    }
                }
            }
        }
    }

    private fun loadCorrectionMemory(): app.checkfirst.shield.core.engines.CorrectionMemory {
        val prefs = getApplication<Application>().getSharedPreferences("checkfirst_corrections", android.content.Context.MODE_PRIVATE)
        return app.checkfirst.shield.core.engines.CorrectionMemory.fromJson(prefs.getString("counts_json", null))
    }

    private fun saveCorrectionMemory(mem: app.checkfirst.shield.core.engines.CorrectionMemory) {
        getApplication<Application>().getSharedPreferences("checkfirst_corrections", android.content.Context.MODE_PRIVATE)
            .edit()
            .putString("counts_json", mem.toJson())
            .apply()
    }

    fun clearLearnedCorrections() {
        getApplication<Application>().getSharedPreferences("checkfirst_corrections", android.content.Context.MODE_PRIVATE)
            .edit()
            .clear()
            .apply()
        showMessage("Learned merchant corrections cleared.")
    }

    fun saveDocument(doc: DocumentRecord) {
        val previous = _ui.value.snapshot?.documents?.firstOrNull { it.id == doc.id }
        viewModelScope.launch {
            if (previous != null && previous.docType != doc.docType) {
                val mem = loadCorrectionMemory()
                mem.recordCorrection(doc.merchant ?: doc.title, doc.docType)
                saveCorrectionMemory(mem)
            }
            val snap = repo.saveDocument(doc)
            _ui.update { it.copy(snapshot = snap) }
            showMessage("Document saved.")
        }
    }

    fun deleteDocuments(ids: Set<String>? = null) {
        val existing = _ui.value.snapshot?.documents.orEmpty()
        viewModelScope.launch {
            val (deletedIds, snap) = repo.softDeleteDocuments(ids)
            if (deletedIds.isNotEmpty()) {
                val mem = loadCorrectionMemory()
                var changed = false
                existing.filter { it.id in deletedIds && "auto-filed" in it.tags }.forEach { doc ->
                    mem.recordRejection(doc.merchant ?: doc.title, doc.docType)
                    changed = true
                }
                if (changed) saveCorrectionMemory(mem)
            }
            _ui.update { it.copy(snapshot = snap) }
            if (deletedIds.isNotEmpty()) {
                showMessage("Deleted ${deletedIds.size} Vault item${if (deletedIds.size == 1) "" else "s"}", "Undo") {
                    viewModelScope.launch {
                        val restored = repo.restoreDocuments(deletedIds)
                        _ui.update { it.copy(snapshot = restored) }
                    }
                }
            }
        }
    }

    fun clearCheckHistory(ids: Set<String>? = null) {
        viewModelScope.launch {
            val (deletedIds, snap) = repo.softDeleteCheckHistory(ids)
            _ui.update { it.copy(snapshot = snap) }
            if (deletedIds.isNotEmpty()) {
                showMessage("Check log cleared.", "Undo") {
                    viewModelScope.launch {
                        val restored = repo.restoreCheckHistory(deletedIds)
                        _ui.update { it.copy(snapshot = restored) }
                    }
                }
            }
        }
    }

    fun setVaultQuery(q: String) { _ui.update { it.copy(vaultQuery = q) } }

    fun recordVaultSearchQuery(raw: String) {
        val cleaned = raw.trim().take(48)
        if (cleaned.length < 2) return
        val updated = (listOf(cleaned) + _ui.value.vaultRecentQueries.filterNot { it.equals(cleaned, ignoreCase = true) }).take(5)
        _ui.update { it.copy(vaultRecentQueries = updated) }
        getApplication<Application>()
            .getSharedPreferences("checkfirst_ui_prefs", android.content.Context.MODE_PRIVATE)
            .edit()
            .putString("vault_recent_queries", updated.joinToString("\n"))
            .apply()
    }

    fun clearVaultRecentQueries() {
        _ui.update { it.copy(vaultRecentQueries = emptyList()) }
        getApplication<Application>()
            .getSharedPreferences("checkfirst_ui_prefs", android.content.Context.MODE_PRIVATE)
            .edit()
            .remove("vault_recent_queries")
            .apply()
    }
    fun setVaultFilter(f: DocType?) { _ui.update { it.copy(vaultFilter = f, vaultPinnedOnly = false) } }
    fun toggleVaultPinnedOnly() { _ui.update { it.copy(vaultPinnedOnly = !it.vaultPinnedOnly) } }

    fun addTrustRule(rawKey: String, kind: TrustRuleKind, onResult: ((Boolean) -> Unit)? = null) {
        viewModelScope.launch {
            val (added, snap) = repo.addTrustRule(rawKey, kind)
            if (added == null) {
                showMessage("Enter a valid domain (e.g. site.com) or UPI ID (name@bank).")
                onResult?.invoke(false)
                return@launch
            }
            _ui.update { it.copy(snapshot = snap) }
            showMessage(if (kind == TrustRuleKind.ALLOW) "Trusted \"$added\"" else "Blocked \"$added\" locally")
            onResult?.invoke(true)
        }
    }

    fun removeTrustRule(key: String, kind: TrustRuleKind) {
        viewModelScope.launch {
            val snap = repo.removeTrustRule(key, kind)
            _ui.update { it.copy(snapshot = snap) }
            showMessage("Removed \"$key\"")
        }
    }

    fun setNativeBooleanFlag(key: String, value: Boolean, msg: String) {
        val app = getApplication<Application>()
        NativeUrlFastGuard.prefs(app).edit().putBoolean(key, value).apply()
        if (key == NativeUrlFastGuard.KEY_SCREENSHOT_WATCHER) {
            if (value) ScreenshotWatcherWorker.schedulePeriodic(app) else ScreenshotWatcherWorker.cancelPeriodic(app)
            if (!value) NativeUrlFastGuard.prefs(app).edit()
                .remove(NativeUrlFastGuard.KEY_AUTO_QUEUE)
                .remove(NativeUrlFastGuard.KEY_AUTO_QUEUE_CORRUPT)
                .apply()
        }
        if (key == NativeUrlFastGuard.KEY_FEED_SYNC) {
            if (value) ThreatFeedSyncWorker.scheduleDaily(app) else ThreatFeedSyncWorker.cancel(app)
        }
        refreshNativeShield()
        showMessage(msg)
    }

    fun setAutoFileEnabled(enabled: Boolean) {
        viewModelScope.launch {
            val snap = repo.updatePreferences { it.copy(autoFileEnabled = enabled) }
            _ui.update { it.copy(snapshot = snap) }
            showMessage(if (enabled) "Auto-save to Vault On" else "Auto-save paused")
        }
    }

    fun setLargeTextEnabled(enabled: Boolean) {
        viewModelScope.launch {
            val snap = repo.updatePreferences { it.copy(largeTextEnabled = enabled) }
            _ui.update { it.copy(snapshot = snap) }
            showMessage(if (enabled) "Large Text (1.25×) On" else "Standard Text Size")
        }
    }

    fun setCustomFeedUrl(rawUrl: String) {
        val cleaned = rawUrl.trim()
        if (cleaned.isNotEmpty() && !cleaned.lowercase().startsWith("https://")) {
            showMessage("Threat feed URL must start with https://")
            return
        }
        val app = getApplication<Application>()
        NativeUrlFastGuard.prefs(app).edit().putString(NativeUrlFastGuard.KEY_FEED_URL, cleaned).apply()
        ThreatFeedSyncWorker.scheduleDaily(app)
        refreshNativeShield()
        showMessage(if (cleaned.isEmpty()) "Using offline verified seed list." else "Custom threat feed saved.")
    }

    fun sweepScreenshotsNow() {
        val app = getApplication<Application>()
        if (!ScreenshotWatcherWorker.hasMediaPermission(app)) {
            showMessage("Grant Photos/Media permission first to scan screenshots.")
            return
        }
        val workId = ScreenshotWatcherWorker.sweepNow(app)
        showMessage("Scanning recent screenshots offline...")
        viewModelScope.launch {
            withTimeoutOrNull(25_000L) {
                WorkManager.getInstance(app).getWorkInfoByIdFlow(workId)
                    .firstOrNull { it != null && it.state.isFinished }
            }
            drainNativeAutoCaptures()
        }
    }

    fun clearCorruptAutoQueue() {
        NativeUrlFastGuard.clearAutoCaptureQueue(getApplication())
        refreshNativeShield()
        showMessage("Cleared preserved capture queue.")
    }

    fun drainNativeAutoCaptures() {
        if (_ui.value.isLocked) return
        val app = getApplication<Application>()
        val autoFile = _ui.value.snapshot?.preferences?.autoFileEnabled ?: true
        viewModelScope.launch {
            if (autoFile) {
                val items = withContext(Dispatchers.IO) { NativeUrlFastGuard.drainAutoCaptureItems(app) }
                if (items.isEmpty()) return@launch
                items.forEach { item ->
                    if (item.kind == "screenshot_ocr") {
                        saveScannedDocAndReport(item.text, item.title)
                    } else {
                        val rep = withContext(Dispatchers.Default) {
                            UnifiedAnalyzer.analyze(
                                rawText = item.text,
                                preferredKind = CheckKind.SCAM,
                                isKnownThreatDomain = { NativeUrlFastGuard.isHostBlocked(app, it) },
                                trustLists = _ui.value.snapshot?.trustLists ?: UserTrustLists(),
                            )
                        }
                        maybeAutoFile(item.text, rep)
                        runAnalysis(item.text, CheckKind.SCAM)
                    }
                }
            } else {
                // Non-destructive peek + pop only the handled first item so remaining captures aren't lost.
                val first = withContext(Dispatchers.IO) {
                    NativeUrlFastGuard.peekAutoCaptureItems(app).firstOrNull()?.also {
                        NativeUrlFastGuard.popFirstAutoCaptureItem(app)
                    }
                } ?: return@launch
                runAnalysis(first.text, CheckKind.SCAM)
            }
        }
    }

    fun verifyPinAsync(pin: String, onResult: (Boolean) -> Unit) {
        val app = getApplication<Application>()
        val hash = lockedPrefs()?.pinHash
        viewModelScope.launch {
            val state0 = AuthRateLimiter.getState(app)
            if (state0.locked) {
                _ui.update {
                    it.copy(
                        pinLockoutRemainingMs = state0.remainingMs,
                        pinAttemptsLeft = 0,
                    )
                }
                showMessage(AuthRateLimiter.buildAttemptFailureMessage("Incorrect PIN.", state0))
                onResult(false)
                return@launch
            }
            val ok = withContext(Dispatchers.Default) { VaultBackupCrypto.verifyPin(pin, hash) }
            if (ok) {
                AuthRateLimiter.reset(app)
                completeUnlock()
            } else {
                val state = AuthRateLimiter.recordFailedAttempt(app)
                _ui.update {
                    it.copy(
                        pinLockoutRemainingMs = state.remainingMs,
                        pinAttemptsLeft = state.remainingAttempts,
                    )
                }
                showMessage(AuthRateLimiter.buildAttemptFailureMessage("Incorrect PIN.", state))
            }
            onResult(ok)
        }
    }

    fun unlockWithBiometric() {
        // Crypto-bound proof (residual F5): a bare authentication callback is
        // NOT enough — MainActivity must have minted a one-time proof from the
        // authenticated CryptoObject cipher (STRONG-only Keystore key). The
        // proof is consumed exactly once, here.
        if (!BiometricUnlockKey.consumeProof()) return
        val prefs = lockedPrefs() ?: return
        if (prefs.pinHash.isNullOrBlank() || !prefs.biometricEnabled) return
        AuthRateLimiter.reset(getApplication())
        viewModelScope.launch { completeUnlock() }
    }

    /** Clears any pending biometric proof (prompt cancel/error paths). */
    fun clearBiometricProof() {
        BiometricUnlockKey.clearProof()
    }

    fun appendDictatedText(transcript: String) {
        val clean = transcript.trim()
        if (clean.isEmpty()) return
        val cur = _ui.value.checkInputText
        _ui.update { it.copy(checkInputText = if (cur.isBlank()) clean else "$cur\n$clean", isDictating = false) }
    }

    fun setDictating(active: Boolean) {
        _ui.update { it.copy(isDictating = active) }
    }

    fun setAppPin(pin: String?) {
        if (pin != null && pin.length < 4) {
            showMessage("Enter at least 4 digits for App PIN.")
            return
        }
        viewModelScope.launch {
            val newHash = pin?.let { raw ->
                withContext(Dispatchers.Default) { VaultBackupCrypto.hashPin(raw) }
            }
            val snap = repo.updatePreferences { it.copy(pinHash = newHash) }
            _ui.update { it.copy(snapshot = snap) }
            RadarAppWidgetProvider.requestRefresh(getApplication())
            showMessage(if (newHash != null) "App PIN Lock enabled." else "App PIN Lock removed.")
        }
    }

    fun setBiometricEnabled(enabled: Boolean) {
        viewModelScope.launch {
            val snap = repo.updatePreferences { it.copy(biometricEnabled = enabled) }
            _ui.update { it.copy(snapshot = snap) }
            showMessage(if (enabled) "Fingerprint / Face unlock On" else "Biometric unlock Off")
        }
    }

    fun setTransientBackupPassphrase(passphrase: String) {
        transientBackupPassphrase.fill('\u0000')
        transientBackupPassphrase = passphrase.toCharArray()
    }

    fun exportBackupToUri(uri: Uri, selectedIds: Set<String>? = null) {
        val passphrase = transientBackupPassphrase
        transientBackupPassphrase = CharArray(0)
        val app = getApplication<Application>()
        viewModelScope.launch {
            runCatching {
                val payload = withContext(Dispatchers.Default) {
                    val raw = repo.exportSnapshotJson(selectedIds)
                    VaultBackupCrypto.encryptBackupJson(raw, passphrase)
                }
                withContext(Dispatchers.IO) {
                    app.contentResolver.openOutputStream(uri)?.use { stream ->
                        stream.write(payload.toByteArray(Charsets.UTF_8))
                    } ?: error("Could not open destination file for writing.")
                }
            }.onSuccess {
                showMessage("Encrypted .vaultbak exported cleanly.")
            }.onFailure { err ->
                passphrase.fill('\u0000')
                showMessage(err.message ?: "Backup export failed.")
            }
        }
    }

    fun resetCorruptVault() {
        viewModelScope.launch {
            runCatching { repo.resetVaultStorage() }
                .onSuccess { snap ->
                    _ui.update { it.copy(snapshot = snap, storageError = null, isLocked = false) }
                    showMessage("Vault reset to a clean encrypted state.")
                }
                .onFailure { err ->
                    showMessage(err.message ?: "Vault reset failed.")
                }
        }
    }

    fun restoreBackupFromUri(uri: Uri) {
        val passphrase = transientBackupPassphrase
        transientBackupPassphrase = CharArray(0)
        val app = getApplication<Application>()
        viewModelScope.launch {
            runCatching {
                val packageJson = withContext(Dispatchers.IO) {
                    val maxBackupBytes = 25 * 1024 * 1024
                    app.contentResolver.openInputStream(uri)?.use { stream ->
                        val out = java.io.ByteArrayOutputStream()
                        val buf = ByteArray(8192)
                        while (true) {
                            val n = stream.read(buf)
                            if (n < 0) break
                            check(out.size() + n <= maxBackupBytes) { "Backup file exceeds 25 MB limit." }
                            out.write(buf, 0, n)
                        }
                        String(out.toByteArray(), Charsets.UTF_8)
                    } ?: error("Could not open selected backup file.")
                }
                val plain = withContext(Dispatchers.Default) {
                    VaultBackupCrypto.decryptBackupJson(packageJson, passphrase)
                }
                val fileName = MediaAndApkBridge.resolveDisplayName(app, uri)
                repo.previewSnapshotJson(fileName, plain) to plain
            }.onSuccess { (preview, plain) ->
                passphrase.fill('\u0000')
                pendingRestorePayload = plain
                _ui.update { it.copy(pendingRestorePreview = preview) }
            }.onFailure { err ->
                passphrase.fill('\u0000')
                pendingRestorePayload = null
                DiagnosticLog.record(
                    DiagnosticCategory.BACKUP_FAILED,
                    "restore_failed",
                )
                showMessage(err.message ?: "Incorrect passphrase or invalid backup file.")
            }
        }
    }

    fun confirmPendingRestore() {
        val preview = _ui.value.pendingRestorePreview ?: return
        val rawPayload = pendingRestorePayload ?: return
        pendingRestorePayload = null
        _ui.update { it.copy(pendingRestorePreview = null) }
        viewModelScope.launch {
            runCatching {
                repo.restoreFromSnapshotJson(rawPayload)
            }.onSuccess { snap ->
                _ui.update { it.copy(snapshot = snap, storageError = null, isLocked = false) }
                RadarAppWidgetProvider.requestRefresh(getApplication())
                showMessage("Encrypted Vault restored (${preview.documentCount} docs, ${preview.deadlineCount} deadlines).")
            }.onFailure { err ->
                DiagnosticLog.record(DiagnosticCategory.BACKUP_FAILED, "restore_commit_failed")
                showMessage(err.message ?: "Could not apply restored backup.")
            }
        }
    }

    fun dismissPendingRestore() {
        pendingRestorePayload = null
        _ui.update { it.copy(pendingRestorePreview = null) }
    }

    fun shareCacheFile(fileName: String, mimeType: String, content: String) {
        viewModelScope.launch {
            MediaAndApkBridge.shareCacheFile(getApplication(), fileName, mimeType, content)
        }
    }

    fun handleIncomingIntent(intent: Intent?) {
        if (intent == null) return
        if (!_ui.value.ready || _ui.value.isLocked) {
            pendingIncomingIntent = Intent(intent)
            return
        }
        val gatekeeperToken = intent.getStringExtra(NativeUrlFastGuard.EXTRA_FROM_GATEKEEPER)
        val fromGatekeeper = NativeUrlFastGuard.consumeGatekeeperNonce(gatekeeperToken)
        when (intent.action) {
            Intent.ACTION_VIEW -> {
                val data = intent.data ?: return
                if (data.scheme == "checkfirst" && data.host == "action") {
                    // External deep links are navigation hints only (audit P3-12):
                    // never route into Vault, and never while locked (deferred above).
                    when (data.getQueryParameter("tab")) {
                        "radar" -> selectTab(MainTab.RADAR)
                        "guard", "shield" -> selectTab(MainTab.GUARD)
                        else -> selectTab(MainTab.CHECK)
                    }
                    when (data.getQueryParameter("tool")) {
                        "qr" -> setQrScannerVisible(true)
                        "doc" -> _ui.update { it.copy(pendingShortcutDocPicker = true) }
                        "paste" -> showMessage("Tap Paste Clip to inspect clipboard text.")
                    }
                    return
                }
                val mime = intent.type.orEmpty()
                if (mime == "application/vnd.android.package-archive") {
                    inspectPickedApkUri(data)
                } else {
                    runAnalysis(data.toString(), CheckKind.SCAM, fromGatekeeper = fromGatekeeper, allowAutoFile = false)
                }
            }
            Intent.ACTION_SEND -> {
                val mime = intent.type.orEmpty()
                val text = intent.getStringExtra(Intent.EXTRA_TEXT)
                if (!text.isNullOrBlank()) {
                    runAnalysis(text, null, allowAutoFile = false)
                    return
                }
                val streamUri = if (Build.VERSION.SDK_INT >= 33) {
                    intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_STREAM)
                } ?: return
                if (mime == "application/vnd.android.package-archive") inspectPickedApkUri(streamUri)
                else inspectPickedFileUri(streamUri, saveIntoVault = false, allowAutoFile = false)
            }
            Intent.ACTION_PROCESS_TEXT -> {
                val sel = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
                if (!sel.isNullOrBlank()) runAnalysis(sel, null, allowAutoFile = false)
            }
        }
    }
}

/** Pure auto-relock policy (residual F4, unit-tested): relock only when a PIN
 *  exists, the app is currently unlocked, and the backgrounded grace expired. */
internal fun shouldRelock(
    backgroundedAtMs: Long,
    nowMs: Long,
    graceMs: Long,
    hasPin: Boolean,
    alreadyLocked: Boolean,
): Boolean {
    if (backgroundedAtMs <= 0L || alreadyLocked || !hasPin) return false
    return nowMs - backgroundedAtMs >= graceMs
}
