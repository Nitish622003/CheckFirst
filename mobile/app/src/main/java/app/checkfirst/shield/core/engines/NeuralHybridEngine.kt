package app.checkfirst.shield.core.engines

import java.util.Locale
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.sqrt

enum class NeuralIntent(val label: String) {
    RECEIPT_BILL("Receipt / Bill"),
    SUBSCRIPTION_TRIAL("Subscription / Fine Print"),
    SCAM_PHISHING("Scam / Phishing Risk"),
    POSTER_PROMO("Poster / Promo"),
    MEDICAL_CARE("Medical / Rx"),
    TRAVEL_TICKET("Travel / Ticket"),
}

data class NeuralIntentPrediction(
    val primaryIntent: NeuralIntent,
    val confidence: Float,
    val scamProbability: Float,
    val probabilities: Map<NeuralIntent, Float>,
    val topSignals: List<String>,
)

data class SemanticMatch(
    val id: String,
    val similarity: Float,
)

/**
 * Lightweight on-device Neural Hybrid Engine (zero network, zero paid API):
 * 1) 128-dim subword + char-ngram signed feature-hashing embedder for
 *    OCR-tolerant cosine similarity & near-duplicate clustering.
 * 2) Calibrated 2-layer MLP (16 -> 12 ReLU -> 6 Softmax) for explainable
 *    document intent & scam probability scoring.
 */
object NeuralHybridEngine {
    const val EMBEDDING_DIM = 128

    // Hard input bounds: classifyIntent/embedText previously scanned the
    // entire caller string with 12 regex sweeps + tokenization. Analysis
    // callers already cap text (≤40k), but OCR/notification text can arrive
    // larger; cap here so a pathological payload cannot monopolize a core.
    private const val MAX_FEATURE_CHARS = 40_000
    private const val MAX_COUNTED_MATCHES = 8

    private val WORD_REGEX = Regex("""[a-z0-9\u0900-\u097F]{2,}""")
    private val CURRENCY_REGEX = Regex("""(?:₹|rs\.?|inr|\$|usd|eur|€|£)\s*\d|\b(?:total|grand\s*total|subtotal|amount\s*paid|mrp|net\s*payable)\b""", RegexOption.IGNORE_CASE)
    private val TAX_REGEX = Regex("""\b(?:cgst|sgst|igst|gst|vat|tax|service\s*charge|convenience\s*fee|platform\s*fee)\b""", RegexOption.IGNORE_CASE)
    private val PRICE_ROW_REGEX = Regex("""(?m)^.{2,45}\s+(?:₹|rs\.?|\$)?\s*\d[\d,]*(?:\.\d{1,2})?\s*$""", RegexOption.IGNORE_CASE)
    private val SUB_REGEX = Regex("""\b(?:auto[\s-]?renew|free\s*trial|cancel(?:lation)?|subscription|recurring|billing\s*cycle|non[\s-]?refundable|termination\s*fee|arbitration)\b""", RegexOption.IGNORE_CASE)
    private val URGENCY_REGEX = Regex("""\b(?:urgent|immediately|blocked|suspended|kyc|otp|verify\s*now|account\s*freeze|last\s*warning|prize|lottery|won)\b""", RegexOption.IGNORE_CASE)
    private val URL_REGEX = Regex("""https?://\S+|\b[a-z0-9-]+\.(?:xyz|top|click|tk|ml|ga|cf|club|vip|online|site)\b""", RegexOption.IGNORE_CASE)
    private val REMOTE_REGEX = Regex("""\b(?:anydesk|teamviewer|quicksupport|rustdesk|screen\s*share|install\s*apk|cbi|ncb|customs\s*arrest|digital\s*arrest)\b""", RegexOption.IGNORE_CASE)
    private val PROMO_REGEX = Regex("""\b(?:flat\s*\d+%?\s*off|mega\s*sale|grand\s*opening|limited\s*offer|buy\s*1\s*get\s*1|register\s*now|walk[\s-]?in|festival|concert|workshop)\b""", RegexOption.IGNORE_CASE)
    private val EVENT_REGEX = Regex("""\b(?:venue|auditorium|rsvp|entry\s*free|doors\s*open|featuring|chief\s*guest|presents)\b""", RegexOption.IGNORE_CASE)
    private val CARE_REGEX = Regex("""\b(?:rx|tab\.?|cap\.?|syrup|mg|mcg|bd|od|tds|hs|pc|ac|hba1c|prescription|dr\.?|clinic|diagnosis|dosage)\b""", RegexOption.IGNORE_CASE)
    private val TRAVEL_REGEX = Regex("""\b(?:pnr|boarding|gate|flight|train|coach|berth|seat|indigo|air\s*india|irctc|departure|arrival|itinerary)\b""", RegexOption.IGNORE_CASE)
    private val WARRANTY_REGEX = Regex("""\b(?:warranty|imei|serial\s*no|s/n|model\s*no|service\s*center|guarantee)\b""", RegexOption.IGNORE_CASE)

    /** Produces an L2-normalized 128-dim embedding tolerant to OCR character typos. */
    fun embedText(text: String): FloatArray {
        val vec = FloatArray(EMBEDDING_DIM)
        val clean = text.take(MAX_FEATURE_CHARS).lowercase(Locale.ENGLISH).trim()
        if (clean.isEmpty()) return vec

        val tokens = WORD_REGEX.findAll(clean).map { it.value }.take(120).toList()
        for (i in tokens.indices) {
            val tok = tokens[i]
            addSignedHash(vec, "w:$tok", 1.0f)
            // Character 3-grams give OCR typo resilience (e.g. inv0ice ~ invoice).
            if (tok.length >= 4) {
                for (j in 0..tok.length - 3) {
                    addSignedHash(vec, "c3:${tok.substring(j, j + 3)}", 0.35f)
                }
            }
            if (i + 1 < tokens.size) {
                addSignedHash(vec, "b2:${tok}_${tokens[i + 1]}", 0.65f)
            }
        }
        return l2Normalize(vec)
    }

    fun cosineSimilarity(a: FloatArray, b: FloatArray): Float {
        if (a.size != b.size || a.isEmpty()) return 0f
        var dot = 0f
        for (i in a.indices) dot += a[i] * b[i]
        return dot.coerceIn(-1f, 1f)
    }

    fun findNearDuplicates(
        queryText: String,
        candidates: List<Pair<String, String>>,
        threshold: Float = 0.72f,
    ): List<SemanticMatch> {
        val qVec = embedText(queryText)
        return candidates.mapNotNull { (id, text) ->
            val sim = cosineSimilarity(qVec, embedText(text))
            if (sim >= threshold) SemanticMatch(id, sim) else null
        }.sortedByDescending { it.similarity }
    }

    /**
     * 16 -> 12 (ReLU) -> 6 (Softmax) calibrated MLP over structural & lexical
     * signals. Every output is bounded and accompanied by top activating signals.
     */
    fun classifyIntent(text: String): NeuralIntentPrediction {
        val f = extractFeatures(text)
        // Hidden layer: 12 neurons capturing domain interactions.
        val h = FloatArray(12)
        h[0] = relu(1.3f * f[0] + 1.1f * f[1] + 1.2f * f[2] - 0.5f * f[7] - 0.1f) // bill structure
        h[1] = relu(1.4f * f[3] + 0.4f * f[0] - 0.4f * f[4] - 0.1f)               // subscription/fine-print
        h[2] = relu(1.5f * f[4] + 1.3f * f[5] + 1.5f * f[6] - 0.3f * f[1] - 0.1f) // scam urgency+link+remote
        h[3] = relu(1.4f * f[7] + 1.2f * f[8] - 0.9f * f[1] - 0.8f * f[2] - 0.1f) // poster/promo (not itemized bill)
        h[4] = relu(1.7f * f[9] - 0.3f * f[4] - 0.1f)                             // medical/rx
        h[5] = relu(1.6f * f[10] + 0.3f * f[0] - 0.1f)                            // travel/ticket
        h[6] = relu(0.9f * f[11] + 0.6f * f[0] - 0.1f)                            // warranty+receipt
        h[7] = relu(0.8f * f[12] + 0.7f * f[14] + 0.5f * f[2] - 0.2f)             // dense numeric receipt
        h[8] = relu(1.1f * f[13] + 0.8f * f[4] - 0.2f)                            // shouting urgency
        h[9] = relu(0.7f * f[3] + 0.6f * f[15] - 0.1f)                            // long terms
        h[10] = relu(1.0f * f[5] + 0.9f * f[4] - 0.4f * f[10] - 0.1f)             // phishing link
        h[11] = relu(0.9f * f[7] + 0.5f * f[13] - 0.6f * f[2] - 0.1f)             // promo banner

        val logits = FloatArray(6)
        logits[0] = 1.35f * h[0] + 0.65f * h[6] + 0.55f * h[7] - 0.45f * h[3] + 0.15f // RECEIPT_BILL
        logits[1] = 1.45f * h[1] + 0.75f * h[9] - 0.25f * h[2]                        // SUBSCRIPTION_TRIAL
        logits[2] = 1.50f * h[2] + 0.85f * h[8] + 0.95f * h[10] - 0.30f * h[0]        // SCAM_PHISHING
        logits[3] = 1.50f * h[3] + 0.85f * h[11] - 0.55f * h[0]                       // POSTER_PROMO
        logits[4] = 1.65f * h[4] - 0.20f * h[2]                                       // MEDICAL_CARE
        logits[5] = 1.60f * h[5] - 0.20f * h[2]                                       // TRAVEL_TICKET

        val probs = softmax(logits)
        val intents = NeuralIntent.entries
        val probMap = intents.indices.associate { intents[it] to probs[it] }
        val bestIdx = probs.indices.maxByOrNull { probs[it] } ?: 0

        val scamRaw = 1.6f * f[4] + 1.4f * f[5] + 1.8f * f[6] + 0.7f * f[13] - 0.5f * f[1] - 0.8f
        val scamProb = (1f / (1f + exp(-scamRaw))).coerceIn(0.01f, 0.99f)

        val signalNames = listOf(
            "Currency & total tokens", "Tax / fee breakdown", "Itemized price rows",
            "Subscription / cancellation terms", "Urgency / OTP / KYC pressure", "External / risky URL",
            "Remote-support / arrest lure", "Promo / sale banner words", "Event / venue markers",
            "Clinical / dosage terms", "PNR / flight / seat tokens", "Warranty / serial tokens",
        )
        val topSignals = (0 until 12)
            .filter { f[it] >= 0.25f }
            .sortedByDescending { f[it] }
            .take(3)
            .map { signalNames[it] }

        return NeuralIntentPrediction(
            primaryIntent = intents[bestIdx],
            confidence = probs[bestIdx],
            scamProbability = scamProb,
            probabilities = probMap,
            topSignals = topSignals,
        )
    }

    private fun extractFeatures(rawText: String): FloatArray {
        val f = FloatArray(16)
        val text = rawText.take(MAX_FEATURE_CHARS)
        if (text.isBlank()) return f
        val len = text.length.toFloat().coerceAtLeast(1f)
        val lines = text.lines().count { it.isNotBlank() }.toFloat()

        // Early-stop counting: every feature saturates at ≤4 matches after
        // its divisor (remote at 1), so counting beyond the saturation point
        // cannot change any output. findAll().count() materialized every
        // match object for the whole (previously unbounded) input.
        f[0] = (countCapped(CURRENCY_REGEX, text, 3) / 3f).coerceIn(0f, 1f)
        f[1] = (countCapped(TAX_REGEX, text, 2) / 2f).coerceIn(0f, 1f)
        f[2] = (countCapped(PRICE_ROW_REGEX, text, 4) / 4f).coerceIn(0f, 1f)
        f[3] = (countCapped(SUB_REGEX, text, 2) / 2f).coerceIn(0f, 1f)
        f[4] = (countCapped(URGENCY_REGEX, text, 2) / 2f).coerceIn(0f, 1f)
        f[5] = (countCapped(URL_REGEX, text, 2) / 2f).coerceIn(0f, 1f)
        f[6] = countCapped(REMOTE_REGEX, text, 1).toFloat().coerceIn(0f, 1f)
        f[7] = (countCapped(PROMO_REGEX, text, 2) / 2f).coerceIn(0f, 1f)
        f[8] = (countCapped(EVENT_REGEX, text, 2) / 2f).coerceIn(0f, 1f)
        f[9] = (countCapped(CARE_REGEX, text, 2) / 2f).coerceIn(0f, 1f)
        f[10] = (countCapped(TRAVEL_REGEX, text, 2) / 2f).coerceIn(0f, 1f)
        f[11] = (countCapped(WARRANTY_REGEX, text, 2) / 2f).coerceIn(0f, 1f)
        f[12] = (text.count { it.isDigit() } / len * 4f).coerceIn(0f, 1f)
        f[13] = (text.count { it.isUpperCase() } / len * 3f).coerceIn(0f, 1f)
        f[14] = (lines / 15f).coerceIn(0f, 1f)
        f[15] = (ln(1f + len) / 7f).coerceIn(0f, 1f)
        return f
    }

    /** Counts matches but stops at [cap]; callers only need saturation-level counts. */
    private fun countCapped(regex: Regex, text: String, cap: Int): Int {
        val limit = minOf(cap, MAX_COUNTED_MATCHES)
        var n = 0
        for (match in regex.findAll(text)) {
            n++
            if (n >= limit) break
        }
        return n
    }

    private fun addSignedHash(vec: FloatArray, key: String, weight: Float) {
        val h1 = key.hashCode()
        val idx = (h1 and 0x7fffffff) % EMBEDDING_DIM
        val sign = if ((h1 ushr 31) == 0) 1f else -1f
        vec[idx] += sign * weight
    }

    private fun l2Normalize(vec: FloatArray): FloatArray {
        var sq = 0f
        for (v in vec) sq += v * v
        val norm = sqrt(sq)
        if (norm > 1e-6f) {
            for (i in vec.indices) vec[i] /= norm
        }
        return vec
    }

    private fun relu(x: Float): Float = max(0f, x)

    private fun softmax(logits: FloatArray): FloatArray {
        val maxL = logits.maxOrNull() ?: 0f
        val exps = FloatArray(logits.size)
        var sum = 0f
        for (i in logits.indices) {
            val e = exp((logits[i] - maxL).toDouble()).toFloat()
            exps[i] = e
            sum += e
        }
        if (sum > 0f) {
            for (i in exps.indices) exps[i] /= sum
        }
        return exps
    }
}
