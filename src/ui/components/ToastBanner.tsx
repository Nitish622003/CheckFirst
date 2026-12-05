import { AlertTriangle, CheckCircle2, Palette, X } from 'lucide-react';
import type { ThemeId } from '../../core/domain/types';

export interface ToastItem {
  msg: string;
  undo?: () => Promise<void>;
  actionLabel?: string;
}

interface ToastBannerProps {
  toast: ToastItem | null;
  activeTheme: ThemeId;
  onDismiss: () => void;
}

function classifyToast(msg: string): 'theme' | 'warn' | 'success' {
  const lower = msg.toLowerCase();
  if (lower.startsWith('theme ') || lower.startsWith('theme:')) return 'theme';
  if (
    /fail|error|block|unavailable|could not|pause|clear|remov|disabled|disconnected/.test(lower)
  ) {
    return 'warn';
  }
  return 'success';
}

export function ToastBanner({ toast, activeTheme, onDismiss }: ToastBannerProps) {
  if (!toast) return null;

  const kind = classifyToast(toast.msg);
  const highContrast = activeTheme === 'clarity-max';

  const Icon = kind === 'theme' ? Palette : kind === 'warn' ? AlertTriangle : CheckCircle2;
  const iconColor =
    kind === 'theme'
      ? '#38BDF8'
      : kind === 'warn'
        ? '#FBBF24'
        : '#34D399';

  return (
    <div
      key={toast.msg}
      role="status"
      aria-live="polite"
      className="toast-enter fixed top-[calc(3.85rem+env(safe-area-inset-top))] left-1/2 -translate-x-1/2 lg:top-auto lg:bottom-6 lg:left-auto lg:right-6 lg:translate-x-0 z-[80] w-max max-w-[calc(100vw-2rem)] sm:max-w-md px-3.5 py-2.5 rounded-2xl flex items-center gap-2.5 text-xs font-medium leading-snug"
      style={{
        backgroundColor: highContrast ? '#000000' : 'rgba(15, 22, 36, 0.92)',
        color: '#F8FAFC',
        border: highContrast
          ? '2px solid #FFFFFF'
          : '1px solid rgba(255, 255, 255, 0.14)',
        backdropFilter: highContrast ? undefined : 'blur(20px) saturate(160%)',
        WebkitBackdropFilter: highContrast ? undefined : 'blur(20px) saturate(160%)',
        boxShadow: '0 14px 34px -10px rgba(0, 0, 0, 0.52), 0 4px 12px -4px rgba(0, 0, 0, 0.28)',
      }}
    >
      <Icon className="w-4 h-4 shrink-0" style={{ color: iconColor }} />
      <span className="line-clamp-3 break-words">{toast.msg}</span>

      {toast.undo && (
        <button
          type="button"
          onClick={() => {
            const fn = toast.undo;
            onDismiss();
            if (fn) void fn();
          }}
          className="tactile ml-1 px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0"
          style={{
            backgroundColor: 'rgba(56, 189, 248, 0.18)',
            color: '#7DD3FC',
          }}
        >
          {toast.actionLabel ?? 'Undo'}
        </button>
      )}

      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="tactile ml-0.5 w-5 h-5 rounded-full flex items-center justify-center shrink-0 opacity-70 hover:opacity-100"
        style={{ color: '#CBD5E1' }}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
