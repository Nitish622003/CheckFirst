import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, Palette, Search, ShieldCheck } from 'lucide-react';
import { createAppServices } from './adapters/registry';
import type { DeadlineRecord, DocType, DocumentRecord, ThemeId } from './core/domain/types';
import { applyTheme, THEME_CATALOG } from './themes/themes';
import { ThemeBackupSheet } from './ui/components/ThemeBackupSheet';
import { CheckTab } from './ui/tabs/CheckTab';
import { RadarTab } from './ui/tabs/RadarTab';
import { VaultTab } from './ui/tabs/VaultTab';

type ActiveTab = 'check' | 'radar' | 'vault';

export function App() {
  const services = useMemo(() => createAppServices(), []);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<ActiveTab>('check');
  const [theme, setTheme] = useState<ThemeId>('ledger-ivory');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [deadlines, setDeadlines] = useState<DeadlineRecord[]>([]);
  const [vaultQuery, setVaultQuery] = useState('');
  const [vaultFilter, setVaultFilter] = useState<DocType | 'all'>('all');
  const [checkSeedText, setCheckSeedText] = useState<string | undefined>(undefined);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2400);
  }, []);

  const refreshVault = useCallback(
    async (q = vaultQuery, f = vaultFilter) => {
      const docs = await services.vault.listDocuments({ query: q, docType: f });
      setDocuments(docs);
    },
    [services, vaultQuery, vaultFilter]
  );

  const refreshRadar = useCallback(async () => {
    const list = await services.vault.listDeadlines();
    setDeadlines(list);
  }, [services]);

  useEffect(() => {
    async function boot() {
      await services.vault.init();
      const savedTheme = (await services.vault.getPreference('theme')) as ThemeId | null;
      const valid = THEME_CATALOG.some((t) => t.id === savedTheme) ? (savedTheme as ThemeId) : 'ledger-ivory';
      setTheme(valid);
      applyTheme(valid);
      await Promise.all([refreshVault('', 'all'), refreshRadar()]);
      setReady(true);
    }
    void boot();
  }, [services, refreshVault, refreshRadar]);

  useEffect(() => {
    if (ready) {
      void refreshVault(vaultQuery, vaultFilter);
    }
  }, [ready, vaultQuery, vaultFilter, refreshVault]);

  async function handleThemeChange(nextTheme: ThemeId) {
    setTheme(nextTheme);
    applyTheme(nextTheme);
    await services.vault.setPreference('theme', nextTheme);
    const meta = THEME_CATALOG.find((t) => t.id === nextTheme);
    if (meta) showToast(`Theme: ${meta.name}`);
  }

  const activeThemeMeta = THEME_CATALOG.find((t) => t.id === theme) ?? THEME_CATALOG[0];

  return (
    <div className="min-h-screen relative flex flex-col">
      <div className="paper-grain fixed inset-0 z-0" />

      {/* TOP HEADER */}
      <header
        className="sticky top-0 z-20 backdrop-blur-md border-b"
        style={{ backgroundColor: 'var(--bg-nav)', borderColor: 'var(--border-line)' }}
      >
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="w-8 h-8 rounded-xl flex items-center justify-center font-bold text-sm"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              C
            </span>
            <div>
              <div className="display-serif text-xl leading-none">ClearLedger</div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                100% Local • Zero-LLM • {activeThemeMeta.name}
              </div>
            </div>
          </div>

          <button
            onClick={() => setSheetOpen(true)}
            className="tactile surface-subtle px-3 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5"
          >
            <Palette className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            <span>Themes &amp; Backup</span>
          </button>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="relative z-10 flex-1 max-w-3xl w-full mx-auto px-4 py-5 pb-28">
        {!ready ? (
          <div className="card-ledger p-6 text-sm" style={{ color: 'var(--text-muted)' }}>
            Opening encrypted local vault...
          </div>
        ) : tab === 'check' ? (
          <CheckTab
            services={services}
            initialText={checkSeedText}
            onSavedToVault={() => refreshVault()}
            onSavedToRadar={refreshRadar}
            onToast={showToast}
          />
        ) : tab === 'radar' ? (
          <RadarTab
            services={services}
            deadlines={deadlines}
            onRefresh={refreshRadar}
            onToast={showToast}
          />
        ) : (
          <VaultTab
            services={services}
            documents={documents}
            query={vaultQuery}
            filterType={vaultFilter}
            onQueryChange={setVaultQuery}
            onFilterChange={setVaultFilter}
            onRefresh={() => refreshVault()}
            onSendToCheck={(txt) => {
              setCheckSeedText(txt);
              setTab('check');
            }}
            onToast={showToast}
          />
        )}
      </main>

      {/* BOTTOM NAVIGATION */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-30 border-t backdrop-blur-md"
        style={{ backgroundColor: 'var(--bg-nav)', borderColor: 'var(--border-line)' }}
      >
        <div className="max-w-3xl mx-auto px-4 py-2 grid grid-cols-3 gap-2">
          {(
            [
              { id: 'check', label: 'Check', Icon: ShieldCheck },
              { id: 'radar', label: 'Radar', Icon: Clock },
              { id: 'vault', label: 'Vault', Icon: Search },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className="tactile py-2 rounded-2xl flex flex-col items-center justify-center gap-0.5 font-semibold"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                <Icon className="w-5 h-5" />
                <span className="text-xs">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* THEME & BACKUP SHEET */}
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

      {/* TOAST */}
      {toast && (
        <div
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-lg max-w-[90vw] text-center"
          style={{ backgroundColor: 'var(--text-main)', color: 'var(--bg-card)' }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
