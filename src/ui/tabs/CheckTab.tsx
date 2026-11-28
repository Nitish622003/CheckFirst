import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import gsap from 'gsap';
import {
  CalendarPlus,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  FileUp,
  FolderPlus,
  History,
  Link2,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { isEdgeUnshortenerConfigured, safeUnshortenUrlViaEdge } from '../../adapters/cloud/edgeThreatClient';
import type {
  AnalysisReport,
  CheckHistoryRecord,
  CheckKind,
  DeadlineRecord,
  DocumentRecord,
  MathLineItem,
  NeuralStatus,
} from '../../core/domain/types';
import { buildApkRiskReport, extractPermissionsFromApkBuffer } from '../../core/engines/apkInspector';
import {
  buildAutoDeadlines,
  buildAutoVaultDocument,
  hasMatchingDocument,
  shouldAutoFileAnalysis,
} from '../../core/engines/autoFilingEngine';
import { detectCheckKind } from '../../core/engines/unifiedAnalyzer';
import type { AppServices } from '../../core/ports/interfaces';
import { detectCurrencySymbol, formatMinorCurrency, newId, nowUtc } from '../../core/utils/ids';
import { forwardSafeLinkToBrowser } from '../../platform/nativeShieldBridge';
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
  checkHistory: CheckHistoryRecord[];
  documents: DocumentRecord[];
  deadlines: DeadlineRecord[];
  autoFileEnabled: boolean;
  initialText?: string;
  gatekeeperUrl?: string | null;
  nativeApkReport?: AnalysisReport | null;
  onOpenShield: () => void;
  onSavedToVault: () => Promise<void>;
  onSavedToRadar: () => Promise<void>;
  onHistoryAdded: () => Promise<void>;
  onToast: (msg: string, undoAction?: () => Promise<void>) => void;
}

export function CheckTab({
  services,
  neuralStatus,
  checkHistory,
  documents,
  deadlines,
  autoFileEnabled,
  initialText,
  gatekeeperUrl,
  nativeApkReport,
  onOpenShield,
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
  const [unshortenedNote, setUnshortenedNote] = useState<string | null>(null);

  const [editableItems, setEditableItems] = useState<MathLineItem[]>([]);
  const [splitWays, setSplitWays] = useState(1);

  const verdictRef = useRef<HTMLDivElement>(null);

  const liveStats = useMemo(() => {
    const links = (inputText.match(/https?:\/\/[^\s]+|www\.[^\s]+/gi) ?? []).length;
    const amounts = (inputText.match(/[₹$€£]\s*\d[\d,]*/g) ?? []).length;
    const detected = preferredMode === 'auto' ? detectCheckKind(inputText) : preferredMode;
    return { chars: inputText.length, links, amounts, detected };
  }, [inputText, preferredMode]);

  async function executeAnalysis(text: string, mode: 'auto' | CheckKind, saveLog = false, allowAutoFile = false, previewUrl?: string) {
    if (!text.trim()) {
      onToast('Paste a message, bill, or upload a photo/PDF/.apk first.');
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
        snippet: text.trim().replace(/\s+/g, ' ').slice(0, 120),
        fullText: text.trim().slice(0, 20_000),
        analyzedAtUtc: res.analyzedAtUtc,
      });
      await onHistoryAdded();
    }

    if (allowAutoFile && autoFileEnabled) {
      const decision = shouldAutoFileAnalysis(text, res);
      if ((decision.shouldSaveDocument || decision.shouldTrackDeadlines) && !hasMatchingDocument(documents, text)) {
        let savedDocId: string | undefined;
        const createdDeadlineIds: string[] = [];

        if (decision.shouldSaveDocument) {
          const embedding = neuralStatus.state === 'ready' ? (await services.neural.embed(text)) ?? undefined : undefined;
          const doc = buildAutoVaultDocument({
            text,
            report: res,
            decision,
            previewDataUrl: previewUrl ?? previewOrig ?? undefined,
            embedding,
          });
          await services.vault.saveDocument(doc);
          savedDocId = doc.id;
          await onSavedToVault();
        }

        if (decision.shouldTrackDeadlines) {
          const newDeadlines = buildAutoDeadlines(res, savedDocId, deadlines, text);
          for (const dl of newDeadlines) {
            await services.vault.saveDeadline(dl);
            createdDeadlineIds.push(dl.id);
            if (dl.deadlineType === 'trial' || dl.deadlineType === 'return') {
              void services.notifier.scheduleLocalPreview(dl);
            }
          }
          if (newDeadlines.length > 0) await onSavedToRadar();
        }

        if (savedDocId || createdDeadlineIds.length > 0) {
          const parts: string[] = [];
          if (savedDocId) parts.push(`Saved to Vault (${decision.docType})`);
          if (createdDeadlineIds.length > 0) parts.push(`${createdDeadlineIds.length} Radar date${createdDeadlineIds.length > 1 ? 's' : ''}`);
          onToast(`Auto-filed: ${parts.join(' + ')}`, async () => {
            if (savedDocId) await services.vault.deleteDocument(savedDocId);
            for (const dlId of createdDeadlineIds) await services.vault.deleteDeadline(dlId);
            await Promise.all([onSavedToVault(), onSavedToRadar()]);
            onToast('Auto-filing undone.');
          });
        }
      }
    }
  }

  useEffect(() => {
    if (nativeApkReport) {
      setReport(nativeApkReport);
      setInputText(`Inspected Android APK package via native shield.\n${nativeApkReport.headline}`);
    }
  }, [nativeApkReport]);

  useEffect(() => {
    if (!report) return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || !verdictRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo('.finding-card-anim', { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.34, stagger: 0.05, ease: 'power3.out' });
    }, verdictRef);
    return () => ctx.revert();
  }, [report?.id]);

  useEffect(() => {
    if (initialText) {
      setInputText(initialText);
      setPreferredMode('auto');
      void executeAnalysis(initialText, 'auto', false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialText]);

  useEffect(() => {
    if (!report && !nativeApkReport && inputText.trim()) {
      void executeAnalysis(inputText, preferredMode, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function inspectApkFile(file: File) {
    setOcrProgress({ pct: 35, label: `Inspecting APK permissions in ${file.name}...` });
    try {
      const buf = await file.arrayBuffer();
      const parsed = await extractPermissionsFromApkBuffer(buf);
      const apkReport = buildApkRiskReport(file.name, parsed.permissions, services.analyzer.rulepackVersion, {
        hasEmbeddedApk: parsed.hasEmbeddedApk,
        zipBombFlag: parsed.zipBombFlag,
      });
      setPreviewOrig(null);
      setPreviewEnhanced(null);
      setInputText(`APK File: ${file.name}\nDetected Permissions: ${parsed.permissions.join(', ') || 'None flagged'}`);
      setReport(apkReport);
      await services.vault.saveCheckHistory({
        id: apkReport.id,
        kind: 'scam',
        riskLevel: apkReport.riskLevel,
        score: apkReport.score,
        headline: apkReport.headline,
        summary: apkReport.summary,
        snippet: `APK Scan: ${file.name}`,
        fullText: `APK File: ${file.name}\nDetected Permissions: ${parsed.permissions.join(', ') || 'None flagged'}`,
        analyzedAtUtc: apkReport.analyzedAtUtc,
      });
      await onHistoryAdded();
      onToast(`Inspected ${file.name} locally!`);
    } finally {
      setOcrProgress(null);
    }
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (/\.apk$/i.test(file.name) || file.type === 'application/vnd.android.package-archive') {
      await inspectApkFile(file);
      return;
    }

    try {
      setOcrProgress({ pct: 5, label: `Preparing ${file.name}...` });
      const extracted = await services.ocr.extractFromFile(file, {
        enhanceContrast,
        onProgress: (pct, label) => setOcrProgress({ pct, label }),
      });
      setPreviewOrig(extracted.previewDataUrl ?? null);
      setPreviewEnhanced(extracted.enhancedPreviewDataUrl ?? null);
      setInputText(extracted.text);
      await executeAnalysis(extracted.text, preferredMode, true, true, extracted.previewDataUrl);
      if (!autoFileEnabled) {
        onToast(`CV + OCR scanned ${file.name} (${Math.round(extracted.confidence * 100)}% confidence)`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not scan file.');
    } finally {
      setOcrProgress(null);
    }
  }

  async function handleEdgeUnshorten(rawUrl: string) {
    try {
      onToast('Safely resolving redirect chain via Edge Worker...');
      const res = await safeUnshortenUrlViaEdge(rawUrl);
      if (!res.ok) {
        onToast(res.blockedReason ?? 'Blocked unsafe redirect.');
        return;
      }
      setUnshortenedNote(`Resolved ${res.hops.length} hop(s) -> ${res.finalUrl}`);
      const merged = `${inputText}\nResolved Destination: ${res.finalUrl}`;
      setInputText(merged);
      await executeAnalysis(merged, 'scam', true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Edge unshorten unavailable.');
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
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-2.5 border-b" style={{ borderColor: 'var(--border-line)' }}>
        <div>
          <div className="mono-tabular text-[11px] uppercase tracking-widest" style={{ color: 'var(--accent)' }}>
            01 / Inspection Studio
          </div>
          <h1 className="display-serif text-2xl sm:text-3xl leading-tight">Check before you pay or click.</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onOpenShield}
            className="tactile surface-subtle px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
          >
            <Shield className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            Passive Shield &amp; APK Guard
          </button>

          {neuralStatus.state !== 'ready' ? (
            <button
              onClick={() => void services.neural.warmUp()}
              className="tactile surface-subtle px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
            >
              <Cpu className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              {neuralStatus.state === 'downloading'
                ? `Loading Neural ONNX (${neuralStatus.progressPct}%)`
                : 'Enable MiniLM Neural AI'}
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

      {/* LINK GATEKEEPER BANNER WHEN LAUNCHED FROM ANDROID LINK INTERCEPT */}
      {gatekeeperUrl && report && (
        <div
          className="card-atelier p-3.5 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: report.riskLevel === 'high' ? 'var(--danger-bg)' : 'var(--safe-bg)',
            borderColor: report.riskLevel === 'high' ? 'var(--danger-border)' : 'var(--safe-border)',
          }}
        >
          <div className="text-xs">
            <strong>Link Gatekeeper Intercepted:</strong> <span className="mono-tabular break-all">{gatekeeperUrl}</span>
          </div>
          <button
            onClick={() => void forwardSafeLinkToBrowser(gatekeeperUrl)}
            className="tactile control-atelier px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
            style={{
              backgroundColor: report.riskLevel === 'high' ? 'var(--danger-fg)' : 'var(--accent)',
              color: '#fff',
            }}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {report.riskLevel === 'high' ? 'Open Anyway (Risky)' : 'Continue to Browser'}
          </button>
        </div>
      )}

      {/* BALANCED SPLIT WORKSPACE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-5 lg:sticky lg:top-4 space-y-3.5">
          <div className="card-atelier p-4 space-y-3">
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
                    setUnshortenedNote(null);
                    setInputText(s.text);
                    setPreferredMode(s.kind ?? 'auto');
                    void executeAnalysis(s.text, s.kind ?? 'auto', true);
                  }}
                  className="tactile pill-atelier px-2.5 py-1 text-[11px] font-semibold"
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
              className="tactile control-atelier w-full py-2 px-3 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <FileUp className="w-3.5 h-3.5" /> Scan Bill Photo, PDF, or WhatsApp .APK
              <input
                type="file"
                accept="image/*,.pdf,.txt,.eml,.apk,application/vnd.android.package-archive"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>

            {ocrProgress && (
              <div className="surface-subtle p-2 space-y-1">
                <div className="flex justify-between text-[11px] font-medium">
                  <span>{ocrProgress.label}</span>
                  <span className="tabular">{ocrProgress.pct}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-line)' }}>
                  <div className="h-full transition-all" style={{ width: `${ocrProgress.pct}%`, backgroundColor: 'var(--accent)' }} />
                </div>
              </div>
            )}

            {(previewOrig || previewEnhanced) && (
              <div className="surface-subtle p-2 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold flex items-center gap-1">
                    <Eye className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                    {showEnhancedImg ? 'CV Enhanced Scan' : 'Original Photo'}
                  </span>
                  {previewOrig && previewEnhanced && (
                    <button onClick={() => setShowEnhancedImg((v) => !v)} className="underline font-semibold" style={{ color: 'var(--accent)' }}>
                      Show {showEnhancedImg ? 'Original' : 'Enhanced'}
                    </button>
                  )}
                </div>
                <img
                  src={(showEnhancedImg ? previewEnhanced : previewOrig) ?? previewOrig ?? ''}
                  alt="Scanned receipt preview"
                  className="w-full max-h-40 object-contain rounded-lg bg-black/5"
                />
              </div>
            )}

            <textarea
              rows={4}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Paste suspicious SMS, WhatsApp link, bill items, or agreement..."
              className="w-full p-2.5 surface-subtle text-xs sm:text-sm outline-none resize-y leading-relaxed"
            />

            <div className="grid grid-cols-3 gap-1.5 text-center mono-tabular text-[10px]">
              <div className="surface-subtle py-1.5 px-1">
                <span style={{ color: 'var(--text-muted)' }}>MODE </span>
                <strong className="uppercase">{liveStats.detected.replace('_', ' ')}</strong>
              </div>
              <div className="surface-subtle py-1.5 px-1">
                <span style={{ color: 'var(--text-muted)' }}>LINKS </span>
                <strong>{liveStats.links}</strong>
              </div>
              <div className="surface-subtle py-1.5 px-1">
                <span style={{ color: 'var(--text-muted)' }}>PRICES </span>
                <strong>{liveStats.amounts}</strong>
              </div>
            </div>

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
                    className="tactile control-atelier px-2 py-1 text-[11px] font-semibold"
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
                onClick={() => void executeAnalysis(inputText, preferredMode, true, true)}
                className="tactile control-atelier px-3.5 py-1.5 text-xs font-semibold flex items-center gap-1.5"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <Sparkles className="w-3.5 h-3.5" /> Inspect Now
              </button>
            </div>
          </div>

          {checkHistory.length > 0 && (
            <div className="card-atelier p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="mono-tabular text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                  <History className="w-3 h-3" /> Recent Checks
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await onHistoryAdded();
                    if (inputText.trim()) {
                      await executeAnalysis(inputText, preferredMode, false);
                    }
                    onToast('Reloaded recent checks & refreshed analysis');
                  }}
                  className="tactile pill-atelier px-2 py-0.5 mono-tabular text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                  style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--accent)', border: 'var(--border-w) solid var(--border-line)' }}
                >
                  <RefreshCw className="w-2.5 h-2.5" /> Reload
                </button>
              </div>
              <div className="space-y-1.5">
                {checkHistory.slice(0, 3).map((h) => {
                  const full = h.fullText || h.snippet;
                  const isActive = inputText.trim() === full.trim();
                  return (
                    <button
                      type="button"
                      key={h.id}
                      onClick={() => {
                        setPreviewOrig(null);
                        setPreviewEnhanced(null);
                        setInputText(full);
                        setPreferredMode(h.kind);
                        void executeAnalysis(full, h.kind, false);
                        onToast(`Loaded "${h.headline}"`);
                      }}
                      className="tactile surface-subtle w-full p-2 text-left flex items-center justify-between gap-2 cursor-pointer"
                      style={{
                        borderColor: isActive ? 'var(--accent)' : 'var(--border-line)',
                        backgroundColor: isActive ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{h.headline}</div>
                        <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {h.snippet}
                        </div>
                      </div>
                      <span
                        className="mono-tabular text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0"
                        style={{
                          backgroundColor:
                            h.riskLevel === 'high' ? 'var(--danger-bg)' : h.riskLevel === 'warn' ? 'var(--warn-bg)' : 'var(--safe-bg)',
                          color:
                            h.riskLevel === 'high' ? 'var(--danger-fg)' : h.riskLevel === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)',
                        }}
                      >
                        {h.score}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div ref={verdictRef} className="lg:col-span-7">
          {report && (
            <div className="card-atelier p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className="pill-atelier px-2.5 py-1 text-[11px] font-bold tracking-wide flex items-center gap-1.5"
                  style={{
                    backgroundColor: badgeColors.bg,
                    color: badgeColors.fg,
                    border: `var(--border-w) solid ${badgeColors.border}`,
                  }}
                >
                  {report.riskLevel === 'low' ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                  {report.riskLevel === 'high' ? 'HIGH RISK' : report.riskLevel === 'warn' ? 'REVIEW DETAILS' : 'LOOKS CLEAR'}
                </span>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => void handleSaveToVault()}
                    className="tactile surface-subtle px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1"
                  >
                    <FolderPlus className="w-3 h-3" /> Save Vault
                  </button>
                  {report.deadlineHints.length > 0 && (
                    <button
                      onClick={() => void handleTrackDeadlines()}
                      className="tactile control-atelier px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      <CalendarPlus className="w-3 h-3" /> Track ({report.deadlineHints.length})
                    </button>
                  )}
                </div>
              </div>

              <div>
                <h2 className="display-serif text-xl sm:text-2xl leading-snug">{report.headline}</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  {report.summary}
                </p>
              </div>

              <EnsembleGauge ensemble={report.ensemble} riskLevel={report.riskLevel} />

              {report.urlXRay.length > 0 && (
                <div className="space-y-1.5">
                  {report.urlXRay.map((u, idx) => (
                    <div key={idx} className="surface-subtle p-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="mono-tabular text-xs flex items-center gap-1 flex-wrap break-all">
                          <Link2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                          <span style={{ color: 'var(--text-muted)' }}>{u.scheme}://</span>
                          {u.subdomain && (
                            <span className="px-1 rounded font-bold" style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}>
                              {u.subdomain}.
                            </span>
                          )}
                          <span className="font-bold underline">{u.rootDomain}</span>
                        </div>
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          {u.reasons.join(' • ')}
                        </div>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        {u.isShortener && (
                          <button
                            onClick={() => {
                              if (isEdgeUnshortenerConfigured()) {
                                void handleEdgeUnshorten(u.rawUrl);
                              } else {
                                onToast('Deploy workers/edge-api and set VITE_EDGE_API_URL in .env to unshorten safely.');
                              }
                            }}
                            className="tactile pill-atelier px-2.5 py-1 text-[11px] font-semibold"
                            style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }}
                          >
                            Unshorten Safely
                          </button>
                        )}
                        {u.strippedTrackers.length > 0 && (
                          <button
                            onClick={() => {
                              navigator.clipboard?.writeText(u.cleanUrl);
                              onToast(`Copied clean URL (stripped ${u.strippedTrackers.join(', ')})`);
                            }}
                            className="tactile pill-atelier px-2.5 py-1 text-[11px] font-semibold"
                            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                          >
                            Copy Clean Link
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {unshortenedNote && (
                    <div className="mono-tabular text-[11px] px-2 py-1" style={{ color: 'var(--accent)' }}>
                      {unshortenedNote}
                    </div>
                  )}
                </div>
              )}

              {report.mathSummary && (
                <div className="surface-subtle p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="mono-tabular text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                      Interactive Bill Workbench
                    </span>
                    <div className="flex items-center gap-1 text-xs">
                      <Users className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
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
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                      {editableItems.map((it) => (
                        <label
                          key={it.id}
                          className={`flex items-center justify-between gap-2 text-xs p-2 control-atelier cursor-pointer ${!it.included ? 'opacity-45 line-through' : ''}`}
                          style={{ backgroundColor: 'var(--bg-card)' }}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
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
                          </div>
                          <span className="mono-tabular font-semibold shrink-0">
                            {formatMinorCurrency(it.totalMinor, report.mathSummary?.currency)}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}

                  <div className="pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-xs tabular" style={{ borderColor: 'var(--border-line)' }}>
                    <span>
                      Fair Total: <strong className="mono-tabular text-sm">{formatMinorCurrency(interactiveTotalMinor, report.mathSummary.currency)}</strong>
                      {report.mathSummary.printedTotalMinor !== null && (
                        <span style={{ color: 'var(--text-muted)' }}>
                          {' '}
                          (Printed {formatMinorCurrency(report.mathSummary.printedTotalMinor, report.mathSummary.currency)})
                        </span>
                      )}
                    </span>
                    {splitWays > 1 && (
                      <span className="font-semibold mono-tabular" style={{ color: 'var(--accent)' }}>
                        {formatMinorCurrency(perPersonMinor, report.mathSummary.currency)} / person
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className={`grid grid-cols-1 ${report.findings.length > 1 ? 'sm:grid-cols-2' : ''} gap-2`}>
                {report.findings.map((f, idx) => (
                  <div key={idx} className="finding-card-anim surface-subtle p-3 space-y-1 flex flex-col justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className="mono-tabular text-[9px] font-bold px-1.5 py-0.5 rounded uppercase"
                          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
                        >
                          {f.source}
                        </span>
                        <span
                          className="mono-tabular text-[9px] font-bold px-1.5 py-0.5 rounded"
                          style={{
                            backgroundColor:
                              f.severity === 'high' ? 'var(--danger-bg)' : f.severity === 'warn' ? 'var(--warn-bg)' : 'var(--safe-bg)',
                            color:
                              f.severity === 'high' ? 'var(--danger-fg)' : f.severity === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)',
                          }}
                        >
                          {f.tag}
                        </span>
                      </div>
                      <div className="font-semibold text-xs leading-snug">{f.title}</div>
                      <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        {f.detail}
                      </p>
                    </div>
                    {f.excerpt && (
                      <p className="mono-tabular text-[10px] px-2 py-1 control-atelier truncate mt-1" style={{ backgroundColor: 'var(--bg-card)' }} title={f.excerpt}>
                        {f.excerpt}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {report.suggestedReply && (
                <div className="p-3 control-atelier flex items-start justify-between gap-3" style={{ backgroundColor: 'var(--accent-soft)' }}>
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                      Suggested Reply / Action
                    </div>
                    <p className="text-xs whitespace-pre-line mt-0.5">{report.suggestedReply}</p>
                  </div>
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(report.suggestedReply ?? '');
                      onToast('Copied reply template!');
                    }}
                    className="tactile text-xs font-semibold flex items-center gap-1 shrink-0"
                    style={{ color: 'var(--accent)' }}
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
