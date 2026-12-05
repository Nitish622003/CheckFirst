import { useState, type FormEvent } from 'react';
import type { BillingCycle, DeadlineRecord, DeadlineType } from '../../core/domain/types';
import { formatMinorCurrency, nowUtc, parseAmountToMinor } from '../../core/utils/ids';

interface DeadlineEditFormProps {
  deadline: DeadlineRecord;
  onSave: (updated: DeadlineRecord) => Promise<void>;
  onCancel: () => void;
}

export function DeadlineEditForm({ deadline, onSave, onCancel }: DeadlineEditFormProps) {
  const [title, setTitle] = useState(deadline.title);
  const [merchant, setMerchant] = useState(deadline.merchant ?? '');
  const [deadlineType, setDeadlineType] = useState<DeadlineType>(deadline.deadlineType);
  const [dueDateInput, setDueDateInput] = useState(deadline.dueAtUtc.slice(0, 10));
  const [amountInput, setAmountInput] = useState(() =>
    deadline.amountMinor ? formatMinorCurrency(deadline.amountMinor, deadline.currency).replace(/^[₹$€£]/, '') : ''
  );
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(deadline.billingCycle);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !dueDateInput || busy) return;
    setBusy(true);
    try {
      const parsedAmount = amountInput.trim() ? parseAmountToMinor(amountInput) ?? undefined : undefined;
      const dueIso = new Date(`${dueDateInput}T09:00:00.000Z`).toISOString();
      await onSave({
        ...deadline,
        title: title.trim(),
        merchant: merchant.trim() || undefined,
        deadlineType,
        billingCycle: deadlineType === 'trial' || deadlineType === 'subscription' ? billingCycle : 'once',
        dueAtUtc: dueIso,
        amountMinor: parsedAmount,
        updatedAtUtc: nowUtc(),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="surface-subtle p-3.5 rounded-2xl space-y-2.5 text-xs" onClick={(e) => e.stopPropagation()}>
      <div className="font-semibold" style={{ color: 'var(--accent)' }}>Edit Reminder Details</div>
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
        <div className="grid grid-cols-2 gap-2">
          <select
            value={deadlineType}
            onChange={(e) => setDeadlineType(e.target.value as DeadlineType)}
            className="w-full px-3 py-2 rounded-xl text-xs outline-none"
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-line)' }}
          >
            <option value="trial">Free Trial</option>
            <option value="return">Return Window</option>
            <option value="subscription">Subscription</option>
            <option value="warranty">Warranty</option>
            <option value="refill">Medicine Refill</option>
          </select>
          <input
            required
            type="date"
            value={dueDateInput}
            onChange={(e) => setDueDateInput(e.target.value)}
            className="w-full px-3 py-2 rounded-xl text-xs outline-none tabular"
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-line)' }}
          />
        </div>
        {(deadlineType === 'trial' || deadlineType === 'subscription') && (
          <div className="flex items-center gap-1.5">
            <span style={{ color: 'var(--text-muted)' }}>Cycle:</span>
            {(['monthly', 'yearly', 'once'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setBillingCycle(c)}
                className="px-2.5 py-1 rounded-lg font-semibold capitalize"
                style={{
                  backgroundColor: billingCycle === c ? 'var(--accent-soft)' : 'var(--bg-card)',
                  color: billingCycle === c ? 'var(--accent)' : 'var(--text-main)',
                  border: '1px solid var(--border-line)',
                }}
              >
                {c}
              </button>
            ))}
          </div>
        )}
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
