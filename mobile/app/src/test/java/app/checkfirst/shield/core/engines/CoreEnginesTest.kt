package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.crypto.VaultBackupCrypto
import app.checkfirst.shield.core.domain.BillingCycle
import app.checkfirst.shield.core.domain.CheckKind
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
    fun vaultBackupCryptoRejectsOutOfBoundsPinIterationsAndWrongVersion() {
        assertFalse(VaultBackupCrypto.verifyPin("1234", "pbkdf2_v2:1:AAAA:AAAA"))
        assertFalse(VaultBackupCrypto.verifyPin("1234", "pbkdf2_v2:99999999:AAAA:AAAA"))
        val badVersion = """{"magic":"CHECKFIRST_VAULTBAK","schemaVersion":99,"iterations":10000,"saltB64":"AAAA","ivB64":"AAAA","ciphertextB64":"AAAA"}"""
        val res = runCatching { VaultBackupCrypto.decryptBackupJson(badVersion, "secret-pass") }
        assertTrue(res.isFailure)
    }
}
