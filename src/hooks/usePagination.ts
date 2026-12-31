import {useCallback, useEffect, useMemo, useRef, useState, type RefObject} from 'react';
import {flushSync} from 'react-dom';

export type PageSizeOption = 25 | 50 | 100 | 'all';

export const PAGE_SIZE_OPTIONS: PageSizeOption[] = [25, 50, 100, 'all'];

export interface UsePaginationOptions {
  /** Default rows per page on mount (defaults to 25). */
  initialPageSize?: PageSizeOption;
  /** Change this serialized key (filters, search, month, tab) to reset to page 1. */
  resetKey?: string | number;
  /** Optional ref to a scrollable table wrapper; scrolls to top on page changes. */
  scrollContainerRef?: RefObject<HTMLElement | null>;
}

export interface UsePaginationResult<T> {
  page: number;
  pageSize: PageSizeOption;
  totalItems: number;
  totalPages: number;
  startIndex: number; // 0-based inclusive index in full list
  endIndex: number; // 0-based exclusive index in full list
  pagedItems: T[];
  isPrinting: boolean;
  setPage: (nextPage: number) => void;
  setPageSize: (nextSize: PageSizeOption) => void;
  resetPage: () => void;
}

export function usePagination<T>(
  items: T[],
  options: UsePaginationOptions = {}
): UsePaginationResult<T> {
  const {initialPageSize = 25, resetKey, scrollContainerRef} = options;

  const [page, setPageState] = useState<number>(1);
  const [pageSize, setPageSizeState] = useState<PageSizeOption>(initialPageSize);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);

  const prevResetKeyRef = useRef<string | number | undefined>(resetKey);

  // Reset to page 1 whenever filters/search/month/tab key changes
  useEffect(() => {
    if (resetKey === undefined) return;
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      setPageState(1);
    }
  }, [resetKey]);

  // Listen to browser print events so Print / Save PDF always outputs all rows
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleBeforePrint = () => {
      flushSync(() => {
        setIsPrinting(true);
      });
    };

    const handleAfterPrint = () => {
      setIsPrinting(false);
    };

    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);

    let mediaQuery: MediaQueryList | null = null;
    const handleMediaChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        flushSync(() => {
          setIsPrinting(true);
        });
      } else {
        setIsPrinting(false);
      }
    };

    if (typeof window.matchMedia === 'function') {
      mediaQuery = window.matchMedia('print');
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', handleMediaChange);
      }
    }

    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      if (mediaQuery && typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', handleMediaChange);
      }
    };
  }, []);

  const totalItems = items.length;
  const effectivePageSize = isPrinting || pageSize === 'all' ? Math.max(totalItems, 1) : pageSize;
  const totalPages =
    totalItems === 0 ? 1 : Math.max(1, Math.ceil(totalItems / effectivePageSize));

  // Clamp page safely if data shrinks (e.g. deletion/archiving on last page)
  const safePage = Math.min(Math.max(1, page), totalPages);

  useEffect(() => {
    if (page !== safePage) {
      setPageState(safePage);
    }
  }, [page, safePage]);

  const scrollToTop = useCallback(() => {
    const el = scrollContainerRef?.current;
    if (el && el.scrollTop > 0) {
      el.scrollTop = 0;
    }
  }, [scrollContainerRef]);

  const setPage = useCallback(
    (nextPage: number) => {
      const clamped = Math.min(Math.max(1, nextPage), totalPages);
      setPageState(clamped);
      scrollToTop();
    },
    [totalPages, scrollToTop]
  );

  const setPageSize = useCallback(
    (nextSize: PageSizeOption) => {
      setPageSizeState(nextSize);
      setPageState(1);
      scrollToTop();
    },
    [scrollToTop]
  );

  const resetPage = useCallback(() => {
    setPageState(1);
    scrollToTop();
  }, [scrollToTop]);

  const startIndex =
    totalItems === 0 || isPrinting || pageSize === 'all'
      ? 0
      : (safePage - 1) * pageSize;

  const endIndex =
    totalItems === 0
      ? 0
      : isPrinting || pageSize === 'all'
        ? totalItems
        : Math.min(totalItems, startIndex + pageSize);

  const pagedItems = useMemo(() => {
    if (isPrinting || pageSize === 'all') return items;
    return items.slice(startIndex, endIndex);
  }, [items, isPrinting, pageSize, startIndex, endIndex]);

  return {
    page: safePage,
    pageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
    pagedItems,
    isPrinting,
    setPage,
    setPageSize,
    resetPage,
  };
}
