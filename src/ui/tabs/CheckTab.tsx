import { useRef, useState } from 'react';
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
import { formatCheckKindLabel, formatFindingTag, formatMinorCurrency } from '../../core/utils/ids';
import { forwardSafeLinkToBrowser, triggerHaptic } from '../../platform/nativeShieldBridge';
import { isSpeechSynthesisSupported } from '../../platform/voiceBridge';
import { ConfirmClearButton } from '../components/ConfirmClearButton';
import { EnsembleGauge } from '../components/EnsembleGauge';
import { QrScannerModal } from '../components/QrScannerModal';
import { StructuredText } from '../components/StructuredText';
import { UpiPaymentCard } from '../components/UpiPaymentCard';
import { useCheckWorkbench } from '../hooks/useCheckWorkbench';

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
  seedVersion?: number;
  gatekeeperUrl?: string | null;
  nativeApkReport?: AnalysisReport | null;
  sharedFile?: { id: number; file: File } | null;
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
  seedVersion,
  gatekeeperUrl,
  nativeApkReport,
  sharedFile,
  mobilePane,
  onMobilePaneChange,
  shortcutTrigger,
  onSavedToVault,
  onSavedToRadar,
  onHistoryAdded,
  onClearHistory,
  onToast,
}: CheckTabProps) {
  const [internalMobilePane, setInternalMobilePane] = useState<'input' | 'report'>('input');
  const activeMobilePane = mobilePane ?? internalMobilePane;
  const setActiveMobilePane = onMobilePaneChange ?? setInternalMobilePane;
  const verdictRef = useRef<HTMLDivElement>(null);

  void neuralStatus;

  const {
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
    onSwitchToReport: () => setActiveMobilePane('report'),
    onSavedToVault,
    onSavedToRadar,
    onHistoryAdded,
    onToast,
  });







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
                <span className="text-xs font-semibold">Photo / PDF</span>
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
                <span className="text-xs font-semibold">Scan QR</span>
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
                <span className="text-xs font-semibold">Paste</span>
              </button>

              <label className="tactile flex flex-col items-center gap-1.5 cursor-pointer">
                <span
                  className="w-12 h-12 rounded-2xl flex items-center justify-center"
                  style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
                >
                  <FileWarning className="w-5 h-5" />
                </span>
                <span className="text-xs font-semibold">APK Scan</span>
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
                  <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>Check Type</div>
                  <div className="text-xs font-bold mt-0.5">{formatCheckKindLabel(report.kind)}</div>
                </div>
                <div className="px-3 py-2">
                  <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>Signals Found</div>
                  <div className="text-xs font-bold tabular mt-0.5">
                    {report.findings.length} {report.findings.length === 1 ? 'point' : 'points'}
                  </div>
                </div>
                <div className="px-3 py-2">
                  <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>Links / Dates</div>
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
                      <div className="flex flex-wrap gap-1.5 shrink-0">
                        {u.rootDomain && (u.scheme === 'http' || u.scheme === 'https' || u.scheme === 'upi') && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleTrustOrBlockTarget(u.rootDomain, 'allow')}
                              className="tactile pill-atelier px-2.5 py-1 text-[11px] font-semibold"
                              style={{ backgroundColor: 'var(--safe-bg)', color: 'var(--safe-fg)' }}
                            >
                              Trust
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleTrustOrBlockTarget(u.rootDomain, 'block')}
                              className="tactile pill-atelier px-2.5 py-1 text-[11px] font-semibold"
                              style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-fg)' }}
                            >
                              Block
                            </button>
                          </>
                        )}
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
                    <span className="text-xs font-semibold" style={{ color: 'var(--text-main)' }}>
                      Interactive bill split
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
                          <span className="tabular font-semibold shrink-0">
                            {formatMinorCurrency(it.totalMinor, report.mathSummary?.currency)}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}

                  <div className="pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-xs tabular" style={{ borderColor: 'var(--border-line)' }}>
                    <span>
                      Fair Total: <strong className="tabular text-sm">{formatMinorCurrency(interactiveTotalMinor, report.mathSummary.currency)}</strong>
                      {report.mathSummary.printedTotalMinor !== null && (
                        <span style={{ color: 'var(--text-muted)' }}>
                          {' '}
                          (Printed {formatMinorCurrency(report.mathSummary.printedTotalMinor, report.mathSummary.currency)})
                        </span>
                      )}
                    </span>
                    {splitWays > 1 && (
                      <span className="font-semibold tabular" style={{ color: 'var(--accent)' }}>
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
                    <span className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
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
                            <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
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

                  <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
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
                        className="text-[11px] font-medium px-2.5 py-0.5 rounded-full shrink-0"
                        style={{
                          backgroundColor:
                            f.severity === 'high' ? 'var(--danger-bg)' : f.severity === 'warn' ? 'var(--warn-bg)' : 'var(--safe-bg)',
                          color:
                            f.severity === 'high' ? 'var(--danger-fg)' : f.severity === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)',
                        }}
                      >
                        {formatFindingTag(f.tag)}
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
        onInspectInCheck={(qrRes: QrInspectionResult) => handleInspectQr(qrRes)}
        onToast={onToast}
      />
    </div>
  );
}
