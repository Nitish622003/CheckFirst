import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import type { EnsembleBreakdown, RiskLevel } from '../../core/domain/types';

interface EnsembleGaugeProps {
  ensemble: EnsembleBreakdown;
  riskLevel: RiskLevel;
}

export function EnsembleGauge({ ensemble, riskLevel }: EnsembleGaugeProps) {
  const numRef = useRef<HTMLSpanElement>(null);
  const circleRef = useRef<SVGCircleElement>(null);
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(4, Math.min(100, ensemble.finalScore));
  const targetOffset = circumference - (pct / 100) * circumference;

  const strokeColor =
    riskLevel === 'high' ? 'var(--danger-fg)' : riskLevel === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)';

  useEffect(() => {
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      if (numRef.current) numRef.current.textContent = String(ensemble.finalScore);
      return;
    }
    const obj = { val: 0 };
    const ctx = gsap.context(() => {
      gsap.to(obj, {
        val: ensemble.finalScore,
        duration: 0.55,
        ease: 'power3.out',
        onUpdate: () => {
          if (numRef.current) numRef.current.textContent = String(Math.round(obj.val));
        },
      });
      if (circleRef.current) {
        gsap.fromTo(
          circleRef.current,
          { strokeDashoffset: circumference },
          { strokeDashoffset: targetOffset, duration: 0.65, ease: 'power3.out' }
        );
      }
    });
    return () => ctx.revert();
  }, [ensemble.finalScore, circumference, targetOffset]);

  const signals = [
    { label: 'Rules', value: ensemble.deterministicScore },
    { label: 'ML (NB)', value: ensemble.mlScore },
    { label: ensemble.neuralActive ? 'Neural ONNX' : 'Neural (Off)', value: ensemble.neuralScore },
  ];

  return (
    <div
      className="p-3 control-atelier flex flex-col sm:flex-row items-center gap-3.5"
      style={{ backgroundColor: 'var(--bg-subtle)', border: 'var(--border-w) solid var(--border-line)' }}
    >
      <div className="relative w-[72px] h-[72px] shrink-0 flex items-center justify-center">
        <svg className="w-[72px] h-[72px] -rotate-90" viewBox="0 0 76 76">
          <circle cx="38" cy="38" r={radius} fill="none" stroke="var(--border-line)" strokeWidth="5.5" />
          <circle
            ref={circleRef}
            cx="38"
            cy="38"
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={targetOffset}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center tabular">
          <span ref={numRef} className="text-base font-bold leading-none">
            {ensemble.finalScore}
          </span>
          <span className="text-[9px] uppercase tracking-wider mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Risk
          </span>
        </div>
      </div>

      <div className="flex-1 w-full grid grid-cols-3 gap-2.5">
        {signals.map((sig) => (
          <div key={sig.label} className="space-y-1">
            <div className="flex items-center justify-between text-[11px] tabular">
              <span className="truncate" style={{ color: 'var(--text-muted)' }}>
                {sig.label}
              </span>
              <span className="mono-tabular font-semibold">{sig.value !== null ? `${sig.value}%` : '—'}</span>
            </div>
            <div className="h-1.5 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-line)' }}>
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${sig.value !== null ? Math.max(5, sig.value) : 0}%`,
                  backgroundColor: sig.value !== null ? strokeColor : 'transparent',
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
