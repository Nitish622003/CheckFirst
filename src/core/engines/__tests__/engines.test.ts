import { describe, expect, it } from 'vitest';
import { isPrivateOrBlockedHost } from '../../../../workers/edge-api/src/index';
import type { DocumentRecord } from '../../domain/types';
import { buildApkRiskReport, extractPermissionsFromApkBuffer } from '../apkInspector';
import { analyzeBillMath } from '../billMathEngine';
import { buildBloomFilterBytes, checkDomainInBloom, isKnownThreatDomain } from '../bloomThreatEngine';
import { analyzeFinePrint } from '../finePrintEngine';
import { classifyTextWithMl } from '../mlClassifier';
import { buildIcsContent, extractDeadlineHints } from '../radarEngine';
import { analyzeScamMessage } from '../scamEngine';
import { inspectUrlsXRay } from '../urlForensics';
import { cosineSimilarity, searchVaultDocuments } from '../vaultSearchEngine';

describe('CheckFirst Hybrid ML + Neural-Ready + Shield Engines', () => {
  it('flags phishing spoofing across deterministic rules + ML ensemble + Bloom feed + URL X-Ray tracker stripping', () => {
    const text =
      'URGENT: Your HDFC account will be blocked in 2 hrs. Update PAN at http://hdfc-kyc-verify.xyz/login?utm_source=sms&fbclid=123';
    const report = analyzeScamMessage(text, '2026.11.2', {
      scamSim: 0.62,
      trapSim: 0.14,
      legitSim: 0.12,
      topConcept: 'Matches social-engineering / credential-lure semantics',
    });

    expect(report.riskLevel).toBe('high');
    expect(report.ensemble.neuralActive).toBe(true);
    expect(report.ensemble.mlScore).toBeGreaterThan(50);
    expect(report.findings.some((f) => f.tag === 'SIGNED THREAT FEED')).toBe(true);
    expect(report.findings.some((f) => f.source === 'ml')).toBe(true);
    expect(report.findings.some((f) => f.source === 'neural')).toBe(true);
    expect(report.urlXRay[0]?.strippedTrackers).toContain('fbclid');
    expect(report.urlXRay[0]?.cleanUrl).not.toContain('utm_source');
  });

  it('matches threat domains via Bloom filter and blocks private/metadata SSRF hosts in Edge Worker', () => {
    const bloom = buildBloomFilterBytes(['evil-kyc-test.xyz', 'scam-bank.top'], 8192, 5);
    expect(checkDomainInBloom('evil-kyc-test.xyz', bloom, 8192, 5)).toBe(true);
    expect(checkDomainInBloom('google.com', bloom, 8192, 5)).toBe(false);
    expect(isKnownThreatDomain('sbi-yono-update.xyz')).toBe(true);

    expect(isPrivateOrBlockedHost('127.0.0.1')).toBe(true);
    expect(isPrivateOrBlockedHost('169.254.169.254')).toBe(true);
    expect(isPrivateOrBlockedHost('192.168.1.10')).toBe(true);
    expect(isPrivateOrBlockedHost('bit.ly')).toBe(false);
  });

  it('detects banking trojan permissions inside synthetic APK ZIP archives and builds high-risk verdict', async () => {
    // Build a minimal stored ZIP containing AndroidManifest.xml with READ_SMS & BIND_ACCESSIBILITY_SERVICE
    const nameBytes = new TextEncoder().encode('AndroidManifest.xml');
    const manifestBytes = new TextEncoder().encode(
      'app.fake.kyc\0android.permission.READ_SMS\0android.permission.BIND_ACCESSIBILITY_SERVICE'
    );
    const totalLen = 30 + nameBytes.length + manifestBytes.length;
    const buf = new ArrayBuffer(totalLen);
    const view = new DataView(buf);
    const out = new Uint8Array(buf);
    view.setUint32(0, 0x04034b50, true); // ZIP local file header
    view.setUint16(8, 0, true); // stored
    view.setUint32(18, manifestBytes.length, true); // compressed size
    view.setUint32(22, manifestBytes.length, true); // uncompressed size
    view.setUint16(26, nameBytes.length, true);
    out.set(nameBytes, 30);
    out.set(manifestBytes, 30 + nameBytes.length);

    const parsed = await extractPermissionsFromApkBuffer(buf);
    expect(parsed.isValidApkZip).toBe(true);
    expect(parsed.foundManifest).toBe(true);
    expect(parsed.permissions).toContain('android.permission.READ_SMS');

    const report = buildApkRiskReport('SBI_KYC_Update.apk', parsed.permissions);
    expect(report.riskLevel).toBe('high');
    expect(report.findings.some((f) => f.tag === 'OTP STEALER RISK')).toBe(true);
    expect(report.findings.some((f) => f.tag === 'REMOTE TAKEOVER')).toBe(true);
  });

  it('classifies phishing vs routine receipt accurately via Naive Bayes ML classifier', () => {
    const scamMl = classifyTextWithMl('urgent bank account suspended verify otp kyc link immediately');
    const legitMl = classifyTextWithMl('your amazon order has been delivered thank you');
    expect(scamMl.predicted).toBe('scam');
    expect(scamMl.scamRiskScore).toBeGreaterThan(70);
    expect(legitMl.scamRiskScore).toBeLessThan(35);
  });

  it('audits bill math in exact integer minor units and exposes interactive line items', () => {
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
    expect(report.mathSummary?.items.some((i) => i.isFee)).toBe(true);
  });

  it('detects fine-print traps + extracts trial deadlines + builds valid ICS', () => {
    const report = analyzeFinePrint(
      '14-day free trial. Membership will automatically renew unless cancelled 30 days prior. Early termination fee applies.'
    );
    expect(report.riskLevel).toBe('high');
    expect(report.findings.some((f) => f.tag === 'AUTO-RENEW TRAP')).toBe(true);
    expect(report.deadlineHints.some((h) => h.deadlineType === 'trial')).toBe(true);

    const hints = extractDeadlineHints('Amazon Order Total ₹24,990. 10-day return window. 1 year warranty.');
    expect(hints.some((h) => h.deadlineType === 'return')).toBe(true);

    const ics = buildIcsContent({
      id: '01JTESTID',
      schemaVersion: 2,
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
  });

  it('ranks Vault documents using hybrid lexical + neural vector similarity and respects URL inspection', () => {
    const docs: DocumentRecord[] = [
      {
        id: '1',
        schemaVersion: 2,
        docType: 'ticket',
        title: 'IRCTC Express',
        merchant: 'IRCTC',
        rawText: 'PNR 4829104821 Coach C4 New Delhi to Jaipur',
        embedding: [0.9, 0.1, 0.0],
        currency: 'INR',
        createdAtUtc: '2026-11-20T00:00:00.000Z',
        updatedAtUtc: '2026-11-20T00:00:00.000Z',
      },
      {
        id: '2',
        schemaVersion: 2,
        docType: 'bill',
        title: 'Tata Power',
        merchant: 'Tata Power',
        rawText: 'Monthly electricity invoice paid',
        embedding: [0.05, 0.95, 0.0],
        currency: 'INR',
        createdAtUtc: '2026-11-22T00:00:00.000Z',
        updatedAtUtc: '2026-11-22T00:00:00.000Z',
      },
    ];
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBe(1);
    const semanticMatch = searchVaultDocuments(docs, 'power usage', 'all', [0.05, 0.95, 0.0]);
    expect(semanticMatch[0]?.id).toBe('2');

    const xray = inspectUrlsXRay('https://example.com/item?utm_source=x&fbclid=y');
    expect(xray[0]?.cleanUrl).toBe('https://example.com/item');
  });
});
