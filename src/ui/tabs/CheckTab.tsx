import { useEffect, useState, type ChangeEvent } from 'react';
import { CalendarPlus, Copy, FileUp, FolderPlus, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import type { AnalysisReport, CheckKind, DeadlineRecord, DocumentRecord } from '../../core/domain/types';
import type { AppServices } from '../../core/ports/interfaces';
import { detectCurrencySymbol, formatMinorCurrency, newId, nowUtc } from '../../core/utils/ids';

const DEMO_SAMPLES: Array<{ id: string; label: string; kind?: CheckKind; text: string }> = [
  {
    id: 'scam',
    label: 'Fake Bank SMS',
    kind: 'scam',
    text: 'URGENT: Your HDFC Bank account will be blocked in 2 hrs. Update your PAN & KYC immediately at http://hdfc-kyc-verify.xyz/login or share OTP.',
  },
  {
    id: 'bill',
    label: 'Overcharged Bill',
    kind: 'bill_math',
    text: [
      'Spice Garden Bistro',
      'Paneer Tikka Masala  420',
      'Butter Naan x2  240',
      'Butter Naan x2  240',
      'Fresh Lime Soda  180',
      'Service Charge 10%  108',
      'CGST + SGST 5%  54',
      'Grand Total  1490',
    ].join('\n'),
  },
  {
    id: 'contract',
    label: 'Gym Fine Print',
    kind: 'fine_print',
    text: '14-day free trial then ₹1,999/month. Membership will automatically renew for 12 months unless cancelled in writing 30 days prior. All payments are non-refundable and subject to an early termination fee.',
  },
];

interface CheckTabProps {
  services: AppServices;
  initialText?: string;
  onSavedToVault: () => Promise<void>;
  onSavedToRadar: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function CheckTab({
  services,
  initialText,
  onSavedToVault,
  onSavedToRadar,
  onToast,
}: CheckTabProps) {
  const [inputText, setInputText] = useState(initialText || DEMO_SAMPLES[0].text);
  const [preferredMode, setPreferredMode] = useState<'auto' | CheckKind>('auto');
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [ocrProgress, setOcrProgress] = useState<{ pct: number; label: string } | null>(null);

  useEffect(() => {
    if (initialText) {
      setInputText(initialText);
      setPreferredMode('auto');
      setReport(services.analyzer.analyze(initialText));
    }
  }, [initialText, services]);

  useEffect(() => {
    if (!report && inputText.trim()) {
      setReport(services.analyzer.analyze(inputText, preferredMode === 'auto' ? undefined : preferredMode));
    }
  }, [report, inputText, preferredMode, services]);

  function runAnalysis(text = inputText, mode = preferredMode) {
    if (!text.trim()) {
      onToast('Paste a message, bill, or upload a photo/PDF first.');
      return;
    }
    const res = services.analyzer.analyze(text, mode === 'auto' ? undefined : mode);
    setReport(res);
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setOcrProgress({ pct: 5, label: `Reading ${file.name}...` });
      const extracted = await services.ocr.extractFromFile(file, (pct, label) => {
        setOcrProgress({ pct, label });
      });
      setInputText(extracted.text);
      const res = services.analyzer.analyze(extracted.text, preferredMode === 'auto' ? undefined : preferredMode);
      setReport(res);
      onToast(`Scanned ${file.name} locally!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not scan file.');
    } finally {
      setOcrProgress(null);
    }
  }

  async function handleSaveToVault() {
    if (!inputText.trim()) return;
    const docType: DocumentRecord['docType'] =
      report?.kind === 'bill_math' ? 'bill' : report?.kind === 'fine_print' ? 'contract' : 'message';
    const firstLine =
      inputText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find((s) => s.length >= 4)
        ?.slice(0, 48) ?? 'Saved Check Item';

    const doc: DocumentRecord = {
      id: newId(),
      schemaVersion: 1,
      docType,
      title: firstLine,
      rawText: inputText.trim(),
      amountMinor: report?.mathSummary?.printedTotalMinor ?? report?.mathSummary?.expectedTotalMinor ?? undefined,
      currency: report?.mathSummary?.currency ?? detectCurrencySymbol(inputText),
      docDateUtc: nowUtc(),
      createdAtUtc: nowUtc(),
      updatedAtUtc: nowUtc(),
    };
    await services.vault.saveDocument(doc);
    await onSavedToVault();
    onToast('Saved cleanly to your Vault!');
  }

  async function handleTrackDeadlines() {
    if (!report || report.deadlineHints.length === 0) return;
    for (const hint of report.deadlineHints) {
      const dl: DeadlineRecord = {
        id: newId(),
        schemaVersion: 1,
        deadlineType: hint.deadlineType,
        title: hint.title,
        merchant: hint.merchant,
        amountMinor: hint.amountMinor,
        currency: hint.currency,
        billingCycle: hint.billingCycle,
        dueAtUtc: hint.dueAtUtc,
        remindOffsetsSec: [-172800, -14400],
        status: 'active',
        createdAtUtc: nowUtc(),
        updatedAtUtc: nowUtc(),
      };
      await services.vault.saveDeadline(dl);
    }
    await onSavedToRadar();
    onToast(`Added ${report.deadlineHints.length} date${report.deadlineHints.length > 1 ? 's' : ''} to Radar!`);
  }

  const badgeColors =
    report?.riskLevel === 'high'
      ? { bg: 'var(--danger-bg)', fg: 'var(--danger-fg)', border: 'var(--danger-border)' }
      : report?.riskLevel === 'warn'
        ? { bg: 'var(--warn-bg)', fg: 'var(--warn-fg)', border: 'var(--warn-border)' }
        : { bg: 'var(--safe-bg)', fg: 'var(--safe-fg)', border: 'var(--safe-border)' };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="display-serif text-2xl sm:text-3xl leading-tight">Check before you pay or click.</h1>
        <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
          Zero LLM • Runs 100% on your device for scam texts, bill math, and fine print.
        </p>
      </div>

      {/* INPUT CARD */}
      <div className="card-ledger p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {DEMO_SAMPLES.map((s) => (
              <button
                key={s.id}
                onClick={() => {
                  setInputText(s.text);
                  setPreferredMode(s.kind ?? 'auto');
                  runAnalysis(s.text, s.kind ?? 'auto');
                }}
                className="tactile px-2.5 py-1 rounded-full text-xs font-medium"
                style={{
                  backgroundColor: inputText === s.text ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                  color: inputText === s.text ? 'var(--accent)' : 'var(--text-main)',
                  border: `var(--border-w) solid ${inputText === s.text ? 'var(--accent)' : 'var(--border-line)'}`,
                }}
              >
                {s.label}
              </button>
            ))}
          </div>

          <label
            className="tactile px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <FileUp className="w-3.5 h-3.5" /> Scan Image / PDF
            <input
              type="file"
              accept="image/*,.pdf,.txt,.eml"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>

        {ocrProgress && (
          <div className="p-2.5 rounded-xl space-y-1.5" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <div className="flex justify-between text-xs font-medium">
              <span>{ocrProgress.label}</span>
              <span className="tabular">{ocrProgress.pct}%</span>
            </div>
            <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-line)' }}>
              <div
                className="h-full transition-all"
                style={{ width: `${ocrProgress.pct}%`, backgroundColor: 'var(--accent)' }}
              />
            </div>
          </div>
        )}

        <textarea
          rows={5}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="Paste a suspicious SMS/WhatsApp link, bill lines, or rental/subscription terms..."
          className="w-full p-3 rounded-xl text-sm outline-none resize-y leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--text-main)',
            border: 'var(--border-w) solid var(--border-line)',
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'auto', label: 'Auto' },
                { id: 'scam', label: 'Scam / Link' },
                { id: 'bill_math', label: 'Bill Math' },
                { id: 'fine_print', label: 'Fine Print' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  setPreferredMode(m.id);
                  runAnalysis(inputText, m.id);
                }}
                className="tactile px-2.5 py-1 rounded-lg text-xs font-medium"
                style={{
                  backgroundColor: preferredMode === m.id ? 'var(--text-main)' : 'transparent',
                  color: preferredMode === m.id ? 'var(--bg-card)' : 'var(--text-muted)',
                  border: 'var(--border-w) solid var(--border-line)',
                }}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => runAnalysis()}
            className="tactile px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <Sparkles className="w-3.5 h-3.5" /> Run Local Check
          </button>
        </div>
      </div>

      {/* REPORT CARD */}
      {report && (
        <div className="card-ledger p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className="px-3 py-1 rounded-full text-[11px] font-bold tracking-wide flex items-center gap-1.5"
              style={{
                backgroundColor: badgeColors.bg,
                color: badgeColors.fg,
                border: `var(--border-w) solid ${badgeColors.border}`,
              }}
            >
              {report.riskLevel === 'low' ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
              {report.riskLevel === 'high' ? 'HIGH RISK' : report.riskLevel === 'warn' ? 'CHECK DETAILS' : 'LOOKS CLEAR'}
            </span>
            <span className="mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Rulepack v{report.rulepackVersion}
            </span>
          </div>

          <div>
            <h2 className="text-lg font-semibold">{report.headline}</h2>
            <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
              {report.summary}
            </p>
          </div>

          {/* WISE-STYLE MATH BREAKDOWN */}
          {report.mathSummary && (
            <div
              className="p-3.5 rounded-xl space-y-1.5 text-xs tabular"
              style={{ backgroundColor: 'var(--bg-subtle)', border: 'var(--border-w) solid var(--border-line)' }}
            >
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>
                  Items Subtotal ({report.mathSummary.items.length} line{report.mathSummary.items.length === 1 ? '' : 's'})
                </span>
                <span className="font-semibold">
                  {formatMinorCurrency(report.mathSummary.itemsSubtotalMinor, report.mathSummary.currency)}
                </span>
              </div>
              {report.mathSummary.taxMinor > 0 && (
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-muted)' }}>Taxes</span>
                  <span className="font-semibold">
                    {formatMinorCurrency(report.mathSummary.taxMinor, report.mathSummary.currency)}
                  </span>
                </div>
              )}
              {report.mathSummary.feesMinor > 0 && (
                <div className="flex justify-between">
                  <span style={{ color: 'var(--warn-fg)' }}>Extra / Service Fees</span>
                  <span className="font-semibold" style={{ color: 'var(--warn-fg)' }}>
                    {formatMinorCurrency(report.mathSummary.feesMinor, report.mathSummary.currency)}
                  </span>
                </div>
              )}
              {report.mathSummary.discountMinor > 0 && (
                <div className="flex justify-between">
                  <span style={{ color: 'var(--safe-fg)' }}>Discounts</span>
                  <span className="font-semibold" style={{ color: 'var(--safe-fg)' }}>
                    -{formatMinorCurrency(report.mathSummary.discountMinor, report.mathSummary.currency)}
                  </span>
                </div>
              )}
              <div className="pt-1.5 border-t flex justify-between font-bold text-sm" style={{ borderColor: 'var(--border-line)' }}>
                <span>Calculated Expected Total</span>
                <span>{formatMinorCurrency(report.mathSummary.expectedTotalMinor, report.mathSummary.currency)}</span>
              </div>
              {report.mathSummary.printedTotalMinor !== null && (
                <div className="flex justify-between font-bold text-sm">
                  <span>Printed Total on Bill</span>
                  <span>{formatMinorCurrency(report.mathSummary.printedTotalMinor, report.mathSummary.currency)}</span>
                </div>
              )}
            </div>
          )}

          {/* FINDINGS LIST */}
          <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--border-line)' }}>
            {report.findings.map((f, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl space-y-1"
                style={{ backgroundColor: 'var(--bg-subtle)', border: 'var(--border-w) solid var(--border-line)' }}
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className="mono-tabular text-[10px] font-bold px-2 py-0.5 rounded"
                    style={{
                      backgroundColor:
                        f.severity === 'high'
                          ? 'var(--danger-bg)'
                          : f.severity === 'warn'
                            ? 'var(--warn-bg)'
                            : 'var(--safe-bg)',
                      color:
                        f.severity === 'high'
                          ? 'var(--danger-fg)'
                          : f.severity === 'warn'
                            ? 'var(--warn-fg)'
                            : 'var(--safe-fg)',
                    }}
                  >
                    {f.tag}
                  </span>
                  <span className="font-semibold text-sm">{f.title}</span>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {f.detail}
                </p>
                {f.excerpt && (
                  <p className="mono-tabular text-[11px] p-2 rounded-lg break-all" style={{ backgroundColor: 'var(--bg-card)' }}>
                    {f.excerpt}
                  </p>
                )}
              </div>
            ))}
          </div>

          {/* SUGGESTED REPLY + ACTIONS */}
          {report.suggestedReply && (
            <div className="p-3 rounded-xl space-y-2" style={{ backgroundColor: 'var(--accent-soft)' }}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                  Suggested Question / Action
                </span>
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(report.suggestedReply ?? '');
                    onToast('Copied reply template!');
                  }}
                  className="tactile text-xs font-semibold flex items-center gap-1"
                  style={{ color: 'var(--accent)' }}
                >
                  <Copy className="w-3.5 h-3.5" /> Copy
                </button>
              </div>
              <p className="text-xs whitespace-pre-line">{report.suggestedReply}</p>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              onClick={handleSaveToVault}
              className="tactile surface-subtle px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
            >
              <FolderPlus className="w-3.5 h-3.5" /> Save to Vault
            </button>
            {report.deadlineHints.length > 0 && (
              <button
                onClick={handleTrackDeadlines}
                className="tactile px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <CalendarPlus className="w-3.5 h-3.5" /> Track {report.deadlineHints.length} Date
                {report.deadlineHints.length > 1 ? 's' : ''} on Radar
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
