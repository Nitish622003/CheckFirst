package app.checkfirst.shield;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/**
 * Headless zero-UI gateway for http/https ACTION_VIEW taps.
 * Runs NativeUrlFastGuard in < 5 ms:
 *  - Safe URLs pass straight to Chrome/default browser (tracker-stripped) with zero WebView flash.
 *  - Risky/shortened/.apk links launch MainActivity immediately with the warning card.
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
        boolean silentPassEnabled = NativeUrlFastGuard.prefs(this).getBoolean(NativeUrlFastGuard.KEY_SILENT_PASS, true);
        NativeUrlFastGuard.Verdict verdict = NativeUrlFastGuard.evaluateUrl(this, rawUrl);

        if (silentPassEnabled && !verdict.shouldInterrupt) {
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
