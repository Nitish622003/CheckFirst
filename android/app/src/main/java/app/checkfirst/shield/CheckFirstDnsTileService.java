package app.checkfirst.shield;

import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.net.VpnService;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;
import androidx.annotation.RequiresApi;
import java.util.Set;

/**
 * Android Quick Settings Tile (API 24+) to toggle CheckFirst's on-device Local DNS Shield
 * directly from the system notification shade.
 */
@RequiresApi(api = Build.VERSION_CODES.N)
public class CheckFirstDnsTileService extends TileService {

    @Override
    public void onStartListening() {
        super.onStartListening();
        syncTileVisualState();
    }

    @Override
    public void onClick() {
        super.onClick();
        boolean currentlyRunning = LocalDnsShieldVpnService.IS_RUNNING.get();
        if (currentlyRunning) {
            Intent stop = new Intent(this, LocalDnsShieldVpnService.class);
            stop.setAction(LocalDnsShieldVpnService.ACTION_STOP);
            startService(stop);
            setTileState(false);
            return;
        }

        Intent prepare = VpnService.prepare(this);
        if (prepare == null) {
            try {
                Set<String> blocked = NativeUrlFastGuard.getBlockedDomains(this);
                Intent start = new Intent(this, LocalDnsShieldVpnService.class);
                start.setAction(LocalDnsShieldVpnService.ACTION_START);
                start.putExtra(LocalDnsShieldVpnService.EXTRA_DOMAINS, blocked.toArray(new String[0]));
                startService(start);
                setTileState(true);
                return;
            } catch (Exception ignored) {
                // Fall back to opening MainActivity if ROM restricts service start from QS tile
            }
        }

        // First-time VPN consent dialog must originate from a foreground Activity
        Intent launch = new Intent(this, MainActivity.class);
        launch.setAction(Intent.ACTION_VIEW);
        launch.setData(Uri.parse("checkfirst://action?tab=shield"));
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        launchActivityCompat(launch);
    }

    @SuppressWarnings("deprecation")
    private void launchActivityCompat(Intent launch) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            PendingIntent pi = PendingIntent.getActivity(
                this,
                1088,
                launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            startActivityAndCollapse(pi);
        } else {
            startActivityAndCollapse(launch);
        }
    }

    private void syncTileVisualState() {
        setTileState(LocalDnsShieldVpnService.IS_RUNNING.get());
    }

    private void setTileState(boolean active) {
        Tile tile = getQsTile();
        if (tile == null) return;
        tile.setState(active ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        tile.setLabel("DNS Shield");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            tile.setSubtitle(active ? "On-Device Active" : "Tap to Guard");
        }
        tile.updateTile();
    }
}
