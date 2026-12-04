import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { triggerHaptic } from '../../platform/nativeShieldBridge';

interface ConfirmClearButtonProps {
  label?: string;
  confirmLabel?: string;
  count?: number;
  disabled?: boolean;
  compact?: boolean;
  onConfirm: () => void | Promise<void>;
}

/**
 * Two-tap inline Clear All button with automatic 4-second timeout reset.
 * Avoids jarring native confirm() popups while preventing accidental single-tap wipes.
 */
export function ConfirmClearButton({
  label = 'Clear All',
  confirmLabel,
  count,
  disabled = false,
  compact = false,
  onConfirm,
}: ConfirmClearButtonProps) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);

  const idleText = typeof count === 'number' ? `${label} (${count})` : label;
  const armedText = confirmLabel ?? (typeof count === 'number' ? `Confirm (${count})?` : 'Confirm Clear?');

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        triggerHaptic(armed ? 10 : 6);
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        void onConfirm();
      }}
      className={`tactile pill-atelier font-semibold flex items-center gap-1 shrink-0 disabled:opacity-45 ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
      }`}
      style={{
        backgroundColor: armed ? 'var(--danger-fg)' : 'var(--danger-bg)',
        color: armed ? '#FFFFFF' : 'var(--danger-fg)',
        border: '1px solid var(--danger-border)',
      }}
    >
      <Trash2 className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
      <span>{armed ? armedText : idleText}</span>
    </button>
  );
}
