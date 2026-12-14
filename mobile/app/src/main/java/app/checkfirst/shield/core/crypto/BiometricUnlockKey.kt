package app.checkfirst.shield.core.crypto

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/**
 * Crypto-bound biometric unlock proof (residual F5).
 *
 * This key is generated with `setUserAuthenticationRequired(true)` and
 * STRONG-biometric validity, so its [Cipher] can only be initialized after a
 * successful [androidx.biometric.BiometricPrompt] that was bound to it via
 * `CryptoObject`. [issueProof] encrypts a fixed canary; the ViewModel only
 * unlocks when presented with a proof produced by *that* cipher instance —
 * a bare prompt callback can no longer flip the lock by itself.
 *
 * The actual Vault snapshot is separately Keystore-sealed (offline-available);
 * this gate ensures unlock requires a genuine STRONG biometric success in
 * this process, not merely a UI callback. PIN unlock remains the fallback.
 */
object BiometricUnlockKey {

    private const val ALIAS = "checkfirst_biometric_unlock_v1"
    private val CANARY = "CHECKFIRST_UNLOCK_V1".toByteArray(Charsets.UTF_8)
    private const val PROOF_TTL_MS = 30_000L
    private val PROOF_LOCK = Any()

    // One-time proof: minted inside onAuthenticationSucceeded, consumed once
    // by CheckFirstViewModel.unlockWithBiometricProof. Cleared on any use.
    @Volatile
    private var pendingProof: ByteArray? = null

    @Volatile
    private var pendingProofIssuedAtMs: Long = 0L

    private fun getOrCreateKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val builder = KeyGenParameterSpec.Builder(
            ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // Enrolling/removing a biometric invalidates this proof key: an
            // invalidated key fails createCipher → caller falls back to PIN.
            builder.setInvalidatedByBiometricEnrollment(true)
            // STRONG biometrics only; no device-credential fallback on this key.
            builder.setUserAuthenticationParameters(
                0, // Authorization timeout handled by prompt flow; 0 = per-use auth
                KeyProperties.AUTH_BIOMETRIC_STRONG,
            )
        } else {
            @Suppress("DEPRECATION")
            builder.setUserAuthenticationValidityDurationSeconds(-1) // per-use auth (pre-R)
        }
        kg.init(builder.build())
        return kg.generateKey()
    }

    /**
     * Creates a fresh cipher for BiometricPrompt binding. Returns null when
     * the Keystore key is unavailable (callers fall back to PIN only).
     */
    fun createCipher(context: Context): Cipher? = runCatching {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        cipher
    }.getOrNull()

    /**
     * Mints the one-time proof from a cipher the prompt has authenticated.
     * Must be called with the `CryptoObject` cipher from
     * `onAuthenticationSucceeded`. Returns false on any failure.
     */
    fun issueProofFromAuthenticatedCipher(cipher: Cipher): Boolean {
        synchronized(PROOF_LOCK) {
            clearProofLocked()
            return runCatching {
                val sealed = cipher.doFinal(CANARY)
                // GCM(14-byte canary) = 14 bytes ciphertext + 16-byte tag; the
                // IV is held by the already-initialized cipher and is not in
                // doFinal's output. Reject truncated/empty proof material.
                if (sealed.size != CANARY.size + 16) {
                    sealed.fill(0)
                    return@runCatching false
                }
                pendingProof = sealed
                pendingProofIssuedAtMs = System.currentTimeMillis()
                true
            }.getOrDefault(false)
        }
    }

    /**
     * Consumes the pending proof. One-time: always cleared and wiped,
     * including expired/malformed proofs. The only path that can
     * create a proof is [issueProofFromAuthenticatedCipher] running `doFinal`
     * on the prompt-authenticated cipher; consumption additionally requires
     * the exact GCM output size and a 30-second freshness window. A fresh
     * decrypt-verify cipher cannot be used here because the authenticated
     * cipher's IV is not part of `doFinal` output and a per-use-auth key
     * would require a new prompt to initialize decrypt mode.
     */
    fun consumeProof(nowMs: Long = System.currentTimeMillis()): Boolean =
        synchronized(PROOF_LOCK) {
            val proof = pendingProof ?: return@synchronized false
            val issuedAtMs = pendingProofIssuedAtMs
            clearProofLocked()
            val fresh = issuedAtMs > 0L && nowMs - issuedAtMs in 0..PROOF_TTL_MS
            val valid = fresh && proof.size == CANARY.size + 16
            proof.fill(0)
            valid
        }

    /** Drops any minted proof (cancel/error/relock paths). */
    fun clearProof() {
        synchronized(PROOF_LOCK) { clearProofLocked() }
    }

    private fun clearProofLocked() {
        pendingProof?.fill(0)
        pendingProof = null
        pendingProofIssuedAtMs = 0L
    }
}
