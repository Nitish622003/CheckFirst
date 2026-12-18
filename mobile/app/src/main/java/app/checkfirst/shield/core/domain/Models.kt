package app.checkfirst.shield.core.domain

enum class ThemeId(val wireId: String) {
    THEME("theme"),
    LIQUID_GLASS("liquid-glass"),
    AURORA_VELVET("aurora-velvet"),
    DARK_GRAPHITE("dark-graphite"),
    NEO_BRUTAL("neo-brutal"),
    BENTO_PASTEL("bento-pastel"),
    CYBER_KINETIC("cyber-kinetic"),
    SOVEREIGN_NOIR("sovereign-noir"),
    CASHMERE_BRASS("cashmere-brass"),
    VELVET_OXBLOOD("velvet-oxblood"),
    ATELIER_IVORY("atelier-ivory"),
    SWISS_COBALT("swiss-cobalt"),
    CLARITY_MAX("clarity-max"),
    MIDNIGHT_VELVET("midnight-velvet"),
    SAGE_CALM("sage-calm");

    companion object {
        fun fromWireId(id: String?): ThemeId =
            entries.firstOrNull { it.wireId == id } ?: THEME
    }
}

data class ThemeMeta(
    val id: ThemeId,
    val name: String,
    val era: String,
    val tagline: String,
    val tierLabel: String,
    val isDark: Boolean,
    val swatches: List<Long>,
    val craftNotes: String,
)

object ThemeCatalog {
    val ALL: List<ThemeMeta> = listOf(
        ThemeMeta(
            id = ThemeId.THEME,
            name = "Theme",
            era = "Android Material Default",
            tagline = "Flat Material tonal surfaces with native clarity",
            tierLabel = "Signature",
            isDark = false,
            swatches = listOf(0xFFF4F6FA, 0xFFFFFFFF, 0xFF191C20, 0xFF0B57D0),
            craftNotes = "Material tonal palette, native Android contrast.",
        ),
        ThemeMeta(
            id = ThemeId.LIQUID_GLASS,
            name = "Liquid Glass",
            era = "Spatial Azure Daylight",
            tagline = "Crisp sapphire-teal surfaces with icy highlights",
            tierLabel = "Modern UI",
            isDark = false,
            swatches = listOf(0xFFE8F1FA, 0xFFFFFFFF, 0xFF0D1B2A, 0xFF0284C7),
            craftNotes = "Azure surfaces with oceanic blue accents.",
        ),
        ThemeMeta(
            id = ThemeId.AURORA_VELVET,
            name = "Aurora Glass Dark",
            era = "Iridescent Night",
            tagline = "Deep violet-emerald night canvas with cyan highlights",
            tierLabel = "Modern UI",
            isDark = true,
            swatches = listOf(0xFF090B14, 0xFF141728, 0xFFF3F4FA, 0xFF38BDF8),
            craftNotes = "Deep indigo dark surfaces with vibrant sky accent.",
        ),
        ThemeMeta(
            id = ThemeId.DARK_GRAPHITE,
            name = "Dark Graphite",
            era = "Clean Consumer Dark",
            tagline = "Deep slate cards and crisp emerald clarity for night use",
            tierLabel = "Signature",
            isDark = true,
            swatches = listOf(0xFF0B0F17, 0xFF131A26, 0xFFF1F5F9, 0xFF10B981),
            craftNotes = "OLED-friendly slate contrast with emerald highlights.",
        ),
        ThemeMeta(
            id = ThemeId.NEO_BRUTAL,
            name = "Neo-Brutalist Pop",
            era = "Hard Ink & Editorial Border",
            tagline = "Thick charcoal outlines and electric amber badges",
            tierLabel = "Modern UI",
            isDark = false,
            swatches = listOf(0xFFFAF6EE, 0xFFFFFFFF, 0xFF111111, 0xFFFFD400),
            craftNotes = "Bold ink borders on warm paper stock.",
        ),
        ThemeMeta(
            id = ThemeId.BENTO_PASTEL,
            name = "Soft Clay Bento",
            era = "Tactile Soft Tiles",
            tagline = "Pillowy neutral containers and warm coral accents",
            tierLabel = "Modern UI",
            isDark = false,
            swatches = listOf(0xFFEEF1F6, 0xFFF7F8FC, 0xFF1E2433, 0xFFE11D48),
            craftNotes = "Rounded tiles with punchy coral status focus.",
        ),
        ThemeMeta(
            id = ThemeId.CYBER_KINETIC,
            name = "Kinetic Terminal",
            era = "Precision Fintech Dark",
            tagline = "Pitch-dark security console with mint telemetry",
            tierLabel = "Modern UI",
            isDark = true,
            swatches = listOf(0xFF05080D, 0xFF0B1018, 0xFFE6FFF7, 0xFF00E599),
            craftNotes = "Terminal contrast with sharp mint accents.",
        ),
        ThemeMeta(
            id = ThemeId.SOVEREIGN_NOIR,
            name = "Sovereign Noir",
            era = "Private Swiss Gold Vault",
            tagline = "Obsidian contrast with brushed champagne gold",
            tierLabel = "Ultra-Luxury",
            isDark = true,
            swatches = listOf(0xFF0D0D0F, 0xFF16161A, 0xFFF6F2EA, 0xFFD4AF37),
            craftNotes = "Champagne gold accents on deep obsidian charcoal.",
        ),
        ThemeMeta(
            id = ThemeId.CASHMERE_BRASS,
            name = "Cashmere & Brass",
            era = "Boutique Linen Stationery",
            tagline = "Warm almond stock with aged brass accents",
            tierLabel = "Ultra-Luxury",
            isDark = false,
            swatches = listOf(0xFFF3ECE1, 0xFFFAF6F0, 0xFF231B14, 0xFF8C6226),
            craftNotes = "Soft cream paper stock with warm espresso ink.",
        ),
        ThemeMeta(
            id = ThemeId.VELVET_OXBLOOD,
            name = "Velvet Oxblood",
            era = "Cordovan Leather",
            tagline = "Deep mahogany velvet with blush peach highlights",
            tierLabel = "Ultra-Luxury",
            isDark = true,
            swatches = listOf(0xFF12090B, 0xFF1C1013, 0xFFF6EAE8, 0xFFE29D8C),
            craftNotes = "Warm burgundy dark surfaces with rose peach highlights.",
        ),
        ThemeMeta(
            id = ThemeId.ATELIER_IVORY,
            name = "Daylight Clean",
            era = "Modern Consumer Emerald",
            tagline = "Bright gallery white cards with emerald focus",
            tierLabel = "Signature",
            isDark = false,
            swatches = listOf(0xFFF5F7FA, 0xFFFFFFFF, 0xFF0F172A, 0xFF009966),
            craftNotes = "Crisp emerald palette with clean hierarchy.",
        ),
        ThemeMeta(
            id = ThemeId.SWISS_COBALT,
            name = "Alpine Cobalt",
            era = "Clean Minimal Fintech",
            tagline = "Cool alabaster stone and sharp cobalt blue accents",
            tierLabel = "Signature",
            isDark = false,
            swatches = listOf(0xFFF2F5FA, 0xFFFFFFFF, 0xFF0B1426, 0xFF0052FF),
            craftNotes = "High-precision tabular readability with cobalt blue.",
        ),
        ThemeMeta(
            id = ThemeId.CLARITY_MAX,
            name = "Clarity High Contrast",
            era = "Accessibility High-Legibility",
            tagline = "Stark black-on-white contrast with clear borders",
            tierLabel = "Accessible",
            isDark = false,
            swatches = listOf(0xFFFFFFFF, 0xFFF4F6FB, 0xFF000000, 0xFF0033CC),
            craftNotes = "Designed for bright sunlight and maximum readability.",
        ),
        ThemeMeta(
            id = ThemeId.MIDNIGHT_VELVET,
            name = "Midnight Velvet",
            era = "Deep Emerald Night",
            tagline = "Rich emerald-black canvas with mint highlights",
            tierLabel = "Ultra-Luxury",
            isDark = true,
            swatches = listOf(0xFF07120E, 0xFF0E1E16, 0xFFE8F5EE, 0xFF34D399),
            craftNotes = "Deep green-black surfaces, luminous mint accent.",
        ),
        ThemeMeta(
            id = ThemeId.SAGE_CALM,
            name = "Sage Calm",
            era = "Soft Botanical Light",
            tagline = "Pale sage paper with deep forest ink",
            tierLabel = "Modern UI",
            isDark = false,
            swatches = listOf(0xFFF2F5EF, 0xFFFFFFFF, 0xFF22301F, 0xFF4C7A57),
            craftNotes = "Calm botanical light theme, forest-green accent.",
        ),
    )

    fun metaFor(id: ThemeId): ThemeMeta = ALL.firstOrNull { it.id == id } ?: ALL.first()
}

enum class DocType(val wireId: String, val label: String) {
    RECEIPT("receipt", "Receipt"),
    BILL("bill", "Bill"),
    CONTRACT("contract", "Contract"),
    MESSAGE("message", "Message"),
    TICKET("ticket", "Ticket"),
    OTHER("other", "Other");

    companion object {
        fun fromWireId(v: String?): DocType = entries.firstOrNull { it.wireId == v } ?: OTHER
    }
}

enum class CheckKind(val wireId: String, val label: String) {
    SCAM("scam", "Link & SMS"),
    BILL_MATH("bill_math", "Bill Check"),
    FINE_PRINT("fine_print", "Fine Print"),
    CARE("care", "Rx & Care");

    companion object {
        fun fromWireId(v: String?): CheckKind = entries.firstOrNull { it.wireId == v } ?: SCAM
    }
}

enum class RiskLevel(val wireId: String, val label: String) {
    LOW("low", "Looks Safe"),
    WARN("warn", "Caution"),
    HIGH("high", "High Risk");

    companion object {
        fun fromWireId(v: String?): RiskLevel = entries.firstOrNull { it.wireId == v } ?: LOW
    }
}

enum class DeadlineType(val wireId: String, val label: String) {
    RETURN("return", "Return"),
    TRIAL("trial", "Trial"),
    WARRANTY("warranty", "Warranty"),
    SUBSCRIPTION("subscription", "Subscription"),
    REFILL("refill", "Refill");

    companion object {
        fun fromWireId(v: String?): DeadlineType = entries.firstOrNull { it.wireId == v } ?: TRIAL
    }
}

enum class BillingCycle(val wireId: String) {
    ONCE("once"),
    MONTHLY("monthly"),
    YEARLY("yearly");

    companion object {
        fun fromWireId(v: String?): BillingCycle = entries.firstOrNull { it.wireId == v } ?: ONCE
    }
}

enum class DeadlineStatus(val wireId: String) {
    ACTIVE("active"),
    DONE("done"),
    CANCELLED("cancelled"),
    EXPIRED("expired");

    companion object {
        fun fromWireId(v: String?): DeadlineStatus = entries.firstOrNull { it.wireId == v } ?: ACTIVE
    }
}

enum class CareDocRole {
    PRESCRIPTION,
    LAB_REPORT,
    CARE_NOTE,
}

enum class QrPayloadKind {
    UPI_PAY,
    UPI_MANDATE,
    URL,
    ANDROID_INTENT,
    WIFI,
    TEL,
    SMS,
    TEXT,
}

data class DocumentRecord(
    val id: String,
    val docType: DocType,
    val title: String,
    val merchant: String? = null,
    val rawText: String,
    val pinned: Boolean = false,
    val tags: List<String> = emptyList(),
    val mimeType: String? = null,
    val amountMinor: Long? = null,
    val currency: String = "INR",
    val docDateUtc: String? = null,
    val createdAtUtc: String,
    val updatedAtUtc: String,
    val deletedAtUtc: String? = null,
    // Kotlin-local preview (cacheDir JPEG path). Web parity field is `imagePreviewDataUrl`
    // (data URL) below — different stores, both persisted; serializer emits each when present.
    val previewPath: String? = null,
    // Web-parity fields (types.ts): 384-dim MiniLM embedding (null until neural port lands),
    // content hash (opaque today — nothing computes it yet), and the web preview data URL.
    val embedding: List<Double>? = null,
    val fileHash: String? = null,
    val imagePreviewDataUrl: String? = null,
    // Wire parity with web `DocumentRecord.schemaVersion` (types.ts) — always 2 in both builds.
    // Placed LAST so existing positional constructions keep binding correctly.
    val schemaVersion: Int = 2,
)

data class ScoredDocument(
    val document: DocumentRecord,
    val score: Double = 0.0,
)

data class DeadlineRecord(
    val id: String,
    val documentId: String? = null,
    val deadlineType: DeadlineType,
    val title: String,
    val merchant: String? = null,
    val amountMinor: Long? = null,
    val currency: String = "INR",
    val billingCycle: BillingCycle = BillingCycle.ONCE,
    val dueAtUtc: String,
    val status: DeadlineStatus = DeadlineStatus.ACTIVE,
    val createdAtUtc: String,
    val updatedAtUtc: String,
    val deletedAtUtc: String? = null,
    val remindOffsetsSec: List<Long> = listOf(-172800L, -14400L),
    // Wire parity with web `DeadlineRecord.schemaVersion` (types.ts) — always 2 in both builds.
    // Placed LAST so existing positional constructions keep binding correctly.
    val schemaVersion: Int = 2,
)

data class CheckHistoryRecord(
    val id: String,
    val kind: CheckKind,
    val riskLevel: RiskLevel,
    val score: Int,
    val headline: String,
    val summary: String,
    val snippet: String,
    val fullText: String? = null,
    val analyzedAtUtc: String,
    val deletedAtUtc: String? = null,
)

data class FindingItem(
    val tag: String,
    val source: String, // "rule" | "ml"
    val severity: RiskLevel,
    val title: String,
    val detail: String,
    val excerpt: String? = null,
)

data class MathLineItem(
    val id: String,
    val label: String,
    val qty: Int = 1,
    val unitMinor: Long,
    val totalMinor: Long,
    val isFee: Boolean = false,
    val included: Boolean = true,
)

data class BillMathSummary(
    val currency: String,
    val itemsSubtotalMinor: Long,
    val taxMinor: Long,
    val feesMinor: Long,
    val discountMinor: Long,
    val expectedTotalMinor: Long,
    val printedTotalMinor: Long?,
    val discrepancyMinor: Long?,
    val items: List<MathLineItem>,
)

data class UpiPayDetails(
    val payeeVpa: String,
    val payeeName: String? = null,
    val amount: String? = null,
    val minimumAmount: String? = null,
    val mode: String? = null,
    val note: String? = null,
    val isCollectOrMandate: Boolean = false,
    val isPersonalHandle: Boolean = false,
    val amountEditable: Boolean = true,
)

data class UrlXRayReport(
    val rawUrl: String,
    val cleanUrl: String,
    val strippedTrackers: List<String>,
    val scheme: String,
    val subdomain: String,
    val rootDomain: String,
    val publicSuffix: String,
    val isPunycode: Boolean,
    val isRawIp: Boolean,
    val isShortener: Boolean,
    val hasAuthoritySpoof: Boolean = false,
    val spoofedBrand: String? = null,
    val isUpiCollect: Boolean = false,
    val upiDetails: UpiPayDetails? = null,
    val risk: RiskLevel,
    val reasons: List<String>,
)

data class EnsembleBreakdown(
    val deterministicScore: Int,
    val mlScore: Int,
    val mlLabel: String,
    val finalScore: Int,
)

data class ExtractedDeadlineHint(
    val deadlineType: DeadlineType,
    val title: String,
    val merchant: String? = null,
    val dueAtUtc: String,
    val amountMinor: Long? = null,
    val currency: String = "INR",
    val billingCycle: BillingCycle = BillingCycle.ONCE,
    val highConfidence: Boolean = true,
)

data class CareDecodedItem(
    val code: String,
    val meaning: String,
    val context: String? = null,
)

data class LabHighlight(
    val marker: String,
    val summary: String,
)

data class CareSummary(
    val documentRole: CareDocRole,
    val decodedInstructions: List<CareDecodedItem>,
    val labHighlights: List<LabHighlight>,
    val doctorQuestions: List<String>,
    val disclaimer: String,
)

data class AnalysisReport(
    val id: String,
    val kind: CheckKind,
    val riskLevel: RiskLevel,
    val score: Int,
    val headline: stringAlias,
    val summary: String,
    val findings: List<FindingItem>,
    val ensemble: EnsembleBreakdown,
    val urlXRay: List<UrlXRayReport>,
    val upiSummary: UpiPayDetails? = null,
    val mathSummary: BillMathSummary? = null,
    val careSummary: CareSummary? = null,
    val suggestedReply: String? = null,
    val deadlineHints: List<ExtractedDeadlineHint> = emptyList(),
    val rulepackVersion: String = "2026.11.2",
    val analyzedAtUtc: String,
)

typealias stringAlias = String

data class UserTrustLists(
    val allowlist: List<String> = emptyList(),
    val blocklist: List<String> = emptyList(),
)

data class MerchantSpendStat(
    val merchant: String,
    val totalMinor: Long,
    val count: Int,
)

data class SpendPulseSummary(
    val primaryCurrency: String,
    val monthSpendMinor: Long,
    val monthlyRecurringMinor: Long,
    val annualizedRecurringMinor: Long,
    val trialConversionRiskMinor: Long,
    val feeMentionDocs: Int,
    val topMerchants: List<MerchantSpendStat>,
    val leakWarnings: List<String>,
)

data class QrInspectionResult(
    val rawPayload: String,
    val kind: QrPayloadKind,
    val riskLevel: RiskLevel,
    val headline: String,
    val summary: String,
    val upi: UpiPayDetails? = null,
    val urlXRay: UrlXRayReport? = null,
    val wifiSsid: String? = null,
    val wifiEncryption: String? = null,
    val wifiHidden: Boolean = false,
    val actionableWarnings: List<String> = emptyList(),
)

data class AutoCapturedItem(
    val kind: String,
    val title: String,
    val text: String,
    val sourceTag: String,
    val createdAtMs: Long,
    val imageUri: String? = null,
)

data class AppPreferences(
    val themeId: ThemeId = ThemeId.THEME,
    val autoFileEnabled: Boolean = true,
    val biometricEnabled: Boolean = true,
    val pinHash: String? = null,
    val onboardingDone: Boolean = false,
    val largeTextEnabled: Boolean = false,
    val clipboardAutoCheckEnabled: Boolean = false,
    val preferredCurrency: String = "",
    val autoPurgeTrash30d: Boolean = false,
)

data class CountdownInfo(
    val label: String,
    val daysRemaining: Long,
    val urgent: Boolean,
    val overdue: Boolean,
)
