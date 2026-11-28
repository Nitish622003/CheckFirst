package app.checkfirst.shield;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.net.VpnService;
import android.os.Build;
import android.provider.OpenableColumns;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(
    name = "CheckFirstShield",
    permissions = {
        @Permission(strings = { Manifest.permission.READ_MEDIA_IMAGES }, alias = "media33"),
        @Permission(strings = { Manifest.permission.READ_EXTERNAL_STORAGE }, alias = "mediaLegacy"),
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class CheckFirstShieldPlugin extends Plugin {
    private static JSObject pendingAction = null;
    private static WeakReference<CheckFirstShieldPlugin> activeInstance = new WeakReference<>(null);
    private String[] pendingBlockedDomains = new String[0];

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
    }

    public static void captureAndEmit(Activity activity, Intent intent) {
        if (!captureIntent(activity, intent) || pendingAction == null) return;
        CheckFirstShieldPlugin plugin = activeInstance.get();
        if (plugin != null && plugin.hasListeners("shieldIntentReceived")) {
            JSObject payload = pendingAction;
            pendingAction = null;
            plugin.notifyListeners("shieldIntentReceived", payload);
        }
    }

    public static boolean captureIntent(Activity activity, Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        String type = intent.getType();
        Uri data = intent.getData();

        if (Intent.ACTION_VIEW.equals(action) && data != null) {
            String scheme = data.getScheme();
            if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                JSObject obj = new JSObject();
                obj.put("kind", "url");
                obj.put("url", data.toString());
                pendingAction = obj;
                return true;
            }
            if ("application/vnd.android.package-archive".equalsIgnoreCase(type)
                || data.toString().toLowerCase().endsWith(".apk")) {
                pendingAction = inspectApkUri(activity, data);
                return true;
            }
        }

        if (Intent.ACTION_SEND.equals(action)) {
            if ("text/plain".equalsIgnoreCase(type)) {
                String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
                if (sharedText != null && !sharedText.trim().isEmpty()) {
                    JSObject obj = new JSObject();
                    obj.put("kind", "text");
                    obj.put("text", sharedText);
                    pendingAction = obj;
                    return true;
                }
            }
            Uri stream = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
                : intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (stream != null) {
                String name = resolveFileName(activity, stream);
                if ("application/vnd.android.package-archive".equalsIgnoreCase(type)
                    || (name != null && name.toLowerCase().endsWith(".apk"))) {
                    pendingAction = inspectApkUri(activity, stream);
                    return true;
                }
            }
        }
        return false;
    }

    private static String resolveFileName(Activity activity, Uri uri) {
        try (Cursor c = activity.getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return c.getString(idx);
            }
        } catch (Exception ignored) {
        }
        return uri.getLastPathSegment();
    }

    private static JSObject inspectApkUri(Activity activity, Uri uri) {
        JSObject obj = new JSObject();
        obj.put("kind", "apk");
        String fileName = resolveFileName(activity, uri);
        obj.put("fileName", fileName != null ? fileName : "shared.apk");
        JSArray permsArray = new JSArray();

        File tempApk = new File(activity.getCacheDir(), "inspect_temp.apk");
        try (InputStream in = activity.getContentResolver().openInputStream(uri);
             FileOutputStream out = new FileOutputStream(tempApk)) {
            if (in != null) {
                byte[] buf = new byte[8192];
                int n;
                long total = 0;
                while ((n = in.read(buf)) != -1 && total < 80 * 1024 * 1024L) {
                    out.write(buf, 0, n);
                    total += n;
                }
            }
            PackageManager pm = activity.getPackageManager();
            PackageInfo info = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? pm.getPackageArchiveInfo(tempApk.getAbsolutePath(), PackageManager.PackageInfoFlags.of(PackageManager.GET_PERMISSIONS))
                : pm.getPackageArchiveInfo(tempApk.getAbsolutePath(), PackageManager.GET_PERMISSIONS);
            if (info != null && info.requestedPermissions != null) {
                for (String p : info.requestedPermissions) {
                    permsArray.put(p);
                }
            }
        } catch (Exception ignored) {
        } finally {
            //noinspection ResultOfMethodCallIgnored
            tempApk.delete();
        }
        obj.put("permissions", permsArray);
        return obj;
    }

    private static boolean isNotificationServiceEnabled(Context ctx) {
        String flat = Settings.Secure.getString(ctx.getContentResolver(), "enabled_notification_listeners");
        if (flat == null || flat.isEmpty()) return false;
        ComponentName cn = new ComponentName(ctx, CheckFirstNotificationListenerService.class);
        return flat.contains(cn.flattenToString()) || flat.contains(ctx.getPackageName());
    }

    @PluginMethod
    public void getPendingLaunchAction(PluginCall call) {
        if (pendingAction != null) {
            JSObject out = pendingAction;
            pendingAction = null;
            call.resolve(out);
        } else {
            JSObject none = new JSObject();
            none.put("kind", "none");
            call.resolve(none);
        }
    }

    @PluginMethod
    public void openUrlInExternalBrowser(PluginCall call) {
        String url = call.getString("url");
        JSObject out = new JSObject();
        out.put("opened", url != null && !url.isEmpty() && NativeUrlFastGuard.openInExternalBrowser(getContext(), url));
        call.resolve(out);
    }

    @PluginMethod
    public void toggleDnsShield(PluginCall call) {
        boolean enable = Boolean.TRUE.equals(call.getBoolean("enable", true));
        JSArray arr = call.getArray("blockedDomains");
        List<String> list = toStringList(arr);
        if (!list.isEmpty()) {
            NativeUrlFastGuard.saveBlockedDomains(getContext(), list);
        }
        pendingBlockedDomains = list.toArray(new String[0]);

        if (!enable) {
            Intent stopIntent = new Intent(getContext(), LocalDnsShieldVpnService.class);
            stopIntent.setAction(LocalDnsShieldVpnService.ACTION_STOP);
            getContext().startService(stopIntent);
            JSObject out = new JSObject();
            out.put("active", false);
            call.resolve(out);
            return;
        }

        Intent prep = VpnService.prepare(getContext());
        if (prep != null) {
            startActivityForResult(call, prep, "onVpnPermissionResult");
            return;
        }
        startDnsService();
        JSObject out = new JSObject();
        out.put("active", true);
        call.resolve(out);
    }

    @ActivityCallback
    private void onVpnPermissionResult(PluginCall call, ActivityResult result) {
        JSObject out = new JSObject();
        if (result.getResultCode() == Activity.RESULT_OK) {
            startDnsService();
            out.put("active", true);
        } else {
            out.put("active", false);
            out.put("reason", "VPN permission declined by user.");
        }
        call.resolve(out);
    }

    private void startDnsService() {
        Intent startIntent = new Intent(getContext(), LocalDnsShieldVpnService.class);
        startIntent.setAction(LocalDnsShieldVpnService.ACTION_START);
        startIntent.putExtra(LocalDnsShieldVpnService.EXTRA_DOMAINS, pendingBlockedDomains);
        getContext().startService(startIntent);
    }

    @PluginMethod
    public void getShieldStatus(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences p = NativeUrlFastGuard.prefs(ctx);
        JSObject out = new JSObject();
        out.put("isNativeAndroid", true);
        out.put("dnsShieldActive", LocalDnsShieldVpnService.IS_RUNNING.get());
        out.put("isDefaultBrowserRole", false);
        out.put("silentPassEnabled", p.getBoolean(NativeUrlFastGuard.KEY_SILENT_PASS, true));
        out.put("notifScannerEnabled", p.getBoolean(NativeUrlFastGuard.KEY_NOTIF_SCANNER, false));
        out.put("notificationAccessGranted", isNotificationServiceEnabled(ctx));
        out.put("screenshotWatcherEnabled", p.getBoolean(NativeUrlFastGuard.KEY_SCREENSHOT_WATCHER, false));
        out.put("mediaPermissionGranted", ScreenshotWatcherWorker.hasMediaPermission(ctx));
        out.put("feedSyncEnabled", p.getBoolean(NativeUrlFastGuard.KEY_FEED_SYNC, true));
        call.resolve(out);
    }

    @PluginMethod
    public void setAutomationConfig(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences.Editor ed = NativeUrlFastGuard.prefs(ctx).edit();

        if (call.hasOption("silentPassEnabled")) {
            ed.putBoolean(NativeUrlFastGuard.KEY_SILENT_PASS, Boolean.TRUE.equals(call.getBoolean("silentPassEnabled", true)));
        }
        if (call.hasOption("notifScannerEnabled")) {
            ed.putBoolean(NativeUrlFastGuard.KEY_NOTIF_SCANNER, Boolean.TRUE.equals(call.getBoolean("notifScannerEnabled", false)));
        }
        if (call.hasOption("screenshotWatcherEnabled")) {
            boolean watch = Boolean.TRUE.equals(call.getBoolean("screenshotWatcherEnabled", false));
            ed.putBoolean(NativeUrlFastGuard.KEY_SCREENSHOT_WATCHER, watch);
            ScreenshotWatcherWorker.schedulePeriodic(ctx, watch);
        }
        if (call.hasOption("feedSyncEnabled")) {
            boolean sync = Boolean.TRUE.equals(call.getBoolean("feedSyncEnabled", true));
            ed.putBoolean(NativeUrlFastGuard.KEY_FEED_SYNC, sync);
            ThreatFeedSyncWorker.scheduleDaily(ctx, sync);
        }
        if (call.hasOption("feedUrl")) {
            String url = call.getString("feedUrl", "");
            if (url != null) ed.putString(NativeUrlFastGuard.KEY_FEED_URL, url);
        }
        ed.apply();

        List<String> domains = toStringList(call.getArray("blockedDomains"));
        if (!domains.isEmpty()) {
            NativeUrlFastGuard.saveBlockedDomains(ctx, domains);
        }
        getShieldStatus(call);
    }

    @PluginMethod
    public void consumeAutoCapturedItems(PluginCall call) {
        SharedPreferences p = NativeUrlFastGuard.prefs(getContext());
        String raw = p.getString(NativeUrlFastGuard.KEY_AUTO_QUEUE, "[]");
        p.edit().putString(NativeUrlFastGuard.KEY_AUTO_QUEUE, "[]").apply();
        try {
            JSObject out = new JSObject();
            out.put("items", new JSArray(raw));
            call.resolve(out);
        } catch (Exception e) {
            JSObject out = new JSObject();
            out.put("items", new JSArray());
            call.resolve(out);
        }
    }

    @PluginMethod
    public void triggerScreenshotSweepNow(PluginCall call) {
        Context ctx = getContext();
        if (!ScreenshotWatcherWorker.hasMediaPermission(ctx)) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                requestPermissionForAliases(new String[]{ "media33", "notifications" }, call, "onMediaPermsForSweep");
            } else {
                requestPermissionForAlias("mediaLegacy", call, "onMediaPermsForSweep");
            }
            return;
        }
        ScreenshotWatcherWorker.runImmediateSweep(ctx);
        JSObject out = new JSObject();
        out.put("queued", true);
        call.resolve(out);
    }

    @PermissionCallback
    private void onMediaPermsForSweep(PluginCall call) {
        Context ctx = getContext();
        boolean granted = ScreenshotWatcherWorker.hasMediaPermission(ctx);
        if (granted) {
            NativeUrlFastGuard.prefs(ctx).edit().putBoolean(NativeUrlFastGuard.KEY_SCREENSHOT_WATCHER, true).apply();
            ScreenshotWatcherWorker.schedulePeriodic(ctx, true);
            ScreenshotWatcherWorker.runImmediateSweep(ctx);
        }
        JSObject out = new JSObject();
        out.put("queued", granted);
        out.put("granted", granted);
        call.resolve(out);
    }

    @PluginMethod
    public void openLinkHandlerSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void openNotificationListenerSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    private static List<String> toStringList(JSArray arr) {
        List<String> list = new ArrayList<>();
        if (arr == null) return list;
        for (int i = 0; i < arr.length(); i++) {
            try {
                list.add(arr.getString(i));
            } catch (Exception ignored) {
            }
        }
        return list;
    }
}
