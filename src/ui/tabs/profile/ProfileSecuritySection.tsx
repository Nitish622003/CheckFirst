import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  Cloud,
  Download,
  Fingerprint,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Palette,
  RefreshCw,
  Shield,
  ShieldCheck,
  Unlink,
  Upload,
  User,
} from 'lucide-react';
import type { SyncStatus, ThemeId, UserSession, VaultBackupPackage } from '../../../core/domain/types';
import type { AppServices } from '../../../core/ports/interfaces';
import { AUTH_RESET_SCOPE, AUTH_SIGNIN_SCOPE } from '../../../core/utils/authRateLimiter';
import { createEncryptedBackup, decryptBackupPackage } from '../../../core/utils/vaultBackupCrypto';
import { exportOrShareTextFile } from '../../../platform/nativeShieldBridge';
import { THEME_CATALOG } from '../../../themes/themes';
import { NativeSwitch } from '../../components/NativeSwitch';
import { useRateLimitState } from '../../hooks/useRateLimitState';
import { ProfileSubViewHeader } from './ProfileSubViewHeader';

const THEME_GROUPS: Array<{ label: string; tiers: Array<'Modern UI' | 'Ultra-Luxury' | 'Signature' | 'Accessible'> }> = [
  { label: 'Modern UI', tiers: ['Modern UI'] },
  { label: 'Ultra-Luxury', tiers: ['Ultra-Luxury'] },
  { label: 'Signature & Accessible', tiers: ['Signature', 'Accessible'] },
];

interface ProfileSecuritySectionProps {
  services: AppServices;
  user: UserSession | null;
  syncStatus: SyncStatus;
  activeTheme: ThemeId;
  pinEnabled: boolean;
  biometricEnabled: boolean;
  hasSyncPassphrase: boolean;
  onSelectTheme: (theme: ThemeId) => Promise<void> | void;
  onRestored: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onSetPin: (pin: string | null) => Promise<void>;
  onToggleBiometric: (next: boolean) => Promise<void>;
  onSetSyncPassphrase: (pass: string) => Promise<void>;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export function ProfileSecuritySection({
  services,
  user,
  syncStatus,
  activeTheme,
  pinEnabled,
  biometricEnabled,
  hasSyncPassphrase,
  onSelectTheme,
  onRestored,
  onSyncNow,
  onSetPin,
  onToggleBiometric,
  onSetSyncPassphrase,
  onBack,
  onToast,
}: ProfileSecuritySectionProps) {
  const [authMode, setAuthMode] = useState<'signup' | 'signin' | 'reset'>('signup');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [syncPassInput, setSyncPassInput] = useState('');
  const [backupPass, setBackupPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [showAllThemes, setShowAllThemes] = useState(false);
  const [driveConnected, setDriveConnected] = useState(services.driveBackup.isConnected);
  const authRateLimit = useRateLimitState(authMode === 'reset' ? AUTH_RESET_SCOPE : AUTH_SIGNIN_SCOPE);
  const isAuthRateLimited = authMode !== 'signup' && authRateLimit.locked;

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    if (isAuthRateLimited) {
      onToast(`Too many attempts. Wait ${authRateLimit.cooldownLabel} before trying again.`);
      return;
    }
    setBusy(true);
    try {
      if (authMode === 'reset') {
        const msg = await services.auth.resetPassword(email);
        onToast(msg);
        setAuthMode('signin');
        return;
      }
      const res =
        authMode === 'signup'
          ? await services.auth.signUp(email, password, fullName)
          : await services.auth.signIn(email, password);
      onToast(res.message);
      if (res.user) await onSyncNow();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Authentication error.');
    } finally {
      authRateLimit.refresh();
      setBusy(false);
    }
  }

  async function handleExportBackup() {
    if (backupPass.trim().length < 6) {
      onToast('Enter a passphrase (min 6 characters) to encrypt backup.');
      return;
    }
    setBusy(true);
    try {
      const snapshot = await services.vault.exportRawSnapshot();
      const pkg = await createEncryptedBackup(backupPass, snapshot);
      const outcome = await exportOrShareTextFile({
        filename: `checkfirst-${new Date().toISOString().slice(0, 10)}.vaultbak`,
        content: JSON.stringify(pkg, null, 2),
        mimeType: 'application/json',
        shareTitle: 'Save or Share CheckFirst .vaultbak',
      });
      onToast(outcome === 'shared' ? 'Share sheet opened for backup file.' : 'Encrypted backup exported!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Backup export failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleImportBackup(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (backupPass.trim().length < 6) {
      onToast('Enter your backup passphrase first.');
      return;
    }
    setBusy(true);
    try {
      const raw = await file.text();
      const pkg = JSON.parse(raw) as VaultBackupPackage;
      const snapshot = await decryptBackupPackage(backupPass, pkg);
      const count = await services.vault.importRawSnapshot(snapshot);
      await onRestored();
      onToast(`Restored ${count} item${count === 1 ? '' : 's'} cleanly!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not decrypt backup.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDriveSave() {
    if (backupPass.trim().length < 6) {
      onToast('Enter an encryption passphrase (min 6 chars) before Drive upload.');
      return;
    }
    setBusy(true);
    try {
      const msg = await services.driveBackup.uploadEncryptedSnapshot(backupPass, services.vault);
      setDriveConnected(services.driveBackup.isConnected);
      onToast(msg);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Drive upload failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDriveRestore() {
    if (backupPass.trim().length < 6) {
      onToast('Enter your decryption passphrase first.');
      return;
    }
    setBusy(true);
    try {
      const count = await services.driveBackup.restoreEncryptedSnapshot(backupPass, services.vault);
      setDriveConnected(services.driveBackup.isConnected);
      await onRestored();
      onToast(`Restored ${count} encrypted items from Google Drive!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Drive restore failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-4 page-enter">
      <ProfileSubViewHeader title="Settings & Security" onBack={onBack} />

      {/* APPEARANCE */}
      <div className="card-atelier p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-xs font-semibold">
            <Palette className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            Appearance
          </span>
          <button
            type="button"
            onClick={() => setShowAllThemes((v) => !v)}
            className="text-xs font-semibold"
            style={{ color: 'var(--accent)' }}
          >
            {showAllThemes ? 'Hide extra styles' : 'More styles'}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'atelier-ivory', label: 'Daylight', sub: 'Clean Light' },
              { id: 'dark-graphite', label: 'Graphite', sub: 'Clean Dark' },
              { id: 'aurora-velvet', label: 'Aurora Glass', sub: 'Dark Glass' },
            ] as const
          ).map((preset) => {
            const selected = activeTheme === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => void onSelectTheme(preset.id)}
                className="tactile p-2.5 rounded-xl text-left"
                style={{
                  backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                  border: `1px solid ${selected ? 'var(--accent)' : 'var(--border-line)'}`,
                }}
              >
                <div className="text-xs font-semibold flex items-center justify-between gap-1">
                  <span>{preset.label}</span>
                  {selected && <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />}
                </div>
                <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{preset.sub}</div>
              </button>
            );
          })}
        </div>

        {showAllThemes &&
          THEME_GROUPS.map((grp) => {
            const items = THEME_CATALOG.filter((t) => grp.tiers.includes(t.tierLabel));
            return (
              <div key={grp.label} className="space-y-1.5 pt-1">
                <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {grp.label}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {items.map((t) => {
                    const selected = activeTheme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => void onSelectTheme(t.id)}
                        className="tactile p-2.5 rounded-xl flex items-center justify-between gap-2 text-left"
                        style={{
                          backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                          border: `1px solid ${selected ? 'var(--accent)' : 'var(--border-line)'}`,
                        }}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="grid grid-cols-2 gap-0.5 shrink-0 p-0.5 rounded bg-black/10">
                            {t.swatches.map((hex, i) => (
                              <span key={i} className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: hex }} />
                            ))}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-xs truncate">{t.name}</div>
                            <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>{t.era}</div>
                          </div>
                        </div>
                        {selected && <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
      </div>

      {/* ACCOUNT & CLOUD SYNC */}
      <div className="card-atelier p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold flex items-center gap-2">
            <Cloud className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            Account &amp; Sync
          </span>
          <span className="text-[11px] font-semibold capitalize" style={{ color: 'var(--accent)' }}>
            {syncStatus.state}
          </span>
        </div>

        {user ? (
          <div className="space-y-3">
            <div className="surface-subtle p-3 rounded-xl flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{user.fullName}</div>
                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>{user.email}</div>
              </div>
              <span className="text-[11px] font-semibold shrink-0" style={{ color: 'var(--accent)' }}>
                {user.provider}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void onSyncNow()}
                className="tactile py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <RefreshCw className="w-3.5 h-3.5" /> Sync Now
              </button>
              <button
                type="button"
                onClick={async () => {
                  await services.auth.signOut();
                  onToast('Signed out cleanly.');
                }}
                className="tactile surface-subtle py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-1 p-1 surface-subtle rounded-xl">
              <button
                type="button"
                onClick={() => setAuthMode('signup')}
                className="py-1.5 rounded-lg text-xs font-semibold"
                style={{
                  backgroundColor: authMode === 'signup' ? 'var(--bg-card)' : 'transparent',
                  color: authMode === 'signup' ? 'var(--text-main)' : 'var(--text-muted)',
                }}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('signin')}
                className="py-1.5 rounded-lg text-xs font-semibold"
                style={{
                  backgroundColor: authMode === 'signin' ? 'var(--bg-card)' : 'transparent',
                  color: authMode === 'signin' ? 'var(--text-main)' : 'var(--text-muted)',
                }}
              >
                Sign In
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-2.5">
              {authMode === 'signup' && (
                <div className="relative">
                  <User className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
                  <input
                    required
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Full Name"
                    className="w-full pl-9 pr-3 py-2.5 surface-subtle rounded-xl text-xs outline-none"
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
                  className="w-full pl-9 pr-3 py-2.5 surface-subtle rounded-xl text-xs outline-none"
                />
              </div>
              {authMode !== 'reset' && (
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
                  <input
                    required
                    type="password"
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password (min 6 chars)"
                    className="w-full pl-9 pr-3 py-2.5 surface-subtle rounded-xl text-xs outline-none"
                  />
                </div>
              )}
              {isAuthRateLimited && (
                <div
                  className="p-2.5 rounded-xl text-xs font-medium"
                  style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
                >
                  Too many failed attempts. Cooldown active for {authRateLimit.cooldownLabel}.
                </div>
              )}
              <button
                disabled={busy || isAuthRateLimited}
                type="submit"
                className="tactile w-full py-2.5 rounded-xl text-xs font-semibold disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {busy
                  ? 'Working...'
                  : isAuthRateLimited
                    ? `Cooldown (${authRateLimit.cooldownLabel})`
                    : authMode === 'signup'
                      ? 'Create Account & Sync'
                      : authMode === 'signin'
                        ? 'Sign In'
                        : 'Send Reset Link'}
              </button>
            </form>

            <div className="flex items-center justify-between text-xs">
              <button type="button" onClick={() => setAuthMode(authMode === 'reset' ? 'signin' : 'reset')} style={{ color: 'var(--text-muted)' }}>
                {authMode === 'reset' ? 'Back to Sign In' : 'Forgot password?'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await services.auth.signInWithGoogle();
                  onToast(res.message);
                }}
                className="font-semibold"
                style={{ color: 'var(--accent)' }}
              >
                Continue with Google
              </button>
            </div>
          </div>
        )}
      </div>

      {/* PRIVACY PIN & SYNC KEY */}
      <div className="card-atelier p-4 space-y-3">
        <div className="flex items-center justify-between text-xs font-semibold">
          <span className="flex items-center gap-2">
            <Shield className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            App PIN &amp; Encryption Key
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
              className="w-full pl-9 pr-3 py-2 surface-subtle rounded-xl text-xs outline-none"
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
            className="tactile px-3 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {pinEnabled ? 'Update' : 'Enable'}
          </button>
          {pinEnabled && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onSetPin(null)}
              className="tactile surface-subtle px-2.5 py-2 rounded-xl text-xs font-semibold"
            >
              Off
            </button>
          )}
        </div>

        {pinEnabled && (
          <div className="surface-subtle px-3 py-2.5 rounded-xl flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Fingerprint className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
              <div className="min-w-0">
                <div className="text-xs font-semibold">Biometric / Device Lock Unlock</div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Use Android fingerprint or screen lock
                </div>
              </div>
            </div>
            <NativeSwitch
              checked={biometricEnabled}
              ariaLabel="Toggle Biometric Unlock"
              onChange={(next) => void onToggleBiometric(next)}
            />
          </div>
        )}

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
            <input
              type="password"
              value={syncPassInput}
              onChange={(e) => setSyncPassInput(e.target.value)}
              placeholder={hasSyncPassphrase ? 'Sync Encryption Key Active' : 'Optional Cloud Encryption Key'}
              className="w-full pl-9 pr-3 py-2 surface-subtle rounded-xl text-xs outline-none"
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
            className="tactile surface-subtle px-3 py-2 rounded-xl text-xs font-semibold shrink-0"
          >
            {syncPassInput.trim() ? 'Apply' : hasSyncPassphrase ? 'Clear Key' : 'Set Key'}
          </button>
        </div>
      </div>

      {/* ENCRYPTED BACKUP & DRIVE */}
      <div className="card-atelier p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            Encrypted Backup
          </span>
          <span className="text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>AES-256</span>
        </div>

        <div className="relative">
          <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
          <input
            type="password"
            value={backupPass}
            onChange={(e) => setBackupPass(e.target.value)}
            placeholder="Backup passphrase (min 6 chars)"
            className="w-full pl-9 pr-3 py-2 surface-subtle rounded-xl text-xs outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportBackup()}
            className="tactile py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <Download className="w-3.5 h-3.5" /> Export Backup
          </button>
          <label className="tactile surface-subtle py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> Restore File
            <input type="file" accept=".vaultbak,.json" onChange={handleImportBackup} className="hidden" />
          </label>
        </div>

        <div className="pt-2 border-t flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--border-line)' }}>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Google Drive: {services.driveBackup.isConfigured ? (driveConnected ? 'Connected' : 'Ready') : 'Optional'}
          </span>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDriveSave()}
              className="tactile surface-subtle px-3 py-1.5 rounded-xl text-xs font-semibold"
            >
              Save to Drive
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDriveRestore()}
              className="tactile surface-subtle px-3 py-1.5 rounded-xl text-xs font-semibold"
            >
              Restore
            </button>
            {driveConnected && (
              <button
                type="button"
                aria-label="Disconnect Google Drive"
                onClick={() => {
                  services.driveBackup.disconnect();
                  setDriveConnected(false);
                  onToast('Disconnected Google Drive.');
                }}
                className="tactile surface-subtle p-1.5 rounded-xl"
                style={{ color: 'var(--danger-fg)' }}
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
