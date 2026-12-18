package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.crypto.VaultBackupCrypto
import app.checkfirst.shield.core.domain.BillingCycle
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DeadlineStatus
import app.checkfirst.shield.core.domain.DeadlineType
import app.checkfirst.shield.core.domain.DocType
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.utils.DiagnosticCategory
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.core.utils.DiagnosticLog
import app.checkfirst.shield.native.HttpDnsParser
import app.checkfirst.shield.native.MediaAndApkBridge
import app.checkfirst.shield.native.OcrConfidenceTier
import app.checkfirst.shield.native.buildRadarWidgetState
import app.checkfirst.shield.native.certHostnameMatches
import app.checkfirst.shield.native.feedRejectionReason
import app.checkfirst.shield.native.formatStructuredBarcode
import app.checkfirst.shield.native.queueItemKept
import app.checkfirst.shield.native.scoreOcrQuality
import app.checkfirst.shield.ui.state.shouldRelock
import com.google.mlkit.vision.barcode.common.Barcode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SecurityFixesTest {

    @Test
    fun autoRelockPolicyEnforcesPinAndGrace() {
        val grace = 60_000L
        assertFalse(shouldRelock(0L, 100_000L, grace, hasPin = true, alreadyLocked = false))
        assertFalse(shouldRelock(50_000L, 100_000L, grace, hasPin = true, alreadyLocked = false))
        assertTrue(shouldRelock(40_000L, 100_000L, grace, hasPin = true, alreadyLocked = false))
        assertFalse(shouldRelock(10_000L, 100_000L, grace, hasPin = false, alreadyLocked = false))
        assertFalse(shouldRelock(10_000L, 100_000L, grace, hasPin = true, alreadyLocked = true))
    }

    @Test
    fun feedFreshnessRejectsFutureStaleAndRollback() {
        val now = 1_797_000_000_000L
        val maxFuture = 24L * 60L * 60L * 1000L
        val maxAge = 30L * 24L * 60L * 60L * 1000L

        assertNull(feedRejectionReason(now - 60_000L, now - 120_000L, now))
        assertNotNull(feedRejectionReason(now + maxFuture + 5_000L, null, now))
        assertNotNull(feedRejectionReason(now - maxAge - 5_000L, null, now))
        assertNotNull(feedRejectionReason(now - 200_000L, now - 100_000L, now))
        // Implausible future stored timestamp must not block a valid current feed.
        assertNull(feedRejectionReason(now - 60_000L, now + maxFuture + 10_000L, now))
    }

    @Test
    fun queueRetentionDropsMissingOrExpiredItems() {
        val now = 1_797_000_000_000L
        val ttl = 7L * 24L * 60L * 60L * 1000L
        assertFalse(queueItemKept(createdAtMsPresent = false, createdAtMs = now, nowMs = now, ttlMs = ttl))
        assertFalse(queueItemKept(createdAtMsPresent = true, createdAtMs = 0L, nowMs = now, ttlMs = ttl))
        assertFalse(queueItemKept(createdAtMsPresent = true, createdAtMs = now - ttl - 1L, nowMs = now, ttlMs = ttl))
        assertTrue(queueItemKept(createdAtMsPresent = true, createdAtMs = now - 60_000L, nowMs = now, ttlMs = ttl))
    }

    @Test
    fun certHostnameMatchesEnforcesSanAndSingleLabelWildcard() {
        assertTrue(certHostnameMatches("cloudflare-dns.com", listOf("cloudflare-dns.com"), null))
        assertTrue(certHostnameMatches("dns.quad9.net", listOf("*.quad9.net"), null))
        assertFalse(certHostnameMatches("a.b.quad9.net", listOf("*.quad9.net"), null))
        // When SANs are present, CN is ignored per RFC 6125.
        assertFalse(certHostnameMatches("cloudflare-dns.com", listOf("other.example.com"), "cloudflare-dns.com"))
        // CN fallback when SANs are absent.
        assertEquals(true, certHostnameMatches("dns.quad9.net", emptyList(), "dns.quad9.net"))
    }

    @Test
    fun sampleSizeAndShareFilenameSanitizerEnforceBounds() {
        assertEquals(1, MediaAndApkBridge.sampleSizeFor(0, 4096))
        assertEquals(1, MediaAndApkBridge.sampleSizeFor(4096, 4096))
        assertEquals(2, MediaAndApkBridge.sampleSizeFor(4097, 4096))
        assertEquals(4, MediaAndApkBridge.sampleSizeFor(10_000, 4096))

        assertEquals("evil.txt", MediaAndApkBridge.sanitizeShareFileName("../../etc/evil.txt"))
        assertEquals("checkfirst_export.txt", MediaAndApkBridge.sanitizeShareFileName("."))
        assertEquals("checkfirst_export.txt", MediaAndApkBridge.sanitizeShareFileName(".."))
        assertEquals("checkfirst_export.txt", MediaAndApkBridge.sanitizeShareFileName("   "))
        assertTrue(MediaAndApkBridge.sanitizeShareFileName("a".repeat(250) + ".ics").length <= 120)
    }

    @Test
    fun httpDnsParserValidatesResponseShapeAndChunkedBodies() {
        val txId = 0x1234
        val valid = byteArrayOf(0x12, 0x34, 0x81.toByte(), 0x80.toByte(), 0, 1, 0, 1, 0, 0, 0, 0)
        assertTrue(HttpDnsParser.isPlausibleDnsResponse(valid, txId))
        // Short (<12B), QR=0 (query, not response), and wrong TXID must fail closed.
        assertFalse(HttpDnsParser.isPlausibleDnsResponse(byteArrayOf(0x12, 0x34, 0x81.toByte()), txId))
        assertFalse(HttpDnsParser.isPlausibleDnsResponse(byteArrayOf(0x12, 0x34, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0), txId))
        assertFalse(HttpDnsParser.isPlausibleDnsResponse(byteArrayOf(0x99.toByte(), 0x99.toByte(), 0x81.toByte(), 0, 0, 1, 0, 0, 0, 0, 0, 0), txId))

        val clRaw = "HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\nABCD".toByteArray(Charsets.US_ASCII)
        assertEquals("ABCD", String(HttpDnsParser.extractHttpBody(clRaw, 64)!!, Charsets.US_ASCII))
        assertNull(HttpDnsParser.extractHttpBody(clRaw, 3))

        val chunkRaw = "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3;ext=1\r\nABC\r\n2\r\nDE\r\n0\r\n\r\n".toByteArray(Charsets.US_ASCII)
        assertEquals("ABCDE", String(HttpDnsParser.extractHttpBody(chunkRaw, 64)!!, Charsets.US_ASCII))
        assertNull(HttpDnsParser.extractHttpBody("HTTP/1.1 404 Not Found\r\n\r\n".toByteArray(Charsets.US_ASCII), 64))
    }

    @Test
    fun diagnosticLogEnforcesRingCapAndSanitizesCodes() {
        DiagnosticLog.clear()
        for (i in 1..40) {
            DiagnosticLog.record(DiagnosticCategory.DOH_FAILED, "err/$i?url=secret", nowMs = i.toLong())
        }
        val snap = DiagnosticLog.snapshot()
        assertEquals(DiagnosticLog.MAX_EVENTS, snap.size)
        assertTrue(snap.first().code.none { it == '/' || it == '?' || it == '=' })
        assertEquals(DiagnosticLog.MAX_EVENTS, DiagnosticLog.countsByCategory()[DiagnosticCategory.DOH_FAILED])
        DiagnosticLog.clear()
        assertTrue(DiagnosticLog.snapshot().isEmpty())
    }

    @Test
    fun sampleSizeForDimensionsEnforcesPixelCapAndOversizeGate() {
        assertEquals(1, MediaAndApkBridge.sampleSizeForDimensions(3000, 3000))
        // 4096x4096 (16.7 MP) exceeds 12 MP pixel cap even though edge <= 4096 -> samples to 2.
        assertEquals(2, MediaAndApkBridge.sampleSizeForDimensions(4096, 4096))
        assertFalse(MediaAndApkBridge.isDeclaredOversize(-1L, 20_000_000L))
        assertFalse(MediaAndApkBridge.isDeclaredOversize(20_000_000L, 20_000_000L))
        assertTrue(MediaAndApkBridge.isDeclaredOversize(20_000_001L, 20_000_000L))
    }

    @Test
    fun vaultBackupCryptoWipesCharArrayAndEnforcesExportMinLength() {
        val shortPass = "1234567".toCharArray()
        var threw = false
        try {
            VaultBackupCrypto.encryptBackupJson("""{"v":1}""", shortPass)
        } catch (_: IllegalArgumentException) {
            threw = true
        }
        assertTrue(threw)
        assertTrue(shortPass.all { it == '\u0000' })

        val exportPass = "strong-pass-99".toCharArray()
        val sealed = VaultBackupCrypto.encryptBackupJson("""{"hello":"world"}""", exportPass)
        assertTrue(exportPass.all { it == '\u0000' })

        val restorePass = "strong-pass-99".toCharArray()
        val plain = VaultBackupCrypto.decryptBackupJson(sealed, restorePass)
        assertTrue(restorePass.all { it == '\u0000' })
        assertEquals("""{"hello":"world"}""", plain)
    }

    @Test
    fun insightsEngineSurfacesNeuralDuplicateClusters() {
        val nowMs = System.currentTimeMillis()
        val iso = Formatters.daysAgoIso(1, nowMs)
        val docs = listOf(
            DocumentRecord(
                id = "dup1", docType = DocType.BILL, title = "Spice Garden",
                amountMinor = 44_100, currency = "INR",
                rawText = "Spice Garden Bistro Paneer Tikka 420 CGST 21 Grand Total 441",
                createdAtUtc = iso, updatedAtUtc = iso,
            ),
            DocumentRecord(
                id = "dup2", docType = DocType.BILL, title = "Spice Garden Copy",
                amountMinor = 44_100, currency = "INR",
                rawText = "Sp1ce Garden Bistro Paneer Tikka 420 CGST 21 Grand Total 441",
                createdAtUtc = iso, updatedAtUtc = iso,
            ),
            DocumentRecord(
                id = "uniq", docType = DocType.TICKET, title = "Air India",
                amountMinor = 520_000, currency = "INR",
                rawText = "Air India Boarding Pass Flight AI-504 Gate 12 Seat 14A PNR XYZ123",
                createdAtUtc = iso, updatedAtUtc = iso,
            ),
        )
        val summary = InsightsEngine.compute(docs, emptyList(), emptyList(), nowMs)
        assertTrue(summary.duplicateClusters.isNotEmpty())
        assertTrue(summary.duplicateClusters.first().similarityPct >= 78)
    }

    @Test
    fun apkInspectorReadsManifestWhenZipHeaderSizeIsUnknown() {
        val baos = java.io.ByteArrayOutputStream()
        java.util.zip.ZipOutputStream(baos).use { zos ->
            val entry = java.util.zip.ZipEntry("AndroidManifest.xml")
            // Simulate streaming/lying ZIP where entry.size is -1.
            zos.putNextEntry(entry)
            zos.write("uses-permission android.permission.READ_SMS".toByteArray(Charsets.UTF_8))
            zos.closeEntry()
        }
        val extraction = ApkInspector.extractFromApkStream(
            java.io.ByteArrayInputStream(baos.toByteArray()),
        )
        assertTrue(extraction.permissionsFound.contains("android.permission.READ_SMS"))
    }

    @Test
    fun ocrQualityScorerGivesHighConfidenceForCleanReceipt() {
        val receipt = """
            ACME SUPERMARKET
            Invoice #INV-4092
            Date: 12/12/2026
            Milk 2L          Rs 120.00
            Bread            Rs 45.00
            Total Paid:      Rs 165.00
            Thank you for shopping with us!
        """.trimIndent()
        val (score, tier, hint) = scoreOcrQuality(receipt, listOf(receipt.length, receipt.length - 6))
        assertEquals(OcrConfidenceTier.HIGH, tier)
        assertTrue(score >= 70)
        assertNull(hint)
    }

    @Test
    fun ocrQualityScorerGivesSpecificGuidanceForEmptySparseAndNoisyOcr() {
        val (emptyScore, emptyTier, emptyHint) = scoreOcrQuality("   ", emptyList())
        assertEquals(0, emptyScore)
        assertEquals(OcrConfidenceTier.LOW, emptyTier)
        assertNotNull(emptyHint)
        assertTrue(emptyHint!!.contains("No readable text"))

        val (_, sparseTier, sparseHint) = scoreOcrQuality("Rs 50", listOf(5))
        assertEquals(OcrConfidenceTier.LOW, sparseTier)
        assertNotNull(sparseHint)
        assertTrue(sparseHint!!.contains("Move closer"))

        val noisy = "###~~~^^^~~~###~~~^^^~~~###~~~^^^~~~###~~~^^^"
        val (_, noisyTier, noisyHint) = scoreOcrQuality(noisy, listOf(noisy.length))
        assertEquals(OcrConfidenceTier.LOW, noisyTier)
        assertNotNull(noisyHint)
        assertTrue(noisyHint!!.contains("blurry or glary"))
    }

    @Test
    fun barcodeFormatterHighlightsOpenAndWepWifiRisks() {
        val openWifi = formatStructuredBarcode(
            valueType = Barcode.TYPE_WIFI,
            rawValue = "WIFI:S:FreeAirport;T:nopass;;",
            wifiSsid = "FreeAirport",
            wifiEncryption = Barcode.WiFi.TYPE_OPEN,
        )
        assertTrue(openWifi.contains("FreeAirport"))
        assertTrue(openWifi.contains("OPEN"))

        val wepWifi = formatStructuredBarcode(
            valueType = Barcode.TYPE_WIFI,
            rawValue = "WIFI:S:OldRouter;T:WEP;P:12345;;",
            wifiSsid = "OldRouter",
            wifiEncryption = Barcode.WiFi.TYPE_WEP,
        )
        assertTrue(wepWifi.contains("WEP"))
    }

    @Test
    fun barcodeFormatterHandlesUrlSmsPhoneAndRawFallback() {
        val urlQr = formatStructuredBarcode(
            valueType = Barcode.TYPE_URL,
            rawValue = "https://example.com/pay",
            url = "https://example.com/pay",
        )
        assertEquals("QR Link: https://example.com/pay", urlQr)

        val smsQr = formatStructuredBarcode(
            valueType = Barcode.TYPE_SMS,
            rawValue = "SMSTO:+919999999999:OTP 1234",
            smsPhone = "+919999999999",
            smsMessage = "OTP 1234",
        )
        assertTrue(smsQr.contains("+919999999999"))
        assertTrue(smsQr.contains("OTP 1234"))

        val phoneQr = formatStructuredBarcode(
            valueType = Barcode.TYPE_PHONE,
            rawValue = "tel:+911800123456",
            phone = "+911800123456",
        )
        assertEquals("Phone QR · Number: +911800123456", phoneQr)

        val rawFallback = formatStructuredBarcode(
            valueType = Barcode.TYPE_TEXT,
            rawValue = "  upi://pay?pa=test@upi  ",
        )
        assertEquals("upi://pay?pa=test@upi", rawFallback)
    }

    @Test
    fun radarWidgetRedactsTitlesWhenPinIsSetAndListsTopThreeWhenUnlocked() {
        val nowMs = 1_700_000_000_000L
        val deadlines = listOf(
            DeadlineRecord(
                id = "d1",
                deadlineType = DeadlineType.TRIAL,
                title = "Secret Electricity Bill",
                billingCycle = BillingCycle.MONTHLY,
                dueAtUtc = Formatters.daysFromNowIso(1, nowMs),
                status = DeadlineStatus.ACTIVE,
                createdAtUtc = Formatters.daysAgoIso(2, nowMs),
                updatedAtUtc = Formatters.daysAgoIso(2, nowMs),
            ),
            DeadlineRecord(
                id = "d2",
                deadlineType = DeadlineType.SUBSCRIPTION,
                title = "Private Cloud Plan",
                billingCycle = BillingCycle.YEARLY,
                dueAtUtc = Formatters.daysFromNowIso(10, nowMs),
                status = DeadlineStatus.ACTIVE,
                createdAtUtc = Formatters.daysAgoIso(2, nowMs),
                updatedAtUtc = Formatters.daysAgoIso(2, nowMs),
            ),
        )

        val lockedState = buildRadarWidgetState(deadlines, hasPin = true, dnsActive = true, nowMs = nowMs)
        assertTrue(lockedState.isRedactedForPin)
        assertEquals("DNS On", lockedState.shieldLabel)
        assertTrue(lockedState.summaryLine.contains("1 urgent"))
        assertTrue(lockedState.lines.none { it.contains("Secret") || it.contains("Private") })

        val openState = buildRadarWidgetState(deadlines, hasPin = false, dnsActive = false, nowMs = nowMs)
        assertFalse(openState.isRedactedForPin)
        assertEquals("Shield Ready", openState.shieldLabel)
        assertEquals(2, openState.lines.size)
        assertTrue(openState.lines[0].startsWith("Secret Electricity Bill"))
        assertTrue(openState.lines[1].startsWith("Private Cloud Plan"))
    }

    @Test
    fun appPreferencesLargeTextDefaultsFalseAndCanBeEnabled() {
        val defaults = app.checkfirst.shield.core.domain.AppPreferences()
        assertFalse(defaults.largeTextEnabled)
        val enabled = defaults.copy(largeTextEnabled = true)
        assertTrue(enabled.largeTextEnabled)
    }

    @Test
    fun integerMoneySplitMonthlyAndInputFormattingAvoidDouble() {
        assertEquals(3333L, Formatters.splitMinorEvenly(10000L, 3))
        assertEquals(3334L, Formatters.splitMinorEvenly(10001L, 3))
        assertEquals(0L, Formatters.splitMinorEvenly(10000L, 0))
        assertEquals(833L, Formatters.monthlyEquivalentMinor(10000L, isYearly = true))
        assertEquals(10000L, Formatters.monthlyEquivalentMinor(10000L, isYearly = false))
        assertEquals("125", Formatters.formatMinorInputString(12500L))
        assertEquals("125.05", Formatters.formatMinorInputString(12505L))
        assertEquals("-42.50", Formatters.formatMinorInputString(-4250L))
    }

    @Test
    fun backupRestorePreviewDoesNotHoldRawJsonAndTracksSkippedCount() {
        val preview = app.checkfirst.shield.data.BackupRestorePreview(
            fileName = "test.vaultbak",
            documentCount = 3,
            deadlineCount = 2,
            historyCount = 4,
            trustRuleCount = 1,
            hasPinInBackup = false,
            skippedCount = 1,
        )
        assertEquals(1, preview.skippedCount)
        assertEquals(3, preview.documentCount)
    }

    @Test
    fun deferredIntentCapsTextAtFourThousandCharsAndExpiresAfterSevenDays() {
        val nowMs = 1_700_000_000_000L
        val hugeText = "A".repeat(6_000)
        val payload = app.checkfirst.shield.ui.state.extractDeferredIntentPayload(
            action = "android.intent.action.SEND",
            dataUriString = null,
            mimeType = "text/plain",
            extraText = hugeText,
            streamUriString = null,
            gatekeeperToken = "tok-1",
            nowMs = nowMs,
        )
        assertEquals(4_000, payload.text?.length)
        assertTrue(app.checkfirst.shield.ui.state.isDeferredIntentValid(payload, nowMs + 6L * 86_400_000L))
        assertFalse(app.checkfirst.shield.ui.state.isDeferredIntentValid(payload, nowMs + 8L * 86_400_000L))
    }

    @Test
    fun threatFeedUrlValidatorRejectsCredentialsPortsAndNonHttps() {
        assertTrue(app.checkfirst.shield.native.ThreatFeedSyncWorker.isSafeFeedUrl("https://cdn.example.com/threat-feed.json"))
        assertTrue(app.checkfirst.shield.native.ThreatFeedSyncWorker.isSafeFeedUrl("https://cdn.example.com:443/threat-feed.json"))
        assertFalse(app.checkfirst.shield.native.ThreatFeedSyncWorker.isSafeFeedUrl("http://cdn.example.com/feed.json"))
        assertFalse(app.checkfirst.shield.native.ThreatFeedSyncWorker.isSafeFeedUrl("https://user:pass@cdn.example.com/feed.json"))
        assertFalse(app.checkfirst.shield.native.ThreatFeedSyncWorker.isSafeFeedUrl("https://cdn.example.com:8443/feed.json"))
        assertFalse(app.checkfirst.shield.native.ThreatFeedSyncWorker.isSafeFeedUrl("https://localhost/feed.json"))
    }
}
