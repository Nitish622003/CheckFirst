import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { Clock, Cloud, Cpu, Palette, Search, Shield, ShieldCheck, UserCircle2 } from 'lucide-react';
import { syncLocalThreatFeed } from './adapters/cloud/edgeThreatClient';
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
import {
  buildAutoDeadlines,
  buildAutoVaultDocument,
  buildCheckHistoryEntry,
  hasMatchingDocument,
  shouldAutoFileAnalysis,
} from './core/engines/autoFilingEngine';
import { THREAT_FEED_PUBLIC_KEY_B64 } from './core/engines/threatFeedKey';
import { SEED_THREAT_DOMAINS_LIST } from './core/engines/threatSeedList';
import { hashSecretPbkdf2 } from './core/utils/vaultBackupCrypto';
import {
  addShieldIntentListener,
  configureNativeAutomation,
  consumeNativeAutoCapturedItems,
  consumePendingShieldIntent,
  parseAutoIngestFromUrlHash,
  triggerNativeScreenshotSweep,
  type AutoCapturedNativeItem,
  type PendingShieldPayload,
} from './platform/nativeShieldBridge';
import { applyTheme, THEME_CATALOG } from './themes/themes';
import { AuthModal } from './ui/components/AuthModal';
import { PassiveShieldSheet } from './ui/components/PassiveShieldSheet';
import { PrivacyLockOverlay } from './ui/components/PrivacyLockOverlay';
import { ThemeBackupSheet } from './ui/components/ThemeBackupSheet';
import { CheckTab } from './ui/tabs/CheckTab';
import { RadarTab } from './ui/tabs/RadarTab';
import { VaultTab } from './ui/tabs/VaultTab';

type ActiveTab = 'check' | 'radar' | 'vault';

const QUICK_THEME_IDS: ThemeId[] = [
  'liquid-glass',
  'aurora-velvet',
  'neo-brutal',
  'bento-pastel',
  'cyber-kinetic',
  'sovereign-noir',
  'atelier-ivory',
];

export function App() {
  const services = useMemo(() => createAppServices(), []);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<ActiveTab>('check');
  const [theme, setTheme] = useState<ThemeId>('atelier-ivory');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [shieldOpen, setShieldOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; undo?: () => Promise<void> } | null>(null);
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
  const [gatekeeperUrl, setGatekeeperUrl] = useState<string | null>(null);
  const [nativeApkReport, setNativeApkReport] = useState<AnalysisReport | null>(null);
  const [pinHash, setPinHash] = useState<string>('');
  const [isLocked, setIsLocked] = useState(false);
  const [hasSyncPass, setHasSyncPass] = useState(() => hasCloudSyncPassphrase());
  const [pendingExternalIngest, setPendingExternalIngest] = useState<{
    title?: string;
    text: string;
    sourceTag?: string;
  } | null>(null);

  const stageRef = useRef<HTMLElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const bgHiddenAtRef = useRef<number | null>(null);
  const pinHashRef = useRef<string>('');

  const showToast = useCallback((msg: string, undo?: () => Promise<void>) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ msg, undo });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, undo ? 5000 : 2600);
  }, []);

  const refreshVault = useCallback(
    async (q = vaultQuery, f = vaultFilter, p = pinnedOnly) => {
      let queryEmbedding: number[] | null = null;
      if (q.trim() && services.neural.getStatus().state === 'ready') {
        queryEmbedding = await services.neural.embed(q);
      }
      const [docs, hist] = await Promise.all([
        services.vault.listDocuments({ query: q, queryEmbedding, docType: f, pinnedOnly: p }),
        services.vault.listCheckHistory(),
      ]);
      setDocuments(docs);
      setCheckHistory(hist);
    },
    [services, vaultQuery, vaultFilter, pinnedOnly]
  );

  const refreshRadar = useCallback(async () => {
    const list = await services.vault.listDeadlines();
    setDeadlines(list);
  }, [services]);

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

      for (const item of items) {
        if (!item.text?.trim()) continue;
        lastText = item.text;

        if (item.sourceTag && hasMatchingDocument(docsCopy, item.text, item.sourceTag)) {
          continue;
        }

        const neuralScore = services.neural.getStatus().state === 'ready'
          ? await services.neural.scoreSemantics(item.text)
          : null;
        const report = services.analyzer.analyze(item.text, undefined, neuralScore);
        await services.vault.saveCheckHistory(buildCheckHistoryEntry(item.text, report));

        const decision = shouldAutoFileAnalysis(item.text, report);
        if ((decision.shouldSaveDocument || decision.shouldTrackDeadlines) && !hasMatchingDocument(docsCopy, item.text, item.sourceTag)) {
          let docId: string | undefined;
          if (decision.shouldSaveDocument) {
            const emb = services.neural.getStatus().state === 'ready'
              ? (await services.neural.embed(item.text)) ?? undefined
              : undefined;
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

      if (savedDocsCount > 0 || savedDeadlinesCount > 0) {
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
        setTab('check');
      } else if (pendingIntent.kind === 'text' && pendingIntent.text) {
        setGatekeeperUrl(null);
        setNativeApkReport(null);
        setCheckSeedText(pendingIntent.text);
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
        setTab('check');
      }
    },
    [ingestZeroManualItems, services.analyzer.rulepackVersion]
  );

  const refreshThreatFeed = useCallback(async () => {
    const res = await syncLocalThreatFeed(THREAT_FEED_PUBLIC_KEY_B64);
    setThreatFeedInfo(res);
    void configureNativeAutomation({ blockedDomains: SEED_THREAT_DOMAINS_LIST });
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
      await services.vault.init();
      const [savedTheme, savedAutoFile, savedPinHash] = await Promise.all([
        services.vault.getPreference('theme'),
        services.vault.getPreference('auto_file'),
        services.vault.getPreference('privacy_pin_hash'),
      ]);
      const valid = THEME_CATALOG.some((t) => t.id === savedTheme) ? (savedTheme as ThemeId) : 'atelier-ivory';
      setTheme(valid);
      applyTheme(valid);
      setAutoFileEnabled(savedAutoFile !== 'false');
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
      void configureNativeAutomation({ blockedDomains: SEED_THREAT_DOMAINS_LIST });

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
  }, [services, refreshVault, refreshRadar, applyPendingIntent, ingestZeroManualItems]);

  useEffect(() => {
    if (ready) {
      void refreshVault(vaultQuery, vaultFilter, pinnedOnly);
    }
  }, [ready, vaultQuery, vaultFilter, pinnedOnly, refreshVault]);

  useEffect(() => {
    if (!ready || !stageRef.current) return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(stageRef.current, { opacity: 0.72, y: 8 }, { opacity: 1, y: 0, duration: 0.28, ease: 'power2.out' });
    });
    return () => ctx.revert();
  }, [tab, ready]);

  async function handleThemeChange(nextTheme: ThemeId) {
    setTheme(nextTheme);
    applyTheme(nextTheme);
    await services.vault.setPreference('theme', nextTheme);
    const meta = THEME_CATALOG.find((t) => t.id === nextTheme);
    if (meta) showToast(`Theme: ${meta.name} (${meta.era})`);
  }

  async function handleInspectApkFromSheet(file: File) {
    const buf = await file.arrayBuffer();
    const parsed = await extractPermissionsFromApkBuffer(buf);
    const rep = buildApkRiskReport(file.name, parsed.permissions, services.analyzer.rulepackVersion, {
      hasEmbeddedApk: parsed.hasEmbeddedApk,
      zipBombFlag: parsed.zipBombFlag,
    });
    setNativeApkReport(rep);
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
      showToast('App Privacy PIN disabled.');
      return;
    }
    const nextHash = await hashSecretPbkdf2(pin);
    pinHashRef.current = nextHash;
    setPinHash(nextHash);
    await services.vault.setPreference('privacy_pin_hash', nextHash);
    showToast('App Privacy PIN enabled (PBKDF2-SHA256 210k).');
  }

  async function handleSetSyncPassphrase(pass: string) {
    if (!pass) {
      clearCloudSyncPassphrase();
      setHasSyncPass(false);
      showToast('Cleared in-memory Cloud E2EE Sync Key.');
      return;
    }
    setCloudSyncPassphrase(pass);
    setHasSyncPass(true);
    showToast('Cloud E2EE Sync Key active for this session.');
    if (user?.provider === 'supabase') {
      await runSync(user);
    }
  }

  async function handleScanScreenshotsNow() {
    const res = await triggerNativeScreenshotSweep();
    if (!res.queued) {
      showToast(
        res.granted === false
          ? 'Grant Photos/Images access in Android to auto-scan receipt screenshots.'
          : 'Screenshot ML Kit Auto-Watcher runs on the Android APK build.'
      );
      return;
    }
    showToast('Scanning recent phone screenshots with on-device ML Kit...');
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

  const activeThemeMeta = THEME_CATALOG.find((t) => t.id === theme) ?? THEME_CATALOG[0];

  const navItems = [
    { id: 'check' as const, label: 'Check Studio', shortLabel: 'Check', Icon: ShieldCheck, badge: null },
    {
      id: 'radar' as const,
      label: 'Expiry Radar',
      shortLabel: 'Radar',
      Icon: Clock,
      badge: deadlines.filter((d) => d.status === 'active').length || null,
    },
    { id: 'vault' as const, label: 'Memory Vault', shortLabel: 'Vault', Icon: Search, badge: documents.length || null },
  ];

  return (
    <div className="min-h-screen relative flex flex-col lg:flex-row">
      <div className="paper-grain fixed inset-0 z-0" />

      <aside
        className="hidden lg:flex lg:w-68 lg:flex-col lg:justify-between lg:sticky lg:top-0 lg:h-screen border-r p-4 z-20 shrink-0 backdrop-blur-md"
        style={{ backgroundColor: 'var(--bg-rail)', borderColor: 'var(--border-line)' }}
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-line)' }}>
            <span
              className="w-9 h-9 control-atelier flex items-center justify-center font-bold text-sm"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              CF
            </span>
            <div>
              <div className="display-serif text-2xl leading-none">CheckFirst</div>
              <div className="mono-tabular text-[10px] uppercase tracking-wider mt-1" style={{ color: 'var(--text-muted)' }}>
                {activeThemeMeta.era}
              </div>
            </div>
          </div>

          <nav className="space-y-1">
            {navItems.map(({ id, label, Icon, badge }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className="tactile w-full px-3 py-2.5 control-atelier flex items-center justify-between text-sm font-semibold"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-muted)',
                    borderLeft: active ? '3px solid var(--accent)' : '3px solid transparent',
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" /> {label}
                  </span>
                  {badge !== null && (
                    <span className="mono-tabular text-[11px] px-2 py-0.5 pill-atelier" style={{ backgroundColor: 'var(--bg-card)' }}>
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <button
            onClick={() => setShieldOpen(true)}
            className="tactile card-atelier w-full p-3 text-left space-y-1"
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                Passive Shield
              </span>
              <span className="mono-tabular text-[10px] uppercase" style={{ color: 'var(--safe-fg)' }}>
                {threatFeedInfo.verified ? 'Verified' : 'Ready'}
              </span>
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Link Gatekeeper • DNS Shield • .APK Guard
            </p>
          </button>

          <div className="card-atelier p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                On-Device Neural
              </span>
              <span className="mono-tabular text-[10px] uppercase" style={{ color: 'var(--accent)' }}>
                {neuralStatus.state}
              </span>
            </div>
            <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
              {neuralStatus.detail}
            </p>
            {neuralStatus.state === 'idle' && (
              <button
                onClick={() => void services.neural.warmUp()}
                className="tactile w-full py-1.5 control-atelier text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                Load MiniLM (23 MB)
              </button>
            )}
            {neuralStatus.state === 'downloading' && (
              <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-line)' }}>
                <div className="h-full transition-all" style={{ width: `${neuralStatus.progressPct}%`, backgroundColor: 'var(--accent)' }} />
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2 pt-3 border-t" style={{ borderColor: 'var(--border-line)' }}>
          <button onClick={() => setAuthOpen(true)} className="tactile card-atelier w-full p-2.5 flex items-center gap-2.5 text-left">
            <UserCircle2 className="w-7 h-7 shrink-0" style={{ color: 'var(--accent)' }} />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold truncate">{user ? user.fullName : 'Sign In / Create Account'}</div>
              <div className="text-[10px] truncate flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                <Cloud className="w-3 h-3 shrink-0" />
                {user ? (syncStatus.state === 'synced' ? 'Cloud Restorable' : 'Profile Linked') : 'Prevent data loss on reinstall'}
              </div>
            </div>
          </button>

          <button
            onClick={() => setSheetOpen(true)}
            className="tactile surface-subtle w-full py-2 px-3 text-xs font-semibold flex items-center justify-between"
          >
            <span className="flex items-center gap-1.5 truncate">
              <Palette className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} /> {activeThemeMeta.name}
            </span>
            <span style={{ color: 'var(--text-muted)' }}>All 11</span>
          </button>
        </div>
      </aside>

      <header
        className="lg:hidden sticky top-0 z-20 backdrop-blur-md border-b"
        style={{ backgroundColor: 'var(--bg-nav)', borderColor: 'var(--border-line)' }}
      >
        <div className="px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="w-8 h-8 control-atelier flex items-center justify-center font-bold text-xs"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              CF
            </span>
            <div>
              <div className="display-serif text-lg leading-none">CheckFirst</div>
              <button
                type="button"
                onClick={() => setSheetOpen(true)}
                className="mono-tabular text-[10px] mt-0.5 inline-flex items-center gap-1 hover:underline"
                style={{ color: 'var(--text-muted)' }}
                aria-label="Open theme selector"
              >
                <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: activeThemeMeta.swatches[3] }} />
                {activeThemeMeta.name} ▾
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button onClick={() => setShieldOpen(true)} className="tactile surface-subtle p-2" aria-label="Passive Shield">
              <Shield className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            </button>
            <button onClick={() => setAuthOpen(true)} className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1">
              <UserCircle2 className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>{user ? user.fullName.split(' ')[0] : 'Account'}</span>
            </button>
            <button onClick={() => setSheetOpen(true)} className="tactile surface-subtle p-2" aria-label="Themes & Backup">
              <Palette className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            </button>
          </div>
        </div>
      </header>

      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 pt-3 hidden lg:flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1.5 shrink-0">
            {QUICK_THEME_IDS.map((id) => {
              const meta = THEME_CATALOG.find((t) => t.id === id)!;
              const active = theme === id;
              return (
                <button
                  key={id}
                  onClick={() => void handleThemeChange(id)}
                  className="tactile pill-atelier px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1.5 shrink-0"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'var(--bg-card)',
                    color: active ? 'var(--accent-ink)' : 'var(--text-muted)',
                    border: 'var(--border-w) solid var(--border-line)',
                  }}
                >
                  <span className="w-2 h-2 rounded-full border border-black/20" style={{ backgroundColor: meta.swatches[3] }} />
                  {meta.name}
                </button>
              );
            })}
            <button
              onClick={() => setSheetOpen(true)}
              className="tactile pill-atelier px-2.5 py-1 text-[11px] font-semibold shrink-0"
              style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }}
            >
              + All 11 &amp; Drive Backup
            </button>
          </div>
        </div>

        <main ref={stageRef} className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-4 pb-24 lg:pb-8">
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
            <div className="card-atelier p-6 text-sm" style={{ color: 'var(--text-muted)' }}>
              Opening encrypted local IndexedDB vault...
            </div>
          ) : tab === 'check' ? (
            <CheckTab
              services={services}
              neuralStatus={neuralStatus}
              checkHistory={checkHistory}
              documents={documents}
              deadlines={deadlines}
              autoFileEnabled={autoFileEnabled}
              initialText={checkSeedText}
              gatekeeperUrl={gatekeeperUrl}
              nativeApkReport={nativeApkReport}
              onOpenShield={() => setShieldOpen(true)}
              onSavedToVault={() => refreshVault()}
              onSavedToRadar={refreshRadar}
              onHistoryAdded={() => refreshVault()}
              onToast={showToast}
            />
          ) : tab === 'radar' ? (
            <RadarTab services={services} deadlines={deadlines} onRefresh={refreshRadar} onToast={showToast} />
          ) : (
            <VaultTab
              services={services}
              neuralStatus={neuralStatus}
              documents={documents}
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
              onSendToCheck={(txt) => {
                setGatekeeperUrl(null);
                setNativeApkReport(null);
                setCheckSeedText(txt);
                setTab('check');
              }}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 border-t backdrop-blur-md"
        style={{ backgroundColor: 'var(--bg-nav)', borderColor: 'var(--border-line)' }}
      >
        <div className="px-4 py-2 grid grid-cols-3 gap-2">
          {navItems.map(({ id, shortLabel, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className="tactile control-atelier py-2 flex flex-col items-center justify-center gap-0.5 font-semibold"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                <Icon className="w-5 h-5" />
                <span className="text-xs">{shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <ThemeBackupSheet
        open={sheetOpen}
        activeTheme={theme}
        vault={services.vault}
        driveBackup={services.driveBackup}
        onSelectTheme={handleThemeChange}
        onRestored={async () => {
          await Promise.all([refreshVault(), refreshRadar()]);
        }}
        onClose={() => setSheetOpen(false)}
        onToast={showToast}
      />

      <PassiveShieldSheet
        open={shieldOpen}
        threatFeedInfo={threatFeedInfo}
        autoFileEnabled={autoFileEnabled}
        onToggleAutoFile={(next) => void handleToggleAutoFile(next)}
        onScanScreenshotsNow={handleScanScreenshotsNow}
        onApkSelected={handleInspectApkFromSheet}
        onRefreshThreatFeed={refreshThreatFeed}
        onClose={() => setShieldOpen(false)}
        onToast={showToast}
      />

      <AuthModal
        open={authOpen}
        user={user}
        syncStatus={syncStatus}
        localItemCount={documents.length + deadlines.length}
        pinEnabled={Boolean(pinHash)}
        hasSyncPassphrase={hasSyncPass}
        auth={services.auth}
        onClose={() => setAuthOpen(false)}
        onSyncNow={() => runSync(user)}
        onSetPin={handleSetPin}
        onSetSyncPassphrase={handleSetSyncPassphrase}
        onToast={showToast}
      />

      <PrivacyLockOverlay
        locked={ready && isLocked && Boolean(pinHash)}
        pinHash={pinHash}
        onUnlock={() => setIsLocked(false)}
      />

      {toast && (
        <div
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 control-atelier text-xs font-semibold shadow-lg max-w-[90vw] flex items-center gap-3"
          style={{ backgroundColor: 'var(--text-main)', color: 'var(--bg-card)' }}
        >
          <span>{toast.msg}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.undo;
                setToast(null);
                if (fn) void fn();
              }}
              className="underline font-bold shrink-0"
              style={{ color: 'var(--accent)' }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default App;
