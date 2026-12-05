import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  BellRing,
  Camera,
  Check,
  ChevronRight,
  Cloud,
  Cpu,
  Download,
  EyeOff,
  FileText,
  History,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Palette,
  RefreshCw,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Unlink,
  Upload,
  User,
  Wifi,
  Zap,
} from 'lucide-react';
import type {
  CheckHistoryRecord,
  DeadlineRecord,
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
import { NativeSwitch } from '../components/NativeSwitch';
import { MobileVaultScreen } from '../mobile/MobileVaultScreen';
import { VaultTab } from './VaultTab';

export type ProfileSection = 'library' | 'history' | 'permissions' | 'settings';

interface ProfileTabProps {
  section: ProfileSection;
  onSectionChange: (next: ProfileSection) => void;
  isMobile: boolean;
  services: AppServices;
  user: UserSession | null;
  syncStatus: SyncStatus;
  neuralStatus: NeuralStatus;
  activeTheme: ThemeId;
  pinEnabled: boolean;
  hasSyncPassphrase: boolean;
  autoFileEnabled: boolean;
  documents: Array<DocumentRecord & { semanticScore?: number }>;
  deadlines: DeadlineRecord[];
  checkHistory: CheckHistoryRecord[];
  query: string;
  filterType: DocType | 'all';
  pinnedOnly: boolean;
  onToggleAutoFile: (next: boolean) => void;
  onGmailAutoSync: (useSample?: boolean) => Promise<void>;
  onDisconnectGmail: () => void;
  onScanScreenshotsNow: () => Promise<void>;
  onQueryChange: (q: string) => void;
  onFilterChange: (f: DocType | 'all') => void;
  onPinnedOnlyChange: (p: boolean) => void;
  onRefresh: () => Promise<void>;
  onClearDocuments: (ids?: string[]) => Promise<void>;
  onClearHistory: (ids?: string[]) => Promise<void>;
  onSendToCheck: (text: string) => void;
  onOpenGuard: () => void;
  onSelectTheme: (theme: ThemeId) => Promise<void> | void;
  onRestored: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onSetPin: (pin: string | null) => Promise<void>;
  onSetSyncPassphrase: (pass: string) => Promise<void>;
  onToast: (msg: string) => void;
}

const SECTION_ITEMS: Array<{ id: ProfileSection; label: string; Icon: typeof FileText }> = [
  { id: 'library', label: 'Library', Icon: FileText },
  { id: 'history', label: 'History', Icon: History },
  { id: 'permissions', label: 'Permissions', Icon: ShieldCheck },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

export function ProfileTab({
  section,
  onSectionChange,
  isMobile,
  services,
  user,
  syncStatus,
  neuralStatus,
  activeTheme,
  pinEnabled,
  hasSyncPassphrase,
  autoFileEnabled,
  documents,
  deadlines,
  checkHistory,
  query,
  filterType,
  pinnedOnly,
  onToggleAutoFile,
  onGmailAutoSync,
  onDisconnectGmail,
  onScanScreenshotsNow,
  onQueryChange,
  onFilterChange,
  onPinnedOnlyChange,
  onRefresh,
  onClearDocuments,
  onClearHistory,
  onSendToCheck,
  onOpenGuard,
  onSelectTheme,
  onRestored,
  onSyncNow,
  onSetPin,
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
      onToast(outcome === 'shared' ? 'Share sheet opened for .vaultbak!' : 'Encrypted .vaultbak exported!');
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

  return (
    <div className="space-y-4">
      {/* PROFILE IDENTITY HEADER */}
      <div className="card-atelier rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-sm shrink-0"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {user ? user.fullName.slice(0, 2).toUpperCase() : 'CF'}
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm sm:text-base truncate">{user ? user.fullName : 'Local Profile'}</div>
            <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
              {user ? user.email : `${documents.length} library docs · ${checkHistory.length} checks`}
            </div>
          </div>
        </div>

        <span
          className="pill-atelier px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1.5 shrink-0"
          style={
            neuralStatus.state === 'ready'
              ? { backgroundColor: 'var(--safe-bg)', color: 'var(--safe-fg)' }
              : neuralStatus.state === 'error'
                ? { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }
                : { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }
          }
        >
          <Cpu className="w-3 h-3" />
          {neuralStatus.state === 'ready'
            ? 'Smart AI On'
            : neuralStatus.state === 'error'
              ? 'Fast Rules'
              : `Warming AI (${neuralStatus.progressPct || 15}%)`}
        </span>
      </div>

      {/* SECTION NAVIGATION PILLS: LIBRARY | HISTORY | PERMISSIONS | SETTINGS */}
      <div className="grid grid-cols-4 gap-1 p-1 surface-subtle rounded-2xl">
        {SECTION_ITEMS.map(({ id, label, Icon }) => {
          const active = section === id;
          const badge = id === 'library' ? documents.length : id === 'history' ? checkHistory.length : null;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                triggerHaptic(6);
                onSectionChange(id);
              }}
              className="tactile py-2 px-1.5 rounded-xl text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
              style={{
                backgroundColor: active ? 'var(--bg-card)' : 'transparent',
                color: active ? 'var(--accent)' : 'var(--text-muted)',
                boxShadow: active ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
              }}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{label}</span>
              {badge !== null && badge > 0 && (
                <span className="hidden sm:inline mono-tabular text-[10px] opacity-75">({badge})</span>
              )}
            </button>
          );
        })}
      </div>

      {/* LIBRARY SECTION */}
      {section === 'library' &&
        (isMobile ? (
          <MobileVaultScreen
            embeddedSubView="docs"
            services={services}
            neuralStatus={neuralStatus}
            documents={documents}
            deadlines={deadlines}
            checkHistory={checkHistory}
            query={query}
            filterType={filterType}
            pinnedOnly={pinnedOnly}
            autoFileEnabled={autoFileEnabled}
            onToggleAutoFile={onToggleAutoFile}
            onGmailAutoSync={onGmailAutoSync}
            onDisconnectGmail={onDisconnectGmail}
            onScanScreenshotsNow={onScanScreenshotsNow}
            onQueryChange={onQueryChange}
            onFilterChange={onFilterChange}
            onPinnedOnlyChange={onPinnedOnlyChange}
            onRefresh={onRefresh}
            onClearDocuments={onClearDocuments}
            onClearHistory={onClearHistory}
            onSendToCheck={onSendToCheck}
            onToast={onToast}
          />
        ) : (
          <VaultTab
            embeddedSubView="docs"
            services={services}
            neuralStatus={neuralStatus}
            documents={documents}
            deadlines={deadlines}
            checkHistory={checkHistory}
            query={query}
            filterType={filterType}
            pinnedOnly={pinnedOnly}
            autoFileEnabled={autoFileEnabled}
            onToggleAutoFile={onToggleAutoFile}
            onGmailAutoSync={onGmailAutoSync}
            onDisconnectGmail={onDisconnectGmail}
            onScanScreenshotsNow={onScanScreenshotsNow}
            onQueryChange={onQueryChange}
            onFilterChange={onFilterChange}
            onPinnedOnlyChange={onPinnedOnlyChange}
            onRefresh={onRefresh}
            onClearDocuments={onClearDocuments}
            onClearHistory={onClearHistory}
            onSendToCheck={onSendToCheck}
            onToast={onToast}
          />
        ))}

      {/* HISTORY SECTION */}
      {section === 'history' &&
        (isMobile ? (
          <MobileVaultScreen
            embeddedSubView="history"
            services={services}
            neuralStatus={neuralStatus}
            documents={documents}
            deadlines={deadlines}
            checkHistory={checkHistory}
            query={query}
            filterType={filterType}
            pinnedOnly={pinnedOnly}
            autoFileEnabled={autoFileEnabled}
            onToggleAutoFile={onToggleAutoFile}
            onGmailAutoSync={onGmailAutoSync}
            onDisconnectGmail={onDisconnectGmail}
            onScanScreenshotsNow={onScanScreenshotsNow}
            onQueryChange={onQueryChange}
            onFilterChange={onFilterChange}
            onPinnedOnlyChange={onPinnedOnlyChange}
            onRefresh={onRefresh}
            onClearDocuments={onClearDocuments}
            onClearHistory={onClearHistory}
            onSendToCheck={onSendToCheck}
            onToast={onToast}
          />
        ) : (
          <VaultTab
            embeddedSubView="history"
            services={services}
            neuralStatus={neuralStatus}
            documents={documents}
            deadlines={deadlines}
            checkHistory={checkHistory}
            query={query}
            filterType={filterType}
            pinnedOnly={pinnedOnly}
            autoFileEnabled={autoFileEnabled}
            onToggleAutoFile={onToggleAutoFile}
            onGmailAutoSync={onGmailAutoSync}
            onDisconnectGmail={onDisconnectGmail}
            onScanScreenshotsNow={onScanScreenshotsNow}
            onQueryChange={onQueryChange}
            onFilterChange={onFilterChange}
            onPinnedOnlyChange={onPinnedOnlyChange}
            onRefresh={onRefresh}
            onClearDocuments={onClearDocuments}
            onClearHistory={onClearHistory}
            onSendToCheck={onSendToCheck}
            onToast={onToast}
          />
        ))}

      {/* PERMISSIONS SECTION */}
      {section === 'permissions' && (
        <div className="space-y-3.5">
          {/* 100% OFFLINE AI STATUS */}
          <div className="card-atelier rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Cpu className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <span>Offline Neural Engine (Always-On)</span>
              </div>
              <span
                className="mono-tabular text-[10px] font-bold uppercase px-2 py-0.5 rounded-full"
                style={{
                  backgroundColor: neuralStatus.state === 'error' ? 'var(--warn-bg)' : 'var(--safe-bg)',
                  color: neuralStatus.state === 'error' ? 'var(--warn-fg)' : 'var(--safe-fg)',
                }}
              >
                {neuralStatus.state}
              </span>
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {neuralStatus.detail} · Bundled locally with silent rule+ML emergency fallback.
            </p>
            {neuralStatus.state === 'downloading' && (
              <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-line)' }}>
                <div className="h-full transition-all" style={{ width: `${neuralStatus.progressPct}%`, backgroundColor: 'var(--accent)' }} />
              </div>
            )}
          </div>

          {/* DEVICE & ANDROID PERMISSIONS CHECKLIST */}
          <div className="card-atelier rounded-2xl divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Smartphone className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Default Link Handler</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {nativeStatus.isDefaultBrowserRole ? 'Granted' : nativeStatus.isNativeAndroid ? 'Needs Android setting' : 'Android APK only'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (nativeStatus.isNativeAndroid) void openAndroidLinkHandlerSettings();
                  else onToast('Available on the Android APK build.');
                }}
                className="tactile surface-subtle px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 shrink-0"
              >
                Configure <ChevronRight className="w-3 h-3" />
              </button>
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <BellRing className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Notification Access</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {nativeStatus.notificationAccessGranted ? 'Granted' : 'Blocked by OS'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (nativeStatus.isNativeAndroid) void openAndroidNotificationListenerSettings();
                  else onToast('Available on the Android APK build.');
                }}
                className="tactile surface-subtle px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 shrink-0"
              >
                {nativeStatus.notificationAccessGranted ? 'Manage' : 'Grant'} <ChevronRight className="w-3 h-3" />
              </button>
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Camera className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Photos &amp; Screenshot Access</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {nativeStatus.mediaPermissionGranted ? 'Granted' : 'Requested on scan'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onScanScreenshotsNow()}
                className="tactile px-2.5 py-1.5 rounded-lg text-[11px] font-semibold shrink-0"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                Scan Now
              </button>
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Wifi className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">On-Device DNS Shield VPN</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {nativeStatus.dnsShieldActive ? 'VPN Active' : 'Paused'}
                  </div>
                </div>
              </div>
              <NativeSwitch
                checked={nativeStatus.dnsShieldActive}
                ariaLabel="Toggle Local DNS Shield VPN"
                onChange={async () => {
                  const res = await toggleAndroidDnsShield(!nativeStatus.dnsShieldActive, SEED_THREAT_DOMAINS_LIST);
                  setNativeStatus((prev) => ({ ...prev, dnsShieldActive: res.active }));
                  onToast(res.reason ?? (res.active ? 'DNS Shield Enabled' : 'DNS Shield Paused'));
                }}
              />
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Zap className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Auto-File Library &amp; Radar</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Save bills &amp; deadlines on check</div>
                </div>
              </div>
              <NativeSwitch checked={autoFileEnabled} ariaLabel="Toggle Auto-File" onChange={onToggleAutoFile} />
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <EyeOff className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Screen Privacy Lock</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Android FLAG_SECURE screenshot block</div>
                </div>
              </div>
              <NativeSwitch
                checked={nativeStatus.flagSecureEnabled}
                ariaLabel="Toggle Screen Privacy"
                onChange={async () => {
                  if (!nativeStatus.isNativeAndroid) {
                    onToast('FLAG_SECURE runs on the Android APK build.');
                    return;
                  }
                  const updated = await configureNativeAutomation({ flagSecureEnabled: !nativeStatus.flagSecureEnabled });
                  setNativeStatus(updated);
                  onToast(updated.flagSecureEnabled ? 'Screen Privacy Enabled' : 'Screen Privacy Paused');
                }}
              />
            </div>

            <div className="p-3.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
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
                  className="tactile px-2.5 py-1.5 rounded-lg text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {gmailBusy ? '...' : services.gmailSync.isConfigured ? (services.gmailSync.isConnected ? 'Sync' : 'Connect') : 'Sample'}
                </button>
                {services.gmailSync.isConnected && (
                  <button
                    type="button"
                    onClick={onDisconnectGmail}
                    aria-label="Disconnect Gmail"
                    className="tactile surface-subtle p-1.5 rounded-lg"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenGuard}
            className="tactile w-full py-2.5 px-4 surface-subtle rounded-2xl text-xs font-semibold flex items-center justify-between"
          >
            <span className="flex items-center gap-2">
              <Shield className="w-4 h-4" style={{ color: 'var(--accent)' }} /> Open Full Guard Controls
            </span>
            <ChevronRight className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
          </button>
        </div>
      )}

      {/* SETTINGS SECTION: ACCOUNT, PIN/E2EE, THEMES & BACKUP */}
      {section === 'settings' && (
        <div className="space-y-4">
          {/* ACCOUNT & CLOUD SYNC */}
          <div className="card-atelier rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <Cloud className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                Account &amp; Cross-Device Sync
              </span>
              <span className="mono-tabular text-[10px] uppercase" style={{ color: 'var(--accent)' }}>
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
                  <span className="mono-tabular text-[10px] uppercase shrink-0" style={{ color: 'var(--accent)' }}>
                    {user.provider}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void onSyncNow()}
                    className="tactile control-atelier py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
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
                    className="tactile surface-subtle py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1.5 p-1 surface-subtle rounded-xl">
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
                        className="w-full pl-9 pr-3 py-2 surface-subtle rounded-xl text-xs outline-none"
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
                      className="w-full pl-9 pr-3 py-2 surface-subtle rounded-xl text-xs outline-none"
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
                        className="w-full pl-9 pr-3 py-2 surface-subtle rounded-xl text-xs outline-none"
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
                        ? 'Create Account & Protect Vault'
                        : authMode === 'signin'
                          ? 'Sign In & Restore'
                          : 'Send Reset Link'}
                  </button>
                </form>

                <div className="flex items-center justify-between text-[11px]">
                  <button type="button" onClick={() => setAuthMode(authMode === 'reset' ? 'signin' : 'reset')} style={{ color: 'var(--text-muted)' }}>
                    {authMode === 'reset' ? 'Back to Sign In' : 'Forgot password?'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await services.auth.signInWithGoogle();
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
          </div>

          {/* PRIVACY PIN & E2EE KEY */}
          <div className="card-atelier rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <Shield className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                App Privacy PIN &amp; E2EE Passphrase
              </span>
              <span className="mono-tabular text-[10px] uppercase" style={{ color: pinEnabled ? 'var(--safe-fg)' : 'var(--text-muted)' }}>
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

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Lock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
                <input
                  type="password"
                  value={syncPassInput}
                  onChange={(e) => setSyncPassInput(e.target.value)}
                  placeholder={hasSyncPassphrase ? 'E2EE Key Active (enter to change)' : 'Optional Cloud E2EE Passphrase'}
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

          {/* APPEARANCE: CLEAN LIGHT / DARK / HIGH-CONTRAST + OPTIONAL MORE THEMES */}
          <div className="card-atelier rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <Palette className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                Appearance
              </span>
              <button
                type="button"
                onClick={() => setShowAllThemes((v) => !v)}
                className="text-[11px] font-semibold"
                style={{ color: 'var(--accent)' }}
              >
                {showAllThemes ? 'Hide extra styles' : 'More styles (11)'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'atelier-ivory', label: 'Daylight', sub: 'Clean Light' },
                  { id: 'aurora-velvet', label: 'Graphite', sub: 'Clean Dark' },
                  { id: 'clarity-max', label: 'High Contrast', sub: 'Senior 50+' },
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
                    <div className="text-xs font-semibold flex items-center justify-between">
                      <span>{preset.label}</span>
                      {selected && <Check className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />}
                    </div>
                    <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{preset.sub}</div>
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

          {/* ZERO-BREACH BACKUP */}
          <div className="card-atelier rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                Encrypted Backup (.vaultbak &amp; Drive)
              </span>
              <span className="mono-tabular text-[10px]" style={{ color: 'var(--accent)' }}>AES-256-GCM</span>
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
                className="tactile py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <Download className="w-3.5 h-3.5" /> Export .vaultbak
              </button>
              <label className="tactile surface-subtle py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Restore File
                <input type="file" accept=".vaultbak,.json" onChange={handleImportBackup} className="hidden" />
              </label>
            </div>

            <div className="pt-2 border-t flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--border-line)' }}>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Drive (`drive.file`): {services.driveBackup.isConfigured ? (driveConnected ? 'Connected' : 'Ready') : 'Optional'}
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDriveSave()}
                  className="tactile surface-subtle px-2.5 py-1.5 rounded-lg text-[11px] font-semibold"
                >
                  Save to Drive
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDriveRestore()}
                  className="tactile surface-subtle px-2.5 py-1.5 rounded-lg text-[11px] font-semibold"
                >
                  Restore
                </button>
                {driveConnected && (
                  <button
                    type="button"
                    onClick={() => {
                      services.driveBackup.disconnect();
                      setDriveConnected(false);
                      onToast('Revoked Drive access token.');
                    }}
                    className="tactile surface-subtle p-1.5 rounded-lg"
                    style={{ color: 'var(--danger-fg)' }}
                  >
                    <Unlink className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
