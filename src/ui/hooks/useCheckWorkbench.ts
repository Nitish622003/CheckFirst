import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { safeUnshortenUrlViaEdge } from '../../adapters/cloud/edgeThreatClient';
import type {
  AnalysisReport,
  CheckKind,
  DeadlineRecord,
  DocumentRecord,
  MathLineItem,
} from '../../core/domain/types';
import { detectVaultAnomalies, type VaultAnomalyAlert } from '../../core/engines/anomalyEngine';
import { buildApkRiskReport, extractPermissionsFromApkBuffer } from '../../core/engines/apkInspector';
import {
  buildAutoDeadlines,
  buildAutoVaultDocument,
  hasMatchingDocument,
  shouldAutoFileAnalysis,
} from '../../core/engines/autoFilingEngine';
import type { QrInspectionResult } from '../../core/engines/qrGuard';
import { addUserTrustRule, type TrustRuleKind } from '../../core/engines/userTrustList';
import type { AppServices } from '../../core/ports/interfaces';
import { detectCurrencySymbol, newId, nowUtc, truncateAtWord } from '../../core/utils/ids';
import { triggerHaptic } from '../../platform/nativeShieldBridge';
import {
  speakTextAloud,
  startVoiceDictation,
  stopSpeakingAloud,
  type SpeechRecognitionController,
} from '../../platform/voiceBridge';

export interface UseCheckWorkbenchOptions {
  services: AppServices;
  documents: DocumentRecord[];
  deadlines: DeadlineRecord[];
  autoFileEnabled: boolean;
  initialText?: string;
  seedVersion?: number;
  gatekeeperUrl?: string | null;
  nativeApkReport?: AnalysisReport | null;
  sharedFile?: { id: number; file: File } | null;
  shortcutTrigger?: { id: number; tool: 'qr' | 'paste' } | null;
  shouldSwitchOnSeed?: boolean;
  onSwitchToReport?: () => void;
  onAnalysisReset?: () => void;
  onSavedToVault: () => Promise<void>;
  onSavedToRadar: () => Promise<void>;
  onHistoryAdded: () => Promise<void>;
  onToast: (msg: string, undoAction?: () => Promise<void>) => void;
}

/**
 * Shared stateful workbench powering both the desktop CheckTab and MobileCheckScreen
 * so analysis, OCR, APK inspection, voice dictation, auto-filing, Vault/Radar actions,
 * and bill-split math remain single-sourced across layouts.
 */
export function useCheckWorkbench({
  services,
  documents,
  deadlines,
  autoFileEnabled,
  initialText,
  seedVersion,
  gatekeeperUrl,
  nativeApkReport,
  sharedFile,
  shortcutTrigger,
  shouldSwitchOnSeed = false,
  onSwitchToReport,
  onAnalysisReset,
  onSavedToVault,
  onSavedToRadar,
  onHistoryAdded,
  onToast,
}: UseCheckWorkbenchOptions) {
  const [inputText, setInputText] = useState(initialText ?? '');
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
  const [qrOpen, setQrOpen] = useState(false);
  const [vaultAnomalies, setVaultAnomalies] = useState<VaultAnomalyAlert[]>([]);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);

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
    else onToast('Read-aloud unavailable on this device');
  }

  async function executeAnalysis(
    text: string,
    mode: 'auto' | CheckKind,
    saveLog = false,
    allowAutoFile = false,
    previewUrl?: string
  ) {
    if (!text.trim()) {
      onToast('Paste a message, bill, or upload a photo/PDF/.apk first.');
      return;
    }
    const neuralScore = await services.neural.scoreSemantics(text);
    const res = services.analyzer.analyze(text, mode === 'auto' ? undefined : mode, neuralScore);
    setReport(res);
    setEditableItems(res.mathSummary?.items ?? []);
    setSplitWays(1);
    onAnalysisReset?.();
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
            if (dl.deadlineType === 'trial' || dl.deadlineType === 'return' || dl.deadlineType === 'refill') {
              void services.notifier.scheduleLocalPreview(dl);
            }
          }
          if (newDeadlines.length > 0) await onSavedToRadar();
        }

        if (savedDocId || createdDeadlineIds.length > 0) {
          const parts: string[] = [];
          if (savedDocId) parts.push(`Saved to Vault (${decision.docType})`);
          if (createdDeadlineIds.length > 0) {
            parts.push(`${createdDeadlineIds.length} Radar date${createdDeadlineIds.length > 1 ? 's' : ''}`);
          }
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
      onSwitchToReport?.();
    }
  }, [nativeApkReport, onSwitchToReport]);

  useEffect(() => {
    if (initialText) {
      setInputText(initialText);
      setPreferredMode('auto');
      void executeAnalysis(initialText, 'auto', false);
      if (gatekeeperUrl || shouldSwitchOnSeed) {
        onSwitchToReport?.();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialText, gatekeeperUrl, seedVersion]);

  useEffect(() => {
    if (!shortcutTrigger) return;
    if (shortcutTrigger.tool === 'qr') {
      setQrOpen(true);
    } else if (shortcutTrigger.tool === 'paste') {
      void handlePasteClipboard();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortcutTrigger?.id]);

  useEffect(() => {
    if (!sharedFile) return;
    void processFile(sharedFile.file);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedFile?.id]);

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
      const summaryText = `APK File: ${file.name}\nDetected Permissions: ${parsed.permissions.join(', ') || 'None flagged'}`;
      setInputText(summaryText);
      setReport(apkReport);
      await services.vault.saveCheckHistory({
        id: apkReport.id,
        kind: 'scam',
        riskLevel: apkReport.riskLevel,
        score: apkReport.score,
        headline: apkReport.headline,
        summary: apkReport.summary,
        snippet: `APK Scan: ${file.name}`,
        fullText: summaryText,
        analyzedAtUtc: apkReport.analyzedAtUtc,
      });
      await onHistoryAdded();
      onSwitchToReport?.();
      onToast(`Inspected ${file.name} locally!`);
    } finally {
      setOcrProgress(null);
    }
  }

  async function handlePasteClipboard() {
    triggerHaptic(8);
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip?.trim()) {
        onToast('Clipboard is empty — copy an SMS, link, or bill first.');
        return;
      }
      setPreviewOrig(null);
      setPreviewEnhanced(null);
      setUnshortenedNote(null);
      setInputText(clip.trim());
      setPreferredMode('auto');
      await executeAnalysis(clip.trim(), 'auto', true, true);
      onSwitchToReport?.();
    } catch {
      onToast('Tap inside the text box and paste manually.');
    }
  }

  async function processFile(file: File) {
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
      onSwitchToReport?.();
      if (!autoFileEnabled) {
        onToast(`CV + OCR scanned ${file.name} (${Math.round(extracted.confidence * 100)}% confidence)`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not scan file.');
    } finally {
      setOcrProgress(null);
    }
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processFile(file);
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
        .find((s) => s.length >= 3) ?? 'Checked Item';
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

  function handleInspectQr(qrRes: QrInspectionResult) {
    setPreviewOrig(null);
    setPreviewEnhanced(null);
    setUnshortenedNote(null);
    setInputText(qrRes.analysisInputText);
    setPreferredMode('scam');
    void executeAnalysis(qrRes.analysisInputText, 'scam', true, false);
    onSwitchToReport?.();
  }

  async function handleTrustOrBlockTarget(rawTarget: string, kind: TrustRuleKind) {
    const res = addUserTrustRule(rawTarget, kind);
    if (!res.ok) {
      onToast('Could not parse domain or UPI ID for rule.');
      return;
    }
    onToast(kind === 'allow' ? `Trusted "${res.key}" in your allowlist.` : `Blocked "${res.key}" in Guard.`);
    if (inputText.trim()) {
      await executeAnalysis(inputText, preferredMode, false);
    }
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

  return {
    inputText,
    setInputText,
    preferredMode,
    setPreferredMode,
    report,
    setReport,
    ocrProgress,
    enhanceContrast,
    setEnhanceContrast,
    previewOrig,
    setPreviewOrig,
    previewEnhanced,
    setPreviewEnhanced,
    showEnhancedImg,
    setShowEnhancedImg,
    unshortenedNote,
    setUnshortenedNote,
    editableItems,
    setEditableItems,
    splitWays,
    setSplitWays,
    qrOpen,
    setQrOpen,
    vaultAnomalies,
    listening,
    speaking,
    handleVoiceToggle,
    handleSpeakVerdict,
    executeAnalysis,
    handlePasteClipboard,
    handleFileUpload,
    handleEdgeUnshorten,
    handleSaveToVault,
    handleTrackDeadlines,
    handleInspectQr,
    handleTrustOrBlockTarget,
    interactiveSubtotalMinor,
    interactiveTotalMinor,
    perPersonMinor,
    badgeColors,
  };
}
