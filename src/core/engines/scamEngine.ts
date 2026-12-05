import type { AnalysisReport, FindingItem, NeuralSemanticScore, RiskLevel } from '../domain/types';
import { newId, nowUtc } from '../utils/ids';
import { classifyTextWithMl } from './mlClassifier';
import { inspectUrlsXRay } from './urlForensics';

const MAX_INPUT_LEN = 25_000;

const OFFICIAL_BRANDS: Record<string, string[]> = {
  hdfc: ['hdfcbank.com', 'hdfc.com'],
  sbi: ['sbi.co.in', 'onlinesbi.sbi', 'onlinesbi.com'],
  icici: ['icicibank.com'],
  axis: ['axisbank.com'],
  kotak: ['kotak.com'],
  paytm: ['paytm.com'],
  phonepe: ['phonepe.com'],
  gpay: ['pay.google.com', 'google.com'],
  amazon: ['amazon.in', 'amazon.com'],
  flipkart: ['flipkart.com'],
  paypal: ['paypal.com'],
  netflix: ['netflix.com'],
  apple: ['apple.com', 'icloud.com'],
  dhl: ['dhl.com'],
  fedex: ['fedex.com'],
  indiapost: ['indiapost.gov.in'],
  uidai: ['uidai.gov.in'],
  incometax: ['incometax.gov.in'],
};

const TYPO_BRAND_PATTERNS: Array<{ brand: string; regex: RegExp }> = [
  { brand: 'PayPal', regex: /\bpaypa[1l]\b/i },
  { brand: 'Amazon', regex: /\barnazon\b|\bamaz0n\b/i },
  { brand: 'HDFC', regex: /\bhdfc[-_a-z0-9]*(kyc|verify|update|pan|login)\b/i },
  { brand: 'SBI', regex: /\bsbi[-_a-z0-9]*(kyc|yono|verify|update|login)\b/i },
  { brand: 'Netflix', regex: /\bnetf[1l]ix\b/i },
  { brand: 'Apple', regex: /\bapp[1l]e[-_a-z0-9]*(id|verify|support)\b/i },
];

const URGENCY_PATTERNS = [
  /\b(?:blocked|suspended|deactivated|frozen|terminated)\b.{0,35}\b(?:\d+\s*(?:hrs?|hours?|mins?|minutes?|days?)|today|immediately|urgently)\b/i,
  /\b(?:within|in)\s+\d+\s*(?:hrs?|hours?|minutes?)\b/i,
  /\b(?:final\s+warning|legal\s+action|arrest\s+warrant|last\s+chance|urgent\s+action)\b/i,
];

const CREDENTIAL_BAIT_PATTERNS = [
  /\b(?:share|send|verify|enter|update)\b.{0,30}\b(?:otp|pin|cvv|kyc|pan|aadhaar|password|card\s*details)\b/i,
  /\b(?:won|winner|claim\s+(?:your\s+)?(?:prize|lottery|reward|refund|cashback)|unclaimed\s+package|customs\s+fee)\b/i,
  /\bpay\s+(?:a\s+)?(?:small|nominal|verification)\s+fee\b/i,
];

const REMOTE_ACCESS_PATTERNS = [
  /\b(?:anydesk|teamviewer|quicksupport|quick\s*support|rustdesk|hoptodesk|awesun|ultraviewer|alpemix|zoho\s*assist)\b/i,
  /\b(?:install|download|open)\b.{0,40}\b(?:screen\s*shar(?:e|ing)|remote\s*(?:access|control|desktop)|support\s*app)\b/i,
  /\b9[-\s]?digit\s*(?:code|id|number|address)\b/i,
];

const FAKE_HELPLINE_PATTERNS = [
  /\b(?:digital\s+arrest|trai|telecom\s+department|department\s+of\s+telecommunications|cbi|ncb|enforcement\s+directorate|cyber\s+crime\s+cell)\b.{0,80}\b(?:disconnect|blocked|suspend(?:ed)?|warrant|illegal\s+parcel|drugs|money\s+laundering|aadhaar|police|video\s+call|skype)\b/i,
  /\b(?:call|dial|contact|reach|whatsapp)\b.{0,35}\b(?:helpline|customer\s*(?:care|support)|support\s*desk|refund\s*desk)\b.{0,35}(?:\+?91[-\s]?[6-9]\d{9}|1800[-\s]?\d{3}[-\s]?\d{3,4}|wa\.me\/\d+)/i,
  /\b(?:call|contact|dial)\s+(?:immediately|urgently|now)\s*(?:on|at|:)?\s*(?:\+?91[-\s]?)?[6-9]\d{9}\b/i,
];

const MOBILE_CALLBACK_PATTERN = /(?:\+?91[-\s]?)?[6-9]\d{9}(?!\d)|wa\.me\/\d+/i;
const PROTECTED_BANK_OR_APP = /\b(?:hdfc|sbi|icici|axis|kotak|paytm|phonepe|gpay|google\s*pay|amazon|flipkart|uidai|incometax|epfo)\b/i;

export function analyzeScamMessage(
  rawText: string,
  rulepackVersion = '2026.11.2',
  neural?: NeuralSemanticScore | null
): AnalysisReport {
  const text = rawText.slice(0, MAX_INPUT_LEN);
  const findings: FindingItem[] = [];
  let ruleScore = 0;

  const urlXRay = inspectUrlsXRay(text);

  for (const xray of urlXRay) {
    const host = xray.subdomain ? `${xray.subdomain}.${xray.rootDomain}` : xray.rootDomain;
    const userBlocked = xray.reasons.some((r) => r.includes('Personal blocklist'));
    const userTrusted = xray.reasons.some(
      (r) => r.includes('Trusted by your personal allowlist') || r.includes('Trusted payee ID')
    );

    if (userBlocked) {
      findings.push({
        tag: 'PERSONAL BLOCKLIST',
        source: 'rule',
        severity: 'high',
        title: `Manually blocked destination "${xray.rootDomain}"`,
        detail: 'Blocked by your personal domain / UPI blocklist inside Guard.',
        excerpt: xray.rawUrl,
      });
      ruleScore += 65;
    }
    if (xray.hasAuthoritySpoof) {
      findings.push({
        tag: 'URL @ SPOOFING',
        source: 'rule',
        severity: 'high',
        title: `Deceptive "@" authority trick redirects to "${xray.rootDomain}"`,
        detail: 'Attackers place a trusted brand before "@" so the real destination after "@" goes unnoticed.',
        excerpt: xray.rawUrl,
      });
      ruleScore += 55;
    }
    if (xray.isUpiCollect && (!userTrusted || xray.upiDetails?.isCollectOrMandate)) {
      findings.push({
        tag: 'UPI DEBIT TRAP',
        source: 'rule',
        severity: 'high',
        title: `UPI pay request to "${xray.rootDomain}"`,
        detail: 'Entering a UPI PIN on a pay/collect link sends money OUT of your bank—you never enter PIN to receive money.',
        excerpt: xray.rawUrl,
      });
      ruleScore += 50;
    }
    if (xray.scheme === 'intent') {
      findings.push({
        tag: 'ANDROID INTENT LINK',
        source: 'rule',
        severity: 'high',
        title: 'Uses raw Android intent:// deep-link URI',
        detail: 'Untrusted intent:// URLs can invoke hidden system actions or app components directly.',
        excerpt: xray.rawUrl,
      });
      ruleScore += 45;
    }
    if (xray.spoofedBrand && !userTrusted) {
      findings.push({
        tag: 'TYPOSQUAT DOMAIN',
        source: 'rule',
        severity: 'high',
        title: `Lookalike domain "${xray.rootDomain}" mimics ${xray.spoofedBrand}`,
        detail: 'Single-character typosquatting or homoglyph swap detected offline.',
        excerpt: host,
      });
      ruleScore += 50;
    }
    if (xray.reasons.some((r) => r.includes('Bloom feed')) && !userTrusted) {
      findings.push({
        tag: 'SIGNED THREAT FEED',
        source: 'rule',
        severity: 'high',
        title: `Matched known phishing/malware feed (${xray.rootDomain})`,
        detail: 'Blocked locally by CheckFirst signed offline threat intelligence Bloom filter.',
        excerpt: xray.rawUrl,
      });
      ruleScore += 55;
    }
    if (xray.isRawIp) {
      findings.push({
        tag: 'RAW IP LINK',
        source: 'rule',
        severity: 'high',
        title: 'Link uses a raw IP address instead of a real company domain',
        detail: `Trusted banks and services never sign you in at "${host}".`,
        excerpt: xray.rawUrl,
      });
      ruleScore += 45;
    }
    if (xray.isPunycode) {
      findings.push({
        tag: 'LOOKALIKE CHARS',
        source: 'rule',
        severity: 'high',
        title: 'Hidden Punycode / Unicode lookalike characters in domain',
        detail: `Visually swapped characters in "${host}" disguise a fake destination.`,
        excerpt: xray.rawUrl,
      });
      ruleScore += 50;
    }
    if (xray.isShortener) {
      findings.push({
        tag: 'HIDDEN DESTINATION',
        source: 'rule',
        severity: 'warn',
        title: `Shortened link hides destination (${xray.rootDomain})`,
        detail: 'Avoid tapping shortened links in banking, parcel, or reward texts.',
        excerpt: xray.rawUrl,
      });
      ruleScore += 22;
    }

    for (const typo of TYPO_BRAND_PATTERNS) {
      if (typo.regex.test(host)) {
        findings.push({
          tag: 'FAKE BRAND DOMAIN',
          source: 'rule',
          severity: 'high',
          title: `Impersonates ${typo.brand} with a lookalike domain`,
          detail: `"${host}" is crafted to mimic ${typo.brand} instead of an official address.`,
          excerpt: host,
        });
        ruleScore += 50;
        break;
      }
    }

    for (const [brand, officialDomains] of Object.entries(OFFICIAL_BRANDS)) {
      if (userTrusted) break;
      const mentionsBrand = new RegExp(`\\b${brand}\\b`, 'i').test(text) || host.includes(brand);
      const isOfficial = officialDomains.includes(xray.rootDomain);
      if (mentionsBrand && !isOfficial && !xray.isShortener && xray.rootDomain) {
        findings.push({
          tag: 'DOMAIN MISMATCH',
          source: 'rule',
          severity: 'high',
          title: `Mentions "${brand.toUpperCase()}" but points to "${xray.rootDomain}"`,
          detail: `Official ${brand.toUpperCase()} domains are ${officialDomains.join(' or ')}.`,
          excerpt: host,
        });
        ruleScore += 45;
        break;
      }
    }
  }

  for (const pat of URGENCY_PATTERNS) {
    const m = text.match(pat);
    if (m) {
      findings.push({
        tag: 'PANIC TRAP',
        source: 'rule',
        severity: 'high',
        title: 'Creates artificial panic or tight countdown',
        detail: 'Attackers use fear and tight timers so you click before double-checking.',
        excerpt: m[0],
      });
      ruleScore += 28;
      break;
    }
  }

  for (const pat of CREDENTIAL_BAIT_PATTERNS) {
    const m = text.match(pat);
    if (m) {
      findings.push({
        tag: 'SENSITIVE REQUEST',
        source: 'rule',
        severity: 'high',
        title: 'Requests OTP/PIN/KYC or lures with prize/customs fee',
        detail: 'Never share OTPs, PINs, CVVs, or pay small verification fees.',
        excerpt: m[0],
      });
      ruleScore += 32;
      break;
    }
  }

  let hasRemoteOrHelplineTrap = false;

  for (const pat of REMOTE_ACCESS_PATTERNS) {
    const m = text.match(pat);
    if (m) {
      hasRemoteOrHelplineTrap = true;
      findings.push({
        tag: 'REMOTE ACCESS TRAP',
        source: 'rule',
        severity: 'high',
        title: 'Screen-sharing / remote-control app lure detected',
        detail:
          'Never install AnyDesk, TeamViewer, QuickSupport, or RustDesk or read a 9-digit screen code to callers claiming to be bank, telecom, or customer support.',
        excerpt: m[0],
      });
      ruleScore += 55;
      break;
    }
  }

  let matchedFakeHelpline = false;
  for (const pat of FAKE_HELPLINE_PATTERNS) {
    const m = text.match(pat);
    if (m) {
      matchedFakeHelpline = true;
      hasRemoteOrHelplineTrap = true;
      findings.push({
        tag: 'FAKE HELPLINE / SCAM CALL',
        source: 'rule',
        severity: 'high',
        title: 'Fake helpline / govt extortion / callback scam pattern',
        detail:
          'Real banks, TRAI, customs, and police never demand immediate personal mobile callbacks, Skype/video calls, or "digital arrest" compliance.',
        excerpt: m[0],
      });
      ruleScore += 48;
      break;
    }
  }

  if (!matchedFakeHelpline && PROTECTED_BANK_OR_APP.test(text) && MOBILE_CALLBACK_PATTERN.test(text)) {
    const mobileMatch = text.match(MOBILE_CALLBACK_PATTERN);
    hasRemoteOrHelplineTrap = true;
    findings.push({
      tag: 'FAKE SUPPORT NUMBER',
      source: 'rule',
      severity: 'high',
      title: 'Impersonates trusted bank/service with personal mobile or WhatsApp number',
      detail:
        'Official banks and platforms do not run official KYC/refund support over 10-digit personal mobile numbers or WhatsApp links.',
      excerpt: mobileMatch?.[0],
    });
    ruleScore += 48;
  }

  // Classical ML Layer
  const ml = classifyTextWithMl(text);
  const mlScore = ml.scamRiskScore;
  if (mlScore >= 55 && ml.topFeatures.length > 0) {
    findings.push({
      tag: 'ML PHISHING PATTERN',
      source: 'ml',
      severity: mlScore >= 75 ? 'high' : 'warn',
      title: `Statistical ML classifier flagged high scam similarity (${mlScore}%)`,
      detail: `High-risk token pattern signals: ${ml.topFeatures.join(', ')}.`,
    });
  }

  // Neural ONNX Semantic Layer
  let neuralRiskScore: number | null = null;
  if (neural) {
    const net = Math.max(0, Math.min(100, Math.round((neural.scamSim - neural.legitSim * 0.45) * 145)));
    neuralRiskScore = net;
    if (neural.scamSim >= 0.36 && neural.scamSim > neural.legitSim) {
      findings.push({
        tag: 'NEURAL SEMANTICS',
        source: 'neural',
        severity: neural.scamSim >= 0.48 ? 'high' : 'warn',
        title: `MiniLM Neural Network detected deceptive intent (${Math.round(neural.scamSim * 100)}% cosine match)`,
        detail: neural.topConcept,
      });
    }
  }

  const detClamped = Math.min(100, ruleScore);
  const finalScore =
    neuralRiskScore !== null
      ? Math.min(100, Math.round(detClamped * 0.55 + mlScore * 0.25 + neuralRiskScore * 0.2))
      : Math.min(100, Math.round(detClamped * 0.72 + mlScore * 0.28));

  const riskLevel: RiskLevel =
    detClamped >= 45 || finalScore >= 50 ? 'high' : detClamped >= 18 || finalScore >= 28 ? 'warn' : 'low';

  if (findings.length === 0) {
    findings.push({
      tag: 'NO KNOWN TRAPS',
      source: 'rule',
      severity: 'low',
      title: 'No phishing links, panic triggers, or ML scam patterns found',
      detail: 'Still verify unexpected payment or login requests inside the official app.',
    });
  }

  return {
    id: newId(),
    kind: 'scam',
    riskLevel,
    score: finalScore,
    headline:
      riskLevel === 'high'
        ? `High Risk — ${findings.length} scam signal${findings.length > 1 ? 's' : ''} detected`
        : riskLevel === 'warn'
          ? `Caution — ${findings.length} warning sign${findings.length > 1 ? 's' : ''} found`
          : 'Looks Clear — Verified by Hybrid Engine',
    summary:
      riskLevel === 'high'
        ? 'Do not tap links or share OTPs/details. Open the official company app directly instead.'
        : riskLevel === 'warn'
          ? 'Verify the sender independently before replying or tapping any link.'
          : 'Deterministic URL forensics, ML classifier, and semantic checks passed cleanly.',
    findings,
    ensemble: {
      deterministicScore: detClamped,
      mlScore,
      neuralScore: neuralRiskScore,
      neuralActive: neuralRiskScore !== null,
      mlLabel: ml.predicted,
      neuralConcept: neural?.topConcept,
      finalScore,
    },
    urlXRay,
    upiSummary: urlXRay.find((u) => u.upiDetails)?.upiDetails,
    suggestedReply:
      riskLevel === 'high'
        ? hasRemoteOrHelplineTrap
          ? 'Action: Do NOT install remote-access apps (AnyDesk/TeamViewer) or call numbers in this message. Dial only the helpline printed on your physical bank card or inside the official app.'
          : 'Action: Do not click links or reply. Block sender and save screenshot proof if needed.'
        : undefined,
    deadlineHints: [],
    rulepackVersion,
    analyzedAtUtc: nowUtc(),
  };
}
