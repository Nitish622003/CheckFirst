import type { AnalysisReport, DeadlineRecord, DocumentRecord } from '../domain/types';
import { detectCurrencySymbol, formatMinorCurrency, parseAmountToMinor } from '../utils/ids';

export interface VaultAnomalyAlert {
  id: string;
  kind: 'duplicate_charge' | 'price_hike';
  severity: 'warn' | 'high';
  title: string;
  detail: string;
  matchedDocId?: string;
  matchedTitle: string;
  matchedDateUtc?: string;
  previousAmountMinor?: number;
  currentAmountMinor?: number;
  deltaPct?: number;
  currency: string;
}

const GENERIC_TOKENS = new Set([
  'bill',
  'invoice',
  'receipt',
  'statement',
  'order',
  'payment',
  'paid',
  'total',
  'subtotal',
  'amount',
  'grand',
  'india',
  'limited',
  'private',
  'online',
  'service',
  'charge',
  'taxes',
  'gstin',
  'cgst',
  'sgst',
  'igst',
  'your',
  'with',
  'from',
  'date',
  'plan',
  'monthly',
  'yearly',
  'renewal',
  'auto',
  'trial',
  'free',
  'upi',
  'bank',
  'card',
  'inr',
  'usd',
  'eur',
  'gbp',
]);

function extractCandidateAmountMinor(text: string, report?: AnalysisReport | null): number | null {
  if (report?.mathSummary) {
    const mathAmt = report.mathSummary.printedTotalMinor ?? report.mathSummary.expectedTotalMinor;
    if (mathAmt > 0) return mathAmt;
  }
  const labelled = text.match(
    /(?:grand\s*total|total\s*(?:payable|due|amount)?|amount\s*(?:paid|debited|due)?|debited(?:\s+for)?|charged|paid|price|plan|bill)\s*[:\-]?\s*([₹$€£]?\s*\d[\d,]*(?:\.\d{1,2})?)/i
  );
  if (labelled) {
    const parsed = parseAmountToMinor(labelled[1]);
    if (parsed !== null && parsed > 0) return parsed;
  }
  const currencyDirect = text.match(/[₹$€£]\s*\d[\d,]*(?:\.\d{1,2})?/);
  if (currencyDirect) {
    const parsed = parseAmountToMinor(currencyDirect[0]);
    if (parsed !== null && parsed > 0) return parsed;
  }
  return null;
}

function tokenizeVendor(raw: string): Set<string> {
  const words = raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !GENERIC_TOKENS.has(w));
  return new Set(words.slice(0, 12));
}

function tokenOverlapRatio(a: Set<string>, b: Set<string>): { overlapCount: number; jaccard: number } {
  if (a.size === 0 || b.size === 0) return { overlapCount: 0, jaccard: 0 };
  let overlapCount = 0;
  for (const tok of a) {
    if (b.has(tok)) overlapCount++;
  }
  const unionSize = a.size + b.size - overlapCount;
  return { overlapCount, jaccard: unionSize > 0 ? overlapCount / unionSize : 0 };
}

function guessPrimaryVendorLabel(text: string, explicitTitle?: string): string {
  const source = (explicitTitle || text.split(/\r?\n/)[0] || 'Merchant').trim();
  return source.slice(0, 48);
}

/**
 * Compares a newly scanned bill/receipt/message purely on-device against existing
 * Vault documents & Radar subscriptions for 7-day duplicate charges or >= 12% price hikes.
 */
export function detectVaultAnomalies(params: {
  candidateText: string;
  candidateReport?: AnalysisReport | null;
  candidateTitle?: string;
  existingDocs: DocumentRecord[];
  existingDeadlines?: DeadlineRecord[];
  referenceDateMs?: number;
}): VaultAnomalyAlert[] {
  const { candidateText, candidateReport, candidateTitle, existingDocs, existingDeadlines = [], referenceDateMs = Date.now() } = params;
  const trimmed = candidateText.trim();
  if (!trimmed) return [];

  const currAmountMinor = extractCandidateAmountMinor(trimmed, candidateReport);
  if (!currAmountMinor || currAmountMinor <= 0) return [];

  const currency = candidateReport?.mathSummary?.currency ?? detectCurrencySymbol(trimmed);
  const candidateHeader = candidateTitle || trimmed.split(/\r?\n/).slice(0, 3).join(' ');
  const candidateTokens = tokenizeVendor(candidateHeader);
  const alerts: VaultAnomalyAlert[] = [];

  const activeDocs = existingDocs.filter((d) => !d.deletedAtUtc);

  // 1. 7-day duplicate charge check across Vault documents
  const SEVEN_DAYS_MS = 7 * 86_400_000;
  for (const doc of activeDocs) {
    // Avoid alerting a document against its exact own verbatim text
    if (doc.rawText.trim() === trimmed) continue;
    if (!doc.amountMinor || doc.amountMinor <= 0) continue;
    if ((doc.currency || 'INR') !== currency) continue;

    const docTimeMs = new Date(doc.docDateUtc || doc.createdAtUtc).getTime();
    const ageMs = Number.isFinite(docTimeMs) ? Math.abs(referenceDateMs - docTimeMs) : SEVEN_DAYS_MS + 1;
    if (ageMs > SEVEN_DAYS_MS) continue;

    const docTokens = tokenizeVendor(`${doc.merchant || ''} ${doc.title}`);
    const { overlapCount, jaccard } = tokenOverlapRatio(candidateTokens, docTokens);
    const docMerchant = doc.merchant?.trim() ?? '';
    const sameMerchantName =
      docMerchant.length >= 3 &&
      trimmed.toLowerCase().includes(docMerchant.toLowerCase());

    if (doc.amountMinor === currAmountMinor && (sameMerchantName || jaccard >= 0.45 || overlapCount >= 1)) {
      const dateStr = (doc.docDateUtc || doc.createdAtUtc).slice(0, 10);
      alerts.push({
        id: `dup-${doc.id}`,
        kind: 'duplicate_charge',
        severity: 'high',
        title: `Possible Duplicate Charge (${formatMinorCurrency(currAmountMinor, currency)})`,
        detail: `Same ${formatMinorCurrency(currAmountMinor, currency)} amount already logged in Vault under "${doc.title}" on ${dateStr}.`,
        matchedDocId: doc.id,
        matchedTitle: doc.title,
        matchedDateUtc: doc.docDateUtc || doc.createdAtUtc,
        previousAmountMinor: doc.amountMinor,
        currentAmountMinor: currAmountMinor,
        currency,
      });
      break;
    }
  }

  // 2. Price hike check (>= 12% and >= 5000 minor units vs prior bills/subscriptions for same vendor)
  interface BaselineEntry {
    id: string;
    title: string;
    merchant?: string;
    amountMinor: number;
    currency: string;
    dateUtc?: string;
    rawText?: string;
  }

  const baselines: BaselineEntry[] = [
    ...activeDocs
      .filter((d) => (d.amountMinor ?? 0) > 0 && d.rawText.trim() !== trimmed)
      .map((d) => ({
        id: d.id,
        title: d.title,
        merchant: d.merchant,
        amountMinor: d.amountMinor as number,
        currency: d.currency || 'INR',
        dateUtc: d.docDateUtc || d.createdAtUtc,
        rawText: d.rawText,
      })),
    ...existingDeadlines
      .filter((dl) => !dl.deletedAtUtc && dl.status !== 'cancelled' && (dl.amountMinor ?? 0) > 0)
      .map((dl) => ({
        id: dl.id,
        title: dl.title,
        merchant: dl.merchant,
        amountMinor: dl.amountMinor as number,
        currency: dl.currency || 'INR',
        dateUtc: dl.dueAtUtc,
      })),
  ];

  let bestHike: VaultAnomalyAlert | null = null;
  for (const base of baselines) {
    if (base.currency !== currency) continue;
    if (currAmountMinor <= base.amountMinor) continue;
    const diffMinor = currAmountMinor - base.amountMinor;
    const deltaPct = Math.round((diffMinor / base.amountMinor) * 100);
    if (deltaPct < 12 || diffMinor < 5000) continue;

    const baseTokens = tokenizeVendor(`${base.merchant || ''} ${base.title}`);
    const { overlapCount, jaccard } = tokenOverlapRatio(candidateTokens, baseTokens);
    const baseMerchant = base.merchant?.trim() ?? '';
    const sameMerchantName =
      baseMerchant.length >= 3 &&
      trimmed.toLowerCase().includes(baseMerchant.toLowerCase());

    if (!sameMerchantName && overlapCount === 0 && jaccard < 0.3) continue;
    if (alerts.some((a) => a.matchedDocId === base.id)) continue;

    if (!bestHike || deltaPct > (bestHike.deltaPct ?? 0)) {
      const vendorLabel = base.merchant || guessPrimaryVendorLabel(trimmed, candidateTitle);
      bestHike = {
        id: `hike-${base.id}`,
        kind: 'price_hike',
        severity: deltaPct >= 25 ? 'high' : 'warn',
        title: `Subscription / Bill Price Hike (+${deltaPct}%)`,
        detail: `${vendorLabel} increased from ${formatMinorCurrency(base.amountMinor, currency)} ("${base.title}") to ${formatMinorCurrency(currAmountMinor, currency)} (+${formatMinorCurrency(diffMinor, currency)}).`,
        matchedDocId: base.id,
        matchedTitle: base.title,
        matchedDateUtc: base.dateUtc,
        previousAmountMinor: base.amountMinor,
        currentAmountMinor: currAmountMinor,
        deltaPct,
        currency,
      };
    }
  }

  if (bestHike) alerts.push(bestHike);
  return alerts;
}
