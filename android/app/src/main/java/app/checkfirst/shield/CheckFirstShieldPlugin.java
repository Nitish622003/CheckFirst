package app.checkfirst.shield;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.database.Cursor;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.net.VpnService;
import android.os.Build;
import android.os.CancellationSignal;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.View;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.lang.ref.WeakReference;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

@CapacitorPlugin(
    name = "CheckFirstShield",
    permissions = {
        @Permission(strings = { Manifest.permission.READ_MEDIA_IMAGES }, alias = "media33"),
        @Permission(strings = { Manifest.permission.READ_EXTERNAL_STORAGE }, alias = "mediaLegacy"),
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications"),
        @Permission(strings = { Manifest.permission.CAMERA }, alias = "camera")
    }
)
public class CheckFirstShieldPlugin extends Plugin {
    private static final int MAX_SHARED_FILE_BYTES = 12 * 1024 * 1024;
    private static JSObject pendingAction = null;
    private static WeakReference<CheckFirstShieldPlugin> activeInstance = new WeakReference<>(null);
    private static volatile boolean jsCanConsumeBack = false;
    private String[] pendingBlockedDomains = new String[0];

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
    }

    public static boolean handleHardwareBack() {
        if (!jsCanConsumeBack) return false;
        CheckFirstShieldPlugin plugin = activeInstance.get();
        if (plugin != null && plugin.hasListeners("androidBackPressed")) {
            plugin.notifyListeners("androidBackPressed", new JSObject());
            return true;
        }
        return false;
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
            if ("checkfirst".equalsIgnoreCase(scheme) && "action".equalsIgnoreCase(data.getHost())) {
                JSObject obj = new JSObject();
                obj.put("kind", "shortcut");
                String tab = data.getQueryParameter("tab");
                String tool = data.getQueryParameter("tool");
                if (tab != null && !tab.isEmpty()) obj.put("shortcutTab", tab);
                if (tool != null && !tool.isEmpty()) obj.put("shortcutTool", tool);
                pendingAction = obj;
                return true;
            }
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

        if (Intent.ACTION_PROCESS_TEXT.equals(action)) {
            CharSequence selected = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
            if (selected != null && selected.toString().trim().length() > 0) {
                JSObject obj = new JSObject();
                obj.put("kind", "text");
                obj.put("text", selected.toString().trim());
                pendingAction = obj;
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
                String resolvedMime = type != null ? type : activity.getContentResolver().getType(stream);
                if (resolvedMime != null && (resolvedMime.startsWith("image/") || "application/pdf".equalsIgnoreCase(resolvedMime))) {
                    JSObject fileObj = readSharedFilePayload(activity, stream, name, resolvedMime);
                    if (fileObj != null) {
                        pendingAction = fileObj;
                        return true;
                    }
                }
            }
        }
        return false;
    }

    private static JSObject readSharedFilePayload(Activity activity, Uri uri, String fileName, String mimeType) {
        try (InputStream is = activity.getContentResolver().openInputStream(uri)) {
            if (is == null) return null;
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[16384];
            int total = 0;
            int read;
            while ((read = is.read(chunk)) != -1) {
                total += read;
                if (total > MAX_SHARED_FILE_BYTES) {
                    return null;
                }
                buffer.write(chunk, 0, read);
            }
            JSObject obj = new JSObject();
            obj.put("kind", "file");
            obj.put("fileName", fileName != null && !fileName.isEmpty() ? fileName : "shared-document");
            obj.put("mimeType", mimeType);
            obj.put("base64Data", Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP));
            return obj;
        } catch (Exception ignored) {
            return null;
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

    @SuppressWarnings("deprecation")
    private static JSObject inspectApkUri(Activity activity, Uri uri) {
        JSObject obj = new JSObject();
        obj.put("kind", "apk");
        String fileName = resolveFileName(activity, uri);
        obj.put("fileName", fileName != null ? fileName : "shared.apk");
        JSArray permsArray = new JSArray();
        boolean hasEmbeddedApk = false;
        boolean zipBombFlag = false;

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
            int flags = PackageManager.GET_PERMISSIONS
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? PackageManager.GET_SIGNING_CERTIFICATES
                    : PackageManager.GET_SIGNATURES);
            PackageInfo info = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? pm.getPackageArchiveInfo(tempApk.getAbsolutePath(), PackageManager.PackageInfoFlags.of(flags))
                : pm.getPackageArchiveInfo(tempApk.getAbsolutePath(), flags);
            if (info != null) {
                if (info.packageName != null) {
                    obj.put("packageName", info.packageName);
                }
                if (info.requestedPermissions != null) {
                    for (String p : info.requestedPermissions) {
                        permsArray.put(p);
                    }
                }
                Signature firstSig = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && info.signingInfo != null) {
                    Signature[] sigs = info.signingInfo.hasMultipleSigners()
                        ? info.signingInfo.getApkContentsSigners()
                        : info.signingInfo.getSigningCertificateHistory();
                    if (sigs != null && sigs.length > 0) firstSig = sigs[0];
                } else if (info.signatures != null && info.signatures.length > 0) {
                    firstSig = info.signatures[0];
                }
                if (firstSig != null) {
                    byte[] digest = MessageDigest.getInstance("SHA-256").digest(firstSig.toByteArray());
                    StringBuilder hex = new StringBuilder();
                    for (byte b : digest) hex.append(String.format(Locale.ROOT, "%02x", b & 0xFF));
                    obj.put("signerSha256", hex.toString());
                }
            }

            try (ZipInputStream zis = new ZipInputStream(new FileInputStream(tempApk))) {
                ZipEntry entry;
                int count = 0;
                while ((entry = zis.getNextEntry()) != null) {
                    count++;
                    if (count > 1500) {
                        zipBombFlag = true;
                        break;
                    }
                    long uncomp = entry.getSize();
                    long comp = entry.getCompressedSize();
                    if (uncomp > 64L * 1024L * 1024L || (comp > 0 && uncomp / comp > 120)) {
                        zipBombFlag = true;
                    }
                    String low = entry.getName() != null ? entry.getName().toLowerCase(Locale.ROOT) : "";
                    if (low.endsWith(".apk") || (low.startsWith("assets/") && (low.endsWith(".dex") || low.endsWith(".bin") || low.endsWith(".jar")))) {
                        hasEmbeddedApk = true;
                    }
                }
            } catch (Exception ignored) {
            }
        } catch (Exception ignored) {
        } finally {
            //noinspection ResultOfMethodCallIgnored
            tempApk.delete();
        }
        obj.put("permissions", permsArray);
        obj.put("hasEmbeddedApk", hasEmbeddedApk);
        obj.put("zipBombFlag", zipBombFlag);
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
        out.put("flagSecureEnabled", p.getBoolean(NativeUrlFastGuard.KEY_FLAG_SECURE, true));
        out.put("feedUrl", p.getString(NativeUrlFastGuard.KEY_FEED_URL, ""));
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
        if (call.hasOption("flagSecureEnabled")) {
            ed.putBoolean(NativeUrlFastGuard.KEY_FLAG_SECURE, Boolean.TRUE.equals(call.getBoolean("flagSecureEnabled", true)));
        }
        if (call.hasOption("feedUrl")) {
            String url = call.getString("feedUrl", "");
            if (url != null) {
                String trimmedUrl = url.trim();
                if (trimmedUrl.isEmpty() || trimmedUrl.startsWith("https://")) {
                    ed.putString(NativeUrlFastGuard.KEY_FEED_URL, trimmedUrl);
                }
            }
        }
        ed.apply();

        if (call.hasOption("flagSecureEnabled") && getActivity() != null) {
            getActivity().runOnUiThread(() -> MainActivity.applySecurityFlags(getActivity()));
        }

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

    @SuppressWarnings("deprecation")
    @PluginMethod
    public void authenticateDeviceLock(PluginCall call) {
        Context ctx = getContext();
        Activity activity = getActivity();
        KeyguardManager km = (KeyguardManager) ctx.getSystemService(Context.KEYGUARD_SERVICE);
        if (km == null || !km.isDeviceSecure()) {
            JSObject out = new JSObject();
            out.put("authenticated", false);
            out.put("reason", "No Android screen lock PIN or biometric configured on this device.");
            call.resolve(out);
            return;
        }
        String reason = call.getString("reason", "Unlock CheckFirst Privacy Vault");

        if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            activity.runOnUiThread(() -> {
                try {
                    BiometricPrompt.Builder builder = new BiometricPrompt.Builder(activity)
                        .setTitle("CheckFirst Vault")
                        .setSubtitle(reason);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        builder.setAllowedAuthenticators(
                            BiometricManager.Authenticators.BIOMETRIC_STRONG
                                | BiometricManager.Authenticators.BIOMETRIC_WEAK
                                | BiometricManager.Authenticators.DEVICE_CREDENTIAL
                        );
                    } else {
                        builder.setDeviceCredentialAllowed(true);
                    }
                    BiometricPrompt prompt = builder.build();
                    prompt.authenticate(
                        new CancellationSignal(),
                        ContextCompat.getMainExecutor(activity),
                        new BiometricPrompt.AuthenticationCallback() {
                            @Override
                            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                                JSObject out = new JSObject();
                                out.put("authenticated", true);
                                call.resolve(out);
                            }

                            @Override
                            public void onAuthenticationError(int errorCode, CharSequence errString) {
                                JSObject out = new JSObject();
                                out.put("authenticated", false);
                                out.put("reason", errString != null ? errString.toString() : "Unlock cancelled.");
                                call.resolve(out);
                            }
                        }
                    );
                } catch (Exception ex) {
                    Intent confirmIntent = km.createConfirmDeviceCredentialIntent("CheckFirst Vault", reason);
                    if (confirmIntent == null) {
                        JSObject out = new JSObject();
                        out.put("authenticated", false);
                        out.put("reason", "Biometric prompt unavailable.");
                        call.resolve(out);
                        return;
                    }
                    startActivityForResult(call, confirmIntent, "onDeviceLockResult");
                }
            });
            return;
        }

        Intent confirmIntent = km.createConfirmDeviceCredentialIntent("CheckFirst Vault", reason);
        if (confirmIntent == null) {
            JSObject out = new JSObject();
            out.put("authenticated", false);
            out.put("reason", "Device credential prompt unavailable.");
            call.resolve(out);
            return;
        }
        startActivityForResult(call, confirmIntent, "onDeviceLockResult");
    }

    @ActivityCallback
    private void onDeviceLockResult(PluginCall call, ActivityResult result) {
        JSObject out = new JSObject();
        out.put("authenticated", result != null && result.getResultCode() == Activity.RESULT_OK);
        if (result == null || result.getResultCode() != Activity.RESULT_OK) {
            out.put("reason", "Unlock cancelled.");
        }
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

    @PluginMethod
    public void setCanGoBack(PluginCall call) {
        jsCanConsumeBack = Boolean.TRUE.equals(call.getBoolean("canGoBack", false));
        call.resolve();
    }

    @PluginMethod
    public void requestCameraPermission(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            JSObject out = new JSObject();
            out.put("granted", true);
            call.resolve(out);
            return;
        }
        requestPermissionForAlias("camera", call, "onCameraPermissionResult");
    }

    @PermissionCallback
    private void onCameraPermissionResult(PluginCall call) {
        boolean granted = getPermissionState("camera") == PermissionState.GRANTED;
        JSObject out = new JSObject();
        out.put("granted", granted);
        call.resolve(out);
    }

    @PluginMethod
    public void exportAndShareFile(PluginCall call) {
        String rawName = call.getString("filename", "checkfirst-export.txt");
        String content = call.getString("content", "");
        String mimeType = call.getString("mimeType", "text/plain");
        String shareTitle = call.getString("shareTitle", "Export CheckFirst File");

        if (content == null || content.length() > 12_000_000) {
            call.reject("Invalid or oversized export content.");
            return;
        }
        String safeName = (rawName != null ? rawName : "checkfirst-export.txt")
            .replaceAll("[^a-zA-Z0-9._-]", "_");
        if (safeName.isEmpty() || safeName.startsWith(".")) {
            safeName = "checkfirst_" + safeName;
        }

        try {
            File exportDir = new File(getContext().getCacheDir(), "exports");
            if (!exportDir.exists() && !exportDir.mkdirs()) {
                call.reject("Could not create export directory.");
                return;
            }
            File outFile = new File(exportDir, safeName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(content.getBytes(StandardCharsets.UTF_8));
            }
            Uri contentUri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                outFile
            );
            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType(mimeType != null && !mimeType.isEmpty() ? mimeType : "text/plain");
            shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
            shareIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(shareIntent, shareTitle);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getContext().startActivity(chooser);

            JSObject out = new JSObject();
            out.put("shared", true);
            out.put("filename", safeName);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Failed to share file: " + e.getMessage());
        }
    }

    @PluginMethod
    public void performHaptic(PluginCall call) {
        String style = call.getString("style", "light");
        Activity activity = getActivity();
        if (activity != null && activity.getWindow() != null) {
            activity.runOnUiThread(() -> {
                View decor = activity.getWindow().getDecorView();
                int code = "heavy".equals(style) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    ? HapticFeedbackConstants.REJECT
                    : "medium".equals(style) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        ? HapticFeedbackConstants.CONTEXT_CLICK
                        : HapticFeedbackConstants.KEYBOARD_TAP;
                decor.performHapticFeedback(code, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING);
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void setSystemBarTheme(PluginCall call) {
        String bgHex = call.getString("bgHex", "#F5F7FA");
        boolean isDark = Boolean.TRUE.equals(call.getBoolean("isDark", false));
        NativeUrlFastGuard.prefs(getContext())
            .edit()
            .putString(NativeUrlFastGuard.KEY_THEME_BG_HEX, bgHex)
            .putBoolean(NativeUrlFastGuard.KEY_THEME_IS_DARK, isDark)
            .apply();
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> MainActivity.applySystemBars(getActivity(), bgHex, isDark));
        }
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
