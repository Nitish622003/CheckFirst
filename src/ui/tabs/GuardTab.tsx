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
  const [showCustomFeedInput, setShowCustomFeedInput] = useState(false);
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
    <div className="space-y-5">
      {/* CLEAN CONSUMER HEADER */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="hidden lg:block text-2xl font-bold tracking-tight">Device Guard</h1>
          <p className="text-[13px] lg:text-sm lg:mt-0.5 font-medium lg:font-normal" style={{ color: 'var(--text-muted)' }}>
            Links, alerts &amp; on-device privacy
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            onOpenPermissions();
          }}
          className="tactile surface-subtle px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 shrink-0"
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
                <span className="text-xs font-medium leading-none" style={{ color: 'var(--text-muted)' }}>Blocklist</span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              </div>
              <div className="h-7 flex items-center text-base sm:text-lg font-bold leading-none tabular">
                {blocklistCount} Sites
              </div>
              <div className="h-4 flex items-center gap-1.5 text-xs font-semibold leading-none" style={{ color: 'var(--safe-fg)' }}>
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

      {/* SECTION 1: SHIELD & ALERTS */}
      <div className="space-y-2">
        <div className="px-1 text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          Shield &amp; Alerts
        </div>
        <div className="card-atelier rounded-2xl divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 surface-subtle" style={{ color: 'var(--accent)' }}>
                <Wifi className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold leading-snug">DNS Scam Blocker</div>
                <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                  Blocks scam sites on-device
                </p>
              </div>
            </div>
            <NativeSwitch
              checked={nativeStatus.dnsShieldActive}
              ariaLabel="Toggle DNS Scam Blocker"
              onChange={() => void handleToggleDns()}
            />
          </div>

          <div className="px-4 py-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 surface-subtle" style={{ color: 'var(--accent)' }}>
                  <Smartphone className="w-4.5 h-4.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold leading-snug">Safe-Link Relay</div>
                  <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                    Checks tapped links first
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
              className="tactile w-full py-2.5 px-3.5 surface-subtle control-atelier text-xs font-semibold flex items-center justify-between"
            >
              <span>{nativeStatus.isDefaultBrowserRole ? 'Default Link App · Active' : 'Set Default Link App'}</span>
              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            </button>
          </div>

          <div className="px-4 py-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 surface-subtle" style={{ color: 'var(--accent)' }}>
                  <BellRing className="w-4.5 h-4.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold leading-snug">Notification Guard</div>
                  <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                    Screens alerts privately locally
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
                className="tactile w-full py-2.5 px-3.5 surface-subtle control-atelier text-xs font-semibold flex items-center justify-between"
              >
                <span>Allow Notification Access</span>
                <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
              </button>
            )}
          </div>

          <div className="px-4 py-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 surface-subtle" style={{ color: 'var(--accent)' }}>
                  <Camera className="w-4.5 h-4.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold leading-snug">Screenshot Auto-Scan</div>
                  <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                    Extracts bills &amp; dates from photos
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
              className="tactile w-full py-2.5 px-3.5 control-atelier text-xs font-semibold flex items-center justify-center gap-1.5"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Camera className="w-4 h-4" /> Scan Screenshots Now
            </button>
          </div>
        </div>
      </div>

      {/* SECTION 2: PRIVACY & VAULT AUTOMATION */}
      <div className="space-y-2">
        <div className="px-1 text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          Privacy &amp; Vault
        </div>
        <div className="card-atelier rounded-2xl divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 surface-subtle" style={{ color: 'var(--accent)' }}>
                <Zap className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold leading-snug">Auto-Save Bills &amp; Dates</div>
                <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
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

          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 surface-subtle" style={{ color: 'var(--accent)' }}>
                <EyeOff className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold leading-snug">Screen Privacy Lock</div>
                <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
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
      </div>

      {/* SECTION 3: CUSTOM RULES & TOOLS */}
      <div className="space-y-2">
        <div className="px-1 text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          Rules &amp; Tools
        </div>

        {/* PERSONAL ALLOW & BLOCK RULES */}
        <div className="card-atelier p-4 rounded-2xl space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm font-semibold leading-snug">My Allow &amp; Block Rules</div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                setBlocklistModalOpen(true);
              }}
              className="tactile pill-atelier px-3 py-1 text-xs font-semibold flex items-center gap-1 shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <span>View All ({trustLists.allowlist.length + trustLists.blocklist.length})</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="text-xs leading-relaxed -mt-1.5" style={{ color: 'var(--text-muted)' }}>
            Block scam domains or trust safe UPI handles.
          </p>

          <div className="grid grid-cols-2 gap-1 p-1 surface-subtle rounded-xl">
            {(
              [
                { id: 'block', label: 'Block Site / UPI' },
                { id: 'allow', label: 'Trust Safe' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  triggerHaptic(5);
                  setRuleKind(opt.id);
                }}
                className="py-2 rounded-lg text-xs font-semibold text-center transition-colors"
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

          <div className="flex items-center gap-2">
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
              className="flex-1 min-w-0 px-3.5 py-2.5 surface-subtle control-atelier text-xs mono-tabular outline-none"
            />
            <button
              type="button"
              onClick={handleAddTrustRule}
              className="tactile control-atelier px-4 py-2.5 text-xs font-semibold shrink-0"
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
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs mono-tabular font-semibold"
                  style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)', border: '1px solid var(--danger-border)' }}
                >
                  <span>Block: {entry}</span>
                  <button
                    type="button"
                    aria-label={`Remove blocked rule ${entry}`}
                    onClick={() => handleRemoveTrustRule(entry, 'block')}
                    className="hover:opacity-75"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
              {trustLists.allowlist.map((entry) => (
                <span
                  key={`allow:${entry}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs mono-tabular font-semibold"
                  style={{ backgroundColor: 'var(--safe-bg)', color: 'var(--safe-fg)', border: '1px solid var(--safe-border)' }}
                >
                  <span>Trust: {entry}</span>
                  <button
                    type="button"
                    aria-label={`Remove trusted rule ${entry}`}
                    onClick={() => handleRemoveTrustRule(entry, 'allow')}
                    className="hover:opacity-75"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* APK INSPECTOR */}
        <label
          className="tactile card-atelier px-4 py-3.5 rounded-2xl flex items-center justify-between gap-3 cursor-pointer"
          style={{ borderColor: 'var(--danger-border)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
            >
              <FileWarning className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold leading-snug">APK Safety Inspector</div>
              <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                Check .APK files before installing
              </p>
            </div>
          </div>
          <span
            className="control-atelier px-3.5 py-2 text-xs font-semibold shrink-0"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            Scan
          </span>
          <input type="file" accept=".apk,application/vnd.android.package-archive" onChange={handleApkPick} className="hidden" />
        </label>

        {/* DAILY THREAT FEED SYNC (OPTIONAL CUSTOM URL COLLAPSED) */}
        <div className="card-atelier p-4 rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <ShieldCheck className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold leading-snug">Daily Threat Feed</div>
                <div className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                  {isEdgeUnshortenerConfigured() ? 'Cloud Link Check · On' : 'On-device · Auto Sync'}
                </div>
              </div>
            </div>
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

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onRefreshThreatFeed()}
              className="tactile flex-1 py-2.5 px-3 control-atelier text-xs font-semibold flex items-center justify-center gap-1.5"
              style={{ backgroundColor: 'var(--bg-subtle)', border: 'var(--border-w) solid var(--border-line)' }}
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sync Feed Now
            </button>
            <button
              type="button"
              onClick={() => setShowCustomFeedInput((v) => !v)}
              className="tactile py-2.5 px-3 surface-subtle control-atelier text-xs font-semibold shrink-0"
              style={{ color: 'var(--text-muted)' }}
            >
              {showCustomFeedInput ? 'Hide URL' : 'Custom URL'}
            </button>
          </div>

          {showCustomFeedInput && (
            <div className="flex items-center gap-2 pt-0.5">
              <input
                type="url"
                value={feedUrlInput}
                onChange={(e) => setFeedUrlInput(e.target.value)}
                placeholder="https://.../threat-feed.json"
                className="flex-1 min-w-0 px-3.5 py-2.5 surface-subtle control-atelier text-xs mono-tabular outline-none"
              />
              <button
                type="button"
                onClick={() => void handleSaveFeedUrl()}
                className="tactile control-atelier px-4 py-2.5 text-xs font-semibold shrink-0"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                Save
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="hidden lg:flex items-center justify-between gap-3 card-atelier p-4 rounded-2xl">
        <div className="flex items-center gap-2.5 min-w-0">
          <Chrome className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <div className="min-w-0">
            <div className="text-sm font-semibold">Browser Shield Extension</div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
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
