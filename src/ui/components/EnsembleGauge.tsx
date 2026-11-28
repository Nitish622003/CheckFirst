import type { EnsembleBreakdown, RiskLevel } from '../../core/domain/types';

interface EnsembleGaugeProps {
  ensemble: EnsembleBreakdown;
  riskLevel: RiskLevel;
}

export function EnsembleGauge({ ensemble, riskLevel }: EnsembleGaugeProps) {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(4, Math.min(100, ensemble.finalScore));
  const offset = circumference - (pct / 100) * circumference;

  const strokeColor =
    riskLevel === 'high' ? 'var(--danger-fg)' : riskLevel === 'warn' ? 'var(--warn-fg)' : 'var(--safe-fg)';

  const signals = [
    { label: 'Deterministic Rules', value: ensemble.deterministicScore },
    { label: 'Statistical ML (NB)', value: ensemble.mlScore },
    {
      label: ensemble.neuralActive ? 'MiniLM Neural ONNX' : 'Neural ONNX (Optional)',
      value: ensemble.neuralScore,
    },
  ];

  return (
    <div
      className="p-3.5 control-atelier grid grid-cols-1 sm:grid-cols-12 gap-4 items-center"
      style={{ backgroundColor: 'var(--bg-subtle)', border: 'var(--border-w) solid var(--border-line)' }}
    >
      <div className="sm:col-span-4 flex items-center gap-3">
        <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
          <svg className="w-20 h-20 -rotate-90" viewBox="0 0 84 84">
            <circle
              cx="42"
              cy="42"
              r={radius}
              fill="none"
              stroke="var(--border-line)"
              strokeWidth="6"
            />
            <circle
              cx="42"
              cy="42"
              r={radius}
              fill="none"
              stroke={strokeColor}
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              style={{ transition: 'stroke-dashoffset 450ms cubic-bezier(0.16, 1, 0.3, 1)' }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center tabular">
            <span className="text-lg font-bold leading-none">{ensemble.finalScore}</span>
            <span className="text-[9px] uppercase tracking-wider mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Risk
            </span>
          </div>
        </div>
        <div className="sm:hidden">
          <div className="text-xs font-semibold">3-Layer Hybrid Score</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            ML tag: <span className="mono-tabular uppercase">{ensemble.mlLabel}</span>
          </div>
        </div>
      </div>

      <div className="sm:col-span-8 space-y-2">
        {signals.map((sig) => (
          <div key={sig.label} className="space-y-1">
            <div className="flex items-center justify-between text-[11px] tabular">
              <span style={{ color: 'var(--text-muted)' }}>{sig.label}</span>
              <span className="mono-tabular font-semibold">
                {sig.value !== null ? `${sig.value}%` : 'Standby'}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-line)' }}>
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${sig.value !== null ? Math.max(4, sig.value) : 0}%`,
                  backgroundColor: sig.value !== null ? strokeColor : 'transparent',
                }}
              />
            </div>
          </div>
        ))}
        {ensemble.neuralConcept && (
          <div className="text-[11px] pt-0.5" style={{ color: 'var(--text-muted)' }}>
            Neural readout: <span style={{ color: 'var(--text-main)' }}>{ensemble.neuralConcept}</span>
          </div>
        )}
      </div>
    </div>
  );
}
