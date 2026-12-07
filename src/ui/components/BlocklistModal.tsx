import { useState } from 'react';
import { CheckCircle2, Plus, RefreshCw, ShieldAlert, ShieldCheck, Trash2, X } from 'lucide-react';
import { SEED_THREAT_DOMAINS_LIST } from '../../core/engines/threatSeedList';
import type { TrustRuleKind, UserTrustLists } from '../../core/engines/userTrustList';
import { triggerHaptic } from '../../platform/nativeShieldBridge';
import { Portal } from './Portal';

interface BlocklistModalProps {
  open: boolean;
  onClose: () => void;
  threatFeedInfo: { loaded: boolean; domains: number; verified: boolean };
  trustLists: UserTrustLists;
  ruleInput: string;
  ruleKind: TrustRuleKind;
  onRuleInputChange: (val: string) => void;
  onRuleKindChange: (kind: TrustRuleKind) => void;
  onAddRule: () => void;
  onRemoveRule: (key: string, kind: TrustRuleKind) => void;
  onTrustSeedDomain: (domain: string) => void;
  onRefreshFeed: () => Promise<void>;
}

/**
 * Interactive Guard Blocklist & Allowlist sheet opened from the Blocklist summary tile.
 */
export function BlocklistModal({
  open,
  onClose,
  threatFeedInfo,
  trustLists,
  ruleInput,
  ruleKind,
  onRuleInputChange,
  onRuleKindChange,
  onAddRule,
  onRemoveRule,
  onTrustSeedDomain,
  onRefreshFeed,
}: BlocklistModalProps) {
  const [syncing, setSyncing] = useState(false);

  if (!open) return null;

  const allowSet = new Set(trustLists.allowlist);
  const activeSeedCount = SEED_THREAT_DOMAINS_LIST.filter((d) => !allowSet.has(d)).length;
  const totalBlockedDisplay =
    (threatFeedInfo.verified && threatFeedInfo.domains > 0 ? threatFeedInfo.domains : activeSeedCount) +
    trustLists.blocklist.length;

  async function handleSyncClick() {
    if (syncing) return;
    setSyncing(true);
    triggerHaptic(8);
    try {
      await onRefreshFeed();
    } finally {
      setSyncing(false);
    }
  }

  return (
    <Portal onClose={onClose}>
      <div
        className="fixed inset-0 z-[72] flex items-end sm:items-center justify-center p-0 sm:p-4"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)' }}
      >
        <div className="absolute inset-0" onClick={onClose} />
        <div
          className="relative z-10 w-full sm:max-w-lg card-atelier sheet-atelier p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4 max-h-[88dvh] flex flex-col shadow-2xl"
          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
        >
          <div className="sm:hidden flex justify-center -mt-1 pb-1 shrink-0">
            <span className="w-10 h-1 rounded-full opacity-35" style={{ backgroundColor: 'var(--text-muted)' }} />
          </div>

          <div className="flex items-start justify-between gap-3 pb-3 border-b shrink-0" style={{ borderColor: 'var(--border-line)' }}>
            <div>
              <h2 className="text-lg font-bold tracking-tight leading-snug">Guard Blocklist &amp; Rules</h2>
              <p className="text-xs mt-0.5 tabular" style={{ color: 'var(--text-muted)' }}>
                {totalBlockedDisplay} blocked site{totalBlockedDisplay === 1 ? '' : 's'} active · {trustLists.allowlist.length} trusted
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSyncClick()}
                className="tactile pill-atelier surface-subtle px-2.5 py-1.5 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Syncing' : 'Sync Feed'}
              </button>
              <button
                type="button"
                aria-label="Close blocklist"
                onClick={onClose}
                className="tactile p-2 rounded-full surface-subtle"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-0.5">
            {/* ADD TO BLOCKLIST / ALLOWLIST */}
            <div className="surface-subtle p-3 rounded-2xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">Add Domain or UPI Rule</span>
                <div className="flex p-0.5 rounded-lg" style={{ backgroundColor: 'var(--bg-card)' }}>
                  {(
                    [
                      { id: 'block', label: 'Block' },
                      { id: 'allow', label: 'Trust' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onRuleKindChange(opt.id)}
                      className="px-2.5 py-1 rounded-md text-[11px] font-semibold"
                      style={{
                        backgroundColor:
                          ruleKind === opt.id ? (opt.id === 'block' ? 'var(--danger-bg)' : 'var(--safe-bg)') : 'transparent',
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
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={ruleInput}
                  onChange={(e) => onRuleInputChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onAddRule();
                    }
                  }}
                  placeholder="e.g. scam-site.xyz or fraud@upi"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl text-xs mono-tabular outline-none"
                  style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-line)' }}
                />
                <button
                  type="button"
                  onClick={onAddRule}
                  className="tactile control-atelier px-3.5 py-2 text-xs font-semibold flex items-center gap-1 shrink-0"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>
            </div>

            {/* PERSONAL BLOCKLIST & ALLOWLIST */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>Your Custom Rules ({trustLists.blocklist.length + trustLists.allowlist.length})</span>
              </div>

              {trustLists.blocklist.length === 0 && trustLists.allowlist.length === 0 ? (
                <div className="surface-subtle rounded-xl p-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                  No custom rules yet. Add any suspicious website or UPI handle above to block or trust it.
                </div>
              ) : (
                <div className="card-atelier divide-y rounded-2xl overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
                  {trustLists.blocklist.map((entry) => (
                    <div key={`modal-block:${entry}`} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <ShieldAlert className="w-4 h-4 shrink-0" style={{ color: 'var(--danger-fg)' }} />
                        <span className="text-xs mono-tabular font-medium truncate">{entry}</span>
                        <span
                          className="pill-atelier px-2 py-0.5 text-[10px] font-semibold shrink-0"
                          style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
                        >
                          Blocked
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(6);
                          onRemoveRule(entry, 'block');
                        }}
                        aria-label={`Remove ${entry} from blocklist`}
                        className="tactile px-2 py-1 rounded-lg surface-subtle text-[11px] font-semibold flex items-center gap-1 shrink-0"
                        style={{ color: 'var(--danger-fg)' }}
                      >
                        <Trash2 className="w-3 h-3" /> Remove
                      </button>
                    </div>
                  ))}

                  {trustLists.allowlist.map((entry) => (
                    <div key={`modal-allow:${entry}`} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--safe-fg)' }} />
                        <span className="text-xs mono-tabular font-medium truncate">{entry}</span>
                        <span
                          className="pill-atelier px-2 py-0.5 text-[10px] font-semibold shrink-0"
                          style={{ backgroundColor: 'var(--safe-bg)', color: 'var(--safe-fg)' }}
                        >
                          Trusted
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(6);
                          onRemoveRule(entry, 'allow');
                        }}
                        aria-label={`Remove ${entry} from allowlist`}
                        className="tactile px-2 py-1 rounded-lg surface-subtle text-[11px] font-semibold flex items-center gap-1 shrink-0"
                      >
                        <Trash2 className="w-3 h-3" /> Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* DAILY SIGNED BLOOM FEED STATUS */}
            {threatFeedInfo.verified && (
              <div
                className="p-3 rounded-2xl flex items-start gap-2.5 text-xs"
                style={{ backgroundColor: 'var(--safe-bg)', color: 'var(--safe-fg)' }}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">
                    Verified Bloom Feed Active ({threatFeedInfo.domains} domains)
                  </div>
                  <p className="opacity-85 text-[11px] mt-0.5">
                    Checked offline via Ed25519 cryptographic Bloom filter. Trust any site above to override a match.
                  </p>
                </div>
              </div>
            )}

            {/* BUILT-IN STARTER SEED BLOCKLIST */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>Built-in Scam Seeds ({SEED_THREAT_DOMAINS_LIST.length} Sites)</span>
                <span className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
                  Offline defaults
                </span>
              </div>
              <div className="card-atelier divide-y rounded-2xl overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
                {SEED_THREAT_DOMAINS_LIST.map((domain) => {
                  const overriddenTrusted = allowSet.has(domain);
                  return (
                    <div key={`seed:${domain}`} className="px-3.5 py-2 flex items-center justify-between gap-2">
                      <span
                        className={`text-xs mono-tabular truncate ${overriddenTrusted ? 'line-through opacity-55' : ''}`}
                      >
                        {domain}
                      </span>
                      {overriddenTrusted ? (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic(6);
                            onRemoveRule(domain, 'allow');
                          }}
                          className="tactile px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0"
                          style={{ backgroundColor: 'var(--safe-bg)', color: 'var(--safe-fg)' }}
                        >
                          Unblocked · Re-block
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic(6);
                            onTrustSeedDomain(domain);
                          }}
                          className="tactile px-2.5 py-1 rounded-lg surface-subtle text-[11px] font-semibold shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Unblock
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}
