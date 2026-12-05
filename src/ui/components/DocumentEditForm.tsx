import { useState, type FormEvent } from 'react';
import type { DocType, DocumentRecord } from '../../core/domain/types';
import { formatMinorCurrency, nowUtc, parseAmountToMinor } from '../../core/utils/ids';

interface DocumentEditFormProps {
  doc: DocumentRecord;
  onSave: (updated: DocumentRecord) => Promise<void>;
  onCancel: () => void;
}

const DOC_TYPES: Array<{ id: DocType; label: string }> = [
  { id: 'receipt', label: 'Receipt' },
  { id: 'bill', label: 'Bill' },
  { id: 'ticket', label: 'Ticket' },
  { id: 'contract', label: 'Contract' },
  { id: 'message', label: 'Message' },
  { id: 'other', label: 'Note' },
];

export function DocumentEditForm({ doc, onSave, onCancel }: DocumentEditFormProps) {
  const [title, setTitle] = useState(doc.title);
  const [merchant, setMerchant] = useState(doc.merchant ?? '');
  const [docType, setDocType] = useState<DocType>(doc.docType);
  const [amountInput, setAmountInput] = useState(() =>
    doc.amountMinor ? formatMinorCurrency(doc.amountMinor, doc.currency).replace(/^[₹$€£]/, '') : ''
  );
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      const parsedAmount = amountInput.trim() ? parseAmountToMinor(amountInput) ?? undefined : undefined;
      await onSave({
        ...doc,
        title: title.trim(),
        merchant: merchant.trim() || undefined,
        docType,
        amountMinor: parsedAmount,
        updatedAtUtc: nowUtc(),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="surface-subtle p-3.5 rounded-2xl space-y-2.5 text-xs" onClick={(e) => e.stopPropagation()}>
      <div className="font-semibold" style={{ color: 'var(--accent)' }}>Edit Document Details</div>
      <div className="space-y-2">
        <input
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title"
          className="w-full px-3 py-2 rounded-xl text-xs outline-none"
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-line)' }}
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
            placeholder="Merchant"
            className="w-full px-3 py-2 rounded-xl text-xs outline-none"
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-line)' }}
          />
          <input
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            placeholder="Amount"
            className="w-full px-3 py-2 rounded-xl text-xs outline-none tabular"
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-line)' }}
          />
        </div>
        <select
          value={docType}
          onChange={(e) => setDocType(e.target.value as DocType)}
          className="w-full px-3 py-2 rounded-xl text-xs outline-none"
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-line)' }}
        >
          {DOC_TYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex justify-end gap-2 pt-0.5">
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-xl font-semibold"
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-line)' }}
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || !title.trim()}
          className="px-3.5 py-1.5 rounded-xl font-semibold disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          {busy ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </form>
  );
}
