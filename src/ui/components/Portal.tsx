import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const modalBackHandlers: Array<() => void> = [];
const countListeners = new Set<() => void>();

function notifyCount() {
  for (const fn of countListeners) fn();
}

export function subscribePortalCount(listener: () => void): () => void {
  countListeners.add(listener);
  return () => countListeners.delete(listener);
}

export function hasOpenPortal(): boolean {
  return modalBackHandlers.length > 0;
}

export function tryCloseTopPortal(): boolean {
  const top = modalBackHandlers[modalBackHandlers.length - 1];
  if (!top) return false;
  top();
  return true;
}

/**
 * Renders modals & bottom sheets directly inside document.body so parent CSS transforms,
 * overflow scroll containers, and header/nav z-index layers never clip or trap them.
 */
export function Portal({
  children,
  onClose,
}: {
  children: ReactNode;
  onClose?: () => void;
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const closeWrapper = () => {
      onCloseRef.current?.();
    };
    if (onCloseRef.current) {
      modalBackHandlers.push(closeWrapper);
      notifyCount();
    }
    return () => {
      const idx = modalBackHandlers.lastIndexOf(closeWrapper);
      if (idx >= 0) modalBackHandlers.splice(idx, 1);
      notifyCount();
    };
  }, []);

  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}
