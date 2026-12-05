import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const modalBackHandlers: Array<() => void> = [];
const countListeners = new Set<() => void>();
let keydownBound = false;

function handlePortalKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  if (tryCloseTopPortal()) {
    event.preventDefault();
    event.stopPropagation();
  }
}

function syncEscapeListener() {
  if (typeof window === 'undefined') return;
  if (modalBackHandlers.length > 0 && !keydownBound) {
    window.addEventListener('keydown', handlePortalKeyDown);
    keydownBound = true;
  } else if (modalBackHandlers.length === 0 && keydownBound) {
    window.removeEventListener('keydown', handlePortalKeyDown);
    keydownBound = false;
  }
}

function notifyCount() {
  syncEscapeListener();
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
 * Supports top-most Escape dismissal and restores trigger focus on close.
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
    const previousFocus =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;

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

      if (previousFocus && typeof queueMicrotask === 'function') {
        queueMicrotask(() => {
          if (
            previousFocus.isConnected &&
            (!document.activeElement || document.activeElement === document.body)
          ) {
            previousFocus.focus({ preventScroll: true });
          }
        });
      }
    };
  }, []);

  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}
