package app.checkfirst.shield;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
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
 * Shared sub-5ms native Android heuristic & cryptographically signed threat-list evaluator.
 * Powers headless LinkGatekeeper pass-through, LocalDnsShieldVpnService, and NotificationListenerService.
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
    public static final String KEY_FLAG_SECURE = "flag_secure_enabled";
    public static final String KEY_BLOOM_B64 = "threat_bloom_b64";
    public static final String KEY_BLOOM_BITS = "threat_bloom_bits";
    public static final String KEY_BLOOM_HASHES = "threat_bloom_hashes";
    public static final String KEY_THEME_BG_HEX = "theme_bg_hex";
    public static final String KEY_THEME_IS_DARK = "theme_is_dark";

    // Matches src/core/engines/threatFeedKey.ts (Ed25519 SPKI DER Base64)
    public static final String THREAT_FEED_PUBLIC_KEY_B64 =
        "MCowBQYDK2VwAyEAHrgUulo6zyh7mRp0uo8uiFmyP+OJWpsQ4/p1/vV+PDk=";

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

    private static final String[][] PROTECTED_BRANDS = {
        { "hdfcbank", "hdfc", "hdfcbank.com", "hdfc.com" },
        { "onlinesbi", "sbi", "sbi.co.in", "onlinesbi.sbi", "onlinesbi.com" },
        { "icicibank", "icici", "icicibank.com" },
        { "paypal", "paypal", "paypal.com" },
        { "amazon", "amazon", "amazon.in", "amazon.com" },
        { "netflix", "netflix", "netflix.com" },
        { "icloud", "apple", "apple.com", "icloud.com" },
        { "uidai", "uidai", "uidai.gov.in" },
        { "paytm", "paytm", "paytm.com", "paytmbank.com" },
        { "phonepe", "phonepe", "phonepe.com" },
        { "incometax", "incometax", "incometax.gov.in", "incometaxindia.gov.in" },
        { "indiapost", "indiapost", "indiapost.gov.in" }
    };

    private static final Pattern URL_PATTERN = Pattern.compile("(?:https?|upi|intent)://[^\\s<>\"'\\)]+", Pattern.CASE_INSENSITIVE);
    private static final Pattern URGENCY_PATTERN = Pattern.compile(
        "\\b(otp|kyc|blocked|suspended|deactivated|immediately|verify\\s+pan|urgent|customs\\s+fee|parcel\\s+hold)\\b",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern REMOTE_ACCESS_PATTERN = Pattern.compile(
        "\\b(anydesk|teamviewer|quicksupport|quick\\s*support|rustdesk|hoptodesk|awesun|ultraviewer|screen\\s*shar(?:e|ing)|9[-\\s]?digit\\s*(?:code|id))\\b",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern FAKE_HELPLINE_PATTERN = Pattern.compile(
        "\\b(?:digital\\s+arrest|trai|cbi|ncb|cyber\\s+crime)\\b.{0,80}\\b(?:disconnect|blocked|suspended|warrant|illegal|aadhaar|skype|video\\s+call)\\b"
            + "|\\b(?:hdfc|sbi|icici|paytm|phonepe|amazon|flipkart|customer\\s*care|helpline)\\b.{0,45}(?:\\+?91[-\\s]?)?[6-9]\\d{9}\\b",
        Pattern.CASE_INSENSITIVE | Pattern.DOTALL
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

    /**
     * Verifies canonical Ed25519 signature over SignedThreatFeed JSON and stores verified Bloom + domains.
     * Fails closed on invalid signature, tampered bounds, or runtimes lacking native Ed25519 verification.
     */
    public static boolean verifyAndStoreSignedFeed(Context ctx, JSONObject json) {
        if (json == null) return false;
        try {
            if (!"Ed25519".equals(json.optString("algorithm", ""))) return false;
            int schemaVersion = json.optInt("schemaVersion", 0);
            String generatedAtUtc = json.optString("generatedAtUtc", "");
            int sourceCount = json.optInt("sourceCount", -1);
            int domainCount = json.optInt("domainCount", -1);
            int bitCount = json.optInt("bitCount", 0);
            int hashCount = json.optInt("hashCount", 0);
            String bloomBase64 = json.optString("bloomBase64", "");
            String signatureB64 = json.optString("signatureB64", "");

            if (schemaVersion != 1 || generatedAtUtc.isEmpty() || sourceCount < 0 || domainCount < 0) return false;
            if (bitCount < 1024 || bitCount > 4_194_304 || hashCount < 1 || hashCount > 12) return false;
            if (bloomBase64.isEmpty() || signatureB64.isEmpty()) return false;

            byte[] bloomBytes = Base64.decode(bloomBase64, Base64.DEFAULT);
            int expectedMinBytes = (bitCount + 7) / 8;
            if (bloomBytes.length < expectedMinBytes) return false;

            String canonical = "{\"schemaVersion\":" + schemaVersion
                + ",\"generatedAtUtc\":" + escapeJsonString(generatedAtUtc)
                + ",\"sourceCount\":" + sourceCount
                + ",\"domainCount\":" + domainCount
                + ",\"bitCount\":" + bitCount
                + ",\"hashCount\":" + hashCount
                + ",\"bloomBase64\":" + escapeJsonString(bloomBase64)
                + ",\"algorithm\":\"Ed25519\"}";

            byte[] keyBytes = Base64.decode(THREAT_FEED_PUBLIC_KEY_B64, Base64.DEFAULT);
            byte[] sigBytes = Base64.decode(signatureB64, Base64.DEFAULT);

            KeyFactory kf = KeyFactory.getInstance("Ed25519");
            PublicKey pub = kf.generatePublic(new X509EncodedKeySpec(keyBytes));
            Signature verifier = Signature.getInstance("Ed25519");
            verifier.initVerify(pub);
            verifier.update(canonical.getBytes(StandardCharsets.UTF_8));
            if (!verifier.verify(sigBytes)) {
                return false;
            }

            SharedPreferences.Editor ed = prefs(ctx).edit();
            ed.putString(KEY_BLOOM_B64, bloomBase64);
            ed.putInt(KEY_BLOOM_BITS, bitCount);
            ed.putInt(KEY_BLOOM_HASHES, hashCount);

            JSONArray domainsArr = json.optJSONArray("domains");
            if (domainsArr != null && domainsArr.length() > 0) {
                Set<String> set = new HashSet<>(BASE_SEED_DOMAINS);
                for (int i = 0; i < domainsArr.length(); i++) {
                    String d = domainsArr.optString(i, "").trim().toLowerCase(Locale.ROOT);
                    if (!d.isEmpty()) set.add(d);
                }
                ed.putStringSet(KEY_BLOCKED_DOMAINS, set);
            }
            ed.apply();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public static boolean isHostBlocked(Context ctx, String host) {
        if (host == null || host.trim().isEmpty()) return false;
        String lower = host.trim().toLowerCase(Locale.ROOT);
        Set<String> blocked = getBlockedDomains(ctx);
        if (matchesDomainSet(lower, blocked)) return true;
        return isBlockedByBloom(ctx, lower);
    }

    private static boolean isBlockedByBloom(Context ctx, String host) {
        SharedPreferences p = prefs(ctx);
        String b64 = p.getString(KEY_BLOOM_B64, "");
        int bitCount = p.getInt(KEY_BLOOM_BITS, 0);
        int hashCount = p.getInt(KEY_BLOOM_HASHES, 0);
        if (b64 == null || b64.isEmpty() || bitCount < 1024 || hashCount < 1 || hashCount > 12) {
            return false;
        }
        try {
            byte[] bloomBytes = Base64.decode(b64, Base64.DEFAULT);
            if (bloomBytes.length < (bitCount + 7) / 8) return false;
            String curr = host;
            while (curr.contains(".")) {
                if (checkBloomBits(curr, bloomBytes, bitCount, hashCount)) return true;
                int dot = curr.indexOf('.');
                curr = curr.substring(dot + 1);
            }
            return checkBloomBits(curr, bloomBytes, bitCount, hashCount);
        } catch (Exception e) {
            return false;
        }
    }

    static boolean checkBloomBits(String domain, byte[] bloomBytes, int bitCount, int hashCount) {
        long h1 = fnv1a32Unsigned(domain, 0x811c9dc5L);
        long h2 = (fnv1a32Unsigned(domain, 0x9e3779b1L) | 1L) & 0xFFFFFFFFL;
        for (int k = 0; k < hashCount; k++) {
            long bit = (h1 + (k * h2)) & 0xFFFFFFFFL;
            int idx = (int) (bit % bitCount);
            if ((bloomBytes[idx >>> 3] & (1 << (idx & 7))) == 0) return false;
        }
        return true;
    }

    private static long fnv1a32Unsigned(String str, long seed) {
        long h = seed & 0xFFFFFFFFL;
        for (int i = 0; i < str.length(); i++) {
            h ^= (str.charAt(i) & 0xFFFFL);
            h = (h * 0x01000193L) & 0xFFFFFFFFL;
        }
        return h & 0xFFFFFFFFL;
    }

    public static Verdict evaluateUrl(Context ctx, String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return new Verdict(false, "Empty URL", "");
        }
        String trimmed = rawUrl.trim();
        if (trimmed.length() > 4096) {
            return new Verdict(true, "Oversized obfuscated URL", trimmed.substring(0, 256));
        }
        try {
            Uri uri = Uri.parse(trimmed);
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
            String rawAuthority = uri.getEncodedAuthority() != null ? uri.getEncodedAuthority() : "";
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            String path = uri.getPath() != null ? uri.getPath().toLowerCase(Locale.ROOT) : "";
            String cleanUrl = stripTrackersAndUserInfo(uri);

            if ("upi".equals(scheme)) {
                return new Verdict(true, "Payment request deep-link (upi://) — verify collect trap before paying", cleanUrl);
            }
            if ("intent".equals(scheme)) {
                return new Verdict(true, "Android intent:// deep-link — inspect destination package", cleanUrl);
            }
            if ((uri.getUserInfo() != null && !uri.getUserInfo().isEmpty()) || rawAuthority.contains("@")) {
                return new Verdict(true, "URL @ authority spoofing hides real destination", cleanUrl);
            }
            if (host.isEmpty()) {
                return new Verdict(true, "Malformed or hostless URL", cleanUrl);
            }

            if (isHostBlocked(ctx, host)) {
                return new Verdict(true, "Matched CheckFirst signed threat feed", cleanUrl);
            }

            if (path.endsWith(".apk")) {
                return new Verdict(true, "Direct Android .apk download link", cleanUrl);
            }
            if (host.contains("xn--") || !isAscii(host)) {
                return new Verdict(true, "Lookalike Punycode/IDN domain", cleanUrl);
            }
            if (host.matches("^\\d{1,3}(\\.\\d{1,3}){3}$") || host.startsWith("[") || host.matches("^0x[0-9a-f]+$")) {
                return new Verdict(true, "Raw IP address destination", cleanUrl);
            }
            if (SHORTENERS.contains(rootDomain(host))) {
                return new Verdict(true, "URL shortener hides final destination", cleanUrl);
            }
            if (matchesBrandMismatch(host) || matchesFuzzyBrandTyposquat(host)) {
                return new Verdict(true, "Suspicious brand typosquat / impersonation domain", cleanUrl);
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
            return new Verdict(true, "Could not verify URL safely", trimmed);
        }
    }

    static String detectNotificationScamPattern(String rawText) {
        if (rawText == null || rawText.trim().isEmpty()) return null;
        String lower = rawText.toLowerCase(Locale.ROOT);
        if (lower.contains(".apk") && (lower.contains("kyc") || lower.contains("update") || lower.contains("invite") || lower.contains("bank") || lower.contains("install"))) {
            return "Suspicious .apk attachment lure in message";
        }
        if (REMOTE_ACCESS_PATTERN.matcher(rawText).find()) {
            return "Screen-sharing / AnyDesk / TeamViewer remote-access scam lure";
        }
        if (FAKE_HELPLINE_PATTERN.matcher(rawText).find()) {
            return "Fake helpline / Digital Arrest / TRAI impersonation trigger";
        }
        if (URGENCY_PATTERN.matcher(rawText).find() && (lower.contains("http") || (lower.contains("otp") && lower.contains("share")))) {
            return "High-urgency OTP/KYC social-engineering trigger";
        }
        return null;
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

        String patternReason = detectNotificationScamPattern(combined);
        if (patternReason != null) {
            return new Verdict(true, patternReason, combined);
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
            Uri parsed = Uri.parse(url);
            String scheme = parsed.getScheme() != null ? parsed.getScheme().toLowerCase(Locale.ROOT) : "";
            if (!"http".equals(scheme) && !"https".equals(scheme)) return false;
            if (parsed.getUserInfo() != null && !parsed.getUserInfo().isEmpty()) return false;

            PackageManager pm = ctx.getPackageManager();
            Intent viewIntent = new Intent(Intent.ACTION_VIEW, parsed);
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

    private static boolean matchesDomainSet(String host, Set<String> blocked) {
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

    static boolean matchesBrandMismatch(String host) {
        for (String[] row : PROTECTED_BRANDS) {
            String keyword = row[1];
            if (!host.contains(keyword)) continue;
            if (!isOfficialForRow(host, row)) return true;
        }
        return false;
    }

    static boolean matchesFuzzyBrandTyposquat(String host) {
        String[] labels = host.split("\\.");
        if (labels.length < 2) return false;
        String sld = normalizeHomoglyphs(labels[labels.length - 2]);
        for (String[] row : PROTECTED_BRANDS) {
            if (isOfficialForRow(host, row)) continue;
            String canonical = row[0];
            if (sld.contains(row[1]) || sld.equals(canonical)) return true;
            if (Math.abs(sld.length() - canonical.length()) <= 1 && damerauLevenshteinAtMostOne(sld, canonical)) {
                return true;
            }
        }
        return false;
    }

    private static boolean isOfficialForRow(String host, String[] row) {
        for (int i = 2; i < row.length; i++) {
            String off = row[i];
            if (host.equals(off) || host.endsWith("." + off)) return true;
        }
        return false;
    }

    private static String normalizeHomoglyphs(String input) {
        return input
            .replace("rn", "m")
            .replace("vv", "w")
            .replace('0', 'o')
            .replace('1', 'l')
            .replace('3', 'e')
            .replace('4', 'a')
            .replace('5', 's')
            .replace('@', 'a')
            .replace('$', 's');
    }

    private static boolean damerauLevenshteinAtMostOne(String a, String b) {
        int la = a.length();
        int lb = b.length();
        if (a.equals(b)) return false;
        if (Math.abs(la - lb) > 1) return false;
        if (la == lb) {
            int diffs = 0;
            int first = -1;
            int second = -1;
            for (int i = 0; i < la; i++) {
                if (a.charAt(i) != b.charAt(i)) {
                    diffs++;
                    if (diffs == 1) first = i;
                    else if (diffs == 2) second = i;
                    else return false;
                }
            }
            if (diffs == 1) return true;
            return diffs == 2 && second == first + 1
                && a.charAt(first) == b.charAt(second)
                && a.charAt(second) == b.charAt(first);
        }
        String longer = la > lb ? a : b;
        String shorter = la > lb ? b : a;
        int i = 0;
        int j = 0;
        boolean skipped = false;
        while (i < longer.length() && j < shorter.length()) {
            if (longer.charAt(i) != shorter.charAt(j)) {
                if (skipped) return false;
                skipped = true;
                i++;
            } else {
                i++;
                j++;
            }
        }
        return true;
    }

    private static boolean isAscii(String s) {
        for (int i = 0; i < s.length(); i++) {
            if (s.charAt(i) > 127) return false;
        }
        return true;
    }

    private static String stripTrackersAndUserInfo(Uri uri) {
        Uri.Builder b = uri.buildUpon().clearQuery();
        String host = uri.getHost();
        if (host != null && !host.isEmpty()) {
            int port = uri.getPort();
            b.encodedAuthority(port > 0 ? host + ":" + port : host);
        }
        Set<String> names = uri.getQueryParameterNames();
        if (names != null && !names.isEmpty()) {
            for (String name : names) {
                String low = name.toLowerCase(Locale.ROOT);
                if (low.startsWith("utm_") || low.equals("fbclid") || low.equals("gclid") || low.equals("mc_eid")) {
                    continue;
                }
                for (String v : uri.getQueryParameters(name)) {
                    b.appendQueryParameter(name, v);
                }
            }
        }
        return b.build().toString();
    }

    private static String escapeJsonString(String s) {
        StringBuilder sb = new StringBuilder(s.length() + 4);
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\b': sb.append("\\b"); break;
                case '\f': sb.append("\\f"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 0x20) {
                        sb.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
            }
        }
        sb.append('"');
        return sb.toString();
    }
}
