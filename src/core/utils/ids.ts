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
  return `${cut.replace(/[,:;.-]+$/, '')}…`;
}

const GENERIC_EMAIL_DOMAINS = new Set([
  'gmail',
  'googlemail',
  'yahoo',
  'outlook',
  'hotmail',
  'live',
  'icloud',
  'me',
  'proton',
  'protonmail',
  'aol',
  'mail',
  'zoho',
]);

function extractBrandFromEmailOrDomain(raw: string): string {
  const emailMatch = raw.match(/[A-Z0-9._%+-]+@([A-Z0-9.-]+\.[A-Z]{2,})/i);
  const host = (emailMatch?.[1] ?? raw).toLowerCase().replace(/^www\./, '');
  const parts = host.split('.').filter(Boolean);
  if (parts.length < 2) return '';
  const root = parts[0] === 'co' || parts[0] === 'com' ? parts[0] : parts[0];
  // Handle subdomains like mail.notion.so or billing.amazon.in
  const brandToken =
    parts.length >= 3 && (parts[parts.length - 2] === 'co' || parts[parts.length - 2] === 'com')
      ? parts[parts.length - 3]
      : parts.length >= 3 && ['mail', 'email', 'billing', 'alerts', 'noreply'].includes(parts[0])
        ? parts[1]
        : root;
  if (!brandToken || GENERIC_EMAIL_DOMAINS.has(brandToken)) return '';
  return brandToken.charAt(0).toUpperCase() + brandToken.slice(1);
}

/**
 * Formats stored or extracted merchant labels cleanly (turning raw "From: billing@notion.so" into "Notion").
 */
export function formatCleanMerchant(rawMerchant?: string, fallback = ''): string {
  const trimmed = (rawMerchant ?? '').trim();
  if (!trimmed) return fallback;
  const withoutHeader = trimmed.replace(/^(?:from|subject|sender)\s*:\s*/i, '').trim();
  const displayMatch = withoutHeader.match(/^([^<@]+)<[^@]+@[^>]+>$/);
  if (displayMatch) {
    const cleanDisplay = displayMatch[1].replace(/["']/g, '').trim();
    if (cleanDisplay) return cleanDisplay;
  }
  if (withoutHeader.includes('@')) {
    const brand = extractBrandFromEmailOrDomain(withoutHeader);
    if (brand) return brand;
    return withoutHeader.split('@')[0] || fallback;
  }
  return withoutHeader || fallback;
}

/**
 * Cleans legacy deadline titles containing raw "From: email@domain" prefixes.
 */
export function formatCleanDeadlineTitle(title: string, merchant?: string): string {
  const cleanTitle = title.trim();
  if (!cleanTitle) return merchant ? formatCleanMerchant(merchant, 'Reminder') : 'Reminder';
  const fromPrefix = cleanTitle.match(/^from:\s*([^\s]+)\s*(.*)$/i);
  if (fromPrefix) {
    const brand = formatCleanMerchant(fromPrefix[1], merchant ? formatCleanMerchant(merchant) : '');
    const rest = fromPrefix[2].trim();
    if (brand && rest) return `${brand} ${rest}`;
    if (brand) return brand;
  }
  return cleanTitle;
}

/**
 * Normalizes stored document titles, repairing legacy mid-word slices (e.g. "...blocked i")
 * and raw "From:" header titles using rawText when available.
 */
export function resolveCleanDocTitle(title: string, rawText?: string): string {
  const cleanTitle = title.trim();
  if (/^from:\s*/i.test(cleanTitle)) {
    const subjectMatch = rawText?.match(/^subject:\s*(.+)$/im);
    if (subjectMatch?.[1]?.trim()) {
      return truncateAtWord(subjectMatch[1].trim(), 52);
    }
    return formatCleanDeadlineTitle(cleanTitle);
  }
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

export function formatCheckKindLabel(kind: string): string {
  switch (kind) {
    case 'scam':
      return 'Link & SMS';
    case 'bill_math':
      return 'Bill Check';
    case 'fine_print':
      return 'Terms Review';
    case 'care':
      return 'Care Guide';
    default:
      return 'Check';
  }
}

export function formatDeadlineTypeLabel(deadlineType: string): string {
  switch (deadlineType) {
    case 'trial':
      return 'Free trial';
    case 'subscription':
      return 'Subscription';
    case 'return':
      return 'Return window';
    case 'warranty':
      return 'Warranty';
    case 'refill':
      return 'Refill / Visit';
    default:
      return 'Reminder';
  }
}

export function formatFindingTag(tag: string): string {
  const map: Record<string, string> = {
    'PERSONAL BLOCKLIST': 'Blocked rule',
    'URL @ SPOOFING': 'Link spoofing',
    'UPI DEBIT TRAP': 'UPI debit alert',
    'ANDROID INTENT LINK': 'App deep link',
    'TYPOSQUAT DOMAIN': 'Lookalike domain',
    'SIGNED THREAT FEED': 'Threat blocklist',
    'RAW IP LINK': 'Raw IP link',
    'LOOKALIKE CHARS': 'Hidden characters',
    'HIDDEN DESTINATION': 'Shortened link',
    'FAKE BRAND DOMAIN': 'Fake brand link',
    'DOMAIN MISMATCH': 'Domain mismatch',
    'PANIC TRAP': 'Urgency tactic',
    'SENSITIVE REQUEST': 'Sensitive request',
    'REMOTE ACCESS TRAP': 'Remote access',
    'FAKE HELPLINE / SCAM CALL': 'Fake helpline',
    'FAKE SUPPORT NUMBER': 'Unofficial number',
    'ML PHISHING PATTERN': 'Pattern signal',
    'NEURAL SEMANTICS': 'Context check',
    'NO KNOWN TRAPS': 'Clean check',
    'OVERCHARGE / MATH ERROR': 'Math mismatch',
    'DUPLICATE LINE ITEM': 'Duplicate item',
    'SERVICE CHARGE': 'Service fee',
    'MATH VERIFIED': 'Math verified',
    'NEED CLEARER LINES': 'Need item lines',
    'AUTO-RENEW TRAP': 'Auto-renewal',
    'NON-REFUNDABLE': 'Non-refundable',
    'ARBITRATION / WAIVER': 'Legal waiver',
    'NO OBVIOUS TRAPS': 'Standard terms',
    'OTP STEALER RISK': 'OTP risk',
    'REMOTE TAKEOVER': 'Screen access',
    'LAB MARKER': 'Lab note',
    'CARE CAUTION': 'Safety note',
    'REFILL / VISIT RADAR': 'Refill date',
    'CARE CHECK': 'Care note',
  };
  const direct = map[tag];
  if (direct) return direct;
  const clean = tag.replace(/[_/]+/g, ' ').trim().toLowerCase();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'Note';
}
