package app.checkfirst.shield.native

import android.Manifest
import android.app.Activity
import android.app.role.RoleManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Color
import android.graphics.Rect
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.CalendarContract
import android.provider.OpenableColumns
import android.provider.Settings
import android.speech.tts.TextToSpeech
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.exifinterface.media.ExifInterface
import app.checkfirst.shield.core.domain.AnalysisReport
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.engines.ApkInspector
import app.checkfirst.shield.core.engines.OcrVariantChooser
import app.checkfirst.shield.core.utils.DiagnosticCategory
import app.checkfirst.shield.core.utils.DiagnosticLog
import app.checkfirst.shield.core.utils.Formatters
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.label.ImageLabeling
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.TimeUnit

data class NativeShieldSnapshot(
    val dnsActive: Boolean,
    val isDefaultBrowserRole: Boolean,
    val silentPassEnabled: Boolean,
    val notifScannerEnabled: Boolean,
    val notificationAccessGranted: Boolean,
    val screenshotWatcherEnabled: Boolean,
    val mediaPermissionGranted: Boolean,
    val feedSyncEnabled: Boolean,
    val flagSecureEnabled: Boolean,
    val feedUrl: String,
    val verifiedFeedCount: Int,
    val cameraPermissionGranted: Boolean = false,
    val micPermissionGranted: Boolean = false,
    val notificationsGranted: Boolean = true,
    /** True when the auto-capture queue payload failed to decode/decrypt and was preserved (residual F12). */
    val autoQueueCorrupt: Boolean = false,
)

enum class OcrConfidenceTier {
    HIGH,
    MEDIUM,
    LOW,
}

data class OcrExtractionResult(
    val fileName: String,
    val text: String,
    val confidenceScore: Int,
    val confidenceTier: OcrConfidenceTier,
    val guidanceHint: String? = null,
    val isOversize: Boolean = false,
)

private val OCR_AMOUNT_CUE_REGEX = Regex("(?i)(\\b(?:total|amount|due|paid|mrp|rs\\.?|inr|usd)\\b|[₹$€£]\\s*\\d|\\d+[.,]\\d{2})")
private val OCR_DATE_CUE_REGEX = Regex("(?i)(\\b\\d{1,2}[/-]\\d{1,2}(?:[/-]\\d{2,4})?\\b|\\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\\b)")

internal fun scoreOcrQuality(bestText: String, candidateLengths: List<Int>): Triple<Int, OcrConfidenceTier, String?> {
    val trimmed = bestText.trim()
    if (trimmed.isEmpty()) {
        return Triple(
            0,
            OcrConfidenceTier.LOW,
            "No readable text found. Hold steady in bright, even light and keep the whole document inside the frame.",
        )
    }

    val charCount = trimmed.length
    val lineCount = trimmed.lines().count { it.isNotBlank() }
    val hasPriceOrTotal = OCR_AMOUNT_CUE_REGEX.containsMatchIn(trimmed)
    val hasDate = OCR_DATE_CUE_REGEX.containsMatchIn(trimmed)

    val nonSpace = trimmed.count { !it.isWhitespace() }.coerceAtLeast(1)
    val noiseChars = trimmed.count { ch ->
        !ch.isLetterOrDigit() && !ch.isWhitespace() && ch !in ".,:/-₹$€£@#%&()+*"
    }
    val noiseRatio = noiseChars.toDouble() / nonSpace.toDouble()

    var score = when {
        charCount >= 180 -> 45
        charCount >= 80 -> 36
        charCount >= 40 -> 26
        charCount >= 15 -> 14
        else -> 6
    }
    score += when {
        lineCount >= 5 -> 18
        lineCount >= 2 -> 12
        else -> 4
    }
    if (hasPriceOrTotal) score += 15
    if (hasDate) score += 10

    val nonEmptyLens = candidateLengths.filter { it > 0 }
    val minLen = nonEmptyLens.minOrNull() ?: 0
    val maxLen = nonEmptyLens.maxOrNull() ?: 0
    if (nonEmptyLens.size >= 2 && maxLen > 0) {
        score += ((minLen.toDouble() / maxLen.toDouble()) * 12.0).toInt()
    } else if (charCount >= 40) {
        score += 6
    }

    if (noiseRatio > 0.25) {
        score -= 18
    } else if (noiseRatio > 0.12) {
        score -= 8
    }

    val clamped = score.coerceIn(0, 100)
    val tier = when {
        clamped >= 70 -> OcrConfidenceTier.HIGH
        clamped >= 42 -> OcrConfidenceTier.MEDIUM
        else -> OcrConfidenceTier.LOW
    }

    val hint = if (tier == OcrConfidenceTier.LOW) {
        when {
            noiseRatio > 0.20 -> "Text looks blurry or glary. Wipe the lens, avoid glare, and retake in flat light."
            charCount < 20 -> "Very little text detected. Move closer so the bill or notice fills the frame, then retake."
            nonEmptyLens.size >= 2 && minLen * 3 < maxLen -> "Uneven lighting or shadows detected. Flatten the page and retake in even light."
            else -> "Low text clarity ($charCount chars). Hold steady in brighter light and include the total/date section."
        }
    } else {
        null
    }

    return Triple(clamped, tier, hint)
}

internal fun formatStructuredBarcode(
    valueType: Int,
    rawValue: String?,
    wifiSsid: String? = null,
    wifiEncryption: Int? = null,
    url: String? = null,
    smsPhone: String? = null,
    smsMessage: String? = null,
    phone: String? = null,
): String {
    val raw = rawValue?.trim().orEmpty()
    return when (valueType) {
        Barcode.TYPE_WIFI -> {
            val ssid = wifiSsid?.trim().orEmpty().ifEmpty { "(hidden)" }
            val encLabel = when (wifiEncryption) {
                Barcode.WiFi.TYPE_OPEN -> "OPEN (unencrypted — risky on untrusted networks)"
                Barcode.WiFi.TYPE_WEP -> "WEP (weak/broken encryption)"
                Barcode.WiFi.TYPE_WPA -> "WPA/WPA2"
                else -> "Unknown encryption"
            }
            listOfNotNull(
                "Wi-Fi QR · Network: $ssid · Security: $encLabel",
                raw.takeIf { it.isNotEmpty() },
            ).joinToString("\n")
        }
        Barcode.TYPE_URL -> {
            val target = url?.trim().orEmpty().ifEmpty { raw }
            if (target.isEmpty()) "" else "QR Link: $target"
        }
        Barcode.TYPE_SMS -> {
            val to = smsPhone?.trim().orEmpty().ifEmpty { "unknown" }
            val body = smsMessage?.trim().orEmpty()
            if (body.isNotEmpty()) "SMS QR · To: $to · Message: $body" else if (raw.isNotEmpty()) "SMS QR · To: $to\n$raw" else "SMS QR · To: $to"
        }
        Barcode.TYPE_PHONE -> {
            val num = phone?.trim().orEmpty().ifEmpty { raw }
            if (num.isEmpty()) "" else "Phone QR · Number: $num"
        }
        else -> raw
    }
}

object MediaAndApkBridge {
    /**
     * Raster-OCR page cap. Kotlin/PdfRenderer (like web's scanned-PDF path,
     * `MAX_SCANNED_PDF_OCR_PAGES = 4` in localOcrAdapter.ts) renders pages to bitmaps because
     * there is no embedded text layer — but leases/invoices commonly run 6–12 pages, so 12 is
     * the balance point. Worst case is bounded by the per-page 14 s recognizer timeout
     * (~168 s for a pathological PDF); normal pages OCR in ~1 s each on Dispatchers.IO.
     * Web's 35-page allowance applies only to its text-layer (pdf.js) path, which Kotlin lacks.
     */
    private const val MAX_PDF_OCR_PAGES = 12

    // Input-size caps (audit P2-4): reject oversized picked/shared files BEFORE
    // decode/copy so a decompression bomb can't OOM the process. 20MB mirrors
    // web `MAX_FILE_BYTES` (localOcrAdapter.ts). Unknown size (-1) is allowed
    // through but bounded by the sampled decode below.
    private const val MAX_INPUT_BYTES = 20L * 1024L * 1024L
    const val TOO_LARGE_MARKER = "__CF_TOO_LARGE__"
    private const val MAX_APK_BYTES = 200L * 1024L * 1024L
    private const val MAX_PREVIEW_BYTES = 100L * 1024L * 1024L
    private const val MAX_BITMAP_DIMENSION = 4096
    private const val MAX_BITMAP_PIXELS = 12_000_000L

    /** Pure sample-size policy (unit-tested): smallest power of two keeping longest edge ≤ [maxDimension]. */
    internal fun sampleSizeFor(longestEdge: Int, maxDimension: Int = MAX_BITMAP_DIMENSION): Int {
        if (longestEdge <= 0) return 1
        var sample = 1
        while (longestEdge / sample > maxDimension) sample = sample shl 1
        return sample
    }

    /** Pure dimension+pixel sample policy: bounds BOTH longest edge AND total pixel count. */
    internal fun sampleSizeForDimensions(
        width: Int,
        height: Int,
        maxDimension: Int = MAX_BITMAP_DIMENSION,
        maxPixels: Long = MAX_BITMAP_PIXELS,
    ): Int {
        if (width <= 0 || height <= 0) return 1
        var sample = 1
        while (maxOf(width, height) / sample > maxDimension ||
            (width.toLong() / sample) * (height.toLong() / sample) > maxPixels
        ) {
            sample = sample shl 1
        }
        return sample
    }

    /** Pure share-filename sanitizer (unit-tested): basename only, safe charset, length-capped. */
    internal fun sanitizeShareFileName(fileName: String): String {
        val base = fileName.trim()
            .substringAfterLast(File.separatorChar)
            .substringAfterLast('/')
            .replace(Regex("[^A-Za-z0-9._-]"), "_")
            .take(120)
        return base.takeIf { it.isNotBlank() && it != "." && it != ".." && it.any { c -> c.isLetterOrDigit() } }
            ?: "checkfirst_export.txt"
    }

    /** Declared byte size via OpenableColumns, or -1 when the provider hides it. */
    private fun declaredSizeBytes(context: Context, uri: Uri): Long = runCatching {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else -1L
        } ?: -1L
    }.getOrDefault(-1L)

    /**
     * Bounded bitmap decode (audit P2-4): two-pass bounds read, then decode
     * with power-of-two sampling so the longest edge stays ≤4096px — a
     * 200MP "image" can no longer allocate gigabytes. Null on failure/oversize.
     */
    private fun decodeBitmapBounded(context: Context, uri: Uri, maxBytes: Long = MAX_INPUT_BYTES): Bitmap? {
        if (declaredSizeBytes(context, uri).let { it > maxBytes }) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        val opts = BitmapFactory.Options().apply {
            inSampleSize = sampleSizeForDimensions(bounds.outWidth, bounds.outHeight)
        }
        return context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) }
    }

    /** True when the declared provider size exceeds [maxBytes]; unknown size (-1) = false. */
    internal fun isDeclaredOversize(declaredBytes: Long, maxBytes: Long): Boolean =
        declaredBytes > maxBytes

    /** Bounded stream copy (audit P2-4): aborts past [maxBytes]; caller deletes partial output. */
    private fun copyBounded(input: java.io.InputStream, out: java.io.File, maxBytes: Long): Boolean {
        val buf = ByteArray(8192)
        var total = 0L
        out.outputStream().use { dst ->
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                total += n
                if (total > maxBytes) return false
                dst.write(buf, 0, n)
            }
        }
        return true
    }

    fun readShieldSnapshot(context: Context): NativeShieldSnapshot {
        val p = NativeUrlFastGuard.prefs(context)
        val isDefaultBrowser = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            runCatching {
                val rm = context.getSystemService(RoleManager::class.java)
                rm?.isRoleHeld(RoleManager.ROLE_BROWSER) == true
            }.getOrDefault(false)
        } else {
            false
        }
        val flatEnabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
        val cn = ComponentName(context, CheckFirstNotificationListenerService::class.java).flattenToString()
        val notifGranted = cn in flatEnabled || "${context.packageName}/" in flatEnabled

        return NativeShieldSnapshot(
            dnsActive = LocalDnsShieldVpnService.IS_RUNNING.get(),
            isDefaultBrowserRole = isDefaultBrowser,
            silentPassEnabled = p.getBoolean(NativeUrlFastGuard.KEY_SILENT_PASS, true),
            notifScannerEnabled = p.getBoolean(NativeUrlFastGuard.KEY_NOTIF_SCANNER, false),
            notificationAccessGranted = notifGranted,
            screenshotWatcherEnabled = p.getBoolean(NativeUrlFastGuard.KEY_SCREENSHOT_WATCHER, false),
            mediaPermissionGranted = ScreenshotWatcherWorker.hasMediaPermission(context),
            feedSyncEnabled = p.getBoolean(NativeUrlFastGuard.KEY_FEED_SYNC, true),
            flagSecureEnabled = p.getBoolean(NativeUrlFastGuard.KEY_FLAG_SECURE, true),
            feedUrl = p.getString(NativeUrlFastGuard.KEY_FEED_URL, "") ?: "",
            verifiedFeedCount = p.getInt(NativeUrlFastGuard.KEY_FEED_VERIFIED_COUNT, 297),
            cameraPermissionGranted = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED,
            micPermissionGranted = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED,
            notificationsGranted = NotificationManagerCompat.from(context).areNotificationsEnabled(),
            autoQueueCorrupt = p.getBoolean(NativeUrlFastGuard.KEY_AUTO_QUEUE_CORRUPT, false),
        )
    }

    fun resolveDisplayName(context: Context, uri: Uri, fallback: String = "document"): String {
        return runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0)?.takeIf { it.isNotBlank() } else null
            }
        }.getOrNull() ?: uri.lastPathSegment?.substringAfterLast('/') ?: fallback
    }

    fun isSafeExternalUri(context: Context, uri: Uri): Boolean {
        if (!uri.scheme.equals("file", ignoreCase = true)) return true
        val rawPath = uri.path ?: return false
        val canonical = runCatching { File(rawPath).canonicalPath }.getOrNull() ?: return false
        val privateRoots = listOfNotNull(
            runCatching { context.filesDir.canonicalPath }.getOrNull(),
            runCatching { context.cacheDir.canonicalPath }.getOrNull(),
            runCatching { context.dataDir.canonicalPath }.getOrNull(),
        )
        return privateRoots.none { root -> canonical == root || canonical.startsWith(root + File.separator) }
    }

    /**
     * OCR preprocessing (parity with web `imagePreprocessor.ts`): upscale small
     * images to at least 1600px on the long edge, grayscale + contrast stretch
     * around mid-gray, then a light 3x3 sharpen convolution. ML Kit's
     * recognizer works far better on high-contrast luminance with enough
     * pixels per glyph; receipts/posters photographed off-angle/low-light or
     * downscaled by chat apps gain noticeably. Returns a NEW bitmap — caller
     * recycles. Best-effort: on any failure returns the source bitmap
     * reference (call sites pass freshly-decoded/owned bitmaps).
     */
    private fun enhanceForOcr(src: Bitmap): Bitmap = runCatching {
        val base = upscaleForOcr(src)
        val contrasted = applyGrayscaleContrast(base)
        val sharpened = sharpenBitmap(contrasted)
        if (sharpened !== contrasted) contrasted.recycle()
        if (base !== src && base !== contrasted) base.recycle()
        sharpened
    }.getOrDefault(src)

    private fun upscaleForOcr(src: Bitmap, minLongEdge: Int = 1600, maxLongEdge: Int = 2600): Bitmap {
        val longest = maxOf(src.width, src.height)
        if (longest <= 0) return src
        val target = when {
            longest < minLongEdge -> minLongEdge
            longest <= maxLongEdge -> longest
            else -> maxLongEdge
        }
        if (target == longest) return src
        val scale = target.toFloat() / longest.toFloat()
        val w = (src.width * scale).toInt().coerceAtLeast(1)
        val h = (src.height * scale).toInt().coerceAtLeast(1)
        return Bitmap.createScaledBitmap(src, w, h, true)
    }

    private fun applyGrayscaleContrast(src: Bitmap): Bitmap {
        val out = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
        val c = 1.22f // contrast (slightly stronger than before for poster scans)
        val t = (1f - c) * 128f // brightness pivot at mid-gray
        val m = ColorMatrix(
            floatArrayOf(
                0.299f * c, 0.587f * c, 0.114f * c, 0f, t,
                0.299f * c, 0.587f * c, 0.114f * c, 0f, t,
                0.299f * c, 0.587f * c, 0.114f * c, 0f, t,
                0f, 0f, 0f, 1f, 0f,
            ),
        )
        val paint = Paint().apply { colorFilter = ColorMatrixColorFilter(m) }
        Canvas(out).drawBitmap(src, 0f, 0f, paint)
        return out
    }

    /** Light unsharp-style 3x3 convolution: [0,-1,0; -1,5,-1; 0,-1,0]. Skips tiny images. */
    private fun sharpenBitmap(src: Bitmap, amount: Float = 0.7f): Bitmap = runCatching {
        val w = src.width
        val h = src.height
        if (w < 8 || h < 8) return src
        val srcPx = IntArray(w * h)
        src.getPixels(srcPx, 0, w, 0, 0, w, h)
        val outPx = IntArray(w * h)
        fun px(x: Int, y: Int): Int {
            val cx = x.coerceIn(0, w - 1)
            val cy = y.coerceIn(0, h - 1)
            return srcPx[cy * w + cx]
        }
        fun channel(v: Int, shift: Int): Float = ((v ushr shift) and 0xFF).toFloat()
        for (y in 0 until h) {
            for (x in 0 until w) {
                val center = px(x, y)
                val up = px(x, y - 1)
                val down = px(x, y + 1)
                val left = px(x - 1, y)
                val right = px(x + 1, y)
                fun sharpened(shift: Int): Int {
                    val cVal = channel(center, shift)
                    val neigh = (channel(up, shift) + channel(down, shift) + channel(left, shift) + channel(right, shift)) * 0.25f
                    val v = cVal + (cVal - neigh) * amount
                    return v.toInt().coerceIn(0, 255)
                }
                val r = sharpened(16)
                val g = sharpened(8)
                val b = sharpened(0)
                val a = channel(center, 24).toInt().coerceIn(0, 255)
                outPx[y * w + x] = (a shl 24) or (r shl 16) or (g shl 8) or b
            }
        }
        val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        out.setPixels(outPx, 0, w, 0, 0, w, h)
        out
    }.getOrDefault(src)

    /**
     * Tier 1 helpers ----------------------------------------------------------------
     */

    /** Rotates a bitmap by [degrees] (0/90/180/270). Returns src when 0/no-op. */
    private fun rotateBitmap(src: Bitmap, degrees: Int): Bitmap {
        val normalized = ((degrees % 360) + 360) % 360
        if (normalized == 0 || src.width <= 0 || src.height <= 0) return src
        val matrix = Matrix().apply { postRotate(normalized.toFloat()) }
        return runCatching { Bitmap.createBitmap(src, 0, 0, src.width, src.height, matrix, true) }
            .getOrDefault(src)
    }

    /** EXIF orientation degrees for a gallery [uri] (0 when unreadable/flat). */
    private fun exifRotationDegrees(context: Context, uri: Uri): Int {
        val stream = runCatching { context.contentResolver.openInputStream(uri) }
            .onFailure { DiagnosticLog.record(DiagnosticCategory.OCR_DECODE_FAILED, "exif_stream_failed") }
            .getOrNull() ?: return 0
        return stream.use {
            val exif = runCatching { ExifInterface(it) }
                .onFailure { DiagnosticLog.record(DiagnosticCategory.OCR_DECODE_FAILED, "exif_read_failed") }
                .getOrNull() ?: return 0
            when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90
                ExifInterface.ORIENTATION_ROTATE_180 -> 180
                ExifInterface.ORIENTATION_ROTATE_270 -> 270
                else -> 0
            }
        }
    }

    /**
     * Tier 1 layout reconstruction: rebuilds reading order from ML Kit
     * blocks/lines/elements + bounding boxes instead of flattened `res.text`.
     * Lines sort top→bottom; same-row fragments (vertical overlap >50% of
     * the shorter) merge left→right so columnar "label ... price" pairs
     * arrive as one line for BillMath. Falls back to [Text.getText].
     */
    private fun reconstructLayoutText(result: Text): String {
        val lines = mutableListOf<Pair<Rect, String>>()
        for (block in result.textBlocks) {
            for (line in block.lines) {
                val rect = line.boundingBox ?: continue
                val text = line.elements.joinToString(" ") { it.text }.trim()
                    .ifBlank { line.text.trim() }
                if (text.isNotEmpty()) lines += rect to text
            }
        }
        if (lines.isEmpty()) return result.text.trim()

        val sorted = lines.sortedWith(compareBy<Pair<Rect, String>> { it.first.top }.thenBy { it.first.left })
        val merged = mutableListOf<Pair<Rect, StringBuilder>>()
        for ((rect, text) in sorted) {
            val row = merged.lastOrNull { (rowRect, _) ->
                val overlapTop = maxOf(rowRect.top, rect.top)
                val overlapBottom = minOf(rowRect.bottom, rect.bottom)
                val overlap = overlapBottom - overlapTop
                val shorter = minOf(rowRect.height(), rect.height()).coerceAtLeast(1)
                overlap.toFloat() / shorter.toFloat() > 0.5f
            }
            if (row != null) {
                val (rowRect, builder) = row
                rowRect.union(rect)
                builder.append(' ').append(text)
            } else {
                merged += Rect(rect) to StringBuilder(text)
            }
        }
        return merged
            .sortedWith(compareBy<Pair<Rect, StringBuilder>> { it.first.top }.thenBy { it.first.left })
            .joinToString("\n") { it.second.toString().trim() }
            .trim()
    }

    /**
     * Tier 1 binarization: Otsu-thresholded black-on-white copy of [src].
     * Helps glossy/low-light receipts where grayscale contrast alone fails.
     * Returns src itself for tiny/uniform images (check identity before recycle).
     */
    private fun binarizeBitmap(src: Bitmap): Bitmap = runCatching {
        val w = src.width; val h = src.height
        if (w < 8 || h < 8) return src
        val pixels = IntArray(w * h)
        src.getPixels(pixels, 0, w, 0, 0, w, h)
        val hist = IntArray(256)
        val gray = IntArray(w * h)
        for (i in pixels.indices) {
            val p = pixels[i]
            val g = (((p ushr 16) and 0xFF) * 299 + ((p ushr 8) and 0xFF) * 587 + (p and 0xFF) * 114) / 1000
            gray[i] = g
            hist[g]++
        }
        val total = w * h
        var sum = 0L
        for (i in 0..255) sum += i.toLong() * hist[i]
        var sumB = 0L; var wB = 0; var maxVar = -1.0; var threshold = 128
        for (i in 0..255) {
            wB += hist[i]
            if (wB == 0) continue
            val wF = total - wB
            if (wF == 0) break
            sumB += i.toLong() * hist[i]
            val mB = sumB.toDouble() / wB
            val mF = (sum - sumB).toDouble() / wF
            val between = wB.toDouble() * wF * (mB - mF) * (mB - mF)
            if (between > maxVar) { maxVar = between; threshold = i }
        }
        val out = IntArray(w * h)
        for (i in pixels.indices) {
            out[i] = if (gray[i] > threshold) Color.WHITE else Color.BLACK
        }
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        bmp.setPixels(out, 0, w, 0, 0, w, h)
        bmp
    }.onFailure {
        DiagnosticLog.record(DiagnosticCategory.OCR_DECODE_FAILED, "binarize_failed")
    }.getOrDefault(src)

    /** One OCR pass over [bitmap] → layout-reconstructed text ("" on failure). */
    private fun ocrBitmap(recognizer: TextRecognizer, bitmap: Bitmap, timeoutSeconds: Long = 15L): String =
        runCatching {
            val res = Tasks.await(recognizer.process(InputImage.fromBitmap(bitmap, 0)), timeoutSeconds, TimeUnit.SECONDS)
            reconstructLayoutText(res)
        }.onFailure {
            DiagnosticLog.record(DiagnosticCategory.OCR_DECODE_FAILED, "ocr_pass_failed")
        }.getOrDefault("")

    /**
     * Tier 1 multi-pass OCR: enhanced (primary) → raw → binarized → rotated.
     * When primary passes yield ≥40 chars, [OcrVariantChooser] referees by
     * bill arithmetic. Rotation trials (90/180/270) run only when every
     * upright pass is sparse (<40 chars): cheap OSD without a model.
     * [src] must be an owned bitmap; caller recycles it.
     */
    private fun ocrImageWithFallbacks(recognizer: TextRecognizer, src: Bitmap): Pair<String, List<Int>> {
        val candidates = mutableListOf<String>()

        val enhanced = enhanceForOcr(src)
        try {
            val enhancedText = ocrBitmap(recognizer, enhanced, 15L)
            if (enhancedText.isNotBlank()) candidates += enhancedText
        } finally {
            if (enhanced !== src) enhanced.recycle()
        }

        val rawText = ocrBitmap(recognizer, src, 15L)
        if (rawText.isNotBlank()) candidates += rawText

        // Fast path: enough text already — referee between the two passes.
        val bestUpright = candidates.maxOfOrNull { it.length } ?: 0
        if (bestUpright >= 40) {
            return OcrVariantChooser.chooseBest(candidates) to candidates.map { it.length }
        }

        val binarized = binarizeBitmap(src)
        try {
            val binText = ocrBitmap(recognizer, binarized, 15L)
            if (binText.isNotBlank()) candidates += binText
        } finally {
            if (binarized !== src) binarized.recycle()
        }

        var bestSoFar = candidates.maxOfOrNull { it.length } ?: 0
        if (bestSoFar < 40) {
            for (degrees in listOf(90, 180, 270)) {
                val rotated = rotateBitmap(src, degrees)
                try {
                    val rotatedText = ocrBitmap(recognizer, rotated, 15L)
                    if (rotatedText.isNotBlank()) candidates += rotatedText
                    if (rotatedText.length > bestSoFar) bestSoFar = rotatedText.length
                    if (bestSoFar >= 40) break
                } finally {
                    if (rotated !== src) rotated.recycle()
                }
            }
        }

        // Dual-script Devanagari fallback when Latin OCR is sparse (Indian bills/notices).
        if ((candidates.maxOfOrNull { it.length } ?: 0) < 40) {
            val devRecognizer = runCatching {
                TextRecognition.getClient(DevanagariTextRecognizerOptions.Builder().build())
            }.getOrNull()
            if (devRecognizer != null) {
                try {
                    val devText = ocrBitmap(devRecognizer, src, 12L)
                    if (devText.isNotBlank()) candidates += devText
                } finally {
                    runCatching { devRecognizer.close() }
                }
            } else {
                DiagnosticLog.record(DiagnosticCategory.OCR_LOW_CONFIDENCE, "devanagari_unavailable")
            }
        }

        val chosen = if (candidates.isEmpty()) "" else OcrVariantChooser.chooseBest(candidates)
        return chosen to candidates.map { it.length }
    }

    suspend fun extractTextFromFileUri(context: Context, uri: Uri): Pair<String, String> {
        val result = extractDocumentOcr(context, uri)
        return result.fileName to (if (result.isOversize) TOO_LARGE_MARKER else result.text)
    }

    suspend fun extractDocumentOcr(context: Context, uri: Uri): OcrExtractionResult = withContext(Dispatchers.IO) {
        if (!isSafeExternalUri(context, uri)) {
            return@withContext OcrExtractionResult(
                fileName = "blocked",
                text = "",
                confidenceScore = 0,
                confidenceTier = OcrConfidenceTier.LOW,
                guidanceHint = "Access to this file URI was blocked for safety.",
            )
        }
        // Pre-decode size gate (audit P2-4): oversized files never reach a decoder.
        if (declaredSizeBytes(context, uri).let { it > MAX_INPUT_BYTES }) {
            DiagnosticLog.record(DiagnosticCategory.OCR_DECODE_FAILED, "oversize_input")
            return@withContext OcrExtractionResult(
                fileName = resolveDisplayName(context, uri),
                text = "",
                confidenceScore = 0,
                confidenceTier = OcrConfidenceTier.LOW,
                guidanceHint = "File is over the 20 MB limit. Export a smaller copy or fewer pages.",
                isOversize = true,
            )
        }
        val name = resolveDisplayName(context, uri)
        val mime = context.contentResolver.getType(uri).orEmpty().lowercase(Locale.US)
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)

        try {
            if (mime.contains("pdf") || name.lowercase(Locale.US).endsWith(".pdf")) {
                val sb = StringBuilder()
                val pageLengths = mutableListOf<Int>()
                runCatching {
                    context.contentResolver.openFileDescriptor(uri, "r")?.use { pfd ->
                        PdfRenderer(pfd).use { renderer ->
                            val count = minOf(renderer.pageCount, MAX_PDF_OCR_PAGES)
                            for (i in 0 until count) {
                                renderer.openPage(i).use { page ->
                                    val w = (page.width * 2).coerceIn(600, 2200)
                                    val h = (page.height * 2).coerceIn(600, 3000)
                                    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                                    try {
                                        Canvas(bmp).drawColor(Color.WHITE)
                                        page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                                        val enhanced = enhanceForOcr(bmp)
                                        try {
                                            // Tier 1: layout-reconstructed text (was res.text).
                                            val res = Tasks.await(recognizer.process(InputImage.fromBitmap(enhanced, 0)), 14, TimeUnit.SECONDS)
                                            val pageText = reconstructLayoutText(res)
                                            if (pageText.isNotBlank()) {
                                                sb.appendLine(pageText)
                                                pageLengths += pageText.length
                                            }
                                        } finally {
                                            if (enhanced !== bmp) enhanced.recycle()
                                        }
                                    } finally {
                                        bmp.recycle()
                                    }
                                }
                            }
                        }
                    }
                }.onFailure {
                    DiagnosticLog.record(DiagnosticCategory.OCR_DECODE_FAILED, "pdf_render_failed")
                }
                val pdfText = sb.toString().trim()
                val (score, tier, hint) = scoreOcrQuality(pdfText, pageLengths)
                if (tier == OcrConfidenceTier.LOW) {
                    DiagnosticLog.record(
                        DiagnosticCategory.OCR_LOW_CONFIDENCE,
                        if (pdfText.isBlank()) "pdf_empty_ocr" else "pdf_low_$score",
                    )
                }
                return@withContext OcrExtractionResult(name, pdfText, score, tier, hint)
            }

            val (text, candidateLengths) = runCatching {
                // Tier 1: decode → EXIF auto-rotate → multi-pass OCR
                // (enhanced/raw/binarized/rotation) with layout reconstruction
                // and arithmetic refereeing between candidate readings.
                // Bounded decode (audit P2-4): samples gigapixel inputs down.
                val decoded = decodeBitmapBounded(context, uri)
                if (decoded != null) {
                    val rotation = exifRotationDegrees(context, uri)
                    val src = if (rotation != 0) {
                        val rotated = rotateBitmap(decoded, rotation)
                        if (rotated !== decoded) decoded.recycle()
                        rotated
                    } else decoded
                    try {
                        ocrImageWithFallbacks(recognizer, src)
                    } finally {
                        src.recycle()
                    }
                } else {
                    // Residual F9: bounded decode failed — do NOT fall back to
                    // fromFilePath (unbounded decode). No text is the safe answer.
                    DiagnosticLog.record(DiagnosticCategory.OCR_DECODE_FAILED, "bounded_decode_null")
                    "" to emptyList()
                }
            }.getOrDefault("" to emptyList())

            val (score, tier, hint) = scoreOcrQuality(text, candidateLengths)
            if (tier == OcrConfidenceTier.LOW) {
                DiagnosticLog.record(
                    DiagnosticCategory.OCR_LOW_CONFIDENCE,
                    if (text.isBlank()) "img_empty_ocr" else "img_low_$score",
                )
            }
            OcrExtractionResult(name, text, score, tier, hint)
        } finally {
            runCatching { recognizer.close() }
        }
    }

    /**
     * ML Kit Image Labeling: classifies photo scenes (e.g. Receipt, Document,
     * Poster, Screenshot, Food) so downstream callers can flag non-document images.
     */
    suspend fun classifyImageScene(context: Context, uri: Uri): List<String> = withContext(Dispatchers.IO) {
        if (!isSafeExternalUri(context, uri)) return@withContext emptyList()
        val labeler = runCatching { ImageLabeling.getClient(ImageLabelerOptions.DEFAULT_OPTIONS) }.getOrNull()
            ?: return@withContext emptyList()
        try {
            // Residual F9: bounded bitmap instead of unbounded fromFilePath.
            val bmp = decodeBitmapBounded(context, uri) ?: return@withContext emptyList()
            val input = InputImage.fromBitmap(bmp, 0)
            val labels = try {
                Tasks.await(labeler.process(input), 8, TimeUnit.SECONDS)
            } finally {
                bmp.recycle()
            }
            labels.filter { it.confidence >= 0.60f }
                .sortedByDescending { it.confidence }
                .take(4)
                .map { it.text }
        } catch (_: Exception) {
            emptyList()
        } finally {
            runCatching { labeler.close() }
        }
    }

    /**
     * Downscaled JPEG thumbnail for Vault previews (web-parity `imagePreviewDataUrl`).
     * Images: decode + scale to ≤480px. PDFs: first page via PdfRenderer. Stored in
     * cacheDir/previews; returns absolute path or null. Best-effort — never throws.
     */
    suspend fun savePreviewThumbnail(context: Context, uri: Uri): String? = withContext(Dispatchers.IO) {
        runCatching {
            if (!isSafeExternalUri(context, uri)) return@withContext null
            val name = resolveDisplayName(context, uri)
            val mime = context.contentResolver.getType(uri).orEmpty().lowercase(Locale.US)
            val dir = File(context.cacheDir, "previews").apply { mkdirs() }
            val out = File(dir, "prev_${System.currentTimeMillis()}.jpg")

            val bmp: Bitmap? = if (mime.contains("pdf") || name.lowercase(Locale.US).endsWith(".pdf")) {
                var rendered: Bitmap? = null
                context.contentResolver.openFileDescriptor(uri, "r")?.use { pfd ->
                    PdfRenderer(pfd).use { renderer ->
                        if (renderer.pageCount > 0) {
                            renderer.openPage(0).use { page ->
                                val w = (page.width * 2).coerceIn(400, 1200)
                                val h = (page.height * 2).coerceIn(400, 1600)
                                val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                                Canvas(b).drawColor(Color.WHITE)
                                page.render(b, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                                rendered = b
                            }
                        }
                    }
                }
                rendered
            } else {
                // Bounded decode (audit P2-4) with a preview-specific cap
                // (residual F10): previews may accept 20–100MB originals that
                // OCR rejects, since decode is sampled to ≤480px anyway.
                run {
                    val src = decodeBitmapBounded(context, uri, maxBytes = MAX_PREVIEW_BYTES)
                    if (src == null) null else {
                        val longest = maxOf(src.width, src.height)
                        if (longest <= 480) src else {
                            val scale = 480f / longest.toFloat()
                            Bitmap.createScaledBitmap(
                                src,
                                (src.width * scale).toInt().coerceAtLeast(1),
                                (src.height * scale).toInt().coerceAtLeast(1),
                                true,
                            ).also { if (it !== src) src.recycle() }
                        }
                    }
                }
            }

            if (bmp == null) return@withContext null
            out.outputStream().use { stream -> bmp.compress(Bitmap.CompressFormat.JPEG, 72, stream) }
            bmp.recycle()
            out.absolutePath
        }.getOrNull()
    }

    fun formatBarcode(barcode: Barcode): String = formatStructuredBarcode(
        valueType = barcode.valueType,
        rawValue = barcode.rawValue,
        wifiSsid = barcode.wifi?.ssid,
        wifiEncryption = barcode.wifi?.encryptionType,
        url = barcode.url?.url,
        smsPhone = barcode.sms?.phoneNumber,
        smsMessage = barcode.sms?.message,
        phone = barcode.phone?.number,
    )

    suspend fun decodeQrFromImageUri(context: Context, uri: Uri): String? = withContext(Dispatchers.IO) {
        if (!isSafeExternalUri(context, uri)) return@withContext null
        val scanner = BarcodeScanning.getClient()
        try {
            runCatching {
                // Residual F9: bounded bitmap instead of unbounded fromFilePath.
                val bmp = decodeBitmapBounded(context, uri) ?: return@runCatching null
                try {
                    val input = InputImage.fromBitmap(bmp, 0)
                    val codes = Tasks.await(scanner.process(input), 10, TimeUnit.SECONDS)
                    codes.firstOrNull()?.let { formatBarcode(it) }?.takeIf { it.isNotEmpty() }
                } finally {
                    bmp.recycle()
                }
            }.getOrNull()
        } finally {
            runCatching { scanner.close() }
        }
    }

    suspend fun inspectApkUri(context: Context, uri: Uri): AnalysisReport = withContext(Dispatchers.IO) {
        if (!isSafeExternalUri(context, uri)) {
            return@withContext ApkInspector.buildApkRiskReport("blocked.apk", emptyList())
        }
        val name = resolveDisplayName(context, uri, "app.apk")
        val perms = linkedSetOf<String>()
        var pkgName: String? = null
        var certHex: String? = null
        var hasEmbeddedApk = false
        var zipBomb = false

        runCatching {
            context.contentResolver.openInputStream(uri)?.use { stream ->
                val ext = ApkInspector.extractFromApkStream(stream)
                perms.addAll(ext.permissionsFound)
                hasEmbeddedApk = ext.hasEmbeddedApk
                zipBomb = ext.zipBombFlag
            }
        }

        // Also resolve PackageArchiveInfo via temp cache copy for exact package name & signing cert SHA-256.
        // Bounded copy (audit P2-4): oversized APKs abort instead of filling
        // cache. Residual F10: an honestly-oversized APK is NOT mislabeled a
        // zip bomb — stream extraction above already ran, so perms/embedded
        // flags are preserved and the report just lacks cert/package detail.
        if (declaredSizeBytes(context, uri).let { it > MAX_APK_BYTES }) {
            return@withContext ApkInspector.buildApkRiskReport(
                fileName = name,
                permissions = perms.toList(),
                packageName = pkgName,
                certSha256Hex = certHex,
                hasEmbeddedApk = hasEmbeddedApk,
                zipBombFlag = zipBomb,
            )
        }
        val tempFile = File(context.cacheDir, "inspect_${System.currentTimeMillis()}.apk")
        try {
            val copiedOk = runCatching {
                context.contentResolver.openInputStream(uri)?.use { src ->
                    copyBounded(src, tempFile, MAX_APK_BYTES)
                } ?: false
            }.onFailure {
                DiagnosticLog.record(DiagnosticCategory.OCR_DECODE_FAILED, "apk_copy_failed")
            }.getOrDefault(false)
            if (!copiedOk) DiagnosticLog.record(DiagnosticCategory.OCR_DECODE_FAILED, "apk_inspect_failed")
            check(copiedOk) { "APK inspection copy aborted (oversized/unreadable)." }
            val flags = PackageManager.GET_PERMISSIONS or
                @Suppress("DEPRECATION")
                if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
            @Suppress("DEPRECATION")
            val info = context.packageManager.getPackageArchiveInfo(tempFile.absolutePath, flags)
            if (info != null) {
                pkgName = info.packageName
                info.requestedPermissions?.forEach { perms.add(it) }
                @Suppress("DEPRECATION")
                val sigBytes = if (Build.VERSION.SDK_INT >= 28) {
                    info.signingInfo?.apkContentsSigners?.firstOrNull()?.toByteArray()
                } else {
                    info.signatures?.firstOrNull()?.toByteArray()
                }
                if (sigBytes != null) {
                    certHex = MessageDigest.getInstance("SHA-256").digest(sigBytes)
                        .joinToString("") { "%02x".format(it) }
                }
            }
        } finally {
            tempFile.delete()
        }

        ApkInspector.buildApkRiskReport(
            fileName = name,
            permissions = perms.toList(),
            packageName = pkgName,
            certSha256Hex = certHex,
            hasEmbeddedApk = hasEmbeddedApk,
            zipBombFlag = zipBomb,
        )
    }

    fun readClipboardText(context: Context): String? {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return null
        if (!cm.hasPrimaryClip()) return null
        val item = cm.primaryClip?.getItemAt(0) ?: return null
        return item.coerceToText(context)?.toString()?.trim()?.takeIf { it.isNotEmpty() }
    }

    fun copyToClipboard(context: Context, label: String, text: String) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
        cm.setPrimaryClip(ClipData.newPlainText(label, text))
    }

    fun sharePlainText(context: Context, subject: String, text: String) {
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, subject)
            putExtra(Intent.EXTRA_TEXT, text)
        }
        context.startActivity(Intent.createChooser(intent, subject).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    suspend fun shareCacheFile(context: Context, fileName: String, mimeType: String, content: String) {
        shareCacheFileWithWriter(context, fileName, mimeType) { file ->
            file.writeText(content, Charsets.UTF_8)
        }
    }

    suspend fun shareCacheFileWithWriter(
        context: Context,
        fileName: String,
        mimeType: String,
        writeFile: suspend (File) -> Unit,
    ) {
        // Filename hygiene (audit P3-10): basename-only, no traversal/separators,
        // plus a stale-share sweep so exports don't linger in cache forever.
        val safeName = sanitizeShareFileName(fileName)
        val uri = withContext(Dispatchers.IO) {
            val cacheRoot = context.cacheDir.canonicalFile
            val cutoff = System.currentTimeMillis() - 24L * 60L * 60L * 1000L
            cacheRoot.listFiles()?.forEach { stale ->
                if (stale.isFile && stale.name != safeName && stale.lastModified() < cutoff) {
                    runCatching { stale.delete() }
                }
            }
            val file = File(cacheRoot, safeName)
            check(file.canonicalFile.parentFile == cacheRoot) { "Refusing unsafe share path." }
            writeFile(file)
            FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        }
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = mimeType
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(intent, safeName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    fun insertCalendarEvent(context: Context, deadline: DeadlineRecord): Boolean {
        val ms = Formatters.parseUtcMillis(deadline.dueAtUtc) ?: return false
        val intent = Intent(Intent.ACTION_INSERT).apply {
            data = CalendarContract.Events.CONTENT_URI
            putExtra(CalendarContract.Events.TITLE, deadline.title)
            putExtra(CalendarContract.Events.DESCRIPTION, "CheckFirst Radar reminder (${deadline.deadlineType.label})")
            putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, ms)
            putExtra(CalendarContract.EXTRA_EVENT_END_TIME, ms + 30L * 60_000L)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching { context.startActivity(intent); true }.getOrDefault(false)
    }

    fun openNotificationListenerSettings(context: Context) {
        val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(intent) }
    }

    fun openDefaultLinkHandlerSettings(activity: Activity) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val rm = activity.getSystemService(RoleManager::class.java)
            if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_BROWSER)) {
                runCatching {
                    activity.startActivityForResult(rm.createRequestRoleIntent(RoleManager.ROLE_BROWSER), 7011)
                    return
                }
            }
        }
        runCatching { activity.startActivity(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)) }
    }

    fun openNotificationSettings(context: Context) {
        val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
            putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { context.startActivity(intent) }.onFailure {
            openAppDetailsSettings(context)
        }
    }

    fun openAppDetailsSettings(context: Context) {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.fromParts("package", context.packageName, null)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { context.startActivity(intent) }
    }

    fun startOrStopDnsVpn(activity: Activity, enable: Boolean, onNeedConsent: (Intent) -> Unit): Boolean {
        if (!enable) {
            activity.startService(Intent(activity, LocalDnsShieldVpnService::class.java).apply {
                action = LocalDnsShieldVpnService.ACTION_STOP
            })
            return true
        }
        val prep = runCatching { VpnService.prepare(activity) }.getOrNull()
        if (prep != null) {
            onNeedConsent(prep)
            return false
        }
        val domains = ArrayList(NativeUrlFastGuard.getBlockedDomains(activity))
        ContextCompat.startForegroundService(
            activity,
            Intent(activity, LocalDnsShieldVpnService::class.java).apply {
                action = LocalDnsShieldVpnService.ACTION_START
                putStringArrayListExtra(LocalDnsShieldVpnService.EXTRA_DOMAINS, domains)
            },
        )
        return true
    }

    fun createTts(
        context: Context,
        onDoneOrError: () -> Unit,
        onReady: (TextToSpeech) -> Unit,
    ): TextToSpeech {
        val holder = arrayOfNulls<TextToSpeech>(1)
        val instance = TextToSpeech(context.applicationContext) { status ->
            val current = holder[0] ?: return@TextToSpeech
            if (status == TextToSpeech.SUCCESS) {
                current.language = Locale.US
                current.setOnUtteranceProgressListener(object : android.speech.tts.UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) = Unit
                    override fun onDone(utteranceId: String?) = onDoneOrError()
                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) = onDoneOrError()
                    override fun onError(utteranceId: String?, errorCode: Int) = onDoneOrError()
                })
                onReady(current)
            } else {
                onDoneOrError()
            }
        }
        holder[0] = instance
        return instance
    }
}
