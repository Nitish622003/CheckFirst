import { useState, type ChangeEvent } from 'react';
import { Bell, Calendar, CheckCircle2, FileUp, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { BillingCycle, DeadlineRecord, DeadlineType } from '../../core/domain/types';
import { extractDeadlineHints } from '../../core/engines/radarEngine';
import type { AppServices } from '../../core/ports/interfaces';
import { formatCountdownLabel, formatMinorCurrency, newId, nowUtc, parseAmountToMinor } from '../../core/utils/ids';

interface RadarTabProps {
  services: AppServices;
  deadlines: DeadlineRecord[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function RadarTab({ services, deadlines, onRefresh, onToast }: RadarTabProps) {
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [merchant, setMerchant] = useState('');
  const [type, setType] = useState<DeadlineType>('trial');
  const [daysLeft, setDaysLeft] = useState('7');
  const [amountInput, setAmountInput] = useState('');
  const [cycle, setCycle] = useState<BillingCycle>('monthly');

  const activeItems = deadlines.filter((d) => d.status === 'active');
  const urgentCount = activeItems.filter((d) => formatCountdownLabel(d.dueAtUtc).urgent).length;
  const monthlyBurnMinor = activeItems.reduce((sum, d) => {
    if (!d.amountMinor) return sum;
    if (d.billingCycle === 'monthly') return sum + d.amountMinor;
    if (d.billingCycle === 'yearly') return sum + Math.round(d.amountMinor / 12);
    return sum;
  }, 0);

  async function handleQuickAdd() {
    if (!title.trim()) {
      onToast('Give this reminder a short title.');
      return;
    }
    const days = Math.max(0, Number(daysLeft) || 7);
    const due = new Date(Date.now() + days * 86_400_000).toISOString();
    const amt = amountInput.trim() ? parseAmountToMinor(amountInput) ?? undefined : undefined;

    const dl: DeadlineRecord = {
      id: newId(),
      schemaVersion: 1,
      deadlineType: type,
      title: title.trim(),
      merchant: merchant.trim() || undefined,
      amountMinor: amt,
      currency: 'INR',
      billingCycle: type === 'trial' || type === 'subscription' ? cycle : 'once',
      dueAtUtc: due,
      remindOffsetsSec: [-172800, -14400],
      status: 'active',
      createdAtUtc: nowUtc(),
      updatedAtUtc: nowUtc(),
    };

    await services.vault.saveDeadline(dl);
    await onRefresh();
    setTitle('');
    setMerchant('');
    setAmountInput('');
    setShowAdd(false);
    onToast('Added to Radar!');
  }

  async function handleReceiptScan(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      onToast(`Scanning ${file.name} for dates...`);
      const doc = await services.ocr.extractFromFile(file);
      const hints = extractDeadlineHints(doc.text);
      if (hints.length === 0) {
        onToast('No explicit return/trial/warranty date found—add quickly with "+ Add".');
        setShowAdd(true);
        return;
      }
      for (const h of hints) {
        await services.vault.saveDeadline({
          id: newId(),
          schemaVersion: 1,
          deadlineType: h.deadlineType,
          title: h.title,
          merchant: h.merchant,
          amountMinor: h.amountMinor,
          currency: h.currency,
          billingCycle: h.billingCycle,
          dueAtUtc: h.dueAtUtc,
          remindOffsetsSec: [-172800, -14400],
          status: 'active',
          createdAtUtc: nowUtc(),
          updatedAtUtc: nowUtc(),
        });
      }
      await onRefresh();
      onToast(`Extracted ${hints.length} deadline${hints.length > 1 ? 's' : ''} from receipt!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Scan failed.');
    }
  }

  async function toggleDone(item: DeadlineRecord) {
    const next = item.status === 'active' ? 'done' : 'active';
    await services.vault.updateDeadlineStatus(item.id, next);
    await onRefresh();
    onToast(next === 'done' ? 'Marked completed!' : 'Restored to active radar.');
  }

  async function removeDeadline(id: string) {
    await services.vault.deleteDeadline(id);
    await onRefresh();
    onToast('Removed from Radar.');
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="display-serif text-2xl sm:text-3xl leading-tight">Expiry &amp; Return Radar</h1>
          <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
            Trials, return windows, subscriptions &amp; warranties in one calm queue.
          </p>
        </div>
        <div className="flex gap-2">
          <label className="tactile surface-subtle px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
            <FileUp className="w-3.5 h-3.5" /> Scan Receipt
            <input type="file" accept="image/*,.pdf,.txt,.eml" onChange={handleReceiptScan} className="hidden" />
          </label>
          <button
            onClick={() => setShowAdd((v) => !v)}
            className="tactile px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <Plus className="w-3.5 h-3.5" /> Quick Add
          </button>
        </div>
      </div>

      {/* KPI STRIP */}
      <div className="grid grid-cols-2 gap-3 tabular">
        <div className="card-ledger p-3.5">
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Needs Attention Soon</div>
          <div
            className="text-xl font-bold mt-0.5"
            style={{ color: urgentCount > 0 ? 'var(--danger-fg)' : 'var(--safe-fg)' }}
          >
            {urgentCount} Urgent
          </div>
        </div>
        <div className="card-ledger p-3.5">
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Recurring Monthly Burn</div>
          <div className="text-xl font-bold mt-0.5">{formatMinorCurrency(monthlyBurnMinor, 'INR')}/mo</div>
        </div>
      </div>

      {/* QUICK 5-SECOND ADD */}
      {showAdd && (
        <div className="card-ledger p-4 space-y-3">
          <div className="text-sm font-semibold">Quick 5-Second Add</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Item / Trial (e.g., Netflix Trial)"
              className="px-3 py-2 rounded-xl text-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            />
            <input
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="Merchant (e.g., Amazon)"
              className="px-3 py-2 rounded-xl text-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            />
            <select
              value={type}
              onChange={(e) => setType(e.target.value as DeadlineType)}
              className="px-3 py-2 rounded-xl text-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-main)',
                border: 'var(--border-w) solid var(--border-line)',
              }}
            >
              <option value="trial">Free Trial</option>
              <option value="return">Return Window</option>
              <option value="subscription">Subscription Renewal</option>
              <option value="warranty">Warranty Expiry</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={0}
                value={daysLeft}
                onChange={(e) => setDaysLeft(e.target.value)}
                placeholder="Days"
                className="px-3 py-2 rounded-xl text-sm outline-none tabular"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-main)',
                  border: 'var(--border-w) solid var(--border-line)',
                }}
              />
              <input
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="₹ Amount"
                className="px-3 py-2 rounded-xl text-sm outline-none tabular"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-main)',
                  border: 'var(--border-w) solid var(--border-line)',
                }}
              />
            </div>
          </div>
          {(type === 'trial' || type === 'subscription') && (
            <div className="flex items-center gap-2 text-xs">
              <span style={{ color: 'var(--text-muted)' }}>Billing cycle:</span>
              {(['monthly', 'yearly', 'once'] as const).map((c) => (
                <button
                  key={c}
                  onClick={() => setCycle(c)}
                  className="px-2.5 py-1 rounded-lg font-medium capitalize"
                  style={{
                    backgroundColor: cycle === c ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                    color: cycle === c ? 'var(--accent)' : 'var(--text-main)',
                  }}
                >
                  {c}
                </button>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowAdd(false)} className="surface-subtle px-3 py-1.5 rounded-xl text-xs font-semibold">
              Cancel
            </button>
            <button
              onClick={handleQuickAdd}
              className="px-4 py-1.5 rounded-xl text-xs font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              Save Reminder
            </button>
          </div>
        </div>
      )}

      {/* DEADLINES LIST */}
      <div className="space-y-2.5">
        {deadlines.map((item) => {
          const cd = formatCountdownLabel(item.dueAtUtc);
          const isDone = item.status !== 'active';
          return (
            <div
              key={item.id}
              className={`card-ledger p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${isDone ? 'opacity-55' : ''}`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className="px-2.5 py-0.5 rounded-full text-[11px] font-bold tabular"
                    style={{
                      backgroundColor: cd.urgent && !isDone ? 'var(--danger-bg)' : 'var(--safe-bg)',
                      color: cd.urgent && !isDone ? 'var(--danger-fg)' : 'var(--safe-fg)',
                      border: `var(--border-w) solid ${cd.urgent && !isDone ? 'var(--danger-border)' : 'var(--safe-border)'}`,
                    }}
                  >
                    {isDone ? 'Completed' : cd.label}
                  </span>
                  <span className="text-xs capitalize" style={{ color: 'var(--text-muted)' }}>
                    {item.deadlineType}
                  </span>
                  <span className="mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {new Date(item.dueAtUtc).toLocaleDateString()}
                  </span>
                </div>
                <div className="font-semibold text-base truncate">{item.title}</div>
                <div className="text-xs tabular" style={{ color: 'var(--text-muted)' }}>
                  {item.merchant ?? 'Personal'}
                  {item.amountMinor ? ` • ${formatMinorCurrency(item.amountMinor, item.currency)}` : ''}
                  {item.billingCycle !== 'once' ? ` (${item.billingCycle})` : ''}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => {
                    services.notifier.downloadIcs(item);
                    onToast('Downloaded .ics calendar alert!');
                  }}
                  title="Add to Phone Calendar (.ics)"
                  className="tactile surface-subtle px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1"
                >
                  <Calendar className="w-3.5 h-3.5" /> .ics
                </button>
                <button
                  onClick={async () => {
                    const ok = await services.notifier.scheduleLocalPreview(item);
                    onToast(ok ? 'Sent test notification!' : 'Browser notifications blocked—use .ics Calendar.');
                  }}
                  title="Test OS Notification"
                  className="tactile surface-subtle p-1.5 rounded-xl"
                >
                  <Bell className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => toggleDone(item)}
                  className="tactile px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {isDone ? <RotateCcw className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  {isDone ? 'Undo' : 'Done'}
                </button>
                <button
                  onClick={() => removeDeadline(item.id)}
                  aria-label="Delete"
                  className="tactile surface-subtle p-1.5 rounded-xl"
                  style={{ color: 'var(--danger-fg)' }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}

        {deadlines.length === 0 && (
          <div className="card-ledger p-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            Nothing on your Radar yet. Scan a receipt or tap <strong>Quick Add</strong> above.
          </div>
        )}
      </div>
    </div>
  );
}
