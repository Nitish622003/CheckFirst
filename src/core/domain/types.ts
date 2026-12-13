export type ThemeId =
  | 'theme'
  | 'liquid-glass'
  | 'aurora-velvet'
  | 'dark-graphite'
  | 'neo-brutal'
  | 'bento-pastel'
  | 'cyber-kinetic'
  | 'sovereign-noir'
  | 'cashmere-brass'
  | 'velvet-oxblood'
  | 'atelier-ivory'
  | 'swiss-cobalt'
  | 'clarity-max'
  | 'midnight-velvet'
  | 'sage-calm';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  era: string;
  tagline: string;
  tierLabel: 'Modern UI' | 'Ultra-Luxury' | 'Signature' | 'Accessible';
  isDark: boolean;
  swatches: [string, string, string, string];
  craftNotes: string;
}

export type DocType = 'receipt' | 'bill' | 'contract' | 'message' | 'ticket' | 'other';
export type CheckKind = 'scam' | 'bill_math' | 'fine_print' | 'care';
export type RiskLevel = 'low' | 'warn' | 'high';
export type DeadlineType = 'return' | 'trial' | 'warranty' | 'subscription' | 'refill';
export type BillingCycle = 'once' | 'monthly' | 'yearly';
export type DeadlineStatus = 'active' | 'done' | 'cancelled' | 'expired';

export interface UserSession {
  id: string;
  email: string;
  fullName: string;
  provider: 'supabase' | 'local-session';
  createdAtUtc: string;
}

export interface SyncStatus {
  mode: 'cloud-supabase' | 'local-only';
  lastSyncedUtc: string | null;
  pendingCount: number;
  state: 'idle' | 'syncing' | 'synced' | 'error';
  message?: string;
}

export interface DocumentRecord {
  id: string;
  schemaVersion: 2;
  docType: DocType;
  title: string;
  merchant?: string;
  rawText: string;
  imagePreviewDataUrl?: string;
  pinned?: boolean;
  tags?: string[];
  embedding?: number[];
  mimeType?: string;
  fileHash?: string;
  amountMinor?: number;
  currency: string;
  docDateUtc?: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  deletedAtUtc?: string | null;
}

export interface DeadlineRecord {
  id: string;
  schemaVersion: 2;
  documentId?: string;
  deadlineType: DeadlineType;
  title: string;
  merchant?: string;
  amountMinor?: number;
  currency: string;
  billingCycle: BillingCycle;
  dueAtUtc: string;
  remindOffsetsSec: number[];
  status: DeadlineStatus;
  createdAtUtc: string;
  updatedAtUtc: string;
  deletedAtUtc?: string | null;
}

export interface CheckHistoryRecord {
  id: string;
  kind: CheckKind;
  riskLevel: RiskLevel;
  score: number;
  headline: string;
  summary: string;
  snippet: string;
  fullText?: string;
  analyzedAtUtc: string;
  deletedAtUtc?: string | null;
}

export interface FindingItem {
  tag: string;
  source: 'rule' | 'ml' | 'neural';
  severity: RiskLevel;
  title: string;
  detail: string;
  excerpt?: string;
}

export interface MathLineItem {
  id: string;
  label: string;
  qty: number;
  unitMinor: number;
  totalMinor: number;
  isFee?: boolean;
  included: boolean;
}

export interface BillMathSummary {
  currency: string;
  itemsSubtotalMinor: number;
  taxMinor: number;
  feesMinor: number;
  discountMinor: number;
  expectedTotalMinor: number;
  printedTotalMinor: number | null;
  discrepancyMinor: number | null;
  items: MathLineItem[];
}

export interface UpiPayDetails {
  payeeVpa: string;
  payeeName?: string;
  amount?: string;
  minimumAmount?: string;
  mode?: string;
  note?: string;
  isCollectOrMandate: boolean;
  isPersonalHandle: boolean;
  amountEditable: boolean;
}

export interface UrlXRayReport {
  rawUrl: string;
  cleanUrl: string;
  strippedTrackers: string[];
  scheme: string;
  subdomain: string;
  rootDomain: string;
  publicSuffix: string;
  isPunycode: boolean;
  isRawIp: boolean;
  isShortener: boolean;
  hasAuthoritySpoof?: boolean;
  spoofedBrand?: string;
  isUpiCollect?: boolean;
  upiDetails?: UpiPayDetails;
  risk: RiskLevel;
  reasons: string[];
}

export interface EnsembleBreakdown {
  deterministicScore: number;
  mlScore: number;
  neuralScore: number | null;
  neuralActive: boolean;
  mlLabel: string;
  neuralConcept?: string;
  finalScore: number;
}

export interface ExtractedDeadlineHint {
  deadlineType: DeadlineType;
  title: string;
  merchant?: string;
  dueAtUtc: string;
  amountMinor?: number;
  currency: string;
  billingCycle: BillingCycle;
  confidence: 'high' | 'medium';
}

export interface CareDecodedItem {
  code: string;
  meaning: string;
  context?: string;
}

export interface CareSummary {
  documentRole: 'prescription' | 'lab_report' | 'care_note';
  decodedInstructions: CareDecodedItem[];
  labHighlights: Array<{ marker: string; summary: string }>;
  doctorQuestions: string[];
  disclaimer: string;
}

export interface AnalysisReport {
  id: string;
  kind: CheckKind;
  riskLevel: RiskLevel;
  score: number;
  headline: string;
  summary: string;
  findings: FindingItem[];
  ensemble: EnsembleBreakdown;
  urlXRay: UrlXRayReport[];
  upiSummary?: UpiPayDetails;
  mathSummary?: BillMathSummary;
  careSummary?: CareSummary;
  suggestedReply?: string;
  deadlineHints: ExtractedDeadlineHint[];
  rulepackVersion: string;
  analyzedAtUtc: string;
}

export interface ExtractedDoc {
  text: string;
  sourceKind: 'text' | 'image' | 'pdf';
  fileName?: string;
  mimeType?: string;
  previewDataUrl?: string;
  enhancedPreviewDataUrl?: string;
  confidence: number;
  pageCount?: number;
}

export interface NeuralStatus {
  state: 'idle' | 'downloading' | 'ready' | 'error';
  progressPct: number;
  detail: string;
  modelName: string;
}

export interface NeuralSemanticScore {
  scamSim: number;
  trapSim: number;
  legitSim: number;
  topConcept: string;
}

export interface Capabilities {
  tier: 'free' | 'pro';
  cloudSync: boolean;
  multiChannelAlerts: boolean;
  enhancedOcr: boolean;
  neuralEngine: boolean;
}

export interface VaultBackupPackage {
  magic: 'CHECKFIRST_VAULTBAK';
  schemaVersion: 2;
  exportedAtUtc: string;
  encrypted: boolean;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
}
