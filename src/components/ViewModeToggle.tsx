import { LayoutGrid, Table } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AppLanguage } from '../shared/payrollEngine';

export type ViewMode = 'table' | 'cards' | 'card';

interface ViewModeToggleProps {
  mode: ViewMode;
  onChange: (mode: ViewMode) => void;
  label?: string;
  language?: AppLanguage;
}

export default function ViewModeToggle({
  mode,
  onChange,
  label,
  language = 'en',
}: ViewModeToggleProps) {
  const isEn = language === 'en';
  return (
    <div
      role="group"
      aria-label={label || (isEn ? 'View mode' : 'দেখার ধরন')}
      className="inline-flex w-fit shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1"
    >
      {label && <span className="px-2 text-xs font-medium text-slate-600 whitespace-nowrap">{label}</span>}
      <button
        type="button"
        aria-pressed={mode === 'table'}
        onClick={() => onChange('table')}
        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
          mode === 'table'
            ? 'bg-white text-slate-900 shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
        title={isEn ? 'Table View' : 'টেবিল ভিউ'}
      >
        <Table className={`h-3.5 w-3.5 shrink-0 ${mode === 'table' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
        <span>{isEn ? 'Table' : 'টেবিল'}</span>
      </button>
      <button
        type="button"
        aria-pressed={mode === 'cards' || mode === 'card'}
        onClick={() => onChange('cards')}
        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
          mode === 'cards' || mode === 'card'
            ? 'bg-white text-slate-900 shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
        title={isEn ? 'Card View' : 'কার্ড ভিউ'}
      >
        <LayoutGrid className={`h-3.5 w-3.5 shrink-0 ${mode === 'cards' || mode === 'card' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
        <span>{isEn ? 'Cards' : 'কার্ড'}</span>
      </button>
    </div>
  );
}

export function useResponsiveViewMode(defaultMode: ViewMode = 'table') {
  const [viewMode, setViewMode] = useState<ViewMode>(defaultMode);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 768) {
        setViewMode('cards');
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return [viewMode, setViewMode] as const;
}
