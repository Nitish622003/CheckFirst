import type { DeadlineRecord, DocumentRecord, SyncStatus, UserSession } from '../../core/domain/types';
import type { ISyncEngine, IVaultStore } from '../../core/ports/interfaces';
import { nowUtc } from '../../core/utils/ids';
import {
  decryptTextEnvelope,
  deriveDeterministicSyncKey,
  encryptTextEnvelope,
  isEncryptedEnvelope,
} from '../../core/utils/vaultBackupCrypto';
import { getSupabaseClient } from '../auth/hybridAuthAdapter';

// Volatile in-memory Zero-Knowledge sync passphrase (never persisted to localStorage)
let volatileSyncPassphrase = '';

export function setCloudSyncPassphrase(passphrase: string): void {
  volatileSyncPassphrase = passphrase.trim();
}

export function clearCloudSyncPassphrase(): void {
  volatileSyncPassphrase = '';
}

export function hasCloudSyncPassphrase(): boolean {
  return volatileSyncPassphrase.length > 0;
}

async function sealField(value: string, key: CryptoKey): Promise<string> {
  return encryptTextEnvelope(value, key);
}

async function unsealField(value: string, key: CryptoKey | null): Promise<{ text: string; legacyPlaintext: boolean }> {
  if (!isEncryptedEnvelope(value)) return { text: value, legacyPlaintext: true };
  if (!key) {
    throw new Error('Zero-Knowledge Sync Passphrase required to decrypt cloud vault.');
  }
  return { text: await decryptTextEnvelope(value, key), legacyPlaintext: false };
}

export class SupabaseSyncAdapter implements ISyncEngine {
  private status: SyncStatus = {
    mode: getSupabaseClient() ? 'cloud-supabase' : 'local-only',
    lastSyncedUtc: null,
    pendingCount: 0,
    state: 'idle',
  };
  private listeners = new Set<(s: SyncStatus) => void>();

  private setStatus(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch };
    for (const cb of this.listeners) cb(this.status);
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  subscribe(cb: (s: SyncStatus) => void): () => void {
    this.listeners.add(cb);
    cb(this.status);
    return () => this.listeners.delete(cb);
  }

  async syncNow(user: UserSession | null, vault: IVaultStore): Promise<SyncStatus> {
    const client = getSupabaseClient();
    if (!client || !user || user.provider !== 'supabase') {
      const snap = await vault.exportRawSnapshot();
      this.setStatus({
        mode: client ? 'cloud-supabase' : 'local-only',
        state: 'idle',
        pendingCount: snap.documents.length + snap.deadlines.length,
        message: !client
          ? 'Local-only persistence active (add Supabase keys in .env for cross-device reinstall sync)'
          : 'Sign in to back up & restore across device reinstalls',
      });
      return this.status;
    }

    this.setStatus({ state: 'syncing', message: 'Syncing encrypted local records with Supabase...' });

    try {
      const snap = (await vault.exportSyncSnapshot?.()) ?? (await vault.exportRawSnapshot());
      const syncKey = volatileSyncPassphrase
        ? await deriveDeterministicSyncKey(volatileSyncPassphrase, user.id)
        : null;
      if (!syncKey) {
        this.setStatus({
          mode: 'cloud-supabase',
          state: 'error',
          pendingCount: snap.documents.length + snap.deadlines.length,
          message: 'Set a Zero-Knowledge Sync Passphrase before cloud sync — plaintext upload blocked.',
        });
        return this.status;
      }

      // 1. Push local documents (client-side E2EE when Zero-Knowledge Sync Passphrase is active)
      if (snap.documents.length > 0) {
        const rows = await Promise.all(
          snap.documents.map(async (d) => ({
            id: d.id,
            user_id: user.id,
            schema_version: 1,
            doc_type: d.docType,
            title: await sealField(d.title, syncKey),
            merchant: d.merchant ? await sealField(d.merchant, syncKey) : null,
            raw_text: await sealField(d.rawText, syncKey),
            pinned: Boolean(d.pinned),
            tags_json: d.tags ?? [],
            amount_minor: d.amountMinor ?? null,
            currency: d.currency,
            doc_date_utc: d.docDateUtc ?? null,
            created_at_utc: d.createdAtUtc,
            updated_at_utc: d.updatedAtUtc,
            deleted_at_utc: d.deletedAtUtc ?? null,
          }))
        );
        const { error } = await client.from('documents').upsert(rows, { onConflict: 'user_id,id' });
        if (error) throw error;
      }

      if (snap.deadlines.length > 0) {
        const rows = await Promise.all(
          snap.deadlines.map(async (dl) => ({
            id: dl.id,
            user_id: user.id,
            schema_version: 1,
            document_id: dl.documentId ?? null,
            deadline_type: dl.deadlineType,
            title: await sealField(dl.title, syncKey),
            merchant: dl.merchant ? await sealField(dl.merchant, syncKey) : null,
            amount_minor: dl.amountMinor ?? null,
            currency: dl.currency,
            billing_cycle: dl.billingCycle,
            due_at_utc: dl.dueAtUtc,
            remind_offsets_json: dl.remindOffsetsSec,
            status: dl.status,
            created_at_utc: dl.createdAtUtc,
            updated_at_utc: dl.updatedAtUtc,
            deleted_at_utc: dl.deletedAtUtc ?? null,
          }))
        );
        const { error } = await client.from('deadlines').upsert(rows, { onConflict: 'user_id,id' });
        if (error) throw error;
      }

      // 2. Pull latest remote rows (restores everything after uninstall + reinstall)
      const [{ data: remoteDocs, error: docsErr }, { data: remoteDls, error: dlsErr }] = await Promise.all([
        client.from('documents').select('*').eq('user_id', user.id),
        client.from('deadlines').select('*').eq('user_id', user.id),
      ]);
      if (docsErr) throw docsErr;
      if (dlsErr) throw dlsErr;

      let legacyPlaintextPulled = false;
      const unwrap = async (val: string) => {
        const res = await unsealField(val, syncKey);
        if (res.legacyPlaintext) legacyPlaintextPulled = true;
        return res.text;
      };

      const mappedDocs: DocumentRecord[] = await Promise.all(
        (remoteDocs ?? []).map(async (r) => ({
          id: r.id,
          schemaVersion: 2,
          docType: r.doc_type,
          title: await unwrap(r.title),
          merchant: r.merchant ? await unwrap(r.merchant) : undefined,
          rawText: await unwrap(r.raw_text),
          pinned: Boolean(r.pinned),
          tags: Array.isArray(r.tags_json) ? r.tags_json : [],
          amountMinor: r.amount_minor ?? undefined,
          currency: r.currency ?? 'INR',
          docDateUtc: r.doc_date_utc ?? undefined,
          createdAtUtc: r.created_at_utc,
          updatedAtUtc: r.updated_at_utc,
          deletedAtUtc: r.deleted_at_utc,
        }))
      );

      const mappedDls: DeadlineRecord[] = await Promise.all(
        (remoteDls ?? []).map(async (r) => ({
          id: r.id,
          schemaVersion: 2,
          documentId: r.document_id ?? undefined,
          deadlineType: r.deadline_type,
          title: await unwrap(r.title),
          merchant: r.merchant ? await unwrap(r.merchant) : undefined,
          amountMinor: r.amount_minor ?? undefined,
          currency: r.currency ?? 'INR',
          billingCycle: r.billing_cycle ?? 'once',
          dueAtUtc: r.due_at_utc,
          remindOffsetsSec: Array.isArray(r.remind_offsets_json) ? r.remind_offsets_json : [-172800],
          status: r.status ?? 'active',
          createdAtUtc: r.created_at_utc,
          updatedAtUtc: r.updated_at_utc,
          deletedAtUtc: r.deleted_at_utc,
        }))
      );

      await vault.importRawSnapshot({ documents: mappedDocs, deadlines: mappedDls, checkHistory: [] });

      this.setStatus({
        mode: 'cloud-supabase',
        state: 'synced',
        pendingCount: 0,
        lastSyncedUtc: nowUtc(),
        message: legacyPlaintextPulled
          ? 'Cloud Vault synced (warning: legacy unencrypted remote rows migrated to E2EE)'
          : 'Zero-Knowledge E2EE Cloud Vault synced cleanly',
      });
    } catch (err) {
      this.setStatus({
        state: 'error',
        message: err instanceof Error ? err.message : 'Sync paused — local data remains safe',
      });
    }

    return this.status;
  }
}
