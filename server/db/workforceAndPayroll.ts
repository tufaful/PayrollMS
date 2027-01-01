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

function normalizeAllowedDepartments(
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
}): { updatedCount: number } {
  const { employeeIds, defaultShiftId, defaultOffDays, applyToRosterMonth } = params;
  if (!Array.isArray(employeeIds) || employeeIds.length === 0) {
    return { updatedCount: 0 };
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

    if (
      applyToRosterMonth &&
      Number.isInteger(applyToRosterMonth.year) &&
      Number.isInteger(applyToRosterMonth.month)
    ) {
      const monthKey = getMonthKey(applyToRosterMonth.year, applyToRosterMonth.month);
      const lockCheck = db
        .prepare('SELECT isLocked FROM month_configs WHERE monthKey = ?')
        .get(monthKey) as { isLocked?: number } | undefined;

      if (!lockCheck || lockCheck.isLocked !== 1) {
        const totalDays = getDaysInMonth(applyToRosterMonth.year, applyToRosterMonth.month);
        const resolvedOffDays = defaultOffDays ? parseDefaultOffDays(defaultOffDays) : [5];
        const offDaySet = new Set(resolvedOffDays);
        const upsertRoster = db.prepare(`
          INSERT INTO roster_entries (monthKey, employeeId, day, shiftId, isWeeklyOff, note)
          VALUES (?, ?, ?, ?, ?, '')
          ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
            shiftId = excluded.shiftId,
            isWeeklyOff = excluded.isWeeklyOff
        `);

        for (const eid of employeeIds) {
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
    return { updatedCount: employeeIds.length };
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

function computeMonthPayrollRows(monthKey: string): {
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

function getScopedMonthSalaryRows(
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

export interface SingleEmployeePayslipResult {
  row: CalculatedSalaryRow;
  disbursement: SalaryDisbursement | null;
  leaveBalance: EmployeeLeaveBalance | null;
  loans: EmployeeLoan[];
  recurringItems: EmployeeRecurringItem[];
  salaryArrears: SalaryArrear[];
  pfLedger: PfLedgerEntry[];
  isLocked: boolean;
}

export function getSingleEmployeePayslipData(params: {
  monthKey: string;
  employeeId: string;
  allowedDepartments?: Set<string> | null;
}): SingleEmployeePayslipResult | null {
  const {year, isLocked, scopedRows} = getScopedMonthSalaryRows(
    params.monthKey,
    params.allowedDepartments
  );
  const row = scopedRows.find((r) => r.employee.employeeId === params.employeeId);
  if (!row) return null;

  const disbursement =
    getMonthDisbursements(params.monthKey).find((d) => d.employeeId === params.employeeId) || null;
  const leaveBalances = computeEmployeeLeaveBalances(year, [row.employee]);
  const leaveBalance = leaveBalances.find((b) => b.employeeId === params.employeeId) || null;
  const loans = listLoans({includeRepayments: true}).filter((l) => l.employeeId === params.employeeId);
  const recurringItems = listRecurringItems(params.employeeId);
  const salaryArrears = listSalaryArrears({employeeId: params.employeeId});
  const pfLedger = listPfLedger({employeeId: params.employeeId});

  return {
    row,
    disbursement,
    leaveBalance,
    loans,
    recurringItems,
    salaryArrears,
    pfLedger,
    isLocked,
  };
}

export interface DashboardAlertItem {
  employeeId: string;
  name: string;
  department: string;
  status: AttendanceStatus;
  shiftCode: string;
  shiftName: string;
  isWeeklyOff: boolean;
  lateMinutes: number;
  inTime: string;
}

export interface DashboardDeptBreakdownRow {
  department: string;
  total: number;
  scheduled: number;
  present: number;
  halfDay: number;
  absent: number;
  leave: number;
  late: number;
  otHours: number;
  pendingFuture: number;
}

export interface DashboardShiftBreakdownRow {
  key: string;
  code: string;
  name: string;
  window: string;
  isNightShift: boolean;
  isWeeklyOff: boolean;
  scheduled: number;
  present: number;
  halfDay: number;
  absent: number;
  leave: number;
  late: number;
  otHours: number;
  pendingFuture: number;
}

export interface DashboardDailySummary {
  totalActive: number;
  recordedCount: number;
  pendingFutureCount: number;
  scheduledWorkCount: number;
  presentCount: number;
  onTimePresentCount: number;
  halfDayCount: number;
  absentCount: number;
  leaveCount: number;
  weeklyOffCount: number;
  publicHolidayCount: number;
  attendanceRate: number;
  lateCount: number;
  onTimeRate: number;
  avgLateMinutes: number;
  maxLateMinutes: number;
  regularOtHours: number;
  holidayOtHours: number;
  totalOtHours: number;
  otWorkerCount: number;
  nightDutyCount: number;
  absentTotal: number;
  lateTotal: number;
  absentAndLeaveList: DashboardAlertItem[];
  lateList: DashboardAlertItem[];
  deptBreakdown: DashboardDeptBreakdownRow[];
  shiftBreakdown: DashboardShiftBreakdownRow[];
}

export interface DashboardMonthlyDeptRow {
  department: string;
  count: number;
  gross: number;
  otHours: number;
  otAmount: number;
  bonus: number;
  deduction: number;
  net: number;
}

export interface DashboardMonthlySummary {
  totalGrossSalary: number;
  totalPresentDays: number;
  totalAbsentDays: number;
  workersWithPresence: number;
  workersWithAbsences: number;
  monthlyOtHours: number;
  monthlyRegularOtHours: number;
  monthlyHolidayOtHours: number;
  totalOtAmount: number;
  totalBonus: number;
  totalDeduction: number;
  totalNetPayable: number;
  monthlyDeptRows: DashboardMonthlyDeptRow[];
}

export interface DashboardSummaryResult {
  monthKey: string;
  year: number;
  month: number;
  smartDefaultDay: number;
  selectedDay: number;
  totalCalendarDays: number;
  activeEmployeeCount: number;
  inactiveEmployeeCount: number;
  totalEmployeeCount: number;
  calStats: ReturnType<typeof getMonthCalendarStats>;
  dailySummary: DashboardDailySummary | null;
  monthlySummary: DashboardMonthlySummary;
}

export function getDashboardSummaryData(params: {
  monthKey: string;
  day?: number;
  todayYmd?: string;
  alertSearch?: string;
  alertLimit?: number;
  canSeeAttendance: boolean;
  canSeeSalary: boolean;
  allowedDepartments?: Set<string> | null;
}): DashboardSummaryResult {
  const match = /^(\d{4})-(\d{2})$/.exec(params.monthKey);
  if (!match) throw new Error(`Invalid monthKey: ${params.monthKey}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const cfg = getOrCreateMonthConfig(year, month);
  const calStats = getMonthCalendarStats(
    year,
    month,
    cfg.weeklyHolidays,
    cfg.payableDaysMode,
    cfg.customPayableDays
  );

  const allowedDepts = normalizeAllowedDepartments(params.allowedDepartments);
  const allEmployees = listEmployees();
  const scopedAllEmployees = allowedDepts
    ? allEmployees.filter((e) => allowedDepts.has(e.department.trim().toLowerCase()))
    : allEmployees;
  const activeEmployees = scopedAllEmployees.filter((e) => e.status === 'Active');
  const inactiveEmployeeCount = scopedAllEmployees.length - activeEmployees.length;
  const activeEmpIdSet = new Set(activeEmployees.map((e) => e.employeeId));

  const now = new Date();
  const localTodayYmd =
    params.todayYmd && /^\d{4}-\d{2}-\d{2}$/.test(params.todayYmd)
      ? params.todayYmd
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
          now.getDate()
        ).padStart(2, '0')}`;
  const [todayYear, todayMonth, todayDay] = localTodayYmd.split('-').map(Number);

  const monthAtt = params.canSeeAttendance ? getMonthAttendance(params.monthKey) : [];

  let smartDefaultDay = 1;
  if (year === todayYear && month === todayMonth) {
    smartDefaultDay = Math.min(Math.max(1, todayDay), calStats.totalCalendarDays);
  } else {
    let latestRecordedDay = 0;
    for (const rec of monthAtt) {
      if (
        rec.day >= 1 &&
        rec.day <= calStats.totalCalendarDays &&
        (activeEmpIdSet.size === 0 || activeEmpIdSet.has(rec.employeeId))
      ) {
        if (rec.day > latestRecordedDay) latestRecordedDay = rec.day;
      }
    }
    if (latestRecordedDay > 0) {
      smartDefaultDay = latestRecordedDay;
    } else if (year < todayYear || (year === todayYear && month < todayMonth)) {
      smartDefaultDay = calStats.totalCalendarDays;
    }
  }

  const requestedDay = Number(params.day);
  const selectedDay =
    Number.isFinite(requestedDay) && requestedDay >= 1
      ? Math.min(Math.floor(requestedDay), calStats.totalCalendarDays)
      : smartDefaultDay;

  let dailySummary: DashboardDailySummary | null = null;

  if (params.canSeeAttendance) {
    const selectedYmd = `${year}-${String(month).padStart(2, '0')}-${String(selectedDay).padStart(
      2,
      '0'
    )}`;
    const isFutureDate = selectedYmd > localTodayYmd;
    const shifts = listShifts();
    const shiftById = new Map<number, ShiftDefinition>();
    for (const s of shifts) shiftById.set(s.id, s);

    const dayAttendanceMap = new Map<string, AttendanceRecord>();
    for (const rec of monthAtt) {
      if (rec.day === selectedDay) dayAttendanceMap.set(rec.employeeId, rec);
    }

    const dayRosterMap = new Map<string, RosterEntry>();
    for (const entry of getMonthRosterEntries(params.monthKey)) {
      if (entry.day === selectedDay) dayRosterMap.set(entry.employeeId, entry);
    }

    let recordedCount = 0;
    let pendingFutureCount = 0;
    let presentCount = 0;
    let onTimePresentCount = 0;
    let halfDayCount = 0;
    let absentCount = 0;
    let leaveCount = 0;
    let weeklyOffCount = 0;
    let publicHolidayCount = 0;
    let lateCount = 0;
    let maxLateMinutes = 0;
    let totalLateMinutes = 0;
    let regularOtHours = 0;
    let holidayOtHours = 0;
    let totalOtHours = 0;
    let otWorkerCount = 0;
    let nightDutyCount = 0;

    const lateAll: DashboardAlertItem[] = [];
    const absentAll: DashboardAlertItem[] = [];
    const deptAgg = new Map<string, DashboardDeptBreakdownRow>();
    const shiftAgg = new Map<string, DashboardShiftBreakdownRow>();

    for (const emp of activeEmployees) {
      const existing = dayAttendanceMap.get(emp.employeeId);
      const resolved = resolveEmployeeDayRoster({
        year,
        month,
        day: selectedDay,
        employee: emp,
        monthWeeklyHolidays: cfg.weeklyHolidays,
        rosterEntry: dayRosterMap.get(emp.employeeId),
        shiftById,
      });

      const hasRecord = Boolean(existing);
      const isPendingFuture = isFutureDate && !hasRecord && !resolved.isWeeklyOff;
      const status: AttendanceStatus = existing
        ? existing.status
        : resolved.isWeeklyOff
          ? 'W'
          : 'P';
      const lateMinutes =
        existing && (status === 'P' || status === 'H')
          ? Math.max(0, Math.round(Number(existing.lateMinutes) || 0))
          : 0;
      const regOt = existing ? round2(Number(existing.regularOtHours) || 0) : 0;
      const holOt = existing ? round2(Number(existing.holidayOtHours) || 0) : 0;
      const totOt = round2(regOt + holOt);

      const shiftCode = resolved.isWeeklyOff ? 'OFF' : resolved.shift?.code || '';
      const shiftName = resolved.isWeeklyOff
        ? 'Weekly Off'
        : resolved.shift?.name || 'Unassigned Shift';
      const shiftWindow = resolved.shift
        ? `${resolved.shift.startTime} - ${resolved.shift.endTime}`
        : '';
      const isNightShift = !resolved.isWeeklyOff && Boolean(resolved.shift?.isNightShift);

      if (hasRecord) recordedCount += 1;

      const deptName = emp.department.trim() || 'General';
      const dEntry = deptAgg.get(deptName) ?? {
        department: deptName,
        total: 0,
        scheduled: 0,
        present: 0,
        halfDay: 0,
        absent: 0,
        leave: 0,
        late: 0,
        otHours: 0,
        pendingFuture: 0,
      };
      dEntry.total += 1;

      const shiftKey = resolved.isWeeklyOff
        ? 'OFF'
        : resolved.shift?.id != null
          ? `SHIFT_${resolved.shift.id}`
          : 'UNASSIGNED';
      const sEntry = shiftAgg.get(shiftKey) ?? {
        key: shiftKey,
        code: shiftCode,
        name: shiftName,
        window: shiftWindow,
        isNightShift,
        isWeeklyOff: resolved.isWeeklyOff,
        scheduled: 0,
        present: 0,
        halfDay: 0,
        absent: 0,
        leave: 0,
        late: 0,
        otHours: 0,
        pendingFuture: 0,
      };
      sEntry.scheduled += 1;

      if (isPendingFuture) {
        pendingFutureCount += 1;
        dEntry.pendingFuture += 1;
        sEntry.pendingFuture += 1;
      } else {
        if (status !== 'W' && status !== 'G') {
          dEntry.scheduled += 1;
        }
        const alertItem: DashboardAlertItem = {
          employeeId: emp.employeeId,
          name: emp.name,
          department: emp.department,
          status,
          shiftCode,
          shiftName,
          isWeeklyOff: resolved.isWeeklyOff,
          lateMinutes,
          inTime: status === 'A' ? '' : existing?.inTime || '',
        };

        if (status === 'P') {
          presentCount += 1;
          dEntry.present += 1;
          sEntry.present += 1;
          if (lateMinutes === 0) onTimePresentCount += 1;
        } else if (status === 'H') {
          halfDayCount += 1;
          dEntry.halfDay += 1;
          sEntry.halfDay += 1;
        } else if (status === 'A') {
          absentCount += 1;
          dEntry.absent += 1;
          sEntry.absent += 1;
          absentAll.push(alertItem);
        } else if (status === 'L') {
          leaveCount += 1;
          dEntry.leave += 1;
          sEntry.leave += 1;
          absentAll.push(alertItem);
        } else if (status === 'W') {
          weeklyOffCount += 1;
        } else if (status === 'G') {
          publicHolidayCount += 1;
        }

        if (lateMinutes > 0) {
          lateCount += 1;
          totalLateMinutes += lateMinutes;
          if (lateMinutes > maxLateMinutes) maxLateMinutes = lateMinutes;
          dEntry.late += 1;
          sEntry.late += 1;
          lateAll.push(alertItem);
        }

        if (totOt > 0) {
          otWorkerCount += 1;
          regularOtHours = round2(regularOtHours + regOt);
          holidayOtHours = round2(holidayOtHours + holOt);
          totalOtHours = round2(totalOtHours + totOt);
          dEntry.otHours = round2(dEntry.otHours + totOt);
          sEntry.otHours = round2(sEntry.otHours + totOt);
        }

        if (isNightShift && (status === 'P' || status === 'H')) {
          nightDutyCount += 1;
        }
      }

      deptAgg.set(deptName, dEntry);
      shiftAgg.set(shiftKey, sEntry);
    }

    lateAll.sort((a, b) => b.lateMinutes - a.lateMinutes || a.employeeId.localeCompare(b.employeeId));
    absentAll.sort((a, b) => {
      const rank = (st: AttendanceStatus) => (st === 'A' ? 0 : st === 'L' ? 1 : 2);
      const rDiff = rank(a.status) - rank(b.status);
      return rDiff !== 0 ? rDiff : a.employeeId.localeCompare(b.employeeId);
    });

    const qAlert = String(params.alertSearch || '').trim().toLowerCase();
    const limit = Math.min(500, Math.max(10, Math.floor(Number(params.alertLimit) || 300)));
    const filterAlerts = (list: DashboardAlertItem[]) => {
      const matched = qAlert
        ? list.filter(
            (i) =>
              i.name.toLowerCase().includes(qAlert) ||
              i.employeeId.toLowerCase().includes(qAlert) ||
              i.department.toLowerCase().includes(qAlert) ||
              i.shiftName.toLowerCase().includes(qAlert)
          )
        : list;
      return matched.slice(0, limit);
    };

    const scheduledWorkCount = presentCount + halfDayCount + absentCount + leaveCount;
    const effectivePresent = presentCount + halfDayCount * 0.5;
    const attendanceRate =
      scheduledWorkCount > 0 ? round2((effectivePresent / scheduledWorkCount) * 100) : 0;
    const attendedCount = presentCount + halfDayCount;
    const onTimeRate =
      attendedCount > 0 ? round2(((attendedCount - lateCount) / attendedCount) * 100) : 100;
    const avgLateMinutes = lateCount > 0 ? Math.round(totalLateMinutes / lateCount) : 0;

    dailySummary = {
      totalActive: activeEmployees.length,
      recordedCount,
      pendingFutureCount,
      scheduledWorkCount,
      presentCount,
      onTimePresentCount,
      halfDayCount,
      absentCount,
      leaveCount,
      weeklyOffCount,
      publicHolidayCount,
      attendanceRate,
      lateCount,
      onTimeRate,
      avgLateMinutes,
      maxLateMinutes,
      regularOtHours,
      holidayOtHours,
      totalOtHours,
      otWorkerCount,
      nightDutyCount,
      absentTotal: absentAll.length,
      lateTotal: lateAll.length,
      absentAndLeaveList: filterAlerts(absentAll),
      lateList: filterAlerts(lateAll),
      deptBreakdown: Array.from(deptAgg.values()).sort(
        (a, b) => b.scheduled - a.scheduled || b.total - a.total
      ),
      shiftBreakdown: Array.from(shiftAgg.values()).sort((a, b) => {
        if (a.isWeeklyOff !== b.isWeeklyOff) return a.isWeeklyOff ? 1 : -1;
        if (a.key === 'UNASSIGNED' && b.key !== 'UNASSIGNED') return 1;
        if (b.key === 'UNASSIGNED' && a.key !== 'UNASSIGNED') return -1;
        return b.scheduled - a.scheduled;
      }),
    };
  }

  const {scopedRows} = getScopedMonthSalaryRows(params.monthKey, params.allowedDepartments);
  const activeMonthRows = scopedRows.filter((r) => r.employee.status === 'Active');

  let totalGrossSalary = 0;
  let totalPresentDays = 0;
  let totalAbsentDays = 0;
  let workersWithPresence = 0;
  let workersWithAbsences = 0;
  let monthlyRegularOtHours = 0;
  let monthlyHolidayOtHours = 0;
  let totalOtAmount = 0;
  let totalBonus = 0;
  let totalDeduction = 0;
  let totalNetPayable = 0;
  const deptMonthMap = new Map<string, DashboardMonthlyDeptRow>();

  for (const row of activeMonthRows) {
    totalPresentDays = round2(totalPresentDays + row.effectivePresentDays);
    totalAbsentDays = round2(totalAbsentDays + row.effectiveAbsentDays);
    if (row.presentDays > 0 || row.halfDays > 0) workersWithPresence += 1;
    if (row.absentDays > 0 || row.halfDays > 0) workersWithAbsences += 1;
    monthlyRegularOtHours = round2(monthlyRegularOtHours + row.totalRegularOtHours);
    monthlyHolidayOtHours = round2(monthlyHolidayOtHours + row.totalHolidayOtHours);

    if (params.canSeeSalary) {
      totalGrossSalary = round2(totalGrossSalary + row.grossSalary);
      totalOtAmount = round2(totalOtAmount + row.totalOtAmount);
      totalBonus = round2(totalBonus + row.totalBonus);
      totalDeduction = round2(totalDeduction + row.totalDeduction);
      totalNetPayable = round2(totalNetPayable + row.netSalary);
    }

    const dept = row.employee.department;
    const prev = deptMonthMap.get(dept) ?? {
      department: dept,
      count: 0,
      gross: 0,
      otHours: 0,
      otAmount: 0,
      bonus: 0,
      deduction: 0,
      net: 0,
    };
    prev.count += 1;
    prev.otHours = round2(prev.otHours + row.totalRegularOtHours + row.totalHolidayOtHours);
    if (params.canSeeSalary) {
      prev.gross = round2(prev.gross + row.grossSalary);
      prev.otAmount = round2(prev.otAmount + row.totalOtAmount);
      prev.bonus = round2(prev.bonus + row.totalBonus);
      prev.deduction = round2(prev.deduction + row.totalDeduction);
      prev.net = round2(prev.net + row.netSalary);
    }
    deptMonthMap.set(dept, prev);
  }

  return {
    monthKey: params.monthKey,
    year,
    month,
    smartDefaultDay,
    selectedDay,
    totalCalendarDays: calStats.totalCalendarDays,
    activeEmployeeCount: activeEmployees.length,
    inactiveEmployeeCount,
    totalEmployeeCount: scopedAllEmployees.length,
    calStats,
    dailySummary,
    monthlySummary: {
      totalGrossSalary,
      totalPresentDays,
      totalAbsentDays,
      workersWithPresence,
      workersWithAbsences,
      monthlyOtHours: round2(monthlyRegularOtHours + monthlyHolidayOtHours),
      monthlyRegularOtHours,
      monthlyHolidayOtHours,
      totalOtAmount,
      totalBonus,
      totalDeduction,
      totalNetPayable,
      monthlyDeptRows: Array.from(deptMonthMap.values()).sort(
        (a, b) => b.net - a.net || b.count - a.count
      ),
    },
  };
}

export function getAuthoritativeMonthNetSalaryMap(monthKey: string): Map<string, number> {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) throw new Error(`Invalid monthKey: ${monthKey}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const cfg = getOrCreateMonthConfig(year, month);
  const netMap = new Map<string, number>();

  if (cfg.isLocked) {
    const snapshots = getMonthPayrollSnapshotMap(monthKey);
    if (snapshots.size > 0) {
      for (const [empId, snap] of snapshots.entries()) {
        netMap.set(empId, round2(Math.max(0, Number(snap.snapshot.netSalary) || 0)));
      }
      return netMap;
    }
  }

  const {rows} = computeMonthPayrollRows(monthKey);
  for (const row of rows) {
    netMap.set(row.employee.employeeId, round2(Math.max(0, Number(row.netSalary) || 0)));
  }
  return netMap;
}

export function freezeMonthPayrollSnapshots(
  monthKey: string,
  actorUsername = 'system',
  useExistingTransaction = false
): number {
  const {rows} = computeMonthPayrollRows(monthKey);

  const now = new Date().toISOString();
  const actor = String(actorUsername || '').slice(0, 80);
  const upsertStmt = db.prepare(`
    INSERT INTO monthly_payroll_snapshots (monthKey, employeeId, snapshotJson, frozenAt, frozenBy)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(monthKey, employeeId) DO UPDATE SET
      snapshotJson = excluded.snapshotJson,
      frozenAt = excluded.frozenAt,
      frozenBy = excluded.frozenBy
  `);

  if (!useExistingTransaction) db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare('DELETE FROM monthly_payroll_snapshots WHERE monthKey = ?').run(monthKey);
    for (const calc of rows) {
      upsertStmt.run(monthKey, calc.employee.employeeId, JSON.stringify(calc), now, actor);
    }
    if (!useExistingTransaction) db.exec('COMMIT;');
  } catch (err) {
    if (!useExistingTransaction) db.exec('ROLLBACK;');
    throw err;
  }

  return rows.length;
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

export function getEmployeePayrollSnapshotMap(employeeId: string): Map<string, MonthlyPayrollSnapshot> {
  const rows = db
    .prepare(
      `SELECT id, monthKey, employeeId, snapshotJson, frozenAt, frozenBy
       FROM monthly_payroll_snapshots
       WHERE employeeId = ?
       ORDER BY monthKey DESC`
    )
    .all(employeeId) as Array<Record<string, unknown>>;
  const map = new Map<string, MonthlyPayrollSnapshot>();
  for (const r of rows) {
    try {
      const snapshot = JSON.parse(String(r.snapshotJson || '{}')) as CalculatedSalaryRow;
      if (!snapshot || typeof snapshot !== 'object' || !snapshot.employee) continue;
      const mk = String(r.monthKey || '');
      map.set(mk, {
        id: Number(r.id),
        monthKey: mk,
        employeeId: String(r.employeeId || ''),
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
