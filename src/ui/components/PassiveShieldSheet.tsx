import { useEffect, useState, type ChangeEvent } from 'react';
import {
  BellRing,
  Camera,
  Chrome,
  EyeOff,
  FileWarning,
  GlobeLock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { isEdgeUnshortenerConfigured } from '../../adapters/cloud/edgeThreatClient';
import { SEED_THREAT_DOMAINS_LIST } from '../../core/engines/threatSeedList';
import {
  configureNativeAutomation,
  fetchNativeShieldStatus,
  isNativeAndroidApp,
  openAndroidLinkHandlerSettings,
  openAndroidNotificationListenerSettings,
  toggleAndroidDnsShield,
  type ShieldStatusNative,
} from '../../platform/nativeShieldBridge';

interface PassiveShieldSheetProps {
  open: boolean;
  threatFeedInfo: { loaded: boolean; domains: number; verified: boolean };
  autoFileEnabled: boolean;
  onToggleAutoFile: (next: boolean) => void;
  onScanScreenshotsNow: () => Promise<void>;
  onApkSelected: (file: File) => Promise<void>;
  onRefreshThreatFeed: () => Promise<void>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function PassiveShieldSheet({
  open,
  threatFeedInfo,
  autoFileEnabled,
  onToggleAutoFile,
  onScanScreenshotsNow,
  onApkSelected,
  onRefreshThreatFeed,
  onClose,
  onToast,
}: PassiveShieldSheetProps) {
  const [nativeStatus, setNativeStatus] = useState<ShieldStatusNative>({
    isNativeAndroid: isNativeAndroidApp(),
    dnsShieldActive: false,
    isDefaultBrowserRole: false,
    silentPassEnabled: true,
    notifScannerEnabled: false,
    notificationAccessGranted: false,
    screenshotWatcherEnabled: false,
    mediaPermissionGranted: false,
    feedSyncEnabled: true,
    flagSecureEnabled: true,
  });

  useEffect(() => {
    if (open) {
      void fetchNativeShieldStatus().then(setNativeStatus);
    }
  }, [open]);

  if (!open) return null;

  async function handleToggleDns() {
    const next = !nativeStatus.dnsShieldActive;
    const res = await toggleAndroidDnsShield(next, SEED_THREAT_DOMAINS_LIST);
    setNativeStatus((prev) => ({ ...prev, dnsShieldActive: res.active }));
    onToast(res.reason ?? (res.active ? 'On-Device DNS Shield Enabled!' : 'DNS Shield Paused'));
  }

  async function updateNativeFlag(patch: Parameters<typeof configureNativeAutomation>[0], message: string) {
    if (!nativeStatus.isNativeAndroid) {
      onToast('Install the Android APK build to enable background OS automation.');
      return;
    }
    const updated = await configureNativeAutomation(patch);
    setNativeStatus(updated);
    onToast(message);
  }

  async function handleApkPick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    onClose();
    await onApkSelected(f);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ background: 'rgba(0, 0, 0, 0.62)', backdropFilter: 'blur(6px)' }}
    >
      <div className="absolute inset-0" onClick={onClose} />
      <div
        className="relative z-10 w-full sm:max-w-xl max-h-[90vh] overflow-y-auto card-atelier sheet-atelier p-5 sm:p-6 space-y-4"
        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
      >
        <div className="sm:hidden flex justify-center -mt-1 pb-1">
          <span className="w-10 h-1 rounded-full opacity-40" style={{ backgroundColor: 'var(--text-muted)' }} />
        </div>

        <div className="flex items-start justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-line)' }}>
          <div>
            <div className="mono-tabular text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              Zero-Manual Protection &amp; Automation
            </div>
            <h2 className="display-serif text-2xl leading-tight mt-0.5">Passive Link, Notification &amp; Receipt Shield</h2>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Eliminates copy-paste and manual uploads: safe links pass invisibly, threats pause cleanly, and receipts auto-file.
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="tactile p-2 pill-atelier" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 1. SIGNED BLOOM THREAT FEED & AUTO-SYNC */}
        <div className="surface-subtle p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              Signed Offline Phishing Feed (Ed25519)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() =>
                  void updateNativeFlag(
                    { feedSyncEnabled: !nativeStatus.feedSyncEnabled },
                    !nativeStatus.feedSyncEnabled ? '24h background WorkManager sync enabled.' : '24h background feed sync paused.'
                  )
                }
                className="tactile control-atelier px-2.5 py-1 text-[11px] font-semibold"
                style={{
                  backgroundColor: nativeStatus.feedSyncEnabled ? 'var(--safe-bg)' : 'var(--bg-card)',
                  color: nativeStatus.feedSyncEnabled ? 'var(--safe-fg)' : 'var(--text-main)',
                  border: 'var(--border-w) solid var(--border-line)',
                }}
              >
                24h Auto-Sync: {nativeStatus.feedSyncEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => void onRefreshThreatFeed()}
                className="tactile control-atelier px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1"
                style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
              >
                <RefreshCw className="w-3 h-3" /> Sync
              </button>
            </div>
          </div>
          <div className="text-[11px] flex flex-wrap gap-3" style={{ color: 'var(--text-muted)' }}>
            <span>
              Domains: <strong style={{ color: 'var(--text-main)' }}>{threatFeedInfo.domains || 12}</strong>
            </span>
            <span>
              Signature: <strong style={{ color: 'var(--safe-fg)' }}>{threatFeedInfo.verified ? 'Ed25519 Verified' : 'Seed Active'}</strong>
            </span>
            <span>
              Edge Unshortener:{' '}
              <strong style={{ color: 'var(--text-main)' }}>{isEdgeUnshortenerConfigured() ? 'Cloudflare Worker Active' : 'Local Mode'}</strong>
            </span>
          </div>
        </div>

        {/* 2. HEADLESS LINK RELAY + DNS SHIELD */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="surface-subtle p-3.5 space-y-2.5 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Smartphone className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                Headless Link Gatekeeper
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Checks links in &lt;5ms without rendering UI: clean HTTPS passes straight to Chrome (trackers stripped), scams halt.
              </p>
            </div>
            <div className="space-y-1.5">
              <button
                onClick={() =>
                  void updateNativeFlag(
                    { silentPassEnabled: !nativeStatus.silentPassEnabled },
                    !nativeStatus.silentPassEnabled
                      ? 'Silent Chrome pass-through enabled for safe links.'
                      : 'Always show CheckFirst inspection card on link taps.'
                  )
                }
                className="tactile control-atelier w-full py-1.5 px-3 text-[11px] font-semibold"
                style={{
                  backgroundColor: nativeStatus.silentPassEnabled ? 'var(--safe-bg)' : 'var(--bg-card)',
                  color: nativeStatus.silentPassEnabled ? 'var(--safe-fg)' : 'var(--text-main)',
                  border: 'var(--border-w) solid var(--border-line)',
                }}
              >
                Silent Safe Relay: {nativeStatus.silentPassEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => {
                  if (nativeStatus.isNativeAndroid) {
                    void openAndroidLinkHandlerSettings();
                  } else {
                    onToast('Install the Android APK build (android/) to set CheckFirst as Link Relay.');
                  }
                }}
                className="tactile control-atelier w-full py-2 px-3 text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {nativeStatus.isNativeAndroid ? 'Set Default Link Handler' : 'Android APK Feature'}
              </button>
            </div>
          </div>

          <div className="surface-subtle p-3.5 space-y-2.5 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Wifi className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                On-Device Local DNS Shield
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Local Android VpnService checks only DNS lookups on-device—blocking scam domains across WhatsApp, Chrome &amp; SMS.
              </p>
            </div>
            <button
              onClick={() => void handleToggleDns()}
              className="tactile control-atelier w-full py-2 px-3 text-xs font-semibold"
              style={{
                backgroundColor: nativeStatus.dnsShieldActive ? 'var(--safe-bg)' : 'var(--bg-card)',
                color: nativeStatus.dnsShieldActive ? 'var(--safe-fg)' : 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            >
              {nativeStatus.dnsShieldActive ? 'DNS Shield: ON' : 'Enable Local DNS Shield'}
            </button>
          </div>
        </div>

        {/* 3. ZERO-TAP NOTIFICATION PRE-SCANNER & SCREENSHOT AUTO-WATCHER */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="surface-subtle p-3.5 space-y-2 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <BellRing className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                Notification Pre-Scanner
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Opt-in only: reads SMS/WhatsApp banners in local RAM to warn before you open a phishing chat or APK lure. Zero data leaves phone.
              </p>
            </div>
            <div className="space-y-1.5">
              <button
                onClick={() =>
                  void updateNativeFlag(
                    { notifScannerEnabled: !nativeStatus.notifScannerEnabled },
                    !nativeStatus.notifScannerEnabled
                      ? 'Notification pre-scanner armed (ensure OS access is granted).'
                      : 'Notification pre-scanner paused.'
                  )
                }
                className="tactile control-atelier w-full py-1.5 px-3 text-[11px] font-semibold"
                style={{
                  backgroundColor: nativeStatus.notifScannerEnabled ? 'var(--safe-bg)' : 'var(--bg-card)',
                  color: nativeStatus.notifScannerEnabled ? 'var(--safe-fg)' : 'var(--text-main)',
                  border: 'var(--border-w) solid var(--border-line)',
                }}
              >
                Pre-Scanner: {nativeStatus.notifScannerEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => {
                  if (nativeStatus.isNativeAndroid) {
                    void openAndroidNotificationListenerSettings();
                  } else {
                    onToast('Available on Android APK under Notification Access.');
                  }
                }}
                className="tactile control-atelier w-full py-1.5 px-3 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
              >
                {nativeStatus.notificationAccessGranted ? 'OS Access: Granted' : 'Grant Notification Access'}
              </button>
            </div>
          </div>

          <div className="surface-subtle p-3.5 space-y-2 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Camera className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                Screenshot Watcher (ML Kit)
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Automatically runs offline Google ML Kit OCR on new receipt/ticket screenshots and files bills &amp; deadlines into Vault + Radar.
              </p>
            </div>
            <div className="space-y-1.5">
              <button
                onClick={() =>
                  void updateNativeFlag(
                    { screenshotWatcherEnabled: !nativeStatus.screenshotWatcherEnabled },
                    !nativeStatus.screenshotWatcherEnabled
                      ? 'Background screenshot auto-watcher scheduled.'
                      : 'Background screenshot auto-watcher paused.'
                  )
                }
                className="tactile control-atelier w-full py-1.5 px-3 text-[11px] font-semibold"
                style={{
                  backgroundColor: nativeStatus.screenshotWatcherEnabled ? 'var(--safe-bg)' : 'var(--bg-card)',
                  color: nativeStatus.screenshotWatcherEnabled ? 'var(--safe-fg)' : 'var(--text-main)',
                  border: 'var(--border-w) solid var(--border-line)',
                }}
              >
                Auto-Watcher: {nativeStatus.screenshotWatcherEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => void onScanScreenshotsNow()}
                className="tactile control-atelier w-full py-1.5 px-3 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                Scan Screenshots Now
              </button>
            </div>
          </div>
        </div>

        {/* 4. AUTO-FILING ON SCAN & WHATSAPP .APK GUARD */}
        <div className="surface-subtle p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0 flex-1">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <Zap className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              Auto-File Bills &amp; Track Deadlines on Scan
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Skips manual "Save Vault" &amp; "Track" clicks whenever you scan a receipt, PDF, or ticket (1-tap Undo shown).
            </p>
          </div>
          <button
            onClick={() => onToggleAutoFile(!autoFileEnabled)}
            className="tactile control-atelier px-3 py-1.5 text-xs font-semibold shrink-0"
            style={{
              backgroundColor: autoFileEnabled ? 'var(--safe-bg)' : 'var(--bg-card)',
              color: autoFileEnabled ? 'var(--safe-fg)' : 'var(--text-main)',
              border: 'var(--border-w) solid var(--border-line)',
            }}
          >
            Auto-File: {autoFileEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="surface-subtle p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0 flex-1">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <EyeOff className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              Screen Capture &amp; Recents Privacy (FLAG_SECURE)
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Blocks Android screenshots, screen-recording apps, and recents preview thumbnails while viewing Vault documents.
            </p>
          </div>
          <button
            onClick={() =>
              void updateNativeFlag(
                { flagSecureEnabled: !nativeStatus.flagSecureEnabled },
                !nativeStatus.flagSecureEnabled
                  ? 'Screen Privacy (FLAG_SECURE) Enabled'
                  : 'Screen Privacy paused (screenshots allowed)'
              )
            }
            className="tactile control-atelier px-3 py-1.5 text-xs font-semibold shrink-0"
            style={{
              backgroundColor: nativeStatus.flagSecureEnabled ? 'var(--safe-bg)' : 'var(--bg-card)',
              color: nativeStatus.flagSecureEnabled ? 'var(--safe-fg)' : 'var(--text-main)',
              border: 'var(--border-w) solid var(--border-line)',
            }}
          >
            Screen Lock: {nativeStatus.flagSecureEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="surface-subtle p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <FileWarning className="w-4 h-4" style={{ color: 'var(--danger-fg)' }} />
              WhatsApp .apk Malware Inspector
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Inspects any <code>.apk</code> before installation for OTP-stealing <code>READ_SMS</code> or remote <code>Accessibility</code> permissions.
            </p>
          </div>
          <label
            className="tactile control-atelier px-3.5 py-2 text-xs font-semibold shrink-0 cursor-pointer text-center"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            Inspect .apk File
            <input type="file" accept=".apk,application/vnd.android.package-archive" onChange={handleApkPick} className="hidden" />
          </label>
        </div>

        {/* 5. DESKTOP CHROME / EDGE EXTENSION */}
        <div className="surface-subtle p-3.5 space-y-1.5">
          <div className="text-xs font-semibold flex items-center gap-1.5">
            <Chrome className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            Desktop Browser Extension (WhatsApp Web &amp; Gmail)
          </div>
          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Load <code className="mono-tabular">extensions/chrome-shield</code> in Chrome/Edge (<code>chrome://extensions</code> &rarr; Developer Mode &rarr; Load unpacked) to auto-badge phishing links &amp; capture receipts/trials in 1 click.
          </p>
        </div>

        <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <GlobeLock className="w-3.5 h-3.5 shrink-0" />
          <span>All scanning, ML Kit OCR, and Notification filtering run 100% on-device with explicit opt-in controls.</span>
        </div>
      </div>
    </div>
  );
}
