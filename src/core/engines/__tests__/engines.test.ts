import { describe, expect, it } from 'vitest';
import type { DocumentRecord } from '../../domain/types';
import { analyzeBillMath } from '../billMathEngine';
import { analyzeFinePrint } from '../finePrintEngine';
import { buildIcsContent, extractDeadlineHints } from '../radarEngine';
import { analyzeScamMessage } from '../scamEngine';
import { searchVaultDocuments } from '../vaultSearchEngine';

describe('Zero-LLM Core Engines', () => {
  it('flags phishing domain spoofing and urgency panic traps', () => {
    const report = analyzeScamMessage(
      'URGENT: Your HDFC account will be blocked in 2 hrs. Update PAN at http://hdfc-kyc-verify.xyz/login'
    );
    expect(report.riskLevel).toBe('high');
    expect(report.findings.some((f) => f.tag === 'FAKE BRAND DOMAIN' || f.tag === 'DOMAIN MISMATCH')).toBe(true);
    expect(report.findings.some((f) => f.tag === 'PANIC TRAP')).toBe(true);
  });

  it('audits bill math in exact integer minor units and catches duplicates + overcharges', () => {
    const report = analyzeBillMath(
      [
        'Paneer Tikka  420',
        'Butter Naan x2  240',
        'Butter Naan x2  240',
        'Service Charge  100',
        'GST 5%  50',
        'Grand Total  1350',
      ].join('\n')
    );
    expect(report.riskLevel).toBe('high');
    expect(report.mathSummary?.expectedTotalMinor).toBe(105000);
    expect(report.mathSummary?.printedTotalMinor).toBe(135000);
    expect(report.mathSummary?.discrepancyMinor).toBe(30000);
    expect(report.findings.some((f) => f.tag === 'DUPLICATE LINE')).toBe(true);
  });

  it('detects fine-print auto-renewal, lock-in, and deposit traps and extracts deadlines', () => {
    const report = analyzeFinePrint(
      '14-day free trial. Membership will automatically renew unless cancelled 30 days prior. Subject to an early termination fee.'
    );
    expect(report.riskLevel).toBe('high');
    expect(report.findings.some((f) => f.tag === 'AUTO-RENEW TRAP')).toBe(true);
    expect(report.findings.some((f) => f.tag === 'LOCK-IN / EXIT FEE')).toBe(true);
    expect(report.deadlineHints.some((h) => h.deadlineType === 'trial')).toBe(true);
  });

  it('extracts warranty and return hints and generates valid ICS calendar reminders', () => {
    const ref = new Date('2026-11-01T10:00:00Z');
    const hints = extractDeadlineHints('Amazon Order Total ₹24,990. 10-day return window. 1 year warranty.', ref);
    expect(hints.some((h) => h.deadlineType === 'return')).toBe(true);
    expect(hints.some((h) => h.deadlineType === 'warranty')).toBe(true);

    const ics = buildIcsContent({
      id: '01JTESTID',
      schemaVersion: 1,
      deadlineType: 'trial',
      title: 'Adobe Trial',
      merchant: 'Adobe',
      currency: 'INR',
      billingCycle: 'monthly',
      dueAtUtc: '2026-11-15T00:00:00.000Z',
      remindOffsetsSec: [-172800],
      status: 'active',
      createdAtUtc: '2026-11-01T00:00:00.000Z',
      updatedAtUtc: '2026-11-01T00:00:00.000Z',
    });
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('TRIGGER:-P2D');
  });

  it('searches vault documents using natural synonyms and type hints', () => {
    const docs: DocumentRecord[] = [
      {
        id: '1',
        schemaVersion: 1,
        docType: 'ticket',
        title: 'IRCTC Express',
        merchant: 'IRCTC',
        rawText: 'PNR 4829104821 Coach C4 New Delhi to Jaipur',
        currency: 'INR',
        createdAtUtc: '2026-11-20T00:00:00.000Z',
        updatedAtUtc: '2026-11-20T00:00:00.000Z',
      },
      {
        id: '2',
        schemaVersion: 1,
        docType: 'bill',
        title: 'Tata Power',
        merchant: 'Tata Power',
        rawText: 'Monthly electricity invoice paid',
        currency: 'INR',
        createdAtUtc: '2026-11-22T00:00:00.000Z',
        updatedAtUtc: '2026-11-22T00:00:00.000Z',
      },
    ];
    const resTrain = searchVaultDocuments(docs, 'train ticket');
    expect(resTrain[0]?.id).toBe('1');
    const resBill = searchVaultDocuments(docs, 'electricity bill');
    expect(resBill[0]?.id).toBe('2');
  });
});
