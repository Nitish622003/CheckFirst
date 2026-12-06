import { AlertTriangle, ShieldAlert, Wallet } from 'lucide-react';
import type { UpiPayDetails } from '../../core/domain/types';

interface UpiPaymentCardProps {
  upi: UpiPayDetails;
}

export function UpiPaymentCard({ upi }: UpiPaymentCardProps) {
  return (
    <div
      className="card-atelier rounded-2xl p-3.5 space-y-2.5"
      style={{
        borderColor: upi.isCollectOrMandate ? 'var(--danger-border)' : 'var(--warn-border)',
        backgroundColor: upi.isCollectOrMandate ? 'var(--danger-bg)' : 'var(--bg-card)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-xs font-bold flex items-center gap-1.5"
          style={{ color: upi.isCollectOrMandate ? 'var(--danger-fg)' : 'var(--accent)' }}
        >
          {upi.isCollectOrMandate ? <ShieldAlert className="w-4 h-4" /> : <Wallet className="w-4 h-4" />}
          {upi.isCollectOrMandate ? 'UPI Collect / Auto-Debit Trap' : 'UPI Payment Breakdown'}
        </span>
        <span
          className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold"
          style={{
            backgroundColor: upi.isCollectOrMandate ? 'var(--danger-fg)' : 'var(--warn-bg)',
            color: upi.isCollectOrMandate ? '#FFFFFF' : 'var(--warn-fg)',
          }}
        >
          {upi.isCollectOrMandate ? 'Debits account' : upi.isPersonalHandle ? 'Personal ID' : 'Verify payee'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="surface-subtle px-2.5 py-1.5 rounded-xl min-w-0">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Payee UPI ID</div>
          <div className="mono-tabular font-semibold truncate">{upi.payeeVpa}</div>
        </div>
        <div className="surface-subtle px-2.5 py-1.5 rounded-xl min-w-0">
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Amount</div>
          <div className="tabular font-semibold truncate">
            {upi.amount ? `₹${upi.amount} (Fixed)` : 'Open / Editable'}
          </div>
        </div>
        {upi.payeeName && (
          <div className="surface-subtle px-2.5 py-1.5 rounded-xl min-w-0">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Name</div>
            <div className="font-semibold truncate">{upi.payeeName}</div>
          </div>
        )}
        {upi.note && (
          <div className="surface-subtle px-2.5 py-1.5 rounded-xl min-w-0">
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Note</div>
            <div className="font-semibold truncate">{upi.note}</div>
          </div>
        )}
      </div>

      <div className="flex items-start gap-2 text-[11px] leading-snug" style={{ color: upi.isCollectOrMandate ? 'var(--danger-fg)' : 'var(--warn-fg)' }}>
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>Never enter a UPI PIN to receive refunds, cashback, or prizes — PIN always sends money out.</span>
      </div>
    </div>
  );
}
