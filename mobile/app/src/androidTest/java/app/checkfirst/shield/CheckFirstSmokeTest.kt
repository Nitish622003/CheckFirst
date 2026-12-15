package app.checkfirst.shield

import android.appwidget.AppWidgetManager
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import app.checkfirst.shield.core.domain.BillingCycle
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DeadlineStatus
import app.checkfirst.shield.core.domain.DeadlineType
import app.checkfirst.shield.core.utils.Formatters
import app.checkfirst.shield.data.CheckFirstRepository
import app.checkfirst.shield.data.parseSnapshotJsonWithStats
import app.checkfirst.shield.native.RadarAppWidgetProvider
import app.checkfirst.shield.native.buildRadarWidgetState
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Minimal instrumented smoke suite (Audit #4 P2.6): exercises real Android
 * context/org.json/Keystore/AppWidget paths on device or emulator.
 */
class CheckFirstSmokeTest {

    @Test
    fun repositoryLoadsOrInitsWithEncryptedStorage() = runBlocking {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        val repo = CheckFirstRepository.getInstance(ctx)
        val snap = repo.loadOrInit()
        assertNotNull(snap)
        assertTrue(snap.documents.isNotEmpty() || snap.deadlines.isNotEmpty())
    }

    @Test
    fun snapshotParserSkipsMalformedRecordWithoutFailingWholeRestore() {
        val json = """
            {
              "schemaVersion": 2,
              "documents": [
                { "id": "", "title": "Broken missing id" },
                { "id": "ok-1", "title": "Valid Doc", "docType": "receipt" }
              ]
            }
        """.trimIndent()
        val (snap, skipped) = parseSnapshotJsonWithStats(json)
        assertEquals(1, skipped)
        assertEquals(1, snap.documents.size)
        assertEquals("ok-1", snap.documents.first().id)
    }

    @Test
    fun widgetStateRedactsTitlesWhenPinIsSetAndManagerExists() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        assertNotNull(AppWidgetManager.getInstance(ctx))
        val nowMs = System.currentTimeMillis()
        val dl = DeadlineRecord(
            id = "smoke-dl",
            deadlineType = DeadlineType.TRIAL,
            title = "Sensitive Trial Title",
            billingCycle = BillingCycle.MONTHLY,
            dueAtUtc = Formatters.daysFromNowIso(2, nowMs),
            status = DeadlineStatus.ACTIVE,
            createdAtUtc = Formatters.nowUtcIso(),
            updatedAtUtc = Formatters.nowUtcIso(),
        )
        val state = buildRadarWidgetState(listOf(dl), hasPin = true, dnsActive = false, nowMs = nowMs)
        assertTrue(state.isRedactedForPin)
        assertTrue(state.lines.none { it.contains("Sensitive") })
        RadarAppWidgetProvider.requestRefresh(ctx)
    }
}
