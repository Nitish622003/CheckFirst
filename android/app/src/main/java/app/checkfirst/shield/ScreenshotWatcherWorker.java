package app.checkfirst.shield;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * On-Device Background Screenshot & Receipt Auto-Watcher using MediaStore + Google Play Services ML Kit OCR.
 * Processes only new images offline (zero server uploads) and queues receipts/tickets/scams into CheckFirst Vault.
 */
public class ScreenshotWatcherWorker extends Worker {
    public static final String UNIQUE_PERIODIC_NAME = "checkfirst_screenshot_auto_watcher";
    private static final String UNIQUE_NOW_NAME = "checkfirst_screenshot_sweep_now";
    private static final String CHANNEL_ID = "checkfirst_auto_vault";

    private static final Pattern INTERESTING_DOC = Pattern.compile(
        "\\b(invoice|receipt|total|subtotal|gst|cgst|sgst|pnr|irctc|ticket|boarding|warranty|return\\s+window|free\\s+trial|subscription|order\\s*#|otp|kyc|blocked|urgent|bill\\s+no)\\b|[₹$€£]",
        Pattern.CASE_INSENSITIVE
    );

    public ScreenshotWatcherWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    public static boolean hasMediaPermission(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED;
        }
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    public static void schedulePeriodic(Context ctx, boolean enable) {
        WorkManager wm = WorkManager.getInstance(ctx.getApplicationContext());
        if (!enable) {
            wm.cancelUniqueWork(UNIQUE_PERIODIC_NAME);
            return;
        }
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(ScreenshotWatcherWorker.class, 15, TimeUnit.MINUTES)
            .build();
        wm.enqueueUniquePeriodicWork(UNIQUE_PERIODIC_NAME, ExistingPeriodicWorkPolicy.KEEP, req);
    }

    public static void runImmediateSweep(Context ctx) {
        WorkManager wm = WorkManager.getInstance(ctx.getApplicationContext());
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(ScreenshotWatcherWorker.class).build();
        wm.enqueueUniqueWork(UNIQUE_NOW_NAME, ExistingWorkPolicy.REPLACE, req);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        if (!hasMediaPermission(ctx)) {
            return Result.success();
        }

        long defaultLookbackSec = (System.currentTimeMillis() / 1000L) - (7L * 24L * 3600L);
        long lastSeenSec = NativeUrlFastGuard.prefs(ctx).getLong(NativeUrlFastGuard.KEY_LAST_SCREENSHOT_SEC, defaultLookbackSec);
        long newestProcessedSec = lastSeenSec;

        String[] projection = new String[]{
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.DATE_ADDED,
            MediaStore.Images.Media.BUCKET_DISPLAY_NAME
        };

        ContentResolver resolver = ctx.getContentResolver();
        int capturedCount = 0;
        String lastCapturedTitle = null;

        TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        try (Cursor cursor = resolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            projection,
            MediaStore.Images.Media.DATE_ADDED + " > ?",
            new String[]{String.valueOf(lastSeenSec)},
            MediaStore.Images.Media.DATE_ADDED + " DESC"
        )) {
            if (cursor == null) return Result.success();
            int idCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID);
            int nameCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME);
            int dateCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED);
            int bucketCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_DISPLAY_NAME);

            int inspected = 0;
            while (cursor.moveToNext() && inspected < 5) {
                long id = cursor.getLong(idCol);
                String displayName = cursor.getString(nameCol);
                long dateSec = cursor.getLong(dateCol);
                String bucket = cursor.getString(bucketCol);

                if (dateSec > newestProcessedSec) newestProcessedSec = dateSec;

                String bucketLow = bucket != null ? bucket.toLowerCase(Locale.ROOT) : "";
                String nameLow = displayName != null ? displayName.toLowerCase(Locale.ROOT) : "";
                if (!(bucketLow.contains("screenshot")
                    || bucketLow.contains("whatsapp")
                    || bucketLow.contains("download")
                    || bucketLow.contains("camera")
                    || nameLow.contains("screenshot"))) {
                    continue;
                }

                inspected++;
                Uri imageUri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id);
                try {
                    InputImage image = InputImage.fromFilePath(ctx, imageUri);
                    Text visionText = Tasks.await(recognizer.process(image), 12, TimeUnit.SECONDS);
                    String extracted = visionText != null ? visionText.getText().trim() : "";
                    if (extracted.length() >= 18 && INTERESTING_DOC.matcher(extracted).find()) {
                        String title = (displayName != null ? displayName : "Screenshot Receipt").replaceFirst("\\.[^.]+$", "");
                        NativeUrlFastGuard.appendAutoCaptureItem(
                            ctx,
                            "screenshot_ocr",
                            title,
                            extracted,
                            "screenshot:" + id,
                            null
                        );
                        capturedCount++;
                        lastCapturedTitle = title;
                    }
                } catch (Exception ignored) {
                }
            }
        } catch (Exception ignored) {
        } finally {
            recognizer.close();
        }

        if (newestProcessedSec > lastSeenSec) {
            NativeUrlFastGuard.prefs(ctx).edit().putLong(NativeUrlFastGuard.KEY_LAST_SCREENSHOT_SEC, newestProcessedSec).apply();
        }

        if (capturedCount > 0) {
            notifyAutoVault(ctx, capturedCount, lastCapturedTitle);
        }
        return Result.success();
    }

    private void notifyAutoVault(Context ctx, int count, String title) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "CheckFirst Auto-Vault & Radar",
                NotificationManager.IMPORTANCE_DEFAULT
            );
            nm.createNotificationChannel(ch);
        }

        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
            ctx,
            4042,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String msg = count == 1 && title != null
            ? "Auto-filed \"" + title + "\" from your screenshots into Vault & Radar."
            : "Auto-filed " + count + " new receipts/bills from your screenshots.";

        Notification.Builder nb = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(ctx, CHANNEL_ID)
            : new Notification.Builder(ctx);
        nb.setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("CheckFirst Auto-Vault")
            .setContentText(msg)
            .setAutoCancel(true)
            .setContentIntent(pi);

        nm.notify(4042, nb.build());
    }
}
