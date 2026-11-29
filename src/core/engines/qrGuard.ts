import jsQR from 'jsqr';
import type { RiskLevel, UrlXRayReport } from '../domain/types';
import { analyzeScamMessage } from './scamEngine';
import { inspectUrlsXRay } from './urlForensics';

export type QrPayloadKind =
  | 'upi_pay'
  | 'upi_mandate'
  | 'url'
  | 'android_intent'
  | 'wifi'
  | 'tel'
  | 'sms'
  | 'text';

export interface QrUpiDetails {
  payeeVpa: string;
  payeeName?: string;
  amount?: string;
  note?: string;
  merchantCode?: string;
  mode?: string;
  isCollectOrMandate: boolean;
  isPersonalHandle: boolean;
}

export interface QrWifiDetails {
  ssid: string;
  encryption: string;
  hidden?: boolean;
}

export interface QrInspectionResult {
  rawPayload: string;
  kind: QrPayloadKind;
  riskLevel: RiskLevel;
  headline: string;
  summary: string;
  warnings: string[];
  analysisInputText: string;
  upiDetails?: QrUpiDetails;
  wifiDetails?: QrWifiDetails;
  urlXRay?: UrlXRayReport;
}

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

const PERSONAL_UPI_VPA = /^(?:\d{10}|[a-z0-9._-]+@(?:okicici|okaxis|oksbi|okhdfcbank|ybl|ibl|axl|paytm|apl))$/i;
const COLLECT_BAIT_KEYWORDS = /\b(?:refund|cashback|kyc|prize|lottery|reward|customs|blocked|verify|receive|claim)\b/i;

function unescapeWifiField(val: string): string {
  return val.replace(/\\([\\;,:"])/g, '$1');
}

function parseWifiPayload(raw: string): QrWifiDetails {
  const body = raw.slice(5);
  const ssidMatch = body.match(/(?:^|;)S:((?:\\.|[^;])*)/i);
  const typeMatch = body.match(/(?:^|;)T:((?:\\.|[^;])*)/i);
  const hiddenMatch = body.match(/(?:^|;)H:(true|false)/i);
  return {
    ssid: ssidMatch ? unescapeWifiField(ssidMatch[1]) || 'Hidden Network' : 'Unknown Network',
    encryption: typeMatch ? (typeMatch[1] || 'nopass').toUpperCase() : 'UNKNOWN',
    hidden: hiddenMatch ? hiddenMatch[1].toLowerCase() === 'true' : false,
  };
}

function parseUpiPayload(raw: string): QrUpiDetails {
  const normalized = raw.replace(/^upi:\/\/(collect|mandate)/i, 'https://upi.local/$1').replace(/^upi:\/\/pay/i, 'https://upi.local/pay');
  let payeeVpa = 'unknown';
  let payeeName: string | undefined;
  let amount: string | undefined;
  let note: string | undefined;
  let merchantCode: string | undefined;
  let mode: string | undefined;

  try {
    const parsed = new URL(normalized);
    payeeVpa = parsed.searchParams.get('pa')?.trim() || 'unknown';
    payeeName = parsed.searchParams.get('pn')?.trim() || undefined;
    amount = parsed.searchParams.get('am')?.trim() || undefined;
    note = parsed.searchParams.get('tn')?.trim() || undefined;
    merchantCode = parsed.searchParams.get('mc')?.trim() || undefined;
    mode = parsed.searchParams.get('mode')?.trim() || undefined;
  } catch {
    // Fallback parameter match for non-standard UPI strings
    const pa = raw.match(/[?&]pa=([^&]+)/i);
    if (pa) payeeVpa = decodeURIComponent(pa[1]);
  }

  const lower = raw.toLowerCase();
  const isCollectOrMandate =
    lower.startsWith('upi://mandate') ||
    lower.startsWith('upi://collect') ||
    lower.includes('mandate') ||
    lower.includes('orgid=') ||
    mode === '02';

  const isPersonalHandle = PERSONAL_UPI_VPA.test(payeeVpa) && !merchantCode;

  return {
    payeeVpa,
    payeeName,
    amount,
    note,
    merchantCode,
    mode,
    isCollectOrMandate,
    isPersonalHandle,
  };
}

/** Decode QR text purely on-device from RGBA ImageData using jsQR. */
export function decodeQrFromImageData(imageData: ImageData): string | null {
  const result = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return result?.data?.trim() || null;
}

/** Prefer native Chromium BarcodeDetector when available, else fallback to canvas + jsQR. */
export async function decodeQrFromImageSource(
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | ImageBitmap,
  width: number,
  height: number
): Promise<string | null> {
  if (typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function') {
    try {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const codes = await detector.detect(source);
      const hit = codes.find((c) => c.rawValue && c.rawValue.trim().length > 0);
      if (hit?.rawValue) return hit.rawValue.trim();
    } catch {
      // Fallback cleanly to jsQR pixel decoder
    }
  }

  if (width <= 0 || height <= 0 || typeof document === 'undefined') return null;
  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  return decodeQrFromImageData(imageData);
}

/** Decode QR directly from an uploaded image file completely offline. */
export async function decodeQrFromFile(file: File): Promise<string | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Unable to read image file for QR decoding.'));
      img.src = objectUrl;
    });
    return await decodeQrFromImageSource(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Analyze any decoded QR / barcode string before opening external apps or entering UPI PIN. */
export function inspectDecodedQrPayload(rawInput: string): QrInspectionResult {
  const rawPayload = rawInput.trim();
  const warnings: string[] = [];

  if (/^upi:\/\//i.test(rawPayload)) {
    const upiDetails = parseUpiPayload(rawPayload);
    const kind: QrPayloadKind = upiDetails.isCollectOrMandate ? 'upi_mandate' : 'upi_pay';
    let riskLevel: RiskLevel = 'warn';

    if (upiDetails.isCollectOrMandate) {
      warnings.push('Mandate / collect request — approving authorizes money OUT of your bank account.');
      riskLevel = 'high';
    }
    const baitTarget = `${upiDetails.payeeName ?? ''} ${upiDetails.note ?? ''} ${upiDetails.payeeVpa}`;
    if (COLLECT_BAIT_KEYWORDS.test(baitTarget)) {
      warnings.push('Payee/note mentions refund, cashback, KYC, or prize — scanning a QR NEVER deposits money into your bank.');
      riskLevel = 'high';
    }
    if (upiDetails.amount) {
      warnings.push(`Pre-filled amount (${upiDetails.amount}) embedded inside QR — verify with counter receipt before PIN.`);
    }
    if (upiDetails.isPersonalHandle && !upiDetails.merchantCode) {
      warnings.push(`Personal VPA (${upiDetails.payeeVpa}) without verified merchant code (mc).`);
    }

    const lines = [
      `[QR UPI SCAN] ${rawPayload}`,
      `Payee VPA: ${upiDetails.payeeVpa}`,
      upiDetails.payeeName ? `Payee Name: ${upiDetails.payeeName}` : '',
      upiDetails.amount ? `Embedded Amount: ${upiDetails.amount}` : '',
      upiDetails.note ? `Transaction Note: ${upiDetails.note}` : '',
      upiDetails.isCollectOrMandate ? 'Warning: Mandate/Collect UPI URI detected.' : '',
    ].filter(Boolean);

    return {
      rawPayload,
      kind,
      riskLevel,
      headline:
        riskLevel === 'high'
          ? `High Risk UPI QR — Payee ${upiDetails.payeeVpa}`
          : `UPI Payment QR — Verify Payee ${upiDetails.payeeVpa}`,
      summary:
        riskLevel === 'high'
          ? 'Do not enter your UPI PIN unless you intentionally initiated an outgoing payment to this verified recipient.'
          : 'You NEVER need to enter a UPI PIN to receive money or refunds.',
      warnings,
      analysisInputText: lines.join('\n'),
      upiDetails,
    };
  }

  if (/^intent:\/\//i.test(rawPayload)) {
    warnings.push('Raw Android intent:// deep link can bypass browser protections and launch app components directly.');
    return {
      rawPayload,
      kind: 'android_intent',
      riskLevel: 'high',
      headline: 'High Risk Android intent:// QR',
      summary: 'Block untrusted intent:// deep-link QRs; scammers use them to force hidden app actions or APKs.',
      warnings,
      analysisInputText: `[QR INTENT LINK]\n${rawPayload}`,
    };
  }

  if (/^(?:https?:\/\/|www\.)/i.test(rawPayload)) {
    const normalizedUrl = /^www\./i.test(rawPayload) ? `https://${rawPayload}` : rawPayload;
    const xrays = inspectUrlsXRay(normalizedUrl);
    const xray = xrays[0];
    const urlReport = analyzeScamMessage(normalizedUrl);
    const riskLevel: RiskLevel =
      xray?.risk === 'high' || urlReport.riskLevel === 'high'
        ? 'high'
        : xray?.risk ?? urlReport.riskLevel ?? 'warn';
    if (xray?.reasons?.length) {
      warnings.push(...xray.reasons);
    }
    return {
      rawPayload,
      kind: 'url',
      riskLevel,
      headline:
        riskLevel === 'high'
          ? `Dangerous QR Link -> ${xray?.rootDomain || normalizedUrl}`
          : riskLevel === 'warn'
            ? `Check QR Destination -> ${xray?.rootDomain || normalizedUrl}`
            : `Clean QR Website -> ${xray?.rootDomain || normalizedUrl}`,
      summary:
        riskLevel === 'high'
          ? 'Suspicious link hidden behind QR code. Do not open or enter credentials.'
          : 'Inspect domain spelling carefully before signing in or paying.',
      warnings: warnings.length > 0 ? warnings : ['External web link decoded offline cleanly.'],
      analysisInputText: `[QR URL SCAN]\n${normalizedUrl}`,
      urlXRay: xray,
    };
  }

  if (/^WIFI:/i.test(rawPayload)) {
    const wifi = parseWifiPayload(rawPayload);
    const isOpen = wifi.encryption === 'NOPASS' || wifi.encryption === 'NONE' || wifi.encryption === '';
    if (isOpen) {
      warnings.push('Unencrypted open Wi-Fi network — avoid banking or OTP logins over open hotspots.');
    }
    return {
      rawPayload,
      kind: 'wifi',
      riskLevel: isOpen ? 'warn' : 'low',
      headline: `Wi-Fi QR: "${wifi.ssid}" (${wifi.encryption})`,
      summary: isOpen ? 'Open hotspot carries traffic interception risk.' : 'WPA-protected Wi-Fi credentials decoded.',
      warnings,
      analysisInputText: `[QR WIFI]\nSSID: ${wifi.ssid}\nSecurity: ${wifi.encryption}\n${rawPayload}`,
      wifiDetails: wifi,
    };
  }

  if (/^(?:tel:|smsto:)/i.test(rawPayload)) {
    const isSms = /^smsto:/i.test(rawPayload);
    const bodyText = rawPayload.replace(/^(?:tel:|smsto:)/i, '');
    const rep = analyzeScamMessage(rawPayload);
    warnings.push(
      isSms
        ? 'SMS-trigger QR pre-fills a text message to an external number — scammers use this to trigger SIM/UPI binding SMS.'
        : 'Call-trigger QR dials an external number immediately.'
    );
    return {
      rawPayload,
      kind: isSms ? 'sms' : 'tel',
      riskLevel: rep.riskLevel === 'high' ? 'high' : 'warn',
      headline: isSms ? `Pre-filled SMS QR (${bodyText.slice(0, 40)})` : `Phone Call QR (${bodyText})`,
      summary: 'Verify the recipient number independently before sending SMS or calling.',
      warnings,
      analysisInputText: `[QR ${isSms ? 'SMS' : 'CALL'} TRIGGER]\n${rawPayload}`,
    };
  }

  const scamReport = analyzeScamMessage(rawPayload);
  return {
    rawPayload,
    kind: 'text',
    riskLevel: scamReport.riskLevel,
    headline: `QR Text Payload (${scamReport.riskLevel.toUpperCase()})`,
    summary: scamReport.summary,
    warnings: scamReport.findings.map((f) => f.title),
    analysisInputText: rawPayload,
  };
}
