import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { Archive, ArrowLeft, Clock, Moon, Palette, Search, Shield, ShieldCheck, Sun, UserCircle2 } from 'lucide-react';
import { getConfiguredThreatFeedUrl, syncLocalThreatFeed } from './adapters/cloud/edgeThreatClient';
import { createAppServices } from './adapters/registry';
import {
  clearCloudSyncPassphrase,
  hasCloudSyncPassphrase,
  setCloudSyncPassphrase,
} from './adapters/sync/supabaseSyncAdapter';
import type {
  AnalysisReport,
  CheckHistoryRecord,
  DeadlineRecord,
  DocType,
  DocumentRecord,
  NeuralStatus,
  SyncStatus,
  ThemeId,
  UserSession,
} from './core/domain/types';
import { buildApkRiskReport, extractPermissionsFromApkBuffer } from './core/engines/apkInspector';
import { detectVaultAnomalies } from './core/engines/anomalyEngine';
import {
  buildAutoDeadlines,
  buildAutoVaultDocument,
  buildCheckHistoryEntry,
  hasMatchingDocument,
  shouldAutoFileAnalysis,
} from './core/engines/autoFilingEngine';
import { THREAT_FEED_PUBLIC_KEY_B64 } from './core/engines/threatFeedKey';
import { SEED_THREAT_DOMAINS_LIST } from './core/engines/threatSeedList';
import { getEffectiveBlockedDomains } from './core/engines/userTrustList';
import { formatCountdownLabel } from './core/utils/ids';
import { hashSecretPbkdf2 } from './core/utils/vaultBackupCrypto';
import {
  addAndroidBackListener,
  addShieldIntentListener,
  configureNativeAutomation,
  consumeNativeAutoCapturedItems,
  consumePendingShieldIntent,
  parseAutoIngestFromUrlHash,
  setNativeCanGoBack,
  triggerHaptic,
  triggerNativeScreenshotSweep,
  type AutoCapturedNativeItem,
  type PendingShieldPayload,
} from './platform/nativeShieldBridge';
import { applyTheme, THEME_CATALOG } from './themes/themes';
import { ProfilePopover } from './ui/components/ProfilePopover';
import { OnboardingModal, hasCompletedOnboarding } from './ui/components/OnboardingModal';
import { SkeletonCards } from './ui/components/SkeletonLoader';
import { ThemePopover } from './ui/components/ThemePopover';
import { ToastBanner } from './ui/components/ToastBanner';
import { hasOpenPortal, subscribePortalCount, tryCloseTopPortal } from './ui/components/Portal';
import { PrivacyLockOverlay } from './ui/components/PrivacyLockOverlay';
import { ErrorBoundary } from './ui/components/ErrorBoundary';
import { MobileCheckScreen } from './ui/mobile/MobileCheckScreen';
import { MobileRadarScreen } from './ui/mobile/MobileRadarScreen';
import { MobileVaultScreen } from './ui/mobile/MobileVaultScreen';
import { GuardTab } from './ui/tabs/GuardTab';
import type { ProfileSection } from './ui/tabs/ProfileTab';

const SAMPLE_TOUR_CHECK_TEXT =
  'URGENT: Your HDFC Bank account will be blocked in 2 hrs. Update your PAN & KYC at http://hdfc-kyc-verify.xyz/login?utm_source=sms or share OTP.';

export function parsePwaLaunchIntent(search: string): PendingShieldPayload | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const sharedTitle = params.get('title')?.trim() ?? '';
  const sharedText = params.get('text')?.trim() ?? '';
  const sharedUrl = params.get('url')?.trim() ?? '';
  const sharedParts = Array.from(new Set([sharedTitle, sharedText, sharedUrl].filter(Boolean)));
  if (sharedParts.length > 0) {
    return { kind: 'text', text: sharedParts.join('\n') };
  }

  const tabParam = params.get('tab');
  const toolParam = params.get('tool');
  if (tabParam === 'check' || tabParam === 'radar' || tabParam === 'vault' || tabParam === 'guard' || tabParam === 'shield') {
    return {
      kind: 'shortcut',
      shortcutTab: tabParam === 'guard' ? 'shield' : tabParam,
      ...(toolParam === 'qr' || toolParam === 'paste' ? { shortcutTool: toolParam } : {}),
    };
  }
  return null;
}

function decodeBase64ToFile(base64Data: string, fileName: string, mimeType: string): File {
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], fileName, { type: mimeType || 'application/octet-stream' });
}

const CheckTab = lazy(() => import('./ui/tabs/CheckTab').then((m) => ({ default: m.CheckTab })));
const ProfileTab = lazy(() => import('./ui/tabs/ProfileTab').then((m) => ({ default: m.ProfileTab })));
const RadarTab = lazy(() => import('./ui/tabs/RadarTab').then((m) => ({ default: m.RadarTab })));
const VaultTab = lazy(() => import('./ui/tabs/VaultTab').then((m) => ({ default: m.VaultTab })));

type ActiveTab = 'check' | 'radar' | 'guard' | 'vault' | 'profile';

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1023px)').matches : false
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return isMobile;
}

export function App() {
  const services = useMemo(() => createAppServices(), []);
  const isMobile = useIsMobileViewport();
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<ActiveTab>('check');
  const lastMainTabRef = useRef<'check' | 'radar' | 'guard' | 'vault'>('check');
  const [profileSection, setProfileSection] = useState<ProfileSection>('overview');
  const [profilePopoverOpen, setProfilePopoverOpen] = useState(false);
  const [themePopoverOpen, setThemePopoverOpen] = useState(false);
  const [mobileCheckPane, setMobileCheckPane] = useState<'input' | 'report'>('input');
  const [theme, setTheme] = useState<ThemeId>('theme');
  const [toast, setToast] = useState<{ msg: string; undo?: () => Promise<void>; actionLabel?: string } | null>(null);
  const [autoFileEnabled, setAutoFileEnabled] = useState(true);

  const [user, setUser] = useState<UserSession | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(services.sync.getStatus());
  const [neuralStatus, setNeuralStatus] = useState<NeuralStatus>(services.neural.getStatus());
  const [threatFeedInfo, setThreatFeedInfo] = useState({ loaded: false, domains: 12, verified: false });

  const [documents, setDocuments] = useState<Array<DocumentRecord & { semanticScore?: number }>>([]);
  const [deadlines, setDeadlines] = useState<DeadlineRecord[]>([]);
  const [checkHistory, setCheckHistory] = useState<CheckHistoryRecord[]>([]);
  const [vaultQuery, setVaultQuery] = useState('');
  const [vaultFilter, setVaultFilter] = useState<DocType | 'all'>('all');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [checkSeedText, setCheckSeedText] = useState<string | undefined>(undefined);
  const [checkSeedVersion, setCheckSeedVersion] = useState(0);
  const [gatekeeperUrl, setGatekeeperUrl] = useState<string | null>(null);
  const [nativeApkReport, setNativeApkReport] = useState<AnalysisReport | null>(null);
  const [sharedCheckFile, setSharedCheckFile] = useState<{ id: number; file: File } | null>(null);
  const [shortcutTrigger, setShortcutTrigger] = useState<{ id: number; tool: 'qr' | 'paste' } | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [ptrRefreshing, setPtrRefreshing] = useState(false);
  const [pinHash, setPinHash] = useState<string>('');
  const [biometricEnabled, setBiometricEnabled] = useState(true);
  const [isLocked, setIsLocked] = useState(false);
  const [hasSyncPass, setHasSyncPass] = useState(() => hasCloudSyncPassphrase());
  const [unencryptedFallback, setUnencryptedFallback] = useState(false);
  const [pendingExternalIngest, setPendingExternalIngest] = useState<{
    title?: string;
    text: string;
    sourceTag?: string;
  } | null>(null);

  const stageRef = useRef<HTMLElement>(null);
  const mobileScrollRef = useRef<HTMLDivElement>(null);
  const pullStartYRef = useRef<number | null>(null);
  const pwaQueryHandledRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const bgHiddenAtRef = useRef<number | null>(null);
  const pinHashRef = useRef<string>('');
  const vaultParamsRef = useRef({ query: vaultQuery, filterType: vaultFilter, pinnedOnly });
  vaultParamsRef.current = { query: vaultQuery, filterType: vaultFilter, pinnedOnly };
  const vaultReqSeqRef = useRef(0);

  const showToast = useCallback((msg: string, undo?: () => Promise<void>, actionLabel?: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ msg, undo, actionLabel });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, undo ? 5000 : 2600);
  }, []);

  useEffect(() => {
    const onSwUpdate = (event: Event) => {
      const worker = (event as CustomEvent<ServiceWorker | undefined>).detail;
      showToast(
        'App update ready offline',
        async () => {
          worker?.postMessage({ type: 'SKIP_WAITING' });
          window.location.reload();
        },
        'Reload'
      );
    };
    window.addEventListener('checkfirst:sw-update', onSwUpdate);
    return () => window.removeEventListener('checkfirst:sw-update', onSwUpdate);
  }, [showToast]);

  const refreshVault = useCallback(
    async (q?: string, f?: DocType | 'all', p?: boolean) => {
      const reqId = ++vaultReqSeqRef.current;
      const targetQ = q !== undefined ? q : vaultParamsRef.current.query;
      const targetF = f !== undefined ? f : vaultParamsRef.current.filterType;
      const targetP = p !== undefined ? p : vaultParamsRef.current.pinnedOnly;
      let queryEmbedding: number[] | null = null;
      if (targetQ.trim()) {
        queryEmbedding = await services.neural.embed(targetQ);
      }
      const [docs, hist] = await Promise.all([
        services.vault.listDocuments({ query: targetQ, queryEmbedding, docType: targetF, pinnedOnly: targetP }),
        services.vault.listCheckHistory(),
      ]);
      if (reqId !== vaultReqSeqRef.current) return;
      setDocuments(docs);
      setCheckHistory(hist);
      setUnencryptedFallback(Boolean(services.vault.isUnencryptedStorageFallback?.()));
    },
    [services]
  );

  const refreshRadar = useCallback(async () => {
    const list = await services.vault.listDeadlines();
    setDeadlines(list);
  }, [services]);

  const handleClearDocuments = useCallback(
    async (ids?: string[]) => {
      const clearedIds = await services.vault.clearDocuments(ids ? { ids } : { docType: 'all' });
      await refreshVault();
      if (clearedIds.length === 0) return;
      showToast(
        `Cleared ${clearedIds.length} Vault item${clearedIds.length === 1 ? '' : 's'}`,
        async () => {
          await services.vault.restoreDeleted({ documentIds: clearedIds });
          await refreshVault();
          showToast('Restored Vault items.');
        }
      );
    },
    [services, refreshVault, showToast]
  );

  const handleClearDeadlines = useCallback(
    async (ids?: string[]) => {
      const clearedIds = await services.vault.clearDeadlines(ids);
      await refreshRadar();
      if (clearedIds.length === 0) return;
      showToast(
        `Cleared ${clearedIds.length} Radar item${clearedIds.length === 1 ? '' : 's'}`,
        async () => {
          await services.vault.restoreDeleted({ deadlineIds: clearedIds });
          await refreshRadar();
          showToast('Restored Radar reminders.');
        }
      );
    },
    [services, refreshRadar, showToast]
  );

  const handleClearCheckHistory = useCallback(
    async (ids?: string[]) => {
      const clearedIds = await services.vault.clearCheckHistory(ids);
      await refreshVault();
      if (clearedIds.length === 0) return;
      showToast(
        `Cleared ${clearedIds.length} check log${clearedIds.length === 1 ? '' : 's'}`,
        async () => {
          await services.vault.restoreDeleted({ historyIds: clearedIds });
          await refreshVault();
          showToast('Restored check history.');
        }
      );
    },
    [services, refreshVault, showToast]
  );

  const runSync = useCallback(
    async (targetUser = user) => {
      const s = await services.sync.syncNow(targetUser, services.vault);
      setSyncStatus(s);
      await Promise.all([refreshVault(), refreshRadar()]);
    },
    [services, user, refreshVault, refreshRadar]
  );

  const ingestZeroManualItems = useCallback(
    async (items: Array<{ kind?: string; title?: string; text: string; sourceTag?: string; openInCheck?: boolean }>) => {
      if (items.length === 0) return;
      const [existingDocs, existingDeadlines] = await Promise.all([
        services.vault.listDocuments(),
        services.vault.listDeadlines(),
      ]);
      const docsCopy = [...existingDocs];
      const deadlinesCopy = [...existingDeadlines];
      let savedDocsCount = 0;
      let savedDeadlinesCount = 0;
      let lastText: string | undefined;
      const detectedAnomalyTitles: string[] = [];

      for (const item of items) {
        if (!item.text?.trim()) continue;
        lastText = item.text;

        if (item.sourceTag && hasMatchingDocument(docsCopy, item.text, item.sourceTag)) {
          continue;
        }

        const neuralScore = await services.neural.scoreSemantics(item.text);
        const report = services.analyzer.analyze(item.text, undefined, neuralScore);
        const itemAnomalies = detectVaultAnomalies({
          candidateText: item.text,
          candidateReport: report,
          candidateTitle: item.title,
          existingDocs: docsCopy,
          existingDeadlines: deadlinesCopy,
        });
        for (const al of itemAnomalies) {
          detectedAnomalyTitles.push(al.title);
        }
        await services.vault.saveCheckHistory(buildCheckHistoryEntry(item.text, report));

        const decision = shouldAutoFileAnalysis(item.text, report);
        if ((decision.shouldSaveDocument || decision.shouldTrackDeadlines) && !hasMatchingDocument(docsCopy, item.text, item.sourceTag)) {
          let docId: string | undefined;
          if (decision.shouldSaveDocument) {
            const emb = (await services.neural.embed(item.text)) ?? undefined;
            const doc = buildAutoVaultDocument({
              text: item.text,
              report,
              decision: {
                ...decision,
                title: item.title?.trim() ? item.title.trim().slice(0, 64) : decision.title,
              },
              sourceTag: item.sourceTag,
              embedding: emb,
            });
            await services.vault.saveDocument(doc);
            docsCopy.push(doc);
            docId = doc.id;
            savedDocsCount++;
          }
          if (decision.shouldTrackDeadlines) {
            const newDeadlines = buildAutoDeadlines(report, docId, deadlinesCopy, item.text);
            for (const dl of newDeadlines) {
              await services.vault.saveDeadline(dl);
              deadlinesCopy.push(dl);
              savedDeadlinesCount++;
              if (dl.deadlineType === 'trial' || dl.deadlineType === 'return') {
                void services.notifier.scheduleLocalPreview(dl);
              }
            }
          }
        }
      }

      if (detectedAnomalyTitles.length > 0) {
        await Promise.all([refreshVault(), refreshRadar()]);
        showToast(`Billing Alert: ${detectedAnomalyTitles[0]}`);
      } else if (savedDocsCount > 0 || savedDeadlinesCount > 0) {
        await Promise.all([refreshVault(), refreshRadar()]);
        showToast(
          `Zero-Manual Captured: ${savedDocsCount} Vault item${savedDocsCount === 1 ? '' : 's'} + ${savedDeadlinesCount} Radar alert${savedDeadlinesCount === 1 ? '' : 's'}`
        );
      } else if (items.length > 0) {
        await refreshVault();
      }
      if (lastText && items.some((i) => i.openInCheck)) {
        setCheckSeedText(lastText);
        setTab('check');
      }
    },
    [services, refreshVault, refreshRadar, showToast]
  );

  const applyPendingIntent = useCallback(
    async (pendingIntent: PendingShieldPayload) => {
      if (pendingIntent.kind === 'url' && pendingIntent.url) {
        setGatekeeperUrl(pendingIntent.url);
        setCheckSeedText(pendingIntent.url);
        setMobileCheckPane('report');
        setTab('check');
      } else if (pendingIntent.kind === 'text' && pendingIntent.text) {
        setGatekeeperUrl(null);
        setNativeApkReport(null);
        setCheckSeedText(pendingIntent.text);
        setMobileCheckPane('report');
        setTab('check');
        await ingestZeroManualItems([{ text: pendingIntent.text, sourceTag: `share:${Date.now()}`, openInCheck: true }]);
      } else if (pendingIntent.kind === 'apk') {
        const rep = buildApkRiskReport(
          pendingIntent.fileName ?? 'shared.apk',
          pendingIntent.permissions ?? [],
          services.analyzer.rulepackVersion,
          {
            packageName: pendingIntent.packageName,
            signerSha256: pendingIntent.signerSha256,
            hasEmbeddedApk: pendingIntent.hasEmbeddedApk,
            zipBombFlag: pendingIntent.zipBombFlag,
          }
        );
        setNativeApkReport(rep);
        setMobileCheckPane('report');
        setTab('check');
      } else if (pendingIntent.kind === 'file' && pendingIntent.base64Data) {
        const sharedFile = decodeBase64ToFile(
          pendingIntent.base64Data,
          pendingIntent.fileName ?? 'shared-document',
          pendingIntent.mimeType ?? 'application/octet-stream'
        );
        setGatekeeperUrl(null);
        setNativeApkReport(null);
        setSharedCheckFile({ id: Date.now(), file: sharedFile });
        setMobileCheckPane('report');
        setTab('check');
      } else if (pendingIntent.kind === 'shortcut') {
        if (pendingIntent.shortcutTab === 'shield') {
          setTab('guard');
        } else if (pendingIntent.shortcutTab === 'vault') {
          setTab('vault');
        } else {
          const targetTab = pendingIntent.shortcutTab ?? 'check';
          setTab(targetTab);
          if (targetTab === 'check') {
            setMobileCheckPane('input');
            if (pendingIntent.shortcutTool === 'qr' || pendingIntent.shortcutTool === 'paste') {
              setShortcutTrigger({ id: Date.now(), tool: pendingIntent.shortcutTool });
            }
          }
        }
      }
    },
    [ingestZeroManualItems, services.analyzer.rulepackVersion]
  );

  const refreshThreatFeed = useCallback(async () => {
    const res = await syncLocalThreatFeed(THREAT_FEED_PUBLIC_KEY_B64);
    setThreatFeedInfo(res);
    const feedUrl = getConfiguredThreatFeedUrl() ?? undefined;
    void configureNativeAutomation({
      blockedDomains: getEffectiveBlockedDomains(SEED_THREAT_DOMAINS_LIST),
      ...(feedUrl ? { feedUrl } : {}),
    });
    if (res.loaded) {
      showToast(`Signed threat feed active (${res.domains} domains verified)`);
    }
  }, [showToast]);

  useEffect(() => {
    const unsubNeural = services.neural.subscribe(setNeuralStatus);
    const unsubSync = services.sync.subscribe(setSyncStatus);
    const unsubAuth = services.auth.onAuthChange((u) => {
      setUser(u);
      void services.sync.syncNow(u, services.vault);
    });
    let removeIntentListener: () => void = () => {};

    async function drainNativeAutomation() {
      const [pending, captured] = await Promise.all([
        consumePendingShieldIntent(),
        consumeNativeAutoCapturedItems(),
      ]);
      if (pending.kind !== 'none') {
        await applyPendingIntent(pending);
      }
      if (captured.length > 0) {
        await ingestZeroManualItems(
          captured.map((c: AutoCapturedNativeItem) => ({
            title: c.title,
            text: c.text,
            sourceTag: c.sourceTag,
            openInCheck: c.kind === 'scam_alert',
          }))
        );
      }
      const pwaIntent = !pwaQueryHandledRef.current ? parsePwaLaunchIntent(window.location.search) : null;
      if (pwaIntent) {
        pwaQueryHandledRef.current = true;
        window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
        await applyPendingIntent(pwaIntent);
      }
      const extItem = parseAutoIngestFromUrlHash();
      if (extItem) {
        setGatekeeperUrl(null);
        setNativeApkReport(null);
        setCheckSeedText(extItem.text);
        setPendingExternalIngest(extItem);
        setTab('check');
        showToast('External capture ready for review — confirm before saving to Vault.');
      }
    }

    function onVisibilityOrHash() {
      if (document.visibilityState === 'hidden') {
        bgHiddenAtRef.current = Date.now();
        return;
      }
      if (document.visibilityState === 'visible') {
        if (pinHashRef.current && bgHiddenAtRef.current && Date.now() - bgHiddenAtRef.current > 60_000) {
          setIsLocked(true);
        }
        bgHiddenAtRef.current = null;
        void drainNativeAutomation();
      }
    }

    async function boot() {
      void services.neural.warmUp();
      await services.vault.init();
      const [savedTheme, savedAutoFile, savedPinHash, savedBiometric, uiMigrated] = await Promise.all([
        services.vault.getPreference('theme'),
        services.vault.getPreference('auto_file'),
        services.vault.getPreference('privacy_pin_hash'),
        services.vault.getPreference('biometric_unlock_enabled'),
        services.vault.getPreference('ui_v3_native_theme_migrated'),
      ]);
      let resolvedTheme: ThemeId = THEME_CATALOG.some((t) => t.id === savedTheme)
        ? (savedTheme as ThemeId)
        : 'theme';
      if (!uiMigrated) {
        resolvedTheme = 'theme';
        await services.vault.setPreference('theme', 'theme');
        await services.vault.setPreference('ui_v3_native_theme_migrated', '1');
      }
      setTheme(resolvedTheme);
      applyTheme(resolvedTheme);
      setAutoFileEnabled(savedAutoFile !== 'false');
      setBiometricEnabled(savedBiometric !== 'false');
      if (savedPinHash && savedPinHash.startsWith('pbkdf2_v2:')) {
        pinHashRef.current = savedPinHash;
        setPinHash(savedPinHash);
        setIsLocked(true);
      }

      const [session, feedRes] = await Promise.all([
        services.auth.getSession(),
        syncLocalThreatFeed(THREAT_FEED_PUBLIC_KEY_B64),
      ]);

      setUser(session);
      setThreatFeedInfo(feedRes);
      const feedUrl = getConfiguredThreatFeedUrl() ?? undefined;
      void configureNativeAutomation({
      blockedDomains: getEffectiveBlockedDomains(SEED_THREAT_DOMAINS_LIST),
      ...(feedUrl ? { feedUrl } : {}),
    });

      removeIntentListener = await addShieldIntentListener((payload) => {
        void applyPendingIntent(payload);
      });
      document.addEventListener('visibilitychange', onVisibilityOrHash);
      window.addEventListener('hashchange', onVisibilityOrHash);

      await drainNativeAutomation();
      await Promise.all([refreshVault('', 'all', false), refreshRadar()]);
      if (session) {
        await services.sync.syncNow(session, services.vault);
      }
      if (!hasCompletedOnboarding()) {
        setOnboardingOpen(true);
      }
      setReady(true);
    }

    void boot();
    return () => {
      unsubNeural();
      unsubSync();
      unsubAuth();
      removeIntentListener();
      document.removeEventListener('visibilitychange', onVisibilityOrHash);
      window.removeEventListener('hashchange', onVisibilityOrHash);
    };
  }, [services, refreshVault, refreshRadar, applyPendingIntent, ingestZeroManualItems, showToast]);

  useEffect(() => {
    if (ready) {
      void refreshVault(vaultQuery, vaultFilter, pinnedOnly);
    }
  }, [ready, vaultQuery, vaultFilter, pinnedOnly, refreshVault]);

  useEffect(() => {
    if (!ready) return;
    const id = window.setTimeout(() => {
      void import('./ui/tabs/ProfileTab');
    }, 120);
    return () => window.clearTimeout(id);
  }, [ready]);

  const backStateRef = useRef({
    profilePopoverOpen: false,
    themePopoverOpen: false,
    tab: 'check' as ActiveTab,
    profileSection: 'overview' as ProfileSection,
    mobileCheckPane: 'input' as 'input' | 'report',
  });
  useEffect(() => {
    const syncCanGoBack = () => {
      void setNativeCanGoBack(
        Boolean(profilePopoverOpen || themePopoverOpen || hasOpenPortal() || tab !== 'check' || mobileCheckPane === 'report')
      );
    };
    backStateRef.current = { profilePopoverOpen, themePopoverOpen, tab, profileSection, mobileCheckPane };
    syncCanGoBack();
    return subscribePortalCount(syncCanGoBack);
  }, [profilePopoverOpen, themePopoverOpen, tab, profileSection, mobileCheckPane]);

  useEffect(() => {
    let removeBackListener: () => void = () => {};
    void addAndroidBackListener(() => {
      if (tryCloseTopPortal()) return;
      const s = backStateRef.current;
      if (s.profilePopoverOpen) {
        setProfilePopoverOpen(false);
      } else if (s.themePopoverOpen) {
        setThemePopoverOpen(false);
      } else if (s.tab === 'profile') {
        if (s.profileSection !== 'overview') {
          setProfileSection('overview');
        } else {
          setTab(lastMainTabRef.current);
        }
      } else if (s.tab === 'check' && s.mobileCheckPane === 'report') {
        setMobileCheckPane('input');
      } else if (s.tab !== 'check') {
        setTab('check');
      }
    }).then((unsub) => {
      removeBackListener = unsub;
    });
    return () => removeBackListener();
  }, []);

  useEffect(() => {
    if (!ready || !stageRef.current) return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        stageRef.current,
        { opacity: 0.72, y: 8 },
        { opacity: 1, y: 0, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }
      );
    });
    return () => ctx.revert();
  }, [tab, ready]);

  async function handleThemeChange(nextTheme: ThemeId) {
    setTheme(nextTheme);
    applyTheme(nextTheme);
    await services.vault.setPreference('theme', nextTheme);
    const meta = THEME_CATALOG.find((t) => t.id === nextTheme);
    if (meta) showToast(`Theme · ${meta.name}`);
  }

  async function handleInspectApkFromSheet(file: File) {
    const buf = await file.arrayBuffer();
    const parsed = await extractPermissionsFromApkBuffer(buf);
    const rep = buildApkRiskReport(file.name, parsed.permissions, services.analyzer.rulepackVersion, {
      hasEmbeddedApk: parsed.hasEmbeddedApk,
      zipBombFlag: parsed.zipBombFlag,
    });
    setNativeApkReport(rep);
    setMobileCheckPane('report');
    setTab('check');
    showToast(`APK "${file.name}" analyzed locally!`);
  }

  async function handleToggleAutoFile(next: boolean) {
    setAutoFileEnabled(next);
    await services.vault.setPreference('auto_file', next ? 'true' : 'false');
    showToast(next ? 'Auto-File Bills & Radar: ON' : 'Auto-File paused (manual save only)');
  }

  async function handleGmailAutoSync(useSample = false) {
    try {
      const summary = await services.gmailSync.syncPurchasesToVault({
        vault: services.vault,
        analyzer: services.analyzer,
        neural: services.neural,
        notifier: services.notifier,
        useSampleFallback: useSample,
      });
      await Promise.all([refreshVault(), refreshRadar()]);
      const tag = summary.mode === 'live-gmail' ? 'Gmail' : 'Sample Inbox';
      showToast(
        `${tag} Sync: +${summary.importedDocs} Vault item(s), +${summary.importedDeadlines} Radar date(s) (${summary.skippedDuplicates} skipped)`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gmail Auto-Sync failed.');
    }
  }

  function handleDisconnectGmail() {
    services.gmailSync.disconnect();
    showToast('Disconnected read-only Gmail access.');
  }

  async function handleSetPin(pin: string | null) {
    if (!pin) {
      pinHashRef.current = '';
      setPinHash('');
      setIsLocked(false);
      await services.vault.setPreference('privacy_pin_hash', '');
      showToast('Privacy PIN disabled');
      return;
    }
    const nextHash = await hashSecretPbkdf2(pin);
    pinHashRef.current = nextHash;
    setPinHash(nextHash);
    await services.vault.setPreference('privacy_pin_hash', nextHash);
    showToast('Privacy PIN enabled');
  }

  async function handleToggleBiometric(next: boolean) {
    setBiometricEnabled(next);
    await services.vault.setPreference('biometric_unlock_enabled', next ? 'true' : 'false');
    showToast(next ? 'Device lock unlock enabled' : 'PIN-only unlock enabled');
  }

  async function handleSetSyncPassphrase(pass: string) {
    if (!pass) {
      clearCloudSyncPassphrase();
      setHasSyncPass(false);
      showToast('Cloud sync key cleared');
      return;
    }
    setCloudSyncPassphrase(pass);
    setHasSyncPass(true);
    showToast('Cloud sync key active');
    if (user?.provider === 'supabase') {
      await runSync(user);
    }
  }

  async function handleScanScreenshotsNow() {
    const res = await triggerNativeScreenshotSweep();
    if (!res.queued) {
      showToast(
        res.granted === false
          ? 'Allow Photos access to scan screenshots'
          : 'Screenshot scan requires the Android APK'
      );
      return;
    }
    showToast('Scanning screenshots on device...');
    window.setTimeout(async () => {
      const captured = await consumeNativeAutoCapturedItems();
      if (captured.length > 0) {
        await ingestZeroManualItems(
          captured.map((c) => ({
            title: c.title,
            text: c.text,
            sourceTag: c.sourceTag,
            openInCheck: c.kind === 'scam_alert',
          }))
        );
      }
    }, 2800);
  }

  useEffect(() => {
    mobileScrollRef.current?.scrollTo({ top: 0 });
  }, [tab, mobileCheckPane, profileSection]);

  const activeThemeMeta = THEME_CATALOG.find((t) => t.id === theme) ?? THEME_CATALOG[0];
  const urgentRadarCount = deadlines.filter(
    (d) => d.status === 'active' && formatCountdownLabel(d.dueAtUtc).urgent
  ).length;

  const navItems = [
    { id: 'check' as const, label: 'Check', shortLabel: 'Check', Icon: ShieldCheck, badge: null },
    {
      id: 'radar' as const,
      label: 'Radar',
      shortLabel: 'Radar',
      Icon: Clock,
      badge: deadlines.filter((d) => d.status === 'active').length || null,
    },
    { id: 'guard' as const, label: 'Guard', shortLabel: 'Guard', Icon: Shield, badge: null },
    { id: 'vault' as const, label: 'Vault', shortLabel: 'Vault', Icon: Archive, badge: documents.length || null },
  ];

  function selectMainTab(next: 'check' | 'radar' | 'guard' | 'vault') {
    if (tab === next) {
      mobileScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      if (next === 'check') {
        setMobileCheckPane('input');
      }
      return;
    }
    lastMainTabRef.current = next;
    setTab(next);
  }

  async function runPullToRefresh() {
    if (ptrRefreshing) return;
    setPtrRefreshing(true);
    triggerHaptic(10);
    try {
      await Promise.all([refreshVault(), refreshRadar(), refreshThreatFeed()]);
      showToast('Updated on-device Vault & Radar');
    } finally {
      setPtrRefreshing(false);
    }
  }

  function openProfileHub(nextSection: ProfileSection = 'overview') {
    if (tab !== 'profile') {
      lastMainTabRef.current = tab;
    }
    setProfileSection(nextSection);
    setTab('profile');
  }

  return (
    <div className="h-[100dvh] lg:h-auto lg:min-h-screen relative flex flex-col overflow-hidden lg:overflow-visible">
      {/* DESKTOP STICKY CONSUMER NAVBAR (Groww / GPay / Zomato Style) */}
      <header
        className="hidden lg:block sticky top-0 z-30 border-b backdrop-blur-md"
        style={{ backgroundColor: 'var(--bg-nav)', borderColor: 'var(--border-line)' }}
      >
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-7 min-w-0">
            <button
              type="button"
              onClick={() => setTab('check')}
              className="flex items-center gap-2.5 shrink-0 text-left"
            >
              <span
                className="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-sm shadow-xs"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                CF
              </span>
              <span className="font-bold text-lg tracking-tight">CheckFirst</span>
            </button>

            <nav className="flex items-center gap-1">
              {navItems.map(({ id, label, Icon, badge }) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => selectMainTab(id)}
                    className="tactile relative px-3.5 py-2 rounded-xl text-[13.5px] font-semibold flex items-center gap-2"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                      color: active ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{label}</span>
                    {badge !== null && (
                      <span
                        className="tabular text-[11px] font-bold px-1.5 py-0.5 rounded-full leading-none"
                        style={{
                          backgroundColor: active ? 'var(--accent)' : 'var(--bg-subtle)',
                          color: active ? 'var(--accent-ink)' : 'var(--text-muted)',
                        }}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="relative w-56 xl:w-64">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={vaultQuery}
                onChange={(e) => {
                  setVaultQuery(e.target.value);
                  if (tab !== 'vault') {
                    selectMainTab('vault');
                  }
                }}
                placeholder="Search Vault bills, tickets..."
                className="w-full pl-8.5 pr-3 py-1.5 surface-subtle rounded-full text-xs outline-none transition-colors"
              />
            </div>

            <button
              type="button"
              onClick={() => setTab('guard')}
              className="tactile px-2.5 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5"
              style={{
                backgroundColor: neuralStatus.state === 'ready' ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                color: neuralStatus.state === 'ready' ? 'var(--safe-fg)' : 'var(--text-muted)',
              }}
              title={neuralStatus.detail}
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor:
                    neuralStatus.state === 'ready'
                      ? 'var(--safe-fg)'
                      : neuralStatus.state === 'error'
                        ? 'var(--warn-fg)'
                        : 'var(--accent)',
                }}
              />
              {neuralStatus.state === 'ready' ? 'Smart AI On' : neuralStatus.state === 'error' ? 'Fast Rules' : 'Warming AI'}
            </button>

            <button
              type="button"
              onClick={() => void handleThemeChange(activeThemeMeta.isDark ? 'atelier-ivory' : 'dark-graphite')}
              aria-label={activeThemeMeta.isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="tactile w-9 h-9 rounded-full surface-subtle flex items-center justify-center"
              style={{ color: 'var(--text-muted)' }}
            >
              {activeThemeMeta.isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                setProfilePopoverOpen(false);
                setThemePopoverOpen((v) => !v);
              }}
              aria-label="Choose theme"
              className="tactile w-9 h-9 rounded-full surface-subtle flex items-center justify-center"
              style={{ color: 'var(--accent)' }}
            >
              <Palette className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setThemePopoverOpen(false);
                setProfilePopoverOpen((v) => !v);
              }}
              className="tactile w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs shrink-0"
              style={{
                backgroundColor: user ? 'var(--accent)' : 'var(--bg-subtle)',
                color: user ? 'var(--accent-ink)' : 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
              aria-label="Profile quick menu"
            >
              {user ? user.fullName.slice(0, 2).toUpperCase() : <UserCircle2 className="w-4.5 h-4.5" />}
            </button>
          </div>
        </div>
      </header>

      {/* MOBILE ANDROID TOP APP BAR */}
      <header
        className="lg:hidden shrink-0 z-20 border-b pt-safe"
        style={{ backgroundColor: 'var(--bg-nav)', borderColor: 'var(--border-line)' }}
      >
        {(() => {
          const inSubView = tab === 'profile' || (tab === 'check' && mobileCheckPane === 'report');
          const headerTitle =
            tab === 'profile'
              ? profileSection === 'overview'
                ? 'Profile & Settings'
                : profileSection === 'library'
                  ? 'Library'
                  : profileSection === 'history'
                    ? 'Recent Scans'
                    : profileSection === 'permissions'
                      ? 'Permissions & AI'
                      : 'Security & Backups'
              : tab === 'check' && mobileCheckPane === 'report'
                ? 'Scan Result'
                : tab === 'check'
                  ? 'CheckFirst'
                  : tab === 'radar'
                    ? 'Radar'
                    : tab === 'guard'
                      ? 'Device Guard'
                      : 'Vault';
          return (
            <div className="px-4 h-14 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                {inSubView && (
                  <button
                    type="button"
                    aria-label="Go back"
                    onClick={() => {
                      triggerHaptic(6);
                      if (tab === 'profile') {
                        if (profileSection !== 'overview') {
                          setProfileSection('overview');
                        } else {
                          setTab(lastMainTabRef.current);
                        }
                      } else if (tab === 'check' && mobileCheckPane === 'report') {
                        setMobileCheckPane('input');
                      }
                    }}
                    className="tactile w-10 h-10 -ml-2 rounded-full flex items-center justify-center shrink-0"
                    style={{ color: 'var(--text-main)' }}
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                )}
                <span className="font-bold text-xl tracking-tight leading-none truncate">
                  {headerTitle}
                </span>
              </div>

              {tab !== 'profile' && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(6);
                    setThemePopoverOpen(false);
                    setProfilePopoverOpen((v) => !v);
                  }}
                  className="tactile relative w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs shrink-0"
                  style={{
                    backgroundColor: user ? 'var(--accent)' : 'var(--bg-subtle)',
                    color: user ? 'var(--accent-ink)' : 'var(--text-main)',
                    border: 'var(--border-w) solid var(--border-line)',
                  }}
                  aria-label="Profile quick menu"
                >
                  {user ? user.fullName.slice(0, 2).toUpperCase() : <UserCircle2 className="w-5 h-5" />}
                </button>
              )}
            </div>
          );
        })()}
      </header>

      <div
        ref={mobileScrollRef}
        onTouchStart={(e) => {
          if (!isMobile || ptrRefreshing) return;
          if ((mobileScrollRef.current?.scrollTop ?? 0) <= 2) {
            pullStartYRef.current = e.touches[0]?.clientY ?? null;
          } else {
            pullStartYRef.current = null;
          }
        }}
        onTouchMove={(e) => {
          if (!isMobile || pullStartYRef.current === null || ptrRefreshing) return;
          if ((mobileScrollRef.current?.scrollTop ?? 0) > 2) {
            pullStartYRef.current = null;
            setPullDistance(0);
            return;
          }
          const delta = (e.touches[0]?.clientY ?? pullStartYRef.current) - pullStartYRef.current;
          if (delta > 0) {
            setPullDistance(Math.min(76, Math.round(delta * 0.48)));
          } else {
            setPullDistance(0);
          }
        }}
        onTouchEnd={() => {
          if (pullStartYRef.current === null) return;
          pullStartYRef.current = null;
          const shouldRefresh = pullDistance >= 52;
          setPullDistance(0);
          if (shouldRefresh) {
            void runPullToRefresh();
          }
        }}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain lg:overflow-visible flex flex-col min-w-0"
      >
        {(pullDistance > 14 || ptrRefreshing) && (
          <div className="lg:hidden flex justify-center pt-2 pb-1 shrink-0">
            <span
              className="pill-atelier px-3 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              {ptrRefreshing
                ? 'Refreshing...'
                : pullDistance >= 52
                  ? 'Release to refresh'
                  : 'Pull to refresh'}
            </span>
          </div>
        )}
        <main ref={stageRef} className="w-full max-w-6xl mx-auto px-4 pt-3 pb-24 lg:px-6 lg:py-6">
          {ready && unencryptedFallback && (
            <div
              role="status"
              className="mb-4 card-atelier p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }}
            >
              <div className="min-w-0 flex-1">
                <div className="font-semibold">
                  Browser Encryption Unavailable — Session-Only Vault Mode
                </div>
                <p className="opacity-90">
                  Plaintext writes to IndexedDB are blocked for safety. Your Vault stays in memory for this tab only — export an encrypted .vaultbak in Profile to keep a copy.
                </p>
              </div>
            </div>
          )}
          {ready && pendingExternalIngest && (
            <div
              className="mb-4 card-atelier p-3.5 flex flex-wrap items-center justify-between gap-3"
              style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }}
            >
              <div className="min-w-0 flex-1 text-xs">
                <div className="font-semibold">
                  External Browser Capture Ready for Review — Not Saved to Vault Yet
                </div>
                <p className="opacity-85 truncate">
                  {pendingExternalIngest.title ?? 'Captured item'} ({pendingExternalIngest.text.slice(0, 72)})
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const item = pendingExternalIngest;
                    setPendingExternalIngest(null);
                    void ingestZeroManualItems([{ ...item, openInCheck: true }]);
                  }}
                  className="tactile control-atelier px-3 py-1.5 text-xs font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  Confirm &amp; Save
                </button>
                <button
                  type="button"
                  onClick={() => setPendingExternalIngest(null)}
                  className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold"
                >
                  Inspect Only
                </button>
              </div>
            </div>
          )}
          {!ready ? (
            <SkeletonCards count={4} />
          ) : (
            <ErrorBoundary key={tab} scope={`${tab.charAt(0).toUpperCase()}${tab.slice(1)} screen`}>
              <Suspense fallback={<SkeletonCards count={3} />}>
              {tab === 'check' ? (
                isMobile ? (
                  <MobileCheckScreen
                    services={services}
                    neuralStatus={neuralStatus}
                    checkHistory={checkHistory}
                    documents={documents}
                    deadlines={deadlines}
                    autoFileEnabled={autoFileEnabled}
                    initialText={checkSeedText}
                    seedVersion={checkSeedVersion}
                    gatekeeperUrl={gatekeeperUrl}
                    nativeApkReport={nativeApkReport}
                    sharedFile={sharedCheckFile}
                    pane={mobileCheckPane}
                    onPaneChange={setMobileCheckPane}
                    shortcutTrigger={shortcutTrigger}
                    onSavedToVault={() => refreshVault()}
                    onSavedToRadar={refreshRadar}
                    onHistoryAdded={() => refreshVault()}
                    onClearHistory={() => handleClearCheckHistory()}
                    onToast={showToast}
                  />
                ) : (
                  <CheckTab
                    services={services}
                    neuralStatus={neuralStatus}
                    checkHistory={checkHistory}
                    documents={documents}
                    deadlines={deadlines}
                    autoFileEnabled={autoFileEnabled}
                    initialText={checkSeedText}
                    seedVersion={checkSeedVersion}
                    gatekeeperUrl={gatekeeperUrl}
                    nativeApkReport={nativeApkReport}
                    sharedFile={sharedCheckFile}
                    mobilePane={mobileCheckPane}
                    onMobilePaneChange={setMobileCheckPane}
                    shortcutTrigger={shortcutTrigger}
                    onOpenShield={() => setTab('guard')}
                    onSavedToVault={() => refreshVault()}
                    onSavedToRadar={refreshRadar}
                    onHistoryAdded={() => refreshVault()}
                    onClearHistory={() => handleClearCheckHistory()}
                    onToast={showToast}
                  />
                )
              ) : tab === 'radar' ? (
                isMobile ? (
                  <MobileRadarScreen
                    services={services}
                    deadlines={deadlines}
                    onRefresh={refreshRadar}
                    onClearDeadlines={handleClearDeadlines}
                    onToast={showToast}
                  />
                ) : (
                  <RadarTab
                    services={services}
                    deadlines={deadlines}
                    onRefresh={refreshRadar}
                    onClearDeadlines={handleClearDeadlines}
                    onToast={showToast}
                  />
                )
              ) : tab === 'guard' ? (
                <GuardTab
                  threatFeedInfo={threatFeedInfo}
                  neuralStatus={neuralStatus}
                  autoFileEnabled={autoFileEnabled}
                  onToggleAutoFile={(next) => void handleToggleAutoFile(next)}
                  onScanScreenshotsNow={handleScanScreenshotsNow}
                  onApkSelected={handleInspectApkFromSheet}
                  onRefreshThreatFeed={refreshThreatFeed}
                  onOpenPermissions={() => openProfileHub('permissions')}
                  onToast={showToast}
                />
              ) : tab === 'vault' ? (
                isMobile ? (
                  <MobileVaultScreen
                    services={services}
                    neuralStatus={neuralStatus}
                    documents={documents}
                    deadlines={deadlines}
                    checkHistory={checkHistory}
                    query={vaultQuery}
                    filterType={vaultFilter}
                    pinnedOnly={pinnedOnly}
                    autoFileEnabled={autoFileEnabled}
                    onToggleAutoFile={(next) => void handleToggleAutoFile(next)}
                    onGmailAutoSync={handleGmailAutoSync}
                    onDisconnectGmail={handleDisconnectGmail}
                    onScanScreenshotsNow={handleScanScreenshotsNow}
                    onQueryChange={setVaultQuery}
                    onFilterChange={setVaultFilter}
                    onPinnedOnlyChange={setPinnedOnly}
                    onRefresh={() => refreshVault()}
                    onClearDocuments={handleClearDocuments}
                    onClearHistory={handleClearCheckHistory}
                    onSendToCheck={(txt) => {
                      setGatekeeperUrl(null);
                      setNativeApkReport(null);
                      setCheckSeedText(txt);
                      setMobileCheckPane('report');
                      selectMainTab('check');
                    }}
                    onToast={showToast}
                  />
                ) : (
                  <VaultTab
                    services={services}
                    neuralStatus={neuralStatus}
                    documents={documents}
                    deadlines={deadlines}
                    checkHistory={checkHistory}
                    query={vaultQuery}
                    filterType={vaultFilter}
                    pinnedOnly={pinnedOnly}
                    autoFileEnabled={autoFileEnabled}
                    onToggleAutoFile={(next) => void handleToggleAutoFile(next)}
                    onGmailAutoSync={handleGmailAutoSync}
                    onDisconnectGmail={handleDisconnectGmail}
                    onScanScreenshotsNow={handleScanScreenshotsNow}
                    onQueryChange={setVaultQuery}
                    onFilterChange={setVaultFilter}
                    onPinnedOnlyChange={setPinnedOnly}
                    onRefresh={() => refreshVault()}
                    onClearDocuments={handleClearDocuments}
                    onClearHistory={handleClearCheckHistory}
                    onSendToCheck={(txt) => {
                      setGatekeeperUrl(null);
                      setNativeApkReport(null);
                      setCheckSeedText(txt);
                      setMobileCheckPane('report');
                      selectMainTab('check');
                    }}
                    onToast={showToast}
                  />
                )
              ) : (
                <ProfileTab
                  section={profileSection}
                  onSectionChange={setProfileSection}
                  onBackFromProfile={() => setTab(lastMainTabRef.current)}
                  services={services}
                  user={user}
                  syncStatus={syncStatus}
                  neuralStatus={neuralStatus}
                  activeTheme={theme}
                  pinEnabled={Boolean(pinHash)}
                  biometricEnabled={biometricEnabled}
                  hasSyncPassphrase={hasSyncPass}
                  autoFileEnabled={autoFileEnabled}
                  documents={documents}
                  checkHistory={checkHistory}
                  query={vaultQuery}
                  onToggleAutoFile={(next) => void handleToggleAutoFile(next)}
                  onGmailAutoSync={handleGmailAutoSync}
                  onDisconnectGmail={handleDisconnectGmail}
                  onScanScreenshotsNow={handleScanScreenshotsNow}
                  onQueryChange={setVaultQuery}
                  onRefresh={() => refreshVault()}
                  onClearHistory={handleClearCheckHistory}
                  onSendToCheck={(txt) => {
                    setGatekeeperUrl(null);
                    setNativeApkReport(null);
                    setCheckSeedText(txt);
                    setMobileCheckPane('report');
                    selectMainTab('check');
                  }}
                  onOpenGuard={() => selectMainTab('guard')}
                  onOpenVault={() => selectMainTab('vault')}
                  onSelectTheme={handleThemeChange}
                  onRestored={async () => {
                    await Promise.all([refreshVault(), refreshRadar()]);
                  }}
                  onSyncNow={() => runSync(user)}
                  onSetPin={handleSetPin}
                  onToggleBiometric={handleToggleBiometric}
                  onSetSyncPassphrase={handleSetSyncPassphrase}
                  onStartTour={() => setOnboardingOpen(true)}
                  onToast={showToast}
                />
              )}
              </Suspense>
            </ErrorBoundary>
          )}
        </main>
      </div>

      <nav
        className="lg:hidden shrink-0 z-30 border-t pb-safe"
        style={{ backgroundColor: 'var(--bg-nav)', borderColor: 'var(--border-line)' }}
      >
        <div className="px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] grid grid-cols-4 gap-1">
          {navItems.map(({ id, shortLabel, Icon }) => {
            const active = tab === id;
            const showUrgentDot = id === 'radar' && urgentRadarCount > 0;
            const showGuardDot = id === 'guard' && threatFeedInfo.verified;
            return (
              <button
                key={id}
                onClick={() => {
                  triggerHaptic(8);
                  selectMainTab(id);
                }}
                className="tactile py-0.5 flex flex-col items-center justify-center gap-1 font-semibold"
                style={{ color: active ? 'var(--text-main)' : 'var(--text-muted)' }}
              >
                <span
                  className="relative w-16 h-8 rounded-full flex items-center justify-center transition-colors duration-200"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                >
                  <Icon className="w-5 h-5" />
                  {showUrgentDot && (
                    <span
                      className="w-2 h-2 rounded-full absolute top-1.5 right-3"
                      style={{ backgroundColor: 'var(--danger-fg)' }}
                    />
                  )}
                  {showGuardDot && (
                    <span
                      className="w-2 h-2 rounded-full absolute top-1.5 right-3"
                      style={{ backgroundColor: 'var(--safe-fg)' }}
                    />
                  )}
                </span>
                <span className="text-xs leading-none" style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}>
                  {shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <ThemePopover
        open={themePopoverOpen}
        activeTheme={theme}
        onSelectTheme={handleThemeChange}
        onClose={() => setThemePopoverOpen(false)}
      />

      <ProfilePopover
        open={profilePopoverOpen}
        user={user}
        onClose={() => setProfilePopoverOpen(false)}
        onOpenThemes={() => setThemePopoverOpen(true)}
        onOpenSettings={() => openProfileHub('overview')}
      />

      <PrivacyLockOverlay
        locked={ready && isLocked && Boolean(pinHash)}
        pinHash={pinHash}
        biometricEnabled={biometricEnabled}
        onUnlock={() => setIsLocked(false)}
      />

      <ToastBanner toast={toast} activeTheme={theme} onDismiss={() => setToast(null)} />

      <OnboardingModal
        open={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
        onTrySampleScan={() => {
          setGatekeeperUrl(null);
          setNativeApkReport(null);
          setCheckSeedText(SAMPLE_TOUR_CHECK_TEXT);
          setCheckSeedVersion((v) => v + 1);
          setMobileCheckPane('report');
          setTab('check');
        }}
      />
    </div>
  );
}

export default App;
