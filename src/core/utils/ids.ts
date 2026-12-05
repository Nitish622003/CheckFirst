const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Generate a sortable monotonic ULID-compatible ID without external runtime dependencies. */
export function newId(): string {
  const now = Date.now();
  let timeChars = '';
  let t = now;
  for (let i = 0; i < 10; i++) {
    timeChars = CROCKFORD[t % 32] + timeChars;
    t = Math.floor(t / 32);
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let randChars = '';
  for (let i = 0; i < 16; i++) {
    randChars += CROCKFORD[bytes[i] % 32];
  }
  return timeChars + randChars;
}

export function nowUtc(): string {
  return new Date().toISOString();
}

export function detectCurrencySymbol(text: string): string {
  if (/[₹]|INR|Rs\.?/i.test(text)) return 'INR';
  if (/€|EUR/i.test(text)) return 'EUR';
  if (/£|GBP/i.test(text)) return 'GBP';
  if (/\$|USD/i.test(text)) return 'USD';
  return 'INR';
}

export function currencySymbolFor(code: string): string {
  switch (code) {
    case 'USD':
      return '$';
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    case 'INR':
    default:
      return '₹';
  }
}

/** Convert decimal amount string like "1,420.50" safely into integer minor units (paise/cents). */
export function parseAmountToMinor(raw: string): number | null {
  const cleaned = raw.replace(/[,_\s]/g, '').replace(/^[₹$€£]/, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const minor = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return Number.isSafeInteger(minor) ? minor : null;
}

export function formatMinorCurrency(minor: number, currency = 'INR'): string {
  const sym = currencySymbolFor(currency);
  const abs = Math.abs(minor);
  const sign = minor < 0 ? '-' : '';
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const formattedWhole = whole.toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US');
  return frac === 0
    ? `${sign}${sym}${formattedWhole}`
    : `${sign}${sym}${formattedWhole}.${String(frac).padStart(2, '0')}`;
}

export function daysUntil(isoUtc: string): number {
  const ms = new Date(isoUtc).getTime() - Date.now();
  return Math.ceil(ms / 86_400_000);
}

export function formatCountdownLabel(isoUtc: string): { label: string; urgent: boolean } {
  const days = daysUntil(isoUtc);
  if (days < 0) return { label: `${Math.abs(days)}d overdue`, urgent: true };
  if (days === 0) return { label: 'Due Today', urgent: true };
  if (days === 1) return { label: 'Tomorrow', urgent: true };
  if (days <= 4) return { label: `${days} days left`, urgent: true };
  return { label: `${days} days left`, urgent: false };
}

export function formatShortDate(isoUtc: string): string {
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function truncateAtWord(raw: string, maxLen = 52): string {
  const clean = raw.trim().replace(/\s+/g, ' ');
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxLen * 0.55) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,:;.\-]+$/, '')}…`;
}

/**
 * Normalizes stored document titles, repairing legacy mid-word slices (e.g. "...blocked i")
 * by snapping cleanly using rawText when available.
 */
export function resolveCleanDocTitle(title: string, rawText?: string): string {
  const cleanTitle = title.trim();
  if (!cleanTitle) return rawText ? truncateAtWord(rawText, 52) : 'Saved Item';
  if (rawText && cleanTitle.length >= 44 && rawText.trim().startsWith(cleanTitle) && rawText.trim().length > cleanTitle.length) {
    const nextChar = rawText.trim()[cleanTitle.length];
    if (nextChar && /[a-zA-Z0-9]/.test(nextChar)) {
      return truncateAtWord(rawText.split(/\r?\n/)[0] ?? cleanTitle, 52);
    }
  }
  return cleanTitle;
}

export function formatDocTypeLabel(docType: string): string {
  switch (docType) {
    case 'receipt':
      return 'Receipt';
    case 'bill':
      return 'Bill';
    case 'ticket':
      return 'Ticket';
    case 'contract':
      return 'Contract';
    case 'message':
      return 'Message';
    case 'other':
    default:
      return 'Note';
  }
}
