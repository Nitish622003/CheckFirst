import { useCallback, useEffect, useState } from 'react';
import { formatCooldownDuration, getRateLimitState, type RateLimitState } from '../../core/utils/authRateLimiter';

/**
 * Tracks persisted rate-limit lockout state for a given auth or PIN scope and ticks live while locked.
 */
export function useRateLimitState(scope: string) {
  const [state, setState] = useState<RateLimitState>(() => getRateLimitState(scope));

  const refresh = useCallback(() => {
    setState(getRateLimitState(scope));
  }, [scope]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!state.locked) return;
    const id = window.setInterval(() => {
      const next = getRateLimitState(scope);
      setState(next);
      if (!next.locked) {
        window.clearInterval(id);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [scope, state.locked, state.lockedUntilMs]);

  return {
    ...state,
    cooldownLabel: state.locked ? formatCooldownDuration(state.remainingMs) : '',
    refresh,
  };
}
