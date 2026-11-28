import type { DeadlineRecord, DocumentRecord } from '../../core/domain/types';
import { searchVaultDocuments } from '../../core/engines/vaultSearchEngine';
import type { IVaultStore, VaultSearchFilter } from '../../core/ports/interfaces';
import { newId, nowUtc } from '../../core/utils/ids';

const STORAGE_KEY = 'clearledger.vault.v1';

interface LocalVaultSnapshot {
  schemaVersion: 1;
  documents: DocumentRecord[];
  deadlines: DeadlineRecord[];
  preferences: Record<string, string>;
}

function buildSeedData(): LocalVaultSnapshot {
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
      schemaVersion: 1,
      docType: 'ticket',
      title: 'Vande Bharat Express Ticket',
      merchant: 'IRCTC',
      rawText: 'PNR 482-9104821 Coach C4 Seat 32 New Delhi to Jaipur Departure 06:10 AM Total ₹1,485',
      amountMinor: 148500,
      currency: 'INR',
      docDateUtc: daysAgo(4),
      createdAtUtc: daysAgo(4),
      updatedAtUtc: daysAgo(4),
    },
    {
      id: doc2Id,
      schemaVersion: 1,
      docType: 'bill',
      title: 'November Electricity Bill',
      merchant: 'Tata Power',
      rawText: 'Electricity Bill Consumer #9902814 Paid via UPI Total ₹2,340 Due Nov 25',
      amountMinor: 234000,
      currency: 'INR',
      docDateUtc: daysAgo(7),
      createdAtUtc: daysAgo(7),
      updatedAtUtc: daysAgo(7),
    },
    {
      id: doc3Id,
      schemaVersion: 1,
      docType: 'contract',
      title: 'Apartment Lease Agreement',
      merchant: 'Skyline Residency',
      rawText: '11-month residential lease. Security deposit ₹50,000. 30 days prior written notice required.',
      amountMinor: 5000000,
      currency: 'INR',
      docDateUtc: daysAgo(22),
      createdAtUtc: daysAgo(22),
      updatedAtUtc: daysAgo(22),
    },
    {
      id: doc4Id,
      schemaVersion: 1,
      docType: 'receipt',
      title: 'Sony WH-1000XM5 Headphones Invoice',
      merchant: 'Amazon',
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
      schemaVersion: 1,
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
      schemaVersion: 1,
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
      schemaVersion: 1,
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
      schemaVersion: 1,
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

  return {
    schemaVersion: 1,
    documents,
    deadlines,
    preferences: { theme: 'ledger-ivory' },
  };
}

export class LocalVaultAdapter implements IVaultStore {
  private state: LocalVaultSnapshot = {
    schemaVersion: 1,
    documents: [],
    deadlines: [],
    preferences: {},
  };

  async init(): Promise<void> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as LocalVaultSnapshot;
        if (parsed && parsed.schemaVersion === 1) {
          this.state = parsed;
          return;
        }
      }
    } catch {
      // Fallback to seeded snapshot
    }
    this.state = buildSeedData();
    this.persist();
  }

  private persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }

  async listDocuments(filter?: VaultSearchFilter): Promise<DocumentRecord[]> {
    return searchVaultDocuments(
      this.state.documents,
      filter?.query ?? '',
      filter?.docType ?? 'all'
    );
  }

  async saveDocument(doc: DocumentRecord): Promise<void> {
    const idx = this.state.documents.findIndex((d) => d.id === doc.id);
    if (idx >= 0) this.state.documents[idx] = doc;
    else this.state.documents.unshift(doc);
    this.persist();
  }

  async deleteDocument(id: string): Promise<void> {
    const doc = this.state.documents.find((d) => d.id === id);
    if (doc) {
      doc.deletedAtUtc = nowUtc();
      doc.updatedAtUtc = nowUtc();
      this.persist();
    }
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
    this.persist();
  }

  async updateDeadlineStatus(id: string, status: DeadlineRecord['status']): Promise<void> {
    const d = this.state.deadlines.find((x) => x.id === id);
    if (d) {
      d.status = status;
      d.updatedAtUtc = nowUtc();
      this.persist();
    }
  }

  async deleteDeadline(id: string): Promise<void> {
    const d = this.state.deadlines.find((x) => x.id === id);
    if (d) {
      d.deletedAtUtc = nowUtc();
      d.updatedAtUtc = nowUtc();
      this.persist();
    }
  }

  async getPreference(key: string): Promise<string | null> {
    return this.state.preferences[key] ?? null;
  }

  async setPreference(key: string, value: string): Promise<void> {
    this.state.preferences[key] = value;
    this.persist();
  }

  async exportRawSnapshot(): Promise<{ documents: DocumentRecord[]; deadlines: DeadlineRecord[] }> {
    return {
      documents: this.state.documents.filter((d) => !d.deletedAtUtc),
      deadlines: this.state.deadlines.filter((d) => !d.deletedAtUtc),
    };
  }

  async importRawSnapshot(snapshot: { documents: DocumentRecord[]; deadlines: DeadlineRecord[] }): Promise<number> {
    let merged = 0;
    for (const doc of snapshot.documents) {
      const existing = this.state.documents.find((d) => d.id === doc.id);
      if (!existing || doc.updatedAtUtc > existing.updatedAtUtc) {
        await this.saveDocument(doc);
        merged++;
      }
    }
    for (const dl of snapshot.deadlines) {
      const existing = this.state.deadlines.find((d) => d.id === dl.id);
      if (!existing || dl.updatedAtUtc > existing.updatedAtUtc) {
        await this.saveDeadline(dl);
        merged++;
      }
    }
    return merged;
  }
}
