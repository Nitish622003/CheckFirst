import type { DeadlineRecord, DocumentRecord } from '../domain/types';
import { formatMinorCurrency } from '../utils/ids';

export interface SpendMerchantTotal {
  merchant: string;
  totalMinor: number;
  count: number;
  currency: string;
}

export interface SpendPulseSummary {
  primaryCurrency: string;
  monthSpendMinor: number;
  monthDocCount: number;
  monthlyRecurringMinor: number;
  annualizedRecurringMinor: number;
  activeSubscriptionCount: number;
  trialConversionRiskMinor: number;
  topMerchants: SpendMerchantTotal[];
  leakWarnings: string[];
}

function normalizeMerchantLabel(doc: DocumentRecord): string {
  if (doc.merchant && doc.merchant.trim().length >= 2) {
    return doc.merchant.trim();
  }
  const cleanTitle = doc.title
    .replace(/\b(?:receipt|invoice|bill|statement|order|#\d+)\b/gi, '')
    .trim();
  return (cleanTitle || doc.docType).slice(0, 32);
}

/**
 * Computes zero-manual monthly spending pulse, recurring subscription drain,
 * and hidden-fee "money leak" insights directly from encrypted local Vault & Radar data.
 */
export function computeSpendPulse(
  documents: DocumentRecord[],
  deadlines: DeadlineRecord[],
  referenceDateMs = Date.now()
): SpendPulseSummary {
  const activeDocs = documents.filter((d) => !d.deletedAtUtc);
  const activeDeadlines = deadlines.filter((dl) => !dl.deletedAtUtc && dl.status === 'active');
  const THIRTY_DAYS_MS = 30 * 86_400_000;

  const recentPaidDocs = activeDocs.filter((d) => {
    if (!d.amountMinor || d.amountMinor <= 0) return false;
    const t = new Date(d.docDateUtc || d.createdAtUtc).getTime();
    return Number.isFinite(t) && referenceDateMs - t <= THIRTY_DAYS_MS && referenceDateMs - t >= -86_400_000;
  });

  // Determine dominant currency across recent bills/subscriptions
  const currencyCounts = new Map<string, number>();
  for (const d of recentPaidDocs) {
    const cur = d.currency || 'INR';
    currencyCounts.set(cur, (currencyCounts.get(cur) ?? 0) + 1);
  }
  for (const dl of activeDeadlines) {
    if ((dl.amountMinor ?? 0) > 0) {
      const cur = dl.currency || 'INR';
      currencyCounts.set(cur, (currencyCounts.get(cur) ?? 0) + 1);
    }
  }
  const primaryCurrency =
    Array.from(currencyCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'INR';

  let monthSpendMinor = 0;
  const merchantMap = new Map<string, SpendMerchantTotal>();
  const categoryTotals = new Map<string, number>();
  let feeMentionDocs = 0;

  for (const doc of recentPaidDocs) {
    if ((doc.currency || 'INR') !== primaryCurrency) continue;
    const amt = doc.amountMinor ?? 0;
    monthSpendMinor += amt;

    categoryTotals.set(doc.docType, (categoryTotals.get(doc.docType) ?? 0) + amt);

    const merch = normalizeMerchantLabel(doc);
    const key = merch.toLowerCase();
    const prev = merchantMap.get(key);
    if (prev) {
      prev.totalMinor += amt;
      prev.count++;
    } else {
      merchantMap.set(key, { merchant: merch, totalMinor: amt, count: 1, currency: primaryCurrency });
    }

    if (/\b(?:service\s*charge|convenience\s*fee|platform\s*fee|late\s*fee|surcharge)\b/i.test(doc.rawText)) {
      feeMentionDocs++;
    }
  }

  let monthlyRecurringMinor = 0;
  let trialConversionRiskMinor = 0;
  let activeSubscriptionCount = 0;

  for (const dl of activeDeadlines) {
    if ((dl.currency || 'INR') !== primaryCurrency || !dl.amountMinor) continue;
    if (dl.deadlineType === 'subscription') {
      activeSubscriptionCount++;
      monthlyRecurringMinor +=
        dl.billingCycle === 'yearly' ? Math.round(dl.amountMinor / 12) : dl.amountMinor;
    } else if (dl.deadlineType === 'trial') {
      trialConversionRiskMinor += dl.amountMinor;
    }
  }

  const annualizedRecurringMinor = monthlyRecurringMinor * 12;
  const topMerchants = Array.from(merchantMap.values())
    .sort((a, b) => b.totalMinor - a.totalMinor)
    .slice(0, 4);

  const leakWarnings: string[] = [];
  if (monthlyRecurringMinor > 0) {
    leakWarnings.push(
      `${activeSubscriptionCount} active subscription${activeSubscriptionCount > 1 ? 's' : ''} drain ${formatMinorCurrency(monthlyRecurringMinor, primaryCurrency)}/mo (${formatMinorCurrency(annualizedRecurringMinor, primaryCurrency)}/yr).`
    );
  }
  if (trialConversionRiskMinor > 0) {
    leakWarnings.push(
      `Free trials risk auto-converting for ${formatMinorCurrency(trialConversionRiskMinor, primaryCurrency)} unless cancelled ahead.`
    );
  }
  if (feeMentionDocs > 0) {
    leakWarnings.push(
      `${feeMentionDocs} recent bill${feeMentionDocs > 1 ? 's contain' : ' contains'} service/convenience fees — verify before paying.`
    );
  }
  const topCat = Array.from(categoryTotals.entries()).sort((a, b) => b[1] - a[1])[0];
  if (topCat && monthSpendMinor > 0) {
    const sharePct = Math.round((topCat[1] / monthSpendMinor) * 100);
    leakWarnings.push(
      `Largest 30d category: ${topCat[0].toUpperCase()} (${sharePct}% · ${formatMinorCurrency(topCat[1], primaryCurrency)}).`
    );
  }

  return {
    primaryCurrency,
    monthSpendMinor,
    monthDocCount: recentPaidDocs.length,
    monthlyRecurringMinor,
    annualizedRecurringMinor,
    activeSubscriptionCount,
    trialConversionRiskMinor,
    topMerchants,
    leakWarnings,
  };
}
