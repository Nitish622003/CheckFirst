import { useRef, useState, type ChangeEvent } from 'react';
import {
  Bell,
  Calendar,
  CheckCircle2,
  Copy,
  FileUp,
  Pencil,
  Plus,
  RotateCcw,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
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
import { Portal } from '../components/Portal';

const ACTION_CHECKLISTS: Record<DeadlineType, string[]> = {
  trial: [
    'Open the app or Play Store Subscriptions page',
    'Cancel 24h ahead to beat time-zone auto-billing',
    'Save the cancellation confirmation ID',
  ],
  return: [
    'Keep original box, tags, and invoice intact',
    'Request pickup inside seller order page before midnight',
    'Record a quick packing video for high-value items',
  ],
  warranty: [
    'Test battery, speaker, and display before expiry',
    'Keep original invoice copy ready in Vault',
    'Book authorized service inspection ahead of date',
  ],
  subscription: [
    'Verify if used in the past 30 days',
    'Compare annual/family options before renewing',
    'Mark Done once cancelled or renewed',
  ],
  refill: [
    'Check remaining doses 2-3 days ahead',
    'Keep scanned prescription handy in Vault',
    'Confirm dosage continuation with doctor/clinic',
  ],
};

interface MobileRadarScreenProps {
  services: AppServices;
  deadlines: DeadlineRecord[];
  onRefresh: () => Promise<void>;
  onClearDeadlines: (ids?: string[]) => Promise<void>;
  onToast: (msg: string, undoAction?: () => Promise<void>) => void;
}

export function MobileRadarScreen({ services, deadlines, onRefresh, onClearDeadlines, onToast }: MobileRadarScreenProps) {
  const [filter, setFilter] = useState<'all' | 'urgent' | 'subs' | 'returns' | 'refill'>('all');
  const [activeSheetItem, setActiveSheetItem] = useState<DeadlineRecord | null>(null);
  const [editingSheetItem, setEditingSheetItem] = useState(false);
  const [showAddSheet, setShowAddSheet] = useState(false);

  const [title, setTitle] = useState('');
  const [merchant, setMerchant] = useState('');
  const [type, setType] = useState<DeadlineType>('trial');
  const [daysLeft, setDaysLeft] = useState('7');
  const [amountInput, setAmountInput] = useState('');
  const [cycle, setCycle] = useState<BillingCycle>('monthly');

  const scanFileRef = useRef<HTMLInputElement>(null);

  const activeItems = deadlines.filter((d) => d.status === 'active');
  const urgentCount = activeItems.filter((d) => formatCountdownLabel(d.dueAtUtc).urgent).length;

  const monthlySubMinor = activeItems
    .filter((d) => d.deadlineType === 'subscription')
    .reduce((sum, d) => {
      if (!d.amountMinor) return sum;
      return sum + (d.billingCycle === 'yearly' ? Math.round(d.amountMinor / 12) : d.amountMinor);
    }, 0);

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
      onToast('Enter a reminder title.');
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
    setShowAddSheet(false);
    onToast('Reminder saved.');
  }

  async function handleReceiptScan(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      onToast(`Scanning ${file.name}...`);
      const extracted = await services.ocr.extractFromFile(file, { enhanceContrast: true });
      const hints = extractDeadlineHints(extracted.text);
      if (hints.length === 0) {
        onToast('No deadline found — add manually.');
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
      onToast(`Extracted ${hints.length} deadline${hints.length > 1 ? 's' : ''}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Scan failed.');
    }
  }

  return (
    <div className="space-y-4 page-enter">
      <input
        ref={scanFileRef}
        type="file"
        accept="image/*,.pdf,.txt,.eml"
        onChange={handleReceiptScan}
        className="hidden"
      />

      {/* CLEAN HERO SUMMARY */}
      <div className="card-atelier p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Monthly Subscriptions
            </div>
            <div className="display-serif text-3xl font-bold mt-0.5 tabular">
              {formatMinorCurrency(monthlySubMinor)}
              <span className="text-sm font-normal" style={{ color: 'var(--text-muted)' }}>
                {' '}/mo
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => scanFileRef.current?.click()}
            aria-label="Scan receipt for deadline"
            className="tactile surface-subtle px-3 h-10 rounded-full flex items-center gap-1.5 text-xs font-semibold"
          >
            <FileUp className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <span>Scan Bill</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(5);
              setFilter((prev) => (prev === 'urgent' ? 'all' : 'urgent'));
            }}
            className="tactile pill-atelier px-3 py-1.5 font-semibold tabular"
            style={{
              backgroundColor: filter === 'urgent' || urgentCount > 0 ? 'var(--danger-bg)' : 'var(--bg-subtle)',
              color: filter === 'urgent' || urgentCount > 0 ? 'var(--danger-fg)' : 'var(--text-muted)',
              border: filter === 'urgent' ? '1px solid var(--danger-fg)' : '1px solid transparent',
            }}
          >
            {urgentCount} Due Soon
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(5);
              setFilter((prev) => (prev === 'returns' ? 'all' : 'returns'));
            }}
            className="tactile pill-atelier px-3 py-1.5 font-semibold tabular"
            style={{
              backgroundColor: filter === 'returns' ? 'var(--accent-soft)' : 'var(--bg-subtle)',
              color: filter === 'returns' ? 'var(--accent)' : 'var(--text-main)',
              border: `1px solid ${filter === 'returns' ? 'var(--accent)' : 'var(--border-line)'}`,
            }}
          >
            {formatMinorCurrency(protectedValueMinor)} Protected
          </button>
        </div>
      </div>

      {/* FILTER RAIL */}
      <div className="-mx-4 px-4 flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        {(
          [
            { id: 'all', label: `All (${deadlines.length})` },
            { id: 'urgent', label: 'Due Soon' },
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
      </div>

      {/* SCANNABLE TIMELINE ROWS */}
      {visibleDeadlines.length > 0 && (
        <div className="flex items-center justify-between px-0.5">
          <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            {visibleDeadlines.length} reminder{visibleDeadlines.length === 1 ? '' : 's'}
          </span>
          <ConfirmClearButton
            compact
            label={filter === 'all' ? 'Clear All' : 'Clear Filtered'}
            onConfirm={() => onClearDeadlines(filter === 'all' ? undefined : visibleDeadlines.map((d) => d.id))}
          />
        </div>
      )}

      {visibleDeadlines.length === 0 ? (
        <div className="card-atelier rounded-2xl p-6 text-center space-y-3">
          <div
            className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Bell className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <div className="text-sm font-bold">No deadlines in this filter</div>
            <p className="text-xs leading-relaxed max-w-xs mx-auto" style={{ color: 'var(--text-muted)' }}>
              Track free trials, return windows, warranties, and recurring bills before they auto-renew.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                setShowAddSheet(true);
              }}
              className="tactile control-atelier px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Plus className="w-3.5 h-3.5" /> Add Deadline
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                scanFileRef.current?.click();
              }}
              className="tactile control-atelier surface-subtle px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5"
            >
              <FileUp className="w-3.5 h-3.5" /> Scan Receipt
            </button>
          </div>
        </div>
      ) : (
        <div className="card-atelier rounded-2xl divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
          {visibleDeadlines.map((item) => {
            const cd = formatCountdownLabel(item.dueAtUtc);
            const isDone = item.status !== 'active';
            const dotColor = isDone
              ? 'var(--text-muted)'
              : cd.urgent
                ? 'var(--danger-fg)'
                : 'var(--safe-fg)';
            const cleanTitle = formatCleanDeadlineTitle(item.title, item.merchant);
            const cleanMerchant = formatCleanMerchant(item.merchant, formatDeadlineTypeLabel(item.deadlineType));
            const metaLine = [cleanMerchant, formatShortDate(item.dueAtUtc)].filter(Boolean).join(' · ');

            return (
              <div
                key={item.id}
                onClick={() => {
                  triggerHaptic(5);
                  setEditingSheetItem(false);
                  setActiveSheetItem(item);
                }}
                className={`tactile px-4 py-3.5 flex items-center justify-between gap-3 cursor-pointer ${isDone ? 'opacity-50' : ''}`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0 mt-1.5" style={{ backgroundColor: dotColor }} />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 min-w-0">
                      <div className="font-semibold text-[15px] leading-snug truncate min-w-0 flex-1">
                        {cleanTitle}
                      </div>
                      {item.amountMinor ? (
                        <span className="tabular text-[15px] font-bold leading-snug shrink-0">
                          {formatMinorCurrency(item.amountMinor, item.currency)}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 min-w-0 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                      <span
                        className="px-2 py-0.5 rounded-md text-xs font-semibold shrink-0 whitespace-nowrap"
                        style={{
                          backgroundColor: isDone ? 'var(--bg-subtle)' : cd.urgent ? 'var(--danger-bg)' : 'var(--safe-bg)',
                          color: isDone ? 'var(--text-muted)' : cd.urgent ? 'var(--danger-fg)' : 'var(--safe-fg)',
                        }}
                      >
                        {isDone ? 'Completed' : cd.label}
                      </span>
                      <span className="min-w-0 truncate tabular">{metaLine}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  aria-label={isDone ? 'Restore' : 'Mark done'}
                  onClick={async (e) => {
                    e.stopPropagation();
                    triggerHaptic(6);
                    await services.vault.updateDeadlineStatus(item.id, isDone ? 'active' : 'done');
                    await onRefresh();
                    onToast(isDone ? 'Restored.' : 'Marked done.');
                  }}
                  className="tactile w-11 h-11 rounded-full flex items-center justify-center shrink-0"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {isDone ? <RotateCcw className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* DEADLINE DETAIL & 1-TAP DRAFT SHEET */}
      {activeSheetItem && (
        <Portal onClose={() => setActiveSheetItem(null)}>
          <div
            className="fixed inset-0 z-[70] flex items-end justify-center"
            style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)' }}
          >
            <div className="absolute inset-0" onClick={() => setActiveSheetItem(null)} />
            <div
              className="relative z-10 w-full rounded-t-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-4 max-h-[82dvh] overflow-y-auto overscroll-contain shadow-2xl"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
            >
            <div className="flex justify-center -mt-1">
              <span className="w-10 h-1 rounded-full opacity-35" style={{ backgroundColor: 'var(--text-muted)' }} />
            </div>

            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                  {formatDeadlineTypeLabel(activeSheetItem.deadlineType)} · {formatCountdownLabel(activeSheetItem.dueAtUtc).label}
                </span>
                <h2 className="display-serif text-xl mt-0.5 leading-snug">{activeSheetItem.title}</h2>
                <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  {activeSheetItem.merchant ?? 'Personal'}
                  {activeSheetItem.amountMinor ? ` · ${formatMinorCurrency(activeSheetItem.amountMinor, activeSheetItem.currency)}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingSheetItem((v) => !v)}
                  className="p-2 rounded-full surface-subtle"
                  aria-label="Edit reminder"
                >
                  <Pencil className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSheetItem(null)}
                  className="p-2 rounded-full surface-subtle"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {editingSheetItem && (
              <DeadlineEditForm
                deadline={activeSheetItem}
                onCancel={() => setEditingSheetItem(false)}
                onSave={async (updated) => {
                  await services.vault.saveDeadline(updated);
                  setActiveSheetItem(updated);
                  setEditingSheetItem(false);
                  await onRefresh();
                  onToast('Reminder updated');
                }}
              />
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  services.notifier.downloadIcs(activeSheetItem);
                  onToast('Calendar alert ready.');
                }}
                className="tactile surface-subtle py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Calendar className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} /> Add to Calendar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await services.notifier.scheduleLocalPreview(activeSheetItem);
                  onToast(ok ? 'Notification scheduled.' : 'Allow notifications in settings.');
                }}
                className="tactile surface-subtle py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Bell className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} /> Remind Me
              </button>
            </div>

            {(() => {
              const draftText = buildDeadlineActionDraft(activeSheetItem);
              return (
                <div className="surface-subtle p-3.5 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">Ready-to-Send Draft</span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(draftText);
                          onToast('Draft copied.');
                        }}
                        className="pill-atelier px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        <Copy className="w-3 h-3" /> Copy
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (typeof navigator.share === 'function') {
                            try {
                              await navigator.share({ title: activeSheetItem.title, text: draftText });
                              return;
                            } catch {
                              // Cancelled
                            }
                          }
                          navigator.clipboard?.writeText(draftText);
                          onToast('Draft copied.');
                        }}
                        className="pill-atelier px-2.5 py-1 text-[11px] font-semibold surface-subtle flex items-center gap-1"
                      >
                        <Share2 className="w-3 h-3" /> Share
                      </button>
                    </div>
                  </div>
                  <pre className="text-[11px] whitespace-pre-wrap font-sans leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {draftText}
                  </pre>
                </div>
              );
            })()}

            <div className="space-y-1.5">
              <div className="text-xs font-bold">Checklist</div>
              {ACTION_CHECKLISTS[activeSheetItem.deadlineType].map((step, i) => (
                <div key={i} className="text-xs flex gap-2" style={{ color: 'var(--text-muted)' }}>
                  <span className="font-bold mono-tabular">{i + 1}.</span>
                  <span>{step}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={async () => {
                  const isDone = activeSheetItem.status !== 'active';
                  await services.vault.updateDeadlineStatus(activeSheetItem.id, isDone ? 'active' : 'done');
                  await onRefresh();
                  setActiveSheetItem(null);
                }}
                className="tactile py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {activeSheetItem.status !== 'active' ? 'Restore' : 'Mark Done'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const deletedId = activeSheetItem.id;
                  await services.vault.deleteDeadline(deletedId);
                  await onRefresh();
                  setActiveSheetItem(null);
                  onToast('Removed from Radar', async () => {
                    await services.vault.restoreDeleted({ deadlineIds: [deletedId] });
                    await onRefresh();
                  });
                }}
                className="tactile surface-subtle py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{ color: 'var(--danger-fg)' }}
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
            </div>
          </div>
          </div>
        </Portal>
      )}

      {/* MATERIAL 3 FLOATING ACTION BUTTON */}
      <button
        type="button"
        onClick={() => {
          triggerHaptic(8);
          setShowAddSheet(true);
        }}
        aria-label="Add deadline reminder"
        className="tactile m3-fab fixed right-4 bottom-[calc(4.85rem+env(safe-area-inset-bottom))] z-20 lg:hidden h-14 px-5 rounded-2xl flex items-center gap-2 text-sm font-semibold"
        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
      >
        <Plus className="w-5 h-5" />
        <span>Add</span>
      </button>

      {/* QUICK ADD BOTTOM SHEET */}
      {showAddSheet && (
        <Portal onClose={() => setShowAddSheet(false)}>
          <div
            className="fixed inset-0 z-[70] flex items-end justify-center"
            style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)' }}
          >
            <div className="absolute inset-0" onClick={() => setShowAddSheet(false)} />
            <div
              className="relative z-10 w-full rounded-t-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-3.5 max-h-[82dvh] overflow-y-auto overscroll-contain shadow-2xl"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
            >
            <div className="flex items-center justify-between">
              <h2 className="display-serif text-xl">New Reminder</h2>
              <button type="button" onClick={() => setShowAddSheet(false)} className="p-2 rounded-full surface-subtle">
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (e.g. Prime Free Trial)"
              className="w-full px-3.5 py-2.5 surface-subtle rounded-xl text-sm outline-none"
            />
            <input
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="Merchant (optional)"
              className="w-full px-3.5 py-2.5 surface-subtle rounded-xl text-sm outline-none"
            />
            <select
              value={type}
              onChange={(e) => setType(e.target.value as DeadlineType)}
              className="w-full px-3.5 py-2.5 surface-subtle rounded-xl text-sm outline-none"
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
                className="px-3.5 py-2.5 surface-subtle rounded-xl text-sm outline-none tabular"
              />
              <input
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="₹ Amount"
                className="px-3.5 py-2.5 surface-subtle rounded-xl text-sm outline-none tabular"
              />
            </div>

            {(type === 'trial' || type === 'subscription') && (
              <div className="grid grid-cols-3 gap-1.5">
                {(['monthly', 'yearly', 'once'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCycle(c)}
                    className="py-2 rounded-xl text-xs font-semibold capitalize"
                    style={{
                      backgroundColor: cycle === c ? 'var(--accent)' : 'var(--bg-subtle)',
                      color: cycle === c ? 'var(--accent-ink)' : 'var(--text-main)',
                    }}
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={handleQuickAdd}
              className="tactile w-full py-3 rounded-xl text-sm font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              Save Reminder
            </button>
          </div>
          </div>
        </Portal>
      )}
    </div>
  );
}
