package app.checkfirst.shield;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CheckFirstShieldPlugin.class);
        CheckFirstShieldPlugin.captureIntent(this, getIntent());
        super.onCreate(savedInstanceState);
        applySecurityFlags(this);
        hardenWebView();
        String savedBg = NativeUrlFastGuard.prefs(this).getString(NativeUrlFastGuard.KEY_THEME_BG_HEX, "#F4F6FA");
        boolean savedDark = NativeUrlFastGuard.prefs(this).getBoolean(NativeUrlFastGuard.KEY_THEME_IS_DARK, false);
        applySystemBars(this, savedBg, savedDark);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (!CheckFirstShieldPlugin.handleHardwareBack()) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });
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
    public static void applySystemBars(Activity activity, String bgHex, boolean isDark) {
        if (activity == null || activity.getWindow() == null) return;
        try {
            Window window = activity.getWindow();
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            int color = Color.parseColor(bgHex != null && bgHex.startsWith("#") ? bgHex : "#F6F3EC");
            window.setStatusBarColor(color);
            window.setNavigationBarColor(color);
            WindowInsetsControllerCompat wic = WindowCompat.getInsetsController(window, window.getDecorView());
            if (wic != null) {
                wic.setAppearanceLightStatusBars(!isDark);
                wic.setAppearanceLightNavigationBars(!isDark);
            }
        } catch (Exception ignored) {
        }
    }

    @SuppressWarnings("deprecation")
    private void hardenWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setHapticFeedbackEnabled(true);
        WebSettings ws = webView.getSettings();
        ws.setAllowFileAccess(false);
        ws.setAllowFileAccessFromFileURLs(false);
        ws.setAllowUniversalAccessFromFileURLs(false);
        ws.setGeolocationEnabled(false);
    }
}
