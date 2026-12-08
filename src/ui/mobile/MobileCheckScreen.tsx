import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Cpu,
  ExternalLink,
  FileUp,
  FileWarning,
  FolderPlus,
  HeartPulse,
  Link2,
  Mic,
  MicOff,
  QrCode,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { isEdgeUnshortenerConfigured } from '../../adapters/cloud/edgeThreatClient';
import type {
  AnalysisReport,
  CheckHistoryRecord,
  CheckKind,
  DeadlineRecord,
  DocumentRecord,
  NeuralStatus,
} from '../../core/domain/types';
import { buildBillDisputeDraft, buildBillSplitShareText, buildCareShareText } from '../../core/engines/actionDraftEngine';
import type { QrInspectionResult } from '../../core/engines/qrGuard';
import type { AppServices } from '../../core/ports/interfaces';
import { formatCheckKindLabel, formatFindingTag, formatMinorCurrency, formatShortDate } from '../../core/utils/ids';
import { forwardSafeLinkToBrowser, triggerHaptic } from '../../platform/nativeShieldBridge';
import { isSpeechSynthesisSupported } from '../../platform/voiceBridge';
import { ConfirmClearButton } from '../components/ConfirmClearButton';
import { EnsembleGauge } from '../components/EnsembleGauge';
import { QrScannerModal } from '../components/QrScannerModal';
import { StructuredText } from '../components/StructuredText';
import { UpiPaymentCard } from '../components/UpiPaymentCard';
import { useCheckWorkbench } from '../hooks/useCheckWorkbench';

const MOBILE_DEMOS: Array<{ id: string; label: string; kind: CheckKind; text: string }> = [
  {
    id: 'scam',
    label: 'Fake Bank SMS',
    kind: 'scam',
    text: 'URGENT: Your HDFC Bank account will be blocked in 2 hrs. Update your PAN & KYC at http://hdfc-kyc-verify.xyz/login?utm_source=sms or share OTP.',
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
    id: 'fine_print',
    label: 'Fine Print',
    kind: 'fine_print',
    text: '14-day free trial then ₹1,999/month. Membership will automatically renew for 12 months unless cancelled in writing 30 days prior. Non-refundable early termination fee applies.',
  },
  {
    id: 'care',
    label: 'Rx Care',
    kind: 'care',
    text: 'Rx: Tab Metformin 500mg BD PC\nTab Rosuvastatin 10mg HS\nLab: HbA1c 6.8%\nRefill course for 30 days',
  },
];

interface MobileCheckScreenProps {
  services: AppServices;
  neuralStatus: NeuralStatus;
  checkHistory: CheckHistoryRecord[];
  documents: DocumentRecord[];
  deadlines: DeadlineRecord[];
  autoFileEnabled: boolean;
  initialText?: string;
  seedVersion?: number;
  gatekeeperUrl?: string | null;
  nativeApkReport?: AnalysisReport | null;
  sharedFile?: { id: number; file: File } | null;
  pane: 'input' | 'report';
  onPaneChange: (pane: 'input' | 'report') => void;
  shortcutTrigger?: { id: number; tool: 'qr' | 'paste' } | null;
  onSavedToVault: () => Promise<void>;
  onSavedToRadar: () => Promise<void>;
  onHistoryAdded: () => Promise<void>;
  onClearHistory: () => Promise<void>;
  onToast: (msg: string, undoAction?: () => Promise<void>) => void;
}

export function MobileCheckScreen({
  services,
  neuralStatus,
  checkHistory,
  documents,
  deadlines,
  autoFileEnabled,
  initialText,
  seedVersion,
  gatekeeperUrl,
  nativeApkReport,
  sharedFile,
  pane,
  onPaneChange,
  shortcutTrigger,
  onSavedToVault,
  onSavedToRadar,
  onHistoryAdded,
  onClearHistory,
  onToast,
}: MobileCheckScreenProps) {
  const [expandedFindingIdx, setExpandedFindingIdx] = useState<number | null>(null);
  const [showReplyPreview, setShowReplyPreview] = useState(false);
  const [clipboardPeek, setClipboardPeek] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const apkInputRef = useRef<HTMLInputElement>(null);

  const {
    inputText,
    setInputText,
    preferredMode,
    setPreferredMode,
    report,
    ocrProgress,
    previewOrig,
    setPreviewOrig,
    unshortenedNote,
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
    interactiveTotalMinor,
    perPersonMinor,
    badgeColors,
  } = useCheckWorkbench({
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
    shouldSwitchOnSeed: pane === 'report',
    onSwitchToReport: () => onPaneChange('report'),
    onAnalysisReset: () => {
      setExpandedFindingIdx(null);
      setShowReplyPreview(false);
    },
    onSavedToVault,
    onSavedToRadar,
    onHistoryAdded,
    onToast,
  });

  useEffect(() => {
    let active = true;
    async function peekGrantedClipboard() {
      try {
        if (!navigator.permissions?.query || !navigator.clipboard?.readText) return;
        const status = await navigator.permissions.query({ name: 'clipboard-read' as PermissionName });
        if (status.state !== 'granted') return;
        const clip = (await navigator.clipboard.readText()).trim();
        if (!active || clip.length < 8 || clip === inputText.trim()) {
          if (active) setClipboardPeek(null);
          return;
        }
        setClipboardPeek(clip);
      } catch {
        // Ignore when browser restricts passive clipboard read
      }
    }
    void peekGrantedClipboard();
    const onFocus = () => void peekGrantedClipboard();
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
    };
  }, [inputText]);

  return (
    <div className="space-y-4 page-enter">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.pdf,.txt,.eml,.apk,application/vnd.android.package-archive"
        onChange={handleFileUpload}
        className="hidden"
      />
      <input
        ref={apkInputRef}
        type="file"
        accept=".apk,application/vnd.android.package-archive"
        onChange={handleFileUpload}
        className="hidden"
      />

      {gatekeeperUrl && (
        <div
          className="card-atelier p-3.5 flex items-center justify-between gap-2.5"
          style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }}
        >
          <div className="min-w-0">
            <div className="text-xs font-bold">Blocked External Link</div>
            <div className="text-[11px] truncate opacity-85">{gatekeeperUrl}</div>
          </div>
          <button
            type="button"
            onClick={() => void forwardSafeLinkToBrowser(gatekeeperUrl)}
            className="tactile control-atelier px-3 py-1.5 text-xs font-semibold shrink-0 flex items-center gap-1"
            style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
          >
            Open <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      )}

      {pane === 'input' || !report ? (
        <>
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div>
              <h1 className="text-xl font-bold tracking-tight leading-tight">Check before you act</h1>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>Paste text, links, bills, or scan QR</p>
            </div>
            <span
              className="pill-atelier px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 shrink-0"
              style={
                neuralStatus.state === 'ready'
                  ? { backgroundColor: 'var(--safe-bg)', color: 'var(--safe-fg)' }
                  : neuralStatus.state === 'error'
                    ? { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }
                    : { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }
              }
            >
              <Cpu className="w-3 h-3" />
              {neuralStatus.state === 'ready'
                ? 'Smart AI'
                : neuralStatus.state === 'error'
                  ? 'Fast Rules'
                  : `AI ${neuralStatus.progressPct || 15}%`}
            </span>
          </div>

          {/* 4 AIRY QUICK ACTIONS */}
          <div className="grid grid-cols-4 gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                fileInputRef.current?.click();
              }}
              className="tactile flex flex-col items-center gap-1.5"
            >
              <span
                className="w-full h-14 rounded-2xl surface-subtle flex items-center justify-center"
                style={{ color: 'var(--accent)' }}
              >
                <FileUp className="w-5 h-5" />
              </span>
              <span className="text-xs font-medium">Photo / PDF</span>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                setQrOpen(true);
              }}
              className="tactile flex flex-col items-center gap-1.5"
            >
              <span
                className="w-full h-14 rounded-2xl surface-subtle flex items-center justify-center"
                style={{ color: 'var(--accent)' }}
              >
                <QrCode className="w-5 h-5" />
              </span>
              <span className="text-xs font-medium">QR Scan</span>
            </button>

            <button
              type="button"
              onClick={() => void handlePasteClipboard()}
              className="tactile flex flex-col items-center gap-1.5"
            >
              <span
                className="w-full h-14 rounded-2xl surface-subtle flex items-center justify-center"
                style={{ color: 'var(--accent)' }}
              >
                <ClipboardPaste className="w-5 h-5" />
              </span>
              <span className="text-xs font-medium">Paste Clip</span>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                apkInputRef.current?.click();
              }}
              className="tactile flex flex-col items-center gap-1.5"
            >
              <span
                className="w-full h-14 rounded-2xl flex items-center justify-center"
                style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
              >
                <FileWarning className="w-5 h-5" />
              </span>
              <span className="text-xs font-medium">.APK Guard</span>
            </button>
          </div>

          {clipboardPeek && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(8);
                setInputText(clipboardPeek);
                setClipboardPeek(null);
                void executeAnalysis(clipboardPeek, preferredMode, true, true);
                onPaneChange('report');
              }}
              className="tactile w-full card-atelier rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-left"
              style={{ backgroundColor: 'var(--accent-soft)' }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <ClipboardPaste className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <span className="text-xs font-medium truncate" style={{ color: 'var(--text-main)' }}>
                  Check copied snippet: {clipboardPeek.slice(0, 56)}
                </span>
              </div>
              <span className="text-[11px] font-bold shrink-0" style={{ color: 'var(--accent)' }}>
                Analyze
              </span>
            </button>
          )}

          {ocrProgress && (
            <div className="surface-subtle p-3 rounded-2xl space-y-1.5">
              <div className="flex justify-between text-xs font-medium">
                <span>{ocrProgress.label}</span>
                <span className="tabular">{ocrProgress.pct}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-line)' }}>
                <div className="h-full transition-all" style={{ width: `${ocrProgress.pct}%`, backgroundColor: 'var(--accent)' }} />
              </div>
            </div>
          )}

          {/* CLEAN COMPOSER CARD */}
          <div className="card-atelier rounded-2xl p-3.5 space-y-3">
            <div className="grid grid-cols-5 gap-1 p-1 surface-subtle rounded-xl">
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
                    triggerHaptic(5);
                    setPreferredMode(m.id);
                  }}
                  className="py-2 rounded-lg text-xs font-semibold text-center"
                  style={{
                    backgroundColor: preferredMode === m.id ? 'var(--bg-card)' : 'transparent',
                    color: preferredMode === m.id ? 'var(--text-main)' : 'var(--text-muted)',
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <textarea
                rows={5}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Paste SMS, UPI/web link, bill items, lease, or Rx..."
                className="w-full p-3 pr-16 surface-subtle rounded-xl text-sm outline-none resize-none leading-relaxed"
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
                  }}
                  aria-label="Clear text"
                  className="tactile absolute top-2.5 right-2.5 w-6 h-6 rounded-full flex items-center justify-center"
                  style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {previewOrig && (
              <img
                src={previewOrig}
                alt="Scanned preview"
                className="w-full max-h-32 object-contain rounded-xl bg-black/5"
              />
            )}

            <button
              type="button"
              onClick={() => {
                triggerHaptic(8);
                void executeAnalysis(inputText, preferredMode, true, true);
                if (inputText.trim()) onPaneChange('report');
              }}
              className="tactile w-full h-12 rounded-2xl text-[15px] font-semibold flex items-center justify-center gap-2"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Sparkles className="w-4 h-4" /> Scan Now
            </button>
          </div>

          {/* SLIM SAMPLE CHIPS ROW */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            <span className="text-[11px] font-semibold shrink-0" style={{ color: 'var(--text-muted)' }}>
              Samples:
            </span>
            {MOBILE_DEMOS.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  triggerHaptic(6);
                  setInputText(d.text);
                  setPreferredMode(d.kind);
                  void executeAnalysis(d.text, d.kind, true, false);
                  onPaneChange('report');
                }}
                className="tactile pill-atelier px-3 py-1.5 text-xs font-medium shrink-0 surface-subtle"
              >
                {d.label}
              </button>
            ))}
          </div>

          {/* MINIMAL RECENT LIST */}
          {checkHistory.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Recent Checks
                </span>
                <ConfirmClearButton compact label="Clear All" onConfirm={onClearHistory} />
              </div>
              <div className="card-atelier rounded-2xl divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
                {checkHistory.slice(0, 3).map((h) => {
                  const dotColor =
                    h.riskLevel === 'high'
                      ? 'var(--danger-fg)'
                      : h.riskLevel === 'warn'
                        ? 'var(--warn-fg)'
                        : 'var(--safe-fg)';
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        const txt = h.fullText || h.snippet;
                        setInputText(txt);
                        void executeAnalysis(txt, h.kind, false);
                        onPaneChange('report');
                      }}
                      className="tactile w-full px-4 py-3.5 flex items-start justify-between gap-3 text-left"
                    >
                      <span className="w-2 h-2 rounded-full shrink-0 mt-1.5" style={{ backgroundColor: dotColor }} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-semibold leading-snug line-clamp-1">{h.headline}</div>
                        <div className="text-[13px] line-clamp-1 mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          {formatCheckKindLabel(h.kind)} · {formatShortDate(h.analyzedAtUtc)} · {h.snippet}
                        </div>
                      </div>
                      <span className="tabular text-xs font-bold shrink-0 pt-0.5" style={{ color: dotColor }}>
                        {h.score}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* MATERIAL 3 QUICK QR SCAN FAB */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setQrOpen(true);
            }}
            aria-label="Open QR scanner"
            className="tactile m3-fab fixed right-4 bottom-[calc(4.85rem+env(safe-area-inset-bottom))] z-20 lg:hidden h-14 px-5 rounded-2xl flex items-center gap-2 text-sm font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <QrCode className="w-5 h-5" />
            <span>Scan QR</span>
          </button>
        </>
      ) : (
        /* VERDICT VIEW — SCANNABLE, ZERO ESSAY BLOAT */
        <div className="space-y-3.5 page-enter">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                onPaneChange('input');
              }}
              className="tactile pill-atelier surface-subtle px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> New Check
            </button>

            <div className="flex items-center gap-1.5">
              {isSpeechSynthesisSupported() && (
                <button
                  type="button"
                  onClick={handleSpeakVerdict}
                  aria-label={speaking ? 'Stop reading aloud' : 'Read verdict aloud'}
                  className="tactile pill-atelier surface-subtle px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1"
                >
                  {speaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />}
                  <span>{speaking ? 'Stop' : 'Listen'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSaveToVault()}
                className="tactile pill-atelier surface-subtle px-3 py-1.5 text-xs font-semibold flex items-center gap-1"
              >
                <FolderPlus className="w-3.5 h-3.5" /> Save
              </button>
              {report.deadlineHints.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleTrackDeadlines()}
                  className="tactile pill-atelier px-3 py-1.5 text-xs font-semibold flex items-center gap-1"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  <CalendarPlus className="w-3.5 h-3.5" /> Radar ({report.deadlineHints.length})
                </button>
              )}
            </div>
          </div>

          {/* CLEAN HERO VERDICT */}
          <div className="card-atelier rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span
                className="pill-atelier px-2.5 py-1 text-[11px] font-bold flex items-center gap-1.5"
                style={{
                  backgroundColor: badgeColors.bg,
                  color: badgeColors.fg,
                  border: `1px solid ${badgeColors.border}`,
                }}
              >
                {report.riskLevel === 'low' ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                {report.riskLevel === 'high' ? 'High Risk' : report.riskLevel === 'warn' ? 'Review' : 'Looks Safe'}
              </span>
              <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                {formatCheckKindLabel(report.kind)}
              </span>
            </div>

            <h2 className="display-serif text-2xl leading-snug">{report.headline}</h2>
            <div className="surface-subtle p-3 rounded-xl">
              <StructuredText text={report.summary} compact className="text-xs leading-relaxed" dotColor={badgeColors.fg} />
            </div>
            <EnsembleGauge ensemble={report.ensemble} riskLevel={report.riskLevel} />
          </div>

          {vaultAnomalies.length > 0 && (
            <div className="space-y-2">
              {vaultAnomalies.map((al) => (
                <div
                  key={al.id}
                  className="p-3 rounded-2xl flex items-center gap-2.5 text-xs"
                  style={{
                    backgroundColor: al.severity === 'high' ? 'var(--danger-bg)' : 'var(--warn-bg)',
                    color: al.severity === 'high' ? 'var(--danger-fg)' : 'var(--warn-fg)',
                  }}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-bold leading-snug">{al.title}</div>
                    <div className="text-[11px] opacity-90 leading-snug">{al.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {report.upiSummary && <UpiPaymentCard upi={report.upiSummary} />}

          {report.urlXRay.length > 0 && (
            <div className="card-atelier rounded-2xl divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
              {report.urlXRay.map((u, i) => (
                <div key={i} className="p-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="mono-tabular text-xs font-bold flex items-center gap-1.5 break-all">
                      <Link2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                      <span>{u.subdomain ? `${u.subdomain}.${u.rootDomain}` : u.rootDomain}</span>
                    </div>
                    <div className="text-[11px] mt-0.5 leading-snug" style={{ color: 'var(--text-muted)' }}>
                      {u.reasons[0]}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 shrink-0">
                    {u.rootDomain && (u.scheme === 'http' || u.scheme === 'https' || u.scheme === 'upi') && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleTrustOrBlockTarget(u.rootDomain, 'allow')}
                          className="pill-atelier px-2 py-1 text-[11px] font-semibold"
                          style={{ backgroundColor: 'var(--safe-bg)', color: 'var(--safe-fg)' }}
                        >
                          Trust
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTrustOrBlockTarget(u.rootDomain, 'block')}
                          className="pill-atelier px-2 py-1 text-[11px] font-semibold"
                          style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
                        >
                          Block
                        </button>
                      </>
                    )}
                    {u.isShortener && (
                      <button
                        type="button"
                        onClick={() =>
                          isEdgeUnshortenerConfigured()
                            ? void handleEdgeUnshorten(u.rawUrl)
                            : onToast('Deploy edge-api worker for remote unshorten.')
                        }
                        className="pill-atelier px-2.5 py-1 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }}
                      >
                        Unshorten
                      </button>
                    )}
                    {u.strippedTrackers.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(u.cleanUrl);
                          onToast('Clean URL copied.');
                        }}
                        className="pill-atelier px-2.5 py-1 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        Clean Link
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {unshortenedNote && (
                <div className="px-3 py-2 text-[11px] mono-tabular" style={{ color: 'var(--accent)' }}>
                  {unshortenedNote}
                </div>
              )}
            </div>
          )}

          {report.mathSummary && (
            <div className="card-atelier rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold">Bill Split &amp; Audit</span>
                <div className="flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setSplitWays(n)}
                      className="px-2 py-0.5 rounded-lg text-[11px] font-semibold"
                      style={{
                        backgroundColor: splitWays === n ? 'var(--accent)' : 'var(--bg-subtle)',
                        color: splitWays === n ? 'var(--accent-ink)' : 'var(--text-main)',
                      }}
                    >
                      {n}x
                    </button>
                  ))}
                </div>
              </div>

              {editableItems.length > 0 && (
                <div className="divide-y max-h-44 overflow-y-auto" style={{ borderColor: 'var(--border-line)' }}>
                  {editableItems.map((it) => (
                    <label
                      key={it.id}
                      className={`py-2 flex items-center justify-between gap-2 text-xs cursor-pointer ${!it.included ? 'opacity-45 line-through' : ''}`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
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
                      </span>
                      <span className="tabular font-semibold shrink-0">
                        {formatMinorCurrency(it.totalMinor, report.mathSummary?.currency)}
                      </span>
                    </label>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t flex items-center justify-between text-xs tabular" style={{ borderColor: 'var(--border-line)' }}>
                <span>
                  Fair Total: <strong className="tabular text-sm">{formatMinorCurrency(interactiveTotalMinor, report.mathSummary.currency)}</strong>
                </span>
                {splitWays > 1 && (
                  <strong className="tabular" style={{ color: 'var(--accent)' }}>
                    {formatMinorCurrency(perPersonMinor, report.mathSummary.currency)} / person
                  </strong>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const txt = buildBillSplitShareText({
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
                        await navigator.share({ title: 'Bill Split', text: txt });
                        return;
                      } catch {
                        // Fall through
                      }
                    }
                    navigator.clipboard?.writeText(txt);
                    onToast('Split summary copied.');
                  }}
                  className="tactile surface-subtle py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Share2 className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} /> Share Split
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(
                      buildBillDisputeDraft({
                        report,
                        items: editableItems,
                        fairTotalMinor: interactiveTotalMinor,
                        merchantHint: inputText.split(/\r?\n/)[0],
                      })
                    );
                    onToast('Dispute draft copied.');
                  }}
                  className="tactile py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <Copy className="w-3.5 h-3.5" /> Dispute Draft
                </button>
              </div>
            </div>
          )}

          {report.careSummary && (
            <div className="card-atelier rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--accent)' }}>
                  <HeartPulse className="w-4 h-4" />
                  {report.careSummary.documentRole === 'lab_report' ? 'Lab Marker Guide' : 'Dosage Decoder'}
                </div>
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
              {report.careSummary.decodedInstructions.map((d, i) => (
                <div key={i} className="surface-subtle px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2">
                  <strong className="mono-tabular" style={{ color: 'var(--accent)' }}>{d.code}</strong>
                  <span className="text-right">{d.meaning}</span>
                </div>
              ))}
              {report.careSummary.labHighlights.map((l, i) => (
                <div key={i} className="surface-subtle px-3 py-2 rounded-xl text-xs">
                  <div className="font-semibold">{l.marker}</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{l.summary}</div>
                </div>
              ))}
            </div>
          )}

          {/* TAP-TO-EXPAND FINDINGS LIST (ZERO WALL OF TEXT) */}
          <div className="card-atelier rounded-2xl divide-y overflow-hidden" style={{ borderColor: 'var(--border-line)' }}>
            {report.findings.map((f, idx) => {
              const open = expandedFindingIdx === idx;
              const dotColor =
                f.severity === 'high' ? 'var(--danger-fg)' : f.severity === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)';
              return (
                <div key={idx} className="px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => setExpandedFindingIdx(open ? null : idx)}
                    className="w-full flex items-center justify-between gap-2 text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: dotColor }} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{f.title}</div>
                        <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                          {formatFindingTag(f.tag)}
                        </div>
                      </div>
                    </div>
                    {open ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                  </button>
                  {open && (
                    <div className="pt-2 pl-4 space-y-1.5 text-xs">
                      <StructuredText text={f.detail} compact className="text-xs leading-relaxed" dotColor={dotColor} />
                      {f.excerpt && (
                        <div className="mono-tabular text-[11px] surface-subtle px-2.5 py-1.5 rounded-lg break-words">
                          {f.excerpt}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {report.suggestedReply && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(report.suggestedReply ?? '');
                    onToast('Recommended reply copied.');
                  }}
                  className="tactile py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <Copy className="w-3.5 h-3.5" /> Copy Next Step
                </button>
                <button
                  type="button"
                  onClick={() => setShowReplyPreview((v) => !v)}
                  className="tactile surface-subtle py-2.5 rounded-xl text-xs font-semibold"
                >
                  {showReplyPreview ? 'Hide Draft' : 'View Draft'}
                </button>
              </div>
              {showReplyPreview && (
                <div className="surface-subtle p-3 rounded-xl text-xs">
                  <StructuredText text={report.suggestedReply} muted={false} compact className="text-xs leading-relaxed" />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <QrScannerModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onInspectInCheck={(qrRes: QrInspectionResult) => handleInspectQr(qrRes)}
        onToast={onToast}
      />
    </div>
  );
}
