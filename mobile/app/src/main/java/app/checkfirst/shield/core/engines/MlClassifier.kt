package app.checkfirst.shield.core.engines

import java.util.Locale
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.roundToInt

enum class MlClass(val wireId: String) {
    SCAM("scam"),
    TRAP("trap"),
    BILL("bill"),
    LEGIT("legit"),
}

data class MlClassificationResult(
    val predicted: MlClass,
    val probs: Map<MlClass, Double>,
    val scamRiskScore: Int,
    val trapRiskScore: Int,
    val topFeatures: List<String>,
)

object MlClassifier {
    // Hoisted tokenizer patterns (were Regex(...) compiled per tokenize call).
    private val NON_TOKEN_REGEX = Regex("""[^a-z0-9₹$]+""")
    private val WHITESPACE_REGEX = Regex("""\s+""")

    private val SCAM_SAMPLES = listOf(
        "urgent kyc blocked sbi bank update pan link otp immediately suspended",
        "your hdfc account blocked 2 hrs click verify login http",
        "won prize lottery claim reward pay verification fee upi collect",
        "india post parcel customs duty fee unpaid click pay",
        "netflix billing failed update payment card details suspended",
        "income tax refund approve link enter bank pin cvv",
        "electricity connection disconnected tonight pay immediately helpline",
        "dear customer icici account deactivated verify aadhaar pan",
        "anydesk teamviewer quicksupport download support app screen share 9 digit code",
        "digital arrest trai cbi warrant aadhaar disconnected skype video call",
    )

    private val TRAP_SAMPLES = listOf(
        "automatically renew monthly subscription unless cancelled prior written notice",
        "non refundable fees waives all pro rata refunds minimum commitment lock in",
        "early termination fee liquidated damages security deposit forfeit deduct painting",
        "at our sole discretion modify terms fees without prior notice",
        "binding arbitration waive right class action indemnify hold harmless",
        "7 day free trial converts paid subscription 1675 per month unless cancelled",
        "30 days prior written notice required before lease termination",
        "agreement renews automatically for successive terms unless cancelled 15 days before",
    )

    private val BILL_SAMPLES = listOf(
        "paneer tikka butter naan service charge 10 percent cgst sgst grand total",
        "subtotal item total discount coupon invoice receipt paid upi",
        "convenience fee platform fee late fee delivery surcharge gst",
        "qty unit price amount payable balance due tax summary",
        "spice garden bistro restaurant bill cash memo order",
    )

    private val LEGIT_SAMPLES = listOf(
        "your order sony headphones confirmed amazon invoice warranty receipt",
        "irctc vande bharat express ticket pnr confirmed coach seat departure",
        "meeting notes tomorrow team standup agenda quarterly roadmap",
        "monthly rent receipt paid to landlord bank transfer reference",
        "take one tablet daily after meals morning prescription vitamin d",
        "your payment 500 received safely merchant receipt thank you",
    )

    private val vocab = LinkedHashSet<String>()
    private val countsByClass: Map<MlClass, Map<String, Int>>
    private val totalTokensByClass: Map<MlClass, Int>

    init {
        val rawCorpus = mapOf(
            MlClass.SCAM to SCAM_SAMPLES,
            MlClass.TRAP to TRAP_SAMPLES,
            MlClass.BILL to BILL_SAMPLES,
            MlClass.LEGIT to LEGIT_SAMPLES,
        )
        val tmpCounts = mutableMapOf<MlClass, MutableMap<String, Int>>()
        val tmpTotals = mutableMapOf<MlClass, Int>()
        for ((cls, docs) in rawCorpus) {
            val freq = mutableMapOf<String, Int>()
            var total = 0
            for (doc in docs) {
                for (tok in tokenize(doc)) {
                    vocab.add(tok)
                    freq[tok] = (freq[tok] ?: 0) + 1
                    total++
                }
            }
            tmpCounts[cls] = freq
            tmpTotals[cls] = total
        }
        countsByClass = tmpCounts
        totalTokensByClass = tmpTotals
    }

    fun tokenize(raw: String): List<String> {
        val cleaned = raw.take(12_000)
            .lowercase(Locale.ENGLISH)
            .replace(NON_TOKEN_REGEX, " ")
            .trim()
        if (cleaned.isEmpty()) return emptyList()
        val words = cleaned.split(WHITESPACE_REGEX).filter { it.length >= 2 }
        val tokens = ArrayList<String>(words.size * 2)
        tokens.addAll(words)
        for (i in 0 until words.size - 1) {
            tokens.add("${words[i]}_${words[i + 1]}")
        }
        return tokens
    }

    private fun logLikelihood(tok: String, cls: MlClass): Double {
        val c = countsByClass[cls]?.get(tok) ?: 0
        val total = totalTokensByClass[cls] ?: 0
        val vSize = max(1, vocab.size)
        return ln((c + 1).toDouble() / (total + vSize).toDouble())
    }

    fun classify(text: String): MlClassificationResult {
        val tokens = tokenize(text)
        if (tokens.isEmpty()) {
            val defaultProbs = mapOf(
                MlClass.SCAM to 0.1,
                MlClass.TRAP to 0.1,
                MlClass.BILL to 0.1,
                MlClass.LEGIT to 0.7,
            )
            return MlClassificationResult(
                predicted = MlClass.LEGIT,
                probs = defaultProbs,
                scamRiskScore = 10,
                trapRiskScore = 10,
                topFeatures = emptyList(),
            )
        }

        val priorLog = ln(0.25)
        val logScores = EnumMapCompat.scoresFor(tokens, priorLog, ::logLikelihood)
        val maxLog = logScores.values.max()
        val expMap = logScores.mapValues { (_, v) -> exp(v - maxLog) }
        val sumExp = expMap.values.sum().coerceAtLeast(1e-12)
        val probs = expMap.mapValues { (_, v) -> v / sumExp }
        val predicted = probs.maxBy { it.value }.key

        val featureScores = linkedMapOf<String, Double>()
        for (tok in tokens) {
            if ("_" !in tok && tok in vocab) {
                val scamDiff = logLikelihood(tok, MlClass.SCAM) - logLikelihood(tok, MlClass.LEGIT)
                val trapDiff = logLikelihood(tok, MlClass.TRAP) - logLikelihood(tok, MlClass.LEGIT)
                val delta = max(scamDiff, trapDiff)
                if (delta > 0.6) {
                    featureScores[tok] = delta
                }
            }
        }
        val topFeatures = featureScores.entries
            .sortedByDescending { it.value }
            .take(5)
            .map { it.key }

        return MlClassificationResult(
            predicted = predicted,
            probs = probs,
            scamRiskScore = ((probs[MlClass.SCAM] ?: 0.0) * 100.0).roundToInt(),
            trapRiskScore = ((probs[MlClass.TRAP] ?: 0.0) * 100.0).roundToInt(),
            topFeatures = topFeatures,
        )
    }

    private object EnumMapCompat {
        inline fun scoresFor(
            tokens: List<String>,
            prior: Double,
            fn: (String, MlClass) -> Double,
        ): Map<MlClass, Double> {
            val out = LinkedHashMap<MlClass, Double>(4)
            for (cls in MlClass.entries) {
                var sum = prior
                for (tok in tokens) sum += fn(tok, cls)
                out[cls] = sum
            }
            return out
        }
    }
}
