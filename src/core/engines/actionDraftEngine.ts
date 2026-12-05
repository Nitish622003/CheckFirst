import type { AnalysisReport, CareSummary, DeadlineRecord, MathLineItem } from '../domain/types';
import { formatMinorCurrency } from '../utils/ids';

/** Build an itemized overcharge / billing dispute message from an analyzed receipt or bill. */
export function buildBillDisputeDraft(params: {
  report: AnalysisReport;
  items?: MathLineItem[];
  fairTotalMinor: number;
  merchantHint?: string;
}): string {
  const { report, items = report.mathSummary?.items ?? [], fairTotalMinor, merchantHint } = params;
  const currency = report.mathSummary?.currency ?? 'INR';
  const printed = report.mathSummary?.printedTotalMinor;
  const vendor = merchantHint?.trim() || 'Billing Team';

  const issueBullets = report.findings
    .filter((f) => f.severity !== 'low')
    .map((f) => `- ${f.tag}: ${f.title}`);

  const removedFees = items.filter((i) => !i.included);
  if (removedFees.length > 0) {
    issueBullets.push(
      ...removedFees.map(
        (i) => `- Excluded charge: ${i.label} (${formatMinorCurrency(i.totalMinor, currency)})`
      )
    );
  }

  const lines = [
    `Subject: Bill Review & Correction Request — ${vendor}`,
    '',
    `Hello ${vendor} Team,`,
    '',
    'I audited my itemized receipt using CheckFirst and spotted billing discrepancies:',
    ...(issueBullets.length > 0
      ? issueBullets
      : [`- Itemized total does not match the billed amount (${formatMinorCurrency(fairTotalMinor, currency)}).`]),
    '',
    `Expected / Verified Fair Total: ${formatMinorCurrency(fairTotalMinor, currency)}`,
    printed !== null && printed !== undefined
      ? `Printed Billed Total: ${formatMinorCurrency(printed, currency)}`
      : '',
    printed !== null && printed !== undefined && printed > fairTotalMinor
      ? `Requested Adjustment / Refund: ${formatMinorCurrency(printed - fairTotalMinor, currency)}`
      : '',
    '',
    'Please issue a corrected invoice or refund the overcharged difference.',
    'Thank you.',
  ].filter((l, idx, arr) => l !== '' || arr[idx - 1] !== '');

  return lines.join('\n').trim();
}

/** Format a compact, WhatsApp/SMS-friendly bill split breakdown from Bill Workbench. */
export function buildBillSplitShareText(params: {
  title?: string;
  items: MathLineItem[];
  taxMinor: number;
  discountMinor: number;
  fairTotalMinor: number;
  splitWays: number;
  perPersonMinor: number;
  currency: string;
}): string {
  const { title, items, taxMinor, discountMinor, fairTotalMinor, splitWays, perPersonMinor, currency } = params;
  const included = items.filter((i) => i.included);
  const excluded = items.filter((i) => !i.included);

  const lines: string[] = [
    `CheckFirst Bill Split${title ? ` — ${title.slice(0, 40)}` : ''}`,
    ...included.map(
      (it) => `• ${it.label}${it.qty > 1 ? ` (x${it.qty})` : ''}: ${formatMinorCurrency(it.totalMinor, currency)}`
    ),
  ];

  if (taxMinor > 0) lines.push(`• Taxes / GST: ${formatMinorCurrency(taxMinor, currency)}`);
  if (discountMinor > 0) lines.push(`• Discount: -${formatMinorCurrency(discountMinor, currency)}`);
  if (excluded.length > 0) {
    lines.push(`• Removed optional/disputed items: ${excluded.map((e) => e.label).join(', ')}`);
  }

  lines.push('');
  lines.push(`Fair Total: ${formatMinorCurrency(fairTotalMinor, currency)}`);
  if (splitWays > 1) {
    lines.push(`Split ${splitWays} ways: ${formatMinorCurrency(perPersonMinor, currency)} / person`);
  }
  return lines.join('\n');
}

/** Generate ready-to-send cancellation, return, or warranty claim copy for any Radar deadline. */
export function buildDeadlineActionDraft(deadline: DeadlineRecord): string {
  const vendor = deadline.merchant?.trim() || 'Support Team';
  const dueDate = deadline.dueAtUtc.slice(0, 10);
  const amountText =
    deadline.amountMinor && deadline.amountMinor > 0
      ? formatMinorCurrency(deadline.amountMinor, deadline.currency || 'INR')
      : null;

  switch (deadline.deadlineType) {
    case 'trial':
      return [
        `Subject: Cancel Free Trial & Revoke Auto-Renewal — ${deadline.title}`,
        '',
        `Hello ${vendor},`,
        '',
        `Please cancel my free trial for "${deadline.title}" before the billing date (${dueDate}) and confirm in writing that no ${amountText ?? 'subscription'} renewal or UPI/card mandate charge will be billed.`,
        '',
        'Kindly send a cancellation confirmation ID for my records.',
      ].join('\n');

    case 'subscription':
      return [
        `Subject: Subscription Cancellation / Non-Renewal Request — ${deadline.title}`,
        '',
        `Hello ${vendor},`,
        '',
        `I wish to cancel auto-renewal for "${deadline.title}"${amountText ? ` (${amountText})` : ''} prior to ${dueDate}. Please stop recurring billing and revoke any active payment mandate.`,
        '',
        'Thank you for confirming cancellation.',
      ].join('\n');

    case 'return':
      return [
        `Subject: Return & Full Refund Request — ${deadline.title}`,
        '',
        `Hello ${vendor},`,
        '',
        `I am initiating a return/refund request for "${deadline.title}"${amountText ? ` (${amountText})` : ''} within your stated return window ending ${dueDate}.`,
        '',
        'Please schedule pickup and share the return authorization & refund timeline.',
      ].join('\n');

    case 'refill':
      return [
        `Subject: Medicine Refill / Follow-Up Request — ${deadline.title}`,
        '',
        `Hello ${vendor},`,
        '',
        `Please prepare a prescription refill / schedule a follow-up visit for "${deadline.title}" before ${dueDate}. Original prescription copy is archived in CheckFirst Vault.`,
        '',
        'Thank you.',
      ].join('\n');

    case 'warranty':
    default:
      return [
        `Subject: Warranty Service / Repair Claim — ${deadline.title}`,
        '',
        `Hello ${vendor},`,
        '',
        `I am raising a warranty support request for "${deadline.title}" while coverage remains active through ${dueDate}. Invoice copy is archived on file.`,
        '',
        'Please share the service center ticket / RMA inspection steps.',
      ].join('\n');
  }
}

/** Format a clean, caregiver/family-readable medicine & lab summary for WhatsApp or SMS. */
export function buildCareShareText(params: {
  care: CareSummary;
  refillDate?: string;
  headline?: string;
}): string {
  const { care, refillDate, headline } = params;
  const lines: string[] = [
    headline ? `CheckFirst Care Guide — ${headline}` : 'CheckFirst Family Care Schedule',
    '',
  ];

  if (care.decodedInstructions.length > 0) {
    lines.push('Daily Medicine Schedule:');
    for (const item of care.decodedInstructions) {
      lines.push(`• ${item.context || item.code} -> ${item.meaning}`);
    }
    lines.push('');
  }

  if (care.labHighlights.length > 0) {
    lines.push('Lab Notes:');
    for (const lab of care.labHighlights) {
      lines.push(`• ${lab.marker}: ${lab.summary}`);
    }
    lines.push('');
  }

  if (refillDate) {
    lines.push(`Refill / Review Reminder: ${refillDate.slice(0, 10)}`);
    lines.push('');
  }

  if (care.doctorQuestions.length > 0) {
    lines.push('Questions for Doctor:');
    for (const q of care.doctorQuestions) {
      lines.push(`• ${q}`);
    }
  }

  return lines.join('\n').trim();
}
