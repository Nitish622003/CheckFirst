import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, Cloud, Cpu, Palette, Search, ShieldCheck, UserCircle2 } from 'lucide-react';
import { createAppServices } from './adapters/registry';
import type {
  CheckHistoryRecord,
  DeadlineRecord,
  DocType,
  DocumentRecord,
  NeuralStatus,
  SyncStatus,
  ThemeId,
  UserSession,
} from './core/domain/types';
import { applyTheme, THEME_CATALOG } from './themes/themes';
import { AuthModal } from './ui/components/AuthModal';
import { ThemeBackupSheet } from './ui/components/ThemeBackupSheet';
import { CheckTab } from './ui/tabs/CheckTab';
import { RadarTab } from './ui/tabs/RadarTab';
import { VaultTab } from './ui/tabs/VaultTab';

type ActiveTab = 'check' | 'radar' | 'vault';

export function App() {
  const services = useMemo(() => createAppServices(), []);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<ActiveTab>('check');
  const [theme, setTheme] = useState<ThemeId>('atelier-ivory');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [user, setUser] = useState<UserSession | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(services.sync.getStatus());
  const [neuralStatus, setNeuralStatus] = useState<NeuralStatus>(services.neural.getStatus());

  const [documents, setDocuments] = useState<Array<DocumentRecord & { semanticScore?: number }>>([]);
  const [deadlines, setDeadlines] = useState<DeadlineRecord[]>([]);
  const [checkHistory, setCheckHistory] = useState<CheckHistoryRecord[]>([]);
  const [vaultQuery, setVaultQuery] = useState('');
  const [vaultFilter, setVaultFilter] = useState<DocType | 'all'>('all');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [checkSeedText, setCheckSeedText] = useState<string | undefined>(undefined);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2600);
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

  useEffect(() => {
    const unsubNeural = services.neural.subscribe(setNeuralStatus);
    const unsubSync = services.sync.subscribe(setSyncStatus);
    const unsubAuth = services.auth.onAuthChange((u) => {
      setUser(u);
      void services.sync.syncNow(u, services.vault);
    });

    async function boot() {
      await services.vault.init();
      const savedTheme = (await services.vault.getPreference('theme')) as ThemeId | null;
      const valid = THEME_CATALOG.some((t) => t.id === savedTheme) ? (savedTheme as ThemeId) : 'atelier-ivory';
      setTheme(valid);
      applyTheme(valid);

      const session = await services.auth.getSession();
      setUser(session);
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
    };
  }, [services, refreshVault, refreshRadar]);

  useEffect(() => {
    if (ready) {
      void refreshVault(vaultQuery, vaultFilter, pinnedOnly);
    }
  }, [ready, vaultQuery, vaultFilter, pinnedOnly, refreshVault]);

  async function handleThemeChange(nextTheme: ThemeId) {
    setTheme(nextTheme);
    applyTheme(nextTheme);
    await services.vault.setPreference('theme', nextTheme);
    const meta = THEME_CATALOG.find((t) => t.id === nextTheme);
    if (meta) showToast(`Theme switched: ${meta.name}`);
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

      {/* DESKTOP ATELIER NAVIGATION RAIL */}
      <aside
        className="hidden lg:flex lg:w-72 lg:flex-col lg:justify-between lg:sticky lg:top-0 lg:h-screen border-r p-5 z-20 shrink-0"
        style={{ backgroundColor: 'var(--bg-rail)', borderColor: 'var(--border-line)' }}
      >
        <div className="space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b" style={{ borderColor: 'var(--border-line)' }}>
            <span
              className="w-10 h-10 control-atelier flex items-center justify-center font-bold text-lg"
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

          <nav className="space-y-1.5">
            {navItems.map(({ id, label, Icon, badge }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className="tactile w-full px-3.5 py-3 control-atelier flex items-center justify-between text-sm font-semibold"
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

          {/* NEURAL ENGINE STATUS CARD */}
          <div className="card-atelier p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                On-Device Neural AI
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
                Load MiniLM Model (23 MB)
              </button>
            )}
            {neuralStatus.state === 'downloading' && (
              <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-line)' }}>
                <div className="h-full transition-all" style={{ width: `${neuralStatus.progressPct}%`, backgroundColor: 'var(--accent)' }} />
              </div>
            )}
          </div>
        </div>

        {/* ACCOUNT + THEME TRIGGERS */}
        <div className="space-y-2.5 pt-4 border-t" style={{ borderColor: 'var(--border-line)' }}>
          <button
            onClick={() => setAuthOpen(true)}
            className="tactile card-atelier w-full p-3 flex items-center gap-2.5 text-left"
          >
            <UserCircle2 className="w-8 h-8 shrink-0" style={{ color: 'var(--accent)' }} />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold truncate">{user ? user.fullName : 'Sign In / Create Account'}</div>
              <div className="text-[11px] truncate flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                <Cloud className="w-3 h-3 shrink-0" />
                {user ? (syncStatus.state === 'synced' ? 'Cloud Restorable' : 'Profile Linked') : 'Keep vault across reinstalls'}
              </div>
            </div>
          </button>

          <button
            onClick={() => setSheetOpen(true)}
            className="tactile surface-subtle w-full py-2.5 px-3 text-xs font-semibold flex items-center justify-between"
          >
            <span className="flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} /> {activeThemeMeta.name}
            </span>
            <span style={{ color: 'var(--text-muted)' }}>Switch</span>
          </button>
        </div>
      </aside>

      {/* MOBILE TOP HEADER */}
      <header
        className="lg:hidden sticky top-0 z-20 backdrop-blur-md border-b"
        style={{ backgroundColor: 'var(--bg-nav)', borderColor: 'var(--border-line)' }}
      >
        <div className="px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span
              className="w-8 h-8 control-atelier flex items-center justify-center font-bold text-xs"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              CF
            </span>
            <div>
              <div className="display-serif text-xl leading-none">CheckFirst</div>
              <div className="mono-tabular text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {activeThemeMeta.name}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setAuthOpen(true)}
              className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
            >
              <UserCircle2 className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>{user ? user.fullName.split(' ')[0] : 'Account'}</span>
            </button>
            <button
              onClick={() => setSheetOpen(true)}
              className="tactile surface-subtle p-2"
              aria-label="Themes & Backup"
            >
              <Palette className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            </button>
          </div>
        </div>
      </header>

      {/* MAIN STUDIO CANVAS */}
      <main className="relative z-10 flex-1 max-w-5xl w-full mx-auto px-4 sm:px-7 py-6 pb-28 lg:pb-10">
        {!ready ? (
          <div className="card-atelier p-6 text-sm" style={{ color: 'var(--text-muted)' }}>
            Opening encrypted local IndexedDB vault...
          </div>
        ) : tab === 'check' ? (
          <CheckTab
            services={services}
            neuralStatus={neuralStatus}
            initialText={checkSeedText}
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
            onQueryChange={setVaultQuery}
            onFilterChange={setVaultFilter}
            onPinnedOnlyChange={setPinnedOnly}
            onRefresh={() => refreshVault()}
            onSendToCheck={(txt) => {
              setCheckSeedText(txt);
              setTab('check');
            }}
            onToast={showToast}
          />
        )}
      </main>

      {/* MOBILE BOTTOM DOCK */}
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

      {/* MODALS */}
      <ThemeBackupSheet
        open={sheetOpen}
        activeTheme={theme}
        vault={services.vault}
        onSelectTheme={handleThemeChange}
        onRestored={async () => {
          await Promise.all([refreshVault(), refreshRadar()]);
        }}
        onClose={() => setSheetOpen(false)}
        onToast={showToast}
      />

      <AuthModal
        open={authOpen}
        user={user}
        syncStatus={syncStatus}
        localItemCount={documents.length + deadlines.length}
        auth={services.auth}
        onClose={() => setAuthOpen(false)}
        onSyncNow={() => runSync(user)}
        onToast={showToast}
      />

      {toast && (
        <div
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 control-atelier text-xs font-semibold shadow-lg max-w-[90vw] text-center"
          style={{ backgroundColor: 'var(--text-main)', color: 'var(--bg-card)' }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
