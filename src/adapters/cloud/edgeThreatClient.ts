import {
  loadVerifiedBloomFeed,
  verifyThreatFeedSignature,
  type SignedThreatFeed,
} from '../../core/engines/bloomThreatEngine';

const EDGE_API_URL = import.meta.env.VITE_EDGE_API_URL as string | undefined;
const ENV_THREAT_FEED_URL = import.meta.env.VITE_THREAT_FEED_URL as string | undefined;
const STORAGE_FEED_URL_KEY = 'checkfirst_threat_feed_url';

export interface EdgeUnshortenResult {
  ok: boolean;
  rawUrl: string;
  finalUrl: string;
  hops: string[];
  blockedReason?: string;
}

export function getConfiguredThreatFeedUrl(): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(STORAGE_FEED_URL_KEY)?.trim();
      if (saved && isSafeFeedUrl(saved)) return saved;
    }
  } catch {
    // Ignore restricted storage contexts
  }
  if (ENV_THREAT_FEED_URL) {
    const envUrl = ENV_THREAT_FEED_URL.trim();
    if (isSafeFeedUrl(envUrl)) return envUrl;
  }
  if (EDGE_API_URL) {
    const candidate = `${EDGE_API_URL.trim().replace(/\/$/, '')}/threat-feed.json`;
    if (isSafeFeedUrl(candidate)) return candidate;
  }
  return null;
}

const MAX_FEED_BODY_BYTES = 512 * 1024;
const MAX_FEED_URL_CHARS = 2048;

/** Mirrors Kotlin NativeUrlFastGuard.isSafeFeedUrl: HTTPS, port 443 only, no userinfo/fragment/IP/localhost/underscore/backslash. */
export function isSafeFeedUrl(rawUrl: string): boolean {
  try {
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > MAX_FEED_URL_CHARS || /[\s\\]/.test(trimmed)) return false;
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password || u.hash) return false;
    if (u.port && u.port !== '443') return false;
    const host = u.hostname.toLowerCase();
    if (!host || host.endsWith('.') || host === 'localhost' || host.endsWith('.localhost')) return false;
    if (host.includes('_') || !host.includes('.')) return false;
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(':') || host.startsWith('[')) return false;
    return true;
  } catch {
    return false;
  }
}

export function setCustomThreatFeedUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed && !isSafeFeedUrl(trimmed)) {
    throw new Error('Threat feed URL must be a public https:// host (no IP, localhost, or credentials).');
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    if (trimmed) window.localStorage.setItem(STORAGE_FEED_URL_KEY, trimmed);
    else window.localStorage.removeItem(STORAGE_FEED_URL_KEY);
  }
  return trimmed;
}

export async function readResponseTextBounded(
  res: Pick<Response, 'body' | 'text'>,
  maxBytes: number = MAX_FEED_BODY_BYTES
): Promise<string | null> {
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => {});
            return null;
          }
          chunks.push(decoder.decode(value, { stream: true }));
        }
      }
      chunks.push(decoder.decode());
      return chunks.join('');
    } catch {
      await reader.cancel().catch(() => {});
      return null;
    }
  }
  const text = await res.text();
  return text.length <= maxBytes ? text : null;
}

export async function syncLocalThreatFeed(publicKeyB64: string): Promise<{ loaded: boolean; domains: number; verified: boolean }> {
  if (!publicKeyB64 || !publicKeyB64.trim()) {
    return { loaded: false, domains: 0, verified: false };
  }
  try {
    const configured = getConfiguredThreatFeedUrl();
    const endpoint = configured ?? (EDGE_API_URL ? `${EDGE_API_URL.replace(/\/$/, '')}/threat-feed.json` : '/threat-feed.json');
    if (endpoint !== '/threat-feed.json' && !isSafeFeedUrl(endpoint)) {
      return { loaded: false, domains: 0, verified: false };
    }
    const res = await fetch(endpoint, {
      cache: 'no-cache',
      redirect: 'error',
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(8000) : undefined,
    });
    if (!res.ok) return { loaded: false, domains: 0, verified: false };
    const rawBody = await readResponseTextBounded(res, MAX_FEED_BODY_BYTES);
    if (rawBody == null) {
      return { loaded: false, domains: 0, verified: false };
    }
    const feed = JSON.parse(rawBody) as SignedThreatFeed;

    const verified = await verifyThreatFeedSignature(feed, publicKeyB64);
    if (!verified) {
      return { loaded: false, domains: 0, verified: false };
    }

    loadVerifiedBloomFeed(feed);
    return { loaded: true, domains: feed.domainCount, verified };
  } catch {
    return { loaded: false, domains: 0, verified: false };
  }
}

export function isEdgeUnshortenerConfigured(): boolean {
  return Boolean(EDGE_API_URL && EDGE_API_URL.trim().length > 8);
}

export async function safeUnshortenUrlViaEdge(rawUrl: string): Promise<EdgeUnshortenResult> {
  if (!EDGE_API_URL) {
    throw new Error('Add VITE_EDGE_API_URL in .env pointing to your Cloudflare Worker to safely unshorten links.');
  }
  const base = EDGE_API_URL.replace(/\/$/, '');
  const res = await fetch(`${base}/api/unshorten?url=${encodeURIComponent(rawUrl)}`, {
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  const body = await readResponseTextBounded(res, 64 * 1024);
  if (!body) {
    throw new Error('Edge unshorten response exceeded 64 KB limit.');
  }
  return JSON.parse(body) as EdgeUnshortenResult;
}
