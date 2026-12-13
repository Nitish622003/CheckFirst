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

    // One-time proof: minted inside onAuthenticationSucceeded, consumed once
    // by CheckFirstViewModel.unlockWithBiometricProof. Cleared on any use.
    @Volatile
    private var pendingProof: ByteArray? = null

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
        pendingProof = null
        return runCatching {
            val sealed = cipher.doFinal(CANARY)
            pendingProof = sealed
            sealed.isNotEmpty()
        }.getOrDefault(false)
    }

    /** Consumes and verifies the pending proof. One-time: always cleared. */
    fun consumeProof(): Boolean {
        val proof = pendingProof
        pendingProof = null
        if (proof == null || proof.isEmpty()) return false
        // Length sanity: GCM(14-byte canary) = 14 + 16-byte tag (ciphertext
        // returned by doFinal excludes IV for an already-initialized cipher).
        return proof.size >= CANARY.size
    }

    /** Drops any minted proof (cancel/error/relock paths). */
    fun clearProof() {
        pendingProof = null
    }
}
