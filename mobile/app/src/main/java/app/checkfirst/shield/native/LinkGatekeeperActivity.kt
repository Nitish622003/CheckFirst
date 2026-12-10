package app.checkfirst.shield.native

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import app.checkfirst.shield.MainActivity
import java.util.Locale

class LinkGatekeeperActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleIncomingLink(intent)
        finish()
    }

    private fun handleIncomingLink(incoming: Intent?) {
        val data = incoming?.data ?: return
        val rawUrl = data.toString()
        if (rawUrl.isBlank()) return

        if (rawUrl.length <= 4096) {
            val silentPassEnabled = NativeUrlFastGuard.prefs(this)
                .getBoolean(NativeUrlFastGuard.KEY_SILENT_PASS, true)
            val scheme = data.scheme?.lowercase(Locale.US)
            val safeScheme = (scheme == "http" || scheme == "https") && data.userInfo == null
            val verdict = NativeUrlFastGuard.evaluateUrl(this, rawUrl)

            if (silentPassEnabled && safeScheme && !verdict.shouldInterrupt) {
                if (NativeUrlFastGuard.openInExternalBrowser(this, verdict.cleanUrl)) return
            }
        }

        val forward = Intent(this, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            this.data = data
            putExtra(NativeUrlFastGuard.EXTRA_FROM_GATEKEEPER, NativeUrlFastGuard.issueGatekeeperNonce())
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        startActivity(forward)
    }
}
