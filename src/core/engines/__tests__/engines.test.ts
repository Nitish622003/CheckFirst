import { describe, expect, it } from 'vitest';
import { LocalVaultAdapter } from '../../../adapters/free/localVaultAdapter';
import { buildVaultCsv } from '../claimBundleEngine';
import { parseVaultQuery, sortVaultDocuments } from '../vaultSearchEngine';
import { isSafeFeedUrl, readResponseTextBounded, syncLocalThreatFeed } from '../../../adapters/cloud/edgeThreatClient';
import { FEED_MAX_AGE_MS, FEED_MAX_FUTURE_MS, feedRejectionReason } from '../bloomThreatEngine';
import { GmailAutoSyncAdapter, decodeBase64UrlUtf8, parseGmailApiPayloadToText } from '../../../adapters/cloud/gmailAutoSyncAdapter';
import type { CheckHistoryRecord, DeadlineRecord, DocumentRecord, NeuralStatus } from '../../domain/types';
import type { INotifier, IVaultStore } from '../../ports/interfaces';
import {
  decryptBackupPackage,
  decryptTextEnvelope,
  deriveDeterministicSyncKey,
  encryptTextEnvelope,
  hashSecretPbkdf2,
  isEncryptedEnvelope,
  verifySecretPbkdf2,
} from '../../utils/vaultBackupCrypto';
import { isPrivateOrBlockedHost } from '../../../../workers/edge-api/src/index';
import {
  buildBillDisputeDraft,
  buildBillSplitShareText,
  buildCareShareText,
  buildDeadlineActionDraft,
} from '../actionDraftEngine';
import {
  formatCleanDeadlineTitle,
  formatCleanMerchant,
  formatDocTypeLabel,
  formatShortDate,
  resolveCleanDocTitle,
  truncateAtWord,
} from '../../utils/ids';
import { splitStructuredLines } from '../../../ui/components/StructuredText';
import { detectVaultAnomalies } from '../anomalyEngine';
import {
  buildAttemptFailureMessage,
  formatCooldownDuration,
  getRateLimitState,
  recordFailedAttempt,
  resetRateLimit,
} from '../../utils/authRateLimiter';
import { buildApkRiskReport, extractPermissionsFromApkBuffer } from '../apkInspector';
import { buildAutoDeadlines, buildAutoVaultDocument, hasMatchingDocument, shouldAutoFileAnalysis } from '../autoFilingEngine';
import { analyzeBillMath } from '../billMathEngine';
import { buildBloomFilterBytes, checkDomainInBloom, isKnownThreatDomain, loadVerifiedBloomFeed } from '../bloomThreatEngine';
import {
  addUserTrustRule,
  clearUserTrustLists,
  getEffectiveBlockedDomains,
  getUserTrustLists,
  normalizeTrustRuleKey,
  removeUserTrustRule,
} from '../userTrustList';
import { analyzeCareDocument } from '../careEngine';
import { buildPrintableClaimHtml, computeBundleSummary, exportSelectedVaultBak } from '../claimBundleEngine';
import { analyzeFinePrint } from '../finePrintEngine';
import { classifyTextWithMl } from '../mlClassifier';
import { inspectDecodedQrPayload } from '../qrGuard';
import { buildIcsContent, extractDeadlineHints } from '../radarEngine';
import { analyzeScamMessage } from '../scamEngine';
import { computeSpendPulse } from '../spendPulseEngine';
import { DeterministicAnalyzer, detectCheckKind } from '../unifiedAnalyzer';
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

  it('auto-files bills/tickets/trials with deduplication while excluding phishing lures from Vault', () => {
    const analyzer = new DeterministicAnalyzer();
    const ticketText = 'IRCTC PNR 641-9920144 Vande Bharat Express Coach C2 Seat 18 Total ₹1,575';
    const ticketReport = analyzer.analyze(ticketText);
    const ticketDecision = shouldAutoFileAnalysis(ticketText, ticketReport);
    expect(ticketDecision.shouldSaveDocument).toBe(true);
    expect(ticketDecision.docType).toBe('ticket');

    const doc = buildAutoVaultDocument({ text: ticketText, report: ticketReport, decision: ticketDecision, sourceTag: 'auto:1' });
    expect(hasMatchingDocument([doc], ticketText, 'auto:1')).toBe(true);

    const scamText = 'URGENT: Your SBI KYC is blocked! Verify immediately at http://sbi-yono-update.xyz';
    const scamReport = analyzer.analyze(scamText, 'scam');
    expect(shouldAutoFileAnalysis(scamText, scamReport).shouldSaveDocument).toBe(false);

    const trialText = 'Notion Plus 14-day free trial. Renews monthly unless cancelled.';
    const trialReport = analyzer.analyze(trialText, 'fine_print');
    const created1 = buildAutoDeadlines(trialReport, undefined, [], trialText);
    const created2 = buildAutoDeadlines(trialReport, undefined, created1, trialText);
    expect(created1.length).toBeGreaterThan(0);
    expect(created2.length).toBe(0);
  });

  it('decodes Gmail payloads and auto-syncs sample receipts + trials cleanly with zero duplicates', async () => {
    const encoded = 'VEVTVF9SRUNFSVBU'; // TEST_RECEIPT
    expect(decodeBase64UrlUtf8(encoded)).toBe('TEST_RECEIPT');

    const parsed = parseGmailApiPayloadToText({
      id: 'msg-42',
      payload: {
        headers: [
          { name: 'From', value: 'billing@example.com' },
          { name: 'Subject', value: 'Invoice #991' },
        ],
        mimeType: 'text/plain',
        body: { data: encoded },
      },
    });
    expect(parsed.sourceTag).toBe('gmail:msg-42');
    expect(parsed.combinedText).toContain('Invoice #991');

    const storedDocs: DocumentRecord[] = [];
    const storedDeadlines: DeadlineRecord[] = [];
    const storedHist: CheckHistoryRecord[] = [];
    const mockVault: IVaultStore = {
      init: async () => {},
      listDocuments: async () => storedDocs,
      saveDocument: async (d) => { storedDocs.push(d); },
      togglePinDocument: async () => {},
      deleteDocument: async () => {},
      clearDocuments: async () => [],
      listDeadlines: async () => storedDeadlines,
      saveDeadline: async (dl) => { storedDeadlines.push(dl); },
      updateDeadlineStatus: async () => {},
      deleteDeadline: async () => {},
      clearDeadlines: async () => [],
      listCheckHistory: async () => storedHist,
      saveCheckHistory: async (h) => { storedHist.push(h); },
      deleteCheckHistory: async () => {},
      clearCheckHistory: async () => [],
      restoreDeleted: async () => {},
      getPreference: async () => null,
      setPreference: async () => {},
      exportRawSnapshot: async () => ({ documents: storedDocs, deadlines: storedDeadlines, checkHistory: storedHist }),
      importRawSnapshot: async () => 0,
    };
    const mockNeural = {
      getStatus: (): NeuralStatus => ({ state: 'idle', progressPct: 0, detail: 'Idle', modelName: 'test-model' }),
      subscribe: () => () => {},
      warmUp: async () => false,
      embed: async () => null,
      scoreSemantics: async () => null,
    };
    const mockNotifier: INotifier = {
      channel: 'test',
      downloadIcs: () => {},
      requestLocalNotificationPermission: async () => false,
      scheduleLocalPreview: async () => false,
    };

    const gmail = new GmailAutoSyncAdapter();
    const first = await gmail.syncPurchasesToVault({
      vault: mockVault,
      analyzer: new DeterministicAnalyzer(),
      neural: mockNeural,
      notifier: mockNotifier,
      useSampleFallback: true,
    });
    expect(first.mode).toBe('sample-inbox');
    expect(first.importedDocs).toBe(3);
    expect(first.importedDeadlines).toBeGreaterThanOrEqual(2);

    const second = await gmail.syncPurchasesToVault({
      vault: mockVault,
      analyzer: new DeterministicAnalyzer(),
      neural: mockNeural,
      notifier: mockNotifier,
      useSampleFallback: true,
    });
    expect(second.importedDocs).toBe(0);
    expect(second.skippedDuplicates).toBe(3);
  });

  it('blocks advanced SSRF host bypasses (IPv6-mapped, CGNAT, hex/int IPv4, nip.io) while permitting public domains', () => {
    expect(isPrivateOrBlockedHost('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrBlockedHost('::ffff:7f00:1')).toBe(true);
    expect(isPrivateOrBlockedHost('100.64.0.1')).toBe(true);
    expect(isPrivateOrBlockedHost('2130706433')).toBe(true);
    expect(isPrivateOrBlockedHost('0x7f000001')).toBe(true);
    expect(isPrivateOrBlockedHost('127.0.0.1.nip.io')).toBe(true);
    expect(isPrivateOrBlockedHost('metadata.google.internal')).toBe(true);
    expect(isPrivateOrBlockedHost('hdfcbank.com')).toBe(false);
    expect(isPrivateOrBlockedHost('amazon.in')).toBe(false);
  });

  it('detects @ authority spoofing, homoglyph/Damerau typosquats, and upi:// or intent:// traps', () => {
    const authSpoof = inspectUrlsXRay('Verify card at https://hdfcbank.com@evil-login.net/kyc?utm_source=wa');
    expect(authSpoof[0]?.hasAuthoritySpoof).toBe(true);
    expect(authSpoof[0]?.cleanUrl).not.toContain('hdfcbank.com@');
    expect(authSpoof[0]?.risk).toBe('high');

    const typosquat = inspectUrlsXRay('Claim prize on https://arnazon.in/win and https://hdfcbnak.com/login');
    expect(typosquat.some((u) => u.spoofedBrand === 'Amazon')).toBe(true);
    expect(typosquat.some((u) => u.spoofedBrand === 'HDFC Bank')).toBe(true);

    const upiTrap = analyzeScamMessage('Approve collect request upi://pay?pa=refund@okaxis&am=4999&mode=collect to claim cashback');
    expect(upiTrap.riskLevel).toBe('high');
    expect(upiTrap.findings.some((f) => f.tag === 'UPI DEBIT TRAP')).toBe(true);
  });

  it('flags embedded APK droppers, ZIP-bomb headers, and unverified clone signers', async () => {
    // Build synthetic local ZIP file header for "assets/stage2.dex" with extreme comp/uncomp ratio
    const entryName = new TextEncoder().encode('assets/stage2.dex');
    const header = new Uint8Array(30 + entryName.length + 10);
    const dv = new DataView(header.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(8, 8, true); // deflate
    dv.setUint32(18, 10, true); // compSize
    dv.setUint32(22, 50_000, true); // uncompSize -> ratio 5000x
    dv.setUint16(26, entryName.length, true);
    header.set(entryName, 30);

    const parsed = await extractPermissionsFromApkBuffer(header.buffer);
    expect(parsed.isValidApkZip).toBe(true);
    expect(parsed.hasEmbeddedApk).toBe(true);
    expect(parsed.zipBombFlag).toBe(true);

    const rep = buildApkRiskReport('whatsapp_patch.apk', [], '2026.11.2', {
      packageName: 'com.whatsapp',
      signerSha256: 'deadbeef001122334455',
      hasEmbeddedApk: parsed.hasEmbeddedApk,
      zipBombFlag: parsed.zipBombFlag,
    });
    expect(rep.riskLevel).toBe('high');
    expect(rep.findings.some((f) => f.tag === 'HIDDEN DROPPER PAYLOAD')).toBe(true);
    expect(rep.findings.some((f) => f.tag === 'MALFORMED ZIP / BOMB')).toBe(true);
    expect(rep.findings.some((f) => f.tag === 'CLONE / UNVERIFIED SIGNER')).toBe(true);
  });

  it('fails closed on missing threat-feed Ed25519 key or out-of-bounds Bloom parameters', async () => {
    const res = await syncLocalThreatFeed('');
    expect(res.loaded).toBe(false);
    expect(res.verified).toBe(false);

    expect(() =>
      loadVerifiedBloomFeed({
        schemaVersion: 1,
        generatedAtUtc: new Date().toISOString(),
        sourceCount: 1,
        domainCount: 1,
        bitCount: 99_999_999,
        hashCount: 5,
        bloomBase64: 'AAAA',
        algorithm: 'Ed25519',
        signatureB64: 'AAAA',
      })
    ).toThrow('Rejected malformed Bloom threat feed bounds.');
  });

  it('seals E2EE envelopes with AES-256-GCM and hashes secrets with salted 210k PBKDF2-SHA256', async () => {
    const h1 = await hashSecretPbkdf2('948271');
    const h2 = await hashSecretPbkdf2('948271');
    expect(h1.startsWith('pbkdf2_v2:')).toBe(true);
    expect(h1).not.toBe(h2); // Unique random salts
    expect(await verifySecretPbkdf2('948271', h1)).toBe(true);
    expect(await verifySecretPbkdf2('000000', h1)).toBe(false);

    const key = await deriveDeterministicSyncKey('strong-vault-passphrase', 'user-123');
    const wrongKey = await deriveDeterministicSyncKey('wrong-passphrase', 'user-123');
    const sealed = await encryptTextEnvelope('HDFC Rent Receipt ₹22,000', key);
    expect(isEncryptedEnvelope(sealed)).toBe(true);
    expect(sealed).not.toContain('HDFC');
    expect(await decryptTextEnvelope(sealed, key)).toBe('HDFC Rent Receipt ₹22,000');
    await expect(decryptTextEnvelope(sealed, wrongKey)).rejects.toThrow();
  });

  it('inspects UPI collect/mandate, spoofed URL, and open Wi-Fi QR payloads offline', () => {
    const trap = inspectDecodedQrPayload(
      'upi://mandate?pa=cashback-claim@ybl&pn=Refund%20Desk&am=4999.00&tn=Verify%20KYC%20Refund'
    );
    expect(trap.kind).toBe('upi_mandate');
    expect(trap.riskLevel).toBe('high');
    expect(trap.upiDetails?.payeeVpa).toBe('cashback-claim@ybl');
    expect(trap.upiDetails?.isCollectOrMandate).toBe(true);

    const urlQr = inspectDecodedQrPayload('https://hdfcbank.com@evil-login.xyz/kyc');
    expect(urlQr.kind).toBe('url');
    expect(urlQr.riskLevel).toBe('high');

    const wifiQr = inspectDecodedQrPayload('WIFI:S:Airport_Free_WiFi;T:nopass;P:;;');
    expect(wifiQr.kind).toBe('wifi');
    expect(wifiQr.riskLevel).toBe('warn');
    expect(wifiQr.wifiDetails?.ssid).toBe('Airport_Free_WiFi');
  });

  it('detects 7-day duplicate charges and >=12% price hikes across Vault history', () => {
    const now = Date.parse('2026-11-29T10:00:00.000Z');
    const twoDaysAgo = Date.parse('2026-11-27T10:00:00.000Z');
    const thirtyDaysAgo = Date.parse('2026-10-28T10:00:00.000Z');

    const docs: DocumentRecord[] = [
      {
        id: 'doc-bistro-1',
        schemaVersion: 2,
        docType: 'bill',
        title: 'Spice Garden Bistro Receipt #401',
        merchant: 'Spice Garden Bistro',
        rawText: 'Spice Garden Bistro\nOrder #401\nGrand Total ₹1,490',
        amountMinor: 149_000,
        currency: 'INR',
        docDateUtc: new Date(twoDaysAgo).toISOString(),
        createdAtUtc: new Date(twoDaysAgo).toISOString(),
        updatedAtUtc: new Date(twoDaysAgo).toISOString(),
      },
      {
        id: 'doc-net-1',
        schemaVersion: 2,
        docType: 'bill',
        title: 'Act Fibernet Monthly Plan',
        merchant: 'Act Fibernet',
        rawText: 'Act Fibernet Invoice Sept\nTotal ₹1,099',
        amountMinor: 109_900,
        currency: 'INR',
        docDateUtc: new Date(thirtyDaysAgo).toISOString(),
        createdAtUtc: new Date(thirtyDaysAgo).toISOString(),
        updatedAtUtc: new Date(thirtyDaysAgo).toISOString(),
      },
    ];

    const dupAlerts = detectVaultAnomalies({
      candidateText: 'Spice Garden Bistro\nOrder #402\nGrand Total ₹1,490',
      existingDocs: docs,
      referenceDateMs: now,
    });
    expect(dupAlerts.some((a) => a.kind === 'duplicate_charge' && a.severity === 'high')).toBe(true);

    // Same exact raw text should NOT self-flag
    const selfCheck = detectVaultAnomalies({
      candidateText: docs[0].rawText,
      existingDocs: docs,
      referenceDateMs: now,
    });
    expect(selfCheck).toHaveLength(0);

    const hikeAlerts = detectVaultAnomalies({
      candidateText: 'Act Fibernet Monthly Plan\nInvoice Nov\nTotal ₹1,399',
      existingDocs: docs,
      referenceDateMs: now,
    });
    expect(hikeAlerts.some((a) => a.kind === 'price_hike' && (a.deltaPct ?? 0) >= 27)).toBe(true);
  });

  it('catches AnyDesk remote-access lures and TRAI / fake bank mobile helplines', () => {
    const anydesk = analyzeScamMessage(
      'Customer Care: Download AnyDesk QuickSupport and tell the executive your 9 digit code for KYC refund.'
    );
    expect(anydesk.riskLevel).toBe('high');
    expect(anydesk.findings.some((f) => f.tag === 'REMOTE ACCESS TRAP')).toBe(true);

    const trai = analyzeScamMessage(
      'TRAI Notice: Your mobile & Aadhaar will be disconnected in 2 hrs due to illegal parcel. Join Skype video call for CBI verification or Digital Arrest warrant.'
    );
    expect(trai.riskLevel).toBe('high');
    expect(trai.findings.some((f) => f.tag === 'FAKE HELPLINE / SCAM CALL')).toBe(true);

    const bankMobile = analyzeScamMessage(
      'HDFC Bank refund desk: Call customer care immediately on +91 9876543210.'
    );
    expect(bankMobile.riskLevel).toBe('high');
    expect(bankMobile.findings.some((f) => f.tag === 'FAKE HELPLINE / SCAM CALL' || f.tag === 'FAKE SUPPORT NUMBER')).toBe(true);
  });

  it('generates crisp dispute, bill-split, and deadline cancellation drafts + XSS-safe Claim bundles', async () => {
    const billText = ['Bistro Hub', 'Pasta  400', 'Service Charge 10%  40', 'Grand Total  520'].join('\n');
    const billRep = analyzeBillMath(billText);
    const dispute = buildBillDisputeDraft({
      report: billRep,
      fairTotalMinor: 40_000,
      merchantHint: 'Bistro Hub',
    });
    expect(dispute).toContain('Bistro Hub');
    expect(dispute).toContain('₹400');
    expect(dispute).toContain('₹520');

    const split = buildBillSplitShareText({
      title: 'Bistro Hub',
      items: billRep.mathSummary?.items ?? [],
      taxMinor: 0,
      discountMinor: 0,
      fairTotalMinor: 40_000,
      splitWays: 2,
      perPersonMinor: 20_000,
      currency: 'INR',
    });
    expect(split).toContain('Split 2 ways: ₹200 / person');

    const cancelDraft = buildDeadlineActionDraft({
      id: 'dl-1',
      schemaVersion: 2,
      deadlineType: 'trial',
      title: 'Adobe CC Trial',
      merchant: 'Adobe',
      amountMinor: 167_500,
      currency: 'INR',
      billingCycle: 'monthly',
      dueAtUtc: '2026-12-01T00:00:00.000Z',
      remindOffsetsSec: [-86400],
      status: 'active',
      createdAtUtc: '2026-11-28T00:00:00.000Z',
      updatedAtUtc: '2026-11-28T00:00:00.000Z',
    });
    expect(cancelDraft).toContain('Cancel Free Trial');
    expect(cancelDraft).toContain('₹1,675');

    const bundleDocs: DocumentRecord[] = [
      {
        id: 'd1',
        schemaVersion: 2,
        docType: 'receipt',
        title: 'Flight <script>alert(1)</script>',
        merchant: 'IndiGo',
        rawText: 'PNR XYZ123 <b>Total</b> ₹4,500',
        imagePreviewDataUrl: 'javascript:alert(1)',
        amountMinor: 450_000,
        currency: 'INR',
        pinned: true,
        createdAtUtc: '2026-11-20T00:00:00.000Z',
        updatedAtUtc: '2026-11-20T00:00:00.000Z',
      },
      {
        id: 'd2',
        schemaVersion: 2,
        docType: 'bill',
        title: 'Hotel Stay',
        rawText: 'Room Charge ₹3,000',
        amountMinor: 300_000,
        currency: 'INR',
        createdAtUtc: '2026-11-21T00:00:00.000Z',
        updatedAtUtc: '2026-11-21T00:00:00.000Z',
      },
    ];
    const summary = computeBundleSummary(bundleDocs);
    expect(summary.totalsByCurrency.INR).toBe(750_000);
    const html = buildPrintableClaimHtml(bundleDocs);
    expect(html).toContain('₹7,500');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('javascript:alert(1)');

    const { pkg } = await exportSelectedVaultBak(bundleDocs, [], 'claim-secret-2026');
    const restored = await decryptBackupPackage('claim-secret-2026', pkg);
    expect(restored.documents).toHaveLength(2);
  });

  it('computes offline 30d Spend Pulse & Money Leak breakdown from Vault + Radar records', () => {
    const now = Date.parse('2026-11-29T12:00:00.000Z');
    const recentIso = new Date(now - 5 * 86_400_000).toISOString();
    const docs: DocumentRecord[] = [
      {
        id: 'sp-1',
        schemaVersion: 2,
        docType: 'bill',
        title: 'Spice Garden Bistro',
        merchant: 'Spice Garden',
        rawText: 'Spice Garden\nService Charge 10% 108\nGrand Total 1490',
        amountMinor: 149_000,
        currency: 'INR',
        docDateUtc: recentIso,
        createdAtUtc: recentIso,
        updatedAtUtc: recentIso,
      },
      {
        id: 'sp-2',
        schemaVersion: 2,
        docType: 'receipt',
        title: 'Metro Rail Topup',
        merchant: 'Metro Rail',
        rawText: 'Metro Rail Rs 500',
        amountMinor: 50_000,
        currency: 'INR',
        docDateUtc: recentIso,
        createdAtUtc: recentIso,
        updatedAtUtc: recentIso,
      },
    ];
    const dls: DeadlineRecord[] = [
      {
        id: 'dl-sub-1',
        schemaVersion: 2,
        deadlineType: 'subscription',
        title: 'Spotify Family',
        merchant: 'Spotify',
        amountMinor: 17_900,
        currency: 'INR',
        billingCycle: 'monthly',
        dueAtUtc: '2026-12-05T00:00:00.000Z',
        remindOffsetsSec: [-86400],
        status: 'active',
        createdAtUtc: recentIso,
        updatedAtUtc: recentIso,
      },
    ];

    const pulse = computeSpendPulse(docs, dls, now);
    expect(pulse.monthSpendMinor).toBe(199_000);
    expect(pulse.monthlyRecurringMinor).toBe(17_900);
    expect(pulse.annualizedRecurringMinor).toBe(214_800);
    expect(pulse.topMerchants[0].merchant).toBe('Spice Garden');
    expect(pulse.leakWarnings.some((w) => w.includes('service/convenience fees'))).toBe(true);
  });

  it('decodes prescriptions & lab reports offline with refill deadline hints and refill action drafts', () => {
    const rxText = [
      'Rx — Dr. Mehta Clinic',
      'Tab Metformin 500mg BD PC',
      'Tab Rosuvastatin 10mg HS',
      'Lab note: HbA1c 6.8%, Creatinine 0.9 mg/dL',
      'Refill course for 30 days',
    ].join('\n');

    expect(detectCheckKind(rxText)).toBe('care');
    const report = analyzeCareDocument(rxText);
    expect(report.kind).toBe('care');
    expect(report.careSummary?.decodedInstructions.some((d) => d.code.includes('BD'))).toBe(true);
    expect(report.careSummary?.decodedInstructions.some((d) => d.code === 'HS')).toBe(true);
    expect(report.careSummary?.labHighlights.some((l) => l.marker.includes('HbA1c'))).toBe(true);
    expect(report.deadlineHints[0]?.deadlineType).toBe('refill');

    const draft = buildDeadlineActionDraft({
      id: 'dl-refill',
      schemaVersion: 2,
      deadlineType: 'refill',
      title: report.deadlineHints[0].title,
      merchant: 'Clinic Pharmacy',
      currency: 'INR',
      billingCycle: 'once',
      dueAtUtc: report.deadlineHints[0].dueAtUtc,
      remindOffsetsSec: [-86400],
      status: 'active',
      createdAtUtc: '2026-11-29T00:00:00.000Z',
      updatedAtUtc: '2026-11-29T00:00:00.000Z',
    });
    expect(draft).toContain('Medicine Refill');
  });

  it('filters Vault documents strictly by docType and supports Clear All + Undo across sections', async () => {
    const vault = new LocalVaultAdapter();
    await vault.init();

    const allDocs = await vault.listDocuments({ docType: 'all' });
    expect(allDocs.length).toBeGreaterThanOrEqual(4);

    const ticketOnly = await vault.listDocuments({ docType: 'ticket' });
    expect(ticketOnly.length).toBeGreaterThan(0);
    expect(ticketOnly.every((d) => d.docType === 'ticket')).toBe(true);

    const contractOnly = await vault.listDocuments({ docType: 'contract' });
    expect(contractOnly.length).toBeGreaterThan(0);
    expect(contractOnly.every((d) => d.docType === 'contract')).toBe(true);

    // Clear filtered tickets -> restore -> clear all documents/deadlines/history
    const clearedTicketIds = await vault.clearDocuments({ docType: 'ticket' });
    expect(clearedTicketIds.length).toBe(ticketOnly.length);
    expect(await vault.listDocuments({ docType: 'ticket' })).toHaveLength(0);
    expect((await vault.listDocuments({ docType: 'contract' })).length).toBe(contractOnly.length);

    await vault.restoreDeleted({ documentIds: clearedTicketIds });
    expect((await vault.listDocuments({ docType: 'ticket' })).length).toBe(ticketOnly.length);

    const allDocIds = await vault.clearDocuments({ docType: 'all' });
    const allDlIds = await vault.clearDeadlines();
    const allHistIds = await vault.clearCheckHistory();
    expect(allDocIds.length).toBe(allDocs.length);
    expect(allDlIds.length).toBeGreaterThan(0);
    expect(allHistIds.length).toBeGreaterThan(0);

    expect(await vault.listDocuments({ docType: 'all' })).toHaveLength(0);
    expect(await vault.listDeadlines()).toHaveLength(0);
    expect(await vault.listCheckHistory()).toHaveLength(0);

    // Tombstones remain available for cloud sync so cleared demo data is not resurrected
    const syncSnap = await vault.exportSyncSnapshot();
    expect(syncSnap.documents.every((d) => Boolean(d.deletedAtUtc))).toBe(true);
    expect(syncSnap.deadlines.every((dl) => Boolean(dl.deletedAtUtc))).toBe(true);
  });

  it('extracts full UPI anatomy & collect traps, formats family care shares, and fixes mid-word titles', () => {
    const upiReport = analyzeScamMessage(
      'Claim cashback now via upi://collect?pa=cashback-desk@ybl&pn=Reward%20Claim&am=2500&mode=02&tn=Verify%20PIN'
    );
    expect(upiReport.riskLevel).toBe('high');
    expect(upiReport.upiSummary?.payeeVpa).toBe('cashback-desk@ybl');
    expect(upiReport.upiSummary?.amount).toBe('2500');
    expect(upiReport.upiSummary?.isCollectOrMandate).toBe(true);
    expect(upiReport.upiSummary?.amountEditable).toBe(false);

    const openAmountUpi = inspectUrlsXRay('upi://pay?pa=merchant@okaxis&pn=CoffeeShop')[0];
    expect(openAmountUpi?.upiDetails?.amountEditable).toBe(true);
    expect(openAmountUpi?.upiDetails?.isPersonalHandle).toBe(true);

    const care = analyzeCareDocument('Tab Metformin 500mg BD PC\nLab: HbA1c 6.8%\nRefill for 30 days');
    const careShare = buildCareShareText({
      care: care.careSummary!,
      refillDate: care.deadlineHints[0]?.dueAtUtc,
      headline: care.headline,
    });
    expect(careShare).toContain('Daily Medicine Schedule');
    expect(careShare).toContain('HbA1c');

    expect(truncateAtWord('URGENT: Your HDFC Bank account will be blocked in 2 hrs', 48)).toBe(
      'URGENT: Your HDFC Bank account will be blocked…'
    );
    expect(
      resolveCleanDocTitle(
        'URGENT: Your HDFC Bank account will be blocked i',
        'URGENT: Your HDFC Bank account will be blocked in 2 hrs'
      )
    ).toBe('URGENT: Your HDFC Bank account will be blocked in 2…');
    expect(formatDocTypeLabel('contract')).toBe('Contract');
    expect(formatShortDate('2026-11-24T06:10:00.000Z')).toContain('2026');
    expect(splitStructuredLines('Signal one: suspicious domain; Next step: verify in app')).toHaveLength(2);
    expect(formatCleanMerchant('From: billing@notion.so')).toBe('Notion');
    expect(formatCleanDeadlineTitle('From: billing@notion.so 14-Day Free Trial')).toBe('Notion 14-Day Free Trial');
    const notionHints = extractDeadlineHints('From: billing@notion.so\nSubject: Notion Plus 14-day free trial');
    expect(notionHints[0]?.merchant).toBe('Notion');
    expect(notionHints[0]?.title).toBe('Notion 14-Day Free Trial');
  });

  it('normalizes personal allowlist & blocklist rules and overrides scam URL scoring safely', () => {
    clearUserTrustLists();
    try {
      expect(normalizeTrustRuleKey('https://www.Merchant.Example.com/pay?id=1')).toBe('merchant.example.com');
      expect(normalizeTrustRuleKey('upi://pay?pa=coffee@okaxis&pn=Cafe')).toBe('coffee@okaxis');

      const blockedRes = addUserTrustRule('shady-promo.example.org', 'block');
      expect(blockedRes.ok).toBe(true);
      const scamRep = analyzeScamMessage('Visit https://sub.shady-promo.example.org/claim for offer');
      expect(scamRep.riskLevel).toBe('high');
      expect(scamRep.findings.some((f) => f.tag === 'PERSONAL BLOCKLIST')).toBe(true);

      // Moving same domain to allowlist overrides false positives while clearing blocklist
      const allowedRes = addUserTrustRule('shady-promo.example.org', 'allow');
      expect(allowedRes.lists.blocklist).toHaveLength(0);
      expect(allowedRes.lists.allowlist).toContain('shady-promo.example.org');

      const xrayAllowed = inspectUrlsXRay('https://sub.shady-promo.example.org/claim')[0];
      expect(xrayAllowed?.risk).toBe('low');
      expect(xrayAllowed?.reasons[0]).toContain('Trusted by your personal allowlist');

      // Authority @ spoofing must still stay blocked even if root domain was trusted
      const spoofed = inspectUrlsXRay('https://hdfc.com@sub.shady-promo.example.org/login')[0];
      expect(spoofed?.hasAuthoritySpoof).toBe(true);
      expect(spoofed?.risk).toBe('high');

      removeUserTrustRule('shady-promo.example.org', 'allow');
      expect(getUserTrustLists().allowlist).toHaveLength(0);

      // getEffectiveBlockedDomains adds custom blocked domains and excludes trusted seed domains
      addUserTrustRule('custom-bad.xyz', 'block');
      addUserTrustRule('seed-one.xyz', 'allow');
      expect(getEffectiveBlockedDomains(['seed-one.xyz', 'seed-two.xyz'])).toEqual([
        'seed-two.xyz',
        'custom-bad.xyz',
      ]);
    } finally {
      clearUserTrustLists();
    }
  });

  it('enforces 5-attempt brute-force lockout with escalating cooldown and clean reset', () => {
    const scope = 'test:auth:lockout';
    resetRateLimit(scope);
    try {
      const t0 = 1_700_000_000_000;
      for (let i = 1; i <= 4; i += 1) {
        const s = recordFailedAttempt(scope, 5, 60_000, t0 + i * 100);
        expect(s.locked).toBe(false);
        expect(s.failedCount).toBe(i);
        expect(s.remainingAttempts).toBe(5 - i);
      }

      const warnMsg = buildAttemptFailureMessage(
        'Invalid email or password.',
        getRateLimitState(scope, 5, t0 + 500)
      );
      expect(warnMsg).toContain('1 attempt left before cooldown');

      // 5th failed attempt triggers 60s cooldown
      const locked1 = recordFailedAttempt(scope, 5, 60_000, t0 + 600);
      expect(locked1.locked).toBe(true);
      expect(locked1.remainingMs).toBe(60_000);
      expect(locked1.lockoutTier).toBe(1);
      expect(formatCooldownDuration(locked1.remainingMs)).toBe('1m');
      expect(buildAttemptFailureMessage('Invalid PIN.', locked1)).toContain('Locked for 1m.');

      // Still locked 30s later
      const mid = getRateLimitState(scope, 5, t0 + 30_600);
      expect(mid.locked).toBe(true);
      expect(mid.remainingMs).toBe(30_000);
      expect(formatCooldownDuration(mid.remainingMs)).toBe('30s');

      // After cooldown expires, next failure escalates to 2m (exponential backoff)
      const locked2 = recordFailedAttempt(scope, 5, 60_000, t0 + 61_000);
      expect(locked2.locked).toBe(true);
      expect(locked2.remainingMs).toBe(120_000);
      expect(locked2.lockoutTier).toBe(2);

      // Successful login / unlock resets counter and tier
      resetRateLimit(scope);
      const clean = getRateLimitState(scope, 5, t0 + 61_500);
      expect(clean.locked).toBe(false);
      expect(clean.failedCount).toBe(0);
      expect(clean.remainingAttempts).toBe(5);
    } finally {
      resetRateLimit(scope);
    }
  });

  it('enforces web threat-feed freshness/rollback, safe feed URL shape, streaming body cap, and normalized cosine similarity', async () => {
    const now = 1_797_000_000_000;
    expect(feedRejectionReason(now - 60_000, now - 120_000, now)).toBeNull();
    expect(feedRejectionReason(now + FEED_MAX_FUTURE_MS + 5_000, null, now)).toBe('feed dated in the future');
    expect(feedRejectionReason(now - FEED_MAX_AGE_MS - 5_000, null, now)).toBe('feed stale');
    expect(feedRejectionReason(now - 200_000, now - 100_000, now)).toBe('feed rollback');
    // Implausibly future stored timestamp does not block a valid current feed
    expect(feedRejectionReason(now - 60_000, now + FEED_MAX_FUTURE_MS + 10_000, now)).toBeNull();

    expect(isSafeFeedUrl('https://cdn.example.com/threat-feed.json')).toBe(true);
    expect(isSafeFeedUrl('https://cdn.example.com:443/threat-feed.json')).toBe(true);
    expect(isSafeFeedUrl('http://cdn.example.com/feed.json')).toBe(false);
    expect(isSafeFeedUrl('https://user:pass@cdn.example.com/feed.json')).toBe(false);
    expect(isSafeFeedUrl('https://127.0.0.1/feed.json')).toBe(false);
    expect(isSafeFeedUrl('https://localhost/feed.json')).toBe(false);
    expect(isSafeFeedUrl('https://evil.localhost/feed.json')).toBe(false);
    expect(isSafeFeedUrl('https://cdn.example.com:8443/feed.json')).toBe(false);
    expect(isSafeFeedUrl('https://foo_bar.example.com/feed.json')).toBe(false);
    expect(isSafeFeedUrl('https://cdn.example.com\\feed.json')).toBe(false);
    expect(isSafeFeedUrl('https://cdn.example.com./feed.json')).toBe(false);
    expect(isSafeFeedUrl(`https://cdn.example.com/${'a'.repeat(3000)}`)).toBe(false);

    // Streaming body cap cancels oversized streams before buffering full payload
    let canceled = false;
    const oversizedStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(300 * 1024));
      },
      cancel() {
        canceled = true;
      },
    });
    const boundedRes = { body: oversizedStream, text: async () => '' } as unknown as Response;
    expect(await readResponseTextBounded(boundedRes, 512 * 1024)).toBeNull();
    expect(canceled).toBe(true);

    // Normalized cosine similarity returns 1.0 for scaled collinear vectors
    expect(cosineSimilarity([2, 0, 0], [5, 0, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 5);
  });

  it('fails closed in memory without plaintext IDB writes when deviceKey is null, and keeps detectCheckKind parity with Kotlin', async () => {
    // P2.8: LocalVaultAdapter without deviceKey blocks plaintext IDB writes and flags unencryptedStorageFallback
    const adapter = new LocalVaultAdapter();
    let wroteToIdb = false;
    (adapter as unknown as { db: unknown }).db = {
      transaction: () => {
        wroteToIdb = true;
        throw new Error('Must not open IDB transaction when deviceKey is null');
      },
    };
    await adapter.saveCheckHistory({
      id: 'chk-mem-1',
      kind: 'scam',
      riskLevel: 'high',
      score: 85,
      headline: 'Test',
      summary: 'Test',
      snippet: 'Test',
      analyzedAtUtc: '2026-12-01T00:00:00Z',
    });
    expect(wroteToIdb).toBe(false);
    expect(adapter.isUnencryptedStorageFallback()).toBe(true);

    // C4: 6-prompt Kotlin/TS detectCheckKind cross-parity
    expect(detectCheckKind('URGENT: Your HDFC account is blocked! Verify KYC at http://hdfc-kyc.xyz')).toBe('scam');
    expect(detectCheckKind('Metro Mart Tax Invoice #4412\nMilk 60.00\nBread 40.00\nGrand Total Rs 100.00')).toBe('bill_math');
    expect(detectCheckKind('Residential Lease Agreement\nBy signing this agreement you agree to auto-renew unless cancelled with 30 days written notice. Arbitration clause governs disputes.')).toBe('fine_print');
    expect(detectCheckKind('Paid Rs 250 to tea stall via UPI')).toBe('scam');
    expect(detectCheckKind('IRCTC E-Ticket PNR 482-9104821 Coach C4 Seat 32 Departure 06:10 AM')).toBe('scam');
    expect(detectCheckKind('Dr. Sharma Rx Prescription\nTablet Paracetamol 650 mg twice daily for 5 days, refill in 5 days')).toBe('care');
  });

  it('exports RFC-4180 CSV, sorts currency-grouped amounts, and parses past-N-months / this-year queries', () => {
    const docs: DocumentRecord[] = [
      {
        id: 'd1',
        schemaVersion: 2,
        docType: 'receipt',
        title: 'Tokyo, Cafe',
        merchant: 'Kissa',
        rawText: 'Coffee',
        amountMinor: 1500,
        currency: 'JPY',
        tags: ['food', 'tokyo'],
        createdAtUtc: '2026-11-10T00:00:00Z',
        updatedAtUtc: '2026-11-10T00:00:00Z',
      },
      {
        id: 'd2',
        schemaVersion: 2,
        docType: 'bill',
        title: 'US Cloud',
        merchant: 'CloudCo',
        rawText: 'Hosting',
        amountMinor: 2500,
        currency: 'USD',
        createdAtUtc: '2026-12-01T00:00:00Z',
        updatedAtUtc: '2026-12-01T00:00:00Z',
      },
    ];
    const csv = buildVaultCsv(docs);
    expect(csv).toContain('date,title,merchant,type,amount,currency,tags');
    expect(csv).toContain('2026-11-10,"Tokyo, Cafe",Kissa,receipt,1500,JPY,food;tokyo');
    expect(csv).toContain('2026-12-01,US Cloud,CloudCo,bill,25.00,USD,');

    const sortedAmt = sortVaultDocuments(docs, 'amount_desc');
    expect(sortedAmt.map((d) => d.currency)).toEqual(['JPY', 'USD']);

    const ref = new Date('2026-12-15T00:00:00Z');
    const qPast = parseVaultQuery('bills past 3 months', ref);
    expect(qPast.afterDateUtc?.slice(0, 10)).toBe('2026-09-15');
    const qYear = parseVaultQuery('receipts this year', ref);
    expect(qYear.afterDateUtc).toBe('2026-01-01T00:00:00.000Z');
    const qCur = parseVaultQuery('$25', ref);
    expect(qCur.currencyFilter).toEqual({ currency: 'USD', amountMinor: 2500 });
  });
});
