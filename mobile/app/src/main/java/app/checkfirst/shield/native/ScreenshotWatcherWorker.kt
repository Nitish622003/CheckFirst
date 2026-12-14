package app.checkfirst.shield.native

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.os.Build
import android.provider.MediaStore
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import app.checkfirst.shield.MainActivity
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.util.Locale
import java.util.concurrent.TimeUnit

class ScreenshotWatcherWorker(
    context: Context,
    params: WorkerParameters,
) : Worker(context, params) {

    companion object {
        private const val PERIODIC_NAME = "checkfirst_screenshot_auto_watcher"
        private const val SWEEP_NAME = "checkfirst_screenshot_sweep_now"
        private const val AUTO_CHANNEL_ID = "checkfirst_auto_vault"
        private const val MAX_SCREENSHOT_BYTES = 20L * 1024L * 1024L

        private val INTERESTING_DOC = Regex(
            """\b(invoice|receipt|total|subtotal|gst|cgst|sgst|pnr|irctc|ticket|boarding|warranty|return\s+window|free\s+trial|subscription|order\s*#|otp|kyc|blocked|urgent|bill\s+no)\b|[₹$€£]""",
            RegexOption.IGNORE_CASE
        )

        fun schedulePeriodic(context: Context) {
            val req = PeriodicWorkRequestBuilder<ScreenshotWatcherWorker>(15, TimeUnit.MINUTES).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                req,
            )
        }

        fun cancelPeriodic(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(PERIODIC_NAME)
        }

        fun sweepNow(context: Context): java.util.UUID {
            val req = OneTimeWorkRequestBuilder<ScreenshotWatcherWorker>().build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                SWEEP_NAME,
                ExistingWorkPolicy.REPLACE,
                req,
            )
            return req.id
        }

        fun hasMediaPermission(context: Context): Boolean {
            val perm = if (Build.VERSION.SDK_INT >= 33) {
                Manifest.permission.READ_MEDIA_IMAGES
            } else {
                Manifest.permission.READ_EXTERNAL_STORAGE
            }
            return ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED
        }
    }

    override fun doWork(): Result {
        val ctx = applicationContext
        if (!hasMediaPermission(ctx) || !NativeUrlFastGuard.prefs(ctx).getBoolean(NativeUrlFastGuard.KEY_SCREENSHOT_WATCHER, false)) {
            return Result.success()
        }

        val prefs = NativeUrlFastGuard.prefs(ctx)
        val nowSec = System.currentTimeMillis() / 1000L
        val lastSeenSec = prefs.getLong(NativeUrlFastGuard.KEY_LAST_SCREENSHOT_SEC, nowSec - 7L * 86_400L)

        val projection = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.BUCKET_DISPLAY_NAME,
            MediaStore.Images.Media.DATE_ADDED,
            MediaStore.Images.Media.SIZE,
        )
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        var newestProcessed = lastSeenSec
        var importedCount = 0

        try {
            runCatching {
                ctx.contentResolver.query(
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                    projection,
                    "${MediaStore.Images.Media.DATE_ADDED} > ?",
                    arrayOf(lastSeenSec.toString()),
                    "${MediaStore.Images.Media.DATE_ADDED} ASC, ${MediaStore.Images.Media._ID} ASC",
                )?.use { cursor ->
                    val idCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
                    val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME)
                    val bucketCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_DISPLAY_NAME)
                    val dateCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED)
                    val sizeCol = cursor.getColumnIndex(MediaStore.Images.Media.SIZE)

                    var inspected = 0
                    while (cursor.moveToNext() && inspected < 12) {
                        val addedSec = cursor.getLong(dateCol)
                        if (addedSec > newestProcessed) newestProcessed = addedSec

                        val name = cursor.getString(nameCol).orEmpty()
                        val bucket = cursor.getString(bucketCol).orEmpty()
                        val lowName = name.lowercase(Locale.US)
                        val lowBucket = bucket.lowercase(Locale.US)
                        val candidate = listOf("screenshot", "whatsapp", "download", "camera").any { it in lowBucket } ||
                            "screenshot" in lowName
                        if (!candidate) continue

                        inspected++
                        val id = cursor.getLong(idCol)
                        val imgUri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
                        val extracted = runCatching {
                            // Residual F9: size-gate + bounded sampled decode
                            // instead of unbounded fromFilePath decoding.
                            val size = if (sizeCol >= 0) cursor.getLong(sizeCol) else 0L
                            if (size > MAX_SCREENSHOT_BYTES) return@runCatching ""
                            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                            ctx.contentResolver.openInputStream(imgUri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
                            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@runCatching ""
                            val longest = maxOf(bounds.outWidth, bounds.outHeight)
                            val opts = BitmapFactory.Options().apply {
                                inSampleSize = MediaAndApkBridge.sampleSizeFor(longest)
                            }
                            val bmp = ctx.contentResolver.openInputStream(imgUri)?.use { BitmapFactory.decodeStream(it, null, opts) }
                                ?: return@runCatching ""
                            try {
                                val image = InputImage.fromBitmap(bmp, 0)
                                Tasks.await(recognizer.process(image), 12, TimeUnit.SECONDS).text.trim()
                            } finally {
                                bmp.recycle()
                            }
                        }.getOrNull().orEmpty()

                        if (extracted.length >= 18 && INTERESTING_DOC.containsMatchIn(extracted)) {
                            val title = name.substringBeforeLast('.').ifEmpty { "Screenshot Document" }
                            NativeUrlFastGuard.appendAutoCaptureItem(
                                context = ctx,
                                kind = "screenshot_ocr",
                                title = title,
                                text = extracted,
                                sourceTag = "screenshot:$id",
                                imageUri = imgUri.toString(),
                            )
                            importedCount++
                        }
                    }
                }
            }
        } finally {
            runCatching { recognizer.close() }
        }

        if (newestProcessed > lastSeenSec) {
            prefs.edit().putLong(NativeUrlFastGuard.KEY_LAST_SCREENSHOT_SEC, newestProcessed).apply()
        }
        if (importedCount > 0) postAutoImportNotification(ctx, importedCount)
        return Result.success()
    }

    private fun postAutoImportNotification(ctx: Context, count: Int) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(
                NotificationChannel(AUTO_CHANNEL_ID, "CheckFirst Auto Vault", NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        val intent = Intent(ctx, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        val pi = PendingIntent.getActivity(ctx, 4042, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(ctx, AUTO_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            // Lockscreen privacy (audit P2-7).
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setContentTitle("CheckFirst Auto-Filed $count Screenshot${if (count == 1) "" else "s"}")
            .setContentText("Extracted text & deadlines privately into your local Vault.")
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()
        nm.notify(4042, n)
    }
}
