package app.checkfirst.shield;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import androidx.core.content.ContextCompat;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * Play-Store-safe opt-in Notification Pre-Scanner.
 * Runs only when the user grants Android Notification Access and enables it inside Passive Shield.
 * Inspects notification text strictly in volatile RAM — never touches messaging databases or servers.
 */
public class CheckFirstNotificationListenerService extends NotificationListenerService {
    private static final String CHANNEL_ID = "checkfirst_shield_alerts";
    private static final Set<String> WATCHED_PACKAGES = new HashSet<>(Arrays.asList(
        "com.whatsapp",
        "com.whatsapp.w4b",
        "com.google.android.apps.messaging",
        "com.android.mms",
        "com.android.mms.service",
        "com.samsung.android.messaging",
        "org.telegram.messenger",
        "org.telegram.messenger.web",
        "com.oneplus.mms",
        "com.miui.mms",
        "com.coloros.mms",
        "com.oplus.mms",
        "com.google.android.gm",
        "com.microsoft.office.outlook",
        "com.truecaller"
    ));

    private final Map<Integer, Long> recentAlerts = Collections.synchronizedMap(
        new LinkedHashMap<Integer, Long>(32, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<Integer, Long> eldest) {
                return size() > 32;
            }
        }
    );

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        String pkg = sbn.getPackageName();
        if (pkg == null || pkg.equals(getPackageName()) || !WATCHED_PACKAGES.contains(pkg)) return;

        boolean enabled = NativeUrlFastGuard.prefs(this).getBoolean(NativeUrlFastGuard.KEY_NOTIF_SCANNER, false);
        if (!enabled) return;

        Notification notif = sbn.getNotification();
        if (notif == null || notif.extras == null) return;

        Bundle extras = notif.extras;
        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence bigCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        CharSequence textCs = bigCs != null ? bigCs : extras.getCharSequence(Notification.EXTRA_TEXT);

        String title = titleCs != null ? titleCs.toString().trim() : "";
        String text = textCs != null ? textCs.toString().trim() : "";
        if (text.isEmpty()) return;

        NativeUrlFastGuard.Verdict verdict = NativeUrlFastGuard.evaluateNotificationText(this, title, text);
        if (!verdict.shouldInterrupt) return;

        int sigHash = (pkg + "|" + title + "|" + text).hashCode();
        Long prev = recentAlerts.get(sigHash);
        long now = System.currentTimeMillis();
        if (prev != null && (now - prev) < 120_000L) return;
        recentAlerts.put(sigHash, now);

        String combined = (title.isEmpty() ? "" : title + ": ") + text;
        NativeUrlFastGuard.appendAutoCaptureItem(
            this,
            "scam_alert",
            "Message Threat Alert: " + (title.isEmpty() ? pkg : title),
            combined,
            "notif:" + pkg + ":" + Math.abs(sigHash),
            verdict.reason
        );

        postWarningNotification(title, verdict.reason, combined);
    }

    private void postWarningNotification(String sender, String reason, String fullMessage) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "CheckFirst Scam & Link Alerts",
                NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("Real-time warnings before opening suspicious SMS or WhatsApp links.");
            nm.createNotificationChannel(ch);
        }

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setAction(Intent.ACTION_SEND);
        openIntent.setType("text/plain");
        openIntent.putExtra(Intent.EXTRA_TEXT, fullMessage);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);

        PendingIntent pi = PendingIntent.getActivity(
            this,
            (int) (System.currentTimeMillis() & 0xffff),
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification.Builder nb = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        nb.setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("CheckFirst Warning" + (sender.isEmpty() ? "" : " (" + sender + ")"))
            .setContentText(reason + " — Tap to inspect safely")
            .setStyle(new Notification.BigTextStyle().bigText(reason + "\n\n" + fullMessage))
            .setAutoCancel(true)
            .setContentIntent(pi);

        nm.notify((int) (System.currentTimeMillis() & 0x7fffffff), nb.build());
    }
}
