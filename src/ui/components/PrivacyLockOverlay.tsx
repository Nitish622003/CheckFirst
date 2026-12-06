import { useState, type FormEvent } from 'react';
import { Fingerprint, KeyRound, ShieldCheck } from 'lucide-react';
import {
  buildAttemptFailureMessage,
  recordFailedAttempt,
  resetRateLimit,
  VAULT_PIN_SCOPE,
} from '../../core/utils/authRateLimiter';
import { verifySecretPbkdf2 } from '../../core/utils/vaultBackupCrypto';
import { authenticateDeviceLock, isNativeAndroidApp } from '../../platform/nativeShieldBridge';
import { useRateLimitState } from '../hooks/useRateLimitState';

interface PrivacyLockOverlayProps {
  locked: boolean;
  pinHash: string;
  biometricEnabled?: boolean;
  onUnlock: () => void;
}

export function PrivacyLockOverlay({
  locked,
  pinHash,
  biometricEnabled = true,
  onUnlock,
}: PrivacyLockOverlayProps) {
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const pinRateLimit = useRateLimitState(VAULT_PIN_SCOPE);

  if (!locked) return null;

  async function handlePinSubmit(e: FormEvent) {
    e.preventDefault();
    if (!pin.trim() || busy || pinRateLimit.locked) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const ok = await verifySecretPbkdf2(pin.trim(), pinHash);
      if (ok) {
        resetRateLimit(VAULT_PIN_SCOPE);
        pinRateLimit.refresh();
        setPin('');
        onUnlock();
      } else {
        const nextLock = recordFailedAttempt(VAULT_PIN_SCOPE);
        pinRateLimit.refresh();
        setPin('');
        setErrorMsg(buildAttemptFailureMessage('Incorrect Privacy PIN.', nextLock));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleNativeBiometric() {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await authenticateDeviceLock('Unlock your CheckFirst private vault');
      if (res.authenticated) {
        resetRateLimit(VAULT_PIN_SCOPE);
        pinRateLimit.refresh();
        setPin('');
        onUnlock();
      } else {
        setErrorMsg(res.reason ?? 'Device unlock cancelled or unavailable.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-5"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-main)' }}
    >
      <div
        className="w-full max-w-sm card-atelier p-6 space-y-5 text-center"
        style={{ backgroundColor: 'var(--bg-card)' }}
      >
        <div
          className="w-12 h-12 mx-auto pill-atelier flex items-center justify-center"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          <ShieldCheck className="w-6 h-6" />
        </div>

        <div>
          <h2 className="display-serif text-2xl">CheckFirst Vault Locked</h2>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            Protected on-device with PBKDF2 + AES-256-GCM encryption.
          </p>
        </div>

        <form onSubmit={handlePinSubmit} className="space-y-3">
          <div className="relative">
            <KeyRound
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              autoFocus
              disabled={pinRateLimit.locked}
              type="password"
              inputMode="numeric"
              minLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder={pinRateLimit.locked ? `Locked (${pinRateLimit.cooldownLabel})` : 'Enter Privacy PIN'}
              className="w-full pl-9 pr-3 py-2.5 surface-subtle text-sm text-center tracking-[0.22em] outline-none disabled:opacity-50"
            />
          </div>

          {(pinRateLimit.locked || errorMsg) && (
            <p className="text-xs font-medium" style={{ color: 'var(--danger-fg, var(--danger))' }}>
              {pinRateLimit.locked
                ? `Too many incorrect PIN attempts. Try again in ${pinRateLimit.cooldownLabel}.`
                : errorMsg}
            </p>
          )}

          <button
            disabled={busy || pinRateLimit.locked || pin.trim().length < 4}
            type="submit"
            className="tactile w-full py-2.5 control-atelier text-sm font-semibold disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {busy
              ? 'Verifying...'
              : pinRateLimit.locked
                ? `Locked (${pinRateLimit.cooldownLabel})`
                : 'Unlock Vault'}
          </button>
        </form>

        {isNativeAndroidApp() && biometricEnabled && (
          <button
            type="button"
            disabled={busy}
            onClick={handleNativeBiometric}
            className="tactile w-full py-2.5 surface-subtle text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Fingerprint className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            Unlock with Android Screen Lock / Biometrics
          </button>
        )}
      </div>
    </div>
  );
}
