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
      <div
        className="fixed inset-0 z-[75] sm:bg-transparent bg-black/45"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="fixed inset-0 z-[76] pointer-events-none flex items-end sm:items-start sm:justify-end p-0 sm:pt-[calc(3.8rem+env(safe-area-inset-top))] sm:pr-4 lg:pr-6">
        <div
          role="dialog"
          aria-label="Theme selector"
          className="pointer-events-auto w-full sm:w-72 max-h-[78dvh] overflow-y-auto overscroll-contain card-atelier sheet-atelier p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-3.5 shadow-2xl space-y-2.5"
          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
        >
          <div className="sm:hidden flex justify-center -mt-1 pb-1">
            <span className="w-10 h-1 rounded-full opacity-35" style={{ backgroundColor: 'var(--text-muted)' }} />
          </div>
          <div className="flex items-center justify-between px-1 pb-2 border-b" style={{ borderColor: 'var(--border-line)' }}>
            <span className="text-sm sm:text-xs font-bold flex items-center gap-1.5">
              <Palette className="w-4 h-4 sm:w-3.5 sm:h-3.5" style={{ color: 'var(--accent)' }} />
              Choose Theme
            </span>
            <span className="text-xs sm:text-[11px]" style={{ color: 'var(--text-muted)' }}>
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
                    <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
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
      </div>
    </>
  );
}
