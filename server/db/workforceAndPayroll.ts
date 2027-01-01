import fs from 'node:fs';
import {
  calculateEmployeeSalary,
  computeRecurringTotalsForMonth,
  getDaysInMonth,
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
import {db, bumpDataRevision, getCurrentDataRevision} from './connection.ts';
import {addAuditLog} from './logsAndAudit.ts';
import {
  listShifts,
  getMonthRosterEntries,
  parseDefaultOffDays,
  syncRosterToAttendanceAndNightAllowance,
} from './shiftsRoster.ts';
import {getSettings, refreshMonthHashIfUnlocked, getOrCreateMonthConfig} from './settingsAndConfig.ts';
import {getMonthDisbursements, listPaymentMethods} from './payments.ts';
import {getMonthLoanDeductionsMap, listLoans} from './loans.ts';
import {computeEmployeeLeaveBalances} from './leaves.ts';
import {listPfLedger, listRecurringItems, listSalaryArrears} from './compliance.ts';
import {resolveConfinedDocumentPath} from './documents.ts';

export function normalizeAllowedDepartments(
  allowedDepartments?: Set<string> | null
): Set<string> | null {
  if (!allowedDepartments) return null;
  const normalized = new Set<string>();
  for (const dept of allowedDepartments) {
    const trimmed = String(dept || '').trim().toLowerCase();
    if (trimmed) normalized.add(trimmed);
  }
  return normalized;
}

function mapEmployeeRow(row: Record<string, unknown>): Employee {
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId),
    name: String(row.name),
    guardianName: String(row.guardianName || ''),
    mobile: String(row.mobile || ''),
    nidNumber: String(row.nidNumber || ''),
    presentAddress: String(row.presentAddress || ''),
    permanentAddress: String(row.permanentAddress || ''),
    staffCategory: normalizeStaffCategory(row.staffCategory),
    salaryGradeId: row.salaryGradeId != null ? Number(row.salaryGradeId) : null,
    defaultShiftId: row.defaultShiftId != null ? Number(row.defaultShiftId) : null,
    defaultOffDays: parseDefaultOffDays(row.defaultOffDays),
    department: String(row.department),
    designation: String(row.designation),
    section: String(row.section || ''),
    joiningDate: String(row.joiningDate),
    basicSalary: Number(row.basicSalary) || 0,
    houseRent: Number(row.houseRent) || 0,
    medicalAllowance: Number(row.medicalAllowance) || 0,
    transportAllowance: Number(row.transportAllowance) || 0,
    otherAllowance: Number(row.otherAllowance) || 0,
    bankInfo: String(row.bankInfo || ''),
    paymentMethodId: row.paymentMethodId != null ? Number(row.paymentMethodId) : null,
    bankName: String(row.bankName || ''),
    branchName: String(row.branchName || ''),
    accountHolderName: String(row.accountHolderName || ''),
    accountNumber: String(row.accountNumber || ''),
    routingNumber: String(row.routingNumber || ''),
    status: row.status === 'Inactive' ? 'Inactive' : 'Active',
    photo: String(row.photo || ''),
    dob: String(row.dob || ''),
    gender: (row.gender as Employee['gender']) || '',
    bloodGroup: String(row.bloodGroup || ''),
    emergencyContactName: String(row.emergencyContactName || ''),
    emergencyContactMobile: String(row.emergencyContactMobile || ''),
    emergencyContactRelation: String(row.emergencyContactRelation || ''),
    nomineeName: String(row.nomineeName || ''),
    nomineeRelation: String(row.nomineeRelation || ''),
    nomineeMobile: String(row.nomineeMobile || ''),
    nomineeNid: String(row.nomineeNid || ''),
    education: String(row.education || ''),
    experienceDetails: String(row.experienceDetails || ''),
    punchCardId: String(row.punchCardId || ''),
    isNightAllowanceEligible: row.isNightAllowanceEligible !== 0,
    isAttendanceBonusEligible: row.isAttendanceBonusEligible !== 0,
    attendanceBonusAmount:
      row.attendanceBonusAmount != null ? Number(row.attendanceBonusAmount) : null,
    isPfEnrolled: row.isPfEnrolled !== 0,
    isTaxExempt: Boolean(Number(row.isTaxExempt)),
    monthlyTaxOverride:
      row.monthlyTaxOverride != null ? Number(row.monthlyTaxOverride) : null,
    isOvertimeEligible: row.isOvertimeEligible !== 0,
    email: String(row.email || ''),
    maritalStatus: (row.maritalStatus as Employee['maritalStatus']) || '',
    nationality: String(row.nationality || ''),
    passportOrBirthNo: String(row.passportOrBirthNo || ''),
    religion: String(row.religion || ''),
    employmentType: (row.employmentType as Employee['employmentType']) || 'permanent',
    confirmationDate: String(row.confirmationDate || ''),
    contractEndDate: String(row.contractEndDate || ''),
    noticePeriodDays:
      row.noticePeriodDays != null && Number.isFinite(Number(row.noticePeriodDays))
        ? Math.max(0, Math.floor(Number(row.noticePeriodDays)))
        : null,
    workLocation: String(row.workLocation || ''),
    reportingManagerId: String(row.reportingManagerId || ''),
    tinNumber: String(row.tinNumber || ''),
    taxZone: String(row.taxZone || ''),
    pfJoinDate: String(row.pfJoinDate || ''),
    pfMemberId: String(row.pfMemberId || ''),
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

function mapMonthlyAdjustmentRow(row: Record<string, unknown>): MonthlyAdjustment {
  return {
    monthKey: String(row.monthKey),
    employeeId: String(row.employeeId),
    extraRegularOtHours: Number(row.extraRegularOtHours) || 0,
    extraHolidayOtHours: Number(row.extraHolidayOtHours) || 0,
    attendanceBonus: Number(row.attendanceBonus) || 0,
    attendanceBonusOverride:
      row.attendanceBonusOverride != null ? Number(row.attendanceBonusOverride) : null,
    festivalBonus: Number(row.festivalBonus) || 0,
    productionBonus: Number(row.productionBonus) || 0,
    nightAllowance: Number(row.nightAllowance) || 0,
    otherBonus: Number(row.otherBonus) || 0,
    otherDeduction: Number(row.otherDeduction) || 0,
    deductionNote: String(row.deductionNote || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function listEmployees(): Employee[] {
  const rows = db.prepare('SELECT * FROM employees ORDER BY employeeId ASC').all() as unknown as Record<string, unknown>[];
  return rows.map(mapEmployeeRow);
}

export interface ListEmployeesPagedParams {
  page?: number;
  pageSize?: number | 'all';
  search?: string;
  category?: string;
  department?: string;
  shift?: string;
  status?: string;
  allowedDepartments?: Set<string> | null;
  includePersonalInSearch?: boolean;
}

export interface ListEmployeesPagedResult {
  items: Employee[];
  total: number;
  overallTotal: number;
  page: number;
  pageSize: number | 'all';
  totalPages: number;
  departments: string[];
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function listEmployeesPaged(params: ListEmployeesPagedParams = {}): ListEmployeesPagedResult {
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

  const allowedDepts = normalizeAllowedDepartments(params.allowedDepartments);
  if (allowedDepts && allowedDepts.size === 0) {
    return {
      items: [],
      total: 0,
      overallTotal: 0,
      page: 1,
      pageSize,
      totalPages: 1,
      departments: [],
    };
  }

  const scopeClauses: string[] = [];
  const scopeParams: Array<string | number> = [];
  if (allowedDepts && allowedDepts.size > 0) {
    const deptList = Array.from(allowedDepts);
    scopeClauses.push(`LOWER(TRIM(e.department)) IN (${deptList.map(() => '?').join(', ')})`);
    scopeParams.push(...deptList);
  }
  const scopeWhere = scopeClauses.length > 0 ? `WHERE ${scopeClauses.join(' AND ')}` : '';

  const overallRow = db
    .prepare(`SELECT COUNT(*) as total FROM employees e ${scopeWhere}`)
    .get(...scopeParams) as {total: number} | undefined;
  const overallTotal = Number(overallRow?.total) || 0;

  const deptRows = db
    .prepare(`SELECT DISTINCT e.department FROM employees e ${scopeWhere} ORDER BY e.department ASC`)
    .all(...scopeParams) as Array<{department: string}>;
  const departments = deptRows.map((r) => String(r.department)).filter(Boolean);

  const whereClauses: string[] = [...scopeClauses];
  const whereParams: Array<string | number> = [...scopeParams];

  const category = String(params.category || '').trim().toLowerCase();
  if (category === 'worker' || category === 'staff' || category === 'officer') {
    whereClauses.push('e.staffCategory = ?');
    whereParams.push(category);
  }

  const department = String(params.department || '').trim();
  if (department && department !== 'ALL') {
    whereClauses.push('LOWER(TRIM(e.department)) = LOWER(?)');
    whereParams.push(department);
  }

  const shift = String(params.shift || '').trim();
  if (shift === 'UNASSIGNED') {
    whereClauses.push('e.defaultShiftId IS NULL');
  } else if (shift && shift !== 'ALL') {
    const shiftId = Number(shift);
    if (Number.isInteger(shiftId) && shiftId > 0) {
      whereClauses.push('e.defaultShiftId = ?');
      whereParams.push(shiftId);
    }
  }

  const status = String(params.status || '').trim();
  if (status === 'Active' || status === 'Inactive') {
    whereClauses.push('e.status = ?');
    whereParams.push(status);
  }

  const search = String(params.search || '').trim();
  if (search) {
    const qLower = search.toLowerCase();
    const pattern = `%${escapeLikePattern(qLower)}%`;
    const searchFields: string[] = [
      "LOWER(COALESCE(e.employeeId, '')) LIKE ? ESCAPE '\\'",
      "LOWER(COALESCE(e.name, '')) LIKE ? ESCAPE '\\'",
      "LOWER(COALESCE(e.designation, '')) LIKE ? ESCAPE '\\'",
      "LOWER(COALESCE(e.section, '')) LIKE ? ESCAPE '\\'",
      "LOWER(COALESCE(e.punchCardId, '')) LIKE ? ESCAPE '\\'",
      "LOWER(COALESCE(sg.gradeName, '')) LIKE ? ESCAPE '\\'",
      "LOWER(COALESCE(sh.name, '')) LIKE ? ESCAPE '\\'",
      "LOWER(COALESCE(sh.code, '')) LIKE ? ESCAPE '\\'",
    ];
    const searchParams: Array<string | number> = searchFields.map(() => pattern);

    if (params.includePersonalInSearch !== false) {
      searchFields.push(
        "LOWER(COALESCE(e.mobile, '')) LIKE ? ESCAPE '\\'",
        "LOWER(COALESCE(e.nidNumber, '')) LIKE ? ESCAPE '\\'",
        "LOWER(COALESCE(e.presentAddress, '')) LIKE ? ESCAPE '\\'",
        "LOWER(COALESCE(e.permanentAddress, '')) LIKE ? ESCAPE '\\'"
      );
      searchParams.push(pattern, pattern, pattern, pattern);
    }

    const matchedCategories: string[] = [];
    if ('worker'.includes(qLower) || 'শ্রমিক'.includes(qLower)) matchedCategories.push('worker');
    if ('staff'.includes(qLower) || 'কর্মচারী'.includes(qLower)) matchedCategories.push('staff');
    if ('officer'.includes(qLower) || 'কর্মকর্তা'.includes(qLower)) matchedCategories.push('officer');
    if (matchedCategories.length > 0) {
      searchFields.push(`e.staffCategory IN (${matchedCategories.map(() => '?').join(', ')})`);
      searchParams.push(...matchedCategories);
    }

    whereClauses.push(`(${searchFields.join(' OR ')})`);
    whereParams.push(...searchParams);
  }

  const fullWhere = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const joinSql = search
    ? 'LEFT JOIN salary_grades sg ON sg.id = e.salaryGradeId LEFT JOIN shifts sh ON sh.id = e.defaultShiftId'
    : '';

  const countRow = db
    .prepare(`SELECT COUNT(*) as total FROM employees e ${joinSql} ${fullWhere}`)
    .get(...whereParams) as {total: number} | undefined;
  const total = Number(countRow?.total) || 0;

  if (pageSize === 'all') {
    const rows = db
      .prepare(`SELECT e.* FROM employees e ${joinSql} ${fullWhere} ORDER BY e.employeeId ASC`)
      .all(...whereParams) as unknown as Record<string, unknown>[];
    return {
      items: rows.map(mapEmployeeRow),
      total,
      overallTotal,
      page: 1,
      pageSize: 'all',
      totalPages: 1,
      departments,
    };
  }

  const totalPages = total === 0 ? 1 : Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(requestedPage, totalPages);
  const offset = (safePage - 1) * pageSize;

  const rows = db
    .prepare(
      `SELECT e.* FROM employees e ${joinSql} ${fullWhere} ORDER BY e.employeeId ASC LIMIT ? OFFSET ?`
    )
    .all(...whereParams, pageSize, offset) as unknown as Record<string, unknown>[];

  return {
    items: rows.map(mapEmployeeRow),
    total,
    overallTotal,
    page: safePage,
    pageSize,
    totalPages,
    departments,
  };
}

function fetchAttendanceForEmployees(monthKey: string, employeeIds: string[]): AttendanceRecord[] {
  if (employeeIds.length === 0) return [];
  const ph = employeeIds.map(() => '?').join(', ');
  return db
    .prepare(
      `SELECT
        monthKey,
        employeeId,
        day,
        status,
        regularOtHours,
        holidayOtHours,
        COALESCE(inTime, '') as inTime,
        COALESCE(outTime, '') as outTime,
        COALESCE(lateMinutes, 0) as lateMinutes,
        COALESCE(compOffDays, 0) as compOffDays
      FROM attendance
      WHERE monthKey = ? AND employeeId IN (${ph})
      ORDER BY employeeId, day`
    )
    .all(monthKey, ...employeeIds) as unknown as AttendanceRecord[];
}

function fetchRosterForEmployees(monthKey: string, employeeIds: string[]) {
  if (employeeIds.length === 0) return [];
  const ph = employeeIds.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT monthKey, employeeId, day, shiftId, isWeeklyOff, note
       FROM roster_entries
       WHERE monthKey = ? AND employeeId IN (${ph})
       ORDER BY employeeId, day`
    )
    .all(monthKey, ...employeeIds) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({
    monthKey: String(r.monthKey),
    employeeId: String(r.employeeId),
    day: Number(r.day),
    shiftId: r.shiftId != null ? Number(r.shiftId) : null,
    isWeeklyOff: Boolean(r.isWeeklyOff),
    note: String(r.note || ''),
  }));
}

export interface ListRosterPagedParams {
  monthKey: string;
  page?: number;
  pageSize?: number | 'all';
  search?: string;
  department?: string;
  shift?: string;
  allowedDepartments?: Set<string> | null;
  idsOnly?: boolean;
}

export interface ListRosterPagedResult {
  employees: Employee[];
  employeeIds: string[];
  rosterEntries: ReturnType<typeof fetchRosterForEmployees>;
  attendance: AttendanceRecord[];
  total: number;
  page: number;
  pageSize: number | 'all';
  totalPages: number;
  departments: string[];
}

export function listRosterPaged(params: ListRosterPagedParams): ListRosterPagedResult {
  const rawPage = Number(params.page);
  const requestedPage = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize: number | 'all' =
    params.pageSize === 'all'
      ? 'all'
      : (() => {
          const parsed = Number(params.pageSize);
          if (!Number.isFinite(parsed) || parsed < 1) return 25;
          return Math.min(200, Math.floor(parsed));
        })();

  const allowedDepts = normalizeAllowedDepartments(params.allowedDepartments);
  if (allowedDepts && allowedDepts.size === 0) {
    return {
      employees: [],
      employeeIds: [],
      rosterEntries: [],
      attendance: [],
      total: 0,
      page: 1,
      pageSize,
      totalPages: 1,
      departments: [],
    };
  }

  const scopeClauses: string[] = ["e.status = 'Active'"];
  const scopeParams: Array<string | number> = [];
  if (allowedDepts && allowedDepts.size > 0) {
    const deptList = Array.from(allowedDepts);
    scopeClauses.push(`LOWER(TRIM(e.department)) IN (${deptList.map(() => '?').join(', ')})`);
    scopeParams.push(...deptList);
  }
  const scopeWhere = `WHERE ${scopeClauses.join(' AND ')}`;

  const deptRows = db
    .prepare(`SELECT DISTINCT e.department FROM employees e ${scopeWhere} ORDER BY e.department ASC`)
    .all(...scopeParams) as Array<{department: string}>;
  const departments = deptRows.map((r) => String(r.department)).filter(Boolean);

  const whereClauses: string[] = [...scopeClauses];
  const whereParams: Array<string | number> = [...scopeParams];

  const department = String(params.department || '').trim();
  if (department && department !== 'ALL') {
    whereClauses.push('LOWER(TRIM(e.department)) = LOWER(?)');
    whereParams.push(department);
  }

  const shift = String(params.shift || '').trim();
  if (shift === 'UNASSIGNED') {
    whereClauses.push('e.defaultShiftId IS NULL');
  } else if (shift && shift !== 'ALL') {
    const shiftId = Number(shift);
    if (Number.isInteger(shiftId) && shiftId > 0) {
      whereClauses.push('e.defaultShiftId = ?');
      whereParams.push(shiftId);
    }
  }

  const search = String(params.search || '').trim();
  if (search) {
    const pattern = `%${escapeLikePattern(search.toLowerCase())}%`;
    whereClauses.push(
      "(LOWER(COALESCE(e.employeeId, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(e.name, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(e.section, '')) LIKE ? ESCAPE '\\')"
    );
    whereParams.push(pattern, pattern, pattern);
  }

  const fullWhere = `WHERE ${whereClauses.join(' AND ')}`;

  if (params.idsOnly) {
    const idRows = db
      .prepare(`SELECT e.employeeId FROM employees e ${fullWhere} ORDER BY e.employeeId ASC`)
      .all(...whereParams) as Array<{employeeId: string}>;
    const employeeIds = idRows.map((r) => String(r.employeeId));
    return {
      employees: [],
      employeeIds,
      rosterEntries: [],
      attendance: [],
      total: employeeIds.length,
      page: 1,
      pageSize: 'all',
      totalPages: 1,
      departments,
    };
  }

  const countRow = db
    .prepare(`SELECT COUNT(*) as total FROM employees e ${fullWhere}`)
    .get(...whereParams) as {total: number} | undefined;
  const total = Number(countRow?.total) || 0;

  let empRows: Record<string, unknown>[];
  let safePage = 1;
  let totalPages = 1;

  if (pageSize === 'all') {
    empRows = db
      .prepare(`SELECT e.* FROM employees e ${fullWhere} ORDER BY e.employeeId ASC`)
      .all(...whereParams) as unknown as Record<string, unknown>[];
  } else {
    totalPages = total === 0 ? 1 : Math.max(1, Math.ceil(total / pageSize));
    safePage = Math.min(requestedPage, totalPages);
    const offset = (safePage - 1) * pageSize;
    empRows = db
      .prepare(`SELECT e.* FROM employees e ${fullWhere} ORDER BY e.employeeId ASC LIMIT ? OFFSET ?`)
      .all(...whereParams, pageSize, offset) as unknown as Record<string, unknown>[];
  }

  const employees = empRows.map(mapEmployeeRow);
  const employeeIds = employees.map((e) => e.employeeId);

  return {
    employees,
    employeeIds,
    rosterEntries: fetchRosterForEmployees(params.monthKey, employeeIds),
    attendance: fetchAttendanceForEmployees(params.monthKey, employeeIds),
    total,
    page: safePage,
    pageSize,
    totalPages,
    departments,
  };
}

export interface ListAttendancePagedParams {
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

export interface ListAttendancePagedResult {
  employees: Employee[];
  attendance: AttendanceRecord[];
  rosterEntries: ReturnType<typeof fetchRosterForEmployees>;
  total: number;
  page: number;
  pageSize: number | 'all';
  totalPages: number;
}

export function listAttendancePaged(params: ListAttendancePagedParams): ListAttendancePagedResult {
  const rawPage = Number(params.page);
  const requestedPage = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize: number | 'all' =
    params.pageSize === 'all'
      ? 'all'
      : (() => {
          const parsed = Number(params.pageSize);
          if (!Number.isFinite(parsed) || parsed < 1) return 25;
          return Math.min(200, Math.floor(parsed));
        })();

  const allowedDepts = normalizeAllowedDepartments(params.allowedDepartments);
  if (allowedDepts && allowedDepts.size === 0) {
    return {
      employees: [],
      attendance: [],
      rosterEntries: [],
      total: 0,
      page: 1,
      pageSize,
      totalPages: 1,
    };
  }

  const whereClauses: string[] = ["e.status = 'Active'"];
  const whereParams: Array<string | number> = [];

  if (allowedDepts && allowedDepts.size > 0) {
    const deptList = Array.from(allowedDepts);
    whereClauses.push(`LOWER(TRIM(e.department)) IN (${deptList.map(() => '?').join(', ')})`);
    whereParams.push(...deptList);
  }

  const department = String(params.department || '').trim();
  if (department && department !== 'ALL') {
    whereClauses.push('LOWER(TRIM(e.department)) = LOWER(?)');
    whereParams.push(department);
  }

  const section = String(params.section || '').trim();
  if (section && section !== 'ALL') {
    whereClauses.push("TRIM(COALESCE(e.section, '')) = ?");
    whereParams.push(section);
  }

  const designation = String(params.designation || '').trim();
  if (designation && designation !== 'ALL') {
    whereClauses.push("TRIM(COALESCE(e.designation, '')) = ?");
    whereParams.push(designation);
  }

  const category = String(params.category || '').trim().toLowerCase();
  if (category === 'worker' || category === 'staff' || category === 'officer') {
    whereClauses.push('e.staffCategory = ?');
    whereParams.push(category);
  }

  const shift = String(params.shift || '').trim();
  if (shift === 'UNASSIGNED') {
    whereClauses.push(
      'e.defaultShiftId IS NULL AND NOT EXISTS (SELECT 1 FROM roster_entries r WHERE r.monthKey = ? AND r.employeeId = e.employeeId AND r.shiftId IS NOT NULL)'
    );
    whereParams.push(params.monthKey);
  } else if (shift && shift !== 'ALL') {
    const shiftId = Number(shift);
    if (Number.isInteger(shiftId) && shiftId > 0) {
      whereClauses.push(
        '(e.defaultShiftId = ? OR EXISTS (SELECT 1 FROM roster_entries r WHERE r.monthKey = ? AND r.employeeId = e.employeeId AND r.shiftId = ?))'
      );
      whereParams.push(shiftId, params.monthKey, shiftId);
    }
  }

  const condition = String(params.condition || 'ALL').trim().toUpperCase();
  if (condition === 'FULL_ATTENDANCE') {
    whereClauses.push(
      "NOT EXISTS (SELECT 1 FROM attendance a WHERE a.monthKey = ? AND a.employeeId = e.employeeId AND a.status IN ('A', 'H'))"
    );
    whereParams.push(params.monthKey);
  } else if (condition === 'HAS_ABSENCE') {
    whereClauses.push(
      "EXISTS (SELECT 1 FROM attendance a WHERE a.monthKey = ? AND a.employeeId = e.employeeId AND a.status IN ('A', 'H'))"
    );
    whereParams.push(params.monthKey);
  } else if (condition === 'HAS_LATE') {
    whereClauses.push(
      'EXISTS (SELECT 1 FROM attendance a WHERE a.monthKey = ? AND a.employeeId = e.employeeId AND COALESCE(a.lateMinutes, 0) > 0)'
    );
    whereParams.push(params.monthKey);
  } else if (condition === 'HAS_OT') {
    whereClauses.push(
      'EXISTS (SELECT 1 FROM attendance a WHERE a.monthKey = ? AND a.employeeId = e.employeeId AND (COALESCE(a.regularOtHours, 0) + COALESCE(a.holidayOtHours, 0)) > 0)'
    );
    whereParams.push(params.monthKey);
  } else if (condition === 'HAS_COMP_OFF') {
    whereClauses.push(
      'EXISTS (SELECT 1 FROM attendance a WHERE a.monthKey = ? AND a.employeeId = e.employeeId AND COALESCE(a.compOffDays, 0) > 0)'
    );
    whereParams.push(params.monthKey);
  } else if (condition === 'MISSING_TIME') {
    whereClauses.push(
      "EXISTS (SELECT 1 FROM attendance a WHERE a.monthKey = ? AND a.employeeId = e.employeeId AND a.status IN ('P', 'H') AND (COALESCE(a.inTime, '') = '' OR COALESCE(a.outTime, '') = ''))"
    );
    whereParams.push(params.monthKey);
  }

  const search = String(params.search || '').trim();
  if (search) {
    const pattern = `%${escapeLikePattern(search.toLowerCase())}%`;
    whereClauses.push(
      "(LOWER(COALESCE(e.employeeId, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(e.punchCardId, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(e.name, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(e.section, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(e.designation, '')) LIKE ? ESCAPE '\\')"
    );
    whereParams.push(pattern, pattern, pattern, pattern, pattern);
  }

  const fullWhere = `WHERE ${whereClauses.join(' AND ')}`;
  const countRow = db
    .prepare(`SELECT COUNT(*) as total FROM employees e ${fullWhere}`)
    .get(...whereParams) as {total: number} | undefined;
  const total = Number(countRow?.total) || 0;

  let empRows: Record<string, unknown>[];
  let safePage = 1;
  let totalPages = 1;

  if (pageSize === 'all') {
    empRows = db
      .prepare(`SELECT e.* FROM employees e ${fullWhere} ORDER BY e.employeeId ASC`)
      .all(...whereParams) as unknown as Record<string, unknown>[];
  } else {
    totalPages = total === 0 ? 1 : Math.max(1, Math.ceil(total / pageSize));
    safePage = Math.min(requestedPage, totalPages);
    const offset = (safePage - 1) * pageSize;
    empRows = db
      .prepare(`SELECT e.* FROM employees e ${fullWhere} ORDER BY e.employeeId ASC LIMIT ? OFFSET ?`)
      .all(...whereParams, pageSize, offset) as unknown as Record<string, unknown>[];
  }

  const employees = empRows.map(mapEmployeeRow);
  const employeeIds = employees.map((e) => e.employeeId);

  return {
    employees,
    attendance: fetchAttendanceForEmployees(params.monthKey, employeeIds),
    rosterEntries: fetchRosterForEmployees(params.monthKey, employeeIds),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

export function getEmployeeByEmployeeId(employeeId: string): Employee | null {
  const row = db
    .prepare('SELECT * FROM employees WHERE employeeId = ? LIMIT 1')
    .get(employeeId) as unknown as Record<string, unknown> | undefined;
  return row ? mapEmployeeRow(row) : null;
}

export function getEmployeeById(id: number): Employee | null {
  const row = db
    .prepare('SELECT * FROM employees WHERE id = ? LIMIT 1')
    .get(id) as unknown as Record<string, unknown> | undefined;
  return row ? mapEmployeeRow(row) : null;
}

export function getMonthAttendance(monthKey: string): AttendanceRecord[] {
  return db
    .prepare(
      `SELECT
        monthKey,
        employeeId,
        day,
        status,
        regularOtHours,
        holidayOtHours,
        COALESCE(inTime, '') as inTime,
        COALESCE(outTime, '') as outTime,
        COALESCE(lateMinutes, 0) as lateMinutes,
        COALESCE(compOffDays, 0) as compOffDays
      FROM attendance
      WHERE monthKey = ?
      ORDER BY employeeId, day`
    )
    .all(monthKey) as unknown as AttendanceRecord[];
}

export function getEmployeeMonthAttendance(monthKey: string, employeeId: string): AttendanceRecord[] {
  return db
    .prepare(
      `SELECT
        monthKey,
        employeeId,
        day,
        status,
        regularOtHours,
        holidayOtHours,
        COALESCE(inTime, '') as inTime,
        COALESCE(outTime, '') as outTime,
        COALESCE(lateMinutes, 0) as lateMinutes,
        COALESCE(compOffDays, 0) as compOffDays
      FROM attendance
      WHERE monthKey = ? AND employeeId = ?
      ORDER BY day`
    )
    .all(monthKey, employeeId) as unknown as AttendanceRecord[];
}

export function getMonthAdjustments(monthKey: string): MonthlyAdjustment[] {
  const rows = db
    .prepare(
      'SELECT monthKey, employeeId, extraRegularOtHours, extraHolidayOtHours, attendanceBonus, attendanceBonusOverride, festivalBonus, productionBonus, nightAllowance, otherBonus, otherDeduction, deductionNote, updatedAt FROM monthly_adjustments WHERE monthKey = ?'
    )
    .all(monthKey) as unknown as Record<string, unknown>[];

  return rows.map(mapMonthlyAdjustmentRow);
}

export function getEmployeeMonthAdjustment(
  monthKey: string,
  employeeId: string
): MonthlyAdjustment | null {
  const row = db
    .prepare(
      'SELECT monthKey, employeeId, extraRegularOtHours, extraHolidayOtHours, attendanceBonus, attendanceBonusOverride, festivalBonus, productionBonus, nightAllowance, otherBonus, otherDeduction, deductionNote, updatedAt FROM monthly_adjustments WHERE monthKey = ? AND employeeId = ? LIMIT 1'
    )
    .get(monthKey, employeeId) as unknown as Record<string, unknown> | undefined;

  return row ? mapMonthlyAdjustmentRow(row) : null;
}

export function bulkAssignDefaultShiftAndOffDays(params: {
  employeeIds: string[];
  defaultShiftId: number | null;
  defaultOffDays?: number[];
  applyToRosterMonth?: { year: number; month: number } | null;
}): { updatedCount: number; skippedLockedMonth: boolean } {
  const { employeeIds, defaultShiftId, defaultOffDays, applyToRosterMonth } = params;
  if (!Array.isArray(employeeIds) || employeeIds.length === 0) {
    return { updatedCount: 0, skippedLockedMonth: false };
  }

  const shiftVal =
    defaultShiftId != null && Number.isInteger(Number(defaultShiftId)) && Number(defaultShiftId) > 0
      ? Number(defaultShiftId)
      : null;
  const offDaysJson = defaultOffDays ? JSON.stringify(parseDefaultOffDays(defaultOffDays)) : null;

  db.exec('BEGIN');
  try {
    const now = new Date().toISOString();
    const updateStmt =
      offDaysJson !== null
        ? db.prepare(
            'UPDATE employees SET defaultShiftId = ?, defaultOffDays = ?, updatedAt = ? WHERE employeeId = ?'
          )
        : db.prepare(
            'UPDATE employees SET defaultShiftId = ?, updatedAt = ? WHERE employeeId = ?'
          );

    for (const eid of employeeIds) {
      if (offDaysJson !== null) {
        updateStmt.run(shiftVal, offDaysJson, now, eid);
      } else {
        updateStmt.run(shiftVal, now, eid);
      }
    }

    let skippedLockedMonth = false;
    if (
      applyToRosterMonth &&
      Number.isInteger(applyToRosterMonth.year) &&
      Number.isInteger(applyToRosterMonth.month)
    ) {
      const monthKey = getMonthKey(applyToRosterMonth.year, applyToRosterMonth.month);
      const lockCheck = db
        .prepare('SELECT isLocked FROM month_configs WHERE monthKey = ?')
        .get(monthKey) as { isLocked?: number } | undefined;

      if (lockCheck && lockCheck.isLocked === 1) {
        skippedLockedMonth = true;
      } else {
        const totalDays = getDaysInMonth(applyToRosterMonth.year, applyToRosterMonth.month);
        const explicitOffDays = defaultOffDays ? parseDefaultOffDays(defaultOffDays) : null;
        const readEmpOffDays = db.prepare(
          'SELECT defaultOffDays FROM employees WHERE employeeId = ?'
        );
        const upsertRoster = db.prepare(`
          INSERT INTO roster_entries (monthKey, employeeId, day, shiftId, isWeeklyOff, note)
          VALUES (?, ?, ?, ?, ?, '')
          ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
            shiftId = excluded.shiftId,
            isWeeklyOff = excluded.isWeeklyOff
        `);

        for (const eid of employeeIds) {
          const empRow = explicitOffDays
            ? null
            : (readEmpOffDays.get(eid) as { defaultOffDays?: string } | undefined);
          const empOffDays = explicitOffDays ?? parseDefaultOffDays(empRow?.defaultOffDays);
          const offDaySet = new Set(empOffDays);
          for (let d = 1; d <= totalDays; d++) {
            const dow = new Date(applyToRosterMonth.year, applyToRosterMonth.month - 1, d).getDay();
            const isOff = offDaySet.has(dow);
            upsertRoster.run(monthKey, eid, d, isOff ? null : shiftVal, isOff ? 1 : 0);
          }
        }

        syncRosterToAttendanceAndNightAllowance(
          applyToRosterMonth.year,
          applyToRosterMonth.month,
          {
            syncHolidays: true,
            syncNightAllowance: true,
            employeeIds,
          }
        );
        refreshMonthHashIfUnlocked(monthKey);
      }
    }

    db.exec('COMMIT');
    return { updatedCount: employeeIds.length, skippedLockedMonth };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}


export function clearFutureAttendance(
  monthKey: string,
  fromDay: number,
  allowedEmployeeIds?: string[]
): { deletedCount: number } {
  let deletedCount = 0;
  const allowedSet = Array.isArray(allowedEmployeeIds) ? new Set(allowedEmployeeIds) : null;
  if (allowedSet && allowedSet.size === 0) {
    return {deletedCount: 0};
  }
  db.exec('BEGIN');
  try {
    if (allowedSet) {
      const list = Array.from(allowedSet);
      const placeholders = list.map(() => '?').join(', ');
      const result = db
        .prepare(`DELETE FROM attendance WHERE monthKey = ? AND day >= ? AND employeeId IN (${placeholders})`)
        .run(monthKey, fromDay, ...list);
      deletedCount = Number(result.changes);
    } else {
      const result = db
        .prepare('DELETE FROM attendance WHERE monthKey = ? AND day >= ?')
        .run(monthKey, fromDay);
      deletedCount = Number(result.changes);
    }

    const creditRows = db
      .prepare('SELECT id, sourceRef FROM leave_credits WHERE sourceRef LIKE ?')
      .all(`att:${monthKey}:%`) as Array<{id: number; sourceRef: string}>;
    const delCredit = db.prepare('DELETE FROM leave_credits WHERE id = ?');
    for (const row of creditRows) {
      const match = /^att:(\d{4}-\d{2}):([^:]+):(\d{1,2})$/.exec(String(row.sourceRef || ''));
      if (!match) continue;
      const empId = match[2];
      const dayNum = Number(match[3]);
      if (dayNum >= fromDay && (!allowedSet || allowedSet.has(empId))) {
        delCredit.run(row.id);
      }
    }

    refreshMonthHashIfUnlocked(monthKey);
    const isBn = getSettings().language === 'bn';
    addAuditLog(
      monthKey,
      'ATTENDANCE_CLEAR_FUTURE',
      isBn
        ? `${monthKey} মাসের ${fromDay} তারিখ থেকে পরবর্তী সকল হাজিরা রেকর্ড মুছে ফেলা হয়েছে`
        : `Cleared all attendance records for ${monthKey} from day ${fromDay} onwards`
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { deletedCount };
}


export function deleteEmployeeCascade(id: number): {employeeId: string; name: string; department: string} | null {
  const row = db
    .prepare('SELECT id, employeeId, name, department FROM employees WHERE id = ?')
    .get(id) as {id: number; employeeId: string; name: string; department: string} | undefined;
  if (!row) return null;

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM attendance WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM monthly_adjustments WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM roster_entries WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM salary_disbursements WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM loan_repayments WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM employee_loans WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM leave_credits WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM leave_requests WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM employee_increments WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM employee_settlements WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM employee_recurring_items WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM salary_arrears WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM pf_ledger WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM monthly_payroll_snapshots WHERE employeeId = ?').run(row.employeeId);
    const docsToRemove = db
      .prepare('SELECT storedFilename FROM employee_documents WHERE employeeId = ?')
      .all(row.employeeId) as {storedFilename: string}[];
    db.prepare('DELETE FROM employee_documents WHERE employeeId = ?').run(row.employeeId);
    db.prepare("UPDATE employees SET reportingManagerId = '' WHERE reportingManagerId = ?").run(row.employeeId);
    db.prepare('DELETE FROM employees WHERE id = ?').run(id);
    db.exec('COMMIT');
    for (const d of docsToRemove) {
      const resolved = resolveConfinedDocumentPath(d.storedFilename);
      if (resolved && fs.existsSync(resolved)) {
        try {
          fs.unlinkSync(resolved);
        } catch {
          // ignore missing file cleanup error
        }
      }
    }
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  return {employeeId: row.employeeId, name: row.name, department: row.department};
}

export function syncRenamedEmployeeIdTables(oldEmployeeId: string, newEmployeeId: string): void {
  if (!oldEmployeeId || !newEmployeeId || oldEmployeeId === newEmployeeId) return;
  db.prepare('UPDATE attendance SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE monthly_adjustments SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE roster_entries SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE salary_disbursements SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE employee_loans SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE loan_repayments SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE leave_credits SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE leave_requests SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE employee_increments SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE employee_settlements SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE employee_recurring_items SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE salary_arrears SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE pf_ledger SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE monthly_payroll_snapshots SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE employee_documents SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE employees SET reportingManagerId = ? WHERE reportingManagerId = ?').run(newEmployeeId, oldEmployeeId);
}

// ===== Full & Final Settlement Helpers =====


export function clearMonthPayrollSnapshots(monthKey: string): void {
  db.prepare('DELETE FROM monthly_payroll_snapshots WHERE monthKey = ?').run(monthKey);
}

export function getMonthPayrollSnapshotMap(monthKey: string): Map<string, MonthlyPayrollSnapshot> {
  const rows = db
    .prepare(
      `SELECT id, monthKey, employeeId, snapshotJson, frozenAt, frozenBy
       FROM monthly_payroll_snapshots
       WHERE monthKey = ?`
    )
    .all(monthKey) as Array<Record<string, unknown>>;
  const map = new Map<string, MonthlyPayrollSnapshot>();
  for (const r of rows) {
    try {
      const snapshot = JSON.parse(String(r.snapshotJson || '{}')) as CalculatedSalaryRow;
      if (!snapshot || typeof snapshot !== 'object' || !snapshot.employee) continue;
      const empId = String(r.employeeId || '');
      map.set(empId, {
        id: Number(r.id),
        monthKey: String(r.monthKey || ''),
        employeeId: empId,
        snapshot,
        frozenAt: String(r.frozenAt || ''),
        frozenBy: String(r.frozenBy || ''),
      });
    } catch {
      // ignore malformed snapshot JSON
    }
  }
  return map;
}

