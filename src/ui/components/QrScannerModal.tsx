import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Copy,
  QrCode,
  ShieldAlert,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import {
  decodeQrFromFile,
  decodeQrFromImageSource,
  inspectDecodedQrPayload,
  type QrInspectionResult,
} from '../../core/engines/qrGuard';
import { ensureNativeCameraPermission } from '../../platform/nativeShieldBridge';
import { Portal } from './Portal';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onInspectInCheck: (result: QrInspectionResult) => void;
  onToast: (msg: string) => void;
}

export function QrScannerModal({ open, onClose, onInspectInCheck, onToast }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualText, setManualText] = useState('');
  const [inspection, setInspection] = useState<QrInspectionResult | null>(null);
  const [busyImage, setBusyImage] = useState(false);

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera API unavailable in this browser — upload a QR image or paste payload below.');
      return;
    }
    setCameraError(null);
    setInspection(null);
    try {
      const permitted = await ensureNativeCameraPermission();
      if (!permitted) {
        setCameraError('Camera permission denied on Android — upload a QR image below instead.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Camera access declined (${err.message}) — upload a QR image below instead.`
          : 'Unable to open camera — upload a QR image below instead.'
      );
      stopCamera();
    }
  }

  useEffect(() => {
    if (!open) {
      stopCamera();
      setInspection(null);
      setCameraError(null);
      return;
    }
    return () => {
      stopCamera();
    };
  }, [open]);

  useEffect(() => {
    if (!open || !cameraActive || inspection) return;
    let cancelled = false;

    const timer = window.setInterval(async () => {
      if (cancelled || !videoRef.current) return;
      const v = videoRef.current;
      if (v.readyState < 2 || v.videoWidth <= 0) return;
      try {
        const raw = await decodeQrFromImageSource(v, v.videoWidth, v.videoHeight);
        if (raw && !cancelled) {
          stopCamera();
          setInspection(inspectDecodedQrPayload(raw));
          onToast('QR decoded offline before opening.');
        }
      } catch {
        // Ignore single-frame decode misses
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, cameraActive, inspection, onToast]);

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyImage(true);
    stopCamera();
    try {
      const decoded = await decodeQrFromFile(file);
      if (!decoded) {
        onToast('No readable QR code found in image — try a clearer crop.');
        return;
      }
      setInspection(inspectDecodedQrPayload(decoded));
      onToast('QR image decoded cleanly offline!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to decode QR image.');
    } finally {
      setBusyImage(false);
    }
  }

  function handleInspectManual(payload: string) {
    if (!payload.trim()) {
      onToast('Paste or scan a QR payload first.');
      return;
    }
    stopCamera();
    setInspection(inspectDecodedQrPayload(payload));
  }

  if (!open) return null;

  const riskColors =
    inspection?.riskLevel === 'high'
      ? { bg: 'var(--danger-bg)', fg: 'var(--danger-fg)', border: 'var(--danger-border)' }
      : inspection?.riskLevel === 'warn'
        ? { bg: 'var(--warn-bg)', fg: 'var(--warn-fg)', border: 'var(--warn-border)' }
        : { bg: 'var(--safe-bg)', fg: 'var(--safe-fg)', border: 'var(--safe-border)' };

  return (
    <Portal
      onClose={() => {
        stopCamera();
        onClose();
      }}
    >
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center p-4"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.6)' }}
      >
        <div
          className="w-full max-w-lg surface-atelier max-h-[85dvh] flex flex-col overflow-hidden"
          style={{ backgroundColor: 'var(--bg-card)' }}
        >
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--border-line)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-5 h-5 shrink-0" style={{ color: 'var(--accent)' }} />
            <div className="min-w-0">
              <h2 className="display-serif text-lg leading-tight truncate">Live UPI &amp; URL QR Guard</h2>
              <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                Decodes camera or QR photos 100% on-device before payment/browser opens
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="tactile control-atelier p-1.5"
            aria-label="Close QR Guard"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3.5 text-sm">
          {!inspection ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => (cameraActive ? stopCamera() : void startCamera())}
                  className="tactile control-atelier px-3 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5"
                  style={{
                    backgroundColor: cameraActive ? 'var(--danger-bg)' : 'var(--accent)',
                    color: cameraActive ? 'var(--danger-fg)' : 'var(--accent-ink)',
                  }}
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  {cameraActive ? 'Stop Camera' : 'Start Live Camera'}
                </button>

                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busyImage}
                  className="tactile surface-subtle px-3 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                  {busyImage ? 'Decoding...' : 'Upload QR Photo'}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileSelect}
                  className="hidden"
                />
              </div>

              {cameraActive && (
                <div className="relative rounded-xl overflow-hidden border" style={{ borderColor: 'var(--accent)' }}>
                  <video ref={videoRef} playsInline muted className="w-full h-56 object-cover bg-black" />
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    <div className="w-40 h-40 border-2 rounded-xl border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
                  </div>
                  <div
                    className="px-3 py-1.5 text-[11px] font-medium text-center"
                    style={{ backgroundColor: 'var(--bg-subtle)' }}
                  >
                    Point rear camera at any UPI payment, Wi-Fi, or web QR code...
                  </div>
                </div>
              )}

              {cameraError && (
                <div
                  className="p-2.5 control-atelier text-xs flex items-start gap-2"
                  style={{ backgroundColor: 'var(--warn-bg)', color: 'var(--warn-fg)' }}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{cameraError}</span>
                </div>
              )}

              <div className="surface-subtle p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Or paste decoded QR / UPI payload</span>
                  <button
                    type="button"
                    onClick={() => {
                      const sample =
                        'upi://mandate?pa=refund-claim99@ybl&pn=Cashback%20Helpdesk&am=4999.00&tn=Verify%20KYC%20Refund';
                      setManualText(sample);
                      handleInspectManual(sample);
                    }}
                    className="tactile text-[11px] font-semibold px-2 py-0.5 pill-atelier"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    Test Trap Sample
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder="upi://pay?pa=... or https://... or WIFI:S:...;;"
                  className="w-full p-2 control-atelier mono-tabular text-xs"
                  style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
                />
                <button
                  onClick={() => handleInspectManual(manualText)}
                  className="tactile w-full py-2 control-atelier text-xs font-semibold"
                  style={{ backgroundColor: 'var(--bg-card)', border: 'var(--border-w) solid var(--border-line)' }}
                >
                  Inspect QR String
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div
                className="p-3.5 control-atelier space-y-1.5"
                style={{
                  backgroundColor: riskColors.bg,
                  color: riskColors.fg,
                  border: `1px solid ${riskColors.border}`,
                }}
              >
                <div className="flex items-center gap-2 font-semibold text-sm">
                  {inspection.riskLevel === 'low' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                  )}
                  <span>{inspection.headline}</span>
                </div>
                <p className="text-xs opacity-90">{inspection.summary}</p>
              </div>

              {inspection.upiDetails && (
                <div className="surface-subtle p-3 space-y-1.5 text-xs">
                  <div className="font-semibold uppercase tracking-wider text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    Decoded UPI Payment Details
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mono-tabular text-[11px]">
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>VPA: </span>
                      <strong>{inspection.upiDetails.payeeVpa}</strong>
                    </div>
                    {inspection.upiDetails.payeeName && (
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Payee: </span>
                        <strong>{inspection.upiDetails.payeeName}</strong>
                      </div>
                    )}
                    {inspection.upiDetails.amount && (
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Embedded Amt: </span>
                        <strong>₹{inspection.upiDetails.amount}</strong>
                      </div>
                    )}
                    {inspection.upiDetails.note && (
                      <div className="sm:col-span-2">
                        <span style={{ color: 'var(--text-muted)' }}>Note: </span>
                        <span>{inspection.upiDetails.note}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {inspection.wifiDetails && (
                <div className="surface-subtle p-3 flex items-center gap-2 text-xs">
                  <Wifi className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                  <span>
                    SSID <strong>{inspection.wifiDetails.ssid}</strong> · Security{' '}
                    <strong>{inspection.wifiDetails.encryption}</strong>
                  </span>
                </div>
              )}

              {inspection.warnings.length > 0 && (
                <div className="space-y-1.5">
                  {inspection.warnings.map((w, i) => (
                    <div
                      key={i}
                      className="surface-subtle px-3 py-2 text-xs flex items-start gap-2"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--warn-fg)' }} />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              <div
                className="p-2.5 control-atelier mono-tabular text-[11px] break-all max-h-24 overflow-y-auto"
                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
              >
                {inspection.rawPayload}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <button
                  onClick={() => {
                    onInspectInCheck(inspection);
                    onClose();
                  }}
                  className="sm:col-span-2 tactile control-atelier py-2.5 px-3 text-xs font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  Run Full 3-Layer Scan
                </button>
                <div className="grid grid-cols-2 sm:grid-cols-1 gap-2">
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(inspection.urlXRay?.cleanUrl ?? inspection.rawPayload);
                      onToast('Copied decoded payload!');
                    }}
                    className="tactile surface-subtle py-2 px-2.5 text-xs font-semibold flex items-center justify-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy
                  </button>
                  <button
                    onClick={() => setInspection(null)}
                    className="tactile surface-subtle py-2 px-2.5 text-xs font-semibold"
                  >
                    Scan Again
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      </div>
    </Portal>
  );
}
