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
  let utf16 = '';
  try {
    // Strip null bytes after ASCII chars inside UTF-16LE slices
    const evenLen = bytes.length - (bytes.length % 2);
    utf16 = new TextDecoder('utf-16le', { fatal: false }).decode(bytes.subarray(0, evenLen));
  } catch {
    utf16 = '';
  }
  return `${utf8}\n${utf16}`.replace(/\0+/g, '');
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    await writer.write(compressed as unknown as BufferSource);
    await writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

/**
 * Pure TypeScript ZIP local-header scanner to locate and decompress `AndroidManifest.xml`
 * from an `.apk` binary without needing any server or external package.
 */
export async function extractPermissionsFromApkBuffer(buffer: ArrayBuffer): Promise<{
  isValidApkZip: boolean;
  foundManifest: boolean;
  permissions: string[];
}> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let offset = 0;
  let foundManifest = false;
  let isValidApkZip = false;
  let manifestRaw: Uint8Array | null = null;

  // Walk ZIP local file headers (signature 0x04034b50)
  while (offset + 30 < bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    isValidApkZip = true;

    const method = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    if (dataStart > bytes.length) break;

    const fileName = new TextDecoder('utf-8').decode(bytes.subarray(nameStart, nameStart + nameLen));
    const dataEnd = Math.min(bytes.length, dataStart + compSize);

    if (fileName === 'AndroidManifest.xml' && compSize > 0) {
      foundManifest = true;
      const slice = bytes.subarray(dataStart, dataEnd);
      if (method === 0) {
        manifestRaw = slice;
      } else if (method === 8) {
        manifestRaw = await inflateRaw(slice);
      }
      break;
    }

    if (compSize === 0) break;
    offset = dataEnd;
  }

  // Fallback raw scan if ZIP data descriptors omitted compressed size (compSize === 0)
  const haystacks: string[] = [];
  if (manifestRaw) {
    haystacks.push(decodeStringsFromBinaryManifest(manifestRaw));
  } else {
    haystacks.push(decodeStringsFromBinaryManifest(bytes.subarray(0, Math.min(bytes.length, 450_000))));
  }

  const combined = haystacks.join('\n');
  const permissions = DANGEROUS_PERMS.filter((p) => combined.includes(p.perm)).map((p) => p.perm);

  return { isValidApkZip, foundManifest, permissions };
}

export function buildApkRiskReport(
  fileName: string,
  permissions: string[],
  rulepackVersion = '2026.11.2'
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
