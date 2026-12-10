package app.checkfirst.shield.ui.state

import android.app.Application
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.work.WorkInfo
import androidx.work.WorkManager
import app.checkfirst.shield.core.crypto.VaultBackupCrypto
import app.checkfirst.shield.core.domain.AnalysisReport
import app.checkfirst.shield.core.domain.CheckHistoryRecord
import app.checkfirst.shield.core.domain.CheckKind
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DeadlineStatus
import app.checkfirst.shield.core.domain.DocType
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.domain.ExtractedDeadlineHint
import app.checkfirst.shield.core.domain.QrInspectionResult
import app.checkfirst.shield.core.domain.ThemeId
import app.checkfirst.shield.core.domain.UserTrustLists
import app.checkfirst.shield.core.engines.QrGuard
import app.checkfirst.shield.core.engines.TrustRuleKind
import app.checkfirst.shield.core.engines.UnifiedAnalyzer
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.data.CheckFirstRepository
import app.checkfirst.shield.data.VaultSnapshot
import app.checkfirst.shield.data.VaultStorageException
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.native.NativeShieldSnapshot
import app.checkfirst.shield.native.NativeUrlFastGuard
import app.checkfirst.shield.native.ScreenshotWatcherWorker
import app.checkfirst.shield.native.ThreatFeedSyncWorker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

enum class MainTab { CHECK, RADAR, GUARD, VAULT }
enum class ProfileSubView { NONE, OVERVIEW, PERMISSIONS, BACKUPS }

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
    val snackbar: SnackbarRequest? = null,
)

class CheckFirstViewModel(application: Application) : AndroidViewModel(application) {
    private val repo = CheckFirstRepository.getInstance(application)
    private val _ui = MutableStateFlow(CheckFirstUiState())
    val ui: StateFlow<CheckFirstUiState> = _ui.asStateFlow()

    private var pendingIncomingIntent: Intent? = null
    private var transientBackupPassphrase: String = ""

    init {
        viewModelScope.launch {
            try {
                val snap = repo.loadOrInit()
                val native = withContext(Dispatchers.IO) { MediaAndApkBridge.readShieldSnapshot(application) }
                val locked = !snap.preferences.pinHash.isNullOrBlank()
                _ui.update {
                    it.copy(
                        ready = true,
                        storageError = null,
                        snapshot = snap,
                        isLocked = locked,
                        showOnboarding = !snap.preferences.onboardingDone,
                        nativeShield = native,
                    )
                }
                if (!locked) {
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
        drainNativeAutoCaptures()
        val deferred = pendingIncomingIntent
        pendingIncomingIntent = null
        if (deferred != null) handleIncomingIntent(deferred)
    }

    fun selectTab(tab: MainTab) {
        _ui.update { it.copy(activeTab = tab, profileSubView = ProfileSubView.NONE) }
        if (tab == MainTab.GUARD) refreshNativeShield()
    }

    fun refreshNativeShield() {
        viewModelScope.launch(Dispatchers.IO) {
            val native = MediaAndApkBridge.readShieldSnapshot(getApplication())
            _ui.update { it.copy(nativeShield = native) }
        }
    }

    fun showMessage(msg: String, undoLabel: String? = null, onUndo: (() -> Unit)? = null) {
        _ui.update { it.copy(snackbar = SnackbarRequest(message = msg, undoLabel = undoLabel, onUndo = onUndo)) }
    }

    fun clearSnackbar() {
        _ui.update { it.copy(snackbar = null) }
    }

    fun setProfileSheetVisible(open: Boolean) {
        _ui.update { it.copy(showProfileSheet = open) }
    }

    fun setThemeSheetVisible(open: Boolean) {
        _ui.update { it.copy(showThemeSheet = open) }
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
        viewModelScope.launch {
            val updated = repo.updatePreferences { it.copy(themeId = themeId) }
            _ui.update { it.copy(snapshot = updated, showThemeSheet = false) }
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

    fun runAnalysis(rawText: String = _ui.value.checkInputText, mode: CheckKind? = _ui.value.preferredMode, fromGatekeeper: Boolean = false) {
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
            _ui.update {
                it.copy(
                    activeTab = MainTab.CHECK,
                    profileSubView = ProfileSubView.NONE,
                    checkInputText = trimmed,
                    activeReport = report,
                    activeQrResult = null,
                    isGatekeeperInterrupt = fromGatekeeper,
                )
            }
            recordHistory(report, trimmed)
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

    fun inspectPickedFileUri(uri: Uri, saveIntoVault: Boolean = false) {
        val app = getApplication<Application>()
        viewModelScope.launch {
            _ui.update { it.copy(isProcessingMedia = true, processingLabel = "Running on-device ML Kit OCR...") }
            val (name, extracted) = MediaAndApkBridge.extractTextFromFileUri(app, uri)
            _ui.update { it.copy(isProcessingMedia = false, processingLabel = "") }
            if (extracted.isBlank()) {
                showMessage("No readable text found in \"$name\". Try a sharper image.")
                return@launch
            }
            if (saveIntoVault) {
                saveScannedDocAndReport(extracted, titleHint = name.substringBeforeLast('.'))
            } else {
                runAnalysis(extracted, _ui.value.preferredMode)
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
        val docType = when (rep.kind) {
            CheckKind.BILL_MATH -> if ((rep.mathSummary?.items?.size ?: 0) > 0) DocType.RECEIPT else DocType.BILL
            CheckKind.FINE_PRINT -> DocType.CONTRACT
            CheckKind.CARE -> DocType.OTHER
            CheckKind.SCAM -> DocType.MESSAGE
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

    private fun ExtractedDeadlineHint.toDeadlineRecord(nowUtc: String): DeadlineRecord = DeadlineRecord(
        id = Formatters.newId(),
        deadlineType = deadlineType,
        title = title,
        merchant = merchant,
        amountMinor = amountMinor,
        currency = currency,
        billingCycle = billingCycle,
        dueAtUtc = dueAtUtc,
        createdAtUtc = nowUtc,
        updatedAtUtc = nowUtc,
    )

    private suspend fun saveScannedDocAndReport(text: String, titleHint: String) {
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
        val docType = when (rep.kind) {
            CheckKind.BILL_MATH -> DocType.BILL
            CheckKind.FINE_PRINT -> DocType.CONTRACT
            else -> DocType.RECEIPT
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
        )
        val deadlines = rep.deadlineHints.map { it.toDeadlineRecord(now) }
        val snap = repo.saveDocumentAndDeadlines(doc, deadlines)
        _ui.update { it.copy(snapshot = snap) }
        showMessage("Extracted & saved to Vault${if (deadlines.isNotEmpty()) " (+${deadlines.size} Radar reminder)" else ""}.")
    }

    fun trackHintsToRadar() {
        val rep = _ui.value.activeReport ?: return
        if (rep.deadlineHints.isEmpty()) return
        val now = Formatters.nowUtcIso()
        val records = rep.deadlineHints.map { it.toDeadlineRecord(now) }
        viewModelScope.launch {
            val snap = repo.saveDeadlines(records)
            _ui.update { it.copy(snapshot = snap) }
            showMessage("Added ${records.size} reminder${if (records.size == 1) "" else "s"} to Radar.")
        }
    }

    fun saveDeadline(dl: DeadlineRecord) {
        viewModelScope.launch {
            val snap = repo.saveDeadline(dl)
            _ui.update { it.copy(snapshot = snap) }
            showMessage("Reminder saved to Radar.")
        }
    }

    fun toggleDeadlineDone(dl: DeadlineRecord) {
        val next = if (dl.status == DeadlineStatus.DONE) DeadlineStatus.ACTIVE else DeadlineStatus.DONE
        viewModelScope.launch {
            val snap = repo.updateDeadlineStatus(dl.id, next)
            _ui.update { it.copy(snapshot = snap) }
            showMessage(if (next == DeadlineStatus.DONE) "Marked \"${dl.title}\" done." else "Reopened \"${dl.title}\".")
        }
    }

    fun deleteDeadlines(ids: Set<String>? = null) {
        viewModelScope.launch {
            val (deletedIds, snap) = repo.softDeleteDeadlines(ids)
            _ui.update { it.copy(snapshot = snap) }
            if (deletedIds.isNotEmpty()) {
                showMessage("Removed ${deletedIds.size} reminder${if (deletedIds.size == 1) "" else "s"}", "Undo") {
                    viewModelScope.launch {
                        val restored = repo.restoreDeadlines(deletedIds)
                        _ui.update { it.copy(snapshot = restored) }
                    }
                }
            }
        }
    }

    fun saveDocument(doc: DocumentRecord) {
        viewModelScope.launch {
            val snap = repo.saveDocument(doc)
            _ui.update { it.copy(snapshot = snap) }
            showMessage("Document saved.")
        }
    }

    fun deleteDocuments(ids: Set<String>? = null) {
        viewModelScope.launch {
            val (deletedIds, snap) = repo.softDeleteDocuments(ids)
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

    fun drainNativeAutoCaptures() {
        if (_ui.value.isLocked) return
        val app = getApplication<Application>()
        val autoFile = _ui.value.snapshot?.preferences?.autoFileEnabled ?: true
        viewModelScope.launch {
            val items = withContext(Dispatchers.IO) { NativeUrlFastGuard.drainAutoCaptureItems(app) }
            if (items.isEmpty()) return@launch
            if (autoFile) {
                items.forEach { item ->
                    if (item.kind == "screenshot_ocr") {
                        saveScannedDocAndReport(item.text, item.title)
                    } else {
                        runAnalysis(item.text, CheckKind.SCAM)
                    }
                }
            } else {
                items.firstOrNull()?.let { runAnalysis(it.text, CheckKind.SCAM) }
            }
        }
    }

    fun verifyPinAsync(pin: String, onResult: (Boolean) -> Unit) {
        val hash = _ui.value.snapshot?.preferences?.pinHash
        viewModelScope.launch {
            val ok = withContext(Dispatchers.Default) { VaultBackupCrypto.verifyPin(pin, hash) }
            if (ok) {
                _ui.update { it.copy(isLocked = false) }
                onUnlockedSideEffects()
            }
            onResult(ok)
        }
    }

    fun unlockWithBiometric() {
        _ui.update { it.copy(isLocked = false) }
        onUnlockedSideEffects()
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
        transientBackupPassphrase = passphrase
    }

    fun exportBackupToUri(uri: Uri, selectedIds: Set<String>? = null) {
        val passphrase = transientBackupPassphrase
        transientBackupPassphrase = ""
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
                showMessage(err.message ?: "Backup export failed.")
            }
        }
    }

    fun restoreBackupFromUri(uri: Uri) {
        val passphrase = transientBackupPassphrase
        transientBackupPassphrase = ""
        val app = getApplication<Application>()
        viewModelScope.launch {
            runCatching {
                val packageJson = withContext(Dispatchers.IO) {
                    app.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
                        ?: error("Could not open selected backup file.")
                }
                val plain = withContext(Dispatchers.Default) {
                    VaultBackupCrypto.decryptBackupJson(packageJson, passphrase)
                }
                repo.restoreFromSnapshotJson(plain)
            }.onSuccess { snap ->
                _ui.update { it.copy(snapshot = snap) }
                showMessage("Encrypted Vault restored cleanly.")
            }.onFailure { err ->
                showMessage(err.message ?: "Incorrect passphrase or invalid backup file.")
            }
        }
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
                    when (data.getQueryParameter("tab")) {
                        "radar" -> selectTab(MainTab.RADAR)
                        "guard", "shield" -> selectTab(MainTab.GUARD)
                        "vault" -> selectTab(MainTab.VAULT)
                        else -> selectTab(MainTab.CHECK)
                    }
                    when (data.getQueryParameter("tool")) {
                        "qr" -> setQrScannerVisible(true)
                        "paste" -> showMessage("Tap Paste Clip to inspect clipboard text.")
                    }
                    return
                }
                val mime = intent.type.orEmpty()
                if (mime == "application/vnd.android.package-archive") {
                    inspectPickedApkUri(data)
                } else {
                    runAnalysis(data.toString(), CheckKind.SCAM, fromGatekeeper = fromGatekeeper)
                }
            }
            Intent.ACTION_SEND -> {
                val mime = intent.type.orEmpty()
                val text = intent.getStringExtra(Intent.EXTRA_TEXT)
                if (!text.isNullOrBlank()) {
                    runAnalysis(text, null)
                    return
                }
                val streamUri = if (Build.VERSION.SDK_INT >= 33) {
                    intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_STREAM)
                } ?: return
                if (mime == "application/vnd.android.package-archive") inspectPickedApkUri(streamUri)
                else inspectPickedFileUri(streamUri, saveIntoVault = false)
            }
            Intent.ACTION_PROCESS_TEXT -> {
                val sel = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()
                if (!sel.isNullOrBlank()) runAnalysis(sel, null)
            }
        }
    }
}
