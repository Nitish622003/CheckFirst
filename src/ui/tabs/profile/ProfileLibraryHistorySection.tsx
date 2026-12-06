import { useState, type ChangeEvent } from 'react';
import { ChevronRight, FileText, FileUp, Pencil, Pin, Search, ShieldAlert, Trash2, X } from 'lucide-react';
import type { CheckHistoryRecord, DocType, DocumentRecord } from '../../../core/domain/types';
import type { AppServices } from '../../../core/ports/interfaces';
import {
  detectCurrencySymbol,
  formatCheckKindLabel,
  formatDocTypeLabel,
  formatMinorCurrency,
  formatShortDate,
  newId,
  nowUtc,
  resolveCleanDocTitle,
} from '../../../core/utils/ids';
import { ConfirmClearButton } from '../../components/ConfirmClearButton';
import { DocumentEditForm } from '../../components/DocumentEditForm';
import { Portal } from '../../components/Portal';
import { ProfileSubViewHeader } from './ProfileSubViewHeader';

interface ProfileLibrarySectionProps {
  services: AppServices;
  documents: Array<DocumentRecord & { semanticScore?: number }>;
  query: string;
  onQueryChange: (q: string) => void;
  onRefresh: () => Promise<void>;
  onSendToCheck: (text: string) => void;
  onOpenVault: () => void;
  onBack: () => void;
  onToast: (msg: string, undoAction?: () => Promise<void>) => void;
}

export function ProfileLibrarySection({
  services,
  documents,
  query,
  onQueryChange,
  onRefresh,
  onSendToCheck,
  onOpenVault,
  onBack,
  onToast,
}: ProfileLibrarySectionProps) {
  const [detailDoc, setDetailDoc] = useState<DocumentRecord | null>(null);
  const [editingDoc, setEditingDoc] = useState(false);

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

  return (
    <div className="max-w-3xl mx-auto space-y-4 page-enter">
      <ProfileSubViewHeader
        title="Uploaded Library"
        onBack={onBack}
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
                    <div className="text-sm font-semibold leading-snug line-clamp-2">
                      {displayTitle}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold surface-subtle" style={{ color: 'var(--text-main)' }}>
                        {formatDocTypeLabel(doc.docType)}
                      </span>
                      {doc.pinned && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold"
                          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          <Pin className="w-2.5 h-2.5" /> Pinned
                        </span>
                      )}
                      {doc.merchant && <span>{doc.merchant}</span>}
                      {doc.merchant && dateLabel && <span aria-hidden="true">·</span>}
                      {dateLabel && <span className="tabular">{dateLabel}</span>}
                    </div>
                  </div>
                </div>
                <div className="shrink-0 flex items-center gap-1.5 pt-0.5">
                  {doc.amountMinor ? (
                    <span className="tabular text-sm font-bold leading-snug">
                      {formatMinorCurrency(doc.amountMinor, doc.currency)}
                    </span>
                  ) : (
                    <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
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
                  <span className="text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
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
                  <button
                    type="button"
                    aria-label="Close document"
                    onClick={() => setDetailDoc(null)}
                    className="p-2 rounded-full surface-subtle"
                  >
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

interface ProfileHistorySectionProps {
  checkHistory: CheckHistoryRecord[];
  onClearHistory: (ids?: string[]) => Promise<void>;
  onSendToCheck: (text: string) => void;
  onBack: () => void;
}

export function ProfileHistorySection({
  checkHistory,
  onClearHistory,
  onSendToCheck,
  onBack,
}: ProfileHistorySectionProps) {
  return (
    <div className="max-w-3xl mx-auto space-y-4 page-enter">
      <ProfileSubViewHeader
        title={`Scan History (${checkHistory.length})`}
        onBack={onBack}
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
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold surface-subtle" style={{ color: 'var(--text-main)' }}>
                        {formatCheckKindLabel(h.kind)}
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

