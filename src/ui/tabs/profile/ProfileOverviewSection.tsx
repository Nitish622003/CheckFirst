import { ArrowLeft, ChevronRight, FileText, History, Settings, Shield, ShieldCheck, Sparkles } from 'lucide-react';
import type { NeuralStatus, UserSession } from '../../../core/domain/types';
import { triggerHaptic } from '../../../platform/nativeShieldBridge';
import type { ProfileSection } from '../ProfileTab';

interface ProfileOverviewSectionProps {
  user: UserSession | null;
  neuralStatus: NeuralStatus;
  pinEnabled: boolean;
  documentCount: number;
  historyCount: number;
  onBackFromProfile: () => void;
  onSectionChange: (next: ProfileSection) => void;
  onOpenGuard: () => void;
  onStartTour?: () => void;
}

export function ProfileOverviewSection({
  user,
  neuralStatus,
  pinEnabled,
  documentCount,
  historyCount,
  onBackFromProfile,
  onSectionChange,
  onOpenGuard,
  onStartTour,
}: ProfileOverviewSectionProps) {
  return (
    <div className="max-w-2xl mx-auto space-y-5 page-enter">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBackFromProfile}
          className="tactile pill-atelier surface-subtle px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </button>
        {onStartTour && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(6);
              onStartTour();
            }}
            className="tactile pill-atelier px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Sparkles className="w-3.5 h-3.5" /> App Tour
          </button>
        )}
      </div>

      {/* CLEAN PROFILE CARD */}
      <div className="card-atelier p-4 sm:p-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className="w-12 h-12 rounded-full flex items-center justify-center font-bold text-base shrink-0"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {user ? user.fullName.slice(0, 2).toUpperCase() : 'CF'}
          </div>
          <div className="min-w-0">
            <div className="text-base font-bold leading-snug line-clamp-1">
              {user ? user.fullName : 'Local Profile'}
            </div>
            <div className="text-xs leading-snug mt-0.5 line-clamp-1" style={{ color: 'var(--text-muted)' }}>
              {user ? user.email : 'Offline Device Account'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            onSectionChange('settings');
          }}
          className="tactile px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0"
          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          {user ? 'Manage' : 'Sign In'}
        </button>
      </div>

      {/* SECTION 1: LIBRARY & HISTORY */}
      <div className="space-y-1.5">
        <div className="px-1 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
          Your Activity &amp; Library
        </div>
        <div className="card-atelier divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(6);
              onSectionChange('library');
            }}
            className="tactile w-full p-4 flex items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <FileText className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Uploaded Library</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Bills, PDFs &amp; docs search
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="pill-atelier px-2 py-0.5 text-[11px] font-semibold tabular surface-subtle">
                {documentCount}
              </span>
              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(6);
              onSectionChange('history');
            }}
            className="tactile w-full p-4 flex items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="w-10 h-10 rounded-xl surface-subtle flex items-center justify-center shrink-0"
                style={{ color: 'var(--accent)' }}
              >
                <History className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Scan History</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Links, SMS, bills &amp; APKs
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="pill-atelier px-2 py-0.5 text-[11px] font-semibold tabular surface-subtle">
                {historyCount}
              </span>
              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            </div>
          </button>
        </div>
      </div>

      {/* SECTION 2: PERMISSIONS & PREFERENCES */}
      <div className="space-y-1.5">
        <div className="px-1 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
          Permissions &amp; Controls
        </div>
        <div className="card-atelier divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(6);
              onSectionChange('permissions');
            }}
            className="tactile w-full p-4 flex items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="w-10 h-10 rounded-xl surface-subtle flex items-center justify-center shrink-0"
                style={{ color: 'var(--accent)' }}
              >
                <ShieldCheck className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Permissions &amp; AI</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Links, alerts, photos &amp; offline AI
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className="pill-atelier px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: neuralStatus.state === 'error' ? 'var(--warn-bg)' : 'var(--safe-bg)',
                  color: neuralStatus.state === 'error' ? 'var(--warn-fg)' : 'var(--safe-fg)',
                }}
              >
                {neuralStatus.state === 'ready' ? 'AI On' : neuralStatus.state === 'error' ? 'Rules' : 'Warming'}
              </span>
              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(6);
              onSectionChange('settings');
            }}
            className="tactile w-full p-4 flex items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="w-10 h-10 rounded-xl surface-subtle flex items-center justify-center shrink-0"
                style={{ color: 'var(--accent)' }}
              >
                <Settings className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Settings, PIN &amp; Backups</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Themes, App Lock &amp; Drive sync
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className="pill-atelier px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: pinEnabled ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                  color: pinEnabled ? 'var(--safe-fg)' : 'var(--text-muted)',
                }}
              >
                {pinEnabled ? 'PIN On' : 'PIN Off'}
              </span>
              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(6);
              onOpenGuard();
            }}
            className="tactile w-full p-4 flex items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className="w-10 h-10 rounded-xl surface-subtle flex items-center justify-center shrink-0"
                style={{ color: 'var(--accent)' }}
              >
                <Shield className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold">Device Protection</div>
                <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  DNS blocker &amp; .APK scanner
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          </button>
        </div>
      </div>
    </div>
  );
}
