/**
 * CheckFirst Thin Free-Tier Edge Worker (Cloudflare Workers — 100k req/day free)
 * 1. GET /api/unshorten?url=... : Safely resolves redirect hops on the edge via HEAD-only requests
 *    so user phone IPs are never leaked to phishers. Enforces strict SSRF protection.
 * 2. GET /api/health : Worker health probe.
 */

export interface Env {
  ALLOWED_ORIGIN?: string;
}

const MAX_HOPS = 6;
const HOP_TIMEOUT_MS = 3500;

export function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h === '::' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;

  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Cloud metadata & link-local
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  }
  return false;
}

function corsHeaders(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json; charset=utf-8',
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
      }

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) break;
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
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    const url = new URL(request.url);
    if (url.pathname === '/api/health') {
      return new Response(JSON.stringify({ ok: true, service: 'checkfirst-edge-api' }), {
        headers: corsHeaders(env),
      });
    }

    if (url.pathname === '/api/unshorten') {
      const target = url.searchParams.get('url');
      if (!target || target.length > 2048) {
        return new Response(JSON.stringify({ ok: false, error: 'Missing or oversized url query parameter' }), {
          status: 400,
          headers: corsHeaders(env),
        });
      }
      const result = await resolveRedirectChain(target);
      return new Response(JSON.stringify(result, null, 2), {
        status: result.ok ? 200 : 400,
        headers: {
          ...corsHeaders(env),
          'Cache-Control': 'public, max-age=600',
        },
      });
    }

    return new Response(JSON.stringify({ ok: false, error: 'Not found' }), {
      status: 404,
      headers: corsHeaders(env),
    });
  },
};
