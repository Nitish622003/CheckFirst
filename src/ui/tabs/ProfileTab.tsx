import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  BellRing,
  Camera,
  Check,
  ChevronRight,
  Cloud,
  Cpu,
  Download,
  EyeOff,
  FileText,
  FileUp,
  Fingerprint,
  History,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Palette,
  Pencil,
  Pin,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlink,
  Upload,
  User,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import type {
  CheckHistoryRecord,
  DocType,
  DocumentRecord,
  NeuralStatus,
  SyncStatus,
  ThemeId,
  UserSession,
  VaultBackupPackage,
} from '../../core/domain/types';
import { SEED_THREAT_DOMAINS_LIST } from '../../core/engines/threatSeedList';
import type { AppServices } from '../../core/ports/interfaces';
import {
  detectCurrencySymbol,
  formatDocTypeLabel,
  formatMinorCurrency,
  formatShortDate,
  newId,
  nowUtc,
  resolveCleanDocTitle,
} from '../../core/utils/ids';
import { createEncryptedBackup, decryptBackupPackage } from '../../core/utils/vaultBackupCrypto';
import {
  configureNativeAutomation,
  exportOrShareTextFile,
  fetchNativeShieldStatus,
  isNativeAndroidApp,
  openAndroidLinkHandlerSettings,
  openAndroidNotificationListenerSettings,
  toggleAndroidDnsShield,
  triggerHaptic,
  type ShieldStatusNative,
} from '../../platform/nativeShieldBridge';
import { THEME_CATALOG } from '../../themes/themes';
import { ConfirmClearButton } from '../components/ConfirmClearButton';
import { DocumentEditForm } from '../components/DocumentEditForm';
import { NativeSwitch } from '../components/NativeSwitch';
import { Portal } from '../components/Portal';

export type ProfileSection = 'overview' | 'library' | 'history' | 'permissions' | 'settings';

interface ProfileTabProps {
  section: ProfileSection;
  onSectionChange: (next: ProfileSection) => void;
  onBackFromProfile: () => void;
  services: AppServices;
  user: UserSession | null;
  syncStatus: SyncStatus;
  neuralStatus: NeuralStatus;
  activeTheme: ThemeId;
  pinEnabled: boolean;
  biometricEnabled: boolean;
  hasSyncPassphrase: boolean;
  autoFileEnabled: boolean;
  documents: Array<DocumentRecord & { semanticScore?: number }>;
  checkHistory: CheckHistoryRecord[];
  query: string;
  onToggleAutoFile: (next: boolean) => void;
  onGmailAutoSync: (useSample?: boolean) => Promise<void>;
  onDisconnectGmail: () => void;
  onScanScreenshotsNow: () => Promise<void>;
  onQueryChange: (q: string) => void;
  onRefresh: () => Promise<void>;
  onClearHistory: (ids?: string[]) => Promise<void>;
  onSendToCheck: (text: string) => void;
  onOpenGuard: () => void;
  onOpenVault: () => void;
  onSelectTheme: (theme: ThemeId) => Promise<void> | void;
  onRestored: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onSetPin: (pin: string | null) => Promise<void>;
  onToggleBiometric: (next: boolean) => Promise<void>;
  onSetSyncPassphrase: (pass: string) => Promise<void>;
  onToast: (msg: string, undoAction?: () => Promise<void>) => void;
}

export function ProfileTab({
  section,
  onSectionChange,
  onBackFromProfile,
  services,
  user,
  syncStatus,
  neuralStatus,
  activeTheme,
  pinEnabled,
  biometricEnabled,
  hasSyncPassphrase,
  autoFileEnabled,
  documents,
  checkHistory,
  query,
  onToggleAutoFile,
  onGmailAutoSync,
  onDisconnectGmail,
  onScanScreenshotsNow,
  onQueryChange,
  onRefresh,
  onClearHistory,
  onSendToCheck,
  onOpenGuard,
  onOpenVault,
  onSelectTheme,
  onRestored,
  onSyncNow,
  onSetPin,
  onToggleBiometric,
  onSetSyncPassphrase,
  onToast,
}: ProfileTabProps) {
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
  const [gmailBusy, setGmailBusy] = useState(false);
  const [detailDoc, setDetailDoc] = useState<DocumentRecord | null>(null);
  const [editingDoc, setEditingDoc] = useState(false);

  // Settings / Account state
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

  useEffect(() => {
    if (section === 'permissions' || section === 'settings') {
      void fetchNativeShieldStatus().then(setNativeStatus);
    }
  }, [section]);

  async function handleLibraryUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      onToast(`Adding ${file.name} to library...`);
      const extracted = await services.ocr.extractFromFile(file, { enhanceContrast: true });
      const lower = extracted.text.toLowerCase();
      const inferredType: DocType = /pnr|boarding|flight|train|seat/.test(lower)
        ? 'ticket'
        : /lease|agreement|terms|non-refundable/.test(lower)
          ? 'contract'
          : /electricity|gst|invoice|bill/.test(lower)
            ? 'bill'
            : 'receipt';
      const vec = await services.neural.embed(extracted.text);
      await services.vault.saveDocument({
        id: newId(),
        schemaVersion: 2,
        docType: inferredType,
        title: file.name.replace(/\.[^.]+$/, ''),
        rawText: extracted.text,
        imagePreviewDataUrl: extracted.previewDataUrl,
        embedding: vec ?? undefined,
        mimeType: file.type,
        currency: detectCurrencySymbol(extracted.text),
        docDateUtc: nowUtc(),
        createdAtUtc: nowUtc(),
        updatedAtUtc: nowUtc(),
      });
      await onRefresh();
      onToast(`Added "${file.name}" to your Library.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not add file.');
    }
  }

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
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

  const themeGroups: Array<{ label: string; tiers: Array<'Modern UI' | 'Ultra-Luxury' | 'Signature' | 'Accessible'> }> = [
    { label: 'Modern UI', tiers: ['Modern UI'] },
    { label: 'Ultra-Luxury', tiers: ['Ultra-Luxury'] },
    { label: 'Signature & Accessible', tiers: ['Signature', 'Accessible'] },
  ];

  // SUB-VIEW TOP HEADER (<- Profile)
  function SubViewHeader({ title, rightSlot }: { title: string; rightSlot?: React.ReactNode }) {
    return (
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            onSectionChange('overview');
          }}
          className="tactile flex items-center gap-2 text-sm font-bold"
        >
          <span className="w-8 h-8 rounded-full surface-subtle flex items-center justify-center">
            <ArrowLeft className="w-4 h-4" />
          </span>
          <span>{title}</span>
        </button>
        {rightSlot}
      </div>
    );
  }

  /* ============================================================================
     1. OVERVIEW (GOOGLE PAY / AMAZON MENU LIST PATTERN — ZERO CRAMPED TABS)
     ============================================================================ */
  if (section === 'overview') {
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
                  {documents.length}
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
                  {checkHistory.length}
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
                  className="pill-atelier px-2 py-0.5 text-[10px] font-semibold"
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
                  className="pill-atelier px-2 py-0.5 text-[10px] font-semibold"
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

  /* ============================================================================
     2. UPLOADED LIBRARY (CLEAN SEARCH-FIRST DOCUMENT LOOKUP ONLY — NOT FULL VAULT)
     ============================================================================ */
  if (section === 'library') {
    return (
      <div className="max-w-3xl mx-auto space-y-4 page-enter">
        <SubViewHeader
          title="Uploaded Library"
          rightSlot={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenVault}
                className="tactile surface-subtle px-3 py-1.5 rounded-full text-xs font-semibold"
              >
                Open Vault
              </button>
              <label
                className="tactile px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <FileUp className="w-3.5 h-3.5" /> Upload
                <input type="file" accept="image/*,.pdf,.txt,.eml" onChange={handleLibraryUpload} className="hidden" />
              </label>
            </div>
          }
        />

        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search uploaded PDFs, bills, tickets, leases..."
            className="w-full pl-10 pr-4 py-3 card-atelier text-sm outline-none"
          />
        </div>

        {documents.length === 0 ? (
          <div className="card-atelier p-8 text-center space-y-2">
            <div className="text-sm font-semibold">No matching documents</div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Upload a PDF or photo here, or manage all filters inside the Vault tab.
            </p>
          </div>
        ) : (
          <div className="card-atelier divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
            {documents.map((doc) => {
              const displayTitle = resolveCleanDocTitle(doc.title, doc.rawText);
              const dateLabel = formatShortDate(doc.docDateUtc ?? doc.createdAtUtc);
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => {
                    setEditingDoc(false);
                    setDetailDoc(doc);
                  }}
                  className="tactile w-full px-4 py-4 flex items-start justify-between gap-3.5 text-left"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      <FileText className="w-4.5 h-4.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold leading-snug line-clamp-2">
                        {displayTitle}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <span className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold surface-subtle" style={{ color: 'var(--text-main)' }}>
                          {formatDocTypeLabel(doc.docType)}
                        </span>
                        {doc.merchant && <span>{doc.merchant}</span>}
                        {doc.merchant && dateLabel && <span aria-hidden="true">·</span>}
                        {dateLabel && <span className="tabular">{dateLabel}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 flex flex-col items-end gap-1.5 pt-0.5">
                    {doc.amountMinor ? (
                      <span className="mono-tabular text-[13.5px] font-bold">
                        {formatMinorCurrency(doc.amountMinor, doc.currency)}
                      </span>
                    ) : (
                      <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                    )}
                    {doc.pinned && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        <Pin className="w-2.5 h-2.5" /> Pinned
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {detailDoc && (
          <Portal onClose={() => setDetailDoc(null)}>
            <div
              className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4"
              style={{ backgroundColor: 'rgba(0, 0, 0, 0.56)' }}
            >
              <div className="absolute inset-0" onClick={() => setDetailDoc(null)} />
              <div
                className="relative z-10 w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-3.5 max-h-[84dvh] overflow-y-auto overscroll-contain shadow-2xl"
                style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] uppercase font-bold" style={{ color: 'var(--accent)' }}>
                      {formatDocTypeLabel(detailDoc.docType)}
                    </span>
                    <h2 className="text-lg font-bold mt-0.5 leading-snug">{resolveCleanDocTitle(detailDoc.title, detailDoc.rawText)}</h2>
                    <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                      {detailDoc.merchant ? `${detailDoc.merchant} · ` : ''}
                      {formatShortDate(detailDoc.docDateUtc ?? detailDoc.createdAtUtc)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditingDoc((v) => !v)}
                      aria-label="Edit document"
                      className="p-2 rounded-full surface-subtle"
                    >
                      <Pencil className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    </button>
                    <button type="button" onClick={() => setDetailDoc(null)} className="p-2 rounded-full surface-subtle">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {editingDoc && (
                  <DocumentEditForm
                    doc={detailDoc}
                    onCancel={() => setEditingDoc(false)}
                    onSave={async (updated) => {
                      await services.vault.saveDocument(updated);
                      setDetailDoc(updated);
                      setEditingDoc(false);
                      await onRefresh();
                      onToast('Document updated');
                    }}
                  />
                )}

                {detailDoc.imagePreviewDataUrl && (
                  <img
                    src={detailDoc.imagePreviewDataUrl}
                    alt={detailDoc.title}
                    className="w-full max-h-48 object-contain rounded-xl bg-black/5"
                  />
                )}

                <pre className="surface-subtle p-3.5 rounded-xl text-xs whitespace-pre-wrap font-sans leading-relaxed max-h-56 overflow-y-auto">
                  {detailDoc.rawText}
                </pre>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const raw = detailDoc.rawText;
                      setDetailDoc(null);
                      onSendToCheck(raw);
                    }}
                    className="tactile py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    <ShieldAlert className="w-3.5 h-3.5" /> Inspect
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await services.vault.togglePinDocument(detailDoc.id);
                      await onRefresh();
                      setDetailDoc(null);
                    }}
                    className="tactile surface-subtle py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1"
                  >
                    <Pin className="w-3.5 h-3.5" /> {detailDoc.pinned ? 'Unpin' : 'Pin'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const deletedId = detailDoc.id;
                      await services.vault.deleteDocument(deletedId);
                      await onRefresh();
                      setDetailDoc(null);
                      onToast('Removed from Library', async () => {
                        await services.vault.restoreDeleted({ documentIds: [deletedId] });
                        await onRefresh();
                      });
                    }}
                    className="tactile surface-subtle py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1"
                    style={{ color: 'var(--danger-fg)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </div>
            </div>
          </Portal>
        )}
      </div>
    );
  }

  /* ============================================================================
     3. SCAN HISTORY
     ============================================================================ */
  if (section === 'history') {
    return (
      <div className="max-w-3xl mx-auto space-y-4 page-enter">
        <SubViewHeader
          title={`Scan History (${checkHistory.length})`}
          rightSlot={
            checkHistory.length > 0 ? (
              <ConfirmClearButton compact label="Clear All" count={checkHistory.length} onConfirm={() => onClearHistory()} />
            ) : undefined
          }
        />

        {checkHistory.length === 0 ? (
          <div className="card-atelier p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            No scan history yet. Check a link, SMS, or bill to see it here.
          </div>
        ) : (
          <div className="card-atelier divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
            {checkHistory.map((h) => {
              const dotColor =
                h.riskLevel === 'high' ? 'var(--danger-fg)' : h.riskLevel === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)';
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => onSendToCheck(h.fullText || h.snippet)}
                  className="tactile w-full p-4 flex items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0 mt-1.5" style={{ backgroundColor: dotColor }} />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold leading-snug line-clamp-2">{h.headline}</div>
                      <div className="text-xs mt-1 line-clamp-1" style={{ color: 'var(--text-muted)' }}>
                        {h.snippet}
                      </div>
                      <div className="mt-2 flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <span className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold capitalize surface-subtle" style={{ color: 'var(--text-main)' }}>
                          {h.kind.replace('_', ' ')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular">{formatShortDate(h.analyzedAtUtc)}</span>
                      </div>
                    </div>
                  </div>
                  <span className="tabular text-xs font-bold shrink-0" style={{ color: dotColor }}>
                    {h.score}%
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  /* ============================================================================
     4. PERMISSIONS & AI
     ============================================================================ */
  if (section === 'permissions') {
    return (
      <div className="max-w-2xl mx-auto space-y-4 page-enter">
        <SubViewHeader title="Permissions & AI" />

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
                const res = await toggleAndroidDnsShield(!nativeStatus.dnsShieldActive, SEED_THREAT_DOMAINS_LIST);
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

  /* ============================================================================
     5. SETTINGS (APPEARANCE, ACCOUNT, PIN LOCK, ENCRYPTED BACKUP)
     ============================================================================ */
  return (
    <div className="max-w-2xl mx-auto space-y-4 page-enter">
      <SubViewHeader title="Settings & Security" />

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
          themeGroups.map((grp) => {
            const items = THEME_CATALOG.filter((t) => grp.tiers.includes(t.tierLabel));
            return (
              <div key={grp.label} className="space-y-1.5 pt-1">
                <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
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
                            <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>{t.era}</div>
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
              <button
                disabled={busy}
                type="submit"
                className="tactile w-full py-2.5 rounded-xl text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {busy
                  ? 'Working...'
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
