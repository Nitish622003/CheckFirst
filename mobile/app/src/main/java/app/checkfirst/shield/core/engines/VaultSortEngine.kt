package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.utils.Formatters
import java.util.Locale

/**
 * User-selectable Vault ordering (Stage 2A-G5).
 *
 * Sort is applied only when the search query is blank; during search the
 * relevance ranking from [VaultSearchEngine] remains primary. Amount sorting
 * groups by currency first (alphabetical — comparing minor units across
 * currencies without conversion would be meaningless for a global vault),
 * then descending amount within each group; documents without an amount
 * sort last within their currency group.
 */
enum class VaultSortMode(val wireId: String, val label: String) {
    NEWEST("newest", "Newest"),
    OLDEST("oldest", "Oldest"),
    AMOUNT_DESC("amount_desc", "Amount ↓"),
    MERCHANT_ASC("merchant_asc", "Merchant A–Z");

    /** Next mode in the compact Vault filter-row cycle. */
    fun next(): VaultSortMode = entries[(ordinal + 1) % entries.size]

    companion object {
        fun fromWireId(value: String?): VaultSortMode =
            entries.firstOrNull { it.wireId == value } ?: NEWEST
    }
}

object VaultSortEngine {
    fun sort(documents: List<DocumentRecord>, mode: VaultSortMode): List<DocumentRecord> {
        if (documents.size < 2) return documents
        return when (mode) {
            VaultSortMode.NEWEST -> documents.sortedWith(
                compareByDescending<DocumentRecord> { documentTimeMillis(it) }
                    .thenByDescending { it.createdAtUtc }
                    .thenBy { it.id },
            )
            VaultSortMode.OLDEST -> documents.sortedWith(
                compareBy<DocumentRecord> { documentTimeMillis(it) }
                    .thenBy { it.createdAtUtc }
                    .thenBy { it.id },
            )
            VaultSortMode.AMOUNT_DESC -> documents.sortedWith(
                compareBy<DocumentRecord> { it.currency.uppercase(Locale.ROOT) }
                    .thenByDescending { it.amountMinor ?: Long.MIN_VALUE }
                    .thenByDescending { documentTimeMillis(it) }
                    .thenBy { it.id },
            )
            VaultSortMode.MERCHANT_ASC -> documents.sortedWith(
                compareBy<DocumentRecord> { merchantKey(it) }
                    .thenByDescending { documentTimeMillis(it) }
                    .thenBy { it.title.lowercase(Locale.ENGLISH) }
                    .thenBy { it.id },
            )
        }
    }

    private fun documentTimeMillis(doc: DocumentRecord): Long =
        Formatters.parseUtcMillis(doc.docDateUtc ?: doc.createdAtUtc) ?: Long.MIN_VALUE

    private fun merchantKey(doc: DocumentRecord): String =
        (doc.merchant?.takeIf { it.isNotBlank() } ?: doc.title)
            .lowercase(Locale.ENGLISH)
            .trim()
}
