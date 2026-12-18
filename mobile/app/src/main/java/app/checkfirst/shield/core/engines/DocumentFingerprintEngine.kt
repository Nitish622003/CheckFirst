package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.DocumentRecord
import java.security.MessageDigest
import java.util.Locale

/**
 * Exact-duplicate fingerprinting for Vault documents (Stage 2B-H3 core).
 *
 * The persisted `fileHash` field ("sha256:<hex>") was previously never
 * computed by Kotlin. This engine provides two deterministic fingerprints:
 *  - [fingerprintBytes]: SHA-256 over raw source bytes (image/PDF content).
 *  - [fingerprintText]: SHA-256 over normalized `rawText` (case-folded,
 *    whitespace-collapsed, trimmed) — catches the same OCR text re-saved
 *    from a different photo/screenshot, which byte hashing cannot.
 *
 * UI wiring (Gemini, when his Stage 1 claim releases): compute both at
 * `saveScannedDocAndReport`, persist via `fileHash`, and consult
 * [findExactDuplicates] before saving; on a hit prompt
 * "Already saved \<date\> — Save anyway?". Semantic duplicate clusters
 * (InsightsEngine) remain the fuzzy net for near-duplicates.
 */
object DocumentFingerprintEngine {

    const val HASH_PREFIX = "sha256:"

    fun fingerprintBytes(bytes: ByteArray): String =
        HASH_PREFIX + sha256Hex(bytes)

    fun fingerprintText(rawText: String): String =
        HASH_PREFIX + sha256Hex(normalizeText(rawText).toByteArray(Charsets.UTF_8))

    /**
     * Normalizes extracted text for stable cross-capture matching:
     * lowercase (English), CRLF/CR -> LF, runs of whitespace collapsed to a
     * single space, trimmed. Pure and allocation-light for typical OCR text.
     */
    fun normalizeText(rawText: String): String {
        val sb = StringBuilder(rawText.length)
        var pendingSpace = false
        for (ch in rawText.lowercase(Locale.ENGLISH)) {
            if (ch.isWhitespace()) {
                pendingSpace = sb.isNotEmpty()
            } else {
                if (pendingSpace) {
                    sb.append(' ')
                    pendingSpace = false
                }
                sb.append(ch)
            }
        }
        return sb.toString()
    }

    /**
     * Live (non-deleted) documents whose stored [DocumentRecord.fileHash]
     * matches either fingerprint, excluding [excludeId] (the record being
     * edited/re-saved). Returned oldest-first so callers can surface the
     * earliest save date.
     */
    fun findExactDuplicates(
        documents: List<DocumentRecord>,
        fileHash: String?,
        textHash: String?,
        excludeId: String? = null,
    ): List<DocumentRecord> {
        val wanted = listOfNotNull(fileHash, textHash).toSet()
        if (wanted.isEmpty()) return emptyList()
        return documents
            .filter { doc ->
                doc.deletedAtUtc == null &&
                    doc.id != excludeId &&
                    doc.fileHash != null &&
                    doc.fileHash in wanted
            }
            .sortedBy { it.createdAtUtc }
    }

    private fun sha256Hex(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256")
            .digest(bytes)
            .joinToString("") { "%02x".format(Locale.ROOT, it) }
}
