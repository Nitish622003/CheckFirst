import type { AnalysisReport, BillMathSummary, FindingItem, MathLineItem, RiskLevel } from '../domain/types';
import { detectCurrencySymbol, formatMinorCurrency, newId, nowUtc, parseAmountToMinor } from '../utils/ids';

const MAX_LINES = 250;

const TOTAL_KEYWORD = /\b(?:grand\s*total|net\s*(?:total|payable|amount)|total\s*(?:payable|due|amount)?|amount\s*payable|balance\s*due)\b/i;
const SUBTOTAL_KEYWORD = /\b(?:sub\s*-?\s*total|item\s*total)\b/i;
const TAX_KEYWORD = /\b(?:gst|cgst|sgst|igst|vat|sales\s*tax|tax)\b/i;
const FEE_KEYWORD = /\b(?:service\s*charge|convenience\s*fee|platform\s*fee|admin\s*fee|handling\s*fee|packaging(?:\s*charge)?|late\s*fee|surcharge|delivery\s*fee)\b/i;
const DISCOUNT_KEYWORD = /\b(?:discount|coupon|promo|less|savings|offer)\b/i;

function extractTrailingAmount(line: string): { label: string; amountMinor: number; qty: number } | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 160) return null;

  const amtMatch = trimmed.match(/(-?\s*[₹$€£]?\s*\d[\d,]*(?:\.\d{1,2})?)\s*$/);
  if (!amtMatch) return null;

  const rawAmt = amtMatch[1].replace(/\s+/g, '');
  const isNeg = rawAmt.startsWith('-');
  const unsigned = isNeg ? rawAmt.slice(1) : rawAmt;
  const parsed = parseAmountToMinor(unsigned);
  if (parsed === null || parsed === 0) return null;

  const labelPart = trimmed.slice(0, amtMatch.index).replace(/[-:.\s]+$/, '').trim();
  if (!labelPart) return null;

  // Detect qty like "2 x Burger" or "Butter Naan x2"
  let qty = 1;
  const qtyFront = labelPart.match(/^(\d{1,3})\s*[x×]\s+(.+)$/i);
  const qtyBack = labelPart.match(/^(.+?)\s+[x×]\s*(\d{1,3})$/i);
  let cleanLabel = labelPart;
  if (qtyFront) {
    qty = Math.max(1, Number(qtyFront[1]));
    cleanLabel = qtyFront[2].trim();
  } else if (qtyBack) {
    qty = Math.max(1, Number(qtyBack[2]));
    cleanLabel = qtyBack[1].trim();
  }

  return {
    label: cleanLabel,
    amountMinor: isNeg ? -parsed : parsed,
    qty,
  };
}

export function analyzeBillMath(rawText: string, rulepackVersion = '2026.11.1'): AnalysisReport {
  const currency = detectCurrencySymbol(rawText);
  const lines = rawText.split(/\r?\n/).slice(0, MAX_LINES);
  const findings: FindingItem[] = [];

  const items: MathLineItem[] = [];
  let taxMinor = 0;
  let feesMinor = 0;
  let discountMinor = 0;
  let printedSubtotalMinor: number | null = null;
  let printedTotalMinor: number | null = null;

  for (const line of lines) {
    const parsed = extractTrailingAmount(line);
    if (!parsed) continue;
    const { label, amountMinor, qty } = parsed;

    if (TOTAL_KEYWORD.test(label) && !SUBTOTAL_KEYWORD.test(label)) {
      printedTotalMinor = Math.abs(amountMinor);
      continue;
    }
    if (SUBTOTAL_KEYWORD.test(label)) {
      printedSubtotalMinor = Math.abs(amountMinor);
      continue;
    }
    if (DISCOUNT_KEYWORD.test(label) || amountMinor < 0) {
      discountMinor += Math.abs(amountMinor);
      continue;
    }
    if (TAX_KEYWORD.test(label)) {
      taxMinor += amountMinor;
      continue;
    }
    if (FEE_KEYWORD.test(label)) {
      feesMinor += amountMinor;
      const isOptionalService = /service\s*charge/i.test(label);
      findings.push({
        tag: isOptionalService ? 'OPTIONAL FEE' : 'EXTRA FEE',
        severity: 'warn',
        title: `${label} (${formatMinorCurrency(amountMinor, currency)}) added`,
        detail: isOptionalService
          ? 'Restaurant service charges are optional in many regions—check if you meant to pay both service charge and tip.'
          : 'Extra surcharge/convenience fee spotted on this bill.',
        excerpt: line.trim(),
      });
      continue;
    }

    items.push({
      label,
      qty,
      unitMinor: Math.round(amountMinor / qty),
      totalMinor: amountMinor,
    });
  }

  const computedItemsSubtotal = items.reduce((sum, it) => sum + it.totalMinor, 0);
  const effectiveSubtotal = items.length > 0 ? computedItemsSubtotal : printedSubtotalMinor ?? 0;
  const expectedTotalMinor = Math.max(0, effectiveSubtotal + taxMinor + feesMinor - discountMinor);

  // Check duplicate items
  const seen = new Map<string, number>();
  for (const item of items) {
    const key = `${item.label.toLowerCase()}::${item.totalMinor}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  for (const [key, count] of seen.entries()) {
    if (count > 1) {
      const [label, minorStr] = key.split('::');
      findings.push({
        tag: 'DUPLICATE LINE',
        severity: 'warn',
        title: `"${label}" (${formatMinorCurrency(Number(minorStr), currency)}) appears ${count} times`,
        detail: 'Check whether you ordered this twice or it was billed twice by mistake.',
      });
    }
  }

  // Check subtotal discrepancy if both exist
  if (items.length > 0 && printedSubtotalMinor !== null && printedSubtotalMinor !== computedItemsSubtotal) {
    const diff = printedSubtotalMinor - computedItemsSubtotal;
    findings.push({
      tag: 'SUBTOTAL OFF',
      severity: 'high',
      title: `Printed subtotal (${formatMinorCurrency(printedSubtotalMinor, currency)}) doesn't match item sum (${formatMinorCurrency(computedItemsSubtotal, currency)})`,
      detail: `Difference of ${formatMinorCurrency(Math.abs(diff), currency)} detected before taxes.`,
    });
  }

  // Check tax sanity
  if (effectiveSubtotal > 0 && taxMinor > 0) {
    const taxPct = (taxMinor / effectiveSubtotal) * 100;
    if (taxPct > 28) {
      findings.push({
        tag: 'HIGH TAX %',
        severity: 'warn',
        title: `Effective tax looks unusually high (${taxPct.toFixed(1)}%)`,
        detail: 'Verify whether taxes were applied twice or calculated on top of extra fees.',
      });
    }
  }

  let discrepancyMinor: number | null = null;
  if (printedTotalMinor !== null) {
    discrepancyMinor = printedTotalMinor - expectedTotalMinor;
    if (Math.abs(discrepancyMinor) > 100) {
      const over = discrepancyMinor > 0;
      findings.unshift({
        tag: over ? 'OVERCHARGE' : 'MATH MISMATCH',
        severity: over ? 'high' : 'warn',
        title: `Bill total is ${formatMinorCurrency(Math.abs(discrepancyMinor), currency)} ${over ? 'higher' : 'lower'} than itemized math`,
        detail: `Printed ${formatMinorCurrency(printedTotalMinor, currency)} vs calculated ${formatMinorCurrency(expectedTotalMinor, currency)}.`,
      });
    }
  }

  const mathSummary: BillMathSummary = {
    currency,
    itemsSubtotalMinor: effectiveSubtotal,
    taxMinor,
    feesMinor,
    discountMinor,
    expectedTotalMinor,
    printedTotalMinor,
    discrepancyMinor,
    items,
  };

  const hasHigh = findings.some((f) => f.severity === 'high');
  const hasWarn = findings.some((f) => f.severity === 'warn');
  const riskLevel: RiskLevel = hasHigh ? 'high' : hasWarn ? 'warn' : 'low';

  if (findings.length === 0) {
    findings.push({
      tag: items.length > 0 ? 'MATH VERIFIED' : 'NEED CLEARER LINES',
      severity: 'low',
      title:
        items.length > 0
          ? `All ${items.length} line items add up cleanly`
          : 'Not enough itemized price lines found to verify sum',
      detail:
        items.length > 0
          ? `Calculated total matches ${formatMinorCurrency(expectedTotalMinor, currency)} with no extra fees.`
          : 'Try pasting lines formatted like "Item Name  240" or scanning a clearer crop of the bill.',
    });
  }

  const headline =
    riskLevel === 'high' && discrepancyMinor
      ? `Check Before Paying — ${formatMinorCurrency(Math.abs(discrepancyMinor), currency)} Math Mismatch`
      : riskLevel === 'warn'
        ? `Caution — ${findings.length} Bill Note${findings.length > 1 ? 's' : ''} Found`
        : items.length > 0
          ? 'Bill Math Verified — Looks Fair'
          : 'Add Item Lines for Full Verification';

  const suggestedReply =
    riskLevel !== 'low'
      ? `Hi, could you please review this bill? My itemized sum comes to ${formatMinorCurrency(expectedTotalMinor, currency)}${feesMinor > 0 ? ` (including ${formatMinorCurrency(feesMinor, currency)} in extra fees)` : ''}, whereas the total shows ${printedTotalMinor !== null ? formatMinorCurrency(printedTotalMinor, currency) : 'a different amount'}.`
      : undefined;

  return {
    id: newId(),
    kind: 'bill_math',
    riskLevel,
    score: riskLevel === 'high' ? 80 : riskLevel === 'warn' ? 45 : 5,
    headline,
    summary:
      printedTotalMinor !== null
        ? `Printed total: ${formatMinorCurrency(printedTotalMinor, currency)} • Calculated: ${formatMinorCurrency(expectedTotalMinor, currency)}`
        : `Calculated from ${items.length} detected item line${items.length === 1 ? '' : 's'}.`,
    findings,
    mathSummary,
    suggestedReply,
    deadlineHints: [],
    rulepackVersion,
    analyzedAtUtc: nowUtc(),
  };
}
