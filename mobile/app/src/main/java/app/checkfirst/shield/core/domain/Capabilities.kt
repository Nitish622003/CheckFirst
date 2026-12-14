package app.checkfirst.shield.core.domain

/**
 * Entitlements seam mirroring web's `IEntitlementProvider` / `FreeEntitlementsAdapter` (U7).
 * Currently all capabilities are enabled on [AppTier.FREE] with zero paywalls;
 * future gating only needs to swap the [EntitlementProvider] implementation.
 */
enum class AppTier(val wireId: String) {
    FREE("free"),
    PRO("pro"),
}

data class EntitlementCapabilities(
    val tier: AppTier = AppTier.FREE,
    val unlimitedLocalChecks: Boolean = true,
    val unlimitedVaultDocs: Boolean = true,
    val radarDeadlineReminders: Boolean = true,
    val onDeviceDnsShield: Boolean = true,
    val encryptedBackups: Boolean = true,
    val insightsAnalytics: Boolean = true,
)

interface EntitlementProvider {
    fun current(): EntitlementCapabilities
}

object FreeEntitlementsProvider : EntitlementProvider {
    private val FREE = EntitlementCapabilities(tier = AppTier.FREE)
    override fun current(): EntitlementCapabilities = FREE
}

object Capabilities {
    @Volatile
    private var provider: EntitlementProvider = FreeEntitlementsProvider

    fun current(): EntitlementCapabilities = provider.current()
}
