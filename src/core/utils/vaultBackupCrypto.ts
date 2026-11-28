import type { DeadlineRecord, DocumentRecord, VaultBackupPackage } from '../domain/types';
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

export async function createEncryptedBackup(
  passphrase: string,
  snapshot: { documents: DocumentRecord[]; deadlines: DeadlineRecord[] }
): Promise<VaultBackupPackage> {
  if (passphrase.trim().length < 6) {
    throw new Error('Use a passphrase of at least 6 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(snapshot));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);

  return {
    magic: 'CLEARLEDGER_VAULTBAK',
    schemaVersion: 1,
    exportedAtUtc: nowUtc(),
    encrypted: true,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    saltB64: toB64(salt),
    ivB64: toB64(iv),
    ciphertextB64: toB64(new Uint8Array(cipherBuf)),
  };
}

export async function decryptBackupPackage(
  passphrase: string,
  pkg: VaultBackupPackage
): Promise<{ documents: DocumentRecord[]; deadlines: DeadlineRecord[] }> {
  if (pkg.magic !== 'CLEARLEDGER_VAULTBAK' || pkg.schemaVersion !== 1) {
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
    };
  } catch {
    throw new Error('Incorrect passphrase or corrupted backup file.');
  }
}
