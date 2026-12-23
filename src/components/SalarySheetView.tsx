import {
  Download,
  Eye,
  FileSpreadsheet,
  Printer,
  Receipt,
  X,
} from 'lucide-react';
import {useMemo, useState} from 'react';
import {formatBDT, formatHours, formatMonthLabel, getCurrencySymbol} from '../shared/formatters';
import {
  normalizeStaffCategory,
  parsePaymentChannel,
  round2,
  STAFF_CATEGORY_LABELS,
  type AppSettings,
  type CalculatedSalaryRow,
  type MonthConfig,
  type RosterEntry,
  type ShiftDefinition,
} from '../shared/payrollEngine';
import {exportToCSV, exportToExcel, triggerPrintPdf} from '../utils/exportUtils';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import ViewModeToggle, {useResponsiveViewMode} from './ViewModeToggle';
import WorkerFilterBar, {
  buildRosterShiftMap,
  createDefaultWorkerFilters,
  FilteredEmptyState,
  hasActiveWorkerFilters,
  matchesWorkerFilters,
  type ConditionFilterOption,
  type WorkerFilterState,
} from './WorkerFilterBar';

const SALARY_CONDITION_OPTIONS_BN: ConditionFilterOption[] = [
  {value: 'HAS_OT', label: 'ওভারটাইম (OT) আছে'},
  {value: 'HAS_BONUS', label: 'বোনাস প্রাপ্য (৳ > 0)'},
  {value: 'HAS_DEDUCTION', label: 'কর্তন (অনুপস্থিতি/অন্যান্য) আছে'},
  {value: 'FULL_ATTENDANCE', label: 'পূর্ণ হাজিরা (অনুপস্থিতি নেই)'},
  {value: 'PAYMENT_CASH', label: 'ক্যাশ পেমেন্ট (হাতে নগদ)'},
  {value: 'PAYMENT_DIGITAL', label: 'ব্যাংক / বিকাশ / নগদ / রকেট'},
];

const getSalaryConditionOptionsEn = (sym: string): ConditionFilterOption[] => [
  {value: 'HAS_OT', label: 'Has Overtime (OT)'},
  {value: 'HAS_BONUS', label: `Has Bonus (${sym} > 0)`},
  {value: 'HAS_DEDUCTION', label: 'Has Deduction (Absence/Other)'},
  {value: 'FULL_ATTENDANCE', label: 'Full Attendance (No Absence)'},
  {value: 'PAYMENT_CASH', label: 'Cash Payment (Cash in Hand)'},
  {value: 'PAYMENT_DIGITAL', label: 'Bank / bKash / Nagad / Rocket'},
];

interface SalarySheetViewProps {
  settings: AppSettings;
  monthConfig: MonthConfig;
  salaryRows: CalculatedSalaryRow[];
  shifts?: ShiftDefinition[];
  rosterEntries?: RosterEntry[];
  onOpenPayslip: (employeeId: string) => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

export default function SalarySheetView({
  settings,
  monthConfig,
  salaryRows,
  shifts = [],
  rosterEntries = [],
  onOpenPayslip,
  onOpenEmployeeProfile,
}: SalarySheetViewProps) {
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency);
  const conditionOptions = useMemo(
    () => (isEn ? getSalaryConditionOptionsEn(currSym) : SALARY_CONDITION_OPTIONS_BN),
    [isEn, currSym]
  );

  const [filters, setFilters] = useState<WorkerFilterState>(() => createDefaultWorkerFilters());
  const [detailRow, setDetailRow] = useState<CalculatedSalaryRow | null>(null);
  const [viewMode, setViewMode] = useResponsiveViewMode();
  const [compactMode, setCompactMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('payroll_salary_sheet_compact_v1') === '1';
    } catch {
      return false;
    }
  });

  const handleSetCompactMode = (next: boolean) => {
    setCompactMode(next);
    try {
      localStorage.setItem('payroll_salary_sheet_compact_v1', next ? '1' : '0');
    } catch {}
  };

  const allEmployees = useMemo(() => salaryRows.map((r) => r.employee), [salaryRows]);
  const rosterShiftMap = useMemo(() => buildRosterShiftMap(rosterEntries), [rosterEntries]);
  const hasActiveFilters = hasActiveWorkerFilters(filters);

  const filtered = useMemo(() => {
    return salaryRows.filter((r) => {
      if (!matchesWorkerFilters(r.employee, filters, rosterShiftMap)) return false;
      if (filters.conditionFilter === 'HAS_OT') {
        return r.totalOtAmount > 0;
      }
      if (filters.conditionFilter === 'HAS_BONUS') {
        return r.totalBonus > 0;
      }
      if (filters.conditionFilter === 'HAS_DEDUCTION') {
        return r.totalDeduction > 0;
      }
      if (filters.conditionFilter === 'FULL_ATTENDANCE') {
        return r.absentDays === 0 && r.halfDays === 0;
      }
      if (filters.conditionFilter === 'PAYMENT_CASH') {
        return parsePaymentChannel(r.employee.bankInfo).channel === 'Cash';
      }
      if (filters.conditionFilter === 'PAYMENT_DIGITAL') {
        return parsePaymentChannel(r.employee.bankInfo).channel !== 'Cash';
      }
      return true;
    });
  }, [salaryRows, filters, rosterShiftMap]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, r) => ({
        basic: round2(acc.basic + r.employee.basicSalary),
        houseRent: round2(acc.houseRent + r.employee.houseRent),
        medical: round2(acc.medical + r.employee.medicalAllowance),
        transport: round2(acc.transport + r.employee.transportAllowance),
        otherAllow: round2(acc.otherAllow + r.employee.otherAllowance),
        gross: round2(acc.gross + r.grossSalary),
        regOtHours: round2(acc.regOtHours + r.totalRegularOtHours),
        regOtAmount: round2(acc.regOtAmount + r.regularOtAmount),
        holOtHours: round2(acc.holOtHours + r.totalHolidayOtHours),
        holOtAmount: round2(acc.holOtAmount + r.holidayOtAmount),
        attBonus: round2(acc.attBonus + r.attendanceBonus),
        festBonus: round2(acc.festBonus + r.festivalBonus),
        prodBonus: round2(acc.prodBonus + r.productionBonus),
        nightAllow: round2(acc.nightAllow + r.nightAllowance),
        otherBonus: round2(acc.otherBonus + r.otherBonus),
        totalBonus: round2(acc.totalBonus + r.totalBonus),
        attDed: round2(acc.attDed + r.attendanceDeduction),
        otherDed: round2(acc.otherDed + r.otherDeduction),
        net: round2(acc.net + r.netSalary),
      }),
      {
        basic: 0,
        houseRent: 0,
        medical: 0,
        transport: 0,
        otherAllow: 0,
        gross: 0,
        regOtHours: 0,
        regOtAmount: 0,
        holOtHours: 0,
        holOtAmount: 0,
        attBonus: 0,
        festBonus: 0,
        prodBonus: 0,
        nightAllow: 0,
        otherBonus: 0,
        totalBonus: 0,
        attDed: 0,
        otherDed: 0,
        net: 0,
      }
    );
  }, [filtered]);

  const getExportData = () => {
    const headers = [
      'Serial Number',
      'Employee ID',
      'Employee Name',
      'Category',
      'Department',
      'Designation',
      'Basic Salary',
      'House Rent',
      'Medical Allowance',
      'Transport Allowance',
      'Other Allowance',
      'Gross Salary',
      'Present',
      'Absent',
      'Half Day',
      'Weekly Holiday',
      'Paid Leave',
      'Public Holiday',
      'Regular OT Hours',
      'Regular OT Amount',
      'Holiday OT Hours',
      'Holiday OT Amount',
      'Attendance Bonus',
      'Festival Bonus',
      'Production Bonus',
      'Night Allowance',
      'Other Bonus',
      'Total Bonus',
      'Attendance Deduction',
      'Other Deduction',
      'Net Salary',
    ];

    const rows = filtered.map((r, i) => {
      const catInfo = STAFF_CATEGORY_LABELS[normalizeStaffCategory(r.employee.staffCategory)];
      return [
        i + 1,
        r.employee.employeeId,
        r.employee.name,
        isEn ? catInfo.en : `${catInfo.en} (${catInfo.bn})`,
        r.employee.department,
        r.employee.designation,
        r.employee.basicSalary,
        r.employee.houseRent,
        r.employee.medicalAllowance,
        r.employee.transportAllowance,
        r.employee.otherAllowance,
        r.grossSalary,
        r.presentDays,
        r.absentDays,
        r.halfDays,
        r.weeklyHolidayDays,
        r.paidLeaveDays,
        r.publicHolidayDays,
        r.totalRegularOtHours,
        r.regularOtAmount,
        r.totalHolidayOtHours,
        r.holidayOtAmount,
        r.attendanceBonus,
        r.festivalBonus,
        r.productionBonus,
        r.nightAllowance,
        r.otherBonus,
        r.totalBonus,
        r.attendanceDeduction,
        r.otherDeduction,
        r.netSalary,
      ];
    });

    if (rows.length > 0) {
      rows.push([
        '',
        isEn ? 'Total' : 'সর্বমোট (Total)',
        isEn ? `${filtered.length} staff` : `${filtered.length} জন`,
        '',
        '',
        '',
        totals.basic,
        totals.houseRent,
        totals.medical,
        totals.transport,
        totals.otherAllow,
        totals.gross,
        filtered.reduce((s, r) => s + r.presentDays, 0),
        filtered.reduce((s, r) => s + r.absentDays, 0),
        filtered.reduce((s, r) => s + r.halfDays, 0),
        filtered.reduce((s, r) => s + r.weeklyHolidayDays, 0),
        filtered.reduce((s, r) => s + r.paidLeaveDays, 0),
        filtered.reduce((s, r) => s + r.publicHolidayDays, 0),
        totals.regOtHours,
        totals.regOtAmount,
        totals.holOtHours,
        totals.holOtAmount,
        totals.attBonus,
        totals.festBonus,
        totals.prodBonus,
        totals.nightAllow,
        totals.otherBonus,
        totals.totalBonus,
        totals.attDed,
        totals.otherDed,
        totals.net,
      ]);
    }

    return {headers, rows};
  };

  const handleExportExcel = () => {
    const {headers, rows} = getExportData();
    exportToExcel(
      `Salary_Sheet_${monthConfig.monthKey}.xlsx`,
      `Salary_${monthConfig.monthKey}`,
      headers,
      rows
    );
  };

  const handleExportCsv = () => {
    const {headers, rows} = getExportData();
    exportToCSV(`Salary_Sheet_${monthConfig.monthKey}.csv`, headers, rows);
  };

  return (
    <div className="space-y-5">
      {/* Header & Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 no-print">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isEn ? 'Monthly Salary Sheet' : 'মাসিক বেতন শিট (Salary Sheet)'} — {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
            </h2>
            <p className="text-sm text-slate-500">
              {isEn ? `Total ${filtered.length} staff · Total Net Payable: ` : `মোট ${filtered.length} জন শ্রমিক · মোট নিট প্রদেয়: `}
              <span className="font-mono-num font-bold text-teal-700">
                {formatBDT(totals.net, settings.currency)}
              </span>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filtered.length === 0}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors"
            >
              <Download className="h-4 w-4" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={triggerPrintPdf}
              disabled={filtered.length === 0}
              className="col-span-2 sm:col-span-1 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors"
            >
              <Printer className="h-4 w-4" />
              <span>Print / PDF</span>
            </button>
          </div>
        </div>

        {/* Search & Worker Filters */}
        <WorkerFilterBar
          className="mt-4"
          filters={filters}
          onChange={setFilters}
          onReset={() => setFilters(createDefaultWorkerFilters())}
          employees={allEmployees}
          shifts={shifts}
          conditionOptions={conditionOptions}
          conditionDefaultLabel={isEn ? 'All Salary & Payment Statuses' : 'সকল বেতন ও পেমেন্ট অবস্থা'}
          totalCount={salaryRows.length}
          filteredCount={filtered.length}
          language={settings.language}
        />

        {/* Summary totals strip */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 border-t border-slate-100 pt-4 text-xs">
          <div>
            <span className="text-slate-500">{isEn ? 'Total Basic' : 'মোট Basic'}</span>
            <div className="font-mono-num font-bold text-slate-900">{formatBDT(totals.basic, settings.currency)}</div>
          </div>
          <div>
            <span className="text-slate-500">{isEn ? 'Total Gross' : 'মোট Gross'}</span>
            <div className="font-mono-num font-bold text-slate-900">{formatBDT(totals.gross, settings.currency)}</div>
          </div>
          <div>
            <span className="text-slate-500">{isEn ? 'Total OT' : 'মোট OT'}</span>
            <div className="font-mono-num font-bold text-slate-900">
              {formatBDT(round2(totals.regOtAmount + totals.holOtAmount), settings.currency)}
            </div>
          </div>
          <div>
            <span className="text-slate-500">{isEn ? 'Total Bonus' : 'মোট Bonus'}</span>
            <div className="font-mono-num font-bold text-slate-900">{formatBDT(totals.totalBonus, settings.currency)}</div>
          </div>
          <div>
            <span className="text-slate-500">{isEn ? 'Total Deduction' : 'মোট Deduction'}</span>
            <div className="font-mono-num font-bold text-rose-700">
              {formatBDT(round2(totals.attDed + totals.otherDed), settings.currency)}
            </div>
          </div>
          <div>
            <span className="text-slate-500">{isEn ? 'Total Net Salary' : 'মোট Net Salary'}</span>
            <div className="font-mono-num font-bold text-teal-700">{formatBDT(totals.net, settings.currency)}</div>
          </div>
        </div>
      </div>

      {/* Print Header */}
      <div className="hidden print-only mb-4 text-center">
        <h1 className="text-lg font-bold">{settings.factoryName}</h1>
        <p className="text-xs">{settings.factoryAddress}</p>
        <h2 className="mt-1 text-sm font-semibold">
          Monthly Salary Sheet — {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
        </h2>
      </div>

      {/* View Mode Toggle and worker count */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between no-print px-1">
        <div className="text-xs text-slate-500 font-medium">
          {isEn ? (
            <>
              Showing: <strong className="text-slate-800 font-mono-num">{filtered.length}</strong> employees
            </>
          ) : (
            <>
              প্রদর্শিত হচ্ছে: <strong className="text-slate-800 font-mono-num">{filtered.length}</strong> জন কর্মী
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(viewMode !== 'card' && viewMode !== 'cards') && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => handleSetCompactMode(false)}
                className={`rounded-md px-2.5 py-1 transition-colors whitespace-nowrap ${
                  !compactMode ? 'bg-white text-slate-900 shadow-2xs font-semibold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isEn ? 'Full View' : 'পূর্ণ ভিউ'}
              </button>
              <button
                type="button"
                onClick={() => handleSetCompactMode(true)}
                className={`rounded-md px-2.5 py-1 transition-colors whitespace-nowrap ${
                  compactMode ? 'bg-white text-slate-900 shadow-2xs font-semibold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isEn ? 'Compact View' : 'সংক্ষিপ্ত ভিউ'}
              </button>
            </div>
          )}
          <ViewModeToggle mode={viewMode} onChange={setViewMode} language={settings.language} />
        </div>
      </div>

      {/* Full 30-column Salary Sheet Table / Responsive Card View */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden print-container">
        {filtered.length === 0 ? (
          <FilteredEmptyState
            hasActiveFilters={hasActiveFilters}
            onReset={() => setFilters(createDefaultWorkerFilters())}
            language={settings.language}
          />
        ) : (
          <>
            {/* Responsive Card View (Mobile / Tablet default) */}
            {(viewMode === 'card' || viewMode === 'cards') && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 p-4 no-print bg-slate-50/50">
                {filtered.map((r, idx) => {
                  const channel = parsePaymentChannel(r.employee.bankInfo);
                  const catObj = STAFF_CATEGORY_LABELS[normalizeStaffCategory(r.employee.staffCategory)];
                  return (
                    <div
                      key={r.employee.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3 hover:border-slate-300 transition-colors"
                    >
                      {/* Worker Header */}
                      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num text-[11px] font-semibold text-slate-400">#{idx + 1}</span>
                            <ClickableWorkerTrigger
                              employeeId={r.employee.employeeId}
                              label={r.employee.employeeId}
                              variant="id"
                              onOpenProfile={onOpenEmployeeProfile}
                              language={settings.language}
                            />
                            <span className="font-semibold text-slate-900 text-sm truncate">
                              {r.employee.name}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 truncate">
                            {r.employee.designation} · {r.employee.department} · {isEn ? catObj.en : catObj.bn}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[10px] text-slate-400 font-medium">{isEn ? 'Net Salary' : 'নিট বেতন'}</div>
                          <div className="text-base font-bold text-teal-700 font-mono-num">
                            {formatBDT(r.netSalary, settings.currency)}
                          </div>
                        </div>
                      </div>

                      {/* Salary Metrics Grid */}
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 space-y-1">
                          <div className="text-slate-500 text-[11px] flex justify-between">
                            <span>Basic:</span>
                            <strong className="text-slate-700 font-mono-num">{formatBDT(r.employee.basicSalary, settings.currency)}</strong>
                          </div>
                          <div className="text-slate-500 text-[11px] flex justify-between">
                            <span>Gross:</span>
                            <strong className="text-slate-700 font-mono-num">{formatBDT(r.grossSalary, settings.currency)}</strong>
                          </div>
                          <div className="text-slate-500 text-[11px] flex justify-between">
                            <span>{isEn ? 'Total OT:' : 'OT (মোট):'}</span>
                            <strong className="text-teal-700 font-mono-num font-bold">{formatBDT(r.totalOtAmount, settings.currency)}</strong>
                          </div>
                        </div>

                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 space-y-1">
                          <div className="text-slate-500 text-[11px] flex justify-between">
                            <span>{isEn ? 'Total Bonus:' : 'মোট বোনাস:'}</span>
                            <strong className="text-teal-700 font-mono-num font-bold">{formatBDT(r.totalBonus, settings.currency)}</strong>
                          </div>
                          <div className="text-slate-500 text-[11px] flex justify-between">
                            <span>{isEn ? 'Deduction:' : 'মোট কর্তন:'}</span>
                            <strong className="text-rose-700 font-mono-num">-{formatBDT(r.totalDeduction, settings.currency)}</strong>
                          </div>
                          <div className="text-slate-500 text-[11px] flex justify-between">
                            <span>{isEn ? 'Payment:' : 'পেমেন্ট:'}</span>
                            <strong className="text-slate-700 font-medium">{channel.channel}</strong>
                          </div>
                        </div>
                      </div>

                      {/* Attendance badge summary */}
                      <div className="flex items-center justify-between text-[11px] text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 font-mono-num">
                        <span>P: <strong className="text-emerald-700">{r.presentDays}</strong></span>
                        <span>A: <strong className="text-rose-600">{r.absentDays}</strong></span>
                        <span>W: <strong className="text-indigo-600">{r.weeklyHolidayDays}</strong></span>
                        <span>H: <strong className="text-sky-600">{r.publicHolidayDays}</strong></span>
                        <span>L: <strong className="text-amber-600">{r.paidLeaveDays}</strong></span>
                        <span>OT: <strong className="text-teal-700">{formatHours(r.totalRegularOtHours + r.totalHolidayOtHours)}{isEn ? 'h' : 'ঘ.'}</strong></span>
                      </div>

                      {/* Mobile Touch Action Button Grid */}
                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setDetailRow(r)}
                          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs"
                        >
                          <Eye className="h-3.5 w-3.5 text-slate-600" />
                          <span>{isEn ? 'View Breakdown' : 'হিসাব বিস্তারিত'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenPayslip(r.employee.employeeId)}
                          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 transition-colors shadow-2xs"
                        >
                          <Receipt className="h-3.5 w-3.5 text-teal-700" />
                          <span>{isEn ? 'View Payslip' : 'পে-স্লিপ দেখুন'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Desktop Table View */}
            <div className={(viewMode === 'card' || viewMode === 'cards') ? 'hidden print:block overflow-x-auto' : 'overflow-x-auto'}>
          <table className="w-full border-collapse text-left text-[11px] print-wide-table">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-700 font-semibold">
              <tr>
                <th className="px-2.5 py-2.5 text-center">#</th>
                <th className="sticky left-0 z-20 w-[92px] min-w-[92px] bg-slate-50 px-2.5 py-2.5 border-r border-slate-200 print:static">
                  ID
                </th>
                <th className="sticky left-[92px] z-20 min-w-[155px] bg-slate-50 px-2.5 py-2.5 border-r border-slate-200 print:static">
                  Employee Name
                </th>
                {!compactMode && <th className="px-2.5 py-2.5 min-w-[90px]">Category</th>}
                <th className="px-2.5 py-2.5 min-w-[110px]">Department</th>
                {!compactMode && <th className="px-2.5 py-2.5 min-w-[120px]">Designation</th>}
                <th className="px-2.5 py-2.5 text-right">Basic</th>
                {!compactMode && <th className="px-2.5 py-2.5 text-right">House Rent</th>}
                {!compactMode && <th className="px-2.5 py-2.5 text-right">Medical</th>}
                {!compactMode && <th className="px-2.5 py-2.5 text-right">Transport</th>}
                {!compactMode && <th className="px-2.5 py-2.5 text-right">Other Allow.</th>}
                <th className="px-2.5 py-2.5 text-right bg-slate-100">Gross Salary</th>
                <th className="px-2 py-2.5 text-center">P</th>
                <th className="px-2 py-2.5 text-center">A</th>
                <th className="px-2 py-2.5 text-center">H</th>
                <th className="px-2 py-2.5 text-center">W</th>
                <th className="px-2 py-2.5 text-center">L</th>
                <th className="px-2 py-2.5 text-center">G</th>
                {!compactMode && <th className="px-2.5 py-2.5 text-right">Reg. OT Hr</th>}
                <th className="px-2.5 py-2.5 text-right">Reg. OT Amt</th>
                {!compactMode && <th className="px-2.5 py-2.5 text-right">Hol. OT Hr</th>}
                <th className="px-2.5 py-2.5 text-right">Hol. OT Amt</th>
                {!compactMode && <th className="px-2.5 py-2.5 text-right">Att. Bonus</th>}
                {!compactMode && <th className="px-2.5 py-2.5 text-right">Fest. Bonus</th>}
                {!compactMode && <th className="px-2.5 py-2.5 text-right">Prod. Bonus</th>}
                {!compactMode && <th className="px-2.5 py-2.5 text-right">Night Allow.</th>}
                {!compactMode && <th className="px-2.5 py-2.5 text-right">Other Bonus</th>}
                <th className="px-2.5 py-2.5 text-right bg-slate-100">Total Bonus</th>
                <th className="px-2.5 py-2.5 text-right text-rose-700">Att. Ded.</th>
                <th className="px-2.5 py-2.5 text-right text-rose-700">Other Ded.</th>
                <th className="sticky right-[72px] z-20 min-w-[105px] px-2.5 py-2.5 text-right bg-teal-50 text-teal-900 font-bold border-l border-teal-200 print:static">
                  Net Salary
                </th>
                <th className="sticky right-0 z-20 w-[72px] min-w-[72px] px-2.5 py-2.5 text-center bg-slate-50 border-l border-slate-200 no-print">
                  {isEn ? 'Actions' : 'বিস্তারিত'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((r, idx) => (
                <tr key={r.employee.id} className="group bg-white hover:bg-slate-50">
                  <td className="font-mono-num px-2.5 py-2 text-center text-slate-500">{idx + 1}</td>
                  <td className="sticky left-0 z-10 w-[92px] min-w-[92px] bg-white group-hover:bg-slate-50 px-2.5 py-2 border-r border-slate-200 whitespace-nowrap print:static">
                    <ClickableWorkerTrigger
                      employeeId={r.employee.employeeId}
                      label={r.employee.employeeId}
                      variant="id"
                      onOpenProfile={onOpenEmployeeProfile}
                      language={settings.language}
                    />
                  </td>
                  <td className="sticky left-[92px] z-10 min-w-[155px] bg-white group-hover:bg-slate-50 px-2.5 py-2 border-r border-slate-200 whitespace-nowrap print:static">
                    <ClickableWorkerTrigger
                      employeeId={r.employee.employeeId}
                      label={r.employee.name}
                      variant="name"
                      onOpenProfile={onOpenEmployeeProfile}
                      language={settings.language}
                    />
                  </td>
                  {!compactMode && (
                    <td className="px-2.5 py-2 text-teal-700 font-medium whitespace-nowrap">
                      {isEn
                        ? STAFF_CATEGORY_LABELS[normalizeStaffCategory(r.employee.staffCategory)].en
                        : STAFF_CATEGORY_LABELS[normalizeStaffCategory(r.employee.staffCategory)].bn}
                    </td>
                  )}
                  <td className="px-2.5 py-2 text-slate-600 whitespace-nowrap">{r.employee.department}</td>
                  {!compactMode && (
                    <td className="px-2.5 py-2 text-slate-600 whitespace-nowrap">{r.employee.designation}</td>
                  )}
                  <td className="font-mono-num px-2.5 py-2 text-right">{r.employee.basicSalary.toFixed(2)}</td>
                  {!compactMode && (
                    <td className="font-mono-num px-2.5 py-2 text-right">{r.employee.houseRent.toFixed(2)}</td>
                  )}
                  {!compactMode && (
                    <td className="font-mono-num px-2.5 py-2 text-right">{r.employee.medicalAllowance.toFixed(2)}</td>
                  )}
                  {!compactMode && (
                    <td className="font-mono-num px-2.5 py-2 text-right">{r.employee.transportAllowance.toFixed(2)}</td>
                  )}
                  {!compactMode && (
                    <td className="font-mono-num px-2.5 py-2 text-right">{r.employee.otherAllowance.toFixed(2)}</td>
                  )}
                  <td className="font-mono-num px-2.5 py-2 text-right font-semibold bg-slate-50">{r.grossSalary.toFixed(2)}</td>
                  <td className="font-mono-num px-2 py-2 text-center text-emerald-700">{r.presentDays}</td>
                  <td className="font-mono-num px-2 py-2 text-center text-rose-700">{r.absentDays}</td>
                  <td className="font-mono-num px-2 py-2 text-center text-amber-700">{r.halfDays}</td>
                  <td className="font-mono-num px-2 py-2 text-center text-sky-700">{r.weeklyHolidayDays}</td>
                  <td className="font-mono-num px-2 py-2 text-center text-indigo-700">{r.paidLeaveDays}</td>
                  <td className="font-mono-num px-2 py-2 text-center text-violet-700">{r.publicHolidayDays}</td>
                  {!compactMode && (
                    <td className="font-mono-num px-2.5 py-2 text-right">{formatHours(r.totalRegularOtHours)}</td>
                  )}
                  <td className="font-mono-num px-2.5 py-2 text-right">{r.regularOtAmount.toFixed(2)}</td>
                  {!compactMode && (
                    <td className="font-mono-num px-2.5 py-2 text-right">{formatHours(r.totalHolidayOtHours)}</td>
                  )}
                  <td className="font-mono-num px-2.5 py-2 text-right">{r.holidayOtAmount.toFixed(2)}</td>
                  {!compactMode && (
                    <td className="font-mono-num px-2.5 py-2 text-right">{r.attendanceBonus.toFixed(2)}</td>
                  )}
                  {!compactMode && (
                    <td className="font-mono-num px-2.5 py-2 text-right">{r.festivalBonus.toFixed(2)}</td>
                  )}
                  {!compactMode && (
                    <td className="font-mono-num px-2.5 py-2 text-right">{r.productionBonus.toFixed(2)}</td>
                  )}
                  {!compactMode && (
                    <td className="font-mono-num px-2.5 py-2 text-right">{r.nightAllowance.toFixed(2)}</td>
                  )}
                  {!compactMode && (
                    <td className="font-mono-num px-2.5 py-2 text-right">{r.otherBonus.toFixed(2)}</td>
                  )}
                  <td className="font-mono-num px-2.5 py-2 text-right font-semibold bg-slate-50">{r.totalBonus.toFixed(2)}</td>
                  <td className="font-mono-num px-2.5 py-2 text-right text-rose-700">{r.attendanceDeduction.toFixed(2)}</td>
                  <td className="font-mono-num px-2.5 py-2 text-right text-rose-700">{r.otherDeduction.toFixed(2)}</td>
                  <td className="sticky right-[72px] z-10 min-w-[105px] font-mono-num px-2.5 py-2 text-right font-bold text-teal-800 bg-teal-50 group-hover:bg-teal-100/80 border-l border-teal-200 whitespace-nowrap print:static">
                    {formatBDT(r.netSalary, settings.currency)}
                  </td>
                  <td className="sticky right-0 z-10 w-[72px] min-w-[72px] bg-white group-hover:bg-slate-50 border-l border-slate-200 px-2.5 py-2 text-center no-print whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setDetailRow(r)}
                        title={isEn ? 'View Breakdown' : 'বিস্তারিত হিসাব'}
                        className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenPayslip(r.employee.employeeId)}
                        title={isEn ? 'View Payslip' : 'স্যালারি স্লিপ'}
                        className="rounded p-1 text-teal-700 hover:bg-teal-100"
                      >
                        <Receipt className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-slate-300 bg-slate-100 font-bold text-slate-900">
              <tr>
                <td colSpan={compactMode ? 4 : 6} className="px-3 py-3 text-right">
                  {isEn ? 'Total:' : 'সর্বমোট (Total):'}
                </td>
                <td className="font-mono-num px-2.5 py-3 text-right">{totals.basic.toFixed(2)}</td>
                {!compactMode && <td className="font-mono-num px-2.5 py-3 text-right">{totals.houseRent.toFixed(2)}</td>}
                {!compactMode && <td className="font-mono-num px-2.5 py-3 text-right">{totals.medical.toFixed(2)}</td>}
                {!compactMode && <td className="font-mono-num px-2.5 py-3 text-right">{totals.transport.toFixed(2)}</td>}
                {!compactMode && <td className="font-mono-num px-2.5 py-3 text-right">{totals.otherAllow.toFixed(2)}</td>}
                <td className="font-mono-num px-2.5 py-3 text-right">{totals.gross.toFixed(2)}</td>
                <td colSpan={6} className="px-2 py-3 text-center text-slate-400">
                  —
                </td>
                {!compactMode && <td className="font-mono-num px-2.5 py-3 text-right">{formatHours(totals.regOtHours)}</td>}
                <td className="font-mono-num px-2.5 py-3 text-right">{totals.regOtAmount.toFixed(2)}</td>
                {!compactMode && <td className="font-mono-num px-2.5 py-3 text-right">{formatHours(totals.holOtHours)}</td>}
                <td className="font-mono-num px-2.5 py-3 text-right">{totals.holOtAmount.toFixed(2)}</td>
                {!compactMode && <td className="font-mono-num px-2.5 py-3 text-right">{totals.attBonus.toFixed(2)}</td>}
                {!compactMode && <td className="font-mono-num px-2.5 py-3 text-right">{totals.festBonus.toFixed(2)}</td>}
                {!compactMode && <td className="font-mono-num px-2.5 py-3 text-right">{totals.prodBonus.toFixed(2)}</td>}
                {!compactMode && <td className="font-mono-num px-2.5 py-3 text-right">{totals.nightAllow.toFixed(2)}</td>}
                {!compactMode && <td className="font-mono-num px-2.5 py-3 text-right">{totals.otherBonus.toFixed(2)}</td>}
                <td className="font-mono-num px-2.5 py-3 text-right">{totals.totalBonus.toFixed(2)}</td>
                <td className="font-mono-num px-2.5 py-3 text-right text-rose-700">{totals.attDed.toFixed(2)}</td>
                <td className="font-mono-num px-2.5 py-3 text-right text-rose-700">{totals.otherDed.toFixed(2)}</td>
                <td className="sticky right-[72px] z-10 min-w-[105px] font-mono-num px-2.5 py-3 text-right text-teal-900 bg-teal-50 border-l border-teal-200 whitespace-nowrap print:static">
                  {formatBDT(totals.net, settings.currency)}
                </td>
                <td className="sticky right-0 z-10 w-[72px] min-w-[72px] bg-slate-100 border-l border-slate-200 no-print" />
              </tr>
            </tfoot>
          </table>
        </div>
          </>
        )}
      </div>

      {/* Salary Details Modal */}
      {detailRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                  {isEn ? `Salary Breakdown — ${detailRow.employee.name}` : `বেতন হিসাবের বিস্তারিত — ${detailRow.employee.name}`}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {detailRow.employee.employeeId} · {detailRow.employee.department} · {detailRow.employee.designation}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-sm">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 p-4 space-y-2">
                  <h4 className="font-bold text-slate-900 border-b border-slate-100 pb-1.5">
                    {isEn ? 'Earnings' : 'আয় (Earnings)'}
                  </h4>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">{isEn ? 'Basic Salary' : 'মূল বেতন (Basic)'}</span>
                    <span className="font-mono-num shrink-0">{formatBDT(detailRow.employee.basicSalary, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">{isEn ? 'House Rent' : 'বাড়িভাড়া (House Rent)'}</span>
                    <span className="font-mono-num shrink-0">{formatBDT(detailRow.employee.houseRent, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">{isEn ? 'Medical Allowance' : 'চিকিৎসা ভাতা'}</span>
                    <span className="font-mono-num shrink-0">{formatBDT(detailRow.employee.medicalAllowance, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">{isEn ? 'Transport Allowance' : 'যাতায়াত ভাতা'}</span>
                    <span className="font-mono-num shrink-0">{formatBDT(detailRow.employee.transportAllowance, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">{isEn ? 'Other Allowance' : 'অন্যান্য ভাতা'}</span>
                    <span className="font-mono-num shrink-0">{formatBDT(detailRow.employee.otherAllowance, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-slate-100 pt-1.5 font-bold">
                    <span>{isEn ? 'Gross Salary' : 'মোট মাসিক বেতন (Gross)'}</span>
                    <span className="font-mono-num shrink-0">{formatBDT(detailRow.grossSalary, settings.currency)}</span>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 p-4 space-y-2">
                  <h4 className="font-bold text-slate-900 border-b border-slate-100 pb-1.5">
                    {isEn ? 'OT, Bonus & Deductions' : 'OT, বোনাস ও কর্তন'}
                  </h4>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">
                      Regular OT ({formatHours(detailRow.totalRegularOtHours)} {isEn ? 'hrs' : 'ঘ.'} × {detailRow.regularOtRate})
                    </span>
                    <span className="font-mono-num shrink-0">{formatBDT(detailRow.regularOtAmount, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">
                      Holiday OT ({formatHours(detailRow.totalHolidayOtHours)} {isEn ? 'hrs' : 'ঘ.'} × {detailRow.holidayOtRate})
                    </span>
                    <span className="font-mono-num shrink-0">{formatBDT(detailRow.holidayOtAmount, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">{isEn ? 'Total Bonus & Allowances' : 'মোট বোনাস ও অতিরিক্ত ভাতা'}</span>
                    <span className="font-mono-num shrink-0">{formatBDT(detailRow.totalBonus, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-rose-700">
                    <span>
                      {isEn
                        ? `Absence Deduction (${formatHours(detailRow.effectiveAbsentDays)} days · Base ${detailRow.payableDaysUsed} days)`
                        : `অনুপস্থিতি কর্তন (${formatHours(detailRow.effectiveAbsentDays)} দিন · ভিত্তি ${detailRow.payableDaysUsed} দিন)`}
                    </span>
                    <span className="font-mono-num shrink-0">-{formatBDT(detailRow.attendanceDeduction, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-rose-700">
                    <span>{isEn ? 'Other Deduction' : 'অন্যান্য কর্তন'}</span>
                    <span className="font-mono-num shrink-0">-{formatBDT(detailRow.otherDeduction, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-slate-200 pt-2 text-base font-bold text-teal-700">
                    <span>{isEn ? 'Net Payable Salary' : 'নিট প্রদেয় বেতন (Net)'}</span>
                    <span className="font-mono-num shrink-0">{formatBDT(detailRow.netSalary, settings.currency)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 border-t border-slate-200 bg-white px-4 py-3.5 sm:flex sm:items-center sm:justify-end sm:gap-3 sm:px-6">
              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                {isEn ? 'Close' : 'বন্ধ করুন'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = detailRow.employee.employeeId;
                  setDetailRow(null);
                  onOpenPayslip(id);
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 transition-colors"
              >
                <Receipt className="h-4 w-4" />
                <span>{isEn ? 'View / Print Payslip' : 'স্লিপ দেখুন / প্রিন্ট'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
