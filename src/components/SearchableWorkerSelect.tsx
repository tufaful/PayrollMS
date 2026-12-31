import {Check, ChevronDown, Search, X} from 'lucide-react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type {AppLanguage, Employee} from '../shared/payrollEngine';

interface SearchableWorkerSelectProps {
  employees: Employee[];
  value: string;
  onChange: (employeeId: string) => void;
  language?: AppLanguage;
  disabled?: boolean;
  placeholder?: string;
  emptyLabel?: string;
  searchPlaceholder?: string;
  allowEmpty?: boolean;
  emptyOptionLabel?: string;
  compact?: boolean;
  className?: string;
  menuAlign?: 'left' | 'right';
  ariaLabel?: string;
}

export default function SearchableWorkerSelect({
  employees,
  value,
  onChange,
  language = 'en',
  disabled = false,
  placeholder,
  emptyLabel,
  searchPlaceholder,
  allowEmpty = false,
  emptyOptionLabel,
  compact = false,
  className = '',
  menuAlign = 'left',
  ariaLabel,
}: SearchableWorkerSelectProps) {
  const isEn = language === 'en';
  const resolvedPlaceholder = placeholder ?? (isEn ? 'Select Employee' : 'শ্রমিক নির্বাচন করুন');
  const resolvedEmptyLabel = emptyLabel ?? (isEn ? 'No employees found' : 'কোনো কর্মী পাওয়া যায়নি');
  const resolvedEmptyOptionLabel =
    emptyOptionLabel ?? (isEn ? 'None / Unassigned' : 'নির্ধারিত নয়');
  const resolvedSearchPlaceholder =
    searchPlaceholder ??
    (isEn
      ? 'ID, Punch Card, Name, Department or Designation...'
      : 'আইডি, পাঞ্চ কার্ড, নাম, ডিপার্টমেন্ট বা পদবি...');
  const resolvedAriaLabel = ariaLabel ?? (isEn ? 'Select Employee' : 'শ্রমিক নির্বাচন করুন');
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();

  const isDisabled = disabled || (!allowEmpty && employees.length === 0);

  const selectedEmployee = useMemo(
    () => employees.find((emp) => emp.employeeId === value) || null,
    [employees, value]
  );

  const filteredEmployees = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return employees;
    return employees.filter((emp) => {
      const id = emp.employeeId.toLowerCase();
      const punch = (emp.punchCardId || '').toLowerCase();
      const name = emp.name.toLowerCase();
      const dept = (emp.department || '').toLowerCase();
      const desg = (emp.designation || '').toLowerCase();
      return (
        id.includes(query) ||
        punch.includes(query) ||
        name.includes(query) ||
        dept.includes(query) ||
        desg.includes(query)
      );
    });
  }, [employees, search]);

  const showEmptyOption =
    allowEmpty &&
    (!search.trim() ||
      resolvedEmptyOptionLabel.toLowerCase().includes(search.trim().toLowerCase()));
  const emptyOffset = showEmptyOption ? 1 : 0;
  const totalNavOptions = emptyOffset + filteredEmployees.length;

  useEffect(() => {
    if (!isOpen) return;
    if (search.trim()) {
      setHighlightedIndex(0);
      return;
    }
    const selectedIdx = filteredEmployees.findIndex((emp) => emp.employeeId === value);
    if (selectedIdx >= 0) {
      setHighlightedIndex(emptyOffset + selectedIdx);
    } else {
      setHighlightedIndex(0);
    }
  }, [isOpen, search, filteredEmployees, value, emptyOffset]);

  useEffect(() => {
    if (!isOpen) return;
    const raf = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const target = optionRefs.current[highlightedIndex];
    if (target) {
      target.scrollIntoView({block: 'nearest'});
    }
  }, [isOpen, highlightedIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isDisabled && isOpen) {
      setIsOpen(false);
      setSearch('');
    }
  }, [isDisabled, isOpen]);

  const closeMenu = (restoreFocus = false) => {
    setIsOpen(false);
    setSearch('');
    if (restoreFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  };

  const handleSelect = (employeeId: string) => {
    onChange(employeeId);
    closeMenu(true);
  };

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (isDisabled) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setIsOpen(true);
    }
  };

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (totalNavOptions === 0) return;
      setHighlightedIndex((prev) => (prev + 1) % totalNavOptions);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (totalNavOptions === 0) return;
      setHighlightedIndex((prev) => (prev - 1 < 0 ? totalNavOptions - 1 : prev - 1));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (showEmptyOption && highlightedIndex === 0) {
        handleSelect('');
        return;
      }
      const chosen = filteredEmployees[highlightedIndex - emptyOffset];
      if (chosen) {
        handleSelect(chosen.employeeId);
      }
    }
  };

  const triggerText =
    employees.length === 0 && !allowEmpty
      ? resolvedEmptyLabel
      : selectedEmployee
        ? `${selectedEmployee.employeeId} — ${selectedEmployee.name}${
            selectedEmployee.status === 'Inactive' ? (isEn ? ' (Inactive)' : ' (নিষ্ক্রিয়)') : ''
          }`
        : allowEmpty && !value
          ? resolvedEmptyOptionLabel
          : resolvedPlaceholder;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={isDisabled}
        aria-label={resolvedAriaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        onClick={() => {
          if (isDisabled) return;
          if (isOpen) {
            closeMenu(false);
          } else {
            setIsOpen(true);
          }
        }}
        onKeyDown={handleTriggerKeyDown}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border bg-white text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/20 ${
          compact
            ? 'min-h-[34px] px-2.5 py-1.5 text-xs'
            : 'min-h-[40px] px-3 py-2 text-xs sm:text-sm'
        } ${
          isOpen
            ? 'border-teal-600 text-slate-900'
            : 'border-slate-200 text-slate-800 hover:border-slate-300'
        } disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 disabled:opacity-75`}
      >
        <span className={`truncate ${selectedEmployee ? 'font-medium' : allowEmpty ? 'text-slate-600' : 'text-slate-500'}`}>
          {triggerText}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-teal-700' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div
          className={`absolute top-full z-50 mt-1.5 w-[min(22rem,calc(100vw-2rem))] min-w-full rounded-xl border border-slate-200 bg-white shadow-lg ${
            menuAlign === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {/* Search Input Header */}
          <div className="border-b border-slate-100 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={resolvedSearchPlaceholder}
                aria-label={isEn ? 'Search employee' : 'শ্রমিক খুঁজুন'}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label={isEn ? 'Clear search' : 'সার্চ মুছুন'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-slate-500">
              <span>
                {isEn
                  ? 'Search by ID, punch card, name, dept or designation'
                  : 'আইডি, পাঞ্চ কার্ড, নাম, ডিপার্টমেন্ট ও পদবি দিয়ে খুঁজুন'}
              </span>
              <span className="tabular-nums font-medium text-slate-600">
                {filteredEmployees.length}/{employees.length}
              </span>
            </div>
          </div>

          {/* Options List */}
          <div
            id={listboxId}
            role="listbox"
            aria-label={resolvedAriaLabel}
            className="max-h-64 overflow-y-auto py-1"
          >
            {showEmptyOption && (
              <button
                ref={(el) => {
                  optionRefs.current[0] = el;
                }}
                type="button"
                role="option"
                aria-selected={!value}
                onMouseEnter={() => setHighlightedIndex(0)}
                onClick={() => handleSelect('')}
                className={`flex min-h-[40px] w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs sm:text-[13px] transition-colors ${
                  highlightedIndex === 0
                    ? 'bg-teal-50 text-teal-950'
                    : !value
                      ? 'bg-slate-50 text-slate-900'
                      : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span className="truncate italic font-medium">{resolvedEmptyOptionLabel}</span>
                {!value && (
                  <Check className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                )}
              </button>
            )}
            {filteredEmployees.length === 0 ? (
              <div className="px-3 py-6 text-center">
                <p className="text-xs font-medium text-slate-600">{resolvedEmptyLabel}</p>
                {search && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      searchInputRef.current?.focus();
                    }}
                    className="mt-2 text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline"
                  >
                    {isEn ? 'Reset search' : 'সার্চ রিসেট করুন'}
                  </button>
                )}
              </div>
            ) : (
              filteredEmployees.map((emp, idx) => {
                const navIdx = emptyOffset + idx;
                const isSelected = emp.employeeId === value;
                const isHighlighted = navIdx === highlightedIndex;
                const metaParts = [emp.department, emp.designation].filter(
                  (part): part is string => Boolean(part && part.trim())
                );
                return (
                  <button
                    key={emp.employeeId}
                    ref={(el) => {
                      optionRefs.current[navIdx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(navIdx)}
                    onClick={() => handleSelect(emp.employeeId)}
                    className={`flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                      isHighlighted
                        ? 'bg-teal-50 text-teal-950'
                        : isSelected
                          ? 'bg-slate-50 text-slate-900'
                          : 'text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 truncate text-xs sm:text-[13px]">
                        <span className="font-mono tabular-nums font-semibold text-slate-700 shrink-0">
                          {emp.employeeId}
                        </span>
                        <span className="text-slate-400 shrink-0" aria-hidden="true">
                          —
                        </span>
                        <span className="truncate font-medium text-slate-900">{emp.name}</span>
                        {emp.status === 'Inactive' && (
                          <span className="shrink-0 text-[11px] font-medium text-amber-700">
                            {isEn ? '(Inactive)' : '(নিষ্ক্রিয়)'}
                          </span>
                        )}
                      </div>
                      {metaParts.length > 0 && (
                        <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-slate-500">
                          {metaParts.map((part, partIdx) => (
                            <span key={`${emp.employeeId}-meta-${partIdx}`} className="contents">
                              {partIdx > 0 && <span aria-hidden="true">·</span>}
                              <span className="truncate">{part}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
