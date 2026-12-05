import { useState, type Dispatch, type SetStateAction } from 'react';
import { BellRing, Camera, ChevronRight, Cpu, EyeOff, Mail, Smartphone, Unlink, Wifi, Zap } from 'lucide-react';
import type { NeuralStatus } from '../../../core/domain/types';
import { SEED_THREAT_DOMAINS_LIST } from '../../../core/engines/threatSeedList';
import { getUserTrustLists } from '../../../core/engines/userTrustList';
import type { AppServices } from '../../../core/ports/interfaces';
import {
  configureNativeAutomation,
  openAndroidLinkHandlerSettings,
  openAndroidNotificationListenerSettings,
  toggleAndroidDnsShield,
  type ShieldStatusNative,
} from '../../../platform/nativeShieldBridge';
import { NativeSwitch } from '../../components/NativeSwitch';
import { ProfileSubViewHeader } from './ProfileSubViewHeader';

interface ProfilePermissionsSectionProps {
  services: AppServices;
  neuralStatus: NeuralStatus;
  nativeStatus: ShieldStatusNative;
  setNativeStatus: Dispatch<SetStateAction<ShieldStatusNative>>;
  autoFileEnabled: boolean;
  onToggleAutoFile: (next: boolean) => void;
  onGmailAutoSync: (useSample?: boolean) => Promise<void>;
  onDisconnectGmail: () => void;
  onScanScreenshotsNow: () => Promise<void>;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function ProfilePermissionsSection({
  services,
  neuralStatus,
  nativeStatus,
  setNativeStatus,
  autoFileEnabled,
  onToggleAutoFile,
  onGmailAutoSync,
  onDisconnectGmail,
  onScanScreenshotsNow,
  onBack,
  onToast,
}: ProfilePermissionsSectionProps) {
  const [gmailBusy, setGmailBusy] = useState(false);

  return (
    <div className="max-w-2xl mx-auto space-y-4 page-enter">
      <ProfileSubViewHeader title="Permissions & AI" onBack={onBack} />

      <div className="card-atelier p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Cpu className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <span>On-Device Smart AI</span>
          </div>
          <span
            className="text-[11px] font-bold px-2.5 py-0.5 rounded-full"
            style={{
              backgroundColor: neuralStatus.state === 'error' ? 'var(--warn-bg)' : 'var(--safe-bg)',
              color: neuralStatus.state === 'error' ? 'var(--warn-fg)' : 'var(--safe-fg)',
            }}
          >
            {neuralStatus.state === 'ready' ? 'Active' : neuralStatus.state === 'error' ? 'Fast Rules' : 'Warming'}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="surface-subtle px-2.5 py-1.5 rounded-lg">
            <div style={{ color: 'var(--text-muted)' }}>Model</div>
            <div className="font-semibold">MiniLM · 100% Offline</div>
          </div>
          <div className="surface-subtle px-2.5 py-1.5 rounded-lg">
            <div style={{ color: 'var(--text-muted)' }}>Fallback</div>
            <div className="font-semibold">Instant Rule Engine</div>
          </div>
        </div>
        {neuralStatus.state === 'downloading' && (
          <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-line)' }}>
            <div className="h-full transition-all" style={{ width: `${neuralStatus.progressPct}%`, backgroundColor: 'var(--accent)' }} />
          </div>
        )}
      </div>

      <div className="card-atelier divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
        <div className="p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Smartphone className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <div className="min-w-0">
              <div className="text-xs font-semibold">Default Link Handler</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {nativeStatus.isDefaultBrowserRole ? 'Granted' : nativeStatus.isNativeAndroid ? 'Needs Android setting' : 'Android app only'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (nativeStatus.isNativeAndroid) void openAndroidLinkHandlerSettings();
              else onToast('Available on the Android APK build.');
            }}
            className="tactile surface-subtle px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 shrink-0"
          >
            Configure <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BellRing className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <div className="min-w-0">
              <div className="text-xs font-semibold">Notification Access</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {nativeStatus.notificationAccessGranted ? 'Granted' : 'Not granted'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (nativeStatus.isNativeAndroid) void openAndroidNotificationListenerSettings();
              else onToast('Available on the Android APK build.');
            }}
            className="tactile surface-subtle px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 shrink-0"
          >
            {nativeStatus.notificationAccessGranted ? 'Manage' : 'Grant'} <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Camera className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <div className="min-w-0">
              <div className="text-xs font-semibold">Photos &amp; Screenshots</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {nativeStatus.mediaPermissionGranted ? 'Granted' : 'Requested when scanning'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onScanScreenshotsNow()}
            className="tactile px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            Scan Now
          </button>
        </div>

        <div className="p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Wifi className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold">DNS Shield</span>
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold"
                  style={{
                    backgroundColor: nativeStatus.dnsShieldActive ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                    color: nativeStatus.dnsShieldActive ? 'var(--safe-fg)' : 'var(--text-muted)',
                  }}
                >
                  {nativeStatus.dnsShieldActive ? 'On' : 'Off'}
                </span>
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Blocks scam domains
              </div>
            </div>
          </div>
          <NativeSwitch
            checked={nativeStatus.dnsShieldActive}
            ariaLabel="Toggle DNS Shield VPN"
            onChange={async () => {
              const merged = Array.from(new Set([...SEED_THREAT_DOMAINS_LIST, ...getUserTrustLists().blocklist]));
              const res = await toggleAndroidDnsShield(!nativeStatus.dnsShieldActive, merged);
              setNativeStatus((prev) => ({ ...prev, dnsShieldActive: res.active }));
              onToast(res.reason ?? (res.active ? 'DNS Shield On' : 'DNS Shield Off'));
            }}
          />
        </div>

        <div className="p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Zap className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold">Auto-Save Bills</span>
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold"
                  style={{
                    backgroundColor: autoFileEnabled ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                    color: autoFileEnabled ? 'var(--safe-fg)' : 'var(--text-muted)',
                  }}
                >
                  {autoFileEnabled ? 'On' : 'Off'}
                </span>
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Saves receipts on scan</div>
            </div>
          </div>
          <NativeSwitch checked={autoFileEnabled} ariaLabel="Toggle Auto-Save" onChange={onToggleAutoFile} />
        </div>

        <div className="p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <EyeOff className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold">Screen Privacy Lock</span>
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold"
                  style={{
                    backgroundColor: nativeStatus.flagSecureEnabled ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                    color: nativeStatus.flagSecureEnabled ? 'var(--safe-fg)' : 'var(--text-muted)',
                  }}
                >
                  {nativeStatus.flagSecureEnabled ? 'On' : 'Off'}
                </span>
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Hides screen in switcher</div>
            </div>
          </div>
          <NativeSwitch
            checked={nativeStatus.flagSecureEnabled}
            ariaLabel="Toggle Screen Privacy"
            onChange={async () => {
              const updated = await configureNativeAutomation({ flagSecureEnabled: !nativeStatus.flagSecureEnabled });
              setNativeStatus(updated);
              onToast(updated.flagSecureEnabled ? 'Screen Privacy On' : 'Screen Privacy Off');
            }}
          />
        </div>

        <div className="p-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <Mail className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <div className="min-w-0">
              <div className="text-xs font-semibold">Gmail Read-Only Sync</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {services.gmailSync.isConnected ? 'Connected' : services.gmailSync.isConfigured ? 'Ready to link' : 'Sample Inbox available'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={gmailBusy}
              onClick={async () => {
                setGmailBusy(true);
                try {
                  await onGmailAutoSync(!services.gmailSync.isConfigured);
                } finally {
                  setGmailBusy(false);
                }
              }}
              className="tactile px-3 py-1.5 rounded-xl text-xs font-semibold"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              {gmailBusy ? '...' : services.gmailSync.isConfigured ? (services.gmailSync.isConnected ? 'Sync' : 'Connect') : 'Sample'}
            </button>
            {services.gmailSync.isConnected && (
              <button
                type="button"
                onClick={onDisconnectGmail}
                aria-label="Disconnect Gmail"
                className="tactile surface-subtle p-1.5 rounded-xl"
              >
                <Unlink className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
