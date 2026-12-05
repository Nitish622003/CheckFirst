import type { AnalysisReport, CheckHistoryRecord, DeadlineRecord, DocType, DocumentRecord } from '../domain/types';
import { detectCurrencySymbol, newId, nowUtc, truncateAtWord } from '../utils/ids';
import { extractDeadlineHints } from './radarEngine';

export interface AutoFileDecision {
  shouldSaveDocument: boolean;
  shouldTrackDeadlines: boolean;
  docType: DocType;
  title: string;
  merchant?: string;
}

const RECEIPT_OR_BILL_KEYWORDS =
  /\b(invoice|receipt|tax|gst|subtotal|grand\s+total|total\s+paid|order\s*#|order\s+id|pnr|boarding\s+pass|booking\s+id|utr|upi\s+ref|warranty|return\s+window|subscription|membership|free\s+trial|bill\s+no|consumer\s*#)\b/i;

export function inferDocTypeFromText(text: string, kind: AnalysisReport['kind']): DocType {
  if (/\b(pnr|irctc|flight|boarding\s+pass|train|express|seat\s+\d+|departure|ticket)\b/i.test(text)) {
    return 'ticket';
  }
  if (kind === 'bill_math' || /\b(subtotal|gst|service\s+charge|electricity|consumer\s*#|water\s+bill|broadband)\b/i.test(text)) {
    return /\b(electricity|broadband|utility|rent|gas\s+bill|water\s+bill)\b/i.test(text) ? 'bill' : 'receipt';
  }
  if (kind === 'fine_print' || /\b(lease|agreement|terms|membership|cancellation|warranty|subscription|trial)\b/i.test(text)) {
    return 'contract';
  }
  if (kind === 'care') {
    return 'other';
  }
  if (/\b(order\s*#|invoice|receipt|paid|warranty|delivered)\b/i.test(text)) {
    return 'receipt';
  }
  return 'message';
}

export function extractSmartTitle(text: string, fallback = 'Captured Item'): string {
  const line = text
    .split(/\r?\n/)
    .map((s) => s.trim().replace(/^Subject:\s*/i, ''))
    .find((s) => s.length >= 4 && !/^https?:\/\//i.test(s));
  return truncateAtWord(line ?? fallback, 56);
}

export function shouldAutoFileAnalysis(text: string, report: AnalysisReport): AutoFileDecision {
  const docType = inferDocTypeFromText(text, report.kind);
  const title = extractSmartTitle(text, report.headline);
  const looksTransactional = RECEIPT_OR_BILL_KEYWORDS.test(text);

  // Never auto-save clear scam/phishing lures into the personal Vault (they go to Check Log only)
  const isScamLure = report.kind === 'scam' && report.riskLevel !== 'low' && !looksTransactional;

  const shouldSaveDocument =
    !isScamLure &&
    (report.kind === 'bill_math' ||
      report.kind === 'fine_print' ||
      report.kind === 'care' ||
      looksTransactional ||
      docType === 'ticket' ||
      docType === 'receipt' ||
      docType === 'bill');

  const shouldTrackDeadlines = !isScamLure && report.deadlineHints.length > 0;
  const merchant = report.deadlineHints[0]?.merchant;

  return {
    shouldSaveDocument,
    shouldTrackDeadlines,
    docType,
    title,
    merchant,
  };
}

export function hasMatchingDocument(existing: DocumentRecord[], text: string, sourceTag?: string): boolean {
  if (sourceTag && existing.some((d) => d.tags?.includes(sourceTag))) return true;
  const normalized = text.trim().replace(/\s+/g, ' ').slice(0, 160).toLowerCase();
  if (normalized.length < 16) return false;
  return existing.some((d) => d.rawText.trim().replace(/\s+/g, ' ').slice(0, 160).toLowerCase() === normalized);
}

export function buildAutoVaultDocument(params: {
  text: string;
  report: AnalysisReport;
  decision: AutoFileDecision;
  sourceTag?: string;
  previewDataUrl?: string;
  embedding?: number[];
}): DocumentRecord {
  const ts = nowUtc();
  const tags = ['auto-filed', params.decision.docType];
  if (params.sourceTag) tags.push(params.sourceTag);

  return {
    id: newId(),
    schemaVersion: 2,
    docType: params.decision.docType,
    title: params.decision.title,
    merchant: params.decision.merchant,
    rawText: params.text.trim().slice(0, 20_000),
    imagePreviewDataUrl: params.previewDataUrl,
    embedding: params.embedding,
    tags,
    amountMinor: params.report.mathSummary?.printedTotalMinor ?? params.report.mathSummary?.expectedTotalMinor ?? undefined,
    currency: params.report.mathSummary?.currency ?? detectCurrencySymbol(params.text),
    docDateUtc: ts,
    createdAtUtc: ts,
    updatedAtUtc: ts,
  };
}

export function buildAutoDeadlines(
  report: AnalysisReport,
  documentId: string | undefined,
  existingDeadlines: DeadlineRecord[],
  rawText?: string
): DeadlineRecord[] {
  const hints = report.deadlineHints.length > 0 ? report.deadlineHints : rawText ? extractDeadlineHints(rawText) : [];
  const created: DeadlineRecord[] = [];
  const ts = nowUtc();

  for (const hint of hints) {
    const dayKey = hint.dueAtUtc.slice(0, 10);
    const duplicate = existingDeadlines.some(
      (d) =>
        d.status === 'active' &&
        d.title.toLowerCase() === hint.title.toLowerCase() &&
        d.dueAtUtc.slice(0, 10) === dayKey
    );
    if (duplicate) continue;

    created.push({
      id: newId(),
      schemaVersion: 2,
      documentId,
      deadlineType: hint.deadlineType,
      title: hint.title,
      merchant: hint.merchant,
      amountMinor: hint.amountMinor,
      currency: hint.currency,
      billingCycle: hint.billingCycle,
      dueAtUtc: hint.dueAtUtc,
      remindOffsetsSec: [-172800, -14400],
      status: 'active',
      createdAtUtc: ts,
      updatedAtUtc: ts,
    });
  }
  return created;
}

export function buildCheckHistoryEntry(text: string, report: AnalysisReport): CheckHistoryRecord {
  return {
    id: report.id,
    kind: report.kind,
    riskLevel: report.riskLevel,
    score: report.score,
    headline: report.headline,
    summary: report.summary,
    snippet: text.trim().replace(/\s+/g, ' ').slice(0, 120),
    fullText: text.trim().slice(0, 20_000),
    analyzedAtUtc: report.analyzedAtUtc,
  };
}
