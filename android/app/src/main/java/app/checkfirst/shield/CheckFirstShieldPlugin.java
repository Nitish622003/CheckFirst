package app.checkfirst.shield;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.net.Uri;
import android.net.VpnService;
import android.os.Build;
import android.provider.OpenableColumns;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "CheckFirstShield")
public class CheckFirstShieldPlugin extends Plugin {
    private static JSObject pendingAction = null;
    private String[] pendingBlockedDomains = new String[0];

    public static void captureIntent(Activity activity, Intent intent) {
        if (intent == null) return;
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
                return;
            }
            if ("application/vnd.android.package-archive".equalsIgnoreCase(type)
                || data.toString().toLowerCase().endsWith(".apk")) {
                pendingAction = inspectApkUri(activity, data);
                return;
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
                    return;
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
                }
            }
        }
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
            // Always clean up copied temp APK
            //noinspection ResultOfMethodCallIgnored
            tempApk.delete();
        }
        obj.put("permissions", permsArray);
        return obj;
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
        if (url == null || url.isEmpty()) {
            out.put("opened", false);
            call.resolve(out);
            return;
        }
        try {
            PackageManager pm = getContext().getPackageManager();
            Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            viewIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            List<ResolveInfo> handlers = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? pm.queryIntentActivities(viewIntent, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY))
                : pm.queryIntentActivities(viewIntent, PackageManager.MATCH_DEFAULT_ONLY);

            String myPkg = getContext().getPackageName();
            String targetPkg = null;
            for (ResolveInfo ri : handlers) {
                if (!myPkg.equals(ri.activityInfo.packageName)) {
                    targetPkg = ri.activityInfo.packageName;
                    break;
                }
            }
            if (targetPkg != null) {
                viewIntent.setPackage(targetPkg);
                viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(viewIntent);
                out.put("opened", true);
            } else {
                out.put("opened", false);
            }
        } catch (Exception e) {
            out.put("opened", false);
        }
        call.resolve(out);
    }

    @PluginMethod
    public void toggleDnsShield(PluginCall call) {
        boolean enable = Boolean.TRUE.equals(call.getBoolean("enable", true));
        JSArray arr = call.getArray("blockedDomains");
        List<String> list = new ArrayList<>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                try {
                    list.add(arr.getString(i));
                } catch (Exception ignored) {
                }
            }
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
        JSObject out = new JSObject();
        out.put("isNativeAndroid", true);
        out.put("dnsShieldActive", LocalDnsShieldVpnService.IS_RUNNING.get());
        out.put("isDefaultBrowserRole", false);
        call.resolve(out);
    }

    @PluginMethod
    public void openLinkHandlerSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }
}
