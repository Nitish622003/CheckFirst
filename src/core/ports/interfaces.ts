import type {
  AnalysisReport,
  Capabilities,
  CheckKind,
  DeadlineRecord,
  DocumentRecord,
  ExtractedDoc,
} from '../domain/types';

export interface IOcrEngine {
  readonly id: string;
  extractFromText(text: string): Promise<ExtractedDoc>;
  extractFromFile(file: File, onProgress?: (pct: number, label: string) => void): Promise<ExtractedDoc>;
}

export interface IAnalyzerEngine {
  readonly rulepackVersion: string;
  analyze(text: string, preferredKind?: CheckKind): AnalysisReport;
}

export interface VaultSearchFilter {
  query?: string;
  docType?: DocumentRecord['docType'] | 'all';
}

export interface IVaultStore {
  init(): Promise<void>;
  listDocuments(filter?: VaultSearchFilter): Promise<DocumentRecord[]>;
  saveDocument(doc: DocumentRecord): Promise<void>;
  deleteDocument(id: string): Promise<void>;
  listDeadlines(): Promise<DeadlineRecord[]>;
  saveDeadline(deadline: DeadlineRecord): Promise<void>;
  updateDeadlineStatus(id: string, status: DeadlineRecord['status']): Promise<void>;
  deleteDeadline(id: string): Promise<void>;
  getPreference(key: string): Promise<string | null>;
  setPreference(key: string, value: string): Promise<void>;
  exportRawSnapshot(): Promise<{ documents: DocumentRecord[]; deadlines: DeadlineRecord[] }>;
  importRawSnapshot(snapshot: { documents: DocumentRecord[]; deadlines: DeadlineRecord[] }): Promise<number>;
}

export interface INotifier {
  readonly channel: string;
  downloadIcs(deadline: DeadlineRecord): void;
  requestLocalNotificationPermission(): Promise<boolean>;
  scheduleLocalPreview(deadline: DeadlineRecord): Promise<boolean>;
}

export interface IEntitlementProvider {
  getCapabilities(): Capabilities;
}

export interface AppServices {
  ocr: IOcrEngine;
  analyzer: IAnalyzerEngine;
  vault: IVaultStore;
  notifier: INotifier;
  entitlements: IEntitlementProvider;
}
