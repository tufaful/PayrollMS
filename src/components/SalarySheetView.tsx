import {
  AlertTriangle,
  Download,
  Eye,
  FileSpreadsheet,
  Printer,
  Receipt,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {type PageSizeOption} from '../hooks/usePagination';
import {apiFetch} from '../utils/authClient';
import TablePagination from './TablePagination';
import {formatBDT, formatHours, formatMonthLabel, formatNum, getCurrencySymbol} from '../shared/formatters';
import {
  normalizeStaffCategory,
  resolveEmployeePaymentDisplay,
  round2,
  STAFF_CATEGORY_LABELS,
  type AppSettings,
  type CalculatedSalaryRow,
  type Employee,
  type EmployeeModuleDeepLink,
  type EmployeeRecurringItem,
  type EmployeeSettlement,
  type MonthConfig,
  type PaymentMethodDefinition,
  type PfLedgerEntry,
  type RosterEntry,
  type SalaryArrear,
  type ShiftDefinition,
  type TdsChallan,
} from '../shared/payrollEngine';
import {exportToCSV, exportToExcel, triggerPrintPdf} from '../utils/exportUtils';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import PayrollCompliancePanel, {type CompliancePanelTab} from './PayrollCompliancePanel';
import ViewModeToggle, {useResponsiveViewMode} from './ViewModeToggle';
import WorkerFilterBar, {
  createDefaultWorkerFilters,
  FilteredEmptyState,
  hasActiveWorkerFilters,
  type ConditionFilterOption,
  type WorkerFilterState,
} from './WorkerFilterBar';

interface SalarySheetTotals {
  basic: number;
  houseRent: number;
  medical: number;
  transport: number;
  otherAllow: number;
  gross: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  weeklyHolidayDays: number;
  paidLeaveDays: number;
  publicHolidayDays: number;
  regOtHours: number;
  regOtAmount: number;
  holOtHours: number;
  holOtAmount: number;
  attBonus: number;
  festBonus: number;
  prodBonus: number;
  nightAllow: number;
  otherBonus: number;
  totalBonus: number;
  recAllow: number;
  arrearAmt: number;
  attDed: number;
  lateDed: number;
  otherDed: number;
  recDed: number;
  loanDed: number;
  taxDed: number;
  pfDed: number;
  totalDed: number;
  net: number;
  deficitTotal: number;
  deficitCount: number;
  preJoinCount: number;
}

const EMPTY_TOTALS: SalarySheetTotals = {
  basic: 0,
  houseRent: 0,
  medical: 0,
  transport: 0,
  otherAllow: 0,
  gross: 0,
  presentDays: 0,
  absentDays: 0,
  halfDays: 0,
  weeklyHolidayDays: 0,
  paidLeaveDays: 0,
  publicHolidayDays: 0,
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
  recAllow: 0,
  arrearAmt: 0,
  attDed: 0,
  lateDed: 0,
  otherDed: 0,
  recDed: 0,
  loanDed: 0,
  taxDed: 0,
  pfDed: 0,
  totalDed: 0,
  net: 0,
  deficitTotal: 0,
  deficitCount: 0,
  preJoinCount: 0,
};

const getSalaryConditionOptionsBn = (sym: string): ConditionFilterOption[] => [
  {value: 'HAS_OT', label: 'ওভারটাইম (OT) আছে'},
  {value: 'HAS_BONUS', label: `বোনাস প্রাপ্য (${sym} > 0)`},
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
  employees?: Employee[];
  shifts?: ShiftDefinition[];
  rosterEntries?: RosterEntry[];
  paymentMethods?: PaymentMethodDefinition[];
  recurringItems?: EmployeeRecurringItem[];
  salaryArrears?: SalaryArrear[];
  pfLedger?: PfLedgerEntry[];
  tdsChallans?: TdsChallan[];
  settlements?: EmployeeSettlement[];
  canManagePayroll?: boolean;
  canManageTdsChallans?: boolean;
  deepLink?: EmployeeModuleDeepLink | null;
  revision?: number;
  onRefresh?: () => Promise<void>;
  onOpenPayslip: (employeeId: string) => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
  onNavigateModule?: (link: Omit<EmployeeModuleDeepLink, 'nonce'>) => void;
}

export default function SalarySheetView({
  settings,
  monthConfig,
  salaryRows,
  employees = [],
  shifts = [],
  rosterEntries: _rosterEntries = [],
  paymentMethods = [],
  recurringItems = [],
  salaryArrears = [],
  pfLedger = [],
  tdsChallans = [],
  settlements = [],
  canManagePayroll = false,
  canManageTdsChallans = canManagePayroll,
  deepLink = null,
  revision = 0,
  onRefresh,
  onOpenPayslip,
  onOpenEmployeeProfile,
  onNavigateModule,
}: SalarySheetViewProps) {
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency);
  const conditionOptions = useMemo(
    () => (isEn ? getSalaryConditionOptionsEn(currSym) : getSalaryConditionOptionsBn(currSym)),
    [isEn, currSym]
  );

  const [sheetSubTab, setSheetSubTab] = useState<'sheet' | CompliancePanelTab>('sheet');
  const [filters, setFilters] = useState<WorkerFilterState>(() => createDefaultWorkerFilters());

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'salary-sheet') return;
    const validSubTabs: Array<'sheet' | CompliancePanelTab> = [
      'sheet',
      'recurring',
      'arrears',
      'pf-ledger',
      'tds-challans',
    ];
    if (deepLink.subTab && validSubTabs.includes(deepLink.subTab as 'sheet' | CompliancePanelTab)) {
      setSheetSubTab(deepLink.subTab as 'sheet' | CompliancePanelTab);
    } else {
      setSheetSubTab('sheet');
    }
    if (deepLink.employeeId) {
      setFilters((prev) => ({...prev, search: deepLink.employeeId}));
      setDebouncedSearch(deepLink.employeeId.trim());
    }
  }, [deepLink]);
  const [detailRow, setDetailRow] = useState<CalculatedSalaryRow | null>(null);
  const [viewMode, setViewMode] = useResponsiveViewMode();

  useEscapeKey(Boolean(detailRow), () => setDetailRow(null));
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

  const allEmployees = useMemo(
    () => (employees.length > 0 ? employees : salaryRows.map((r) => r.employee)),
    [employees, salaryRows]
  );
  const hasActiveFilters = hasActiveWorkerFilters(filters);

  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(25);
  const [serverRows, setServerRows] = useState<CalculatedSalaryRow[]>(() => salaryRows.slice(0, 25));
  const [serverTotals, setServerTotals] = useState<SalarySheetTotals | null>(null);
  const [serverTotal, setServerTotal] = useState<number>(salaryRows.length);
  const [serverOverallTotal, setServerOverallTotal] = useState<number>(salaryRows.length);
  const [serverTotalPages, setServerTotalPages] = useState<number>(
    Math.max(1, Math.ceil(salaryRows.length / 25))
  );
  const [serverDepartments, setServerDepartments] = useState<string[]>([]);
  const [serverSections, setServerSections] = useState<string[]>([]);
  const [serverDesignations, setServerDesignations] = useState<string[]>([]);
  const [printRows, setPrintRows] = useState<CalculatedSalaryRow[] | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const pageAbortRef = useRef<AbortController | null>(null);
  const pageReqSeqRef = useRef<number>(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(filters.search.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [filters.search]);

  const filterResetKey = `${monthConfig.monthKey}|${debouncedSearch}|${filters.deptFilter}|${filters.shiftFilter}|${filters.sectionFilter}|${filters.categoryFilter}|${filters.designationFilter}|${filters.conditionFilter}`;
  const prevFilterKeyRef = useRef<string>(filterResetKey);
  useEffect(() => {
    if (prevFilterKeyRef.current !== filterResetKey) {
      prevFilterKeyRef.current = filterResetKey;
      setPage(1);
    }
  }, [filterResetKey]);

  const buildSalaryPagedParams = useCallback(
    (targetPage: number, targetPageSize: PageSizeOption) => {
      const params = new URLSearchParams({
        year: String(monthConfig.year),
        month: String(monthConfig.month),
        page: String(targetPage),
        pageSize: String(targetPageSize),
      });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (filters.deptFilter !== 'ALL') params.set('department', filters.deptFilter);
      if (filters.sectionFilter !== 'ALL') params.set('section', filters.sectionFilter);
      if (filters.designationFilter !== 'ALL') params.set('designation', filters.designationFilter);
      if (filters.categoryFilter !== 'ALL') params.set('category', filters.categoryFilter);
      if (filters.shiftFilter !== 'ALL') params.set('shift', filters.shiftFilter);
      if (filters.conditionFilter !== 'ALL') params.set('condition', filters.conditionFilter);
      return params;
    },
    [
      monthConfig.year,
      monthConfig.month,
      debouncedSearch,
      filters.deptFilter,
      filters.sectionFilter,
      filters.designationFilter,
      filters.categoryFilter,
      filters.shiftFilter,
      filters.conditionFilter,
    ]
  );

  useEffect(() => {
    if (sheetSubTab !== 'sheet' && !onNavigateModule) return;
    const controller = new AbortController();
    pageAbortRef.current?.abort();
    pageAbortRef.current = controller;
    const seq = ++pageReqSeqRef.current;

    const params = buildSalaryPagedParams(page, pageSize);
    apiFetch(`/api/salary/paged?${params.toString()}`, {signal: controller.signal})
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          rows?: CalculatedSalaryRow[];
          totals?: SalarySheetTotals;
          total?: number;
          overallTotal?: number;
          page?: number;
          totalPages?: number;
          departments?: string[];
          sections?: string[];
          designations?: string[];
        };
        if (seq !== pageReqSeqRef.current) return;
        setServerRows(Array.isArray(data.rows) ? data.rows : []);
        if (data.totals) setServerTotals(data.totals);
        setServerTotal(Number(data.total) || 0);
        setServerOverallTotal(Number(data.overallTotal) || 0);
        setServerTotalPages(Math.max(1, Number(data.totalPages) || 1));
        if (Array.isArray(data.departments)) setServerDepartments(data.departments);
        if (Array.isArray(data.sections)) setServerSections(data.sections);
        if (Array.isArray(data.designations)) setServerDesignations(data.designations);
        if (typeof data.page === 'number' && data.page !== page) {
          setPage(data.page);
        }
      })
      .catch((err) => {
        if (err instanceof Error && err.name === 'AbortError') return;
      });

    return () => controller.abort();
  }, [sheetSubTab, onNavigateModule, buildSalaryPagedParams, page, pageSize, salaryRows, revision]);

  useEffect(() => {
    const handleAfterPrint = () => setPrintRows(null);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  const fallbackTotals = useMemo(() => {
    return salaryRows.reduce<SalarySheetTotals>(
      (acc, r) => ({
        basic: round2(acc.basic + r.employee.basicSalary),
        houseRent: round2(acc.houseRent + r.employee.houseRent),
        medical: round2(acc.medical + r.employee.medicalAllowance),
        transport: round2(acc.transport + r.employee.transportAllowance),
        otherAllow: round2(acc.otherAllow + r.employee.otherAllowance),
        gross: round2(acc.gross + r.grossSalary),
        presentDays: round2(acc.presentDays + r.presentDays),
        absentDays: round2(acc.absentDays + r.absentDays),
        halfDays: round2(acc.halfDays + r.halfDays),
        weeklyHolidayDays: round2(acc.weeklyHolidayDays + r.weeklyHolidayDays),
        paidLeaveDays: round2(acc.paidLeaveDays + r.paidLeaveDays),
        publicHolidayDays: round2(acc.publicHolidayDays + r.publicHolidayDays),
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
        recAllow: round2(acc.recAllow + (r.recurringAllowance || 0)),
        arrearAmt: round2(acc.arrearAmt + (r.arrearAmount || 0)),
        attDed: round2(acc.attDed + r.attendanceDeduction),
        lateDed: round2(acc.lateDed + (r.latePenaltyAmount || 0)),
        otherDed: round2(acc.otherDed + r.otherDeduction),
        recDed: round2(acc.recDed + (r.recurringDeduction || 0)),
        loanDed: round2(acc.loanDed + (r.loanDeduction || 0)),
        taxDed: round2(acc.taxDed + (r.taxDeduction || 0)),
        pfDed: round2(acc.pfDed + (r.pfEmployeeDeduction || 0)),
        totalDed: round2(acc.totalDed + r.totalDeduction),
        net: round2(acc.net + r.netSalary),
        deficitTotal: round2(acc.deficitTotal + (r.deficitAmount || 0)),
        deficitCount: acc.deficitCount + ((r.deficitAmount || 0) > 0 ? 1 : 0),
        preJoinCount: acc.preJoinCount + ((r.preJoiningDays || 0) > 0 ? 1 : 0),
      }),
      {...EMPTY_TOTALS}
    );
  }, [salaryRows]);

  const totals = serverTotals ?? fallbackTotals;
  const displayRows = printRows ?? serverRows;
  const startIndex =
    printRows || serverTotal === 0 || pageSize === 'all' ? 0 : (page - 1) * pageSize;
  const endIndex =
    serverTotal === 0
      ? 0
      : printRows || pageSize === 'all'
        ? serverTotal
        : Math.min(serverTotal, startIndex + serverRows.length);

  const handlePageChange = (nextPage: number) => {
    const clamped = Math.min(Math.max(1, nextPage), serverTotalPages);
    setPage(clamped);
    if (tableScrollRef.current && tableScrollRef.current.scrollTop > 0) {
      tableScrollRef.current.scrollTop = 0;
    }
  };

  const handlePageSizeChange = (nextSize: PageSizeOption) => {
    setPageSize(nextSize);
    setPage(1);
    if (tableScrollRef.current && tableScrollRef.current.scrollTop > 0) {
      tableScrollRef.current.scrollTop = 0;
    }
  };

  const handleResetFilters = () => {
    setFilters(createDefaultWorkerFilters());
    setDebouncedSearch('');
  };

  const showRecAllowCol = totals.recAllow > 0;
  const showArrearCol = totals.arrearAmt > 0;
  const showLateCol = totals.lateDed > 0;
  const showRecDedCol = totals.recDed > 0;
  const showTaxCol = totals.taxDed > 0;
  const showPfCol = totals.pfDed > 0;

  const buildExportDataset = (exportRows: CalculatedSalaryRow[], exportTotals: SalarySheetTotals) => {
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
      'Recurring Allowance',
      'Salary Arrears',
      'Attendance Deduction',
      'Late Penalty',
      'Other Deduction',
      'Recurring Deduction',
      'Advance / Loan EMI',
      'Income Tax (TDS)',
      'PF (Employee)',
      'Total Deduction',
      'Net Salary',
    ];

    const rows = exportRows.map((r, i) => {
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
        r.recurringAllowance || 0,
        r.arrearAmount || 0,
        r.attendanceDeduction,
        r.latePenaltyAmount || 0,
        r.otherDeduction,
        r.recurringDeduction || 0,
        r.loanDeduction || 0,
        r.taxDeduction || 0,
        r.pfEmployeeDeduction || 0,
        r.totalDeduction,
        r.netSalary,
      ];
    });

    if (rows.length > 0) {
      rows.push([
        '',
        isEn ? 'Total' : 'সর্বমোট (Total)',
        isEn ? `${exportRows.length} staff` : `${exportRows.length} জন`,
        '',
        '',
        '',
        exportTotals.basic,
        exportTotals.houseRent,
        exportTotals.medical,
        exportTotals.transport,
        exportTotals.otherAllow,
        exportTotals.gross,
        exportTotals.presentDays,
        exportTotals.absentDays,
        exportTotals.halfDays,
        exportTotals.weeklyHolidayDays,
        exportTotals.paidLeaveDays,
        exportTotals.publicHolidayDays,
        exportTotals.regOtHours,
        exportTotals.regOtAmount,
        exportTotals.holOtHours,
        exportTotals.holOtAmount,
        exportTotals.attBonus,
        exportTotals.festBonus,
        exportTotals.prodBonus,
        exportTotals.nightAllow,
        exportTotals.otherBonus,
        exportTotals.totalBonus,
        exportTotals.recAllow,
        exportTotals.arrearAmt,
        exportTotals.attDed,
        exportTotals.lateDed,
        exportTotals.otherDed,
        exportTotals.recDed,
        exportTotals.loanDed,
        exportTotals.taxDed,
        exportTotals.pfDed,
        exportTotals.totalDed,
        exportTotals.net,
      ]);
    }

    return {headers, rows};
  };

  const fetchAllMatchingForExport = async (): Promise<{
    rows: CalculatedSalaryRow[];
    totals: SalarySheetTotals;
  }> => {
    if (pageSize === 'all' || serverTotal <= serverRows.length) {
      return {rows: serverRows, totals};
    }
    const params = buildSalaryPagedParams(1, 'all');
    const res = await apiFetch(`/api/salary/paged?${params.toString()}`);
    if (!res.ok) {
      return {rows: serverRows, totals};
    }
    const data = (await res.json()) as {
      rows?: CalculatedSalaryRow[];
      totals?: SalarySheetTotals;
    };
    return {
      rows: Array.isArray(data.rows) ? data.rows : serverRows,
      totals: data.totals || totals,
    };
  };

  const handleExportExcel = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const {rows: allRows, totals: allTotals} = await fetchAllMatchingForExport();
      const {headers, rows} = buildExportDataset(allRows, allTotals);
      exportToExcel(
        `Salary_Sheet_${monthConfig.monthKey}.xlsx`,
        `Salary_${monthConfig.monthKey}`,
        headers,
        rows
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportCsv = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const {rows: allRows, totals: allTotals} = await fetchAllMatchingForExport();
      const {headers, rows} = buildExportDataset(allRows, allTotals);
      exportToCSV(`Salary_Sheet_${monthConfig.monthKey}.csv`, headers, rows);
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrintPdf = async () => {
    if (isExporting) return;
    if (serverTotal <= serverRows.length) {
      triggerPrintPdf();
      return;
    }
    setIsExporting(true);
    try {
      const {rows: allRows} = await fetchAllMatchingForExport();
      flushSync(() => {
        setPrintRows(allRows);
      });
      triggerPrintPdf();
    } finally {
      setIsExporting(false);
      window.setTimeout(() => setPrintRows(null), 500);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation / Shortcut Strip to Canonical Modules */}
      {onNavigateModule ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs no-print">
          <span className="font-medium text-slate-500">
            {isEn ? 'Quick Shortcuts:' : 'দ্রুত শর্টকাট:'}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNavigateModule({tab: 'adjustments', subTab: 'recurring', employeeId: ''})}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
            >
              {isEn ? `Recurring Items (${recurringItems.length})` : `স্থায়ী ভাতা/কর্তন (${recurringItems.length})`}
            </button>
            <button
              type="button"
              onClick={() => onNavigateModule({tab: 'adjustments', subTab: 'arrears', employeeId: ''})}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
            >
              {isEn ? `Arrears (${salaryArrears.length})` : `বকেয়া (${salaryArrears.length})`}
            </button>
            <button
              type="button"
              onClick={() => onNavigateModule({tab: 'pf-tax', subTab: 'pf-ledger', employeeId: ''})}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
            >
              {isEn ? `PF Ledger (${pfLedger.length})` : `PF লেজার (${pfLedger.length})`}
            </button>
            <button
              type="button"
              onClick={() => onNavigateModule({tab: 'pf-tax', subTab: 'tds-challans', employeeId: ''})}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
            >
              {isEn ? `TDS Challans (${tdsChallans.length})` : `TDS চালান (${tdsChallans.length})`}
            </button>
          </div>
        </div>
      ) : (
        <div
          role="tablist"
          aria-label={isEn ? 'Salary Sheet Views' : 'বেতন শিট বিভাগ'}
          className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 no-print"
        >
          {(
            [
              {id: 'sheet', en: 'Salary Sheet', bn: 'বেতন শিট'},
              {id: 'recurring', en: `Recurring Items (${recurringItems.length})`, bn: `স্থায়ী ভাতা/কর্তন (${recurringItems.length})`},
              {id: 'arrears', en: `Arrears (${salaryArrears.length})`, bn: `বকেয়া (${salaryArrears.length})`},
              {id: 'pf-ledger', en: `PF Ledger (${pfLedger.length})`, bn: `PF লেজার (${pfLedger.length})`},
              {id: 'tds-challans', en: `TDS Challans (${tdsChallans.length})`, bn: `TDS চালান (${tdsChallans.length})`},
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={sheetSubTab === tab.id}
              onClick={() => setSheetSubTab(tab.id)}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                sheetSubTab === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn ? tab.en : tab.bn}
            </button>
          ))}
        </div>
      )}

      {sheetSubTab !== 'sheet' && !onNavigateModule ? (
        <PayrollCompliancePanel
          activeTab={sheetSubTab}
          settings={settings}
          monthConfig={monthConfig}
          employees={employees.length > 0 ? employees : allEmployees}
          salaryRows={salaryRows}
          recurringItems={recurringItems}
          salaryArrears={salaryArrears}
          pfLedger={pfLedger}
          tdsChallans={tdsChallans}
          settlements={settlements}
          canManage={canManagePayroll}
          canManageTdsChallans={canManageTdsChallans}
          initialSearch={
            deepLink?.tab === 'salary-sheet' && sheetSubTab !== 'tds-challans'
              ? deepLink.employeeId
              : undefined
          }
          deepLinkNonce={deepLink?.tab === 'salary-sheet' ? deepLink.nonce : undefined}
          onRefresh={onRefresh || (async () => {})}
          onOpenEmployeeProfile={onOpenEmployeeProfile}
        />
      ) : (
        <>
      {/* Header & Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 no-print">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isEn ? 'Monthly Salary Sheet' : 'মাসিক বেতন শিট (Salary Sheet)'} — {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
            </h2>
            <p className="text-sm text-slate-500">
              {isEn ? `Total ${serverTotal} staff · Total Net Payable: ` : `মোট ${serverTotal} জন শ্রমিক · মোট নিট প্রদেয়: `}
              <span className="font-mono-num font-bold text-teal-700">
                {formatBDT(totals.net, settings.currency)}
              </span>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={serverTotal === 0 || isExporting}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={serverTotal === 0 || isExporting}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors"
            >
              <Download className="h-4 w-4" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={serverTotal === 0 || isExporting}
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
          onReset={handleResetFilters}
          employees={allEmployees}
          shifts={shifts}
          departmentsList={serverDepartments}
          sectionsList={serverSections}
          designationsList={serverDesignations}
          conditionOptions={conditionOptions}
          conditionDefaultLabel={isEn ? 'All Salary & Payment Statuses' : 'সকল বেতন ও পেমেন্ট অবস্থা'}
          totalCount={serverOverallTotal}
          filteredCount={serverTotal}
          language={settings.language}
        />

        {/* Summary totals strip */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 border-t border-slate-100 pt-4 text-xs">
          <div>
            <span className="text-slate-500">{isEn ? 'Total Basic' : 'মোট মূল বেতন'}</span>
            <div className="font-mono-num font-bold text-slate-900">{formatBDT(totals.basic, settings.currency)}</div>
          </div>
          <div>
            <span className="text-slate-500">{isEn ? 'Total Gross' : 'মোট গ্রস বেতন'}</span>
            <div className="font-mono-num font-bold text-slate-900">{formatBDT(totals.gross, settings.currency)}</div>
          </div>
          <div>
            <span className="text-slate-500">{isEn ? 'Total OT' : 'মোট OT'}</span>
            <div className="font-mono-num font-bold text-slate-900">
              {formatBDT(round2(totals.regOtAmount + totals.holOtAmount), settings.currency)}
            </div>
          </div>
          <div>
            <span className="text-slate-500">{isEn ? 'Total Bonus / Extra' : 'মোট বোনাস / বকেয়া'}</span>
            <div className="font-mono-num font-bold text-slate-900">
              {formatBDT(round2(totals.totalBonus + totals.recAllow + totals.arrearAmt), settings.currency)}
            </div>
          </div>
          <div>
            <span className="text-slate-500">{isEn ? 'Total Deduction' : 'মোট কর্তন'}</span>
            <div className="font-mono-num font-bold text-rose-700">
              {formatBDT(totals.totalDed, settings.currency)}
            </div>
          </div>
          <div>
            <span className="text-slate-500">{isEn ? 'Total Net Salary' : 'মোট নিট বেতন'}</span>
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

      {/* View Mode Toggle & density controls */}
      <div className="flex flex-wrap items-center justify-end gap-2 no-print px-1">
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

      {(totals.deficitCount > 0 || totals.preJoinCount > 0) && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 no-print">
          <div className="inline-flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <span>{isEn ? 'Payroll Warnings:' : 'বেতন সতর্কতা:'}</span>
          </div>
          {totals.deficitCount > 0 && (
            <span className="text-rose-800">
              {isEn
                ? `${totals.deficitCount} employee(s) have deduction deficit totaling ${formatBDT(totals.deficitTotal, settings.currency)} (net floored to 0).`
                : `${totals.deficitCount} জন কর্মীর কর্তন ঘাটতি মোট ${formatBDT(totals.deficitTotal, settings.currency)} (নিট বেতন ০ রাখা হয়েছে)।`}
            </span>
          )}
          {totals.preJoinCount > 0 && (
            <span>
              {isEn
                ? `${totals.preJoinCount} employee(s) prorated for mid-month / future joining date.`
                : `${totals.preJoinCount} জন কর্মীর যোগদানের তারিখ অনুযায়ী আনুপাতিক হিসাব করা হয়েছে।`}
            </span>
          )}
        </div>
      )}

      {/* Full 30-column Salary Sheet Table / Responsive Card View */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden print-container">
        {serverTotal === 0 ? (
          <FilteredEmptyState
            hasActiveFilters={hasActiveFilters}
            onReset={handleResetFilters}
            language={settings.language}
          />
        ) : (
          <>
            {/* Responsive Card View (Mobile / Tablet default) */}
            {(viewMode === 'card' || viewMode === 'cards') && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 p-4 no-print bg-slate-50/50">
                {displayRows.map((r, idx) => {
                  const paymentInfo = resolveEmployeePaymentDisplay(r.employee, paymentMethods);
                  const paymentLabel =
                    paymentInfo.category === 'cash'
                      ? isEn
                        ? 'Cash'
                        : 'নগদ'
                      : paymentInfo.bankOrProvider || (isEn ? paymentInfo.labelEn : paymentInfo.labelBn);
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
                            <span className="font-mono-num text-[11px] font-semibold text-slate-400">#{startIndex + idx + 1}</span>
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
                          <div className="text-[11px] text-slate-500 font-medium">{isEn ? 'Net Salary' : 'নিট বেতন'}</div>
                          <div className="text-base font-bold text-teal-700 font-mono-num">
                            {formatBDT(r.netSalary, settings.currency)}
                          </div>
                          {(r.deficitAmount || 0) > 0 && (
                            <div className="text-[11px] font-semibold text-rose-700 font-mono-num">
                              {isEn
                                ? `Deficit: ${formatBDT(r.deficitAmount || 0, settings.currency)}`
                                : `ঘাটতি: ${formatBDT(r.deficitAmount || 0, settings.currency)}`}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Salary Metrics Grid */}
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 space-y-1">
                          <div className="text-slate-500 text-[11px] flex justify-between gap-2">
                            <span className="shrink-0">{isEn ? 'Basic:' : 'মূল বেতন:'}</span>
                            <strong className="text-slate-700 font-mono-num whitespace-nowrap">{formatBDT(r.employee.basicSalary, settings.currency)}</strong>
                          </div>
                          <div className="text-slate-500 text-[11px] flex justify-between gap-2">
                            <span className="shrink-0">{isEn ? 'Gross:' : 'গ্রস বেতন:'}</span>
                            <strong className="text-slate-700 font-mono-num whitespace-nowrap">{formatBDT(r.grossSalary, settings.currency)}</strong>
                          </div>
                          <div className="text-slate-500 text-[11px] flex justify-between gap-2">
                            <span className="shrink-0">{isEn ? 'Total OT:' : 'OT (মোট):'}</span>
                            <strong className="text-teal-700 font-mono-num font-bold whitespace-nowrap">{formatBDT(r.totalOtAmount, settings.currency)}</strong>
                          </div>
                        </div>

                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 space-y-1 min-w-0">
                          <div className="text-slate-500 text-[11px] flex justify-between gap-2">
                            <span className="shrink-0">{isEn ? 'Total Bonus:' : 'মোট বোনাস:'}</span>
                            <strong className="text-teal-700 font-mono-num font-bold whitespace-nowrap">{formatBDT(r.totalBonus, settings.currency)}</strong>
                          </div>
                          <div className="text-slate-500 text-[11px] flex justify-between gap-2">
                            <span className="shrink-0">{isEn ? 'Deduction:' : 'মোট কর্তন:'}</span>
                            <strong className="text-rose-700 font-mono-num whitespace-nowrap">-{formatBDT(r.totalDeduction, settings.currency)}</strong>
                          </div>
                          <div className="text-slate-500 text-[11px] flex justify-between gap-2 min-w-0">
                            <span className="shrink-0">{isEn ? 'Payment:' : 'পেমেন্ট:'}</span>
                            <strong className="text-slate-700 font-medium truncate" title={paymentInfo.summaryText || paymentLabel}>{paymentLabel}</strong>
                          </div>
                        </div>
                      </div>

                      {/* Attendance summary (consistent with table codes & colors) */}
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 font-mono-num">
                        <span title={isEn ? 'Present' : 'উপস্থিত'}>P: <strong className="text-emerald-700">{r.presentDays}</strong></span>
                        <span title={isEn ? 'Absent' : 'অনুপস্থিত'}>A: <strong className="text-rose-700">{r.absentDays}</strong></span>
                        <span title={isEn ? 'Half-Day' : 'অর্ধদিবস'}>H: <strong className="text-amber-700">{r.halfDays}</strong></span>
                        <span title={isEn ? 'Weekly Off' : 'সাপ্তাহিক ছুটি'}>W: <strong className="text-sky-700">{r.weeklyHolidayDays}</strong></span>
                        <span title={isEn ? 'Paid Leave' : 'বেতনসহ ছুটি'}>L: <strong className="text-indigo-700">{r.paidLeaveDays}</strong></span>
                        <span title={isEn ? 'Public Holiday' : 'সরকারি ছুটি'}>G: <strong className="text-violet-700">{r.publicHolidayDays}</strong></span>
                        {(r.preJoiningDays || 0) > 0 && (
                          <span title={isEn ? 'Pre-joining days (unpaid)' : 'যোগদানের পূর্ববর্তী দিন (অবৈতনিক)'} className="text-amber-800">
                            {isEn ? 'Pre:' : 'পূর্ব:'} <strong>{r.preJoiningDays}</strong>
                          </span>
                        )}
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
            <div ref={tableScrollRef} className={(viewMode === 'card' || viewMode === 'cards') ? 'hidden print:block overflow-x-auto print:overflow-visible' : 'overflow-x-auto lg:overflow-auto lg:max-h-[calc(100dvh-230px)] lg:min-h-[380px] print:max-h-none print:overflow-visible'}>
          <table className="w-full border-separate border-spacing-0 text-left text-[11px] print-wide-table">
            <thead className="bg-slate-50 text-slate-700 font-semibold">
              <tr>
                <th className="md:sticky md:left-0 lg:top-0 z-30 w-[34px] min-w-[34px] max-w-[34px] border-b border-r border-slate-200 bg-slate-50 px-1.5 py-2.5 text-center print:static">#</th>
                <th className="md:sticky md:left-[34px] lg:top-0 z-30 w-[82px] min-w-[82px] max-w-[82px] border-b border-r border-slate-200 bg-slate-50 px-2 py-2.5 print:static">
                  {isEn ? 'ID' : 'আইডি'}
                </th>
                <th className="md:sticky md:left-[116px] lg:top-0 z-30 min-w-[135px] border-b border-r border-slate-200 bg-slate-50 px-2 py-2.5 whitespace-nowrap md:shadow-[3px_0_6px_-3px_rgba(15,23,42,0.12)] print:static print:shadow-none">
                  {isEn ? 'Employee Name' : 'কর্মীর নাম'}
                </th>
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 min-w-[90px] whitespace-nowrap">{isEn ? 'Category' : 'বিভাগ'}</th>}
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 min-w-[110px] whitespace-nowrap">{isEn ? 'Department' : 'ডিপার্টমেন্ট'}</th>
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 min-w-[120px] whitespace-nowrap">{isEn ? 'Designation' : 'পদবি'}</th>}
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Basic' : 'মূল বেতন'}</th>
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'House Rent' : 'বাড়ি ভাড়া'}</th>}
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Medical' : 'চিকিৎসা'}</th>}
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Transport' : 'যাতায়াত'}</th>}
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap min-w-[88px]">{isEn ? 'Other Allow.' : 'অন্যান্য ভাতা'}</th>}
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Gross Salary' : 'গ্রস বেতন'}</th>
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2 py-2.5 text-center">P</th>
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2 py-2.5 text-center">A</th>
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2 py-2.5 text-center">H</th>
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2 py-2.5 text-center">W</th>
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2 py-2.5 text-center">L</th>
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2 py-2.5 text-center">G</th>
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Reg. OT Hr' : 'নিয়মিত OT ঘ.'}</th>}
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Reg. OT Amt' : 'নিয়মিত OT টাকা'}</th>
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Hol. OT Hr' : 'ছুটির OT ঘ.'}</th>}
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Hol. OT Amt' : 'ছুটির OT টাকা'}</th>
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Att. Bonus' : 'হাজিরা বোনাস'}</th>}
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Fest. Bonus' : 'উৎসব বোনাস'}</th>}
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Prod. Bonus' : 'উৎপাদন বোনাস'}</th>}
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Night Allow.' : 'নাইট ভাতা'}</th>}
                {!compactMode && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Other Bonus' : 'অন্যান্য বোনাস'}</th>}
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2.5 py-2.5 text-right whitespace-nowrap">{isEn ? 'Total Bonus' : 'মোট বোনাস'}</th>
                {showRecAllowCol && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-emerald-50 px-2.5 py-2.5 text-right text-emerald-800 whitespace-nowrap">{isEn ? 'Rec. Allow.' : 'স্থায়ী ভাতা'}</th>}
                {showArrearCol && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-emerald-50 px-2.5 py-2.5 text-right text-emerald-800 whitespace-nowrap">{isEn ? 'Arrears' : 'বকেয়া'}</th>}
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right text-rose-700 whitespace-nowrap">{isEn ? 'Att. Ded.' : 'অনুপস্থিতি কর্তন'}</th>
                {showLateCol && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right text-rose-700 whitespace-nowrap">{isEn ? 'Late Pen.' : 'বিলম্ব কর্তন'}</th>}
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right text-rose-700 whitespace-nowrap">{isEn ? 'Other Ded.' : 'অন্যান্য কর্তন'}</th>
                {showRecDedCol && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right text-rose-700 whitespace-nowrap">{isEn ? 'Rec. Ded.' : 'স্থায়ী কর্তন'}</th>}
                <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right text-rose-700 whitespace-nowrap">{isEn ? 'Loan EMI' : 'অগ্রিম/লোন'}</th>
                {showTaxCol && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right text-rose-700 whitespace-nowrap">{isEn ? 'Tax/TDS' : 'আয়কর (TDS)'}</th>}
                {showPfCol && <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right text-rose-700 whitespace-nowrap">{isEn ? 'PF (Emp)' : 'PF'}</th>}
                <th className="md:sticky md:right-[64px] lg:top-0 z-30 min-w-[104px] border-b border-l border-b-teal-200 border-l-teal-200 bg-teal-50 px-2.5 py-2.5 text-right font-bold text-teal-900 whitespace-nowrap md:shadow-[-3px_0_6px_-3px_rgba(15,23,42,0.14)] print:static print:shadow-none">
                  {isEn ? 'Net Salary' : 'নিট বেতন'}
                </th>
                <th className="md:sticky md:right-0 lg:top-0 z-30 w-[64px] min-w-[64px] max-w-[64px] border-b border-l border-slate-200 bg-slate-50 px-2 py-2.5 text-center whitespace-nowrap no-print">
                  {isEn ? 'Actions' : 'অ্যাকশন'}
                </th>
              </tr>
            </thead>
            <tbody>
              {displayRows.map((r, idx) => (
                <tr key={r.employee.id} className="group bg-white hover:bg-slate-50">
                  <td className="md:sticky md:left-0 z-10 w-[34px] min-w-[34px] max-w-[34px] border-b border-r border-slate-100 border-r-slate-200 bg-white group-hover:bg-slate-50 font-mono-num px-1.5 py-2 text-center text-slate-500 print:static">{startIndex + idx + 1}</td>
                  <td className="md:sticky md:left-[34px] z-10 w-[82px] min-w-[82px] max-w-[82px] border-b border-r border-slate-100 border-r-slate-200 bg-white group-hover:bg-slate-50 px-2 py-2 whitespace-nowrap print:static">
                    <ClickableWorkerTrigger
                      employeeId={r.employee.employeeId}
                      label={r.employee.employeeId}
                      variant="id"
                      onOpenProfile={onOpenEmployeeProfile}
                      language={settings.language}
                    />
                  </td>
                  <td className="md:sticky md:left-[116px] z-10 min-w-[135px] border-b border-r border-slate-100 border-r-slate-200 bg-white group-hover:bg-slate-50 px-2 py-2 whitespace-nowrap md:shadow-[3px_0_6px_-3px_rgba(15,23,42,0.12)] print:static print:shadow-none">
                    <ClickableWorkerTrigger
                      employeeId={r.employee.employeeId}
                      label={r.employee.name}
                      variant="name"
                      onOpenProfile={onOpenEmployeeProfile}
                      language={settings.language}
                    />
                  </td>
                  {!compactMode && (
                    <td className="border-b border-slate-100 px-2.5 py-2 text-teal-700 font-medium whitespace-nowrap">
                      {isEn
                        ? STAFF_CATEGORY_LABELS[normalizeStaffCategory(r.employee.staffCategory)].en
                        : STAFF_CATEGORY_LABELS[normalizeStaffCategory(r.employee.staffCategory)].bn}
                    </td>
                  )}
                  <td className="border-b border-slate-100 px-2.5 py-2 text-slate-600 whitespace-nowrap">{r.employee.department}</td>
                  {!compactMode && (
                    <td className="border-b border-slate-100 px-2.5 py-2 text-slate-600 whitespace-nowrap">{r.employee.designation}</td>
                  )}
                  <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatNum(r.employee.basicSalary)}</td>
                  {!compactMode && (
                    <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatNum(r.employee.houseRent)}</td>
                  )}
                  {!compactMode && (
                    <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatNum(r.employee.medicalAllowance)}</td>
                  )}
                  {!compactMode && (
                    <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatNum(r.employee.transportAllowance)}</td>
                  )}
                  {!compactMode && (
                    <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatNum(r.employee.otherAllowance)}</td>
                  )}
                  <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right font-semibold bg-slate-50 whitespace-nowrap">{formatNum(r.grossSalary)}</td>
                  <td className="border-b border-slate-100 font-mono-num px-2 py-2 text-center text-emerald-700">{r.presentDays}</td>
                  <td className="border-b border-slate-100 font-mono-num px-2 py-2 text-center text-rose-700">{r.absentDays}</td>
                  <td className="border-b border-slate-100 font-mono-num px-2 py-2 text-center text-amber-700">{r.halfDays}</td>
                  <td className="border-b border-slate-100 font-mono-num px-2 py-2 text-center text-sky-700">{r.weeklyHolidayDays}</td>
                  <td className="border-b border-slate-100 font-mono-num px-2 py-2 text-center text-indigo-700">{r.paidLeaveDays}</td>
                  <td className="border-b border-slate-100 font-mono-num px-2 py-2 text-center text-violet-700">{r.publicHolidayDays}</td>
                  {!compactMode && (
                    <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatHours(r.totalRegularOtHours)}</td>
                  )}
                  <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatNum(r.regularOtAmount)}</td>
                  {!compactMode && (
                    <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatHours(r.totalHolidayOtHours)}</td>
                  )}
                  <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatNum(r.holidayOtAmount)}</td>
                  {!compactMode && (
                    <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatNum(r.attendanceBonus)}</td>
                  )}
                  {!compactMode && (
                    <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatNum(r.festivalBonus)}</td>
                  )}
                  {!compactMode && (
                    <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatNum(r.productionBonus)}</td>
                  )}
                  {!compactMode && (
                    <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatNum(r.nightAllowance)}</td>
                  )}
                  {!compactMode && (
                    <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right whitespace-nowrap">{formatNum(r.otherBonus)}</td>
                  )}
                  <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right font-semibold bg-slate-50 whitespace-nowrap">{formatNum(r.totalBonus)}</td>
                  {showRecAllowCol && <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right text-emerald-700 whitespace-nowrap">{formatNum(r.recurringAllowance || 0)}</td>}
                  {showArrearCol && <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right text-emerald-700 whitespace-nowrap">{formatNum(r.arrearAmount || 0)}</td>}
                  <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right text-rose-700 whitespace-nowrap">{formatNum(r.attendanceDeduction)}</td>
                  {showLateCol && <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right text-rose-700 whitespace-nowrap">{formatNum(r.latePenaltyAmount || 0)}</td>}
                  <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right text-rose-700 whitespace-nowrap">{formatNum(r.otherDeduction)}</td>
                  {showRecDedCol && <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right text-rose-700 whitespace-nowrap">{formatNum(r.recurringDeduction || 0)}</td>}
                  <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right text-rose-700 whitespace-nowrap">{formatNum(r.loanDeduction || 0)}</td>
                  {showTaxCol && <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right text-rose-700 whitespace-nowrap">{formatNum(r.taxDeduction || 0)}</td>}
                  {showPfCol && <td className="border-b border-slate-100 font-mono-num px-2.5 py-2 text-right text-rose-700 whitespace-nowrap">{formatNum(r.pfEmployeeDeduction || 0)}</td>}
                  <td className="md:sticky md:right-[64px] z-10 min-w-[104px] border-b border-l border-b-teal-100 border-l-teal-200 font-mono-num px-2.5 py-2 text-right font-bold text-teal-800 bg-teal-50 group-hover:bg-teal-100 whitespace-nowrap md:shadow-[-3px_0_6px_-3px_rgba(15,23,42,0.14)] print:static print:shadow-none">
                    <div>{formatBDT(r.netSalary, settings.currency)}</div>
                    {(r.deficitAmount || 0) > 0 && (
                      <div className="text-[10px] font-semibold text-rose-700">
                        {isEn
                          ? `Deficit: ${formatNum(r.deficitAmount || 0)}`
                          : `ঘাটতি: ${formatNum(r.deficitAmount || 0)}`}
                      </div>
                    )}
                  </td>
                  <td className="md:sticky md:right-0 z-10 w-[64px] min-w-[64px] max-w-[64px] border-b border-l border-b-slate-100 border-l-slate-200 bg-white group-hover:bg-slate-50 px-2 py-2 text-center no-print whitespace-nowrap">
                    <div className="inline-flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => setDetailRow(r)}
                        title={isEn ? 'View Breakdown' : 'বিস্তারিত হিসাব'}
                        aria-label={
                          isEn
                            ? `View salary breakdown for ${r.employee.name}`
                            : `${r.employee.name}-এর বেতনের বিস্তারিত হিসাব দেখুন`
                        }
                        className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenPayslip(r.employee.employeeId)}
                        title={isEn ? 'View Payslip' : 'বেতন স্লিপ'}
                        aria-label={
                          isEn
                            ? `Open payslip for ${r.employee.name}`
                            : `${r.employee.name}-এর বেতন স্লিপ খুলুন`
                        }
                        className="rounded p-1 text-teal-700 hover:bg-teal-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                      >
                        <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-100 font-bold text-slate-900">
              <tr>
                <td colSpan={compactMode ? 4 : 6} className="border-t-2 border-slate-300 bg-slate-100 px-3 py-3 text-right">
                  {isEn ? 'Total:' : 'সর্বমোট:'}
                </td>
                <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.basic)}</td>
                {!compactMode && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.houseRent)}</td>}
                {!compactMode && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.medical)}</td>}
                {!compactMode && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.transport)}</td>}
                {!compactMode && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.otherAllow)}</td>}
                <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.gross)}</td>
                <td colSpan={6} className="border-t-2 border-slate-300 bg-slate-100 px-2 py-3 text-center text-slate-400">
                  —
                </td>
                {!compactMode && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatHours(totals.regOtHours)}</td>}
                <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.regOtAmount)}</td>
                {!compactMode && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatHours(totals.holOtHours)}</td>}
                <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.holOtAmount)}</td>
                {!compactMode && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.attBonus)}</td>}
                {!compactMode && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.festBonus)}</td>}
                {!compactMode && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.prodBonus)}</td>}
                {!compactMode && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.nightAllow)}</td>}
                {!compactMode && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.otherBonus)}</td>}
                <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right whitespace-nowrap">{formatNum(totals.totalBonus)}</td>
                {showRecAllowCol && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right text-emerald-700 whitespace-nowrap">{formatNum(totals.recAllow)}</td>}
                {showArrearCol && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right text-emerald-700 whitespace-nowrap">{formatNum(totals.arrearAmt)}</td>}
                <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right text-rose-700 whitespace-nowrap">{formatNum(totals.attDed)}</td>
                {showLateCol && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right text-rose-700 whitespace-nowrap">{formatNum(totals.lateDed)}</td>}
                <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right text-rose-700 whitespace-nowrap">{formatNum(totals.otherDed)}</td>
                {showRecDedCol && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right text-rose-700 whitespace-nowrap">{formatNum(totals.recDed)}</td>}
                <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right text-rose-700 whitespace-nowrap">{formatNum(totals.loanDed)}</td>
                {showTaxCol && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right text-rose-700 whitespace-nowrap">{formatNum(totals.taxDed)}</td>}
                {showPfCol && <td className="border-t-2 border-slate-300 bg-slate-100 font-mono-num px-2.5 py-3 text-right text-rose-700 whitespace-nowrap">{formatNum(totals.pfDed)}</td>}
                <td className="md:sticky md:right-[64px] z-10 min-w-[104px] border-t-2 border-l border-t-slate-300 border-l-teal-200 font-mono-num px-2.5 py-3 text-right text-teal-900 bg-teal-50 whitespace-nowrap md:shadow-[-3px_0_6px_-3px_rgba(15,23,42,0.14)] print:static print:shadow-none">
                  {formatBDT(totals.net, settings.currency)}
                </td>
                <td className="md:sticky md:right-0 z-10 w-[64px] min-w-[64px] max-w-[64px] border-t-2 border-l border-t-slate-300 border-l-slate-200 bg-slate-100 no-print" />
              </tr>
            </tfoot>
          </table>
        </div>
            <div className="px-3 pb-3 sm:px-4 print:hidden">
              <TablePagination
                page={page}
                pageSize={pageSize}
                totalItems={serverTotal}
                totalPages={serverTotalPages}
                startIndex={startIndex}
                endIndex={endIndex}
                onPageChange={handlePageChange}
                onPageSizeChange={handlePageSizeChange}
                isEn={isEn}
                className="mt-0"
              />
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
                  {(detailRow.recurringAllowance || 0) > 0 && (
                    <div className="flex justify-between gap-2 text-emerald-700">
                      <span>{isEn ? 'Recurring Allowance' : 'স্থায়ী ভাতা'}</span>
                      <span className="font-mono-num shrink-0">+{formatBDT(detailRow.recurringAllowance || 0, settings.currency)}</span>
                    </div>
                  )}
                  {(detailRow.arrearAmount || 0) > 0 && (
                    <div className="flex justify-between gap-2 text-emerald-700">
                      <span>{isEn ? 'Salary Arrears' : 'বকেয়া এরিয়া'}</span>
                      <span className="font-mono-num shrink-0">+{formatBDT(detailRow.arrearAmount || 0, settings.currency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2 text-rose-700">
                    <span>
                      {isEn
                        ? `Absence Deduction (${formatHours(detailRow.effectiveAbsentDays)}d${(detailRow.preJoiningDays || 0) > 0 ? ` + ${detailRow.preJoiningDays}d pre-join` : ''} · Base ${detailRow.payableDaysUsed}d)`
                        : `অনুপস্থিতি কর্তন (${formatHours(detailRow.effectiveAbsentDays)} দিন${(detailRow.preJoiningDays || 0) > 0 ? ` + ${detailRow.preJoiningDays} দিন যোগদান-পূর্ব` : ''} · ভিত্তি ${detailRow.payableDaysUsed} দিন)`}
                    </span>
                    <span className="font-mono-num shrink-0">-{formatBDT(detailRow.attendanceDeduction, settings.currency)}</span>
                  </div>
                  {(detailRow.latePenaltyAmount || 0) > 0 && (
                    <div className="flex justify-between gap-2 text-rose-700">
                      <span>{isEn ? `Late Penalty (${detailRow.latePenaltyDays || 0}d)` : `লেইট পেনাল্টি (${detailRow.latePenaltyDays || 0} দিন)`}</span>
                      <span className="font-mono-num shrink-0">-{formatBDT(detailRow.latePenaltyAmount || 0, settings.currency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2 text-rose-700">
                    <span>{isEn ? 'Other Deduction' : 'অন্যান্য কর্তন'}</span>
                    <span className="font-mono-num shrink-0">-{formatBDT(detailRow.otherDeduction, settings.currency)}</span>
                  </div>
                  {(detailRow.recurringDeduction || 0) > 0 && (
                    <div className="flex justify-between gap-2 text-rose-700">
                      <span>{isEn ? 'Recurring Deduction' : 'স্থায়ী কর্তন'}</span>
                      <span className="font-mono-num shrink-0">-{formatBDT(detailRow.recurringDeduction || 0, settings.currency)}</span>
                    </div>
                  )}
                  {(detailRow.loanDeduction || 0) > 0 && (
                    <div className="flex justify-between gap-2 text-rose-700">
                      <span>{isEn ? 'Advance / Loan EMI' : 'অগ্রিম / লোন কিস্তি'}</span>
                      <span className="font-mono-num shrink-0">-{formatBDT(detailRow.loanDeduction || 0, settings.currency)}</span>
                    </div>
                  )}
                  {(detailRow.taxDeduction || 0) > 0 && (
                    <div className="flex justify-between gap-2 text-rose-700">
                      <span>{isEn ? 'Income Tax (TDS)' : 'আয়কর (TDS)'}</span>
                      <span className="font-mono-num shrink-0">-{formatBDT(detailRow.taxDeduction || 0, settings.currency)}</span>
                    </div>
                  )}
                  {(detailRow.pfEmployeeDeduction || 0) > 0 && (
                    <div className="flex justify-between gap-2 text-rose-700">
                      <span>{isEn ? 'Provident Fund (Emp)' : 'প্রভিডেন্ট ফান্ড (কর্মী)'}</span>
                      <span className="font-mono-num shrink-0">-{formatBDT(detailRow.pfEmployeeDeduction || 0, settings.currency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2 border-t border-slate-200 pt-2 text-base font-bold text-teal-700">
                    <span>{isEn ? 'Net Payable Salary' : 'নিট প্রদেয় বেতন (Net)'}</span>
                    <span className="font-mono-num shrink-0">{formatBDT(detailRow.netSalary, settings.currency)}</span>
                  </div>
                  {(detailRow.deficitAmount || 0) > 0 && (
                    <div className="flex justify-between gap-2 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800">
                      <span>
                        {isEn
                          ? 'Unrecovered Deduction Deficit (raw net < 0)'
                          : 'অবশিষ্ট কর্তন ঘাটতি (প্রকৃত নিট ঋণাত্মক)'}
                      </span>
                      <span className="font-mono-num shrink-0">
                        -{formatBDT(detailRow.deficitAmount || 0, settings.currency)}
                      </span>
                    </div>
                  )}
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
        </>
      )}
    </div>
  );
}
