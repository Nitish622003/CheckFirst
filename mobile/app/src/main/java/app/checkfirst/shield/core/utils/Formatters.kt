package app.checkfirst.shield.core.utils

import app.checkfirst.shield.core.domain.CountdownInfo
import app.checkfirst.shield.core.domain.DocType
import java.text.NumberFormat
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.MonthDay
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters
import java.util.Locale
import java.util.UUID
import kotlin.math.roundToLong

object Formatters {
    private val SHORT_DATE_FMT: DateTimeFormatter =
        DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH).withZone(ZoneOffset.UTC)

    fun newId(): String = UUID.randomUUID().toString()

    fun nowUtcIso(): String = Instant.now().toString()

    fun daysAgoIso(days: Long, nowMs: Long = System.currentTimeMillis()): String =
        Instant.ofEpochMilli(nowMs - days * 86_400_000L).toString()

    fun daysFromNowIso(days: Long, nowMs: Long = System.currentTimeMillis()): String =
        Instant.ofEpochMilli(nowMs + days * 86_400_000L).toString()

    fun parseUtcMillis(iso: String?): Long? {
        if (iso.isNullOrBlank()) return null
        return runCatching { Instant.parse(iso).toEpochMilli() }.getOrNull()
    }

    fun formatShortDate(iso: String?): String {
        val ms = parseUtcMillis(iso) ?: return "Unknown date"
        return SHORT_DATE_FMT.format(Instant.ofEpochMilli(ms))
    }

    fun formatCountdownLabel(dueAtUtc: String, nowMs: Long = System.currentTimeMillis()): CountdownInfo {
        val dueMs = parseUtcMillis(dueAtUtc) ?: return CountdownInfo("Unknown", 0L, false, false)
        val today = Instant.ofEpochMilli(nowMs).atZone(ZoneOffset.UTC).toLocalDate()
        val dueDay = Instant.ofEpochMilli(dueMs).atZone(ZoneOffset.UTC).toLocalDate()
        val days = ChronoUnit.DAYS.between(today, dueDay)
        return when {
            days < 0 -> CountdownInfo("${-days}d overdue", days, urgent = true, overdue = true)
            days == 0L -> CountdownInfo("Due today", 0L, urgent = true, overdue = false)
            days == 1L -> CountdownInfo("Tomorrow", 1L, urgent = true, overdue = false)
            days <= 3L -> CountdownInfo("$days days left", days, urgent = true, overdue = false)
            else -> CountdownInfo("$days days left", days, urgent = false, overdue = false)
        }
    }

    fun detectCurrencySymbol(text: String): String {
        return when {
            Regex("""[₹]|\bINR\b|\bRs\.?(?=\s*\d|\b)""", RegexOption.IGNORE_CASE).containsMatchIn(text) -> "INR"
            Regex("""[€]|\bEUR\b""", RegexOption.IGNORE_CASE).containsMatchIn(text) -> "EUR"
            Regex("""[£]|\bGBP\b""", RegexOption.IGNORE_CASE).containsMatchIn(text) -> "GBP"
            Regex("""[$]|\bUSD\b""", RegexOption.IGNORE_CASE).containsMatchIn(text) -> "USD"
            else -> "INR"
        }
    }

    /**
     * Repairs common OCR digit confusions ONLY inside numeric tokens:
     * O/o→0, l/I/|→1, S/$→5, B→8, Z→2, ¢→c handled by caller stripping.
     * Applied by [parseAmountToMinor] so label text is never mutated.
     */
    fun repairOcrNumericToken(raw: String): String {
        if (raw.none { it.isDigit() || it == '.' || it == ',' }) return raw
        return raw.map { ch ->
            when (ch) {
                'O', 'o', 'Q', 'D' -> '0'
                'l', 'I', '|', '!', ']' -> '1'
                'S', 's', '$' -> if (ch == '$') '$' else '5'
                'B' -> '8'
                'Z', 'z' -> '2'
                'g', 'q' -> '9'
                else -> ch
            }
        }.joinToString("")
    }

    fun parseAmountToMinor(raw: String): Long? {
        val stripped = repairOcrNumericToken(raw).replace(Regex("""[^\d.,-]"""), "").trim()
        if (stripped.isEmpty() || stripped == "-") return null
        val cleaned = when {
            stripped.contains(',') && stripped.contains('.') -> {
                if (stripped.lastIndexOf(',') > stripped.lastIndexOf('.')) {
                    stripped.replace(".", "").replace(',', '.')
                } else {
                    stripped.replace(",", "")
                }
            }
            stripped.contains(',') -> {
                val afterComma = stripped.substringAfterLast(',')
                if (afterComma.length in 1..2 && stripped.count { it == ',' } == 1) {
                    stripped.replace(',', '.')
                } else {
                    stripped.replace(",", "")
                }
            }
            else -> stripped
        }
        val d = cleaned.toDoubleOrNull() ?: return null
        return (d * 100.0).roundToLong()
    }

    fun formatMinorCurrency(minor: Long, currency: String = "INR"): String {
        val major = minor / 100.0
        val sym = when (currency.uppercase(Locale.ENGLISH)) {
            "USD" -> "$"
            "EUR" -> "€"
            "GBP" -> "£"
            else -> "₹"
        }
        val locale = if (currency.equals("INR", ignoreCase = true)) {
            Locale.Builder().setLanguage("en").setRegion("IN").build()
        } else {
            Locale.US
        }
        val nf = NumberFormat.getNumberInstance(locale)
        val hasCents = minor % 100L != 0L
        nf.minimumFractionDigits = if (hasCents) 2 else 0
        nf.maximumFractionDigits = if (hasCents) 2 else 0
        return "$sym${nf.format(major)}"
    }

    fun formatCleanMerchant(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        val cleaned = raw
            .replace(Regex("""^(?:from|sender|subject|merchant)\s*:\s*""", RegexOption.IGNORE_CASE), "")
            .replace(Regex("""<[^>]+>"""), "")
            .trim()
        val noNoise = cleaned
            .replace(Regex("""\bGSTIN[:\s]*\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b""", RegexOption.IGNORE_CASE), "")
            .replace(Regex("""\s{2,}"""), " ")
            .trim()
        val capped = if (noNoise.length > 36) noNoise.take(35).trimEnd() + "…" else noNoise
        return capped
    }

    /**
     * Merchant hints beyond the first-line guess, in priority order:
     * "Sold by / Bill from / Merchant:" lines → UPI payee name (`pn=`)
     * → GSTIN-adjacent legal name (line before a GSTIN) → email domain.
     * Returns "" when nothing plausible is found (caller keeps its fallback).
     */
    fun extractMerchantHint(text: String): String {
        val labeled = Regex(
            """(?:sold\s+by|bill\s+from|merchant|seller|payee(?:\s+name)?|billed\s+by)\s*[:\-]\s*([^\n\r]{3,48})""",
            RegexOption.IGNORE_CASE,
        ).find(text)?.groupValues?.getOrNull(1)
        labeled?.let { raw ->
            val cleaned = formatCleanMerchant(raw.substringBefore(',').substringBefore('|'))
            if (cleaned.length >= 3 && cleaned.any { it.isLetter() }) return cleaned
        }

        Regex("""[?&]pn=([^&\s]+)""", RegexOption.IGNORE_CASE).find(text)?.groupValues?.getOrNull(1)?.let { enc ->
            val decoded = runCatching { java.net.URLDecoder.decode(enc, "UTF-8") }.getOrDefault(enc)
            val cleaned = formatCleanMerchant(decoded)
            if (cleaned.length >= 3 && cleaned.any { it.isLetter() }) return cleaned
        }

        val lines = text.lines().map { it.trim() }.filter { it.isNotEmpty() }
        val gstinIdx = lines.indexOfFirst {
            Regex("""\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b""").containsMatchIn(it)
        }
        if (gstinIdx > 0) {
            val prev = formatCleanMerchant(lines[gstinIdx - 1].substringBefore('|'))
            if (prev.length >= 3 && prev.any { it.isLetter() } &&
                !Regex("""\b(?:invoice|bill|receipt|tax|total)\b""", RegexOption.IGNORE_CASE).containsMatchIn(prev)
            ) return prev
        }

        Regex("""@([a-z0-9][a-z0-9\-]{1,30})\.(?:com|in|co|io|net|org)\b""", RegexOption.IGNORE_CASE)
            .find(text)?.groupValues?.getOrNull(1)?.let { domain ->
                val cleaned = domain.replace('-', ' ').trim()
                    .split(' ').joinToString(" ") { it.replaceFirstChar { c -> c.uppercase(Locale.ENGLISH) } }
                if (cleaned.length >= 3) return cleaned
            }

        return ""
    }

    fun resolveCleanDocTitle(title: String, docType: DocType): String {
        val trimmed = title.trim()
        return trimmed.ifEmpty { "${docType.label} Item" }
    }

    fun parseFlexibleDate(raw: String, refDate: LocalDate = LocalDate.now(ZoneOffset.UTC)): LocalDate? {
        // Normalize: collapse whitespace, strip ordinals (15th → 15), drop a
        // trailing period/comma, and fold dotted month abbreviations.
        var cleaned = raw.trim().replace(Regex("""\s+"""), " ")
        cleaned = Regex("""(\d)(?:st|nd|rd|th)\b""", RegexOption.IGNORE_CASE).replace(cleaned) { it.groupValues[1] }
        cleaned = cleaned.replace(Regex("""\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.""", RegexOption.IGNORE_CASE)) { it.groupValues[1] }
        cleaned = cleaned.trimEnd('.', ',').trim()
        if (cleaned.isEmpty()) return null
        val low = cleaned.lowercase(Locale.ENGLISH)

        if (low == "tomorrow") return refDate.plusDays(1)
        if (low == "today") return refDate

        // Relative durations: "in 5 days", "within 10 days", "after 2 weeks".
        Regex("""\b(?:in|within|after)\s+(\d{1,3})\s*(days?|weeks?|months?)\b""", RegexOption.IGNORE_CASE)
            .find(low)?.let { m ->
                val n = m.groupValues[1].toLongOrNull() ?: return@let
                val unit = m.groupValues[2]
                return when {
                    unit.startsWith("week") -> refDate.plusWeeks(n)
                    unit.startsWith("month") -> refDate.plusMonths(n)
                    else -> refDate.plusDays(n)
                }
            }

        // Weekday-relative: "next Monday" / "this Friday" / bare "on Tuesday".
        val weekdayNames = mapOf(
            "monday" to DayOfWeek.MONDAY, "tuesday" to DayOfWeek.TUESDAY,
            "wednesday" to DayOfWeek.WEDNESDAY, "thursday" to DayOfWeek.THURSDAY,
            "friday" to DayOfWeek.FRIDAY, "saturday" to DayOfWeek.SATURDAY,
            "sunday" to DayOfWeek.SUNDAY,
        )
        Regex("""\b(?:(next|this|coming)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b""")
            .find(low)?.let { m ->
                val dow = weekdayNames[m.groupValues[2]] ?: return@let
                val prefix = m.groupValues[1]
                val nextOccurrence = refDate.with(TemporalAdjusters.nextOrSame(dow))
                return when (prefix) {
                    "this" -> nextOccurrence
                    "next", "coming" -> if (nextOccurrence == refDate) nextOccurrence.plusWeeks(1) else nextOccurrence
                    else -> nextOccurrence
                }
            }

        // Month-day without year ("15 Dec", "Dec 15"): next occurrence.
        parseMonthDayNoYear(cleaned, refDate)?.let { return it }

        val fmts = listOf(
            DateTimeFormatter.ISO_LOCAL_DATE,
            DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("MMM d, yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("MMMM d, yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("MMM d yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("MMMM d yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("dd/MM/yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("dd-MM-yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("yyyy/MM/dd", Locale.ENGLISH),
        )
        for (fmt in fmts) {
            val parsed = runCatching { LocalDate.parse(cleaned, fmt) }.getOrNull() ?: continue
            // Plausibility: reject wild OCR years unless a 4-digit year was printed.
            val explicitYear = Regex("""\b(19|20)\d{2}\b""").containsMatchIn(cleaned)
            val daysFromRef = kotlin.math.abs(ChronoUnit.DAYS.between(refDate, parsed))
            if (!explicitYear && daysFromRef > 800L) continue
            return parsed
        }

        // Bare dd/MM (no year): day-first (Indian convention), next occurrence.
        Regex("""^(\d{1,2})[/-](\d{1,2})$""").matchEntire(cleaned)?.let { m ->
            val d = m.groupValues[1].toIntOrNull() ?: return@let
            val mo = m.groupValues[2].toIntOrNull() ?: return@let
            val candidate = runCatching { MonthDay.of(mo, d).atYear(refDate.year) }.getOrNull() ?: return@let
            val resolved = if (candidate.isBefore(refDate)) candidate.plusYears(1) else candidate
            if (ChronoUnit.DAYS.between(refDate, resolved) in 0..800) return resolved
        }

        return null
    }

    private fun parseMonthDayNoYear(cleaned: String, refDate: LocalDate): LocalDate? {
        val patterns = listOf(
            Regex("""^\s*(\d{1,2})\s+([A-Za-z]{3,9})\s*$"""),
            Regex("""^\s*([A-Za-z]{3,9})\s+(\d{1,2})\s*$"""),
        )
        for (pat in patterns) {
            val m = pat.matchEntire(cleaned) ?: continue
            val g1 = m.groupValues[1]; val g2 = m.groupValues[2]
            val day = (if (g1.all { it.isDigit() }) g1 else g2).toIntOrNull() ?: continue
            val monthName = if (g1.all { it.isDigit() }) g2 else g1
            val month = monthFromName(monthName) ?: continue
            val candidate = runCatching { MonthDay.of(month, day).atYear(refDate.year) }.getOrNull() ?: continue
            val resolved = if (candidate.isBefore(refDate)) candidate.plusYears(1) else candidate
            if (ChronoUnit.DAYS.between(refDate, resolved) in 0..800) return resolved
        }
        return null
    }

    private fun monthFromName(name: String): java.time.Month? {
        val key = name.lowercase(Locale.ENGLISH).trimEnd('.')
        val pairs = listOf(
            "january" to java.time.Month.JANUARY, "jan" to java.time.Month.JANUARY,
            "february" to java.time.Month.FEBRUARY, "feb" to java.time.Month.FEBRUARY,
            "march" to java.time.Month.MARCH, "mar" to java.time.Month.MARCH,
            "april" to java.time.Month.APRIL, "apr" to java.time.Month.APRIL,
            "may" to java.time.Month.MAY,
            "june" to java.time.Month.JUNE, "jun" to java.time.Month.JUNE,
            "july" to java.time.Month.JULY, "jul" to java.time.Month.JULY,
            "august" to java.time.Month.AUGUST, "aug" to java.time.Month.AUGUST,
            "september" to java.time.Month.SEPTEMBER, "sep" to java.time.Month.SEPTEMBER, "sept" to java.time.Month.SEPTEMBER,
            "october" to java.time.Month.OCTOBER, "oct" to java.time.Month.OCTOBER,
            "november" to java.time.Month.NOVEMBER, "nov" to java.time.Month.NOVEMBER,
            "december" to java.time.Month.DECEMBER, "dec" to java.time.Month.DECEMBER,
        )
        return pairs.firstOrNull { it.first == key }?.second
    }
}
