import { useRef, useState, type ChangeEvent } from 'react';
import {
  Camera,
  CheckSquare,
  Download,
  FileText,
  FileUp,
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
  X,
} from 'lucide-react';
import type { CheckHistoryRecord, DeadlineRecord, DocType, DocumentRecord, NeuralStatus } from '../../core/domain/types';
import {
  computeBundleSummary,
  downloadClaimPacketHtml,
  exportSelectedVaultBak,
} from '../../core/engines/claimBundleEngine';
import { computeSpendPulse } from '../../core/engines/spendPulseEngine';
import type { AppServices } from '../../core/ports/interfaces';
import {
  detectCurrencySymbol,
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
import { Portal } from '../components/Portal';

interface MobileVaultScreenProps {
  services: AppServices;
  neuralStatus: NeuralStatus;
  documents: Array<DocumentRecord & { semanticScore?: number }>;
  deadlines: DeadlineRecord[];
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

export function MobileVaultScreen({
  services,
  neuralStatus,
  documents,
  deadlines,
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
}: MobileVaultScreenProps) {
  const [subView, setSubView] = useState<'docs' | 'history'>('docs');
  const activeSubView = embeddedSubView ?? subView;
  void neuralStatus;
  const [detailDoc, setDetailDoc] = useState<DocumentRecord | null>(null);
  const [editingDoc, setEditingDoc] = useState(false);
  const [pulseSheetOpen, setPulseSheetOpen] = useState(false);
  const [syncSheetOpen, setSyncSheetOpen] = useState(false);
  const [gmailBusy, setGmailBusy] = useState(false);

  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bundlePassOpen, setBundlePassOpen] = useState(false);
  const [bundlePass, setBundlePass] = useState('');
  const [bundleBusy, setBundleBusy] = useState(false);

  const addFileRef = useRef<HTMLInputElement>(null);

  const spendPulse = computeSpendPulse(documents, deadlines);
  const selectedDocs = documents.filter((d) => selectedIds.has(d.id));
  const selectedSummary = computeBundleSummary(selectedDocs);
  const selectedTotalLabel = Object.entries(selectedSummary.totalsByCurrency)
    .map(([cur, minor]) => formatMinorCurrency(minor, cur))
    .join(' + ');

  async function handleAddFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      onToast(`Indexing ${file.name}...`);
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
      onToast(`Saved "${file.name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save file.');
    }
  }

  function toggleDoc(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSubsetVaultBak() {
    if (selectedDocs.length === 0) return;
    if (bundlePass.trim().length < 6) {
      onToast('Enter min 6 character passphrase.');
      return;
    }
    setBundleBusy(true);
    try {
      const { pkg, filename } = await exportSelectedVaultBak(selectedDocs, deadlines, bundlePass);
      const outcome = await exportOrShareTextFile({
        filename,
        content: JSON.stringify(pkg, null, 2),
        mimeType: 'application/json',
        shareTitle: 'Save Encrypted Vault Bundle',
      });
      setBundlePass('');
      setBundlePassOpen(false);
      onToast(outcome === 'shared' ? 'Share sheet opened for bundle.' : 'Encrypted bundle downloaded.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBundleBusy(false);
    }
  }

  return (
    <div className="space-y-4 page-enter">
      <input
        ref={addFileRef}
        type="file"
        accept="image/*,.pdf,.txt,.eml"
        onChange={handleAddFile}
        className="hidden"
      />

      {activeSubView === 'docs' && (
        <>
          {/* CLEAN TOP SEARCH + ACTIONS */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder="Search bills, receipts, tickets..."
                className="w-full h-11 pl-10 pr-3 rounded-full card-atelier text-sm outline-none"
              />
            </div>
            <button
              type="button"
              aria-label="Select documents to export bundle"
              onClick={() => {
                triggerHaptic(6);
                setSubView('docs');
                setSelectMode((v) => !v);
                setBundlePassOpen(false);
              }}
              className="tactile w-11 h-11 rounded-full flex items-center justify-center shrink-0"
              style={{
                backgroundColor: selectMode ? 'var(--accent)' : 'var(--bg-card)',
                color: selectMode ? 'var(--accent-ink)' : 'var(--text-main)',
                border: '1px solid var(--border-line)',
              }}
            >
              <CheckSquare className="w-4.5 h-4.5" />
            </button>
          </div>

          {/* SINGLE HORIZONTAL FILTER RAIL */}
          <div className="-mx-4 px-4 flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {FILTERS.map((f) => {
              const active = activeSubView === 'docs' && filterType === f.id && !pinnedOnly;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic(5);
                    setSubView('docs');
                    onPinnedOnlyChange(false);
                    onFilterChange(f.id);
                  }}
                  className="tactile pill-atelier px-3.5 py-2 text-xs font-semibold shrink-0"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'var(--bg-card)',
                    color: active ? 'var(--accent-ink)' : 'var(--text-main)',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--border-line)'}`,
                  }}
                >
                  {f.label}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                triggerHaptic(5);
                setSubView('docs');
                onPinnedOnlyChange(!pinnedOnly);
              }}
              className="tactile pill-atelier px-3 py-1.5 text-xs font-semibold flex items-center gap-1 shrink-0"
              style={{
                backgroundColor: activeSubView === 'docs' && pinnedOnly ? 'var(--accent)' : 'var(--bg-card)',
                color: activeSubView === 'docs' && pinnedOnly ? 'var(--accent-ink)' : 'var(--text-main)',
                border: `1px solid ${activeSubView === 'docs' && pinnedOnly ? 'var(--accent)' : 'var(--border-line)'}`,
              }}
            >
              <Pin className="w-3 h-3" /> Pinned
            </button>

            {!embeddedSubView && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(5);
                  setSubView('history');
                  setSelectMode(false);
                }}
                className="tactile pill-atelier px-3 py-1.5 text-xs font-semibold shrink-0"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-main)',
                  border: '1px solid var(--border-line)',
                }}
              >
                Log ({checkHistory.length})
              </button>
            )}
          </div>
        </>
      )}

      {/* COMPACT 2-PILL LAUNCHER STRIP (REPLACES GIANT INLINE BOXES) */}
      {activeSubView === 'docs' && (
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(6);
              setPulseSheetOpen(true);
            }}
            className="tactile card-atelier rounded-2xl p-3.5 flex items-center gap-3 text-left"
          >
            <span
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <TrendingUp className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="tabular text-sm font-bold">
                {formatMinorCurrency(spendPulse.monthSpendMinor, spendPulse.primaryCurrency)}
              </div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                30d Spend
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(6);
              setSyncSheetOpen(true);
            }}
            className="tactile card-atelier rounded-2xl p-3.5 flex items-center gap-3 text-left"
          >
            <span
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Mail className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold">Auto Inbox</div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Gmail &amp; Photos
              </div>
            </div>
          </button>
        </div>
      )}

      {/* BUNDLE SELECT TOOLBAR */}
      {selectMode && activeSubView === 'docs' && (
        <div className="card-atelier rounded-2xl p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span>
              <strong>{selectedDocs.length}</strong> picked
              {selectedTotalLabel ? (
                <strong className="mono-tabular" style={{ color: 'var(--accent)' }}>
                  {' '}· {selectedTotalLabel}
                </strong>
              ) : null}
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedIds(new Set(documents.map((d) => d.id)))}
                className="px-2.5 py-1 rounded-lg surface-subtle text-[11px] font-semibold"
              >
                All ({documents.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedIds(new Set());
                  setSelectMode(false);
                }}
                className="px-2.5 py-1 rounded-lg surface-subtle text-[11px] font-semibold"
              >
                Done
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={selectedDocs.length === 0}
              onClick={() => {
                const file = downloadClaimPacketHtml(selectedDocs);
                onToast(`Claim sheet ${file} ready.`);
              }}
              className="tactile py-2 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-45"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Download className="w-3.5 h-3.5" /> Claim .HTML
            </button>
            <button
              type="button"
              disabled={selectedDocs.length === 0}
              onClick={() => setBundlePassOpen((v) => !v)}
              className="tactile surface-subtle py-2 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-45"
            >
              <Lock className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} /> .vaultbak
            </button>
          </div>

          {bundlePassOpen && (
            <div className="flex gap-2">
              <input
                type="password"
                value={bundlePass}
                onChange={(e) => setBundlePass(e.target.value)}
                placeholder="Passphrase (min 6 chars)"
                className="flex-1 min-w-0 px-3 py-1.5 surface-subtle rounded-xl text-xs outline-none"
              />
              <button
                type="button"
                disabled={bundleBusy}
                onClick={() => void handleSubsetVaultBak()}
                className="tactile px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                {bundleBusy ? '...' : 'Export'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* CLEAN SCANNABLE LIST */}
      {activeSubView === 'docs' ? (
        documents.length === 0 ? (
          <div className="card-atelier rounded-2xl p-6 text-center space-y-3">
            <div
              className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <FileText className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-bold">Your Vault is ready</div>
              <p className="text-xs leading-relaxed max-w-xs mx-auto" style={{ color: 'var(--text-muted)' }}>
                Save receipts, bills, tickets, and contracts locally with encrypted search and instant tax or claim exports.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(6);
                  addFileRef.current?.click();
                }}
                className="tactile control-atelier px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <FileUp className="w-3.5 h-3.5" /> Scan Document
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(6);
                  setSyncSheetOpen(true);
                }}
                className="tactile control-atelier surface-subtle px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5"
              >
                <Camera className="w-3.5 h-3.5" /> Auto Inbox
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between px-1 pt-0.5">
              <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                {documents.length} item{documents.length === 1 ? '' : 's'}
                {filterType !== 'all' || pinnedOnly || query.trim() ? ' (filtered)' : ''}
              </span>
              <ConfirmClearButton
                compact
                label={filterType !== 'all' || pinnedOnly || query.trim() ? 'Clear Filtered' : 'Clear All'}
                onConfirm={() =>
                  onClearDocuments(
                    filterType !== 'all' || pinnedOnly || query.trim()
                      ? documents.map((d) => d.id)
                      : undefined
                  )
                }
              />
            </div>
            <div className="card-atelier rounded-2xl divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
              {documents.map((doc) => {
                const checked = selectedIds.has(doc.id);
                const displayTitle = resolveCleanDocTitle(doc.title, doc.rawText);
                const cleanMerchant = formatCleanMerchant(doc.merchant);
                const dateLabel = formatShortDate(doc.docDateUtc ?? doc.createdAtUtc);
                const metaLine = [cleanMerchant, dateLabel].filter(Boolean).join(' · ');
                const handleActivateRow = () => {
                  triggerHaptic(5);
                  if (selectMode) toggleDoc(doc.id);
                  else {
                    setEditingDoc(false);
                    setDetailDoc(doc);
                  }
                };
                return (
                  <div
                    key={doc.id}
                    role="button"
                    tabIndex={0}
                    onClick={handleActivateRow}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleActivateRow();
                      }
                    }}
                    className="tactile px-4 py-3.5 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {selectMode ? (
                        <span className="shrink-0" style={{ color: checked ? 'var(--accent)' : 'var(--text-muted)' }}>
                          {checked ? <CheckSquare className="w-4.5 h-4.5" /> : <Square className="w-4.5 h-4.5" />}
                        </span>
                      ) : (
                        <span
                          className="w-10 h-10 rounded-xl surface-subtle flex items-center justify-center shrink-0"
                          style={{ color: 'var(--accent)' }}
                        >
                          <FileText className="w-4 h-4" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2 min-w-0">
                          <div className="text-[15px] font-semibold leading-snug truncate min-w-0 flex-1">
                            {displayTitle}
                          </div>
                          {doc.amountMinor ? (
                            <span className="tabular text-[15px] font-bold leading-snug shrink-0">
                              {formatMinorCurrency(doc.amountMinor, doc.currency)}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                          <span className="px-2 py-0.5 rounded-md text-xs font-semibold surface-subtle shrink-0 whitespace-nowrap" style={{ color: 'var(--text-main)' }}>
                            {formatDocTypeLabel(doc.docType)}
                          </span>
                          {doc.pinned && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold shrink-0 whitespace-nowrap"
                              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                            >
                              <Pin className="w-3 h-3" /> Pinned
                            </span>
                          )}
                          {metaLine && <span className="min-w-0 truncate tabular">{metaLine}</span>}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )
      ) : checkHistory.length === 0 ? (
        <div className="card-atelier rounded-2xl p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          Scan log is empty.
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between px-0.5">
            <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
              {checkHistory.length} log entr{checkHistory.length === 1 ? 'y' : 'ies'}
            </span>
            <ConfirmClearButton compact label="Clear All" onConfirm={() => onClearHistory()} />
          </div>
          <div className="card-atelier rounded-2xl divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
          {checkHistory.map((h) => {
            const dotColor =
              h.riskLevel === 'high' ? 'var(--danger-fg)' : h.riskLevel === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)';
            return (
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
                className="tactile px-4 py-4 flex items-start justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0 mt-1.5" style={{ backgroundColor: dotColor }} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold leading-snug line-clamp-2">{h.headline}</div>
                    <div className="text-xs line-clamp-1 mt-1" style={{ color: 'var(--text-muted)' }}>
                      {h.snippet}
                    </div>
                  </div>
                </div>
                <span className="tabular text-xs font-bold shrink-0 pt-0.5" style={{ color: dotColor }}>{h.score}%</span>
              </div>
            );
          })}
          </div>
        </>
      )}

      {/* MATERIAL 3 FLOATING ACTION BUTTON */}
      {activeSubView === 'docs' && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic(8);
            addFileRef.current?.click();
          }}
          aria-label="Add document to Library"
          className="tactile m3-fab fixed right-4 bottom-[calc(4.85rem+env(safe-area-inset-bottom))] z-20 lg:hidden h-14 px-5 rounded-2xl flex items-center gap-2 text-sm font-semibold"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          <FileUp className="w-5 h-5" />
          <span>Scan</span>
        </button>
      )}

      {/* DOCUMENT DETAIL SHEET */}
      {detailDoc && (
        <Portal onClose={() => setDetailDoc(null)}>
          <div
            className="fixed inset-0 z-[70] flex items-end justify-center"
            style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)' }}
          >
            <div className="absolute inset-0" onClick={() => setDetailDoc(null)} />
            <div
              className="relative z-10 w-full rounded-t-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-3.5 max-h-[82dvh] overflow-y-auto overscroll-contain shadow-2xl"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
            >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                  {formatDocTypeLabel(detailDoc.docType)}
                </span>
                <h2 className="display-serif text-xl mt-0.5 leading-snug">{resolveCleanDocTitle(detailDoc.title, detailDoc.rawText)}</h2>
                <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                  {detailDoc.merchant ? `${detailDoc.merchant} · ` : ''}
                  {formatShortDate(detailDoc.docDateUtc ?? detailDoc.createdAtUtc)}
                  {detailDoc.amountMinor ? ` · ${formatMinorCurrency(detailDoc.amountMinor, detailDoc.currency)}` : ''}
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
                className="w-full max-h-48 object-contain rounded-2xl bg-black/5"
              />
            )}

            <pre className="surface-subtle p-3 rounded-2xl text-xs whitespace-pre-wrap font-sans leading-relaxed max-h-56 overflow-y-auto">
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
                  onToast('Removed from Vault', async () => {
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

      {/* SPEND PULSE SHEET */}
      {pulseSheetOpen && (
        <Portal onClose={() => setPulseSheetOpen(false)}>
          <div
            className="fixed inset-0 z-[70] flex items-end justify-center"
            style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)' }}
          >
            <div className="absolute inset-0" onClick={() => setPulseSheetOpen(false)} />
            <div
              className="relative z-10 w-full rounded-t-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-4 max-h-[82dvh] overflow-y-auto overscroll-contain shadow-2xl"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
            >
            <div className="flex items-center justify-between">
              <h2 className="display-serif text-xl">Spend Pulse &amp; Leaks</h2>
              <button type="button" onClick={() => setPulseSheetOpen(false)} className="p-2 rounded-full surface-subtle">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="surface-subtle p-3 rounded-2xl">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>30-Day Logged</div>
                <div className="tabular text-lg font-bold mt-0.5">
                  {formatMinorCurrency(spendPulse.monthSpendMinor, spendPulse.primaryCurrency)}
                </div>
              </div>
              <div className="surface-subtle p-3 rounded-2xl">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Recurring Burn</div>
                <div className="tabular text-lg font-bold mt-0.5" style={{ color: 'var(--warn-fg)' }}>
                  {formatMinorCurrency(spendPulse.monthlyRecurringMinor, spendPulse.primaryCurrency)}/mo
                </div>
              </div>
            </div>

            {spendPulse.leakWarnings.length > 0 && (
              <div className="space-y-1.5">
                {spendPulse.leakWarnings.map((w, i) => (
                  <div key={i} className="surface-subtle px-3 py-2 rounded-xl text-xs">
                    {w}
                  </div>
                ))}
              </div>
            )}

            {spendPulse.topMerchants.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold">Top Merchants</div>
                {spendPulse.topMerchants.map((m) => (
                  <div key={m.merchant} className="surface-subtle px-3 py-2 rounded-xl flex justify-between text-xs">
                    <span className="truncate font-medium">{m.merchant} ({m.count})</span>
                    <span className="tabular font-bold">{formatMinorCurrency(m.totalMinor, m.currency)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          </div>
        </Portal>
      )}

      {/* AUTO INBOX SYNC SHEET */}
      {syncSheetOpen && (
        <Portal onClose={() => setSyncSheetOpen(false)}>
          <div
            className="fixed inset-0 z-[70] flex items-end justify-center"
            style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)' }}
          >
            <div className="absolute inset-0" onClick={() => setSyncSheetOpen(false)} />
            <div
              className="relative z-10 w-full rounded-t-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-3.5 max-h-[82dvh] overflow-y-auto overscroll-contain shadow-2xl"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
            >
            <div className="flex items-center justify-between">
              <h2 className="display-serif text-xl">Inbox &amp; Screenshot Sync</h2>
              <button type="button" onClick={() => setSyncSheetOpen(false)} className="p-2 rounded-full surface-subtle">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="surface-subtle p-3.5 rounded-2xl flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold">Auto-File Receipts &amp; Deadlines</div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Saves scanned bills &amp; trials</div>
              </div>
              <NativeSwitch checked={autoFileEnabled} ariaLabel="Toggle Auto-File" onChange={onToggleAutoFile} />
            </div>

            <div className="grid grid-cols-2 gap-2">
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
                className="tactile py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <Mail className="w-3.5 h-3.5" />
                {gmailBusy
                  ? 'Syncing...'
                  : services.gmailSync.isConfigured
                    ? services.gmailSync.isConnected
                      ? 'Sync Gmail'
                      : 'Connect Gmail'
                    : 'Sample Inbox'}
              </button>
              <button
                type="button"
                onClick={() => void onScanScreenshotsNow()}
                className="tactile surface-subtle py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Camera className="w-3.5 h-3.5" />
                {isNativeAndroidApp() ? 'Screenshots' : 'Screenshots (APK)'}
              </button>
            </div>

            {services.gmailSync.isConnected && (
              <button
                type="button"
                onClick={() => {
                  onDisconnectGmail();
                  setSyncSheetOpen(false);
                }}
                className="tactile w-full py-2 surface-subtle rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Unlink className="w-3.5 h-3.5" /> Disconnect Gmail
              </button>
            )}
          </div>
          </div>
        </Portal>
      )}
    </div>
  );
}
