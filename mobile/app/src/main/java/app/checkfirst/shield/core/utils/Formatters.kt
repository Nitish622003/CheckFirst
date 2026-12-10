package app.checkfirst.shield.core.utils

import app.checkfirst.shield.core.domain.CountdownInfo
import app.checkfirst.shield.core.domain.DocType
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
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

    fun parseAmountToMinor(raw: String): Long? {
        val stripped = raw.replace(Regex("""[^\d.,-]"""), "").trim()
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
        return if (cleaned.length > 36) cleaned.take(35).trimEnd() + "…" else cleaned
    }

    fun resolveCleanDocTitle(title: String, docType: DocType): String {
        val trimmed = title.trim()
        return trimmed.ifEmpty { "${docType.label} Item" }
    }

    fun parseFlexibleDate(raw: String, refDate: LocalDate = LocalDate.now(ZoneOffset.UTC)): LocalDate? {
        val cleaned = raw.trim().replace(Regex("""\s+"""), " ")
        if (cleaned.equals("tomorrow", ignoreCase = true)) return refDate.plusDays(1)
        if (cleaned.equals("today", ignoreCase = true)) return refDate

        Regex("""\bin\s+(\d{1,3})\s*(days?|weeks?|months?)\b""", RegexOption.IGNORE_CASE)
            .find(cleaned)?.let { m ->
                val n = m.groupValues[1].toLongOrNull() ?: return@let
                val unit = m.groupValues[2].lowercase(Locale.ENGLISH)
                return when {
                    unit.startsWith("week") -> refDate.plusWeeks(n)
                    unit.startsWith("month") -> refDate.plusMonths(n)
                    else -> refDate.plusDays(n)
                }
            }

        val fmts = listOf(
            DateTimeFormatter.ISO_LOCAL_DATE,
            DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("MMM d, yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("MMMM d, yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("MMM d yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("dd/MM/yyyy", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("dd-MM-yyyy", Locale.ENGLISH),
        )
        for (fmt in fmts) {
            val parsed = runCatching { LocalDate.parse(cleaned, fmt) }.getOrNull()
            if (parsed != null) return parsed
        }
        return null
    }
}
