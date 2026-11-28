/**
 * CheckFirst Thin Free-Tier Edge Worker (Cloudflare Workers — 100k req/day free)
 * 1. GET /api/unshorten?url=... : Safely resolves redirect hops on the edge via HEAD-only requests
 *    so user phone IPs are never leaked to phishers. Enforces strict SSRF, @-authority, CGNAT,
 *    IPv6-mapped IPv4, response-drain, and per-IP rate limiting.
 * 2. GET /api/health : Worker health probe.
 */

export interface Env {
  ALLOWED_ORIGIN?: string;
}

const MAX_HOPS = 6;
const HOP_TIMEOUT_MS = 3500;
const RATE_WINDOW_MS = 60_000;
const MAX_REQ_PER_WINDOW = 30;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    if (rateBuckets.size > 2000) rateBuckets.clear();
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_REQ_PER_WINDOW) return false;
  entry.count++;
  return true;
}

function isBlockedIpv4Tuple(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // Cloud metadata & link-local
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

export function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (
    !h ||
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.arpa') ||
    h.endsWith('.nip.io') ||
    h.endsWith('.sslip.io')
  ) {
    return true;
  }

  // IPv6 loopback, unspecified, link-local, unique-local, NAT64, IPv4-mapped
  if (
    h === '::1' ||
    h === '::' ||
    h.startsWith('fe80:') ||
    h.startsWith('fc') ||
    h.startsWith('fd') ||
    h.startsWith('64:ff9b:')
  ) {
    return true;
  }

  // Dotted IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
  if (h.startsWith('::ffff:')) {
    const tail = h.slice('::ffff:'.length);
    const v4 = tail.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (v4) {
      return isBlockedIpv4Tuple(Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4]));
    }
    const hexPair = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexPair) {
      const hi = parseInt(hexPair[1], 16);
      const lo = parseInt(hexPair[2], 16);
      return isBlockedIpv4Tuple((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
    }
    return true;
  }

  // Standard IPv4 dotted quad
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    return isBlockedIpv4Tuple(Number(ipv4[1]), Number(ipv4[2]), Number(ipv4[3]), Number(ipv4[4]));
  }

  // Integer / hex single-token IPv4 forms (e.g. 2130706433 or 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/.test(h)) {
    const num = h.startsWith('0x') ? parseInt(h.slice(2), 16) : Number(h);
    if (!Number.isFinite(num) || num < 0 || num > 0xffffffff) return true;
    return isBlockedIpv4Tuple((num >>> 24) & 0xff, (num >>> 16) & 0xff, (num >>> 8) & 0xff, num & 0xff);
  }

  return false;
}

function corsHeaders(env: Env, requestOrigin: string | null): Record<string, string> {
  const configured = env.ALLOWED_ORIGIN?.trim() || '*';
  const allowOrigin =
    configured === '*'
      ? '*'
      : requestOrigin && configured.split(',').map((s) => s.trim()).includes(requestOrigin)
        ? requestOrigin
        : configured.split(',')[0].trim();

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
}

export async function resolveRedirectChain(rawUrl: string): Promise<{
  ok: boolean;
  rawUrl: string;
  finalUrl: string;
  hops: string[];
  blockedReason?: string;
}> {
  let current: URL;
  try {
    current = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
  } catch {
    return { ok: false, rawUrl, finalUrl: rawUrl, hops: [], blockedReason: 'Invalid URL syntax' };
  }

  if (current.protocol !== 'http:' && current.protocol !== 'https:') {
    return { ok: false, rawUrl, finalUrl: rawUrl, hops: [], blockedReason: 'Only http/https protocols allowed' };
  }
  if (current.username || current.password) {
    return { ok: false, rawUrl, finalUrl: current.toString(), hops: [], blockedReason: 'Blocked URL containing embedded credentials (@ spoof)' };
  }

  const hops: string[] = [current.toString()];

  for (let i = 0; i < MAX_HOPS; i++) {
    if (isPrivateOrBlockedHost(current.hostname)) {
      return {
        ok: false,
        rawUrl,
        finalUrl: current.toString(),
        hops,
        blockedReason: 'Blocked private/internal destination',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HOP_TIMEOUT_MS);

    try {
      let res = await fetch(current.toString(), {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'CheckFirst-EdgeLinkGuard/1.0' },
      });
      await res.body?.cancel?.();

      if (res.status === 405 || res.status === 501) {
        res = await fetch(current.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'CheckFirst-EdgeLinkGuard/1.0',
            Range: 'bytes=0-0',
          },
        });
        await res.body?.cancel?.();
      }

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc || loc.length > 2048) break;
        const nextUrl = new URL(loc, current);
        if (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') {
          return {
            ok: false,
            rawUrl,
            finalUrl: nextUrl.toString(),
            hops,
            blockedReason: 'Redirect switched to non-web protocol',
          };
        }
        if (nextUrl.username || nextUrl.password) {
          return {
            ok: false,
            rawUrl,
            finalUrl: nextUrl.toString(),
            hops,
            blockedReason: 'Redirect injected @ credential spoof',
          };
        }
        current = nextUrl;
        hops.push(current.toString());
        continue;
      }
      break;
    } catch {
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: true,
    rawUrl,
    finalUrl: current.toString(),
    hops,
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const reqOrigin = request.headers.get('Origin');
    const headers = corsHeaders(env, reqOrigin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== 'GET') {
      return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), { status: 405, headers });
    }

    const url = new URL(request.url);
    if (url.pathname === '/api/health') {
      return new Response(JSON.stringify({ ok: true, service: 'checkfirst-edge-api' }), { headers });
    }

    if (url.pathname === '/api/unshorten') {
      const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
      if (!checkIpRateLimit(clientIp)) {
        return new Response(JSON.stringify({ ok: false, error: 'Rate limit exceeded' }), { status: 429, headers });
      }
      const target = url.searchParams.get('url');
      if (!target || target.length > 2048) {
        return new Response(JSON.stringify({ ok: false, error: 'Missing or oversized url query parameter' }), {
          status: 400,
          headers,
        });
      }
      const result = await resolveRedirectChain(target);
      return new Response(JSON.stringify(result, null, 2), {
        status: result.ok ? 200 : 400,
        headers: {
          ...headers,
          'Cache-Control': result.ok ? 'public, max-age=300' : 'no-store',
        },
      });
    }

    return new Response(JSON.stringify({ ok: false, error: 'Not found' }), {
      status: 404,
      headers,
    });
  },
};
