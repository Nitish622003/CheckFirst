package app.checkfirst.shield;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * Periodic 24-hour background sync for CheckFirst's cryptographically signed threat list & DNS Shield.
 * Rejects tampered or unsigned feeds cleanly using Ed25519 signature verification.
 */
public class ThreatFeedSyncWorker extends Worker {
    public static final String UNIQUE_WORK_NAME = "checkfirst_daily_threat_feed_sync";
    private static final int MAX_FEED_CHARS = 512_000;

    public ThreatFeedSyncWorker(@NonNull Context context, @NonNull WorkerParameters workerParams) {
        super(context, workerParams);
    }

    public static void scheduleDaily(Context ctx, boolean enable) {
        WorkManager wm = WorkManager.getInstance(ctx.getApplicationContext());
        if (!enable) {
            wm.cancelUniqueWork(UNIQUE_WORK_NAME);
            return;
        }
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();

        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(ThreatFeedSyncWorker.class, 24, TimeUnit.HOURS)
            .setConstraints(constraints)
            .build();

        wm.enqueueUniquePeriodicWork(UNIQUE_WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, req);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        String feedUrl = NativeUrlFastGuard.prefs(ctx).getString(NativeUrlFastGuard.KEY_FEED_URL, "");
        if (feedUrl == null || !feedUrl.startsWith("https://")) {
            return Result.success();
        }
        try {
            Uri u = Uri.parse(feedUrl);
            String host = u.getHost() != null ? u.getHost().toLowerCase(Locale.ROOT) : "";
            if (host.isEmpty() || host.equals("localhost") || host.startsWith("127.") || host.startsWith("10.")) {
                return Result.success();
            }
        } catch (Exception e) {
            return Result.success();
        }

        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(feedUrl).openConnection();
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(8000);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("GET");
            if (conn.getResponseCode() != 200) {
                return Result.retry();
            }
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                char[] chunk = new char[4096];
                int n;
                while ((n = br.read(chunk)) != -1 && sb.length() < MAX_FEED_CHARS) {
                    int take = Math.min(n, MAX_FEED_CHARS - sb.length());
                    sb.append(chunk, 0, take);
                }
            }
            JSONObject json = new JSONObject(sb.toString());
            boolean verified = NativeUrlFastGuard.verifyAndStoreSignedFeed(ctx, json);
            if (!verified) {
                // Fail closed: keep existing verified Bloom filter + domain seed untouched
                return Result.success();
            }

            if (LocalDnsShieldVpnService.IS_RUNNING.get()) {
                Intent reload = new Intent(ctx, LocalDnsShieldVpnService.class);
                reload.setAction(LocalDnsShieldVpnService.ACTION_START);
                reload.putExtra(LocalDnsShieldVpnService.EXTRA_DOMAINS,
                    NativeUrlFastGuard.getBlockedDomains(ctx).toArray(new String[0]));
                ctx.startService(reload);
            }
            return Result.success();
        } catch (Exception e) {
            return Result.retry();
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
