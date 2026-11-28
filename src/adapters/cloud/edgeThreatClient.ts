import {
  loadVerifiedBloomFeed,
  verifyThreatFeedSignature,
  type SignedThreatFeed,
} from '../../core/engines/bloomThreatEngine';

const EDGE_API_URL = import.meta.env.VITE_EDGE_API_URL as string | undefined;

export interface EdgeUnshortenResult {
  ok: boolean;
  rawUrl: string;
  finalUrl: string;
  hops: string[];
  blockedReason?: string;
}

export async function syncLocalThreatFeed(publicKeyB64: string): Promise<{ loaded: boolean; domains: number; verified: boolean }> {
  if (!publicKeyB64 || !publicKeyB64.trim()) {
    return { loaded: false, domains: 0, verified: false };
  }
  try {
    const endpoint = EDGE_API_URL ? `${EDGE_API_URL.replace(/\/$/, '')}/threat-feed.json` : '/threat-feed.json';
    const res = await fetch(endpoint, { cache: 'no-cache' });
    if (!res.ok) return { loaded: false, domains: 0, verified: false };
    const feed = (await res.json()) as SignedThreatFeed;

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
  const res = await fetch(`${base}/api/unshorten?url=${encodeURIComponent(rawUrl)}`);
  const data = (await res.json()) as EdgeUnshortenResult;
  return data;
}
