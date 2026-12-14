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
    const val MIN_EXPORT_PASSPHRASE_LEN = 8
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
        val chars = passphrase.toCharArray()
        return encryptBackupJson(plaintextJson, chars)
    }

    fun encryptBackupJson(plaintextJson: String, passphrase: CharArray): String {
        val salt = ByteArray(16).also { rng.nextBytes(it) }
        val iv = ByteArray(12).also { rng.nextBytes(it) }
        val keyBytes = try {
            require(passphrase.size >= MIN_EXPORT_PASSPHRASE_LEN) {
                "Passphrase must be at least $MIN_EXPORT_PASSPHRASE_LEN characters."
            }
            derivePbkdf2(passphrase, salt, PBKDF2_ITERATIONS)
        } finally {
            passphrase.fill('\u0000')
        }
        val sealed = try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(128, iv))
            cipher.doFinal(plaintextJson.toByteArray(StandardCharsets.UTF_8))
        } finally {
            keyBytes.fill(0)
        }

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

    fun decryptBackupJson(packageJson: String, passphrase: String): String =
        decryptBackupJson(packageJson, passphrase.toCharArray())

    fun decryptBackupJson(packageJson: String, passphrase: CharArray): String {
        return try {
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
            require(salt.size in 8..64 && iv.size in 12..16 && ciphertext.size >= 16) {
                "Malformed backup cryptographic envelope."
            }
            val keyBytes = derivePbkdf2(passphrase, salt, iters)
            val plain = try {
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(128, iv))
                cipher.doFinal(ciphertext)
            } finally {
                keyBytes.fill(0)
            }
            String(plain, StandardCharsets.UTF_8)
        } finally {
            passphrase.fill('\u0000')
        }
    }

    private fun jsonEscape(value: String): String =
        value.replace("\\", "\\\\").replace("\"", "\\\"")

    private val STRING_KEY_PREFIXES: Map<String, Regex> = listOf(
        "magic", "kdf", "saltB64", "ivB64", "ciphertextB64",
    ).associateWith { key -> Regex(""""${Regex.escape(key)}"\s*:\s*""") }

    private val INT_KEY_REGEXES: Map<String, Regex> = listOf(
        "schemaVersion", "iterations",
    ).associateWith { key -> Regex(""""${Regex.escape(key)}"\s*:\s*(\d+)""") }

    private fun extractJsonString(json: String, key: String): String? {
        // Linear scan instead of `(?:[^"\\]|\\.)*` regex: Java's Pattern recurses per
        // character in alternation groups and StackOverflows on >1.5 KB ciphertextB64.
        val prefixRegex = STRING_KEY_PREFIXES[key] ?: return null
        val m = prefixRegex.find(json) ?: return null
        val startQuote = json.indexOf('"', startIndex = m.range.last + 1)
        if (startQuote < 0) return null
        // Verify only whitespace between ':' and opening '"'.
        for (i in (m.range.last + 1) until startQuote) {
            if (!json[i].isWhitespace()) return null
        }
        val sb = StringBuilder()
        var i = startQuote + 1
        while (i < json.length) {
            val ch = json[i]
            if (ch == '\\' && i + 1 < json.length) {
                when (val next = json[i + 1]) {
                    '"', '\\', '/' -> sb.append(next)
                    else -> {
                        sb.append('\\').append(next)
                    }
                }
                i += 2
            } else if (ch == '"') {
                return sb.toString()
            } else {
                sb.append(ch)
                i++
            }
        }
        return null
    }

    private fun extractJsonInt(json: String, key: String): Int? {
        val regex = INT_KEY_REGEXES[key] ?: return null
        return regex.find(json)?.groupValues?.getOrNull(1)?.toIntOrNull()
    }

    private fun derivePbkdf2(secret: String, salt: ByteArray, iterations: Int): ByteArray {
        val chars = secret.toCharArray()
        return try {
            derivePbkdf2(chars, salt, iterations)
        } finally {
            chars.fill('\u0000')
        }
    }

    private fun derivePbkdf2(chars: CharArray, salt: ByteArray, iterations: Int): ByteArray {
        val spec = PBEKeySpec(chars, salt, iterations, 256)
        return try {
            SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
        }
    }
}
