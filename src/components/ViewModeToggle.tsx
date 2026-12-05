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
    <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-lg border border-slate-200">
      {label && <span className="text-xs font-medium text-slate-600 px-2">{label}</span>}
      <button
        type="button"
        onClick={() => onChange('table')}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
          mode === 'table'
            ? 'bg-white text-teal-700 shadow-sm border border-slate-200/80'
            : 'text-slate-600 hover:text-slate-900'
        }`}
        title={isEn ? 'Table View' : 'টেবিল ভিউ'}
      >
        <Table className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">{isEn ? 'Table' : 'টেবিল'}</span>
      </button>
      <button
        type="button"
        onClick={() => onChange('cards')}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
          mode === 'cards' || mode === 'card'
            ? 'bg-white text-teal-700 shadow-sm border border-slate-200/80'
            : 'text-slate-600 hover:text-slate-900'
        }`}
        title={isEn ? 'Card View' : 'কার্ড ভিউ'}
      >
        <LayoutGrid className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">{isEn ? 'Cards' : 'কার্ড'}</span>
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
