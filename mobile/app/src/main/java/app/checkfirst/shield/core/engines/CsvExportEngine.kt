package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.utils.Formatters

/**
 * Spreadsheet/tax CSV export for Vault documents (Stage 2B-H2 core,
 * wired into the UI via the existing `shareCacheFile(..., "text/csv", ...)`
 * path). Pure JVM — no Android deps — so it is unit-testable directly.
 *
 * Columns: date,title,merchant,type,amount,currency,tags
 *  - date: docDateUtc falling back to createdAtUtc, ISO date part (yyyy-MM-dd).
 *  - amount: integer-minor rendered as a plain decimal (e.g. 1234.50);
 *    empty when the document has no amount.
 *  - tags: semicolon-joined (commas stay inside the quoted field per RFC 4180).
 * Rows are emitted in input order; soft-deleted documents are excluded here
 * as a safety net even though callers normally pass the live filter only.
 */
object CsvExportEngine {

    const val HEADER = "date,title,merchant,type,amount,currency,tags"

    fun buildCsv(documents: List<DocumentRecord>): String {
        val sb = StringBuilder()
        sb.append(HEADER).append("\r\n")
        for (doc in documents) {
            if (doc.deletedAtUtc != null) continue
            sb.append(csvRow(doc)).append("\r\n")
        }
        return sb.toString()
    }

    private fun csvRow(doc: DocumentRecord): String {
        val date = (doc.docDateUtc ?: doc.createdAtUtc).take(10)
        val amount = doc.amountMinor?.let { Formatters.formatMinorDecimal(it, doc.currency) }.orEmpty()
        return listOf(
            date,
            doc.title,
            doc.merchant.orEmpty(),
            doc.docType.wireId,
            amount,
            doc.currency,
            doc.tags.joinToString(";"),
        ).joinToString(",") { escape(it) }
    }

    /** RFC 4180: quote when the field contains comma, quote, CR, or LF; double embedded quotes. */
    internal fun escape(field: String): String {
        val needsQuote = field.any { it == ',' || it == '"' || it == '\r' || it == '\n' }
        if (!needsQuote) return field
        return "\"" + field.replace("\"", "\"\"") + "\""
    }
}
