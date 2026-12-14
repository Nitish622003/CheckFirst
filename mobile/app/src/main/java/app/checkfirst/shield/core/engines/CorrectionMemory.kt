package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.DocType
import java.util.Locale

/**
 * Local-only merchant -> DocType correction counters (U6, Tier 4).
 *
 * Privacy-safe: stores ONLY normalized merchant keys and integer counts per
 * [DocType] (capped at [MAX_MERCHANTS]); never stores document bodies or PII,
 * never leaves the device, and is clearable in Privacy settings.
 *
 * Accuracy safety: consulted ONLY as a tiebreak when classifier evidence is
 * non-confident; never overrides high/confident evidence gates.
 */
class CorrectionMemory(
    initialCounts: Map<String, Map<DocType, Int>> = emptyMap(),
) {
    private val counts = LinkedHashMap<String, MutableMap<DocType, Int>>()

    init {
        initialCounts.entries.take(MAX_MERCHANTS).forEach { (merchant, map) ->
            val key = normalizeMerchant(merchant)
            if (key.isNotEmpty()) {
                val inner = LinkedHashMap<DocType, Int>()
                map.forEach { (dt, v) -> inner[dt] = v.coerceIn(MIN_SCORE, MAX_SCORE) }
                counts[key] = inner
            }
        }
    }

    fun recordCorrection(merchant: String?, correctedDocType: DocType) {
        val key = normalizeMerchant(merchant)
        if (key.isEmpty()) return
        val bucket = getOrCreateBucket(key)
        bucket[correctedDocType] = ((bucket[correctedDocType] ?: 0) + 1).coerceIn(MIN_SCORE, MAX_SCORE)
    }

    fun recordRejection(merchant: String?, rejectedDocType: DocType) {
        val key = normalizeMerchant(merchant)
        if (key.isEmpty()) return
        val bucket = getOrCreateBucket(key)
        bucket[rejectedDocType] = ((bucket[rejectedDocType] ?: 0) - 1).coerceIn(MIN_SCORE, MAX_SCORE)
    }

    /**
     * Consulted only when [isConfidentEvidence] is false. Requires at least
     * [TIEBREAK_MIN_VOTES] positive votes and a >=2 vote lead over [defaultDocType].
     */
    fun tiebreakDocType(
        merchant: String?,
        defaultDocType: DocType,
        isConfidentEvidence: Boolean,
    ): DocType {
        if (isConfidentEvidence) return defaultDocType
        val key = normalizeMerchant(merchant)
        if (key.isEmpty()) return defaultDocType
        val bucket = counts[key] ?: return defaultDocType
        val defaultScore = bucket[defaultDocType] ?: 0
        val best = bucket.maxByOrNull { it.value } ?: return defaultDocType
        return if (best.key != defaultDocType && best.value >= TIEBREAK_MIN_VOTES && best.value - defaultScore >= 2) {
            best.key
        } else {
            defaultDocType
        }
    }

    fun entryCount(): Int = counts.size

    fun clear() {
        counts.clear()
    }

    fun toJson(): String {
        return counts.entries.joinToString("\n") { (merchant, map) ->
            val pairs = map.entries.joinToString(",") { (dt, score) -> "${dt.wireId}=$score" }
            "$merchant\t$pairs"
        }
    }

    private fun getOrCreateBucket(key: String): MutableMap<DocType, Int> {
        counts[key]?.let { return it }
        while (counts.size >= MAX_MERCHANTS) {
            val eldest = counts.keys.firstOrNull() ?: break
            counts.remove(eldest)
        }
        return LinkedHashMap<DocType, Int>().also { counts[key] = it }
    }

    companion object {
        const val MAX_MERCHANTS = 64
        const val TIEBREAK_MIN_VOTES = 2
        private const val MIN_SCORE = -5
        private const val MAX_SCORE = 20
        private val NON_ALNUM_REGEX = Regex("[^a-z0-9 ]")
        private val MULTI_SPACE_REGEX = Regex("\\s+")

        fun normalizeMerchant(raw: String?): String {
            if (raw.isNullOrBlank()) return ""
            val cleaned = raw.lowercase(Locale.US)
                .replace(NON_ALNUM_REGEX, " ")
                .replace(MULTI_SPACE_REGEX, " ")
                .trim()
                .take(40)
            return if (cleaned.length < 2) "" else cleaned
        }

        fun fromJson(raw: String?): CorrectionMemory {
            if (raw.isNullOrBlank()) return CorrectionMemory()
            return runCatching {
                val parsed = LinkedHashMap<String, Map<DocType, Int>>()
                for (line in raw.lineSequence()) {
                    val tabIdx = line.indexOf('\t')
                    if (tabIdx <= 0) continue
                    val m = line.substring(0, tabIdx)
                    val rest = line.substring(tabIdx + 1)
                    val inner = LinkedHashMap<DocType, Int>()
                    for (entry in rest.split(',')) {
                        val eqIdx = entry.indexOf('=')
                        if (eqIdx <= 0) continue
                        val wire = entry.substring(0, eqIdx)
                        val score = entry.substring(eqIdx + 1).toIntOrNull() ?: continue
                        val dt = DocType.entries.firstOrNull { it.wireId == wire } ?: continue
                        inner[dt] = score
                    }
                    if (inner.isNotEmpty()) parsed[m] = inner
                }
                CorrectionMemory(parsed)
            }.getOrDefault(CorrectionMemory())
        }
    }
}
