import { Check, Palette } from 'lucide-react';
import type { ThemeId } from '../../core/domain/types';
import { THEME_CATALOG } from '../../themes/themes';

interface ThemePopoverProps {
  open: boolean;
  activeTheme: ThemeId;
  onSelectTheme: (theme: ThemeId) => Promise<void> | void;
  onClose: () => void;
}

export function ThemePopover({ open, activeTheme, onSelectTheme, onClose }: ThemePopoverProps) {
  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-[75]" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-label="Theme selector"
        className="fixed top-[calc(3.6rem+env(safe-area-inset-top))] right-3 lg:top-16 lg:right-6 z-[76] w-72 max-h-[75dvh] overflow-y-auto overscroll-contain card-atelier p-3.5 shadow-2xl space-y-2.5"
        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
      >
        <div className="flex items-center justify-between px-1 pb-1.5 border-b" style={{ borderColor: 'var(--border-line)' }}>
          <span className="text-xs font-bold flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            Choose Theme
          </span>
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {THEME_CATALOG.length} styles
          </span>
        </div>

        <div className="space-y-1">
          {THEME_CATALOG.map((t) => {
            const selected = activeTheme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  void onSelectTheme(t.id);
                  onClose();
                }}
                className="tactile w-full p-2.5 rounded-xl flex items-center justify-between gap-2.5 text-left"
                style={{
                  backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
                  border: `1px solid ${selected ? 'var(--accent)' : 'transparent'}`,
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="grid grid-cols-2 gap-0.5 shrink-0 p-0.5 rounded bg-black/10">
                    {t.swatches.map((hex, i) => (
                      <span key={i} className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: hex }} />
                    ))}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{t.name}</div>
                    <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {t.era}
                    </div>
                  </div>
                </div>
                {selected && <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
