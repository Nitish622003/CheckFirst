package app.checkfirst.shield;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import java.util.Locale;

/**
 * Headless zero-UI gateway for http/https ACTION_VIEW taps.
 * Runs NativeUrlFastGuard in < 5 ms:
 *  - Safe URLs (validated http/https without @ userInfo spoofing) pass straight to Chrome/default browser.
 *  - Risky/shortened/spoofed/.apk links launch MainActivity immediately with the warning card.
 */
public class LinkGatekeeperActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        handleIncomingLink(getIntent());
        finish();
    }

    private void handleIncomingLink(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;

        String rawUrl = data.toString();
        if (rawUrl.length() > 4096) {
            rawUrl = rawUrl.substring(0, 4096);
        }
        String scheme = data.getScheme() != null ? data.getScheme().toLowerCase(Locale.ROOT) : "";
        boolean hasSafeScheme = ("http".equals(scheme) || "https".equals(scheme)) && data.getUserInfo() == null;

        boolean silentPassEnabled = NativeUrlFastGuard.prefs(this).getBoolean(NativeUrlFastGuard.KEY_SILENT_PASS, true);
        NativeUrlFastGuard.Verdict verdict = NativeUrlFastGuard.evaluateUrl(this, rawUrl);

        if (silentPassEnabled && hasSafeScheme && !verdict.shouldInterrupt) {
            boolean forwarded = NativeUrlFastGuard.openInExternalBrowser(this, verdict.cleanUrl);
            if (forwarded) return;
        }

        Intent uiIntent = new Intent(this, MainActivity.class);
        uiIntent.setAction(Intent.ACTION_VIEW);
        uiIntent.setData(data);
        uiIntent.putExtra("checkfirst_from_gatekeeper", true);
        uiIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        startActivity(uiIntent);
    }
}
