import * as chrono from 'chrono-node';
import type { BillingCycle, DeadlineRecord, ExtractedDeadlineHint } from '../domain/types';
import { detectCurrencySymbol, formatCleanMerchant, parseAmountToMinor } from '../utils/ids';

const MERCHANT_POLICY_DEFAULTS: Array<{
  pattern: RegExp;
  merchant: string;
  returnDays?: number;
  warrantyDays?: number;
}> = [
  { pattern: /\bamazon\b/i, merchant: 'Amazon', returnDays: 10 },
  { pattern: /\bflipkart\b/i, merchant: 'Flipkart', returnDays: 7 },
  { pattern: /\bcroma\b/i, merchant: 'Croma', returnDays: 7, warrantyDays: 365 },
  { pattern: /\bapple\b/i, merchant: 'Apple', returnDays: 14, warrantyDays: 365 },
  { pattern: /\bmyntra\b|\bajio\b|\bzara\b|\bh&m\b/i, merchant: 'Fashion Retail', returnDays: 14 },
  { pattern: /\bdecathlon\b/i, merchant: 'Decathlon', returnDays: 30 },
];

function addDaysIso(baseDate: Date, days: number): string {
  const d = new Date(baseDate.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

function guessMerchant(text: string): string | undefined {
  for (const entry of MERCHANT_POLICY_DEFAULTS) {
    if (entry.pattern.test(text)) return entry.merchant;
  }
  const fromHeader = text.match(/^from:\s*(.+)$/im);
  if (fromHeader?.[1]) {
    const cleaned = formatCleanMerchant(fromHeader[1]);
    if (cleaned) return cleaned;
  }
  const firstLine = text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^(?:from|subject|sender)\s*:\s*/i, '').trim())
    .find(
      (l) =>
        l.length >= 3 &&
        l.length <= 42 &&
        /[a-zA-Z]/.test(l) &&
        !/^\d+$/.test(l) &&
        !/@/.test(l)
    );
  return firstLine;
}

function guessAmount(text: string): { minor?: number; currency: string } {
  const currency = detectCurrencySymbol(text);
  const match = text.match(/(?:total|amount|paid|price|plan|@|rs\.?|inr|usd|\$|₹|€|£)\s*[:-]?\s*([₹$€£]?\s*\d[\d,]*(?:\.\d{1,2})?)/i);
  if (match) {
    const parsed = parseAmountToMinor(match[1]);
    if (parsed !== null && parsed > 0) return { minor: parsed, currency };
  }
  return { currency };
}

export function extractDeadlineHints(rawText: string, refDate = new Date()): ExtractedDeadlineHint[] {
  const text = rawText.slice(0, 20_000);
  const hints: ExtractedDeadlineHint[] = [];
  const merchant = guessMerchant(text);
  const { minor, currency } = guessAmount(text);

  // Detect base purchase/start date if mentioned
  const chronoMatches = chrono.parse(text, refDate);
  const baseDate = chronoMatches[0]?.start.date() ?? refDate;

  // 1. Free Trial detection
  const trialDaysMatch = text.match(/\b(\d{1,2})[- ]?day\s+free\s+trial\b/i);
  const trialDateMatch = text.match(/\btrial\s+(?:ends|expires|converts)\s+(?:on\s+)?([^\n,.]{4,30})/i);
  if (trialDateMatch) {
    const dt = chrono.parseDate(trialDateMatch[1], refDate);
    if (dt) {
      hints.push({
        deadlineType: 'trial',
        title: `${merchant ?? 'App'} Free Trial Ends`,
        merchant,
        dueAtUtc: dt.toISOString(),
        amountMinor: minor,
        currency,
        billingCycle: /year|annual/i.test(text) ? 'yearly' : 'monthly',
        confidence: 'high',
      });
    }
  } else if (trialDaysMatch) {
    const days = Number(trialDaysMatch[1]);
    hints.push({
      deadlineType: 'trial',
      title: `${merchant ?? 'App'} ${days}-Day Free Trial`,
      merchant,
      dueAtUtc: addDaysIso(baseDate, days),
      amountMinor: minor,
      currency,
      billingCycle: /year|annual/i.test(text) ? 'yearly' : 'monthly',
      confidence: 'high',
    });
  }

  // 2. Return Window detection
  const returnDateMatch = text.match(/\b(?:returnable|return|exchange)\s+(?:until|by|before)\s+([^\n,.]{4,30})/i);
  const returnDaysMatch = text.match(/\b(?:return|exchange)(?:\s+window|\s+policy)?\s*(?:within|of)?\s*(\d{1,2})\s*days?\b/i);
  if (returnDateMatch) {
    const dt = chrono.parseDate(returnDateMatch[1], refDate);
    if (dt) {
      hints.push({
        deadlineType: 'return',
        title: `${merchant ?? 'Order'} Return Window`,
        merchant,
        dueAtUtc: dt.toISOString(),
        amountMinor: minor,
        currency,
        billingCycle: 'once',
        confidence: 'high',
      });
    }
  } else if (returnDaysMatch) {
    const days = Number(returnDaysMatch[1]);
    hints.push({
      deadlineType: 'return',
      title: `${merchant ?? 'Order'} ${days}-Day Return Window`,
      merchant,
      dueAtUtc: addDaysIso(baseDate, days),
      amountMinor: minor,
      currency,
      billingCycle: 'once',
      confidence: 'high',
    });
  } else {
    const policy = MERCHANT_POLICY_DEFAULTS.find((p) => p.pattern.test(text));
    if (policy?.returnDays) {
      hints.push({
        deadlineType: 'return',
        title: `${policy.merchant} Estimated Return Window`,
        merchant: policy.merchant,
        dueAtUtc: addDaysIso(baseDate, policy.returnDays),
        amountMinor: minor,
        currency,
        billingCycle: 'once',
        confidence: 'medium',
      });
    }
  }

  // 3. Warranty detection
  const warrantyYearsMatch = text.match(/\b(\d{1,2})[- ]?(?:year|yr)s?\s+(?:manufacturer\s+)?warranty\b/i);
  const warrantyMonthsMatch = text.match(/\b(\d{1,2})[- ]?months?\s+(?:manufacturer\s+)?warranty\b/i);
  if (warrantyYearsMatch) {
    const yrs = Number(warrantyYearsMatch[1]);
    hints.push({
      deadlineType: 'warranty',
      title: `${merchant ?? 'Item'} ${yrs}-Year Warranty`,
      merchant,
      dueAtUtc: addDaysIso(baseDate, yrs * 365),
      amountMinor: minor,
      currency,
      billingCycle: 'once',
      confidence: 'high',
    });
  } else if (warrantyMonthsMatch) {
    const mos = Number(warrantyMonthsMatch[1]);
    hints.push({
      deadlineType: 'warranty',
      title: `${merchant ?? 'Item'} ${mos}-Month Warranty`,
      merchant,
      dueAtUtc: addDaysIso(baseDate, mos * 30),
      amountMinor: minor,
      currency,
      billingCycle: 'once',
      confidence: 'high',
    });
  }

  // 4. Subscription renewal fallback if no trial/return matched
  if (hints.length === 0 && /\b(?:renews|subscription|next\s+billing|membership)\b/i.test(text)) {
    const cycle: BillingCycle = /year|annual/i.test(text) ? 'yearly' : 'monthly';
    const nextDue = chronoMatches[0]?.start.date() ?? new Date(addDaysIso(refDate, cycle === 'yearly' ? 365 : 30));
    hints.push({
      deadlineType: 'subscription',
      title: `${merchant ?? 'Service'} Renewal`,
      merchant,
      dueAtUtc: nextDue.toISOString(),
      amountMinor: minor,
      currency,
      billingCycle: cycle,
      confidence: 'medium',
    });
  }

  return hints;
}

function formatIcsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildIcsContent(deadline: DeadlineRecord): string {
  const due = new Date(deadline.dueAtUtc);
  const start = new Date(due.getTime());
  start.setUTCHours(9, 0, 0, 0);
  const end = new Date(start.getTime() + 30 * 60_000);
  const safeTitle = deadline.title.replace(/[\r\n,;]/g, ' ');
  const desc = `ClearLedger Radar (${deadline.deadlineType})${deadline.merchant ? ` - ${deadline.merchant}` : ''}`;

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ClearLedger//Radar//EN',
    'BEGIN:VEVENT',
    `UID:${deadline.id}@clearledger.local`,
    `DTSTAMP:${formatIcsDate(new Date())}`,
    `DTSTART:${formatIcsDate(start)}`,
    `DTEND:${formatIcsDate(end)}`,
    `SUMMARY:${safeTitle}`,
    `DESCRIPTION:${desc}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:Reminder: ${safeTitle}`,
    'TRIGGER:-P2D',
    'END:VALARM',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:Final Reminder: ${safeTitle}`,
    'TRIGGER:-PT4H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}
