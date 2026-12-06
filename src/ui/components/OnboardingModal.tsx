import { useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, Receipt, ShieldCheck, Sparkles, X } from 'lucide-react';
import { triggerHaptic } from '../../platform/nativeShieldBridge';
import { Portal } from './Portal';

const ONBOARDING_STORAGE_KEY = 'checkfirst_onboarding_done_v1';

export function hasCompletedOnboarding(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

export function markOnboardingCompleted(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

interface OnboardingModalProps {
  open: boolean;
  onClose: () => void;
  onTrySampleScan: () => void;
}

const SLIDES = [
  {
    icon: ShieldCheck,
    badge: 'Step 1 of 3',
    title: 'Check before you tap or pay',
    subtitle: 'Spot fake bank links, UPI collect traps, and malicious APKs in milliseconds.',
    points: [
      'Share text, photos, or PDFs directly from WhatsApp & Files',
      'Trust or block specific websites and UPI handles anytime',
    ],
  },
  {
    icon: Receipt,
    badge: 'Step 2 of 3',
    title: 'Catch bill overcharges & trial traps',
    subtitle: 'Audit restaurant math, decode fine print, and track cancellation cutoffs automatically.',
    points: [
      'Split itemized bills fairly and generate 1-tap dispute drafts',
      'Save receipts, warranties, and Rx schedules into Radar & Vault',
    ],
  },
  {
    icon: Clock,
    badge: 'Step 3 of 3',
    title: '100% private & on-device',
    subtitle: 'AI, OCR scanning, and DNS link filtering run locally without uploading your messages.',
    points: [
      'Lock your Vault with an App PIN + fingerprint or face unlock',
      'Export encrypted backups whenever you switch phones',
    ],
  },
] as const;

export function OnboardingModal({ open, onClose, onTrySampleScan }: OnboardingModalProps) {
  const [step, setStep] = useState(0);
  if (!open) return null;

  const slide = SLIDES[step] ?? SLIDES[0];
  const Icon = slide.icon;
  const isLast = step === SLIDES.length - 1;

  function handleDismiss() {
    markOnboardingCompleted();
    setStep(0);
    onClose();
  }

  return (
    <Portal onClose={handleDismiss}>
      <div
        className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center p-0 sm:p-4"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)' }}
      >
        <div className="absolute inset-0" onClick={handleDismiss} />
        <div
          className="relative z-10 w-full sm:max-w-md card-atelier sheet-atelier p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-5 shadow-2xl"
          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
        >
          <div className="sm:hidden flex justify-center -mt-1 pb-1">
            <span className="w-10 h-1 rounded-full opacity-35" style={{ backgroundColor: 'var(--text-muted)' }} />
          </div>

          <div className="flex items-center justify-between gap-2">
            <span
              className="pill-atelier px-2.5 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              {slide.badge}
            </span>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Skip intro"
              className="tactile p-2 rounded-full surface-subtle"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-3">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Icon className="w-6 h-6" />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-xl font-bold tracking-tight leading-snug">{slide.title}</h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {slide.subtitle}
              </p>
            </div>

            <div className="surface-subtle p-3.5 rounded-2xl space-y-2">
              {slide.points.map((pt) => (
                <div key={pt} className="flex items-start gap-2 text-xs leading-snug">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
                  <span>{pt}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-1.5">
              {SLIDES.map((s, idx) => (
                <button
                  key={s.badge}
                  type="button"
                  aria-label={`Go to slide ${idx + 1}`}
                  onClick={() => setStep(idx)}
                  className="h-2 rounded-full transition-all"
                  style={{
                    width: idx === step ? '20px' : '8px',
                    backgroundColor: idx === step ? 'var(--accent)' : 'var(--border-line)',
                  }}
                />
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDismiss}
                className="tactile px-3 py-2 rounded-xl text-xs font-semibold"
                style={{ color: 'var(--text-muted)' }}
              >
                Skip
              </button>
              {isLast ? (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(8);
                    markOnboardingCompleted();
                    setStep(0);
                    onTrySampleScan();
                    onClose();
                  }}
                  className="tactile px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  <Sparkles className="w-3.5 h-3.5" /> Try Sample Scan
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(6);
                    setStep((s) => Math.min(SLIDES.length - 1, s + 1));
                  }}
                  className="tactile px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  Next <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}
