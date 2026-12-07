import { useEffect, useState, type ChangeEvent } from 'react';
import {
  BellRing,
  Camera,
  CheckCircle2,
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
  X,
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
  addUserTrustRule,
  getEffectiveBlockedDomains,
  getUserTrustLists,
  removeUserTrustRule,
  type TrustRuleKind,
  type UserTrustLists,
} from '../../core/engines/userTrustList';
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
import { BlocklistModal } from '../components/BlocklistModal';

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
  const [trustLists, setTrustLists] = useState<UserTrustLists>(() => getUserTrustLists());
  const [ruleInput, setRuleInput] = useState('');
  const [ruleKind, setRuleKind] = useState<TrustRuleKind>('block');
  const [blocklistModalOpen, setBlocklistModalOpen] = useState(false);
  const [setupDismissed, setSetupDismissed] = useState(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('checkfirst_shield_setup_dismissed') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    void fetchNativeShieldStatus().then((status) => {
      setNativeStatus(status);
      setFeedUrlInput(status.feedUrl || getConfiguredThreatFeedUrl() || '');
    });
  }, []);

  async function syncNativeBlockedList() {
    const merged = getEffectiveBlockedDomains(SEED_THREAT_DOMAINS_LIST);
    const updated = await configureNativeAutomation({ blockedDomains: merged });
    setNativeStatus(updated);
  }

  function handleAddTrustRule() {
    const res = addUserTrustRule(ruleInput, ruleKind);
    if (!res.ok) {
      onToast('Enter a valid domain (e.g. site.com) or UPI ID (name@bank).');
      return;
    }
    setTrustLists(res.lists);
    setRuleInput('');
    void syncNativeBlockedList();
    onToast(ruleKind === 'allow' ? `Added "${res.key}" to Trusted allowlist.` : `Blocked "${res.key}" in local Guard.`);
  }

  function handleRemoveTrustRule(key: string, kind: TrustRuleKind) {
    const updatedLists = removeUserTrustRule(key, kind);
    setTrustLists(updatedLists);
    void syncNativeBlockedList();
    onToast(`Removed "${key}" from ${kind === 'allow' ? 'Allowlist' : 'Blocklist'}.`);
  }

  function handleTrustSeedDomain(domain: string) {
    const res = addUserTrustRule(domain, 'allow');
    if (!res.ok) return;
    setTrustLists(res.lists);
    void syncNativeBlockedList();
    onToast(`Unblocked "${res.key}" (added to Trusted allowlist).`);
  }

  async function handleSaveFeedUrl() {
    try {
      const cleaned = setCustomThreatFeedUrl(feedUrlInput);
      const merged = getEffectiveBlockedDomains(SEED_THREAT_DOMAINS_LIST);
      const updated = await configureNativeAutomation({
        feedUrl: cleaned,
        blockedDomains: merged,
      });
      setNativeStatus(updated);
      await onRefreshThreatFeed();
      onToast(cleaned ? 'Custom threat feed saved.' : 'Using default threat feed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid HTTPS feed URL.');
    }
  }

  async function handleToggleDns() {
    const next = !nativeStatus.dnsShieldActive;
    const merged = getEffectiveBlockedDomains(SEED_THREAT_DOMAINS_LIST);
    const res = await toggleAndroidDnsShield(next, merged);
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
    await onApkSelected(f);
  }

  return (
    <div className="space-y-4">
      {/* CLEAN CONSUMER HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-bold tracking-tight">Device Protection</h1>
          <p className="text-xs lg:text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Live link blocking, alert checks &amp; privacy locks
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            onOpenPermissions();
          }}
          className="tactile surface-subtle px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 shrink-0"
        >
          <Shield className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          Permissions
        </button>
      </div>

      {/* GUIDED 3-STEP PROTECTION SETUP */}
      {!setupDismissed &&
        !(
          nativeStatus.isDefaultBrowserRole &&
          nativeStatus.notificationAccessGranted &&
          nativeStatus.dnsShieldActive
        ) && (() => {
          const steps = [
            {
              done: nativeStatus.isDefaultBrowserRole,
              label: 'Set Default Link App',
              onClick: () =>
                nativeStatus.isNativeAndroid
                  ? void openAndroidLinkHandlerSettings()
                  : onToast('Available in Android APK settings'),
            },
            {
              done: nativeStatus.notificationAccessGranted,
              label: 'Allow Alert Guard',
              onClick: () =>
                nativeStatus.isNativeAndroid
                  ? void openAndroidNotificationListenerSettings()
                  : onToast('Available in Android Notification Access'),
            },
            {
              done: nativeStatus.dnsShieldActive,
              label: 'Enable DNS Shield',
              onClick: () => void handleToggleDns(),
            },
          ];
          const doneCount = steps.filter((s) => s.done).length;
          return (
            <div className="card-atelier p-4 rounded-2xl space-y-3" style={{ borderColor: 'var(--accent-soft)' }}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                  <span className="text-xs font-bold">Protection Setup · {doneCount}/3</span>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss setup checklist"
                  onClick={() => {
                    setSetupDismissed(true);
                    try {
                      localStorage.setItem('checkfirst_shield_setup_dismissed', '1');
                    } catch {
                      // Ignore
                    }
                  }}
                  className="p-1 rounded-full surface-subtle"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {steps.map((step, i) => (
                  <button
                    key={step.label}
                    type="button"
                    onClick={step.onClick}
                    className="tactile surface-subtle px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left text-xs font-semibold"
                    style={
                      step.done
                        ? { backgroundColor: 'var(--safe-bg)', color: 'var(--safe-fg)', borderColor: 'var(--safe-border)' }
                        : undefined
                    }
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ opacity: step.done ? 1 : 0.35 }} />
                      <span className="truncate">{i + 1}. {step.label}</span>
                    </span>
                    {!step.done && <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

      {/* INTERACTIVE 3-COL CONTROL STRIP */}
      {(() => {
        const allowSet = new Set(trustLists.allowlist);
        const activeSeeds = SEED_THREAT_DOMAINS_LIST.filter((d) => !allowSet.has(d)).length;
        const blocklistCount =
          (threatFeedInfo.verified && threatFeedInfo.domains > 0 ? threatFeedInfo.domains : activeSeeds) +
          trustLists.blocklist.length;
        return (
          <div className="card-atelier grid grid-cols-3 divide-x overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                setBlocklistModalOpen(true);
              }}
              aria-label="Manage Guard Blocklist"
              className="tactile p-3.5 min-w-0 text-left flex flex-col justify-between gap-1.5 hover:bg-black/5"
            >
              <div className="flex items-center justify-between gap-1 w-full h-4">
                <span className="text-[11px] font-medium leading-none" style={{ color: 'var(--text-muted)' }}>Blocklist</span>
                <ChevronRight className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
              </div>
              <div className="h-7 flex items-center text-base sm:text-lg font-bold leading-none tabular">
                {blocklistCount} Sites
              </div>
              <div className="h-4 flex items-center gap-1.5 text-[11px] font-semibold leading-none" style={{ color: 'var(--safe-fg)' }}>
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: 'var(--safe-fg)' }} />
                <span>{threatFeedInfo.verified ? 'Verified' : 'Manage'}</span>
              </div>
            </button>

        <button
          type="button"
          role="switch"
          aria-checked={nativeStatus.dnsShieldActive}
          aria-label="Toggle DNS Shield"
          onClick={() => {
            triggerHaptic(8);
            void handleToggleDns();
          }}
          className="tactile p-3.5 min-w-0 text-left flex flex-col justify-between gap-1.5"
          style={nativeStatus.dnsShieldActive ? { backgroundColor: 'var(--safe-bg)' } : undefined}
        >
          <div className="flex items-center justify-between gap-1 w-full h-4">
            <span className="text-[11px] font-medium leading-none" style={{ color: 'var(--text-muted)' }}>DNS Shield</span>
            <span
              className="w-7 h-4 rounded-full p-0.5 flex items-center transition-colors shrink-0"
              style={{
                backgroundColor: nativeStatus.dnsShieldActive ? 'var(--safe-fg)' : 'var(--bg-subtle)',
                justifyContent: nativeStatus.dnsShieldActive ? 'flex-end' : 'flex-start',
                border: '1px solid var(--border-line)',
              }}
            >
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: nativeStatus.dnsShieldActive ? '#FFFFFF' : 'var(--text-muted)' }}
              />
            </span>
          </div>
          <div
            className="h-7 flex items-center text-base sm:text-lg font-bold leading-none"
            style={{ color: nativeStatus.dnsShieldActive ? 'var(--safe-fg)' : 'var(--text-main)' }}
          >
            {nativeStatus.dnsShieldActive ? 'On' : 'Off'}
          </div>
          <div className="h-4 flex items-center text-[11px] leading-none" style={{ color: nativeStatus.dnsShieldActive ? 'var(--safe-fg)' : 'var(--text-muted)' }}>
            {nativeStatus.dnsShieldActive ? (nativeStatus.isNativeAndroid ? 'VPN Active' : 'Web Filter') : 'Tap to toggle'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            onOpenPermissions();
          }}
          className="tactile p-3.5 min-w-0 text-left flex flex-col justify-between gap-1.5 hover:bg-black/5"
        >
          <div className="flex items-center justify-between gap-1 w-full h-4">
            <span className="text-[11px] font-medium leading-none" style={{ color: 'var(--text-muted)' }}>Smart AI</span>
            <ChevronRight className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
          </div>
          <div className="h-7 flex items-center gap-1.5 text-base sm:text-lg font-bold leading-none">
            <Cpu className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <span>
              {neuralStatus.state === 'ready'
                ? 'Active'
                : neuralStatus.state === 'error'
                  ? 'Rules'
                  : `${neuralStatus.progressPct || 15}%`}
            </span>
          </div>
          <div className="h-4 flex items-center text-[11px] leading-none" style={{ color: 'var(--text-muted)' }}>
            100% offline
          </div>
        </button>
      </div>
        );
      })()}

      {/* THREAT FEED */}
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
              <div className="text-xs font-semibold">Daily Threat Blocklist</div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {isEdgeUnshortenerConfigured() ? 'Cloud Link Check · On' : 'On-Device Filter · Auto Sync'}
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
                  !nativeStatus.feedSyncEnabled ? 'Auto-sync enabled' : 'Auto-sync paused'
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
            placeholder="Custom threat list HTTPS URL (optional)"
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

      {/* PROTECTION TOGGLES LIST (ZERO ELLIPSIS CLIPPING, CLEAN STATUS TAGS) */}
      <div className="card-atelier rounded-2xl divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
        <div className="p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 surface-subtle mt-0.5" style={{ color: 'var(--accent)' }}>
              <Wifi className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold">DNS Scam Blocker</span>
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                  style={{
                    backgroundColor: nativeStatus.dnsShieldActive ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                    color: nativeStatus.dnsShieldActive ? 'var(--safe-fg)' : 'var(--text-muted)',
                  }}
                >
                  {nativeStatus.dnsShieldActive ? 'On' : 'Off'}
                </span>
              </div>
              <p className="text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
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

        <div className="p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 surface-subtle mt-0.5" style={{ color: 'var(--accent)' }}>
                <Smartphone className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold">Safe-Link Relay</span>
                  <span
                    className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                    style={{
                      backgroundColor: nativeStatus.silentPassEnabled ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                      color: nativeStatus.silentPassEnabled ? 'var(--safe-fg)' : 'var(--text-muted)',
                    }}
                  >
                    {nativeStatus.silentPassEnabled ? 'On' : 'Off'}
                  </span>
                </div>
                <p className="text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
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
            className="w-full py-2 px-3 surface-subtle control-atelier text-[11px] font-semibold flex items-center justify-between"
          >
            <span>{nativeStatus.isDefaultBrowserRole ? 'Default Link App · Active' : 'Set Default Link App'}</span>
            <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
          </button>
        </div>

        <div className="p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 surface-subtle mt-0.5" style={{ color: 'var(--accent)' }}>
                <BellRing className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold">Notification Guard</span>
                  <span
                    className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                    style={{
                      backgroundColor: nativeStatus.notifScannerEnabled ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                      color: nativeStatus.notifScannerEnabled ? 'var(--safe-fg)' : 'var(--text-muted)',
                    }}
                  >
                    {nativeStatus.notifScannerEnabled ? 'On' : 'Off'}
                  </span>
                </div>
                <p className="text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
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
              className="w-full py-2 px-3 surface-subtle control-atelier text-[11px] font-semibold flex items-center justify-between"
            >
              <span>Allow Notification Access</span>
              <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
            </button>
          )}
        </div>

        <div className="p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 surface-subtle mt-0.5" style={{ color: 'var(--accent)' }}>
                <Camera className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold">Screenshot Auto-Scan</span>
                  <span
                    className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                    style={{
                      backgroundColor: nativeStatus.screenshotWatcherEnabled ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                      color: nativeStatus.screenshotWatcherEnabled ? 'var(--safe-fg)' : 'var(--text-muted)',
                    }}
                  >
                    {nativeStatus.screenshotWatcherEnabled ? 'On' : 'Off'}
                  </span>
                </div>
                <p className="text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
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
            className="w-full py-2 px-3 control-atelier text-[11px] font-semibold flex items-center justify-center gap-1.5"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Camera className="w-3.5 h-3.5" /> Scan Screenshots Now
          </button>
        </div>

        <div className="p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 surface-subtle mt-0.5" style={{ color: 'var(--accent)' }}>
              <Zap className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold">Auto-Save Bills &amp; Dates</span>
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                  style={{
                    backgroundColor: autoFileEnabled ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                    color: autoFileEnabled ? 'var(--safe-fg)' : 'var(--text-muted)',
                  }}
                >
                  {autoFileEnabled ? 'On' : 'Off'}
                </span>
              </div>
              <p className="text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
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

        <div className="p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 surface-subtle mt-0.5" style={{ color: 'var(--accent)' }}>
              <EyeOff className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold">Screen Privacy Lock</span>
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                  style={{
                    backgroundColor: nativeStatus.flagSecureEnabled ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                    color: nativeStatus.flagSecureEnabled ? 'var(--safe-fg)' : 'var(--text-muted)',
                  }}
                >
                  {nativeStatus.flagSecureEnabled ? 'On' : 'Off'}
                </span>
              </div>
              <p className="text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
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

      {/* PERSONAL ALLOW & BLOCK RULES */}
      <div className="card-atelier p-4 rounded-2xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold">My Allow &amp; Block Rules</div>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Override false alarms or block custom scam domains &amp; UPI IDs
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="pill-atelier px-2.5 py-0.5 text-[11px] font-semibold surface-subtle tabular">
              {trustLists.allowlist.length + trustLists.blocklist.length} Rules
            </span>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                setBlocklistModalOpen(true);
              }}
              className="tactile pill-atelier px-2.5 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              View All
            </button>
          </div>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
          <div className="flex p-0.5 surface-subtle rounded-lg shrink-0">
            {(
              [
                { id: 'block', label: 'Block' },
                { id: 'allow', label: 'Trust' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRuleKind(opt.id)}
                className="px-2.5 py-1 rounded-md text-[11px] font-semibold"
                style={{
                  backgroundColor: ruleKind === opt.id ? 'var(--bg-card)' : 'transparent',
                  color:
                    ruleKind === opt.id
                      ? opt.id === 'block'
                        ? 'var(--danger-fg)'
                        : 'var(--safe-fg)'
                      : 'var(--text-muted)',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={ruleInput}
            onChange={(e) => setRuleInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddTrustRule();
              }
            }}
            placeholder="domain.com or handle@upi"
            className="flex-1 min-w-0 px-3 py-2 surface-subtle control-atelier text-[11px] mono-tabular outline-none"
          />
          <button
            type="button"
            onClick={handleAddTrustRule}
            className="tactile control-atelier px-3 py-2 text-[11px] font-semibold shrink-0"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            Add
          </button>
        </div>

        {(trustLists.allowlist.length > 0 || trustLists.blocklist.length > 0) && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {trustLists.blocklist.map((entry) => (
              <span
                key={`block:${entry}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] mono-tabular font-semibold"
                style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)', border: '1px solid var(--danger-border)' }}
              >
                <span>Block: {entry}</span>
                <button
                  type="button"
                  aria-label={`Remove blocked rule ${entry}`}
                  onClick={() => handleRemoveTrustRule(entry, 'block')}
                  className="hover:opacity-75"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            {trustLists.allowlist.map((entry) => (
              <span
                key={`allow:${entry}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] mono-tabular font-semibold"
                style={{ backgroundColor: 'var(--safe-bg)', color: 'var(--safe-fg)', border: '1px solid var(--safe-border)' }}
              >
                <span>Trust: {entry}</span>
                <button
                  type="button"
                  aria-label={`Remove trusted rule ${entry}`}
                  onClick={() => handleRemoveTrustRule(entry, 'allow')}
                  className="hover:opacity-75"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* APK INSPECTOR */}
      <label
        className="tactile card-atelier p-4 rounded-2xl flex items-center justify-between gap-3 cursor-pointer"
        style={{ borderColor: 'var(--danger-border)' }}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <span
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
          >
            <FileWarning className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold">APK Safety Inspector</div>
            <p className="text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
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

      <div className="hidden lg:flex items-center justify-between gap-3 card-atelier p-4 rounded-2xl">
        <div className="flex items-center gap-2.5 min-w-0">
          <Chrome className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <div className="min-w-0">
            <div className="text-xs font-semibold">Browser Shield Extension</div>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Protects links &amp; bills in Chrome and Edge
            </p>
          </div>
        </div>
        <GlobeLock className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
      </div>

      <BlocklistModal
        open={blocklistModalOpen}
        onClose={() => setBlocklistModalOpen(false)}
        threatFeedInfo={threatFeedInfo}
        trustLists={trustLists}
        ruleInput={ruleInput}
        ruleKind={ruleKind}
        onRuleInputChange={setRuleInput}
        onRuleKindChange={setRuleKind}
        onAddRule={handleAddTrustRule}
        onRemoveRule={handleRemoveTrustRule}
        onTrustSeedDomain={handleTrustSeedDomain}
        onRefreshFeed={onRefreshThreatFeed}
      />
    </div>
  );
}
