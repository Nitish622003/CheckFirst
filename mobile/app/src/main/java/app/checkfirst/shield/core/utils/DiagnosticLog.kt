package app.checkfirst.shield.core.utils

enum class DiagnosticCategory(val label: String) {
    FEED_REJECTED("Threat feed rejected"),
    QUEUE_CORRUPT("Capture queue unreadable"),
    DOH_FAILED("DoH fallback to UDP"),
    OCR_DECODE_FAILED("OCR / decode skipped"),
    OCR_LOW_CONFIDENCE("Low OCR quality / retake advised"),
    BACKUP_FAILED("Backup error"),
    SNAPSHOT_RECORD_SKIPPED("Snapshot record skipped"),
}

data class DiagnosticEvent(
    val category: DiagnosticCategory,
    val code: String,
    val atMs: Long,
)

/**
 * Privacy-preserving in-memory diagnostic ring buffer (zero user content,
 * zero URLs, zero PII — only fixed categories and short static codes).
 */
object DiagnosticLog {
    const val MAX_EVENTS = 32
    private val LOCK = Any()
    private val events = ArrayDeque<DiagnosticEvent>(MAX_EVENTS)
    private val SAFE_CODE_REGEX = Regex("[^A-Za-z0-9_-]")

    fun record(
        category: DiagnosticCategory,
        code: String = "",
        nowMs: Long = System.currentTimeMillis(),
    ) {
        val safeCode = code.replace(SAFE_CODE_REGEX, "_").take(32)
        synchronized(LOCK) {
            if (events.size >= MAX_EVENTS) events.removeFirst()
            events.addLast(DiagnosticEvent(category, safeCode, nowMs))
        }
    }

    fun snapshot(): List<DiagnosticEvent> = synchronized(LOCK) {
        events.toList().asReversed()
    }

    fun countsByCategory(): Map<DiagnosticCategory, Int> = synchronized(LOCK) {
        events.groupingBy { it.category }.eachCount()
    }

    fun clear() {
        synchronized(LOCK) { events.clear() }
    }
}
