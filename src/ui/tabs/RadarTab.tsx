import { useState, type ChangeEvent } from 'react';
import { Bell, Calendar, CheckCircle2, ChevronDown, ChevronUp, Copy, FileUp, Pencil, Plus, RotateCcw, Share2, Trash2 } from 'lucide-react';
import type { BillingCycle, DeadlineRecord, DeadlineType } from '../../core/domain/types';
import { buildDeadlineActionDraft } from '../../core/engines/actionDraftEngine';
import { extractDeadlineHints } from '../../core/engines/radarEngine';
import type { AppServices } from '../../core/ports/interfaces';
import {
  formatCleanDeadlineTitle,
  formatCleanMerchant,
  formatCountdownLabel,
  formatDeadlineTypeLabel,
  formatMinorCurrency,
  formatShortDate,
  newId,
  nowUtc,
  parseAmountToMinor,
} from '../../core/utils/ids';
import { triggerHaptic } from '../../platform/nativeShieldBridge';
import { ConfirmClearButton } from '../components/ConfirmClearButton';
import { DeadlineEditForm } from '../components/DeadlineEditForm';

const ACTION_CHECKLISTS: Record<DeadlineType, string[]> = {
  trial: [
    'Open the app or store Subscriptions page',
    'Cancel 24 hours before auto-charge',
    'Save your cancellation reference ID',
  ],
  return: [
    'Keep box, tags, and invoice ready',
    'Request pickup before midnight cutoff',
    'Record a quick packing video',
  ],
  warranty: [
    'Check battery, speakers, and screen first',
    'Keep original invoice copy in Vault',
    'Book authorized service before expiry',
  ],
  subscription: [
    'Check if used in the last 30 days',
    'Compare annual plans before renewing',
    'Mark Done here after taking action',
  ],
  refill: [
    'Check remaining doses 2-3 days ahead',
    'Keep prescription saved in Vault',
    'Confirm refill with your doctor',
  ],
};

interface RadarTabProps {
  services: AppServices;
  deadlines: DeadlineRecord[];
  onRefresh: () => Promise<void>;
  onClearDeadlines: (ids?: string[]) => Promise<void>;
  onToast: (msg: string, undoAction?: () => Promise<void>) => void;
}

export function RadarTab({ services, deadlines, onRefresh, onClearDeadlines, onToast }: RadarTabProps) {
  const [filter, setFilter] = useState<'all' | 'urgent' | 'subs' | 'returns' | 'refill'>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [merchant, setMerchant] = useState('');
  const [type, setType] = useState<DeadlineType>('trial');
  const [daysLeft, setDaysLeft] = useState('7');
  const [amountInput, setAmountInput] = useState('');
  const [cycle, setCycle] = useState<BillingCycle>('monthly');
  const [rolloverItem, setRolloverItem] = useState<DeadlineRecord | null>(null);

  function computeNextCycleDue(dueAtUtc: string, c: BillingCycle): string {
    const base = new Date(dueAtUtc);
    const d = Number.isNaN(base.getTime()) ? new Date() : base;
    if (c === 'yearly') d.setUTCFullYear(d.getUTCFullYear() + 1);
    else d.setUTCMonth(d.getUTCMonth() + 1);
    return d.toISOString();
  }

  async function snoozeDeadline(item: DeadlineRecord, days: number) {
    const baseMs = Math.max(Date.parse(item.dueAtUtc) || Date.now(), Date.now());
    const nextDue = new Date(baseMs + days * 86_400_000).toISOString();
    await services.vault.saveDeadline({ ...item, dueAtUtc: nextDue, updatedAtUtc: nowUtc() });
    await onRefresh();
    onToast(`Snoozed +${days}d to ${formatShortDate(nextDue)}`);
  }

  const activeItems = deadlines.filter((d) => d.status === 'active');
  const urgentCount = activeItems.filter((d) => formatCountdownLabel(d.dueAtUtc).urgent).length;

  const monthlySubMinor = activeItems
    .filter((d) => d.deadlineType === 'subscription')
    .reduce((sum, d) => {
      if (!d.amountMinor) return sum;
      return sum + (d.billingCycle === 'yearly' ? Math.round(d.amountMinor / 12) : d.amountMinor);
    }, 0);

  const trialPotentialMinor = activeItems
    .filter((d) => d.deadlineType === 'trial')
    .reduce((sum, d) => sum + (d.amountMinor ?? 0), 0);

  const protectedValueMinor = activeItems
    .filter((d) => d.deadlineType === 'return' || d.deadlineType === 'warranty')
    .reduce((sum, d) => sum + (d.amountMinor ?? 0), 0);

  const visibleDeadlines = deadlines.filter((item) => {
    if (filter === 'urgent') return item.status === 'active' && formatCountdownLabel(item.dueAtUtc).urgent;
    if (filter === 'subs') return item.deadlineType === 'trial' || item.deadlineType === 'subscription';
    if (filter === 'returns') return item.deadlineType === 'return' || item.deadlineType === 'warranty';
    if (filter === 'refill') return item.deadlineType === 'refill';
    return true;
  });

  async function handleQuickAdd() {
    if (!title.trim()) {
      onToast('Give this reminder a short title.');
      return;
    }
    const days = Math.max(0, Number(daysLeft) || 7);
    const due = new Date(Date.now() + days * 86_400_000).toISOString();
    const amt = amountInput.trim() ? parseAmountToMinor(amountInput) ?? undefined : undefined;

    await services.vault.saveDeadline({
      id: newId(),
      schemaVersion: 2,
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
    });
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
      onToast(`Scanning ${file.name} for deadlines...`);
      const doc = await services.ocr.extractFromFile(file);
      const hints = extractDeadlineHints(doc.text);
      if (hints.length === 0) {
        onToast('No return/trial/warranty date detected—add quickly with Quick Add.');
        setShowAdd(true);
        return;
      }
      for (const h of hints) {
        await services.vault.saveDeadline({
          id: newId(),
          schemaVersion: 2,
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

  return (
    <div className="space-y-4">
      {/* CLEAN HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-bold tracking-tight">Deadlines &amp; Renewals</h1>
          <p className="text-xs lg:text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Trials, returns, warranties &amp; refills before they auto-charge
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {deadlines.length > 0 && (
            <ConfirmClearButton compact label="Clear All" count={deadlines.length} onConfirm={() => onClearDeadlines()} />
          )}
          <label className="tactile surface-subtle px-3 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
            <FileUp className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} /> Scan Receipt
            <input type="file" accept="image/*,.pdf,.txt,.eml" onChange={handleReceiptScan} className="hidden" />
          </label>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setShowAdd((v) => !v);
            }}
            className="tactile control-atelier px-3.5 py-2 text-xs font-semibold flex items-center gap-1"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <Plus className="w-3.5 h-3.5" /> Add Reminder
          </button>
        </div>
      </div>

      {/* INTERACTIVE PORTFOLIO SUMMARY STRIP (Tap tile to filter) */}
      <div className="card-atelier grid grid-cols-3 divide-x overflow-hidden tabular" style={{ borderColor: 'var(--border-line)' }}>
        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            setFilter((prev) => (prev === 'urgent' ? 'all' : 'urgent'));
          }}
          className="tactile p-3.5 sm:p-4 min-w-0 text-left"
          style={filter === 'urgent' ? { backgroundColor: 'var(--danger-bg)' } : undefined}
        >
          <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Due Within 4 Days
          </div>
          <div
            className="text-lg sm:text-2xl font-bold mt-1 whitespace-nowrap"
            style={{ color: urgentCount > 0 ? 'var(--danger-fg)' : 'var(--safe-fg)' }}
          >
            {urgentCount} {urgentCount === 1 ? 'Item' : 'Items'}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {filter === 'urgent' ? 'Filter active · Tap to reset' : `${activeItems.length} active total`}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            setFilter((prev) => (prev === 'subs' ? 'all' : 'subs'));
          }}
          className="tactile p-3.5 sm:p-4 min-w-0 text-left"
          style={filter === 'subs' ? { backgroundColor: 'var(--accent-soft)' } : undefined}
        >
          <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Trial Auto-Charge
          </div>
          <div className="text-lg sm:text-2xl font-bold mt-1 whitespace-nowrap">
            {formatMinorCurrency(trialPotentialMinor, 'INR')}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {filter === 'subs' ? 'Showing trials & plans' : `+${formatMinorCurrency(monthlySubMinor, 'INR')}/mo plans`}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            setFilter((prev) => (prev === 'returns' ? 'all' : 'returns'));
          }}
          className="tactile p-3.5 sm:p-4 min-w-0 text-left"
          style={filter === 'returns' ? { backgroundColor: 'var(--accent-soft)' } : undefined}
        >
          <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Protected Value
          </div>
          <div className="text-lg sm:text-2xl font-bold mt-1 whitespace-nowrap" style={{ color: 'var(--accent)' }}>
            {formatMinorCurrency(protectedValueMinor, 'INR')}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {filter === 'returns' ? 'Showing returns & warranty' : 'Returns & warranty'}
          </div>
        </button>
      </div>

      {/* FILTER PILLS */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {(
          [
            { id: 'all', label: `All (${deadlines.length})` },
            { id: 'urgent', label: `Due Soon (${urgentCount})` },
            { id: 'subs', label: 'Trials & Subs' },
            { id: 'returns', label: 'Returns' },
            { id: 'refill', label: 'Refills' },
          ] as const
        ).map((f) => {
          const active = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                triggerHaptic(5);
                setFilter(f.id);
              }}
              className="tactile pill-atelier px-3 py-1.5 text-xs font-semibold shrink-0"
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
      </div>

      {/* QUICK ADD DRAWER */}
      {showAdd && (
        <div className="card-atelier p-4 space-y-3">
          <div className="text-sm font-semibold">Add Trial, Return Window, or Warranty</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (e.g., Netflix Trial)"
              className="px-3 py-2 surface-subtle text-sm outline-none"
            />
            <input
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="Merchant (e.g., Amazon)"
              className="px-3 py-2 surface-subtle text-sm outline-none"
            />
            <select
              value={type}
              onChange={(e) => setType(e.target.value as DeadlineType)}
              className="px-3 py-2 surface-subtle text-sm outline-none"
            >
              <option value="trial">Free Trial</option>
              <option value="return">Return Window</option>
              <option value="subscription">Subscription Renewal</option>
              <option value="warranty">Warranty Expiry</option>
              <option value="refill">Medicine Refill / Follow-Up</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={0}
                value={daysLeft}
                onChange={(e) => setDaysLeft(e.target.value)}
                placeholder="Days left"
                className="px-3 py-2 surface-subtle text-sm outline-none tabular"
              />
              <input
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="₹ Value"
                className="px-3 py-2 surface-subtle text-sm outline-none tabular"
              />
            </div>
          </div>
          {(type === 'trial' || type === 'subscription') && (
            <div className="flex items-center gap-2 text-xs">
              <span style={{ color: 'var(--text-muted)' }}>Cycle:</span>
              {(['monthly', 'yearly', 'once'] as const).map((c) => (
                <button
                  key={c}
                  onClick={() => setCycle(c)}
                  className="px-2.5 py-1 control-atelier font-medium capitalize"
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
            <button onClick={() => setShowAdd(false)} className="surface-subtle px-3 py-1.5 text-xs font-semibold">
              Cancel
            </button>
            <button
              onClick={handleQuickAdd}
              className="control-atelier px-4 py-1.5 text-xs font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              Save Reminder
            </button>
          </div>
        </div>
      )}

      {/* DEADLINE LIST (CLEAN HAIRLINE-DIVIDED CONSUMER CARDS) */}
      {rolloverItem && (
        <div className="card-atelier p-3.5 flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--accent)' }}>
          <span className="text-xs">
            <strong>{rolloverItem.title}</strong> repeats {rolloverItem.billingCycle}. Schedule next cycle?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const target = rolloverItem;
                setRolloverItem(null);
                await services.vault.updateDeadlineStatus(target.id, 'done');
                const nextDue = computeNextCycleDue(target.dueAtUtc, target.billingCycle);
                await services.vault.saveDeadline({
                  ...target,
                  id: newId(),
                  dueAtUtc: nextDue,
                  status: 'active',
                  createdAtUtc: nowUtc(),
                  updatedAtUtc: nowUtc(),
                });
                await onRefresh();
                onToast(`Scheduled next cycle for ${formatShortDate(nextDue)}`);
              }}
              className="tactile control-atelier px-3 py-1 text-xs font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              Done — schedule next
            </button>
            <button
              type="button"
              onClick={async () => {
                const target = rolloverItem;
                setRolloverItem(null);
                await services.vault.updateDeadlineStatus(target.id, 'done');
                await onRefresh();
                onToast('Marked completed (stopped repeating).');
              }}
              className="tactile surface-subtle px-3 py-1 text-xs font-semibold"
            >
              Mark done (stop)
            </button>
          </div>
        </div>
      )}
      <div className="card-atelier divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
        {visibleDeadlines.length === 0 && (
          <div className="p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            No matching reminders in this filter.
          </div>
        )}
        {visibleDeadlines.map((item) => {
          const cd = formatCountdownLabel(item.dueAtUtc);
          const isDone = item.status !== 'active';
          const expanded = expandedId === item.id;
          const checklist = ACTION_CHECKLISTS[item.deadlineType];

          return (
            <div key={item.id} className={`p-4 space-y-3 ${isDone ? 'opacity-55' : ''}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="pill-atelier px-2.5 py-0.5 text-[11px] font-bold tabular shrink-0 whitespace-nowrap"
                      style={{
                        backgroundColor: cd.urgent && !isDone ? 'var(--danger-bg)' : 'var(--safe-bg)',
                        color: cd.urgent && !isDone ? 'var(--danger-fg)' : 'var(--safe-fg)',
                        border: `var(--border-w) solid ${cd.urgent && !isDone ? 'var(--danger-border)' : 'var(--safe-border)'}`,
                      }}
                    >
                      {isDone ? 'Completed' : cd.label}
                    </span>
                    <span className="text-[11px] font-medium tabular truncate min-w-0" style={{ color: 'var(--text-muted)' }}>
                      {[formatDeadlineTypeLabel(item.deadlineType), formatShortDate(item.dueAtUtc)].join(' · ')}
                    </span>
                  </div>
                  <div className="font-semibold text-base truncate">{formatCleanDeadlineTitle(item.title, item.merchant)}</div>
                  <div className="text-xs tabular truncate" style={{ color: 'var(--text-muted)' }}>
                    {formatCleanMerchant(item.merchant, 'Personal')}
                    {item.amountMinor ? ` · ${formatMinorCurrency(item.amountMinor, item.currency)}` : ''}
                    {item.billingCycle !== 'once' ? ` (${item.billingCycle})` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  <button
                    onClick={() => setExpandedId(expanded ? null : item.id)}
                    className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
                  >
                    Checklist {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    onClick={() => {
                      services.notifier.downloadIcs(item);
                      onToast('Downloaded .ics calendar alert!');
                    }}
                    className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
                  >
                    <Calendar className="w-3.5 h-3.5" /> .ics
                  </button>
                  <button
                    onClick={async () => {
                      const ok = await services.notifier.scheduleLocalPreview(item);
                      onToast(ok ? 'Sent test notification!' : 'Notifications blocked—use .ics Calendar.');
                    }}
                    title="Test Notification"
                    className="tactile surface-subtle p-1.5"
                  >
                    <Bell className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={async () => {
                      if (!isDone && item.billingCycle !== 'once') {
                        setRolloverItem(item);
                        return;
                      }
                      await services.vault.updateDeadlineStatus(item.id, isDone ? 'active' : 'done');
                      await onRefresh();
                      onToast(isDone ? 'Restored to active radar.' : 'Marked completed!');
                    }}
                    className="tactile control-atelier px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    {isDone ? <RotateCcw className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    {isDone ? 'Undo' : 'Done'}
                  </button>
                  {!isDone && (
                    <button
                      onClick={() => void snoozeDeadline(item, 1)}
                      className="tactile surface-subtle px-2 py-1.5 text-xs font-semibold"
                    >
                      +1d
                    </button>
                  )}
                  <button
                    onClick={() => setEditingId((curr) => (curr === item.id ? null : item.id))}
                    title="Edit"
                    aria-label="Edit"
                    className="tactile surface-subtle p-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={async () => {
                      const deletedId = item.id;
                      await services.vault.deleteDeadline(deletedId);
                      await onRefresh();
                      onToast('Removed from Radar', async () => {
                        await services.vault.restoreDeleted({ deadlineIds: [deletedId] });
                        await onRefresh();
                      });
                    }}
                    aria-label="Delete"
                    className="tactile surface-subtle p-1.5"
                    style={{ color: 'var(--danger-fg)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {editingId === item.id && (
                <DeadlineEditForm
                  deadline={item}
                  onCancel={() => setEditingId(null)}
                  onSave={async (updated) => {
                    await services.vault.saveDeadline(updated);
                    setEditingId(null);
                    await onRefresh();
                    onToast('Reminder updated');
                  }}
                />
              )}

              {expanded && (
                <div className="surface-subtle p-3 space-y-2.5 text-xs">
                  <div className="space-y-1.5">
                    <div className="font-semibold" style={{ color: 'var(--accent)' }}>
                      Action Checklist before deadline
                    </div>
                    {checklist.map((step, i) => (
                      <div key={i} className="flex gap-2" style={{ color: 'var(--text-muted)' }}>
                        <span className="tabular font-bold">{i + 1}.</span>
                        <span>{step}</span>
                      </div>
                    ))}
                  </div>

                  {(() => {
                    const draftText = buildDeadlineActionDraft(item);
                    const draftTitle =
                      item.deadlineType === 'return'
                        ? 'Return Request Draft'
                        : item.deadlineType === 'warranty'
                          ? 'Warranty Claim Draft'
                          : item.deadlineType === 'refill'
                            ? 'Refill / Follow-Up Draft'
                            : '1-Tap Cancellation Draft';
                    return (
                      <div
                        className="p-2.5 control-atelier space-y-2 border"
                        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-line)' }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                            {draftTitle}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(6);
                                navigator.clipboard?.writeText(draftText);
                                onToast(`${draftTitle} copied!`);
                              }}
                              className="tactile pill-atelier px-2 py-1 text-[11px] font-semibold flex items-center gap-1"
                              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                            >
                              <Copy className="w-3 h-3" /> Copy
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                triggerHaptic(6);
                                if (typeof navigator.share === 'function') {
                                  try {
                                    await navigator.share({ title: draftTitle, text: draftText });
                                    return;
                                  } catch {
                                    // User cancelled share or fallback to clipboard
                                  }
                                }
                                navigator.clipboard?.writeText(draftText);
                                onToast(`${draftTitle} copied for email/WhatsApp.`);
                              }}
                              className="tactile surface-subtle px-2 py-1 text-[11px] font-semibold flex items-center gap-1"
                            >
                              <Share2 className="w-3 h-3" /> Share
                            </button>
                          </div>
                        </div>
                        <pre className="text-[11px] whitespace-pre-wrap leading-relaxed font-sans" style={{ color: 'var(--text-muted)' }}>
                          {draftText}
                        </pre>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
