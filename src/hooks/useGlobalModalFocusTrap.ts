import {useEffect} from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getTopmostModal(): HTMLElement | null {
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
  if (dialogs.length === 0) return null;
  for (let i = dialogs.length - 1; i >= 0; i--) {
    const el = dialogs[i];
    if (el.offsetParent !== null || el.getClientRects().length > 0) {
      return el;
    }
  }
  return null;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null || el.getClientRects().length > 0
  );
}

/**
 * Traps keyboard Tab / Shift+Tab navigation inside the topmost visible
 * aria-modal dialog so focus cannot escape behind overlays.
 */
export function useGlobalModalFocusTrap(): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const modal = getTopmostModal();
      if (!modal) return;

      const focusable = getFocusableElements(modal);
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const insideModal = active ? modal.contains(active) : false;

      if (event.shiftKey) {
        if (!insideModal || active === first) {
          event.preventDefault();
          last.focus();
        }
      } else {
        if (!insideModal || active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, []);
}
