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
}
