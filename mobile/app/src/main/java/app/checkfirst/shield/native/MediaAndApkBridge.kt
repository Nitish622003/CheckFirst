package app.checkfirst.shield.native

import android.app.Activity
import android.app.role.RoleManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.CalendarContract
import android.provider.OpenableColumns
import android.provider.Settings
import android.speech.tts.TextToSpeech
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import app.checkfirst.shield.core.domain.AnalysisReport
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.engines.ApkInspector
import app.checkfirst.shield.core.utils.Formatters
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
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
)

object MediaAndApkBridge {
    private const val MAX_PDF_OCR_PAGES = 4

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

    suspend fun extractTextFromFileUri(context: Context, uri: Uri): Pair<String, String> = withContext(Dispatchers.IO) {
        if (!isSafeExternalUri(context, uri)) return@withContext "blocked" to ""
        val name = resolveDisplayName(context, uri)
        val mime = context.contentResolver.getType(uri).orEmpty().lowercase(Locale.US)
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)

        try {
            if (mime.contains("pdf") || name.lowercase(Locale.US).endsWith(".pdf")) {
                val sb = StringBuilder()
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
                                        val res = Tasks.await(recognizer.process(InputImage.fromBitmap(bmp, 0)), 14, TimeUnit.SECONDS)
                                        if (res.text.isNotBlank()) sb.appendLine(res.text.trim())
                                    } finally {
                                        bmp.recycle()
                                    }
                                }
                            }
                        }
                    }
                }
                return@withContext name to sb.toString().trim()
            }

            val text = runCatching {
                val input = InputImage.fromFilePath(context, uri)
                Tasks.await(recognizer.process(input), 15, TimeUnit.SECONDS).text.trim()
            }.getOrDefault("")
            name to text
        } finally {
            runCatching { recognizer.close() }
        }
    }

    suspend fun decodeQrFromImageUri(context: Context, uri: Uri): String? = withContext(Dispatchers.IO) {
        if (!isSafeExternalUri(context, uri)) return@withContext null
        val scanner = BarcodeScanning.getClient()
        try {
            runCatching {
                val input = InputImage.fromFilePath(context, uri)
                val codes = Tasks.await(scanner.process(input), 10, TimeUnit.SECONDS)
                codes.firstOrNull()?.rawValue?.trim()?.takeIf { it.isNotEmpty() }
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

        // Also resolve PackageArchiveInfo via temp cache copy for exact package name & signing cert SHA-256
        val tempFile = File(context.cacheDir, "inspect_${System.currentTimeMillis()}.apk")
        runCatching {
            context.contentResolver.openInputStream(uri)?.use { src ->
                tempFile.outputStream().use { dst -> src.copyTo(dst) }
            }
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
        }
        tempFile.delete()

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
        val uri = withContext(Dispatchers.IO) {
            val file = File(context.cacheDir, fileName)
            file.writeText(content, Charsets.UTF_8)
            FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        }
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = mimeType
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(intent, fileName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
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
