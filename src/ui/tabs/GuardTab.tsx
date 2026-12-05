import { useEffect, useState, type ChangeEvent } from 'react';
import {
  BellRing,
  Camera,
  ChevronRight,
  Chrome,
  Cpu,
  EyeOff,
  FileWarning,
  GlobeLock,
  RefreshCw,
  Shield,
  ShieldCheck,
  Smartphone,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  getConfiguredThreatFeedUrl,
  isEdgeUnshortenerConfigured,
  setCustomThreatFeedUrl,
} from '../../adapters/cloud/edgeThreatClient';
import type { NeuralStatus } from '../../core/domain/types';
import { SEED_THREAT_DOMAINS_LIST } from '../../core/engines/threatSeedList';
import {
  configureNativeAutomation,
  fetchNativeShieldStatus,
  isNativeAndroidApp,
  openAndroidLinkHandlerSettings,
  openAndroidNotificationListenerSettings,
  toggleAndroidDnsShield,
  triggerHaptic,
  type ShieldStatusNative,
} from '../../platform/nativeShieldBridge';
import { NativeSwitch } from '../components/NativeSwitch';

interface GuardTabProps {
  threatFeedInfo: { loaded: boolean; domains: number; verified: boolean };
  neuralStatus: NeuralStatus;
  autoFileEnabled: boolean;
  onToggleAutoFile: (next: boolean) => void;
  onScanScreenshotsNow: () => Promise<void>;
  onApkSelected: (file: File) => Promise<void>;
  onRefreshThreatFeed: () => Promise<void>;
  onOpenPermissions: () => void;
  onToast: (msg: string) => void;
}

export function GuardTab({
  threatFeedInfo,
  neuralStatus,
  autoFileEnabled,
  onToggleAutoFile,
  onScanScreenshotsNow,
  onApkSelected,
  onRefreshThreatFeed,
  onOpenPermissions,
  onToast,
}: GuardTabProps) {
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
    void fetchNativeShieldStatus().then((status) => {
      setNativeStatus(status);
      setFeedUrlInput(status.feedUrl || getConfiguredThreatFeedUrl() || '');
    });
  }, []);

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
    await onApkSelected(f);
  }

  return (
    <div className="space-y-4">
      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-3 lg:pb-3 lg:border-b" style={{ borderColor: 'var(--border-line)' }}>
        <div>
          <div className="hidden lg:block mono-tabular text-[11px] uppercase tracking-widest" style={{ color: 'var(--accent)' }}>
            03 / Active &amp; Passive Defense
          </div>
          <h1 className="display-serif text-2xl lg:text-4xl leading-tight mt-0.5">Device Guard</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(6);
              onOpenPermissions();
            }}
            className="tactile surface-subtle px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5"
          >
            <Shield className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            Permissions
          </button>
        </div>
      </div>

      {/* COMPACT LIVE STATUS TILES */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        <div className="card-atelier p-3 rounded-2xl">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Phishing Blocklist</div>
          <div className="mono-tabular text-base font-bold mt-0.5">{threatFeedInfo.domains || 12} domains</div>
          <div className="text-[11px] font-semibold mt-0.5" style={{ color: 'var(--safe-fg)' }}>
            {threatFeedInfo.verified ? 'Ed25519 Verified' : 'Seed Active'}
          </div>
        </div>

        <div className="card-atelier p-3 rounded-2xl">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>DNS VPN Shield</div>
          <div
            className="mono-tabular text-base font-bold mt-0.5"
            style={{ color: nativeStatus.dnsShieldActive ? 'var(--safe-fg)' : 'var(--text-main)' }}
          >
            {nativeStatus.dnsShieldActive ? 'Active' : 'Standby'}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {nativeStatus.isNativeAndroid ? 'On-Device VPN' : 'Android APK'}
          </div>
        </div>

        <div className="card-atelier p-3 rounded-2xl col-span-2 sm:col-span-1">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Offline Neural AI</div>
          <div className="mono-tabular text-base font-bold mt-0.5 flex items-center gap-1.5">
            <Cpu className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <span>
              {neuralStatus.state === 'ready'
                ? 'Active'
                : neuralStatus.state === 'error'
                  ? 'Fallback'
                  : `${neuralStatus.progressPct || 15}%`}
            </span>
          </div>
          <div className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
            {neuralStatus.modelName}
          </div>
        </div>
      </div>

      {/* SIGNED FEED & CUSTOM URL */}
      <div className="card-atelier p-4 rounded-2xl space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <ShieldCheck className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">Daily Signed Threat Feed</div>
              <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                Edge Unshortener: {isEdgeUnshortenerConfigured() ? 'Cloudflare Worker' : 'Local Only'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onRefreshThreatFeed()}
              className="tactile control-atelier px-2.5 py-1.5 text-[11px] font-semibold flex items-center gap-1"
              style={{ backgroundColor: 'var(--bg-subtle)', border: 'var(--border-w) solid var(--border-line)' }}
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

        <div className="flex items-center gap-1.5">
          <input
            type="url"
            value={feedUrlInput}
            onChange={(e) => setFeedUrlInput(e.target.value)}
            placeholder="Optional signed HTTPS feed URL"
            className="flex-1 min-w-0 px-3 py-2 surface-subtle control-atelier text-[11px] mono-tabular outline-none"
          />
          <button
            type="button"
            onClick={() => void handleSaveFeedUrl()}
            className="tactile control-atelier px-3 py-2 text-[11px] font-semibold shrink-0"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            Save
          </button>
        </div>
      </div>

      {/* PROTECTION TOGGLES LIST */}
      <div className="card-atelier rounded-2xl divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
        <div className="p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 surface-subtle" style={{ color: 'var(--accent)' }}>
              <Wifi className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold">On-Device DNS Shield</div>
              <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>Blocks scam domains across all apps</p>
            </div>
          </div>
          <NativeSwitch
            checked={nativeStatus.dnsShieldActive}
            ariaLabel="Toggle Local DNS Shield VPN"
            onChange={() => void handleToggleDns()}
          />
        </div>

        <div className="p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 surface-subtle" style={{ color: 'var(--accent)' }}>
                <Smartphone className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold">Silent Safe-Link Relay</div>
                <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>Opens clean links; halts traps</p>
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
            className="w-full py-2 px-3 surface-subtle control-atelier text-[11px] font-semibold flex items-center justify-between"
          >
            <span>{nativeStatus.isDefaultBrowserRole ? 'Default Link Handler Active' : 'Set Default Link Handler in Android'}</span>
            <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
          </button>
        </div>

        <div className="p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 surface-subtle" style={{ color: 'var(--accent)' }}>
                <BellRing className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold">Notification Pre-Scanner</div>
                <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>Scans incoming alerts locally in RAM</p>
              </div>
            </div>
            <NativeSwitch
              checked={nativeStatus.notifScannerEnabled}
              ariaLabel="Toggle Notification Pre-Scanner"
              onChange={() =>
                void updateNativeFlag(
                  { notifScannerEnabled: !nativeStatus.notifScannerEnabled },
                  !nativeStatus.notifScannerEnabled
                    ? 'Notification pre-scanner armed.'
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
              className="w-full py-2 px-3 surface-subtle control-atelier text-[11px] font-semibold flex items-center justify-between"
            >
              <span>Grant OS Notification Access</span>
              <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
            </button>
          )}
        </div>

        <div className="p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 surface-subtle" style={{ color: 'var(--accent)' }}>
                <Camera className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold">Screenshot Watcher</div>
                <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>Auto-captures bills &amp; tickets</p>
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
            className="w-full py-2 px-3 control-atelier text-[11px] font-semibold flex items-center justify-center gap-1.5"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Camera className="w-3.5 h-3.5" /> Scan Phone Screenshots Now
          </button>
        </div>

        <div className="p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 surface-subtle" style={{ color: 'var(--accent)' }}>
              <Zap className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold">Auto-File Bills &amp; Deadlines</div>
              <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>Saves receipts &amp; trials to Library</p>
            </div>
          </div>
          <NativeSwitch
            checked={autoFileEnabled}
            ariaLabel="Toggle Auto-File Bills and Deadlines"
            onChange={(next) => onToggleAutoFile(next)}
          />
        </div>

        <div className="p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 surface-subtle" style={{ color: 'var(--accent)' }}>
              <EyeOff className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold">Screen Privacy Lock</div>
              <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>Blocks screenshots &amp; app thumbnails</p>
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

      {/* APK INSPECTOR */}
      <label
        className="tactile card-atelier p-4 rounded-2xl flex items-center justify-between gap-3 cursor-pointer"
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
              Checks READ_SMS, Accessibility, hidden droppers &amp; certs
            </p>
          </div>
        </div>
        <span
          className="control-atelier px-3 py-1.5 text-xs font-semibold shrink-0"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          Inspect
        </span>
        <input type="file" accept=".apk,application/vnd.android.package-archive" onChange={handleApkPick} className="hidden" />
      </label>

      <div className="hidden lg:flex items-center justify-between gap-3 card-atelier p-4 rounded-2xl">
        <div className="flex items-center gap-2.5 min-w-0">
          <Chrome className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <div className="min-w-0">
            <div className="text-xs font-semibold">Desktop Browser Extension (WhatsApp Web &amp; Gmail)</div>
            <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
              Load <code className="mono-tabular">extensions/chrome-shield</code> in Chrome/Edge to guard web links &amp; bills.
            </p>
          </div>
        </div>
        <GlobeLock className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
      </div>
    </div>
  );
}
