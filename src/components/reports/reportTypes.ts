import {ENGLISH_WEEKDAYS} from '../../shared/formatters';
import {
  getDaysInMonth,
  type AppSettings,
  type AttendanceReportResponse,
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
  type PaymentMethodDefinition,
  type PfLedgerEntry,
  type ResolvedEmployeePayment,
  type SalaryArrear,
  type SalaryDisbursement,
  type SalaryGrade,
  type ShiftDefinition,
  type StaffCategory,
  type TdsChallan,
  type TdsYtdEmployeeSummary,
  type UserRole,
} from '../../shared/payrollEngine';

export type ReportTab =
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

export type GroupingMode = 'section' | 'shift' | 'grade';
export type PaymentFilter = 'ALL' | 'Bank' | 'MFS' | 'bKash' | 'Nagad' | 'Rocket' | 'Cash';
export type ComplianceFilter = 'ALL' | 'ISSUES' | 'ABSENT_OT' | 'NOMINEE';
export type PfReportFilter = 'ALL' | 'ENROLLED' | 'WITH_BALANCE';
export type TdsFilter = 'ALL' | 'TAXABLE' | 'EXEMPT_OR_NO_TIN';
export type DocAuditFilter = 'ALL' | 'INCOMPLETE' | 'NO_FILES' | 'READY';
export type ContractFilter = 'ALL_TRACKED' | 'PROBATION' | 'EXPIRING_SOON' | 'ALL_ACTIVE';
export type DisbReconFilter = 'ALL' | 'PAID' | 'UNPAID';
export type OrgGroupMode = 'location' | 'manager';
export type RecArrMode = 'recurring' | 'arrears';
export type TurnoverMode = 'by-dept' | 'by-month';
export type OtAuditFilter = 'ALL' | 'INELIGIBLE_WITH_OT' | 'NIGHT_OR_LATE' | 'OT_LOGGED';
export type AttendanceReportMode = 'month' | 'custom' | 'single';
export type SingleDayStatusFilter = 'ALL' | 'P' | 'A' | 'H' | 'LEAVE' | 'LATE';
export type ColFormat = 'text' | 'count' | 'hours' | 'money' | 'signed-money';

export interface ReportColumn {
  label: string;
  format: ColFormat;
}

export interface ReportTableDataset {
  title: string;
  sheetName: string;
  columns: ReportColumn[];
  rows: (string | number)[][];
  totalsRow?: (string | number)[];
  rowEmployeeIds?: string[];
  idColIndex?: number;
  nameColIndex?: number;
}

export interface ReportsViewProps {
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

export interface HistoryRow extends CalculatedSalaryRow {
  monthKey: string;
  year: number;
  month: number;
  isLocked: boolean;
  isSnapshotFrozen?: boolean;
}

export interface ComplianceInspection {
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

export function getLocalizedWeekday(ymd: string | undefined, fallbackBn?: string, isEn = false): string {
  if (!isEn) return fallbackBn || '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((ymd || '').trim());
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return ENGLISH_WEEKDAYS[d.getDay()] || '';
}

export function toYmdLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function buildMonthDateBounds(year: number, month: number): {firstDay: string; lastDay: string} {
  const mm = String(month).padStart(2, '0');
  const days = getDaysInMonth(year, month);
  return {
    firstDay: `${year}-${mm}-01`,
    lastDay: `${year}-${mm}-${String(days).padStart(2, '0')}`,
  };
}

export function getDefaultSingleDateForMonth(year: number, month: number): string {
  const now = new Date();
  if (now.getFullYear() === year && now.getMonth() + 1 === month) {
    return toYmdLocal(now);
  }
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

export function diffDaysInclusive(startYmd: string, endYmd: string): number | null {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startYmd);
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endYmd);
  if (!m1 || !m2) return null;
  const u1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const u2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.floor((u2 - u1) / 86_400_000) + 1;
}

export interface DeptSummaryRow {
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

export interface CategorySummaryRow {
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

export interface GroupedCostingRow {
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

export interface TopSheetTotals {
  workers: number;
  basic: number;
  gross: number;
  regOtHours: number;
  holOtHours: number;
  regOtAmt: number;
  holOtAmt: number;
  otAmt: number;
  bonus: number;
  deduction: number;
  net: number;
}

export interface SingleDaySummary {
  present: number;
  absent: number;
  half: number;
  leaveOrHoliday: number;
  late: number;
  totalLateMinutes: number;
  night: number;
  totalOtHours: number;
}

export interface PfLedgerAgg {
  empShare: number;
  erShare: number;
  profit: number;
  payouts: number;
  entries: number;
}

export interface ReportDatasetContext {
  settings: AppSettings;
  monthConfig: MonthConfig;
  isEn: boolean;
  employees: Employee[];
  filteredEmployees: Employee[];
  filteredSalaryRows: CalculatedSalaryRow[];
  filteredBankMfsRows: Array<{row: CalculatedSalaryRow; payment: ResolvedEmployeePayment}>;
  paymentMethods: PaymentMethodDefinition[];
  paymentMethodById: Map<number, PaymentMethodDefinition>;
  disbursementByEmpId: Map<string, SalaryDisbursement>;
  docSummaryByEmpId: Map<string, {totalCount: number; docTypes: Set<EmployeeDocumentType>}>;
  employeeById: Map<string, Employee>;
  salaryRowByEmpId: Map<string, CalculatedSalaryRow>;
  shiftById: Map<number, ShiftDefinition>;
  gradeById: Map<number, SalaryGrade>;
  pfLedgerAggByEmpId: Map<string, PfLedgerAgg>;
  categoryData: CategorySummaryRow[];
  deptData: DeptSummaryRow[];
  groupingMode: GroupingMode;
  groupedCostingData: GroupedCostingRow[];
  topSheetTotals: TopSheetTotals;
  attendanceMode: AttendanceReportMode;
  attendanceReportData: AttendanceReportResponse | null;
  attendanceSingleDate: string;
  attendanceStartDate: string;
  attendanceEndDate: string;
  filteredSingleDayRows: AttendanceReportResponse['singleDayRows'];
  filteredCustomAttendanceRows: AttendanceReportResponse['rangeRows'];
  singleDaySummary: SingleDaySummary;
  filteredCompliance: ComplianceInspection[];
  multiMonthRows: MultiMonthPayrollSummaryItem[];
  historyEmpId: string;
  historyRows: HistoryRow[];
  filteredLeaveRequests: LeaveRequest[];
  filteredLoans: EmployeeLoan[];
  loans: EmployeeLoan[];
  filteredIncrements: EmployeeIncrementRecord[];
  filteredSettlements: EmployeeSettlement[];
  settlements: EmployeeSettlement[];
  filteredRecurringItems: EmployeeRecurringItem[];
  filteredSalaryArrears: SalaryArrear[];
  pfReportFilter: PfReportFilter;
  tdsFilter: TdsFilter;
  tdsViewMode: 'monthly' | 'ytd';
  tdsYtdData: {
    fromMonth: string;
    toMonth: string;
    monthsIncluded: string[];
    employees: TdsYtdEmployeeSummary[];
    challans: TdsChallan[];
  } | null;
  tdsFromMonth: string;
  tdsToMonth: string;
  docAuditFilter: DocAuditFilter;
  contractFilter: ContractFilter;
  disbReconFilter: DisbReconFilter;
  orgGroupMode: OrgGroupMode;
  recArrMode: RecArrMode;
  turnoverMode: TurnoverMode;
  otAuditFilter: OtAuditFilter;
  matchesEmpFilters: (empId: string, name: string, department: string) => boolean;
}
