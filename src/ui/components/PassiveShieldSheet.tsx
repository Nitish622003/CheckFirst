import { useEffect, useState, type ChangeEvent } from 'react';
import {
  BellRing,
  Camera,
  ChevronRight,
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
import {
  getConfiguredThreatFeedUrl,
  isEdgeUnshortenerConfigured,
  setCustomThreatFeedUrl,
} from '../../adapters/cloud/edgeThreatClient';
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
import { NativeSwitch } from './NativeSwitch';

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
    feedUrl: '',
  });
  const [feedUrlInput, setFeedUrlInput] = useState(() => getConfiguredThreatFeedUrl() ?? '');

  useEffect(() => {
    if (open) {
      void fetchNativeShieldStatus().then((status) => {
        setNativeStatus(status);
        setFeedUrlInput(status.feedUrl || getConfiguredThreatFeedUrl() || '');
      });
    }
  }, [open]);

  async function handleSaveFeedUrl() {
    try {
      const cleaned = setCustomThreatFeedUrl(feedUrlInput);
      const updated = await configureNativeAutomation({
        feedUrl: cleaned,
        blockedDomains: SEED_THREAT_DOMAINS_LIST,
      });
      setNativeStatus(updated);
      await onRefreshThreatFeed();
      onToast(
        cleaned
          ? 'Saved signed HTTPS threat feed URL for background Android sync.'
          : 'Cleared custom feed URL (using bundled local seed + /threat-feed.json).'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid HTTPS feed URL.');
    }
  }

  if (!open) return null;

  async function handleToggleDns() {
    const next = !nativeStatus.dnsShieldActive;
    const res = await toggleAndroidDnsShield(next, SEED_THREAT_DOMAINS_LIST);
    setNativeStatus((prev) => ({ ...prev, dnsShieldActive: res.active }));
    onToast(res.reason ?? (res.active ? 'On-Device DNS Shield Enabled!' : 'DNS Shield Paused'));
  }

  async function updateNativeFlag(patch: Parameters<typeof configureNativeAutomation>[0], message: string) {
    if (!nativeStatus.isNativeAndroid) {
      onToast('Install the Android APK build to toggle background OS automation.');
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
      style={{ background: 'rgba(0, 0, 0, 0.58)', backdropFilter: 'blur(6px)' }}
    >
      <div className="absolute inset-0" onClick={onClose} />
      <div
        className="relative z-10 w-full sm:max-w-xl max-h-[90vh] overflow-y-auto card-atelier sheet-atelier p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-3.5"
        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
      >
        <div className="sm:hidden flex justify-center -mt-1 pb-0.5">
          <span className="w-10 h-1 rounded-full opacity-35" style={{ backgroundColor: 'var(--text-muted)' }} />
        </div>

        <div className="flex items-start justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-line)' }}>
          <div>
            <div className="mono-tabular text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              Device Shield &amp; Automation
            </div>
            <h2 className="display-serif text-xl sm:text-2xl leading-tight mt-0.5">Android Defense Controls</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="tactile p-2 pill-atelier" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* SIGNED FEED STATUS + 24H SYNC ROW */}
        <div className="surface-subtle p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <ShieldCheck className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">Daily Signed Phishing Feed</div>
                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                  {threatFeedInfo.domains || 12} domains • {threatFeedInfo.verified ? 'Ed25519 Verified' : 'Seed Active'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void onRefreshThreatFeed()}
                className="tactile control-atelier px-2.5 py-1.5 text-[11px] font-semibold flex items-center gap-1"
                style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
              >
                <RefreshCw className="w-3 h-3" /> Sync
              </button>
              <NativeSwitch
                checked={nativeStatus.feedSyncEnabled}
                ariaLabel="Toggle 24h Threat Feed Auto-Sync"
                onChange={() =>
                  void updateNativeFlag(
                    { feedSyncEnabled: !nativeStatus.feedSyncEnabled },
                    !nativeStatus.feedSyncEnabled ? '24h background WorkManager sync enabled.' : '24h background feed sync paused.'
                  )
                }
              />
            </div>
          </div>
          <div className="text-[10px] mono-tabular" style={{ color: 'var(--text-muted)' }}>
            Edge Unshortener: {isEdgeUnshortenerConfigured() ? 'Cloudflare Worker Active' : 'Local Only Mode'}
          </div>
          <div className="flex items-center gap-1.5 pt-1">
            <input
              type="url"
              value={feedUrlInput}
              onChange={(e) => setFeedUrlInput(e.target.value)}
              placeholder="Optional HTTPS signed feed (e.g. https://.../threat-feed.json)"
              className="flex-1 min-w-0 px-2.5 py-1.5 control-atelier text-[11px] mono-tabular outline-none"
              style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
            />
            <button
              type="button"
              onClick={() => void handleSaveFeedUrl()}
              className="tactile control-atelier px-2.5 py-1.5 text-[11px] font-semibold shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              Save
            </button>
          </div>
        </div>

        {/* MATERIAL SETTINGS LIST */}
        <div className="surface-subtle divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
          {/* Row 1: Local DNS Shield */}
          <div className="p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                style={{ backgroundColor: 'var(--bg-card)', color: 'var(--accent)' }}
              >
                <Wifi className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold">On-Device Local DNS Shield</div>
                <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  Dual-stack IPv4+IPv6 loopback VPN blocking scam domains across all apps.
                </p>
              </div>
            </div>
            <NativeSwitch
              checked={nativeStatus.dnsShieldActive}
              ariaLabel="Toggle Local DNS Shield VPN"
              onChange={() => void handleToggleDns()}
            />
          </div>

          {/* Row 2: Link Gatekeeper */}
          <div className="p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <span
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                  style={{ backgroundColor: 'var(--bg-card)', color: 'var(--accent)' }}
                >
                  <Smartphone className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Silent Safe-Link Relay (&lt;5ms)</div>
                  <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                    Strips trackers &amp; opens clean links in Chrome; interrupts scams automatically.
                  </p>
                </div>
              </div>
              <NativeSwitch
                checked={nativeStatus.silentPassEnabled}
                ariaLabel="Toggle Silent Safe Relay"
                onChange={() =>
                  void updateNativeFlag(
                    { silentPassEnabled: !nativeStatus.silentPassEnabled },
                    !nativeStatus.silentPassEnabled
                      ? 'Silent Chrome pass-through enabled for safe links.'
                      : 'Always show CheckFirst inspection card on link taps.'
                  )
                }
              />
            </div>
            <button
              type="button"
              onClick={() => {
                if (nativeStatus.isNativeAndroid) {
                  void openAndroidLinkHandlerSettings();
                } else {
                  onToast('Install the Android APK build (android/) to set CheckFirst as Link Relay.');
                }
              }}
              className="w-full py-1.5 px-3 control-atelier text-[11px] font-semibold flex items-center justify-between"
              style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
            >
              <span>{nativeStatus.isNativeAndroid ? 'Set Default Link Handler in Android Settings' : 'Default Link Handler (Android APK)'}</span>
              <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
            </button>
          </div>

          {/* Row 3: Notification Pre-Scanner */}
          <div className="p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <span
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                  style={{ backgroundColor: 'var(--bg-card)', color: 'var(--accent)' }}
                >
                  <BellRing className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Notification Pre-Scanner</div>
                  <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                    Scans incoming SMS &amp; WhatsApp banners strictly in RAM before you tap.
                  </p>
                </div>
              </div>
              <NativeSwitch
                checked={nativeStatus.notifScannerEnabled}
                ariaLabel="Toggle Notification Pre-Scanner"
                onChange={() =>
                  void updateNativeFlag(
                    { notifScannerEnabled: !nativeStatus.notifScannerEnabled },
                    !nativeStatus.notifScannerEnabled
                      ? 'Notification pre-scanner armed (ensure OS access is granted).'
                      : 'Notification pre-scanner paused.'
                  )
                }
              />
            </div>
            {!nativeStatus.notificationAccessGranted && (
              <button
                type="button"
                onClick={() => {
                  if (nativeStatus.isNativeAndroid) {
                    void openAndroidNotificationListenerSettings();
                  } else {
                    onToast('Available on Android APK under Notification Access.');
                  }
                }}
                className="w-full py-1.5 px-3 control-atelier text-[11px] font-semibold flex items-center justify-between"
                style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
              >
                <span>Grant OS Notification Access</span>
                <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              </button>
            )}
          </div>

          {/* Row 4: Screenshot Auto-Watcher */}
          <div className="p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <span
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                  style={{ backgroundColor: 'var(--bg-card)', color: 'var(--accent)' }}
                >
                  <Camera className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Screenshot Watcher (ML Kit OCR)</div>
                  <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                    Auto-files receipt &amp; ticket screenshots into Vault offline.
                  </p>
                </div>
              </div>
              <NativeSwitch
                checked={nativeStatus.screenshotWatcherEnabled}
                ariaLabel="Toggle Screenshot Watcher"
                onChange={() =>
                  void updateNativeFlag(
                    { screenshotWatcherEnabled: !nativeStatus.screenshotWatcherEnabled },
                    !nativeStatus.screenshotWatcherEnabled
                      ? 'Background screenshot auto-watcher scheduled.'
                      : 'Background screenshot auto-watcher paused.'
                  )
                }
              />
            </div>
            <button
              type="button"
              onClick={() => void onScanScreenshotsNow()}
              className="w-full py-1.5 px-3 control-atelier text-[11px] font-semibold flex items-center justify-center gap-1.5"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Camera className="w-3.5 h-3.5" /> Scan Phone Screenshots Now
            </button>
          </div>

          {/* Row 5: Auto-File */}
          <div className="p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                style={{ backgroundColor: 'var(--bg-card)', color: 'var(--accent)' }}
              >
                <Zap className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold">Auto-File Bills &amp; Deadlines</div>
                <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  Automatically saves verified scans into Vault &amp; Radar (1-tap Undo).
                </p>
              </div>
            </div>
            <NativeSwitch
              checked={autoFileEnabled}
              ariaLabel="Toggle Auto-File Bills and Deadlines"
              onChange={(next) => onToggleAutoFile(next)}
            />
          </div>

          {/* Row 6: Screen Capture Privacy */}
          <div className="p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                style={{ backgroundColor: 'var(--bg-card)', color: 'var(--accent)' }}
              >
                <EyeOff className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold">Screen &amp; Recents Privacy (FLAG_SECURE)</div>
                <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  Blocks Android screenshots, screen recording &amp; app-switcher thumbnails.
                </p>
              </div>
            </div>
            <NativeSwitch
              checked={nativeStatus.flagSecureEnabled}
              ariaLabel="Toggle Screen Capture Privacy"
              onChange={() =>
                void updateNativeFlag(
                  { flagSecureEnabled: !nativeStatus.flagSecureEnabled },
                  !nativeStatus.flagSecureEnabled
                    ? 'Screen Privacy (FLAG_SECURE) Enabled'
                    : 'Screen Privacy paused (screenshots allowed)'
                )
              }
            />
          </div>
        </div>

        {/* APK INSPECTOR TILE */}
        <label
          className="tactile surface-subtle p-3.5 flex items-center justify-between gap-3 cursor-pointer"
          style={{ borderColor: 'var(--danger-border)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
            >
              <FileWarning className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold">Inspect Sideloaded .APK File</div>
              <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                Checks READ_SMS, Accessibility, hidden droppers &amp; signer certs.
              </p>
            </div>
          </div>
          <span
            className="control-atelier px-3 py-1.5 text-xs font-semibold shrink-0"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            Select
          </span>
          <input type="file" accept=".apk,application/vnd.android.package-archive" onChange={handleApkPick} className="hidden" />
        </label>

        <div className="hidden lg:block surface-subtle p-3.5 space-y-1">
          <div className="text-xs font-semibold flex items-center gap-1.5">
            <Chrome className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            Desktop Browser Extension (WhatsApp Web &amp; Gmail)
          </div>
          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Load <code className="mono-tabular">extensions/chrome-shield</code> in Chrome/Edge to auto-badge phishing links &amp; capture receipts in 1 click.
          </p>
        </div>

        <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <GlobeLock className="w-3.5 h-3.5 shrink-0" />
          <span>All scanning, ML Kit OCR, and Notification filtering run 100% on-device.</span>
        </div>
      </div>
    </div>
  );
}
