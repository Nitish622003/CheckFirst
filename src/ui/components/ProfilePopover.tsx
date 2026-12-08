import { Palette, Settings } from 'lucide-react';
import type { UserSession } from '../../core/domain/types';

interface ProfilePopoverProps {
  open: boolean;
  user: UserSession | null;
  onClose: () => void;
  onOpenThemes?: () => void;
  onOpenSettings: () => void;
}

/**
 * Profile menu rendering as a bottom sheet on Android/mobile and dropdown popover on desktop.
 */
export function ProfilePopover({ open, user, onClose, onOpenThemes, onOpenSettings }: ProfilePopoverProps) {
  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-[75] sm:bg-transparent bg-black/45" onClick={onClose} aria-hidden="true" />
      <div className="fixed inset-0 z-[76] pointer-events-none flex items-end sm:items-start sm:justify-end p-0 sm:pt-[calc(3.8rem+env(safe-area-inset-top))] sm:pr-4 lg:pr-6">
        <div
          role="dialog"
          aria-label="Profile quick menu"
          className="pointer-events-auto w-full sm:w-64 card-atelier sheet-atelier rounded-t-3xl sm:rounded-2xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-3.5 shadow-2xl space-y-3"
          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
        >
          <div className="sm:hidden flex justify-center -mt-1 pb-1">
            <span className="w-10 h-1 rounded-full opacity-35" style={{ backgroundColor: 'var(--text-muted)' }} />
          </div>

          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-11 h-11 sm:w-10 sm:h-10 rounded-full flex items-center justify-center font-bold text-sm sm:text-xs shrink-0"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {user ? user.fullName.slice(0, 2).toUpperCase() : 'CF'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] sm:text-sm font-semibold truncate">{user ? user.fullName : 'Local Profile'}</div>
              <div className="text-xs sm:text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                {user ? user.email : 'Offline Device Vault'}
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            {onOpenThemes && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenThemes();
                }}
                className="tactile w-full py-2.5 sm:py-2 px-3 surface-subtle control-atelier rounded-xl text-[13px] sm:text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Palette className="w-4 h-4 sm:w-3.5 sm:h-3.5" style={{ color: 'var(--accent)' }} /> Appearance &amp; Theme
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="tactile w-full py-2.5 sm:py-2 px-3 control-atelier rounded-xl text-[13px] sm:text-xs font-semibold flex items-center justify-center gap-1.5"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Settings className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> Settings
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
