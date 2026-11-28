package app.checkfirst.shield;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Shared sub-5ms native Android heuristic & cached threat-list evaluator.
 * Powers headless LinkGatekeeper pass-through and NotificationListenerService
 * without waking the WebView unless risk is genuinely detected.
 */
public final class NativeUrlFastGuard {
    public static final String PREFS_NAME = "checkfirst_shield_prefs";
    public static final String KEY_BLOCKED_DOMAINS = "blocked_domains_set";
    public static final String KEY_SILENT_PASS = "silent_pass_enabled";
    public static final String KEY_NOTIF_SCANNER = "notif_scanner_enabled";
    public static final String KEY_SCREENSHOT_WATCHER = "screenshot_watcher_enabled";
    public static final String KEY_FEED_SYNC = "feed_sync_enabled";
    public static final String KEY_FEED_URL = "threat_feed_url";
    public static final String KEY_AUTO_QUEUE = "auto_captured_json";
    public static final String KEY_LAST_SCREENSHOT_SEC = "last_screenshot_sec";

    private static final Set<String> BASE_SEED_DOMAINS = new HashSet<>(Arrays.asList(
        "hdfc-kyc-verify.xyz",
        "sbi-yono-update.xyz",
        "icici-kyc-portal.top",
        "paypa1-secure-login.com",
        "arnazon-order-refund.click",
        "indiapost-customs-fee.xyz",
        "fedex-parcel-hold.top",
        "dhl-delivery-fee.click",
        "uidai-aadhaar-update.xyz",
        "incometax-refund-claim.top",
        "netflix-billing-verify.xyz",
        "appleid-locked-support.click"
    ));

    private static final Set<String> SHORTENERS = new HashSet<>(Arrays.asList(
        "bit.ly", "tinyurl.com", "t.co", "rb.gy", "cutt.ly", "is.gd", "ow.ly", "tiny.cc"
    ));

    private static final Set<String> RISKY_TLDS = new HashSet<>(Arrays.asList(
        "xyz", "top", "click", "loan", "buzz", "support", "tk", "ml", "ga", "cf", "gq"
    ));

    private static final Pattern URL_PATTERN = Pattern.compile("https?://[^\\s<>\"'\\)]+", Pattern.CASE_INSENSITIVE);
    private static final Pattern URGENCY_PATTERN = Pattern.compile(
        "\\b(otp|kyc|blocked|suspended|deactivated|immediately|verify\\s+pan|urgent|customs\\s+fee|parcel\\s+hold)\\b",
        Pattern.CASE_INSENSITIVE
    );

    private NativeUrlFastGuard() {}

    public static class Verdict {
        public final boolean shouldInterrupt;
        public final String reason;
        public final String cleanUrl;

        public Verdict(boolean shouldInterrupt, String reason, String cleanUrl) {
            this.shouldInterrupt = shouldInterrupt;
            this.reason = reason;
            this.cleanUrl = cleanUrl;
        }
    }

    public static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static void saveBlockedDomains(Context ctx, List<String> domains) {
        Set<String> set = new HashSet<>(BASE_SEED_DOMAINS);
        for (String d : domains) {
            if (d != null && !d.trim().isEmpty()) {
                set.add(d.trim().toLowerCase(Locale.ROOT));
            }
        }
        prefs(ctx).edit().putStringSet(KEY_BLOCKED_DOMAINS, set).apply();
    }

    public static Set<String> getBlockedDomains(Context ctx) {
        Set<String> saved = prefs(ctx).getStringSet(KEY_BLOCKED_DOMAINS, null);
        Set<String> out = new HashSet<>(BASE_SEED_DOMAINS);
        if (saved != null) out.addAll(saved);
        return out;
    }

    public static Verdict evaluateUrl(Context ctx, String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return new Verdict(false, "Empty URL", "");
        }
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            String path = uri.getPath() != null ? uri.getPath().toLowerCase(Locale.ROOT) : "";
            String cleanUrl = stripTrackers(uri);

            if (host.isEmpty()) {
                return new Verdict(true, "Malformed or hostless URL", cleanUrl);
            }

            Set<String> blocked = getBlockedDomains(ctx);
            if (isHostBlocked(host, blocked)) {
                return new Verdict(true, "Matched CheckFirst offline threat feed", cleanUrl);
            }

            if (path.endsWith(".apk")) {
                return new Verdict(true, "Direct Android .apk download link", cleanUrl);
            }
            if (host.contains("xn--") || !isAscii(host)) {
                return new Verdict(true, "Lookalike Punycode/IDN domain", cleanUrl);
            }
            if (host.matches("^\\d{1,3}(\\.\\d{1,3}){3}$")) {
                return new Verdict(true, "Raw IP address destination", cleanUrl);
            }
            if (SHORTENERS.contains(rootDomain(host))) {
                return new Verdict(true, "URL shortener hides final destination", cleanUrl);
            }
            if (matchesBrandMismatch(host)) {
                return new Verdict(true, "Suspicious brand impersonation domain", cleanUrl);
            }

            int dot = host.lastIndexOf('.');
            String tld = dot >= 0 && dot + 1 < host.length() ? host.substring(dot + 1) : "";
            if (RISKY_TLDS.contains(tld)) {
                return new Verdict(true, "High-abuse ." + tld + " domain extension", cleanUrl);
            }
            if ("http".equals(scheme)) {
                return new Verdict(true, "Unencrypted http:// link", cleanUrl);
            }
            return new Verdict(false, "Clean HTTPS destination", cleanUrl);
        } catch (Exception e) {
            return new Verdict(true, "Could not verify URL safely", rawUrl);
        }
    }

    public static Verdict evaluateNotificationText(Context ctx, String title, String text) {
        String combined = ((title != null ? title : "") + "\n" + (text != null ? text : "")).trim();
        if (combined.isEmpty()) return new Verdict(false, "", "");

        String lower = combined.toLowerCase(Locale.ROOT);
        if (lower.contains(".apk") && (lower.contains("kyc") || lower.contains("update") || lower.contains("invite") || lower.contains("bank") || lower.contains("install"))) {
            return new Verdict(true, "Suspicious .apk attachment lure in message", combined);
        }

        Matcher m = URL_PATTERN.matcher(combined);
        while (m.find()) {
            String u = m.group();
            Verdict v = evaluateUrl(ctx, u);
            if (v.shouldInterrupt) {
                return v;
            }
        }

        if (URGENCY_PATTERN.matcher(combined).find() && (lower.contains("http") || lower.contains("otp") && lower.contains("share"))) {
            return new Verdict(true, "High-urgency OTP/KYC social-engineering trigger", combined);
        }

        return new Verdict(false, "", "");
    }

    public static void appendAutoCaptureItem(Context ctx, String kind, String title, String text, String sourceTag, String riskReason) {
        try {
            SharedPreferences p = prefs(ctx);
            String existingRaw = p.getString(KEY_AUTO_QUEUE, "[]");
            JSONArray arr = new JSONArray(existingRaw);
            JSONObject obj = new JSONObject();
            obj.put("kind", kind);
            obj.put("title", title != null ? title : "Auto Captured");
            obj.put("text", text != null ? text : "");
            obj.put("sourceTag", sourceTag != null ? sourceTag : "native:auto");
            if (riskReason != null && !riskReason.isEmpty()) obj.put("riskReason", riskReason);
            obj.put("capturedAtMs", System.currentTimeMillis());
            arr.put(obj);
            // Bound queue size safely
            if (arr.length() > 30) {
                JSONArray trimmed = new JSONArray();
                for (int i = arr.length() - 30; i < arr.length(); i++) {
                    trimmed.put(arr.get(i));
                }
                arr = trimmed;
            }
            p.edit().putString(KEY_AUTO_QUEUE, arr.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    public static boolean openInExternalBrowser(Context ctx, String url) {
        try {
            PackageManager pm = ctx.getPackageManager();
            Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            viewIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            List<ResolveInfo> handlers = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? pm.queryIntentActivities(viewIntent, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY))
                : pm.queryIntentActivities(viewIntent, PackageManager.MATCH_DEFAULT_ONLY);

            String myPkg = ctx.getPackageName();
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
                ctx.startActivity(viewIntent);
                return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private static boolean isHostBlocked(String host, Set<String> blocked) {
        String curr = host;
        while (curr.contains(".")) {
            if (blocked.contains(curr)) return true;
            int idx = curr.indexOf('.');
            curr = curr.substring(idx + 1);
        }
        return blocked.contains(curr);
    }

    private static String rootDomain(String host) {
        String[] parts = host.split("\\.");
        return parts.length >= 2 ? parts[parts.length - 2] + "." + parts[parts.length - 1] : host;
    }

    private static boolean matchesBrandMismatch(String host) {
        return checkBrand(host, "hdfc", "hdfcbank.com", "hdfc.com")
            || checkBrand(host, "sbi", "sbi.co.in", "onlinesbi.sbi", "onlinesbi.com")
            || checkBrand(host, "icici", "icicibank.com")
            || checkBrand(host, "paypal", "paypal.com")
            || checkBrand(host, "amazon", "amazon.in", "amazon.com")
            || checkBrand(host, "netflix", "netflix.com")
            || checkBrand(host, "apple", "apple.com", "icloud.com")
            || checkBrand(host, "uidai", "uidai.gov.in")
            || checkBrand(host, "paytm", "paytm.com", "paytmbank.com")
            || checkBrand(host, "phonepe", "phonepe.com");
    }

    private static boolean checkBrand(String host, String keyword, String... officials) {
        if (!host.contains(keyword)) return false;
        for (String o : officials) {
            if (host.equals(o) || host.endsWith("." + o)) return false;
        }
        return true;
    }

    private static boolean isAscii(String s) {
        for (int i = 0; i < s.length(); i++) {
            if (s.charAt(i) > 127) return false;
        }
        return true;
    }

    private static String stripTrackers(Uri uri) {
        Set<String> names = uri.getQueryParameterNames();
        if (names == null || names.isEmpty()) return uri.toString();
        Uri.Builder b = uri.buildUpon().clearQuery();
        for (String name : names) {
            String low = name.toLowerCase(Locale.ROOT);
            if (low.startsWith("utm_") || low.equals("fbclid") || low.equals("gclid") || low.equals("mc_eid")) {
                continue;
            }
            for (String v : uri.getQueryParameters(name)) {
                b.appendQueryParameter(name, v);
            }
        }
        return b.build().toString();
    }
}
