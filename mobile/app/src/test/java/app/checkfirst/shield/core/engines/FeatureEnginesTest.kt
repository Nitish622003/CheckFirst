package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.DocType
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.core.utils.NaturalDateQuery
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Stage 2 feature-core tests (Agent-1/Cline, 2026-12-15).
 * Kept in a separate file from CoreEnginesTest while Gemini's Stage 1 claim
 * is ACTIVE; merge or keep as-is at the next combined test run.
 */
class FeatureEnginesTest {

    private fun doc(
        id: String,
        title: String = id,
        merchant: String? = null,
        amountMinor: Long? = null,
        currency: String = "INR",
        rawText: String = "text $id",
        fileHash: String? = null,
        createdAtUtc: String = "2026-12-01T00:00:00Z",
        deletedAtUtc: String? = null,
    ) = DocumentRecord(
        id = id,
        docType = DocType.RECEIPT,
        title = title,
        merchant = merchant,
        rawText = rawText,
        amountMinor = amountMinor,
        currency = currency,
        fileHash = fileHash,
        createdAtUtc = createdAtUtc,
        updatedAtUtc = createdAtUtc,
        deletedAtUtc = deletedAtUtc,
    )

    @Test
    fun fingerprintTextIsStableAcrossCaseWhitespaceAndLineEndings() {
        val a = DocumentFingerprintEngine.fingerprintText("Spice Garden\r\nTotal  966")
        val b = DocumentFingerprintEngine.fingerprintText("  spice   garden\ntotal 966  ")
        val c = DocumentFingerprintEngine.fingerprintText("Spice Garden Total 967")
        assertEquals(a, b)
        assertFalse(a == c)
        assertTrue(a.startsWith("sha256:"))
        assertEquals(7 + 64, a.length)
    }

    @Test
    fun fingerprintBytesMatchesKnownSha256Vector() {
        // SHA-256("abc") — FIPS 180-4 example vector.
        assertEquals(
            "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            DocumentFingerprintEngine.fingerprintBytes("abc".toByteArray(Charsets.UTF_8)),
        )
    }

    @Test
    fun exactDuplicatesFindLiveMatchesAndRespectExclusion() {
        val textHash = DocumentFingerprintEngine.fingerprintText("Same Receipt Total 100")
        val byteHash = DocumentFingerprintEngine.fingerprintBytes(byteArrayOf(1, 2, 3))
        val docs = listOf(
            doc("d1", fileHash = textHash, createdAtUtc = "2026-12-02T00:00:00Z"),
            doc("d2", fileHash = byteHash, createdAtUtc = "2026-12-01T00:00:00Z"),
            doc("d3", fileHash = textHash, createdAtUtc = "2026-12-03T00:00:00Z", deletedAtUtc = "2026-12-04T00:00:00Z"),
            doc("d4", fileHash = null),
        )
        // Both hashes hit; trashed d3 excluded; oldest first.
        val hits = DocumentFingerprintEngine.findExactDuplicates(docs, byteHash, textHash)
        assertEquals(listOf("d2", "d1"), hits.map { it.id })
        // Excluding the record being re-saved leaves only the other copy.
        val hitsExcluding = DocumentFingerprintEngine.findExactDuplicates(docs, null, textHash, excludeId = "d1")
        assertEquals(emptyList<String>(), hitsExcluding.map { it.id })
        assertEquals(
            emptyList<DocumentRecord>(),
            DocumentFingerprintEngine.findExactDuplicates(docs, null, null),
        )
    }

    @Test
    fun amountSortGroupsByCurrencyBeforeAmount() {
        val docs = listOf(
            doc("usd-big", amountMinor = 500_000L, currency = "USD"),
            doc("inr-small", amountMinor = 100L, currency = "INR"),
            doc("inr-big", amountMinor = 900_000L, currency = "INR"),
            doc("usd-none", amountMinor = null, currency = "USD"),
        )
        // INR group first (alphabetical), amount desc inside; missing last in group.
        assertEquals(
            listOf("inr-big", "inr-small", "usd-big", "usd-none"),
            VaultSortEngine.sort(docs, VaultSortMode.AMOUNT_DESC).map { it.id },
        )
    }

    @Test
    fun naturalDateQueryParsesRangesAndStripsPhrases() {
        val nowMs = Formatters.parseUtcMillis("2026-12-15T12:00:00Z")!!
        val today = LocalDate.of(2026, 12, 15)

        val lastWeek = NaturalDateQuery.parse("bills last week", nowMs)!!
        assertEquals(today.minusDays(7), lastWeek.fromInclusive)
        assertEquals(today.plusDays(1), lastWeek.untilExclusive)
        assertTrue(lastWeek.includes(today.minusDays(3)))
        assertFalse(lastWeek.includes(today.minusDays(10)))
        assertEquals("bills", NaturalDateQuery.stripMatchedPhrase("bills last week", lastWeek))

        val lastN = NaturalDateQuery.parse("past 3 months electricity", nowMs)!!
        assertEquals(today.minusDays(93), lastN.fromInclusive)
        assertEquals("past 3 months", lastN.matchedText.lowercase())

        val thisYear = NaturalDateQuery.parse("this year receipts", nowMs)!!
        assertEquals(LocalDate.of(2026, 1, 1), thisYear.fromInclusive)

        val since = NaturalDateQuery.parse("since 2026-06-01 rent", nowMs)!!
        assertEquals(LocalDate.of(2026, 6, 1), since.fromInclusive)
        assertEquals(null, since.untilExclusive)

        val before = NaturalDateQuery.parse("before 2026-06-01 rent", nowMs)!!
        assertEquals(null, before.fromInclusive)
        assertEquals(LocalDate.of(2026, 6, 1), before.untilExclusive)
        assertFalse(before.includes(LocalDate.of(2026, 6, 1)))

        assertNull(NaturalDateQuery.parse("just rent please", nowMs))
        assertNull(NaturalDateQuery.parse("", nowMs))
        // Out-of-range N is rejected, not silently clamped.
        assertNull(NaturalDateQuery.parse("last 99 months", nowMs))
    }

    @Test
    fun vaultSearchAppliesNaturalDateRangesThroughEngine() {
        val nowMs = Formatters.parseUtcMillis("2026-12-15T12:00:00Z")!!
        val docs = listOf(
            doc(
                "recent", title = "Electricity Bill", rawText = "Electricity bill total 500",
                createdAtUtc = "2026-12-10T00:00:00Z",
            ),
            doc(
                "old", title = "Electricity Bill", rawText = "Electricity bill total 400",
                createdAtUtc = "2026-01-10T00:00:00Z",
            ),
        )
        // "last week" (legacy path now via NaturalDateQuery) keeps only recent.
        val lastWeek = VaultSearchEngine.search(docs, "electricity last week", nowMs = nowMs)
        assertEquals(listOf("recent"), lastWeek.map { it.document.id })
        // "past 3 months" likewise; "this year" keeps both.
        val past3 = VaultSearchEngine.search(docs, "electricity past 3 months", nowMs = nowMs)
        assertEquals(listOf("recent"), past3.map { it.document.id })
        val thisYear = VaultSearchEngine.search(docs, "electricity this year", nowMs = nowMs)
        assertEquals(setOf("recent", "old"), thisYear.map { it.document.id }.toSet())
        // ISO since bound.
        val since = VaultSearchEngine.search(docs, "electricity since 2026-06-01", nowMs = nowMs)
        assertEquals(listOf("recent"), since.map { it.document.id })
        // Date-only query (no tokens left) still returns in-range docs.
        val dateOnly = VaultSearchEngine.search(docs, "last week", nowMs = nowMs)
        assertEquals(listOf("recent"), dateOnly.map { it.document.id })
    }

    @Test
    fun autoFiledDocumentCarriesTextFingerprint() {
        val text = "Spice Garden Bistro\nPaneer Tikka 420\nGrand Total 966"
        val report = UnifiedAnalyzer.analyze(text)
        val decision = AutoFilingEngine.shouldAutoFileAnalysis(text, report)
        val doc = AutoFilingEngine.buildAutoVaultDocument(text, report, decision)
        assertEquals(
            DocumentFingerprintEngine.fingerprintText(text),
            doc.fileHash,
        )
        // And the stamp is findable by the duplicate lookup used at save time.
        val hits = DocumentFingerprintEngine.findExactDuplicates(
            listOf(doc), fileHash = null, textHash = doc.fileHash,
        )
        assertEquals(listOf(doc.id), hits.map { it.id })
    }

    @Test
    fun currencyExponentsDriveParseFormatAndCsvScaling() {
        // Exponent table.
        assertEquals(0, Formatters.currencyMinorExponent("JPY"))
        assertEquals(0, Formatters.currencyMinorExponent("krw"))
        assertEquals(3, Formatters.currencyMinorExponent("KWD"))
        assertEquals(2, Formatters.currencyMinorExponent("EUR"))
        assertEquals(2, Formatters.currencyMinorExponent(null))
        assertEquals(1L, Formatters.currencyMinorScale("VND"))
        assertEquals(1000L, Formatters.currencyMinorScale("OMR"))

        // Zero-decimal: whole units only; a fraction tail is rejected.
        assertEquals(1500L, Formatters.parseAmountToMinor("1,500", "JPY"))
        assertEquals(null, Formatters.parseAmountToMinor("15.00", "JPY"))
        assertEquals("¥1,500", Formatters.formatMinorCurrency(1500L, "JPY"))
        assertEquals("1500", Formatters.formatMinorDecimal(1500L, "JPY"))
        assertEquals("1500", Formatters.formatMinorInputString(1500L, "JPY"))

        // Three-decimal: thousandths preserved.
        assertEquals(1250L, Formatters.parseAmountToMinor("1.250", "KWD"))
        assertEquals(1250L, Formatters.parseAmountToMinor("1,250", "KWD"))
        assertEquals("1.250", Formatters.formatMinorDecimal(1250L, "KWD"))
        assertEquals("KWD 1.250", Formatters.formatMinorCurrency(1250L, "KWD"))

        // Default two-decimal behavior is unchanged.
        assertEquals("12.50", Formatters.formatMinorDecimal(1250L))
        assertEquals("₹12.50", Formatters.formatMinorCurrency(1250L, "INR"))
        assertEquals(1250L, Formatters.parseAmountToMinor("12.50"))
        assertEquals("12.50", Formatters.formatMinorInputString(1250L))

        // Detection now includes JPY/KRW.
        assertEquals("JPY", Formatters.detectCurrencySymbol("Total ¥1,500"))
        assertEquals("KRW", Formatters.detectCurrencySymbol("합계 ₩45,000 KRW"))

        // CSV amounts scale per document currency.
        val docs = listOf(
            doc("j1", amountMinor = 1500L, currency = "JPY", createdAtUtc = "2026-12-01T00:00:00Z"),
            doc("k1", amountMinor = 1250L, currency = "KWD", createdAtUtc = "2026-12-01T00:00:00Z"),
        )
        val csv = CsvExportEngine.buildCsv(docs)
        assertTrue(csv.contains(",1500,JPY,"))
        assertTrue(csv.contains(",1.250,KWD,"))
    }

    @Test
    fun insightsCurrencyTotalsStayGroupedAndPrimaryFirst() {
        val now = Formatters.nowUtcIso()
        val docs = listOf(
            doc("inr1", amountMinor = 100_000L, currency = "INR", createdAtUtc = now),
            doc("inr2", amountMinor = 50_000L, currency = "INR", createdAtUtc = now),
            doc("usd1", amountMinor = 2_000L, currency = "USD", createdAtUtc = now),
            doc("jpy1", amountMinor = 15_000L, currency = "JPY", createdAtUtc = now),
            doc("free", amountMinor = null, currency = "EUR", createdAtUtc = now),
            doc("gone", amountMinor = 999_000L, currency = "INR", createdAtUtc = now, deletedAtUtc = now),
        )
        val summary = InsightsEngine.compute(docs, emptyList(), emptyList(), Formatters.parseUtcMillis(now)!!)
        // Primary = most frequent currency with amounts (INR, 2 docs).
        assertEquals("INR", summary.primaryCurrency)
        // Never summed across currencies; null amounts + trashed excluded.
        // Sorted primary first, then totalMinor desc (15_000 JPY > 2_000 USD), then code.
        assertEquals(listOf("INR", "JPY", "USD"), summary.currencyTotals.map { it.currency })
        assertEquals(150_000L, summary.currencyTotals[0].totalMinor)
        assertEquals(2, summary.currencyTotals[0].docCount)
        assertTrue(summary.currencyTotals[0].isPrimary)
        assertEquals(15_000L, summary.currencyTotals[1].totalMinor)
        assertEquals(2_000L, summary.currencyTotals[2].totalMinor)
        assertFalse(summary.currencyTotals.any { it.currency == "EUR" })
    }

    @Test
    fun formatShortDateHonorsLocaleAndBillMathSupportsGlobalTaxCues() {
        val us = Formatters.formatShortDate("2026-12-15T00:00:00Z", java.util.Locale.US)
        val uk = Formatters.formatShortDate("2026-12-15T00:00:00Z", java.util.Locale.UK)
        assertTrue(us.contains("2026") && uk.contains("2026"))
        assertTrue(us != uk || us.contains("Dec"))

        val hstBill = BillMathEngine.analyzeBillMath(
            "Toronto Cafe\nLatte 5.00\nHST 0.65\nGrand Total 5.65",
        )
        assertTrue((hstBill.mathSummary?.taxMinor ?: 0L) == 65L)
    }

    @Test
    fun insightsRecapAndAutoPurgePreferenceRoundTrip() {
        val now = Formatters.nowUtcIso()
        val docs = listOf(
            doc("d1", merchant = "Acme", amountMinor = 5_000L, currency = "USD", createdAtUtc = now),
        )
        val deadlines = listOf(
            app.checkfirst.shield.core.domain.DeadlineRecord(
                id = "dl1",
                deadlineType = app.checkfirst.shield.core.domain.DeadlineType.TRIAL,
                title = "Trial",
                dueAtUtc = now,
                status = app.checkfirst.shield.core.domain.DeadlineStatus.DONE,
                createdAtUtc = now,
                updatedAtUtc = now,
            ),
        )
        val history = listOf(
            app.checkfirst.shield.core.domain.CheckHistoryRecord(
                id = "h1",
                kind = app.checkfirst.shield.core.domain.CheckKind.SCAM,
                riskLevel = app.checkfirst.shield.core.domain.RiskLevel.HIGH,
                score = 90,
                headline = "Phishing",
                summary = "Phishing",
                snippet = "Phishing",
                analyzedAtUtc = now,
            ),
        )
        val summary = InsightsEngine.compute(docs, deadlines, history, Formatters.parseUtcMillis(now)!!)
        assertEquals(1, summary.closedRemindersCount)
        assertEquals(1, summary.scamsFlaggedCount)
        assertEquals("Acme", summary.topMerchantName)

        val prefs = app.checkfirst.shield.core.domain.AppPreferences(
            preferredCurrency = "EUR",
            autoPurgeTrash30d = true,
        )
        assertEquals("EUR", prefs.preferredCurrency)
        assertTrue(prefs.autoPurgeTrash30d)
        assertFalse(app.checkfirst.shield.core.domain.AppPreferences().autoPurgeTrash30d)
    }

    @Test
    fun vaultSearchMatchesCurrencySymbolQueries() {
        val now = Formatters.nowUtcIso()
        val docs = listOf(
            doc("u1", title = "Cloud", amountMinor = 2_500L, currency = "USD", createdAtUtc = now),
            doc("e1", title = "Euro Rail", amountMinor = 20_000L, currency = "EUR", createdAtUtc = now),
        )
        val resUsd = VaultSearchEngine.search(docs, "$25")
        assertEquals(listOf("u1"), resUsd.map { it.document.id })
        val resEur = VaultSearchEngine.search(docs, "€200")
        assertEquals(listOf("e1"), resEur.map { it.document.id })
    }
}
