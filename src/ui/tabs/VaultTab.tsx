import { useState, type ChangeEvent } from 'react';
import { FileUp, Search, ShieldAlert, Trash2 } from 'lucide-react';
import type { DocType, DocumentRecord } from '../../core/domain/types';
import type { AppServices } from '../../core/ports/interfaces';
import { detectCurrencySymbol, formatMinorCurrency, newId, nowUtc } from '../../core/utils/ids';

interface VaultTabProps {
  services: AppServices;
  documents: DocumentRecord[];
  query: string;
  filterType: DocType | 'all';
  onQueryChange: (q: string) => void;
  onFilterChange: (f: DocType | 'all') => void;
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
  documents,
  query,
  filterType,
  onQueryChange,
  onFilterChange,
  onRefresh,
  onSendToCheck,
  onToast,
}: VaultTabProps) {
  const [selectedDoc, setSelectedDoc] = useState<DocumentRecord | null>(null);

  async function handleAddFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      onToast(`Indexing ${file.name} locally...`);
      const extracted = await services.ocr.extractFromFile(file);
      const lower = extracted.text.toLowerCase();
      const inferredType: DocType = /pnr|boarding|flight|train|seat/.test(lower)
        ? 'ticket'
        : /lease|agreement|terms|non-refundable/.test(lower)
          ? 'contract'
          : /electricity|gst|invoice|bill/.test(lower)
            ? 'bill'
            : 'receipt';

      await services.vault.saveDocument({
        id: newId(),
        schemaVersion: 1,
        docType: inferredType,
        title: file.name.replace(/\.[^.]+$/, ''),
        rawText: extracted.text,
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

  async function handleDelete(id: string) {
    await services.vault.deleteDocument(id);
    if (selectedDoc?.id === id) setSelectedDoc(null);
    await onRefresh();
    onToast('Removed from Vault.');
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="display-serif text-2xl sm:text-3xl leading-tight">Personal Memory Vault</h1>
          <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
            Try searching naturally: &ldquo;train&rdquo;, &ldquo;bill&rdquo;, &ldquo;last week&rdquo;, or &ldquo;lease&rdquo;.
          </p>
        </div>
        <label
          className="tactile px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          <FileUp className="w-3.5 h-3.5" /> Add File / Photo
          <input type="file" accept="image/*,.pdf,.txt,.eml" onChange={handleAddFile} className="hidden" />
        </label>
      </div>

      {/* SEARCH INPUT */}
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
        <input
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Where did I put that ticket, bill, or contract?"
          className="w-full pl-10 pr-4 py-3 rounded-2xl text-sm outline-none"
          style={{
            backgroundColor: 'var(--bg-card)',
            color: 'var(--text-main)',
            border: 'var(--border-w) solid var(--border-line)',
          }}
        />
      </div>

      {/* CATEGORY CHIPS */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {FILTERS.map((f) => {
          const active = filterType === f.id;
          return (
            <button
              key={f.id}
              onClick={() => onFilterChange(f.id)}
              className="tactile px-3 py-1.5 rounded-full text-xs font-semibold shrink-0"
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

      {/* RESULTS */}
      <div className="space-y-2.5">
        {documents.map((doc) => (
          <div
            key={doc.id}
            onClick={() => setSelectedDoc(selectedDoc?.id === doc.id ? null : doc)}
            className="card-ledger p-4 space-y-2 cursor-pointer tactile"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="mono-tabular text-[10px] font-bold uppercase px-1.5 py-0.5 rounded"
                    style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                  >
                    {doc.docType}
                  </span>
                  <span className="text-[11px] tabular" style={{ color: 'var(--text-muted)' }}>
                    {doc.merchant ? `${doc.merchant} • ` : ''}
                    {new Date(doc.docDateUtc ?? doc.createdAtUtc).toLocaleDateString()}
                  </span>
                </div>
                <h3 className="font-semibold text-base mt-1 truncate">{doc.title}</h3>
              </div>
              {doc.amountMinor ? (
                <span
                  className="mono-tabular text-xs font-bold px-2.5 py-1 rounded-lg shrink-0"
                  style={{ backgroundColor: 'var(--bg-subtle)' }}
                >
                  {formatMinorCurrency(doc.amountMinor, doc.currency)}
                </span>
              ) : null}
            </div>

            <p className="text-xs leading-relaxed line-clamp-2" style={{ color: 'var(--text-muted)' }}>
              {doc.rawText}
            </p>

            {selectedDoc?.id === doc.id && (
              <div
                className="pt-2.5 mt-2 border-t flex flex-wrap items-center justify-between gap-2"
                style={{ borderColor: 'var(--border-line)' }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  onClick={() => onSendToCheck(doc.rawText)}
                  className="tactile px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <ShieldAlert className="w-3.5 h-3.5" /> Run Check (#7)
                </button>
                <button
                  onClick={() => handleDelete(doc.id)}
                  className="tactile surface-subtle px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1"
                  style={{ color: 'var(--danger-fg)' }}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </div>
            )}
          </div>
        ))}

        {documents.length === 0 && (
          <div className="card-ledger p-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            No matching documents found. Try another keyword or upload a receipt/PDF.
          </div>
        )}
      </div>
    </div>
  );
}
