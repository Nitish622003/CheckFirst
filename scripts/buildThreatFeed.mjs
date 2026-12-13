import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const OUT_FEED = path.resolve('public/threat-feed.json');
const OUT_KEY_TS = path.resolve('src/core/engines/threatFeedKey.ts');
// P0-1 fix (2026-12-12): the public key MUST be emitted to all three builds in sync.
// Previously only the TS constant was rewritten (and only on the no-secret local path),
// so Kotlin/Java guards kept verifying against a stale key forever.
const OUT_KEY_KT = path.resolve(
  'mobile/app/src/main/java/app/checkfirst/shield/native/NativeUrlFastGuard.kt',
);
const OUT_KEY_JAVA = path.resolve(
  'android/app/src/main/java/app/checkfirst/shield/NativeUrlFastGuard.java',
);
const KEY_RE = /MCowBQYDK2VwAyEA[0-9A-Za-z+/=]+/;

const CURATED_SEED_DOMAINS = [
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

function fnv1a32(str, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function buildBloom(domains, bitCount = 65536, hashCount = 5) {
  const bytes = new Uint8Array(Math.ceil(bitCount / 8));
  for (const d of domains) {
    const h1 = fnv1a32(d, 0x811c9dc5);
    const h2 = fnv1a32(d, 0x9e3779b1) | 1;
    for (let k = 0; k < hashCount; k++) {
      const bit = (h1 + Math.imul(k, h2)) >>> 0;
      const idx = bit % bitCount;
      bytes[idx >> 3] |= 1 << (idx & 7);
    }
  }
  return Buffer.from(bytes).toString('base64');
}

async function fetchOpenPhishDomains() {
  const domains = new Set(CURATED_SEED_DOMAINS);
  let sourcesLoaded = 1;
  const feeds = [
    'https://openphish.com/feed.txt',
    'https://urlhaus.abuse.ch/downloads/text_online/',
  ];
  for (const url of feeds) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const txt = await res.text();
      sourcesLoaded++;
      for (const line of txt.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        try {
          const u = new URL(trimmed);
          if (u.hostname) domains.add(u.hostname.toLowerCase());
        } catch {
          // skip malformed
        }
        if (domains.size >= 12000) break;
      }
    } catch {
      // keep offline seed cleanly
    }
  }
  return { domains: Array.from(domains), sourcesLoaded };
}

async function writeKeyConst(file, b64) {
  const src = await fs.readFile(file, 'utf8');
  if (!KEY_RE.test(src)) {
    throw new Error(`No THREAT_FEED_PUBLIC_KEY_B64 constant found in ${file} — refusing to guess.`);
  }
  await fs.writeFile(file, src.replace(KEY_RE, b64));
}

async function main() {
  const { domains, sourcesLoaded } = await fetchOpenPhishDomains();
  const bitCount = domains.length > 2000 ? 262144 : 32768;
  const hashCount = 5;
  const bloomBase64 = buildBloom(domains, bitCount, hashCount);

  const payload = {
    schemaVersion: 1,
    generatedAtUtc: new Date().toISOString(),
    sourceCount: sourcesLoaded,
    domainCount: domains.length,
    bitCount,
    hashCount,
    bloomBase64,
    algorithm: 'Ed25519',
  };

  let privateKey;
  let publicSpkiB64;

  if (process.env.THREAT_FEED_PRIVATE_KEY_PEM) {
    privateKey = crypto.createPrivateKey(process.env.THREAT_FEED_PRIVATE_KEY_PEM);
    const pub = crypto.createPublicKey(privateKey);
    publicSpkiB64 = Buffer.from(pub.export({ type: 'spki', format: 'der' })).toString('base64');
  } else if (process.env.THREAT_FEED_PRIVATE_KEY_FILE) {
    // Local dev: sign with a stable keypair file (gitignored *.pem) instead of minting a
    // fresh ephemeral key every run — that was the other half of the P0-1 drift bug.
    const pem = await fs.readFile(process.env.THREAT_FEED_PRIVATE_KEY_FILE, 'utf8');
    privateKey = crypto.createPrivateKey(pem);
    const pub = crypto.createPublicKey(privateKey);
    publicSpkiB64 = Buffer.from(pub.export({ type: 'spki', format: 'der' })).toString('base64');
  } else {
    throw new Error(
      'Refusing to mint an ephemeral Ed25519 keypair (that silently invalidated every installed ' +
        'build\'s pinned key — P0-1). Set THREAT_FEED_PRIVATE_KEY_PEM (CI secret) or ' +
        'THREAT_FEED_PRIVATE_KEY_FILE=/path/to/key.pem (local, gitignored) and re-run.',
    );
  }

  // Emit the SAME public key to all three builds (web TS, Kotlin, Capacitor Java). Runs on
  // every path above — CI secret included — so the constants can never drift apart again.
  await writeKeyConst(OUT_KEY_TS, publicSpkiB64);
  await writeKeyConst(OUT_KEY_KT, publicSpkiB64);
  await writeKeyConst(OUT_KEY_JAVA, publicSpkiB64);

  const canonical = JSON.stringify(payload);
  const sig = crypto.sign(null, Buffer.from(canonical), privateKey).toString('base64');

  const signedFeed = { ...payload, signatureB64: sig };
  await fs.mkdir(path.dirname(OUT_FEED), { recursive: true });
  await fs.writeFile(OUT_FEED, JSON.stringify(signedFeed, null, 2));
  console.log(`Built signed threat feed: ${domains.length} domains across ${sourcesLoaded} source(s) -> ${OUT_FEED}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
