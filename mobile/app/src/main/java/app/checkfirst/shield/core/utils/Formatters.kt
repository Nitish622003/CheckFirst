package app.checkfirst.shield.core.utils

import app.checkfirst.shield.core.domain.BillingCycle
import app.checkfirst.shield.core.domain.CountdownInfo
import app.checkfirst.shield.core.domain.DocType
import java.text.NumberFormat
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.MonthDay
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters
import java.util.Locale
import java.util.UUID

object Formatters {
    // Hoisted pattern vals (was Regex(...) compiled per call).
    private val NON_NUMERIC_STRIP_REGEX = Regex("""[^\d.,-]""")
    private val INR_CURRENCY_REGEX = Regex("""[₹]|\bINR\b|\bRs\.?(?=\s*\d|\b)""", RegexOption.IGNORE_CASE)
    private val EUR_CURRENCY_REGEX = Regex("""[€]|\bEUR\b""", RegexOption.IGNORE_CASE)
    private val GBP_CURRENCY_REGEX = Regex("""[£]|\bGBP\b""", RegexOption.IGNORE_CASE)
    private val USD_CURRENCY_REGEX = Regex("""[$]|\bUSD\b""", RegexOption.IGNORE_CASE)
    private val JPY_CURRENCY_REGEX = Regex("""[¥]|JPY""", RegexOption.IGNORE_CASE)
    private val KRW_CURRENCY_REGEX = Regex("""[₩]|\bKRW\b""", RegexOption.IGNORE_CASE)
    private val MERCHANT_PREFIX_REGEX = Regex("""^(?:from|sender|subject|merchant)\s*:\s*""", RegexOption.IGNORE_CASE)
    private val HTML_TAG_REGEX = Regex("""<[^>]+>""")
    private val GSTIN_REGEX = Regex("""\bGSTIN[:\s]*\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b""", RegexOption.IGNORE_CASE)
    private val GSTIN_BARE_REGEX = Regex("""\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b""", RegexOption.IGNORE_CASE)
    private val MULTI_SPACE_REGEX = Regex("""\s{2,}""")

    // parseFlexibleDate patterns (were Regex(...) compiled per call; the
    // weekday table is also hoisted out of the per-call allocation).
    private val DATE_WHITESPACE_REGEX = Regex("""\s+""")
    private val ORDINAL_SUFFIX_REGEX = Regex("""(\d)(?:st|nd|rd|th)\b""", RegexOption.IGNORE_CASE)
    private val MONTH_ABBREV_DOT_REGEX = Regex("""\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.""", RegexOption.IGNORE_CASE)
    private val RELATIVE_DURATION_REGEX = Regex("""\b(?:in|within|after)\s+(\d{1,3})\s*(days?|weeks?|months?)\b""", RegexOption.IGNORE_CASE)
    private val WEEKDAY_RELATIVE_REGEX = Regex("""\b(?:(next|this|coming)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b""")
    private val EXPLICIT_YEAR_REGEX = Regex("""\b(19|20)\d{2}\b""")
    private val BARE_DAY_MONTH_REGEX = Regex("""^(\d{1,2})[/-](\d{1,2})$""")
    private val DATE_FORMATS: List<DateTimeFormatter> = listOf(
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
    private val WEEKDAY_NAMES: Map<String, DayOfWeek> = mapOf(
        "monday" to DayOfWeek.MONDAY, "tuesday" to DayOfWeek.TUESDAY,
        "wednesday" to DayOfWeek.WEDNESDAY, "thursday" to DayOfWeek.THURSDAY,
        "friday" to DayOfWeek.FRIDAY, "saturday" to DayOfWeek.SATURDAY,
        "sunday" to DayOfWeek.SUNDAY,
    )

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

    fun formatShortDate(iso: String?, locale: Locale = Locale.getDefault()): String {
        val ms = parseUtcMillis(iso) ?: return "Unknown date"
        return DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)
            .withLocale(locale)
            .withZone(ZoneOffset.UTC)
            .format(Instant.ofEpochMilli(ms))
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
            INR_CURRENCY_REGEX.containsMatchIn(text) -> "INR"
            EUR_CURRENCY_REGEX.containsMatchIn(text) -> "EUR"
            GBP_CURRENCY_REGEX.containsMatchIn(text) -> "GBP"
            USD_CURRENCY_REGEX.containsMatchIn(text) -> "USD"
            JPY_CURRENCY_REGEX.containsMatchIn(text) -> "JPY"
            KRW_CURRENCY_REGEX.containsMatchIn(text) -> "KRW"
            else -> "INR"
        }
    }

    /**
     * ISO 4217 minor-unit exponent (# of fractional digits per major unit).
     * Most currencies use 2; a well-known set uses 0 (JPY, KRW, VND, CLP,
     * ISK, UGX...) and a Gulf-state set uses 3 (KWD, BHD, IQD, JOD, LYD,
     * OMR, TND). Unknown codes default to 2 — the historical app behavior.
     * Amounts are stored as integer minor units, so the exponent only
     * changes parse/format scaling, never storage.
     */
    fun currencyMinorExponent(currency: String?): Int =
        when (currency?.uppercase(Locale.ENGLISH)) {
            "JPY", "KRW", "VND", "CLP", "ISK", "UGX", "XAF", "XOF", "XPF",
            "BIF", "DJF", "GNF", "KMF", "MGA", "PYG", "RWF", "VUV" -> 0
            "KWD", "BHD", "IQD", "JOD", "LYD", "OMR", "TND" -> 3
            else -> 2
        }

    /** 10^exponent scaling factor for [currency] (1, 100, or 1000). */
    fun currencyMinorScale(currency: String?): Long {
        var scale = 1L
        repeat(currencyMinorExponent(currency)) { scale *= 10L }
        return scale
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

    fun parseAmountToMinor(raw: String, currency: String? = null): Long? {
        val stripped = repairOcrNumericToken(raw).replace(NON_NUMERIC_STRIP_REGEX, "").trim()
        if (stripped.isEmpty() || stripped == "-") return null
        val exponent = currencyMinorExponent(currency)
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
                // A single comma is a decimal separator only when its tail fits
                // the currency exponent (1..exp digits); otherwise it groups.
                if (afterComma.length in 1..exponent.coerceAtLeast(1) && stripped.count { it == ',' } == 1) {
                    stripped.replace(',', '.')
                } else {
                    stripped.replace(",", "")
                }
            }
            else -> stripped
        }
        return decimalStringToMinor(cleaned, exponent)
    }

    /**
     * Exact integer-string decimal → minor conversion (was `(d * 100.0).roundToLong()`):
     * splits on the single remaining `.`, pads/truncates the fraction to exactly
     * [exponent] digits (truncation matches the old rounding behavior at 2 digits
     * and is deterministic for longer OCR noise), and rejects anything that is
     * not digits with an optional leading `-`. No floating point anywhere.
     * Exponent 0 currencies reject any fraction (a "." tail is grouping noise).
     */
    private fun decimalStringToMinor(cleaned: String, exponent: Int = 2): Long? {
        if (cleaned.isEmpty() || cleaned == "-") return null
        val negative = cleaned.startsWith('-')
        val unsigned = if (negative) cleaned.substring(1) else cleaned
        if (unsigned.isEmpty() || unsigned.count { it == '.' } > 1) return null
        val intPart = unsigned.substringBefore('.')
        val fracPart = unsigned.substringAfter('.', "")
        if (intPart.isEmpty() && fracPart.isEmpty()) return null
        if (intPart.isNotEmpty() && !intPart.all { it.isDigit() }) return null
        if (!fracPart.all { it.isDigit() }) return null
        if (exponent == 0) {
            if (fracPart.isNotEmpty()) return null
            val whole = intPart.toLongOrNull() ?: return null
            return if (negative) -whole else whole
        }
        val scale = currencyMinorScaleForExponent(exponent)
        val major = intPart.toLongOrNull() ?: 0L
        val minorPart = fracPart.padEnd(exponent, '0').take(exponent).toLongOrNull() ?: 0L
        val total = major * scale + minorPart
        return if (negative) -total else total
    }

    private fun currencyMinorScaleForExponent(exponent: Int): Long {
        var scale = 1L
        repeat(exponent.coerceIn(0, 3)) { scale *= 10L }
        return scale
    }

    /** Integer per-person split rounded to nearest minor unit (no Double). */
    fun splitMinorEvenly(totalMinor: Long, ways: Int): Long {
        if (ways <= 0) return 0L
        return if (totalMinor >= 0L) (totalMinor + ways / 2L) / ways else -((-totalMinor + ways / 2L) / ways)
    }

    /** Integer yearly -> monthly equivalent rounded to nearest minor unit (no Double). */
    fun monthlyEquivalentMinor(amountMinor: Long, isYearly: Boolean): Long {
        if (!isYearly) return amountMinor
        return if (amountMinor >= 0L) (amountMinor + 6L) / 12L else -((-amountMinor + 6L) / 12L)
    }

    /**
     * Exact minor -> plain decimal input string, exponent-aware
     * (1250 INR -> "12.50"; 1250 JPY -> "1250"; 1250 KWD -> "1.250").
     * Omits the fraction when the minor part is zero (2-digit currencies).
     */
    fun formatMinorInputString(amountMinor: Long, currency: String? = null): String {
        val exponent = currencyMinorExponent(currency)
        val neg = amountMinor < 0L
        val abs = kotlin.math.abs(amountMinor)
        val prefix = if (neg) "-" else ""
        if (exponent == 0) return "$prefix$abs"
        val scale = currencyMinorScaleForExponent(exponent)
        val whole = abs / scale
        val frac = abs % scale
        return if (frac == 0L) {
            "$prefix$whole"
        } else {
            "$prefix$whole.${frac.toString().padStart(exponent, '0')}"
        }
    }

    fun formatMinorCurrency(minor: Long, currency: String = "INR"): String {
        val sym = when (currency.uppercase(Locale.ENGLISH)) {
            "USD", "CAD", "AUD", "NZD", "SGD", "HKD" -> "$"
            "EUR" -> "€"
            "GBP" -> "£"
            "JPY" -> "¥"
            "KRW" -> "₩"
            "INR" -> "₹"
            else -> "${currency.uppercase(Locale.ENGLISH)} "
        }
        val locale = if (currency.equals("INR", ignoreCase = true)) {
            Locale.Builder().setLanguage("en").setRegion("IN").build()
        } else {
            Locale.US
        }
        // Integer-only formatting: group the major part with a locale
        // NumberFormat over the Long major value (no Double division), and
        // append the exact exponent-digit minor part only when nonzero.
        val exponent = currencyMinorExponent(currency)
        val scale = currencyMinorScaleForExponent(exponent)
        val negative = minor < 0L
        val absMinor = if (negative) -minor else minor
        val major = absMinor / scale
        val frac = (absMinor % scale).toInt()
        val nf = NumberFormat.getNumberInstance(locale)
        nf.minimumFractionDigits = 0
        nf.maximumFractionDigits = 0
        val groupedMajor = nf.format(major)
        val fracText = if (exponent == 0 || frac == 0) "" else ".${frac.toString().padStart(exponent, '0')}"
        return "${if (negative) "-" else ""}$sym$groupedMajor$fracText"
    }

    /**
     * Integer-minor -> plain decimal string for spreadsheets ("1234.50").
     * Integer-only arithmetic (major/minor split); exactly [currency]'s
     * exponent fraction digits (2 by default) so spreadsheet parsers never
     * see thousands separators or symbols.
     */
    fun formatMinorDecimal(minor: Long, currency: String? = null): String {
        val exponent = currencyMinorExponent(currency)
        val negative = minor < 0L
        val absMinor = if (negative) -minor else minor
        val prefix = if (negative) "-" else ""
        if (exponent == 0) return "$prefix$absMinor"
        val scale = currencyMinorScaleForExponent(exponent)
        val major = absMinor / scale
        val frac = absMinor % scale
        return "$prefix$major.${frac.toString().padStart(exponent, '0')}"
    }

    /**
     * Next due instant for a recurring deadline (Stage 2A-G1 core).
     * Advances from the ORIGINAL due date by whole cycles (never from "now",
     * so the day-of-month anchor is preserved), skipping every cycle that is
     * already past. Month-end clamps via LocalDate.plusMonths semantics
     * (Jan 31 -> Feb 28 -> Mar 28... note the anchor drifts after a clamp;
     * acceptable for reminder purposes). Returns null for ONCE, blank, or
     * unparseable input. The same UTC time-of-day as [dueAtUtc] is preserved.
     */
    fun nextBillingDue(dueAtUtc: String?, cycle: BillingCycle, nowMs: Long = System.currentTimeMillis()): String? {
        if (cycle == BillingCycle.ONCE) return null
        val dueMs = parseUtcMillis(dueAtUtc) ?: return null
        val due = Instant.ofEpochMilli(dueMs).atZone(ZoneOffset.UTC)
        var next = due
        var guard = 0
        while (next.toInstant().toEpochMilli() <= nowMs && guard < 240) {
            next = if (cycle == BillingCycle.MONTHLY) next.plusMonths(1) else next.plusYears(1)
            guard++
        }
        return next.toInstant().toString()
    }

    /**
     * Human relative age for a past timestamp (Stage 2A-G3 core):
     * null/blank -> "Never"; same-day/future -> "Today";
     * 1d "Yesterday"; <30d "Nd ago"; else "Nmo ago" (30d months).
     */
    fun relativeAgeLabel(iso: String?, nowMs: Long = System.currentTimeMillis()): String {
        val ms = parseUtcMillis(iso) ?: return "Never"
        val days = ChronoUnit.DAYS.between(
            Instant.ofEpochMilli(ms).atZone(ZoneOffset.UTC).toLocalDate(),
            Instant.ofEpochMilli(nowMs).atZone(ZoneOffset.UTC).toLocalDate(),
        )
        return when {
            days <= 0L -> "Today"
            days == 1L -> "Yesterday"
            days < 30L -> "$days days ago"
            else -> "${days / 30L}mo ago"
        }
    }

    fun formatCleanMerchant(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        val cleaned = raw
            .replace(MERCHANT_PREFIX_REGEX, "")
            .replace(HTML_TAG_REGEX, "")
            .trim()
        val noNoise = cleaned
            .replace(GSTIN_REGEX, "")
            .replace(MULTI_SPACE_REGEX, " ")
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
            GSTIN_BARE_REGEX.containsMatchIn(it)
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
        var cleaned = raw.trim().replace(DATE_WHITESPACE_REGEX, " ")
        cleaned = ORDINAL_SUFFIX_REGEX.replace(cleaned) { it.groupValues[1] }
        cleaned = MONTH_ABBREV_DOT_REGEX.replace(cleaned) { it.groupValues[1] }
        cleaned = cleaned.trimEnd('.', ',').trim()
        if (cleaned.isEmpty()) return null
        val low = cleaned.lowercase(Locale.ENGLISH)

        if (low == "tomorrow") return refDate.plusDays(1)
        if (low == "today") return refDate

        // Relative durations: "in 5 days", "within 10 days", "after 2 weeks".
        RELATIVE_DURATION_REGEX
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
        WEEKDAY_RELATIVE_REGEX
            .find(low)?.let { m ->
                val dow = WEEKDAY_NAMES[m.groupValues[2]] ?: return@let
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

        for (fmt in DATE_FORMATS) {
            val parsed = runCatching { LocalDate.parse(cleaned, fmt) }.getOrNull() ?: continue
            // Plausibility: reject wild OCR years unless a 4-digit year was printed.
            val explicitYear = EXPLICIT_YEAR_REGEX.containsMatchIn(cleaned)
            val daysFromRef = kotlin.math.abs(ChronoUnit.DAYS.between(refDate, parsed))
            if (!explicitYear && daysFromRef > 800L) continue
            return parsed
        }

        // Bare dd/MM (no year): day-first (Indian convention), next occurrence.
        BARE_DAY_MONTH_REGEX.matchEntire(cleaned)?.let { m ->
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

    /** Device-locale ISO-4217 currency code fallback (Global-market default). */
    fun defaultCurrencyForLocale(locale: Locale = Locale.getDefault()): String =
        runCatching { java.util.Currency.getInstance(locale)?.currencyCode }
            .getOrNull()
            ?.takeIf { it.length == 3 }
            ?: "USD"
}
