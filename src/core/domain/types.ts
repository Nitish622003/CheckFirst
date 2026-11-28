export type ThemeId =
  | 'ledger-ivory'
  | 'sovereign-noir'
  | 'cashmere-brass'
  | 'velvet-oxblood'
  | 'jade-atelier'
  | 'obsidian-studio'
  | 'editorial-terracotta'
  | 'cobalt-swiss'
  | 'clarity-max';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tagline: string;
  tierLabel: 'Signature' | 'Ultra-Luxury' | 'Modern' | 'Accessible';
  isDark: boolean;
  swatches: [string, string, string, string]; // canvas, card, ink, accent
}

export type DocType = 'receipt' | 'bill' | 'contract' | 'message' | 'ticket' | 'other';
export type CheckKind = 'scam' | 'bill_math' | 'fine_print';
export type RiskLevel = 'low' | 'warn' | 'high';
export type DeadlineType = 'return' | 'trial' | 'warranty' | 'subscription';
export type BillingCycle = 'once' | 'monthly' | 'yearly';
export type DeadlineStatus = 'active' | 'done' | 'cancelled' | 'expired';

export interface DocumentRecord {
  id: string;
  schemaVersion: 1;
  docType: DocType;
  title: string;
  merchant?: string;
  rawText: string;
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
  schemaVersion: 1;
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

export interface FindingItem {
  tag: string;
  severity: RiskLevel;
  title: string;
  detail: string;
  excerpt?: string;
}

export interface MathLineItem {
  label: string;
  qty: number;
  unitMinor: number;
  totalMinor: number;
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

export interface AnalysisReport {
  id: string;
  kind: CheckKind;
  riskLevel: RiskLevel;
  score: number; // 0..100 risk
  headline: string;
  summary: string;
  findings: FindingItem[];
  mathSummary?: BillMathSummary;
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
  confidence: number;
  pageCount?: number;
}

export interface Capabilities {
  tier: 'free' | 'pro';
  cloudSync: boolean;
  multiChannelAlerts: boolean;
  enhancedOcr: boolean;
  allLuxuryThemes: boolean;
}

export interface VaultBackupPackage {
  magic: 'CLEARLEDGER_VAULTBAK';
  schemaVersion: 1;
  exportedAtUtc: string;
  encrypted: boolean;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
}
