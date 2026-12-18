package app.checkfirst.shield.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import app.checkfirst.shield.core.domain.AppPreferences
import app.checkfirst.shield.core.domain.BillingCycle
import app.checkfirst.shield.core.domain.CheckHistoryRecord
import app.checkfirst.shield.core.domain.CheckKind
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DeadlineStatus
import app.checkfirst.shield.core.domain.DeadlineType
import app.checkfirst.shield.core.domain.DocType
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.domain.RiskLevel
import app.checkfirst.shield.core.domain.ThemeId
import app.checkfirst.shield.core.domain.UserTrustLists
import app.checkfirst.shield.core.engines.TrustRuleKind
import app.checkfirst.shield.core.engines.UserTrustList
import app.checkfirst.shield.core.utils.DiagnosticCategory
import app.checkfirst.shield.core.utils.DiagnosticLog
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.native.NativeUrlFastGuard
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class VaultStorageException(message: String, cause: Throwable? = null) : RuntimeException(message, cause)

class VaultDatabaseHelper(context: Context) : SQLiteOpenHelper(context, "checkfirst_vault.db", null, 1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS snapshots (id TEXT PRIMARY KEY, payload TEXT NOT NULL)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    fun readSnapshot(): String? {
        readableDatabase.rawQuery("SELECT payload FROM snapshots WHERE id = 'primary_v2'", null).use { c ->
            return if (c.moveToFirst()) c.getString(0) else null
        }
    }

    fun writeSnapshot(payload: String) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.insertWithOnConflict(
                "snapshots",
                null,
                ContentValues().apply {
                    put("id", "primary_v2")
                    put("payload", payload)
                },
                SQLiteDatabase.CONFLICT_REPLACE,
            )
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }
}

/**
 * Shared Keystore AES-GCM envelope (vault snapshot + auto-capture queue).
 * `internal` so [app.checkfirst.shield.native.NativeUrlFastGuard] can seal
 * queued OCR/notification text at rest (audit P1-3) with the same guarantees:
 * encryption failure throws — callers must fail closed, never store plaintext.
 */
internal object KeystoreEnvelope {
    private const val ALIAS = "checkfirst_device_vault_aes_v1"
    private const val PREFIX = "CF_KSTORE_v1:"

    private fun getOrCreateKey(): SecretKey = runCatching {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey) ?: run {
            val kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
            kg.init(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build()
            )
            kg.generateKey()
        }
    }.getOrElse { err ->
        throw VaultStorageException("Android Keystore unavailable; refusing unencrypted Vault write.", err)
    }

    fun seal(plain: String): String {
        val key = getOrCreateKey()
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key)
            val iv = cipher.iv
            val enc = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
            "$PREFIX${Base64.encodeToString(iv, Base64.NO_WRAP)}:${Base64.encodeToString(enc, Base64.NO_WRAP)}"
        } catch (err: Exception) {
            throw VaultStorageException("Failed to seal Vault snapshot with Android Keystore.", err)
        }
    }

    fun isSealed(payload: String): Boolean = payload.startsWith(PREFIX)

    /**
     * Fail-closed unseal (residual F6): unprefixed payloads are NEVER accepted
     * here — legacy plaintext migration lives only in [CheckFirstRepository]
     * (explicit parse + immediate re-seal on first load), not as a general
     * trust boundary bypass.
     */
    fun unseal(payload: String): String {
        if (!payload.startsWith(PREFIX)) {
            throw VaultStorageException("Vault payload is not Keystore-sealed; refusing plaintext trust.")
        }
        val parts = payload.removePrefix(PREFIX).split(":")
        if (parts.size != 2) throw VaultStorageException("Corrupt encrypted Vault header.")
        val key = getOrCreateKey()
        return try {
            val iv = Base64.decode(parts[0], Base64.NO_WRAP)
            val enc = Base64.decode(parts[1], Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
            String(cipher.doFinal(enc), Charsets.UTF_8)
        } catch (err: Exception) {
            throw VaultStorageException("Failed to decrypt Vault data from Android Keystore.", err)
        }
    }
}

data class VaultSnapshot(
    val documents: List<DocumentRecord>,
    val deadlines: List<DeadlineRecord>,
    val checkHistory: List<CheckHistoryRecord>,
    val preferences: AppPreferences,
    val trustLists: UserTrustLists,
)

data class BackupRestorePreview(
    val fileName: String,
    val documentCount: Int,
    val deadlineCount: Int,
    val historyCount: Int,
    val trustRuleCount: Int,
    val hasPinInBackup: Boolean,
    val skippedCount: Int = 0,
)

class CheckFirstRepository private constructor(private val appContext: Context) {
    private val db = VaultDatabaseHelper(appContext)
    private val uiTransferPrefs by lazy {
        appContext.getSharedPreferences("checkfirst_ui_prefs", Context.MODE_PRIVATE)
    }
    private val mutex = Mutex()
    private val _state = MutableStateFlow<VaultSnapshot?>(null)
    val state: StateFlow<VaultSnapshot?> = _state.asStateFlow()

    companion object {
        @Volatile
        private var instance: CheckFirstRepository? = null

        fun getInstance(context: Context): CheckFirstRepository {
            return instance ?: synchronized(this) {
                instance ?: CheckFirstRepository(context.applicationContext).also { instance = it }
            }
        }
    }

    suspend fun loadOrInit(): VaultSnapshot = withContext(Dispatchers.IO) {
        mutex.withLock {
            loadOrInitLocked()
        }
    }

    /** Drops the decrypted in-memory snapshot (relock / locked-at-init). Next load re-reads disk. */
    fun evictInMemorySnapshot() {
        _state.value = null
    }

    /** Explicit user-confirmed recovery reset when stored vault is corrupt/undecryptable. */
    suspend fun resetVaultStorage(): VaultSnapshot = withContext(Dispatchers.IO) {
        mutex.withLock {
            val seed = buildSeedSnapshot()
            saveSnapshotInternal(seed)
            pruneOrphanPreviewFiles(seed.documents)
            NativeUrlFastGuard.syncTrustDomains(appContext, seed.trustLists.allowlist, seed.trustLists.blocklist)
            _state.value = seed
            seed
        }
    }

    private fun loadOrInitLocked(): VaultSnapshot {
        val raw = db.readSnapshot()
        val loaded = if (raw == null) {
            buildSeedSnapshot().also { saveSnapshotInternal(it) }
        } else if (!KeystoreEnvelope.isSealed(raw)) {
            // One-time legacy plaintext migration (residual F6): parse the old
            // snapshot, then IMMEDIATELY re-seal it — plaintext never survives
            // this load, and unparseable legacy data fails closed (no reseed).
            val (migrated, skipped) = try {
                parseSnapshotJsonWithStats(raw)
            } catch (err: Exception) {
                throw VaultStorageException("Legacy plaintext Vault snapshot could not be parsed; refusing to reseed.", err)
            }
            if (skipped > 0) {
                DiagnosticLog.record(DiagnosticCategory.SNAPSHOT_RECORD_SKIPPED, "load_skipped_${skipped.coerceAtMost(99)}")
            }
            migrated.also { saveSnapshotInternal(it) }
        } else {
            val plain = KeystoreEnvelope.unseal(raw)
            val (parsed, skipped) = try {
                parseSnapshotJsonWithStats(plain)
            } catch (err: Exception) {
                throw VaultStorageException("Vault snapshot data could not be parsed cleanly.", err)
            }
            if (skipped > 0) {
                DiagnosticLog.record(DiagnosticCategory.SNAPSHOT_RECORD_SKIPPED, "load_skipped_${skipped.coerceAtMost(99)}")
            }
            parsed
        }
        NativeUrlFastGuard.syncTrustDomains(appContext, loaded.trustLists.allowlist, loaded.trustLists.blocklist)
        pruneOrphanPreviewFiles(loaded.documents)
        _state.value = loaded
        return loaded
    }

    private suspend fun mutate(transform: (VaultSnapshot) -> VaultSnapshot): VaultSnapshot = withContext(Dispatchers.IO) {
        mutex.withLock {
            val current = _state.value ?: loadOrInitLocked()
            val updated = transform(current)
            saveSnapshotInternal(updated, syncPrefs = (updated.preferences != current.preferences))
            if (updated.trustLists != current.trustLists) {
                NativeUrlFastGuard.syncTrustDomains(appContext, updated.trustLists.allowlist, updated.trustLists.blocklist)
            }
            _state.value = updated
            updated
        }
    }

    private fun saveSnapshotInternal(snap: VaultSnapshot, syncPrefs: Boolean = true) {
        val json = serializeSnapshotJson(snap)
        db.writeSnapshot(KeystoreEnvelope.seal(json))
        if (syncPrefs) syncNonSecretTransferPrefs(snap.preferences)
    }

    private fun pruneOrphanPreviewFiles(docs: List<DocumentRecord>) {
        runCatching {
            val dir = File(appContext.cacheDir, "previews")
            if (!dir.isDirectory) return
            // G2: keep previews for trashed docs until permanently purged.
            val keepPaths = docs.asSequence()
                .mapNotNull { it.previewPath }
                .toHashSet()
            dir.listFiles()?.forEach { f ->
                if (f.isFile && f.absolutePath !in keepPaths) {
                    runCatching { f.delete() }
                }
            }
        }
    }

    /**
     * Non-secret UI preferences mirrored for Android device-to-device transfer
     * (U3: `data_extraction_rules.xml` includes ONLY this file; never PIN/keys).
     */
    private fun syncNonSecretTransferPrefs(prefs: AppPreferences) {
        uiTransferPrefs
            .edit()
            .putString("theme_id", prefs.themeId.wireId)
            .putBoolean("auto_file_enabled", prefs.autoFileEnabled)
            .putBoolean("large_text_enabled", prefs.largeTextEnabled)
            .apply()
    }

    suspend fun updatePreferences(transform: (AppPreferences) -> AppPreferences): VaultSnapshot =
        mutate { it.copy(preferences = transform(it.preferences)) }

    suspend fun saveDocument(doc: DocumentRecord): VaultSnapshot = mutate { snap ->
        val filtered = snap.documents.filterNot { it.id == doc.id }
        snap.copy(documents = listOf(doc) + filtered)
    }

    suspend fun softDeleteDocuments(ids: Set<String>? = null): Pair<List<String>, VaultSnapshot> {
        val now = Formatters.nowUtcIso()
        val deletedIds = mutableListOf<String>()
        val updated = mutate { snap ->
            snap.copy(
                documents = snap.documents.map { d ->
                    if (d.deletedAtUtc == null && (ids == null || d.id in ids)) {
                        deletedIds.add(d.id)
                        d.copy(deletedAtUtc = now, updatedAtUtc = now)
                    } else d
                }
            )
        }
        return deletedIds to updated
    }

    suspend fun restoreDocuments(ids: List<String>): VaultSnapshot = mutate { snap ->
        val set = ids.toSet()
        snap.copy(documents = snap.documents.map { d -> if (d.id in set) d.copy(deletedAtUtc = null) else d })
    }

    suspend fun saveDeadline(dl: DeadlineRecord): VaultSnapshot = mutate { snap ->
        val filtered = snap.deadlines.filterNot { it.id == dl.id }
        snap.copy(deadlines = listOf(dl) + filtered)
    }

    suspend fun saveDeadlines(items: List<DeadlineRecord>): VaultSnapshot {
        if (items.isEmpty()) return _state.value ?: loadOrInit()
        return mutate { snap ->
            val newIds = items.mapTo(hashSetOf()) { it.id }
            val kept = snap.deadlines.filterNot { it.id in newIds }
            snap.copy(deadlines = items + kept)
        }
    }

    suspend fun saveDocumentAndDeadlines(doc: DocumentRecord, items: List<DeadlineRecord>): VaultSnapshot = mutate { snap ->
        val filteredDocs = snap.documents.filterNot { it.id == doc.id }
        val newIds = items.mapTo(hashSetOf()) { it.id }
        val filteredDeadlines = snap.deadlines.filterNot { it.id in newIds }
        snap.copy(
            documents = listOf(doc) + filteredDocs,
            deadlines = items + filteredDeadlines,
        )
    }

    suspend fun updateDeadlineStatus(id: String, status: DeadlineStatus): VaultSnapshot = mutate { snap ->
        snap.copy(
            deadlines = snap.deadlines.map { d ->
                if (d.id == id) d.copy(status = status, updatedAtUtc = Formatters.nowUtcIso()) else d
            }
        )
    }

    /** G1: atomically mark recurring deadline DONE and schedule its next cycle. */
    suspend fun rolloverDeadline(oldId: String, nextDeadline: DeadlineRecord): VaultSnapshot = mutate { snap ->
        val now = Formatters.nowUtcIso()
        val updated = snap.deadlines.map { d ->
            if (d.id == oldId) d.copy(status = DeadlineStatus.DONE, updatedAtUtc = now) else d
        }
        snap.copy(deadlines = listOf(nextDeadline) + updated.filterNot { it.id == nextDeadline.id })
    }

    /** G1: snooze a deadline to [newDueAtUtc]. */
    suspend fun snoozeDeadline(id: String, newDueAtUtc: String): VaultSnapshot = mutate { snap ->
        val now = Formatters.nowUtcIso()
        snap.copy(
            deadlines = snap.deadlines.map { d ->
                if (d.id == id) d.copy(dueAtUtc = newDueAtUtc, updatedAtUtc = now) else d
            }
        )
    }

    /** G4: batch-mark multiple deadlines DONE in a single mutate. */
    suspend fun markDeadlinesDone(ids: Set<String>): VaultSnapshot = mutate { snap ->
        if (ids.isEmpty()) return@mutate snap
        val now = Formatters.nowUtcIso()
        snap.copy(
            deadlines = snap.deadlines.map { d ->
                if (d.id in ids && d.deletedAtUtc == null) d.copy(status = DeadlineStatus.DONE, updatedAtUtc = now) else d
            }
        )
    }

    /** G2: permanently purge soft-deleted items (and delete purged doc preview JPEGs). */
    suspend fun purgeDeleted(
        docIds: Set<String>? = null,
        deadlineIds: Set<String>? = null,
        historyIds: Set<String>? = null,
    ): VaultSnapshot {
        val purgedPaths = mutableListOf<String>()
        val updated = mutate { snap ->
            val removeAll = docIds == null && deadlineIds == null && historyIds == null
            val keptDocs = snap.documents.filterNot { d ->
                val drop = d.deletedAtUtc != null && (removeAll || (docIds != null && d.id in docIds))
                if (drop) d.previewPath?.let { purgedPaths.add(it) }
                drop
            }
            val keptDeadlines = snap.deadlines.filterNot { dl ->
                dl.deletedAtUtc != null && (removeAll || (deadlineIds != null && dl.id in deadlineIds))
            }
            val keptHistory = snap.checkHistory.filterNot { h ->
                h.deletedAtUtc != null && (removeAll || (historyIds != null && h.id in historyIds))
            }
            snap.copy(documents = keptDocs, deadlines = keptDeadlines, checkHistory = keptHistory)
        }
        purgedPaths.forEach { path -> runCatching { File(path).delete() } }
        return updated
    }

    /** G2+: purge soft-deleted items older than [maxAgeDays] days (30-day opt-in retention). */
    suspend fun purgeExpiredTrash(
        maxAgeDays: Long = 30L,
        nowMs: Long = System.currentTimeMillis(),
    ): VaultSnapshot {
        val cutoffMs = nowMs - maxAgeDays * 86_400_000L
        fun isExpired(deletedAtUtc: String?): Boolean {
            if (deletedAtUtc.isNullOrBlank()) return false
            val ms = Formatters.parseUtcMillis(deletedAtUtc) ?: return false
            return ms <= cutoffMs
        }
        val purgedPaths = mutableListOf<String>()
        val updated = mutate { snap ->
            val keptDocs = snap.documents.filterNot { d ->
                val drop = isExpired(d.deletedAtUtc)
                if (drop) d.previewPath?.let { purgedPaths.add(it) }
                drop
            }
            val keptDeadlines = snap.deadlines.filterNot { isExpired(it.deletedAtUtc) }
            val keptHistory = snap.checkHistory.filterNot { isExpired(it.deletedAtUtc) }
            snap.copy(documents = keptDocs, deadlines = keptDeadlines, checkHistory = keptHistory)
        }
        purgedPaths.forEach { path -> runCatching { File(path).delete() } }
        return updated
    }

    suspend fun softDeleteDeadlines(ids: Set<String>? = null): Pair<List<String>, VaultSnapshot> {
        val now = Formatters.nowUtcIso()
        val deletedIds = mutableListOf<String>()
        val updated = mutate { snap ->
            snap.copy(
                deadlines = snap.deadlines.map { d ->
                    if (d.deletedAtUtc == null && (ids == null || d.id in ids)) {
                        deletedIds.add(d.id)
                        d.copy(deletedAtUtc = now, updatedAtUtc = now)
                    } else d
                }
            )
        }
        return deletedIds to updated
    }

    suspend fun restoreDeadlines(ids: List<String>): VaultSnapshot = mutate { snap ->
        val set = ids.toSet()
        snap.copy(deadlines = snap.deadlines.map { d -> if (d.id in set) d.copy(deletedAtUtc = null) else d })
    }

    suspend fun saveCheckHistory(entry: CheckHistoryRecord): VaultSnapshot = mutate { snap ->
        val key = "${entry.kind.wireId}::${(entry.fullText ?: entry.snippet).trim()}"
        val deduped = snap.checkHistory.filterNot {
            "${it.kind.wireId}::${(it.fullText ?: it.snippet).trim()}" == key
        }
        snap.copy(checkHistory = (listOf(entry) + deduped).take(80))
    }

    suspend fun softDeleteCheckHistory(ids: Set<String>? = null): Pair<List<String>, VaultSnapshot> {
        val now = Formatters.nowUtcIso()
        val deletedIds = mutableListOf<String>()
        val updated = mutate { snap ->
            snap.copy(
                checkHistory = snap.checkHistory.map { h ->
                    if (h.deletedAtUtc == null && (ids == null || h.id in ids)) {
                        deletedIds.add(h.id)
                        h.copy(deletedAtUtc = now)
                    } else h
                }
            )
        }
        return deletedIds to updated
    }

    suspend fun restoreCheckHistory(ids: List<String>): VaultSnapshot = mutate { snap ->
        val set = ids.toSet()
        snap.copy(checkHistory = snap.checkHistory.map { h -> if (h.id in set) h.copy(deletedAtUtc = null) else h })
    }

    suspend fun addTrustRule(rawKey: String, kind: TrustRuleKind): Pair<String?, VaultSnapshot> {
        var addedKey: String? = null
        val updated = mutate { snap ->
            val res = UserTrustList.addRule(snap.trustLists, rawKey, kind) ?: return@mutate snap
            addedKey = res.first
            snap.copy(trustLists = res.second)
        }
        return addedKey to updated
    }

    suspend fun removeTrustRule(key: String, kind: TrustRuleKind): VaultSnapshot {
        return mutate { snap ->
            snap.copy(trustLists = UserTrustList.removeRule(snap.trustLists, key, kind))
        }
    }

    fun exportSnapshotJson(selectedDocIds: Set<String>? = null): String {
        val current = _state.value ?: throw VaultStorageException("Vault not loaded; refusing to export seed snapshot.")
        val filtered = if (selectedDocIds == null) current else current.copy(
            documents = current.documents.filter { it.id in selectedDocIds }
        )
        return serializeSnapshotJson(filtered)
    }

    fun previewSnapshotJson(fileName: String, jsonRaw: String): BackupRestorePreview {
        val (parsed, skipped) = parseSnapshotJsonWithStats(jsonRaw)
        return BackupRestorePreview(
            fileName = fileName,
            documentCount = parsed.documents.count { it.deletedAtUtc == null },
            deadlineCount = parsed.deadlines.count { it.deletedAtUtc == null },
            historyCount = parsed.checkHistory.count { it.deletedAtUtc == null },
            trustRuleCount = parsed.trustLists.allowlist.size + parsed.trustLists.blocklist.size,
            hasPinInBackup = !parsed.preferences.pinHash.isNullOrBlank(),
            skippedCount = skipped,
        )
    }

    suspend fun restoreFromSnapshotJson(jsonRaw: String): VaultSnapshot {
        val parsed = parseSnapshotJson(jsonRaw)
        return mutate { parsed }.also { pruneOrphanPreviewFiles(it.documents) }
    }

    /** H6: union-by-id restore merge (newest updatedAtUtc wins; preserves tombstones). */
    suspend fun mergeFromSnapshotJson(jsonRaw: String): VaultSnapshot {
        val incoming = parseSnapshotJson(jsonRaw)
        fun isNewer(candidateIso: String?, existingIso: String?): Boolean {
            val cMs = Formatters.parseUtcMillis(candidateIso) ?: Long.MIN_VALUE
            val eMs = Formatters.parseUtcMillis(existingIso) ?: Long.MIN_VALUE
            return cMs > eMs
        }
        val merged = mutate { current ->
            val docMap = linkedMapOf<String, DocumentRecord>()
            current.documents.forEach { docMap[it.id] = it }
            incoming.documents.forEach { inc ->
                val cur = docMap[inc.id]
                if (cur == null || isNewer(inc.updatedAtUtc, cur.updatedAtUtc)) {
                    docMap[inc.id] = inc
                }
            }

            val dlMap = linkedMapOf<String, DeadlineRecord>()
            current.deadlines.forEach { dlMap[it.id] = it }
            incoming.deadlines.forEach { inc ->
                val cur = dlMap[inc.id]
                if (cur == null || isNewer(inc.updatedAtUtc, cur.updatedAtUtc)) {
                    dlMap[inc.id] = inc
                }
            }

            val histMap = linkedMapOf<String, CheckHistoryRecord>()
            current.checkHistory.forEach { histMap[it.id] = it }
            incoming.checkHistory.forEach { inc ->
                val cur = histMap[inc.id]
                val incTs = inc.deletedAtUtc ?: inc.analyzedAtUtc
                val curTs = cur?.deletedAtUtc ?: cur?.analyzedAtUtc
                if (cur == null || isNewer(incTs, curTs)) {
                    histMap[inc.id] = inc
                }
            }

            val mergedTrust = UserTrustLists(
                allowlist = (current.trustLists.allowlist + incoming.trustLists.allowlist)
                    .map { it.trim().lowercase() }.filter { it.isNotEmpty() }.distinct().sorted(),
                blocklist = (current.trustLists.blocklist + incoming.trustLists.blocklist)
                    .map { it.trim().lowercase() }.filter { it.isNotEmpty() }.distinct().sorted(),
            )
            val mergedPrefs = if (current.preferences.preferredCurrency.isBlank() && incoming.preferences.preferredCurrency.isNotBlank()) {
                current.preferences.copy(preferredCurrency = incoming.preferences.preferredCurrency)
            } else {
                current.preferences
            }

            VaultSnapshot(
                documents = docMap.values.toList(),
                deadlines = dlMap.values.toList(),
                checkHistory = histMap.values.toList(),
                preferences = mergedPrefs,
                trustLists = mergedTrust,
            )
        }
        pruneOrphanPreviewFiles(merged.documents)
        return merged
    }

    private fun buildSeedSnapshot(): VaultSnapshot {
        val now = System.currentTimeMillis()
        val doc4Id = Formatters.newId()
        val docs = listOf(
            DocumentRecord(
                id = Formatters.newId(),
                docType = DocType.TICKET,
                title = "Vande Bharat Express Ticket",
                merchant = "IRCTC",
                rawText = "PNR 482-9104821 Coach C4 Seat 32 New Delhi to Jaipur Departure 06:10 AM Total ₹1,485",
                pinned = true,
                tags = listOf("travel", "pnr", "rail"),
                amountMinor = 148_500L,
                currency = "INR",
                docDateUtc = Formatters.daysAgoIso(4, now),
                createdAtUtc = Formatters.daysAgoIso(4, now),
                updatedAtUtc = Formatters.daysAgoIso(4, now),
            ),
            DocumentRecord(
                id = Formatters.newId(),
                docType = DocType.BILL,
                title = "November Electricity Bill",
                merchant = "Tata Power",
                rawText = "Electricity Bill Consumer #9902814 Paid via UPI Total ₹2,340 Due Nov 25",
                pinned = false,
                tags = listOf("utility", "upi", "home"),
                amountMinor = 234_000L,
                currency = "INR",
                docDateUtc = Formatters.daysAgoIso(7, now),
                createdAtUtc = Formatters.daysAgoIso(7, now),
                updatedAtUtc = Formatters.daysAgoIso(7, now),
            ),
            DocumentRecord(
                id = Formatters.newId(),
                docType = DocType.CONTRACT,
                title = "Apartment Lease Agreement",
                merchant = "Skyline Residency",
                rawText = "11-month residential lease. Security deposit ₹50,000. 30 days prior written notice required.",
                pinned = true,
                tags = listOf("rent", "deposit", "lease"),
                amountMinor = 5_000_000L,
                currency = "INR",
                docDateUtc = Formatters.daysAgoIso(22, now),
                createdAtUtc = Formatters.daysAgoIso(22, now),
                updatedAtUtc = Formatters.daysAgoIso(22, now),
            ),
            DocumentRecord(
                id = doc4Id,
                docType = DocType.RECEIPT,
                title = "Sony WH-1000XM5 Headphones Invoice",
                merchant = "Amazon",
                rawText = "Amazon Order #402-8812910 Sony WH-1000XM5 Wireless Headphones 10-day return window 1 year warranty Total ₹24,990",
                pinned = false,
                tags = listOf("electronics", "warranty", "return"),
                amountMinor = 2_499_000L,
                currency = "INR",
                docDateUtc = Formatters.daysAgoIso(6, now),
                createdAtUtc = Formatters.daysAgoIso(6, now),
                updatedAtUtc = Formatters.daysAgoIso(6, now),
            ),
        )

        val deadlines = listOf(
            DeadlineRecord(
                id = Formatters.newId(),
                deadlineType = DeadlineType.TRIAL,
                title = "Adobe Creative Cloud Free Trial",
                merchant = "Adobe",
                amountMinor = 167_500L,
                currency = "INR",
                billingCycle = BillingCycle.MONTHLY,
                dueAtUtc = Formatters.daysFromNowIso(1, now),
                createdAtUtc = Formatters.daysAgoIso(5, now),
                updatedAtUtc = Formatters.daysAgoIso(5, now),
            ),
            DeadlineRecord(
                id = Formatters.newId(),
                documentId = doc4Id,
                deadlineType = DeadlineType.RETURN,
                title = "Sony WH-1000XM5 Return Window",
                merchant = "Amazon",
                amountMinor = 2_499_000L,
                currency = "INR",
                billingCycle = BillingCycle.ONCE,
                dueAtUtc = Formatters.daysFromNowIso(3, now),
                createdAtUtc = Formatters.daysAgoIso(6, now),
                updatedAtUtc = Formatters.daysAgoIso(6, now),
            ),
            DeadlineRecord(
                id = Formatters.newId(),
                deadlineType = DeadlineType.SUBSCRIPTION,
                title = "Spotify Family Plan Renewal",
                merchant = "Spotify",
                amountMinor = 17_900L,
                currency = "INR",
                billingCycle = BillingCycle.MONTHLY,
                dueAtUtc = Formatters.daysFromNowIso(16, now),
                createdAtUtc = Formatters.daysAgoIso(14, now),
                updatedAtUtc = Formatters.daysAgoIso(14, now),
            ),
            DeadlineRecord(
                id = Formatters.newId(),
                documentId = doc4Id,
                deadlineType = DeadlineType.WARRANTY,
                title = "Sony WH-1000XM5 1-Yr Warranty",
                merchant = "Sony / Amazon",
                amountMinor = 2_499_000L,
                currency = "INR",
                billingCycle = BillingCycle.ONCE,
                dueAtUtc = Formatters.daysFromNowIso(358, now),
                createdAtUtc = Formatters.daysAgoIso(6, now),
                updatedAtUtc = Formatters.daysAgoIso(6, now),
            ),
        )

        val history = listOf(
            CheckHistoryRecord(
                id = Formatters.newId(),
                kind = CheckKind.SCAM,
                riskLevel = RiskLevel.HIGH,
                score = 82,
                headline = "High Risk — 3 scam signals detected",
                summary = "Lookalike domain hdfc-kyc-verify.xyz + artificial 2-hour panic trigger.",
                snippet = "URGENT: Your HDFC Bank account will be blocked in 2 hrs...",
                fullText = "URGENT: Your HDFC Bank account will be blocked in 2 hrs. Update your PAN & KYC immediately at http://hdfc-kyc-verify.xyz/login?utm_source=sms&fbclid=9912 or share OTP.",
                analyzedAtUtc = Formatters.daysAgoIso(1, now),
            ),
            CheckHistoryRecord(
                id = Formatters.newId(),
                kind = CheckKind.BILL_MATH,
                riskLevel = RiskLevel.WARN,
                score = 46,
                headline = "Caution — Optional service charge spotted",
                summary = "Calculated ₹1,491 vs printed ₹1,633 including ₹142 optional service charge.",
                snippet = "Spice Garden Bistro • GST 5% + Service Charge 10%",
                fullText = "Spice Garden Bistro\nPaneer Tikka Masala  420\nButter Naan x2  240\nButter Naan x2  240\nFresh Lime Soda  180\nService Charge 10%  108\nCGST + SGST 5%  54\nGrand Total  1490",
                analyzedAtUtc = Formatters.daysAgoIso(3, now),
            ),
        )

        return VaultSnapshot(
            documents = docs,
            deadlines = deadlines,
            checkHistory = history,
            preferences = AppPreferences(themeId = ThemeId.THEME),
            trustLists = UserTrustLists(),
        )
    }

    private fun serializeSnapshotJson(snap: VaultSnapshot): String =
        app.checkfirst.shield.data.serializeSnapshotJson(snap)

    private fun parseSnapshotJson(raw: String): VaultSnapshot =
        app.checkfirst.shield.data.parseSnapshotJson(raw)
}

internal fun serializeSnapshotJson(snap: VaultSnapshot): String {
        val root = JSONObject()
        root.put("schemaVersion", 2)

        val docsArr = JSONArray()
        snap.documents.forEach { d ->
            docsArr.put(JSONObject().apply {
                put("id", d.id)
                put("schemaVersion", d.schemaVersion)
                put("docType", d.docType.wireId)
                put("title", d.title)
                if (d.merchant != null) put("merchant", d.merchant)
                put("rawText", d.rawText)
                put("pinned", d.pinned)
                put("tags", JSONArray(d.tags))
                if (d.mimeType != null) put("mimeType", d.mimeType)
                if (d.amountMinor != null) put("amountMinor", d.amountMinor)
                put("currency", d.currency)
                if (d.docDateUtc != null) put("docDateUtc", d.docDateUtc)
                put("createdAtUtc", d.createdAtUtc)
                put("updatedAtUtc", d.updatedAtUtc)
                if (d.deletedAtUtc != null) put("deletedAtUtc", d.deletedAtUtc)
                if (d.previewPath != null) put("previewPath", d.previewPath)
                // Web-parity fields (types.ts DocumentRecord) — emitted only when present so
                // Kotlin-native snapshots stay clean; web import preserves them untouched.
                d.embedding?.let { emb ->
                    val embArr = JSONArray()
                    emb.forEach { embArr.put(it) }
                    put("embedding", embArr)
                }
                if (d.fileHash != null) put("fileHash", d.fileHash)
                if (d.imagePreviewDataUrl != null) put("imagePreviewDataUrl", d.imagePreviewDataUrl)
            })
        }
        root.put("documents", docsArr)

        val dlArr = JSONArray()
        snap.deadlines.forEach { dl ->
            dlArr.put(JSONObject().apply {
                put("id", dl.id)
                put("schemaVersion", dl.schemaVersion)
                if (dl.documentId != null) put("documentId", dl.documentId)
                put("deadlineType", dl.deadlineType.wireId)
                put("title", dl.title)
                if (dl.merchant != null) put("merchant", dl.merchant)
                if (dl.amountMinor != null) put("amountMinor", dl.amountMinor)
                put("currency", dl.currency)
                put("billingCycle", dl.billingCycle.wireId)
                put("dueAtUtc", dl.dueAtUtc)
                put("status", dl.status.wireId)
                put("createdAtUtc", dl.createdAtUtc)
                put("updatedAtUtc", dl.updatedAtUtc)
                if (dl.deletedAtUtc != null) put("deletedAtUtc", dl.deletedAtUtc)
                put("remindOffsetsSec", JSONArray(dl.remindOffsetsSec))
            })
        }
        root.put("deadlines", dlArr)

        val histArr = JSONArray()
        snap.checkHistory.forEach { h ->
            histArr.put(JSONObject().apply {
                put("id", h.id)
                put("kind", h.kind.wireId)
                put("riskLevel", h.riskLevel.wireId)
                put("score", h.score)
                put("headline", h.headline)
                put("summary", h.summary)
                put("snippet", h.snippet)
                if (h.fullText != null) put("fullText", h.fullText)
                put("analyzedAtUtc", h.analyzedAtUtc)
                if (h.deletedAtUtc != null) put("deletedAtUtc", h.deletedAtUtc)
            })
        }
        root.put("checkHistory", histArr)

        root.put("preferences", JSONObject().apply {
            put("themeId", snap.preferences.themeId.wireId)
            put("autoFileEnabled", snap.preferences.autoFileEnabled)
            put("biometricEnabled", snap.preferences.biometricEnabled)
            if (snap.preferences.pinHash != null) put("pinHash", snap.preferences.pinHash)
            put("onboardingDone", snap.preferences.onboardingDone)
            put("largeTextEnabled", snap.preferences.largeTextEnabled)
            put("clipboardAutoCheckEnabled", snap.preferences.clipboardAutoCheckEnabled)
            if (snap.preferences.preferredCurrency.isNotBlank()) put("preferredCurrency", snap.preferences.preferredCurrency)
            put("autoPurgeTrash30d", snap.preferences.autoPurgeTrash30d)
        })
        root.put("trustLists", JSONObject().apply {
            put("allowlist", JSONArray(snap.trustLists.allowlist))
            put("blocklist", JSONArray(snap.trustLists.blocklist))
        })
    return root.toString()
}

internal fun parseSnapshotJson(raw: String): VaultSnapshot = parseSnapshotJsonWithStats(raw).first

internal fun parseSnapshotJsonWithStats(raw: String): Pair<VaultSnapshot, Int> {
    val root = JSONObject(raw)
    var skipped = 0
    val docs = mutableListOf<DocumentRecord>()
    val docsArr = root.optJSONArray("documents") ?: JSONArray()
    for (i in 0 until docsArr.length()) {
        runCatching {
            val o = docsArr.getJSONObject(i)
            val id = o.optString("id").trim()
            val title = o.optString("title").trim()
            require(id.isNotEmpty() && title.isNotEmpty()) { "missing doc id/title" }
            val tagsArr = o.optJSONArray("tags") ?: JSONArray()
            val tags = List(tagsArr.length()) { idx -> tagsArr.optString(idx) }.filter { it.isNotEmpty() }
            docs.add(
                DocumentRecord(
                    id = id,
                    schemaVersion = o.optInt("schemaVersion", 2),
                    docType = DocType.fromWireId(o.optString("docType")),
                    title = title,
                    merchant = o.optString("merchant").takeIf { it.isNotEmpty() },
                    rawText = o.optString("rawText"),
                    pinned = o.optBoolean("pinned", false),
                    tags = tags,
                    mimeType = o.optString("mimeType").takeIf { it.isNotEmpty() },
                    amountMinor = if (!o.isNull("amountMinor")) o.optLong("amountMinor") else null,
                    currency = o.optString("currency", "INR"),
                    docDateUtc = o.optString("docDateUtc").takeIf { it.isNotEmpty() },
                    createdAtUtc = o.optString("createdAtUtc").ifEmpty { Formatters.nowUtcIso() },
                    updatedAtUtc = o.optString("updatedAtUtc").ifEmpty { Formatters.nowUtcIso() },
                    deletedAtUtc = o.optString("deletedAtUtc").takeIf { it.isNotEmpty() },
                    previewPath = o.optString("previewPath").takeIf { it.isNotEmpty() },
                    // Web-parity fields: absent in pre-migration Kotlin snapshots → null defaults.
                    // Present in web exports → preserved through Kotlin storage/export round-trips.
                    embedding = o.optJSONArray("embedding")?.let { arr ->
                        List(arr.length()) { idx -> arr.optDouble(idx) }
                    },
                    fileHash = o.optString("fileHash").takeIf { it.isNotEmpty() },
                    imagePreviewDataUrl = o.optString("imagePreviewDataUrl").takeIf { it.isNotEmpty() },
                )
            )
        }.onFailure {
            skipped++
            DiagnosticLog.record(DiagnosticCategory.SNAPSHOT_RECORD_SKIPPED, "doc_skipped")
        }
    }

    val deadlines = mutableListOf<DeadlineRecord>()
    val dlArr = root.optJSONArray("deadlines") ?: JSONArray()
    for (i in 0 until dlArr.length()) {
        runCatching {
            val o = dlArr.getJSONObject(i)
            val id = o.optString("id").trim()
            val title = o.optString("title").trim()
            require(id.isNotEmpty() && title.isNotEmpty()) { "missing deadline id/title" }
            deadlines.add(
                DeadlineRecord(
                    id = id,
                    schemaVersion = o.optInt("schemaVersion", 2),
                    documentId = o.optString("documentId").takeIf { it.isNotEmpty() },
                    deadlineType = DeadlineType.fromWireId(o.optString("deadlineType")),
                    title = title,
                    merchant = o.optString("merchant").takeIf { it.isNotEmpty() },
                    amountMinor = if (!o.isNull("amountMinor")) o.optLong("amountMinor") else null,
                    currency = o.optString("currency", "INR"),
                    billingCycle = BillingCycle.fromWireId(o.optString("billingCycle")),
                    dueAtUtc = o.optString("dueAtUtc").ifEmpty { Formatters.nowUtcIso() },
                    status = DeadlineStatus.fromWireId(o.optString("status")),
                    createdAtUtc = o.optString("createdAtUtc").ifEmpty { Formatters.nowUtcIso() },
                    updatedAtUtc = o.optString("updatedAtUtc").ifEmpty { Formatters.nowUtcIso() },
                    deletedAtUtc = o.optString("deletedAtUtc").takeIf { it.isNotEmpty() },
                    remindOffsetsSec = run {
                        val arr = o.optJSONArray("remindOffsetsSec")
                        if (arr == null || arr.length() == 0) listOf(-172800L, -14400L)
                        else List(arr.length()) { idx -> arr.optLong(idx, -172800L) }
                    },
                )
            )
        }.onFailure {
            skipped++
            DiagnosticLog.record(DiagnosticCategory.SNAPSHOT_RECORD_SKIPPED, "deadline_skipped")
        }
    }

    val history = mutableListOf<CheckHistoryRecord>()
    val histArr = root.optJSONArray("checkHistory") ?: JSONArray()
    for (i in 0 until histArr.length()) {
        runCatching {
            val o = histArr.getJSONObject(i)
            val id = o.optString("id").trim()
            val headline = o.optString("headline").trim()
            require(id.isNotEmpty() && headline.isNotEmpty()) { "missing history id/headline" }
            history.add(
                CheckHistoryRecord(
                    id = id,
                    kind = CheckKind.fromWireId(o.optString("kind")),
                    riskLevel = RiskLevel.fromWireId(o.optString("riskLevel")),
                    score = o.optInt("score", 0),
                    headline = headline,
                    summary = o.optString("summary"),
                    snippet = o.optString("snippet"),
                    fullText = o.optString("fullText").takeIf { it.isNotEmpty() },
                    analyzedAtUtc = o.optString("analyzedAtUtc").ifEmpty { Formatters.nowUtcIso() },
                    deletedAtUtc = o.optString("deletedAtUtc").takeIf { it.isNotEmpty() },
                )
            )
        }.onFailure {
            skipped++
            DiagnosticLog.record(DiagnosticCategory.SNAPSHOT_RECORD_SKIPPED, "history_skipped")
        }
    }

    val prefObj = root.optJSONObject("preferences") ?: JSONObject()
    val prefs = AppPreferences(
        themeId = ThemeId.fromWireId(prefObj.optString("themeId", "theme")),
        autoFileEnabled = prefObj.optBoolean("autoFileEnabled", true),
        biometricEnabled = prefObj.optBoolean("biometricEnabled", true),
        pinHash = prefObj.optString("pinHash").takeIf { it.isNotEmpty() },
        onboardingDone = prefObj.optBoolean("onboardingDone", false),
        largeTextEnabled = prefObj.optBoolean("largeTextEnabled", false),
        clipboardAutoCheckEnabled = prefObj.optBoolean("clipboardAutoCheckEnabled", false),
        preferredCurrency = prefObj.optString("preferredCurrency", ""),
        autoPurgeTrash30d = prefObj.optBoolean("autoPurgeTrash30d", false),
    )

    val trustObj = root.optJSONObject("trustLists") ?: JSONObject()
    val allowArr = trustObj.optJSONArray("allowlist") ?: JSONArray()
    val blockArr = trustObj.optJSONArray("blocklist") ?: JSONArray()
    val trust = UserTrustLists(
        allowlist = List(allowArr.length()) { idx -> allowArr.optString(idx) }.filter { it.isNotEmpty() },
        blocklist = List(blockArr.length()) { idx -> blockArr.optString(idx) }.filter { it.isNotEmpty() },
    )

    return VaultSnapshot(docs, deadlines, history, prefs, trust) to skipped
}
