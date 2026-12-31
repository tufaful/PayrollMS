import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';
import {PAGE_SIZE_OPTIONS, type PageSizeOption} from '../hooks/usePagination';

export interface TablePaginationProps {
  page: number;
  pageSize: PageSizeOption;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: PageSizeOption) => void;
  isEn: boolean;
  className?: string;
}

function getVisiblePageTokens(
  current: number,
  total: number
): Array<number | 'ellipsis-left' | 'ellipsis-right'> {
  if (total <= 7) {
    return Array.from({length: total}, (_, i) => i + 1);
  }
  const tokens: Array<number | 'ellipsis-left' | 'ellipsis-right'> = [1];
  const windowStart = Math.max(2, current - 1);
  const windowEnd = Math.min(total - 1, current + 1);

  if (windowStart > 2) tokens.push('ellipsis-left');
  for (let p = windowStart; p <= windowEnd; p += 1) {
    tokens.push(p);
  }
  if (windowEnd < total - 1) tokens.push('ellipsis-right');
  tokens.push(total);
  return tokens;
}

export default function TablePagination({
  page,
  pageSize,
  totalItems,
  totalPages,
  startIndex,
  endIndex,
  onPageChange,
  onPageSizeChange,
  isEn,
  className = '',
}: TablePaginationProps) {
  if (totalItems === 0) return null;

  const displayStart = startIndex + 1;
  const displayEnd = endIndex;
  const showNav = pageSize !== 'all' && totalPages > 1;
  const pageTokens = showNav ? getVisiblePageTokens(page, totalPages) : [];

  const handleSizeChange = (raw: string) => {
    if (raw === 'all') {
      onPageSizeChange('all');
      return;
    }
    const parsed = Number(raw);
    if (parsed === 25 || parsed === 50 || parsed === 100) {
      onPageSizeChange(parsed);
    }
  };

  return (
    <div
      className={`print:hidden mt-3 flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-4 ${className}`}
    >
      {/* Left: Range Summary + Page Size Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-start sm:gap-4">
        <p className="text-xs text-slate-600">
          {isEn ? (
            <>
              Showing{' '}
              <span className="font-mono-num font-semibold text-slate-900">
                {displayStart}–{displayEnd}
              </span>{' '}
              of{' '}
              <span className="font-mono-num font-semibold text-slate-900">
                {totalItems}
              </span>
            </>
          ) : (
            <>
              দেখানো হচ্ছে{' '}
              <span className="font-mono-num font-semibold text-slate-900">
                {displayStart}–{displayEnd}
              </span>{' '}
              (মোট{' '}
              <span className="font-mono-num font-semibold text-slate-900">
                {totalItems}
              </span>
              )
            </>
          )}
        </p>

        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
          <span className="whitespace-nowrap">
            {isEn ? 'Rows:' : 'প্রতি পেজে:'}
          </span>
          <select
            value={String(pageSize)}
            onChange={(e) => handleSizeChange(e.target.value)}
            aria-label={isEn ? 'Rows per page' : 'প্রতি পেজে সারি সংখ্যা'}
            className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
          >
            {PAGE_SIZE_OPTIONS.map((opt) => (
              <option key={String(opt)} value={String(opt)}>
                {opt === 'all' ? (isEn ? 'All' : 'সব') : String(opt)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Right: Navigation Controls */}
      {showNav && (
        <nav
          aria-label={isEn ? 'Table pagination' : 'টেবিল পেজিনেশন'}
          className="flex items-center justify-between gap-1.5 sm:justify-end"
        >
          {/* Mobile compact controls */}
          <div className="flex w-full items-center justify-between gap-2 sm:hidden">
            <button
              type="button"
              onClick={() => onPageChange(page - 1)}
              disabled={page <= 1}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
              {isEn ? 'Prev' : 'আগে'}
            </button>
            <span className="font-mono-num min-w-[68px] text-center text-xs font-semibold text-slate-700">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => onPageChange(page + 1)}
              disabled={page >= totalPages}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isEn ? 'Next' : 'পরে'}
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Desktop full page controls */}
          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              onClick={() => onPageChange(1)}
              disabled={page <= 1}
              title={isEn ? 'First page' : 'প্রথম পেজ'}
              aria-label={isEn ? 'First page' : 'প্রথম পেজ'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronsLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onPageChange(page - 1)}
              disabled={page <= 1}
              title={isEn ? 'Previous page' : 'আগের পেজ'}
              aria-label={isEn ? 'Previous page' : 'আগের পেজ'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            {pageTokens.map((token) =>
              typeof token === 'string' ? (
                <span
                  key={token}
                  className="inline-flex h-8 w-6 items-center justify-center text-xs text-slate-400"
                >
                  …
                </span>
              ) : (
                <button
                  key={token}
                  type="button"
                  onClick={() => onPageChange(token)}
                  aria-current={token === page ? 'page' : undefined}
                  className={`font-mono-num inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg border px-2 text-xs font-semibold transition-colors ${
                    token === page
                      ? 'border-teal-700 bg-teal-700 text-white shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-teal-200 hover:bg-teal-50 hover:text-teal-800'
                  }`}
                >
                  {token}
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => onPageChange(page + 1)}
              disabled={page >= totalPages}
              title={isEn ? 'Next page' : 'পরের পেজ'}
              aria-label={isEn ? 'Next page' : 'পরের পেজ'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onPageChange(totalPages)}
              disabled={page >= totalPages}
              title={isEn ? 'Last page' : 'শেষ পেজ'}
              aria-label={isEn ? 'Last page' : 'শেষ পেজ'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronsRight className="h-4 w-4" />
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}
