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
import { Portal } from './Portal';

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
      onToast(cleaned ? 'Custom threat feed saved.' : 'Using default threat feed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid HTTPS feed URL.');
    }
  }

  if (!open) return null;

  async function handleToggleDns() {
    const next = !nativeStatus.dnsShieldActive;
    const res = await toggleAndroidDnsShield(next, SEED_THREAT_DOMAINS_LIST);
    setNativeStatus((prev) => ({ ...prev, dnsShieldActive: res.active }));
    onToast(res.reason ?? (res.active ? 'DNS Shield On' : 'DNS Shield Off'));
  }

  async function updateNativeFlag(patch: Parameters<typeof configureNativeAutomation>[0], message: string) {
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
    <Portal onClose={onClose}>
      <div
        className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)' }}
      >
        <div className="absolute inset-0" onClick={onClose} />
        <div
          className="relative z-10 w-full sm:max-w-xl max-h-[88dvh] overflow-y-auto overscroll-contain card-atelier sheet-atelier p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-3.5"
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
                <div className="text-xs font-semibold">DNS Scam Blocker</div>
                <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  Blocks scam &amp; phishing sites
                </p>
              </div>
            </div>
            <NativeSwitch
              checked={nativeStatus.dnsShieldActive}
              ariaLabel="Toggle DNS Scam Blocker"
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
                  <div className="text-xs font-semibold">Safe-Link Relay</div>
                  <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                    Opens safe links; blocks traps
                  </p>
                </div>
              </div>
              <NativeSwitch
                checked={nativeStatus.silentPassEnabled}
                ariaLabel="Toggle Safe-Link Relay"
                onChange={() =>
                  void updateNativeFlag(
                    { silentPassEnabled: !nativeStatus.silentPassEnabled },
                    !nativeStatus.silentPassEnabled ? 'Safe-Link Relay On' : 'Manual link review On'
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
                  onToast('Set default app inside the Android APK');
                }
              }}
              className="w-full py-1.5 px-3 control-atelier text-[11px] font-semibold flex items-center justify-between"
              style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
            >
              <span>{nativeStatus.isNativeAndroid ? 'Default Link App · Active' : 'Set Default Link App'}</span>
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
                <div className="text-xs font-semibold">Notification Guard</div>
                <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  Checks alerts privately on device
                </p>
              </div>
            </div>
            <NativeSwitch
              checked={nativeStatus.notifScannerEnabled}
              ariaLabel="Toggle Notification Guard"
              onChange={() =>
                void updateNativeFlag(
                  { notifScannerEnabled: !nativeStatus.notifScannerEnabled },
                  !nativeStatus.notifScannerEnabled ? 'Notification Guard On' : 'Notification Guard Off'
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
                  onToast('Allow Notification Access inside Android APK');
                }
              }}
              className="w-full py-1.5 px-3 control-atelier text-[11px] font-semibold flex items-center justify-between"
              style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
            >
              <span>Allow Notification Access</span>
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
                <div className="text-xs font-semibold">Screenshot Auto-Scan</div>
                <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  Saves bills &amp; tickets from photos
                </p>
              </div>
            </div>
            <NativeSwitch
              checked={nativeStatus.screenshotWatcherEnabled}
              ariaLabel="Toggle Screenshot Auto-Scan"
              onChange={() =>
                void updateNativeFlag(
                  { screenshotWatcherEnabled: !nativeStatus.screenshotWatcherEnabled },
                  !nativeStatus.screenshotWatcherEnabled ? 'Screenshot Auto-Scan On' : 'Screenshot Auto-Scan Off'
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
            <Camera className="w-3.5 h-3.5" /> Scan Screenshots Now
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
              <div className="text-xs font-semibold">Auto-Save Bills &amp; Dates</div>
              <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                Files receipts &amp; trials to Vault
              </p>
            </div>
          </div>
          <NativeSwitch
            checked={autoFileEnabled}
            ariaLabel="Toggle Auto-Save Bills and Dates"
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
              <div className="text-xs font-semibold">Screen Privacy Lock</div>
              <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                Hides screen in recent apps
              </p>
            </div>
          </div>
          <NativeSwitch
            checked={nativeStatus.flagSecureEnabled}
            ariaLabel="Toggle Screen Privacy Lock"
            onChange={() =>
              void updateNativeFlag(
                { flagSecureEnabled: !nativeStatus.flagSecureEnabled },
                !nativeStatus.flagSecureEnabled ? 'Screen Privacy On' : 'Screen Privacy Off'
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
            <div className="text-xs font-semibold">APK Safety Inspector</div>
            <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
              Checks .APK installers for risky access
            </p>
          </div>
        </div>
        <span
          className="control-atelier px-3 py-1.5 text-xs font-semibold shrink-0"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          Scan
        </span>
        <input type="file" accept=".apk,application/vnd.android.package-archive" onChange={handleApkPick} className="hidden" />
      </label>

      <div className="hidden lg:block surface-subtle p-3.5 space-y-1">
        <div className="text-xs font-semibold flex items-center gap-1.5">
          <Chrome className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          Browser Shield Extension
        </div>
        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          Guards links &amp; bills on WhatsApp Web and Gmail
        </p>
      </div>

      <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        <GlobeLock className="w-3.5 h-3.5 shrink-0" />
        <span>All scans &amp; AI run 100% offline on device</span>
      </div>
      </div>
      </div>
    </Portal>
  );
}
