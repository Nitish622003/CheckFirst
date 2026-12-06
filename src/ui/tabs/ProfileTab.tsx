import { useEffect, useState } from 'react';
import type {
  CheckHistoryRecord,
  DocumentRecord,
  NeuralStatus,
  SyncStatus,
  ThemeId,
  UserSession,
} from '../../core/domain/types';
import type { AppServices } from '../../core/ports/interfaces';
import { fetchNativeShieldStatus, isNativeAndroidApp, type ShieldStatusNative } from '../../platform/nativeShieldBridge';
import { ProfileHistorySection, ProfileLibrarySection } from './profile/ProfileLibraryHistorySection';
import { ProfileOverviewSection } from './profile/ProfileOverviewSection';
import { ProfilePermissionsSection } from './profile/ProfilePermissionsSection';
import { ProfileSecuritySection } from './profile/ProfileSecuritySection';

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
  onStartTour?: () => void;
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
  onStartTour,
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

  useEffect(() => {
    if (section === 'permissions' || section === 'settings') {
      void fetchNativeShieldStatus().then(setNativeStatus);
    }
  }, [section]);

  if (section === 'overview') {
    return (
      <ProfileOverviewSection
        user={user}
        neuralStatus={neuralStatus}
        pinEnabled={pinEnabled}
        documentCount={documents.length}
        historyCount={checkHistory.length}
        onBackFromProfile={onBackFromProfile}
        onSectionChange={onSectionChange}
        onOpenGuard={onOpenGuard}
        onStartTour={onStartTour}
      />
    );
  }

  if (section === 'library') {
    return (
      <ProfileLibrarySection
        services={services}
        documents={documents}
        query={query}
        onQueryChange={onQueryChange}
        onRefresh={onRefresh}
        onSendToCheck={onSendToCheck}
        onOpenVault={onOpenVault}
        onBack={() => onSectionChange('overview')}
        onToast={onToast}
      />
    );
  }

  if (section === 'history') {
    return (
      <ProfileHistorySection
        checkHistory={checkHistory}
        onClearHistory={onClearHistory}
        onSendToCheck={onSendToCheck}
        onBack={() => onSectionChange('overview')}
      />
    );
  }

  if (section === 'permissions') {
    return (
      <ProfilePermissionsSection
        services={services}
        neuralStatus={neuralStatus}
        nativeStatus={nativeStatus}
        setNativeStatus={setNativeStatus}
        autoFileEnabled={autoFileEnabled}
        onToggleAutoFile={onToggleAutoFile}
        onGmailAutoSync={onGmailAutoSync}
        onDisconnectGmail={onDisconnectGmail}
        onScanScreenshotsNow={onScanScreenshotsNow}
        onBack={() => onSectionChange('overview')}
        onToast={onToast}
      />
    );
  }

  return (
    <ProfileSecuritySection
      services={services}
      user={user}
      syncStatus={syncStatus}
      activeTheme={activeTheme}
      pinEnabled={pinEnabled}
      biometricEnabled={biometricEnabled}
      hasSyncPassphrase={hasSyncPassphrase}
      onSelectTheme={onSelectTheme}
      onRestored={onRestored}
      onSyncNow={onSyncNow}
      onSetPin={onSetPin}
      onToggleBiometric={onToggleBiometric}
      onSetSyncPassphrase={onSetSyncPassphrase}
      onBack={() => onSectionChange('overview')}
      onToast={onToast}
    />
  );
}
