import { useEffect, useState, type ChangeEvent } from 'react';
import { Chrome, FileWarning, GlobeLock, ShieldCheck, Smartphone, Wifi, X } from 'lucide-react';
import { isEdgeUnshortenerConfigured } from '../../adapters/cloud/edgeThreatClient';
import { SEED_THREAT_DOMAINS_LIST } from '../../core/engines/threatSeedList';
import {
  fetchNativeShieldStatus,
  isNativeAndroidApp,
  openAndroidLinkHandlerSettings,
  toggleAndroidDnsShield,
  type ShieldStatusNative,
} from '../../platform/nativeShieldBridge';

interface PassiveShieldSheetProps {
  open: boolean;
  threatFeedInfo: { loaded: boolean; domains: number; verified: boolean };
  onApkSelected: (file: File) => Promise<void>;
  onRefreshThreatFeed: () => Promise<void>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function PassiveShieldSheet({
  open,
  threatFeedInfo,
  onApkSelected,
  onRefreshThreatFeed,
  onClose,
  onToast,
}: PassiveShieldSheetProps) {
  const [nativeStatus, setNativeStatus] = useState<ShieldStatusNative>({
    isNativeAndroid: isNativeAndroidApp(),
    dnsShieldActive: false,
    isDefaultBrowserRole: false,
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
        className="relative z-10 w-full sm:max-w-xl max-h-[90vh] overflow-y-auto card-atelier p-5 sm:p-6 space-y-4"
        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-line)' }}>
          <div>
            <div className="mono-tabular text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              Zero-Effort Protection Layer
            </div>
            <h2 className="display-serif text-2xl leading-tight mt-0.5">Passive Link, DNS &amp; APK Shield</h2>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Stops phishing links and WhatsApp .apk malware before they open—without forcing copy-paste.
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="tactile p-2 pill-atelier" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 1. SIGNED BLOOM THREAT FEED & EDGE UNSHORTENER */}
        <div className="surface-subtle p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              Signed Offline Phishing Feed (Ed25519)
            </span>
            <button
              onClick={() => void onRefreshThreatFeed()}
              className="tactile control-atelier px-2.5 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
            >
              Sync Feed
            </button>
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

        {/* 2. ANDROID LINK GATEKEEPER & LOCAL DNS SHIELD */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="surface-subtle p-3.5 space-y-2.5 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Smartphone className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                Android Link Gatekeeper
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Set CheckFirst as your link relay: safe taps open Chrome in 0.1s; phishing links halt with a warning card.
              </p>
            </div>
            <button
              onClick={() => {
                if (nativeStatus.isNativeAndroid) {
                  void openAndroidLinkHandlerSettings();
                } else {
                  onToast('Install the Android APK build (android/) to enable OS link interception.');
                }
              }}
              className="tactile control-atelier w-full py-2 px-3 text-xs font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {nativeStatus.isNativeAndroid ? 'Configure Link Handler' : 'Android APK Feature'}
            </button>
          </div>

          <div className="surface-subtle p-3.5 space-y-2.5 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Wifi className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                On-Device Local DNS Shield
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Local Android VpnService checks only DNS lookups on-device—blocking scam domains across WhatsApp &amp; SMS.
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

        {/* 3. WHATSAPP .APK SCAM GUARD */}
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

        {/* 4. DESKTOP CHROME / EDGE EXTENSION */}
        <div className="surface-subtle p-3.5 space-y-1.5">
          <div className="text-xs font-semibold flex items-center gap-1.5">
            <Chrome className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            Desktop Browser Extension (WhatsApp Web &amp; Gmail)
          </div>
          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Load <code className="mono-tabular">extensions/chrome-shield</code> in Chrome/Edge (<code>chrome://extensions</code> &rarr; Developer Mode &rarr; Load unpacked) to auto-badge phishing links &amp; <code>.apk</code> lures inline.
          </p>
        </div>

        <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <GlobeLock className="w-3.5 h-3.5 shrink-0" />
          <span>Play-Store safe: Uses Share Sheet, Link Relay, .apk intent &amp; local DNS without invasive chat scraping.</span>
        </div>
      </div>
    </div>
  );
}
