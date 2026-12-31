import {useEffect, useRef} from 'react';

type EscapeEntry = {
  id: number;
  handler: () => void;
};

let nextEntryId = 1;
const escapeStack: EscapeEntry[] = [];
let listenerAttached = false;

function handleGlobalKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  const top = escapeStack[escapeStack.length - 1];
  if (!top) return;
  e.preventDefault();
  top.handler();
}

function syncGlobalListener() {
  if (typeof window === 'undefined') return;
  if (escapeStack.length > 0 && !listenerAttached) {
    window.addEventListener('keydown', handleGlobalKeyDown);
    listenerAttached = true;
  } else if (escapeStack.length === 0 && listenerAttached) {
    window.removeEventListener('keydown', handleGlobalKeyDown);
    listenerAttached = false;
  }
}

/**
 * Registers an Escape key listener on a LIFO stack so only the topmost open modal closes.
 */
export function useEscapeKey(enabled: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!enabled) return;
    const id = nextEntryId++;
    const entry: EscapeEntry = {
      id,
      handler: () => onCloseRef.current(),
    };
    escapeStack.push(entry);
    syncGlobalListener();

    return () => {
      const idx = escapeStack.findIndex((item) => item.id === id);
      if (idx !== -1) {
        escapeStack.splice(idx, 1);
      }
      syncGlobalListener();
    };
  }, [enabled]);
}
