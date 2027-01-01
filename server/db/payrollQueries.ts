import {
  calculateEmployeeSalary,
  computeRecurringTotalsForMonth,
  getMonthCalendarStats,
  getMonthKey,
  normalizeStaffCategory,
  resolveEmployeeDayRoster,
  resolveEmployeePaymentDisplay,
  round2,
  STAFF_CATEGORY_LABELS,
  type AttendanceRecord,
  type AttendanceStatus,
  type CalculatedSalaryRow,
  type Employee,
  type EmployeeLeaveBalance,
  type EmployeeLoan,
  type EmployeeRecurringItem,
  type MonthlyAdjustment,
  type MonthlyPayrollSnapshot,
  type PaymentMethodDefinition,
  type PfLedgerEntry,
  type ResolvedEmployeePayment,
  type RosterEntry,
  type SalaryArrear,
  type SalaryDisbursement,
  type ShiftDefinition,
} from '../../src/shared/payrollEngine.ts';
import {db, getCurrentDataRevision} from './connection.ts';
import {getMonthRosterEntries, listShifts} from './shiftsRoster.ts';
import {getOrCreateMonthConfig, getSettings} from './settingsAndConfig.ts';
import {getMonthDisbursements, listPaymentMethods} from './payments.ts';
import {getMonthLoanDeductionsMap, listLoans} from './loans.ts';
import {computeEmployeeLeaveBalances} from './leaves.ts';
import {listPfLedger, listRecurringItems, listSalaryArrears} from './compliance.ts';
import {
  getMonthAdjustments,
  getMonthAttendance,
  getMonthPayrollSnapshotMap,
  listEmployees,
  normalizeAllowedDepartments,
} from './workforceAndPayroll.ts';

interface ComputedMonthPayrollCacheEntry {
  cacheKey: string;
  year: number;
  month: number;
  isLocked: boolean;
  rows: CalculatedSalaryRow[];
}

const monthPayrollRowsCache = new Map<string, ComputedMonthPayrollCacheEntry>();

function getDbTotalChangesCount(): number {
  const row = db.prepare('SELECT total_changes() as totalChanges').get() as
    | {totalChanges: number}
    | undefined;
  return Number(row?.totalChanges) || 0;
}

export function computeMonthPayrollRows(monthKey: string): {
  year: number;
  month: number;
  isLocked: boolean;
  rows: CalculatedSalaryRow[];
} {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) throw new Error(`Invalid monthKey: ${monthKey}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const revision = getCurrentDataRevision().revision;
  const totalChanges = getDbTotalChangesCount();
  const cacheKey = `${monthKey}:${revision}:${totalChanges}`;
  const cached = monthPayrollRowsCache.get(monthKey);
  if (cached && cached.cacheKey === cacheKey) {
    return {
      year: cached.year,
      month: cached.month,
      isLocked: cached.isLocked,
      rows: cached.rows,
    };
  }

  const cfg = getOrCreateMonthConfig(year, month);
  const allEmployees = listEmployees();
  const shifts = listShifts();
  const monthAtt = getMonthAttendance(monthKey);
  const monthRoster = getMonthRosterEntries(monthKey);
  const monthAdj = getMonthAdjustments(monthKey);
  const monthDisb = getMonthDisbursements(monthKey);
  const monthLoanDedMap = getMonthLoanDeductionsMap(monthKey);
  const allRec = listRecurringItems();
  const allArrears = listSalaryArrears();
  const appSettings = getSettings();

  const attByEmp = new Map<string, AttendanceRecord[]>();
  for (const rec of monthAtt) {
    const list = attByEmp.get(rec.employeeId);
    if (list) list.push(rec);
    else attByEmp.set(rec.employeeId, [rec]);
  }
  const rosterByEmp = new Map<string, RosterEntry[]>();
  for (const entry of monthRoster) {
    const list = rosterByEmp.get(entry.employeeId);
    if (list) list.push(entry);
    else rosterByEmp.set(entry.employeeId, [entry]);
  }
  const adjByEmp = new Map<string, MonthlyAdjustment>();
  for (const a of monthAdj) adjByEmp.set(a.employeeId, a);

  const recByEmp = new Map<string, EmployeeRecurringItem[]>();
  for (const item of allRec) {
    const list = recByEmp.get(item.employeeId);
    if (list) list.push(item);
    else recByEmp.set(item.employeeId, [item]);
  }

  const arrearByEmp = new Map<string, number>();
  for (const a of allArrears) {
    const applies =
      (a.status === 'pending' && a.targetMonthKey <= monthKey) ||
      (a.status === 'posted' && a.targetMonthKey === monthKey);
    if (applies && a.amount > 0) {
      arrearByEmp.set(a.employeeId, round2((arrearByEmp.get(a.employeeId) || 0) + a.amount));
    }
  }

  const activityEmpIds = new Set<string>([
    ...attByEmp.keys(),
    ...adjByEmp.keys(),
    ...monthDisb.map((d) => d.employeeId),
    ...monthLoanDedMap.keys(),
  ]);

  const includedEmployees = allEmployees.filter(
    (e) => e.status === 'Active' || activityEmpIds.has(e.employeeId)
  );

  const rows = includedEmployees.map((emp, idx) => {
    const recTotals = computeRecurringTotalsForMonth(
      recByEmp.get(emp.employeeId) || [],
      emp,
      monthKey
    );
    return calculateEmployeeSalary(
      idx + 1,
      emp,
      cfg,
      attByEmp.get(emp.employeeId) || [],
      adjByEmp.get(emp.employeeId),
      {
        rosterEntries: rosterByEmp.get(emp.employeeId) || [],
        shifts,
        loanDeduction: monthLoanDedMap.get(emp.employeeId) || 0,
        recurringAllowance: recTotals.recurringAllowance,
        recurringDeduction: recTotals.recurringDeduction,
        arrearAmount: arrearByEmp.get(emp.employeeId) || 0,
        taxConfig: appSettings.taxConfig,
        pfConfig: appSettings.pfConfig,
        latePolicyConfig: appSettings.latePolicyConfig,
      }
    );
  });

  if (monthPayrollRowsCache.size >= 4 && !monthPayrollRowsCache.has(monthKey)) {
    const oldestKey = monthPayrollRowsCache.keys().next().value;
    if (oldestKey) monthPayrollRowsCache.delete(oldestKey);
  }
  const postTotalChanges = getDbTotalChangesCount();
  monthPayrollRowsCache.set(monthKey, {
    cacheKey: `${monthKey}:${revision}:${postTotalChanges}`,
    year,
    month,
    isLocked: Boolean(cfg.isLocked),
    rows,
  });

  return {year, month, isLocked: Boolean(cfg.isLocked), rows};
}

export interface SalarySheetTotals {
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

const EMPTY_SALARY_TOTALS: SalarySheetTotals = {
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

export interface ListSalaryPagedParams {
  monthKey: string;
  page?: number;
  pageSize?: number | 'all';
  search?: string;
  department?: string;
  section?: string;
  designation?: string;
  category?: string;
  shift?: string;
  condition?: string;
  allowedDepartments?: Set<string> | null;
}

export interface ListSalaryPagedResult {
  rows: CalculatedSalaryRow[];
  totals: SalarySheetTotals;
  total: number;
  overallTotal: number;
  page: number;
  pageSize: number | 'all';
  totalPages: number;
  departments: string[];
  sections: string[];
  designations: string[];
  isLocked: boolean;
}

export function getScopedMonthSalaryRows(
  monthKey: string,
  allowedDepartments?: Set<string> | null
): {
  year: number;
  month: number;
  isLocked: boolean;
  scopedRows: CalculatedSalaryRow[];
  departments: string[];
  sections: string[];
  designations: string[];
} {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) throw new Error(`Invalid monthKey: ${monthKey}`);
  const year = Number(match[1]);
  const month = Number(match[2]);

  const allowedDepts = normalizeAllowedDepartments(allowedDepartments);
  const cfg = getOrCreateMonthConfig(year, month);
  if (allowedDepts && allowedDepts.size === 0) {
    return {
      year,
      month,
      isLocked: Boolean(cfg.isLocked),
      scopedRows: [],
      departments: [],
      sections: [],
      designations: [],
    };
  }

  let sourceRows: CalculatedSalaryRow[];
  if (cfg.isLocked) {
    const snapshots = getMonthPayrollSnapshotMap(monthKey);
    if (snapshots.size > 0) {
      sourceRows = Array.from(snapshots.values())
        .map((s) => s.snapshot)
        .sort((a, b) => a.serial - b.serial);
    } else {
      sourceRows = computeMonthPayrollRows(monthKey).rows;
    }
  } else {
    sourceRows = computeMonthPayrollRows(monthKey).rows;
  }

  const scopedRows = allowedDepts
    ? sourceRows.filter((r) => allowedDepts.has(r.employee.department.trim().toLowerCase()))
    : sourceRows;

  const deptSet = new Set<string>();
  const sectionSet = new Set<string>();
  const designationSet = new Set<string>();
  for (const r of scopedRows) {
    const dept = r.employee.department?.trim();
    if (dept) deptSet.add(dept);
    const sec = r.employee.section?.trim();
    if (sec) sectionSet.add(sec);
    const desig = r.employee.designation?.trim();
    if (desig) designationSet.add(desig);
  }

  return {
    year,
    month,
    isLocked: Boolean(cfg.isLocked),
    scopedRows,
    departments: Array.from(deptSet),
    sections: Array.from(sectionSet).sort((a, b) => a.localeCompare(b)),
    designations: Array.from(designationSet).sort((a, b) => a.localeCompare(b)),
  };
}

function filterSalaryRowsByCriteria(
  scopedRows: CalculatedSalaryRow[],
  monthKey: string,
  params: {
    search?: string;
    department?: string;
    section?: string;
    designation?: string;
    category?: string;
    shift?: string;
  },
  extraPredicate?: (r: CalculatedSalaryRow) => boolean
): CalculatedSalaryRow[] {
  const departmentFilter = String(params.department || 'ALL').trim().toLowerCase();
  const sectionFilter = String(params.section || 'ALL').trim().toLowerCase();
  const designationFilter = String(params.designation || 'ALL').trim().toLowerCase();
  const categoryFilter = String(params.category || 'ALL').trim().toLowerCase();
  const shiftFilter = String(params.shift || 'ALL').trim();
  const q = String(params.search || '').trim().toLowerCase();

  let rosterShiftMap: Map<string, Set<number>> | null = null;
  if (shiftFilter && shiftFilter !== 'ALL') {
    rosterShiftMap = new Map<string, Set<number>>();
    for (const re of getMonthRosterEntries(monthKey)) {
      if (!re.isWeeklyOff && re.shiftId != null) {
        let set = rosterShiftMap.get(re.employeeId);
        if (!set) {
          set = new Set<number>();
          rosterShiftMap.set(re.employeeId, set);
        }
        set.add(re.shiftId);
      }
    }
  }

  return scopedRows.filter((r) => {
    const emp = r.employee;
    if (
      departmentFilter &&
      departmentFilter !== 'all' &&
      emp.department.trim().toLowerCase() !== departmentFilter
    ) {
      return false;
    }
    if (
      sectionFilter &&
      sectionFilter !== 'all' &&
      (emp.section || '').trim().toLowerCase() !== sectionFilter
    ) {
      return false;
    }
    if (
      designationFilter &&
      designationFilter !== 'all' &&
      emp.designation.trim().toLowerCase() !== designationFilter
    ) {
      return false;
    }
    const empCat = normalizeStaffCategory(emp.staffCategory);
    if (
      (categoryFilter === 'worker' || categoryFilter === 'staff' || categoryFilter === 'officer') &&
      empCat !== categoryFilter
    ) {
      return false;
    }
    if (shiftFilter === 'UNASSIGNED') {
      const hasRoster = (rosterShiftMap?.get(emp.employeeId)?.size || 0) > 0;
      if (emp.defaultShiftId != null || hasRoster) return false;
    } else if (shiftFilter && shiftFilter !== 'ALL') {
      const sid = Number(shiftFilter);
      const matchesDefault = emp.defaultShiftId === sid;
      const matchesRoster = rosterShiftMap?.get(emp.employeeId)?.has(sid) || false;
      if (!matchesDefault && !matchesRoster) return false;
    }
    if (q) {
      const catInfo = STAFF_CATEGORY_LABELS[empCat];
      const matchesText =
        emp.employeeId.toLowerCase().includes(q) ||
        (emp.punchCardId || '').toLowerCase().includes(q) ||
        emp.name.toLowerCase().includes(q) ||
        (emp.section || '').toLowerCase().includes(q) ||
        emp.designation.toLowerCase().includes(q) ||
        catInfo.bn.toLowerCase().includes(q) ||
        catInfo.en.toLowerCase().includes(q);
      if (!matchesText) return false;
    }
    if (extraPredicate && !extraPredicate(r)) return false;
    return true;
  });
}

export function listSalaryPaged(params: ListSalaryPagedParams): ListSalaryPagedResult {
  const rawPage = Number(params.page);
  const requestedPage = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize: number | 'all' =
    params.pageSize === 'all'
      ? 'all'
      : (() => {
          const parsed = Number(params.pageSize);
          if (!Number.isFinite(parsed) || parsed < 1) return 25;
          return Math.min(500, Math.floor(parsed));
        })();

  const {
    isLocked,
    scopedRows,
    departments,
    sections,
    designations,
  } = getScopedMonthSalaryRows(params.monthKey, params.allowedDepartments);

  if (scopedRows.length === 0) {
    return {
      rows: [],
      totals: {...EMPTY_SALARY_TOTALS},
      total: 0,
      overallTotal: 0,
      page: 1,
      pageSize,
      totalPages: 1,
      departments,
      sections,
      designations,
      isLocked,
    };
  }

  const conditionFilter = String(params.condition || 'ALL').trim().toUpperCase();
  let paymentMethods: PaymentMethodDefinition[] | null = null;
  if (conditionFilter === 'PAYMENT_CASH' || conditionFilter === 'PAYMENT_DIGITAL') {
    paymentMethods = listPaymentMethods();
  }
  let disbByEmpId: Map<string, SalaryDisbursement> | null = null;
  if (
    conditionFilter === 'STATUS_PAID' ||
    conditionFilter === 'STATUS_PARTIAL' ||
    conditionFilter === 'STATUS_UNPAID'
  ) {
    disbByEmpId = new Map<string, SalaryDisbursement>();
    for (const d of getMonthDisbursements(params.monthKey)) {
      disbByEmpId.set(d.employeeId, d);
    }
  }

  const filtered = filterSalaryRowsByCriteria(scopedRows, params.monthKey, params, (r) => {
    if (conditionFilter === 'STATUS_PAID' && disbByEmpId) {
      const d = disbByEmpId.get(r.employee.employeeId);
      if (d?.status !== 'paid') return false;
      const paidAmt = (d.paidAmount ?? 0) > 0 ? d.paidAmount : r.netSalary;
      return paidAmt >= r.netSalary - 0.01;
    }
    if (conditionFilter === 'STATUS_PARTIAL' && disbByEmpId) {
      const d = disbByEmpId.get(r.employee.employeeId);
      if (d?.status !== 'paid') return false;
      const paidAmt = (d.paidAmount ?? 0) > 0 ? d.paidAmount : r.netSalary;
      return paidAmt > 0.01 && paidAmt < r.netSalary - 0.01;
    }
    if (conditionFilter === 'STATUS_UNPAID' && disbByEmpId) {
      return disbByEmpId.get(r.employee.employeeId)?.status !== 'paid';
    }
    if (conditionFilter === 'HAS_OT') return r.totalOtAmount > 0;
    if (conditionFilter === 'HAS_BONUS') {
      return r.totalBonus > 0 || (r.recurringAllowance || 0) > 0 || (r.arrearAmount || 0) > 0;
    }
    if (conditionFilter === 'HAS_DEDUCTION') return r.totalDeduction > 0;
    if (conditionFilter === 'FULL_ATTENDANCE') return r.absentDays === 0 && r.halfDays === 0;
    if (conditionFilter === 'PAYMENT_CASH' && paymentMethods) {
      return resolveEmployeePaymentDisplay(r.employee, paymentMethods).category === 'cash';
    }
    if (conditionFilter === 'PAYMENT_DIGITAL' && paymentMethods) {
      return resolveEmployeePaymentDisplay(r.employee, paymentMethods).category !== 'cash';
    }
    return true;
  });

  const acc: SalarySheetTotals = {...EMPTY_SALARY_TOTALS};
  for (const r of filtered) {
    acc.basic += r.employee.basicSalary;
    acc.houseRent += r.employee.houseRent;
    acc.medical += r.employee.medicalAllowance;
    acc.transport += r.employee.transportAllowance;
    acc.otherAllow += r.employee.otherAllowance;
    acc.gross += r.grossSalary;
    acc.presentDays += r.presentDays;
    acc.absentDays += r.absentDays;
    acc.halfDays += r.halfDays;
    acc.weeklyHolidayDays += r.weeklyHolidayDays;
    acc.paidLeaveDays += r.paidLeaveDays;
    acc.publicHolidayDays += r.publicHolidayDays;
    acc.regOtHours += r.totalRegularOtHours;
    acc.regOtAmount += r.regularOtAmount;
    acc.holOtHours += r.totalHolidayOtHours;
    acc.holOtAmount += r.holidayOtAmount;
    acc.attBonus += r.attendanceBonus;
    acc.festBonus += r.festivalBonus;
    acc.prodBonus += r.productionBonus;
    acc.nightAllow += r.nightAllowance;
    acc.otherBonus += r.otherBonus;
    acc.totalBonus += r.totalBonus;
    acc.recAllow += r.recurringAllowance || 0;
    acc.arrearAmt += r.arrearAmount || 0;
    acc.attDed += r.attendanceDeduction;
    acc.lateDed += r.latePenaltyAmount || 0;
    acc.otherDed += r.otherDeduction;
    acc.recDed += r.recurringDeduction || 0;
    acc.loanDed += r.loanDeduction || 0;
    acc.taxDed += r.taxDeduction || 0;
    acc.pfDed += r.pfEmployeeDeduction || 0;
    acc.totalDed += r.totalDeduction;
    acc.net += r.netSalary;
    acc.deficitTotal += r.deficitAmount || 0;
    if ((r.deficitAmount || 0) > 0) acc.deficitCount += 1;
    if ((r.preJoiningDays || 0) > 0) acc.preJoinCount += 1;
  }

  const totals: SalarySheetTotals = {
    basic: round2(acc.basic),
    houseRent: round2(acc.houseRent),
    medical: round2(acc.medical),
    transport: round2(acc.transport),
    otherAllow: round2(acc.otherAllow),
    gross: round2(acc.gross),
    presentDays: round2(acc.presentDays),
    absentDays: round2(acc.absentDays),
    halfDays: round2(acc.halfDays),
    weeklyHolidayDays: round2(acc.weeklyHolidayDays),
    paidLeaveDays: round2(acc.paidLeaveDays),
    publicHolidayDays: round2(acc.publicHolidayDays),
    regOtHours: round2(acc.regOtHours),
    regOtAmount: round2(acc.regOtAmount),
    holOtHours: round2(acc.holOtHours),
    holOtAmount: round2(acc.holOtAmount),
    attBonus: round2(acc.attBonus),
    festBonus: round2(acc.festBonus),
    prodBonus: round2(acc.prodBonus),
    nightAllow: round2(acc.nightAllow),
    otherBonus: round2(acc.otherBonus),
    totalBonus: round2(acc.totalBonus),
    recAllow: round2(acc.recAllow),
    arrearAmt: round2(acc.arrearAmt),
    attDed: round2(acc.attDed),
    lateDed: round2(acc.lateDed),
    otherDed: round2(acc.otherDed),
    recDed: round2(acc.recDed),
    loanDed: round2(acc.loanDed),
    taxDed: round2(acc.taxDed),
    pfDed: round2(acc.pfDed),
    totalDed: round2(acc.totalDed),
    net: round2(acc.net),
    deficitTotal: round2(acc.deficitTotal),
    deficitCount: acc.deficitCount,
    preJoinCount: acc.preJoinCount,
  };

  const total = filtered.length;
  const overallTotal = scopedRows.length;

  if (pageSize === 'all') {
    return {
      rows: filtered,
      totals,
      total,
      overallTotal,
      page: 1,
      pageSize: 'all',
      totalPages: 1,
      departments,
      sections,
      designations,
      isLocked,
    };
  }

  const totalPages = total === 0 ? 1 : Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(requestedPage, totalPages);
  const offset = (safePage - 1) * pageSize;

  return {
    rows: filtered.slice(offset, offset + pageSize),
    totals,
    total,
    overallTotal,
    page: safePage,
    pageSize,
    totalPages,
    departments,
    sections,
    designations,
    isLocked,
  };
}

export interface OtTotals {
  dailyRegularOtHours: number;
  extraRegularOtHours: number;
  totalRegularOtHours: number;
  regularOtAmount: number;
  dailyHolidayOtHours: number;
  extraHolidayOtHours: number;
  totalHolidayOtHours: number;
  holidayOtAmount: number;
  totalOtAmount: number;
}

export interface ListOtPagedResult {
  rows: CalculatedSalaryRow[];
  adjustments: MonthlyAdjustment[];
  totals: OtTotals;
  doubleOtRiskEmployeeIds: string[];
  total: number;
  overallTotal: number;
  page: number;
  pageSize: number | 'all';
  totalPages: number;
  departments: string[];
  sections: string[];
  designations: string[];
  isLocked: boolean;
}

export function listOtPaged(params: ListSalaryPagedParams): ListOtPagedResult {
  const rawPage = Number(params.page);
  const requestedPage = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize: number | 'all' =
    params.pageSize === 'all'
      ? 'all'
      : (() => {
          const parsed = Number(params.pageSize);
          if (!Number.isFinite(parsed) || parsed < 1) return 25;
          return Math.min(500, Math.floor(parsed));
        })();

  const {isLocked, scopedRows, departments, sections, designations} = getScopedMonthSalaryRows(
    params.monthKey,
    params.allowedDepartments
  );

  const emptyTotals: OtTotals = {
    dailyRegularOtHours: 0,
    extraRegularOtHours: 0,
    totalRegularOtHours: 0,
    regularOtAmount: 0,
    dailyHolidayOtHours: 0,
    extraHolidayOtHours: 0,
    totalHolidayOtHours: 0,
    holidayOtAmount: 0,
    totalOtAmount: 0,
  };

  if (scopedRows.length === 0) {
    return {
      rows: [],
      adjustments: [],
      totals: emptyTotals,
      doubleOtRiskEmployeeIds: [],
      total: 0,
      overallTotal: 0,
      page: 1,
      pageSize,
      totalPages: 1,
      departments,
      sections,
      designations,
      isLocked,
    };
  }

  const doubleOtRiskEmployeeIds = scopedRows
    .filter((r) => r.hasDoubleOtRisk)
    .map((r) => r.employee.employeeId);

  const conditionFilter = String(params.condition || 'ALL').trim().toUpperCase();
  const filtered = filterSalaryRowsByCriteria(scopedRows, params.monthKey, params, (r) => {
    if (conditionFilter === 'HAS_ANY_OT') {
      return r.totalRegularOtHours > 0 || r.totalHolidayOtHours > 0;
    }
    if (conditionFilter === 'HAS_REGULAR_OT') return r.totalRegularOtHours > 0;
    if (conditionFilter === 'HAS_HOLIDAY_OT') return r.totalHolidayOtHours > 0;
    if (conditionFilter === 'DOUBLE_OT_RISK') return r.hasDoubleOtRisk;
    if (conditionFilter === 'NO_OT') {
      return r.totalRegularOtHours === 0 && r.totalHolidayOtHours === 0;
    }
    return true;
  });

  const acc = {...emptyTotals};
  for (const r of filtered) {
    acc.dailyRegularOtHours += r.dailyRegularOtHours;
    acc.extraRegularOtHours += r.extraRegularOtHours;
    acc.totalRegularOtHours += r.totalRegularOtHours;
    acc.regularOtAmount += r.regularOtAmount;
    acc.dailyHolidayOtHours += r.dailyHolidayOtHours;
    acc.extraHolidayOtHours += r.extraHolidayOtHours;
    acc.totalHolidayOtHours += r.totalHolidayOtHours;
    acc.holidayOtAmount += r.holidayOtAmount;
    acc.totalOtAmount += r.totalOtAmount;
  }
  const totals: OtTotals = {
    dailyRegularOtHours: round2(acc.dailyRegularOtHours),
    extraRegularOtHours: round2(acc.extraRegularOtHours),
    totalRegularOtHours: round2(acc.totalRegularOtHours),
    regularOtAmount: round2(acc.regularOtAmount),
    dailyHolidayOtHours: round2(acc.dailyHolidayOtHours),
    extraHolidayOtHours: round2(acc.extraHolidayOtHours),
    totalHolidayOtHours: round2(acc.totalHolidayOtHours),
    holidayOtAmount: round2(acc.holidayOtAmount),
    totalOtAmount: round2(acc.totalOtAmount),
  };

  const total = filtered.length;
  const overallTotal = scopedRows.length;
  const totalPages = pageSize === 'all' || total === 0 ? 1 : Math.max(1, Math.ceil(total / pageSize));
  const safePage = pageSize === 'all' ? 1 : Math.min(requestedPage, totalPages);
  const pageRows =
    pageSize === 'all'
      ? filtered
      : filtered.slice((safePage - 1) * pageSize, (safePage - 1) * pageSize + pageSize);

  const pageEmpIds = new Set(pageRows.map((r) => r.employee.employeeId));
  const adjustments = getMonthAdjustments(params.monthKey).filter((a) =>
    pageEmpIds.has(a.employeeId)
  );

  return {
    rows: pageRows,
    adjustments,
    totals,
    doubleOtRiskEmployeeIds,
    total,
    overallTotal,
    page: safePage,
    pageSize,
    totalPages,
    departments,
    sections,
    designations,
    isLocked,
  };
}

export interface BonusTotals {
  basicSalary: number;
  grossSalary: number;
  attendanceBonus: number;
  festivalBonus: number;
  productionBonus: number;
  nightAllowance: number;
  otherBonus: number;
  totalBonus: number;
  otherDeduction: number;
  netSalary: number;
}

export interface ListBonusPagedResult {
  rows: CalculatedSalaryRow[];
  adjustments: MonthlyAdjustment[];
  totals: BonusTotals;
  total: number;
  overallTotal: number;
  page: number;
  pageSize: number | 'all';
  totalPages: number;
  departments: string[];
  sections: string[];
  designations: string[];
  isLocked: boolean;
}

export function listBonusPaged(params: ListSalaryPagedParams): ListBonusPagedResult {
  const rawPage = Number(params.page);
  const requestedPage = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize: number | 'all' =
    params.pageSize === 'all'
      ? 'all'
      : (() => {
          const parsed = Number(params.pageSize);
          if (!Number.isFinite(parsed) || parsed < 1) return 25;
          return Math.min(500, Math.floor(parsed));
        })();

  const {isLocked, scopedRows, departments, sections, designations} = getScopedMonthSalaryRows(
    params.monthKey,
    params.allowedDepartments
  );

  const emptyTotals: BonusTotals = {
    basicSalary: 0,
    grossSalary: 0,
    attendanceBonus: 0,
    festivalBonus: 0,
    productionBonus: 0,
    nightAllowance: 0,
    otherBonus: 0,
    totalBonus: 0,
    otherDeduction: 0,
    netSalary: 0,
  };

  if (scopedRows.length === 0) {
    return {
      rows: [],
      adjustments: [],
      totals: emptyTotals,
      total: 0,
      overallTotal: 0,
      page: 1,
      pageSize,
      totalPages: 1,
      departments,
      sections,
      designations,
      isLocked,
    };
  }

  const conditionFilter = String(params.condition || 'ALL').trim().toUpperCase();
  const filtered = filterSalaryRowsByCriteria(scopedRows, params.monthKey, params, (r) => {
    if (conditionFilter === 'HAS_ATT_BONUS') return r.attendanceBonus > 0;
    if (conditionFilter === 'ATT_BONUS_MISSED') return r.attendanceBonus === 0;
    if (conditionFilter === 'HAS_EXTRA_BONUS') {
      return r.festivalBonus > 0 || r.productionBonus > 0 || r.otherBonus > 0;
    }
    if (conditionFilter === 'HAS_NIGHT_ALLOWANCE') return r.nightAllowance > 0;
    if (conditionFilter === 'HAS_DEDUCTION') return r.otherDeduction > 0;
    if (conditionFilter === 'NO_BONUS') return r.totalBonus === 0;
    return true;
  });

  const acc = {...emptyTotals};
  for (const r of filtered) {
    acc.basicSalary += r.employee.basicSalary;
    acc.grossSalary += r.grossSalary;
    acc.attendanceBonus += r.attendanceBonus;
    acc.festivalBonus += r.festivalBonus;
    acc.productionBonus += r.productionBonus;
    acc.nightAllowance += r.nightAllowance;
    acc.otherBonus += r.otherBonus;
    acc.totalBonus += r.totalBonus;
    acc.otherDeduction += r.otherDeduction;
    acc.netSalary += r.netSalary;
  }
  const totals: BonusTotals = {
    basicSalary: round2(acc.basicSalary),
    grossSalary: round2(acc.grossSalary),
    attendanceBonus: round2(acc.attendanceBonus),
    festivalBonus: round2(acc.festivalBonus),
    productionBonus: round2(acc.productionBonus),
    nightAllowance: round2(acc.nightAllowance),
    otherBonus: round2(acc.otherBonus),
    totalBonus: round2(acc.totalBonus),
    otherDeduction: round2(acc.otherDeduction),
    netSalary: round2(acc.netSalary),
  };

  const total = filtered.length;
  const overallTotal = scopedRows.length;
  const totalPages = pageSize === 'all' || total === 0 ? 1 : Math.max(1, Math.ceil(total / pageSize));
  const safePage = pageSize === 'all' ? 1 : Math.min(requestedPage, totalPages);
  const pageRows =
    pageSize === 'all'
      ? filtered
      : filtered.slice((safePage - 1) * pageSize, (safePage - 1) * pageSize + pageSize);

  const pageEmpIds = new Set(pageRows.map((r) => r.employee.employeeId));
  const adjustments = getMonthAdjustments(params.monthKey).filter((a) =>
    pageEmpIds.has(a.employeeId)
  );

  return {
    rows: pageRows,
    adjustments,
    totals,
    total,
    overallTotal,
    page: safePage,
    pageSize,
    totalPages,
    departments,
    sections,
    designations,
    isLocked,
  };
}

export interface DisbursementEnrichedItem {
  row: CalculatedSalaryRow;
  payment: ResolvedEmployeePayment;
  disb: SalaryDisbursement | null;
  isPaid: boolean;
  isPartial: boolean;
  isFullyPaid: boolean;
  paidAmt: number;
  dueAmt: number;
}

export interface DisbursementChannelBreakdown {
  code: string;
  count: number;
  amount: number;
  labelEn: string;
  labelBn: string;
}

export interface DisbursementSummaryData {
  totalPayable: number;
  paidAmount: number;
  paidCount: number;
  partialCount: number;
  unpaidAmount: number;
  unpaidCount: number;
  incompleteCount: number;
  byCode: DisbursementChannelBreakdown[];
}

export interface ListDisbursementsPagedParams {
  monthKey: string;
  page?: number;
  pageSize?: number | 'all';
  channel?: string;
  status?: string;
  search?: string;
  department?: string;
  section?: string;
  designation?: string;
  category?: string;
  shift?: string;
  condition?: string;
  allowedDepartments?: Set<string> | null;
}

export interface ListDisbursementsPagedResult {
  items: DisbursementEnrichedItem[];
  channelSummary: DisbursementSummaryData;
  filteredTotalNet: number;
  total: number;
  workerFilteredTotal: number;
  overallTotal: number;
  page: number;
  pageSize: number | 'all';
  totalPages: number;
  departments: string[];
  sections: string[];
  designations: string[];
  isLocked: boolean;
}

export function listDisbursementsPaged(
  params: ListDisbursementsPagedParams
): ListDisbursementsPagedResult {
  const rawPage = Number(params.page);
  const requestedPage = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize: number | 'all' =
    params.pageSize === 'all'
      ? 'all'
      : (() => {
          const parsed = Number(params.pageSize);
          if (!Number.isFinite(parsed) || parsed < 1) return 25;
          return Math.min(500, Math.floor(parsed));
        })();

  const {isLocked, scopedRows, departments, sections, designations} = getScopedMonthSalaryRows(
    params.monthKey,
    params.allowedDepartments
  );

  const emptySummary: DisbursementSummaryData = {
    totalPayable: 0,
    paidAmount: 0,
    paidCount: 0,
    partialCount: 0,
    unpaidAmount: 0,
    unpaidCount: 0,
    incompleteCount: 0,
    byCode: [],
  };

  if (scopedRows.length === 0) {
    return {
      items: [],
      channelSummary: emptySummary,
      filteredTotalNet: 0,
      total: 0,
      workerFilteredTotal: 0,
      overallTotal: 0,
      page: 1,
      pageSize,
      totalPages: 1,
      departments,
      sections,
      designations,
      isLocked,
    };
  }

  const paymentMethods = listPaymentMethods();
  const disbMap = new Map<string, SalaryDisbursement>();
  for (const d of getMonthDisbursements(params.monthKey)) {
    disbMap.set(d.employeeId, d);
  }

  const conditionFilter = String(params.condition || 'ALL').trim().toUpperCase();
  const q = String(params.search || '').trim().toLowerCase();

  const paymentByEmpId = new Map<string, ResolvedEmployeePayment>();
  for (const row of scopedRows) {
    paymentByEmpId.set(
      row.employee.employeeId,
      resolveEmployeePaymentDisplay(row.employee, paymentMethods)
    );
  }

  const workerFilteredRows = filterSalaryRowsByCriteria(
    scopedRows,
    params.monthKey,
    {
      department: params.department,
      section: params.section,
      designation: params.designation,
      category: params.category,
      shift: params.shift,
    },
    (r) => {
      const payment = paymentByEmpId.get(r.employee.employeeId)!;
      if (conditionFilter === 'BANK_ONLY' && payment.category !== 'bank') return false;
      if (conditionFilter === 'MFS_ONLY' && payment.category !== 'mfs') return false;
      if (conditionFilter === 'CASH_ONLY' && payment.category !== 'cash') return false;
      if (conditionFilter === 'MISSING_ACC' && payment.isComplete) return false;
      if (q) {
        const emp = r.employee;
        const empCat = normalizeStaffCategory(emp.staffCategory);
        const catInfo = STAFF_CATEGORY_LABELS[empCat];
        const matches =
          emp.employeeId.toLowerCase().includes(q) ||
          (emp.punchCardId || '').toLowerCase().includes(q) ||
          emp.name.toLowerCase().includes(q) ||
          emp.department.toLowerCase().includes(q) ||
          (emp.section || '').toLowerCase().includes(q) ||
          emp.designation.toLowerCase().includes(q) ||
          catInfo.bn.toLowerCase().includes(q) ||
          catInfo.en.toLowerCase().includes(q) ||
          (payment.accountNumber || '').toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    }
  );

  const byCodeMap = new Map<string, DisbursementChannelBreakdown>();
  let totalPayable = 0;
  let paidAmount = 0;
  let paidCount = 0;
  let partialCount = 0;
  let unpaidAmount = 0;
  let unpaidCount = 0;
  let incompleteCount = 0;

  const enrichedRows: DisbursementEnrichedItem[] = workerFilteredRows.map((row) => {
    const payment = paymentByEmpId.get(row.employee.employeeId)!;
    const disb = disbMap.get(row.employee.employeeId) || null;
    const hasPaidStatus = disb?.status === 'paid';
    const paidAmt = hasPaidStatus
      ? round2((disb?.paidAmount ?? 0) > 0 ? disb!.paidAmount : row.netSalary)
      : 0;
    const dueAmt = round2(Math.max(0, row.netSalary - paidAmt));
    const isPaid = hasPaidStatus && paidAmt > 0.01;
    const isPartial = isPaid && dueAmt > 0.01;
    const isFullyPaid = isPaid && dueAmt <= 0.01;

    totalPayable = round2(totalPayable + row.netSalary);
    if (isPaid) {
      paidCount += 1;
      if (isPartial) partialCount += 1;
      paidAmount = round2(paidAmount + paidAmt);
      unpaidAmount = round2(unpaidAmount + dueAmt);
    } else {
      unpaidCount += 1;
      unpaidAmount = round2(unpaidAmount + row.netSalary);
    }
    if (!payment.isComplete) incompleteCount += 1;

    const cur = byCodeMap.get(payment.methodCode) || {
      code: payment.methodCode,
      count: 0,
      amount: 0,
      labelEn: payment.labelEn,
      labelBn: payment.labelBn,
    };
    cur.count += 1;
    cur.amount = round2(cur.amount + row.netSalary);
    byCodeMap.set(payment.methodCode, cur);

    return {row, payment, disb, isPaid, isPartial, isFullyPaid, paidAmt, dueAmt};
  });

  const channelFilter = String(params.channel || 'ALL').trim();
  const statusFilter = String(params.status || 'ALL').trim().toLowerCase();

  const filtered = enrichedRows.filter((item) => {
    if (channelFilter === 'MFS') {
      if (!item.payment.isMfs) return false;
    } else if (channelFilter && channelFilter !== 'ALL') {
      if (item.payment.methodCode !== channelFilter) return false;
    }
    if (statusFilter === 'paid' && !item.isFullyPaid) return false;
    if (statusFilter === 'partial' && !item.isPartial) return false;
    if (statusFilter === 'unpaid' && item.isPaid) return false;
    return true;
  });

  const total = filtered.length;
  const workerFilteredTotal = enrichedRows.length;
  const overallTotal = scopedRows.length;
  const filteredTotalNet = round2(filtered.reduce((sum, item) => sum + item.row.netSalary, 0));
  const totalPages = pageSize === 'all' || total === 0 ? 1 : Math.max(1, Math.ceil(total / pageSize));
  const safePage = pageSize === 'all' ? 1 : Math.min(requestedPage, totalPages);
  const pageItems =
    pageSize === 'all'
      ? filtered
      : filtered.slice((safePage - 1) * pageSize, (safePage - 1) * pageSize + pageSize);

  return {
    items: pageItems,
    channelSummary: {
      totalPayable,
      paidAmount,
      paidCount,
      partialCount,
      unpaidAmount,
      unpaidCount,
      incompleteCount,
      byCode: Array.from(byCodeMap.values()),
    },
    filteredTotalNet,
    total,
    workerFilteredTotal,
    overallTotal,
    page: safePage,
    pageSize,
    totalPages,
    departments,
    sections,
    designations,
    isLocked,
  };
}

