/**
 * Offline Bloom-Filter Threat Feed & Ed25519 Signature Verifier.
 * Allows instant 0ms on-device domain lookup against URLhaus/OpenPhish feeds
 * while cryptographically rejecting tampered feeds.
 */

export interface SignedThreatFeed {
  schemaVersion: 1;
  generatedAtUtc: string;
  sourceCount: number;
  domainCount: number;
  bitCount: number;
  hashCount: number;
  bloomBase64: string;
  algorithm: 'Ed25519';
  signatureB64: string;
}

export { THREAT_FEED_PUBLIC_KEY_B64 } from './threatFeedKey';

function fnv1a32(str: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function buildBloomFilterBytes(domains: string[], bitCount = 32768, hashCount = 5): Uint8Array {
  const bytes = new Uint8Array(Math.ceil(bitCount / 8));
  for (const raw of domains) {
    const d = raw.trim().toLowerCase();
    if (!d) continue;
    const h1 = fnv1a32(d, 0x811c9dc5);
    const h2 = fnv1a32(d, 0x9e3779b1) | 1;
    for (let k = 0; k < hashCount; k++) {
      const bit = (h1 + Math.imul(k, h2)) >>> 0;
      const idx = bit % bitCount;
      bytes[idx >> 3] |= 1 << (idx & 7);
    }
  }
  return bytes;
}

export function checkDomainInBloom(
  domain: string,
  bloomBytes: Uint8Array,
  bitCount: number,
  hashCount: number
): boolean {
  const d = domain.trim().toLowerCase();
  if (!d || bloomBytes.length === 0) return false;
  const h1 = fnv1a32(d, 0x811c9dc5);
  const h2 = fnv1a32(d, 0x9e3779b1) | 1;
  for (let k = 0; k < hashCount; k++) {
    const bit = (h1 + Math.imul(k, h2)) >>> 0;
    const idx = bit % bitCount;
    if ((bloomBytes[idx >> 3] & (1 << (idx & 7))) === 0) return false;
  }
  return true;
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function canonicalThreatPayload(feed: Omit<SignedThreatFeed, 'signatureB64'>): string {
  return JSON.stringify({
    schemaVersion: feed.schemaVersion,
    generatedAtUtc: feed.generatedAtUtc,
    sourceCount: feed.sourceCount,
    domainCount: feed.domainCount,
    bitCount: feed.bitCount,
    hashCount: feed.hashCount,
    bloomBase64: feed.bloomBase64,
    algorithm: feed.algorithm,
  });
}

export const FEED_MAX_FUTURE_MS = 24 * 60 * 60 * 1000;
export const FEED_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const LAST_FEED_GEN_KEY = 'cf_threat_feed_gen_ms';

/**
 * Pure threat-feed freshness/rollback decision (mirrors Kotlin NativeUrlFastGuard.feedRejectionReason).
 * Returns a human-readable rejection reason, or null to accept.
 */
export function feedRejectionReason(
  incomingGenMs: number,
  storedGenMs: number | null,
  nowMs: number = Date.now()
): string | null {
  if (!Number.isFinite(incomingGenMs)) return 'invalid feed timestamp';
  if (incomingGenMs > nowMs + FEED_MAX_FUTURE_MS) return 'feed dated in the future';
  if (nowMs - incomingGenMs > FEED_MAX_AGE_MS) return 'feed stale';
  const prev = storedGenMs != null && storedGenMs <= nowMs + FEED_MAX_FUTURE_MS ? storedGenMs : null;
  if (prev != null && incomingGenMs < prev) return 'feed rollback';
  return null;
}

export async function verifyThreatFeedSignature(
  feed: SignedThreatFeed,
  spkiPublicKeyB64: string
): Promise<boolean> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return false;
  if (!feed.signatureB64 || feed.algorithm !== 'Ed25519') return false;
  try {
    const keyBytes = base64ToBytes(spkiPublicKeyB64);
    const key = await crypto.subtle.importKey(
      'spki',
      keyBytes as unknown as BufferSource,
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    const sig = base64ToBytes(feed.signatureB64);
    const data = new TextEncoder().encode(canonicalThreatPayload(feed));
    return await crypto.subtle.verify('Ed25519', key, sig as unknown as BufferSource, data);
  } catch {
    return false;
  }
}

// Built-in synchronous seed Bloom filter for instant zero-network checks even before CDN fetch
const SEED_THREAT_DOMAINS = [
  'hdfc-kyc-verify.xyz',
  'sbi-yono-update.xyz',
  'icici-kyc-portal.top',
  'paypa1-secure-login.com',
  'arnazon-order-refund.click',
  'indiapost-customs-fee.xyz',
  'fedex-parcel-hold.top',
  'dhl-delivery-fee.click',
  'uidai-aadhaar-update.xyz',
  'incometax-refund-claim.top',
  'netflix-billing-verify.xyz',
  'appleid-locked-support.click',
];

const SEED_BIT_COUNT = 8192;
const SEED_HASH_COUNT = 5;
const SEED_BLOOM = buildBloomFilterBytes(SEED_THREAT_DOMAINS, SEED_BIT_COUNT, SEED_HASH_COUNT);

let activeFeed: { bytes: Uint8Array; bitCount: number; hashCount: number } = {
  bytes: SEED_BLOOM,
  bitCount: SEED_BIT_COUNT,
  hashCount: SEED_HASH_COUNT,
};

export function loadVerifiedBloomFeed(feed: SignedThreatFeed, nowMs: number = Date.now()): void {
  if (
    !Number.isInteger(feed.bitCount) ||
    feed.bitCount < 1024 ||
    feed.bitCount > 4_194_304 ||
    !Number.isInteger(feed.hashCount) ||
    feed.hashCount < 1 ||
    feed.hashCount > 12
  ) {
    throw new Error('Rejected malformed Bloom threat feed bounds.');
  }
  const incomingGenMs = Date.parse(feed.generatedAtUtc);
  let storedGenMs: number | null = null;
  try {
    const rawStored = typeof window !== 'undefined' ? window.localStorage?.getItem(LAST_FEED_GEN_KEY) : null;
    if (rawStored) {
      const parsed = Number(rawStored);
      if (Number.isFinite(parsed)) storedGenMs = parsed;
    }
  } catch {
    // Ignore storage restriction
  }
  const rejection = feedRejectionReason(incomingGenMs, storedGenMs, nowMs);
  if (rejection) {
    throw new Error(`Rejected threat feed: ${rejection}.`);
  }
  const bytes = base64ToBytes(feed.bloomBase64);
  if (bytes.length * 8 < feed.bitCount) {
    throw new Error('Rejected truncated Bloom threat feed payload.');
  }
  activeFeed = {
    bytes,
    bitCount: feed.bitCount,
    hashCount: feed.hashCount,
  };
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(LAST_FEED_GEN_KEY, String(incomingGenMs));
    }
  } catch {
    // Ignore storage restriction
  }
}

export function isKnownThreatDomain(rootOrFullHost: string): boolean {
  const clean = rootOrFullHost.trim().toLowerCase();
  if (!clean) return false;
  return (
    checkDomainInBloom(clean, activeFeed.bytes, activeFeed.bitCount, activeFeed.hashCount) ||
    SEED_THREAT_DOMAINS.includes(clean)
  );
}
