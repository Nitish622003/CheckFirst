import { triggerHaptic } from '../../platform/nativeShieldBridge';

interface NativeSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}

export function NativeSwitch({ checked, onChange, ariaLabel }: NativeSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => {
        triggerHaptic(8);
        onChange(!checked);
      }}
      className="tactile relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none cursor-pointer"
      style={{
        backgroundColor: checked ? 'var(--accent)' : 'var(--bg-card)',
        border: `1.5px solid ${checked ? 'var(--accent)' : 'var(--border-line)'}`,
      }}
    >
      <span
        className="inline-block h-4 w-4 rounded-full transition-transform duration-200 shadow-xs"
        style={{
          backgroundColor: checked ? 'var(--accent-ink)' : 'var(--text-muted)',
          transform: checked ? 'translateX(22px)' : 'translateX(3px)',
        }}
      />
    </button>
  );
}
