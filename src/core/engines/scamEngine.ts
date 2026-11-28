import { parse as parseDomain } from 'tldts';
import type { AnalysisReport, FindingItem, RiskLevel } from '../domain/types';
import { newId, nowUtc } from '../utils/ids';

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

const SHORTENER_DOMAINS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'rb.gy',
  'cutt.ly',
  'is.gd',
  'ow.ly',
  'shorturl.at',
]);

const HIGH_ABUSE_TLDS = new Set(['xyz', 'top', 'click', 'loan', 'buzz', 'support', 'tk', 'ml', 'ga', 'cf', 'gq']);

const TYPO_BRAND_PATTERNS: Array<{ brand: string; regex: RegExp }> = [
  { brand: 'PayPal', regex: /\bpaypa[1l]\b/i },
  { brand: 'Amazon', regex: /\barnazon\b|\bamaz0n\b/i },
  { brand: 'HDFC', regex: /\bhdfc[-_a-z0-9]*(kyc|verify|update|pan|login)\b/i },
  { brand: 'SBI', regex: /\bsbi[-_a-z0-9]*(kyc|yono|verify|update|login)\b/i },
  { brand: 'Netflix', regex: /\bnetf[1l]ix\b/i },
  { brand: 'Apple', regex: /\bapp[1l]e[-_a-z0-9]*(id|verify|support)\b/i },
];

const URGENCY_PATTERNS = [
  /\b(?:blocked|suspended|deactivated|frozen|terminated)\b.{0,30}\b(?:\d+\s*(?:hrs?|hours?|mins?|minutes?|days?)|today|immediately|urgently)\b/i,
  /\b(?:within|in)\s+\d+\s*(?:hrs?|hours?|minutes?)\b/i,
  /\b(?:final\s+warning|legal\s+action|arrest\s+warrant|last\s+chance|urgent\s+action)\b/i,
];

const CREDENTIAL_BAIT_PATTERNS = [
  /\b(?:share|send|verify|enter|update)\b.{0,28}\b(?:otp|pin|cvv|kyc|pan|aadhaar|password|card\s*details)\b/i,
  /\b(?:won|winner|claim\s+(?:your\s+)?(?:prize|lottery|reward|refund|cashback)|unclaimed\s+package|customs\s+fee)\b/i,
  /\bpay\s+(?:a\s+)?(?:small|nominal|verification)\s+fee\b/i,
];

function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"')]+|(?:www\.)[^\s<>"')]+/gi) ?? [];
  return Array.from(new Set(matches.slice(0, 15)));
}

export function analyzeScamMessage(rawText: string, rulepackVersion = '2026.11.1'): AnalysisReport {
  const text = rawText.slice(0, MAX_INPUT_LEN);
  const findings: FindingItem[] = [];
  let riskScore = 0;

  const urls = extractUrls(text);
  for (const rawUrl of urls) {
    const normalized = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
    let parsedUrl: URL | null = null;
    try {
      parsedUrl = new URL(normalized);
    } catch {
      findings.push({
        tag: 'MALFORMED URL',
        severity: 'warn',
        title: 'Broken or obfuscated web link',
        detail: `The link "${rawUrl}" is malformed, which is common in phishing messages.`,
        excerpt: rawUrl,
      });
      riskScore += 25;
      continue;
    }

    const host = parsedUrl.hostname.toLowerCase();
    const dom = parseDomain(host);

    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
      findings.push({
        tag: 'RAW IP LINK',
        severity: 'high',
        title: 'Link uses a raw IP address instead of a real company domain',
        detail: `Legitimate banks and stores never ask you to sign in at "${host}".`,
        excerpt: rawUrl,
      });
      riskScore += 45;
    }

    if (host.includes('xn--') || /[^\x20-\x7E]/.test(host)) {
      findings.push({
        tag: 'LOOKALIKE CHARS',
        severity: 'high',
        title: 'Link contains hidden lookalike (Punycode / Unicode) characters',
        detail: `Attackers swap visually similar letters in "${host}" to imitate trusted sites.`,
        excerpt: rawUrl,
      });
      riskScore += 50;
    }

    if (dom.domain && SHORTENER_DOMAINS.has(dom.domain)) {
      findings.push({
        tag: 'HIDDEN DESTINATION',
        severity: 'warn',
        title: `Shortened link hides its real destination (${dom.domain})`,
        detail: 'Verify who sent this before opening shortened URLs in financial or delivery texts.',
        excerpt: rawUrl,
      });
      riskScore += 22;
    }

    if (dom.publicSuffix && HIGH_ABUSE_TLDS.has(dom.publicSuffix)) {
      findings.push({
        tag: 'SUSPICIOUS TLD',
        severity: 'warn',
        title: `Uses high-risk ".${dom.publicSuffix}" web ending`,
        detail: `Major banks and government portals rarely send login/KYC links on ".${dom.publicSuffix}" domains.`,
        excerpt: host,
      });
      riskScore += 24;
    }

    for (const typo of TYPO_BRAND_PATTERNS) {
      if (typo.regex.test(host)) {
        findings.push({
          tag: 'FAKE BRAND DOMAIN',
          severity: 'high',
          title: `Impersonates ${typo.brand} with a lookalike domain`,
          detail: `"${host}" looks crafted to imitate ${typo.brand} rather than using its official domain.`,
          excerpt: host,
        });
        riskScore += 50;
        break;
      }
    }

    // Check brand mention in message or subdomain against non-official domain
    for (const [brand, officialDomains] of Object.entries(OFFICIAL_BRANDS)) {
      const mentionsBrand = new RegExp(`\\b${brand}\\b`, 'i').test(text) || host.includes(brand);
      const isOfficial = dom.domain ? officialDomains.includes(dom.domain) : false;
      if (mentionsBrand && !isOfficial && dom.domain && !SHORTENER_DOMAINS.has(dom.domain)) {
        findings.push({
          tag: 'DOMAIN MISMATCH',
          severity: 'high',
          title: `Mentions "${brand.toUpperCase()}" but links to "${dom.domain}"`,
          detail: `Official ${brand.toUpperCase()} links belong to ${officialDomains.join(' or ')}, not "${dom.domain}".`,
          excerpt: host,
        });
        riskScore += 45;
        break;
      }
    }
  }

  for (const pat of URGENCY_PATTERNS) {
    const m = text.match(pat);
    if (m) {
      findings.push({
        tag: 'PANIC TRAP',
        severity: 'high',
        title: 'Creates artificial panic or tight deadline',
        detail: 'Scammers threaten immediate suspension or legal trouble so you tap before thinking.',
        excerpt: m[0],
      });
      riskScore += 28;
      break;
    }
  }

  for (const pat of CREDENTIAL_BAIT_PATTERNS) {
    const m = text.match(pat);
    if (m) {
      findings.push({
        tag: 'SENSITIVE REQUEST',
        severity: 'high',
        title: 'Asks for OTP/PIN/KYC or promises an unexpected prize/fee release',
        detail: 'Never share OTPs, PINs, CVVs, or pay small verification fees to unlock money or parcels.',
        excerpt: m[0],
      });
      riskScore += 32;
      break;
    }
  }

  const clampedScore = Math.min(100, riskScore);
  const riskLevel: RiskLevel = clampedScore >= 45 ? 'high' : clampedScore >= 18 ? 'warn' : 'low';

  if (findings.length === 0) {
    findings.push({
      tag: 'NO KNOWN TRAPS',
      severity: 'low',
      title: 'No obvious phishing links or panic phrases detected',
      detail: 'Still verify the sender independently if money, OTPs, or personal details are involved.',
    });
  }

  const headline =
    riskLevel === 'high'
      ? `High Risk — ${findings.length} scam clue${findings.length > 1 ? 's' : ''} found`
      : riskLevel === 'warn'
        ? `Be Careful — ${findings.length} warning sign${findings.length > 1 ? 's' : ''}`
        : 'Looks Clear — No common scam clues found';

  const summary =
    riskLevel === 'high'
      ? 'Do not tap links or reply with OTPs/details. Open the official app or website directly instead.'
      : riskLevel === 'warn'
        ? 'Double-check the sender through an official phone number or app before taking action.'
        : 'No common URL spoofing or urgency traps matched. Stay cautious with unexpected requests.';

  return {
    id: newId(),
    kind: 'scam',
    riskLevel,
    score: clampedScore,
    headline,
    summary,
    findings,
    suggestedReply:
      riskLevel === 'high'
        ? 'Reminder: Do not reply. Block sender and delete the message after saving proof if needed.'
        : undefined,
    deadlineHints: [],
    rulepackVersion,
    analyzedAtUtc: nowUtc(),
  };
}
