import { parse as parseDomain } from 'tldts';
import type { RiskLevel, UrlXRayReport } from '../domain/types';
import { isKnownThreatDomain } from './bloomThreatEngine';

const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'rb.gy', 'cutt.ly', 'is.gd', 'ow.ly', 'shorturl.at']);
const RISKY_TLDS = new Set(['xyz', 'top', 'click', 'loan', 'buzz', 'support', 'tk', 'ml', 'ga', 'cf', 'gq', 'vip']);
const TRACKING_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'mc_cid', 'mc_eid', 'igshid'];

export function inspectUrlsXRay(text: string): UrlXRayReport[] {
  const rawMatches = text.match(/https?:\/\/[^\s<>"')]+|(?:www\.)[^\s<>"')]+/gi) ?? [];
  const unique = Array.from(new Set(rawMatches.slice(0, 10)));
  const reports: UrlXRayReport[] = [];

  for (const rawUrl of unique) {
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
    const isPunycode = host.includes('xn--') || /[^\x20-\x7E]/.test(host);
    const isRawIp = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
    const rootDomain = dom.domain ?? host;
    const subdomain = dom.subdomain ?? '';
    const publicSuffix = dom.publicSuffix ?? '';
    const isShortener = SHORTENERS.has(rootDomain);
    const inThreatBloom = isKnownThreatDomain(host) || isKnownThreatDomain(rootDomain);

    const strippedTrackers: string[] = [];
    const clean = new URL(parsed.toString());
    for (const param of TRACKING_PARAMS) {
      if (clean.searchParams.has(param)) {
        strippedTrackers.push(param);
        clean.searchParams.delete(param);
      }
    }

    const reasons: string[] = [];
    let risk: RiskLevel = 'low';

    if (inThreatBloom) {
      reasons.push('Matched signed phishing/malware Bloom feed');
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
      risk,
      reasons,
    });
  }

  return reports;
}
