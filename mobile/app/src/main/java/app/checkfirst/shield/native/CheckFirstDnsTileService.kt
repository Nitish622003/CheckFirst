package app.checkfirst.shield.native

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.annotation.RequiresApi
import app.checkfirst.shield.MainActivity

@RequiresApi(Build.VERSION_CODES.N)
class CheckFirstDnsTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        refreshTile()
    }

    override fun onClick() {
        super.onClick()
        val active = LocalDnsShieldVpnService.IS_RUNNING.get()
        if (active) {
            startService(Intent(this, LocalDnsShieldVpnService::class.java).apply {
                action = LocalDnsShieldVpnService.ACTION_STOP
            })
            refreshTile()
            return
        }

        val prep = runCatching { VpnService.prepare(this) }.getOrNull()
        if (prep == null) {
            val started = runCatching {
                val domains = ArrayList(NativeUrlFastGuard.getBlockedDomains(this))
                androidx.core.content.ContextCompat.startForegroundService(
                    this,
                    Intent(this, LocalDnsShieldVpnService::class.java).apply {
                        action = LocalDnsShieldVpnService.ACTION_START
                        putStringArrayListExtra(LocalDnsShieldVpnService.EXTRA_DOMAINS, domains)
                    },
                )
                true
            }.getOrDefault(false)
            if (!started) openShieldScreen()
        } else {
            openShieldScreen()
        }
        refreshTile()
    }

    private fun openShieldScreen() {
        val intent = Intent(this, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            data = Uri.parse("checkfirst://action?tab=guard")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        if (Build.VERSION.SDK_INT >= 34) {
            val pi = PendingIntent.getActivity(this, 88, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            startActivityAndCollapse(pi)
        } else {
            collapsePreApi34(intent)
        }
    }

    @SuppressLint("StartActivityAndCollapseDeprecated")
    @Suppress("DEPRECATION")
    private fun collapsePreApi34(intent: Intent) {
        startActivityAndCollapse(intent)
    }

    private fun refreshTile() {
        val tile = qsTile ?: return
        val active = LocalDnsShieldVpnService.IS_RUNNING.get()
        tile.state = if (active) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.label = "DNS Shield"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            tile.subtitle = if (active) "On-Device Active" else "Tap to Guard"
        }
        tile.updateTile()
    }
}
