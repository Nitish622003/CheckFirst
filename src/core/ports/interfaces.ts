import type {
  AnalysisReport,
  Capabilities,
  CheckHistoryRecord,
  CheckKind,
  DeadlineRecord,
  DocumentRecord,
  ExtractedDoc,
  NeuralSemanticScore,
  NeuralStatus,
  SyncStatus,
  UserSession,
} from '../domain/types';

export interface OcrExtractOptions {
  enhanceContrast?: boolean;
  onProgress?: (pct: number, label: string) => void;
}

export interface IOcrEngine {
  readonly id: string;
  extractFromText(text: string): Promise<ExtractedDoc>;
  extractFromFile(file: File, options?: OcrExtractOptions): Promise<ExtractedDoc>;
}

export interface INeuralEngine {
  getStatus(): NeuralStatus;
  subscribe(listener: (status: NeuralStatus) => void): () => void;
  warmUp(): Promise<boolean>;
  embed(text: string): Promise<number[] | null>;
  scoreSemantics(text: string): Promise<NeuralSemanticScore | null>;
}

export interface IAnalyzerEngine {
  readonly rulepackVersion: string;
  analyze(text: string, preferredKind?: CheckKind, neuralScore?: NeuralSemanticScore | null): AnalysisReport;
}

export interface VaultSearchFilter {
  query?: string;
  queryEmbedding?: number[] | null;
  docType?: DocumentRecord['docType'] | 'all';
  pinnedOnly?: boolean;
}

export interface VaultSnapshot {
  documents: DocumentRecord[];
  deadlines: DeadlineRecord[];
  checkHistory: CheckHistoryRecord[];
}

export interface IVaultStore {
  init(): Promise<void>;
  listDocuments(filter?: VaultSearchFilter): Promise<Array<DocumentRecord & { semanticScore?: number }>>;
  saveDocument(doc: DocumentRecord): Promise<void>;
  togglePinDocument(id: string): Promise<void>;
  deleteDocument(id: string): Promise<void>;
  clearDocuments(filter?: { docType?: DocumentRecord['docType'] | 'all'; ids?: string[] }): Promise<string[]>;
  listDeadlines(): Promise<DeadlineRecord[]>;
  saveDeadline(deadline: DeadlineRecord): Promise<void>;
  updateDeadlineStatus(id: string, status: DeadlineRecord['status']): Promise<void>;
  deleteDeadline(id: string): Promise<void>;
  clearDeadlines(ids?: string[]): Promise<string[]>;
  listCheckHistory(): Promise<CheckHistoryRecord[]>;
  saveCheckHistory(entry: CheckHistoryRecord): Promise<void>;
  deleteCheckHistory(id: string): Promise<void>;
  clearCheckHistory(ids?: string[]): Promise<string[]>;
  restoreDeleted(ids: { documentIds?: string[]; deadlineIds?: string[]; historyIds?: string[] }): Promise<void>;
  getPreference(key: string): Promise<string | null>;
  setPreference(key: string, value: string): Promise<void>;
  exportRawSnapshot(): Promise<VaultSnapshot>;
  exportSyncSnapshot?(): Promise<VaultSnapshot>;
  importRawSnapshot(snapshot: VaultSnapshot): Promise<number>;
  isUnencryptedStorageFallback?(): boolean;
}

export interface IAuthProvider {
  readonly isCloudEnabled: boolean;
  getSession(): Promise<UserSession | null>;
  onAuthChange(cb: (user: UserSession | null) => void): () => void;
  signUp(email: string, password: string, fullName: string): Promise<{ user: UserSession | null; message: string }>;
  signIn(email: string, password: string): Promise<{ user: UserSession | null; message: string }>;
  signInWithGoogle(): Promise<{ ok: boolean; message: string }>;
  resetPassword(email: string): Promise<string>;
  signOut(): Promise<void>;
}

export interface ISyncEngine {
  getStatus(): SyncStatus;
  subscribe(cb: (s: SyncStatus) => void): () => void;
  syncNow(user: UserSession | null, vault: IVaultStore): Promise<SyncStatus>;
}

export interface IRestrictedCloudBackup {
  readonly isConfigured: boolean;
  readonly isConnected: boolean;
  connectRestrictedDrive(): Promise<boolean>;
  disconnect(): void;
  uploadEncryptedSnapshot(passphrase: string, vault: IVaultStore): Promise<string>;
  restoreEncryptedSnapshot(passphrase: string, vault: IVaultStore): Promise<number>;
}

export interface IGmailAutoSyncAdapter {
  readonly isConfigured: boolean;
  readonly isConnected: boolean;
  connectGmailReadonly(): Promise<boolean>;
  disconnect(): void;
  syncPurchasesToVault(params: {
    vault: IVaultStore;
    analyzer: IAnalyzerEngine;
    neural: INeuralEngine;
    notifier: INotifier;
    useSampleFallback?: boolean;
  }): Promise<{
    importedDocs: number;
    importedDeadlines: number;
    flaggedAlerts: number;
    skippedDuplicates: number;
    mode: 'live-gmail' | 'sample-inbox';
  }>;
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
  neural: INeuralEngine;
  analyzer: IAnalyzerEngine;
  vault: IVaultStore;
  auth: IAuthProvider;
  sync: ISyncEngine;
  driveBackup: IRestrictedCloudBackup;
  gmailSync: IGmailAutoSyncAdapter;
  notifier: INotifier;
  entitlements: IEntitlementProvider;
}
