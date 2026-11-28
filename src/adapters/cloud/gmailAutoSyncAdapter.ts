import type {
  IAnalyzerEngine,
  IGmailAutoSyncAdapter,
  INeuralEngine,
  INotifier,
  IVaultStore,
} from '../../core/ports/interfaces';
import {
  buildAutoDeadlines,
  buildAutoVaultDocument,
  buildCheckHistoryEntry,
  hasMatchingDocument,
  inferDocTypeFromText,
  shouldAutoFileAnalysis,
} from '../../core/engines/autoFilingEngine';
import {
  getGoogleClientId,
  requestGoogleAccessToken,
  revokeGoogleAccessToken,
} from './googleOAuthHelper';

const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const TRANSACTION_QUERY =
  'category:purchases OR subject:(invoice OR receipt OR "order confirmed" OR ticket OR PNR OR warranty OR "free trial" OR subscription)';

export interface GmailSyncSummary {
  importedDocs: number;
  importedDeadlines: number;
  flaggedAlerts: number;
  skippedDuplicates: number;
  mode: 'live-gmail' | 'sample-inbox';
}

interface GmailMessagePart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailMessagePart[];
}

interface GmailMessagePayload {
  id: string;
  snippet?: string;
  payload?: GmailMessagePart & {
    headers?: Array<{ name?: string; value?: string }>;
  };
}

export function decodeBase64UrlUtf8(raw: string): string {
  try {
    const padded = raw.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(raw.length / 4) * 4, '=');
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractBodyText(part?: GmailMessagePart): string {
  if (!part) return '';
  if (part.mimeType === 'text/plain' && part.body?.data) {
    return decodeBase64UrlUtf8(part.body.data);
  }
  if (part.parts && part.parts.length > 0) {
    for (const child of part.parts) {
      const plain = extractBodyText(child);
      if (plain.trim()) return plain;
    }
  }
  if (part.mimeType === 'text/html' && part.body?.data) {
    return stripHtmlTags(decodeBase64UrlUtf8(part.body.data));
  }
  return part.body?.data ? decodeBase64UrlUtf8(part.body.data) : '';
}

export function parseGmailApiPayloadToText(msg: GmailMessagePayload): {
  sourceTag: string;
  subject: string;
  from: string;
  combinedText: string;
} {
  const headers = msg.payload?.headers ?? [];
  const getHeader = (name: string) =>
    headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value?.trim() ?? '';

  const subject = getHeader('Subject') || 'Email Receipt';
  const from = getHeader('From');
  const body = extractBodyText(msg.payload).slice(0, 6000).trim();
  const content = body || msg.snippet || '';
  const combinedText = [from ? `From: ${from}` : '', `Subject: ${subject}`, content].filter(Boolean).join('\n');

  return {
    sourceTag: `gmail:${msg.id}`,
    subject,
    from,
    combinedText,
  };
}

export function getSampleTransactionalEmails(): GmailMessagePayload[] {
  const b64 = (s: string) =>
    btoa(unescape(encodeURIComponent(s)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

  return [
    {
      id: 'sample-irctc-01',
      payload: {
        headers: [
          { name: 'From', value: 'ticketadmin@irctc.co.in' },
          { name: 'Subject', value: 'IRCTC E-Ticket PNR 641-9920144 Confirmed' },
        ],
        mimeType: 'text/plain',
        body: {
          data: b64(
            'IRCTC Booking Confirmed.\nPNR 641-9920144 Train 22436 Vande Bharat Express Coach C2 Seat 18.\nDeparture New Delhi to Varanasi.\nTicket Fare  1540\nConvenience Fee  35\nGrand Total ₹1,575'
          ),
        },
      },
    },
    {
      id: 'sample-trial-02',
      payload: {
        headers: [
          { name: 'From', value: 'billing@notion.so' },
          { name: 'Subject', value: 'Your 14-day free trial for Notion Plus has started' },
        ],
        mimeType: 'text/plain',
        body: {
          data: b64(
            'Welcome to Notion Plus 14-day free trial.\nPlan will automatically renew monthly at ₹849 unless cancelled prior to renewal.'
          ),
        },
      },
    },
    {
      id: 'sample-amazon-03',
      payload: {
        headers: [
          { name: 'From', value: 'auto-confirm@amazon.in' },
          { name: 'Subject', value: 'Order #408-7731204 Delivered: Logitech MX Master 3S' },
        ],
        mimeType: 'text/plain',
        body: {
          data: b64(
            'Amazon Order #408-7731204 Delivered.\nLogitech MX Master 3S Wireless Mouse Total ₹8,995.\n10-day return window. 1 year manufacturer warranty.'
          ),
        },
      },
    },
  ];
}

/**
 * On-Device Gmail Purchases & Trials Auto-Sync.
 * Fetches only transactional headers/snippets (`gmail.readonly`), evaluates them
 * 100% locally using CheckFirst engines, and auto-files into Vault + Radar.
 */
export class GmailAutoSyncAdapter implements IGmailAutoSyncAdapter {
  private accessToken: string | null = null;

  get isConfigured(): boolean {
    return Boolean(getGoogleClientId());
  }

  get isConnected(): boolean {
    return this.accessToken !== null;
  }

  async connectGmailReadonly(): Promise<boolean> {
    this.accessToken = await requestGoogleAccessToken(GMAIL_READONLY_SCOPE, 'consent');
    return true;
  }

  disconnect(): void {
    revokeGoogleAccessToken(this.accessToken);
    this.accessToken = null;
  }

  private async fetchLivePurchaseMessages(maxResults = 12): Promise<GmailMessagePayload[]> {
    if (!this.accessToken) {
      await this.connectGmailReadonly();
    }
    const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}&q=${encodeURIComponent(
      TRANSACTION_QUERY
    )}`;
    const listRes = await fetch(listUrl, {
      headers: { Authorization: `Bearer ${this.accessToken}` },
    });
    if (listRes.status === 401) {
      this.accessToken = null;
      await this.connectGmailReadonly();
      return this.fetchLivePurchaseMessages(maxResults);
    }
    if (!listRes.ok) {
      throw new Error('Could not query Gmail messages. Confirm Gmail API is enabled in your Google Cloud project.');
    }
    const listJson = (await listRes.json()) as { messages?: Array<{ id: string }> };
    const ids = (listJson.messages ?? []).map((m) => m.id);
    const out: GmailMessagePayload[] = [];
    for (const id of ids) {
      const msgRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
      });
      if (msgRes.ok) {
        out.push((await msgRes.json()) as GmailMessagePayload);
      }
    }
    return out;
  }

  async syncPurchasesToVault(params: {
    vault: IVaultStore;
    analyzer: IAnalyzerEngine;
    neural: INeuralEngine;
    notifier: INotifier;
    useSampleFallback?: boolean;
  }): Promise<GmailSyncSummary> {
    const { vault, analyzer, neural, notifier, useSampleFallback = false } = params;

    let messages: GmailMessagePayload[];
    let mode: GmailSyncSummary['mode'] = 'live-gmail';

    if (this.isConfigured && !useSampleFallback) {
      messages = await this.fetchLivePurchaseMessages();
    } else {
      mode = 'sample-inbox';
      messages = getSampleTransactionalEmails();
    }

    const [existingDocs, existingDeadlines] = await Promise.all([vault.listDocuments(), vault.listDeadlines()]);
    const docsCopy = [...existingDocs];
    const deadlinesCopy = [...existingDeadlines];

    let importedDocs = 0;
    let importedDeadlines = 0;
    let flaggedAlerts = 0;
    let skippedDuplicates = 0;

    for (const rawMsg of messages) {
      const parsed = parseGmailApiPayloadToText(rawMsg);
      if (hasMatchingDocument(docsCopy, parsed.combinedText, parsed.sourceTag)) {
        skippedDuplicates++;
        continue;
      }

      const neuralScore = neural.getStatus().state === 'ready' ? await neural.scoreSemantics(parsed.combinedText) : null;
      const report = analyzer.analyze(parsed.combinedText, undefined, neuralScore);
      const decision = shouldAutoFileAnalysis(parsed.combinedText, report);

      if (report.riskLevel === 'high') {
        flaggedAlerts++;
      }
      await vault.saveCheckHistory(buildCheckHistoryEntry(parsed.combinedText, report));

      if (!decision.shouldSaveDocument && !decision.shouldTrackDeadlines) {
        continue;
      }

      const embedding = neural.getStatus().state === 'ready' ? (await neural.embed(parsed.combinedText)) ?? undefined : undefined;
      const doc = buildAutoVaultDocument({
        text: parsed.combinedText,
        report,
        decision: {
          ...decision,
          docType: inferDocTypeFromText(parsed.combinedText, report.kind),
          title: parsed.subject.slice(0, 64),
        },
        sourceTag: parsed.sourceTag,
        embedding,
      });

      await vault.saveDocument(doc);
      docsCopy.push(doc);
      importedDocs++;

      const newDeadlines = buildAutoDeadlines(report, doc.id, deadlinesCopy, parsed.combinedText);
      for (const dl of newDeadlines) {
        await vault.saveDeadline(dl);
        deadlinesCopy.push(dl);
        importedDeadlines++;
        if (dl.deadlineType === 'trial' || dl.deadlineType === 'return') {
          void notifier.scheduleLocalPreview(dl);
        }
      }
    }

    return { importedDocs, importedDeadlines, flaggedAlerts, skippedDuplicates, mode };
  }
}
