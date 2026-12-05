import { Settings } from 'lucide-react';
import type { UserSession } from '../../core/domain/types';

interface ProfilePopoverProps {
  open: boolean;
  user: UserSession | null;
  onClose: () => void;
  onOpenSettings: () => void;
}

/**
 * Compact top-right profile card showing strictly profile name, email, and Settings navigation.
 */
export function ProfilePopover({ open, user, onClose, onOpenSettings }: ProfilePopoverProps) {
  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-[75]" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-label="Profile quick menu"
        className="fixed top-[calc(3.6rem+env(safe-area-inset-top))] right-3 lg:top-14 lg:right-6 z-[76] w-64 card-atelier rounded-2xl p-3.5 shadow-2xl space-y-3"
        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs shrink-0"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {user ? user.fullName.slice(0, 2).toUpperCase() : 'CF'}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold truncate">{user ? user.fullName : 'Local Profile'}</div>
            <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
              {user ? user.email : 'Offline Device Vault'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenSettings();
          }}
          className="tactile w-full py-2 px-3 control-atelier rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          <Settings className="w-3.5 h-3.5" /> Settings
        </button>
      </div>
    </>
  );
}
