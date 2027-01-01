import {ChevronDown, ChevronUp, RotateCcw, Search, SlidersHorizontal} from 'lucide-react';
import {useMemo, useState} from 'react';
import {
  normalizeStaffCategory,
  STAFF_CATEGORY_LABELS,
  type AppLanguage,
  type Employee,
  type RosterEntry,
  type ShiftDefinition,
  type StaffCategory,
} from '../shared/payrollEngine';

export interface WorkerFilterState {
  search: string;
  deptFilter: string;
  shiftFilter: string;
  sectionFilter: string;
  categoryFilter: 'ALL' | StaffCategory;
  designationFilter: string;
  conditionFilter: string;
}

export interface ConditionFilterOption {
  value: string;
  label: string;
}

export const createDefaultWorkerFilters = (): WorkerFilterState => ({
  search: '',
  deptFilter: 'ALL',
  shiftFilter: 'ALL',
  sectionFilter: 'ALL',
  categoryFilter: 'ALL',
  designationFilter: 'ALL',
  conditionFilter: 'ALL',
});

export const hasActiveWorkerFilters = (filters: WorkerFilterState): boolean =>
  Boolean(
    filters.search.trim() ||
      filters.deptFilter !== 'ALL' ||
      filters.shiftFilter !== 'ALL' ||
      filters.sectionFilter !== 'ALL' ||
      filters.categoryFilter !== 'ALL' ||
      filters.designationFilter !== 'ALL' ||
      filters.conditionFilter !== 'ALL'
  );

export function buildRosterShiftMap(rosterEntries: RosterEntry[]): Map<string, Set<number>> {
  const map = new Map<string, Set<number>>();
  for (const r of rosterEntries) {
    if (!r.isWeeklyOff && r.shiftId != null) {
      let set = map.get(r.employeeId);
      if (!set) {
        set = new Set<number>();
        map.set(r.employeeId, set);
      }
      set.add(r.shiftId);
    }
  }
  return map;
}

export function matchesWorkerFilters(
  employee: Employee,
  filters: WorkerFilterState,
  rosterShiftMap: Map<string, Set<number>>
): boolean {
  if (filters.deptFilter !== 'ALL' && employee.department.trim() !== filters.deptFilter) {
    return false;
  }
  if (filters.sectionFilter !== 'ALL' && (employee.section || '').trim() !== filters.sectionFilter) {
    return false;
  }
  if (
    filters.designationFilter !== 'ALL' &&
    employee.designation.trim() !== filters.designationFilter
  ) {
    return false;
  }
  const empCat = normalizeStaffCategory(employee.staffCategory);
  if (filters.categoryFilter !== 'ALL' && empCat !== filters.categoryFilter) {
    return false;
  }

  if (filters.shiftFilter === 'UNASSIGNED') {
    const hasRoster = (rosterShiftMap.get(employee.employeeId)?.size || 0) > 0;
    if (employee.defaultShiftId != null || hasRoster) return false;
  } else if (filters.shiftFilter !== 'ALL') {
    const sid = Number(filters.shiftFilter);
    const matchesDefault = employee.defaultShiftId === sid;
    const matchesRoster = rosterShiftMap.get(employee.employeeId)?.has(sid) || false;
    if (!matchesDefault && !matchesRoster) return false;
  }

  const q = filters.search.trim().toLowerCase();
  if (!q) return true;

  const catInfo = STAFF_CATEGORY_LABELS[empCat];
  return (
    employee.employeeId.toLowerCase().includes(q) ||
    (employee.punchCardId || '').toLowerCase().includes(q) ||
    employee.name.toLowerCase().includes(q) ||
    (employee.section || '').toLowerCase().includes(q) ||
    employee.designation.toLowerCase().includes(q) ||
    catInfo.bn.toLowerCase().includes(q) ||
    catInfo.en.toLowerCase().includes(q)
  );
}

interface WorkerFilterBarProps {
  filters: WorkerFilterState;
  onChange: (next: WorkerFilterState) => void;
  onReset: () => void;
  employees: Employee[];
  shifts?: ShiftDefinition[];
  departmentsList?: string[];
  sectionsList?: string[];
  designationsList?: string[];
  language?: AppLanguage;
  conditionOptions?: ConditionFilterOption[];
  conditionDefaultLabel?: string;
  totalCount: number;
  filteredCount: number;
  countUnitLabel?: string;
  className?: string;
}

export default function WorkerFilterBar({
  filters,
  onChange,
  onReset,
  employees,
  shifts = [],
  departmentsList,
  sectionsList,
  designationsList,
  language = 'en',
  conditionOptions = [],
  conditionDefaultLabel,
  totalCount,
  filteredCount,
  countUnitLabel,
  className = '',
}: WorkerFilterBarProps) {
  const isEn = language === 'en';
  const resolvedConditionDefault = conditionDefaultLabel ?? (isEn ? 'All Statuses' : 'সকল অবস্থা');
  const resolvedCountUnit = countUnitLabel ?? (isEn ? 'employees' : 'জন কর্মী');
  const departments = useMemo(() => {
    if (departmentsList && departmentsList.length > 0) return departmentsList;
    const s = new Set<string>();
    employees.forEach((e) => {
      if (e.department && e.department.trim()) s.add(e.department.trim());
    });
    return Array.from(s);
  }, [employees, departmentsList]);

  const sections = useMemo(() => {
    if (sectionsList && sectionsList.length > 0) return sectionsList;
    const s = new Set<string>();
    employees.forEach((e) => {
      if (e.section && e.section.trim()) s.add(e.section.trim());
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [employees, sectionsList]);

  const designations = useMemo(() => {
    if (designationsList && designationsList.length > 0) return designationsList;
    const s = new Set<string>();
    employees.forEach((e) => {
      if (e.designation && e.designation.trim()) s.add(e.designation.trim());
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [employees, designationsList]);

  const secondaryActiveCount =
    (filters.shiftFilter !== 'ALL' ? 1 : 0) +
    (filters.sectionFilter !== 'ALL' ? 1 : 0) +
    (filters.categoryFilter !== 'ALL' ? 1 : 0) +
    (filters.designationFilter !== 'ALL' ? 1 : 0) +
    (conditionOptions.length > 0 && filters.conditionFilter !== 'ALL' ? 1 : 0);

  const [expanded, setExpanded] = useState(secondaryActiveCount > 0);
  const active = hasActiveWorkerFilters(filters);

  return (
    <div className={`space-y-3 ${className}`}>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-2.5">
        <div className="relative col-span-2 sm:flex-1 min-w-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => onChange({...filters, search: e.target.value})}
            placeholder={
              isEn
                ? 'Search ID, punch card, name, line or designation...'
                : 'আইডি, পাঞ্চ কার্ড, নাম, লাইন বা পদবি খুঁজুন...'
            }
            className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
          />
        </div>

        <select
          value={filters.deptFilter}
          onChange={(e) => onChange({...filters, deptFilter: e.target.value})}
          className="min-h-[40px] w-full min-w-0 sm:w-52 shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
        >
          <option value="ALL">{isEn ? 'All Departments' : 'সকল ডিপার্টমেন্ট'}</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className={`inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
            expanded || secondaryActiveCount > 0
              ? 'border-teal-200 bg-teal-50/70 text-teal-800 hover:bg-teal-100/70'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
          <span>
            {isEn ? 'More Filters' : 'আরও ফিল্টার'}
            {secondaryActiveCount > 0
              ? ` · ${secondaryActiveCount} ${isEn ? 'active' : 'সক্রিয়'}`
              : ''}
          </span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <select
            value={filters.shiftFilter}
            onChange={(e) => onChange({...filters, shiftFilter: e.target.value})}
            className="min-h-[40px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">{isEn ? 'All Shifts' : 'সকল শিফট'}</option>
            {shifts.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.code} — {s.name}
              </option>
            ))}
            <option value="UNASSIGNED">{isEn ? 'Unassigned Shift' : 'শিফট অনির্ধারিত'}</option>
          </select>

          <select
            value={filters.sectionFilter}
            onChange={(e) => onChange({...filters, sectionFilter: e.target.value})}
            className="min-h-[40px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">{isEn ? 'All Sections / Lines' : 'সকল সেকশন / লাইন'}</option>
            {sections.map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>

          <select
            value={filters.categoryFilter}
            onChange={(e) =>
              onChange({...filters, categoryFilter: e.target.value as 'ALL' | StaffCategory})
            }
            className="min-h-[40px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">{isEn ? 'All Categories' : 'সকল বিভাগ (ক্যাটাগরি)'}</option>
            <option value="worker">{isEn ? 'Worker' : 'শ্রমিক (Worker)'}</option>
            <option value="staff">{isEn ? 'Staff' : 'কর্মচারী (Staff)'}</option>
            <option value="officer">{isEn ? 'Officer' : 'কর্মকর্তা (Officer)'}</option>
          </select>

          <select
            value={filters.designationFilter}
            onChange={(e) => onChange({...filters, designationFilter: e.target.value})}
            className="min-h-[40px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">{isEn ? 'All Designations' : 'সকল পদবি (Designation)'}</option>
            {designations.map((des) => (
              <option key={des} value={des}>
                {des}
              </option>
            ))}
          </select>

          {conditionOptions.length > 0 && (
            <select
              value={filters.conditionFilter}
              onChange={(e) => onChange({...filters, conditionFilter: e.target.value})}
              className="col-span-2 lg:col-span-1 min-h-[40px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
            >
              <option value="ALL">{resolvedConditionDefault}</option>
              {conditionOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          {isEn ? 'Showing:' : 'দেখানো হচ্ছে:'}{' '}
          <strong className="font-mono-num text-slate-900">{filteredCount}</strong> /{' '}
          <span className="font-mono-num">{totalCount}</span> {resolvedCountUnit}
        </span>
        {active && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
          >
            <RotateCcw className="h-3 w-3" />
            {isEn ? 'Reset All Filters' : 'সব ফিল্টার রিসেট'}
          </button>
        )}
      </div>
    </div>
  );
}

export function FilteredEmptyState({
  hasActiveFilters,
  language = 'en',
  emptyLabel,
  filteredEmptyLabel,
  onReset,
}: {
  hasActiveFilters: boolean;
  language?: AppLanguage;
  emptyLabel?: string;
  filteredEmptyLabel?: string;
  onReset: () => void;
}) {
  const isEn = language === 'en';
  const resolvedEmpty = emptyLabel ?? (isEn ? 'No active employees found.' : 'কোনো সক্রিয় কর্মী পাওয়া যায়নি।');
  const resolvedFilteredEmpty =
    filteredEmptyLabel ??
    (isEn ? 'No employees match the selected filters.' : 'নির্বাচিত ফিল্টার অনুযায়ী কোনো কর্মী পাওয়া যায়নি।');
  return (
    <div className="p-8 text-center space-y-3">
      <p className="text-sm text-slate-500">
        {hasActiveFilters ? resolvedFilteredEmpty : resolvedEmpty}
      </p>
      {hasActiveFilters && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {isEn ? 'Reset All Filters' : 'সব ফিল্টার রিসেট করুন'}
        </button>
      )}
    </div>
  );
}
