import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { UserSession } from '../../core/domain/types';
import type { IAuthProvider } from '../../core/ports/interfaces';
import { newId, nowUtc } from '../../core/utils/ids';
import { hashSecretPbkdf2, verifySecretPbkdf2 } from '../../core/utils/vaultBackupCrypto';
import {
  AUTH_RESET_SCOPE,
  AUTH_SIGNIN_SCOPE,
  buildAttemptFailureMessage,
  formatCooldownDuration,
  getRateLimitState,
  recordFailedAttempt,
  resetRateLimit,
} from '../../core/utils/authRateLimiter';

const LOCAL_ACCOUNTS_KEY = 'checkfirst.auth.local.accounts.v1';
const LOCAL_SESSION_KEY = 'checkfirst.auth.local.session.v1';

interface LocalAccountRecord {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string;
  createdAtUtc: string;
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

let cachedSupabase: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!supabaseUrl || !supabaseAnonKey) return null;
  if (!cachedSupabase) {
    cachedSupabase = createClient(supabaseUrl, supabaseAnonKey);
  }
  return cachedSupabase;
}

async function legacySha256Password(password: string, email: string): Promise<string> {
  const data = new TextEncoder().encode(`checkfirst::${email.toLowerCase()}::${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export class HybridAuthAdapter implements IAuthProvider {
  private client = getSupabaseClient();
  private listeners = new Set<(u: UserSession | null) => void>();

  get isCloudEnabled(): boolean {
    return this.client !== null;
  }

  private notifyLocal(user: UserSession | null) {
    for (const cb of this.listeners) cb(user);
  }

  async getSession(): Promise<UserSession | null> {
    if (this.client) {
      const { data } = await this.client.auth.getSession();
      const u = data.session?.user;
      if (!u) return null;
      return {
        id: u.id,
        email: u.email ?? '',
        fullName: (u.user_metadata?.full_name as string) || (u.email?.split('@')[0] ?? 'Member'),
        provider: 'supabase',
        createdAtUtc: u.created_at ?? nowUtc(),
      };
    }
    try {
      const raw = localStorage.getItem(LOCAL_SESSION_KEY);
      return raw ? (JSON.parse(raw) as UserSession) : null;
    } catch {
      return null;
    }
  }

  onAuthChange(cb: (user: UserSession | null) => void): () => void {
    if (this.client) {
      const { data } = this.client.auth.onAuthStateChange((_ev, session) => {
        const u = session?.user;
        cb(
          u
            ? {
                id: u.id,
                email: u.email ?? '',
                fullName: (u.user_metadata?.full_name as string) || (u.email?.split('@')[0] ?? 'Member'),
                provider: 'supabase',
                createdAtUtc: u.created_at ?? nowUtc(),
              }
            : null
        );
      });
      return () => data.subscription.unsubscribe();
    }
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  async signUp(email: string, password: string, fullName: string) {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.includes('@')) throw new Error('Enter a valid email address.');
    if (password.length < 6) throw new Error('Password must be at least 6 characters.');

    if (this.client) {
      const { data, error } = await this.client.auth.signUp({
        email: cleanEmail,
        password,
        options: { data: { full_name: fullName.trim() || cleanEmail.split('@')[0] } },
      });
      if (error) throw new Error(error.message);
      const u = data.user;
      const mapped: UserSession | null = u
        ? {
            id: u.id,
            email: u.email ?? cleanEmail,
            fullName: fullName.trim() || cleanEmail.split('@')[0],
            provider: 'supabase',
            createdAtUtc: u.created_at ?? nowUtc(),
          }
        : null;
      return {
        user: data.session ? mapped : null,
        message: data.session
          ? 'Account created & local items ready to sync!'
          : 'Check your email inbox to confirm your CheckFirst account.',
      };
    }

    const accountsRaw = localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    const accounts: LocalAccountRecord[] = accountsRaw ? JSON.parse(accountsRaw) : [];
    if (accounts.some((a) => a.email === cleanEmail)) {
      throw new Error('An account with this email already exists on this device. Please log in.');
    }
    const pwdHash = await hashSecretPbkdf2(password);
    const rec: LocalAccountRecord = {
      id: newId(),
      email: cleanEmail,
      fullName: fullName.trim() || cleanEmail.split('@')[0],
      passwordHash: pwdHash,
      createdAtUtc: nowUtc(),
    };
    accounts.push(rec);
    localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(accounts));

    const session: UserSession = {
      id: rec.id,
      email: rec.email,
      fullName: rec.fullName,
      provider: 'local-session',
      createdAtUtc: rec.createdAtUtc,
    };
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(session));
    this.notifyLocal(session);
    return {
      user: session,
      message: 'Profile created! Add Supabase keys in .env anytime to sync across phone reinstalls.',
    };
  }

  async signIn(email: string, password: string) {
    const cleanEmail = email.trim().toLowerCase();
    const lockState = getRateLimitState(AUTH_SIGNIN_SCOPE);
    if (lockState.locked) {
      throw new Error(
        `Too many login attempts. Please wait ${formatCooldownDuration(lockState.remainingMs)} before trying again.`
      );
    }

    if (this.client) {
      const { data, error } = await this.client.auth.signInWithPassword({ email: cleanEmail, password });
      if (error) {
        const nextLock = recordFailedAttempt(AUTH_SIGNIN_SCOPE);
        throw new Error(buildAttemptFailureMessage(error.message, nextLock));
      }
      resetRateLimit(AUTH_SIGNIN_SCOPE);
      const u = data.user;
      const session: UserSession = {
        id: u.id,
        email: u.email ?? cleanEmail,
        fullName: (u.user_metadata?.full_name as string) || cleanEmail.split('@')[0],
        provider: 'supabase',
        createdAtUtc: u.created_at ?? nowUtc(),
      };
      return { user: session, message: 'Signed in & syncing your CheckFirst cloud vault...' };
    }

    const accountsRaw = localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    const accounts: LocalAccountRecord[] = accountsRaw ? JSON.parse(accountsRaw) : [];
    const found = accounts.find((a) => a.email === cleanEmail);
    if (!found) {
      const nextLock = recordFailedAttempt(AUTH_SIGNIN_SCOPE);
      throw new Error(buildAttemptFailureMessage('Invalid email or password.', nextLock));
    }

    let verified = false;
    if (found.passwordHash.startsWith('pbkdf2_v2:')) {
      verified = await verifySecretPbkdf2(password, found.passwordHash);
    } else {
      const legacyHash = await legacySha256Password(password, cleanEmail);
      if (legacyHash === found.passwordHash) {
        verified = true;
        // Transparently upgrade legacy SHA-256 verifier to salted 210k PBKDF2-SHA256
        found.passwordHash = await hashSecretPbkdf2(password);
        localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(accounts));
      }
    }

    if (!verified) {
      const nextLock = recordFailedAttempt(AUTH_SIGNIN_SCOPE);
      throw new Error(buildAttemptFailureMessage('Invalid email or password.', nextLock));
    }
    resetRateLimit(AUTH_SIGNIN_SCOPE);
    const session: UserSession = {
      id: found.id,
      email: found.email,
      fullName: found.fullName,
      provider: 'local-session',
      createdAtUtc: found.createdAtUtc,
    };
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(session));
    this.notifyLocal(session);
    return { user: session, message: `Welcome back, ${session.fullName}!` };
  }

  async signInWithGoogle() {
    if (!this.client) {
      return {
        ok: false,
        message: 'Add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY to .env to enable Google Sign-In.',
      };
    }
    const { error } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) return { ok: false, message: error.message };
    return { ok: true, message: 'Redirecting to Google...' };
  }

  async resetPassword(email: string): Promise<string> {
    const lockState = getRateLimitState(AUTH_RESET_SCOPE);
    if (lockState.locked) {
      throw new Error(
        `Too many reset requests. Please wait ${formatCooldownDuration(lockState.remainingMs)} before trying again.`
      );
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!this.client) {
      return 'Password reset emails require Supabase cloud keys in .env.';
    }
    recordFailedAttempt(AUTH_RESET_SCOPE);
    const { error } = await this.client.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: window.location.origin,
    });
    if (error) throw new Error(error.message);
    return 'Password reset link sent to your email.';
  }

  async signOut(): Promise<void> {
    if (this.client) {
      await this.client.auth.signOut();
      return;
    }
    localStorage.removeItem(LOCAL_SESSION_KEY);
    this.notifyLocal(null);
  }
}
