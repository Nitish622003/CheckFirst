import { useState, type FormEvent } from 'react';
import { Cloud, KeyRound, Lock, LogOut, Mail, RefreshCw, Shield, ShieldCheck, User, X } from 'lucide-react';
import type { SyncStatus, UserSession } from '../../core/domain/types';
import type { IAuthProvider } from '../../core/ports/interfaces';
import { AUTH_RESET_SCOPE, AUTH_SIGNIN_SCOPE } from '../../core/utils/authRateLimiter';
import { useRateLimitState } from '../hooks/useRateLimitState';
import { Portal } from './Portal';

interface AuthModalProps {
  open: boolean;
  user: UserSession | null;
  syncStatus: SyncStatus;
  localItemCount: number;
  pinEnabled: boolean;
  hasSyncPassphrase: boolean;
  auth: IAuthProvider;
  onClose: () => void;
  onSyncNow: () => Promise<void>;
  onSetPin: (pin: string | null) => Promise<void>;
  onSetSyncPassphrase: (pass: string) => Promise<void>;
  onToast: (msg: string) => void;
}

export function AuthModal({
  open,
  user,
  syncStatus,
  localItemCount,
  pinEnabled,
  hasSyncPassphrase,
  auth,
  onClose,
  onSyncNow,
  onSetPin,
  onSetSyncPassphrase,
  onToast,
}: AuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [syncPassInput, setSyncPassInput] = useState('');
  const [busy, setBusy] = useState(false);
  const authRateLimit = useRateLimitState(mode === 'reset' ? AUTH_RESET_SCOPE : AUTH_SIGNIN_SCOPE);
  const isRateLimited = mode !== 'signup' && authRateLimit.locked;

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isRateLimited) {
      onToast(`Too many attempts. Wait ${authRateLimit.cooldownLabel} before trying again.`);
      return;
    }
    setBusy(true);
    try {
      if (mode === 'reset') {
        const msg = await auth.resetPassword(email);
        onToast(msg);
        setMode('signin');
        return;
      }
      if (mode === 'signup') {
        const res = await auth.signUp(email, password, fullName);
        onToast(res.message);
        if (res.user) {
          await onSyncNow();
          onClose();
        }
      } else {
        const res = await auth.signIn(email, password);
        onToast(res.message);
        if (res.user) {
          await onSyncNow();
          onClose();
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Authentication error.');
    } finally {
      authRateLimit.refresh();
      setBusy(false);
    }
  }

  return (
    <Portal onClose={onClose}>
      <div
        className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.62)' }}
      >
        <div className="absolute inset-0" onClick={onClose} />
        <div
          className="relative z-10 w-full sm:max-w-md card-atelier sheet-atelier p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-5 max-h-[88dvh] overflow-y-auto overscroll-contain"
          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
        >
        <div className="sm:hidden flex justify-center -mt-1 pb-1">
          <span className="w-10 h-1 rounded-full opacity-40" style={{ backgroundColor: 'var(--text-muted)' }} />
        </div>
        <div className="flex items-start justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-line)' }}>
          <div>
            <h2 className="display-serif text-2xl leading-tight">
              {user ? 'CheckFirst Account & Sync' : 'Protect Your Vault Across Reinstalls'}
            </h2>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              {auth.isCloudEnabled
                ? 'Supabase Free-Tier Cloud Sync active (Row-Level Security protected).'
                : 'Running in Local Account mode — add Supabase keys in .env to enable cross-device restore.'}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="tactile p-2 pill-atelier"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {user ? (
          <div className="space-y-4">
            <div className="surface-subtle p-4 flex items-center gap-3">
              <div
                className="w-11 h-11 pill-atelier flex items-center justify-center font-bold text-base shrink-0"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {user.fullName.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-sm truncate">{user.fullName}</div>
                <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                  {user.email}
                </div>
                <div className="text-[11px] font-medium mt-0.5" style={{ color: 'var(--accent)' }}>
                  {user.provider === 'supabase' ? 'Cloud Restore Ready' : 'Local Device Profile'}
                </div>
              </div>
            </div>

            <div className="surface-subtle p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold">
                  <Cloud className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                  Reinstall Recovery Status
                </span>
                <span className="capitalize font-semibold">{syncStatus.state}</span>
              </div>
              <p style={{ color: 'var(--text-muted)' }}>
                {syncStatus.message ?? `${localItemCount} local items protected in this profile.`}
              </p>
              {syncStatus.lastSyncedUtc && (
                <p className="tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Last synced: {new Date(syncStatus.lastSyncedUtc).toLocaleTimeString()}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={onSyncNow}
                className="tactile control-atelier py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <RefreshCw className="w-3.5 h-3.5" /> Sync Now
              </button>
              <button
                onClick={async () => {
                  await auth.signOut();
                  onToast('Signed out cleanly.');
                  onClose();
                }}
                className="tactile surface-subtle py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-3 control-atelier flex items-center gap-2.5 text-xs" style={{ backgroundColor: 'var(--accent-soft)' }}>
              <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
              <span>
                You currently have <strong>{localItemCount} local items</strong>—creating an account links them automatically so reinstalling never loses data.
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 surface-subtle">
              <button
                type="button"
                onClick={() => setMode('signup')}
                className="py-1.5 control-atelier text-xs font-semibold"
                style={{
                  backgroundColor: mode === 'signup' ? 'var(--bg-card)' : 'transparent',
                  color: mode === 'signup' ? 'var(--text-main)' : 'var(--text-muted)',
                }}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => setMode('signin')}
                className="py-1.5 control-atelier text-xs font-semibold"
                style={{
                  backgroundColor: mode === 'signin' ? 'var(--bg-card)' : 'transparent',
                  color: mode === 'signin' ? 'var(--text-main)' : 'var(--text-muted)',
                }}
              >
                Sign In
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === 'signup' && (
                <div className="relative">
                  <User className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
                  <input
                    required
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Full Name"
                    className="w-full pl-9 pr-3 py-2.5 surface-subtle text-sm outline-none"
                  />
                </div>
              )}

              <div className="relative">
                <Mail className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full pl-9 pr-3 py-2.5 surface-subtle text-sm outline-none"
                />
              </div>

              {mode !== 'reset' && (
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
                  <input
                    required
                    type="password"
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password (min 6 characters)"
                    className="w-full pl-9 pr-3 py-2.5 surface-subtle text-sm outline-none"
                  />
                </div>
              )}

              {isRateLimited && (
                <div
                  className="p-2.5 rounded-xl text-xs font-medium"
                  style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
                >
                  Too many failed attempts. Cooldown active for {authRateLimit.cooldownLabel}.
                </div>
              )}

              <button
                disabled={busy || isRateLimited}
                type="submit"
                className="tactile w-full py-2.5 control-atelier text-sm font-semibold disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {busy
                  ? 'Working...'
                  : isRateLimited
                    ? `Cooldown (${authRateLimit.cooldownLabel})`
                    : mode === 'signup'
                      ? 'Create Free Account & Link Vault'
                      : mode === 'signin'
                        ? 'Sign In & Restore Vault'
                        : 'Send Password Reset Link'}
              </button>
            </form>

            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => setMode(mode === 'reset' ? 'signin' : 'reset')}
                style={{ color: 'var(--text-muted)' }}
              >
                {mode === 'reset' ? 'Back to Sign In' : 'Forgot password?'}
              </button>

              <button
                type="button"
                onClick={async () => {
                  const res = await auth.signInWithGoogle();
                  onToast(res.message);
                }}
                className="font-semibold underline"
                style={{ color: 'var(--accent)' }}
              >
                Continue with Google
              </button>
            </div>
          </div>
        )}

        <div className="pt-4 border-t space-y-3" style={{ borderColor: 'var(--border-line)' }}>
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-1.5">
              <Shield className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              App Privacy PIN &amp; Zero-Knowledge Sync
            </span>
            <span className="text-[11px] font-semibold" style={{ color: pinEnabled ? 'var(--safe-fg)' : 'var(--text-muted)' }}>
              {pinEnabled ? 'PIN Active' : 'No PIN'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <KeyRound className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input
                type="password"
                inputMode="numeric"
                minLength={4}
                maxLength={12}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder={pinEnabled ? 'New 4+ digit PIN' : 'Set 4+ digit App PIN'}
                className="w-full pl-9 pr-3 py-2 surface-subtle text-xs outline-none"
              />
            </div>
            <button
              type="button"
              disabled={busy || pinInput.trim().length < 4}
              onClick={async () => {
                setBusy(true);
                try {
                  await onSetPin(pinInput.trim());
                  setPinInput('');
                } finally {
                  setBusy(false);
                }
              }}
              className="tactile control-atelier px-3 py-2 text-xs font-semibold disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {pinEnabled ? 'Update PIN' : 'Enable PIN'}
            </button>
            {pinEnabled && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSetPin(null)}
                className="tactile surface-subtle px-2.5 py-2 text-xs font-semibold"
              >
                Off
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input
                type="password"
                value={syncPassInput}
                onChange={(e) => setSyncPassInput(e.target.value)}
                placeholder={hasSyncPassphrase ? 'E2EE Sync Key Active (enter to change)' : 'Optional Cloud E2EE Passphrase'}
                className="w-full pl-9 pr-3 py-2 surface-subtle text-xs outline-none"
              />
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onSetSyncPassphrase(syncPassInput.trim());
                  setSyncPassInput('');
                } finally {
                  setBusy(false);
                }
              }}
              className="tactile control-atelier px-3 py-2 text-xs font-semibold shrink-0"
              style={{
                backgroundColor: hasSyncPassphrase ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                color: hasSyncPassphrase ? 'var(--safe-fg)' : 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            >
              {syncPassInput.trim() ? 'Apply & Sync' : hasSyncPassphrase ? 'Clear Key' : 'Set Key'}
            </button>
          </div>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Sync passphrase stays in volatile RAM only so Supabase stores AES-256-GCM ciphertext instead of readable bills.
          </p>
        </div>
      </div>
      </div>
    </Portal>
  );
}
