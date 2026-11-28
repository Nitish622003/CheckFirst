package app.checkfirst.shield;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CheckFirstShieldPlugin.class);
        CheckFirstShieldPlugin.captureIntent(this, getIntent());
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        CheckFirstShieldPlugin.captureAndEmit(this, intent);
    }
}
