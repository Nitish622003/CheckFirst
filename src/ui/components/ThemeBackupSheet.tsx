import { useState, type ChangeEvent } from 'react';
import { Check, Cloud, Download, Lock, ShieldCheck, Unlink, Upload, X } from 'lucide-react';
import type { ThemeId, VaultBackupPackage } from '../../core/domain/types';
import type { IRestrictedCloudBackup, IVaultStore } from '../../core/ports/interfaces';
import { createEncryptedBackup, decryptBackupPackage } from '../../core/utils/vaultBackupCrypto';
import { exportOrShareTextFile } from '../../platform/nativeShieldBridge';
import { THEME_CATALOG } from '../../themes/themes';
import { Portal } from './Portal';

interface ThemeBackupSheetProps {
  open: boolean;
  activeTheme: ThemeId;
  vault: IVaultStore;
  driveBackup: IRestrictedCloudBackup;
  onSelectTheme: (theme: ThemeId) => void;
  onRestored: () => Promise<void>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function ThemeBackupSheet({
  open,
  activeTheme,
  vault,
  driveBackup,
  onSelectTheme,
  onRestored,
  onClose,
  onToast,
}: ThemeBackupSheetProps) {
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [driveConnected, setDriveConnected] = useState(driveBackup.isConnected);

  if (!open) return null;

  const groups: Array<{ label: string; tiers: Array<'Modern UI' | 'Ultra-Luxury' | 'Signature' | 'Accessible'> }> = [
    { label: 'Modern UI Movements (Glass • Neo-Brutal • Bento • HUD)', tiers: ['Modern UI'] },
    { label: 'Ultra-Luxury Editions', tiers: ['Ultra-Luxury'] },
    { label: 'Signature & Accessibility', tiers: ['Signature', 'Accessible'] },
  ];

  async function handleExport() {
    if (passphrase.trim().length < 6) {
      onToast('Enter a passphrase (min 6 characters) to encrypt backup.');
      return;
    }
    setBusy(true);
    try {
      const snapshot = await vault.exportRawSnapshot();
      const pkg = await createEncryptedBackup(passphrase, snapshot);
      const outcome = await exportOrShareTextFile({
        filename: `checkfirst-${new Date().toISOString().slice(0, 10)}.vaultbak`,
        content: JSON.stringify(pkg, null, 2),
        mimeType: 'application/json',
        shareTitle: 'Save or Share CheckFirst .vaultbak',
      });
      onToast(outcome === 'shared' ? 'Share sheet opened for .vaultbak!' : 'Encrypted .vaultbak exported!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (passphrase.trim().length < 6) {
      onToast('Enter your backup passphrase first.');
      return;
    }
    setBusy(true);
    try {
      const raw = await file.text();
      const pkg = JSON.parse(raw) as VaultBackupPackage;
      const snapshot = await decryptBackupPackage(passphrase, pkg);
      const count = await vault.importRawSnapshot(snapshot);
      await onRestored();
      onToast(`Restored ${count} item${count === 1 ? '' : 's'} cleanly!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not decrypt backup.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDriveSave() {
    if (passphrase.trim().length < 6) {
      onToast('Enter an encryption passphrase (min 6 chars) before Drive upload.');
      return;
    }
    setBusy(true);
    try {
      const msg = await driveBackup.uploadEncryptedSnapshot(passphrase, vault);
      setDriveConnected(driveBackup.isConnected);
      onToast(msg);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Drive upload failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDriveRestore() {
    if (passphrase.trim().length < 6) {
      onToast('Enter your decryption passphrase first.');
      return;
    }
    setBusy(true);
    try {
      const count = await driveBackup.restoreEncryptedSnapshot(passphrase, vault);
      setDriveConnected(driveBackup.isConnected);
      await onRestored();
      onToast(`Restored ${count} encrypted items from your Google Drive!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Drive restore failed.');
    } finally {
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
          className="relative z-10 w-full sm:max-w-2xl max-h-[86dvh] overflow-y-auto overscroll-contain card-atelier sheet-atelier p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-5"
          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
        >
        <div className="sm:hidden flex justify-center -mt-1 pb-1">
          <span className="w-10 h-1 rounded-full opacity-40" style={{ backgroundColor: 'var(--text-muted)' }} />
        </div>
        <div className="flex items-start justify-between gap-4 pb-3 border-b" style={{ borderColor: 'var(--border-line)' }}>
          <div>
            <h2 className="display-serif text-2xl leading-tight">Design Studio (11 Themes) &amp; Zero-Breach Backups</h2>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Switch between Liquid Glass, Neo-Brutalism, Clay Bento, Kinetic HUD, Luxury Vaults &amp; Accessible Clarity.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="tactile p-2 pill-atelier"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* THEME GROUPS */}
        <div className="space-y-4">
          {groups.map((grp) => {
            const items = THEME_CATALOG.filter((t) => grp.tiers.includes(t.tierLabel));
            return (
              <div key={grp.label} className="space-y-2">
                <div className="mono-tabular text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  {grp.label}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {items.map((t) => {
                    const selected = activeTheme === t.id;
                    return (
                      <button
                        key={t.id}
                        onClick={() => onSelectTheme(t.id)}
                        className="tactile p-3 control-atelier flex items-center justify-between gap-2.5 text-left"
                        style={{
                          backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                          border: `var(--border-w) solid ${selected ? 'var(--accent)' : 'var(--border-line)'}`,
                        }}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="grid grid-cols-2 gap-0.5 shrink-0 p-1 rounded bg-black/10">
                            {t.swatches.map((hex, i) => (
                              <span key={i} className="w-3 h-3 rounded-xs" style={{ backgroundColor: hex }} />
                            ))}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-xs truncate">{t.name}</div>
                            <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                              {t.era}
                            </div>
                          </div>
                        </div>
                        <span
                          className="w-5 h-5 pill-atelier flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: selected ? 'var(--accent)' : 'transparent',
                            color: selected ? 'var(--accent-ink)' : 'var(--text-muted)',
                          }}
                        >
                          {selected && <Check className="w-3 h-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* ZERO-BREACH BACKUP OPTIONS: MANUAL OR RESTRICTED GOOGLE DRIVE */}
        <div className="surface-subtle p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <span className="text-sm font-semibold">Client-Side Encrypted Backup (AES-256-GCM)</span>
            </div>
            <span className="mono-tabular text-[10px] uppercase" style={{ color: 'var(--accent)' }}>
              Zero-Knowledge
            </span>
          </div>

          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Encrypted locally on your device before leaving. Choose manual file saving OR optional restricted Google Drive (
            <code>drive.file</code> scope only—CheckFirst cannot view any other Drive file and stores zero Drive tokens on servers).
          </p>

          <div className="relative">
            <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Encryption passphrase (min 6 chars)"
              className="w-full pl-8 pr-3 py-2 control-atelier text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              disabled={busy}
              onClick={handleExport}
              className="tactile control-atelier py-2 px-3 text-xs font-semibold flex items-center justify-center gap-1.5"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Download className="w-3.5 h-3.5" /> Manual Download (.vaultbak)
            </button>
            <label
              className="tactile control-atelier py-2 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            >
              <Upload className="w-3.5 h-3.5" /> Manual Upload Restore
              <input type="file" accept=".vaultbak,.json" onChange={handleImport} className="hidden" />
            </label>
          </div>

          <div className="pt-2 border-t flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--border-line)' }}>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <strong style={{ color: 'var(--text-main)' }}>Optional Google Drive (Restricted `drive.file`):</strong>{' '}
              {driveBackup.isConfigured
                ? driveConnected
                  ? 'Connected (volatile RAM token)'
                  : 'Ready to authorize on demand'
                : 'Add VITE_GOOGLE_CLIENT_ID in .env to enable'}
            </div>
            <div className="flex gap-1.5">
              <button
                disabled={busy}
                onClick={handleDriveSave}
                className="tactile control-atelier px-2.5 py-1.5 text-[11px] font-semibold flex items-center gap-1"
                style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
              >
                <Cloud className="w-3 h-3" /> Save to My Drive
              </button>
              <button
                disabled={busy}
                onClick={handleDriveRestore}
                className="tactile control-atelier px-2.5 py-1.5 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
              >
                Restore from Drive
              </button>
              {driveConnected && (
                <button
                  onClick={() => {
                    driveBackup.disconnect();
                    setDriveConnected(false);
                    onToast('Revoked Google Drive access token.');
                  }}
                  className="tactile control-atelier p-1.5"
                  title="Revoke Drive Token"
                  style={{ color: 'var(--danger-fg)' }}
                >
                  <Unlink className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      </div>
    </Portal>
  );
}
