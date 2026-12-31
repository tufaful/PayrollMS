import {
  AlertTriangle,
  Clock,
  Download,
  Edit2,
  FileSpreadsheet,
  Lock,
  Printer,
  Upload,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {usePagination} from '../hooks/usePagination';
import TablePagination from './TablePagination';
import {apiFetch} from '../utils/authClient';
import {formatBDT, formatHours, formatMonthLabel, getCurrencySymbol} from '../shared/formatters';
import {
  getDaysInMonth,
  round2,
  type AppSettings,
  type CalculatedSalaryRow,
  type EmployeeModuleDeepLink,
  type MonthConfig,
  type MonthlyAdjustment,
  type RosterEntry,
  type ShiftDefinition,
} from '../shared/payrollEngine';
import {exportToCSV, exportToExcel, triggerPrintPdf} from '../utils/exportUtils';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import OtImportModal from './OtImportModal';
import {useToast} from './ToastProvider';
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

const OT_CONDITION_OPTIONS_BN: ConditionFilterOption[] = [
  {value: 'HAS_ANY_OT', label: 'ওভারটাইম (OT) আছে'},
  {value: 'HAS_REGULAR_OT', label: 'নিয়মিত OT আছে'},
  {value: 'HAS_HOLIDAY_OT', label: 'ছুটির OT আছে'},
  {value: 'DOUBLE_OT_RISK', label: 'ডাবল-কাউন্টিং সতর্কতা আছে'},
  {value: 'NO_OT', label: 'কোনো OT নেই (০ ঘণ্টা)'},
];

const OT_CONDITION_OPTIONS_EN: ConditionFilterOption[] = [
  {value: 'HAS_ANY_OT', label: 'Has Overtime (OT)'},
  {value: 'HAS_REGULAR_OT', label: 'Has Regular OT'},
  {value: 'HAS_HOLIDAY_OT', label: 'Has Holiday OT'},
  {value: 'DOUBLE_OT_RISK', label: 'Double-Counting Risk Alert'},
  {value: 'NO_OT', label: 'No OT (0 hrs)'},
];

interface OtManagementViewProps {
  settings: AppSettings;
  monthConfig: MonthConfig;
  salaryRows: CalculatedSalaryRow[];
  adjustments: MonthlyAdjustment[];
  shifts?: ShiftDefinition[];
  rosterEntries?: RosterEntry[];
  canManage?: boolean;
  deepLink?: EmployeeModuleDeepLink | null;
  onRefresh: () => Promise<void>;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

export default function OtManagementView({
  settings,
  monthConfig,
  salaryRows,
  adjustments,
  shifts = [],
  rosterEntries = [],
  canManage = true,
  deepLink = null,
  onRefresh,
  onOpenEmployeeProfile,
}: OtManagementViewProps) {
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency);
  const [filters, setFilters] = useState<WorkerFilterState>(() => createDefaultWorkerFilters());

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'ot' || !deepLink.employeeId) return;
    setFilters((prev) => ({...prev, search: deepLink.employeeId}));
  }, [deepLink]);
  const [errorMsg, setErrorMsg] = useState('');
  const [modalError, setModalError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const toast = useToast();
  useEffect(() => {
    if (errorMsg) toast.error(errorMsg);
  }, [errorMsg, toast]);
  useEffect(() => {
    if (successMsg) toast.success(successMsg);
  }, [successMsg, toast]);
  const [saving, setSaving] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [viewMode, setViewMode] = useResponsiveViewMode();

  // Extra Monthly OT Modal
  const [extraModal, setExtraModal] = useState<{
    open: boolean;
    row: CalculatedSalaryRow | null;
    extraRegularOtHours: string;
    extraHolidayOtHours: string;
  }>({open: false, row: null, extraRegularOtHours: '0', extraHolidayOtHours: '0'});

  // Quick Daily OT Modal
  const [dailyModal, setDailyModal] = useState<{
    open: boolean;
    row: CalculatedSalaryRow | null;
    day: number;
    regularOtHours: string;
    holidayOtHours: string;
  }>({open: false, row: null, day: 1, regularOtHours: '0', holidayOtHours: '0'});

  useEscapeKey(extraModal.open && !saving, () => setExtraModal((p) => ({...p, open: false})));
  useEscapeKey(dailyModal.open && !saving, () => setDailyModal((p) => ({...p, open: false})));

  const totalDays = getDaysInMonth(monthConfig.year, monthConfig.month);
  const allEmployees = useMemo(() => salaryRows.map((r) => r.employee), [salaryRows]);
  const rosterShiftMap = useMemo(() => buildRosterShiftMap(rosterEntries), [rosterEntries]);
  const hasActiveFilters = hasActiveWorkerFilters(filters);

  const filtered = useMemo(() => {
    return salaryRows.filter((r) => {
      if (!matchesWorkerFilters(r.employee, filters, rosterShiftMap)) return false;
      if (filters.conditionFilter === 'HAS_ANY_OT') {
        return r.totalRegularOtHours > 0 || r.totalHolidayOtHours > 0;
      }
      if (filters.conditionFilter === 'HAS_REGULAR_OT') {
        return r.totalRegularOtHours > 0;
      }
      if (filters.conditionFilter === 'HAS_HOLIDAY_OT') {
        return r.totalHolidayOtHours > 0;
      }
      if (filters.conditionFilter === 'DOUBLE_OT_RISK') {
        return r.hasDoubleOtRisk;
      }
      if (filters.conditionFilter === 'NO_OT') {
        return r.totalRegularOtHours === 0 && r.totalHolidayOtHours === 0;
      }
      return true;
    });
  }, [salaryRows, filters, rosterShiftMap]);

  const tableScrollRef = useRef<HTMLDivElement>(null);
  const otResetKey = `${monthConfig.monthKey}|${JSON.stringify(filters)}`;
  const otPagination = usePagination(filtered, {
    resetKey: otResetKey,
    scrollContainerRef: tableScrollRef,
  });

  const adjustmentByEmp = useMemo(() => {
    const map = new Map<string, MonthlyAdjustment>();
    adjustments.forEach((a) => map.set(a.employeeId, a));
    return map;
  }, [adjustments]);

  const doubleOtRiskRows = salaryRows.filter((r) => r.hasDoubleOtRisk);

  const totalDailyRegHours = round2(filtered.reduce((s, r) => s + r.dailyRegularOtHours, 0));
  const totalExtraRegHours = round2(filtered.reduce((s, r) => s + r.extraRegularOtHours, 0));
  const totalRegHours = round2(filtered.reduce((s, r) => s + r.totalRegularOtHours, 0));
  const totalRegAmount = round2(filtered.reduce((s, r) => s + r.regularOtAmount, 0));
  const totalDailyHolHours = round2(filtered.reduce((s, r) => s + r.dailyHolidayOtHours, 0));
  const totalExtraHolHours = round2(filtered.reduce((s, r) => s + r.extraHolidayOtHours, 0));
  const totalHolHours = round2(filtered.reduce((s, r) => s + r.totalHolidayOtHours, 0));
  const totalHolAmount = round2(filtered.reduce((s, r) => s + r.holidayOtAmount, 0));
  const grandTotalOtAmount = round2(totalRegAmount + totalHolAmount);

  const buildExportDataset = () => {
    const headers = isEn
      ? [
          'SL',
          'Employee ID',
          'Name',
          'Department',
          'Designation',
          'Daily Reg. OT (hrs)',
          'Extra Reg. OT (hrs)',
          'Total Reg. OT (hrs)',
          `Reg. Rate (${currSym})`,
          `Regular OT Amount (${currSym})`,
          'Daily Hol. OT (hrs)',
          'Extra Hol. OT (hrs)',
          'Total Hol. OT (hrs)',
          `Hol. Rate (${currSym})`,
          `Holiday OT Amount (${currSym})`,
          `Total OT Amount (${currSym})`,
        ]
      : [
          'ক্রমিক',
          'কর্মী আইডি',
          'নাম',
          'ডিপার্টমেন্ট',
          'পদবি',
          'দৈনিক নিয়মিত OT (ঘ.)',
          'অতিরিক্ত নিয়মিত OT (ঘ.)',
          'মোট নিয়মিত OT (ঘ.)',
          `নিয়মিত OT রেট (${currSym})`,
          `নিয়মিত OT টাকা (${currSym})`,
          'দৈনিক ছুটির OT (ঘ.)',
          'অতিরিক্ত ছুটির OT (ঘ.)',
          'মোট ছুটির OT (ঘ.)',
          `ছুটির OT রেট (${currSym})`,
          `ছুটির OT টাকা (${currSym})`,
          `মোট OT টাকা (${currSym})`,
        ];

    const rows: (string | number)[][] = filtered.map((r, i) => [
      i + 1,
      r.employee.employeeId,
      r.employee.name,
      r.employee.department,
      r.employee.designation,
      r.dailyRegularOtHours,
      r.extraRegularOtHours,
      r.totalRegularOtHours,
      r.regularOtRate,
      r.regularOtAmount,
      r.dailyHolidayOtHours,
      r.extraHolidayOtHours,
      r.totalHolidayOtHours,
      r.holidayOtRate,
      r.holidayOtAmount,
      r.totalOtAmount,
    ]);

    if (rows.length > 0) {
      rows.push([
        '',
        isEn ? 'Total' : 'সর্বমোট (Total)',
        isEn ? `${filtered.length} staff` : `${filtered.length} জন`,
        '',
        '',
        totalDailyRegHours,
        totalExtraRegHours,
        totalRegHours,
        '',
        totalRegAmount,
        totalDailyHolHours,
        totalExtraHolHours,
        totalHolHours,
        '',
        totalHolAmount,
        grandTotalOtAmount,
      ]);
    }

    return {headers, rows};
  };

  const handleExportExcel = () => {
    setErrorMsg('');
    if (filtered.length === 0) {
      setErrorMsg(
        isEn ? 'No overtime data available to export.' : 'এক্সপোর্ট করার জন্য কোনো ওভারটাইম ডাটা নেই।'
      );
      return;
    }
    const {headers, rows} = buildExportDataset();
    exportToExcel(`Overtime_Sheet_${monthConfig.monthKey}.xlsx`, 'Overtime Sheet', headers, rows);
  };

  const handleExportCsv = () => {
    setErrorMsg('');
    if (filtered.length === 0) {
      setErrorMsg(
        isEn ? 'No overtime data available to export.' : 'এক্সপোর্ট করার জন্য কোনো ওভারটাইম ডাটা নেই।'
      );
      return;
    }
    const {headers, rows} = buildExportDataset();
    exportToCSV(`Overtime_Sheet_${monthConfig.monthKey}.csv`, headers, rows);
  };

  const todayYmd = new Date().toISOString().slice(0, 10);

  const openExtraModal = (row: CalculatedSalaryRow) => {
    setErrorMsg('');
    setModalError('');
    setExtraModal({
      open: true,
      row,
      extraRegularOtHours: String(row.extraRegularOtHours),
      extraHolidayOtHours: String(row.extraHolidayOtHours),
    });
  };

  const openDailyModal = (row: CalculatedSalaryRow) => {
    setErrorMsg('');
    setModalError('');
    setDailyModal({
      open: true,
      row,
      day: 1,
      regularOtHours: '0',
      holidayOtHours: '0',
    });
  };

  const handleSaveExtraOt = async (e: FormEvent) => {
    e.preventDefault();
    if (!extraModal.row) return;
    if (monthConfig.isLocked) {
      setModalError(isEn ? 'This month is locked.' : 'মাসটি লক করা আছে।');
      return;
    }

    const extraReg = Number(extraModal.extraRegularOtHours);
    const extraHol = Number(extraModal.extraHolidayOtHours);
    if (!Number.isFinite(extraReg) || extraReg < 0 || !Number.isFinite(extraHol) || extraHol < 0) {
      setModalError(
        isEn ? 'OT hours cannot be negative.' : 'OT ঘণ্টা ঋণাত্মক হতে পারবে না।'
      );
      return;
    }

    const existingAdj = adjustmentByEmp.get(extraModal.row.employee.employeeId);
    setSaving(true);
    setModalError('');
    try {
      const res = await apiFetch('/api/adjustments', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: monthConfig.monthKey,
          employeeId: extraModal.row.employee.employeeId,
          extraRegularOtHours: extraReg,
          extraHolidayOtHours: extraHol,
          attendanceBonus: existingAdj?.attendanceBonus ?? 0,
          attendanceBonusOverride: existingAdj?.attendanceBonusOverride ?? null,
          festivalBonus: existingAdj?.festivalBonus ?? 0,
          productionBonus: existingAdj?.productionBonus ?? 0,
          nightAllowance: existingAdj?.nightAllowance ?? 0,
          otherBonus: existingAdj?.otherBonus ?? 0,
          otherDeduction: existingAdj?.otherDeduction ?? 0,
          deductionNote: existingAdj?.deductionNote ?? '',
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setModalError(data.error || (isEn ? 'Save failed.' : 'সংরক্ষণ ব্যর্থ হয়েছে।'));
        return;
      }
      setExtraModal((prev) => ({...prev, open: false}));
      await onRefresh();
    } catch {
      setModalError(isEn ? 'Network error while saving OT.' : 'নেটওয়ার্ক ত্রুটি: OT সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDailyOt = async (e: FormEvent) => {
    e.preventDefault();
    if (!dailyModal.row) return;
    if (monthConfig.isLocked) {
      setModalError(isEn ? 'This month is locked.' : 'মাসটি লক করা আছে।');
      return;
    }

    const reg = Number(dailyModal.regularOtHours);
    const hol = Number(dailyModal.holidayOtHours);
    if (!Number.isFinite(reg) || reg < 0 || !Number.isFinite(hol) || hol < 0) {
      setModalError(
        isEn ? 'Daily OT hours cannot be negative.' : 'দৈনিক OT ঘণ্টা ঋণাত্মক হতে পারবে না।'
      );
      return;
    }

    const dow = new Date(monthConfig.year, monthConfig.month - 1, dailyModal.day).getDay();
    const isHoliday = monthConfig.weeklyHolidays.includes(dow);

    setSaving(true);
    setModalError('');
    try {
      const res = await apiFetch('/api/attendance/cell', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: monthConfig.monthKey,
          employeeId: dailyModal.row.employee.employeeId,
          day: dailyModal.day,
          status: isHoliday ? 'W' : 'P',
          regularOtHours: reg,
          holidayOtHours: hol,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setModalError(
          data.error || (isEn ? 'Failed to save daily OT.' : 'দৈনিক OT সংরক্ষণ করা যায়নি।')
        );
        return;
      }
      setDailyModal((prev) => ({...prev, open: false}));
      await onRefresh();
    } catch {
      setModalError(isEn ? 'Network error while saving daily OT.' : 'নেটওয়ার্ক ত্রুটি: দৈনিক OT সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Summary */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 no-print">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isEn ? 'Overtime (OT) Management' : 'ওভারটাইম (OT) ব্যবস্থাপনা'} —{' '}
              {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
              {isEn
                ? 'Regular OT and Holiday OT are calculated and tracked separately · Employees: '
                : 'Regular OT এবং Holiday OT আলাদাভাবে গণনা ও নিয়ন্ত্রণ করা হয় · কর্মী: '}
              <span className="font-mono-num font-semibold text-slate-800">{filtered.length}</span> /{' '}
              <span className="font-mono-num">{salaryRows.length}</span>
              {!isEn ? ' জন' : ''}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => triggerPrintPdf()}
              disabled={filtered.length === 0}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors"
            >
              <Printer className="h-4 w-4 text-slate-600" />
              <span>{isEn ? 'Print / PDF' : 'প্রিন্ট / PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filtered.length === 0}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <span>Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className={`${
                !canManage ? 'col-span-2 sm:col-span-1' : ''
              } inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors`}
            >
              <Download className="h-4 w-4 text-slate-600" />
              <span>CSV</span>
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                disabled={monthConfig.isLocked}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors"
              >
                <Upload className="h-4 w-4" />
                <span>{isEn ? 'Import Excel' : 'Excel ইমপোর্ট'}</span>
              </button>
            )}
            {monthConfig.isLocked && (
              <div className="col-span-2 sm:col-span-1 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 whitespace-nowrap shrink-0">
                <Lock className="h-4 w-4" />{' '}
                <span>{isEn ? 'Month Locked' : 'মাস লক করা'}</span>
              </div>
            )}
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">
              {isEn ? 'A. Total Regular OT' : 'A. মোট Regular OT'}
            </div>
            <div className="font-mono-num tabular-nums mt-1 text-xl font-bold text-slate-900">
              {formatHours(totalRegHours)} {isEn ? 'hrs' : 'ঘণ্টা'} ·{' '}
              {formatBDT(totalRegAmount, settings.currency)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {isEn ? 'Rate: ' : 'হার: '}
              {monthConfig.otFormulaMode === 'basic_based'
                ? isEn
                  ? '(Basic Salary ÷ 208) × 2'
                  : '(মূল বেতন ÷ ২০৮) × ২'
                : `${formatBDT(monthConfig.regularOtRate, settings.currency)} / ${isEn ? 'hr' : 'ঘণ্টা'}`}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">
              {isEn ? 'B. Total Holiday OT' : 'B. মোট Holiday OT'}
            </div>
            <div className="font-mono-num tabular-nums mt-1 text-xl font-bold text-sky-800">
              {formatHours(totalHolHours)} {isEn ? 'hrs' : 'ঘণ্টা'} ·{' '}
              {formatBDT(totalHolAmount, settings.currency)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {isEn ? 'Rate: ' : 'হার: '}
              {monthConfig.holidayOtMode === 'multiplier'
                ? `Regular Rate × ${monthConfig.holidayOtMultiplier}`
                : `${formatBDT(monthConfig.holidayOtRate, settings.currency)} / ${isEn ? 'hr' : 'ঘণ্টা'}`}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">
              {isEn ? 'Total Overtime Payable (Total OT)' : 'মোট ওভারটাইম টাকা (Total OT)'}
            </div>
            <div className="font-mono-num tabular-nums mt-1 text-xl font-bold text-teal-800">
              {formatBDT(grandTotalOtAmount, settings.currency)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Regular OT + Holiday OT</div>
          </div>
        </div>

        {/* Double Counting Warning */}
        {doubleOtRiskRows.length > 0 && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
            <div>
              {isEn ? (
                <>
                  <strong>Double-Counting Warning:</strong> {doubleOtRiskRows.length} employee(s) (
                  {doubleOtRiskRows.map((r) => r.employee.employeeId).join(', ')}) have hours entered
                  in both Daily Attendance OT and Extra Monthly OT. Please verify the same OT hours
                  are not counted twice.
                </>
              ) : (
                <>
                  <strong>ডাবল-কাউন্টিং সতর্কতা:</strong> {doubleOtRiskRows.length} জন শ্রমিকের (
                  {doubleOtRiskRows.map((r) => r.employee.employeeId).join(', ')}) দৈনিক হাজিরা OT এবং
                  অতিরিক্ত মাসিক OT উভয় ঘরেই ঘণ্টা যুক্ত রয়েছে। অনুগ্রহ করে নিশ্চিত হোন যে একই OT ঘণ্টা দুইবার গণনা করা হয়নি।
                </>
              )}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            {successMsg}
          </div>
        )}

        {/* Filter Bar */}
        <WorkerFilterBar
          filters={filters}
          onChange={setFilters}
          onReset={() => setFilters(createDefaultWorkerFilters())}
          employees={allEmployees}
          shifts={shifts}
          conditionOptions={isEn ? OT_CONDITION_OPTIONS_EN : OT_CONDITION_OPTIONS_BN}
          conditionDefaultLabel={isEn ? 'All OT Statuses' : 'সকল OT অবস্থা'}
          totalCount={salaryRows.length}
          filteredCount={filtered.length}
          language={settings.language}
        />
      </div>

      {/* View Mode Toggle and worker count */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between no-print px-1">
        <div className="text-xs text-slate-500 font-medium">
          {isEn ? 'Showing: ' : 'প্রদর্শিত হচ্ছে: '}
          <strong className="text-slate-800 font-mono-num">{filtered.length}</strong>{' '}
          {isEn ? 'employee(s)' : 'জন কর্মী'}
        </div>
        <ViewModeToggle mode={viewMode} onChange={setViewMode} language={settings.language} />
      </div>

      {/* OT Table / Card View (Printable Area) */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden print-container">
        <div className="print-only hidden border-b border-slate-300 px-4 py-3 text-slate-900">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-base font-bold text-slate-900">{settings.factoryName}</h1>
              {settings.factoryAddress && (
                <p className="text-[11px] text-slate-600">{settings.factoryAddress}</p>
              )}
              <p className="mt-1 text-xs font-semibold text-slate-800">
                {isEn
                  ? 'Overtime (Regular & Holiday OT) Calculation Sheet'
                  : 'ওভারটাইম (Regular ও Holiday OT) হিসাব শিট'}
              </p>
            </div>
            <div className="text-right text-[11px] text-slate-700 font-mono-num">
              <div>
                {isEn ? 'Month: ' : 'মাস: '}
                <strong>
                  {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
                </strong>
              </div>
              <div>
                Reg: <strong>{formatHours(totalRegHours)} {isEn ? 'h' : 'ঘ.'}</strong> · Hol:{' '}
                <strong>{formatHours(totalHolHours)} {isEn ? 'h' : 'ঘ.'}</strong> ·{' '}
                {isEn ? 'Total: ' : 'মোট: '}
                <strong>{formatBDT(grandTotalOtAmount, settings.currency)}</strong>
              </div>
              <div>
                {isEn
                  ? `Staff: ${filtered.length} · Printed: ${todayYmd}`
                  : `কর্মী: ${filtered.length} জন · প্রিন্ট: ${todayYmd}`}
              </div>
            </div>
          </div>
        </div>

        {filtered.length === 0 ? (
          <FilteredEmptyState
            hasActiveFilters={hasActiveFilters}
            onReset={() => setFilters(createDefaultWorkerFilters())}
            language={settings.language}
          />
        ) : (
          <>
            {/* Responsive Card View (Mobile / Tablet default) */}
            {viewMode === 'card' && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 p-4 no-print bg-slate-50/50">
                {otPagination.pagedItems.map((row) => (
                  <div
                    key={row.employee.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3 hover:border-slate-300 transition-colors"
                  >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <ClickableWorkerTrigger
                            employeeId={row.employee.employeeId}
                            label={row.employee.employeeId}
                            variant="id"
                            onOpenProfile={onOpenEmployeeProfile}
                            language={settings.language}
                          />
                          <span className="font-semibold text-slate-900 text-sm truncate">
                            {row.employee.name}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 truncate">
                          {row.employee.designation} · {row.employee.department}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[11px] text-slate-400 font-medium">
                          {isEn ? 'Total OT Pay' : 'মোট OT টাকা'}
                        </div>
                        <div className="text-base font-bold text-teal-700 font-mono-num">
                          {formatBDT(row.totalOtAmount, settings.currency)}
                        </div>
                      </div>
                    </div>

                    {/* Overtime breakdown in 2 columns */}
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 space-y-1">
                        <div className="font-semibold text-slate-700 text-[11px]">Regular OT</div>
                        <div className="text-slate-500 text-[11px] flex justify-between">
                          <span>{isEn ? 'Daily:' : 'দৈনিক:'}</span>
                          <strong className="text-slate-700 font-mono-num">
                            {formatHours(row.dailyRegularOtHours)} {isEn ? 'h' : 'ঘ.'}
                          </strong>
                        </div>
                        <div className="text-slate-500 text-[11px] flex justify-between">
                          <span>{isEn ? 'Extra:' : 'অতিরিক্ত:'}</span>
                          <strong className="text-slate-700 font-mono-num">
                            {formatHours(row.extraRegularOtHours)} {isEn ? 'h' : 'ঘ.'}
                          </strong>
                        </div>
                        <div className="border-t border-slate-200/60 pt-1 flex justify-between font-medium">
                          <span className="text-slate-600">{isEn ? 'Total:' : 'মোট OT:'}</span>
                          <span className="text-teal-700 font-mono-num font-bold">
                            {formatBDT(row.regularOtAmount, settings.currency)}
                          </span>
                        </div>
                      </div>

                      <div className="rounded-lg border border-sky-100 bg-sky-50/50 p-2.5 space-y-1">
                        <div className="font-semibold text-sky-900 text-[11px]">Holiday OT</div>
                        <div className="text-sky-700 text-[11px] flex justify-between">
                          <span>{isEn ? 'Daily:' : 'দৈনিক:'}</span>
                          <strong className="text-sky-900 font-mono-num">
                            {formatHours(row.dailyHolidayOtHours)} {isEn ? 'h' : 'ঘ.'}
                          </strong>
                        </div>
                        <div className="text-sky-700 text-[11px] flex justify-between">
                          <span>{isEn ? 'Extra:' : 'অতিরিক্ত:'}</span>
                          <strong className="text-sky-900 font-mono-num">
                            {formatHours(row.extraHolidayOtHours)} {isEn ? 'h' : 'ঘ.'}
                          </strong>
                        </div>
                        <div className="border-t border-sky-200/60 pt-1 flex justify-between font-medium">
                          <span className="text-sky-800">{isEn ? 'Total:' : 'মোট OT:'}</span>
                          <span className="text-sky-900 font-mono-num font-bold">
                            {formatBDT(row.holidayOtAmount, settings.currency)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Rates & Basic info */}
                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                      <span>
                        {isEn ? 'Basic: ' : 'মূল বেতন: '}
                        <strong className="font-mono-num text-slate-700">
                          {formatBDT(row.employee.basicSalary, settings.currency)}
                        </strong>
                      </span>
                      <span>
                        {isEn ? 'Reg Rate: ' : 'Reg রেট: '}
                        <strong className="font-mono-num text-slate-700">
                          {formatBDT(row.regularOtRate, settings.currency)}/{isEn ? 'h' : 'ঘ.'}
                        </strong>
                      </span>
                    </div>

                    {/* Mobile Touch Action Button Grid */}
                    {canManage && (
                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
                        <button
                          type="button"
                          disabled={monthConfig.isLocked}
                          onClick={() => openExtraModal(row)}
                          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors shadow-2xs"
                        >
                          <Edit2 className="h-3.5 w-3.5 text-teal-700" />
                          <span>{isEn ? 'Monthly OT' : 'মাসিক OT'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={monthConfig.isLocked}
                          onClick={() => openDailyModal(row)}
                          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-40 transition-colors shadow-2xs"
                        >
                          <Clock className="h-3.5 w-3.5 text-teal-700" />
                          <span>{isEn ? 'Daily OT' : 'দৈনিক OT'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Desktop Table View (Always available in print mode) */}
            <div ref={tableScrollRef} className={(viewMode === 'card' || viewMode === 'cards') ? 'hidden print:block overflow-x-auto print:overflow-visible' : 'overflow-x-auto lg:overflow-auto lg:max-h-[calc(100dvh-230px)] lg:min-h-[360px] print:max-h-none print:overflow-visible'}>
              <table className="w-full border-separate border-spacing-0 text-left text-xs print-wide-table">
                <thead className="bg-slate-50 text-slate-600 font-semibold">
                  <tr>
                    <th className="border-b border-slate-200 bg-slate-50 px-3 py-3 whitespace-nowrap md:sticky md:left-0 lg:sticky lg:top-0 md:border-r md:border-r-slate-200 z-30">
                      {isEn ? 'Employee' : 'শ্রমিক'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">
                      {isEn ? 'Daily Reg. OT' : 'দৈনিক নিয়মিত OT'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">
                      {isEn ? 'Extra Reg. OT' : 'অতিরিক্ত নিয়মিত OT'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">
                      {isEn ? 'Total Reg. h' : 'মোট নিয়মিত ঘ.'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">
                      {isEn ? 'Reg. Rate' : 'নিয়মিত হার'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">
                      {isEn ? 'Regular OT Pay' : 'নিয়মিত OT টাকা'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-l border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">
                      {isEn ? 'Daily Hol. OT' : 'দৈনিক ছুটির OT'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">
                      {isEn ? 'Extra Hol. OT' : 'অতিরিক্ত ছুটির OT'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">
                      {isEn ? 'Total Hol. h' : 'মোট ছুটির ঘ.'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">
                      {isEn ? 'Hol. Rate' : 'ছুটির হার'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">
                      {isEn ? 'Holiday OT Pay' : 'ছুটির OT টাকা'}
                    </th>
                    <th className="lg:sticky lg:top-0 z-20 border-b border-l border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">
                      {isEn ? 'Total OT Pay' : 'মোট OT টাকা'}
                    </th>
                    {canManage && (
                      <th className="md:sticky md:right-0 lg:top-0 z-30 border-b border-l border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap no-print">
                        {isEn ? 'Edit' : 'সম্পাদনা'}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {otPagination.pagedItems.map((row) => (
                    <tr key={row.employee.id} className="group bg-white hover:bg-slate-50">
                      <td className="border-b border-slate-100 group-last:border-b-0 bg-white group-hover:bg-slate-50 px-3 py-2.5 md:sticky md:left-0 md:border-r md:border-r-slate-200 z-10">
                        <div className="flex items-center flex-wrap">
                          <ClickableWorkerTrigger
                            employeeId={row.employee.employeeId}
                            label={row.employee.employeeId}
                            variant="id"
                            onOpenProfile={onOpenEmployeeProfile}
                            language={settings.language}
                          />
                          {row.hasDoubleOtRisk && (
                            <span className="ml-1.5 text-[11px] font-semibold text-amber-700">
                              [{isEn ? 'Alert' : 'সতর্কতা'}]
                            </span>
                          )}
                        </div>
                        <div className="max-w-[160px] truncate">
                          <ClickableWorkerTrigger
                            employeeId={row.employee.employeeId}
                            label={row.employee.name}
                            variant="name"
                            onOpenProfile={onOpenEmployeeProfile}
                            language={settings.language}
                            className="max-w-[160px] truncate block text-slate-600"
                            title={row.employee.name}
                          />
                        </div>
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right text-slate-700">
                        {formatHours(row.dailyRegularOtHours)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right text-slate-700">
                        {formatHours(row.extraRegularOtHours)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right font-semibold text-slate-900">
                        {formatHours(row.totalRegularOtHours)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right text-slate-500 whitespace-nowrap">
                        {formatBDT(row.regularOtRate, settings.currency)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                        {formatBDT(row.regularOtAmount, settings.currency)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right border-l border-l-slate-200 text-sky-700 whitespace-nowrap">
                        {formatHours(row.dailyHolidayOtHours)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right text-sky-700 whitespace-nowrap">
                        {formatHours(row.extraHolidayOtHours)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right font-semibold text-sky-900 whitespace-nowrap">
                        {formatHours(row.totalHolidayOtHours)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right text-slate-500 whitespace-nowrap">
                        {formatBDT(row.holidayOtRate, settings.currency)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right font-semibold text-sky-900 whitespace-nowrap">
                        {formatBDT(row.holidayOtAmount, settings.currency)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right border-l border-l-slate-200 font-bold text-teal-700 whitespace-nowrap">
                        {formatBDT(row.totalOtAmount, settings.currency)}
                      </td>
                      {canManage && (
                        <td className="md:sticky md:right-0 z-10 border-b border-l border-b-slate-100 group-last:border-b-0 border-l-slate-200 bg-white group-hover:bg-slate-50 px-3 py-2.5 text-right whitespace-nowrap no-print">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={monthConfig.isLocked}
                              onClick={() => openDailyModal(row)}
                              title={isEn ? 'Daily OT Input' : 'দৈনিক OT ইনপুট'}
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              <Clock className="inline h-3 w-3 mr-1" />
                              {isEn ? 'Daily' : 'দৈনিক'}
                            </button>
                            <button
                              type="button"
                              disabled={monthConfig.isLocked}
                              onClick={() => openExtraModal(row)}
                              title={isEn ? 'Extra Monthly OT' : 'অতিরিক্ত মাসিক OT'}
                              className="rounded bg-teal-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                            >
                              <Edit2 className="inline h-3 w-3 mr-1" />
                              {isEn ? 'Monthly' : 'মাসিক'}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 font-semibold text-slate-900">
                  <tr>
                    <td className="border-t-2 border-slate-200 bg-slate-50 px-3 py-2.5 md:sticky md:left-0 md:border-r md:border-r-slate-200 z-10">
                      {isEn ? `Total (${filtered.length} staff)` : `সর্বমোট (${filtered.length} জন)`}
                    </td>
                    <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right">
                      {formatHours(totalDailyRegHours)}
                    </td>
                    <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right">
                      {formatHours(totalExtraRegHours)}
                    </td>
                    <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right">
                      {formatHours(totalRegHours)}
                    </td>
                    <td className="border-t-2 border-slate-200 bg-slate-50 px-3 py-2.5 text-right text-slate-400">—</td>
                    <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                      {formatBDT(totalRegAmount, settings.currency)}
                    </td>
                    <td className="border-t-2 border-l border-t-slate-200 border-l-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right text-sky-800 whitespace-nowrap">
                      {formatHours(totalDailyHolHours)}
                    </td>
                    <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right text-sky-800 whitespace-nowrap">
                      {formatHours(totalExtraHolHours)}
                    </td>
                    <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right text-sky-900 whitespace-nowrap">
                      {formatHours(totalHolHours)}
                    </td>
                    <td className="border-t-2 border-slate-200 bg-slate-50 px-3 py-2.5 text-right text-slate-400">—</td>
                    <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right text-sky-900 whitespace-nowrap">
                      {formatBDT(totalHolAmount, settings.currency)}
                    </td>
                    <td className="border-t-2 border-l border-t-slate-200 border-l-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right font-bold text-teal-800 whitespace-nowrap">
                      {formatBDT(grandTotalOtAmount, settings.currency)}
                    </td>
                    {canManage && (
                      <td className="md:sticky md:right-0 z-10 border-t-2 border-l border-t-slate-200 border-l-slate-200 bg-slate-50 px-3 py-2.5 no-print" />
                    )}
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="px-3 pb-3 sm:px-4 print:hidden">
              <TablePagination
                page={otPagination.page}
                pageSize={otPagination.pageSize}
                totalItems={otPagination.totalItems}
                totalPages={otPagination.totalPages}
                startIndex={otPagination.startIndex}
                endIndex={otPagination.endIndex}
                onPageChange={otPagination.setPage}
                onPageSizeChange={otPagination.setPageSize}
                isEn={isEn}
                className="mt-0"
              />
            </div>
          </>
        )}
      </div>

      {/* Extra Monthly OT Modal */}
      {extraModal.open && extraModal.row && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  {isEn ? 'Edit Extra Monthly OT' : 'অতিরিক্ত মাসিক OT সম্পাদনা'}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {extraModal.row.employee.employeeId} · {extraModal.row.employee.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExtraModal((p) => ({...p, open: false}))}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveExtraOt} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {modalError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {modalError}
                  </div>
                )}
                {(extraModal.row.dailyRegularOtHours > 0 ||
                  extraModal.row.dailyHolidayOtHours > 0) && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    {isEn ? (
                      <>
                        <strong>Note:</strong> This employee already has{' '}
                        <strong>{formatHours(extraModal.row.dailyRegularOtHours)}</strong> hrs Regular
                        OT and <strong>{formatHours(extraModal.row.dailyHolidayOtHours)}</strong> hrs
                        Holiday OT from daily attendance. Enter only additional hours here to avoid
                        double-counting.
                      </>
                    ) : (
                      <>
                        <strong>সতর্কতা:</strong> এই শ্রমিকের দৈনিক হাজিরা থেকে ইতিমধ্যেই{' '}
                        <strong>{formatHours(extraModal.row.dailyRegularOtHours)}</strong> ঘ. Regular
                        OT এবং <strong>{formatHours(extraModal.row.dailyHolidayOtHours)}</strong> ঘ.
                        Holiday OT গণনা হয়েছে। একই ঘণ্টা দুইবার গণনা এড়াতে এখানে শুধুমাত্র অতিরিক্ত ঘণ্টা লিখুন।
                      </>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Extra Monthly Regular OT (hrs)' : 'অতিরিক্ত মাসিক Regular OT (ঘণ্টা)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={extraModal.extraRegularOtHours}
                    onChange={(e) =>
                      setExtraModal((p) => ({...p, extraRegularOtHours: e.target.value}))
                    }
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Extra Monthly Holiday OT (hrs)' : 'অতিরিক্ত মাসিক Holiday OT (ঘণ্টা)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={extraModal.extraHolidayOtHours}
                    onChange={(e) =>
                      setExtraModal((p) => ({...p, extraHolidayOtHours: e.target.value}))
                    }
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 border-t border-slate-200 bg-white px-4 py-3.5 sm:flex sm:items-center sm:justify-end sm:gap-3 sm:px-5">
                <button
                  type="button"
                  onClick={() => setExtraModal((p) => ({...p, open: false}))}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
                >
                  {saving
                    ? isEn
                      ? 'Saving...'
                      : 'সংরক্ষণ হচ্ছে...'
                    : isEn
                      ? 'Save'
                      : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Daily OT Modal */}
      {dailyModal.open && dailyModal.row && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  {isEn ? 'Daily OT Entry' : 'দৈনিক OT এন্ট্রি'}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {dailyModal.row.employee.employeeId} · {dailyModal.row.employee.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDailyModal((p) => ({...p, open: false}))}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDailyOt} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {modalError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {modalError}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Select Date' : 'তারিখ নির্বাচন করুন'}
                  </label>
                  <select
                    value={dailyModal.day}
                    onChange={(e) => setDailyModal((p) => ({...p, day: Number(e.target.value)}))}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    {Array.from({length: totalDays}, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        {isEn ? `Day ${d}` : `তারিখ ${d}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Regular OT (hrs)' : 'Regular OT (ঘণ্টা)'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="24"
                      step="0.5"
                      value={dailyModal.regularOtHours}
                      onChange={(e) =>
                        setDailyModal((p) => ({...p, regularOtHours: e.target.value}))
                      }
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Holiday OT (hrs)' : 'Holiday OT (ঘণ্টা)'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="24"
                      step="0.5"
                      value={dailyModal.holidayOtHours}
                      onChange={(e) =>
                        setDailyModal((p) => ({...p, holidayOtHours: e.target.value}))
                      }
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 border-t border-slate-200 bg-white px-4 py-3.5 sm:flex sm:items-center sm:justify-end sm:gap-3 sm:px-5">
                <button
                  type="button"
                  onClick={() => setDailyModal((p) => ({...p, open: false}))}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
                >
                  {saving
                    ? isEn
                      ? 'Saving...'
                      : 'সংরক্ষণ হচ্ছে...'
                    : isEn
                      ? 'Save'
                      : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <OtImportModal
        open={importModalOpen}
        settings={settings}
        monthConfig={monthConfig}
        salaryRows={salaryRows}
        filteredRows={filtered}
        adjustments={adjustments}
        onClose={() => setImportModalOpen(false)}
        onSuccess={async ({updatedCount, skippedCount}) => {
          await onRefresh();
          setSuccessMsg(
            isEn
              ? skippedCount > 0
                ? `Excel/CSV import complete: saved OT for ${updatedCount} employee(s) and kept ${skippedCount} existing employee(s) unchanged.`
                : `Successfully imported extra monthly OT for ${updatedCount} employee(s) from Excel/CSV.`
              : skippedCount > 0
                ? `Excel/CSV ইমপোর্ট সম্পন্ন: ${updatedCount} জন কর্মীর OT সংরক্ষিত ও ${skippedCount} জন বিদ্যমান কর্মী অপরিবর্তিত রাখা হয়েছে।`
                : `Excel/CSV থেকে ${updatedCount} জন কর্মীর অতিরিক্ত মাসিক OT সফলভাবে ইমপোর্ট করা হয়েছে।`
          );
        }}
      />
    </div>
  );
}
