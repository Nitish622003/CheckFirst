export const DEFAULT_MAX_AUTH_ATTEMPTS = 5;
export const DEFAULT_AUTH_COOLDOWN_MS = 60_000;
const MAX_AUTH_COOLDOWN_MS = 15 * 60_000;
const STORAGE_PREFIX = 'checkfirst.ratelimit.v1.';

export const AUTH_SIGNIN_SCOPE = 'auth:signin';
export const AUTH_RESET_SCOPE = 'auth:reset';
export const VAULT_PIN_SCOPE = 'vault:pin';

interface StoredRateLimit {
  failedCount: number;
  lockoutTier: number;
  lockedUntilMs: number;
}

export interface RateLimitState {
  locked: boolean;
  failedCount: number;
  remainingAttempts: number;
  remainingMs: number;
  lockedUntilMs: number;
  lockoutTier: number;
}

const memoryFallback = new Map<string, StoredRateLimit>();

function readRecord(scope: string): StoredRateLimit {
  const key = `${STORAGE_PREFIX}${scope}`;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredRateLimit>;
        return {
          failedCount: typeof parsed.failedCount === 'number' ? parsed.failedCount : 0,
          lockoutTier: typeof parsed.lockoutTier === 'number' ? parsed.lockoutTier : 0,
          lockedUntilMs: typeof parsed.lockedUntilMs === 'number' ? parsed.lockedUntilMs : 0,
        };
      }
    }
  } catch {
    // Fallback to memory store in restricted contexts
  }
  return memoryFallback.get(key) ?? { failedCount: 0, lockoutTier: 0, lockedUntilMs: 0 };
}

function writeRecord(scope: string, rec: StoredRateLimit): void {
  const key = `${STORAGE_PREFIX}${scope}`;
  // Bounded by system-constant auth scopes (e.g. 'signin', 'reset'); never user-keyed.
  memoryFallback.set(key, rec);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(rec));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getRateLimitState(
  scope: string,
  maxAttempts = DEFAULT_MAX_AUTH_ATTEMPTS,
  nowMs = Date.now()
): RateLimitState {
  const rec = readRecord(scope);
  const remainingMs = Math.max(0, rec.lockedUntilMs - nowMs);
  const locked = remainingMs > 0;
  return {
    locked,
    failedCount: rec.failedCount,
    remainingAttempts: locked ? 0 : Math.max(0, maxAttempts - rec.failedCount),
    remainingMs,
    lockedUntilMs: rec.lockedUntilMs,
    lockoutTier: rec.lockoutTier,
  };
}

/**
 * Records a failed credential attempt for the given scope.
 * After `maxAttempts` failures (default 5), enforces an exponentially escalating cooldown starting at 60s.
 */
export function recordFailedAttempt(
  scope: string,
  maxAttempts = DEFAULT_MAX_AUTH_ATTEMPTS,
  baseCooldownMs = DEFAULT_AUTH_COOLDOWN_MS,
  nowMs = Date.now()
): RateLimitState {
  const curr = readRecord(scope);
  if (curr.lockedUntilMs > nowMs) {
    return getRateLimitState(scope, maxAttempts, nowMs);
  }

  const nextFailed = curr.failedCount + 1;
  if (nextFailed >= maxAttempts) {
    const cooldownMs = Math.min(MAX_AUTH_COOLDOWN_MS, baseCooldownMs * 2 ** curr.lockoutTier);
    const nextRec: StoredRateLimit = {
      failedCount: nextFailed,
      lockoutTier: curr.lockoutTier + 1,
      lockedUntilMs: nowMs + cooldownMs,
    };
    writeRecord(scope, nextRec);
    return getRateLimitState(scope, maxAttempts, nowMs);
  }

  writeRecord(scope, {
    failedCount: nextFailed,
    lockoutTier: curr.lockoutTier,
    lockedUntilMs: 0,
  });
  return getRateLimitState(scope, maxAttempts, nowMs);
}

export function resetRateLimit(scope: string): void {
  const key = `${STORAGE_PREFIX}${scope}`;
  memoryFallback.delete(key);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export function formatCooldownDuration(ms: number): string {
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins === 0) return `${secs}s`;
  if (secs === 0) return `${mins}m`;
  return `${mins}m ${secs}s`;
}

export function buildAttemptFailureMessage(invalidMessage: string, state: RateLimitState): string {
  if (state.locked) {
    return `Too many failed attempts. Locked for ${formatCooldownDuration(state.remainingMs)}.`;
  }
  if (state.remainingAttempts <= 2) {
    return `${invalidMessage} (${state.remainingAttempts} attempt${state.remainingAttempts === 1 ? '' : 's'} left before cooldown.)`;
  }
  return invalidMessage;
}
