package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.crypto.VaultBackupCrypto
import app.checkfirst.shield.core.domain.BillingCycle
import app.checkfirst.shield.core.domain.CheckHistoryRecord
import app.checkfirst.shield.core.domain.CheckKind
import app.checkfirst.shield.core.engines.BillMathEngine
import app.checkfirst.shield.core.engines.OcrVariantChooser
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DeadlineStatus
import app.checkfirst.shield.core.domain.DeadlineType
import app.checkfirst.shield.core.domain.DocType
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.domain.QrPayloadKind
import app.checkfirst.shield.core.domain.RiskLevel
import app.checkfirst.shield.core.domain.ThemeId
import app.checkfirst.shield.core.domain.UserTrustLists
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.native.ThreatFeedSyncWorker
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CoreEnginesTest {
    @Test
    fun detectsScamLinkUrgencyAndTyposquatting() {
        val text = "URGENT: Your HDFC Bank account will be blocked in 2 hrs! Verify KYC at http://hdfc-kyc-verify.xyz/login?utm_source=sms"
        val report = UnifiedAnalyzer.analyze(text)
        assertEquals(CheckKind.SCAM, report.kind)
        assertEquals(RiskLevel.HIGH, report.riskLevel)
        assertTrue(report.score >= 70)
        assertTrue(report.urlXRay.first().strippedTrackers.contains("utm_source"))
    }

    @Test
    fun auditsBillMathAndSpotsOptionalServiceCharge() {
        val bill = """
            Spice Garden Bistro
            Paneer Tikka Masala  420
            Butter Naan x2  240
            Fresh Lime Soda  180
            Service Charge 10%  84
            CGST + SGST 5%  42
            Grand Total  966
        """.trimIndent()
        val report = UnifiedAnalyzer.analyze(bill)
        assertEquals(CheckKind.BILL_MATH, report.kind)
        assertEquals(RiskLevel.WARN, report.riskLevel)
        val summary = report.mathSummary!!
        assertEquals(84000L, summary.itemsSubtotalMinor)
        assertEquals(8400L, summary.feesMinor)
        assertEquals(4200L, summary.taxMinor)
        assertEquals(96600L, summary.expectedTotalMinor)
    }

    @Test
    fun detectsFinePrintTrapsAndDeadlineHints() {
        val contract = """
            Your 7-day free trial automatically renews at ₹1,675/month unless cancelled 15 days prior.
            All fees are non-refundable and include an early termination fee.
        """.trimIndent()
        val report = UnifiedAnalyzer.analyze(contract)
        assertEquals(CheckKind.FINE_PRINT, report.kind)
        assertEquals(RiskLevel.HIGH, report.riskLevel)
        assertTrue(report.findings.any { it.tag == "LOCK-IN / EXIT FEE" })
        assertTrue(report.deadlineHints.any { it.deadlineType == DeadlineType.TRIAL })
        assertNotNull(report.suggestedReply)
    }

    @Test
    fun decodesCarePrescriptionAndRefillHint() {
        val rx = "Tab Metformin 500mg 1 BD PC for 30 days. HbA1c test next visit."
        val report = UnifiedAnalyzer.analyze(rx, CheckKind.CARE)
        assertEquals(CheckKind.CARE, report.kind)
        val care = report.careSummary!!
        assertTrue(care.decodedInstructions.any { it.code.contains("BD") })
        assertTrue(care.decodedInstructions.any { it.code == "PC" })
        assertTrue(care.labHighlights.any { "HbA1c" in it.marker })
    }

    @Test
    fun qrGuardInspectsUpiCollectAndPersonalHandles() {
        val res = QrGuard.inspectDecodedQrPayload("upi://collect?pa=refunddesk@ybl&tn=KYC+refund")
        assertEquals(QrPayloadKind.UPI_MANDATE, res.kind)
        assertEquals(RiskLevel.HIGH, res.riskLevel)
        assertTrue(res.upi?.isCollectOrMandate == true)
    }

    @Test
    fun apkInspectorFlagsDangerousSmsAndAccessibilityPermissions() {
        val report = ApkInspector.buildApkRiskReport(
            fileName = "hdfc_kyc_update.apk",
            permissions = listOf("android.permission.READ_SMS", "android.permission.BIND_ACCESSIBILITY_SERVICE"),
            packageName = "com.snapwork.hdfc.fake",
        )
        assertEquals(RiskLevel.HIGH, report.riskLevel)
        assertTrue(report.score >= 90)
    }

    @Test
    fun vaultSearchUsesSynonymsAndPinnedSort() {
        val now = Formatters.nowUtcIso()
        val docs = listOf(
            DocumentRecord("1", DocType.TICKET, "Vande Bharat Express Ticket", "IRCTC", "PNR 482 Coach C4", pinned = true, createdAtUtc = now, updatedAtUtc = now),
            DocumentRecord("2", DocType.BILL, "November Electricity Bill", "Tata Power", "Paid via UPI", pinned = false, createdAtUtc = now, updatedAtUtc = now),
        )
        val hits = VaultSearchEngine.search(docs, "train pnr")
        assertEquals(1, hits.size)
        assertEquals("1", hits.first().document.id)
    }

    @Test
    fun pbkdf2PinAndAesGcmBackupRoundTrip() {
        val hash = VaultBackupCrypto.hashPin("4829")
        assertTrue(VaultBackupCrypto.verifyPin("4829", hash))
        assertFalse(VaultBackupCrypto.verifyPin("0000", hash))

        val pkg = VaultBackupCrypto.encryptBackupJson("""{"hello":"world"}""", "secret-pass")
        val restored = VaultBackupCrypto.decryptBackupJson(pkg, "secret-pass")
        assertTrue(restored.contains("world"))
    }

    @Test
    fun spendPulseAggregatesMonthlySpendAndSubscriptions() {
        val nowMs = System.currentTimeMillis()
        val docs = listOf(
            DocumentRecord("d1", DocType.BILL, "Power Bill", "Tata Power", "Paid", amountMinor = 234000, currency = "INR", createdAtUtc = Formatters.daysAgoIso(2, nowMs), updatedAtUtc = Formatters.daysAgoIso(2, nowMs)),
        )
        val deadlines = listOf(
            DeadlineRecord("dl1", null, DeadlineType.SUBSCRIPTION, "Spotify", "Spotify", 17900, "INR", BillingCycle.MONTHLY, Formatters.daysFromNowIso(10, nowMs), DeadlineStatus.ACTIVE, Formatters.daysAgoIso(5, nowMs), Formatters.daysAgoIso(5, nowMs)),
        )
        val pulse = SpendPulseEngine.compute(docs, deadlines, nowMs)
        assertEquals(234000L, pulse.monthSpendMinor)
        assertEquals(17900L, pulse.monthlyRecurringMinor)
        assertEquals(ThemeId.THEME.wireId, "theme")
    }

    @Test
    fun formattersAvoidsSubstringCurrencyFalsePositivesAndHandlesEuropeanDecimals() {
        assertEquals("USD", Formatters.detectCurrencySymbol("2 hours work total $50"))
        assertEquals("EUR", Formatters.detectCurrencySymbol("Total EUR 12,50 due"))
        assertEquals(1250L, Formatters.parseAmountToMinor("€12,50"))
        assertEquals(124500L, Formatters.parseAmountToMinor("₹1,245.00"))
    }

    @Test
    fun urlForensicsDetectsUnicodeHomographAndIgnoresAtInQuery() {
        val idn = UrlForensics.inspectUrl("https://\u0430pple.com/login", { false }, UserTrustLists())
        assertEquals(RiskLevel.HIGH, idn.risk)
        assertTrue(idn.isPunycode)
        assertTrue(idn.rootDomain.startsWith("xn--"))

        val cleanQueryAt = UrlForensics.inspectUrl("https://example.com?email=user@test.com", { false }, UserTrustLists())
        assertFalse(cleanQueryAt.reasons.any { "@" in it })
        assertEquals("example.com", cleanQueryAt.rootDomain)
    }

    @Test
    fun qrGuardParsesEscapedWifiSsidCleanly() {
        val qr = QrGuard.inspectDecodedQrPayload("""WIFI:S:Home\;Net:1;T:WPA;P:secret;H:true;;""")
        assertEquals(QrPayloadKind.WIFI, qr.kind)
        assertEquals("Home;Net:1", qr.wifiSsid)
        assertEquals("WPA", qr.wifiEncryption)
        assertTrue(qr.wifiHidden)
    }

    @Test
    fun billMathDoesNotSubtractItemsContainingLess() {
        val bill = """
            Cafe Bill
            Sugar Less Tea  120
            Sandwich  180
            Grand Total  300
        """.trimIndent()
        val report = BillMathEngine.analyzeBillMath(bill)
        val math = report.mathSummary!!
        assertEquals(0L, math.discountMinor)
        assertEquals(30000L, math.expectedTotalMinor)
        assertEquals(RiskLevel.LOW, report.riskLevel)
    }

    @Test
    fun apkStreamExtractsPermissionsAndDetectsEmbeddedDropper() {
        val baos = java.io.ByteArrayOutputStream()
        java.util.zip.ZipOutputStream(baos).use { zos ->
            zos.putNextEntry(java.util.zip.ZipEntry("AndroidManifest.xml"))
            zos.write("android.permission.READ_SMS".toByteArray(Charsets.UTF_8))
            zos.closeEntry()
            zos.putNextEntry(java.util.zip.ZipEntry("assets/update.apk"))
            zos.write(byteArrayOf(0x50, 0x4B, 0x03, 0x04))
            zos.closeEntry()
        }
        val ext = ApkInspector.extractFromApkStream(java.io.ByteArrayInputStream(baos.toByteArray()))
        assertTrue("android.permission.READ_SMS" in ext.permissionsFound)
        assertTrue(ext.hasEmbeddedApk)
    }

    @Test
    fun anomalyDetectsDuplicateChargeWithinSevenDays() {
        val now = java.time.Instant.parse("2026-11-29T10:00:00Z").toEpochMilli()
        val twoDaysAgo = java.time.Instant.ofEpochMilli(now - 2 * 86_400_000L).toString()
        val docs = listOf(
            DocumentRecord(
                id = "doc-bistro-1", docType = DocType.BILL, title = "Spice Garden Bistro Receipt #401",
                merchant = "Spice Garden Bistro", rawText = "Spice Garden Bistro\nOrder #401\nGrand Total ₹1,490",
                amountMinor = 149_000, currency = "INR", docDateUtc = twoDaysAgo,
                createdAtUtc = twoDaysAgo, updatedAtUtc = twoDaysAgo,
            ),
        )
        val dup = AnomalyEngine.detectVaultAnomalies(
            candidateText = "Spice Garden Bistro\nOrder #402\nGrand Total ₹1,490",
            existingDocs = docs, referenceDateMs = now,
        )
        assertTrue(dup.any { it.kind == AnomalyKind.DUPLICATE_CHARGE && it.severity == "high" })

        // Same exact raw text must NOT self-flag.
        val selfCheck = AnomalyEngine.detectVaultAnomalies(
            candidateText = docs[0].rawText, existingDocs = docs, referenceDateMs = now,
        )
        assertTrue(selfCheck.isEmpty())
    }

    @Test
    fun anomalyDetectsPriceHikeAtLeast12Percent() {
        val now = java.time.Instant.parse("2026-11-29T10:00:00Z").toEpochMilli()
        val thirtyDaysAgo = java.time.Instant.ofEpochMilli(now - 30 * 86_400_000L).toString()
        val docs = listOf(
            DocumentRecord(
                id = "doc-net-1", docType = DocType.BILL, title = "Act Fibernet Monthly Plan",
                merchant = "Act Fibernet", rawText = "Act Fibernet Invoice Sept\nTotal ₹1,099",
                amountMinor = 109_900, currency = "INR", docDateUtc = thirtyDaysAgo,
                createdAtUtc = thirtyDaysAgo, updatedAtUtc = thirtyDaysAgo,
            ),
        )
        val hikes = AnomalyEngine.detectVaultAnomalies(
            candidateText = "Act Fibernet Monthly Plan\nInvoice Nov\nTotal ₹1,399",
            existingDocs = docs, referenceDateMs = now,
        )
        assertTrue(hikes.any { it.kind == AnomalyKind.PRICE_HIKE && (it.deltaPct ?: 0) >= 27 })
    }

    @Test
    fun autoFilingExcludesScamLuresAndDedupesDeadlines() {
        val ticketText = "IRCTC PNR 641-9920144 Vande Bharat Express Coach C2 Seat 18 Total ₹1,575"
        val ticketReport = UnifiedAnalyzer.analyze(ticketText)
        val decision = AutoFilingEngine.shouldAutoFileAnalysis(ticketText, ticketReport)
        assertTrue(decision.shouldSaveDocument)
        assertEquals(DocType.TICKET, decision.docType)

        val doc = AutoFilingEngine.buildAutoVaultDocument(ticketText, ticketReport, decision, sourceTag = "auto:1")
        assertTrue(AutoFilingEngine.hasMatchingDocument(listOf(doc), ticketText, sourceTag = "auto:1"))

        val scamText = "URGENT: Your SBI KYC is blocked! Verify immediately at http://sbi-yono-update.xyz"
        val scamReport = UnifiedAnalyzer.analyze(scamText, CheckKind.SCAM)
        assertFalse(AutoFilingEngine.shouldAutoFileAnalysis(scamText, scamReport).shouldSaveDocument)

        val trialText = "Notion Plus 14-day free trial. Renews monthly unless cancelled."
        val trialReport = UnifiedAnalyzer.analyze(trialText, CheckKind.FINE_PRINT)
        val created1 = AutoFilingEngine.buildAutoDeadlines(trialReport, null, emptyList(), trialText)
        val created2 = AutoFilingEngine.buildAutoDeadlines(trialReport, null, created1, trialText)
        assertTrue(created1.isNotEmpty())
        assertTrue(created2.isEmpty())
        // Auto-built deadlines carry reminder offsets for the notifier.
        assertTrue(created1.all { it.remindOffsetsSec.isNotEmpty() })
    }

    @Test
    fun rateLimiterMessageAndDurationFormatting() {
        assertEquals("45s", app.checkfirst.shield.core.utils.AuthRateLimiter.formatCooldownDuration(45_000))
        assertEquals("1m", app.checkfirst.shield.core.utils.AuthRateLimiter.formatCooldownDuration(60_000))
        assertEquals("1m 30s", app.checkfirst.shield.core.utils.AuthRateLimiter.formatCooldownDuration(90_000))
        val unlocked = app.checkfirst.shield.core.utils.AuthRateLimiter.RateLimitState(false, 4, 1, 0, 0, 0)
        assertTrue(
            app.checkfirst.shield.core.utils.AuthRateLimiter
                .buildAttemptFailureMessage("Incorrect PIN.", unlocked)
                .contains("1 attempt left"),
        )
    }

    @Test
    fun vaultBackupCryptoRejectsOutOfBoundsPinIterationsAndWrongVersion() {
        assertFalse(VaultBackupCrypto.verifyPin("1234", "pbkdf2_v2:1:AAAA:AAAA"))
        assertFalse(VaultBackupCrypto.verifyPin("1234", "pbkdf2_v2:99999999:AAAA:AAAA"))
        val badVersion = """{"magic":"CHECKFIRST_VAULTBAK","schemaVersion":99,"iterations":10000,"saltB64":"AAAA","ivB64":"AAAA","ciphertextB64":"AAAA"}"""
        val res = runCatching { VaultBackupCrypto.decryptBackupJson(badVersion, "secret-pass") }
        assertTrue(res.isFailure)
    }

    @Test
    fun snapshotMigrationDefaultsMatchWebRecordShape() {
        // Web snapshot records carry schemaVersion=2 (types.ts). Kotlin defaults must match so
        // pre-migration snapshots and web exports load into the same shape (parser defaults to 2).
        val doc = DocumentRecord(
            id = "doc-1",
            docType = DocType.BILL,
            title = "Test Bill",
            rawText = "Total ₹500",
            createdAtUtc = "2026-12-12T00:00:00Z",
            updatedAtUtc = "2026-12-12T00:00:00Z",
        )
        assertEquals(2, doc.schemaVersion)
        assertEquals(null, doc.embedding)
        assertEquals(null, doc.fileHash)
        assertEquals(null, doc.imagePreviewDataUrl)

        val dl = DeadlineRecord(
            id = "dl-1",
            deadlineType = DeadlineType.TRIAL,
            title = "Trial",
            dueAtUtc = "2026-12-19T00:00:00Z",
            createdAtUtc = "2026-12-12T00:00:00Z",
            updatedAtUtc = "2026-12-12T00:00:00Z",
        )
        assertEquals(2, dl.schemaVersion)
        assertTrue(dl.remindOffsetsSec == listOf(-172800L, -14400L))
    }

    @Test
    fun snapshotMigrationPreservesWebParityFieldsThroughCopy() {
        // Web→Kotlin→web round-trip: fields arriving from a web export must survive Kotlin
        // copies (soft-delete/restore/edit paths all go through copy()) untouched.
        val emb = List(384) { it * 0.001 }
        val doc = DocumentRecord(
            id = "doc-2",
            schemaVersion = 2,
            docType = DocType.RECEIPT,
            title = "Web Export Doc",
            rawText = "Web-exported receipt text",
            createdAtUtc = "2026-12-12T00:00:00Z",
            updatedAtUtc = "2026-12-12T00:00:00Z",
            embedding = emb,
            fileHash = "sha256:abc123",
            imagePreviewDataUrl = "data:image/jpeg;base64,/9j/abc",
        )
        val softDeleted = doc.copy(deletedAtUtc = "2026-12-12T01:00:00Z", updatedAtUtc = "2026-12-12T01:00:00Z")
        assertEquals(emb, softDeleted.embedding)
        assertEquals(384, softDeleted.embedding?.size)
        assertEquals("sha256:abc123", softDeleted.fileHash)
        assertEquals("data:image/jpeg;base64,/9j/abc", softDeleted.imagePreviewDataUrl)
        assertEquals(2, softDeleted.schemaVersion)

        val renamed = softDeleted.copy(title = "Renamed", deletedAtUtc = null)
        assertEquals(emb, renamed.embedding)
        assertEquals("sha256:abc123", renamed.fileHash)
    }

    @Test
    fun posterWithPricesIsEventNotBillAndIsNotAutoFiled() {
        val poster = """
            TechFest 2026 — Join us for a full-day workshop!
            Early Bird ₹499
            Student Pass ₹299
            General Admission ₹799
            12 Dec 2026 · 10:00 AM · Venue: Innovation Hub
            Speaker: Dr. Meera Shah · Agenda: AI, cloud, careers
            Register now at techfest.example.com
        """.trimIndent()
        val classification = DocumentClassifier.classify(poster)
        assertEquals(DetectedContentKind.EVENT_OR_POSTER, classification.kind)
        assertTrue(classification.evidence.isNotEmpty())
        assertEquals(DocType.OTHER, classification.toDocType())

        val report = UnifiedAnalyzer.analyze(poster)
        assertEquals(CheckKind.SCAM, report.kind)
        val decision = AutoFilingEngine.shouldAutoFileAnalysis(poster, report)
        assertFalse(decision.shouldSaveDocument)
        assertTrue(decision.needsReview)
        assertNotNull(decision.reviewReason)
    }

    @Test
    fun realBillStillClassifiesAsBillWithItems() {
        val bill = """
            Spice Garden Bistro
            Paneer Tikka Masala  420
            Butter Naan x2  240
            Fresh Lime Soda  180
            Service Charge 10%  84
            CGST + SGST 5%  42
            Grand Total  966
        """.trimIndent()
        val classification = DocumentClassifier.classify(bill)
        assertEquals(DetectedContentKind.BILL_OR_RECEIPT, classification.kind)
        assertTrue(classification.isConfident)
        assertTrue(classification.itemLineCount >= 2)
        assertEquals(CheckKind.BILL_MATH, UnifiedAnalyzer.detectCheckKind(bill))
    }

    @Test
    fun unknownShortTextNeedsReviewInsteadOfGuessing() {
        val vague = "See you tomorrow at the usual place"
        val classification = DocumentClassifier.classify(vague)
        assertEquals(DetectedContentKind.UNKNOWN, classification.kind)
        assertTrue(classification.needsReview)
        val report = UnifiedAnalyzer.analyze(vague)
        val decision = AutoFilingEngine.shouldAutoFileAnalysis(vague, report)
        assertFalse(decision.shouldSaveDocument)
        assertTrue(decision.needsReview)
    }

    @Test
    fun insightsEngineAggregatesTrendSharesAndEvidence() {
        val nowMs = System.currentTimeMillis()
        val docs = listOf(
            DocumentRecord(
                id = "i1", docType = DocType.RECEIPT, title = "Amazon Order", merchant = "Amazon",
                rawText = "Amazon invoice total", amountMinor = 100_000, currency = "INR",
                docDateUtc = Formatters.daysAgoIso(2, nowMs), createdAtUtc = Formatters.daysAgoIso(2, nowMs), updatedAtUtc = Formatters.daysAgoIso(2, nowMs),
            ),
            DocumentRecord(
                id = "i2", docType = DocType.BILL, title = "Electricity Bill", merchant = "Tata Power",
                rawText = "Electricity bill total", amountMinor = 50_000, currency = "INR",
                docDateUtc = Formatters.daysAgoIso(40, nowMs), createdAtUtc = Formatters.daysAgoIso(40, nowMs), updatedAtUtc = Formatters.daysAgoIso(40, nowMs),
            ),
        )
        val deadlines = listOf(
            DeadlineRecord(
                id = "idl1", documentId = null, deadlineType = DeadlineType.SUBSCRIPTION, title = "Spotify",
                merchant = "Spotify", amountMinor = 17_900, currency = "INR", billingCycle = BillingCycle.MONTHLY,
                dueAtUtc = Formatters.daysFromNowIso(1, nowMs), status = DeadlineStatus.ACTIVE,
                createdAtUtc = Formatters.daysAgoIso(5, nowMs), updatedAtUtc = Formatters.daysAgoIso(5, nowMs),
            ),
        )
        val history = listOf(
            CheckHistoryRecord(
                id = "ih1", kind = CheckKind.SCAM, riskLevel = RiskLevel.HIGH, score = 90,
                headline = "High risk", summary = "Scam link", snippet = "x",
                analyzedAtUtc = Formatters.daysAgoIso(1, nowMs),
            ),
        )
        val insights = InsightsEngine.compute(docs, deadlines, history, nowMs)
        assertEquals(6, insights.monthlyTrend.size)
        assertEquals("INR", insights.primaryCurrency)
        assertTrue(insights.monthlyTrend.sumOf { it.totalMinor } >= 150_000L)
        assertTrue(insights.merchantShares.isNotEmpty())
        assertEquals("Amazon", insights.merchantShares.first().merchant)
        assertEquals(1, insights.radarDueSoonCount)
        assertEquals(17_900L, insights.activeSubscriptionMonthlyMinor)
        assertTrue(insights.insights.all { it.evidence.isNotBlank() })
        assertTrue(insights.insights.any { it.title.contains("due soon", ignoreCase = true) })
    }

    @Test
    fun billMathParsesTableRowsAndOrphanLabelPriceLines() {
        val text = """
            Cafe Mocha House
            Cold Coffee 2 x 210 = 420
            Garlic Bread
            180
            Grand Total 600
        """.trimIndent()
        val summary = UnifiedAnalyzer.analyze(text).mathSummary!!
        assertEquals(60000L, summary.printedTotalMinor)
        assertEquals(60000L, summary.expectedTotalMinor)
        assertEquals(2, summary.items.count { !it.isFee })
        val coffee = summary.items.first { it.label.contains("Cold Coffee") }
        assertEquals(2, coffee.qty)
        assertEquals(21000L, coffee.unitMinor)
        assertEquals(42000L, coffee.totalMinor)
        val bread = summary.items.first { it.label.contains("Garlic Bread") }
        assertEquals(18000L, bread.totalMinor)
    }

    @Test
    fun billMathRepairsOcrDigitConfusionsInAmountsOnly() {
        val text = """
            Corner Store
            Notebook 1O0
            Pen S0
            Total 150
        """.trimIndent()
        val summary = UnifiedAnalyzer.analyze(text).mathSummary!!
        assertEquals(15000L, summary.expectedTotalMinor)
        assertEquals(15000L, summary.printedTotalMinor)
        // Labels must pass through untouched (repair is numeric-context only).
        assertTrue(summary.items.any { it.label.contains("Notebook") })
        assertTrue(summary.items.any { it.label.contains("Pen") })
    }

    @Test
    fun ocrVariantChooserPrefersReconcilingVariant() {
        val good = "Item A 100\nItem B 200\nGrand Total 300"
        val bad = "Item A 100\nItem B 999\nGrand Total 300"
        assertEquals(good, OcrVariantChooser.chooseBest(listOf(bad, good)))
        assertTrue(
            OcrVariantChooser.score(BillMathEngine.analyzeBillMath(good).mathSummary)
                < OcrVariantChooser.score(BillMathEngine.analyzeBillMath(bad).mathSummary)
        )
    }

    @Test
    fun flexibleDateHandlesOrdinalsMonthDayAndWeekdays() {
        val ref = LocalDate.of(2026, 12, 12) // Saturday
        assertEquals(LocalDate.of(2026, 12, 15), Formatters.parseFlexibleDate("15 Dec", ref))
        assertEquals(LocalDate.of(2026, 12, 15), Formatters.parseFlexibleDate("Dec 15th, 2026", ref))
        assertEquals(LocalDate.of(2026, 12, 14), Formatters.parseFlexibleDate("next Monday", ref))
        assertEquals(LocalDate.of(2026, 12, 22), Formatters.parseFlexibleDate("within 10 days", ref))
        assertEquals(LocalDate.of(2027, 1, 5), Formatters.parseFlexibleDate("5 Jan", ref))
        assertEquals(null, Formatters.parseFlexibleDate("garbage text", ref))
    }

    @Test
    fun merchantHintPrefersLabeledGstinAndUpiPayee() {
        assertEquals(
            "Spice Garden Bistro",
            Formatters.extractMerchantHint("Sold by: Spice Garden Bistro, MG Road\nTotal 966"),
        )
        assertEquals(
            "Azure Retail Pvt Ltd",
            Formatters.extractMerchantHint("Azure Retail Pvt Ltd\nGSTIN: 29ABCDE1234F1Z5\nInvoice total 500"),
        )
        assertEquals(
            "Corner Store",
            Formatters.extractMerchantHint("upi://pay?pa=corner@okhdfc&pn=Corner%20Store&am=250"),
        )
        assertEquals("", Formatters.extractMerchantHint("Just a plain message with no merchant at all"))
    }

    @Test
    fun neuralHybridEmbedderDetectsNearDuplicatesDespiteOcrTypos() {
        val original = "Spice Garden Bistro Invoice Paneer Tikka 420 CGST 21 Grand Total 441"
        val ocrTypo = "Sp1ce Garden Bistr0 Inv0ice Paneer T1kka 420 CGST 21 Grand T0tal 441"
        val unrelated = "Air India Boarding Pass Flight AI-504 Gate 12 Seat 14A PNR XYZ123"
        val simTypo = NeuralHybridEngine.cosineSimilarity(
            NeuralHybridEngine.embedText(original),
            NeuralHybridEngine.embedText(ocrTypo),
        )
        val simOther = NeuralHybridEngine.cosineSimilarity(
            NeuralHybridEngine.embedText(original),
            NeuralHybridEngine.embedText(unrelated),
        )
        assertTrue("Expected OCR typo similarity > 0.55, got $simTypo", simTypo > 0.55f)
        assertTrue("Expected OCR typo ($simTypo) > unrelated ($simOther)", simTypo > simOther + 0.25f)
        val matches = NeuralHybridEngine.findNearDuplicates(
            original,
            listOf("d1" to ocrTypo, "d2" to unrelated),
            threshold = 0.50f,
        )
        assertEquals("d1", matches.first().id)
    }

    @Test
    fun neuralHybridClassifierScoresScamAndReceiptIntents() {
        val scam = NeuralHybridEngine.classifyIntent(
            "URGENT: Your KYC is suspended! Share OTP immediately or install AnyDesk at http://hdfc-kyc.xyz",
        )
        assertEquals(NeuralIntent.SCAM_PHISHING, scam.primaryIntent)
        assertTrue("Expected scamProbability >= 0.70, got ${scam.scamProbability}", scam.scamProbability >= 0.70f)
        assertTrue(scam.topSignals.isNotEmpty())

        val bill = NeuralHybridEngine.classifyIntent(
            "Spice Garden Bistro\nPaneer Tikka 420\nButter Naan 120\nCGST 5% 27\nGrand Total ₹567",
        )
        assertEquals(NeuralIntent.RECEIPT_BILL, bill.primaryIntent)
        assertTrue(bill.scamProbability < 0.50f)
    }

    @Test
    fun insightsEngineDetectsZScoreOutliersAndForecastsBurnRate() {
        val nowMs = System.currentTimeMillis()
        val docs = listOf(
            DocumentRecord(
                id = "o1", docType = DocType.BILL, title = "Coffee",
                amountMinor = 25_000, currency = "INR", rawText = "Coffee 250",
                docDateUtc = Formatters.daysAgoIso(2, nowMs),
                createdAtUtc = Formatters.daysAgoIso(2, nowMs), updatedAtUtc = Formatters.daysAgoIso(2, nowMs),
            ),
            DocumentRecord(
                id = "o2", docType = DocType.BILL, title = "Groceries",
                amountMinor = 30_000, currency = "INR", rawText = "Groceries 300",
                docDateUtc = Formatters.daysAgoIso(4, nowMs),
                createdAtUtc = Formatters.daysAgoIso(4, nowMs), updatedAtUtc = Formatters.daysAgoIso(4, nowMs),
            ),
            DocumentRecord(
                id = "o3", docType = DocType.BILL, title = "Lunch",
                amountMinor = 28_000, currency = "INR", rawText = "Lunch 280",
                docDateUtc = Formatters.daysAgoIso(5, nowMs),
                createdAtUtc = Formatters.daysAgoIso(5, nowMs), updatedAtUtc = Formatters.daysAgoIso(5, nowMs),
            ),
            DocumentRecord(
                id = "o4", docType = DocType.BILL, title = "Laptop Repair",
                amountMinor = 1_800_000, currency = "INR", rawText = "Laptop Repair 18000",
                docDateUtc = Formatters.daysAgoIso(1, nowMs),
                createdAtUtc = Formatters.daysAgoIso(1, nowMs), updatedAtUtc = Formatters.daysAgoIso(1, nowMs),
            ),
        )
        val summary = InsightsEngine.compute(docs, emptyList(), emptyList(), nowMs)
        assertTrue("Expected movingAvgMinor > 0", summary.monthlyTrend.last().movingAvgMinor > 0L)
        assertTrue("Expected forecastNextMonthMinor > 0", summary.forecastNextMonthMinor > 0L)
        assertTrue("Expected Laptop Repair Z-score outlier", summary.outliers.any { it.docId == "o4" && it.zScore >= 1.6 })
        assertTrue(summary.insights.any { it.title.contains("Outlier", ignoreCase = true) })
    }

    @Test
    fun integerMoneyParsingHandlesIndianGroupingDecimalsAndNegatives() {
        // US grouping + explicit cents.
        assertEquals(124500L, Formatters.parseAmountToMinor("1,245.00"))
        assertEquals(124550L, Formatters.parseAmountToMinor("1,245.50"))
        assertEquals(100L, Formatters.parseAmountToMinor("1.00"))
        assertEquals(100L, Formatters.parseAmountToMinor("1"))
        assertEquals(50L, Formatters.parseAmountToMinor("0.5"))
        assertEquals(5L, Formatters.parseAmountToMinor("0.05"))
        // Indian lakh grouping (commas are value-neutral grouping here).
        assertEquals(12450000L, Formatters.parseAmountToMinor("1,24,500"))
        assertEquals(10000000L, Formatters.parseAmountToMinor("1,00,000.00"))
        // European decimal comma (single comma + 1-2 digit tail = decimal sep).
        assertEquals(124550L, Formatters.parseAmountToMinor("1245,50"))
        assertEquals(125L, Formatters.parseAmountToMinor("1,25"))
        // Both separators: last one wins as decimal separator.
        assertEquals(124550L, Formatters.parseAmountToMinor("1.245,50"))
        assertEquals(124550L, Formatters.parseAmountToMinor("1,245.50"))
        // Negatives and OCR-repaired tokens.
        assertEquals(-250L, Formatters.parseAmountToMinor("-2.50"))
        assertEquals(12300L, Formatters.parseAmountToMinor("1Z3"))
        assertEquals(100000L, Formatters.parseAmountToMinor("₹1,000"))
        // Rejections: empty/garbage/multiple decimals keep returning null.
        assertEquals(null, Formatters.parseAmountToMinor(""))
        assertEquals(null, Formatters.parseAmountToMinor("-"))
        assertEquals(null, Formatters.parseAmountToMinor("abc"))
        assertEquals(null, Formatters.parseAmountToMinor("1.2.3"))
        assertEquals(null, Formatters.parseAmountToMinor("--5"))
    }

    @Test
    fun integerMoneyFormattingSuppressesZeroCentsAndGroupsMajor() {
        // Zero-cents form omits the fraction (matches previous behavior).
        assertEquals("₹1,245", Formatters.formatMinorCurrency(124500L, "INR"))
        assertEquals("₹0", Formatters.formatMinorCurrency(0L, "INR"))
        // Non-zero cents are exact two digits, no floating point drift.
        assertEquals("₹1,245.50", Formatters.formatMinorCurrency(124550L, "INR"))
        assertEquals("₹0.05", Formatters.formatMinorCurrency(5L, "INR"))
        assertEquals("$1,245.50", Formatters.formatMinorCurrency(124550L, "USD"))
        assertEquals("-₹2.50", Formatters.formatMinorCurrency(-250L, "INR"))
        // Round-trip: format (strip symbol/grouping via parser) == original minor.
        for (minor in listOf(0L, 5L, 50L, 105L, 124550L, 12450000L, -250L)) {
            val formatted = Formatters.formatMinorCurrency(minor, "INR")
            assertEquals(minor, Formatters.parseAmountToMinor(formatted))
        }
    }

    @Test
    fun vaultSearchFindsBodyOnlyTokenCaseInsensitively() {
        // Regression guard for the lazy raw-text scan (no full lowercasing):
        // token appears only in rawText, uppercased there.
        val now = Formatters.nowUtcIso()
        val docs = listOf(
            DocumentRecord("b1", DocType.BILL, "Cafe Invoice", null, "Paid towards TURTLE membership plan total 500", createdAtUtc = now, updatedAtUtc = now),
            DocumentRecord("b2", DocType.BILL, "Other Invoice", null, "Nothing relevant here", createdAtUtc = now, updatedAtUtc = now),
        )
        val hits = VaultSearchEngine.search(docs, "turtle")
        assertEquals(listOf("b1"), hits.map { it.document.id })
    }

    @Test
    fun neuralHybridCapsOversizedInputWithoutChangingVerdict() {
        val scam = "URGENT: Your KYC is suspended! Share OTP immediately or install AnyDesk at http://hdfc-kyc.xyz"
        val oversized = scam.repeat(600) // ~58k chars, beyond the 40k feature cap
        val prediction = NeuralHybridEngine.classifyIntent(oversized)
        assertEquals(NeuralIntent.SCAM_PHISHING, prediction.primaryIntent)
        assertTrue(prediction.scamProbability >= 0.70f)
        // Embedding of oversized text equals embedding of its capped head.
        val longText = "spice garden bistro invoice ".repeat(3000)
        val embLong = NeuralHybridEngine.embedText(longText)
        val embCapped = NeuralHybridEngine.embedText(longText.take(40_000))
        assertTrue(embLong.contentEquals(embCapped))
    }

    @Test
    fun threatFeedUrlValidationRejectsSpoofsAndNonHttps() {
        assertTrue(ThreatFeedSyncWorker.isSafeFeedUrl("https://feeds.example.com/threat-feed.json"))
        assertTrue(ThreatFeedSyncWorker.isSafeFeedUrl("https://feeds.example.com:443/feed.json?src=ci#frag"))
        assertTrue(ThreatFeedSyncWorker.isSafeFeedUrl("HTTPS://FEEDS.EXAMPLE.COM/feed.json"))
        assertFalse(ThreatFeedSyncWorker.isSafeFeedUrl("http://feeds.example.com/feed.json"))
        assertFalse(ThreatFeedSyncWorker.isSafeFeedUrl("https://user:pass@feeds.example.com/feed.json"))
        assertFalse(ThreatFeedSyncWorker.isSafeFeedUrl("https://feeds.example.com:8443/feed.json"))
        assertFalse(ThreatFeedSyncWorker.isSafeFeedUrl("https://feeds.example.com/feed .json"))
        assertFalse(ThreatFeedSyncWorker.isSafeFeedUrl("https://feeds_example.com/feed.json"))
        assertFalse(ThreatFeedSyncWorker.isSafeFeedUrl("https://feeds.example.com\\feed.json"))
        assertFalse(ThreatFeedSyncWorker.isSafeFeedUrl(""))
        assertFalse(ThreatFeedSyncWorker.isSafeFeedUrl("not a url"))
        // Literal-IP public-host checks need no DNS and stay offline-safe.
        assertFalse(ThreatFeedSyncWorker.isSafePublicHost("localhost"))
        assertFalse(ThreatFeedSyncWorker.isSafePublicHost("127.0.0.1"))
        assertFalse(ThreatFeedSyncWorker.isSafePublicHost("10.0.0.5"))
        assertFalse(ThreatFeedSyncWorker.isSafePublicHost("192.168.1.1"))
        assertFalse(ThreatFeedSyncWorker.isSafePublicHost(""))
        assertTrue(ThreatFeedSyncWorker.isSafePublicHost("1.1.1.1"))
    }

    @Test
    fun classifierCapsMatchMaterializationOnCueFlood() {
        // 40k-char cue flood: previously findAll().toList() materialized
        // thousands of MatchResults per cue. Verdicts must be unchanged.
        val flood = "total ".repeat(6_000) + "\nCoffee 180\nTea 120\nGrand Total 300"
        val c = DocumentClassifier.classify(flood)
        assertEquals(DetectedContentKind.BILL_OR_RECEIPT, c.kind)
        assertTrue(c.billTotalCueCount >= 1)
        // Care confidence still gates at 3 cues (HIGH) on a genuine Rx.
        val rx = DocumentClassifier.classify("Tab Amox Tab BD syrup OD")
        assertEquals(DetectedContentKind.PRESCRIPTION_OR_CARE, rx.kind)
    }

    @Test
    fun billMathUnitPriceUsesExactIntegerRounding() {
        val report = BillMathEngine.analyzeBillMath(
            "Widget 2 x 100 = 200\nGadget 100\nGrand Total 300",
        )
        val summary = report.mathSummary!!
        val widget = summary.items.first { it.label.contains("Widget") }
        assertEquals(10000L, widget.unitMinor)
        assertEquals(20000L, widget.totalMinor)
        // Odd division: 100 minor over qty 3 -> 33 (integer (100+1)/3 = 33,
        // matching (100.0/3).roundToLong()).
        val odd = BillMathEngine.analyzeBillMath("Cable x3 100\nGrand Total 100")
        val cable = odd.mathSummary!!.items.first { it.label.contains("Cable") }
        assertEquals(3333L, cable.unitMinor)
    }

    @Test
    fun spendPulseYearlySubscriptionUsesIntegerMonthlyEquivalent() {
        val nowMs = System.currentTimeMillis()
        val dl = DeadlineRecord(
            id = "dl-yr", deadlineType = DeadlineType.SUBSCRIPTION, title = "Yearly Plan",
            amountMinor = 120_000L, currency = "INR", billingCycle = BillingCycle.YEARLY,
            dueAtUtc = Formatters.daysFromNowIso(10, nowMs),
            createdAtUtc = Formatters.daysAgoIso(1, nowMs),
            updatedAtUtc = Formatters.daysAgoIso(1, nowMs),
        )
        val summary = SpendPulseEngine.compute(emptyList(), listOf(dl), nowMs)
        assertEquals(10_000L, summary.monthlyRecurringMinor)
        assertEquals(120_000L, summary.annualizedRecurringMinor)
    }

    @Test
    fun apkInspectorFlagsMultiEntryInflationBombAndStaysFastOnNormalApk() {
        // 71 × 1 MiB of zeros compresses to a few KB: a classic multi-entry
        // bomb shape. Header sizes stay honest here, so the flag must come
        // from the bounded inflation accounting (total > 64 MiB budget
        // crossed partway through the entry list).
        val baos = java.io.ByteArrayOutputStream()
        java.util.zip.ZipOutputStream(baos).use { zos ->
            zos.setLevel(java.util.zip.Deflater.BEST_COMPRESSION)
            zos.putNextEntry(java.util.zip.ZipEntry("assets/blob.bin"))
            zos.write(ByteArray(1024 * 1024)) // 1 MiB of zeros per entry
            zos.closeEntry()
            repeat(70) { i ->
                zos.putNextEntry(java.util.zip.ZipEntry("assets/blob$i.bin"))
                zos.write(ByteArray(1024 * 1024))
                zos.closeEntry()
            }
        }
        val ext = ApkInspector.extractFromApkStream(java.io.ByteArrayInputStream(baos.toByteArray()))
        assertTrue("expected zip-bomb flag from bounded inflation accounting", ext.zipBombFlag)
        assertTrue("assets/*.bin should flag embedded payload", ext.hasEmbeddedApk)

        // Normal tiny APK-shaped zip must NOT flag.
        val ok = java.io.ByteArrayOutputStream()
        java.util.zip.ZipOutputStream(ok).use { zos ->
            zos.putNextEntry(java.util.zip.ZipEntry("AndroidManifest.xml"))
            zos.write("manifest android.permission.READ_SMS".toByteArray(Charsets.UTF_8))
            zos.closeEntry()
            zos.putNextEntry(java.util.zip.ZipEntry("classes.dex"))
            zos.write(ByteArray(2048))
            zos.closeEntry()
        }
        val extOk = ApkInspector.extractFromApkStream(java.io.ByteArrayInputStream(ok.toByteArray()))
        assertFalse(extOk.zipBombFlag)
        assertTrue(extOk.permissionsFound.contains("android.permission.READ_SMS"))
    }

    // ---- Stage 2 feature cores (Agent-1/Cline, 2026-12-15) ----

    @Test
    fun csvExportQuotesFieldsSkipsDeletedAndFormatsMinorDecimal() {
        assertEquals("1234.50", Formatters.formatMinorDecimal(123450L))
        assertEquals("0.05", Formatters.formatMinorDecimal(5L))
        assertEquals("0.00", Formatters.formatMinorDecimal(0L))
        assertEquals("-2.50", Formatters.formatMinorDecimal(-250L))

        val now = Formatters.nowUtcIso()
        val docs = listOf(
            DocumentRecord(
                "c1", DocType.BILL, "Dinner, \"Special\"", "Spice Garden", "x",
                amountMinor = 96600L, currency = "INR", tags = listOf("food", "team"),
                docDateUtc = "2026-12-01T10:00:00Z", createdAtUtc = now, updatedAtUtc = now,
            ),
            DocumentRecord(
                "c2", DocType.RECEIPT, "No Amount Doc", null, "x",
                createdAtUtc = "2026-12-02T00:00:00Z", updatedAtUtc = now,
            ),
            DocumentRecord(
                "c3", DocType.BILL, "Trashed", null, "x",
                createdAtUtc = now, updatedAtUtc = now, deletedAtUtc = now,
            ),
        )
        val csv = CsvExportEngine.buildCsv(docs)
        val lines = csv.trimEnd('\r', '\n').split("\r\n")
        assertEquals(3, lines.size) // header + 2 live rows; trashed doc excluded
        assertEquals("date,title,merchant,type,amount,currency,tags", lines[0])
        assertEquals("2026-12-01,\"Dinner, \"\"Special\"\"\",Spice Garden,bill,966.00,INR,food;team", lines[1])
        assertEquals("2026-12-02,No Amount Doc,,receipt,,INR,", lines[2])
        assertEquals("plain", CsvExportEngine.escape("plain"))
        assertEquals("\"a\"\"b\"", CsvExportEngine.escape("a\"b"))
    }

    @Test
    fun nextBillingDueRollsMonthlyYearlyAndSkipsMissedCycles() {
        fun ms(iso: String) = Formatters.parseUtcMillis(iso)!!
        // Jan 31 monthly -> clamps to Feb 28 (2026 not a leap year).
        assertEquals(
            "2026-02-28T09:00:00Z",
            Formatters.nextBillingDue("2026-01-31T09:00:00Z", BillingCycle.MONTHLY, ms("2026-02-01T00:00:00Z")),
        )
        // Feb 29 yearly -> Feb 28 next year.
        assertEquals(
            "2025-02-28T09:00:00Z",
            Formatters.nextBillingDue("2024-02-29T09:00:00Z", BillingCycle.YEARLY, ms("2024-06-01T00:00:00Z")),
        )
        // Missed cycles are skipped: due Mar, now Jun -> Jul (first future).
        assertEquals(
            "2026-07-15T09:00:00Z",
            Formatters.nextBillingDue("2026-03-15T09:00:00Z", BillingCycle.MONTHLY, ms("2026-06-20T00:00:00Z")),
        )
        // Future due stays put; ONCE/blank/garbage -> null.
        assertEquals(
            "2026-12-25T09:00:00Z",
            Formatters.nextBillingDue("2026-12-25T09:00:00Z", BillingCycle.MONTHLY, ms("2026-12-01T00:00:00Z")),
        )
        assertEquals(null, Formatters.nextBillingDue("2026-12-25T09:00:00Z", BillingCycle.ONCE, ms("2026-12-01T00:00:00Z")))
        assertEquals(null, Formatters.nextBillingDue("", BillingCycle.MONTHLY, ms("2026-12-01T00:00:00Z")))
        assertEquals(null, Formatters.nextBillingDue("garbage", BillingCycle.YEARLY, ms("2026-12-01T00:00:00Z")))
    }

    @Test
    fun relativeAgeLabelCoversNeverTodayAndMonths() {
        val nowMs = Formatters.parseUtcMillis("2026-12-15T12:00:00Z")!!
        assertEquals("Never", Formatters.relativeAgeLabel(null, nowMs))
        assertEquals("Never", Formatters.relativeAgeLabel("", nowMs))
        assertEquals("Today", Formatters.relativeAgeLabel("2026-12-15T01:00:00Z", nowMs))
        assertEquals("Yesterday", Formatters.relativeAgeLabel("2026-12-14T23:00:00Z", nowMs))
        assertEquals("12 days ago", Formatters.relativeAgeLabel(Formatters.daysAgoIso(12, nowMs), nowMs))
        assertEquals("3mo ago", Formatters.relativeAgeLabel(Formatters.daysAgoIso(90, nowMs), nowMs))
    }

    @Test
    fun vaultSortOrdersDatesAmountsAndMerchantsWithSafeFallbacks() {
        val docs = listOf(
            DocumentRecord(
                "s3", DocType.BILL, "Zebra Purchase", null, "z",
                amountMinor = null, createdAtUtc = "2026-12-03T00:00:00Z", updatedAtUtc = "2026-12-03T00:00:00Z",
            ),
            DocumentRecord(
                "s2", DocType.RECEIPT, "Coffee", "Cafe", "c",
                amountMinor = 25_000L, docDateUtc = "2026-12-02T00:00:00Z",
                createdAtUtc = "2026-12-10T00:00:00Z", updatedAtUtc = "2026-12-10T00:00:00Z",
            ),
            DocumentRecord(
                "s1", DocType.BILL, "Electricity", "Tata Power", "e",
                amountMinor = 125_000L, docDateUtc = "2026-12-01T00:00:00Z",
                createdAtUtc = "2026-12-01T00:00:00Z", updatedAtUtc = "2026-12-01T00:00:00Z",
            ),
        )

        assertEquals(
            listOf("s3", "s2", "s1"),
            VaultSortEngine.sort(docs, VaultSortMode.NEWEST).map { it.id },
        )
        assertEquals(
            listOf("s1", "s2", "s3"),
            VaultSortEngine.sort(docs, VaultSortMode.OLDEST).map { it.id },
        )
        assertEquals(
            listOf("s1", "s2", "s3"),
            VaultSortEngine.sort(docs, VaultSortMode.AMOUNT_DESC).map { it.id },
        )
        assertEquals(
            listOf("s2", "s1", "s3"),
            VaultSortEngine.sort(docs, VaultSortMode.MERCHANT_ASC).map { it.id },
        )
        assertEquals(VaultSortMode.NEWEST, VaultSortMode.fromWireId("invalid"))
        assertEquals(VaultSortMode.OLDEST, VaultSortMode.NEWEST.next())
        assertEquals(VaultSortMode.NEWEST, VaultSortMode.MERCHANT_ASC.next())
    }
}
