package app.checkfirst.shield.core.utils

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/**
 * Natural-language date ranges for Vault search (global-market upgrade).
 *
 * Kotlin `VaultSearchEngine` currently understands only "last week" /
 * "last month" (and drops the matched phrase from the token query). This
 * pure helper generalizes that to a small, locale-safe phrase set and
 * returns a [DateRange] the search engine can apply as an inclusive
 * `docDateUtc ?: createdAtUtc` window filter:
 *
 *  - "last week"      -> [today-7d, today]
 *  - "last month"     -> [today-31d, today]
 *  - "last 3 months"  -> [today-92d, today]   (also "past 3 months")
 *  - "this year"      -> [Jan 1, today]
 *  - "since 2026-01-01" / "after 2026-01-01" -> [2026-01-01, +inf)
 *  - "before 2026-01-01" / "until 2026-01-01" -> (-inf, 2026-01-01)
 *
 * Matching is case-insensitive English (the app's search-token language);
 * the matched phrase is returned in [DateRange.matchedText] so callers can
 * strip it from the remaining token query, mirroring existing behavior.
 * Returns null when no phrase matches. Pure JVM — unit-testable.
 */
object NaturalDateQuery {

    data class DateRange(
        val fromInclusive: LocalDate?,
        val untilExclusive: LocalDate?,
        val matchedText: String,
    ) {
        /** True when [date] (a document's effective date) falls in range. */
        fun includes(date: LocalDate): Boolean =
            (fromInclusive == null || !date.isBefore(fromInclusive)) &&
                (untilExclusive == null || date.isBefore(untilExclusive))
    }

    private val LAST_N_MONTHS_REGEX =
        Regex("""\b(?:last|past)\s+(\d{1,2})\s+months?\b""", RegexOption.IGNORE_CASE)
    private val SINCE_ISO_REGEX =
        Regex("""\b(?:since|after)\s+(\d{4}-\d{2}-\d{2})\b""", RegexOption.IGNORE_CASE)
    private val BEFORE_ISO_REGEX =
        Regex("""\b(?:before|until)\s+(\d{4}-\d{2}-\d{2})\b""", RegexOption.IGNORE_CASE)

    fun parse(query: String, nowMs: Long = System.currentTimeMillis()): DateRange? {
        val q = query.trim()
        if (q.isEmpty()) return null
        val today = Instant.ofEpochMilli(nowMs).atZone(ZoneOffset.UTC).toLocalDate()

        SINCE_ISO_REGEX.find(q)?.let { m ->
            parseDateOrNull(m.groupValues[1])?.let { from ->
                return DateRange(fromInclusive = from, untilExclusive = null, matchedText = m.value)
            }
        }
        BEFORE_ISO_REGEX.find(q)?.let { m ->
            parseDateOrNull(m.groupValues[1])?.let { until ->
                return DateRange(fromInclusive = null, untilExclusive = until, matchedText = m.value)
            }
        }
        LAST_N_MONTHS_REGEX.find(q)?.let { m ->
            val months = m.groupValues[1].toIntOrNull()
            if (months != null && months in 1..24) {
                // 31 days/month is a safe superset window for "last N months".
                return DateRange(
                    fromInclusive = today.minusDays(31L * months),
                    untilExclusive = today.plusDays(1),
                    matchedText = m.value,
                )
            }
        }
        return when {
            containsPhrase(q, "last week") -> DateRange(today.minusDays(7), today.plusDays(1), "last week")
            containsPhrase(q, "last month") -> DateRange(today.minusDays(31), today.plusDays(1), "last month")
            containsPhrase(q, "this year") ->
                DateRange(today.withDayOfYear(1), today.plusDays(1), "this year")
            else -> null
        }
    }

    /**
     * Removes [DateRange.matchedText] (case-insensitive) from [query] and
     * collapses the resulting whitespace, for token-search reuse.
     */
    fun stripMatchedPhrase(query: String, range: DateRange): String =
        query.replace(Regex(Regex.escape(range.matchedText), RegexOption.IGNORE_CASE), " ")
            .replace(Regex("""\s+"""), " ")
            .trim()

    private fun containsPhrase(normalizedQuery: String, phrase: String): Boolean =
        normalizedQuery.lowercase().contains(phrase)

    private fun parseDateOrNull(isoDate: String): LocalDate? =
        runCatching { LocalDate.parse(isoDate) }.getOrNull()
}
