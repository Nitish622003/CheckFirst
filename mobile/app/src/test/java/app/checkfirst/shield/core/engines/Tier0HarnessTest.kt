package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.crypto.VaultBackupCrypto
import app.checkfirst.shield.core.domain.AppTier
import app.checkfirst.shield.core.domain.Capabilities
import app.checkfirst.shield.core.domain.DocType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Phase 2 U6 (CorrectionMemory), U7 (Capabilities seam), and U8 (Tier 0 labeled
 * harness with 100 synthetic redacted fixtures + golden web-export round-trip).
 */
class Tier0HarnessTest {

    private data class LabeledFixture(
        val id: String,
        val expected: DetectedContentKind,
        val text: String,
    )

    @Test
    fun correctionMemoryLearnsMerchantTiebreakWithoutOverridingConfidentEvidence() {
        val mem = CorrectionMemory()
        mem.recordCorrection("Acme Energy", DocType.BILL)
        mem.recordCorrection("Acme Energy", DocType.BILL)

        // Ambiguous/non-confident evidence consults learned tiebreak.
        val tiebreak = mem.tiebreakDocType("Acme Energy!", DocType.OTHER, isConfidentEvidence = false)
        assertEquals(DocType.BILL, tiebreak)

        // Confident evidence gate is NEVER overridden by correction memory.
        val gated = mem.tiebreakDocType("Acme Energy", DocType.CONTRACT, isConfidentEvidence = true)
        assertEquals(DocType.CONTRACT, gated)
    }

    @Test
    fun correctionMemoryRejectionsJsonRoundTripAndClear() {
        val mem = CorrectionMemory()
        mem.recordCorrection("Fresh Mart", DocType.RECEIPT)
        mem.recordCorrection("Fresh Mart", DocType.RECEIPT)
        mem.recordRejection("Fresh Mart", DocType.MESSAGE)

        val restored = CorrectionMemory.fromJson(mem.toJson())
        assertEquals(1, restored.entryCount())
        assertEquals(DocType.RECEIPT, restored.tiebreakDocType("Fresh Mart", DocType.OTHER, isConfidentEvidence = false))

        restored.clear()
        assertEquals(0, restored.entryCount())
        assertEquals(DocType.OTHER, restored.tiebreakDocType("Fresh Mart", DocType.OTHER, isConfidentEvidence = false))
    }

    @Test
    fun capabilitiesMirrorProvidesFreeTierWithAllFeaturesEnabled() {
        val caps = Capabilities.current()
        assertEquals(AppTier.FREE, caps.tier)
        assertTrue(caps.unlimitedLocalChecks)
        assertTrue(caps.unlimitedVaultDocs)
        assertTrue(caps.radarDeadlineReminders)
        assertTrue(caps.onDeviceDnsShield)
        assertTrue(caps.encryptedBackups)
        assertTrue(caps.insightsAnalytics)
    }

    @Test
    fun tier0HundredSyntheticFixturesMeetAccuracyAndPosterSafetyGates() {
        val fixtures = buildHundredSyntheticFixtures()
        assertEquals(120, fixtures.size)

        var exactHits = 0
        var posterAsBillLeaks = 0
        val misses = mutableListOf<String>()

        for (fx in fixtures) {
            val res = DocumentClassifier.classify(fx.text)
            if (res.kind == fx.expected) {
                exactHits++
            } else {
                misses += "${fx.id}: expected=${fx.expected} got=${res.kind}"
            }
            if (fx.expected == DetectedContentKind.EVENT_OR_POSTER && res.kind == DetectedContentKind.BILL_OR_RECEIPT) {
                posterAsBillLeaks++
            }
        }

        assertEquals("Event/sale posters must never leak as bills", 0, posterAsBillLeaks)
        assertTrue("Expected >= 108/120 (90%) exact hits, got $exactHits/120. Misses: $misses", exactHits >= 108)
    }

    @Test
    fun goldenWebExportJsonRoundTripsThroughKotlinCodec() {
        val goldenWebJson = """
            {
              "schemaVersion": 2,
              "documents": [
                {
                  "id": "doc-web-1",
                  "schemaVersion": 2,
                  "docType": "receipt",
                  "title": "Metro Grocery Receipt",
                  "merchant": "Metro Mart",
                  "rawText": "Metro Mart Tax Invoice #4412\nMilk 60.00\nBread 40.00\nGrand Total Rs 100.00",
                  "pinned": true,
                  "tags": ["auto-filed", "receipt"],
                  "mimeType": "image/jpeg",
                  "amountMinor": 10000,
                  "currency": "INR",
                  "docDateUtc": "2026-12-01T00:00:00Z",
                  "createdAtUtc": "2026-12-01T10:00:00Z",
                  "updatedAtUtc": "2026-12-01T10:00:00Z",
                  "embedding": [0.125, -0.25, 0.5],
                  "fileHash": "sha256:abc123def456",
                  "imagePreviewDataUrl": "data:image/jpeg;base64,/9j/4AAQSkZJRg=="
                }
              ],
              "deadlines": [
                {
                  "id": "dl-web-1",
                  "schemaVersion": 2,
                  "documentId": "doc-web-1",
                  "deadlineType": "return",
                  "title": "Return window closes",
                  "merchant": "Metro Mart",
                  "amountMinor": 10000,
                  "currency": "INR",
                  "billingCycle": "once",
                  "dueAtUtc": "2026-12-20T00:00:00Z",
                  "status": "active",
                  "createdAtUtc": "2026-12-01T10:00:00Z",
                  "updatedAtUtc": "2026-12-01T10:00:00Z",
                  "remindOffsetsSec": [-172800, -14400]
                }
              ],
              "checkHistory": [
                {
                  "id": "chk-web-1",
                  "kind": "bill_math",
                  "riskLevel": "low",
                  "score": 12,
                  "headline": "Bill math verified",
                  "summary": "Subtotal and tax reconcile",
                  "snippet": "Metro Mart Tax Invoice #4412",
                  "analyzedAtUtc": "2026-12-01T10:00:00Z"
                }
              ],
              "preferences": {
                "themeId": "theme",
                "autoFileEnabled": true,
                "biometricEnabled": true,
                "onboardingDone": true,
                "largeTextEnabled": true
              },
              "trustLists": {
                "allowlist": ["trusted-store.example"],
                "blocklist": ["bad-phish.xyz"]
              }
            }
        """.trimIndent()

        val encrypted = VaultBackupCrypto.encryptBackupJson(goldenWebJson, "golden-pass-2026".toCharArray())
        val decrypted = VaultBackupCrypto.decryptBackupJson(encrypted, "golden-pass-2026".toCharArray())

        assertEquals(goldenWebJson, decrypted)
        assertTrue(decrypted.contains("\"schemaVersion\": 2"))
        assertTrue(decrypted.contains("\"embedding\": [0.125, -0.25, 0.5]"))
        assertTrue(decrypted.contains("\"fileHash\": \"sha256:abc123def456\""))
        assertTrue(decrypted.contains("\"imagePreviewDataUrl\": \"data:image/jpeg;base64,/9j/4AAQSkZJRg==\""))
        assertTrue(decrypted.contains("\"largeTextEnabled\": true"))
        assertTrue(decrypted.contains("\"allowlist\": [\"trusted-store.example\"]"))
        assertTrue(decrypted.contains("\"blocklist\": [\"bad-phish.xyz\"]"))
    }

    private fun buildHundredSyntheticFixtures(): List<LabeledFixture> {
        val out = mutableListOf<LabeledFixture>()

        // 20 Bills / Receipts
        val billVendors = listOf(
            "Apex Supermart", "Green Valley Grocers", "City Pharmacy", "Metro Bistro", "Sunrise Bakery",
            "TechHub Electronics", "Urban Hardware", "FreshBasket", "Spice Corner", "Daily Needs",
            "BlueWave Laundry", "Star Books", "QuickMart Express", "HomeCare Supplies", "Oceanic Seafood",
            "Bakers Street", "Corner Cafe", "Alpha Stationery", "Royal Sweets", "Prime Auto Parts",
        )
        billVendors.forEachIndexed { i, v ->
            val a = 100 + i * 15
            val b = 50 + i * 5
            val tax = (a + b) / 20
            val total = a + b + tax
            out += LabeledFixture(
                id = "bill_${i + 1}",
                expected = DetectedContentKind.BILL_OR_RECEIPT,
                text = "$v\nTax Invoice #INV-${1000 + i}\nItem A  $a.00\nItem B  $b.00\nCGST + SGST 5%  $tax.00\nGrand Total  Rs $total.00",
            )
        }

        // 20 Tickets / Boarding Passes
        for (i in 1..20) {
            val isFlight = i % 2 == 0
            val txt = if (isFlight) {
                "BOARDING PASS · Flight AI-${400 + i}\nPNR: XYZ${100 + i}\nDeparture 07:30 · Gate B$i · Seat ${10 + i}A\nPassenger: Test Traveler"
            } else {
                "IRCTC E-Ticket · PNR 482-9104${10 + i}\nTrain 1200$i Shatabdi Express\nCoach C${(i % 5) + 1} Seat ${20 + i}\nDeparture 06:15 AM"
            }
            out += LabeledFixture("ticket_$i", DetectedContentKind.TICKET, txt)
        }

        // 15 Contracts / Terms / Fine Print
        val contractSubjects = listOf(
            "Residential Lease Agreement", "Gym Membership Terms", "Annual SaaS Subscription",
            "Extended Warranty Policy", "Freelance Service Agreement", "Car Rental Terms & Conditions",
            "Insurance Policy Rider", "Co-working Space License", "Broadband Lock-in Contract",
            "Credit Card Fee Schedule", "Cloud Storage Renewal Terms", "Home Appliance AMC",
            "Coaching Institute Refund Policy", "Parking Permit Agreement", "Equipment Lease Terms",
        )
        contractSubjects.forEachIndexed { i, subj ->
            out += LabeledFixture(
                id = "contract_${i + 1}",
                expected = DetectedContentKind.CONTRACT_OR_TERMS,
                text = "$subj\nBy signing this agreement you agree to automatic renewal unless cancelled with 30 days written notice. Early termination fee applies. Arbitration clause governs disputes.",
            )
        }

        // 15 Prescriptions / Medical Care Notes
        val meds = listOf(
            "Amoxicillin 500mg", "Metformin 500mg", "Atorvastatin 10mg", "Paracetamol 650mg", "Azithromycin 250mg",
            "Omeprazole 20mg", "Cetirizine 10mg", "Vitamin D3 60000 IU", "Pantoprazole 40mg", "Losartan 50mg",
            "Ibuprofen 400mg", "Montelukast 10mg", "Rosuvastatin 10mg", "Ciprofloxacin 500mg", "Levothyroxine 50mcg",
        )
        meds.forEachIndexed { i, med ->
            out += LabeledFixture(
                id = "rx_${i + 1}",
                expected = DetectedContentKind.PRESCRIPTION_OR_CARE,
                text = "Dr. A. Sharma (MBBS, MD) · Rx Prescription\nPatient: Demo User\n1. Tab $med — 1 tab twice daily after meals for 7 days\nFollow up after 14 days.",
            )
        }

        // 15 Event / Sale Posters (must NEVER classify as BILL_OR_RECEIPT)
        val events = listOf(
            "Tech Summit 2026", "Indie Music Night", "Weekend Food Carnival", "Startup Demo Day", "Artisan Craft Fair",
            "Designers Meetup", "Marathon Expo", "Jazz Under Stars", "Book Lovers Festival", "Photography Workshop",
            "AI Builders Conference", "Spring Comedy Show", "Classical Dance Recital", "Farmers Market Live", "Film Screening Night",
        )
        events.forEachIndexed { i, ev ->
            out += LabeledFixture(
                id = "poster_${i + 1}",
                expected = DetectedContentKind.EVENT_OR_POSTER,
                text = "JOIN US AT $ev!\nVenue: City Convention Center\nDate: Saturday 19 Dec · 6:00 PM onwards\nSpeakers & Live Performances\nEarly Bird Pass  499\nVIP Pass  999\nStudent Entry  299",
            )
        }

        // 15 Scam / Phishing / OTP Lures
        val scamDomains = listOf(
            "hdfc-kyc-update.xyz", "sbi-verify-pan.top", "icici-reward-claim.click", "axis-alert-login.tk",
            "paytm-refund-help.icu", "upi-collect-bonus.xyz", "epfo-kyc-portal.top", "electricity-cut-alert.click",
            "courier-customs-fee.icu", "bank-suspend-fix.xyz", "income-tax-refund-now.top", "aadhaar-update-urgent.click",
            "loan-instant-approve.tk", "lottery-winner-claim.icu", "sim-block-verify.xyz",
        )
        scamDomains.forEachIndexed { i, dom ->
            out += LabeledFixture(
                id = "scam_${i + 1}",
                expected = DetectedContentKind.SCAM_OR_MESSAGE,
                text = "URGENT ALERT: Your account will be suspended in 2 hours! Share OTP or verify KYC immediately at http://$dom/verify?utm_source=sms",
            )
        }

        // 20 Noisy OCR Variants (typos, wrapped lines, mixed scripts, O/0/S/5/I/1 confusions)
        for (i in 1..4) {
            out += LabeledFixture(
                id = "noisy_bill_$i",
                expected = DetectedContentKind.BILL_OR_RECEIPT,
                text = "B1str0 Cafe #$i\nTax Inv0ice\nC0ffee 12O.OO\nT0ast 8O.OO\nCGST 5% 1O\nGrand T0tal Rs 21O.OO",
            )
            out += LabeledFixture(
                id = "noisy_ticket_$i",
                expected = DetectedContentKind.TICKET,
                text = "B0ARDING PASS Fl1ght 6E-20$i\nPNR AB12$i\nGate A$i Seat 14C\nDeparture 08:15",
            )
            out += LabeledFixture(
                id = "noisy_rx_$i",
                expected = DetectedContentKind.PRESCRIPTION_OR_CARE,
                text = "Dr Rao Rx Prescr1ption\nTab Paracetam0l 650mg\n1 tab twice daily\nRefill 14 days",
            )
            out += LabeledFixture(
                id = "noisy_poster_$i",
                expected = DetectedContentKind.EVENT_OR_POSTER,
                text = "J0IN US!\nTech Meetup #$i\nVenue: Main Hall\nDate: 22 Dec 6:00 PM\nEarly Bird Pass 399\nVIP Pass 799",
            )
            out += LabeledFixture(
                id = "noisy_scam_$i",
                expected = DetectedContentKind.SCAM_OR_MESSAGE,
                text = "URGENT: Account bl0cked in 2h! Verify KYC at http://kyc-fix-$i.xyz/otp share OTP now",
            )
        }

        return out
    }

    @Test
    fun vaultSearchSemanticBoostRanksMatchingEmbeddingHigher() {
        val emb = NeuralHybridEngine.embedText("solar inverter battery warranty").map { it.toDouble() }
        val qEmb = NeuralHybridEngine.embedText("solar inverter")
        val now = "2026-12-01T00:00:00Z"
        val docs = listOf(
            app.checkfirst.shield.core.domain.DocumentRecord(
                id = "d-match",
                docType = DocType.RECEIPT,
                title = "Hardware Purchase",
                rawText = "Invoice #101 Power backup unit",
                createdAtUtc = now,
                updatedAtUtc = now,
                embedding = emb,
            ),
            app.checkfirst.shield.core.domain.DocumentRecord(
                id = "d-other",
                docType = DocType.RECEIPT,
                title = "Grocery Store",
                rawText = "Invoice #102 Apples and Milk",
                createdAtUtc = now,
                updatedAtUtc = now,
            ),
        )
        val ranked = VaultSearchEngine.search(docs, "backup", queryEmbedding = qEmb)
        assertTrue(ranked.isNotEmpty())
        assertEquals("d-match", ranked.first().document.id)
    }

    @Test
    fun insightsEngineComputesWeeklyVaultHealthSummary() {
        val nowMs = 1_700_000_000_000L
        val summary = InsightsEngine.compute(emptyList(), emptyList(), emptyList(), nowMs)
        assertTrue(summary.weeklyHealthSummary.startsWith("Weekly Vault Health:"))
    }

    @Test
    fun benchmarkSerializeAndSealFiveHundredDocsUnderBudget() {
        val emb = NeuralHybridEngine.embedText("Sample grocery invoice with tax").map { it.toDouble() }
        val now = "2026-12-01T00:00:00Z"
        val bigJson = buildString(128_000) {
            append("""{"schemaVersion":2,"documents":[""")
            for (i in 0 until 500) {
                if (i > 0) append(',')
                append("""{"id":"bench-$i","docType":"receipt","title":"Receipt $i","rawText":"Item A 100\nGrand Total 100","createdAtUtc":"$now","updatedAtUtc":"$now","embedding":""")
                append(emb.joinToString(",", "[", "]"))
                append('}')
            }
            append("]}")
        }
        val t0 = System.nanoTime()
        val sealed = VaultBackupCrypto.encryptBackupJson(bigJson, "bench-pass-2026".toCharArray())
        val elapsedMs = (System.nanoTime() - t0) / 1_000_000L
        println("P2.5 Benchmark 500-doc seal (${bigJson.length} chars): ${elapsedMs}ms")
        assertTrue(sealed.isNotEmpty())
        assertTrue("Expected 500-doc seal < 3000ms on JVM, took ${elapsedMs}ms", elapsedMs < 3_000L)
    }
}
