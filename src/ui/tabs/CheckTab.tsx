import { useEffect, useState, type ChangeEvent } from 'react';
import {
  CalendarPlus,
  Copy,
  Cpu,
  Eye,
  FileUp,
  FolderPlus,
  Link2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import type { AnalysisReport, CheckKind, DeadlineRecord, DocumentRecord, MathLineItem, NeuralStatus } from '../../core/domain/types';
import type { AppServices } from '../../core/ports/interfaces';
import { detectCurrencySymbol, formatMinorCurrency, newId, nowUtc } from '../../core/utils/ids';
import { EnsembleGauge } from '../components/EnsembleGauge';

const DEMO_SAMPLES: Array<{ id: string; label: string; kind?: CheckKind; text: string }> = [
  {
    id: 'scam',
    label: 'Fake Bank SMS',
    kind: 'scam',
    text: 'URGENT: Your HDFC Bank account will be blocked in 2 hrs. Update your PAN & KYC immediately at http://hdfc-kyc-verify.xyz/login?utm_source=sms&fbclid=9912 or share OTP.',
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
  {
    id: 'clean',
    label: 'Clean UPI Alert',
    kind: 'scam',
    text: 'Rs. 450.00 debited from A/c XX4819 on 28-Nov via UPI to Metro Rail. Available bal Rs. 18,420.15. Not you? Call official helpline inside your bank app.',
  },
];

interface CheckTabProps {
  services: AppServices;
  neuralStatus: NeuralStatus;
  initialText?: string;
  onSavedToVault: () => Promise<void>;
  onSavedToRadar: () => Promise<void>;
  onHistoryAdded: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function CheckTab({
  services,
  neuralStatus,
  initialText,
  onSavedToVault,
  onSavedToRadar,
  onHistoryAdded,
  onToast,
}: CheckTabProps) {
  const [inputText, setInputText] = useState(initialText || DEMO_SAMPLES[0].text);
  const [preferredMode, setPreferredMode] = useState<'auto' | CheckKind>('auto');
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [ocrProgress, setOcrProgress] = useState<{ pct: number; label: string } | null>(null);
  const [enhanceContrast, setEnhanceContrast] = useState(true);
  const [previewOrig, setPreviewOrig] = useState<string | null>(null);
  const [previewEnhanced, setPreviewEnhanced] = useState<string | null>(null);
  const [showEnhancedImg, setShowEnhancedImg] = useState(true);

  // Interactive Bill Math Workbench state
  const [editableItems, setEditableItems] = useState<MathLineItem[]>([]);
  const [splitWays, setSplitWays] = useState(1);

  async function executeAnalysis(text: string, mode: 'auto' | CheckKind, saveLog = false) {
    if (!text.trim()) {
      onToast('Paste a message, bill, or upload a photo/PDF first.');
      return;
    }
    let neuralScore = null;
    if (neuralStatus.state === 'ready') {
      neuralScore = await services.neural.scoreSemantics(text);
    }
    const res = services.analyzer.analyze(text, mode === 'auto' ? undefined : mode, neuralScore);
    setReport(res);
    setEditableItems(res.mathSummary?.items ?? []);
    setSplitWays(1);

    if (saveLog) {
      await services.vault.saveCheckHistory({
        id: res.id,
        kind: res.kind,
        riskLevel: res.riskLevel,
        score: res.score,
        headline: res.headline,
        summary: res.summary,
        snippet: text.trim().slice(0, 120),
        analyzedAtUtc: res.analyzedAtUtc,
      });
      await onHistoryAdded();
    }
  }

  useEffect(() => {
    if (initialText) {
      setInputText(initialText);
      setPreferredMode('auto');
      void executeAnalysis(initialText, 'auto', false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialText]);

  useEffect(() => {
    if (!report && inputText.trim()) {
      void executeAnalysis(inputText, preferredMode, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setOcrProgress({ pct: 5, label: `Preparing ${file.name}...` });
      const extracted = await services.ocr.extractFromFile(file, {
        enhanceContrast,
        onProgress: (pct, label) => setOcrProgress({ pct, label }),
      });
      setPreviewOrig(extracted.previewDataUrl ?? null);
      setPreviewEnhanced(extracted.enhancedPreviewDataUrl ?? null);
      setInputText(extracted.text);
      await executeAnalysis(extracted.text, preferredMode, true);
      onToast(`CV + OCR scanned ${file.name} (${Math.round(extracted.confidence * 100)}% confidence)`);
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
        ?.slice(0, 48) ?? 'Checked Item';

    let embedding: number[] | undefined;
    if (neuralStatus.state === 'ready') {
      const vec = await services.neural.embed(inputText);
      if (vec) embedding = vec;
    }

    const doc: DocumentRecord = {
      id: newId(),
      schemaVersion: 2,
      docType,
      title: firstLine,
      rawText: inputText.trim(),
      imagePreviewDataUrl: previewOrig ?? undefined,
      embedding,
      tags: [report?.kind === 'bill_math' ? 'bill' : report?.kind === 'fine_print' ? 'contract' : 'check'],
      amountMinor: report?.mathSummary?.printedTotalMinor ?? report?.mathSummary?.expectedTotalMinor ?? undefined,
      currency: report?.mathSummary?.currency ?? detectCurrencySymbol(inputText),
      docDateUtc: nowUtc(),
      createdAtUtc: nowUtc(),
      updatedAtUtc: nowUtc(),
    };
    await services.vault.saveDocument(doc);
    await onSavedToVault();
    onToast(embedding ? 'Saved to Vault with Neural Search vector!' : 'Saved cleanly to your Vault!');
  }

  async function handleTrackDeadlines() {
    if (!report || report.deadlineHints.length === 0) return;
    for (const hint of report.deadlineHints) {
      const dl: DeadlineRecord = {
        id: newId(),
        schemaVersion: 2,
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

  // Interactive bill recalculation
  const interactiveSubtotalMinor = editableItems
    .filter((it) => it.included)
    .reduce((sum, it) => sum + it.totalMinor, 0);
  const interactiveTotalMinor = report?.mathSummary
    ? Math.max(0, interactiveSubtotalMinor + report.mathSummary.taxMinor - report.mathSummary.discountMinor)
    : 0;
  const perPersonMinor = splitWays > 0 ? Math.ceil(interactiveTotalMinor / splitWays) : interactiveTotalMinor;

  const badgeColors =
    report?.riskLevel === 'high'
      ? { bg: 'var(--danger-bg)', fg: 'var(--danger-fg)', border: 'var(--danger-border)' }
      : report?.riskLevel === 'warn'
        ? { bg: 'var(--warn-bg)', fg: 'var(--warn-fg)', border: 'var(--warn-border)' }
        : { bg: 'var(--safe-bg)', fg: 'var(--safe-fg)', border: 'var(--safe-border)' };

  return (
    <div className="space-y-5">
      {/* EDITORIAL PAGE HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-line)' }}>
        <div>
          <div className="mono-tabular text-[11px] uppercase tracking-widest" style={{ color: 'var(--accent)' }}>
            01 / Inspection Studio
          </div>
          <h1 className="display-serif text-3xl sm:text-4xl leading-tight mt-0.5">Check before you pay or click.</h1>
        </div>
        <div className="flex items-center gap-2">
          {neuralStatus.state !== 'ready' ? (
            <button
              onClick={() => void services.neural.warmUp()}
              className="tactile surface-subtle px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
            >
              <Cpu className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              {neuralStatus.state === 'downloading'
                ? `Loading Neural ONNX (${neuralStatus.progressPct}%)`
                : 'Enable MiniLM Neural AI (23MB)'}
            </button>
          ) : (
            <span
              className="pill-atelier px-3 py-1 text-[11px] font-semibold flex items-center gap-1.5"
              style={{ backgroundColor: 'var(--safe-bg)', color: 'var(--safe-fg)', border: 'var(--border-w) solid var(--safe-border)' }}
            >
              <Cpu className="w-3.5 h-3.5" /> MiniLM Neural Active
            </span>
          )}
        </div>
      </div>

      {/* ASYMMETRICAL SPLIT STUDIO (LEFT INPUT/PREVIEW <-> RIGHT VERDICT WORKBENCH) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT PANE: CAPTURE, SAMPLES & CV RECEIPT PREVIEW */}
        <div className="lg:col-span-5 space-y-4">
          <div className="card-atelier p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="mono-tabular text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Input Source
              </span>
              <label className="flex items-center gap-1.5 text-[11px] cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                <input
                  type="checkbox"
                  checked={enhanceContrast}
                  onChange={(e) => setEnhanceContrast(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                CV Contrast Boost
              </label>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {DEMO_SAMPLES.map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    setPreviewOrig(null);
                    setPreviewEnhanced(null);
                    setInputText(s.text);
                    setPreferredMode(s.kind ?? 'auto');
                    void executeAnalysis(s.text, s.kind ?? 'auto', true);
                  }}
                  className="tactile pill-atelier px-2.5 py-1 text-xs font-medium"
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
              className="tactile control-atelier w-full py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <FileUp className="w-4 h-4" /> Upload Receipt Photo, Screenshot, or PDF
              <input type="file" accept="image/*,.pdf,.txt,.eml" onChange={handleFileUpload} className="hidden" />
            </label>

            {ocrProgress && (
              <div className="surface-subtle p-2.5 space-y-1.5">
                <div className="flex justify-between text-xs font-medium">
                  <span>{ocrProgress.label}</span>
                  <span className="tabular">{ocrProgress.pct}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-line)' }}>
                  <div className="h-full transition-all" style={{ width: `${ocrProgress.pct}%`, backgroundColor: 'var(--accent)' }} />
                </div>
              </div>
            )}

            {/* LIVE RECEIPT IMAGE PREVIEWER */}
            {(previewOrig || previewEnhanced) && (
              <div className="surface-subtle p-2.5 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold flex items-center gap-1">
                    <Eye className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                    {showEnhancedImg ? 'CV Enhanced Scan' : 'Original Photo'}
                  </span>
                  {previewOrig && previewEnhanced && (
                    <button
                      onClick={() => setShowEnhancedImg((v) => !v)}
                      className="underline font-semibold"
                      style={{ color: 'var(--accent)' }}
                    >
                      Switch to {showEnhancedImg ? 'Original' : 'Enhanced'}
                    </button>
                  )}
                </div>
                <img
                  src={(showEnhancedImg ? previewEnhanced : previewOrig) ?? previewOrig ?? ''}
                  alt="Scanned receipt preview"
                  className="w-full max-h-52 object-contain rounded-lg bg-black/5"
                />
              </div>
            )}

            <textarea
              rows={6}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Paste suspicious SMS, WhatsApp link, bill items, or rental agreement clauses..."
              className="w-full p-3 surface-subtle text-sm outline-none resize-y leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'auto', label: 'Auto' },
                    { id: 'scam', label: 'Scam' },
                    { id: 'bill_math', label: 'Bill' },
                    { id: 'fine_print', label: 'Terms' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => {
                      setPreferredMode(m.id);
                      void executeAnalysis(inputText, m.id, false);
                    }}
                    className="tactile control-atelier px-2.5 py-1 text-xs font-semibold"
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
                onClick={() => void executeAnalysis(inputText, preferredMode, true)}
                className="tactile control-atelier px-4 py-2 text-xs font-semibold flex items-center gap-1.5"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <Sparkles className="w-3.5 h-3.5" /> Inspect Now
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT PANE: ENSEMBLE WORKBENCH */}
        <div className="lg:col-span-7 space-y-4">
          {report && (
            <div className="card-atelier p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className="pill-atelier px-3 py-1 text-[11px] font-bold tracking-wide flex items-center gap-1.5"
                  style={{
                    backgroundColor: badgeColors.bg,
                    color: badgeColors.fg,
                    border: `var(--border-w) solid ${badgeColors.border}`,
                  }}
                >
                  {report.riskLevel === 'low' ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                  {report.riskLevel === 'high' ? 'HIGH RISK' : report.riskLevel === 'warn' ? 'REVIEW DETAILS' : 'LOOKS CLEAR'}
                </span>
                <span className="mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Ensemble Engine v{report.rulepackVersion}
                </span>
              </div>

              <div>
                <h2 className="display-serif text-2xl sm:text-3xl leading-snug">{report.headline}</h2>
                <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                  {report.summary}
                </p>
              </div>

              {/* 3-LAYER HYBRID ENSEMBLE GAUGE */}
              <EnsembleGauge ensemble={report.ensemble} riskLevel={report.riskLevel} />

              {/* URL FORENSIC X-RAY */}
              {report.urlXRay.length > 0 && (
                <div className="space-y-2">
                  <div className="mono-tabular text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    URL Forensic X-Ray (Zero Auto-Fetch • Safe)
                  </div>
                  {report.urlXRay.map((u, idx) => (
                    <div key={idx} className="surface-subtle p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="mono-tabular text-xs flex items-center gap-1 flex-wrap break-all">
                          <Link2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                          <span style={{ color: 'var(--text-muted)' }}>{u.scheme}://</span>
                          {u.subdomain && (
                            <span
                              className="px-1 rounded font-bold"
                              style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
                            >
                              {u.subdomain}.
                            </span>
                          )}
                          <span className="font-bold underline">{u.rootDomain}</span>
                        </div>
                        {u.strippedTrackers.length > 0 && (
                          <button
                            onClick={() => {
                              navigator.clipboard?.writeText(u.cleanUrl);
                              onToast(`Copied clean URL (stripped ${u.strippedTrackers.join(', ')})`);
                            }}
                            className="tactile pill-atelier px-2.5 py-1 text-[11px] font-semibold"
                            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                          >
                            Copy Tracker-Free Link
                          </button>
                        )}
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {u.reasons.join(' • ')}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* INTERACTIVE BILL MATH & FAIR SPLIT WORKBENCH */}
              {report.mathSummary && (
                <div className="surface-subtle p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                      Interactive Bill Workbench
                    </span>
                    <div className="flex items-center gap-1.5 text-xs">
                      <Users className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                      <span>Split:</span>
                      {[1, 2, 3, 4, 6].map((n) => (
                        <button
                          key={n}
                          onClick={() => setSplitWays(n)}
                          className="px-2 py-0.5 control-atelier text-[11px] font-semibold tabular"
                          style={{
                            backgroundColor: splitWays === n ? 'var(--accent)' : 'var(--bg-card)',
                            color: splitWays === n ? 'var(--accent-ink)' : 'var(--text-main)',
                          }}
                        >
                          {n}x
                        </button>
                      ))}
                    </div>
                  </div>

                  {editableItems.length > 0 && (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {editableItems.map((it) => (
                        <label
                          key={it.id}
                          className={`flex items-center justify-between gap-2 text-xs p-2 control-atelier cursor-pointer ${!it.included ? 'opacity-45 line-through' : ''}`}
                          style={{ backgroundColor: 'var(--bg-card)' }}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={it.included}
                              onChange={() =>
                                setEditableItems((prev) =>
                                  prev.map((x) => (x.id === it.id ? { ...x, included: !x.included } : x))
                                )
                              }
                              className="accent-[var(--accent)]"
                            />
                            <span className="truncate">{it.label}</span>
                            {it.isFee && (
                              <span
                                className="text-[10px] px-1.5 py-0.5 rounded font-semibold"
                                style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }}
                              >
                                Optional Fee
                              </span>
                            )}
                          </div>
                          <span className="mono-tabular font-semibold shrink-0">
                            {formatMinorCurrency(it.totalMinor, report.mathSummary?.currency)}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}

                  <div className="pt-2 border-t space-y-1 text-xs tabular" style={{ borderColor: 'var(--border-line)' }}>
                    {report.mathSummary.taxMinor > 0 && (
                      <div className="flex justify-between">
                        <span style={{ color: 'var(--text-muted)' }}>Taxes</span>
                        <span>{formatMinorCurrency(report.mathSummary.taxMinor, report.mathSummary.currency)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-sm">
                      <span>Your Checked Fair Total</span>
                      <span className="mono-tabular">{formatMinorCurrency(interactiveTotalMinor, report.mathSummary.currency)}</span>
                    </div>
                    {report.mathSummary.printedTotalMinor !== null && (
                      <div className="flex justify-between text-xs">
                        <span style={{ color: 'var(--text-muted)' }}>Printed Bill Total</span>
                        <span className="mono-tabular font-semibold">
                          {formatMinorCurrency(report.mathSummary.printedTotalMinor, report.mathSummary.currency)}
                        </span>
                      </div>
                    )}
                    {splitWays > 1 && (
                      <div className="flex justify-between font-semibold pt-1" style={{ color: 'var(--accent)' }}>
                        <span>Per Person ({splitWays} ways)</span>
                        <span className="mono-tabular">{formatMinorCurrency(perPersonMinor, report.mathSummary.currency)} each</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* PROVEN FINDINGS */}
              <div className="space-y-2">
                {report.findings.map((f, idx) => (
                  <div key={idx} className="surface-subtle p-3 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="mono-tabular text-[10px] font-bold px-1.5 py-0.5 rounded uppercase"
                        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
                      >
                        {f.source}
                      </span>
                      <span
                        className="mono-tabular text-[10px] font-bold px-2 py-0.5 rounded"
                        style={{
                          backgroundColor:
                            f.severity === 'high' ? 'var(--danger-bg)' : f.severity === 'warn' ? 'var(--warn-bg)' : 'var(--safe-bg)',
                          color:
                            f.severity === 'high' ? 'var(--danger-fg)' : f.severity === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)',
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
                      <p className="mono-tabular text-[11px] p-2 control-atelier break-all" style={{ backgroundColor: 'var(--bg-card)' }}>
                        {f.excerpt}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {report.suggestedReply && (
                <div className="p-3.5 control-atelier space-y-2" style={{ backgroundColor: 'var(--accent-soft)' }}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                      Suggested Reply / Action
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
                  onClick={() => void handleSaveToVault()}
                  className="tactile surface-subtle px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5"
                >
                  <FolderPlus className="w-3.5 h-3.5" /> Save to Vault
                </button>
                {report.deadlineHints.length > 0 && (
                  <button
                    onClick={() => void handleTrackDeadlines()}
                    className="tactile control-atelier px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5"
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
      </div>
    </div>
  );
}
