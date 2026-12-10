package app.checkfirst.shield.core.crypto

import app.checkfirst.shield.core.utils.Formatters
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

object VaultBackupCrypto {
    private const val MAGIC = "CHECKFIRST_VAULTBAK"
    private const val PBKDF2_ITERATIONS = 210_000
    private val rng = SecureRandom()

    fun hashPin(pin: String): String {
        val salt = ByteArray(16).also { rng.nextBytes(it) }
        val keyBytes = derivePbkdf2(pin, salt, PBKDF2_ITERATIONS)
        val saltB64 = Base64.getEncoder().encodeToString(salt)
        val hashB64 = Base64.getEncoder().encodeToString(keyBytes)
        return "pbkdf2_v2:$PBKDF2_ITERATIONS:$saltB64:$hashB64"
    }

    fun verifyPin(pin: String, storedHash: String?): Boolean {
        if (storedHash.isNullOrBlank()) return false
        val parts = storedHash.split(":")
        if (parts.size != 4 || parts[0] != "pbkdf2_v2") return false
        val iters = parts[1].toIntOrNull()?.takeIf { it in 10_000..1_000_000 } ?: return false
        val salt = runCatching { Base64.getDecoder().decode(parts[2]) }.getOrNull()?.takeIf { it.isNotEmpty() } ?: return false
        val expected = runCatching { Base64.getDecoder().decode(parts[3]) }.getOrNull()?.takeIf { it.isNotEmpty() } ?: return false
        val actual = derivePbkdf2(pin, salt, iters)
        return MessageDigest.isEqual(expected, actual)
    }

    fun encryptBackupJson(plaintextJson: String, passphrase: String): String {
        require(passphrase.length >= 4) { "Passphrase must be at least 4 characters." }
        val salt = ByteArray(16).also { rng.nextBytes(it) }
        val iv = ByteArray(12).also { rng.nextBytes(it) }
        val keyBytes = derivePbkdf2(passphrase, salt, PBKDF2_ITERATIONS)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(128, iv))
        val sealed = cipher.doFinal(plaintextJson.toByteArray(StandardCharsets.UTF_8))

        val exportedAt = jsonEscape(Formatters.nowUtcIso())
        val saltB64 = jsonEscape(Base64.getEncoder().encodeToString(salt))
        val ivB64 = jsonEscape(Base64.getEncoder().encodeToString(iv))
        val cipherB64 = jsonEscape(Base64.getEncoder().encodeToString(sealed))
        return """
            {
              "magic": "$MAGIC",
              "schemaVersion": 2,
              "exportedAtUtc": "$exportedAt",
              "encrypted": true,
              "kdf": "PBKDF2-SHA256",
              "iterations": $PBKDF2_ITERATIONS,
              "saltB64": "$saltB64",
              "ivB64": "$ivB64",
              "ciphertextB64": "$cipherB64"
            }
        """.trimIndent()
    }

    fun decryptBackupJson(packageJson: String, passphrase: String): String {
        val magic = extractJsonString(packageJson, "magic")
        require(magic == MAGIC) { "Invalid CheckFirst backup file." }
        val schemaVersion = extractJsonInt(packageJson, "schemaVersion")
        require(schemaVersion == null || schemaVersion in 1..2) { "Unsupported backup version ($schemaVersion)." }
        val kdf = extractJsonString(packageJson, "kdf")
        require(kdf == null || kdf == "PBKDF2-SHA256") { "Unsupported backup KDF." }
        val iters = extractJsonInt(packageJson, "iterations")?.coerceIn(10_000, 1_000_000) ?: PBKDF2_ITERATIONS
        val saltB64 = extractJsonString(packageJson, "saltB64") ?: error("Missing saltB64")
        val ivB64 = extractJsonString(packageJson, "ivB64") ?: error("Missing ivB64")
        val cipherB64 = extractJsonString(packageJson, "ciphertextB64") ?: error("Missing ciphertextB64")

        val salt = Base64.getDecoder().decode(saltB64)
        val iv = Base64.getDecoder().decode(ivB64)
        val ciphertext = Base64.getDecoder().decode(cipherB64)
        val keyBytes = derivePbkdf2(passphrase, salt, iters)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(128, iv))
        val plain = cipher.doFinal(ciphertext)
        return String(plain, StandardCharsets.UTF_8)
    }

    private fun jsonEscape(value: String): String =
        value.replace("\\", "\\\\").replace("\"", "\\\"")

    private fun extractJsonString(json: String, key: String): String? {
        val m = Regex(""""${Regex.escape(key)}"\s*:\s*"((?:[^"\\]|\\.)*)"""").find(json) ?: return null
        return m.groupValues[1]
            .replace("\\/", "/")
            .replace("\\\"", "\"")
            .replace("\\\\", "\\")
    }

    private fun extractJsonInt(json: String, key: String): Int? =
        Regex(""""${Regex.escape(key)}"\s*:\s*(\d+)""").find(json)?.groupValues?.getOrNull(1)?.toIntOrNull()

    private fun derivePbkdf2(secret: String, salt: ByteArray, iterations: Int): ByteArray {
        val chars = secret.toCharArray()
        val spec = PBEKeySpec(chars, salt, iterations, 256)
        return try {
            SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
            chars.fill('\u0000')
        }
    }
}
