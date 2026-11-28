import { useState, type ChangeEvent } from 'react';
import { Camera, Cpu, FileUp, History, Mail, Pin, Search, ShieldAlert, Trash2, Unlink, Zap } from 'lucide-react';
import type { CheckHistoryRecord, DocType, DocumentRecord, NeuralStatus } from '../../core/domain/types';
import type { AppServices } from '../../core/ports/interfaces';
import { detectCurrencySymbol, formatMinorCurrency, newId, nowUtc } from '../../core/utils/ids';
import { isNativeAndroidApp } from '../../platform/nativeShieldBridge';

interface VaultTabProps {
  services: AppServices;
  neuralStatus: NeuralStatus;
  documents: Array<DocumentRecord & { semanticScore?: number }>;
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
  onSendToCheck: (text: string) => void;
  onToast: (msg: string) => void;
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
  onSendToCheck,
  onToast,
}: VaultTabProps) {
  const [subView, setSubView] = useState<'docs' | 'history'>('docs');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [gmailBusy, setGmailBusy] = useState(false);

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

      let embedding: number[] | undefined;
      if (neuralStatus.state === 'ready') {
        const vec = await services.neural.embed(extracted.text);
        if (vec) embedding = vec;
      }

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
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-line)' }}>
        <div>
          <div className="mono-tabular text-[11px] uppercase tracking-widest" style={{ color: 'var(--accent)' }}>
            03 / Memory Vault &amp; Log
          </div>
          <h1 className="display-serif text-3xl sm:text-4xl leading-tight mt-0.5">Find any document in 1 second.</h1>
        </div>

        <div className="flex items-center gap-2">
          <div className="p-1 surface-subtle flex gap-1">
            <button
              onClick={() => setSubView('docs')}
              className="px-3 py-1 control-atelier text-xs font-semibold"
              style={{
                backgroundColor: subView === 'docs' ? 'var(--bg-card)' : 'transparent',
                color: subView === 'docs' ? 'var(--text-main)' : 'var(--text-muted)',
              }}
            >
              Documents ({documents.length})
            </button>
            <button
              onClick={() => setSubView('history')}
              className="px-3 py-1 control-atelier text-xs font-semibold flex items-center gap-1"
              style={{
                backgroundColor: subView === 'history' ? 'var(--bg-card)' : 'transparent',
                color: subView === 'history' ? 'var(--text-main)' : 'var(--text-muted)',
              }}
            >
              <History className="w-3.5 h-3.5" /> Check Log ({checkHistory.length})
            </button>
          </div>

          <label
            className="tactile control-atelier px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <FileUp className="w-3.5 h-3.5" /> Add File
            <input type="file" accept="image/*,.pdf,.txt,.eml" onChange={handleAddFile} className="hidden" />
          </label>
        </div>
      </div>

      {subView === 'docs' ? (
        <>
          <div className="card-atelier p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                Zero-Manual Inbox (Gmail Purchases + Phone Screenshots)
              </div>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Pulls receipts, IRCTC/flight tickets &amp; trial deadlines directly on-device—skip manual PDF uploads.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                disabled={gmailBusy}
                onClick={() => void triggerGmailSync(!services.gmailSync.isConfigured)}
                className="tactile control-atelier px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <Mail className="w-3.5 h-3.5" />
                {gmailBusy
                  ? 'Syncing...'
                  : services.gmailSync.isConfigured
                    ? services.gmailSync.isConnected
                      ? 'Sync Gmail Now'
                      : 'Connect Gmail Receipts'
                    : 'Auto-Import Sample Inbox'}
              </button>
              {services.gmailSync.isConnected && (
                <button
                  onClick={onDisconnectGmail}
                  className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
                >
                  <Unlink className="w-3 h-3" /> Revoke
                </button>
              )}
              <button
                onClick={() => void onScanScreenshotsNow()}
                className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
              >
                <Camera className="w-3.5 h-3.5" />
                {isNativeAndroidApp() ? 'Scan Screenshots' : 'Screenshots (APK)'}
              </button>
              <button
                onClick={() => onToggleAutoFile(!autoFileEnabled)}
                className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: autoFileEnabled ? 'var(--safe-bg)' : 'var(--bg-subtle)',
                  color: autoFileEnabled ? 'var(--safe-fg)' : 'var(--text-main)',
                }}
              >
                Auto-File: {autoFileEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder={
                  neuralStatus.state === 'ready'
                    ? 'Neural semantic search: "train journey", "rent deposit", "power bill"...'
                    : 'Search "train", "electricity", "lease", "last week"...'
                }
                className="w-full pl-10 pr-4 py-3 card-atelier text-sm outline-none"
              />
            </div>

            <button
              onClick={() => onPinnedOnlyChange(!pinnedOnly)}
              className="tactile px-3.5 py-2.5 control-atelier text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0"
              style={{
                backgroundColor: pinnedOnly ? 'var(--accent)' : 'var(--bg-subtle)',
                color: pinnedOnly ? 'var(--accent-ink)' : 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            >
              <Pin className="w-3.5 h-3.5" /> Pinned Only
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 pb-1">
            {FILTERS.map((f) => {
              const active = filterType === f.id;
              return (
                <button
                  key={f.id}
                  onClick={() => onFilterChange(f.id)}
                  className="tactile pill-atelier px-3 py-1.5 text-xs font-semibold shrink-0"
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
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {documents.map((doc) => {
              const expanded = selectedDocId === doc.id;
              return (
                <div
                  key={doc.id}
                  onClick={() => setSelectedDocId(expanded ? null : doc.id)}
                  className="card-atelier p-4 space-y-2.5 cursor-pointer tactile"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className="mono-tabular text-[10px] font-bold uppercase px-1.5 py-0.5 rounded"
                          style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                        >
                          {doc.docType}
                        </span>
                        {doc.pinned && (
                          <span className="text-[10px] font-bold flex items-center gap-0.5" style={{ color: 'var(--accent)' }}>
                            <Pin className="w-3 h-3" /> PINNED
                          </span>
                        )}
                        {typeof doc.semanticScore === 'number' && doc.semanticScore > 0.25 && (
                          <span
                            className="mono-tabular text-[10px] font-semibold px-1.5 py-0.5 rounded flex items-center gap-1"
                            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                          >
                            <Cpu className="w-2.5 h-2.5" /> {Math.round(doc.semanticScore * 100)}% Neural
                          </span>
                        )}
                      </div>
                      <h3 className="font-semibold text-base mt-1.5 truncate">{doc.title}</h3>
                      <div className="text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>
                        {doc.merchant ? `${doc.merchant} • ` : ''}
                        {new Date(doc.docDateUtc ?? doc.createdAtUtc).toLocaleDateString()}
                      </div>
                    </div>

                    {doc.amountMinor ? (
                      <span className="mono-tabular text-xs font-bold px-2.5 py-1 surface-subtle shrink-0">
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
                          <ShieldAlert className="w-3.5 h-3.5" /> Check (#7)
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
                          await services.vault.deleteDocument(doc.id);
                          setSelectedDocId(null);
                          await onRefresh();
                          onToast('Removed from Vault.');
                        }}
                        className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
                        style={{ color: 'var(--danger-fg)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </div>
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
          {checkHistory.map((h) => (
            <div
              key={h.id}
              onClick={() => onSendToCheck(h.fullText || h.snippet)}
              className="card-atelier p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer tactile"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="pill-atelier px-2 py-0.5 text-[10px] font-bold uppercase"
                    style={{
                      backgroundColor:
                        h.riskLevel === 'high' ? 'var(--danger-bg)' : h.riskLevel === 'warn' ? 'var(--warn-bg)' : 'var(--safe-bg)',
                      color:
                        h.riskLevel === 'high' ? 'var(--danger-fg)' : h.riskLevel === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)',
                    }}
                  >
                    {h.riskLevel} ({h.score}%)
                  </span>
                  <span className="mono-tabular text-[11px] uppercase" style={{ color: 'var(--text-muted)' }}>
                    {h.kind.replace('_', ' ')}
                  </span>
                  <span className="mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {new Date(h.analyzedAtUtc).toLocaleDateString()}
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
