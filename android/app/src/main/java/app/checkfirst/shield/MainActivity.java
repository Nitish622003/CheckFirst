package app.checkfirst.shield;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CheckFirstShieldPlugin.class);
        CheckFirstShieldPlugin.captureIntent(this, getIntent());
        super.onCreate(savedInstanceState);
        applySecurityFlags(this);
        hardenWebView();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        CheckFirstShieldPlugin.captureAndEmit(this, intent);
    }

    public static void applySecurityFlags(Activity activity) {
        if (activity == null || activity.getWindow() == null) return;
        boolean flagSecure = NativeUrlFastGuard.prefs(activity).getBoolean(NativeUrlFastGuard.KEY_FLAG_SECURE, true);
        if (flagSecure) {
            activity.getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        } else {
            activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
    }

    @SuppressWarnings("deprecation")
    private void hardenWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebSettings ws = getBridge().getWebView().getSettings();
        ws.setAllowFileAccess(false);
        ws.setAllowFileAccessFromFileURLs(false);
        ws.setAllowUniversalAccessFromFileURLs(false);
        ws.setGeolocationEnabled(false);
    }
}
