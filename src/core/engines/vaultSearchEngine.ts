import * as chrono from 'chrono-node';
import type { DocType, DocumentRecord } from '../domain/types';

const SYNONYMS: Record<string, string[]> = {
  bill: ['invoice', 'receipt', 'payment', 'electricity', 'water', 'gas', 'gst'],
  invoice: ['bill', 'receipt', 'gst'],
  receipt: ['bill', 'invoice', 'order'],
  ticket: ['pnr', 'boarding', 'flight', 'train', 'bus', 'seat', 'booking'],
  flight: ['boarding', 'ticket', 'pnr', 'airline'],
  train: ['irctc', 'pnr', 'coach', 'ticket'],
  lease: ['rent', 'agreement', 'deposit', 'contract', 'landlord'],
  contract: ['agreement', 'terms', 'policy', 'lease'],
  medical: ['blood', 'lab', 'doctor', 'prescription', 'apollo', 'report', 'vitamin'],
};

const TYPE_HINTS: Array<{ type: DocType; regex: RegExp }> = [
  { type: 'ticket', regex: /\b(?:ticket|tickets|flight|train|boarding)\b/i },
  { type: 'bill', regex: /\b(?:bill|bills|electricity|internet|recharge)\b/i },
  { type: 'receipt', regex: /\b(?:receipt|receipts|order|purchase)\b/i },
  { type: 'contract', regex: /\b(?:contract|contracts|lease|agreement|terms)\b/i },
  { type: 'message', regex: /\b(?:sms|message|whatsapp|link)\b/i },
];

export interface ParsedVaultQuery {
  tokens: string[];
  expandedTokens: string[];
  inferredType?: DocType;
  afterDateUtc?: string;
  beforeDateUtc?: string;
  currencyFilter?: { currency: string; amountMinor: number };
}

export type VaultSortMode = 'newest' | 'oldest' | 'amount_desc' | 'merchant_asc';

/** Sort Vault documents (Kotlin VaultSortEngine parity, including currency-grouped amount sort). */
export function sortVaultDocuments<T extends DocumentRecord>(docs: T[], mode: VaultSortMode): T[] {
  const copy = [...docs];
  if (mode === 'oldest') {
    return copy.sort((a, b) => (a.docDateUtc ?? a.createdAtUtc).localeCompare(b.docDateUtc ?? b.createdAtUtc) || a.id.localeCompare(b.id));
  }
  if (mode === 'amount_desc') {
    return copy.sort((a, b) => {
      const ca = (a.currency || 'INR').toUpperCase();
      const cb = (b.currency || 'INR').toUpperCase();
      if (ca !== cb) return ca.localeCompare(cb);
      const aa = a.amountMinor ?? Number.NEGATIVE_INFINITY;
      const ab = b.amountMinor ?? Number.NEGATIVE_INFINITY;
      return ab - aa || a.id.localeCompare(b.id);
    });
  }
  if (mode === 'merchant_asc') {
    return copy.sort((a, b) => {
      const ma = (a.merchant || a.title).toLowerCase();
      const mb = (b.merchant || b.title).toLowerCase();
      return ma.localeCompare(mb) || a.id.localeCompare(b.id);
    });
  }
  return copy.sort((a, b) => (b.docDateUtc ?? b.createdAtUtc).localeCompare(a.docDateUtc ?? a.createdAtUtc) || a.id.localeCompare(b.id));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export function parseVaultQuery(rawQuery: string, refDate = new Date()): ParsedVaultQuery {
  let cleaned = rawQuery.trim();
  let inferredType: DocType | undefined;
  let afterDateUtc: string | undefined;
  let beforeDateUtc: string | undefined;
  let currencyFilter: { currency: string; amountMinor: number } | undefined;

  const curMatch = cleaned.match(/([₹$€£¥₩])\s*(\d+(?:[.,]\d+)?)/);
  if (curMatch) {
    const symMap: Record<string, string> = { '₹': 'INR', '$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₩': 'KRW' };
    const currency = symMap[curMatch[1]] ?? 'INR';
    const scale = currency === 'JPY' || currency === 'KRW' ? 1 : 100;
    const num = Number(curMatch[2].replace(/,/g, ''));
    if (Number.isFinite(num) && num > 0) {
      currencyFilter = { currency, amountMinor: Math.round(num * scale) };
      cleaned = cleaned.replace(curMatch[0], ' ').trim();
    }
  }

  for (const hint of TYPE_HINTS) {
    if (hint.regex.test(cleaned)) {
      inferredType = hint.type;
      break;
    }
  }

  const pastMonthsMatch = cleaned.match(/\b(?:last|past)\s+(\d{1,2})\s+months?\b/i);
  if (/\blast\s+week\b/i.test(cleaned)) {
    afterDateUtc = new Date(refDate.getTime() - 7 * 86_400_000).toISOString();
    cleaned = cleaned.replace(/\blast\s+week\b/gi, '');
  } else if (/\blast\s+month\b/i.test(cleaned)) {
    afterDateUtc = new Date(refDate.getTime() - 31 * 86_400_000).toISOString();
    cleaned = cleaned.replace(/\blast\s+month\b/gi, '');
  } else if (pastMonthsMatch) {
    const n = Math.min(24, Math.max(1, Number(pastMonthsMatch[1])));
    const d = new Date(refDate.getTime());
    d.setUTCMonth(d.getUTCMonth() - n);
    afterDateUtc = d.toISOString();
    cleaned = cleaned.replace(pastMonthsMatch[0], '');
  } else if (/\bthis\s+year\b/i.test(cleaned)) {
    afterDateUtc = `${refDate.getUTCFullYear()}-01-01T00:00:00.000Z`;
    cleaned = cleaned.replace(/\bthis\s+year\b/gi, '');
  } else {
    const parsedDates = chrono.parse(cleaned, refDate);
    if (parsedDates.length > 0) {
      if (/\b(?:before|until)\b/i.test(cleaned)) {
        beforeDateUtc = parsedDates[0].start.date().toISOString();
      } else {
        afterDateUtc = parsedDates[0].start.date().toISOString();
      }
      cleaned = cleaned.replace(parsedDates[0].text, '');
    }
  }

  const tokens = cleaned
    .toLowerCase()
    .split(/[^a-z0-9₹$€£¥₩]+/i)
    .filter((t) => t.length >= 2);

  const expandedSet = new Set<string>(tokens);
  for (const tok of tokens) {
    const syns = SYNONYMS[tok];
    if (syns) syns.forEach((s) => expandedSet.add(s));
  }

  return {
    tokens,
    expandedTokens: Array.from(expandedSet),
    inferredType,
    afterDateUtc,
    beforeDateUtc,
    currencyFilter,
  };
}

export function searchVaultDocuments(
  docs: DocumentRecord[],
  rawQuery: string,
  filterType: DocType | 'all' = 'all',
  queryEmbedding?: number[] | null,
  pinnedOnly = false
): Array<DocumentRecord & { semanticScore?: number }> {
  let active = docs.filter((d) => !d.deletedAtUtc);
  if (pinnedOnly) active = active.filter((d) => Boolean(d.pinned));
  const byFilter = filterType === 'all' ? active : active.filter((d) => d.docType === filterType);

  if (!rawQuery.trim()) {
    return [...byFilter].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return b.createdAtUtc.localeCompare(a.createdAtUtc);
    });
  }

  const parsed = parseVaultQuery(rawQuery);
  const scored: Array<{ doc: DocumentRecord; score: number; semanticScore?: number }> = [];

  for (const doc of byFilter) {
    if (parsed.afterDateUtc) {
      const docTime = doc.docDateUtc ?? doc.createdAtUtc;
      if (docTime < parsed.afterDateUtc) continue;
    }
    if (parsed.beforeDateUtc) {
      const docTime = doc.docDateUtc ?? doc.createdAtUtc;
      if (docTime > parsed.beforeDateUtc) continue;
    }

    const titleLow = doc.title.toLowerCase();
    const merchantLow = (doc.merchant ?? '').toLowerCase();
    const textLow = doc.rawText.toLowerCase();
    const tagsLow = (doc.tags ?? []).join(' ').toLowerCase();

    let lexicalScore = 0;
    if (parsed.inferredType && doc.docType === parsed.inferredType) lexicalScore += 4;
    if (parsed.currencyFilter && doc.currency.toUpperCase() === parsed.currencyFilter.currency && typeof doc.amountMinor === 'number') {
      const diff = Math.abs(doc.amountMinor - parsed.currencyFilter.amountMinor);
      if (diff === 0) lexicalScore += 18;
      else if (diff * 5 <= parsed.currencyFilter.amountMinor) lexicalScore += 8;
    }

    for (const tok of parsed.tokens) {
      if (titleLow.includes(tok)) lexicalScore += 10;
      if (merchantLow.includes(tok)) lexicalScore += 8;
      if (tagsLow.includes(tok)) lexicalScore += 6;
      if (textLow.includes(tok)) lexicalScore += 4;
    }
    for (const syn of parsed.expandedTokens) {
      if (parsed.tokens.includes(syn)) continue;
      if (titleLow.includes(syn)) lexicalScore += 4;
      if (textLow.includes(syn)) lexicalScore += 2;
    }
    if (parsed.tokens.length === 0 && (parsed.inferredType || parsed.afterDateUtc || parsed.beforeDateUtc)) lexicalScore += 1;

    let semanticSim: number | undefined;
    let neuralBoost = 0;
    if (queryEmbedding && doc.embedding && doc.embedding.length === queryEmbedding.length) {
      semanticSim = cosineSimilarity(queryEmbedding, doc.embedding);
      // Model-specific gate: web uses 384-d MiniLM embeddings (> 0.24 * 22), whereas
      // Kotlin's `VaultSearchEngine` uses 128-d signed feature hashing (>= 0.45f * 12.0).
      if (semanticSim > 0.24) neuralBoost = semanticSim * 22;
    }

    const total = lexicalScore + neuralBoost;
    if (total > 0) scored.push({ doc, score: total, semanticScore: semanticSim });
  }

  return scored
    .sort((a, b) => b.score - a.score || b.doc.createdAtUtc.localeCompare(a.doc.createdAtUtc))
    .map((x) => ({ ...x.doc, semanticScore: x.semanticScore }));
}
