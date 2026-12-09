package app.checkfirst.shield.core.engines

import app.checkfirst.shield.core.domain.UserTrustLists
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.Locale

object ThreatSeedList {
    const val DEFAULT_RULEPACK_VERSION = "2026.11.2"

    val SEED_THREAT_DOMAINS: List<String> = listOf(
        "hdfc-kyc-verify.xyz",
        "sbi-yono-update.xyz",
        "icici-kyc-portal.top",
        "paypa1-secure-login.com",
        "arnazon-order-refund.click",
        "indiapost-customs-fee.xyz",
        "fedex-parcel-hold.top",
        "dhl-delivery-fee.click",
        "uidai-aadhaar-update.xyz",
        "incometax-refund-claim.top",
        "netflix-billing-verify.xyz",
        "appleid-locked-support.click",
    )
}

enum class TrustRuleKind { ALLOW, BLOCK }

object UserTrustList {
    const val MAX_RULES_PER_LIST = 200

    fun normalizeTrustRuleKey(raw: String): String? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty() || trimmed.length > 240) return null

        if (trimmed.lowercase(Locale.ENGLISH).startsWith("upi://")) {
            val match = Regex("""[?&]pa=([^&]+)""", RegexOption.IGNORE_CASE).find(trimmed) ?: return null
            val vpa = runCatching {
                URLDecoder.decode(match.groupValues[1], StandardCharsets.UTF_8.name())
            }.getOrDefault(match.groupValues[1]).trim().lowercase(Locale.ENGLISH)
            if (vpa.isEmpty() || vpa.any { it.isWhitespace() } || !vpa.contains("@")) return null
            return vpa
        }

        if ("@" in trimmed && "://" !in trimmed && "/" !in trimmed) {
            val vpa = trimmed.lowercase(Locale.ENGLISH)
            if (vpa.length < 3 || vpa.any { it.isWhitespace() }) return null
            return vpa
        }

        val withScheme = if (Regex("""^[a-z]+://""", RegexOption.IGNORE_CASE).containsMatchIn(trimmed)) {
            trimmed
        } else {
            "https://$trimmed"
        }
        val host = runCatching {
            URI(withScheme).host?.lowercase(Locale.ENGLISH)?.removePrefix("www.")
        }.getOrNull()?.trim().orEmpty()

        if (host.isEmpty() || host.any { it.isWhitespace() } || "." !in host) return null
        return host
    }

    fun matchesRuleSet(candidateRaw: String, rules: List<String>): Boolean {
        val candidate = candidateRaw.trim().lowercase(Locale.ENGLISH).removePrefix("www.")
        if (candidate.isEmpty() || rules.isEmpty()) return false
        return rules.any { rawRule ->
            val rule = rawRule.trim().lowercase(Locale.ENGLISH)
            candidate == rule ||
                (!candidate.contains("@") && !rule.contains("@") && candidate.endsWith(".$rule"))
        }
    }

    fun getEffectiveBlockedDomains(
        seedDomains: List<String>,
        lists: UserTrustLists,
    ): List<String> {
        val allowSet = lists.allowlist.map { it.lowercase(Locale.ENGLISH) }.toSet()
        val combined = LinkedHashSet<String>()
        seedDomains.forEach { d ->
            val norm = d.lowercase(Locale.ENGLISH)
            if (norm !in allowSet) combined.add(norm)
        }
        lists.blocklist.forEach { combined.add(it.lowercase(Locale.ENGLISH)) }
        return combined.toList()
    }

    fun addRule(
        current: UserTrustLists,
        rawKey: String,
        kind: TrustRuleKind,
    ): Pair<String, UserTrustLists>? {
        val key = normalizeTrustRuleKey(rawKey) ?: return null
        val newAllow = current.allowlist.filterNot { it.equals(key, ignoreCase = true) }.toMutableList()
        val newBlock = current.blocklist.filterNot { it.equals(key, ignoreCase = true) }.toMutableList()
        if (kind == TrustRuleKind.ALLOW) {
            newAllow.add(0, key)
        } else {
            newBlock.add(0, key)
        }
        return key to UserTrustLists(
            allowlist = newAllow.take(MAX_RULES_PER_LIST),
            blocklist = newBlock.take(MAX_RULES_PER_LIST),
        )
    }

    fun removeRule(
        current: UserTrustLists,
        rawKey: String,
        kind: TrustRuleKind,
    ): UserTrustLists {
        val key = normalizeTrustRuleKey(rawKey) ?: rawKey.trim().lowercase(Locale.ENGLISH)
        return if (kind == TrustRuleKind.ALLOW) {
            current.copy(allowlist = current.allowlist.filterNot { it.equals(key, ignoreCase = true) })
        } else {
            current.copy(blocklist = current.blocklist.filterNot { it.equals(key, ignoreCase = true) })
        }
    }
}
