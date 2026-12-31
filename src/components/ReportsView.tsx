import {
  AlertCircle,
  Award,
  BookOpen,
  Building2,
  Calendar,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Layers,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Wallet,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {usePagination} from '../hooks/usePagination';
import TablePagination from './TablePagination';
import {apiFetch, resolveEffectivePermissions} from '../utils/authClient';
import {
  ATTENDANCE_STATUS_INFO,
  ENGLISH_WEEKDAYS,
  formatBDT,
  formatHours,
  formatMonthLabel,
  formatTimeDisplay12h,
} from '../shared/formatters';
import {
  calculateAge,
  getDaysInMonth,
  hasModulePermission,
  normalizeStaffCategory,
  resolveEmployeePaymentDisplay,
  round2,
  STAFF_CATEGORY_LABELS,
  type AppSettings,
  type AttendanceReportResponse,
  type AttendanceStatus,
  type AuthUser,
  type CalculatedSalaryRow,
  type CompanyPaymentAccount,
  type Employee,
  type EmployeeDocumentSummary,
  type EmployeeDocumentType,
  type EmployeeIncrementRecord,
  type EmployeeLeaveBalance,
  type EmployeeLoan,
  type EmployeeModuleDeepLink,
  type EmployeeRecurringItem,
  type EmployeeSettlement,
  type LeaveRequest,
  type MonthConfig,
  type MultiMonthPayrollSummaryItem,
  type PaymentChannel,
  type PaymentMethodDefinition,
  type PfLedgerEntry,
  type SalaryArrear,
  type SalaryDisbursement,
  type SalaryGrade,
  type ShiftDefinition,
  type StaffCategory,
  type TdsChallan,
  type TdsYtdEmployeeSummary,
  type UserRole,
} from '../shared/payrollEngine';
import {
  exportMultiSheetExcel,
  exportToCSV,
  exportToExcel,
  triggerPrintPdf,
  type MultiSheetExcelInput,
} from '../utils/exportUtils';
import BankDisbursementPanel from './BankDisbursementPanel';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import SearchableWorkerSelect from './SearchableWorkerSelect';

type ReportTab =
  | 'top-sheet'
  | 'monthly-salary'
  | 'bank-mfs'
  | 'category'
  | 'department'
  | 'line-shift-grade'
  | 'attendance'
  | 'ot'
  | 'bonus'
  | 'deduction'
  | 'leave-register'
  | 'loan-ledger'
  | 'increment-history'
  | 'ff-settlements'
  | 'compliance'
  | 'pf-statement'
  | 'tds-tax'
  | 'document-audit'
  | 'contract-probation'
  | 'disbursement-reconciliation'
  | 'location-manager'
  | 'recurring-arrears'
  | 'turnover-headcount'
  | 'ot-shift-audit'
  | 'multi-month'
  | 'employee-history'
  | 'employee-directory';

type GroupingMode = 'section' | 'shift' | 'grade';
type PaymentFilter = 'ALL' | 'Bank' | 'MFS' | 'bKash' | 'Nagad' | 'Rocket' | 'Cash';
type ComplianceFilter = 'ALL' | 'ISSUES' | 'ABSENT_OT' | 'NOMINEE';
type PfReportFilter = 'ALL' | 'ENROLLED' | 'WITH_BALANCE';
type TdsFilter = 'ALL' | 'TAXABLE' | 'EXEMPT_OR_NO_TIN';
type DocAuditFilter = 'ALL' | 'INCOMPLETE' | 'NO_FILES' | 'READY';
type ContractFilter = 'ALL_TRACKED' | 'PROBATION' | 'EXPIRING_SOON' | 'ALL_ACTIVE';
type DisbReconFilter = 'ALL' | 'PAID' | 'UNPAID';
type OrgGroupMode = 'location' | 'manager';
type RecArrMode = 'recurring' | 'arrears';
type TurnoverMode = 'by-dept' | 'by-month';
type OtAuditFilter = 'ALL' | 'INELIGIBLE_WITH_OT' | 'NIGHT_OR_LATE' | 'OT_LOGGED';
type AttendanceReportMode = 'month' | 'custom' | 'single';
type SingleDayStatusFilter = 'ALL' | 'P' | 'A' | 'H' | 'LEAVE' | 'LATE';
type ColFormat = 'text' | 'count' | 'hours' | 'money' | 'signed-money';

interface ReportColumn {
  label: string;
  format: ColFormat;
}

interface ReportTableDataset {
  title: string;
  sheetName: string;
  columns: ReportColumn[];
  rows: (string | number)[][];
  totalsRow?: (string | number)[];
  rowEmployeeIds?: string[];
  idColIndex?: number;
  nameColIndex?: number;
}

interface ReportsViewProps {
  settings: AppSettings;
  employees: Employee[];
  monthConfig: MonthConfig;
  salaryRows: CalculatedSalaryRow[];
  salaryGrades?: SalaryGrade[];
  shifts?: ShiftDefinition[];
  paymentMethods?: PaymentMethodDefinition[];
  companyPaymentAccounts?: CompanyPaymentAccount[];
  disbursements?: SalaryDisbursement[];
  loans?: EmployeeLoan[];
  leaveBalances?: EmployeeLeaveBalance[];
  leaveRequests?: LeaveRequest[];
  increments?: EmployeeIncrementRecord[];
  settlements?: EmployeeSettlement[];
  recurringItems?: EmployeeRecurringItem[];
  salaryArrears?: SalaryArrear[];
  pfLedger?: PfLedgerEntry[];
  tdsChallans?: TdsChallan[];
  employeeDocumentSummary?: EmployeeDocumentSummary[];
  userRole?: UserRole;
  currentUser?: AuthUser | null;
  deepLink?: EmployeeModuleDeepLink | null;
  onRefresh?: () => Promise<void>;
  onNavigateToSettings?: (subTab: 'banking') => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

interface HistoryRow extends CalculatedSalaryRow {
  monthKey: string;
  year: number;
  month: number;
  isLocked: boolean;
  isSnapshotFrozen?: boolean;
}

interface ComplianceInspection {
  employee: Employee;
  salaryRow: CalculatedSalaryRow | undefined;
  age: number | null;
  isUnderage: boolean;
  missingFields: string[];
  hasHighAbsence: boolean;
  hasHighOt: boolean;
  hasDoubleOtRisk: boolean;
  totalOtHours: number;
  hasAnyFlag: boolean;
  statusSummary: string;
}

function getLocalizedWeekday(ymd: string | undefined, fallbackBn?: string, isEn = false): string {
  if (!isEn) return fallbackBn || '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((ymd || '').trim());
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return ENGLISH_WEEKDAYS[d.getDay()] || '';
}

function toYmdLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildMonthDateBounds(year: number, month: number): {firstDay: string; lastDay: string} {
  const mm = String(month).padStart(2, '0');
  const days = getDaysInMonth(year, month);
  return {
    firstDay: `${year}-${mm}-01`,
    lastDay: `${year}-${mm}-${String(days).padStart(2, '0')}`,
  };
}

function getDefaultSingleDateForMonth(year: number, month: number): string {
  const now = new Date();
  if (now.getFullYear() === year && now.getMonth() + 1 === month) {
    return toYmdLocal(now);
  }
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

function diffDaysInclusive(startYmd: string, endYmd: string): number | null {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startYmd);
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endYmd);
  if (!m1 || !m2) return null;
  const u1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const u2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.floor((u2 - u1) / 86_400_000) + 1;
}

export default function ReportsView({
  settings,
  employees,
  monthConfig,
  salaryRows,
  salaryGrades = [],
  shifts = [],
  paymentMethods = [],
  companyPaymentAccounts = [],
  disbursements = [],
  loans = [],
  leaveBalances = [],
  leaveRequests = [],
  increments = [],
  settlements = [],
  recurringItems = [],
  salaryArrears = [],
  pfLedger = [],
  tdsChallans = [],
  employeeDocumentSummary = [],
  userRole = 'admin',
  currentUser = null,
  deepLink = null,
  onRefresh,
  onNavigateToSettings,
  onOpenEmployeeProfile,
}: ReportsViewProps) {
  const isEn = settings.language === 'en';
  const effectiveUser = currentUser || userRole;
  const effectivePerms = resolveEffectivePermissions(effectiveUser);
  const canManageDisbursements =
    (typeof effectiveUser === 'object' ? effectiveUser?.role : effectiveUser) === 'admin' ||
    hasModulePermission(effectivePerms, 'payroll', 'manage') ||
    hasModulePermission(effectivePerms, 'reports', 'manage');
  const hasFinancialReportAccess =
    hasModulePermission(effectivePerms, 'payroll', 'view') ||
    hasModulePermission(effectivePerms, 'overtime', 'view') ||
    hasModulePermission(effectivePerms, 'bonus', 'view');
  const hasAttendanceAccess =
    hasModulePermission(effectivePerms, 'attendance', 'view') ||
    hasModulePermission(effectivePerms, 'overtime', 'view');
  const canViewLeavesReport = hasModulePermission(effectivePerms, 'leaves', 'view');
  const canViewLoansReport = hasModulePermission(effectivePerms, 'loans', 'view');
  const canViewIncrementsReport = hasModulePermission(effectivePerms, 'increments', 'view');
  const canViewSettlementsReport = hasModulePermission(effectivePerms, 'settlements', 'view');
  const [activeTab, setActiveTab] = useState<ReportTab>(
    hasFinancialReportAccess ? 'top-sheet' : 'attendance'
  );
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportMenuOpen]);

  // Unified filters across reports
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | StaffCategory>('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');

  // Contextual sub-filters
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('ALL');
  const [groupingMode, setGroupingMode] = useState<GroupingMode>('section');
  const [complianceFilter, setComplianceFilter] = useState<ComplianceFilter>('ALL');
  const [leaveStatusFilter, setLeaveStatusFilter] = useState<'ALL' | 'pending' | 'approved' | 'rejected' | 'cancelled'>('ALL');
  const [loanStatusFilter, setLoanStatusFilter] = useState<'ALL' | 'active' | 'paused' | 'paid' | 'cancelled'>('ALL');
  const [incrementStatusFilter, setIncrementStatusFilter] = useState<'ALL' | 'applied' | 'scheduled' | 'reverted'>('ALL');
  const [settlementStatusFilter, setSettlementStatusFilter] = useState<'ALL' | 'draft' | 'finalized'>('ALL');
  const [pfReportFilter, setPfReportFilter] = useState<PfReportFilter>('ALL');
  const [tdsFilter, setTdsFilter] = useState<TdsFilter>('ALL');
  const [docAuditFilter, setDocAuditFilter] = useState<DocAuditFilter>('ALL');
  const [contractFilter, setContractFilter] = useState<ContractFilter>('ALL_TRACKED');
  const [disbReconFilter, setDisbReconFilter] = useState<DisbReconFilter>('ALL');
  const [orgGroupMode, setOrgGroupMode] = useState<OrgGroupMode>('location');
  const [recArrMode, setRecArrMode] = useState<RecArrMode>('recurring');
  const [turnoverMode, setTurnoverMode] = useState<TurnoverMode>('by-dept');
  const [otAuditFilter, setOtAuditFilter] = useState<OtAuditFilter>('ALL');

  // Attendance Report (Month / Custom Range / Single Day)
  const [attendanceMode, setAttendanceMode] = useState<AttendanceReportMode>('month');
  const [attendanceSingleDate, setAttendanceSingleDate] = useState<string>(() =>
    getDefaultSingleDateForMonth(monthConfig.year, monthConfig.month)
  );
  const [attendanceStartDate, setAttendanceStartDate] = useState<string>(
    () => buildMonthDateBounds(monthConfig.year, monthConfig.month).firstDay
  );
  const [attendanceEndDate, setAttendanceEndDate] = useState<string>(
    () => buildMonthDateBounds(monthConfig.year, monthConfig.month).lastDay
  );
  const [attendanceSingleStatusFilter, setAttendanceSingleStatusFilter] =
    useState<SingleDayStatusFilter>('ALL');
  const [attendanceReportData, setAttendanceReportData] =
    useState<AttendanceReportResponse | null>(null);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceError, setAttendanceError] = useState('');

  // Employee history state
  const [historyEmpId, setHistoryEmpId] = useState(employees[0]?.employeeId || '');
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');

  // Multi-month comparison state
  const [multiMonthRows, setMultiMonthRows] = useState<MultiMonthPayrollSummaryItem[]>([]);
  const [multiMonthLoading, setMultiMonthLoading] = useState(false);
  const [multiMonthError, setMultiMonthError] = useState('');

  // PF Member Passbook modal state
  const [passbookEmpId, setPassbookEmpId] = useState<string | null>(null);
  useEscapeKey(Boolean(passbookEmpId), () => setPassbookEmpId(null));

  // YTD Tax / TDS Certificate state
  const [tdsViewMode, setTdsViewMode] = useState<'monthly' | 'ytd'>('monthly');
  const [tdsFromMonth, setTdsFromMonth] = useState(() => `${monthConfig.year}-01`);
  const [tdsToMonth, setTdsToMonth] = useState(() => `${monthConfig.year}-12`);
  const [tdsYtdData, setTdsYtdData] = useState<{
    fromMonth: string;
    toMonth: string;
    monthsIncluded: string[];
    employees: TdsYtdEmployeeSummary[];
    challans: TdsChallan[];
  } | null>(null);
  const [tdsYtdLoading, setTdsYtdLoading] = useState(false);
  const [tdsYtdError, setTdsYtdError] = useState('');
  const [tdsCertEmpId, setTdsCertEmpId] = useState<string | null>(null);
  useEscapeKey(Boolean(tdsCertEmpId), () => setTdsCertEmpId(null));

  useEffect(() => {
    if (!historyEmpId && employees[0]) {
      setHistoryEmpId(employees[0].employeeId);
    }
  }, [employees, historyEmpId]);

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'reports') return;
    if (deepLink.subTab) {
      setActiveTab(deepLink.subTab as ReportTab);
    }
    if (deepLink.employeeId) {
      if (deepLink.subTab === 'employee-history') {
        setHistoryEmpId(deepLink.employeeId);
      } else if (deepLink.subTab === 'pf-statement') {
        setSearch(deepLink.employeeId);
        if (deepLink.openModal) {
          setPassbookEmpId(deepLink.employeeId);
        }
      } else if (deepLink.subTab === 'tds-tax') {
        setSearch(deepLink.employeeId);
        setTdsViewMode('ytd');
        if (deepLink.openModal) {
          setTdsCertEmpId(deepLink.employeeId);
        }
      } else {
        setSearch(deepLink.employeeId);
      }
    }
  }, [deepLink]);

  useEffect(() => {
    const bounds = buildMonthDateBounds(monthConfig.year, monthConfig.month);
    setAttendanceStartDate(bounds.firstDay);
    setAttendanceEndDate(bounds.lastDay);
    setAttendanceSingleDate(getDefaultSingleDateForMonth(monthConfig.year, monthConfig.month));
  }, [monthConfig.year, monthConfig.month]);

  const loadAttendanceReport = useCallback(async () => {
    if (attendanceMode === 'month') {
      setAttendanceError('');
      return;
    }

    const params = new URLSearchParams({mode: attendanceMode});
    if (attendanceMode === 'single') {
      if (!attendanceSingleDate) {
        setAttendanceReportData(null);
        setAttendanceError(isEn ? 'Please select a valid date.' : 'একটি সঠিক তারিখ নির্বাচন করুন।');
        return;
      }
      params.set('date', attendanceSingleDate);
    } else {
      if (!attendanceStartDate || !attendanceEndDate) {
        setAttendanceReportData(null);
        setAttendanceError(isEn ? 'Please select start and end dates.' : 'শুরুর এবং শেষের তারিখ নির্বাচন করুন।');
        return;
      }
      const span = diffDaysInclusive(attendanceStartDate, attendanceEndDate);
      if (span === null || span < 1) {
        setAttendanceReportData(null);
        setAttendanceError(
          isEn
            ? 'Start date cannot be later than end date.'
            : 'শুরুর তারিখ শেষের তারিখের চেয়ে বড় হতে পারবে না।'
        );
        return;
      }
      if (span > 366) {
        setAttendanceReportData(null);
        setAttendanceError(
          isEn
            ? 'Attendance reports can span at most 366 days.'
            : 'সর্বোচ্চ ৩৬৬ দিনের হাজিরা রিপোর্ট তৈরি করা যাবে।'
        );
        return;
      }
      params.set('startDate', attendanceStartDate);
      params.set('endDate', attendanceEndDate);
    }

    setAttendanceLoading(true);
    setAttendanceError('');
    try {
      const res = await apiFetch(`/api/reports/attendance?${params.toString()}`);
      const data = (await res.json()) as AttendanceReportResponse & {error?: string};
      if (!res.ok) {
        setAttendanceReportData(null);
        setAttendanceError(
          data.error || (isEn ? 'Could not load attendance report.' : 'হাজিরা রিপোর্ট লোড করা যায়নি।')
        );
        return;
      }
      setAttendanceReportData(data);
    } catch {
      setAttendanceReportData(null);
      setAttendanceError(
        isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
      );
    } finally {
      setAttendanceLoading(false);
    }
  }, [attendanceMode, attendanceSingleDate, attendanceStartDate, attendanceEndDate, isEn]);

  useEffect(() => {
    if (activeTab === 'attendance' && attendanceMode !== 'month') {
      loadAttendanceReport();
    }
  }, [activeTab, attendanceMode, loadAttendanceReport]);

  const loadEmployeeHistory = useCallback(async (empId: string) => {
    if (!empId) return;
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const res = await apiFetch(`/api/employee-history/${encodeURIComponent(empId)}`);
      const data = (await res.json()) as {history?: HistoryRow[]; error?: string};
      if (!res.ok) {
        setHistoryError(
          data.error ||
            (isEn ? 'Could not load employee salary history.' : 'কর্মীর বেতন ইতিহাস লোড করা যায়নি।')
        );
        return;
      }
      setHistoryRows(data.history || []);
    } catch {
      setHistoryError(
        isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
      );
    } finally {
      setHistoryLoading(false);
    }
  }, [isEn]);

  const loadMultiMonthSummary = useCallback(async () => {
    setMultiMonthLoading(true);
    setMultiMonthError('');
    try {
      const res = await apiFetch('/api/reports/multi-month-summary?limit=24');
      const data = (await res.json()) as {
        months?: MultiMonthPayrollSummaryItem[];
        error?: string;
      };
      if (!res.ok) {
        setMultiMonthError(
          data.error ||
            (isEn
              ? 'Could not load multi-month comparison report.'
              : 'বহু-মাসের তুলনামূলক রিপোর্ট লোড করা যায়নি।')
        );
        return;
      }
      setMultiMonthRows(data.months || []);
    } catch {
      setMultiMonthError(
        isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
      );
    } finally {
      setMultiMonthLoading(false);
    }
  }, [isEn]);

  const loadTdsYtd = useCallback(
    async (fromM = tdsFromMonth, toM = tdsToMonth) => {
      if (!fromM || !toM || fromM > toM) {
        setTdsYtdError(
          isEn
            ? 'Start month cannot be later than end month.'
            : 'শুরুর মাস শেষের মাসের চেয়ে বড় হতে পারবে না।'
        );
        return;
      }
      setTdsYtdLoading(true);
      setTdsYtdError('');
      try {
        const params = new URLSearchParams({fromMonth: fromM, toMonth: toM});
        const res = await apiFetch(`/api/reports/tds-ytd?${params.toString()}`);
        const data = (await res.json()) as {
          fromMonth?: string;
          toMonth?: string;
          monthsIncluded?: string[];
          employees?: TdsYtdEmployeeSummary[];
          challans?: TdsChallan[];
          error?: string;
        };
        if (!res.ok) {
          setTdsYtdError(
            data.error ||
              (isEn ? 'Could not load YTD tax summary.' : 'বাৎসরিক ট্যাক্স (TDS) হিসাব লোড করা যায়নি।')
          );
          return;
        }
        setTdsYtdData({
          fromMonth: data.fromMonth || fromM,
          toMonth: data.toMonth || toM,
          monthsIncluded: data.monthsIncluded || [],
          employees: data.employees || [],
          challans: data.challans || [],
        });
      } catch {
        setTdsYtdError(
          isEn ? 'Could not connect to the server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
        );
      } finally {
        setTdsYtdLoading(false);
      }
    },
    [tdsFromMonth, tdsToMonth, isEn]
  );

  useEffect(() => {
    if (activeTab === 'employee-history' && historyEmpId) {
      loadEmployeeHistory(historyEmpId);
    }
  }, [activeTab, historyEmpId, loadEmployeeHistory]);

  useEffect(() => {
    if (activeTab === 'multi-month' || activeTab === 'top-sheet') {
      loadMultiMonthSummary();
    }
  }, [activeTab, monthConfig.monthKey, salaryRows, employees, loadMultiMonthSummary]);

  useEffect(() => {
    if (activeTab === 'tds-tax' && (tdsViewMode === 'ytd' || tdsCertEmpId !== null)) {
      loadTdsYtd(tdsFromMonth, tdsToMonth);
    }
  }, [activeTab, tdsViewMode, tdsCertEmpId, tdsFromMonth, tdsToMonth, loadTdsYtd]);

  const departments = useMemo(() => {
    const s = new Set<string>();
    employees.forEach((e) => s.add(e.department));
    salaryRows.forEach((r) => s.add(r.employee.department));
    return Array.from(s).filter(Boolean);
  }, [employees, salaryRows]);

  const gradeById = useMemo(() => {
    const m = new Map<number, SalaryGrade>();
    for (const g of salaryGrades) m.set(g.id, g);
    return m;
  }, [salaryGrades]);

  const shiftById = useMemo(() => {
    const m = new Map<number, ShiftDefinition>();
    for (const s of shifts) m.set(s.id, s);
    return m;
  }, [shifts]);

  const salaryRowByEmpId = useMemo(() => {
    const m = new Map<string, CalculatedSalaryRow>();
    for (const r of salaryRows) m.set(r.employee.employeeId, r);
    return m;
  }, [salaryRows]);

  const employeeById = useMemo(() => {
    const m = new Map<string, Employee>();
    for (const e of employees) m.set(e.employeeId, e);
    return m;
  }, [employees]);

  const matchesEmpFilters = useCallback(
    (empId: string, fallbackName = '', fallbackDept = '', fallbackDesig = '') => {
      const emp = employeeById.get(empId);
      const dept = emp?.department || fallbackDept;
      const name = emp?.name || fallbackName;
      const desig = emp?.designation || fallbackDesig;
      const cat = normalizeStaffCategory(emp?.staffCategory);
      if (categoryFilter !== 'ALL' && cat !== categoryFilter) return false;
      if (deptFilter !== 'ALL' && dept !== deptFilter) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        empId.toLowerCase().includes(q) ||
        name.toLowerCase().includes(q) ||
        dept.toLowerCase().includes(q) ||
        desig.toLowerCase().includes(q) ||
        (emp?.punchCardId || '').toLowerCase().includes(q)
      );
    },
    [employeeById, categoryFilter, deptFilter, search]
  );

  const filteredLeaveRequests = useMemo(() => {
    return leaveRequests.filter((r) => {
      if (leaveStatusFilter !== 'ALL' && r.status !== leaveStatusFilter) return false;
      return matchesEmpFilters(r.employeeId, r.employeeName || '', r.department || '', r.designation || '');
    });
  }, [leaveRequests, leaveStatusFilter, matchesEmpFilters]);

  const filteredLoans = useMemo(() => {
    return loans.filter((l) => {
      if (loanStatusFilter !== 'ALL' && l.status !== loanStatusFilter) return false;
      return matchesEmpFilters(l.employeeId, l.employeeName || '', l.department || '', l.designation || '');
    });
  }, [loans, loanStatusFilter, matchesEmpFilters]);

  const filteredIncrements = useMemo(() => {
    return increments.filter((inc) => {
      if (incrementStatusFilter !== 'ALL' && inc.status !== incrementStatusFilter) return false;
      return matchesEmpFilters(
        inc.employeeId,
        inc.employeeName || '',
        inc.newDepartment || inc.department || '',
        inc.newDesignation || ''
      );
    });
  }, [increments, incrementStatusFilter, matchesEmpFilters]);

  const filteredSettlements = useMemo(() => {
    return settlements.filter((st) => {
      if (settlementStatusFilter !== 'ALL' && st.status !== settlementStatusFilter) return false;
      return matchesEmpFilters(st.employeeId, st.employeeName || '', st.department || '', st.designation || '');
    });
  }, [settlements, settlementStatusFilter, matchesEmpFilters]);

  const docSummaryByEmpId = useMemo(() => {
    const map = new Map<string, {totalCount: number; docTypes: Set<EmployeeDocumentType>}>();
    for (const item of employeeDocumentSummary) {
      map.set(item.employeeId, {
        totalCount: Number(item.totalCount) || 0,
        docTypes: new Set(item.docTypes || []),
      });
    }
    return map;
  }, [employeeDocumentSummary]);

  const disbursementByEmpId = useMemo(() => {
    const map = new Map<string, SalaryDisbursement>();
    for (const d of disbursements) {
      if (d.monthKey === monthConfig.monthKey) {
        map.set(d.employeeId, d);
      }
    }
    return map;
  }, [disbursements, monthConfig.monthKey]);

  const paymentMethodById = useMemo(() => {
    const map = new Map<number, PaymentMethodDefinition>();
    for (const pm of paymentMethods) map.set(pm.id, pm);
    return map;
  }, [paymentMethods]);

  const pfLedgerAggByEmpId = useMemo(() => {
    const map = new Map<
      string,
      {empShare: number; erShare: number; profit: number; payouts: number; entries: number}
    >();
    for (const entry of pfLedger) {
      const empS = Number(entry.employeeShare) || 0;
      const erS = Number(entry.employerShare) || 0;
      const total = round2(empS + erS);
      const cur = map.get(entry.employeeId) ?? {
        empShare: 0,
        erShare: 0,
        profit: 0,
        payouts: 0,
        entries: 0,
      };
      cur.empShare = round2(cur.empShare + empS);
      cur.erShare = round2(cur.erShare + erS);
      if (entry.source === 'profit') {
        cur.profit = round2(cur.profit + total);
      } else if (entry.source === 'withdrawal' || entry.source === 'settlement') {
        cur.payouts = round2(cur.payouts + Math.abs(total));
      }
      cur.entries += 1;
      map.set(entry.employeeId, cur);
    }
    return map;
  }, [pfLedger]);

  const monthTdsChallanSummary = useMemo(() => {
    const list = tdsChallans.filter((tc) => tc.monthKey === monthConfig.monthKey);
    let payrollTds = 0;
    for (const r of salaryRows) {
      payrollTds = round2(payrollTds + (Number(r.taxDeduction) || 0));
    }
    let settlementTds = 0;
    for (const st of settlements) {
      if (st.status !== 'finalized' || st.settlementMonthKey !== monthConfig.monthKey) continue;
      settlementTds = round2(settlementTds + (Number(st.taxDeduction) || 0));
    }
    const collected = round2(payrollTds + settlementTds);
    let deposited = 0;
    let pending = 0;
    const challanNumbers: string[] = [];
    for (const tc of list) {
      if (tc.status === 'deposited') {
        deposited = round2(deposited + tc.amount);
        if (tc.challanNumber) challanNumbers.push(tc.challanNumber);
      } else {
        pending = round2(pending + tc.amount);
      }
    }
    return {
      collected,
      payrollTds,
      settlementTds,
      deposited,
      pending,
      remainingDue: round2(Math.max(0, collected - deposited)),
      challanNumbers,
      count: list.length,
    };
  }, [tdsChallans, monthConfig.monthKey, salaryRows, settlements]);

  const passbookData = useMemo(() => {
    if (!passbookEmpId) return null;
    const emp = employeeById.get(passbookEmpId) || null;
    const entries = pfLedger
      .filter((p) => p.employeeId === passbookEmpId)
      .slice()
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey) || a.id - b.id);
    let runningEmp = 0;
    let runningEr = 0;
    let totalContributions = 0;
    let totalProfit = 0;
    let totalWithdrawals = 0;
    const rows = entries.map((entry) => {
      const entryTotal = round2(entry.employeeShare + entry.employerShare);
      runningEmp = round2(runningEmp + entry.employeeShare);
      runningEr = round2(runningEr + entry.employerShare);
      const runningTotal = round2(runningEmp + runningEr);
      if (entry.source === 'profit') totalProfit = round2(totalProfit + entryTotal);
      else if (entry.source === 'withdrawal' || entry.source === 'settlement') {
        totalWithdrawals = round2(totalWithdrawals + Math.abs(entryTotal));
      } else {
        totalContributions = round2(totalContributions + entryTotal);
      }
      return {entry, entryTotal, runningTotal};
    });
    return {
      emp,
      employeeId: passbookEmpId,
      employeeName: emp?.name || entries[0]?.employeeName || passbookEmpId,
      rows,
      totalContributions,
      totalProfit,
      totalWithdrawals,
      closingEmp: runningEmp,
      closingEr: runningEr,
      closingBalance: round2(runningEmp + runningEr),
    };
  }, [passbookEmpId, employeeById, pfLedger]);

  const tdsYtdChallanStats = useMemo(() => {
    const emps = tdsYtdData?.employees || [];
    const challans = tdsYtdData?.challans || [];
    let collected = 0;
    for (const e of emps) collected = round2(collected + e.totalTaxDeducted);
    let deposited = 0;
    const challanRefs: string[] = [];
    for (const tc of challans) {
      if (tc.status === 'deposited') {
        deposited = round2(deposited + tc.amount);
        if (tc.challanNumber) challanRefs.push(tc.challanNumber);
      }
    }
    return {
      collected,
      deposited,
      remainingDue: round2(Math.max(0, collected - deposited)),
      challanCount: challans.length,
      challanRefs,
    };
  }, [tdsYtdData]);

  const tdsCertSummary = useMemo(() => {
    if (!tdsCertEmpId) return null;
    const ytdEmp =
      tdsYtdData?.employees.find((e) => e.employeeId === tdsCertEmpId) || null;
    const fallbackEmp = employeeById.get(tdsCertEmpId) || null;
    const depositedChallans = (tdsYtdData?.challans || []).filter(
      (c) => c.status === 'deposited'
    );
    return {
      ytdEmp,
      emp: fallbackEmp,
      employeeId: tdsCertEmpId,
      employeeName: ytdEmp?.employeeName || fallbackEmp?.name || tdsCertEmpId,
      department: ytdEmp?.department || fallbackEmp?.department || '',
      designation: ytdEmp?.designation || fallbackEmp?.designation || '',
      joiningDate: ytdEmp?.joiningDate || fallbackEmp?.joiningDate || '',
      tinNumber: ytdEmp?.tinNumber || fallbackEmp?.tinNumber || '',
      taxZone: ytdEmp?.taxZone || fallbackEmp?.taxZone || '',
      depositedChallans,
    };
  }, [tdsCertEmpId, tdsYtdData, employeeById]);

  const filteredRecurringItems = useMemo(
    () =>
      recurringItems.filter((ri) =>
        matchesEmpFilters(ri.employeeId, ri.employeeName || '', ri.department || '')
      ),
    [recurringItems, matchesEmpFilters]
  );

  const filteredSalaryArrears = useMemo(
    () =>
      salaryArrears.filter((sa) =>
        matchesEmpFilters(sa.employeeId, sa.employeeName || '', sa.department || '')
      ),
    [salaryArrears, matchesEmpFilters]
  );

  // Filtered salary rows (shared across most payroll tabs)
  const filteredSalaryRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return salaryRows.filter((r) => {
      const cat = normalizeStaffCategory(r.employee.staffCategory);
      if (categoryFilter !== 'ALL' && cat !== categoryFilter) return false;
      if (deptFilter !== 'ALL' && r.employee.department !== deptFilter) return false;
      if (!q) return true;
      return (
        r.employee.employeeId.toLowerCase().includes(q) ||
        r.employee.name.toLowerCase().includes(q) ||
        (r.employee.punchCardId || '').toLowerCase().includes(q) ||
        r.employee.department.toLowerCase().includes(q) ||
        r.employee.designation.toLowerCase().includes(q) ||
        (r.employee.section || '').toLowerCase().includes(q) ||
        (r.employee.bankInfo || '').toLowerCase().includes(q)
      );
    });
  }, [salaryRows, search, categoryFilter, deptFilter]);

  // Filtered employees (for directory & compliance)
  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      const cat = normalizeStaffCategory(e.staffCategory);
      if (categoryFilter !== 'ALL' && cat !== categoryFilter) return false;
      if (deptFilter !== 'ALL' && e.department !== deptFilter) return false;
      if (!q) return true;
      return (
        e.employeeId.toLowerCase().includes(q) ||
        e.name.toLowerCase().includes(q) ||
        (e.punchCardId || '').toLowerCase().includes(q) ||
        (e.mobile || '').toLowerCase().includes(q) ||
        (e.nidNumber || '').toLowerCase().includes(q) ||
        (e.nomineeName || '').toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q) ||
        (e.section || '').toLowerCase().includes(q)
      );
    });
  }, [employees, search, categoryFilter, deptFilter]);

  // Filtered custom-range attendance rows
  const filteredCustomAttendanceRows = useMemo(() => {
    const rows = attendanceReportData?.mode === 'custom' ? attendanceReportData.rangeRows : [];
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (categoryFilter !== 'ALL' && r.staffCategory !== categoryFilter) return false;
      if (deptFilter !== 'ALL' && r.department !== deptFilter) return false;
      if (!q) return true;
      return (
        r.employeeId.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.punchCardId.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        r.designation.toLowerCase().includes(q) ||
        r.section.toLowerCase().includes(q)
      );
    });
  }, [attendanceReportData, search, categoryFilter, deptFilter]);

  // Base unified-filtered single-day attendance rows (used for single-day KPI summary)
  const baseSingleDayRows = useMemo(() => {
    const rows = attendanceReportData?.mode === 'single' ? attendanceReportData.singleDayRows : [];
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (categoryFilter !== 'ALL' && r.staffCategory !== categoryFilter) return false;
      if (deptFilter !== 'ALL' && r.department !== deptFilter) return false;
      if (!q) return true;
      return (
        r.employeeId.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.punchCardId.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        r.designation.toLowerCase().includes(q) ||
        r.section.toLowerCase().includes(q) ||
        r.shiftName.toLowerCase().includes(q) ||
        r.shiftCode.toLowerCase().includes(q)
      );
    });
  }, [attendanceReportData, search, categoryFilter, deptFilter]);

  const singleDaySummary = useMemo(() => {
    return baseSingleDayRows.reduce(
      (acc, r) => {
        if (r.status === 'P') acc.present += 1;
        else if (r.status === 'A') acc.absent += 1;
        else if (r.status === 'H') acc.half += 1;
        else acc.leaveOrHoliday += 1;
        if (r.lateMinutes > 0) {
          acc.late += 1;
          acc.totalLateMinutes += r.lateMinutes;
        }
        if (r.isNightShift && (r.status === 'P' || r.status === 'H')) acc.night += 1;
        acc.totalOtHours = round2(acc.totalOtHours + r.totalOtHours);
        return acc;
      },
      {
        present: 0,
        absent: 0,
        half: 0,
        leaveOrHoliday: 0,
        late: 0,
        totalLateMinutes: 0,
        night: 0,
        totalOtHours: 0,
      }
    );
  }, [baseSingleDayRows]);

  const filteredSingleDayRows = useMemo(() => {
    if (attendanceSingleStatusFilter === 'ALL') return baseSingleDayRows;
    if (attendanceSingleStatusFilter === 'LEAVE') {
      return baseSingleDayRows.filter((r) => r.status === 'W' || r.status === 'L' || r.status === 'G');
    }
    if (attendanceSingleStatusFilter === 'LATE') {
      return baseSingleDayRows.filter((r) => r.lateMinutes > 0);
    }
    return baseSingleDayRows.filter((r) => r.status === attendanceSingleStatusFilter);
  }, [baseSingleDayRows, attendanceSingleStatusFilter]);

  // Payment channel filtered rows + summary
  const paymentChannelSummary = useMemo(() => {
    const buckets: Record<'Bank' | 'MFS' | 'Cash', {count: number; amount: number}> = {
      Bank: {count: 0, amount: 0},
      MFS: {count: 0, amount: 0},
      Cash: {count: 0, amount: 0},
    };
    const byChannel: Record<PaymentChannel, {count: number; amount: number}> = {
      Bank: {count: 0, amount: 0},
      bKash: {count: 0, amount: 0},
      Nagad: {count: 0, amount: 0},
      Rocket: {count: 0, amount: 0},
      Cash: {count: 0, amount: 0},
    };
    for (const r of filteredSalaryRows) {
      const resolved = resolveEmployeePaymentDisplay(r.employee, paymentMethods);
      if (resolved.category === 'bank') {
        byChannel.Bank.count += 1;
        byChannel.Bank.amount = round2(byChannel.Bank.amount + r.netSalary);
        buckets.Bank.count += 1;
        buckets.Bank.amount = round2(buckets.Bank.amount + r.netSalary);
      } else if (resolved.category === 'mfs' || resolved.isMfs) {
        const codeLower = `${resolved.methodCode} ${resolved.labelEn} ${resolved.bankOrProvider}`.toLowerCase();
        const mfsChannel: PaymentChannel = codeLower.includes('bkash')
          ? 'bKash'
          : codeLower.includes('nagad')
            ? 'Nagad'
            : codeLower.includes('rocket')
              ? 'Rocket'
              : 'bKash';
        byChannel[mfsChannel].count += 1;
        byChannel[mfsChannel].amount = round2(byChannel[mfsChannel].amount + r.netSalary);
        buckets.MFS.count += 1;
        buckets.MFS.amount = round2(buckets.MFS.amount + r.netSalary);
      } else {
        byChannel.Cash.count += 1;
        byChannel.Cash.amount = round2(byChannel.Cash.amount + r.netSalary);
        buckets.Cash.count += 1;
        buckets.Cash.amount = round2(buckets.Cash.amount + r.netSalary);
      }
    }
    return {buckets, byChannel};
  }, [filteredSalaryRows, paymentMethods]);

  const filteredBankMfsRows = useMemo(() => {
    return filteredSalaryRows
      .map((r) => ({row: r, payment: resolveEmployeePaymentDisplay(r.employee, paymentMethods)}))
      .filter(({payment}) => {
        if (paymentFilter === 'ALL') return true;
        if (paymentFilter === 'Bank') return payment.category === 'bank';
        if (paymentFilter === 'Cash') return payment.category === 'cash';
        if (paymentFilter === 'MFS') return payment.category === 'mfs' || payment.isMfs;
        const codeLower = `${payment.methodCode} ${payment.labelEn} ${payment.bankOrProvider}`.toLowerCase();
        return codeLower.includes(paymentFilter.toLowerCase());
      });
  }, [filteredSalaryRows, paymentMethods, paymentFilter]);

  // Department Aggregation (uses filteredSalaryRows)
  const deptData = useMemo(() => {
    const map = new Map<
      string,
      {
        department: string;
        workers: number;
        basic: number;
        gross: number;
        regOtAmt: number;
        holOtAmt: number;
        totalBonus: number;
        totalDed: number;
        net: number;
      }
    >();
    for (const r of filteredSalaryRows) {
      const d = r.employee.department;
      const cur = map.get(d) ?? {
        department: d,
        workers: 0,
        basic: 0,
        gross: 0,
        regOtAmt: 0,
        holOtAmt: 0,
        totalBonus: 0,
        totalDed: 0,
        net: 0,
      };
      cur.workers += 1;
      cur.basic = round2(cur.basic + r.employee.basicSalary);
      cur.gross = round2(cur.gross + r.grossSalary);
      cur.regOtAmt = round2(cur.regOtAmt + r.regularOtAmount);
      cur.holOtAmt = round2(cur.holOtAmt + r.holidayOtAmount);
      cur.totalBonus = round2(cur.totalBonus + r.totalBonus);
      cur.totalDed = round2(cur.totalDed + r.totalDeduction);
      cur.net = round2(cur.net + r.netSalary);
      map.set(d, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.net - a.net);
  }, [filteredSalaryRows]);

  // Category Aggregation (uses filteredSalaryRows)
  const categoryData = useMemo(() => {
    const order: StaffCategory[] = ['worker', 'staff', 'officer'];
    const map = new Map<
      StaffCategory,
      {
        category: StaffCategory;
        workers: number;
        basic: number;
        gross: number;
        regOtAmt: number;
        holOtAmt: number;
        totalBonus: number;
        totalDed: number;
        net: number;
      }
    >();
    for (const cat of order) {
      map.set(cat, {
        category: cat,
        workers: 0,
        basic: 0,
        gross: 0,
        regOtAmt: 0,
        holOtAmt: 0,
        totalBonus: 0,
        totalDed: 0,
        net: 0,
      });
    }
    for (const r of filteredSalaryRows) {
      const cat = normalizeStaffCategory(r.employee.staffCategory);
      const cur = map.get(cat)!;
      cur.workers += 1;
      cur.basic = round2(cur.basic + r.employee.basicSalary);
      cur.gross = round2(cur.gross + r.grossSalary);
      cur.regOtAmt = round2(cur.regOtAmt + r.regularOtAmount);
      cur.holOtAmt = round2(cur.holOtAmt + r.holidayOtAmount);
      cur.totalBonus = round2(cur.totalBonus + r.totalBonus);
      cur.totalDed = round2(cur.totalDed + r.totalDeduction);
      cur.net = round2(cur.net + r.netSalary);
    }
    return order.map((c) => map.get(c)!);
  }, [filteredSalaryRows]);

  // Line / Shift / Grade Aggregation
  const buildGroupedCosting = useCallback(
    (mode: GroupingMode) => {
      const map = new Map<
        string,
        {
          groupLabel: string;
          workers: number;
          basic: number;
          gross: number;
          otHours: number;
          otAmount: number;
          nightShifts: number;
          nightAllowance: number;
          totalBonus: number;
          totalDed: number;
          net: number;
        }
      >();

      for (const r of filteredSalaryRows) {
        let key = '';
        if (mode === 'section') {
          key = r.employee.section?.trim()
            ? `${r.employee.section.trim()} (${r.employee.department})`
            : isEn
              ? `Unassigned Line (${r.employee.department})`
              : `লাইন অনির্ধারিত (${r.employee.department})`;
        } else if (mode === 'shift') {
          const sh = r.employee.defaultShiftId ? shiftById.get(r.employee.defaultShiftId) : null;
          key = sh
            ? `[${sh.code}] ${sh.name}`
            : isEn
              ? 'Unassigned Shift'
              : 'শিফট অনির্ধারিত';
        } else {
          const gr = r.employee.salaryGradeId ? gradeById.get(r.employee.salaryGradeId) : null;
          key = gr
            ? gr.gradeName
            : isEn
              ? 'Custom / Unassigned Grade'
              : 'কাস্টম / গ্রেড অনির্ধারিত';
        }

        const cur = map.get(key) ?? {
          groupLabel: key,
          workers: 0,
          basic: 0,
          gross: 0,
          otHours: 0,
          otAmount: 0,
          nightShifts: 0,
          nightAllowance: 0,
          totalBonus: 0,
          totalDed: 0,
          net: 0,
        };
        cur.workers += 1;
        cur.basic = round2(cur.basic + r.employee.basicSalary);
        cur.gross = round2(cur.gross + r.grossSalary);
        cur.otHours = round2(cur.otHours + r.totalRegularOtHours + r.totalHolidayOtHours);
        cur.otAmount = round2(cur.otAmount + r.totalOtAmount);
        cur.nightShifts = round2(cur.nightShifts + (r.rosterNightShifts || 0));
        cur.nightAllowance = round2(cur.nightAllowance + r.nightAllowance);
        cur.totalBonus = round2(cur.totalBonus + r.totalBonus);
        cur.totalDed = round2(cur.totalDed + r.totalDeduction);
        cur.net = round2(cur.net + r.netSalary);
        map.set(key, cur);
      }
      return Array.from(map.values()).sort((a, b) => b.net - a.net);
    },
    [filteredSalaryRows, shiftById, gradeById, isEn]
  );

  const groupedCostingData = useMemo(
    () => buildGroupedCosting(groupingMode),
    [buildGroupedCosting, groupingMode]
  );

  // Compliance & Audit Inspection
  const complianceInspections = useMemo<ComplianceInspection[]>(() => {
    return filteredEmployees.map((emp) => {
      const sRow = salaryRowByEmpId.get(emp.employeeId);
      const age = calculateAge(emp.dob);
      const isUnderage = age !== null && age < 18;
      const missingFields: string[] = [];
      if (!emp.photo) missingFields.push(isEn ? 'Photo' : 'ছবি');
      if (!emp.dob) missingFields.push(isEn ? 'Date of Birth' : 'জন্ম তারিখ');
      if (!emp.nidNumber) missingFields.push('NID');
      if (!emp.bloodGroup) missingFields.push(isEn ? 'Blood Group' : 'রক্তের গ্রুপ');
      if (!emp.punchCardId) missingFields.push(isEn ? 'Punch Card' : 'পাঞ্চ কার্ড');
      if (!emp.nomineeName || !emp.nomineeMobile) missingFields.push(isEn ? 'Nominee' : 'নমিনি');
      if (!emp.emergencyContactName || !emp.emergencyContactMobile)
        missingFields.push(isEn ? 'Emergency Contact' : 'জরুরি যোগাযোগ');

      const totalOtHours = sRow
        ? round2(sRow.totalRegularOtHours + sRow.totalHolidayOtHours)
        : 0;
      const hasHighAbsence = Boolean(sRow && sRow.effectiveAbsentDays >= 3);
      const hasHighOt = totalOtHours > 52;
      const hasDoubleOtRisk = Boolean(sRow?.hasDoubleOtRisk);

      const flags: string[] = [];
      if (isUnderage) flags.push(isEn ? 'Age < 18' : 'বয়স < ১৮');
      if (missingFields.length > 0)
        flags.push(isEn ? `Missing Docs (${missingFields.length})` : `নথি বাকি (${missingFields.length})`);
      if (hasHighAbsence)
        flags.push(
          isEn
            ? `High Absence (${formatHours(sRow!.effectiveAbsentDays)} days)`
            : `বেশি অনুপস্থিতি (${formatHours(sRow!.effectiveAbsentDays)} দিন)`
        );
      if (hasHighOt)
        flags.push(isEn ? `Excess OT (${formatHours(totalOtHours)} hrs)` : `অতিরিক্ত OT (${formatHours(totalOtHours)} ঘ.)`);
      if (hasDoubleOtRisk) flags.push(isEn ? 'Double OT Risk' : 'ডাবল OT ঝুঁকি');

      return {
        employee: emp,
        salaryRow: sRow,
        age,
        isUnderage,
        missingFields,
        hasHighAbsence,
        hasHighOt,
        hasDoubleOtRisk,
        totalOtHours,
        hasAnyFlag: flags.length > 0,
        statusSummary:
          flags.length > 0
            ? flags.join(' · ')
            : isEn
              ? 'Compliance Complete'
              : 'কমপ্লায়েন্স সম্পূর্ণ',
      };
    });
  }, [filteredEmployees, salaryRowByEmpId, isEn]);

  const filteredCompliance = useMemo(() => {
    if (complianceFilter === 'ALL') return complianceInspections;
    if (complianceFilter === 'ISSUES') {
      return complianceInspections.filter((c) => c.isUnderage || c.missingFields.length > 0);
    }
    if (complianceFilter === 'ABSENT_OT') {
      return complianceInspections.filter(
        (c) => c.hasHighAbsence || c.hasHighOt || c.hasDoubleOtRisk
      );
    }
    return complianceInspections.filter(
      (c) => Boolean(c.employee.nomineeName || c.employee.emergencyContactMobile)
    );
  }, [complianceInspections, complianceFilter]);

  // Executive Top Sheet Aggregates
  const topSheetTotals = useMemo(() => {
    return filteredSalaryRows.reduce(
      (acc, r) => ({
        workers: acc.workers + 1,
        basic: round2(acc.basic + r.employee.basicSalary),
        gross: round2(acc.gross + r.grossSalary),
        regOtHours: round2(acc.regOtHours + r.totalRegularOtHours),
        holOtHours: round2(acc.holOtHours + r.totalHolidayOtHours),
        regOtAmt: round2(acc.regOtAmt + r.regularOtAmount),
        holOtAmt: round2(acc.holOtAmt + r.holidayOtAmount),
        otAmt: round2(acc.otAmt + r.totalOtAmount),
        bonus: round2(acc.bonus + r.totalBonus),
        deduction: round2(acc.deduction + r.totalDeduction),
        net: round2(acc.net + r.netSalary),
      }),
      {
        workers: 0,
        basic: 0,
        gross: 0,
        regOtHours: 0,
        holOtHours: 0,
        regOtAmt: 0,
        holOtAmt: 0,
        otAmt: 0,
        bonus: 0,
        deduction: 0,
        net: 0,
      }
    );
  }, [filteredSalaryRows]);

  // Builder helper for any ReportTab dataset (used both for rendering tables AND Multi-Sheet Excel)
  const buildDatasetForTab = useCallback(
    (tab: ReportTab): ReportTableDataset => {
      switch (tab) {
        case 'top-sheet': {
          return {
            title: isEn
              ? 'Executive Payroll Top Sheet'
              : 'নির্বাহী পে-রোল টপ-শিট (Executive Top Sheet)',
            sheetName: 'Executive Top Sheet',
            columns: [
              {label: isEn ? 'Category' : 'বিভাগ (Category)', format: 'text'},
              {label: isEn ? 'Headcount' : 'জনবল', format: 'count'},
              {label: isEn ? 'Total Basic' : 'মোট মূল বেতন', format: 'money'},
              {label: isEn ? 'Total Gross' : 'মোট গ্রস বেতন', format: 'money'},
              {label: isEn ? 'Regular OT' : 'নিয়মিত OT', format: 'money'},
              {label: isEn ? 'Holiday OT' : 'ছুটির OT', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয় (Net)', format: 'money'},
            ],
            rows: categoryData.map((c) => {
              const catInfo = STAFF_CATEGORY_LABELS[c.category];
              return [
                isEn ? catInfo.enFull : `${catInfo.bn} (${catInfo.en})`,
                c.workers,
                c.basic,
                c.gross,
                c.regOtAmt,
                c.holOtAmt,
                c.totalBonus,
                c.totalDed,
                c.net,
              ];
            }),
            totalsRow: [
              isEn ? 'Grand Total' : 'সর্বমোট (Grand Total)',
              topSheetTotals.workers,
              topSheetTotals.basic,
              topSheetTotals.gross,
              topSheetTotals.regOtAmt,
              topSheetTotals.holOtAmt,
              topSheetTotals.bonus,
              topSheetTotals.deduction,
              topSheetTotals.net,
            ],
          };
        }

        case 'monthly-salary': {
          const totals = filteredSalaryRows.reduce(
            (acc, r) => ({
              basic: round2(acc.basic + r.employee.basicSalary),
              gross: round2(acc.gross + r.grossSalary),
              ot: round2(acc.ot + r.totalOtAmount),
              bonus: round2(acc.bonus + r.totalBonus),
              ded: round2(acc.ded + r.totalDeduction),
              net: round2(acc.net + r.netSalary),
            }),
            {basic: 0, gross: 0, ot: 0, bonus: 0, ded: 0, net: 0}
          );
          return {
            title: isEn
              ? 'Monthly Salary Report'
              : 'মাসিক বেতন রিপোর্ট (Monthly Salary Report)',
            sheetName: 'Monthly Salary',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Category' : 'বিভাগ', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Basic Salary' : 'Basic বেতন', format: 'money'},
              {label: isEn ? 'Gross Salary' : 'Gross বেতন', format: 'money'},
              {label: isEn ? 'Total OT' : 'মোট OT', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয়', format: 'money'},
            ],
            rows: filteredSalaryRows.map((r) => {
              const catInfo = STAFF_CATEGORY_LABELS[normalizeStaffCategory(r.employee.staffCategory)];
              return [
                r.employee.employeeId,
                r.employee.name,
                isEn ? catInfo.en : catInfo.bn,
                r.employee.department,
                r.employee.basicSalary,
                r.grossSalary,
                r.totalOtAmount,
                r.totalBonus,
                r.totalDeduction,
                r.netSalary,
              ];
            }),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredSalaryRows.length} staff` : `${filteredSalaryRows.length} জন`,
              '',
              '',
              totals.basic,
              totals.gross,
              totals.ot,
              totals.bonus,
              totals.ded,
              totals.net,
            ],
            rowEmployeeIds: filteredSalaryRows.map((r) => r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'bank-mfs': {
          const totalNet = round2(
            filteredBankMfsRows.reduce((s, item) => s + item.row.netSalary, 0)
          );
          return {
            title: isEn
              ? 'Bank, Mobile Banking (bKash/Nagad) & Cash Payment Transfer Sheet'
              : 'ব্যাংক, মোবাইল ব্যাংকিং (bKash/Nagad) ও ক্যাশ পেমেন্ট ট্রান্সফার শিট',
            sheetName: 'Bank MFS Cash Sheet',
            columns: [
              {label: isEn ? 'SL' : 'ক্রমিক', format: 'count'},
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Department & Designation' : 'ডিপার্টমেন্ট ও পদবি', format: 'text'},
              {label: isEn ? 'Payment Method' : 'পেমেন্ট মাধ্যম', format: 'text'},
              {label: isEn ? 'Account / Wallet No.' : 'অ্যাকাউন্ট / ওয়ালেট নম্বর', format: 'text'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয় টাকা', format: 'money'},
            ],
            rows: filteredBankMfsRows.map(({row, payment}, idx) => [
              idx + 1,
              row.employee.employeeId,
              row.employee.name,
              `${row.employee.department} · ${row.employee.designation}`,
              payment.category === 'cash'
                ? isEn
                  ? 'Cash in Hand'
                  : 'নগদ ক্যাশ (Cash)'
                : payment.bankOrProvider || (isEn ? payment.labelEn : payment.labelBn || payment.labelEn),
              payment.category === 'cash'
                ? isEn
                  ? 'Cash'
                  : 'নগদ'
                : payment.accountNumber || '—',
              row.netSalary,
            ]),
            totalsRow: [
              '',
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredBankMfsRows.length} staff` : `${filteredBankMfsRows.length} জন`,
              '',
              '',
              isEn ? 'Total Disbursement' : 'মোট ডিসবার্সমেন্ট',
              totalNet,
            ],
            rowEmployeeIds: filteredBankMfsRows.map((item) => item.row.employee.employeeId),
            idColIndex: 1,
            nameColIndex: 2,
          };
        }

        case 'category': {
          const totals = categoryData.reduce(
            (acc, c) => ({
              workers: acc.workers + c.workers,
              basic: round2(acc.basic + c.basic),
              gross: round2(acc.gross + c.gross),
              regOt: round2(acc.regOt + c.regOtAmt),
              holOt: round2(acc.holOt + c.holOtAmt),
              bonus: round2(acc.bonus + c.totalBonus),
              ded: round2(acc.ded + c.totalDed),
              net: round2(acc.net + c.net),
            }),
            {workers: 0, basic: 0, gross: 0, regOt: 0, holOt: 0, bonus: 0, ded: 0, net: 0}
          );
          return {
            title: isEn
              ? 'Category-wise Salary Summary (Worker / Staff / Officer)'
              : 'বিভাগভিত্তিক বেতন সারসংক্ষেপ (শ্রমিক / কর্মচারী / কর্মকর্তা)',
            sheetName: 'Category Summary',
            columns: [
              {label: isEn ? 'Category' : 'বিভাগ (Category)', format: 'text'},
              {label: isEn ? 'Headcount' : 'কর্মী সংখ্যা', format: 'count'},
              {label: isEn ? 'Total Basic' : 'মোট মূল বেতন', format: 'money'},
              {label: isEn ? 'Total Gross' : 'মোট গ্রস বেতন', format: 'money'},
              {label: 'Regular OT', format: 'money'},
              {label: 'Holiday OT', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয়', format: 'money'},
            ],
            rows: categoryData.map((c) => {
              const catInfo = STAFF_CATEGORY_LABELS[c.category];
              return [
                isEn ? catInfo.enFull : `${catInfo.bn} (${catInfo.en})`,
                c.workers,
                c.basic,
                c.gross,
                c.regOtAmt,
                c.holOtAmt,
                c.totalBonus,
                c.totalDed,
                c.net,
              ];
            }),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট (Total)',
              totals.workers,
              totals.basic,
              totals.gross,
              totals.regOt,
              totals.holOt,
              totals.bonus,
              totals.ded,
              totals.net,
            ],
          };
        }

        case 'department': {
          const totals = deptData.reduce(
            (acc, d) => ({
              workers: acc.workers + d.workers,
              basic: round2(acc.basic + d.basic),
              gross: round2(acc.gross + d.gross),
              regOt: round2(acc.regOt + d.regOtAmt),
              holOt: round2(acc.holOt + d.holOtAmt),
              bonus: round2(acc.bonus + d.totalBonus),
              ded: round2(acc.ded + d.totalDed),
              net: round2(acc.net + d.net),
            }),
            {workers: 0, basic: 0, gross: 0, regOt: 0, holOt: 0, bonus: 0, ded: 0, net: 0}
          );
          return {
            title: isEn
              ? 'Department-wise Salary Summary'
              : 'ডিপার্টমেন্টভিত্তিক বেতন সারসংক্ষেপ',
            sheetName: 'Department Salary',
            columns: [
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Headcount' : 'কর্মী সংখ্যা', format: 'count'},
              {label: isEn ? 'Total Basic' : 'মোট মূল বেতন', format: 'money'},
              {label: isEn ? 'Total Gross' : 'মোট গ্রস বেতন', format: 'money'},
              {label: 'Regular OT', format: 'money'},
              {label: 'Holiday OT', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয়', format: 'money'},
            ],
            rows: deptData.map((d) => [
              d.department,
              d.workers,
              d.basic,
              d.gross,
              d.regOtAmt,
              d.holOtAmt,
              d.totalBonus,
              d.totalDed,
              d.net,
            ]),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট (Total)',
              totals.workers,
              totals.basic,
              totals.gross,
              totals.regOt,
              totals.holOt,
              totals.bonus,
              totals.ded,
              totals.net,
            ],
          };
        }

        case 'line-shift-grade': {
          const modeTitle = isEn
            ? groupingMode === 'section'
              ? 'Salary Analysis by Line / Section'
              : groupingMode === 'shift'
                ? 'Salary & Night Allowance Analysis by Shift'
                : 'Headcount & Cost Analysis by Salary Grade'
            : groupingMode === 'section'
              ? 'লাইন / সেকশন অনুযায়ী বেতন বিশ্লেষণ'
              : groupingMode === 'shift'
                ? 'শিফট অনুযায়ী বেতন ও নাইট ভাতা বিশ্লেষণ'
                : 'বেতন গ্রেড অনুযায়ী জনবল ও ব্যয় বিশ্লেষণ';
          const firstColLabel = isEn
            ? groupingMode === 'section'
              ? 'Line / Section'
              : groupingMode === 'shift'
                ? 'Duty Shift'
                : 'Salary Grade'
            : groupingMode === 'section'
              ? 'লাইন / সেকশন'
              : groupingMode === 'shift'
                ? 'ডিউটি শিফট'
                : 'বেতন গ্রেড';
          const totals = groupedCostingData.reduce(
            (acc, g) => ({
              workers: acc.workers + g.workers,
              basic: round2(acc.basic + g.basic),
              gross: round2(acc.gross + g.gross),
              otHours: round2(acc.otHours + g.otHours),
              otAmt: round2(acc.otAmt + g.otAmount),
              nightShifts: round2(acc.nightShifts + g.nightShifts),
              nightAllow: round2(acc.nightAllow + g.nightAllowance),
              bonus: round2(acc.bonus + g.totalBonus),
              ded: round2(acc.ded + g.totalDed),
              net: round2(acc.net + g.net),
            }),
            {
              workers: 0,
              basic: 0,
              gross: 0,
              otHours: 0,
              otAmt: 0,
              nightShifts: 0,
              nightAllow: 0,
              bonus: 0,
              ded: 0,
              net: 0,
            }
          );
          return {
            title: modeTitle,
            sheetName:
              groupingMode === 'section'
                ? 'Line Costing'
                : groupingMode === 'shift'
                  ? 'Shift Costing'
                  : 'Grade Costing',
            columns: [
              {label: firstColLabel, format: 'text'},
              {label: isEn ? 'Headcount' : 'জনবল', format: 'count'},
              {label: isEn ? 'Total Basic' : 'মোট মূল বেতন', format: 'money'},
              {label: isEn ? 'Total Gross' : 'মোট গ্রস বেতন', format: 'money'},
              {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
              {label: isEn ? 'OT Amount' : 'OT টাকা', format: 'money'},
              {label: isEn ? 'Night Shifts' : 'নাইট শিফট', format: 'hours'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয়', format: 'money'},
            ],
            rows: groupedCostingData.map((g) => [
              g.groupLabel,
              g.workers,
              g.basic,
              g.gross,
              g.otHours,
              g.otAmount,
              g.nightShifts,
              g.totalBonus,
              g.totalDed,
              g.net,
            ]),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট (Total)',
              totals.workers,
              totals.basic,
              totals.gross,
              totals.otHours,
              totals.otAmt,
              totals.nightShifts,
              totals.bonus,
              totals.ded,
              totals.net,
            ],
          };
        }

        case 'attendance': {
          if (attendanceMode === 'single') {
            const totals = filteredSingleDayRows.reduce(
              (acc, r) => ({
                lateCount: acc.lateCount + (r.lateMinutes > 0 ? 1 : 0),
                lateMins: acc.lateMins + r.lateMinutes,
                regOt: round2(acc.regOt + r.regularOtHours),
                holOt: round2(acc.holOt + r.holidayOtHours),
                totOt: round2(acc.totOt + r.totalOtHours),
              }),
              {lateCount: 0, lateMins: 0, regOt: 0, holOt: 0, totOt: 0}
            );
            const dateDisplay = attendanceReportData?.startDate || attendanceSingleDate;
            const wd = getLocalizedWeekday(dateDisplay, attendanceReportData?.weekdayBn, isEn);
            const dayName = wd ? ` (${wd})` : '';
            return {
              title: isEn
                ? `Single-Day Attendance Report — ${dateDisplay}${dayName}`
                : `একক দিনের হাজিরা রিপোর্ট — ${dateDisplay}${dayName}`,
              sheetName: 'Daily Attendance',
              columns: [
                {label: isEn ? 'ID' : 'আইডি', format: 'text'},
                {label: isEn ? 'Punch Card' : 'পাঞ্চ কার্ড', format: 'text'},
                {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
                {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
                {label: isEn ? 'Status' : 'স্ট্যাটাস', format: 'text'},
                {label: isEn ? 'Assigned Shift & Time' : 'নির্ধারিত শিফট ও সময়', format: 'text'},
                {label: isEn ? 'In Time' : 'ইন টাইম', format: 'text'},
                {label: isEn ? 'Out Time' : 'আউট টাইম', format: 'text'},
                {label: isEn ? 'Late (min)' : 'বিলম্ব (মি.)', format: 'count'},
                {label: isEn ? 'Regular OT (hrs)' : 'সাধারণ OT (ঘ.)', format: 'hours'},
                {label: isEn ? 'Holiday OT (hrs)' : 'ছুটির OT (ঘ.)', format: 'hours'},
                {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
              ],
              rows: filteredSingleDayRows.map((r) => {
                const stInfo = ATTENDANCE_STATUS_INFO[r.status];
                const shiftDisplay = r.isWeeklyOff
                  ? isEn
                    ? 'OFF · Weekly Off'
                    : 'OFF · সাপ্তাহিক ছুটি'
                  : `[${r.shiftCode || '—'}] ${r.shiftName}${r.shiftTimeLabel ? ` · ${r.shiftTimeLabel}` : ''}`;
                return [
                  r.employeeId,
                  r.punchCardId || '—',
                  r.name,
                  r.department,
                  `${r.status} · ${isEn ? stInfo.shortEn : stInfo.shortBn}`,
                  shiftDisplay,
                  formatTimeDisplay12h(r.inTime),
                  formatTimeDisplay12h(r.outTime),
                  r.lateMinutes > 0 ? r.lateMinutes : '—',
                  r.regularOtHours,
                  r.holidayOtHours,
                  r.totalOtHours,
                ];
              }),
              totalsRow: [
                isEn ? 'Total' : 'সর্বমোট',
                isEn ? `${filteredSingleDayRows.length} staff` : `${filteredSingleDayRows.length} জন`,
                '',
                '',
                `P:${singleDaySummary.present} · A:${singleDaySummary.absent} · H:${singleDaySummary.half}`,
                '',
                '',
                '',
                totals.lateMins > 0
                  ? isEn
                    ? `${totals.lateCount} staff (${totals.lateMins}m)`
                    : `${totals.lateCount} জন (${totals.lateMins} মি.)`
                  : '—',
                totals.regOt,
                totals.holOt,
                totals.totOt,
              ],
              rowEmployeeIds: filteredSingleDayRows.map((r) => r.employeeId),
              idColIndex: 0,
              nameColIndex: 2,
            };
          }

          if (attendanceMode === 'custom') {
            const totals = filteredCustomAttendanceRows.reduce(
              (acc, r) => ({
                p: acc.p + r.presentDays,
                a: acc.a + r.absentDays,
                h: acc.h + r.halfDays,
                w: acc.w + r.weeklyHolidayDays,
                l: acc.l + r.paidLeaveDays,
                g: acc.g + r.publicHolidayDays,
                eff: round2(acc.eff + r.effectivePresentDays),
                lateDays: acc.lateDays + r.lateDays,
                lateMins: acc.lateMins + r.totalLateMinutes,
                ot: round2(acc.ot + r.totalOtHours),
              }),
              {p: 0, a: 0, h: 0, w: 0, l: 0, g: 0, eff: 0, lateDays: 0, lateMins: 0, ot: 0}
            );
            const spanDays =
              attendanceReportData?.mode === 'custom'
                ? attendanceReportData.totalDays
                : diffDaysInclusive(attendanceStartDate, attendanceEndDate) || 0;
            return {
              title: isEn
                ? `Custom Date Range Attendance Summary (${attendanceStartDate} to ${attendanceEndDate} · ${spanDays} days)`
                : `কাস্টম ডেট রেঞ্জ হাজিরা সারসংক্ষেপ (${attendanceStartDate} থেকে ${attendanceEndDate} · ${spanDays} দিন)`,
              sheetName: 'Custom Attendance',
              columns: [
                {label: isEn ? 'ID' : 'আইডি', format: 'text'},
                {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
                {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
                {label: isEn ? 'Present (P)' : 'উপস্থিত (P)', format: 'count'},
                {label: isEn ? 'Absent (A)' : 'অনুপস্থিত (A)', format: 'count'},
                {label: isEn ? 'Half Day (H)' : 'অর্ধদিবস (H)', format: 'count'},
                {label: isEn ? 'Weekly (W)' : 'সাপ্তাহিক (W)', format: 'count'},
                {label: isEn ? 'Paid Leave (L)' : 'সবেতন ছুটি (L)', format: 'count'},
                {label: isEn ? 'Public Hol. (G)' : 'সরকারি ছুটি (G)', format: 'count'},
                {label: isEn ? 'Effective Present' : 'কার্যকর উপস্থিতি', format: 'hours'},
                {label: isEn ? 'Late Days' : 'বিলম্বিত দিন', format: 'count'},
                {label: isEn ? 'Total Late (min)' : 'মোট বিলম্ব (মি.)', format: 'count'},
                {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
              ],
              rows: filteredCustomAttendanceRows.map((r) => [
                r.employeeId,
                r.name,
                r.department,
                r.presentDays,
                r.absentDays,
                r.halfDays,
                r.weeklyHolidayDays,
                r.paidLeaveDays,
                r.publicHolidayDays,
                r.effectivePresentDays,
                r.lateDays,
                r.totalLateMinutes,
                r.totalOtHours,
              ]),
              totalsRow: [
                isEn ? 'Total' : 'সর্বমোট',
                isEn ? `${filteredCustomAttendanceRows.length} staff` : `${filteredCustomAttendanceRows.length} জন`,
                '',
                totals.p,
                totals.a,
                totals.h,
                totals.w,
                totals.l,
                totals.g,
                totals.eff,
                totals.lateDays,
                totals.lateMins,
                totals.ot,
              ],
              rowEmployeeIds: filteredCustomAttendanceRows.map((r) => r.employeeId),
              idColIndex: 0,
              nameColIndex: 1,
            };
          }

          const totals = filteredSalaryRows.reduce(
            (acc, r) => ({
              p: acc.p + r.presentDays,
              a: acc.a + r.absentDays,
              h: acc.h + r.halfDays,
              w: acc.w + r.weeklyHolidayDays,
              l: acc.l + r.paidLeaveDays,
              g: acc.g + r.publicHolidayDays,
              eff: round2(acc.eff + r.effectivePresentDays),
              lateDays: acc.lateDays + (r.lateDays || 0),
              lateMins: acc.lateMins + (r.totalLateMinutes || 0),
              ot: round2(acc.ot + r.totalRegularOtHours + r.totalHolidayOtHours),
            }),
            {p: 0, a: 0, h: 0, w: 0, l: 0, g: 0, eff: 0, lateDays: 0, lateMins: 0, ot: 0}
          );
          return {
            title: isEn
              ? 'Monthly Attendance & Leave Summary'
              : 'মাসিক হাজিরা ও ছুটি সারসংক্ষেপ (Attendance Summary)',
            sheetName: 'Attendance Summary',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Present (P)' : 'উপস্থিত (P)', format: 'count'},
              {label: isEn ? 'Absent (A)' : 'অনুপস্থিত (A)', format: 'count'},
              {label: isEn ? 'Half Day (H)' : 'অর্ধদিবস (H)', format: 'count'},
              {label: isEn ? 'Weekly (W)' : 'সাপ্তাহিক (W)', format: 'count'},
              {label: isEn ? 'Paid Leave (L)' : 'সবেতন ছুটি (L)', format: 'count'},
              {label: isEn ? 'Public Hol. (G)' : 'সরকারি ছুটি (G)', format: 'count'},
              {label: isEn ? 'Effective Present' : 'কার্যকর উপস্থিতি', format: 'hours'},
              {label: isEn ? 'Late Days' : 'বিলম্বিত দিন', format: 'count'},
              {label: isEn ? 'Total Late (min)' : 'মোট বিলম্ব (মি.)', format: 'count'},
              {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
            ],
            rows: filteredSalaryRows.map((r) => [
              r.employee.employeeId,
              r.employee.name,
              r.employee.department,
              r.presentDays,
              r.absentDays,
              r.halfDays,
              r.weeklyHolidayDays,
              r.paidLeaveDays,
              r.publicHolidayDays,
              r.effectivePresentDays,
              r.lateDays || 0,
              r.totalLateMinutes || 0,
              round2(r.totalRegularOtHours + r.totalHolidayOtHours),
            ]),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredSalaryRows.length} staff` : `${filteredSalaryRows.length} জন`,
              '',
              totals.p,
              totals.a,
              totals.h,
              totals.w,
              totals.l,
              totals.g,
              totals.eff,
              totals.lateDays,
              totals.lateMins,
              totals.ot,
            ],
            rowEmployeeIds: filteredSalaryRows.map((r) => r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'ot': {
          const totals = filteredSalaryRows.reduce(
            (acc, r) => ({
              regHr: round2(acc.regHr + r.totalRegularOtHours),
              regAmt: round2(acc.regAmt + r.regularOtAmount),
              holHr: round2(acc.holHr + r.totalHolidayOtHours),
              holAmt: round2(acc.holAmt + r.holidayOtAmount),
              totAmt: round2(acc.totAmt + r.totalOtAmount),
            }),
            {regHr: 0, regAmt: 0, holHr: 0, holAmt: 0, totAmt: 0}
          );
          return {
            title: isEn
              ? 'Monthly Overtime (OT) Report'
              : 'মাসিক ওভারটাইম (OT) রিপোর্ট',
            sheetName: 'Overtime Report',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Reg. OT (hrs)' : 'নিয়মিত OT (ঘ.)', format: 'hours'},
              {label: isEn ? 'Reg. Rate' : 'নিয়মিত OT হার', format: 'money'},
              {label: isEn ? 'Reg. OT Amount' : 'নিয়মিত OT টাকা', format: 'money'},
              {label: isEn ? 'Hol. OT (hrs)' : 'ছুটির OT (ঘ.)', format: 'hours'},
              {label: isEn ? 'Hol. Rate' : 'ছুটির OT হার', format: 'money'},
              {label: isEn ? 'Hol. OT Amount' : 'ছুটির OT টাকা', format: 'money'},
              {label: isEn ? 'Total OT Amount' : 'মোট OT টাকা', format: 'money'},
            ],
            rows: filteredSalaryRows.map((r) => [
              r.employee.employeeId,
              r.employee.name,
              r.employee.department,
              r.totalRegularOtHours,
              r.regularOtRate,
              r.regularOtAmount,
              r.totalHolidayOtHours,
              r.holidayOtRate,
              r.holidayOtAmount,
              r.totalOtAmount,
            ]),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredSalaryRows.length} staff` : `${filteredSalaryRows.length} জন`,
              '',
              totals.regHr,
              '',
              totals.regAmt,
              totals.holHr,
              '',
              totals.holAmt,
              totals.totAmt,
            ],
            rowEmployeeIds: filteredSalaryRows.map((r) => r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'bonus': {
          const totals = filteredSalaryRows.reduce(
            (acc, r) => ({
              att: round2(acc.att + r.attendanceBonus),
              fest: round2(acc.fest + r.festivalBonus),
              prod: round2(acc.prod + r.productionBonus),
              night: round2(acc.night + r.nightAllowance),
              other: round2(acc.other + r.otherBonus),
              tot: round2(acc.tot + r.totalBonus),
            }),
            {att: 0, fest: 0, prod: 0, night: 0, other: 0, tot: 0}
          );
          return {
            title: isEn ? 'Bonus & Night Allowance Report' : 'বোনাস ও নাইট ভাতা রিপোর্ট',
            sheetName: 'Bonus & Allowance',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Attendance Bonus' : 'হাজিরা বোনাস', format: 'money'},
              {label: isEn ? 'Festival Bonus' : 'উৎসব বোনাস', format: 'money'},
              {label: isEn ? 'Production Bonus' : 'প্রোডাকশন বোনাস', format: 'money'},
              {label: isEn ? 'Night Allowance' : 'নাইট ভাতা', format: 'money'},
              {label: isEn ? 'Other Bonus' : 'অন্যান্য বোনাস', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
            ],
            rows: filteredSalaryRows.map((r) => [
              r.employee.employeeId,
              r.employee.name,
              r.attendanceBonus,
              r.festivalBonus,
              r.productionBonus,
              r.nightAllowance,
              r.otherBonus,
              r.totalBonus,
            ]),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredSalaryRows.length} staff` : `${filteredSalaryRows.length} জন`,
              totals.att,
              totals.fest,
              totals.prod,
              totals.night,
              totals.other,
              totals.tot,
            ],
            rowEmployeeIds: filteredSalaryRows.map((r) => r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'deduction': {
          const totals = filteredSalaryRows.reduce(
            (acc, r) => ({
              abs: round2(acc.abs + r.effectiveAbsentDays),
              attDed: round2(acc.attDed + r.attendanceDeduction),
              othDed: round2(acc.othDed + r.otherDeduction),
              loanDed: round2(acc.loanDed + (r.loanDeduction || 0)),
              lateDed: round2(acc.lateDed + (r.latePenaltyAmount || 0)),
              recDed: round2(acc.recDed + (r.recurringDeduction || 0)),
              taxDed: round2(acc.taxDed + (r.taxDeduction || 0)),
              pfDed: round2(acc.pfDed + (r.pfEmployeeDeduction || 0)),
              totDed: round2(acc.totDed + r.totalDeduction),
            }),
            {abs: 0, attDed: 0, othDed: 0, loanDed: 0, lateDed: 0, recDed: 0, taxDed: 0, pfDed: 0, totDed: 0}
          );
          return {
            title: isEn
              ? 'Absence, Loan, Tax, PF & Other Deduction Report'
              : 'অনুপস্থিতি, লোন, আয়কর, PF ও অন্যান্য কর্তন রিপোর্ট',
            sheetName: 'Deduction Report',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Effective Absent (days)' : 'কার্যকর অনুপস্থিতি (দিন)', format: 'hours'},
              {label: isEn ? 'Attendance Deduction' : 'হাজিরা কর্তন', format: 'money'},
              {label: isEn ? 'Late Penalty' : 'লেইট পেনাল্টি', format: 'money'},
              {label: isEn ? 'Other Deduction' : 'অন্যান্য কর্তন', format: 'money'},
              {label: isEn ? 'Recurring Ded.' : 'স্থায়ী কর্তন', format: 'money'},
              {label: isEn ? 'Loan EMI' : 'অগ্রিম / লোন', format: 'money'},
              {label: isEn ? 'Tax / TDS' : 'আয়কর (TDS)', format: 'money'},
              {label: isEn ? 'PF (Emp)' : 'PF (কর্মী)', format: 'money'},
              {label: isEn ? 'Deduction Note' : 'কর্তন নোট', format: 'text'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
            ],
            rows: filteredSalaryRows.map((r) => [
              r.employee.employeeId,
              r.employee.name,
              r.employee.department,
              r.effectiveAbsentDays,
              r.attendanceDeduction,
              r.latePenaltyAmount || 0,
              r.otherDeduction,
              r.recurringDeduction || 0,
              r.loanDeduction || 0,
              r.taxDeduction || 0,
              r.pfEmployeeDeduction || 0,
              r.deductionNote || '—',
              r.totalDeduction,
            ]),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredSalaryRows.length} staff` : `${filteredSalaryRows.length} জন`,
              '',
              totals.abs,
              totals.attDed,
              totals.lateDed,
              totals.othDed,
              totals.recDed,
              totals.loanDed,
              totals.taxDed,
              totals.pfDed,
              '',
              totals.totDed,
            ],
            rowEmployeeIds: filteredSalaryRows.map((r) => r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'compliance': {
          const flaggedCount = filteredCompliance.filter((c) => c.hasAnyFlag).length;
          return {
            title: isEn
              ? 'Labor Law & Compliance Audit Report'
              : 'বাংলাদেশ শ্রম আইন ও কমপ্লায়েন্স অডিট রিপোর্ট',
            sheetName: 'Compliance Audit',
            columns: [
              {label: isEn ? 'ID & Punch Card' : 'আইডি ও পাঞ্চ কার্ড', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Age & Blood Group' : 'বয়স ও রক্ত', format: 'text'},
              {label: isEn ? 'Nominee & Relation' : 'নমিনি ও সম্পর্ক', format: 'text'},
              {label: isEn ? 'Emergency Contact' : 'জরুরি যোগাযোগ', format: 'text'},
              {label: isEn ? 'Absent (days)' : 'অনুপস্থিত (দিন)', format: 'hours'},
              {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
              {label: isEn ? 'Audit Observation' : 'অডিট পর্যবেক্ষণ', format: 'text'},
            ],
            rows: filteredCompliance.map((c) => {
              const e = c.employee;
              const ageBlood = isEn
                ? `${c.age !== null ? `${c.age} yrs` : 'No DOB'} · ${e.bloodGroup || '—'}`
                : `${c.age !== null ? `${c.age} বছর` : 'বয়স নেই'} · ${e.bloodGroup || '—'}`;
              const nominee = e.nomineeName
                ? `${e.nomineeName} (${e.nomineeRelation || '—'})`
                : isEn
                  ? 'Incomplete'
                  : 'অসম্পূর্ণ';
              const emergency = e.emergencyContactMobile
                ? `${e.emergencyContactName || ''} (${e.emergencyContactMobile})`
                : isEn
                  ? 'Incomplete'
                  : 'অসম্পূর্ণ';
              return [
                `${e.employeeId}${e.punchCardId ? ` · ${e.punchCardId}` : ''}`,
                e.name,
                ageBlood,
                nominee,
                emergency,
                c.salaryRow?.effectiveAbsentDays ?? 0,
                c.totalOtHours,
                c.statusSummary,
              ];
            }),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredCompliance.length} staff` : `${filteredCompliance.length} জন`,
              '',
              '',
              '',
              round2(
                filteredCompliance.reduce(
                  (s, c) => s + (c.salaryRow?.effectiveAbsentDays ?? 0),
                  0
                )
              ),
              round2(filteredCompliance.reduce((s, c) => s + c.totalOtHours, 0)),
              isEn
                ? `Flags / Missing: ${flaggedCount} staff`
                : `সতর্কতা/বাকি: ${flaggedCount} জন`,
            ],
            rowEmployeeIds: filteredCompliance.map((c) => c.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'multi-month': {
          const totals = multiMonthRows.reduce(
            (acc, m) => ({
              gross: round2(acc.gross + m.totalGross),
              otHr: round2(acc.otHr + m.totalOtHours),
              otAmt: round2(acc.otAmt + m.totalOtAmount),
              bonus: round2(acc.bonus + m.totalBonus),
              ded: round2(acc.ded + m.totalDeduction),
              net: round2(acc.net + m.totalNetPayable),
            }),
            {gross: 0, otHr: 0, otAmt: 0, bonus: 0, ded: 0, net: 0}
          );
          return {
            title: isEn
              ? 'Multi-Month Salary & OT Comparison Report'
              : 'বহু-মাসের বেতন ও OT তুলনামূলক রিপোর্ট',
            sheetName: 'Multi-Month Comparison',
            columns: [
              {label: isEn ? 'Month & Year' : 'মাস ও বছর', format: 'text'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
              {label: isEn ? 'Active Staff' : 'সক্রিয় কর্মী', format: 'count'},
              {label: isEn ? 'Total Gross' : 'মোট গ্রস বেতন', format: 'money'},
              {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
              {label: isEn ? 'Total OT Amount' : 'মোট OT টাকা', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Total Net Salary' : 'মোট নিট বেতন', format: 'money'},
              {label: isEn ? 'vs Prev. Month' : 'পূর্ব মাসের তুলনা', format: 'signed-money'},
            ],
            rows: multiMonthRows.map((m) => [
              formatMonthLabel(m.year, m.month, settings.language),
              m.isLocked
                ? m.isSnapshotFrozen
                  ? isEn
                    ? 'Locked (Snapshot)'
                    : 'লককৃত (স্ন্যাপশট)'
                  : isEn
                    ? 'Locked'
                    : 'লক করা (Locked)'
                : isEn
                  ? 'Open'
                  : 'খোলা (Open)',
              m.activeWorkers,
              m.totalGross,
              m.totalOtHours,
              m.totalOtAmount,
              m.totalBonus,
              m.totalDeduction,
              m.totalNetPayable,
              m.netChangeFromPrev ?? (isEn ? 'First Month' : 'প্রথম মাস'),
            ]),
            totalsRow:
              multiMonthRows.length > 0
                ? [
                    isEn ? `Total ${multiMonthRows.length} months` : `মোট ${multiMonthRows.length} মাস`,
                    '',
                    '',
                    totals.gross,
                    totals.otHr,
                    totals.otAmt,
                    totals.bonus,
                    totals.ded,
                    totals.net,
                    '',
                  ]
                : undefined,
          };
        }

        case 'employee-history': {
          const totals = historyRows.reduce(
            (acc, h) => ({
              pres: round2(acc.pres + h.effectivePresentDays),
              abs: round2(acc.abs + h.effectiveAbsentDays),
              ot: round2(acc.ot + h.totalOtAmount),
              bonus: round2(acc.bonus + h.totalBonus),
              ded: round2(acc.ded + h.totalDeduction),
              net: round2(acc.net + h.netSalary),
            }),
            {pres: 0, abs: 0, ot: 0, bonus: 0, ded: 0, net: 0}
          );
          return {
            title: isEn
              ? `Employee Multi-Month Salary History (${historyEmpId})`
              : `শ্রমিকের বহু-মাসের বেতন ইতিহাস (${historyEmpId})`,
            sheetName: 'Employee History',
            columns: [
              {label: isEn ? 'Month & Year' : 'মাস ও বছর', format: 'text'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
              {label: isEn ? 'Present (days)' : 'উপস্থিত (দিন)', format: 'hours'},
              {label: isEn ? 'Absent (days)' : 'অনুপস্থিত (দিন)', format: 'hours'},
              {label: isEn ? 'Gross Salary' : 'Gross বেতন', format: 'money'},
              {label: isEn ? 'Total OT' : 'মোট OT', format: 'money'},
              {label: isEn ? 'Total Bonus' : 'মোট বোনাস', format: 'money'},
              {label: isEn ? 'Total Deduction' : 'মোট কর্তন', format: 'money'},
              {label: isEn ? 'Net Salary' : 'নিট বেতন', format: 'money'},
            ],
            rows: historyRows.map((h) => [
              formatMonthLabel(h.year, h.month, settings.language),
              h.isLocked
                ? h.isSnapshotFrozen
                  ? isEn
                    ? 'Locked (Snapshot)'
                    : 'লককৃত (স্ন্যাপশট)'
                  : isEn
                    ? 'Locked'
                    : 'লককৃত'
                : isEn
                  ? 'Open'
                  : 'খোলা',
              h.effectivePresentDays,
              h.effectiveAbsentDays,
              h.grossSalary,
              h.totalOtAmount,
              h.totalBonus,
              h.totalDeduction,
              h.netSalary,
            ]),
            totalsRow:
              historyRows.length > 0
                ? [
                    isEn ? `Total ${historyRows.length} months` : `মোট ${historyRows.length} মাস`,
                    '',
                    totals.pres,
                    totals.abs,
                    '',
                    totals.ot,
                    totals.bonus,
                    totals.ded,
                    totals.net,
                  ]
                : undefined,
          };
        }

        case 'employee-directory': {
          return {
            title: isEn
              ? 'Complete Employee Directory (Punch Card, Blood Group, Nominee & Contacts)'
              : 'পূর্ণাঙ্গ শ্রমিক ডিরেক্টরি (পাঞ্চ কার্ড, রক্ত, নমিনি ও ঠিকানাসহ)',
            sheetName: 'Worker Directory',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Punch Card' : 'পাঞ্চ কার্ড', format: 'text'},
              {label: isEn ? 'Employee Name' : 'শ্রমিকের নাম', format: 'text'},
              {label: isEn ? 'Category' : 'বিভাগ', format: 'text'},
              {label: isEn ? 'Gender & Blood' : 'লিঙ্গ ও রক্ত', format: 'text'},
              {label: isEn ? 'Date of Birth' : 'জন্ম তারিখ', format: 'text'},
              {label: isEn ? 'Mobile' : 'মোবাইল', format: 'text'},
              {label: isEn ? 'NID Number' : 'NID নম্বর', format: 'text'},
              {label: isEn ? 'Nominee & Emergency' : 'নমিনি ও জরুরি', format: 'text'},
              {label: isEn ? 'Dept & Designation' : 'ডিপার্টমেন্ট ও পদবি', format: 'text'},
              {label: isEn ? 'Shift & Grade' : 'শিফট ও গ্রেড', format: 'text'},
              {label: isEn ? 'Joined & Status' : 'যোগদান ও অবস্থা', format: 'text'},
            ],
            rows: filteredEmployees.map((e) => {
              const catInfo = STAFF_CATEGORY_LABELS[normalizeStaffCategory(e.staffCategory)];
              const sh = e.defaultShiftId ? shiftById.get(e.defaultShiftId) : null;
              const gr = e.salaryGradeId ? gradeById.get(e.salaryGradeId) : null;
              return [
                e.employeeId,
                e.punchCardId || '—',
                e.name,
                isEn ? catInfo.en : catInfo.bn,
                `${e.gender || '—'} · ${e.bloodGroup || '—'}`,
                e.dob || '—',
                e.mobile || '—',
                e.nidNumber || '—',
                `${e.nomineeName || '—'} / ${e.emergencyContactMobile || '—'}`,
                `${e.department} · ${e.designation}`,
                `${sh ? `[${sh.code}] ${sh.name}` : '—'} · ${gr ? gr.gradeName : isEn ? 'Custom' : 'কাস্টম'}`,
                `${e.joiningDate} · ${e.status}`,
              ];
            }),
            totalsRow: [
              isEn ? 'Total' : 'সর্বমোট',
              isEn ? `${filteredEmployees.length} staff` : `${filteredEmployees.length} জন`,
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
            ],
            rowEmployeeIds: filteredEmployees.map((e) => e.employeeId),
            idColIndex: 0,
            nameColIndex: 2,
          };
        }

        case 'leave-register': {
          const totalDaysSum = round2(
            filteredLeaveRequests.reduce((acc, r) => acc + (Number(r.totalDays) || 0), 0)
          );
          return {
            title: isEn
              ? `Leave Register (${monthConfig.year})`
              : `ছুটির নিবন্ধন রিপোর্ট (${monthConfig.year})`,
            sheetName: 'Leave Register',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Type' : 'ছুটির ধরন', format: 'text'},
              {label: isEn ? 'Dates' : 'তারিখ', format: 'text'},
              {label: isEn ? 'Working Days' : 'কর্মদিবস', format: 'hours'},
              {label: isEn ? 'Mode' : 'ধরন', format: 'text'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
              {label: isEn ? 'Reason' : 'কারণ', format: 'text'},
            ],
            rows: filteredLeaveRequests.map((r) => {
              const emp = employeeById.get(r.employeeId);
              return [
                r.employeeId,
                emp?.name || r.employeeName || r.employeeId,
                emp?.department || r.department || '—',
                r.leaveType.toUpperCase(),
                r.startDate === r.endDate ? r.startDate : `${r.startDate} → ${r.endDate}`,
                r.totalDays,
                r.isHalfDay ? (isEn ? 'Half-Day (0.5)' : 'অর্ধদিবস (০.৫)') : (isEn ? 'Full Day' : 'পূর্ণ দিন'),
                r.status.toUpperCase(),
                r.reason || '—',
              ];
            }),
            totalsRow:
              filteredLeaveRequests.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${filteredLeaveRequests.length} requests` : `${filteredLeaveRequests.length} টি আবেদন`,
                    '',
                    '',
                    '',
                    totalDaysSum,
                    '',
                    '',
                    '',
                  ]
                : undefined,
            rowEmployeeIds: filteredLeaveRequests.map((r) => r.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'loan-ledger': {
          const totals = filteredLoans.reduce(
            (acc, l) => ({
              principal: round2(acc.principal + Number(l.principalAmount || 0)),
              emi: round2(acc.emi + Number(l.monthlyInstallment || 0)),
              paid: round2(acc.paid + Number(l.paidAmount || 0)),
              remaining: round2(acc.remaining + Number(l.remainingBalance || 0)),
            }),
            {principal: 0, emi: 0, paid: 0, remaining: 0}
          );
          return {
            title: isEn
              ? 'Employee Advance & Loan EMI Ledger'
              : 'অগ্রিম বেতন ও লোন কিস্তি লেজার',
            sheetName: 'Loan Ledger',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Type' : 'ধরন', format: 'text'},
              {label: isEn ? 'Start Month' : 'শুরুর মাস', format: 'text'},
              {label: isEn ? 'Principal' : 'মূল টাকা', format: 'money'},
              {label: isEn ? 'Monthly EMI' : 'মাসিক কিস্তি', format: 'money'},
              {label: isEn ? 'Paid' : 'পরিশোধিত', format: 'money'},
              {label: isEn ? 'Remaining' : 'বাকি টাকা', format: 'money'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
            ],
            rows: filteredLoans.map((l) => {
              const emp = employeeById.get(l.employeeId);
              return [
                l.employeeId,
                emp?.name || l.employeeName || l.employeeId,
                emp?.department || l.department || '—',
                l.loanType === 'advance' ? (isEn ? 'Advance' : 'অগ্রিম') : (isEn ? 'Loan' : 'লোন'),
                l.startMonthKey,
                l.principalAmount,
                l.monthlyInstallment,
                l.paidAmount,
                l.remainingBalance,
                l.status.toUpperCase(),
              ];
            }),
            totalsRow:
              filteredLoans.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${filteredLoans.length} loans` : `${filteredLoans.length} টি`,
                    '',
                    '',
                    '',
                    totals.principal,
                    totals.emi,
                    totals.paid,
                    totals.remaining,
                    '',
                  ]
                : undefined,
            rowEmployeeIds: filteredLoans.map((l) => l.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'increment-history': {
          const totalDelta = round2(
            filteredIncrements.reduce((acc, inc) => acc + (Number(inc.newGross) - Number(inc.prevGross)), 0)
          );
          return {
            title: isEn
              ? 'Salary Increment, Promotion & Transfer Register'
              : 'বেতন বৃদ্ধি, পদোন্নতি ও বদলির ইতিহাস রিপোর্ট',
            sheetName: 'Increment History',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Effective Date' : 'কার্যকর তারিখ', format: 'text'},
              {label: isEn ? 'Change Type' : 'পরিবর্তনের ধরন', format: 'text'},
              {label: isEn ? 'Designation' : 'পদবি', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Prev Gross' : 'পূর্বের গ্রস', format: 'money'},
              {label: isEn ? 'New Gross' : 'নতুন গ্রস', format: 'money'},
              {label: isEn ? 'Net Change' : 'গ্রস পরিবর্তন', format: 'signed-money'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
            ],
            rows: filteredIncrements.map((inc) => {
              const emp = employeeById.get(inc.employeeId);
              const delta = round2(Number(inc.newGross) - Number(inc.prevGross));
              return [
                inc.employeeId,
                emp?.name || inc.employeeName || inc.employeeId,
                inc.effectiveDate,
                inc.changeType.toUpperCase(),
                inc.prevDesignation === inc.newDesignation
                  ? inc.newDesignation
                  : `${inc.prevDesignation} → ${inc.newDesignation}`,
                inc.prevDepartment === inc.newDepartment
                  ? inc.newDepartment
                  : `${inc.prevDepartment} → ${inc.newDepartment}`,
                inc.prevGross,
                inc.newGross,
                delta,
                (inc.status || 'applied').toUpperCase(),
              ];
            }),
            totalsRow:
              filteredIncrements.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${filteredIncrements.length} records` : `${filteredIncrements.length} টি রেকর্ড`,
                    '',
                    '',
                    '',
                    '',
                    '',
                    '',
                    totalDelta,
                    '',
                  ]
                : undefined,
            rowEmployeeIds: filteredIncrements.map((inc) => inc.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'ff-settlements': {
          const totals = filteredSettlements.reduce(
            (acc, s) => ({
              proRata: round2(acc.proRata + Number(s.proRataGross || 0)),
              leave: round2(acc.leave + Number(s.leaveEncashmentAmount || 0)),
              benefit: round2(acc.benefit + Number(s.serviceBenefitAmount || 0)),
              loan: round2(acc.loan + Number(s.loanRecoveryAmount || 0)),
              net: round2(acc.net + Number(s.netPayable || 0)),
            }),
            {proRata: 0, leave: 0, benefit: 0, loan: 0, net: 0}
          );
          return {
            title: isEn
              ? 'Full & Final (F&F) Settlement Register'
              : 'চূড়ান্ত হিসাব (F&F Settlement) নিবন্ধন',
            sheetName: 'FF Settlements',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Separation' : 'কারণ', format: 'text'},
              {label: isEn ? 'Last Working Day' : 'শেষ কর্মদিবস', format: 'text'},
              {label: isEn ? 'Pro-Rata Gross' : 'আনুপাতিক বেতন', format: 'money'},
              {label: isEn ? 'Leave Encash' : 'ছুটি নগদায়ন', format: 'money'},
              {label: isEn ? 'Service Benefit' : 'সার্ভিস বেনিফিট', format: 'money'},
              {label: isEn ? 'Loan Recovery' : 'লোন সমন্বয়', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রাপ্য', format: 'money'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
            ],
            rows: filteredSettlements.map((s) => [
              s.employeeId,
              s.employeeName,
              s.department,
              s.separationType.toUpperCase(),
              s.lastWorkingDay,
              s.proRataGross,
              s.leaveEncashmentAmount,
              s.serviceBenefitAmount,
              s.loanRecoveryAmount,
              s.netPayable,
              s.status.toUpperCase(),
            ]),
            totalsRow:
              filteredSettlements.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${filteredSettlements.length} exits` : `${filteredSettlements.length} জন`,
                    '',
                    '',
                    '',
                    totals.proRata,
                    totals.leave,
                    totals.benefit,
                    totals.loan,
                    totals.net,
                    '',
                  ]
                : undefined,
            rowEmployeeIds: filteredSettlements.map((s) => s.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'pf-statement': {
          const rowsSource = filteredEmployees
            .map((emp) => {
              const sRow = salaryRowByEmpId.get(emp.employeeId);
              const ledger = pfLedgerAggByEmpId.get(emp.employeeId) ?? {
                empShare: 0,
                erShare: 0,
                profit: 0,
                payouts: 0,
                entries: 0,
              };
              const monthEmp = sRow?.pfEmployeeDeduction || 0;
              const monthEr = sRow?.pfEmployerContribution || 0;
              const totalBalance = round2(ledger.empShare + ledger.erShare);
              return {
                emp,
                monthEmp,
                monthEr,
                cumEmp: ledger.empShare,
                cumEr: ledger.erShare,
                profit: ledger.profit,
                payouts: ledger.payouts,
                totalBalance,
                entries: ledger.entries,
              };
            })
            .filter((item) => {
              if (pfReportFilter === 'ENROLLED') return item.emp.isPfEnrolled !== false;
              if (pfReportFilter === 'WITH_BALANCE') {
                return item.totalBalance !== 0 || item.monthEmp > 0 || item.entries > 0;
              }
              return true;
            });

          const totals = rowsSource.reduce(
            (acc, item) => ({
              monthEmp: round2(acc.monthEmp + item.monthEmp),
              monthEr: round2(acc.monthEr + item.monthEr),
              cumEmp: round2(acc.cumEmp + item.cumEmp),
              cumEr: round2(acc.cumEr + item.cumEr),
              profit: round2(acc.profit + item.profit),
              payouts: round2(acc.payouts + item.payouts),
              totalBalance: round2(acc.totalBalance + item.totalBalance),
            }),
            {monthEmp: 0, monthEr: 0, cumEmp: 0, cumEr: 0, profit: 0, payouts: 0, totalBalance: 0}
          );

          return {
            title: isEn
              ? 'Provident Fund (PF) Statement & Cumulative Ledger'
              : 'প্রভিডেন্ট ফান্ড (PF) স্টেটমেন্ট ও সঞ্চিত লেজার',
            sheetName: 'PF Statement',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'PF Member ID' : 'PF মেম্বার আইডি', format: 'text'},
              {label: isEn ? 'PF Join Date' : 'PF শুরুর তারিখ', format: 'text'},
              {label: isEn ? 'PF Status' : 'অবস্থা', format: 'text'},
              {label: isEn ? 'Month Emp PF' : 'চলতি মাস (কর্মী)', format: 'money'},
              {label: isEn ? 'Month Er PF' : 'চলতি মাস (প্রতিষ্ঠান)', format: 'money'},
              {label: isEn ? 'Net Emp Share' : 'নিট কর্মী অংশ', format: 'money'},
              {label: isEn ? 'Net Er Share' : 'নিট প্রতিষ্ঠান অংশ', format: 'money'},
              {label: isEn ? 'Profit / Interest' : 'মুনাফা / সুদ', format: 'money'},
              {label: isEn ? 'Withdrawals / F&F' : 'উত্তোলন / F&F', format: 'money'},
              {label: isEn ? 'Total PF Balance' : 'মোট PF ব্যালেন্স', format: 'money'},
            ],
            rows: rowsSource.map((item) => [
              item.emp.employeeId,
              item.emp.name,
              item.emp.department,
              item.emp.pfMemberId || '—',
              item.emp.pfJoinDate || item.emp.joiningDate || '—',
              item.emp.status === 'Inactive'
                ? isEn
                  ? 'Inactive'
                  : 'নিষ্ক্রিয়'
                : item.emp.isPfEnrolled !== false
                  ? isEn
                    ? 'Enrolled'
                    : 'চালু'
                  : isEn
                    ? 'Exempt'
                    : 'অব্যাহতি',
              item.monthEmp,
              item.monthEr,
              item.cumEmp,
              item.cumEr,
              item.profit,
              item.payouts,
              item.totalBalance,
            ]),
            totalsRow:
              rowsSource.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${rowsSource.length} staff` : `${rowsSource.length} জন`,
                    '',
                    '',
                    '',
                    '',
                    totals.monthEmp,
                    totals.monthEr,
                    totals.cumEmp,
                    totals.cumEr,
                    totals.profit,
                    totals.payouts,
                    totals.totalBalance,
                  ]
                : undefined,
            rowEmployeeIds: rowsSource.map((item) => item.emp.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'tds-tax': {
          if (tdsViewMode === 'ytd') {
            const rowsSource = (tdsYtdData?.employees || []).filter((e) => {
              if (!matchesEmpFilters(e.employeeId, e.employeeName, e.department)) return false;
              const fullEmp = employeeById.get(e.employeeId);
              if (tdsFilter === 'TAXABLE') return e.totalTaxDeducted > 0;
              if (tdsFilter === 'EXEMPT_OR_NO_TIN') {
                return Boolean(fullEmp?.isTaxExempt) || !e.tinNumber?.trim();
              }
              return true;
            });
            const totals = rowsSource.reduce(
              (acc, e) => ({
                gross: round2(acc.gross + e.totalGross),
                payrollTds: round2(acc.payrollTds + e.payrollTaxTotal),
                ffTds: round2(acc.ffTds + e.settlementTaxTotal),
                totalTds: round2(acc.totalTds + e.totalTaxDeducted),
              }),
              {gross: 0, payrollTds: 0, ffTds: 0, totalTds: 0}
            );
            return {
              title: isEn
                ? `YTD Income Tax (TDS) Summary (${tdsFromMonth} to ${tdsToMonth})`
                : `বাৎসরিক (YTD) আয়কর ও TDS সারসংক্ষেপ (${tdsFromMonth} থেকে ${tdsToMonth})`,
              sheetName: 'TDS YTD Summary',
              columns: [
                {label: isEn ? 'ID' : 'আইডি', format: 'text'},
                {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
                {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
                {label: isEn ? 'e-TIN Number' : 'e-TIN নম্বর', format: 'text'},
                {label: isEn ? 'Tax Zone / Circle' : 'ট্যাক্স জোন / সার্কেল', format: 'text'},
                {label: isEn ? 'YTD Gross' : 'মোট গ্রস আয়', format: 'money'},
                {label: isEn ? 'Payroll YTD TDS' : 'মাসিক বেতন TDS', format: 'money'},
                {label: isEn ? 'F&F Settlement TDS' : 'F&F নিষ্পত্তি TDS', format: 'money'},
                {label: isEn ? 'Total YTD TDS' : 'মোট বাৎসরিক TDS', format: 'money'},
              ],
              rows: rowsSource.map((e) => [
                e.employeeId,
                e.employeeName,
                e.department,
                e.tinNumber || '—',
                e.taxZone || '—',
                e.totalGross,
                e.payrollTaxTotal,
                e.settlementTaxTotal,
                e.totalTaxDeducted,
              ]),
              totalsRow:
                rowsSource.length > 0
                  ? [
                      isEn ? 'Total' : 'সর্বমোট',
                      isEn ? `${rowsSource.length} staff` : `${rowsSource.length} জন`,
                      '',
                      '',
                      '',
                      totals.gross,
                      totals.payrollTds,
                      totals.ffTds,
                      totals.totalTds,
                    ]
                  : undefined,
              rowEmployeeIds: rowsSource.map((e) => e.employeeId),
              idColIndex: 0,
              nameColIndex: 1,
            };
          }

          const rowsSource = filteredSalaryRows.filter((r) => {
            if (tdsFilter === 'TAXABLE') return (r.taxDeduction || 0) > 0;
            if (tdsFilter === 'EXEMPT_OR_NO_TIN') {
              return Boolean(r.employee.isTaxExempt) || !r.employee.tinNumber?.trim();
            }
            return true;
          });

          const totals = rowsSource.reduce(
            (acc, r) => {
              const monthlyTds = r.taxDeduction || 0;
              return {
                gross: round2(acc.gross + r.grossSalary),
                monthlyTds: round2(acc.monthlyTds + monthlyTds),
                annualEst: round2(acc.annualEst + monthlyTds * 12),
              };
            },
            {gross: 0, monthlyTds: 0, annualEst: 0}
          );

          return {
            title: isEn
              ? 'Income Tax (TDS) & e-TIN Deduction Statement'
              : 'আয়কর (TDS) ও e-TIN কর্তন স্টেটমেন্ট',
            sheetName: 'TDS Tax Statement',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'e-TIN Number' : 'e-TIN নম্বর', format: 'text'},
              {label: isEn ? 'Tax Zone / Circle' : 'ট্যাক্স জোন / সার্কেল', format: 'text'},
              {label: isEn ? 'Tax Mode' : 'ট্যাক্স অবস্থা', format: 'text'},
              {label: isEn ? 'Gross Salary' : 'গ্রস বেতন', format: 'money'},
              {label: isEn ? 'Monthly TDS' : 'মাসিক TDS', format: 'money'},
              {label: isEn ? 'Est. Annual TDS' : 'আনুমানিক বাৎসরিক TDS', format: 'money'},
            ],
            rows: rowsSource.map((r) => {
              const e = r.employee;
              const monthlyTds = r.taxDeduction || 0;
              const modeLabel = e.isTaxExempt
                ? isEn
                  ? 'Tax Exempt'
                  : 'ট্যাক্স অব্যাহতি'
                : e.monthlyTaxOverride !== null && e.monthlyTaxOverride !== undefined
                  ? isEn
                    ? 'Manual Override'
                    : 'ম্যানুয়াল নির্ধারিত'
                  : monthlyTds > 0
                    ? isEn
                      ? 'Auto Slab'
                      : 'অটো স্ল্যাব'
                    : isEn
                      ? 'Below Threshold'
                      : 'সীমার নিচে';
              return [
                e.employeeId,
                e.name,
                e.department,
                e.tinNumber || '—',
                e.taxZone || '—',
                modeLabel,
                r.grossSalary,
                monthlyTds,
                round2(monthlyTds * 12),
              ];
            }),
            totalsRow:
              rowsSource.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${rowsSource.length} staff` : `${rowsSource.length} জন`,
                    '',
                    '',
                    '',
                    '',
                    totals.gross,
                    totals.monthlyTds,
                    totals.annualEst,
                  ]
                : undefined,
            rowEmployeeIds: rowsSource.map((r) => r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'document-audit': {
          const audited = filteredEmployees
            .map((emp) => {
              const summary = docSummaryByEmpId.get(emp.employeeId);
              const totalFiles = summary?.totalCount || 0;
              const types = summary?.docTypes || new Set<EmployeeDocumentType>();
              const hasNidFile = types.has('nid');
              const hasApptFile = types.has('appointment_letter');
              const hasEtinFile = types.has('etin');
              const missingProfile: string[] = [];
              if (!emp.photo) missingProfile.push(isEn ? 'Photo' : 'ছবি');
              if (!emp.nidNumber) missingProfile.push(isEn ? 'NID No.' : 'NID নম্বর');
              if (!emp.mobile) missingProfile.push(isEn ? 'Mobile' : 'মোবাইল');
              if (!emp.bankInfo) missingProfile.push(isEn ? 'Bank/MFS' : 'ব্যাংক/MFS');
              if (!emp.nomineeName || !emp.nomineeMobile) {
                missingProfile.push(isEn ? 'Nominee' : 'নমিনি');
              }
              if (!emp.emergencyContactName || !emp.emergencyContactMobile) {
                missingProfile.push(isEn ? 'Emergency' : 'জরুরি যোগাযোগ');
              }
              const isReady = hasNidFile && hasApptFile && missingProfile.length === 0;
              return {
                emp,
                totalFiles,
                hasNidFile,
                hasApptFile,
                hasEtinFile,
                missingProfile,
                isReady,
              };
            })
            .filter((item) => {
              if (docAuditFilter === 'INCOMPLETE') return !item.isReady;
              if (docAuditFilter === 'NO_FILES') return item.totalFiles === 0;
              if (docAuditFilter === 'READY') return item.isReady;
              return true;
            });

          const uploadedMark = isEn ? 'Uploaded' : 'আপলোড আছে';
          const missingMark = isEn ? 'Missing' : 'বাকি আছে';
          const readyCount = audited.filter((a) => a.isReady).length;

          return {
            title: isEn
              ? 'Employee Document Vault & Onboarding Readiness Audit'
              : 'ডকুমেন্ট ভল্ট ও অনবোর্ডিং প্রোফাইল সম্পূর্ণতা অডিট',
            sheetName: 'Document Audit',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Vault Files' : 'আপলোড ফাইল', format: 'count'},
              {label: isEn ? 'NID Scan' : 'NID স্ক্যান', format: 'text'},
              {label: isEn ? 'Appt. Letter' : 'নিয়োগপত্র', format: 'text'},
              {label: isEn ? 'e-TIN File' : 'e-TIN ফাইল', format: 'text'},
              {label: isEn ? 'Missing Profile Fields' : 'অসম্পূর্ণ প্রোফাইল তথ্য', format: 'text'},
              {label: isEn ? 'Status' : 'প্রস্তুতি অবস্থা', format: 'text'},
            ],
            rows: audited.map((item) => [
              item.emp.employeeId,
              item.emp.name,
              item.emp.department,
              item.totalFiles,
              item.hasNidFile ? uploadedMark : missingMark,
              item.hasApptFile ? uploadedMark : missingMark,
              item.hasEtinFile ? uploadedMark : missingMark,
              item.missingProfile.length > 0
                ? item.missingProfile.join(', ')
                : isEn
                  ? 'All Filled'
                  : 'সব পূরণকৃত',
              item.isReady
                ? isEn
                  ? 'Complete'
                  : 'সম্পূর্ণ'
                : isEn
                  ? 'Pending Items'
                  : 'অসম্পূর্ণ',
            ]),
            totalsRow:
              audited.length > 0
                ? [
                    isEn ? 'Summary' : 'সারসংক্ষেপ',
                    isEn ? `${audited.length} staff` : `${audited.length} জন`,
                    '',
                    audited.reduce((s, a) => s + a.totalFiles, 0),
                    '',
                    '',
                    '',
                    '',
                    isEn
                      ? `Ready: ${readyCount} / ${audited.length}`
                      : `সম্পূর্ণ: ${readyCount} / ${audited.length}`,
                  ]
                : undefined,
            rowEmployeeIds: audited.map((a) => a.emp.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'contract-probation': {
          const todayYmd = toYmdLocal(new Date());
          const empTypeLabel = (type?: string) => {
            switch (type) {
              case 'probation':
                return isEn ? 'Probation' : 'প্রবেশন';
              case 'contractual':
                return isEn ? 'Contractual' : 'চুক্তিভিত্তিক';
              case 'intern':
                return isEn ? 'Intern' : 'ইন্টার্ন';
              case 'part_time':
                return isEn ? 'Part-Time' : 'খণ্ডকালীন';
              case 'daily_wage':
                return isEn ? 'Daily Wage' : 'দৈনিক মজুরি';
              default:
                return isEn ? 'Permanent' : 'স্থায়ী';
            }
          };

          const items = filteredEmployees
            .filter((e) => e.status === 'Active')
            .map((emp) => {
              const type = emp.employmentType || 'permanent';
              const contractDiff = emp.contractEndDate
                ? diffDaysInclusive(todayYmd, emp.contractEndDate)
                : null;
              const confirmDiff = emp.confirmationDate
                ? diffDaysInclusive(todayYmd, emp.confirmationDate)
                : null;

              let alertText = isEn ? 'Active / Regular' : 'সক্রিয় / নিয়মিত';
              let isUrgent = false;

              if (contractDiff !== null) {
                const daysRem = contractDiff - 1;
                if (daysRem < 0) {
                  alertText = isEn
                    ? `Contract Expired (${Math.abs(daysRem)}d ago)`
                    : `চুক্তির মেয়াদ শেষ (${Math.abs(daysRem)} দিন আগে)`;
                  isUrgent = true;
                } else if (daysRem <= 60) {
                  alertText = isEn
                    ? `Contract Ends in ${daysRem}d`
                    : `চুক্তি শেষ হবে ${daysRem} দিনে`;
                  isUrgent = true;
                } else {
                  alertText = isEn
                    ? `Contract Active (${daysRem}d left)`
                    : `চুক্তি সক্রিয় (${daysRem} দিন বাকি)`;
                }
              } else if (type === 'probation') {
                if (confirmDiff !== null) {
                  const daysRem = confirmDiff - 1;
                  if (daysRem < 0) {
                    alertText = isEn
                      ? `Confirmation Overdue (${Math.abs(daysRem)}d)`
                      : `কনফার্মেশন বকেয়া (${Math.abs(daysRem)} দিন)`;
                    isUrgent = true;
                  } else if (daysRem <= 30) {
                    alertText = isEn
                      ? `Confirmation in ${daysRem}d`
                      : `কনফার্মেশন ${daysRem} দিনে`;
                    isUrgent = true;
                  } else {
                    alertText = isEn
                      ? `Probation (${daysRem}d to confirm)`
                      : `প্রবেশন (${daysRem} দিন বাকি)`;
                  }
                } else {
                  alertText = isEn ? 'Probation (No Confirm Date)' : 'প্রবেশন (তারিখ নির্ধারিত নয়)';
                  isUrgent = true;
                }
              } else if (type === 'intern' || type === 'contractual') {
                alertText = isEn ? `${empTypeLabel(type)} (No End Date)` : `${empTypeLabel(type)} (মেয়াদ উল্লেখ নেই)`;
              }

              return {
                emp,
                type,
                contractDiff,
                confirmDiff,
                isUrgent,
                alertText,
              };
            })
            .filter((item) => {
              if (contractFilter === 'PROBATION') return item.type === 'probation';
              if (contractFilter === 'EXPIRING_SOON') return item.isUrgent;
              if (contractFilter === 'ALL_TRACKED') {
                return (
                  item.type !== 'permanent' ||
                  Boolean(item.emp.contractEndDate) ||
                  Boolean(item.emp.confirmationDate)
                );
              }
              return true;
            });

          const urgentCount = items.filter((i) => i.isUrgent).length;

          return {
            title: isEn
              ? 'Probation, Confirmation & Contract Expiry Tracker'
              : 'প্রবেশন, কনফার্মেশন ও চুক্তির মেয়াদ ট্র্যাকার',
            sheetName: 'Contract & Probation',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Dept & Designation' : 'ডিপার্টমেন্ট ও পদবি', format: 'text'},
              {label: isEn ? 'Employment Type' : 'চাকরির ধরন', format: 'text'},
              {label: isEn ? 'Joining Date' : 'যোগদানের তারিখ', format: 'text'},
              {label: isEn ? 'Confirmation Date' : 'কনফার্মেশন তারিখ', format: 'text'},
              {label: isEn ? 'Contract End Date' : 'চুক্তির শেষ তারিখ', format: 'text'},
              {label: isEn ? 'Notice (Days)' : 'নোটিশ (দিন)', format: 'count'},
              {label: isEn ? 'Milestone / Alert' : 'মাইলস্টোন ও সতর্কতা', format: 'text'},
            ],
            rows: items.map((item) => [
              item.emp.employeeId,
              item.emp.name,
              `${item.emp.department} · ${item.emp.designation}`,
              empTypeLabel(item.type),
              item.emp.joiningDate || '—',
              item.emp.confirmationDate || '—',
              item.emp.contractEndDate || '—',
              item.emp.noticePeriodDays ?? '—',
              item.alertText,
            ]),
            totalsRow:
              items.length > 0
                ? [
                    isEn ? 'Summary' : 'সারসংক্ষেপ',
                    isEn ? `${items.length} staff` : `${items.length} জন`,
                    '',
                    '',
                    '',
                    '',
                    '',
                    '',
                    isEn
                      ? `Action / Due Soon: ${urgentCount}`
                      : `মনোযোগ প্রয়োজন: ${urgentCount} জন`,
                  ]
                : undefined,
            rowEmployeeIds: items.map((i) => i.emp.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'disbursement-reconciliation': {
          const rowsSource = filteredSalaryRows
            .map((r) => {
              const disb = disbursementByEmpId.get(r.employee.employeeId);
              const resolved = resolveEmployeePaymentDisplay(r.employee, paymentMethods);
              const methodDef = disb?.paymentMethodId
                ? paymentMethodById.get(disb.paymentMethodId)
                : r.employee.paymentMethodId
                  ? paymentMethodById.get(r.employee.paymentMethodId)
                  : undefined;
              const isPaid = disb?.status === 'paid';
              const paidAmount = isPaid
                ? round2((disb?.paidAmount ?? 0) > 0 ? disb!.paidAmount : r.netSalary)
                : 0;
              const remainingDue = round2(Math.max(0, r.netSalary - paidAmount));
              const statusLabel = isPaid
                ? remainingDue > 0
                  ? isEn
                    ? 'Partial Paid'
                    : 'আংশিক পরিশোধিত'
                  : isEn
                    ? 'Paid'
                    : 'পরিশোধিত (Paid)'
                : isEn
                  ? 'Unpaid / Pending'
                  : 'বকেয়া (Unpaid)';
              return {
                r,
                disb,
                channelLabel: methodDef
                  ? isEn
                    ? methodDef.nameEn
                    : methodDef.nameBn || methodDef.nameEn
                  : resolved.category === 'cash'
                    ? isEn
                      ? 'Cash in Hand'
                      : 'নগদ ক্যাশ (Cash)'
                    : resolved.bankOrProvider || (isEn ? resolved.labelEn : resolved.labelBn || resolved.labelEn),
                isPaid,
                paidAmount,
                remainingDue,
                statusLabel,
              };
            })
            .filter((item) => {
              if (disbReconFilter === 'PAID') return item.isPaid;
              if (disbReconFilter === 'UNPAID') return !item.isPaid || item.remainingDue > 0;
              return true;
            });

          const totals = rowsSource.reduce(
            (acc, item) => ({
              net: round2(acc.net + item.r.netSalary),
              paid: round2(acc.paid + item.paidAmount),
              due: round2(acc.due + item.remainingDue),
            }),
            {net: 0, paid: 0, due: 0}
          );

          return {
            title: isEn
              ? 'Salary Disbursement & Unpaid Reconciliation Report'
              : 'বেতন বিতরণ ও বকেয়া রিকনসিলিয়েশন রিপোর্ট',
            sheetName: 'Disbursement Recon',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Payment Channel' : 'পেমেন্ট মাধ্যম', format: 'text'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয়', format: 'money'},
              {label: isEn ? 'Paid Amount' : 'পরিশোধিত টাকা', format: 'money'},
              {label: isEn ? 'Remaining Due' : 'বকেয়া টাকা', format: 'money'},
              {label: isEn ? 'Payment Date' : 'পেমেন্ট তারিখ', format: 'text'},
              {label: isEn ? 'Reference No.' : 'রেফারেন্স নং', format: 'text'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
            ],
            rows: rowsSource.map((item) => [
              item.r.employee.employeeId,
              item.r.employee.name,
              item.r.employee.department,
              item.channelLabel,
              item.r.netSalary,
              item.paidAmount,
              item.remainingDue,
              item.disb?.paymentDate || '—',
              item.disb?.referenceNo || '—',
              item.statusLabel,
            ]),
            totalsRow:
              rowsSource.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${rowsSource.length} staff` : `${rowsSource.length} জন`,
                    '',
                    '',
                    totals.net,
                    totals.paid,
                    totals.due,
                    '',
                    '',
                    '',
                  ]
                : undefined,
            rowEmployeeIds: rowsSource.map((item) => item.r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'location-manager': {
          const map = new Map<
            string,
            {
              groupName: string;
              staffCount: number;
              workerCount: number;
              staffCatCount: number;
              officerCount: number;
              basic: number;
              gross: number;
              otAndBonus: number;
              employerPf: number;
              net: number;
            }
          >();

          for (const r of filteredSalaryRows) {
            let groupKey = '';
            if (orgGroupMode === 'location') {
              groupKey =
                r.employee.workLocation?.trim() ||
                (isEn ? 'Unassigned Location / HQ' : 'শাখা অনির্ধারিত');
            } else {
              const mgrId = r.employee.reportingManagerId?.trim();
              if (mgrId) {
                const mgr = employeeById.get(mgrId);
                groupKey = mgr ? `${mgr.name} (${mgr.employeeId})` : mgrId;
              } else {
                groupKey = isEn ? 'Top Level / No Manager' : 'ম্যানেজার অনির্ধারিত';
              }
            }
            const cur = map.get(groupKey) ?? {
              groupName: groupKey,
              staffCount: 0,
              workerCount: 0,
              staffCatCount: 0,
              officerCount: 0,
              basic: 0,
              gross: 0,
              otAndBonus: 0,
              employerPf: 0,
              net: 0,
            };
            const cat = normalizeStaffCategory(r.employee.staffCategory);
            cur.staffCount += 1;
            if (cat === 'worker') cur.workerCount += 1;
            else if (cat === 'staff') cur.staffCatCount += 1;
            else cur.officerCount += 1;
            cur.basic = round2(cur.basic + r.employee.basicSalary);
            cur.gross = round2(cur.gross + r.grossSalary);
            cur.otAndBonus = round2(cur.otAndBonus + r.totalOtAmount + r.totalBonus);
            cur.employerPf = round2(cur.employerPf + (r.pfEmployerContribution || 0));
            cur.net = round2(cur.net + r.netSalary);
            map.set(groupKey, cur);
          }

          const grouped = Array.from(map.values()).sort((a, b) => b.net - a.net);
          const totals = grouped.reduce(
            (acc, g) => ({
              staffCount: acc.staffCount + g.staffCount,
              basic: round2(acc.basic + g.basic),
              gross: round2(acc.gross + g.gross),
              otAndBonus: round2(acc.otAndBonus + g.otAndBonus),
              employerPf: round2(acc.employerPf + g.employerPf),
              net: round2(acc.net + g.net),
            }),
            {staffCount: 0, basic: 0, gross: 0, otAndBonus: 0, employerPf: 0, net: 0}
          );

          return {
            title:
              orgGroupMode === 'location'
                ? isEn
                  ? 'Work Location / Branch Headcount & Cost Report'
                  : 'কর্মস্থল / শাখা-ভিত্তিক জনবল ও বেতন ব্যয় রিপোর্ট'
                : isEn
                  ? 'Reporting Manager Team & Cost Breakdown'
                  : 'রিপোর্টিং ম্যানেজার-ভিত্তিক টিম ও ব্যয় বিশ্লেষণ',
            sheetName: orgGroupMode === 'location' ? 'Location Costing' : 'Manager Costing',
            columns: [
              {
                label:
                  orgGroupMode === 'location'
                    ? isEn
                      ? 'Work Location / Branch'
                      : 'কর্মস্থল / শাখা'
                    : isEn
                      ? 'Reporting Manager'
                      : 'রিপোর্টিং ম্যানেজার',
                format: 'text',
              },
              {label: isEn ? 'Headcount' : 'মোট কর্মী', format: 'count'},
              {label: isEn ? 'W / S / O Split' : 'শ্রমিক/স্টাফ/অফিসার', format: 'text'},
              {label: isEn ? 'Total Basic' : 'মোট মূল বেতন', format: 'money'},
              {label: isEn ? 'Total Gross' : 'মোট গ্রস বেতন', format: 'money'},
              {label: isEn ? 'OT + Bonus' : 'OT ও বোনাস', format: 'money'},
              {label: isEn ? 'Employer PF' : 'প্রতিষ্ঠান PF', format: 'money'},
              {label: isEn ? 'Net Payable' : 'নিট প্রদেয়', format: 'money'},
            ],
            rows: grouped.map((g) => [
              g.groupName,
              g.staffCount,
              `${g.workerCount} / ${g.staffCatCount} / ${g.officerCount}`,
              g.basic,
              g.gross,
              g.otAndBonus,
              g.employerPf,
              g.net,
            ]),
            totalsRow:
              grouped.length > 0
                ? [
                    isEn ? 'Grand Total' : 'সর্বমোট',
                    totals.staffCount,
                    '',
                    totals.basic,
                    totals.gross,
                    totals.otAndBonus,
                    totals.employerPf,
                    totals.net,
                  ]
                : undefined,
          };
        }

        case 'recurring-arrears': {
          if (recArrMode === 'recurring') {
            return {
              title: isEn
                ? 'Recurring Allowances & Deductions Register'
                : 'স্থায়ী (Recurring) ভাতা ও কর্তন নিবন্ধন',
              sheetName: 'Recurring Items',
              columns: [
                {label: isEn ? 'ID' : 'আইডি', format: 'text'},
                {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
                {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
                {label: isEn ? 'Type' : 'ধরন', format: 'text'},
                {label: isEn ? 'Item Name' : 'বিবরণ', format: 'text'},
                {label: isEn ? 'Calculation' : 'পদ্ধতি', format: 'text'},
                {label: isEn ? 'Amount / %' : 'পরিমাণ / হার', format: 'text'},
                {label: isEn ? 'Active Period' : 'মেয়াদকাল', format: 'text'},
                {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
                {label: isEn ? 'Note' : 'নোট', format: 'text'},
              ],
              rows: filteredRecurringItems.map((ri) => {
                const emp = employeeById.get(ri.employeeId);
                return [
                  ri.employeeId,
                  emp?.name || ri.employeeName || ri.employeeId,
                  emp?.department || ri.department || '—',
                  ri.itemType === 'allowance'
                    ? isEn
                      ? 'Allowance (+)'
                      : 'ভাতা (+)'
                    : isEn
                      ? 'Deduction (-)'
                      : 'কর্তন (-)',
                  ri.name,
                  ri.calcMode === 'percent_basic'
                    ? isEn
                      ? '% of Basic'
                      : 'বেসিকের %'
                    : isEn
                      ? 'Fixed Amount'
                      : 'নির্দিষ্ট টাকা',
                  ri.calcMode === 'percent_basic'
                    ? `${ri.amount}%`
                    : formatBDT(ri.amount, settings.currency),
                  `${ri.startMonthKey} → ${ri.endMonthKey || (isEn ? 'Ongoing' : 'চলমান')}`,
                  ri.isActive ? (isEn ? 'Active' : 'সক্রিয়') : isEn ? 'Paused' : 'বন্ধ',
                  ri.note || '—',
                ];
              }),
              totalsRow:
                filteredRecurringItems.length > 0
                  ? [
                      isEn ? 'Total' : 'সর্বমোট',
                      isEn
                        ? `${filteredRecurringItems.length} items`
                        : `${filteredRecurringItems.length} টি আইটেম`,
                      '',
                      '',
                      '',
                      '',
                      '',
                      '',
                      '',
                      '',
                    ]
                  : undefined,
              rowEmployeeIds: filteredRecurringItems.map((ri) => ri.employeeId),
              idColIndex: 0,
              nameColIndex: 1,
            };
          }

          const arrearTotal = round2(
            filteredSalaryArrears.reduce((acc, sa) => acc + (Number(sa.amount) || 0), 0)
          );
          return {
            title: isEn
              ? 'Salary Arrears (Pending & Posted) Register'
              : 'বেতনের এরিয়া (Pending ও Posted) নিবন্ধন',
            sheetName: 'Salary Arrears',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Arrear Period' : 'এরিয়া সময়কাল', format: 'text'},
              {label: isEn ? 'Months' : 'মাস', format: 'count'},
              {label: isEn ? 'Target Month' : 'বেতনের মাস', format: 'text'},
              {label: isEn ? 'Arrear Amount' : 'এরিয়া পরিমাণ', format: 'money'},
              {label: isEn ? 'Status' : 'অবস্থা', format: 'text'},
              {label: isEn ? 'Note' : 'নোট', format: 'text'},
            ],
            rows: filteredSalaryArrears.map((sa) => {
              const emp = employeeById.get(sa.employeeId);
              return [
                sa.employeeId,
                emp?.name || sa.employeeName || sa.employeeId,
                emp?.department || sa.department || '—',
                `${sa.fromDate} → ${sa.toDate}`,
                sa.monthsCount,
                sa.targetMonthKey,
                sa.amount,
                sa.status === 'posted'
                  ? isEn
                    ? 'Posted'
                    : 'পোস্ট হয়েছে'
                  : isEn
                    ? 'Pending'
                    : 'বকেয়া',
                sa.note || '—',
              ];
            }),
            totalsRow:
              filteredSalaryArrears.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn
                      ? `${filteredSalaryArrears.length} records`
                      : `${filteredSalaryArrears.length} টি রেকর্ড`,
                    '',
                    '',
                    '',
                    '',
                    arrearTotal,
                    '',
                    '',
                  ]
                : undefined,
            rowEmployeeIds: filteredSalaryArrears.map((sa) => sa.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }

        case 'turnover-headcount': {
          const settlementExitByEmp = new Map<string, string>();
          for (const st of settlements) {
            if (st.lastWorkingDay) {
              settlementExitByEmp.set(st.employeeId, st.lastWorkingDay);
            }
          }
          const getExitDate = (e: Employee): string => {
            const stDate = settlementExitByEmp.get(e.employeeId);
            if (stDate) return stDate;
            if (e.status === 'Inactive' && e.updatedAt) {
              return e.updatedAt.slice(0, 10);
            }
            return '';
          };
          const selectedYearPrefix = String(monthConfig.year);

          if (turnoverMode === 'by-dept') {
            const deptMap = new Map<
              string,
              {
                department: string;
                active: number;
                inactive: number;
                joinedInYear: number;
                exitedInYear: number;
              }
            >();
            for (const e of filteredEmployees) {
              const d = e.department || (isEn ? 'Unassigned' : 'অনির্ধারিত');
              const cur = deptMap.get(d) ?? {
                department: d,
                active: 0,
                inactive: 0,
                joinedInYear: 0,
                exitedInYear: 0,
              };
              if (e.status === 'Active') cur.active += 1;
              else cur.inactive += 1;
              if ((e.joiningDate || '').startsWith(selectedYearPrefix)) {
                cur.joinedInYear += 1;
              }
              const exitDt = getExitDate(e);
              if (exitDt.startsWith(selectedYearPrefix)) {
                cur.exitedInYear += 1;
              }
              deptMap.set(d, cur);
            }

            const rowsList = Array.from(deptMap.values()).sort((a, b) => b.active - a.active);
            const totals = rowsList.reduce(
              (acc, d) => ({
                active: acc.active + d.active,
                inactive: acc.inactive + d.inactive,
                joined: acc.joined + d.joinedInYear,
                exited: acc.exited + d.exitedInYear,
              }),
              {active: 0, inactive: 0, joined: 0, exited: 0}
            );
            const totalRoster = totals.active + totals.inactive;
            const totalRetention =
              totalRoster > 0 ? `${round2((totals.active / totalRoster) * 100)}%` : '0%';

            return {
              title: isEn
                ? `Department Headcount, Joining & Attrition (${monthConfig.year})`
                : `ডিপার্টমেন্টভিত্তিক জনবল, যোগদান ও বিদায় (${monthConfig.year})`,
              sheetName: 'Headcount & Turnover',
              columns: [
                {label: isEn ? 'Department' : 'ডিপার্টমেন্ট', format: 'text'},
                {label: isEn ? 'Active' : 'সক্রিয়', format: 'count'},
                {label: isEn ? 'Inactive' : 'নিষ্ক্রিয়', format: 'count'},
                {label: isEn ? 'Total Roster' : 'মোট রেকর্ড', format: 'count'},
                {
                  label: isEn ? `Joined (${monthConfig.year})` : `যোগদান (${monthConfig.year})`,
                  format: 'count',
                },
                {
                  label: isEn ? `Separated (${monthConfig.year})` : `বিদায় (${monthConfig.year})`,
                  format: 'count',
                },
                {label: isEn ? 'Retention %' : 'ধরে রাখার হার', format: 'text'},
              ],
              rows: rowsList.map((d) => {
                const tot = d.active + d.inactive;
                const ret = tot > 0 ? `${round2((d.active / tot) * 100)}%` : '0%';
                return [
                  d.department,
                  d.active,
                  d.inactive,
                  tot,
                  d.joinedInYear,
                  d.exitedInYear,
                  ret,
                ];
              }),
              totalsRow:
                rowsList.length > 0
                  ? [
                      isEn ? 'Grand Total' : 'সর্বমোট',
                      totals.active,
                      totals.inactive,
                      totalRoster,
                      totals.joined,
                      totals.exited,
                      totalRetention,
                    ]
                  : undefined,
            };
          }

          // By Month (12 months of selectedYear)
          const monthBuckets = Array.from({length: 12}, (_, idx) => {
            const m = idx + 1;
            const mk = `${monthConfig.year}-${String(m).padStart(2, '0')}`;
            let joined = 0;
            let exited = 0;
            for (const e of filteredEmployees) {
              if ((e.joiningDate || '').startsWith(mk)) joined += 1;
              if (getExitDate(e).startsWith(mk)) exited += 1;
            }
            return {
              year: monthConfig.year,
              month: m,
              joined,
              exited,
              net: joined - exited,
            };
          });
          const mTotals = monthBuckets.reduce(
            (acc, b) => ({
              joined: acc.joined + b.joined,
              exited: acc.exited + b.exited,
              net: acc.net + b.net,
            }),
            {joined: 0, exited: 0, net: 0}
          );

          return {
            title: isEn
              ? `Monthly Joining vs Separation Trend (${monthConfig.year})`
              : `মাসিক যোগদান ও বিদায় বিশ্লেষণ (${monthConfig.year})`,
            sheetName: 'Monthly Turnover',
            columns: [
              {label: isEn ? 'Month' : 'মাস', format: 'text'},
              {label: isEn ? 'New Joinings' : 'নতুন যোগদান', format: 'count'},
              {label: isEn ? 'Separations / Exits' : 'বিদায়ী কর্মী', format: 'count'},
              {label: isEn ? 'Net Headcount Change' : 'নিট জনবল পরিবর্তন', format: 'count'},
            ],
            rows: monthBuckets.map((b) => [
              formatMonthLabel(b.year, b.month, settings.language),
              b.joined,
              b.exited,
              b.net > 0 ? `+${b.net}` : b.net,
            ]),
            totalsRow: [
              isEn ? `Total (${monthConfig.year})` : `সর্বমোট (${monthConfig.year})`,
              mTotals.joined,
              mTotals.exited,
              mTotals.net > 0 ? `+${mTotals.net}` : mTotals.net,
            ],
          };
        }

        case 'ot-shift-audit': {
          const rowsSource = filteredSalaryRows
            .map((r) => {
              const cat = normalizeStaffCategory(r.employee.staffCategory);
              const otEligible =
                r.employee.isOvertimeEligible !== undefined
                  ? Boolean(r.employee.isOvertimeEligible)
                  : cat !== 'officer';
              const totalOtHrs = round2(r.totalRegularOtHours + r.totalHolidayOtHours);
              const mismatch = !otEligible && totalOtHrs > 0;
              const sh = r.employee.defaultShiftId
                ? shiftById.get(r.employee.defaultShiftId)
                : null;
              const notes: string[] = [];
              if (mismatch) {
                notes.push(
                  isEn
                    ? 'Non-OT Staff has OT Hours'
                    : 'OT অযোগ্য কর্মীর OT ঘণ্টা রয়েছে'
                );
              }
              if ((r.latePenaltyAmount || 0) > 0) {
                notes.push(
                  isEn
                    ? `Late Penalty (${r.latePenaltyDays}d)`
                    : `লেইট পেনাল্টি (${r.latePenaltyDays} দিন)`
                );
              }
              if ((r.rosterNightShifts || 0) > 0 && r.nightAllowance <= 0) {
                notes.push(
                  isEn ? 'Night Shift (No Allowance)' : 'নাইট শিফট (ভাতা প্রযোজ্য নয়)'
                );
              }
              return {
                r,
                cat,
                otEligible,
                totalOtHrs,
                mismatch,
                shiftLabel: sh ? `[${sh.code}] ${sh.name}` : isEn ? 'Default' : 'সাধারণ',
                auditNote:
                  notes.length > 0
                    ? notes.join(' · ')
                    : isEn
                      ? 'Normal'
                      : 'স্বাভাবিক',
              };
            })
            .filter((item) => {
              if (otAuditFilter === 'INELIGIBLE_WITH_OT') return item.mismatch;
              if (otAuditFilter === 'OT_LOGGED') return item.totalOtHrs > 0;
              if (otAuditFilter === 'NIGHT_OR_LATE') {
                return (
                  (item.r.rosterNightShifts || 0) > 0 ||
                  item.r.nightAllowance > 0 ||
                  (item.r.lateDays || 0) > 0
                );
              }
              return true;
            });

          const totals = rowsSource.reduce(
            (acc, item) => ({
              otHrs: round2(acc.otHrs + item.totalOtHrs),
              otAmt: round2(acc.otAmt + item.r.totalOtAmount),
              nightShifts: acc.nightShifts + (item.r.rosterNightShifts || 0),
              nightAmt: round2(acc.nightAmt + item.r.nightAllowance),
              lateDays: acc.lateDays + (item.r.lateDays || 0),
              latePen: round2(acc.latePen + (item.r.latePenaltyAmount || 0)),
            }),
            {otHrs: 0, otAmt: 0, nightShifts: 0, nightAmt: 0, lateDays: 0, latePen: 0}
          );

          return {
            title: isEn
              ? 'OT Eligibility, Night Shift & Late Penalty Audit'
              : 'OT যোগ্যতা, নাইট শিফট ও লেইট পেনাল্টি বিশ্লেষণ',
            sheetName: 'OT & Shift Audit',
            columns: [
              {label: isEn ? 'ID' : 'আইডি', format: 'text'},
              {label: isEn ? 'Employee Name' : 'কর্মীর নাম', format: 'text'},
              {label: isEn ? 'Category & Dept' : 'বিভাগ ও ডিপার্টমেন্ট', format: 'text'},
              {label: isEn ? 'Duty Shift' : 'ডিউটি শিফট', format: 'text'},
              {label: isEn ? 'OT Eligible' : 'OT প্রযোজ্য', format: 'text'},
              {label: isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)', format: 'hours'},
              {label: isEn ? 'OT Amount' : 'OT টাকা', format: 'money'},
              {label: isEn ? 'Night Shifts' : 'নাইট শিফট', format: 'count'},
              {label: isEn ? 'Night Allow.' : 'নাইট ভাতা', format: 'money'},
              {label: isEn ? 'Late Days' : 'বিলম্ব দিন', format: 'count'},
              {label: isEn ? 'Late Penalty' : 'লেইট পেনাল্টি', format: 'money'},
              {label: isEn ? 'Audit Note' : 'পর্যবেক্ষণ', format: 'text'},
            ],
            rows: rowsSource.map((item) => {
              const catInfo = STAFF_CATEGORY_LABELS[item.cat];
              return [
                item.r.employee.employeeId,
                item.r.employee.name,
                `${isEn ? catInfo.en : catInfo.bn} · ${item.r.employee.department}`,
                item.shiftLabel,
                item.otEligible ? (isEn ? 'Yes' : 'হ্যাঁ') : isEn ? 'No' : 'না',
                item.totalOtHrs,
                item.r.totalOtAmount,
                item.r.rosterNightShifts || 0,
                item.r.nightAllowance,
                item.r.lateDays || 0,
                item.r.latePenaltyAmount || 0,
                item.auditNote,
              ];
            }),
            totalsRow:
              rowsSource.length > 0
                ? [
                    isEn ? 'Total' : 'সর্বমোট',
                    isEn ? `${rowsSource.length} staff` : `${rowsSource.length} জন`,
                    '',
                    '',
                    '',
                    totals.otHrs,
                    totals.otAmt,
                    totals.nightShifts,
                    totals.nightAmt,
                    totals.lateDays,
                    totals.latePen,
                    '',
                  ]
                : undefined,
            rowEmployeeIds: rowsSource.map((item) => item.r.employee.employeeId),
            idColIndex: 0,
            nameColIndex: 1,
          };
        }
      }
    },
    [
      isEn,
      categoryData,
      topSheetTotals,
      filteredSalaryRows,
      filteredBankMfsRows,
      deptData,
      groupingMode,
      groupedCostingData,
      attendanceMode,
      attendanceReportData,
      attendanceSingleDate,
      attendanceStartDate,
      attendanceEndDate,
      filteredSingleDayRows,
      filteredCustomAttendanceRows,
      singleDaySummary,
      filteredCompliance,
      multiMonthRows,
      settings.language,
      settings.currency,
      historyEmpId,
      historyRows,
      filteredEmployees,
      shiftById,
      gradeById,
      monthConfig.year,
      filteredLeaveRequests,
      filteredLoans,
      filteredIncrements,
      filteredSettlements,
      settlements,
      employeeById,
      salaryRowByEmpId,
      pfLedgerAggByEmpId,
      pfReportFilter,
      tdsFilter,
      docSummaryByEmpId,
      docAuditFilter,
      contractFilter,
      disbursementByEmpId,
      paymentMethodById,
      disbReconFilter,
      orgGroupMode,
      recArrMode,
      filteredRecurringItems,
      filteredSalaryArrears,
      turnoverMode,
      otAuditFilter,
      tdsViewMode,
      tdsYtdData,
      tdsFromMonth,
      tdsToMonth,
      matchesEmpFilters,
    ]
  );

  const activeDataset = useMemo(
    () => buildDatasetForTab(activeTab),
    [buildDatasetForTab, activeTab]
  );

  const reportTableScrollRef = useRef<HTMLDivElement>(null);
  const reportsResetKey = `${activeTab}|${monthConfig.monthKey}|${search}|${deptFilter}|${attendanceMode}|${attendanceSingleDate}|${attendanceStartDate}|${attendanceEndDate}|${historyEmpId}|${leaveStatusFilter}|${loanStatusFilter}|${incrementStatusFilter}|${settlementStatusFilter}|${pfReportFilter}|${tdsFilter}|${tdsViewMode}|${tdsFromMonth}|${tdsToMonth}|${docAuditFilter}|${contractFilter}|${disbReconFilter}|${orgGroupMode}|${recArrMode}|${turnoverMode}|${otAuditFilter}`;
  const reportsPagination = usePagination(activeDataset.rows, {
    resetKey: reportsResetKey,
    scrollContainerRef: reportTableScrollRef,
  });

  const activeExportBaseName = useMemo(() => {
    if (activeTab === 'attendance') {
      if (attendanceMode === 'single') {
        return `attendance_single_${attendanceReportData?.startDate || attendanceSingleDate}`;
      }
      if (attendanceMode === 'custom') {
        return `attendance_${attendanceStartDate}_to_${attendanceEndDate}`;
      }
    }
    return `${activeTab}_${monthConfig.monthKey}`;
  }, [
    activeTab,
    attendanceMode,
    attendanceReportData,
    attendanceSingleDate,
    attendanceStartDate,
    attendanceEndDate,
    monthConfig.monthKey,
  ]);

  const handleExcel = () => {
    const allRows = activeDataset.totalsRow
      ? [...activeDataset.rows, activeDataset.totalsRow]
      : activeDataset.rows;
    exportToExcel(
      `${activeExportBaseName}.xlsx`,
      activeDataset.sheetName,
      activeDataset.columns.map((c) => c.label),
      allRows
    );
  };

  const handleCsv = () => {
    const allRows = activeDataset.totalsRow
      ? [...activeDataset.rows, activeDataset.totalsRow]
      : activeDataset.rows;
    exportToCSV(
      `${activeExportBaseName}.csv`,
      activeDataset.columns.map((c) => c.label),
      allRows
    );
  };

  const handleMultiSheetExcel = () => {
    const coreTabs: ReportTab[] = hasFinancialReportAccess
      ? [
          'top-sheet',
          'monthly-salary',
          'bank-mfs',
          'category',
          'department',
          'ot',
          'bonus',
          'deduction',
          'compliance',
          'employee-directory',
        ]
      : ['compliance', 'employee-directory'];

    const sheets: MultiSheetExcelInput[] = coreTabs.map((t) => {
      const ds = buildDatasetForTab(t);
      return {
        sheetName: ds.sheetName,
        headers: ds.columns.map((c) => c.label),
        rows: ds.totalsRow ? [...ds.rows, ds.totalsRow] : ds.rows,
      };
    });

    // Always include complete monthly attendance summary sheet in multi-sheet monthly workbook
    const attTotals = filteredSalaryRows.reduce(
      (acc, r) => ({
        p: acc.p + r.presentDays,
        a: acc.a + r.absentDays,
        h: acc.h + r.halfDays,
        w: acc.w + r.weeklyHolidayDays,
        l: acc.l + r.paidLeaveDays,
        g: acc.g + r.publicHolidayDays,
        eff: round2(acc.eff + r.effectivePresentDays),
        lateDays: acc.lateDays + (r.lateDays || 0),
        lateMins: acc.lateMins + (r.totalLateMinutes || 0),
        ot: round2(acc.ot + r.totalRegularOtHours + r.totalHolidayOtHours),
      }),
      {p: 0, a: 0, h: 0, w: 0, l: 0, g: 0, eff: 0, lateDays: 0, lateMins: 0, ot: 0}
    );
    const monthlyAttRows: (string | number)[][] = filteredSalaryRows.map((r) => [
      r.employee.employeeId,
      r.employee.name,
      r.employee.department,
      r.presentDays,
      r.absentDays,
      r.halfDays,
      r.weeklyHolidayDays,
      r.paidLeaveDays,
      r.publicHolidayDays,
      r.effectivePresentDays,
      r.lateDays || 0,
      r.totalLateMinutes || 0,
      round2(r.totalRegularOtHours + r.totalHolidayOtHours),
    ]);
    monthlyAttRows.push([
      isEn ? 'Total' : 'সর্বমোট',
      isEn ? `${filteredSalaryRows.length} staff` : `${filteredSalaryRows.length} জন`,
      '',
      attTotals.p,
      attTotals.a,
      attTotals.h,
      attTotals.w,
      attTotals.l,
      attTotals.g,
      attTotals.eff,
      attTotals.lateDays,
      attTotals.lateMins,
      attTotals.ot,
    ]);
    sheets.splice(5, 0, {
      sheetName: 'Attendance Summary',
      headers: [
        isEn ? 'ID' : 'আইডি',
        isEn ? 'Employee Name' : 'শ্রমিকের নাম',
        isEn ? 'Department' : 'ডিপার্টমেন্ট',
        isEn ? 'Present (P)' : 'উপস্থিত (P)',
        isEn ? 'Absent (A)' : 'অনুপস্থিত (A)',
        isEn ? 'Half Day (H)' : 'অর্ধদিবস (H)',
        isEn ? 'Weekly (W)' : 'সাপ্তাহিক (W)',
        isEn ? 'Paid Leave (L)' : 'সবেতন ছুটি (L)',
        isEn ? 'Public Hol. (G)' : 'সরকারি ছুটি (G)',
        isEn ? 'Effective Present' : 'কার্যকর উপস্থিতি',
        isEn ? 'Late Days' : 'বিলম্বিত দিন',
        isEn ? 'Total Late (min)' : 'মোট বিলম্ব (মি.)',
        isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)',
      ],
      rows: monthlyAttRows,
    });

    if (hasFinancialReportAccess) {
      // Also include all 3 Line / Shift / Grade breakdown sheets
      (['section', 'shift', 'grade'] as GroupingMode[]).forEach((mode) => {
        const grouped = buildGroupedCosting(mode);
        const label =
          mode === 'section' ? 'Line Costing' : mode === 'shift' ? 'Shift Costing' : 'Grade Costing';
        const firstCol = isEn
          ? mode === 'section'
            ? 'Line / Section'
            : mode === 'shift'
              ? 'Duty Shift'
              : 'Salary Grade'
          : mode === 'section'
            ? 'লাইন / সেকশন'
            : mode === 'shift'
              ? 'ডিউটি শিফট'
              : 'বেতন গ্রেড';
        const rows: (string | number)[][] = grouped.map((g) => [
          g.groupLabel,
          g.workers,
          g.basic,
          g.gross,
          g.otHours,
          g.otAmount,
          g.nightShifts,
          g.totalBonus,
          g.totalDed,
          g.net,
        ]);
        rows.push([
          isEn ? 'Total' : 'সর্বমোট (Total)',
          grouped.reduce((s, g) => s + g.workers, 0),
          round2(grouped.reduce((s, g) => s + g.basic, 0)),
          round2(grouped.reduce((s, g) => s + g.gross, 0)),
          round2(grouped.reduce((s, g) => s + g.otHours, 0)),
          round2(grouped.reduce((s, g) => s + g.otAmount, 0)),
          round2(grouped.reduce((s, g) => s + g.nightShifts, 0)),
          round2(grouped.reduce((s, g) => s + g.totalBonus, 0)),
          round2(grouped.reduce((s, g) => s + g.totalDed, 0)),
          round2(grouped.reduce((s, g) => s + g.net, 0)),
        ]);
        sheets.push({
          sheetName: label,
          headers: [
            firstCol,
            isEn ? 'Headcount' : 'জনবল',
            isEn ? 'Total Basic' : 'মোট মূল বেতন',
            isEn ? 'Total Gross' : 'মোট গ্রস বেতন',
            isEn ? 'Total OT (hrs)' : 'মোট OT (ঘ.)',
            isEn ? 'OT Amount' : 'OT টাকা',
            isEn ? 'Night Shifts' : 'নাইট শিফট',
            isEn ? 'Total Bonus' : 'মোট বোনাস',
            isEn ? 'Total Deduction' : 'মোট কর্তন',
            isEn ? 'Net Payable' : 'নিট প্রদেয়',
          ],
          rows,
        });
      });

      if (multiMonthRows.length > 0) {
        const mmDs = buildDatasetForTab('multi-month');
        sheets.push({
          sheetName: mmDs.sheetName,
          headers: mmDs.columns.map((c) => c.label),
          rows: mmDs.totalsRow ? [...mmDs.rows, mmDs.totalsRow] : mmDs.rows,
        });
      }
    }

    const extraModuleTabs: Array<{enabled: boolean; tab: ReportTab}> = [
      {enabled: hasFinancialReportAccess, tab: 'disbursement-reconciliation'},
      {enabled: hasFinancialReportAccess, tab: 'pf-statement'},
      {enabled: hasFinancialReportAccess, tab: 'tds-tax'},
      {enabled: hasFinancialReportAccess, tab: 'location-manager'},
      {enabled: hasFinancialReportAccess || hasAttendanceAccess, tab: 'ot-shift-audit'},
      {
        enabled:
          hasFinancialReportAccess &&
          (filteredRecurringItems.length > 0 || filteredSalaryArrears.length > 0),
        tab: 'recurring-arrears',
      },
      {enabled: canViewLeavesReport && filteredLeaveRequests.length > 0, tab: 'leave-register'},
      {enabled: canViewLoansReport && filteredLoans.length > 0, tab: 'loan-ledger'},
      {enabled: canViewIncrementsReport && filteredIncrements.length > 0, tab: 'increment-history'},
      {enabled: canViewSettlementsReport && filteredSettlements.length > 0, tab: 'ff-settlements'},
      {enabled: true, tab: 'document-audit'},
      {enabled: true, tab: 'contract-probation'},
      {enabled: true, tab: 'turnover-headcount'},
    ];
    for (const item of extraModuleTabs) {
      if (!item.enabled) continue;
      const ds = buildDatasetForTab(item.tab);
      if (ds.rows.length === 0) continue;
      sheets.push({
        sheetName: ds.sheetName,
        headers: ds.columns.map((c) => c.label),
        rows: ds.totalsRow ? [...ds.rows, ds.totalsRow] : ds.rows,
      });
    }

    exportMultiSheetExcel(`All_Payroll_Reports_${monthConfig.monthKey}.xlsx`, sheets);
  };

  const formatCell = (value: string | number, format: ColFormat): string | number => {
    if (typeof value !== 'number') return value;
    if (format === 'money') return formatBDT(value, settings.currency);
    if (format === 'signed-money') {
      const sign = value > 0 ? '+' : value < 0 ? '-' : '';
      return `${sign}${formatBDT(Math.abs(value), settings.currency)}`;
    }
    if (format === 'hours') return formatHours(value);
    return value;
  };

  type ReportGroupKey = 'payroll' | 'attendance' | 'statutory' | 'hr';
  const reportGroups: Array<{key: ReportGroupKey; label: string}> = [
    {key: 'payroll', label: isEn ? 'Payroll & Disbursement' : 'বেতন ও ডিসবার্সমেন্ট'},
    {key: 'attendance', label: isEn ? 'Attendance, OT & Leave' : 'হাজিরা, OT ও ছুটি'},
    {key: 'statutory', label: isEn ? 'Statutory, Tax, PF & Loans' : 'PF, ট্যাক্স, লোন ও কর্তন'},
    {key: 'hr', label: isEn ? 'HR Lifecycle, Docs & Audit' : 'এইচআর, ডকুমেন্ট ও অডিট'},
  ];

  const allReportOptions: {id: ReportTab; label: string; group: ReportGroupKey}[] = [
    {id: 'top-sheet', label: isEn ? 'Executive Top Sheet' : 'নির্বাহী টপ-শিট', group: 'payroll'},
    {id: 'monthly-salary', label: isEn ? 'Monthly Salary' : 'মাসিক বেতন', group: 'payroll'},
    {id: 'bank-mfs', label: isEn ? 'Bank & MFS Disbursement' : 'ব্যাংক ও MFS ডিসবার্সমেন্ট', group: 'payroll'},
    {
      id: 'disbursement-reconciliation',
      label: isEn ? 'Disbursement & Unpaid Recon' : 'বেতন বিতরণ ও বকেয়া রিকনসিলিয়েশন',
      group: 'payroll',
    },
    {id: 'category', label: isEn ? 'By Category' : 'বিভাগ অনুযায়ী', group: 'payroll'},
    {id: 'department', label: isEn ? 'By Department' : 'ডিপার্টমেন্ট অনুযায়ী', group: 'payroll'},
    {id: 'line-shift-grade', label: isEn ? 'Line, Shift & Grade' : 'লাইন, শিফট ও গ্রেড', group: 'payroll'},
    {
      id: 'location-manager',
      label: isEn ? 'Work Location & Manager Costing' : 'শাখা ও ম্যানেজার-ভিত্তিক ব্যয়',
      group: 'payroll',
    },
    {
      id: 'recurring-arrears',
      label: isEn ? 'Recurring Items & Salary Arrears' : 'রিকারিং ভাতা/কর্তন ও এরিয়া',
      group: 'payroll',
    },
    {id: 'multi-month', label: isEn ? 'Multi-Month Comparison' : 'বহু-মাসের তুলনা', group: 'payroll'},
    {id: 'employee-history', label: isEn ? 'Salary History' : 'কর্মীর বেতন ইতিহাস', group: 'payroll'},

    {id: 'attendance', label: isEn ? 'Attendance Report' : 'হাজিরা রিপোর্ট', group: 'attendance'},
    {id: 'ot', label: isEn ? 'Overtime (OT)' : 'ওভারটাইম (OT)', group: 'attendance'},
    {
      id: 'ot-shift-audit',
      label: isEn ? 'OT Eligibility, Night & Late Audit' : 'OT যোগ্যতা ও নাইট/লেট বিশ্লেষণ',
      group: 'attendance',
    },
    {id: 'bonus', label: isEn ? 'Bonus Report' : 'বোনাস রিপোর্ট', group: 'attendance'},
    {id: 'leave-register', label: isEn ? 'Leave Register' : 'ছুটির নিবন্ধন', group: 'attendance'},

    {id: 'deduction', label: isEn ? 'Deduction Report' : 'কর্তন রিপোর্ট', group: 'statutory'},
    {id: 'pf-statement', label: isEn ? 'PF Statement & Ledger' : 'PF স্টেটমেন্ট ও লেজার', group: 'statutory'},
    {id: 'tds-tax', label: isEn ? 'TDS & e-TIN Statement' : 'আয়কর (TDS) ও e-TIN', group: 'statutory'},
    {id: 'loan-ledger', label: isEn ? 'Loan & Advance Ledger' : 'অগ্রিম ও লোন লেজার', group: 'statutory'},

    {id: 'increment-history', label: isEn ? 'Increment & Promotion History' : 'বেতন বৃদ্ধি ও পদোন্নতি', group: 'hr'},
    {id: 'ff-settlements', label: isEn ? 'Full & Final Settlements' : 'চূড়ান্ত হিসাব (F&F)', group: 'hr'},
    {
      id: 'contract-probation',
      label: isEn ? 'Probation & Contract Tracker' : 'প্রবেশন ও চুক্তির মেয়াদ',
      group: 'hr',
    },
    {
      id: 'document-audit',
      label: isEn ? 'Document & Onboarding Audit' : 'ডকুমেন্ট ও প্রোফাইল ঘাটতি',
      group: 'hr',
    },
    {
      id: 'turnover-headcount',
      label: isEn ? 'Headcount & Turnover' : 'যোগদান, বিদায় ও টার্নওভার',
      group: 'hr',
    },
    {id: 'compliance', label: isEn ? 'Compliance Audit' : 'কমপ্লায়েন্স অডিট', group: 'hr'},
    {id: 'employee-directory', label: isEn ? 'Employee Directory' : 'কর্মী ডিরেক্টরি', group: 'hr'},
  ];

  const flatReportOptions = allReportOptions.filter((opt) => {
    if (
      [
        'attendance',
        'compliance',
        'employee-directory',
        'document-audit',
        'contract-probation',
        'turnover-headcount',
      ].includes(opt.id)
    ) {
      return true;
    }
    if (opt.id === 'ot-shift-audit') return hasFinancialReportAccess || hasAttendanceAccess;
    if (opt.id === 'leave-register') return canViewLeavesReport;
    if (opt.id === 'loan-ledger') return canViewLoansReport;
    if (opt.id === 'increment-history') return canViewIncrementsReport;
    if (opt.id === 'ff-settlements') return canViewSettlementsReport;
    return hasFinancialReportAccess;
  });

  useEffect(() => {
    if (!flatReportOptions.some((opt) => opt.id === activeTab)) {
      setActiveTab(flatReportOptions[0]?.id || 'attendance');
    }
  }, [
    hasFinancialReportAccess,
    hasAttendanceAccess,
    canViewLeavesReport,
    canViewLoansReport,
    canViewIncrementsReport,
    canViewSettlementsReport,
    activeTab,
  ]);

  const showUnifiedFilters =
    activeTab !== 'multi-month' && activeTab !== 'employee-history';

  const activeFilterCount =
    (categoryFilter !== 'ALL' ? 1 : 0) + (deptFilter !== 'ALL' ? 1 : 0);

  const hasActiveFilter = search.trim() !== '' || activeFilterCount > 0;

  const complianceFlagCount = useMemo(
    () => complianceInspections.filter((c) => c.hasAnyFlag).length,
    [complianceInspections]
  );

  return (
    <div className="space-y-4">
      {/* Compact Two-Row Reports Toolbar (Hidden on Print) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3 no-print">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 truncate">
            {isEn ? 'Reports & Export' : 'রিপোর্ট ও এক্সপোর্ট'} —{' '}
            {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
          </h2>
          <p className="hidden sm:block text-xs text-slate-500">
            {isEn
              ? 'Select any report below to view, export, or print A4 sheets with signatures.'
              : 'যেকোনো রিপোর্ট নির্বাচন করে দেখুন, এক্সপোর্ট করুন অথবা স্বাক্ষরসহ A4 প্রিন্ট করুন।'}
          </p>
        </div>

        {/* Row 1: Single Flat Report Selector + Export Dropdown + Print */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex-1 sm:max-w-sm">
            <label htmlFor="report-selector" className="sr-only">
              {isEn ? 'Select Report' : 'রিপোর্ট নির্বাচন করুন'}
            </label>
            <select
              id="report-selector"
              value={activeTab}
              onChange={(e) => setActiveTab(e.target.value as ReportTab)}
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none cursor-pointer"
            >
              {reportGroups.map((grp) => {
                const items = flatReportOptions.filter((opt) => opt.group === grp.key);
                if (items.length === 0) return null;
                return (
                  <optgroup key={grp.key} label={grp.label}>
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                onClick={() => setExportMenuOpen((prev) => !prev)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                <span>{isEn ? 'Export' : 'এক্সপোর্ট'}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-150 ${
                    exportMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {exportMenuOpen && (
                <div
                  role="menu"
                  className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-64 rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg z-30"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={activeDataset.rows.length === 0}
                    onClick={() => {
                      setExportMenuOpen(false);
                      handleExcel();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-teal-700 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        {isEn ? 'Excel (.xlsx)' : 'Excel (.xlsx) ডাউনলোড'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {isEn ? 'Current active report' : 'বর্তমান নির্বাচিত রিপোর্ট'}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={activeDataset.rows.length === 0}
                    onClick={() => {
                      setExportMenuOpen(false);
                      handleCsv();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Download className="h-4 w-4 text-slate-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        {isEn ? 'CSV Spreadsheet' : 'CSV ফাইল ডাউনলোড'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {isEn ? 'Plain comma-separated table' : 'কমা-সেপারেটেড ডাটা শিট'}
                      </div>
                    </div>
                  </button>

                  <div className="my-1 border-t border-slate-100" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setExportMenuOpen(false);
                      handleMultiSheetExcel();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Layers className="h-4 w-4 text-slate-900 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        {isEn ? 'All Reports (Multi-Sheet)' : 'সব রিপোর্ট (Multi-Sheet Excel)'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {isEn ? 'Combined workbook for the month' : 'একটি Excel ফাইলে সব শিট'}
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={triggerPrintPdf}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="h-4 w-4 text-slate-600" />
              <span>{isEn ? 'PDF / Print' : 'প্রিন্ট / PDF'}</span>
            </button>
          </div>
        </div>

        {/* Inline Search + Collapsible Filter Drawer */}
        {showUnifiedFilters && (
          <div className="space-y-2.5 border-t border-slate-100 pt-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Search ID, name, punch card, line or account...'
                      : 'শ্রমিক আইডি, নাম, পাঞ্চ কার্ড, লাইন বা অ্যাকাউন্ট খুঁজুন...'
                  }
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label={isEn ? 'Clear search' : 'সার্চ মুছুন'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((prev) => !prev)}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filtersOpen || activeFilterCount > 0
                    ? 'border-teal-700 bg-teal-50 text-teal-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>{isEn ? 'Filters' : 'ফিল্টার'}</span>
                {activeFilterCount > 0 && (
                  <span className="font-mono-num text-[11px] font-bold">
                    ({activeFilterCount})
                  </span>
                )}
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-150 ${
                    filtersOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {filtersOpen && (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 pt-0.5">
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | StaffCategory)}
                  className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
                >
                  <option value="ALL">
                    {isEn
                      ? 'All Categories (Worker/Staff/Officer)'
                      : 'সকল বিভাগ (শ্রমিক/কর্মচারী/কর্মকর্তা)'}
                  </option>
                  <option value="worker">
                    {isEn ? STAFF_CATEGORY_LABELS.worker.enFull : 'শ্রমিক বিভাগ (তফসিল ‘ক’)'}
                  </option>
                  <option value="staff">
                    {isEn ? STAFF_CATEGORY_LABELS.staff.enFull : 'কর্মচারী বিভাগ (তফসিল ‘খ’)'}
                  </option>
                  <option value="officer">
                    {isEn ? STAFF_CATEGORY_LABELS.officer.enFull : 'কর্মকর্তা বিভাগ (Officer)'}
                  </option>
                </select>

                <select
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
                >
                  <option value="ALL">{isEn ? 'All Departments' : 'সকল ডিপার্টমেন্ট'}</option>
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>

                {hasActiveFilter && (
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => {
                        setSearch('');
                        setCategoryFilter('ALL');
                        setDeptFilter('ALL');
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      {isEn ? 'Reset Filters' : 'ফিল্টার রিসেট করুন'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Contextual Controls per Specialized Report (bank-mfs uses dynamic controls inside BankDisbursementPanel) */}
        {false && activeTab === 'bank-mfs' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'Payment Method:' : 'পেমেন্ট মাধ্যম:'}
              </span>
              {(
                [
                  {key: 'ALL', label: isEn ? 'All Methods' : 'সব মাধ্যম'},
                  {key: 'Bank', label: isEn ? 'Bank Transfer' : 'ব্যাংক ট্রান্সফার'},
                  {key: 'MFS', label: isEn ? 'All Mobile Banking' : 'সকল মোবাইল ব্যাংকিং'},
                  {key: 'bKash', label: 'bKash'},
                  {key: 'Nagad', label: 'Nagad'},
                  {key: 'Rocket', label: 'Rocket'},
                  {key: 'Cash', label: isEn ? 'Cash in Hand' : 'নগদ ক্যাশ'},
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setPaymentFilter(item.key)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    paymentFilter === item.key
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="text-xs text-slate-500">
              {isEn ? 'Total listed: ' : 'মোট তালিকাভুক্ত: '}
              <strong className="font-mono-num text-slate-800">
                {isEn ? `${filteredBankMfsRows.length} staff` : `${filteredBankMfsRows.length} জন`}
              </strong>
            </div>
          </div>
        )}

        {activeTab === 'line-shift-grade' && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-xs font-semibold text-slate-600 mr-1">
              {isEn ? 'Group By:' : 'বিশ্লেষণের ধরন:'}
            </span>
            {(
              [
                {key: 'section', label: isEn ? 'By Line / Section' : 'লাইন / সেকশন অনুযায়ী'},
                {key: 'shift', label: isEn ? 'By Duty Shift' : 'ডিউটি শিফট অনুযায়ী'},
                {key: 'grade', label: isEn ? 'By Salary Grade' : 'বেতন গ্রেড অনুযায়ী'},
              ] as const
            ).map((g) => (
              <button
                key={g.key}
                type="button"
                onClick={() => setGroupingMode(g.key)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  groupingMode === g.key
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
        )}

        {activeTab === 'compliance' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'Audit Filter:' : 'অডিট ফিল্টার:'}
              </span>
              {(
                [
                  {key: 'ALL', label: isEn ? 'All Staff' : 'সব কর্মী'},
                  {key: 'ISSUES', label: isEn ? 'Incomplete Docs / Age <18' : 'নথি অসম্পূর্ণ / বয়স <১৮'},
                  {key: 'ABSENT_OT', label: isEn ? 'High Absence / OT Alerts' : 'অতিরিক্ত অনুপস্থিতি / OT সতর্কতা'},
                  {key: 'NOMINEE', label: isEn ? 'Nominee & Emergency Directory' : 'নমিনি ও জরুরি ডিরেক্টরি'},
                ] as const
              ).map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setComplianceFilter(c.key)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    complianceFilter === c.key
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <div className="text-xs text-slate-600">
              {isEn ? 'Compliance alerts / pending: ' : 'কমপ্লায়েন্স সতর্কতা/বাকি: '}
              <span className="font-mono-num font-bold text-amber-700">
                {isEn ? `${complianceFlagCount} staff` : `${complianceFlagCount} জন`}
              </span>
            </div>
          </div>
        )}

        {activeTab === 'attendance' && (
          <div className="space-y-3 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-600 mr-1">
                  {isEn ? 'Report Mode:' : 'হাজিরার ধরন:'}
                </span>
                {(
                  [
                    {key: 'month', label: isEn ? 'Monthly (Current Month)' : 'মাসিক (চলতি মাস)'},
                    {key: 'custom', label: isEn ? 'Custom Date Range' : 'কাস্টম ডেট রেঞ্জ'},
                    {key: 'single', label: isEn ? 'Single Day (Daily)' : 'একক দিন (দৈনিক)'},
                  ] as const
                ).map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setAttendanceMode(m.key)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      attendanceMode === m.key
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {m.key === 'custom' ? (
                      <CalendarRange className="h-3.5 w-3.5" />
                    ) : (
                      <Calendar className="h-3.5 w-3.5" />
                    )}
                    {m.label}
                  </button>
                ))}
              </div>

              {attendanceMode !== 'month' && (
                <button
                  type="button"
                  onClick={loadAttendanceReport}
                  disabled={attendanceLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${attendanceLoading ? 'animate-spin' : ''}`}
                  />
                  {isEn ? 'Refresh Report' : 'রিপোর্ট রিফ্রেশ'}
                </button>
              )}
            </div>

            {attendanceMode === 'single' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs font-semibold text-slate-700">
                    {isEn ? 'Select Date:' : 'তারিখ নির্বাচন:'}
                  </label>
                  <input
                    type="date"
                    value={attendanceSingleDate}
                    onChange={(e) => setAttendanceSingleDate(e.target.value)}
                    className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                  />
                  {attendanceReportData?.mode === 'single' &&
                    getLocalizedWeekday(
                      attendanceReportData.startDate || attendanceSingleDate,
                      attendanceReportData.weekdayBn,
                      isEn
                    ) && (
                      <span className="text-xs font-semibold text-teal-800">
                        ·{' '}
                        {getLocalizedWeekday(
                          attendanceReportData.startDate || attendanceSingleDate,
                          attendanceReportData.weekdayBn,
                          isEn
                        )}
                      </span>
                    )}
                  <button
                    type="button"
                    onClick={() => setAttendanceSingleDate(toYmdLocal(new Date()))}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    {isEn ? 'Today' : 'আজকের দিন'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setAttendanceSingleDate(
                        buildMonthDateBounds(monthConfig.year, monthConfig.month).firstDay
                      )
                    }
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    {isEn ? '1st of Month' : 'মাসের ১ম দিন'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-600 mr-0.5">
                    {isEn ? 'Status Filter:' : 'স্ট্যাটাস ফিল্টার:'}
                  </span>
                  {(
                    [
                      {key: 'ALL', label: isEn ? 'All' : 'সব'},
                      {key: 'P', label: isEn ? 'Present (P)' : 'উপস্থিত (P)'},
                      {key: 'A', label: isEn ? 'Absent (A)' : 'অনুপস্থিত (A)'},
                      {key: 'H', label: isEn ? 'Half Day (H)' : 'অর্ধদিবস (H)'},
                      {key: 'LEAVE', label: isEn ? 'Leave (W/L/G)' : 'ছুটি (W/L/G)'},
                      {key: 'LATE', label: isEn ? 'Late' : 'বিলম্বিত (Late)'},
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setAttendanceSingleStatusFilter(st.key)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        attendanceSingleStatusFilter === st.key
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {attendanceMode === 'custom' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs font-semibold text-slate-700">
                    {isEn ? 'Start:' : 'শুরু:'}
                  </label>
                  <input
                    type="date"
                    value={attendanceStartDate}
                    onChange={(e) => setAttendanceStartDate(e.target.value)}
                    className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                  />
                  <label className="text-xs font-semibold text-slate-700 ml-1">
                    {isEn ? 'End:' : 'শেষ:'}
                  </label>
                  <input
                    type="date"
                    value={attendanceEndDate}
                    onChange={(e) => setAttendanceEndDate(e.target.value)}
                    className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                  />
                  {diffDaysInclusive(attendanceStartDate, attendanceEndDate) !== null &&
                    diffDaysInclusive(attendanceStartDate, attendanceEndDate)! >= 1 && (
                      <span className="font-mono-num text-xs font-semibold text-teal-800">
                        · {diffDaysInclusive(attendanceStartDate, attendanceEndDate)}{' '}
                        {isEn ? 'days' : 'দিন'}
                      </span>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-600 mr-0.5">
                    {isEn ? 'Quick Range:' : 'দ্রুত সময়কাল:'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const end = new Date();
                      const start = new Date();
                      start.setDate(end.getDate() - 6);
                      setAttendanceStartDate(toYmdLocal(start));
                      setAttendanceEndDate(toYmdLocal(end));
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    {isEn ? 'Last 7 Days' : 'গত ৭ দিন'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const end = new Date();
                      const start = new Date();
                      start.setDate(end.getDate() - 14);
                      setAttendanceStartDate(toYmdLocal(start));
                      setAttendanceEndDate(toYmdLocal(end));
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    {isEn ? 'Last 15 Days' : 'গত ১৫ দিন'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const prevMonth = monthConfig.month === 1 ? 12 : monthConfig.month - 1;
                      const prevYear =
                        monthConfig.month === 1 ? monthConfig.year - 1 : monthConfig.year;
                      setAttendanceStartDate(
                        `${prevYear}-${String(prevMonth).padStart(2, '0')}-26`
                      );
                      setAttendanceEndDate(
                        `${monthConfig.year}-${String(monthConfig.month).padStart(2, '0')}-25`
                      );
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    {isEn ? 'Salary Cycle 26–25' : 'বেতন সাইকেল ২৬–২৫'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const bounds = buildMonthDateBounds(monthConfig.year, monthConfig.month);
                      setAttendanceStartDate(bounds.firstDay);
                      setAttendanceEndDate(bounds.lastDay);
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    {isEn ? 'Selected Month' : 'নির্বাচিত মাস'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'employee-history' && (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
            <label className="text-xs font-semibold text-slate-700">
              {isEn ? 'Select Employee:' : 'শ্রমিক নির্বাচন করুন:'}
            </label>
            <SearchableWorkerSelect
              employees={employees}
              value={historyEmpId}
              onChange={setHistoryEmpId}
              language={settings.language}
              className="w-full sm:w-72"
              ariaLabel={
                isEn
                  ? 'Select employee for salary history'
                  : 'কর্মীর বেতন ইতিহাসের জন্য শ্রমিক নির্বাচন করুন'
              }
            />
            {historyEmpId && onOpenEmployeeProfile && (
              <button
                type="button"
                onClick={() => onOpenEmployeeProfile(historyEmpId)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 whitespace-nowrap"
              >
                {isEn ? 'View Profile' : 'প্রোফাইল দেখুন'}
              </button>
            )}
          </div>
        )}

        {activeTab === 'multi-month' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <span className="text-xs text-slate-500">
              {isEn
                ? 'Comparison of salary, overtime, bonus, and deductions across all saved months.'
                : 'ডাটাবেসে সংরক্ষিত সকল মাসের বেতন, ওভারটাইম, বোনাস ও কর্তনের তুলনামূলক হিসাব।'}
            </span>
            <button
              type="button"
              onClick={loadMultiMonthSummary}
              disabled={multiMonthLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${multiMonthLoading ? 'animate-spin' : ''}`} />
              {isEn ? 'Refresh Comparison' : 'তুলনা রিফ্রেশ'}
            </button>
          </div>
        )}

        {activeTab === 'leave-register' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'Leave Status:' : 'ছুটির অবস্থা:'}
              </span>
              {(
                [
                  {key: 'ALL', label: isEn ? 'All' : 'সকল'},
                  {key: 'pending', label: isEn ? 'Pending' : 'অপেক্ষমাণ'},
                  {key: 'approved', label: isEn ? 'Approved' : 'অনুমোদিত'},
                  {key: 'rejected', label: isEn ? 'Rejected' : 'প্রত্যাখ্যাত'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setLeaveStatusFilter(opt.key)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    leaveStatusFilter === opt.key
                      ? 'border-teal-700 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="font-mono-num text-xs text-slate-500">
              {filteredLeaveRequests.length} {isEn ? 'requests' : 'টি আবেদন'}
            </span>
          </div>
        )}

        {activeTab === 'loan-ledger' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'Loan Status:' : 'লোনের অবস্থা:'}
              </span>
              {(
                [
                  {key: 'ALL', label: isEn ? 'All' : 'সকল'},
                  {key: 'active', label: isEn ? 'Active' : 'সক্রিয়'},
                  {key: 'paused', label: isEn ? 'Paused' : 'স্থগিত'},
                  {key: 'paid', label: isEn ? 'Paid' : 'পরিশোধিত'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setLoanStatusFilter(opt.key)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    loanStatusFilter === opt.key
                      ? 'border-teal-700 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="font-mono-num text-xs text-slate-500">
              {filteredLoans.length} {isEn ? 'loans' : 'টি লোন'}
            </span>
          </div>
        )}

        {activeTab === 'increment-history' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'Record Status:' : 'অবস্থা:'}
              </span>
              {(
                [
                  {key: 'ALL', label: isEn ? 'All' : 'সকল'},
                  {key: 'applied', label: isEn ? 'Applied' : 'কার্যকর'},
                  {key: 'scheduled', label: isEn ? 'Scheduled' : 'নির্ধারিত'},
                  {key: 'reverted', label: isEn ? 'Reverted' : 'প্রত্যাহার'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setIncrementStatusFilter(opt.key)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    incrementStatusFilter === opt.key
                      ? 'border-teal-700 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="font-mono-num text-xs text-slate-500">
              {filteredIncrements.length} {isEn ? 'records' : 'টি রেকর্ড'}
            </span>
          </div>
        )}

        {activeTab === 'ff-settlements' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'Settlement Status:' : 'হিসাবের অবস্থা:'}
              </span>
              {(
                [
                  {key: 'ALL', label: isEn ? 'All' : 'সকল'},
                  {key: 'draft', label: isEn ? 'Draft' : 'খসড়া'},
                  {key: 'finalized', label: isEn ? 'Finalized' : 'চূড়ান্ত'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setSettlementStatusFilter(opt.key)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    settlementStatusFilter === opt.key
                      ? 'border-teal-700 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="font-mono-num text-xs text-slate-500">
              {filteredSettlements.length} {isEn ? 'settlements' : 'টি চূড়ান্ত হিসাব'}
            </span>
          </div>
        )}

        {activeTab === 'pf-statement' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'PF Filter:' : 'PF ফিল্টার:'}
              </span>
              {(
                [
                  {key: 'ALL', label: isEn ? 'All Staff' : 'সকল কর্মী'},
                  {key: 'ENROLLED', label: isEn ? 'PF Enrolled' : 'PF চালু'},
                  {key: 'WITH_BALANCE', label: isEn ? 'With Ledger / Balance' : 'জমা/ব্যালেন্স আছে'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setPfReportFilter(opt.key)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    pfReportFilter === opt.key
                      ? 'border-teal-700 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SearchableWorkerSelect
                employees={employees}
                value={passbookEmpId || ''}
                onChange={(id) => id && setPassbookEmpId(id)}
                language={settings.language}
                compact
                className="w-56"
                placeholder={isEn ? 'Open Member PF Passbook...' : 'সদস্যের PF পাসবুক দেখুন...'}
                ariaLabel={isEn ? 'Open PF Member Passbook' : 'PF পাসবুক খুলুন'}
              />
              <span className="font-mono-num text-xs text-slate-500">
                {activeDataset.rows.length} {isEn ? 'records' : 'জন কর্মী'}
              </span>
            </div>
          </div>
        )}

        {activeTab === 'tds-tax' && (
          <div className="space-y-3 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setTdsViewMode('monthly')}
                    className={`rounded-md px-2.5 py-1 font-semibold whitespace-nowrap ${
                      tdsViewMode === 'monthly'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isEn ? 'Monthly Statement' : 'মাসিক বিবরণী'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTdsViewMode('ytd')}
                    className={`rounded-md px-2.5 py-1 font-semibold whitespace-nowrap ${
                      tdsViewMode === 'ytd'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isEn ? 'YTD & Certificates' : 'বাৎসরিক (YTD) ও সার্টিফিকেট'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      {key: 'ALL', label: isEn ? 'All Staff' : 'সকল কর্মী'},
                      {key: 'TAXABLE', label: isEn ? 'With TDS Deduction' : 'ট্যাক্স কর্তনকৃত'},
                      {key: 'EXEMPT_OR_NO_TIN', label: isEn ? 'Exempt / Missing e-TIN' : 'অব্যাহতি / e-TIN নেই'},
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setTdsFilter(opt.key)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                        tdsFilter === opt.key
                          ? 'border-teal-700 bg-teal-50 text-teal-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <span className="font-mono-num text-xs text-slate-500">
                {activeDataset.rows.length} {isEn ? 'staff' : 'জন'}
              </span>
            </div>

            {tdsViewMode === 'ytd' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="font-semibold text-slate-600">
                    {isEn ? 'From:' : 'শুরু:'}
                  </label>
                  <input
                    type="month"
                    value={tdsFromMonth}
                    onChange={(e) => setTdsFromMonth(e.target.value)}
                    className="font-mono-num rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs"
                  />
                  <label className="font-semibold text-slate-600">
                    {isEn ? 'To:' : 'শেষ:'}
                  </label>
                  <input
                    type="month"
                    value={tdsToMonth}
                    onChange={(e) => setTdsToMonth(e.target.value)}
                    className="font-mono-num rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const fyStartYear =
                        monthConfig.month >= 7 ? monthConfig.year : monthConfig.year - 1;
                      setTdsFromMonth(`${fyStartYear}-07`);
                      setTdsToMonth(`${fyStartYear + 1}-06`);
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {isEn ? 'FY (Jul–Jun)' : 'অর্থবছর (জুলাই–জুন)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTdsFromMonth(`${monthConfig.year}-01`);
                      setTdsToMonth(`${monthConfig.year}-12`);
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {isEn ? `Calendar ${monthConfig.year}` : `বছর ${monthConfig.year}`}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => loadTdsYtd(tdsFromMonth, tdsToMonth)}
                  disabled={tdsYtdLoading}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${tdsYtdLoading ? 'animate-spin' : ''}`} />
                  {isEn ? 'Refresh' : 'রিফ্রেশ'}
                </button>
              </div>
            )}

            {tdsViewMode === 'monthly' &&
              (monthTdsChallanSummary.collected > 0 || monthTdsChallanSummary.count > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span>
                      <span className="text-slate-500">{isEn ? 'Month TDS:' : 'মাসিক কর্তিত TDS:'} </span>
                      <strong className="font-mono-num text-slate-900">
                        {formatBDT(monthTdsChallanSummary.collected, settings.currency)}
                      </strong>
                      {monthTdsChallanSummary.settlementTds > 0 && (
                        <span className="text-[11px] text-teal-700 ml-1">
                          ({isEn ? 'incl. F&F:' : 'F&F সহ:'}{' '}
                          {formatBDT(monthTdsChallanSummary.settlementTds, settings.currency)})
                        </span>
                      )}
                    </span>
                    <span>
                      <span className="text-slate-500">{isEn ? 'Deposited:' : 'চালানে জমা:'} </span>
                      <strong className="font-mono-num text-emerald-700">
                        {formatBDT(monthTdsChallanSummary.deposited, settings.currency)}
                      </strong>
                    </span>
                    <span>
                      <span className="text-slate-500">{isEn ? 'Remaining Due:' : 'জমা বাকি:'} </span>
                      <strong
                        className={`font-mono-num ${monthTdsChallanSummary.remainingDue > 0 ? 'text-amber-700' : 'text-teal-700'}`}
                      >
                        {formatBDT(monthTdsChallanSummary.remainingDue, settings.currency)}
                      </strong>
                    </span>
                    {monthTdsChallanSummary.challanNumbers.length > 0 && (
                      <span className="text-slate-600">
                        {isEn ? 'Challan No:' : 'চালান নম্বর:'}{' '}
                        <span className="font-mono-num font-semibold text-slate-800">
                          {monthTdsChallanSummary.challanNumbers.join(', ')}
                        </span>
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {isEn ? 'Manage in Salary Sheet → TDS Challans' : 'পরিচালনা করুন: বেতন শিট → TDS চালান'}
                  </span>
                </div>
              )}

            {tdsViewMode === 'ytd' && tdsYtdData && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    <span className="text-slate-500">{isEn ? 'YTD Collected:' : 'মোট কর্তিত (YTD):'} </span>
                    <strong className="font-mono-num text-slate-900">
                      {formatBDT(tdsYtdChallanStats.collected, settings.currency)}
                    </strong>
                  </span>
                  <span>
                    <span className="text-slate-500">{isEn ? 'Challans Deposited:' : 'মোট চালান জমা:'} </span>
                    <strong className="font-mono-num text-emerald-700">
                      {formatBDT(tdsYtdChallanStats.deposited, settings.currency)}
                    </strong>
                  </span>
                  <span>
                    <span className="text-slate-500">{isEn ? 'Unremitted Balance:' : 'জমা বাকি:'} </span>
                    <strong
                      className={`font-mono-num ${tdsYtdChallanStats.remainingDue > 0 ? 'text-amber-700' : 'text-teal-700'}`}
                    >
                      {formatBDT(tdsYtdChallanStats.remainingDue, settings.currency)}
                    </strong>
                  </span>
                </div>
                <span className="font-mono-num text-[11px] text-slate-500">
                  {tdsYtdData.monthsIncluded.length} {isEn ? 'month(s) included' : 'মাস অন্তর্ভুক্ত'}
                </span>
              </div>
            )}
          </div>
        )}

        {activeTab === 'document-audit' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'Readiness:' : 'ডকুমেন্ট অবস্থা:'}
              </span>
              {(
                [
                  {key: 'ALL', label: isEn ? 'All Staff' : 'সকল কর্মী'},
                  {key: 'INCOMPLETE', label: isEn ? 'Missing Docs / Info' : 'নথি/তথ্য বাকি'},
                  {key: 'NO_FILES', label: isEn ? 'No Files Uploaded' : 'কোনো ফাইল নেই'},
                  {key: 'READY', label: isEn ? 'Complete Only' : 'সম্পূর্ণকৃত'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setDocAuditFilter(opt.key)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    docAuditFilter === opt.key
                      ? 'border-teal-700 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="font-mono-num text-xs text-slate-500">
              {activeDataset.rows.length} {isEn ? 'staff' : 'জন'}
            </span>
          </div>
        )}

        {activeTab === 'contract-probation' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'Lifecycle Filter:' : 'চাকরির মেয়াদ:'}
              </span>
              {(
                [
                  {key: 'ALL_TRACKED', label: isEn ? 'Probation & Contract' : 'প্রবেশন ও চুক্তিভিত্তিক'},
                  {key: 'EXPIRING_SOON', label: isEn ? 'Due / Overdue (60d)' : 'মেয়াদ উত্তীর্ণ / আসন্ন'},
                  {key: 'PROBATION', label: isEn ? 'Probation Only' : 'শুধু প্রবেশন'},
                  {key: 'ALL_ACTIVE', label: isEn ? 'All Active Staff' : 'সকল সক্রিয় কর্মী'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setContractFilter(opt.key)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    contractFilter === opt.key
                      ? 'border-teal-700 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="font-mono-num text-xs text-slate-500">
              {activeDataset.rows.length} {isEn ? 'staff' : 'জন'}
            </span>
          </div>
        )}

        {activeTab === 'disbursement-reconciliation' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'Payment Status:' : 'বিতরণ অবস্থা:'}
              </span>
              {(
                [
                  {key: 'ALL', label: isEn ? 'All Staff' : 'সকল'},
                  {key: 'PAID', label: isEn ? 'Paid' : 'পরিশোধিত'},
                  {key: 'UNPAID', label: isEn ? 'Unpaid / Balance Due' : 'বকেয়া / বাকি'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setDisbReconFilter(opt.key)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    disbReconFilter === opt.key
                      ? 'border-teal-700 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="font-mono-num text-xs text-slate-500">
              {activeDataset.rows.length} {isEn ? 'staff' : 'জন'}
            </span>
          </div>
        )}

        {activeTab === 'location-manager' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'Group By:' : 'বিশ্লেষণ:'}
              </span>
              {(
                [
                  {key: 'location', label: isEn ? 'By Work Location / Branch' : 'কর্মস্থল / শাখা অনুযায়ী'},
                  {key: 'manager', label: isEn ? 'By Reporting Manager' : 'রিপোর্টিং ম্যানেজার অনুযায়ী'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setOrgGroupMode(opt.key)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                    orgGroupMode === opt.key
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="font-mono-num text-xs text-slate-500">
              {activeDataset.rows.length} {isEn ? 'groups' : 'টি গ্রুপ'}
            </span>
          </div>
        )}

        {activeTab === 'recurring-arrears' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'Register:' : 'তালিকা:'}
              </span>
              {(
                [
                  {key: 'recurring', label: isEn ? 'Recurring Allowances & Deductions' : 'স্থায়ী ভাতা ও কর্তন'},
                  {key: 'arrears', label: isEn ? 'Salary Arrears' : 'বেতনের এরিয়া'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setRecArrMode(opt.key)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                    recArrMode === opt.key
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="font-mono-num text-xs text-slate-500">
              {activeDataset.rows.length} {isEn ? 'entries' : 'টি এন্ট্রি'}
            </span>
          </div>
        )}

        {activeTab === 'turnover-headcount' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'View:' : 'ধরন:'}
              </span>
              {(
                [
                  {key: 'by-dept', label: isEn ? 'By Department & Retention' : 'ডিপার্টমেন্ট ও ধরে রাখার হার'},
                  {key: 'by-month', label: isEn ? `Monthly Trend (${monthConfig.year})` : `মাসিক প্রবণতা (${monthConfig.year})`},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setTurnoverMode(opt.key)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                    turnoverMode === opt.key
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="font-mono-num text-xs text-slate-500">
              {activeDataset.rows.length} {isEn ? 'rows' : 'টি সারি'}
            </span>
          </div>
        )}

        {activeTab === 'ot-shift-audit' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-1">
                {isEn ? 'Audit Focus:' : 'ফিল্টার:'}
              </span>
              {(
                [
                  {key: 'ALL', label: isEn ? 'All Staff' : 'সকল কর্মী'},
                  {key: 'OT_LOGGED', label: isEn ? 'Has OT Hours' : 'OT ঘণ্টা আছে'},
                  {key: 'INELIGIBLE_WITH_OT', label: isEn ? 'Non-OT with OT Hours' : 'OT অযোগ্য কিন্তু OT আছে'},
                  {key: 'NIGHT_OR_LATE', label: isEn ? 'Night Shifts / Late' : 'নাইট শিফট / দেরি'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setOtAuditFilter(opt.key)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    otAuditFilter === opt.key
                      ? 'border-teal-700 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="font-mono-num text-xs text-slate-500">
              {activeDataset.rows.length} {isEn ? 'staff' : 'জন'}
            </span>
          </div>
        )}
      </div>

      {/* Single-Day Attendance KPI Summary Strip */}
      {activeTab === 'attendance' &&
        attendanceMode === 'single' &&
        !attendanceLoading &&
        !attendanceError && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 no-print">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-xs text-slate-500">{isEn ? 'Present (P)' : 'উপস্থিত (P)'}</div>
              <div className="font-mono-num mt-1 text-lg font-bold text-emerald-700">
                {singleDaySummary.present}{' '}
                <span className="text-xs font-normal text-slate-500">{isEn ? 'staff' : 'জন'}</span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-xs text-slate-500">{isEn ? 'Absent (A)' : 'অনুপস্থিত (A)'}</div>
              <div className="font-mono-num mt-1 text-lg font-bold text-rose-700">
                {singleDaySummary.absent}{' '}
                <span className="text-xs font-normal text-slate-500">{isEn ? 'staff' : 'জন'}</span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-xs text-slate-500">{isEn ? 'Half Day (H)' : 'অর্ধদিবস (H)'}</div>
              <div className="font-mono-num mt-1 text-lg font-bold text-amber-700">
                {singleDaySummary.half}{' '}
                <span className="text-xs font-normal text-slate-500">{isEn ? 'staff' : 'জন'}</span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-xs text-slate-500">{isEn ? 'Leave / Off (W/L/G)' : 'ছুটি (W / L / G)'}</div>
              <div className="font-mono-num mt-1 text-lg font-bold text-sky-700">
                {singleDaySummary.leaveOrHoliday}{' '}
                <span className="text-xs font-normal text-slate-500">{isEn ? 'staff' : 'জন'}</span>
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
              <div className="text-xs text-amber-800">{isEn ? 'Late Arrivals' : 'বিলম্বিত (Late)'}</div>
              <div className="font-mono-num mt-1 text-lg font-bold text-amber-800">
                {singleDaySummary.late}{' '}
                <span className="text-xs font-normal text-amber-700">
                  {isEn ? `staff (${singleDaySummary.totalLateMinutes}m)` : `জন (${singleDaySummary.totalLateMinutes} মি.)`}
                </span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-xs text-slate-500">
                {isEn
                  ? `Total OT Hours (Night: ${singleDaySummary.night})`
                  : `মোট OT ঘণ্টা (নাইট: ${singleDaySummary.night})`}
              </div>
              <div className="font-mono-num mt-1 text-lg font-bold text-slate-900">
                {formatHours(singleDaySummary.totalOtHours)}{' '}
                <span className="text-xs font-normal text-slate-500">{isEn ? 'hrs' : 'ঘণ্টা'}</span>
              </div>
            </div>
          </div>
        )}

      {/* Upgraded Bank/MFS Disbursement, Advice Letter & Paid/Unpaid Tracking Panel */}
      {activeTab === 'bank-mfs' ? (
        <BankDisbursementPanel
          settings={settings}
          monthConfig={monthConfig}
          salaryRows={filteredSalaryRows}
          paymentMethods={paymentMethods}
          companyPaymentAccounts={companyPaymentAccounts}
          disbursements={disbursements}
          canManage={canManageDisbursements}
          onRefresh={onRefresh || (async () => {})}
          onNavigateToSettings={onNavigateToSettings}
          onOpenEmployeeProfile={onOpenEmployeeProfile}
        />
      ) : (
      <div
        className={`rounded-xl border border-slate-200 bg-white p-4 sm:p-6 space-y-5 print-container ${
          passbookEmpId || tdsCertEmpId ? 'print:hidden' : ''
        }`}
      >
        {/* Official Factory Report Header (Visible nicely on Print, clean compact header on Top Sheet) */}
        <div
          className={`${
            activeTab === 'top-sheet' ? 'flex' : 'hidden print:flex'
          } flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between`}
        >
          <div className="flex items-start gap-3">
            {settings.factoryLogo ? (
              <img
                src={settings.factoryLogo}
                alt={settings.factoryName}
                className="h-11 w-11 rounded-lg object-contain border border-slate-200 shrink-0"
              />
            ) : (
              <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 font-bold text-teal-800 text-sm shrink-0">
                {(() => {
                  const words = (settings.factoryName || '')
                    .trim()
                    .split(/\s+/)
                    .filter((w) => w && !/^[&—–-]+$/.test(w));
                  if (words.length >= 2) {
                    const first = Array.from(words[0])[0] || '';
                    const second = Array.from(words[1])[0] || '';
                    return `${first}${second}`.toUpperCase();
                  }
                  if (words.length === 1) {
                    return Array.from(words[0]).slice(0, 2).join('').toUpperCase();
                  }
                  return 'CP';
                })()}
              </div>
            )}
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                {settings.factoryName}
              </h3>
              <p className="text-xs text-slate-500">{settings.factoryAddress}</p>
            </div>
          </div>

          <div className="sm:text-right shrink-0">
            <div className="text-xs font-bold uppercase tracking-wider text-teal-800">
              {activeDataset.title}
            </div>
            <div className="font-mono-num mt-0.5 text-xs font-semibold text-slate-800">
              {activeTab === 'attendance' && attendanceMode === 'single'
                ? `${isEn ? 'Date' : 'তারিখ'}: ${attendanceReportData?.startDate || attendanceSingleDate}${
                    getLocalizedWeekday(
                      attendanceReportData?.startDate || attendanceSingleDate,
                      attendanceReportData?.weekdayBn,
                      isEn
                    )
                      ? ` (${getLocalizedWeekday(
                          attendanceReportData?.startDate || attendanceSingleDate,
                          attendanceReportData?.weekdayBn,
                          isEn
                        )})`
                      : ''
                  }`
                : activeTab === 'attendance' && attendanceMode === 'custom'
                  ? `${isEn ? 'Period' : 'সময়কাল'}: ${attendanceStartDate} ${isEn ? 'to' : 'থেকে'} ${attendanceEndDate}${
                      attendanceReportData?.mode === 'custom'
                        ? ` (${attendanceReportData.totalDays} ${isEn ? 'days' : 'দিন'})`
                        : ''
                    }`
                  : `${isEn ? 'Month' : 'মাস'}: ${formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}`}
            </div>
            {hasActiveFilter && showUnifiedFilters && (
              <div className="text-[11px] text-slate-500">
                {isEn ? 'Filters applied' : 'ফিল্টার প্রযোজ্য'}
                {categoryFilter !== 'ALL'
                  ? ` · ${isEn ? STAFF_CATEGORY_LABELS[categoryFilter].en : STAFF_CATEGORY_LABELS[categoryFilter].bn}`
                  : ''}
                {deptFilter !== 'ALL' ? ` · ${deptFilter}` : ''}
              </div>
            )}
          </div>
        </div>

        {/* Special Executive Top Sheet Layout */}
        {activeTab === 'top-sheet' ? (
          <div className="space-y-5">
            {/* Key Financial Totals */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">{isEn ? 'Total Headcount' : 'মোট জনবল'}</div>
                <div className="font-mono-num text-lg font-bold text-slate-900 mt-0.5">
                  {topSheetTotals.workers}{' '}
                  <span className="text-xs font-normal">{isEn ? 'staff' : 'জন'}</span>
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">{isEn ? 'Total Gross Salary' : 'মোট গ্রস বেতন'}</div>
                <div className="font-mono-num text-base font-bold text-slate-900 mt-0.5">
                  {formatBDT(topSheetTotals.gross, settings.currency)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">{isEn ? 'Total Overtime' : 'মোট ওভারটাইম'}</div>
                <div className="font-mono-num text-base font-bold text-slate-900 mt-0.5">
                  {formatBDT(topSheetTotals.otAmt, settings.currency)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">
                  {isEn ? 'Total Bonus & Allowances' : 'মোট বোনাস ও ভাতা'}
                </div>
                <div className="font-mono-num text-base font-bold text-slate-900 mt-0.5">
                  {formatBDT(topSheetTotals.bonus, settings.currency)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[11px] text-slate-500">{isEn ? 'Total Deduction' : 'মোট কর্তন'}</div>
                <div className="font-mono-num text-base font-bold text-rose-700 mt-0.5">
                  -{formatBDT(topSheetTotals.deduction, settings.currency)}
                </div>
              </div>
              <div className="rounded-lg border border-teal-200 bg-teal-50 p-3">
                <div className="text-[11px] font-semibold text-teal-800">
                  {isEn ? 'Total Net Payable' : 'মোট নিট প্রদেয়'}
                </div>
                <div className="font-mono-num text-base font-bold text-teal-900 mt-0.5">
                  {formatBDT(topSheetTotals.net, settings.currency)}
                </div>
              </div>
            </div>

            {/* Category Breakdown Table */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-800">
                {isEn
                  ? '1. Category Breakdown'
                  : '১. শ্রম আইন বিভাগভিত্তিক সারসংক্ষেপ (Category Breakdown)'}
              </h4>
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-700 font-semibold">
                    <tr>
                      {activeDataset.columns.map((col) => (
                        <th
                          key={col.label}
                          className={`px-3 py-2.5 whitespace-nowrap ${
                            col.format !== 'text' ? 'text-right' : ''
                          }`}
                        >
                          {col.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeDataset.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-slate-50/70">
                        {row.map((cell, cIdx) => {
                          const fmt = activeDataset.columns[cIdx].format;
                          return (
                            <td
                              key={cIdx}
                              className={`px-3 py-2 whitespace-nowrap ${
                                fmt !== 'text' ? 'font-mono-num text-right' : 'font-medium text-slate-900'
                              }`}
                            >
                              {formatCell(cell, fmt)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                  {activeDataset.totalsRow && (
                    <tfoot>
                      <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                        {activeDataset.totalsRow.map((cell, cIdx) => {
                          const fmt = activeDataset.columns[cIdx].format;
                          return (
                            <td
                              key={cIdx}
                              className={`px-3 py-2.5 whitespace-nowrap ${
                                fmt !== 'text' ? 'font-mono-num text-right' : ''
                              }`}
                            >
                              {formatCell(cell, fmt)}
                            </td>
                          );
                        })}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {/* Two-column summary: Department Breakdown + Disbursement Channels */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2 space-y-2">
                <h4 className="text-xs font-bold text-slate-800">
                  {isEn ? '2. Department-wise Cost Summary' : '২. ডিপার্টমেন্টভিত্তিক ব্যয় সারসংক্ষেপ'}
                </h4>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-700 font-semibold">
                      <tr>
                        <th className="px-3 py-2">{isEn ? 'Department' : 'ডিপার্টমেন্ট'}</th>
                        <th className="px-3 py-2 text-right">{isEn ? 'Staff' : 'কর্মী'}</th>
                        <th className="px-3 py-2 text-right whitespace-nowrap">{isEn ? 'Gross' : 'গ্রস বেতন'}</th>
                        <th className="px-3 py-2 text-right whitespace-nowrap">{isEn ? 'OT + Bonus' : 'OT + বোনাস'}</th>
                        <th className="px-3 py-2 text-right whitespace-nowrap">{isEn ? 'Net Payable' : 'নিট প্রদেয়'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {deptData.map((d) => (
                        <tr key={d.department}>
                          <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">{d.department}</td>
                          <td className="font-mono-num px-3 py-2 text-right whitespace-nowrap">{d.workers}</td>
                          <td className="font-mono-num px-3 py-2 text-right whitespace-nowrap">
                            {formatBDT(d.gross, settings.currency)}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right whitespace-nowrap">
                            {formatBDT(
                              round2(d.regOtAmt + d.holOtAmt + d.totalBonus),
                              settings.currency
                            )}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right font-semibold text-teal-800 whitespace-nowrap">
                            {formatBDT(d.net, settings.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-800">
                  {isEn ? '3. Payment Method Summary' : '৩. পেমেন্ট মাধ্যম সারসংক্ষেপ'}
                </h4>
                <div className="rounded-lg border border-slate-200 divide-y divide-slate-100 text-xs">
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <div>
                      <div className="font-semibold text-slate-800">
                        {isEn ? 'Bank Transfer' : 'ব্যাংক ট্রান্সফার'}
                      </div>
                      <div className="font-mono-num text-[11px] text-slate-500">
                        {paymentChannelSummary.buckets.Bank.count} {isEn ? 'staff' : 'জন'}
                      </div>
                    </div>
                    <div className="font-mono-num font-bold text-slate-900">
                      {formatBDT(paymentChannelSummary.buckets.Bank.amount, settings.currency)}
                    </div>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <div>
                      <div className="font-semibold text-slate-800">
                        {isEn ? 'Mobile Banking (MFS)' : 'মোবাইল ব্যাংকিং (MFS)'}
                      </div>
                      <div className="font-mono-num text-[11px] text-slate-500">
                        {paymentChannelSummary.buckets.MFS.count} {isEn ? 'staff' : 'জন'}
                      </div>
                    </div>
                    <div className="font-mono-num font-bold text-teal-800">
                      {formatBDT(paymentChannelSummary.buckets.MFS.amount, settings.currency)}
                    </div>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <div>
                      <div className="font-semibold text-slate-800">
                        {isEn ? 'Cash in Hand' : 'নগদ ক্যাশ'}
                      </div>
                      <div className="font-mono-num text-[11px] text-slate-500">
                        {paymentChannelSummary.buckets.Cash.count} {isEn ? 'staff' : 'জন'}
                      </div>
                    </div>
                    <div className="font-mono-num font-bold text-slate-900">
                      {formatBDT(paymentChannelSummary.buckets.Cash.amount, settings.currency)}
                    </div>
                  </div>
                  <div className="flex items-center justify-between bg-slate-50 px-3.5 py-2.5 font-bold">
                    <span className="text-slate-900">
                      {isEn ? 'Total Net Disbursement' : 'মোট নিট ডিসবার্সমেন্ট'}
                    </span>
                    <span className="font-mono-num text-teal-900">
                      {formatBDT(topSheetTotals.net, settings.currency)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'employee-history' && historyLoading ? (
          <div className="space-y-2 py-4">
            <div className="h-10 rounded-lg bg-slate-100 animate-pulse" />
            <div className="h-32 rounded-lg bg-slate-100 animate-pulse" />
          </div>
        ) : activeTab === 'employee-history' && historyError ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{historyError}</span>
            </div>
            <button
              type="button"
              onClick={() => loadEmployeeHistory(historyEmpId)}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700"
            >
              {isEn ? 'Retry' : 'পুনরায় চেষ্টা'}
            </button>
          </div>
        ) : activeTab === 'attendance' && attendanceMode !== 'month' && attendanceLoading ? (
          <div className="space-y-2 py-4">
            <div className="h-10 rounded-lg bg-slate-100 animate-pulse" />
            <div className="h-44 rounded-lg bg-slate-100 animate-pulse" />
          </div>
        ) : activeTab === 'attendance' && attendanceMode !== 'month' && attendanceError ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{attendanceError}</span>
            </div>
            <button
              type="button"
              onClick={loadAttendanceReport}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700"
            >
              {isEn ? 'Retry' : 'পুনরায় চেষ্টা'}
            </button>
          </div>
        ) : activeTab === 'multi-month' && multiMonthLoading && multiMonthRows.length === 0 ? (
          <div className="space-y-2 py-4">
            <div className="h-10 rounded-lg bg-slate-100 animate-pulse" />
            <div className="h-40 rounded-lg bg-slate-100 animate-pulse" />
          </div>
        ) : activeTab === 'multi-month' && multiMonthError ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{multiMonthError}</span>
            </div>
            <button
              type="button"
              onClick={loadMultiMonthSummary}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700"
            >
              {isEn ? 'Retry' : 'পুনরায় চেষ্টা'}
            </button>
          </div>
        ) : activeTab === 'tds-tax' && tdsViewMode === 'ytd' && tdsYtdLoading && !tdsYtdData ? (
          <div className="space-y-2 py-4">
            <div className="h-10 rounded-lg bg-slate-100 animate-pulse" />
            <div className="h-40 rounded-lg bg-slate-100 animate-pulse" />
          </div>
        ) : activeTab === 'tds-tax' && tdsViewMode === 'ytd' && tdsYtdError ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{tdsYtdError}</span>
            </div>
            <button
              type="button"
              onClick={() => loadTdsYtd(tdsFromMonth, tdsToMonth)}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700"
            >
              {isEn ? 'Retry' : 'পুনরায় চেষ্টা'}
            </button>
          </div>
        ) : activeDataset.rows.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-10 text-center text-sm text-slate-500">
            {isEn
              ? 'No report data found for the selected filters or month.'
              : 'নির্বাচিত ফিল্টার বা মাসের জন্য কোনো রিপোর্ট ডাটা পাওয়া যায়নি।'}
          </div>
        ) : (
          <>
          <div ref={reportTableScrollRef} className="overflow-x-auto lg:overflow-auto lg:max-h-[calc(100dvh-230px)] lg:min-h-[380px] print:max-h-none print:overflow-visible rounded-lg border border-slate-200">
            <table className="w-full border-separate border-spacing-0 text-left text-xs">
              <thead className="bg-slate-50 text-slate-700 font-semibold">
                <tr>
                  {activeDataset.columns.map((col, cIdx) => (
                    <th
                      key={col.label}
                      className={`border-b border-slate-200 bg-slate-50 px-3.5 py-2.5 whitespace-nowrap lg:sticky lg:top-0 ${
                        col.format !== 'text' ? 'text-right' : ''
                      } ${
                        cIdx === 0
                          ? 'md:sticky md:left-0 z-30 border-r border-slate-200 print:static'
                          : 'z-20'
                      }`}
                    >
                      {col.label}
                    </th>
                  ))}
                  {(activeTab === 'pf-statement' || activeTab === 'tds-tax') && (
                    <th className="md:sticky md:right-0 lg:top-0 z-30 border-b border-l border-slate-200 bg-slate-50 px-3 py-2.5 text-right whitespace-nowrap no-print">
                      {isEn ? 'Action' : 'অ্যাকশন'}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="[&_td]:border-b [&_td]:border-b-slate-100 [&_tr:last-child_td]:border-b-0">
                {reportsPagination.pagedItems.map((row, idx) => {
                  const globalIdx = reportsPagination.startIndex + idx;
                  const rowEmpId = activeDataset.rowEmployeeIds?.[globalIdx];
                  const isComplianceFlagRow =
                    activeTab === 'compliance' &&
                    typeof row[7] === 'string' &&
                    row[7] !== (isEn ? 'Compliance Complete' : 'কমপ্লায়েন্স সম্পূর্ণ');
                  const singleStatusCode =
                    activeTab === 'attendance' && attendanceMode === 'single'
                      ? (filteredSingleDayRows[globalIdx]?.status as AttendanceStatus | undefined)
                      : undefined;
                  return (
                    <tr
                      key={globalIdx}
                      className={`group ${
                        isComplianceFlagRow ? 'bg-amber-50 hover:bg-amber-100' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      {row.map((cell, cIdx) => {
                        const fmt = activeDataset.columns[cIdx].format;
                        const isLastCol = cIdx === row.length - 1;
                        const isSingleStatusCell =
                          activeTab === 'attendance' &&
                          attendanceMode === 'single' &&
                          cIdx === 4 &&
                          Boolean(singleStatusCode);
                        const isSingleLateCell =
                          activeTab === 'attendance' &&
                          attendanceMode === 'single' &&
                          cIdx === 8 &&
                          typeof cell === 'number' &&
                          cell > 0;
                        const isClickableWorkerCell = Boolean(
                          rowEmpId &&
                            onOpenEmployeeProfile &&
                            (cIdx === activeDataset.idColIndex ||
                              cIdx === activeDataset.nameColIndex)
                        );
                        return (
                          <td
                            key={cIdx}
                            className={`px-3.5 py-2.5 whitespace-nowrap ${
                              cIdx === 0
                                ? `md:sticky md:left-0 z-10 border-r border-slate-200 print:static ${
                                    isComplianceFlagRow
                                      ? 'bg-amber-50 group-hover:bg-amber-100'
                                      : 'bg-white group-hover:bg-slate-50'
                                  }`
                                : ''
                            } ${
                              fmt !== 'text' ? 'font-mono-num text-right' : ''
                            } ${
                              activeTab === 'compliance' && isLastCol
                                ? isComplianceFlagRow
                                  ? 'font-semibold text-amber-800'
                                  : 'font-medium text-emerald-700'
                                : ''
                            } ${
                              fmt === 'signed-money' && typeof cell === 'number'
                                ? cell > 0
                                  ? 'font-semibold text-amber-700'
                                  : cell < 0
                                    ? 'font-semibold text-emerald-700'
                                    : 'text-slate-500'
                                : ''
                            }`}
                          >
                            {activeTab === 'compliance' && isLastCol ? (
                              <span className="inline-flex items-center gap-1">
                                {isComplianceFlagRow ? (
                                  <ShieldAlert className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                                ) : (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                )}
                                <span>{cell}</span>
                              </span>
                            ) : isSingleStatusCell && singleStatusCode ? (
                              <span
                                className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${ATTENDANCE_STATUS_INFO[singleStatusCode].badgeBg}`}
                              >
                                {cell}
                              </span>
                            ) : isSingleLateCell ? (
                              <span className="inline-flex items-center justify-end gap-1 font-semibold text-amber-800">
                                <AlertCircle className="h-3 w-3 shrink-0 text-amber-600" />
                                <span>{cell} {isEn ? 'm' : 'মি.'}</span>
                              </span>
                            ) : isClickableWorkerCell && rowEmpId ? (
                              <ClickableWorkerTrigger
                                employeeId={rowEmpId}
                                label={String(cell)}
                                variant={cIdx === activeDataset.idColIndex ? 'id' : 'name'}
                                onOpenProfile={onOpenEmployeeProfile}
                                language={settings.language}
                              />
                            ) : (
                              formatCell(cell, fmt)
                            )}
                          </td>
                        );
                      })}
                      {(activeTab === 'pf-statement' || activeTab === 'tds-tax') && (
                        <td className="md:sticky md:right-0 z-10 border-l border-slate-200 bg-white group-hover:bg-slate-50 px-3 py-2 text-right whitespace-nowrap no-print">
                          {rowEmpId && activeTab === 'pf-statement' && (
                            <button
                              type="button"
                              onClick={() => setPassbookEmpId(rowEmpId)}
                              className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                            >
                              <BookOpen className="h-3 w-3" />
                              <span>{isEn ? 'Passbook' : 'পাসবুক'}</span>
                            </button>
                          )}
                          {rowEmpId && activeTab === 'tds-tax' && (
                            <button
                              type="button"
                              onClick={() => setTdsCertEmpId(rowEmpId)}
                              className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                            >
                              <Award className="h-3 w-3" />
                              <span>{isEn ? 'Certificate' : 'সার্টিফিকেট'}</span>
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              {activeDataset.totalsRow && (
                <tfoot>
                  <tr className="bg-slate-50 font-bold text-slate-900">
                    {activeDataset.totalsRow.map((cell, cIdx) => {
                      const fmt = activeDataset.columns[cIdx].format;
                      return (
                        <td
                          key={cIdx}
                          className={`border-t-2 border-slate-200 bg-slate-50 px-3.5 py-2.5 whitespace-nowrap ${
                            cIdx === 0
                              ? 'md:sticky md:left-0 z-10 border-r border-r-slate-200 print:static'
                              : ''
                          } ${
                            fmt !== 'text' ? 'font-mono-num text-right' : ''
                          }`}
                        >
                          {formatCell(cell, fmt)}
                        </td>
                      );
                    })}
                    {(activeTab === 'pf-statement' || activeTab === 'tds-tax') && (
                      <td className="md:sticky md:right-0 z-10 border-t-2 border-l border-slate-200 bg-slate-50 no-print" />
                    )}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <TablePagination
            page={reportsPagination.page}
            pageSize={reportsPagination.pageSize}
            totalItems={reportsPagination.totalItems}
            totalPages={reportsPagination.totalPages}
            startIndex={reportsPagination.startIndex}
            endIndex={reportsPagination.endIndex}
            onPageChange={reportsPagination.setPage}
            onPageSizeChange={reportsPagination.setPageSize}
            isEn={isEn}
          />
          </>
        )}

        {/* Official Management Signature Blocks (Shown on Print / PDF) */}
        <div className="hidden print:grid grid-cols-4 gap-6 pt-12 text-xs text-slate-700 print-avoid-break">
          <div className="text-center">
            <div className="mx-auto w-full border-t border-slate-400 pt-1.5 font-medium">
              {isEn ? 'Prepared By' : 'প্রস্তুতকারক (Prepared By)'}
            </div>
          </div>
          <div className="text-center">
            <div className="mx-auto w-full border-t border-slate-400 pt-1.5 font-medium">
              {isEn ? 'HR & Compliance' : 'এইচআর ও কমপ্লায়েন্স'}
            </div>
          </div>
          <div className="text-center">
            <div className="mx-auto w-full border-t border-slate-400 pt-1.5 font-medium">
              {isEn ? 'Accounts' : 'হিসাবরক্ষক (Accounts)'}
            </div>
          </div>
          <div className="text-center">
            <div className="mx-auto w-full border-t border-slate-400 pt-1.5 font-medium">
              {isEn ? 'Approved By (GM / MD)' : 'অনুমোদনকারী (GM / MD)'}
            </div>
          </div>
        </div>
      </div>
      )}

      {/* PF Member Passbook Modal */}
      {passbookData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6 overflow-y-auto print:static print:inset-auto print:block print:bg-white print:p-0 print:overflow-visible"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl print:max-h-none print:max-w-none print:rounded-none print:border-0 print:shadow-none">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5 no-print">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <BookOpen className="h-4 w-4 text-teal-700" />
                <span>
                  {isEn
                    ? `Provident Fund Member Passbook — ${passbookData.employeeName}`
                    : `প্রভিডেন্ট ফান্ড সদস্য পাসবুক — ${passbookData.employeeName}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={triggerPrintPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Print / PDF' : 'প্রিন্ট / PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPassbookEmpId(null)}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-5 text-xs print:overflow-visible">
              <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{settings.factoryName}</h3>
                  {settings.factoryAddress && (
                    <p className="text-[11px] text-slate-600">{settings.factoryAddress}</p>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold uppercase tracking-wider text-teal-800">
                    {isEn ? 'PF Member Passbook' : 'PF সদস্য পাসবুক'}
                  </div>
                  <div className="font-mono-num text-[11px] text-slate-600">
                    {isEn ? 'Generated:' : 'তারিখ:'} {new Date().toISOString().slice(0, 10)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div>
                  <div className="text-[11px] text-slate-500">{isEn ? 'Employee' : 'কর্মী'}</div>
                  <div className="font-semibold text-slate-900">{passbookData.employeeName}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{isEn ? 'ID / Dept' : 'আইডি ও বিভাগ'}</div>
                  <div className="font-mono-num text-slate-800">
                    {passbookData.employeeId}
                    {passbookData.emp?.department ? ` · ${passbookData.emp.department}` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{isEn ? 'PF Member ID' : 'PF মেম্বার আইডি'}</div>
                  <div className="font-mono-num text-slate-800">
                    {passbookData.emp?.pfMemberId || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{isEn ? 'Closing Balance' : 'বর্তমান ব্যালেন্স'}</div>
                  <div className="font-mono-num font-bold text-teal-800 text-sm">
                    {formatBDT(passbookData.closingBalance, settings.currency)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 p-2.5">
                  <div className="text-[11px] text-slate-500">{isEn ? 'Contributions' : 'মোট জমা'}</div>
                  <div className="font-mono-num font-bold text-slate-900">
                    {formatBDT(passbookData.totalContributions, settings.currency)}
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-2.5">
                  <div className="text-[11px] text-emerald-800">{isEn ? 'Profit / Interest' : 'মুনাফা / সুদ'}</div>
                  <div className="font-mono-num font-bold text-emerald-800">
                    +{formatBDT(passbookData.totalProfit, settings.currency)}
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-2.5">
                  <div className="text-[11px] text-amber-800">{isEn ? 'Withdrawals / F&F' : 'উত্তোলন / নিষ্পত্তি'}</div>
                  <div className="font-mono-num font-bold text-amber-800">
                    -{formatBDT(passbookData.totalWithdrawals, settings.currency)}
                  </div>
                </div>
                <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-2.5">
                  <div className="text-[11px] text-teal-800">{isEn ? 'Emp / Er Split' : 'কর্মী / প্রতিষ্ঠান অংশ'}</div>
                  <div className="font-mono-num text-[11px] font-semibold text-teal-900">
                    {formatBDT(passbookData.closingEmp, settings.currency)} /{' '}
                    {formatBDT(passbookData.closingEr, settings.currency)}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-700 font-semibold">
                    <tr>
                      <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Month' : 'মাস'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Type' : 'ধরন'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Emp Share' : 'কর্মী অংশ'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Er Share' : 'কোম্পানি অংশ'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Net Entry' : 'নিট পরিবর্তন'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Running Balance' : 'চলমান ব্যালেন্স'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Note' : 'নোট'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {passbookData.rows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                          {isEn ? 'No PF transactions recorded for this employee.' : 'এই কর্মীর কোনো PF লেনদেন নেই।'}
                        </td>
                      </tr>
                    ) : (
                      passbookData.rows.map(({entry, entryTotal, runningTotal}) => (
                        <tr key={entry.id} className="border-b border-slate-100 last:border-b-0">
                          <td className="px-3 py-2 font-mono-num text-slate-700">{entry.monthKey}</td>
                          <td className="px-3 py-2 text-slate-700 font-medium">{entry.source}</td>
                          <td className={`px-3 py-2 text-right font-mono-num ${entry.employeeShare < 0 ? 'text-rose-700' : 'text-slate-800'}`}>
                            {formatBDT(entry.employeeShare, settings.currency)}
                          </td>
                          <td className={`px-3 py-2 text-right font-mono-num ${entry.employerShare < 0 ? 'text-rose-700' : 'text-slate-800'}`}>
                            {formatBDT(entry.employerShare, settings.currency)}
                          </td>
                          <td className={`px-3 py-2 text-right font-mono-num font-semibold ${entryTotal < 0 ? 'text-rose-700' : 'text-teal-800'}`}>
                            {entryTotal >= 0 ? `+${formatBDT(entryTotal, settings.currency)}` : formatBDT(entryTotal, settings.currency)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num font-bold text-slate-900">
                            {formatBDT(runningTotal, settings.currency)}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{entry.note || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Employee TDS Certificate Modal */}
      {tdsCertSummary && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6 overflow-y-auto print:static print:inset-auto print:block print:bg-white print:p-0 print:overflow-visible"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl print:max-h-none print:max-w-none print:rounded-none print:border-0 print:shadow-none">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5 no-print">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Award className="h-4 w-4 text-teal-700" />
                <span>
                  {isEn
                    ? `Salary & TDS Certificate — ${tdsCertSummary.employeeName}`
                    : `বেতন ও আয়কর (TDS) কর্তন সার্টিফিকেট — ${tdsCertSummary.employeeName}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={triggerPrintPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Print / PDF' : 'প্রিন্ট / PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTdsCertEmpId(null)}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-5 text-xs print:overflow-visible">
              <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{settings.factoryName}</h3>
                  {settings.factoryAddress && (
                    <p className="text-[11px] text-slate-600">{settings.factoryAddress}</p>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold uppercase tracking-wider text-teal-800">
                    {isEn ? 'Certificate of Tax Deduction (TDS)' : 'উৎসে আয়কর (TDS) কর্তন সার্টিফিকেট'}
                  </div>
                  <div className="font-mono-num text-[11px] text-slate-600">
                    {isEn ? 'Period:' : 'সময়কাল:'} {tdsFromMonth} → {tdsToMonth}
                  </div>
                </div>
              </div>

              {tdsYtdLoading && !tdsCertSummary.ytdEmp ? (
                <div className="py-8 text-center text-slate-500">
                  {isEn ? 'Loading employee TDS records...' : 'কর্মীর TDS তথ্য লোড হচ্ছে...'}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                    <div>
                      <div className="text-[11px] text-slate-500">{isEn ? 'Employee Name & ID' : 'কর্মীর নাম ও আইডি'}</div>
                      <div className="font-semibold text-slate-900">
                        {tdsCertSummary.employeeName} ({tdsCertSummary.employeeId})
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{isEn ? 'Designation & Dept' : 'পদবি ও ডিপার্টমেন্ট'}</div>
                      <div className="text-slate-800">
                        {tdsCertSummary.designation} · {tdsCertSummary.department}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{isEn ? 'e-TIN / Tax Zone' : 'e-TIN ও ট্যাক্স জোন'}</div>
                      <div className="font-mono-num font-semibold text-slate-900">
                        {tdsCertSummary.tinNumber || '—'}
                        {tdsCertSummary.taxZone ? ` · ${tdsCertSummary.taxZone}` : ''}
                      </div>
                    </div>
                  </div>

                  <p className="leading-relaxed text-slate-700">
                    {isEn
                      ? `This is to certify that during the period ${tdsFromMonth} to ${tdsToMonth}, total gross remuneration of ${formatBDT(tdsCertSummary.ytdEmp?.totalGross || 0, settings.currency)} was credited and Income Tax (TDS) totaling ${formatBDT(tdsCertSummary.ytdEmp?.totalTaxDeducted || 0, settings.currency)} was deducted at source as detailed below:`
                      : `এই মর্মে প্রত্যয়ন করা যাচ্ছে যে, ${tdsFromMonth} থেকে ${tdsToMonth} সময়কালে উক্ত কর্মীর মোট গ্রস আয় ${formatBDT(tdsCertSummary.ytdEmp?.totalGross || 0, settings.currency)} হতে সর্বমোট ${formatBDT(tdsCertSummary.ytdEmp?.totalTaxDeducted || 0, settings.currency)} উৎসে আয়কর (TDS) কর্তন করা হয়েছে:`}
                  </p>

                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-700 font-semibold">
                        <tr>
                          <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Month' : 'মাস'}</th>
                          <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Source' : 'উৎস'}</th>
                          <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Gross Remuneration' : 'গ্রস বেতন'}</th>
                          <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'TDS Deducted' : 'কর্তিত TDS'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(tdsCertSummary.ytdEmp?.months || []).length === 0 ? (
                          <tr>
                            <td colSpan={4} className="px-4 py-5 text-center text-slate-500">
                              {isEn ? 'No payroll or F&F TDS records in selected period.' : 'নির্বাচিত সময়কালে কোনো বেতন বা F&F TDS রেকর্ড নেই।'}
                            </td>
                          </tr>
                        ) : (
                          tdsCertSummary.ytdEmp!.months.map((m, idx) => (
                            <tr key={`${m.monthKey}-${m.source}-${idx}`} className="border-b border-slate-100 last:border-b-0">
                              <td className="px-3 py-2 font-mono-num text-slate-800">{m.monthKey}</td>
                              <td className="px-3 py-2 text-slate-600">
                                {m.source === 'settlement'
                                  ? isEn
                                    ? 'Full & Final Settlement'
                                    : 'চূড়ান্ত হিসাব (F&F)'
                                  : isEn
                                    ? 'Monthly Payroll'
                                    : 'মাসিক বেতন'}
                                {m.isSnapshotFrozen ? ' · Snapshot' : ''}
                              </td>
                              <td className="px-3 py-2 text-right font-mono-num text-slate-800">
                                {formatBDT(m.grossAmount, settings.currency)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono-num font-semibold text-teal-800">
                                {formatBDT(m.taxDeduction, settings.currency)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                          <td colSpan={2} className="px-3 py-2">
                            {isEn ? 'Total for Period' : 'সর্বমোট'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num">
                            {formatBDT(tdsCertSummary.ytdEmp?.totalGross || 0, settings.currency)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num text-teal-900">
                            {formatBDT(tdsCertSummary.ytdEmp?.totalTaxDeducted || 0, settings.currency)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {tdsCertSummary.depositedChallans.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-bold text-slate-800">
                        {isEn ? 'Treasury / NBR e-Challan Deposit References:' : 'সরকারি কোষাগারে জমাকৃত চালান বিবরণী:'}
                      </div>
                      <div className="overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full text-[11px]">
                          <thead className="bg-slate-50 text-slate-600">
                            <tr>
                              <th className="border-b border-slate-200 px-2.5 py-1.5 text-left">{isEn ? 'Month' : 'মাস'}</th>
                              <th className="border-b border-slate-200 px-2.5 py-1.5 text-left">{isEn ? 'Challan No.' : 'চালান নং'}</th>
                              <th className="border-b border-slate-200 px-2.5 py-1.5 text-left">{isEn ? 'Deposit Date' : 'জমার তারিখ'}</th>
                              <th className="border-b border-slate-200 px-2.5 py-1.5 text-left">{isEn ? 'Bank' : 'ব্যাংক'}</th>
                              <th className="border-b border-slate-200 px-2.5 py-1.5 text-right">{isEn ? 'Challan Amount' : 'মোট চালান'}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {tdsCertSummary.depositedChallans.map((tc) => (
                              <tr key={tc.id} className="border-b border-slate-100 last:border-b-0">
                                <td className="px-2.5 py-1.5 font-mono-num">{tc.monthKey}</td>
                                <td className="px-2.5 py-1.5 font-mono-num font-semibold">{tc.challanNumber || '—'}</td>
                                <td className="px-2.5 py-1.5 font-mono-num">{tc.depositDate || '—'}</td>
                                <td className="px-2.5 py-1.5">{tc.bankName || '—'}</td>
                                <td className="px-2.5 py-1.5 text-right font-mono-num">
                                  {formatBDT(tc.amount, settings.currency)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-8 pt-10 text-center text-[11px] text-slate-700">
                    <div>
                      <div className="border-t border-slate-400 pt-1.5 font-medium">
                        {isEn ? 'Accounts / Payroll Officer' : 'হিসাব / পেরোল কর্মকর্তা'}
                      </div>
                    </div>
                    <div>
                      <div className="border-t border-slate-400 pt-1.5 font-medium">
                        {isEn ? 'Authorized Signatory & Seal' : 'অনুমোদিত স্বাক্ষর ও সীল'}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
