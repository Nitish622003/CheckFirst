package app.checkfirst.shield;

import android.content.Context;
import android.content.Intent;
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
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Periodic 24-hour background sync for CheckFirst's offline threat list & DNS Shield.
 */
public class ThreatFeedSyncWorker extends Worker {
    public static final String UNIQUE_WORK_NAME = "checkfirst_daily_threat_feed_sync";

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
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(feedUrl).openConnection();
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(8000);
            conn.setRequestMethod("GET");
            if (conn.getResponseCode() != 200) {
                return Result.retry();
            }
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null && sb.length() < 512_000) {
                    sb.append(line);
                }
            }
            JSONObject json = new JSONObject(sb.toString());
            JSONArray domainsArr = json.optJSONArray("domains");
            if (domainsArr != null && domainsArr.length() > 0) {
                List<String> list = new ArrayList<>();
                for (int i = 0; i < domainsArr.length(); i++) {
                    list.add(domainsArr.optString(i, ""));
                }
                NativeUrlFastGuard.saveBlockedDomains(ctx, list);
                if (LocalDnsShieldVpnService.IS_RUNNING.get()) {
                    Intent reload = new Intent(ctx, LocalDnsShieldVpnService.class);
                    reload.setAction(LocalDnsShieldVpnService.ACTION_START);
                    reload.putExtra(LocalDnsShieldVpnService.EXTRA_DOMAINS, list.toArray(new String[0]));
                    ctx.startService(reload);
                }
            }
            return Result.success();
        } catch (Exception e) {
            return Result.retry();
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
