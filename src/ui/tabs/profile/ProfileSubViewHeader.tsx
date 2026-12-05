import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { triggerHaptic } from '../../../platform/nativeShieldBridge';

interface ProfileSubViewHeaderProps {
  title: string;
  onBack: () => void;
  rightSlot?: ReactNode;
}

export function ProfileSubViewHeader({ title, onBack, rightSlot }: ProfileSubViewHeaderProps) {
  return (
    <div className="flex items-center justify-between gap-3">
      <button
        type="button"
        onClick={() => {
          triggerHaptic(6);
          onBack();
        }}
        className="tactile flex items-center gap-2 text-sm font-bold"
      >
        <span className="w-8 h-8 rounded-full surface-subtle flex items-center justify-center">
          <ArrowLeft className="w-4 h-4" />
        </span>
        <span>{title}</span>
      </button>
      {rightSlot}
    </div>
  );
}
