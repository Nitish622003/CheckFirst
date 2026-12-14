import type { CheckHistoryRecord, DeadlineRecord, DocumentRecord } from '../../core/domain/types';
import { searchVaultDocuments } from '../../core/engines/vaultSearchEngine';
import type { IVaultStore, VaultSearchFilter, VaultSnapshot } from '../../core/ports/interfaces';
import { newId, nowUtc } from '../../core/utils/ids';
import {
  decryptTextEnvelope,
  encryptTextEnvelope,
  getOrCreateLocalDeviceAesKey,
  isEncryptedEnvelope,
} from '../../core/utils/vaultBackupCrypto';

const DB_NAME = 'checkfirst_vault_db';
const DB_VERSION = 2;
const STORE_NAME = 'snapshots';
const SNAPSHOT_KEY = 'primary_v2';
const LEGACY_LS_KEY = 'checkfirst.vault.v2';

interface StoredVaultState {
  schemaVersion: 2;
  documents: DocumentRecord[];
  deadlines: DeadlineRecord[];
  checkHistory: CheckHistoryRecord[];
  preferences: Record<string, string>;
}

interface EncryptedVaultRecord {
  schemaVersion: 2;
  encryptedEnvelope: string;
}

type PersistedVaultEntry = StoredVaultState | EncryptedVaultRecord;

function buildSeedData(): StoredVaultState {
  const now = new Date();
  const daysFromNow = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();

  const doc1Id = newId();
  const doc2Id = newId();
  const doc3Id = newId();
  const doc4Id = newId();

  const documents: DocumentRecord[] = [
    {
      id: doc1Id,
      schemaVersion: 2,
      docType: 'ticket',
      title: 'Vande Bharat Express Ticket',
      merchant: 'IRCTC',
      pinned: true,
      tags: ['travel', 'pnr', 'rail'],
      rawText: 'PNR 482-9104821 Coach C4 Seat 32 New Delhi to Jaipur Departure 06:10 AM Total ₹1,485',
      amountMinor: 148500,
      currency: 'INR',
      docDateUtc: daysAgo(4),
      createdAtUtc: daysAgo(4),
      updatedAtUtc: daysAgo(4),
    },
    {
      id: doc2Id,
      schemaVersion: 2,
      docType: 'bill',
      title: 'November Electricity Bill',
      merchant: 'Tata Power',
      pinned: false,
      tags: ['utility', 'upi', 'home'],
      rawText: 'Electricity Bill Consumer #9902814 Paid via UPI Total ₹2,340 Due Nov 25',
      amountMinor: 234000,
      currency: 'INR',
      docDateUtc: daysAgo(7),
      createdAtUtc: daysAgo(7),
      updatedAtUtc: daysAgo(7),
    },
    {
      id: doc3Id,
      schemaVersion: 2,
      docType: 'contract',
      title: 'Apartment Lease Agreement',
      merchant: 'Skyline Residency',
      pinned: true,
      tags: ['rent', 'deposit', 'lease'],
      rawText: '11-month residential lease. Security deposit ₹50,000. 30 days prior written notice required.',
      amountMinor: 5000000,
      currency: 'INR',
      docDateUtc: daysAgo(22),
      createdAtUtc: daysAgo(22),
      updatedAtUtc: daysAgo(22),
    },
    {
      id: doc4Id,
      schemaVersion: 2,
      docType: 'receipt',
      title: 'Sony WH-1000XM5 Headphones Invoice',
      merchant: 'Amazon',
      pinned: false,
      tags: ['electronics', 'warranty', 'return'],
      rawText: 'Amazon Order #402-8812910 Sony WH-1000XM5 Wireless Headphones 10-day return window 1 year warranty Total ₹24,990',
      amountMinor: 2499000,
      currency: 'INR',
      docDateUtc: daysAgo(6),
      createdAtUtc: daysAgo(6),
      updatedAtUtc: daysAgo(6),
    },
  ];

  const deadlines: DeadlineRecord[] = [
    {
      id: newId(),
      schemaVersion: 2,
      deadlineType: 'trial',
      title: 'Adobe Creative Cloud Free Trial',
      merchant: 'Adobe',
      amountMinor: 167500,
      currency: 'INR',
      billingCycle: 'monthly',
      dueAtUtc: daysFromNow(1),
      remindOffsetsSec: [-172800, -14400],
      status: 'active',
      createdAtUtc: daysAgo(5),
      updatedAtUtc: daysAgo(5),
    },
    {
      id: newId(),
      schemaVersion: 2,
      documentId: doc4Id,
      deadlineType: 'return',
      title: 'Sony WH-1000XM5 Return Window',
      merchant: 'Amazon',
      amountMinor: 2499000,
      currency: 'INR',
      billingCycle: 'once',
      dueAtUtc: daysFromNow(3),
      remindOffsetsSec: [-259200, -86400],
      status: 'active',
      createdAtUtc: daysAgo(6),
      updatedAtUtc: daysAgo(6),
    },
    {
      id: newId(),
      schemaVersion: 2,
      deadlineType: 'subscription',
      title: 'Spotify Family Plan Renewal',
      merchant: 'Spotify',
      amountMinor: 17900,
      currency: 'INR',
      billingCycle: 'monthly',
      dueAtUtc: daysFromNow(16),
      remindOffsetsSec: [-259200],
      status: 'active',
      createdAtUtc: daysAgo(14),
      updatedAtUtc: daysAgo(14),
    },
    {
      id: newId(),
      schemaVersion: 2,
      documentId: doc4Id,
      deadlineType: 'warranty',
      title: 'Sony WH-1000XM5 1-Yr Warranty',
      merchant: 'Sony / Amazon',
      amountMinor: 2499000,
      currency: 'INR',
      billingCycle: 'once',
      dueAtUtc: daysFromNow(358),
      remindOffsetsSec: [-2592000, -604800],
      status: 'active',
      createdAtUtc: daysAgo(6),
      updatedAtUtc: daysAgo(6),
    },
  ];

  const checkHistory: CheckHistoryRecord[] = [
    {
      id: newId(),
      kind: 'scam',
      riskLevel: 'high',
      score: 82,
      headline: 'High Risk — 3 scam signals detected',
      summary: 'Lookalike domain hdfc-kyc-verify.xyz + artificial 2-hour panic trigger.',
      snippet: 'URGENT: Your HDFC Bank account will be blocked in 2 hrs...',
      fullText:
        'URGENT: Your HDFC Bank account will be blocked in 2 hrs. Update your PAN & KYC immediately at http://hdfc-kyc-verify.xyz/login?utm_source=sms&fbclid=9912 or share OTP.',
      analyzedAtUtc: daysAgo(1),
    },
    {
      id: newId(),
      kind: 'bill_math',
      riskLevel: 'warn',
      score: 46,
      headline: 'Caution — Optional service charge spotted',
      summary: 'Calculated ₹1,491 vs printed ₹1,633 including ₹142 optional service charge.',
      snippet: 'Spice Garden Bistro • GST 5% + Service Charge 10%',
      fullText: [
        'Spice Garden Bistro',
        'Paneer Tikka Masala  420',
        'Butter Naan x2  240',
        'Butter Naan x2  240',
        'Fresh Lime Soda  180',
        'Service Charge 10%  108',
        'CGST + SGST 5%  54',
        'Grand Total  1490',
      ].join('\n'),
      analyzedAtUtc: daysAgo(3),
    },
  ];

  return {
    schemaVersion: 2,
    documents,
    deadlines,
    checkHistory,
    preferences: { theme: 'atelier-ivory' },
  };
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function idbGet(db: IDBDatabase): Promise<PersistedVaultEntry | null> {
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(SNAPSHOT_KEY);
    req.onsuccess = () => resolve((req.result as PersistedVaultEntry) ?? null);
    req.onerror = () => resolve(null);
  });
}

async function idbSet(db: IDBDatabase, val: PersistedVaultEntry): Promise<void> {
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(val, SNAPSHOT_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export class LocalVaultAdapter implements IVaultStore {
  private db: IDBDatabase | null = null;
  private deviceKey: CryptoKey | null = null;
  public unencryptedStorageFallback = false;

  isUnencryptedStorageFallback(): boolean {
    return this.unencryptedStorageFallback;
  }
  private state: StoredVaultState = {
    schemaVersion: 2,
    documents: [],
    deadlines: [],
    checkHistory: [],
    preferences: {},
  };

  async init(): Promise<void> {
    this.db = await openIdb();
    this.deviceKey = await getOrCreateLocalDeviceAesKey();
    try {
      // Purge any legacy plaintext mirror from localStorage on startup
      const legacyRaw = localStorage.getItem(LEGACY_LS_KEY);
      if (this.db) {
        const existing = await idbGet(this.db);
        if (existing && 'encryptedEnvelope' in existing && isEncryptedEnvelope(existing.encryptedEnvelope)) {
          if (this.deviceKey) {
            try {
              const plainJson = await decryptTextEnvelope(existing.encryptedEnvelope, this.deviceKey);
              const decoded = JSON.parse(plainJson) as StoredVaultState;
              if (decoded && decoded.schemaVersion === 2) {
                this.state = decoded;
                localStorage.removeItem(LEGACY_LS_KEY);
                return;
              }
            } catch {
              // Fall through if device keyring was reset
            }
          }
        } else if (existing && 'documents' in existing && existing.schemaVersion === 2) {
          this.state = existing;
          await this.persist();
          localStorage.removeItem(LEGACY_LS_KEY);
          return;
        }
      }
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw) as StoredVaultState;
        if (parsed && parsed.schemaVersion === 2) {
          this.state = parsed;
          await this.persist();
          localStorage.removeItem(LEGACY_LS_KEY);
          return;
        }
      }
    } catch {
      // Seed fresh if storage unreadable
    }
    this.state = buildSeedData();
    await this.persist();
  }

  private async persist(): Promise<void> {
    try {
      localStorage.removeItem(LEGACY_LS_KEY);
    } catch {
      // Ignore storage access restrictions
    }
    if (!this.db) return;

    if (this.deviceKey) {
      this.unencryptedStorageFallback = false;
      const envelope = await encryptTextEnvelope(JSON.stringify(this.state), this.deviceKey);
      await idbSet(this.db, { schemaVersion: 2, encryptedEnvelope: envelope });
      return;
    }
    // WebCrypto unavailable (e.g. non-HTTPS origin / test JSDOM): surface explicit state instead of silent plaintext.
    this.unencryptedStorageFallback = true;
    console.warn('CheckFirst: deviceKey unavailable; IndexedDB vault persisted unencrypted.');
    await idbSet(this.db, this.state);
  }

  async listDocuments(filter?: VaultSearchFilter) {
    return searchVaultDocuments(
      this.state.documents,
      filter?.query ?? '',
      filter?.docType ?? 'all',
      filter?.queryEmbedding ?? null,
      Boolean(filter?.pinnedOnly)
    );
  }

  async saveDocument(doc: DocumentRecord): Promise<void> {
    const idx = this.state.documents.findIndex((d) => d.id === doc.id);
    if (idx >= 0) this.state.documents[idx] = doc;
    else this.state.documents.unshift(doc);
    await this.persist();
  }

  async togglePinDocument(id: string): Promise<void> {
    const doc = this.state.documents.find((d) => d.id === id);
    if (doc) {
      doc.pinned = !doc.pinned;
      doc.updatedAtUtc = nowUtc();
      await this.persist();
    }
  }

  async deleteDocument(id: string): Promise<void> {
    const doc = this.state.documents.find((d) => d.id === id);
    if (doc) {
      doc.deletedAtUtc = nowUtc();
      doc.updatedAtUtc = nowUtc();
      await this.persist();
    }
  }

  async clearDocuments(filter?: { docType?: DocumentRecord['docType'] | 'all'; ids?: string[] }): Promise<string[]> {
    const ts = nowUtc();
    const idSet = filter?.ids ? new Set(filter.ids) : null;
    const clearedIds: string[] = [];
    for (const doc of this.state.documents) {
      if (doc.deletedAtUtc) continue;
      if (idSet && !idSet.has(doc.id)) continue;
      if (!idSet && filter?.docType && filter.docType !== 'all' && doc.docType !== filter.docType) continue;
      doc.deletedAtUtc = ts;
      doc.updatedAtUtc = ts;
      clearedIds.push(doc.id);
    }
    if (clearedIds.length > 0) await this.persist();
    return clearedIds;
  }

  async listDeadlines(): Promise<DeadlineRecord[]> {
    return this.state.deadlines
      .filter((d) => !d.deletedAtUtc)
      .sort((a, b) => a.dueAtUtc.localeCompare(b.dueAtUtc));
  }

  async saveDeadline(deadline: DeadlineRecord): Promise<void> {
    const idx = this.state.deadlines.findIndex((d) => d.id === deadline.id);
    if (idx >= 0) this.state.deadlines[idx] = deadline;
    else this.state.deadlines.unshift(deadline);
    await this.persist();
  }

  async updateDeadlineStatus(id: string, status: DeadlineRecord['status']): Promise<void> {
    const d = this.state.deadlines.find((x) => x.id === id);
    if (d) {
      d.status = status;
      d.updatedAtUtc = nowUtc();
      await this.persist();
    }
  }

  async deleteDeadline(id: string): Promise<void> {
    const d = this.state.deadlines.find((x) => x.id === id);
    if (d) {
      d.deletedAtUtc = nowUtc();
      d.updatedAtUtc = nowUtc();
      await this.persist();
    }
  }

  async clearDeadlines(ids?: string[]): Promise<string[]> {
    const ts = nowUtc();
    const idSet = ids ? new Set(ids) : null;
    const clearedIds: string[] = [];
    for (const dl of this.state.deadlines) {
      if (dl.deletedAtUtc) continue;
      if (idSet && !idSet.has(dl.id)) continue;
      dl.deletedAtUtc = ts;
      dl.updatedAtUtc = ts;
      clearedIds.push(dl.id);
    }
    if (clearedIds.length > 0) await this.persist();
    return clearedIds;
  }

  async listCheckHistory(): Promise<CheckHistoryRecord[]> {
    return this.state.checkHistory
      .filter((h) => !h.deletedAtUtc)
      .sort((a, b) => b.analyzedAtUtc.localeCompare(a.analyzedAtUtc));
  }

  async saveCheckHistory(entry: CheckHistoryRecord): Promise<void> {
    const keyOf = (h: CheckHistoryRecord) => `${h.kind}::${(h.fullText ?? h.snippet).trim()}`;
    const entryKey = keyOf(entry);
    this.state.checkHistory = [
      entry,
      ...this.state.checkHistory.filter((h) => h.id !== entry.id && keyOf(h) !== entryKey),
    ].slice(0, 80);
    await this.persist();
  }

  async deleteCheckHistory(id: string): Promise<void> {
    const h = this.state.checkHistory.find((x) => x.id === id);
    if (h) {
      h.deletedAtUtc = nowUtc();
      await this.persist();
    }
  }

  async clearCheckHistory(ids?: string[]): Promise<string[]> {
    const ts = nowUtc();
    const idSet = ids ? new Set(ids) : null;
    const clearedIds: string[] = [];
    for (const h of this.state.checkHistory) {
      if (h.deletedAtUtc) continue;
      if (idSet && !idSet.has(h.id)) continue;
      h.deletedAtUtc = ts;
      clearedIds.push(h.id);
    }
    if (clearedIds.length > 0) await this.persist();
    return clearedIds;
  }

  async restoreDeleted(ids: {
    documentIds?: string[];
    deadlineIds?: string[];
    historyIds?: string[];
  }): Promise<void> {
    const ts = nowUtc();
    let changed = false;
    if (ids.documentIds?.length) {
      const set = new Set(ids.documentIds);
      for (const doc of this.state.documents) {
        if (set.has(doc.id) && doc.deletedAtUtc) {
          doc.deletedAtUtc = null;
          doc.updatedAtUtc = ts;
          changed = true;
        }
      }
    }
    if (ids.deadlineIds?.length) {
      const set = new Set(ids.deadlineIds);
      for (const dl of this.state.deadlines) {
        if (set.has(dl.id) && dl.deletedAtUtc) {
          dl.deletedAtUtc = null;
          dl.updatedAtUtc = ts;
          changed = true;
        }
      }
    }
    if (ids.historyIds?.length) {
      const set = new Set(ids.historyIds);
      for (const h of this.state.checkHistory) {
        if (set.has(h.id) && h.deletedAtUtc) {
          h.deletedAtUtc = null;
          changed = true;
        }
      }
    }
    if (changed) await this.persist();
  }

  async getPreference(key: string): Promise<string | null> {
    return this.state.preferences[key] ?? null;
  }

  async setPreference(key: string, value: string): Promise<void> {
    this.state.preferences[key] = value;
    await this.persist();
  }

  async exportRawSnapshot(): Promise<VaultSnapshot> {
    return {
      documents: this.state.documents.filter((d) => !d.deletedAtUtc),
      deadlines: this.state.deadlines.filter((d) => !d.deletedAtUtc),
      checkHistory: this.state.checkHistory.filter((h) => !h.deletedAtUtc),
    };
  }

  async exportSyncSnapshot(): Promise<VaultSnapshot> {
    return {
      documents: [...this.state.documents],
      deadlines: [...this.state.deadlines],
      checkHistory: [...this.state.checkHistory],
    };
  }

  async importRawSnapshot(snapshot: VaultSnapshot): Promise<number> {
    let merged = 0;
    for (const doc of snapshot.documents) {
      const existing = this.state.documents.find((d) => d.id === doc.id);
      if (!existing || doc.updatedAtUtc > existing.updatedAtUtc) {
        const idx = this.state.documents.findIndex((d) => d.id === doc.id);
        if (idx >= 0) this.state.documents[idx] = doc;
        else this.state.documents.unshift(doc);
        merged++;
      }
    }
    for (const dl of snapshot.deadlines) {
      const existing = this.state.deadlines.find((d) => d.id === dl.id);
      if (!existing || dl.updatedAtUtc > existing.updatedAtUtc) {
        const idx = this.state.deadlines.findIndex((d) => d.id === dl.id);
        if (idx >= 0) this.state.deadlines[idx] = dl;
        else this.state.deadlines.unshift(dl);
        merged++;
      }
    }
    for (const h of snapshot.checkHistory ?? []) {
      if (!this.state.checkHistory.some((x) => x.id === h.id)) {
        this.state.checkHistory.push(h);
        merged++;
      }
    }
    await this.persist();
    return merged;
  }
}
