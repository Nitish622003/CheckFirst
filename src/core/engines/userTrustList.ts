const STORAGE_ALLOW_KEY = 'checkfirst_user_allowlist';
const STORAGE_BLOCK_KEY = 'checkfirst_user_blocklist';
const MAX_RULES_PER_LIST = 200;

export type TrustRuleKind = 'allow' | 'block';

export interface UserTrustLists {
  allowlist: string[];
  blocklist: string[];
}

let memoryAllowlist: string[] = [];
let memoryBlocklist: string[] = [];

/**
 * Normalizes a pasted URL, hostname, or UPI ID into a lowercase rule key
 * suitable for exact or subdomain suffix matching.
 */
export function normalizeTrustRuleKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 240) return '';

  if (/^upi:\/\//i.test(trimmed)) {
    const m = trimmed.match(/[?&]pa=([^&]+)/i);
    const decoded = m ? decodeURIComponent(m[1]).trim().toLowerCase() : '';
    return decoded && !/\s/.test(decoded) ? decoded : '';
  }

  // Handle UPI VPA or handle@bank directly
  if (trimmed.includes('@') && !trimmed.includes('://') && !trimmed.includes('/')) {
    const cleanHandle = trimmed.toLowerCase();
    return /\s/.test(cleanHandle) || cleanHandle.length < 3 ? '' : cleanHandle;
  }

  const withProto = /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!host || /\s/.test(host) || !host.includes('.')) return '';
    return host;
  } catch {
    return '';
  }
}

function readStoredList(storageKey: string, fallback: string[]): string[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return [...fallback];
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(
            parsed
              .filter((item): item is string => typeof item === 'string')
              .map(normalizeTrustRuleKey)
              .filter(Boolean)
          )
        ).slice(0, MAX_RULES_PER_LIST);
      }
    }
  } catch {
    // Fallback to in-memory copy in restricted storage environments
  }
  return [...fallback];
}

function writeStoredList(storageKey: string, items: string[], setMemory: (next: string[]) => void): void {
  const clean = Array.from(new Set(items.map(normalizeTrustRuleKey).filter(Boolean))).slice(0, MAX_RULES_PER_LIST);
  setMemory(clean);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(storageKey, JSON.stringify(clean));
    }
  } catch {
    // Keep in-memory state when localStorage is unavailable
  }
}

export function getUserTrustLists(): UserTrustLists {
  return {
    allowlist: readStoredList(STORAGE_ALLOW_KEY, memoryAllowlist),
    blocklist: readStoredList(STORAGE_BLOCK_KEY, memoryBlocklist),
  };
}

function matchesRuleSet(candidateRaw: string, rules: string[]): boolean {
  const candidate = normalizeTrustRuleKey(candidateRaw) || candidateRaw.trim().toLowerCase();
  if (!candidate) return false;
  for (const rule of rules) {
    if (candidate === rule) return true;
    if (!candidate.includes('@') && !rule.includes('@') && candidate.endsWith(`.${rule}`)) {
      return true;
    }
  }
  return false;
}

export function isUserTrusted(domainOrHandle: string): boolean {
  return matchesRuleSet(domainOrHandle, getUserTrustLists().allowlist);
}

export function isUserBlocked(domainOrHandle: string): boolean {
  return matchesRuleSet(domainOrHandle, getUserTrustLists().blocklist);
}

export function getEffectiveBlockedDomains(seedDomains: string[]): string[] {
  const { allowlist, blocklist } = getUserTrustLists();
  const allowSet = new Set(allowlist);
  return Array.from(new Set([...seedDomains.filter((d) => !allowSet.has(d)), ...blocklist]));
}

export function addUserTrustRule(rawKey: string, kind: TrustRuleKind): { ok: boolean; key: string; lists: UserTrustLists } {
  const key = normalizeTrustRuleKey(rawKey);
  if (!key) {
    return { ok: false, key: '', lists: getUserTrustLists() };
  }
  const current = getUserTrustLists();
  const nextAllow =
    kind === 'allow'
      ? [key, ...current.allowlist.filter((item) => item !== key)]
      : current.allowlist.filter((item) => item !== key);
  const nextBlock =
    kind === 'block'
      ? [key, ...current.blocklist.filter((item) => item !== key)]
      : current.blocklist.filter((item) => item !== key);

  writeStoredList(STORAGE_ALLOW_KEY, nextAllow, (v) => {
    memoryAllowlist = v;
  });
  writeStoredList(STORAGE_BLOCK_KEY, nextBlock, (v) => {
    memoryBlocklist = v;
  });

  return { ok: true, key, lists: getUserTrustLists() };
}

export function removeUserTrustRule(key: string, kind: TrustRuleKind): UserTrustLists {
  const target = normalizeTrustRuleKey(key) || key.trim().toLowerCase();
  const current = getUserTrustLists();
  if (kind === 'allow') {
    writeStoredList(
      STORAGE_ALLOW_KEY,
      current.allowlist.filter((item) => item !== target),
      (v) => {
        memoryAllowlist = v;
      }
    );
  } else {
    writeStoredList(
      STORAGE_BLOCK_KEY,
      current.blocklist.filter((item) => item !== target),
      (v) => {
        memoryBlocklist = v;
      }
    );
  }
  return getUserTrustLists();
}

export function clearUserTrustLists(): void {
  writeStoredList(STORAGE_ALLOW_KEY, [], (v) => {
    memoryAllowlist = v;
  });
  writeStoredList(STORAGE_BLOCK_KEY, [], (v) => {
    memoryBlocklist = v;
  });
}

