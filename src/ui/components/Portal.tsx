import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface PortalEntry {
  close: () => void;
  getContainer: () => HTMLElement | null;
}

const modalStack: PortalEntry[] = [];
const countListeners = new Set<() => void>();
let keydownBound = false;

function getVisibleFocusable(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  const all = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return all.filter((el) => el.getAttribute('aria-hidden') !== 'true' && el.getClientRects().length > 0);
}

function handlePortalKeyDown(event: KeyboardEvent) {
  const top = modalStack[modalStack.length - 1];
  if (!top) return;

  if (event.key === 'Escape' && !event.defaultPrevented) {
    event.preventDefault();
    event.stopPropagation();
    top.close();
    return;
  }

  if (event.key === 'Tab') {
    const container = top.getContainer();
    if (!container) return;
    const focusables = getVisibleFocusable(container);
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (event.shiftKey) {
      if (!active || active === first || !container.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !container.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }
}

function syncEscapeListener() {
  if (typeof window === 'undefined') return;
  if (modalStack.length > 0 && !keydownBound) {
    window.addEventListener('keydown', handlePortalKeyDown);
    keydownBound = true;
  } else if (modalStack.length === 0 && keydownBound) {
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
  return modalStack.length > 0;
}

export function tryCloseTopPortal(): boolean {
  const top = modalStack[modalStack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

/**
 * Renders modals & bottom sheets directly inside document.body so parent CSS transforms,
 * overflow scroll containers, and header/nav z-index layers never clip or trap them.
 * Supports top-most Escape dismissal, Tab focus trapping, and restores trigger focus on close.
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
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previousFocus =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;

    const entry: PortalEntry = {
      close: () => onCloseRef.current?.(),
      getContainer: () => containerRef.current,
    };
    if (onCloseRef.current) {
      modalStack.push(entry);
      notifyCount();
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(() => {
          const container = containerRef.current;
          if (!container || container.contains(document.activeElement)) return;
          const focusables = getVisibleFocusable(container);
          const preferred =
            focusables.find((el) => el.hasAttribute('autofocus') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) ??
            focusables[0];
          preferred?.focus({ preventScroll: true });
        });
      }
    }
    return () => {
      const idx = modalStack.lastIndexOf(entry);
      if (idx >= 0) modalStack.splice(idx, 1);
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
  return createPortal(
    <div ref={containerRef} style={{ display: 'contents' }}>
      {children}
    </div>,
    document.body
  );
}
