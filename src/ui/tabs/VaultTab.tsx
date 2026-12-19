import { useState, type ChangeEvent } from 'react';
import {
  Camera,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  FileUp,
  History,
  Lock,
  Mail,
  Pencil,
  Pin,
  Search,
  ShieldAlert,
  Square,
  Trash2,
  TrendingUp,
  Unlink,
  Zap,
} from 'lucide-react';
import type { CheckHistoryRecord, DeadlineRecord, DocType, DocumentRecord, NeuralStatus } from '../../core/domain/types';
import {
  computeBundleSummary,
  downloadClaimPacketHtml,
  downloadVaultCsv,
  exportSelectedVaultBak,
} from '../../core/engines/claimBundleEngine';
import { sortVaultDocuments, type VaultSortMode } from '../../core/engines/vaultSearchEngine';
import { computeSpendPulse } from '../../core/engines/spendPulseEngine';
import type { AppServices } from '../../core/ports/interfaces';
import {
  detectCurrencySymbol,
  formatCheckKindLabel,
  formatCleanMerchant,
  formatDocTypeLabel,
  formatMinorCurrency,
  formatShortDate,
  newId,
  nowUtc,
  resolveCleanDocTitle,
} from '../../core/utils/ids';
import { exportOrShareTextFile, isNativeAndroidApp, triggerHaptic } from '../../platform/nativeShieldBridge';
import { ConfirmClearButton } from '../components/ConfirmClearButton';
import { DocumentEditForm } from '../components/DocumentEditForm';
import { NativeSwitch } from '../components/NativeSwitch';

interface VaultTabProps {
  services: AppServices;
  neuralStatus: NeuralStatus;
  documents: Array<DocumentRecord & { semanticScore?: number }>;
  deadlines?: DeadlineRecord[];
  checkHistory: CheckHistoryRecord[];
  query: string;
  filterType: DocType | 'all';
  pinnedOnly: boolean;
  autoFileEnabled: boolean;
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
  onToast: (msg: string, undoAction?: () => Promise<void>) => void;
  embeddedSubView?: 'docs' | 'history';
}

const FILTERS: Array<{ id: DocType | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'receipt', label: 'Receipts' },
  { id: 'bill', label: 'Bills' },
  { id: 'ticket', label: 'Tickets' },
  { id: 'contract', label: 'Contracts' },
  { id: 'message', label: 'Messages' },
];

export function VaultTab({
  services,
  neuralStatus,
  documents,
  deadlines = [],
  checkHistory,
  query,
  filterType,
  pinnedOnly,
  autoFileEnabled,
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
  onToast,
  embeddedSubView,
}: VaultTabProps) {
  const [subView, setSubView] = useState<'docs' | 'history'>('docs');
  const activeSubView = embeddedSubView ?? subView;
  void neuralStatus;
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [showPassphraseBox, setShowPassphraseBox] = useState(false);
  const [bundlePassphrase, setBundlePassphrase] = useState('');
  const [bundleBusy, setBundleBusy] = useState(false);
  const [pulseExpanded, setPulseExpanded] = useState(false);
  const [sortMode, setSortMode] = useState<VaultSortMode>('newest');
  const [presets, setPresets] = useState<Array<{ name: string; query: string; filterType: DocType | 'all'; pinnedOnly: boolean; sortMode: VaultSortMode }>>(() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('cf_web_vault_presets') : null;
      return raw ? (JSON.parse(raw) as Array<{ name: string; query: string; filterType: DocType | 'all'; pinnedOnly: boolean; sortMode: VaultSortMode }>) : [];
    } catch {
      return [];
    }
  });
  const [presetNameDraft, setPresetNameDraft] = useState('');
  const [showPresetInput, setShowPresetInput] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [trashedDocs, setTrashedDocs] = useState<DocumentRecord[]>([]);
  const [trashedDeadlines, setTrashedDeadlines] = useState<DeadlineRecord[]>([]);

  function saveCurrentPreset() {
    const name = presetNameDraft.trim().slice(0, 32);
    if (!name) return;
    const next = [...presets.filter((p) => p.name.toLowerCase() !== name.toLowerCase()), { name, query, filterType, pinnedOnly, sortMode }].slice(0, 8);
    setPresets(next);
    try {
      localStorage.setItem('cf_web_vault_presets', JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    setPresetNameDraft('');
    setShowPresetInput(false);
    onToast(`Saved filter "${name}"`);
  }

  async function loadTrashSnapshot() {
    const snap = await services.vault.exportRawSnapshot();
    setTrashedDocs(snap.documents.filter((d) => Boolean(d.deletedAtUtc)));
    setTrashedDeadlines(snap.deadlines.filter((d) => Boolean(d.deletedAtUtc)));
  }

  const displayDocuments = query.trim() ? documents : sortVaultDocuments(documents, sortMode);
  const sortLabels: Record<VaultSortMode, string> = {
    newest: 'Newest',
    oldest: 'Oldest',
    amount_desc: 'Amount ↓',
    merchant_asc: 'Merchant A–Z',
  };
  const nextSort = (): VaultSortMode => {
    const order: VaultSortMode[] = ['newest', 'oldest', 'amount_desc', 'merchant_asc'];
    return order[(order.indexOf(sortMode) + 1) % order.length];
  };

  const spendPulse = computeSpendPulse(documents, deadlines);
  const selectedDocs = documents.filter((d) => selectedIds.has(d.id));
  const selectedSummary = computeBundleSummary(selectedDocs);
  const bundleTotalLabel = Object.entries(selectedSummary.totalsByCurrency)
    .map(([cur, minor]) => formatMinorCurrency(minor, cur))
    .join(' + ');

  function toggleSelectedDoc(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleExportClaimHtml() {
    if (selectedDocs.length === 0) {
      onToast('Select at least one document for your Claim / Tax bundle.');
      return;
    }
    const filename = downloadClaimPacketHtml(selectedDocs);
    onToast(`Downloaded ${filename} (open to Print / Save PDF)`);
  }

  async function handleExportSubsetVaultBak() {
    if (selectedDocs.length === 0) {
      onToast('Select documents to include in encrypted .vaultbak.');
      return;
    }
    if (bundlePassphrase.trim().length < 6) {
      onToast('Enter a passphrase (min 6 chars) to encrypt the subset bundle.');
      return;
    }
    setBundleBusy(true);
    try {
      const { pkg, filename } = await exportSelectedVaultBak(selectedDocs, deadlines, bundlePassphrase);
      const outcome = await exportOrShareTextFile({
        filename,
        content: JSON.stringify(pkg, null, 2),
        mimeType: 'application/json',
        shareTitle: 'Save or Share Encrypted Vault Bundle',
      });
      setBundlePassphrase('');
      setShowPassphraseBox(false);
      onToast(
        outcome === 'shared'
          ? `Ready to save/share encrypted bundle (${selectedDocs.length} docs)!`
          : `Encrypted subset exported (${selectedDocs.length} docs)!`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to export encrypted bundle.');
    } finally {
      setBundleBusy(false);
    }
  }

  async function triggerGmailSync(useSample = false) {
    setGmailBusy(true);
    try {
      await onGmailAutoSync(useSample);
    } finally {
      setGmailBusy(false);
    }
  }

  async function handleAddFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      onToast(`Indexing ${file.name} locally...`);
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
      const embedding: number[] | undefined = vec ?? undefined;

      await services.vault.saveDocument({
        id: newId(),
        schemaVersion: 2,
        docType: inferredType,
        title: file.name.replace(/\.[^.]+$/, ''),
        rawText: extracted.text,
        imagePreviewDataUrl: extracted.previewDataUrl,
        embedding,
        mimeType: file.type,
        currency: detectCurrencySymbol(extracted.text),
        docDateUtc: nowUtc(),
        createdAtUtc: nowUtc(),
        updatedAtUtc: nowUtc(),
      });
      await onRefresh();
      onToast(`Saved "${file.name}" to Vault!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to index file.');
    }
  }

  return (
    <div className="space-y-3.5 sm:space-y-5">
      {!embeddedSubView && (
        <div className="flex flex-wrap items-center lg:items-end justify-between gap-2.5 lg:pb-3 lg:border-b" style={{ borderColor: 'var(--border-line)' }}>
          <div className="hidden lg:block">
            <h1 className="text-2xl font-bold tracking-tight">Memory Vault</h1>
            <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Receipts, bills, tickets, leases &amp; scan logs
            </p>
          </div>

          <div className="flex items-center justify-between w-full lg:w-auto gap-2">
            <div className="p-1 surface-subtle rounded-full lg:rounded-[var(--radius-control)] flex gap-1 flex-1 sm:flex-initial">
              <button
                onClick={() => {
                  triggerHaptic(6);
                  setSubView('docs');
                }}
                className="flex-1 sm:flex-initial px-3 py-1.5 rounded-full lg:rounded-[var(--radius-control)] text-xs font-semibold"
                style={{
                  backgroundColor: activeSubView === 'docs' ? 'var(--bg-card)' : 'transparent',
                  color: activeSubView === 'docs' ? 'var(--text-main)' : 'var(--text-muted)',
                }}
              >
                Documents ({documents.length})
              </button>
              <button
                onClick={() => {
                  triggerHaptic(6);
                  setSubView('history');
                }}
                className="flex-1 sm:flex-initial px-3 py-1.5 rounded-full lg:rounded-[var(--radius-control)] text-xs font-semibold flex items-center justify-center gap-1"
                style={{
                  backgroundColor: activeSubView === 'history' ? 'var(--bg-card)' : 'transparent',
                  color: activeSubView === 'history' ? 'var(--text-main)' : 'var(--text-muted)',
                }}
              >
                <History className="w-3.5 h-3.5" /> Log ({checkHistory.length})
              </button>
            </div>

            <label
              className="tactile rounded-full lg:rounded-[var(--radius-control)] px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <FileUp className="w-3.5 h-3.5" /> Add File
              <input type="file" accept="image/*,.pdf,.txt,.eml" onChange={handleAddFile} className="hidden" />
            </label>
          </div>
        </div>
      )}

      {embeddedSubView === 'docs' && (
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
            All uploaded &amp; auto-filed documents ({documents.length})
          </div>
          <label
            className="tactile rounded-full lg:rounded-[var(--radius-control)] px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <FileUp className="w-3.5 h-3.5" /> Upload Doc
            <input type="file" accept="image/*,.pdf,.txt,.eml" onChange={handleAddFile} className="hidden" />
          </label>
        </div>
      )}

      {activeSubView === 'docs' ? (
        <>
          <div className="card-atelier p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-semibold flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                  Auto-Sync Inbox &amp; Screenshots
                </div>
                <p className="text-[11px] hidden sm:block" style={{ color: 'var(--text-muted)' }}>
                  Imports receipts, tickets &amp; cutoff dates
                </p>
              </div>
              <div className="flex lg:hidden items-center gap-1.5 shrink-0">
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>Auto</span>
                <NativeSwitch
                  checked={autoFileEnabled}
                  ariaLabel="Toggle Auto-File Inbox Items"
                  onChange={(next) => onToggleAutoFile(next)}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
              <button
                disabled={gmailBusy}
                onClick={() => {
                  triggerHaptic(6);
                  void triggerGmailSync(!services.gmailSync.isConfigured);
                }}
                className="tactile control-atelier px-3 py-2 sm:py-1.5 text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {gmailBusy
                    ? 'Syncing...'
                    : services.gmailSync.isConfigured
                      ? services.gmailSync.isConnected
                        ? 'Sync Gmail'
                        : 'Connect Gmail'
                      : 'Sample Inbox'}
                </span>
              </button>
              {services.gmailSync.isConnected && (
                <button
                  onClick={onDisconnectGmail}
                  className="tactile surface-subtle px-2.5 py-2 sm:py-1.5 text-xs font-semibold flex items-center justify-center gap-1"
                >
                  <Unlink className="w-3 h-3 shrink-0" /> Revoke
                </button>
              )}
              <button
                onClick={() => {
                  triggerHaptic(6);
                  void onScanScreenshotsNow();
                }}
                className="tactile surface-subtle px-2.5 py-2 sm:py-1.5 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{isNativeAndroidApp() ? 'Screenshots' : 'Screenshots (APK)'}</span>
              </button>
              <div className="hidden lg:flex items-center gap-2 pl-2 ml-1 border-l" style={{ borderColor: 'var(--border-line)' }}>
                <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>Auto-File</span>
                <NativeSwitch
                  checked={autoFileEnabled}
                  ariaLabel="Toggle Auto-File Bills and Deadlines"
                  onChange={(next) => onToggleAutoFile(next)}
                />
              </div>
            </div>
          </div>

          {(documents.length > 0 || deadlines.length > 0) && (
            <div className="card-atelier p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <TrendingUp className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                  <span>Spend Summary</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(5);
                    setPulseExpanded((v) => !v);
                  }}
                  className="tactile surface-subtle px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1"
                >
                  {pulseExpanded ? 'Hide' : 'Breakdown'}
                  {pulseExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Recap: Protected value{' '}
                <strong style={{ color: 'var(--text-main)' }}>
                  {formatMinorCurrency(
                    deadlines
                      .filter((d) => !d.deletedAtUtc && d.status === 'active' && (d.deadlineType === 'return' || d.deadlineType === 'warranty'))
                      .reduce((acc, d) => acc + (d.amountMinor ?? 0), 0),
                    spendPulse.primaryCurrency
                  )}
                </strong>{' '}
                · Closed reminders: <strong>{deadlines.filter((d) => !d.deletedAtUtc && d.status === 'done').length}</strong>
                {spendPulse.topMerchants[0] ? ` · Top merchant: ${spendPulse.topMerchants[0].merchant}` : ''}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="surface-subtle p-2.5 min-w-0">
                  <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                    30d Logged
                  </div>
                  <div className="tabular text-sm font-bold truncate mt-0.5">
                    {formatMinorCurrency(spendPulse.monthSpendMinor, spendPulse.primaryCurrency)}
                  </div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                    {spendPulse.monthDocCount} docs
                  </div>
                </div>

                <div className="surface-subtle p-2.5 min-w-0">
                  <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                    Recurring / mo
                  </div>
                  <div className="tabular text-sm font-bold truncate mt-0.5" style={{ color: 'var(--warn-fg)' }}>
                    {formatMinorCurrency(spendPulse.monthlyRecurringMinor, spendPulse.primaryCurrency)}
                  </div>
                  <div className="text-[11px] tabular truncate" style={{ color: 'var(--text-muted)' }}>
                    {formatMinorCurrency(spendPulse.annualizedRecurringMinor, spendPulse.primaryCurrency)}/yr
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const top = spendPulse.topMerchants[0]?.merchant;
                    if (top) onQueryChange(query === top ? '' : top);
                  }}
                  className="tactile surface-subtle p-2.5 min-w-0 text-left"
                >
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Top Merchant
                  </div>
                  <div className="text-xs font-bold truncate mt-1">
                    {spendPulse.topMerchants[0]?.merchant ?? 'None yet'}
                  </div>
                  <div className="text-[11px] tabular font-medium" style={{ color: 'var(--accent)' }}>
                    {spendPulse.topMerchants[0]
                      ? `${formatMinorCurrency(spendPulse.topMerchants[0].totalMinor, spendPulse.primaryCurrency)} · Filter`
                      : '—'}
                  </div>
                </button>
              </div>

              {pulseExpanded && (
                <div className="pt-2 border-t space-y-2 text-xs" style={{ borderColor: 'var(--border-line)' }}>
                  {spendPulse.leakWarnings.length > 0 ? (
                    <div className="space-y-1">
                      {spendPulse.leakWarnings.map((w, idx) => (
                        <div key={idx} className="surface-subtle px-2.5 py-1.5 text-[11px]">
                          {w}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Save receipts or recurring plans to surface 30-day money leaks automatically.
                    </div>
                  )}

                  {spendPulse.topMerchants.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {spendPulse.topMerchants.map((m) => (
                        <div
                          key={m.merchant}
                          className="surface-subtle px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="truncate font-medium">
                            {m.merchant} ({m.count})
                          </span>
                          <span className="tabular font-semibold shrink-0">
                            {formatMinorCurrency(m.totalMinor, m.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder="Search bills, receipts, tickets, leases..."
                className="w-full pl-10 pr-4 py-2.5 sm:py-3 rounded-full sm:rounded-[var(--radius-card)] card-atelier text-sm outline-none"
              />
            </div>

            <button
              onClick={() => {
                triggerHaptic(6);
                onPinnedOnlyChange(!pinnedOnly);
              }}
              aria-label="Filter pinned only"
              className="tactile px-3.5 py-2.5 rounded-full sm:rounded-[var(--radius-control)] text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0"
              style={{
                backgroundColor: pinnedOnly ? 'var(--accent)' : 'var(--bg-subtle)',
                color: pinnedOnly ? 'var(--accent-ink)' : 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            >
              <Pin className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">Pinned Only</span>
            </button>
          </div>

          <div className="grid grid-cols-3 sm:flex sm:flex-wrap gap-1.5 pb-1">
            {FILTERS.map((f) => {
              const active = filterType === f.id;
              return (
                <button
                  key={f.id}
                  onClick={() => {
                    triggerHaptic(6);
                    onFilterChange(f.id);
                  }}
                  className="tactile pill-atelier px-3 py-1.5 text-xs font-semibold text-center truncate shrink-0"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'var(--bg-subtle)',
                    color: active ? 'var(--accent-ink)' : 'var(--text-main)',
                    border: `var(--border-w) solid ${active ? 'var(--accent)' : 'var(--border-line)'}`,
                  }}
                >
                  {f.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                setSortMode(nextSort());
              }}
              className="tactile pill-atelier px-3 py-1.5 text-xs font-semibold text-center truncate shrink-0"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            >
              Sort: {sortLabels[sortMode]}
            </button>
            <button
              type="button"
              onClick={() => setShowPresetInput((v) => !v)}
              className="tactile pill-atelier px-3 py-1.5 text-xs font-semibold text-center truncate shrink-0"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            >
              + Save Filter
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !showTrash;
                setShowTrash(next);
                if (next) void loadTrashSnapshot();
              }}
              className="tactile pill-atelier px-3 py-1.5 text-xs font-semibold text-center truncate shrink-0"
              style={{
                backgroundColor: showTrash ? 'var(--accent)' : 'var(--bg-subtle)',
                color: showTrash ? 'var(--accent-ink)' : 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            >
              Trash
            </button>
          </div>

          {showPresetInput && (
            <div className="flex gap-2 items-center">
              <input
                type="text"
                value={presetNameDraft}
                onChange={(e) => setPresetNameDraft(e.target.value)}
                placeholder="Preset name (e.g. Q4 Bills)..."
                className="flex-1 px-3 py-1.5 control-atelier text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
              />
              <button
                type="button"
                onClick={saveCurrentPreset}
                className="tactile px-3 py-1.5 control-atelier text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                Save
              </button>
            </div>
          )}

          {presets.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Saved:</span>
              {presets.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => {
                    onQueryChange(p.query);
                    onFilterChange(p.filterType);
                    onPinnedOnlyChange(p.pinnedOnly);
                    setSortMode(p.sortMode);
                  }}
                  className="tactile pill-atelier px-2.5 py-1 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--bg-subtle)', border: 'var(--border-w) solid var(--border-line)' }}
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}

          {showTrash && (
            <div className="card-atelier p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Deleted Items ({trashedDocs.length + trashedDeadlines.length})</span>
                <button type="button" onClick={() => setShowTrash(false)} className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Close
                </button>
              </div>
              {trashedDocs.length + trashedDeadlines.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Trash is empty.</p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {trashedDocs.map((d) => (
                    <div key={d.id} className="flex items-center justify-between text-xs gap-2">
                      <span className="truncate">Doc: {d.title}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await services.vault.restoreDeleted({ documentIds: [d.id] });
                          await loadTrashSnapshot();
                          await onRefresh();
                          onToast(`Restored "${d.title}"`);
                        }}
                        className="font-semibold shrink-0"
                        style={{ color: 'var(--accent)' }}
                      >
                        Restore
                      </button>
                    </div>
                  ))}
                  {trashedDeadlines.map((dl) => (
                    <div key={dl.id} className="flex items-center justify-between text-xs gap-2">
                      <span className="truncate">Radar: {dl.title}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await services.vault.restoreDeleted({ deadlineIds: [dl.id] });
                          await loadTrashSnapshot();
                          await onRefresh();
                          onToast(`Restored "${dl.title}"`);
                        }}
                        className="font-semibold shrink-0"
                        style={{ color: 'var(--accent)' }}
                      >
                        Restore
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {documents.length > 0 && (
            <div className="surface-subtle p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs min-w-0">
                  {selectMode ? (
                    <span>
                      <strong>{selectedDocs.length}</strong> selected
                      {bundleTotalLabel ? (
                        <span className="tabular font-semibold" style={{ color: 'var(--accent)' }}>
                          {' '}· {bundleTotalLabel}
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>
                      Select receipts or bills to export as a claim packet or encrypted archive
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {selectMode && (
                    <>
                      <button
                        type="button"
                        onClick={() => setSelectedIds(new Set(documents.map((d) => d.id)))}
                        className="tactile px-2.5 py-1 control-atelier text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--bg-card)' }}
                      >
                        All Filtered ({documents.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedIds(new Set())}
                        className="tactile px-2.5 py-1 control-atelier text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--bg-card)' }}
                      >
                        Clear
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(6);
                      setSelectMode((v) => !v);
                      setShowPassphraseBox(false);
                    }}
                    className="tactile pill-atelier px-3 py-1 text-xs font-semibold flex items-center gap-1.5"
                    style={{
                      backgroundColor: selectMode ? 'var(--accent)' : 'var(--bg-card)',
                      color: selectMode ? 'var(--accent-ink)' : 'var(--text-main)',
                      border: 'var(--border-w) solid var(--border-line)',
                    }}
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    {selectMode ? 'Done Selecting' : 'Export Bundle'}
                  </button>
                  <ConfirmClearButton
                    label={filterType !== 'all' || pinnedOnly || query.trim() ? 'Clear Filtered' : 'Clear All'}
                    count={documents.length}
                    onConfirm={async () => {
                      setSelectedDocId(null);
                      setSelectedIds(new Set());
                      setSelectMode(false);
                      await onClearDocuments(
                        filterType !== 'all' || pinnedOnly || query.trim()
                          ? documents.map((d) => d.id)
                          : undefined
                      );
                    }}
                  />
                </div>
              </div>

              {selectMode && (
                <div className="space-y-2 pt-1 border-t" style={{ borderColor: 'var(--border-line)' }}>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={selectedDocs.length === 0}
                      onClick={handleExportClaimHtml}
                      className="tactile py-2 px-3 control-atelier text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Claim Packet (.html)
                    </button>
                    <button
                      type="button"
                      disabled={selectedDocs.length === 0}
                      onClick={() => {
                        const file = downloadVaultCsv(selectedDocs);
                        onToast(`Exported ${selectedDocs.length} item(s) to ${file}`);
                      }}
                      className="tactile py-2 px-3 control-atelier text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45"
                      style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export CSV (.csv)
                    </button>
                    <button
                      type="button"
                      disabled={selectedDocs.length === 0}
                      onClick={() => setShowPassphraseBox((v) => !v)}
                      className="tactile py-2 px-3 control-atelier text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45"
                      style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
                    >
                      <Lock className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                      Encrypted Subset (.vaultbak)
                    </button>
                  </div>

                  {showPassphraseBox && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="password"
                        value={bundlePassphrase}
                        onChange={(e) => setBundlePassphrase(e.target.value)}
                        placeholder="Passphrase (min 6 chars) for this bundle..."
                        className="flex-1 px-3 py-1.5 control-atelier text-xs outline-none"
                        style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
                      />
                      <button
                        type="button"
                        disabled={bundleBusy}
                        onClick={() => void handleExportSubsetVaultBak()}
                        className="tactile px-3 py-1.5 control-atelier text-xs font-semibold"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        {bundleBusy ? 'Encrypting...' : 'Download .vaultbak'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {displayDocuments.map((doc) => {
              const expanded = !selectMode && selectedDocId === doc.id;
              const isChecked = selectedIds.has(doc.id);
              const handleToggleRow = () => {
                if (selectMode) {
                  triggerHaptic(5);
                  toggleSelectedDoc(doc.id);
                } else {
                  setSelectedDocId(expanded ? null : doc.id);
                }
              };
              return (
                <div
                  key={doc.id}
                  role="button"
                  tabIndex={0}
                  onClick={handleToggleRow}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleToggleRow();
                    }
                  }}
                  className="card-atelier p-4 space-y-2.5 cursor-pointer tactile"
                  style={
                    selectMode && isChecked
                      ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 1px var(--accent)' }
                      : undefined
                  }
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {selectMode && (
                          <span style={{ color: isChecked ? 'var(--accent)' : 'var(--text-muted)' }}>
                            {isChecked ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                          </span>
                        )}
                        <span
                          className="text-[11px] font-semibold px-2 py-0.5 rounded-md surface-subtle"
                          style={{ color: 'var(--text-main)' }}
                        >
                          {formatDocTypeLabel(doc.docType)}
                        </span>
                        {doc.pinned && (
                          <span className="text-[11px] font-semibold inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                            <Pin className="w-2.5 h-2.5" /> Pinned
                          </span>
                        )}
                        {typeof doc.semanticScore === 'number' && doc.semanticScore > 0.25 && (
                          <span
                            className="tabular text-[11px] font-semibold px-2 py-0.5 rounded-md flex items-center gap-1"
                            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                          >
                            <Cpu className="w-2.5 h-2.5" /> {Math.round(doc.semanticScore * 100)}% match
                          </span>
                        )}
                      </div>
                      <h3 className="font-semibold text-sm leading-snug line-clamp-2 mt-2">
                        {resolveCleanDocTitle(doc.title, doc.rawText)}
                      </h3>
                      <div className="text-xs tabular mt-1 truncate" style={{ color: 'var(--text-muted)' }}>
                        {[formatCleanMerchant(doc.merchant), formatShortDate(doc.docDateUtc ?? doc.createdAtUtc)]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>

                    {doc.amountMinor ? (
                      <span className="tabular text-xs font-bold px-2.5 py-1 surface-subtle shrink-0">
                        {formatMinorCurrency(doc.amountMinor, doc.currency)}
                      </span>
                    ) : null}
                  </div>

                  {doc.imagePreviewDataUrl && (
                    <img
                      src={doc.imagePreviewDataUrl}
                      alt={doc.title}
                      className="w-full h-28 object-cover rounded-lg border"
                      style={{ borderColor: 'var(--border-line)' }}
                    />
                  )}

                  <p className={`text-xs leading-relaxed ${expanded ? '' : 'line-clamp-2'}`} style={{ color: 'var(--text-muted)' }}>
                    {doc.rawText}
                  </p>

                  {expanded && (
                    <div
                      className="pt-2.5 mt-2 border-t flex flex-wrap items-center justify-between gap-2"
                      style={{ borderColor: 'var(--border-line)' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => onSendToCheck(doc.rawText)}
                          className="tactile control-atelier px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
                          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          <ShieldAlert className="w-3.5 h-3.5" /> Check
                        </button>
                        <button
                          onClick={() => setEditingDocId((curr) => (curr === doc.id ? null : doc.id))}
                          className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
                        >
                          <Pencil className="w-3.5 h-3.5" /> Edit
                        </button>
                        <button
                          onClick={async () => {
                            await services.vault.togglePinDocument(doc.id);
                            await onRefresh();
                          }}
                          className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
                        >
                          <Pin className="w-3.5 h-3.5" /> {doc.pinned ? 'Unpin' : 'Pin'}
                        </button>
                      </div>
                      <button
                        onClick={async () => {
                          const deletedId = doc.id;
                          await services.vault.deleteDocument(deletedId);
                          setSelectedDocId(null);
                          setEditingDocId(null);
                          await onRefresh();
                          onToast('Removed from Vault', async () => {
                            await services.vault.restoreDeleted({ documentIds: [deletedId] });
                            await onRefresh();
                          });
                        }}
                        className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
                        style={{ color: 'var(--danger-fg)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </div>
                  )}

                  {expanded && editingDocId === doc.id && (
                    <DocumentEditForm
                      doc={doc}
                      onCancel={() => setEditingDocId(null)}
                      onSave={async (updated) => {
                        await services.vault.saveDocument(updated);
                        setEditingDocId(null);
                        await onRefresh();
                        onToast('Document updated');
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {documents.length === 0 && (
            <div className="card-atelier p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              No matching documents found. Try a different search or upload a bill/ticket.
            </div>
          )}
        </>
      ) : (
        <div className="space-y-2.5">
          {checkHistory.length > 0 && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                {checkHistory.length} saved check log{checkHistory.length === 1 ? '' : 's'}
              </span>
              <ConfirmClearButton label="Clear All" count={checkHistory.length} onConfirm={() => onClearHistory()} />
            </div>
          )}
          {checkHistory.length === 0 && (
            <div className="card-atelier p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              Check log is empty. Run any scan in Check Studio to record history.
            </div>
          )}
          {checkHistory.map((h) => (
            <div
              key={h.id}
              role="button"
              tabIndex={0}
              onClick={() => onSendToCheck(h.fullText || h.snippet)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSendToCheck(h.fullText || h.snippet);
                }
              }}
              className="card-atelier p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer tactile"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className="pill-atelier px-2.5 py-0.5 text-[11px] font-semibold tabular"
                    style={{
                      backgroundColor:
                        h.riskLevel === 'high' ? 'var(--danger-bg)' : h.riskLevel === 'warn' ? 'var(--warn-bg)' : 'var(--safe-bg)',
                      color:
                        h.riskLevel === 'high' ? 'var(--danger-fg)' : h.riskLevel === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)',
                    }}
                  >
                    {h.riskLevel === 'high' ? 'High risk' : h.riskLevel === 'warn' ? 'Review' : 'Safe'} ({h.score}%)
                  </span>
                  <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    {formatCheckKindLabel(h.kind)}
                  </span>
                  <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                  <span className="tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {formatShortDate(h.analyzedAtUtc)}
                  </span>
                </div>
                <div className="font-semibold text-sm">{h.headline}</div>
                <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                  {h.snippet}
                </div>
              </div>
              <span className="text-xs font-semibold shrink-0" style={{ color: 'var(--accent)' }}>
                Re-open &rarr;
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
