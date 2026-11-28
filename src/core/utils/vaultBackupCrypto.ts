import type { VaultBackupPackage } from '../domain/types';
import type { VaultSnapshot } from '../ports/interfaces';
import { nowUtc } from './ids';

const PBKDF2_ITERATIONS = 150_000;

function toB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromB64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMat = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMat,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function createEncryptedBackup(passphrase: string, snapshot: VaultSnapshot): Promise<VaultBackupPackage> {
  if (passphrase.trim().length < 6) {
    throw new Error('Use a passphrase of at least 6 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(snapshot));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);

  return {
    magic: 'CHECKFIRST_VAULTBAK',
    schemaVersion: 2,
    exportedAtUtc: nowUtc(),
    encrypted: true,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    saltB64: toB64(salt),
    ivB64: toB64(iv),
    ciphertextB64: toB64(new Uint8Array(cipherBuf)),
  };
}

export async function decryptBackupPackage(passphrase: string, pkg: VaultBackupPackage): Promise<VaultSnapshot> {
  if (pkg.magic !== 'CHECKFIRST_VAULTBAK' && (pkg.magic as string) !== 'CLEARLEDGER_VAULTBAK') {
    throw new Error('Unrecognized or unsupported backup file.');
  }
  const salt = fromB64(pkg.saltB64);
  const iv = fromB64(pkg.ivB64);
  const cipher = fromB64(pkg.ciphertextB64);
  const key = await deriveAesKey(passphrase, salt);

  try {
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      cipher as unknown as BufferSource
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
    return {
      documents: Array.isArray(parsed.documents) ? parsed.documents : [],
      deadlines: Array.isArray(parsed.deadlines) ? parsed.deadlines : [],
      checkHistory: Array.isArray(parsed.checkHistory) ? parsed.checkHistory : [],
    };
  } catch {
    throw new Error('Incorrect passphrase or corrupted backup file.');
  }
}

const AUTH_PBKDF2_ITERATIONS = 210_000;
const PBKDF2_RECORD_PREFIX = 'pbkdf2_v2:';
const E2EE_ENVELOPE_PREFIX = 'CF_E2EE_v1:';
const KEYRING_DB_NAME = 'checkfirst_keyring_db';
const KEYRING_STORE_NAME = 'keys';
const DEVICE_AES_KEY_ID = 'device_vault_aes_v1';

let cachedDeviceKeyPromise: Promise<CryptoKey | null> | null = null;

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

async function derivePbkdf2Bits(secret: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: new Uint8Array(salt),
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    256
  );
  return new Uint8Array(bits);
}

/**
 * Generates a salted PBKDF2-HMAC-SHA256 verifier string (`pbkdf2_v2:<saltB64>:<hashB64>`).
 */
export async function hashSecretPbkdf2(secret: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const derived = await derivePbkdf2Bits(secret, salt, AUTH_PBKDF2_ITERATIONS);
  return `${PBKDF2_RECORD_PREFIX}${toB64(salt)}:${toB64(derived)}`;
}

/**
 * Verifies a plaintext secret against a `pbkdf2_v2:` verifier using constant-time equality.
 */
export async function verifySecretPbkdf2(secret: string, storedRecord: string): Promise<boolean> {
  if (!storedRecord.startsWith(PBKDF2_RECORD_PREFIX)) return false;
  const parts = storedRecord.slice(PBKDF2_RECORD_PREFIX.length).split(':');
  if (parts.length !== 2) return false;
  try {
    const salt = fromB64(parts[0]);
    const expected = fromB64(parts[1]);
    if (salt.byteLength < 8 || expected.byteLength !== 32) return false;
    const computed = await derivePbkdf2Bits(secret, salt, AUTH_PBKDF2_ITERATIONS);
    return constantTimeEqual(computed, expected);
  } catch {
    return false;
  }
}

export async function deriveKeyFromPassphrase(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  return deriveAesKey(passphrase, salt);
}

/**
 * Derives a deterministic AES-256-GCM key bound to a user ID for cross-device zero-knowledge sync.
 */
export async function deriveDeterministicSyncKey(passphrase: string, userId: string): Promise<CryptoKey> {
  const saltDigest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`checkfirst-e2ee-sync::${userId}`)
  );
  const saltBytes = new Uint8Array(saltDigest.slice(0, 16));
  return deriveAesKey(passphrase, saltBytes);
}

export function isEncryptedEnvelope(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.startsWith(E2EE_ENVELOPE_PREFIX);
}

/**
 * Encrypts UTF-8 text into `CF_E2EE_v1:<ivB64>:<cipherB64>` using AES-256-GCM.
 */
export async function encryptTextEnvelope(plaintext: string, key: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    key,
    encoded
  );
  return `${E2EE_ENVELOPE_PREFIX}${toB64(iv)}:${toB64(new Uint8Array(cipherBuffer))}`;
}

/**
 * Decrypts a `CF_E2EE_v1:` AES-256-GCM payload back to UTF-8 text.
 */
export async function decryptTextEnvelope(envelope: string, key: CryptoKey): Promise<string> {
  if (!isEncryptedEnvelope(envelope)) {
    throw new Error('Invalid E2EE payload prefix.');
  }
  const body = envelope.slice(E2EE_ENVELOPE_PREFIX.length);
  const sep = body.indexOf(':');
  if (sep <= 0) {
    throw new Error('Malformed E2EE envelope.');
  }
  const iv = fromB64(body.slice(0, sep));
  const cipherBytes = fromB64(body.slice(sep + 1));
  if (iv.byteLength !== 12 || cipherBytes.byteLength === 0) {
    throw new Error('Corrupt E2EE cipher parameters.');
  }
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    key,
    new Uint8Array(cipherBytes)
  );
  return new TextDecoder().decode(plainBuffer);
}

/**
 * Stores a non-extractable WebCrypto AES-256-GCM device key inside an isolated IndexedDB keyring store.
 */
export async function getOrCreateLocalDeviceAesKey(): Promise<CryptoKey | null> {
  if (cachedDeviceKeyPromise) return cachedDeviceKeyPromise;
  cachedDeviceKeyPromise = (async () => {
    if (typeof indexedDB === 'undefined' || !globalThis.crypto?.subtle) {
      return null;
    }
    const db = await new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(KEYRING_DB_NAME, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(KEYRING_STORE_NAME)) {
            req.result.createObjectStore(KEYRING_STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (!db) return null;

    const existing = await new Promise<CryptoKey | null>((resolve) => {
      try {
        const tx = db.transaction(KEYRING_STORE_NAME, 'readonly');
        const getReq = tx.objectStore(KEYRING_STORE_NAME).get(DEVICE_AES_KEY_ID);
        getReq.onsuccess = () => {
          const rec = getReq.result as { id: string; key?: CryptoKey } | undefined;
          resolve(rec?.key ?? null);
        };
        getReq.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (existing) {
      db.close();
      return existing;
    }

    const generated = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(KEYRING_STORE_NAME, 'readwrite');
        tx.objectStore(KEYRING_STORE_NAME).put({
          id: DEVICE_AES_KEY_ID,
          key: generated,
          createdAt: new Date().toISOString()
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
    return generated;
  })();

  return cachedDeviceKeyPromise;
}
