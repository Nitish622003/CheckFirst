import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Eye,
  FileUp,
  FileWarning,
  FolderPlus,
  HeartPulse,
  History,
  Link2,
  Mic,
  MicOff,
  QrCode,
  RefreshCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  X,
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
import { buildBillDisputeDraft, buildBillSplitShareText, buildCareShareText } from '../../core/engines/actionDraftEngine';
import { detectVaultAnomalies, type VaultAnomalyAlert } from '../../core/engines/anomalyEngine';
import { buildApkRiskReport, extractPermissionsFromApkBuffer } from '../../core/engines/apkInspector';
import {
  buildAutoDeadlines,
  buildAutoVaultDocument,
  hasMatchingDocument,
  shouldAutoFileAnalysis,
} from '../../core/engines/autoFilingEngine';
import type { QrInspectionResult } from '../../core/engines/qrGuard';
import { detectCheckKind } from '../../core/engines/unifiedAnalyzer';
import type { AppServices } from '../../core/ports/interfaces';
import { detectCurrencySymbol, formatMinorCurrency, newId, nowUtc, truncateAtWord } from '../../core/utils/ids';
import { forwardSafeLinkToBrowser, triggerHaptic } from '../../platform/nativeShieldBridge';
import {
  isSpeechSynthesisSupported,
  speakTextAloud,
  startVoiceDictation,
  stopSpeakingAloud,
  type SpeechRecognitionController,
} from '../../platform/voiceBridge';
import { ConfirmClearButton } from '../components/ConfirmClearButton';
import { EnsembleGauge } from '../components/EnsembleGauge';
import { QrScannerModal } from '../components/QrScannerModal';
import { StructuredText } from '../components/StructuredText';
import { UpiPaymentCard } from '../components/UpiPaymentCard';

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
  mobilePane?: 'input' | 'report';
  onMobilePaneChange?: (pane: 'input' | 'report') => void;
  shortcutTrigger?: { id: number; tool: 'qr' | 'paste' } | null;
  onOpenShield: () => void;
  onSavedToVault: () => Promise<void>;
  onSavedToRadar: () => Promise<void>;
  onHistoryAdded: () => Promise<void>;
  onClearHistory: () => Promise<void>;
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
  mobilePane,
  onMobilePaneChange,
  shortcutTrigger,
  onSavedToVault,
  onSavedToRadar,
  onHistoryAdded,
  onClearHistory,
  onToast,
}: CheckTabProps) {
  const [inputText, setInputText] = useState(initialText ?? '');
  const [preferredMode, setPreferredMode] = useState<'auto' | CheckKind>('auto');
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [ocrProgress, setOcrProgress] = useState<{ pct: number; label: string } | null>(null);
  const [internalMobilePane, setInternalMobilePane] = useState<'input' | 'report'>('input');
  const activeMobilePane = mobilePane ?? internalMobilePane;
  const setActiveMobilePane = onMobilePaneChange ?? setInternalMobilePane;
  const [enhanceContrast, setEnhanceContrast] = useState(true);
  const [previewOrig, setPreviewOrig] = useState<string | null>(null);
  const [previewEnhanced, setPreviewEnhanced] = useState<string | null>(null);
  const [showEnhancedImg, setShowEnhancedImg] = useState(true);
  const [unshortenedNote, setUnshortenedNote] = useState<string | null>(null);

  const [editableItems, setEditableItems] = useState<MathLineItem[]>([]);
  const [splitWays, setSplitWays] = useState(1);
  const [qrOpen, setQrOpen] = useState(false);
  const [vaultAnomalies, setVaultAnomalies] = useState<VaultAnomalyAlert[]>([]);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  const verdictRef = useRef<HTMLDivElement>(null);
  const speechRef = useRef<SpeechRecognitionController | null>(null);

  useEffect(() => {
    return () => {
      speechRef.current?.stop();
      stopSpeakingAloud();
    };
  }, []);

  function handleVoiceToggle() {
    triggerHaptic(8);
    if (listening) {
      speechRef.current?.stop();
      setListening(false);
      return;
    }
    setListening(true);
    const ctrl = startVoiceDictation({
      onResult: (transcript) => {
        setInputText((prev) => (prev.trim() ? `${prev.trim()}\n${transcript}` : transcript));
        onToast('Voice text added');
      },
      onError: (msg) => {
        setListening(false);
        onToast(msg);
      },
      onEnd: () => setListening(false),
    });
    if (!ctrl) setListening(false);
    else speechRef.current = ctrl;
  }

  function handleSpeakVerdict() {
    if (!report) return;
    if (speaking) {
      stopSpeakingAloud();
      setSpeaking(false);
      return;
    }
    const ok = speakTextAloud(`${report.headline}. ${report.summary}`, () => setSpeaking(false));
    if (ok) setSpeaking(true);
    else onToast('Read-aloud unavailable on this browser');
  }

  useEffect(() => {
    void enhanceContrast;
  }, [enhanceContrast]);

  void neuralStatus;

  async function executeAnalysis(text: string, mode: 'auto' | CheckKind, saveLog = false, allowAutoFile = false, previewUrl?: string) {
    if (!text.trim()) {
      onToast('Paste a message, bill, or upload a photo/PDF/.apk first.');
      return;
    }
    const neuralScore = await services.neural.scoreSemantics(text);
    const res = services.analyzer.analyze(text, mode === 'auto' ? undefined : mode, neuralScore);
    setReport(res);
    setEditableItems(res.mathSummary?.items ?? []);
    setSplitWays(1);
    setVaultAnomalies(
      detectVaultAnomalies({
        candidateText: text,
        candidateReport: res,
        existingDocs: documents,
        existingDeadlines: deadlines,
      })
    );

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
          const embedding = (await services.neural.embed(text)) ?? undefined;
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
      setActiveMobilePane('report');
    }
  }, [nativeApkReport, setActiveMobilePane]);

  void useMemo;
  void detectCheckKind;

  useEffect(() => {
    if (initialText) {
      setInputText(initialText);
      setPreferredMode('auto');
      void executeAnalysis(initialText, 'auto', false);
      if (gatekeeperUrl) {
        setActiveMobilePane('report');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialText, gatekeeperUrl]);

  useEffect(() => {
    if (!shortcutTrigger) return;
    if (shortcutTrigger.tool === 'qr') {
      setQrOpen(true);
    } else if (shortcutTrigger.tool === 'paste') {
      void handlePasteClipboard();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortcutTrigger?.id]);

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
      setActiveMobilePane('report');
      onToast(`Inspected ${file.name} locally!`);
    } finally {
      setOcrProgress(null);
    }
  }

  async function handlePasteClipboard() {
    triggerHaptic(8);
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip || !clip.trim()) {
        onToast('Clipboard is empty — copy an SMS, link, or bill first.');
        return;
      }
      setPreviewOrig(null);
      setPreviewEnhanced(null);
      setUnshortenedNote(null);
      setInputText(clip.trim());
      setPreferredMode('auto');
      await executeAnalysis(clip.trim(), 'auto', true, true);
      setActiveMobilePane('report');
    } catch {
      onToast('Tap inside the text box and paste manually.');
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
      setActiveMobilePane('report');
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
      report?.kind === 'bill_math'
        ? 'bill'
        : report?.kind === 'fine_print'
          ? 'contract'
          : report?.kind === 'care'
            ? 'other'
            : 'message';
    const rawFirstLine =
      inputText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find((s) => s.length >= 4) ?? 'Checked Item';
    const firstLine = truncateAtWord(rawFirstLine, 52);

    const vec = await services.neural.embed(inputText);
    const embedding: number[] | undefined = vec ?? undefined;

    const doc: DocumentRecord = {
      id: newId(),
      schemaVersion: 2,
      docType,
      title: firstLine,
      rawText: inputText.trim(),
      imagePreviewDataUrl: previewOrig ?? undefined,
      embedding,
      tags: [
        report?.kind === 'bill_math'
          ? 'bill'
          : report?.kind === 'fine_print'
            ? 'contract'
            : report?.kind === 'care'
              ? 'care'
              : 'check',
      ],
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
    <div className="space-y-5">
      {/* CLEAN CONSUMER HEADER */}
      <div className="hidden lg:flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Verify links, bills &amp; fine print</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Paste text or upload a file for an instant on-device check before you pay or tap.
          </p>
        </div>
      </div>

      {/* LINK GATEKEEPER BANNER */}
      {gatekeeperUrl && report && (
        <div
          className="card-atelier p-4 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: report.riskLevel === 'high' ? 'var(--danger-bg)' : 'var(--safe-bg)',
            borderColor: report.riskLevel === 'high' ? 'var(--danger-border)' : 'var(--safe-border)',
          }}
        >
          <div className="text-xs">
            <strong>Intercepted link:</strong> <span className="mono-tabular break-all">{gatekeeperUrl}</span>
          </div>
          <button
            onClick={() => void forwardSafeLinkToBrowser(gatekeeperUrl)}
            className="tactile control-atelier px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5"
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

      {/* CLEAN 12-COL CONSUMER WORKSPACE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-4">
          {/* HERO COMPOSER + 4 GOOGLE-PAY STYLE ACTION TILES */}
          <div className="card-atelier p-5 space-y-4">
            <div className="grid grid-cols-4 gap-2">
              <label className="tactile flex flex-col items-center gap-1.5 cursor-pointer group">
                <span
                  className="w-12 h-12 rounded-2xl flex items-center justify-center"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <FileUp className="w-5 h-5" />
                </span>
                <span className="text-[11.5px] font-semibold">Photo / PDF</span>
                <input
                  type="file"
                  accept="image/*,.pdf,.txt,.eml,.apk,application/vnd.android.package-archive"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic(8);
                  setQrOpen(true);
                }}
                className="tactile flex flex-col items-center gap-1.5"
              >
                <span
                  className="w-12 h-12 rounded-2xl flex items-center justify-center"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <QrCode className="w-5 h-5" />
                </span>
                <span className="text-[11.5px] font-semibold">Scan QR</span>
              </button>

              <button
                type="button"
                onClick={() => void handlePasteClipboard()}
                className="tactile flex flex-col items-center gap-1.5"
              >
                <span
                  className="w-12 h-12 rounded-2xl flex items-center justify-center"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <ClipboardPaste className="w-5 h-5" />
                </span>
                <span className="text-[11.5px] font-semibold">Paste</span>
              </button>

              <label className="tactile flex flex-col items-center gap-1.5 cursor-pointer">
                <span
                  className="w-12 h-12 rounded-2xl flex items-center justify-center"
                  style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
                >
                  <FileWarning className="w-5 h-5" />
                </span>
                <span className="text-[11.5px] font-semibold">APK Scan</span>
                <input
                  type="file"
                  accept=".apk,application/vnd.android.package-archive"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            {ocrProgress && (
              <div className="surface-subtle p-3 space-y-1.5">
                <div className="flex justify-between text-xs font-medium">
                  <span>{ocrProgress.label}</span>
                  <span className="tabular">{ocrProgress.pct}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-line)' }}>
                  <div className="h-full transition-all" style={{ width: `${ocrProgress.pct}%`, backgroundColor: 'var(--accent)' }} />
                </div>
              </div>
            )}

            {(previewOrig || previewEnhanced) && (
              <div className="surface-subtle p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                    {showEnhancedImg ? 'Enhanced Scan' : 'Original Photo'}
                  </span>
                  {previewOrig && previewEnhanced && (
                    <button onClick={() => setShowEnhancedImg((v) => !v)} className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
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

            <div className="relative">
              <textarea
                rows={5}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Paste an SMS, UPI or web link, restaurant bill, lease clause, or prescription..."
                className="w-full p-3.5 pr-16 surface-subtle text-sm outline-none resize-y leading-relaxed"
              />
              <button
                type="button"
                onClick={handleVoiceToggle}
                aria-label={listening ? 'Stop voice dictation' : 'Voice dictation'}
                className="tactile absolute top-2.5 right-10 w-6 h-6 rounded-full flex items-center justify-center"
                style={{
                  backgroundColor: listening ? 'var(--danger-bg)' : 'var(--bg-card)',
                  color: listening ? 'var(--danger-fg)' : 'var(--accent)',
                }}
              >
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
              {inputText && (
                <button
                  type="button"
                  onClick={() => {
                    setInputText('');
                    setPreviewOrig(null);
                    setPreviewEnhanced(null);
                    setReport(null);
                  }}
                  aria-label="Clear text"
                  className="tactile absolute top-2.5 right-2.5 w-6 h-6 rounded-full flex items-center justify-center"
                  style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 surface-subtle flex-1">
                {(
                  [
                    { id: 'auto', label: 'Auto' },
                    { id: 'scam', label: 'Scam' },
                    { id: 'bill_math', label: 'Bill' },
                    { id: 'fine_print', label: 'Terms' },
                    { id: 'care', label: 'Care' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic(6);
                      setPreferredMode(m.id);
                      if (inputText.trim()) void executeAnalysis(inputText, m.id, false);
                    }}
                    className="tactile flex-1 py-1.5 rounded-lg text-xs font-semibold text-center"
                    style={{
                      backgroundColor: preferredMode === m.id ? 'var(--bg-card)' : 'transparent',
                      color: preferredMode === m.id ? 'var(--text-main)' : 'var(--text-muted)',
                      boxShadow: preferredMode === m.id ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-1.5 text-xs cursor-pointer whitespace-nowrap pl-1" style={{ color: 'var(--text-muted)' }}>
                <input
                  type="checkbox"
                  checked={enhanceContrast}
                  onChange={(e) => setEnhanceContrast(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Enhance OCR
              </label>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(8);
                void executeAnalysis(inputText, preferredMode, true, true);
                setActiveMobilePane('report');
              }}
              className="tactile control-atelier w-full py-3 text-sm font-semibold flex items-center justify-center gap-2"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Sparkles className="w-4 h-4" /> Check Now
            </button>
          </div>

          {/* CLEAN SAMPLES */}
          <div className="space-y-2">
            <div className="text-xs font-semibold px-1" style={{ color: 'var(--text-muted)' }}>
              Try an example
            </div>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_SAMPLES.map((s) => {
                const selected = inputText === s.text;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic(6);
                      setPreviewOrig(null);
                      setPreviewEnhanced(null);
                      setUnshortenedNote(null);
                      setInputText(s.text);
                      setPreferredMode(s.kind ?? 'auto');
                      void executeAnalysis(s.text, s.kind ?? 'auto', true);
                      setActiveMobilePane('report');
                    }}
                    className="tactile card-atelier px-3.5 py-2.5 text-xs font-semibold text-left truncate"
                    style={
                      selected
                        ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                        : undefined
                    }
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          {checkHistory.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                  <History className="w-3.5 h-3.5" /> Recent Scans
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      await onHistoryAdded();
                      if (inputText.trim()) await executeAnalysis(inputText, preferredMode, false);
                      onToast('Refreshed recent checks.');
                    }}
                    className="tactile text-[11px] font-semibold flex items-center gap-1 px-2 py-1 rounded-lg surface-subtle"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <RefreshCw className="w-3 h-3" /> Refresh
                  </button>
                  <ConfirmClearButton compact label="Clear All" onConfirm={onClearHistory} />
                </div>
              </div>

              <div className="card-atelier divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
                {checkHistory.slice(0, 4).map((h) => {
                  const full = h.fullText || h.snippet;
                  const isActive = inputText.trim() === full.trim();
                  const dotColor =
                    h.riskLevel === 'high' ? 'var(--danger-fg)' : h.riskLevel === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)';
                  return (
                    <button
                      type="button"
                      key={h.id}
                      onClick={() => {
                        triggerHaptic(6);
                        setPreviewOrig(null);
                        setPreviewEnhanced(null);
                        setInputText(full);
                        setPreferredMode(h.kind);
                        void executeAnalysis(full, h.kind, false);
                        setActiveMobilePane('report');
                      }}
                      className="tactile w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 cursor-pointer"
                      style={isActive ? { backgroundColor: 'var(--accent-soft)' } : undefined}
                    >
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: dotColor }} />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">{h.headline}</div>
                        <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {h.snippet}
                        </div>
                      </div>
                      <span className="tabular text-xs font-semibold shrink-0" style={{ color: dotColor }}>
                        {h.score}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div ref={verdictRef} className={`${activeMobilePane === 'report' ? 'block' : 'hidden'} lg:block lg:col-span-7`}>
          {!report ? (
            <div className="card-atelier p-8 text-center space-y-5">
              <div
                className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="max-w-md mx-auto space-y-1.5">
                <h2 className="text-lg font-bold tracking-tight">Verify any link, bill, or contract</h2>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  Instant offline check before you tap, pay, or sign
                </p>
              </div>
              <div className="grid grid-cols-3 gap-3 max-w-lg mx-auto pt-2 text-left">
                {[
                  { title: 'Scam Links', sub: 'Spots spoofs & traps' },
                  { title: 'Bill Math', sub: 'Catches overcharges' },
                  { title: 'Offline AI', sub: '100% on your device' },
                ].map((item) => (
                  <div key={item.title} className="surface-subtle p-3 space-y-1">
                    <CheckCircle2 className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    <div className="text-xs font-semibold">{item.title}</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{item.sub}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="card-atelier p-5 space-y-4 page-enter">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className="pill-atelier px-3 py-1 text-xs font-bold flex items-center gap-1.5"
                  style={{
                    backgroundColor: badgeColors.bg,
                    color: badgeColors.fg,
                    border: `1px solid ${badgeColors.border}`,
                  }}
                >
                  {report.riskLevel === 'low' ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                  {report.riskLevel === 'high' ? 'High Risk' : report.riskLevel === 'warn' ? 'Review Details' : 'Looks Safe'}
                </span>

                <div className="flex flex-wrap items-center gap-1.5">
                  {isSpeechSynthesisSupported() && (
                    <button
                      type="button"
                      onClick={handleSpeakVerdict}
                      className="tactile surface-subtle px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
                    >
                      {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />}
                      {speaking ? 'Stop' : 'Listen'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSaveToVault()}
                    className="tactile surface-subtle px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <FolderPlus className="w-3.5 h-3.5" /> Save to Library
                  </button>
                  {report.deadlineHints.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleTrackDeadlines()}
                      className="tactile control-atelier px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      <CalendarPlus className="w-3.5 h-3.5" /> Track ({report.deadlineHints.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setReport(null);
                      setActiveMobilePane('input');
                    }}
                    aria-label="Close verdict"
                    className="tactile surface-subtle p-1.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <h2 className="text-xl font-bold tracking-tight leading-snug">{report.headline}</h2>
                <div className="surface-subtle p-3 rounded-xl">
                  <StructuredText
                    text={report.summary}
                    className="text-xs leading-relaxed"
                    dotColor={badgeColors.fg}
                  />
                </div>
              </div>

              <div className="surface-subtle rounded-xl grid grid-cols-3 divide-x overflow-hidden text-left" style={{ borderColor: 'var(--border-line)' }}>
                <div className="px-3 py-2">
                  <div className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>Check Type</div>
                  <div className="text-xs font-bold capitalize mt-0.5">{report.kind.replace('_', ' ')}</div>
                </div>
                <div className="px-3 py-2">
                  <div className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>Signals Found</div>
                  <div className="text-xs font-bold tabular mt-0.5">
                    {report.findings.length} {report.findings.length === 1 ? 'point' : 'points'}
                  </div>
                </div>
                <div className="px-3 py-2">
                  <div className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>Links / Dates</div>
                  <div className="text-xs font-bold tabular mt-0.5">
                    {report.urlXRay.length} URL · {report.deadlineHints.length} Date
                  </div>
                </div>
              </div>

              <EnsembleGauge ensemble={report.ensemble} riskLevel={report.riskLevel} />

              {vaultAnomalies.length > 0 && (
                <div className="space-y-2">
                  {vaultAnomalies.map((alert) => (
                    <div
                      key={alert.id}
                      className="p-3 control-atelier flex items-start gap-2.5 text-xs"
                      style={{
                        backgroundColor: alert.severity === 'high' ? 'var(--danger-bg)' : 'var(--warn-bg)',
                        color: alert.severity === 'high' ? 'var(--danger-fg)' : 'var(--warn-fg)',
                        border: `1px solid ${alert.severity === 'high' ? 'var(--danger-border)' : 'var(--warn-border)'}`,
                      }}
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-bold">{alert.title}</div>
                        <div className="text-[11px] opacity-90">{alert.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {report.upiSummary && <UpiPaymentCard upi={report.upiSummary} />}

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

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={async () => {
                        triggerHaptic(6);
                        const shareText = buildBillSplitShareText({
                          title: inputText.split(/\r?\n/)[0],
                          items: editableItems,
                          taxMinor: report.mathSummary?.taxMinor ?? 0,
                          discountMinor: report.mathSummary?.discountMinor ?? 0,
                          fairTotalMinor: interactiveTotalMinor,
                          splitWays,
                          perPersonMinor,
                          currency: report.mathSummary?.currency ?? 'INR',
                        });
                        if (typeof navigator.share === 'function') {
                          try {
                            await navigator.share({ title: 'CheckFirst Bill Split', text: shareText });
                            return;
                          } catch {
                            // Fall back to clipboard if user dismissed share sheet
                          }
                        }
                        navigator.clipboard?.writeText(shareText);
                        onToast('Copied formatted bill split summary!');
                      }}
                      className="tactile py-2 px-2.5 control-atelier text-[11px] font-semibold flex items-center justify-center gap-1.5"
                      style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
                    >
                      <Share2 className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                      Share Split Summary
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(6);
                        const disputeDraft = buildBillDisputeDraft({
                          report,
                          items: editableItems,
                          fairTotalMinor: interactiveTotalMinor,
                          merchantHint: inputText.split(/\r?\n/)[0],
                        });
                        navigator.clipboard?.writeText(disputeDraft);
                        onToast('Copied itemized overcharge dispute draft!');
                      }}
                      className="tactile py-2 px-2.5 control-atelier text-[11px] font-semibold flex items-center justify-center gap-1.5"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Dispute Overcharge Draft
                    </button>
                  </div>
                </div>
              )}

              {report.careSummary && (
                <div className="surface-subtle p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="mono-tabular text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
                      <HeartPulse className="w-3.5 h-3.5" />
                      {report.careSummary.documentRole === 'lab_report' ? 'Plain-English Lab Guide' : 'Prescription & Dose Guide'}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!report.careSummary) return;
                        const shareMsg = buildCareShareText({
                          care: report.careSummary,
                          refillDate: report.deadlineHints[0]?.dueAtUtc,
                          headline: report.headline,
                        });
                        if (typeof navigator.share === 'function') {
                          try {
                            await navigator.share({ title: 'Family Care Guide', text: shareMsg });
                            return;
                          } catch {
                            // Fallback
                          }
                        }
                        navigator.clipboard?.writeText(shareMsg);
                        onToast('Care schedule copied for family');
                      }}
                      className="tactile pill-atelier px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      <Share2 className="w-3 h-3" /> Share Family
                    </button>
                  </div>

                  {report.careSummary.decodedInstructions.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {report.careSummary.decodedInstructions.map((d, idx) => (
                        <div key={idx} className="p-2 control-atelier text-xs" style={{ backgroundColor: 'var(--bg-card)' }}>
                          <div className="font-semibold">
                            <span className="mono-tabular" style={{ color: 'var(--accent)' }}>{d.code}</span> — {d.meaning}
                          </div>
                          {d.context && (
                            <div className="text-[10px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {d.context}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {report.careSummary.labHighlights.length > 0 && (
                    <div className="space-y-1.5">
                      {report.careSummary.labHighlights.map((lab, idx) => (
                        <div key={idx} className="p-2 control-atelier text-xs" style={{ backgroundColor: 'var(--bg-card)' }}>
                          <div className="font-semibold">{lab.marker}</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{lab.summary}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="text-[10px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {report.careSummary.disclaimer}
                  </div>
                </div>
              )}

              {/* CLEAN FINDINGS LIST (NO CARD-IN-CARD CLUTTER) */}
              <div className="surface-subtle rounded-2xl divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
                {report.findings.map((f, idx) => (
                  <div key={idx} className="p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-xs leading-snug">{f.title}</span>
                      <span
                        className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0"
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
                    <div className="pt-0.5">
                      <StructuredText
                        text={f.detail}
                        compact
                        className="text-xs leading-relaxed"
                        dotColor={f.severity === 'high' ? 'var(--danger-fg)' : f.severity === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)'}
                      />
                    </div>
                    {f.excerpt && (
                      <p className="mono-tabular text-[11px] px-2.5 py-1 rounded-lg break-words mt-1" style={{ backgroundColor: 'var(--bg-card)' }} title={f.excerpt}>
                        {f.excerpt}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {report.suggestedReply && (
                <div className="p-3.5 control-atelier flex items-start justify-between gap-3" style={{ backgroundColor: 'var(--accent-soft)' }}>
                  <div className="min-w-0 space-y-1">
                    <div className="text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                      Recommended Action
                    </div>
                    <StructuredText
                      text={report.suggestedReply}
                      muted={false}
                      compact
                      className="text-xs leading-relaxed"
                      dotColor="var(--accent)"
                    />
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

      <QrScannerModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onInspectInCheck={(qrRes: QrInspectionResult) => {
          setPreviewOrig(null);
          setPreviewEnhanced(null);
          setUnshortenedNote(null);
          setInputText(qrRes.analysisInputText);
          setPreferredMode('scam');
          void executeAnalysis(qrRes.analysisInputText, 'scam', true, false);
          setActiveMobilePane('report');
        }}
        onToast={onToast}
      />
    </div>
  );
}
