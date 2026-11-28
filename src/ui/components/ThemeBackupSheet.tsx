import { useState, type ChangeEvent } from 'react';
import { Check, Download, Lock, ShieldCheck, Upload, X } from 'lucide-react';
import type { ThemeId, VaultBackupPackage } from '../../core/domain/types';
import type { IVaultStore } from '../../core/ports/interfaces';
import { createEncryptedBackup, decryptBackupPackage } from '../../core/utils/vaultBackupCrypto';
import { THEME_CATALOG } from '../../themes/themes';

interface ThemeBackupSheetProps {
  open: boolean;
  activeTheme: ThemeId;
  vault: IVaultStore;
  onSelectTheme: (theme: ThemeId) => void;
  onRestored: () => Promise<void>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function ThemeBackupSheet({
  open,
  activeTheme,
  vault,
  onSelectTheme,
  onRestored,
  onClose,
  onToast,
}: ThemeBackupSheetProps) {
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  async function handleExport() {
    if (passphrase.trim().length < 6) {
      onToast('Enter a passphrase (min 6 characters) to encrypt backup.');
      return;
    }
    setBusy(true);
    try {
      const snapshot = await vault.exportRawSnapshot();
      const pkg = await createEncryptedBackup(passphrase, snapshot);
      const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `checkfirst-${new Date().toISOString().slice(0, 10)}.vaultbak`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onToast('Encrypted .vaultbak exported!');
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ background: 'rgba(0, 0, 0, 0.6)', backdropFilter: 'blur(6px)' }}
    >
      <div className="absolute inset-0" onClick={onClose} />
      <div
        className="relative z-10 w-full sm:max-w-xl max-h-[90vh] overflow-y-auto card-atelier p-5 sm:p-6 space-y-5"
        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
      >
        <div className="flex items-start justify-between gap-4 pb-3 border-b" style={{ borderColor: 'var(--border-line)' }}>
          <div>
            <h2 className="display-serif text-2xl leading-tight">Atelier Themes &amp; Portable Backup</h2>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Each theme transforms surface geometry, border physics, glass/linen materiality &amp; typography.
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

        {/* DISTINCT ARCHITECTURAL THEMES */}
        <div className="grid grid-cols-1 gap-2.5">
          {THEME_CATALOG.map((t) => {
            const selected = activeTheme === t.id;
            return (
              <button
                key={t.id}
                onClick={() => onSelectTheme(t.id)}
                className="tactile w-full p-3.5 control-atelier flex items-center justify-between gap-3 text-left"
                style={{
                  backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                  border: `var(--border-w) solid ${selected ? 'var(--accent)' : 'var(--border-line)'}`,
                }}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="grid grid-cols-2 gap-0.5 shrink-0 p-1 rounded-lg bg-black/10">
                    {t.swatches.map((hex, i) => (
                      <span key={i} className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: hex }} />
                    ))}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm">{t.name}</span>
                      <span className="mono-tabular text-[10px] uppercase" style={{ color: 'var(--accent)' }}>
                        {t.era}
                      </span>
                      {t.tierLabel === 'Ultra-Luxury' && (
                        <span
                          className="text-[9px] font-bold uppercase px-1.5 py-0.5 pill-atelier"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                        >
                          Luxury
                        </span>
                      )}
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {t.tagline}
                    </div>
                  </div>
                </div>
                <span
                  className="w-6 h-6 pill-atelier flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: selected ? 'var(--accent)' : 'transparent',
                    color: selected ? 'var(--accent-ink)' : 'var(--text-muted)',
                  }}
                >
                  {selected && <Check className="w-3.5 h-3.5" />}
                </span>
              </button>
            );
          })}
        </div>

        {/* ENCRYPTED BACKUP */}
        <div className="surface-subtle p-4 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <div className="text-sm font-semibold">Portable Encrypted Backup (.vaultbak)</div>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Save a PBKDF2 + AES-256-GCM encrypted snapshot anywhere (Google Drive, iCloud, PC) in addition to your account sync.
          </p>
          <div className="relative">
            <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Backup passphrase (min 6 chars)"
              className="w-full pl-8 pr-3 py-2 control-atelier text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              disabled={busy}
              onClick={handleExport}
              className="tactile control-atelier py-2 px-3 text-xs font-semibold flex items-center justify-center gap-1.5"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Download className="w-3.5 h-3.5" /> Export File
            </button>
            <label
              className="tactile control-atelier py-2 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            >
              <Upload className="w-3.5 h-3.5" /> Restore File
              <input type="file" accept=".vaultbak,.json" onChange={handleImport} className="hidden" />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
