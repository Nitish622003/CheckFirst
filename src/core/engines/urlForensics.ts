import { parse as parseDomain } from 'tldts';
import type { RiskLevel, UrlXRayReport } from '../domain/types';
import { isKnownThreatDomain } from './bloomThreatEngine';

const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'rb.gy', 'cutt.ly', 'is.gd', 'ow.ly', 'shorturl.at']);
const RISKY_TLDS = new Set(['xyz', 'top', 'click', 'loan', 'buzz', 'support', 'tk', 'ml', 'ga', 'cf', 'gq', 'vip']);
const TRACKING_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'mc_cid', 'mc_eid', 'igshid'];

const OFFICIAL_BRAND_DOMAINS: Array<{ brand: string; domains: string[] }> = [
  { brand: 'HDFC Bank', domains: ['hdfcbank.com', 'hdfc.com'] },
  { brand: 'SBI', domains: ['sbi.co.in', 'onlinesbi.sbi', 'onlinesbi.com'] },
  { brand: 'ICICI Bank', domains: ['icicibank.com'] },
  { brand: 'Axis Bank', domains: ['axisbank.com'] },
  { brand: 'Kotak Bank', domains: ['kotak.com'] },
  { brand: 'Paytm', domains: ['paytm.com'] },
  { brand: 'PhonePe', domains: ['phonepe.com'] },
  { brand: 'PayPal', domains: ['paypal.com'] },
  { brand: 'Amazon', domains: ['amazon.in', 'amazon.com'] },
  { brand: 'Flipkart', domains: ['flipkart.com'] },
  { brand: 'Netflix', domains: ['netflix.com'] },
  { brand: 'Apple', domains: ['apple.com', 'icloud.com'] },
  { brand: 'UIDAI', domains: ['uidai.gov.in'] },
  { brand: 'Income Tax', domains: ['incometax.gov.in'] },
  { brand: 'India Post', domains: ['indiapost.gov.in'] },
];

function normalizeHomoglyphs(label: string): string {
  return label
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(/3/g, 'e')
    .replace(/5/g, 's')
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w');
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a === b) return true;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      if (edits === 1) return false;
      edits++;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        // Check adjacent transposition (e.g. amzaon -> amazon)
        if (i + 1 < a.length && j + 1 < b.length && a[i] === b[j + 1] && a[i + 1] === b[j]) {
          i += 2;
          j += 2;
        } else {
          i++;
          j++;
        }
      }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

export function detectTyposquatBrand(rootDomain: string): string | undefined {
  const cleanRoot = rootDomain.toLowerCase();
  const sld = cleanRoot.split('.')[0] ?? '';
  if (sld.length < 4) return undefined;
  const normSld = normalizeHomoglyphs(sld);

  for (const entry of OFFICIAL_BRAND_DOMAINS) {
    if (entry.domains.includes(cleanRoot)) return undefined;
    for (const official of entry.domains) {
      const targetSld = official.split('.')[0];
      if (targetSld.length < 4) continue;
      if (normSld === targetSld || editDistanceAtMostOne(sld, targetSld) || editDistanceAtMostOne(normSld, targetSld)) {
        return entry.brand;
      }
    }
  }
  return undefined;
}

export function inspectUrlsXRay(text: string): UrlXRayReport[] {
  const rawMatches = text.match(/(?:https?|upi|intent):\/\/[^\s<>"')]+|(?:www\.)[^\s<>"')]+/gi) ?? [];
  const unique = Array.from(new Set(rawMatches.slice(0, 10)));
  const reports: UrlXRayReport[] = [];

  for (const rawUrl of unique) {
    if (/^upi:\/\//i.test(rawUrl)) {
      let pa = 'unknown payee';
      let am = '';
      try {
        const u = new URL(rawUrl);
        pa = u.searchParams.get('pa') || pa;
        am = u.searchParams.get('am') || '';
      } catch {
        // keep defaults
      }
      reports.push({
        rawUrl,
        cleanUrl: rawUrl,
        strippedTrackers: [],
        scheme: 'upi',
        subdomain: '',
        rootDomain: pa,
        publicSuffix: '',
        isPunycode: false,
        isRawIp: false,
        isShortener: false,
        isUpiCollect: true,
        risk: 'high',
        reasons: [
          `UPI payment link to "${pa}"${am ? ` for ₹${am}` : ''} — approving a UPI request DEBITS your account`,
        ],
      });
      continue;
    }

    if (/^intent:\/\//i.test(rawUrl)) {
      reports.push({
        rawUrl,
        cleanUrl: rawUrl,
        strippedTrackers: [],
        scheme: 'intent',
        subdomain: '',
        rootDomain: 'android-intent',
        publicSuffix: '',
        isPunycode: false,
        isRawIp: false,
        isShortener: false,
        risk: 'high',
        reasons: ['Android intent:// deep-link can launch hidden system/payment activities directly'],
      });
      continue;
    }

    const normalized = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
    let parsed: URL;
    try {
      parsed = new URL(normalized);
    } catch {
      reports.push({
        rawUrl,
        cleanUrl: rawUrl,
        strippedTrackers: [],
        scheme: 'invalid',
        subdomain: '',
        rootDomain: rawUrl,
        publicSuffix: '',
        isPunycode: false,
        isRawIp: false,
        isShortener: false,
        risk: 'high',
        reasons: ['Malformed link structure'],
      });
      continue;
    }

    const host = parsed.hostname.toLowerCase();
    const dom = parseDomain(host);
    const hasAuthoritySpoof = Boolean(parsed.username || parsed.password);
    const isPunycode = host.includes('xn--') || /[^\x20-\x7E]/.test(host);
    const isRawIp = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
    const rootDomain = dom.domain ?? host;
    const subdomain = dom.subdomain ?? '';
    const publicSuffix = dom.publicSuffix ?? '';
    const isShortener = SHORTENERS.has(rootDomain);
    const inThreatBloom = isKnownThreatDomain(host) || isKnownThreatDomain(rootDomain);
    const spoofedBrand = detectTyposquatBrand(rootDomain);

    const strippedTrackers: string[] = [];
    const clean = new URL(parsed.toString());
    clean.username = '';
    clean.password = '';
    for (const param of TRACKING_PARAMS) {
      if (clean.searchParams.has(param)) {
        strippedTrackers.push(param);
        clean.searchParams.delete(param);
      }
    }

    const reasons: string[] = [];
    let risk: RiskLevel = 'low';

    if (hasAuthoritySpoof) {
      reasons.push(`Embedded "@${host}" credential spoof hides true destination`);
      risk = 'high';
    }
    if (inThreatBloom) {
      reasons.push('Matched signed phishing/malware Bloom feed');
      risk = 'high';
    }
    if (spoofedBrand) {
      reasons.push(`Typosquatting lookalike mimicking ${spoofedBrand}`);
      risk = 'high';
    }
    if (parsed.protocol === 'http:') {
      reasons.push('Unencrypted HTTP link (not HTTPS)');
      if (risk === 'low') risk = 'warn';
    }
    if (isRawIp) {
      reasons.push('Raw IP address host instead of company domain');
      risk = 'high';
    }
    if (isPunycode) {
      reasons.push('Punycode / Unicode lookalike characters detected');
      risk = 'high';
    }
    if (isShortener) {
      reasons.push('URL shortener hides final destination');
      if (risk === 'low') risk = 'warn';
    }
    if (RISKY_TLDS.has(publicSuffix)) {
      reasons.push(`High-abuse ".${publicSuffix}" domain extension`);
      if (risk === 'low') risk = 'warn';
    }
    if (subdomain.split('.').length >= 2 || /login|verify|kyc|secure|update/i.test(subdomain)) {
      reasons.push(`Deceptive subdomain prefix "${subdomain}"`);
      risk = 'high';
    }
    if (reasons.length === 0) {
      reasons.push('Standard domain structure (still confirm sender identity)');
    }

    reports.push({
      rawUrl,
      cleanUrl: clean.toString(),
      strippedTrackers,
      scheme: parsed.protocol.replace(':', ''),
      subdomain,
      rootDomain,
      publicSuffix,
      isPunycode,
      isRawIp,
      isShortener,
      hasAuthoritySpoof,
      spoofedBrand,
      risk,
      reasons,
    });
  }

  return reports;
}
