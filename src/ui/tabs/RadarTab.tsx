import { useState, type ChangeEvent } from 'react';
import { Bell, Calendar, CheckCircle2, ChevronDown, ChevronUp, Copy, FileUp, Plus, RotateCcw, Share2, Trash2 } from 'lucide-react';
import type { BillingCycle, DeadlineRecord, DeadlineType } from '../../core/domain/types';
import { buildDeadlineActionDraft } from '../../core/engines/actionDraftEngine';
import { extractDeadlineHints } from '../../core/engines/radarEngine';
import type { AppServices } from '../../core/ports/interfaces';
import { formatCountdownLabel, formatMinorCurrency, newId, nowUtc, parseAmountToMinor } from '../../core/utils/ids';
import { triggerHaptic } from '../../platform/nativeShieldBridge';
import { ConfirmClearButton } from '../components/ConfirmClearButton';

const ACTION_CHECKLISTS: Record<DeadlineType, string[]> = {
  trial: [
    'Open the service account or Play/App Store Subscriptions page',
    'Cancel at least 24 hours before renewal to avoid time-zone auto-billing',
    'Save or screenshot your cancellation confirmation ID',
  ],
  return: [
    'Keep original box, tags, invoice, and accessories intact',
    'Request return/pickup inside the seller order page before midnight cutoff',
    'Record quick unboxing/packing video if item is high-value electronics',
  ],
  warranty: [
    'Inspect device for any battery, speaker, or display issues before warranty closes',
    'Keep original PDF/photo invoice ready in CheckFirst Vault',
    'Contact authorized service center before expiry date',
  ],
  subscription: [
    'Ask: Did you actively use this in the last 30 days?',
    'Check if a cheaper annual/family plan or free alternative fits better',
    'Mark Done here once renewed or cancelled',
  ],
  refill: [
    'Check remaining tablets or supply 2-3 days before running out',
    'Keep the scanned prescription ready inside CheckFirst Vault',
    'Confirm whether the course continues or needs a doctor review',
  ],
};

interface RadarTabProps {
  services: AppServices;
  deadlines: DeadlineRecord[];
  onRefresh: () => Promise<void>;
  onClearDeadlines: (ids?: string[]) => Promise<void>;
  onToast: (msg: string) => void;
}

export function RadarTab({ services, deadlines, onRefresh, onClearDeadlines, onToast }: RadarTabProps) {
  const [showAdd, setShowAdd] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [merchant, setMerchant] = useState('');
  const [type, setType] = useState<DeadlineType>('trial');
  const [daysLeft, setDaysLeft] = useState('7');
  const [amountInput, setAmountInput] = useState('');
  const [cycle, setCycle] = useState<BillingCycle>('monthly');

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
    <div className="space-y-4 sm:space-y-5">
      {/* DESKTOP HEADER */}
      <div className="hidden lg:flex flex-wrap items-end justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-line)' }}>
        <div>
          <div className="mono-tabular text-[11px] uppercase tracking-widest" style={{ color: 'var(--accent)' }}>
            02 / Expiry &amp; Return Radar
          </div>
          <h1 className="display-serif text-4xl leading-tight mt-0.5">Never lose money to a missed clock.</h1>
        </div>
        <div className="flex gap-2">
          {deadlines.length > 0 && (
            <ConfirmClearButton label="Clear All" count={deadlines.length} onConfirm={() => onClearDeadlines()} />
          )}
          <label className="tactile surface-subtle px-3 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
            <FileUp className="w-3.5 h-3.5" /> Scan Receipt
            <input type="file" accept="image/*,.pdf,.txt,.eml" onChange={handleReceiptScan} className="hidden" />
          </label>
          <button
            onClick={() => setShowAdd((v) => !v)}
            className="tactile control-atelier px-3.5 py-2 text-xs font-semibold flex items-center gap-1"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <Plus className="w-3.5 h-3.5" /> Quick Add
          </button>
        </div>
      </div>

      {/* MOBILE COMPACT ACTION BAR */}
      <div className="lg:hidden flex items-center justify-between gap-2">
        <span className="text-xs font-medium whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
          {activeItems.length} Active Timer{activeItems.length === 1 ? '' : 's'}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {deadlines.length > 0 && (
            <ConfirmClearButton compact label="Clear All" onConfirm={() => onClearDeadlines()} />
          )}
          <label className="tactile surface-subtle px-2.5 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
            <FileUp className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
            <span>Scan</span>
            <input type="file" accept="image/*,.pdf,.txt,.eml" onChange={handleReceiptScan} className="hidden" />
          </label>
          <button
            onClick={() => {
              triggerHaptic(8);
              setShowAdd((v) => !v);
            }}
            className="tactile rounded-full px-3 py-1.5 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <Plus className="w-3.5 h-3.5 shrink-0" /> Add
          </button>
        </div>
      </div>

      {/* MOBILE UNIFIED METRIC STRIP (ZERO BORDER SQUEEZE) */}
      <div className="sm:hidden card-atelier grid grid-cols-3 overflow-hidden tabular">
        <div className="py-3 px-2 flex flex-col items-center justify-center text-center min-w-0">
          <div className="text-[10px] font-medium tracking-wide uppercase truncate w-full" style={{ color: 'var(--text-muted)' }}>
            Urgent 4d
          </div>
          <div
            className="text-[15px] font-bold tracking-tight leading-snug mt-0.5 whitespace-nowrap"
            style={{ color: urgentCount > 0 ? 'var(--danger-fg)' : 'var(--safe-fg)' }}
          >
            {urgentCount} Active
          </div>
          <div className="text-[10px] whitespace-nowrap truncate w-full" style={{ color: 'var(--text-muted)' }}>
            due next
          </div>
        </div>

        <div
          className="py-3 px-2 flex flex-col items-center justify-center text-center min-w-0 border-l"
          style={{ borderColor: 'var(--border-line)' }}
        >
          <div className="text-[10px] font-medium tracking-wide uppercase truncate w-full" style={{ color: 'var(--text-muted)' }}>
            Trial Risk
          </div>
          <div className="text-[15px] font-bold tracking-tight leading-snug mt-0.5 whitespace-nowrap">
            {formatMinorCurrency(trialPotentialMinor, 'INR')}
          </div>
          <div className="text-[10px] whitespace-nowrap truncate w-full" style={{ color: 'var(--text-muted)' }}>
            +{formatMinorCurrency(monthlySubMinor, 'INR')}/mo
          </div>
        </div>

        <div
          className="py-3 px-2 flex flex-col items-center justify-center text-center min-w-0 border-l"
          style={{ borderColor: 'var(--border-line)' }}
        >
          <div className="text-[10px] font-medium tracking-wide uppercase truncate w-full" style={{ color: 'var(--text-muted)' }}>
            Protected
          </div>
          <div
            className="text-[15px] font-bold tracking-tight leading-snug mt-0.5 whitespace-nowrap"
            style={{ color: 'var(--accent)' }}
          >
            {formatMinorCurrency(protectedValueMinor, 'INR')}
          </div>
          <div className="text-[10px] whitespace-nowrap truncate w-full" style={{ color: 'var(--text-muted)' }}>
            cover value
          </div>
        </div>
      </div>

      {/* TABLET / DESKTOP 3-CARD KPI ROW */}
      <div className="hidden sm:grid sm:grid-cols-3 gap-3 tabular items-stretch">
        <div className="card-atelier p-4 min-w-0 flex flex-col justify-between">
          <div className="text-xs whitespace-nowrap truncate" style={{ color: 'var(--text-muted)' }}>
            Urgent Next 4 Days
          </div>
          <div
            className="display-serif text-2xl lg:text-3xl font-bold mt-1 whitespace-nowrap truncate"
            style={{ color: urgentCount > 0 ? 'var(--danger-fg)' : 'var(--safe-fg)' }}
          >
            {urgentCount} Active
          </div>
          <div className="text-[11px] whitespace-nowrap truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Action recommended
          </div>
        </div>
        <div className="card-atelier p-4 min-w-0 flex flex-col justify-between">
          <div className="text-xs whitespace-nowrap truncate" style={{ color: 'var(--text-muted)' }}>
            Trial Auto-Charge Risk
          </div>
          <div className="display-serif text-2xl lg:text-3xl font-bold mt-1 whitespace-nowrap truncate">
            {formatMinorCurrency(trialPotentialMinor, 'INR')}
          </div>
          <div className="text-[11px] whitespace-nowrap truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
            + {formatMinorCurrency(monthlySubMinor, 'INR')}/mo subscriptions
          </div>
        </div>
        <div className="card-atelier p-4 min-w-0 flex flex-col justify-between">
          <div className="text-xs whitespace-nowrap truncate" style={{ color: 'var(--text-muted)' }}>
            Protected Purchases
          </div>
          <div className="display-serif text-2xl lg:text-3xl font-bold mt-1 whitespace-nowrap truncate" style={{ color: 'var(--accent)' }}>
            {formatMinorCurrency(protectedValueMinor, 'INR')}
          </div>
          <div className="text-[11px] whitespace-nowrap truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Returns &amp; warranties covered
          </div>
        </div>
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

      {/* DEADLINE CARDS WITH EXPANDABLE ACTION CHECKLIST */}
      <div className="space-y-3">
        {deadlines.map((item) => {
          const cd = formatCountdownLabel(item.dueAtUtc);
          const isDone = item.status !== 'active';
          const expanded = expandedId === item.id;
          const checklist = ACTION_CHECKLISTS[item.deadlineType];

          return (
            <div key={item.id} className={`card-atelier p-4 space-y-3 ${isDone ? 'opacity-55' : ''}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="pill-atelier px-2.5 py-0.5 text-[11px] font-bold tabular"
                      style={{
                        backgroundColor: cd.urgent && !isDone ? 'var(--danger-bg)' : 'var(--safe-bg)',
                        color: cd.urgent && !isDone ? 'var(--danger-fg)' : 'var(--safe-fg)',
                        border: `var(--border-w) solid ${cd.urgent && !isDone ? 'var(--danger-border)' : 'var(--safe-border)'}`,
                      }}
                    >
                      {isDone ? 'Completed' : cd.label}
                    </span>
                    <span className="mono-tabular text-[11px] uppercase" style={{ color: 'var(--text-muted)' }}>
                      {item.deadlineType}
                    </span>
                    <span className="mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {new Date(item.dueAtUtc).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="font-semibold text-base">{item.title}</div>
                  <div className="text-xs tabular" style={{ color: 'var(--text-muted)' }}>
                    {item.merchant ?? 'Personal'}
                    {item.amountMinor ? ` • ${formatMinorCurrency(item.amountMinor, item.currency)}` : ''}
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
                  <button
                    onClick={async () => {
                      await services.vault.deleteDeadline(item.id);
                      await onRefresh();
                      onToast('Removed from Radar.');
                    }}
                    aria-label="Delete"
                    className="tactile surface-subtle p-1.5"
                    style={{ color: 'var(--danger-fg)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {expanded && (
                <div className="surface-subtle p-3 space-y-2.5 text-xs">
                  <div className="space-y-1.5">
                    <div className="font-semibold" style={{ color: 'var(--accent)' }}>
                      Action Checklist before deadline
                    </div>
                    {checklist.map((step, i) => (
                      <div key={i} className="flex gap-2" style={{ color: 'var(--text-muted)' }}>
                        <span className="mono-tabular font-bold">{i + 1}.</span>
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
                          <span className="mono-tabular text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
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
