import type { AnalysisReport, FindingItem, RiskLevel } from '../domain/types';
import { newId, nowUtc } from '../utils/ids';

export interface DangerousPermRule {
  perm: string;
  tag: string;
  severity: RiskLevel;
  weight: number;
  title: string;
  detail: string;
}

const DANGEROUS_PERMS: DangerousPermRule[] = [
  {
    perm: 'android.permission.READ_SMS',
    tag: 'OTP STEALER RISK',
    severity: 'high',
    weight: 42,
    title: 'Requests permission to READ ALL SMS messages (bank OTPs)',
    detail: 'WhatsApp scam APKs (fake KYC/wedding invites) use READ_SMS to steal banking OTPs silently.',
  },
  {
    perm: 'android.permission.RECEIVE_SMS',
    tag: 'SMS INTERCEPT',
    severity: 'high',
    weight: 38,
    title: 'Can intercept incoming SMS alerts in real time',
    detail: 'Allows malware to capture and hide incoming verification codes before you see them.',
  },
  {
    perm: 'android.permission.BIND_ACCESSIBILITY_SERVICE',
    tag: 'REMOTE TAKEOVER',
    severity: 'high',
    weight: 48,
    title: 'Requests Accessibility Service control (can tap & read your screen)',
    detail: 'Banking trojans abuse Accessibility access to operate UPI/banking apps without your consent.',
  },
  {
    perm: 'android.permission.REQUEST_INSTALL_PACKAGES',
    tag: 'DROPPER RISK',
    severity: 'high',
    weight: 30,
    title: 'Can install additional hidden APK apps on your phone',
    detail: 'Used by dropper malware to pull down secondary spyware after installation.',
  },
  {
    perm: 'android.permission.SYSTEM_ALERT_WINDOW',
    tag: 'SCREEN OVERLAY',
    severity: 'warn',
    weight: 22,
    title: 'Can draw invisible overlays over banking or login screens',
    detail: 'Fake overlays trick users into typing PINs and passwords into attacker forms.',
  },
  {
    perm: 'android.permission.SEND_SMS',
    tag: 'SPREADS VIA SMS',
    severity: 'warn',
    weight: 20,
    title: 'Can send SMS messages using your SIM card',
    detail: 'Malware forwards scam links to your contacts automatically or runs up carrier charges.',
  },
  {
    perm: 'android.permission.READ_CONTACTS',
    tag: 'HARVESTS CONTACTS',
    severity: 'warn',
    weight: 12,
    title: 'Reads your entire phone contact list',
    detail: 'Often used to spam your family/friends or power extortion scams.',
  },
  {
    perm: 'android.permission.READ_CALL_LOG',
    tag: 'CALL SPYWARE',
    severity: 'warn',
    weight: 15,
    title: 'Reads your personal call history',
    detail: 'Unnecessary for routine utilities, wedding invites, or KYC documents.',
  },
];

function decodeStringsFromBinaryManifest(bytes: Uint8Array): string {
  // Binary AXML stores strings in UTF-16LE (and occasionally UTF-8) pools
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  let utf16: string;
  try {
    // Strip null bytes after ASCII chars inside UTF-16LE slices
    const evenLen = bytes.length - (bytes.length % 2);
    utf16 = new TextDecoder('utf-16le', { fatal: false }).decode(bytes.subarray(0, evenLen));
  } catch {
    utf16 = '';
  }
  return `${utf8}\n${utf16}`.replace(/\0+/g, '');
}

const MAX_MANIFEST_COMPRESSED_BYTES = 8 * 1024 * 1024;
const MAX_MANIFEST_UNCOMPRESSED_BYTES = 8 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 1500;

const OFFICIAL_ANDROID_PACKAGES: Array<{ pkgPrefix: string; label: string; trustedSigners: string[] }> = [
  { pkgPrefix: 'com.whatsapp', label: 'WhatsApp', trustedSigners: ['38a0f7d505fe18fe64fbf8e72b7f7c'] },
  { pkgPrefix: 'com.sbi', label: 'State Bank of India', trustedSigners: [] },
  { pkgPrefix: 'com.snapwork.hdfc', label: 'HDFC Bank', trustedSigners: [] },
  { pkgPrefix: 'com.csam.icici', label: 'ICICI iMobile', trustedSigners: [] },
  { pkgPrefix: 'in.gov.uidai', label: 'mAadhaar / UIDAI', trustedSigners: [] },
  { pkgPrefix: 'com.phonepe', label: 'PhonePe', trustedSigners: [] },
  { pkgPrefix: 'net.one97.paytm', label: 'Paytm', trustedSigners: [] },
];

async function inflateRawBounded(compressed: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined' || compressed.length > MAX_MANIFEST_COMPRESSED_BYTES) return null;
  try {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    await writer.write(compressed as unknown as BufferSource);
    await writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    if (buf.byteLength > MAX_MANIFEST_UNCOMPRESSED_BYTES) return null;
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

/**
 * Pure TypeScript ZIP local-header scanner with anti-ZIP-bomb entry caps and nested-APK dropper checks.
 */
export async function extractPermissionsFromApkBuffer(buffer: ArrayBuffer): Promise<{
  isValidApkZip: boolean;
  foundManifest: boolean;
  permissions: string[];
  hasEmbeddedApk: boolean;
  zipBombFlag: boolean;
}> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let offset = 0;
  let entries = 0;
  let foundManifest = false;
  let isValidApkZip = false;
  let hasEmbeddedApk = false;
  let zipBombFlag = false;
  let manifestRaw: Uint8Array | null = null;

  // Walk ZIP local file headers (signature 0x04034b50) with strict ZIP bomb caps
  while (offset + 30 < bytes.length && entries < MAX_ZIP_ENTRIES) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    isValidApkZip = true;
    entries++;

    const method = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const uncompSize = view.getUint32(offset + 22, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    if (nameLen > 1024 || dataStart > bytes.length) break;

    const fileName = new TextDecoder('utf-8').decode(bytes.subarray(nameStart, nameStart + nameLen));
    if (uncompSize > 64 * 1024 * 1024 || (compSize > 0 && uncompSize / compSize > 120)) {
      zipBombFlag = true;
    }

    const lowName = fileName.toLowerCase();
    if (
      lowName !== 'androidmanifest.xml' &&
      (lowName.endsWith('.apk') || (lowName.startsWith('assets/') && /\.(dex|bin|jar)$/i.test(lowName)))
    ) {
      hasEmbeddedApk = true;
    }

    const dataEnd = Math.min(bytes.length, dataStart + compSize);
    if (fileName === 'AndroidManifest.xml' && compSize > 0 && compSize <= MAX_MANIFEST_COMPRESSED_BYTES) {
      foundManifest = true;
      const slice = bytes.subarray(dataStart, dataEnd);
      if (method === 0) {
        manifestRaw = slice;
      } else if (method === 8) {
        manifestRaw = await inflateRawBounded(slice);
      }
    }

    if (compSize === 0) break;
    offset = dataEnd;
  }

  const haystacks: string[] = [];
  if (manifestRaw) {
    haystacks.push(decodeStringsFromBinaryManifest(manifestRaw));
  } else {
    haystacks.push(decodeStringsFromBinaryManifest(bytes.subarray(0, Math.min(bytes.length, 450_000))));
  }

  const combined = haystacks.join('\n');
  const permissions = DANGEROUS_PERMS.filter((p) => combined.includes(p.perm)).map((p) => p.perm);

  return { isValidApkZip, foundManifest, permissions, hasEmbeddedApk, zipBombFlag };
}

export interface ApkExtraSignals {
  packageName?: string;
  signerSha256?: string;
  hasEmbeddedApk?: boolean;
  zipBombFlag?: boolean;
}

export function buildApkRiskReport(
  fileName: string,
  permissions: string[],
  rulepackVersion = '2026.11.2',
  extra?: ApkExtraSignals
): AnalysisReport {
  const findings: FindingItem[] = [];
  let score = 15; // Sideloading an APK from WhatsApp/chat is inherently elevated risk

  findings.push({
    tag: 'SIDELOAD APK',
    source: 'rule',
    severity: 'warn',
    title: `Android installer package inspected (${fileName})`,
    detail: 'Scammers routinely disguise banking malware as "KYC Update", "Wedding Invite", or "Traffic Challan" APKs on WhatsApp.',
  });

  if (extra?.hasEmbeddedApk) {
    score += 48;
    findings.push({
      tag: 'HIDDEN DROPPER PAYLOAD',
      source: 'rule',
      severity: 'high',
      title: 'Embedded secondary .apk/.dex binary hidden inside assets/',
      detail: 'Dropper malware hides secondary trojan APKs inside asset folders to bypass basic manifest scanners.',
    });
  }

  if (extra?.zipBombFlag) {
    score += 40;
    findings.push({
      tag: 'MALFORMED ZIP / BOMB',
      source: 'rule',
      severity: 'high',
      title: 'Suspicious extreme compression ratio or oversized archive header',
      detail: 'Crafted ZIP headers are used to crash scanners or hide malicious payloads.',
    });
  }

  if (extra?.packageName) {
    const impersonated = OFFICIAL_ANDROID_PACKAGES.find((o) => extra.packageName!.toLowerCase().startsWith(o.pkgPrefix));
    if (impersonated) {
      const sigLower = (extra.signerSha256 ?? '').toLowerCase();
      const trustedMatch = impersonated.trustedSigners.some((prefix) => sigLower.startsWith(prefix));
      if (!trustedMatch) {
        score += 50;
        findings.push({
          tag: 'CLONE / UNVERIFIED SIGNER',
          source: 'rule',
          severity: 'high',
          title: `Package ID mimics ${impersonated.label} (${extra.packageName}) without verified Play signature`,
          detail: extra.signerSha256
            ? `Signer SHA-256 ${extra.signerSha256.slice(0, 16)}... does not match official Play Store signing keys.`
            : 'Sideloaded banking/messaging packages outside Google Play are frequently trojan clones.',
          excerpt: extra.packageName,
        });
      }
    }
  }

  for (const rule of DANGEROUS_PERMS) {
    if (permissions.includes(rule.perm)) {
      score += rule.weight;
      findings.push({
        tag: rule.tag,
        source: 'rule',
        severity: rule.severity,
        title: rule.title,
        detail: rule.detail,
        excerpt: rule.perm,
      });
    }
  }

  const finalScore = Math.min(100, score);
  const riskLevel: RiskLevel =
    findings.some((f) => f.severity === 'high') || finalScore >= 55 ? 'high' : 'warn';

  return {
    id: newId(),
    kind: 'scam',
    riskLevel,
    score: finalScore,
    headline:
      riskLevel === 'high'
        ? `DANGER: Do NOT Install "${fileName}" — Banking/OTP Malware Permissions Found`
        : `Caution: Sideloaded APK "${fileName}" — Install Only From Official Play Store`,
    summary:
      riskLevel === 'high'
        ? 'This APK requests high-risk permissions commonly used to steal OTPs and take over your phone.'
        : 'No explicit SMS/Accessibility spy permissions spotted, but avoid installing APKs sent over WhatsApp or SMS.',
    findings,
    ensemble: {
      deterministicScore: finalScore,
      mlScore: riskLevel === 'high' ? 92 : 45,
      neuralScore: null,
      neuralActive: false,
      mlLabel: riskLevel === 'high' ? 'scam' : 'caution',
      finalScore,
    },
    urlXRay: [],
    suggestedReply: 'Safety Action: Delete this APK file immediately and do NOT enable "Install unknown apps".',
    deadlineHints: [],
    rulepackVersion,
    analyzedAtUtc: nowUtc(),
  };
}
