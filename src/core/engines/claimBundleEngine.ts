import type { DeadlineRecord, DocumentRecord, VaultBackupPackage } from '../domain/types';
import type { VaultSnapshot } from '../ports/interfaces';
import { formatMinorCurrency, nowUtc } from '../utils/ids';
import { createEncryptedBackup } from '../utils/vaultBackupCrypto';
import { exportOrShareTextFile } from '../../platform/nativeShieldBridge';

export interface BundleSummary {
  docCount: number;
  pinnedCount: number;
  totalsByCurrency: Record<string, number>;
  earliestUtc?: string;
  latestUtc?: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeDataImageUrl(url?: string): url is string {
  return Boolean(url && /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(url.trim()));
}

/** Summarize currency totals and date span across a chosen subset of Vault documents. */
export function computeBundleSummary(docs: DocumentRecord[]): BundleSummary {
  const totalsByCurrency: Record<string, number> = {};
  let pinnedCount = 0;
  let earliestUtc: string | undefined;
  let latestUtc: string | undefined;

  for (const doc of docs) {
    if (doc.pinned) pinnedCount++;
    if (doc.amountMinor && doc.amountMinor > 0) {
      const curr = doc.currency || 'INR';
      totalsByCurrency[curr] = (totalsByCurrency[curr] ?? 0) + doc.amountMinor;
    }
    const stamp = doc.docDateUtc || doc.createdAtUtc;
    if (stamp) {
      if (!earliestUtc || stamp < earliestUtc) earliestUtc = stamp;
      if (!latestUtc || stamp > latestUtc) latestUtc = stamp;
    }
  }

  return {
    docCount: docs.length,
    pinnedCount,
    totalsByCurrency,
    earliestUtc,
    latestUtc,
  };
}

/** Build a standalone, XSS-safe, print-ready HTML Claim / Tax Reimbursement packet. */
export function buildPrintableClaimHtml(docs: DocumentRecord[], bundleTitle = 'CheckFirst Claim & Tax Bundle'): string {
  const summary = computeBundleSummary(docs);
  const generated = nowUtc().slice(0, 16).replace('T', ' ');
  const totalStrings = Object.entries(summary.totalsByCurrency).map(([cur, amt]) =>
    formatMinorCurrency(amt, cur)
  );
  const combinedTotalDisplay = totalStrings.length > 0 ? totalStrings.join(' + ') : '₹0';

  const rowsHtml = docs
    .map((doc, idx) => {
      const date = (doc.docDateUtc || doc.createdAtUtc || '').slice(0, 10);
      const amt = doc.amountMinor ? formatMinorCurrency(doc.amountMinor, doc.currency || 'INR') : '—';
      const merchant = doc.merchant ? `${doc.merchant} — ` : '';
      return `<tr>
        <td>${idx + 1}</td>
        <td>${escapeHtml(date)}</td>
        <td><span class="badge">${escapeHtml(doc.docType.toUpperCase())}</span></td>
        <td>${escapeHtml(merchant + doc.title)}</td>
        <td class="num">${escapeHtml(amt)}</td>
      </tr>`;
    })
    .join('\n');

  const appendixHtml = docs
    .map((doc, idx) => {
      const date = (doc.docDateUtc || doc.createdAtUtc || '').slice(0, 10);
      const amt = doc.amountMinor ? formatMinorCurrency(doc.amountMinor, doc.currency || 'INR') : 'No total extracted';
      const imgHtml = isSafeDataImageUrl(doc.imagePreviewDataUrl)
        ? `<img src="${doc.imagePreviewDataUrl}" alt="Receipt proof ${idx + 1}" class="proof-img" />`
        : '';
      return `<article class="proof-card">
        <div class="proof-head">
          <strong>#${idx + 1} · ${escapeHtml(doc.title)}</strong>
          <span>${escapeHtml(doc.docType.toUpperCase())} · ${escapeHtml(date)} · ${escapeHtml(amt)}</span>
        </div>
        ${imgHtml}
        <pre class="ocr-box">${escapeHtml(doc.rawText)}</pre>
      </article>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(bundleTitle)}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, Segoe UI, sans-serif; color: #111827; margin: 24px auto; max-width: 900px; padding: 0 16px; line-height: 1.45; }
  header { border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 18px; display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .meta { font-size: 12px; color: #475569; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin-bottom: 20px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 12px; background: #f8fafc; }
  .kpi label { font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: #64748b; display: block; }
  .kpi strong { font-size: 18px; color: #0f172a; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 26px; font-size: 13px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; color: #475569; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
  .badge { font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 4px; background: #e0f2fe; color: #0369a1; }
  .proof-card { border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px; margin-bottom: 14px; page-break-inside: avoid; }
  .proof-head { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; margin-bottom: 8px; flex-wrap: wrap; }
  .proof-head span { color: #475569; font-size: 12px; }
  .proof-img { max-height: 220px; border-radius: 6px; border: 1px solid #e2e8f0; margin-bottom: 8px; display: block; }
  .ocr-box { margin: 0; font-family: ui-monospace, SFMono-Regular, monospace; font-size: 11px; background: #f8fafc; padding: 10px; border-radius: 6px; white-space: pre-wrap; word-break: break-word; }
  .actions { margin-bottom: 16px; display: flex; gap: 8px; }
  .btn { border: 1px solid #0f172a; background: #0f172a; color: #fff; padding: 8px 14px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; }
  @media print { .actions { display: none; } body { margin: 0; } }
</style>
</head>
<body>
  <div class="actions">
    <button class="btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <header>
    <div>
      <h1>${escapeHtml(bundleTitle)}</h1>
      <div class="meta">Generated 100% offline on-device by CheckFirst · Zero cloud transmission</div>
    </div>
    <div class="meta">
      <div>Generated: ${escapeHtml(generated)} UTC</div>
      <div>Span: ${escapeHtml((summary.earliestUtc || '—').slice(0, 10))} to ${escapeHtml((summary.latestUtc || '—').slice(0, 10))}</div>
    </div>
  </header>

  <section class="kpis">
    <div class="kpi"><label>Claimed / Logged Total</label><strong>${escapeHtml(combinedTotalDisplay)}</strong></div>
    <div class="kpi"><label>Documents Included</label><strong>${summary.docCount}</strong></div>
    <div class="kpi"><label>Pinned Evidence</label><strong>${summary.pinnedCount}</strong></div>
  </section>

  <table>
    <thead>
      <tr><th>#</th><th>Date</th><th>Category</th><th>Item / Merchant</th><th class="num">Amount</th></tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <h2>Document Appendix &amp; Extracted Text</h2>
  ${appendixHtml}
</body>
</html>`;
}

/** Download or share printable HTML packet usable directly in browser or Android PDF printer. */
export function downloadClaimPacketHtml(docs: DocumentRecord[], bundleTitle?: string): string {
  const html = buildPrintableClaimHtml(docs, bundleTitle);
  const filename = `checkfirst-claim-bundle-${new Date().toISOString().slice(0, 10)}.html`;
  void exportOrShareTextFile({
    filename,
    content: html,
    mimeType: 'text/html',
    shareTitle: 'Save or Print Claim / Tax Bundle',
  });
  return filename;
}

/** Build an encrypted AES-256-GCM .vaultbak archive for only the chosen subset of Vault documents. */
export async function exportSelectedVaultBak(
  docs: DocumentRecord[],
  deadlines: DeadlineRecord[],
  passphrase: string
): Promise<{ pkg: VaultBackupPackage; filename: string }> {
  const docIds = new Set(docs.map((d) => d.id));
  const snapshot: VaultSnapshot = {
    documents: docs,
    deadlines: deadlines.filter((dl) => dl.documentId && docIds.has(dl.documentId)),
    checkHistory: [],
  };
  const pkg = await createEncryptedBackup(passphrase, snapshot);
  const filename = `checkfirst-bundle-${docs.length}docs-${new Date().toISOString().slice(0, 10)}.vaultbak`;
  return { pkg, filename };
}

const ZERO_EXP_CURRENCIES = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'UGX', 'XAF', 'XOF', 'XPF']);
const THREE_EXP_CURRENCIES = new Set(['KWD', 'BHD', 'IQD', 'JOD', 'LYD', 'OMR', 'TND']);

function formatMinorDecimalForCsv(minor: number, currency: string): string {
  const code = currency.toUpperCase();
  const exp = ZERO_EXP_CURRENCIES.has(code) ? 0 : THREE_EXP_CURRENCIES.has(code) ? 3 : 2;
  const neg = minor < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(minor));
  if (exp === 0) return `${neg}${abs}`;
  const scale = 10 ** exp;
  const major = Math.floor(abs / scale);
  const frac = String(abs % scale).padStart(exp, '0');
  return `${neg}${major}.${frac}`;
}

function csvCell(raw: string): string {
  if (!/[",\r\n]/.test(raw)) return raw;
  return `"${raw.replace(/"/g, '""')}"`;
}

/** Build an RFC-4180 CSV export of non-deleted Vault documents (Kotlin CsvExportEngine parity). */
export function buildVaultCsv(docs: DocumentRecord[]): string {
  const rows = ['date,title,merchant,type,amount,currency,tags'];
  for (const d of docs) {
    if (d.deletedAtUtc) continue;
    const date = (d.docDateUtc ?? d.createdAtUtc ?? '').slice(0, 10);
    const cur = (d.currency || 'INR').toUpperCase();
    const amt = typeof d.amountMinor === 'number' ? formatMinorDecimalForCsv(d.amountMinor, cur) : '';
    const tags = (d.tags ?? []).join(';');
    rows.push(
      [
        csvCell(date),
        csvCell(d.title),
        csvCell(d.merchant ?? ''),
        csvCell(d.docType),
        csvCell(amt),
        csvCell(cur),
        csvCell(tags),
      ].join(',')
    );
  }
  return rows.join('\r\n');
}

export function downloadVaultCsv(docs: DocumentRecord[]): string {
  const csv = buildVaultCsv(docs);
  const filename = `checkfirst-vault-${new Date().toISOString().slice(0, 10)}.csv`;
  void exportOrShareTextFile({
    filename,
    content: csv,
    mimeType: 'text/csv',
    shareTitle: 'Export Vault CSV',
  });
  return filename;
}
