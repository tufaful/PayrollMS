import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {backup, DatabaseSync} from 'node:sqlite';
import {
  calculateEmployeeRosterNightSummary,
  calculateEmployeeSalary,
  calculateGrossSalary,
  computeLoanDeductionForMonth,
  computeRecurringTotalsForMonth,
  getDaysInMonth,
  getMonthCalendarStats,
  getMonthKey,
  normalizeStaffCategory,
  normalizeTimeHHMM,
  resolveEmployeeDayRoster,
  formatStructuredBankSummary,
  parseLegacyBankInfo,
  round2,
  DEFAULT_LATE_POLICY_CONFIG,
  DEFAULT_PF_CONFIG,
  DEFAULT_ROLE_PERMISSIONS,
  DEFAULT_TAX_CONFIG,
  EMPTY_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  computeMonthlyPfContribution,
  type AppSettings,
  type AttendanceRecord,
  type AttendanceStatus,
  type CompanyPaymentAccount,
  type Department,
  type Designation,
  type DisbursementStatus,
  type Employee,
  type EmployeeIncrementRecord,
  type EmployeeLeaveBalance,
  type EmployeeLoan,
  type EmployeeRecurringItem,
  type EmployeeSettlement,
  type IncrementChangeType,
  type IncrementStatus,
  type LeaveCredit,
  type LeaveDaysPreview,
  type LeaveGenderRule,
  type LeaveQuotaConfig,
  type LeaveRequest,
  type LeaveStatus,
  type LeaveType,
  type LeaveTypeDefinition,
  type LoanRepayment,
  type LoanRepaymentSource,
  type LoanStatus,
  type LoanType,
  type LoginEventType,
  type LoginHistoryEntry,
  type MonthConfig,
  type MonthlyAdjustment,
  type PaymentMethodCategory,
  type PaymentMethodDefinition,
  type PermissionLevel,
  type PermissionModule,
  type PfLedgerEntry,
  type PfLedgerSource,
  type RecurringCalcMode,
  type RecurringItemType,
  type RoleDefinition,
  type RolePermissions,
  type RosterEntry,
  type SalaryArrear,
  type SalaryArrearStatus,
  type SalaryDisbursement,
  type SalaryGrade,
  type SettlementPreview,
  type SettlementSeparationType,
  type SettlementStatus,
  type ShiftColorKey,
  type ShiftDefinition,
  type TdsChallan,
  type TdsChallanStatus,
  type UserRole,
  type AuthUser,
  type UserSessionInfo,
  type AnnualLeaveCarryForwardPreviewItem,
  type CalculatedSalaryRow,
  type MonthlyPayrollSnapshot,
} from '../src/shared/payrollEngine.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, {recursive: true});
}

const DB_PATH = process.env.PAYROLL_DB_PATH
  ? path.resolve(process.env.PAYROLL_DB_PATH)
  : path.join(DATA_DIR, 'payroll.db');
const DB_DIR = path.dirname(DB_PATH);
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, {recursive: true});
}
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

let appDataRevision = Date.now();
let lastDataModifiedAt = new Date().toISOString();

export function bumpDataRevision(): number {
  appDataRevision = Math.max(Date.now(), appDataRevision + 1);
  lastDataModifiedAt = new Date().toISOString();
  return appDataRevision;
}

export function getCurrentDataRevision(): {revision: number; lastModifiedAt: string} {
  return {
    revision: appDataRevision,
    lastModifiedAt: lastDataModifiedAt,
  };
}

db.exec(`

  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employeeId TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    guardianName TEXT DEFAULT '',
    mobile TEXT DEFAULT '',
    nidNumber TEXT DEFAULT '',
    presentAddress TEXT DEFAULT '',
    permanentAddress TEXT DEFAULT '',
    staffCategory TEXT NOT NULL CHECK(staffCategory IN ('worker', 'staff', 'officer')) DEFAULT 'worker',
    salaryGradeId INTEGER DEFAULT NULL,
    department TEXT NOT NULL,
    designation TEXT NOT NULL,
    section TEXT DEFAULT '',
    joiningDate TEXT NOT NULL,
    basicSalary REAL NOT NULL DEFAULT 0,
    houseRent REAL NOT NULL DEFAULT 0,
    medicalAllowance REAL NOT NULL DEFAULT 0,
    transportAllowance REAL NOT NULL DEFAULT 0,
    otherAllowance REAL NOT NULL DEFAULT 0,
    bankInfo TEXT DEFAULT '',
    isNightAllowanceEligible INTEGER NOT NULL DEFAULT 1,
    isAttendanceBonusEligible INTEGER NOT NULL DEFAULT 1,
    attendanceBonusAmount REAL DEFAULT NULL,
    status TEXT NOT NULL CHECK(status IN ('Active', 'Inactive')) DEFAULT 'Active',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS month_configs (
    monthKey TEXT PRIMARY KEY,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    weeklyHolidays TEXT NOT NULL,
    regularOtRate REAL NOT NULL,
    holidayOtRate REAL NOT NULL,
    holidayOtMode TEXT NOT NULL CHECK(holidayOtMode IN ('multiplier', 'fixed')) DEFAULT 'multiplier',
    holidayOtMultiplier REAL NOT NULL DEFAULT 2,
    payableDaysMode TEXT NOT NULL CHECK(payableDaysMode IN ('fixed_30', 'calendar_days', 'working_days', 'custom')) DEFAULT 'fixed_30',
    customPayableDays INTEGER NOT NULL DEFAULT 30,
    attendanceDeductionEnabled INTEGER NOT NULL DEFAULT 1,
    deductionBasis TEXT NOT NULL CHECK(deductionBasis IN ('basic', 'gross')) DEFAULT 'basic',
    otFormulaMode TEXT NOT NULL CHECK(otFormulaMode IN ('fixed_rate', 'basic_based')) DEFAULT 'fixed_rate',
    defaultAttendanceBonus REAL NOT NULL DEFAULT 1000,
    isLocked INTEGER NOT NULL DEFAULT 0,
    dataHash TEXT DEFAULT '',
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monthKey TEXT NOT NULL,
    employeeId TEXT NOT NULL,
    day INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('P', 'A', 'H', 'W', 'L', 'G')),
    regularOtHours REAL NOT NULL DEFAULT 0,
    holidayOtHours REAL NOT NULL DEFAULT 0,
    inTime TEXT DEFAULT '',
    outTime TEXT DEFAULT '',
    lateMinutes INTEGER NOT NULL DEFAULT 0,
    compOffDays REAL NOT NULL DEFAULT 0,
    UNIQUE(monthKey, employeeId, day),
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE TABLE IF NOT EXISTS monthly_adjustments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monthKey TEXT NOT NULL,
    employeeId TEXT NOT NULL,
    extraRegularOtHours REAL NOT NULL DEFAULT 0,
    extraHolidayOtHours REAL NOT NULL DEFAULT 0,
    attendanceBonus REAL NOT NULL DEFAULT 0,
    attendanceBonusOverride REAL DEFAULT NULL,
    festivalBonus REAL NOT NULL DEFAULT 0,
    productionBonus REAL NOT NULL DEFAULT 0,
    nightAllowance REAL NOT NULL DEFAULT 0,
    otherBonus REAL NOT NULL DEFAULT 0,
    otherDeduction REAL NOT NULL DEFAULT 0,
    deductionNote TEXT DEFAULT '',
    updatedAt TEXT NOT NULL,
    UNIQUE(monthKey, employeeId),
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE TABLE IF NOT EXISTS departments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS designations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS salary_grades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL CHECK(category IN ('worker', 'staff', 'officer')),
    gradeName TEXT NOT NULL,
    designationHint TEXT DEFAULT '',
    basicSalary REAL NOT NULL DEFAULT 0,
    houseRent REAL NOT NULL DEFAULT 0,
    medicalAllowance REAL NOT NULL DEFAULT 0,
    transportAllowance REAL NOT NULL DEFAULT 0,
    otherAllowance REAL NOT NULL DEFAULT 0,
    sortOrder INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    UNIQUE(category, gradeName)
  );

  CREATE TABLE IF NOT EXISTS shifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    startTime TEXT NOT NULL,
    endTime TEXT NOT NULL,
    breakMinutes INTEGER NOT NULL DEFAULT 60,
    graceMinutes INTEGER NOT NULL DEFAULT 0,
    isNightShift INTEGER NOT NULL DEFAULT 0,
    nightAllowanceRate REAL NOT NULL DEFAULT 0,
    colorKey TEXT NOT NULL DEFAULT 'teal',
    sortOrder INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS roster_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monthKey TEXT NOT NULL,
    employeeId TEXT NOT NULL,
    day INTEGER NOT NULL,
    shiftId INTEGER DEFAULT NULL,
    isWeeklyOff INTEGER NOT NULL DEFAULT 0,
    note TEXT DEFAULT '',
    UNIQUE(monthKey, employeeId, day),
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monthKey TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    nameEn TEXT NOT NULL,
    nameBn TEXT NOT NULL,
    descriptionEn TEXT DEFAULT '',
    descriptionBn TEXT DEFAULT '',
    isSystem INTEGER NOT NULL DEFAULT 0,
    permissions TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    displayName TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'hr',
    passwordHash TEXT NOT NULL,
    isActive INTEGER NOT NULL DEFAULT 1,
    allowedDepartments TEXT NOT NULL DEFAULT '[]',
    mustChangePassword INTEGER NOT NULL DEFAULT 0,
    failedLoginAttempts INTEGER NOT NULL DEFAULT 0,
    lockedUntil TEXT DEFAULT NULL,
    lastLoginAt TEXT DEFAULT NULL,
    tokenVersion INTEGER NOT NULL DEFAULT 1,
    totpEnabled INTEGER NOT NULL DEFAULT 0,
    totpSecretEnc TEXT DEFAULT NULL,
    totpBackupCodesHash TEXT DEFAULT '[]',
    totpEnabledAt TEXT DEFAULT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS login_challenges (
    id TEXT PRIMARY KEY,
    userId INTEGER NOT NULL,
    username TEXT NOT NULL,
    isEnvAdmin INTEGER NOT NULL DEFAULT 0,
    failedAttempts INTEGER NOT NULL DEFAULT 0,
    expiresAt TEXT NOT NULL,
    consumedAt TEXT DEFAULT NULL,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS consumed_reauth_nonces (
    rid TEXT PRIMARY KEY,
    expiresAt TEXT NOT NULL,
    consumedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    jti TEXT UNIQUE NOT NULL,
    userId INTEGER NOT NULL,
    username TEXT NOT NULL,
    role TEXT NOT NULL,
    ipAddress TEXT DEFAULT '',
    userAgent TEXT DEFAULT '',
    createdAt TEXT NOT NULL,
    lastSeenAt TEXT NOT NULL,
    expiresAt TEXT NOT NULL,
    revokedAt TEXT DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS login_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER DEFAULT NULL,
    username TEXT NOT NULL,
    eventType TEXT NOT NULL,
    details TEXT DEFAULT '',
    ipAddress TEXT DEFAULT '',
    userAgent TEXT DEFAULT '',
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS payment_methods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    nameEn TEXT NOT NULL,
    nameBn TEXT NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('bank', 'mfs', 'cash', 'other')) DEFAULT 'other',
    requiresAccountNumber INTEGER NOT NULL DEFAULT 1,
    requiresBankDetails INTEGER NOT NULL DEFAULT 0,
    isActive INTEGER NOT NULL DEFAULT 1,
    isSystem INTEGER NOT NULL DEFAULT 0,
    sortOrder INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS company_payment_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    paymentMethodId INTEGER NOT NULL,
    bankOrProviderName TEXT DEFAULT '',
    branchName TEXT DEFAULT '',
    accountName TEXT DEFAULT '',
    accountNumber TEXT DEFAULT '',
    routingNumber TEXT DEFAULT '',
    isDefault INTEGER NOT NULL DEFAULT 0,
    isActive INTEGER NOT NULL DEFAULT 1,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    FOREIGN KEY(paymentMethodId) REFERENCES payment_methods(id) ON DELETE RESTRICT
  );

  CREATE TABLE IF NOT EXISTS salary_disbursements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monthKey TEXT NOT NULL,
    employeeId TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('paid', 'unpaid')) DEFAULT 'unpaid',
    paidAmount REAL NOT NULL DEFAULT 0,
    paymentMethodId INTEGER DEFAULT NULL,
    companyAccountId INTEGER DEFAULT NULL,
    paymentDate TEXT DEFAULT '',
    referenceNo TEXT DEFAULT '',
    note TEXT DEFAULT '',
    updatedBy TEXT DEFAULT '',
    updatedAt TEXT NOT NULL,
    UNIQUE(monthKey, employeeId),
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE TABLE IF NOT EXISTS employee_loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employeeId TEXT NOT NULL,
    loanType TEXT NOT NULL CHECK(loanType IN ('advance', 'loan')) DEFAULT 'advance',
    principalAmount REAL NOT NULL CHECK(principalAmount > 0),
    monthlyInstallment REAL NOT NULL CHECK(monthlyInstallment > 0),
    totalInstallments INTEGER NOT NULL DEFAULT 1,
    paidAmount REAL NOT NULL DEFAULT 0,
    startMonthKey TEXT NOT NULL,
    reason TEXT DEFAULT '',
    status TEXT NOT NULL CHECK(status IN ('active', 'paused', 'paid', 'cancelled')) DEFAULT 'active',
    createdBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE TABLE IF NOT EXISTS loan_repayments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    loanId INTEGER NOT NULL,
    employeeId TEXT NOT NULL,
    monthKey TEXT NOT NULL,
    amount REAL NOT NULL CHECK(amount > 0),
    source TEXT NOT NULL CHECK(source IN ('payroll', 'manual')) DEFAULT 'payroll',
    paymentMethod TEXT DEFAULT '',
    note TEXT DEFAULT '',
    recordedBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL,
    FOREIGN KEY(loanId) REFERENCES employee_loans(id) ON DELETE CASCADE,
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_employee_loans_emp ON employee_loans(employeeId);
  CREATE INDEX IF NOT EXISTS idx_loan_repayments_loan ON loan_repayments(loanId);
  CREATE INDEX IF NOT EXISTS idx_loan_repayments_month ON loan_repayments(monthKey);

  CREATE TABLE IF NOT EXISTS leave_quotas (
    year INTEGER PRIMARY KEY,
    annualQuota REAL NOT NULL DEFAULT 18,
    casualQuota REAL NOT NULL DEFAULT 10,
    sickQuota REAL NOT NULL DEFAULT 14,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS leave_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employeeId TEXT NOT NULL,
    leaveType TEXT NOT NULL CHECK(leaveType IN ('annual', 'casual', 'sick', 'unpaid')) DEFAULT 'casual',
    startDate TEXT NOT NULL,
    endDate TEXT NOT NULL,
    totalDays REAL NOT NULL CHECK(totalDays > 0),
    reason TEXT DEFAULT '',
    status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected', 'cancelled')) DEFAULT 'pending',
    reviewedBy TEXT DEFAULT '',
    reviewedAt TEXT DEFAULT '',
    reviewNote TEXT DEFAULT '',
    syncedToAttendance INTEGER NOT NULL DEFAULT 0,
    createdBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE TABLE IF NOT EXISTS employee_increments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employeeId TEXT NOT NULL,
    changeType TEXT NOT NULL CHECK(changeType IN ('increment', 'promotion', 'both', 'transfer')) DEFAULT 'increment',
    effectiveDate TEXT NOT NULL,
    prevBasic REAL NOT NULL DEFAULT 0,
    newBasic REAL NOT NULL DEFAULT 0,
    prevHouseRent REAL NOT NULL DEFAULT 0,
    newHouseRent REAL NOT NULL DEFAULT 0,
    prevMedical REAL NOT NULL DEFAULT 0,
    newMedical REAL NOT NULL DEFAULT 0,
    prevTransport REAL NOT NULL DEFAULT 0,
    newTransport REAL NOT NULL DEFAULT 0,
    prevOtherAllowance REAL NOT NULL DEFAULT 0,
    newOtherAllowance REAL NOT NULL DEFAULT 0,
    prevGross REAL NOT NULL DEFAULT 0,
    newGross REAL NOT NULL DEFAULT 0,
    prevDesignation TEXT DEFAULT '',
    newDesignation TEXT DEFAULT '',
    prevDepartment TEXT DEFAULT '',
    newDepartment TEXT DEFAULT '',
    prevSalaryGradeId INTEGER DEFAULT NULL,
    newSalaryGradeId INTEGER DEFAULT NULL,
    reason TEXT DEFAULT '',
    appliedToProfile INTEGER NOT NULL DEFAULT 1,
    recordedBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL,
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE TABLE IF NOT EXISTS employee_settlements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employeeId TEXT NOT NULL,
    employeeName TEXT NOT NULL,
    department TEXT DEFAULT '',
    designation TEXT DEFAULT '',
    joiningDate TEXT DEFAULT '',
    separationType TEXT NOT NULL CHECK(separationType IN ('resigned', 'terminated', 'retired', 'other')) DEFAULT 'resigned',
    lastWorkingDay TEXT NOT NULL,
    settlementMonthKey TEXT NOT NULL,
    workedDaysInMonth REAL NOT NULL DEFAULT 0,
    payableDaysInMonth REAL NOT NULL DEFAULT 30,
    proRataBasic REAL NOT NULL DEFAULT 0,
    proRataGross REAL NOT NULL DEFAULT 0,
    overtimeAmount REAL NOT NULL DEFAULT 0,
    bonusAmount REAL NOT NULL DEFAULT 0,
    leaveEncashmentDays REAL NOT NULL DEFAULT 0,
    leaveEncashmentAmount REAL NOT NULL DEFAULT 0,
    serviceBenefitAmount REAL NOT NULL DEFAULT 0,
    otherAddition REAL NOT NULL DEFAULT 0,
    attendanceDeduction REAL NOT NULL DEFAULT 0,
    loanRecoveryAmount REAL NOT NULL DEFAULT 0,
    taxDeduction REAL NOT NULL DEFAULT 0,
    otherDeduction REAL NOT NULL DEFAULT 0,
    grossSettlement REAL NOT NULL DEFAULT 0,
    totalDeduction REAL NOT NULL DEFAULT 0,
    netPayable REAL NOT NULL DEFAULT 0,
    note TEXT DEFAULT '',
    status TEXT NOT NULL CHECK(status IN ('draft', 'finalized')) DEFAULT 'draft',
    loansSettled INTEGER NOT NULL DEFAULT 0,
    employeeDeactivated INTEGER NOT NULL DEFAULT 0,
    finalizedBy TEXT DEFAULT '',
    finalizedAt TEXT DEFAULT '',
    createdBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_leave_requests_emp ON leave_requests(employeeId);
  CREATE INDEX IF NOT EXISTS idx_leave_requests_dates ON leave_requests(startDate, endDate);
  CREATE INDEX IF NOT EXISTS idx_employee_increments_emp ON employee_increments(employeeId);
  CREATE INDEX IF NOT EXISTS idx_employee_settlements_emp ON employee_settlements(employeeId);

  CREATE TABLE IF NOT EXISTS leave_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    nameEn TEXT NOT NULL,
    nameBn TEXT NOT NULL,
    defaultQuota REAL NOT NULL DEFAULT 0,
    isPaid INTEGER NOT NULL DEFAULT 1,
    genderRule TEXT NOT NULL CHECK(genderRule IN ('all', 'female', 'male')) DEFAULT 'all',
    allowHalfDay INTEGER NOT NULL DEFAULT 1,
    isSystem INTEGER NOT NULL DEFAULT 0,
    isActive INTEGER NOT NULL DEFAULT 1,
    sortOrder INTEGER NOT NULL DEFAULT 10,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS leave_credits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employeeId TEXT NOT NULL,
    year INTEGER NOT NULL,
    leaveTypeCode TEXT NOT NULL,
    days REAL NOT NULL,
    reason TEXT DEFAULT '',
    grantedBy TEXT DEFAULT '',
    sourceRef TEXT DEFAULT '',
    createdAt TEXT NOT NULL,
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE TABLE IF NOT EXISTS employee_recurring_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employeeId TEXT NOT NULL,
    itemType TEXT NOT NULL CHECK(itemType IN ('allowance', 'deduction')) DEFAULT 'allowance',
    name TEXT NOT NULL,
    calcMode TEXT NOT NULL CHECK(calcMode IN ('fixed', 'percent_basic')) DEFAULT 'fixed',
    amount REAL NOT NULL CHECK(amount >= 0),
    startMonthKey TEXT NOT NULL,
    endMonthKey TEXT DEFAULT NULL,
    isActive INTEGER NOT NULL DEFAULT 1,
    note TEXT DEFAULT '',
    createdBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE TABLE IF NOT EXISTS salary_arrears (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employeeId TEXT NOT NULL,
    incrementId INTEGER DEFAULT NULL,
    fromDate TEXT NOT NULL,
    toDate TEXT NOT NULL,
    monthsCount REAL NOT NULL DEFAULT 1,
    monthlyDiff REAL NOT NULL DEFAULT 0,
    amount REAL NOT NULL CHECK(amount >= 0),
    targetMonthKey TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending', 'posted')) DEFAULT 'pending',
    note TEXT DEFAULT '',
    createdBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL,
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE TABLE IF NOT EXISTS pf_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monthKey TEXT NOT NULL,
    employeeId TEXT NOT NULL,
    employeeShare REAL NOT NULL DEFAULT 0,
    employerShare REAL NOT NULL DEFAULT 0,
    source TEXT NOT NULL CHECK(source IN ('payroll', 'manual', 'settlement', 'profit', 'withdrawal')) DEFAULT 'payroll',
    note TEXT DEFAULT '',
    recordedBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL,
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tds_challans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monthKey TEXT NOT NULL,
    challanNumber TEXT DEFAULT '',
    depositDate TEXT DEFAULT '',
    bankName TEXT DEFAULT '',
    branchName TEXT DEFAULT '',
    amount REAL NOT NULL DEFAULT 0 CHECK(amount >= 0),
    employeeCount INTEGER NOT NULL DEFAULT 0 CHECK(employeeCount >= 0),
    status TEXT NOT NULL CHECK(status IN ('deposited', 'pending')) DEFAULT 'deposited',
    note TEXT DEFAULT '',
    recordedBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS employee_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employeeId TEXT NOT NULL,
    docType TEXT NOT NULL DEFAULT 'other',
    title TEXT NOT NULL,
    originalFilename TEXT NOT NULL,
    storedFilename TEXT NOT NULL,
    mimeType TEXT NOT NULL,
    sizeBytes INTEGER NOT NULL DEFAULT 0,
    uploadedBy TEXT DEFAULT '',
    uploadedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS monthly_payroll_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monthKey TEXT NOT NULL,
    employeeId TEXT NOT NULL,
    snapshotJson TEXT NOT NULL,
    frozenAt TEXT NOT NULL,
    frozenBy TEXT DEFAULT '',
    UNIQUE(monthKey, employeeId),
    FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_leave_credits_emp_year ON leave_credits(employeeId, year);
  CREATE INDEX IF NOT EXISTS idx_recurring_items_emp ON employee_recurring_items(employeeId);
  CREATE INDEX IF NOT EXISTS idx_salary_arrears_emp ON salary_arrears(employeeId);
  CREATE INDEX IF NOT EXISTS idx_salary_arrears_target ON salary_arrears(targetMonthKey, status);
  CREATE INDEX IF NOT EXISTS idx_pf_ledger_emp ON pf_ledger(employeeId);
  CREATE INDEX IF NOT EXISTS idx_pf_ledger_month ON pf_ledger(monthKey);
  CREATE INDEX IF NOT EXISTS idx_tds_challans_month ON tds_challans(monthKey);
  CREATE INDEX IF NOT EXISTS idx_tds_challans_status ON tds_challans(status);
  CREATE INDEX IF NOT EXISTS idx_employee_documents_emp ON employee_documents(employeeId);
  CREATE INDEX IF NOT EXISTS idx_monthly_payroll_snapshots_month ON monthly_payroll_snapshots(monthKey);
  CREATE INDEX IF NOT EXISTS idx_monthly_payroll_snapshots_emp ON monthly_payroll_snapshots(employeeId);
`);

function ensureEmployeeColumns(): void {
  const columns = db.prepare('PRAGMA table_info(employees)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('nidNumber')) {
    db.exec("ALTER TABLE employees ADD COLUMN nidNumber TEXT DEFAULT ''");
  }
  if (!existing.has('presentAddress')) {
    db.exec("ALTER TABLE employees ADD COLUMN presentAddress TEXT DEFAULT ''");
  }
  if (!existing.has('permanentAddress')) {
    db.exec("ALTER TABLE employees ADD COLUMN permanentAddress TEXT DEFAULT ''");
  }
  if (!existing.has('staffCategory')) {
    db.exec("ALTER TABLE employees ADD COLUMN staffCategory TEXT NOT NULL DEFAULT 'worker'");
  }
  if (!existing.has('salaryGradeId')) {
    db.exec('ALTER TABLE employees ADD COLUMN salaryGradeId INTEGER DEFAULT NULL');
  }
  if (!existing.has('defaultShiftId')) {
    db.exec('ALTER TABLE employees ADD COLUMN defaultShiftId INTEGER DEFAULT NULL');
  }
  if (!existing.has('defaultOffDays')) {
    db.exec("ALTER TABLE employees ADD COLUMN defaultOffDays TEXT DEFAULT '[]'");
  }
  if (!existing.has('photo')) {
    db.exec("ALTER TABLE employees ADD COLUMN photo TEXT DEFAULT ''");
  }
  if (!existing.has('dob')) {
    db.exec("ALTER TABLE employees ADD COLUMN dob TEXT DEFAULT ''");
  }
  if (!existing.has('gender')) {
    db.exec("ALTER TABLE employees ADD COLUMN gender TEXT DEFAULT ''");
  }
  if (!existing.has('bloodGroup')) {
    db.exec("ALTER TABLE employees ADD COLUMN bloodGroup TEXT DEFAULT ''");
  }
  if (!existing.has('emergencyContactName')) {
    db.exec("ALTER TABLE employees ADD COLUMN emergencyContactName TEXT DEFAULT ''");
  }
  if (!existing.has('emergencyContactMobile')) {
    db.exec("ALTER TABLE employees ADD COLUMN emergencyContactMobile TEXT DEFAULT ''");
  }
  if (!existing.has('emergencyContactRelation')) {
    db.exec("ALTER TABLE employees ADD COLUMN emergencyContactRelation TEXT DEFAULT ''");
  }
  if (!existing.has('nomineeName')) {
    db.exec("ALTER TABLE employees ADD COLUMN nomineeName TEXT DEFAULT ''");
  }
  if (!existing.has('nomineeRelation')) {
    db.exec("ALTER TABLE employees ADD COLUMN nomineeRelation TEXT DEFAULT ''");
  }
  if (!existing.has('nomineeMobile')) {
    db.exec("ALTER TABLE employees ADD COLUMN nomineeMobile TEXT DEFAULT ''");
  }
  if (!existing.has('nomineeNid')) {
    db.exec("ALTER TABLE employees ADD COLUMN nomineeNid TEXT DEFAULT ''");
  }
  if (!existing.has('education')) {
    db.exec("ALTER TABLE employees ADD COLUMN education TEXT DEFAULT ''");
  }
  if (!existing.has('experienceDetails')) {
    db.exec("ALTER TABLE employees ADD COLUMN experienceDetails TEXT DEFAULT ''");
  }
  if (!existing.has('punchCardId')) {
    db.exec("ALTER TABLE employees ADD COLUMN punchCardId TEXT DEFAULT ''");
  }
  if (!existing.has('isNightAllowanceEligible')) {
    db.exec('ALTER TABLE employees ADD COLUMN isNightAllowanceEligible INTEGER NOT NULL DEFAULT 1');
  }
  if (!existing.has('isAttendanceBonusEligible')) {
    db.exec('ALTER TABLE employees ADD COLUMN isAttendanceBonusEligible INTEGER NOT NULL DEFAULT 1');
  }
  if (!existing.has('attendanceBonusAmount')) {
    db.exec('ALTER TABLE employees ADD COLUMN attendanceBonusAmount REAL DEFAULT NULL');
  }
  if (!existing.has('paymentMethodId')) {
    db.exec('ALTER TABLE employees ADD COLUMN paymentMethodId INTEGER DEFAULT NULL');
  }
  if (!existing.has('bankName')) {
    db.exec("ALTER TABLE employees ADD COLUMN bankName TEXT DEFAULT ''");
  }
  if (!existing.has('branchName')) {
    db.exec("ALTER TABLE employees ADD COLUMN branchName TEXT DEFAULT ''");
  }
  if (!existing.has('accountHolderName')) {
    db.exec("ALTER TABLE employees ADD COLUMN accountHolderName TEXT DEFAULT ''");
  }
  if (!existing.has('accountNumber')) {
    db.exec("ALTER TABLE employees ADD COLUMN accountNumber TEXT DEFAULT ''");
  }
  if (!existing.has('routingNumber')) {
    db.exec("ALTER TABLE employees ADD COLUMN routingNumber TEXT DEFAULT ''");
  }
  if (!existing.has('isPfEnrolled')) {
    db.exec('ALTER TABLE employees ADD COLUMN isPfEnrolled INTEGER NOT NULL DEFAULT 1');
  }
  if (!existing.has('isTaxExempt')) {
    db.exec('ALTER TABLE employees ADD COLUMN isTaxExempt INTEGER NOT NULL DEFAULT 0');
  }
  if (!existing.has('monthlyTaxOverride')) {
    db.exec('ALTER TABLE employees ADD COLUMN monthlyTaxOverride REAL DEFAULT NULL');
  }
  if (!existing.has('isOvertimeEligible')) {
    db.exec('ALTER TABLE employees ADD COLUMN isOvertimeEligible INTEGER NOT NULL DEFAULT 1');
  }
  if (!existing.has('email')) {
    db.exec("ALTER TABLE employees ADD COLUMN email TEXT DEFAULT ''");
  }
  if (!existing.has('maritalStatus')) {
    db.exec("ALTER TABLE employees ADD COLUMN maritalStatus TEXT DEFAULT ''");
  }
  if (!existing.has('nationality')) {
    db.exec("ALTER TABLE employees ADD COLUMN nationality TEXT DEFAULT ''");
  }
  if (!existing.has('passportOrBirthNo')) {
    db.exec("ALTER TABLE employees ADD COLUMN passportOrBirthNo TEXT DEFAULT ''");
  }
  if (!existing.has('religion')) {
    db.exec("ALTER TABLE employees ADD COLUMN religion TEXT DEFAULT ''");
  }
  if (!existing.has('employmentType')) {
    db.exec("ALTER TABLE employees ADD COLUMN employmentType TEXT DEFAULT 'permanent'");
  }
  if (!existing.has('confirmationDate')) {
    db.exec("ALTER TABLE employees ADD COLUMN confirmationDate TEXT DEFAULT ''");
  }
  if (!existing.has('contractEndDate')) {
    db.exec("ALTER TABLE employees ADD COLUMN contractEndDate TEXT DEFAULT ''");
  }
  if (!existing.has('noticePeriodDays')) {
    db.exec('ALTER TABLE employees ADD COLUMN noticePeriodDays INTEGER DEFAULT NULL');
  }
  if (!existing.has('workLocation')) {
    db.exec("ALTER TABLE employees ADD COLUMN workLocation TEXT DEFAULT ''");
  }
  if (!existing.has('reportingManagerId')) {
    db.exec("ALTER TABLE employees ADD COLUMN reportingManagerId TEXT DEFAULT ''");
  }
  if (!existing.has('tinNumber')) {
    db.exec("ALTER TABLE employees ADD COLUMN tinNumber TEXT DEFAULT ''");
  }
  if (!existing.has('taxZone')) {
    db.exec("ALTER TABLE employees ADD COLUMN taxZone TEXT DEFAULT ''");
  }
  if (!existing.has('pfJoinDate')) {
    db.exec("ALTER TABLE employees ADD COLUMN pfJoinDate TEXT DEFAULT ''");
  }
  if (!existing.has('pfMemberId')) {
    db.exec("ALTER TABLE employees ADD COLUMN pfMemberId TEXT DEFAULT ''");
  }
}

function ensureMonthConfigColumns(): void {
  const columns = db.prepare('PRAGMA table_info(month_configs)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('defaultAttendanceBonus')) {
    db.exec('ALTER TABLE month_configs ADD COLUMN defaultAttendanceBonus REAL NOT NULL DEFAULT 1000');
  }
}

function ensureLeaveIncrementSettlementColumns(): void {
  const leaveCols = new Set(
    (db.prepare('PRAGMA table_info(leave_requests)').all() as {name: string}[]).map((c) => c.name)
  );
  if (!leaveCols.has('isHalfDay')) {
    db.exec('ALTER TABLE leave_requests ADD COLUMN isHalfDay INTEGER NOT NULL DEFAULT 0');
  }
  if (!leaveCols.has('excludeHolidays')) {
    db.exec('ALTER TABLE leave_requests ADD COLUMN excludeHolidays INTEGER NOT NULL DEFAULT 1');
  }

  const incCols = new Set(
    (db.prepare('PRAGMA table_info(employee_increments)').all() as {name: string}[]).map((c) => c.name)
  );
  if (!incCols.has('status')) {
    db.exec("ALTER TABLE employee_increments ADD COLUMN status TEXT NOT NULL DEFAULT 'applied'");
  }
  if (!incCols.has('appliedAt')) {
    db.exec("ALTER TABLE employee_increments ADD COLUMN appliedAt TEXT DEFAULT ''");
  }
  if (!incCols.has('revertedAt')) {
    db.exec("ALTER TABLE employee_increments ADD COLUMN revertedAt TEXT DEFAULT ''");
  }

  const settleCols = new Set(
    (db.prepare('PRAGMA table_info(employee_settlements)').all() as {name: string}[]).map((c) => c.name)
  );
  if (!settleCols.has('leaveEncashmentDivisor')) {
    db.exec('ALTER TABLE employee_settlements ADD COLUMN leaveEncashmentDivisor INTEGER NOT NULL DEFAULT 30');
  }
  if (!settleCols.has('pfPayoutAmount')) {
    db.exec('ALTER TABLE employee_settlements ADD COLUMN pfPayoutAmount REAL NOT NULL DEFAULT 0');
  }
  if (!settleCols.has('pfSettled')) {
    db.exec('ALTER TABLE employee_settlements ADD COLUMN pfSettled INTEGER NOT NULL DEFAULT 0');
  }
  if (!settleCols.has('taxDeduction')) {
    db.exec('ALTER TABLE employee_settlements ADD COLUMN taxDeduction REAL NOT NULL DEFAULT 0');
  }

  // Drop old CHECK constraint on leave_requests.leaveType so custom leave types work cleanly
  const lrTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'leave_requests'")
    .get() as {sql?: string} | undefined;
  if (lrTable?.sql && lrTable.sql.includes("CHECK(leaveType IN")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN;');
    try {
      db.exec(`
        CREATE TABLE leave_requests_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          employeeId TEXT NOT NULL,
          leaveType TEXT NOT NULL DEFAULT 'casual',
          startDate TEXT NOT NULL,
          endDate TEXT NOT NULL,
          totalDays REAL NOT NULL CHECK(totalDays > 0),
          isHalfDay INTEGER NOT NULL DEFAULT 0,
          excludeHolidays INTEGER NOT NULL DEFAULT 1,
          reason TEXT DEFAULT '',
          status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected', 'cancelled')) DEFAULT 'pending',
          reviewedBy TEXT DEFAULT '',
          reviewedAt TEXT DEFAULT '',
          reviewNote TEXT DEFAULT '',
          syncedToAttendance INTEGER NOT NULL DEFAULT 0,
          createdBy TEXT DEFAULT '',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL,
          FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
        );
        INSERT INTO leave_requests_new (
          id, employeeId, leaveType, startDate, endDate, totalDays, isHalfDay, excludeHolidays,
          reason, status, reviewedBy, reviewedAt, reviewNote, syncedToAttendance,
          createdBy, createdAt, updatedAt
        )
        SELECT
          id, employeeId, leaveType, startDate, endDate, totalDays,
          COALESCE(isHalfDay, 0), COALESCE(excludeHolidays, 1),
          reason, status, reviewedBy, reviewedAt, reviewNote, syncedToAttendance,
          createdBy, createdAt, updatedAt
        FROM leave_requests;
        DROP TABLE leave_requests;
        ALTER TABLE leave_requests_new RENAME TO leave_requests;
        CREATE INDEX IF NOT EXISTS idx_leave_requests_emp ON leave_requests(employeeId);
        CREATE INDEX IF NOT EXISTS idx_leave_requests_dates ON leave_requests(startDate, endDate);
      `);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  ensureLeaveTypesSeeded();
}

function ensureLeaveTypesSeeded(): void {
  const now = new Date().toISOString();
  const seeds: Array<{
    code: string;
    nameEn: string;
    nameBn: string;
    defaultQuota: number;
    isPaid: number;
    genderRule: LeaveGenderRule;
    allowHalfDay: number;
    isSystem: number;
    sortOrder: number;
  }> = [
    {code: 'annual', nameEn: 'Annual / Earned Leave', nameBn: 'বার্ষিক / অর্জিত ছুটি', defaultQuota: 18, isPaid: 1, genderRule: 'all', allowHalfDay: 1, isSystem: 1, sortOrder: 1},
    {code: 'casual', nameEn: 'Casual Leave', nameBn: 'নৈমিত্তিক ছুটি', defaultQuota: 10, isPaid: 1, genderRule: 'all', allowHalfDay: 1, isSystem: 1, sortOrder: 2},
    {code: 'sick', nameEn: 'Sick Leave', nameBn: 'অসুস্থতা ছুটি', defaultQuota: 14, isPaid: 1, genderRule: 'all', allowHalfDay: 1, isSystem: 1, sortOrder: 3},
    {code: 'unpaid', nameEn: 'Leave Without Pay', nameBn: 'বিনা বেতনে ছুটি', defaultQuota: 0, isPaid: 0, genderRule: 'all', allowHalfDay: 1, isSystem: 1, sortOrder: 4},
    {code: 'maternity', nameEn: 'Maternity Leave', nameBn: 'মাতৃত্বকালীন ছুটি', defaultQuota: 112, isPaid: 1, genderRule: 'female', allowHalfDay: 0, isSystem: 0, sortOrder: 5},
    {code: 'paternity', nameEn: 'Paternity Leave', nameBn: 'পিতৃত্বকালীন ছুটি', defaultQuota: 7, isPaid: 1, genderRule: 'male', allowHalfDay: 0, isSystem: 0, sortOrder: 6},
    {code: 'comp_off', nameEn: 'Compensatory Off', nameBn: 'বদলি ছুটি (Comp-Off)', defaultQuota: 0, isPaid: 1, genderRule: 'all', allowHalfDay: 1, isSystem: 0, sortOrder: 7},
  ];
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO leave_types (
      code, nameEn, nameBn, defaultQuota, isPaid, genderRule, allowHalfDay, isSystem, isActive, sortOrder, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `);
  for (const s of seeds) {
    stmt.run(s.code, s.nameEn, s.nameBn, s.defaultQuota, s.isPaid, s.genderRule, s.allowHalfDay, s.isSystem, s.sortOrder, now, now);
  }
}

function ensureAdjustmentColumns(): void {
  const columns = db.prepare('PRAGMA table_info(monthly_adjustments)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('attendanceBonusOverride')) {
    db.exec('ALTER TABLE monthly_adjustments ADD COLUMN attendanceBonusOverride REAL DEFAULT NULL');
  }
}

function ensureShiftColumns(): void {
  const columns = db.prepare('PRAGMA table_info(shifts)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('graceMinutes')) {
    db.exec('ALTER TABLE shifts ADD COLUMN graceMinutes INTEGER NOT NULL DEFAULT 0');
  }
}

function ensureAttendanceColumns(): void {
  const columns = db.prepare('PRAGMA table_info(attendance)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('inTime')) {
    db.exec("ALTER TABLE attendance ADD COLUMN inTime TEXT DEFAULT ''");
  }
  if (!existing.has('outTime')) {
    db.exec("ALTER TABLE attendance ADD COLUMN outTime TEXT DEFAULT ''");
  }
  if (!existing.has('lateMinutes')) {
    db.exec('ALTER TABLE attendance ADD COLUMN lateMinutes INTEGER NOT NULL DEFAULT 0');
  }
  if (!existing.has('compOffDays')) {
    db.exec('ALTER TABLE attendance ADD COLUMN compOffDays REAL NOT NULL DEFAULT 0');
  }
}

function ensureLeaveCreditsColumns(): void {
  const columns = db.prepare('PRAGMA table_info(leave_credits)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('sourceRef')) {
    db.exec("ALTER TABLE leave_credits ADD COLUMN sourceRef TEXT DEFAULT ''");
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_leave_credits_source_ref ON leave_credits(sourceRef)');
}

function ensureThreeCategoryConstraints(): void {
  const sgMaster = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'salary_grades'")
    .get() as {sql?: string} | undefined;
  const empMaster = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'employees'")
    .get() as {sql?: string} | undefined;

  const needsSgMigration = Boolean(sgMaster?.sql && !sgMaster.sql.includes("'officer'"));
  const needsEmpMigration = Boolean(empMaster?.sql && !empMaster.sql.includes("'officer'"));
  if (!needsSgMigration && !needsEmpMigration) return;

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN;');
  try {
    if (needsSgMigration) {
      db.exec(`
        CREATE TABLE salary_grades_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          category TEXT NOT NULL CHECK(category IN ('worker', 'staff', 'officer')),
          gradeName TEXT NOT NULL,
          designationHint TEXT DEFAULT '',
          basicSalary REAL NOT NULL DEFAULT 0,
          houseRent REAL NOT NULL DEFAULT 0,
          medicalAllowance REAL NOT NULL DEFAULT 0,
          transportAllowance REAL NOT NULL DEFAULT 0,
          otherAllowance REAL NOT NULL DEFAULT 0,
          sortOrder INTEGER NOT NULL DEFAULT 0,
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL,
          UNIQUE(category, gradeName)
        );
        INSERT INTO salary_grades_new (
          id, category, gradeName, designationHint, basicSalary, houseRent,
          medicalAllowance, transportAllowance, otherAllowance, sortOrder, createdAt, updatedAt
        )
        SELECT
          id, category, gradeName, designationHint, basicSalary, houseRent,
          medicalAllowance, transportAllowance, otherAllowance, sortOrder, createdAt, updatedAt
        FROM salary_grades;
        DROP TABLE salary_grades;
        ALTER TABLE salary_grades_new RENAME TO salary_grades;
      `);
    }

    if (needsEmpMigration) {
      db.exec(`
        CREATE TABLE employees_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          employeeId TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          guardianName TEXT DEFAULT '',
          mobile TEXT DEFAULT '',
          nidNumber TEXT DEFAULT '',
          presentAddress TEXT DEFAULT '',
          permanentAddress TEXT DEFAULT '',
          staffCategory TEXT NOT NULL CHECK(staffCategory IN ('worker', 'staff', 'officer')) DEFAULT 'worker',
          salaryGradeId INTEGER DEFAULT NULL,
          defaultShiftId INTEGER DEFAULT NULL,
          defaultOffDays TEXT DEFAULT '[]',
          department TEXT NOT NULL,
          designation TEXT NOT NULL,
          section TEXT DEFAULT '',
          joiningDate TEXT NOT NULL,
          basicSalary REAL NOT NULL DEFAULT 0,
          houseRent REAL NOT NULL DEFAULT 0,
          medicalAllowance REAL NOT NULL DEFAULT 0,
          transportAllowance REAL NOT NULL DEFAULT 0,
          otherAllowance REAL NOT NULL DEFAULT 0,
          bankInfo TEXT DEFAULT '',
          status TEXT NOT NULL CHECK(status IN ('Active', 'Inactive')) DEFAULT 'Active',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        INSERT INTO employees_new (
          id, employeeId, name, guardianName, mobile, nidNumber, presentAddress, permanentAddress,
          staffCategory, salaryGradeId, defaultShiftId, defaultOffDays, department, designation, section, joiningDate, basicSalary,
          houseRent, medicalAllowance, transportAllowance, otherAllowance, bankInfo, status, createdAt, updatedAt
        )
        SELECT
          id, employeeId, name, guardianName, mobile, nidNumber, presentAddress, permanentAddress,
          staffCategory, salaryGradeId, defaultShiftId, COALESCE(defaultOffDays, '[]'), department, designation, section, joiningDate, basicSalary,
          houseRent, medicalAllowance, transportAllowance, otherAllowance, bankInfo, status, createdAt, updatedAt
        FROM employees;
        DROP TABLE employees;
        ALTER TABLE employees_new RENAME TO employees;
      `);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

function ensureUsersAndRolesSchema(): void {
  const tableRow = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as {sql?: string} | undefined;

  if (tableRow?.sql && tableRow.sql.includes("CHECK(role IN")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN;');
    try {
      db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT UNIQUE NOT NULL,
          displayName TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'hr',
          passwordHash TEXT NOT NULL,
          isActive INTEGER NOT NULL DEFAULT 1,
          allowedDepartments TEXT NOT NULL DEFAULT '[]',
          mustChangePassword INTEGER NOT NULL DEFAULT 0,
          failedLoginAttempts INTEGER NOT NULL DEFAULT 0,
          lockedUntil TEXT DEFAULT NULL,
          lastLoginAt TEXT DEFAULT NULL,
          tokenVersion INTEGER NOT NULL DEFAULT 1,
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        INSERT INTO users_new (
          id, username, displayName, role, passwordHash, isActive, createdAt, updatedAt
        )
        SELECT id, username, displayName, role, passwordHash, isActive, createdAt, updatedAt
        FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  const userCols = db.prepare('PRAGMA table_info(users)').all() as {name: string}[];
  const userColSet = new Set(userCols.map((c) => c.name));
  if (!userColSet.has('allowedDepartments')) {
    db.exec("ALTER TABLE users ADD COLUMN allowedDepartments TEXT NOT NULL DEFAULT '[]'");
  }
  if (!userColSet.has('mustChangePassword')) {
    db.exec('ALTER TABLE users ADD COLUMN mustChangePassword INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColSet.has('failedLoginAttempts')) {
    db.exec('ALTER TABLE users ADD COLUMN failedLoginAttempts INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColSet.has('lockedUntil')) {
    db.exec('ALTER TABLE users ADD COLUMN lockedUntil TEXT DEFAULT NULL');
  }
  if (!userColSet.has('lastLoginAt')) {
    db.exec('ALTER TABLE users ADD COLUMN lastLoginAt TEXT DEFAULT NULL');
  }
  if (!userColSet.has('tokenVersion')) {
    db.exec('ALTER TABLE users ADD COLUMN tokenVersion INTEGER NOT NULL DEFAULT 1');
  }
  if (!userColSet.has('totpEnabled')) {
    db.exec('ALTER TABLE users ADD COLUMN totpEnabled INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColSet.has('totpSecretEnc')) {
    db.exec('ALTER TABLE users ADD COLUMN totpSecretEnc TEXT DEFAULT NULL');
  }
  if (!userColSet.has('totpBackupCodesHash')) {
    db.exec("ALTER TABLE users ADD COLUMN totpBackupCodesHash TEXT DEFAULT '[]'");
  }
  if (!userColSet.has('totpEnabledAt')) {
    db.exec('ALTER TABLE users ADD COLUMN totpEnabledAt TEXT DEFAULT NULL');
  }

  const auditCols = db.prepare('PRAGMA table_info(audit_logs)').all() as {name: string}[];
  const auditColSet = new Set(auditCols.map((c) => c.name));
  if (!auditColSet.has('actorUsername')) {
    db.exec("ALTER TABLE audit_logs ADD COLUMN actorUsername TEXT DEFAULT ''");
  }
  if (!auditColSet.has('targetUsername')) {
    db.exec("ALTER TABLE audit_logs ADD COLUMN targetUsername TEXT DEFAULT ''");
  }
}

function ensurePfLedgerExtendedSources(): void {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'pf_ledger'")
    .get() as {sql?: string} | undefined;
  const ddl = String(row?.sql || '');
  if (!ddl || (ddl.includes("'profit'") && ddl.includes("'withdrawal'"))) {
    return;
  }
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE;');
  try {
    db.exec(`
      CREATE TABLE pf_ledger_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        monthKey TEXT NOT NULL,
        employeeId TEXT NOT NULL,
        employeeShare REAL NOT NULL DEFAULT 0,
        employerShare REAL NOT NULL DEFAULT 0,
        source TEXT NOT NULL CHECK(source IN ('payroll', 'manual', 'settlement', 'profit', 'withdrawal')) DEFAULT 'payroll',
        note TEXT DEFAULT '',
        recordedBy TEXT DEFAULT '',
        createdAt TEXT NOT NULL,
        FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
      );
      INSERT INTO pf_ledger_new (id, monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt)
      SELECT id, monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt FROM pf_ledger;
      DROP TABLE pf_ledger;
      ALTER TABLE pf_ledger_new RENAME TO pf_ledger;
      CREATE INDEX IF NOT EXISTS idx_pf_ledger_emp ON pf_ledger(employeeId);
      CREATE INDEX IF NOT EXISTS idx_pf_ledger_month ON pf_ledger(monthKey);
    `);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

ensureThreeCategoryConstraints();
ensureEmployeeColumns();
ensureMonthConfigColumns();
ensureLeaveIncrementSettlementColumns();
ensureAdjustmentColumns();
ensureShiftColumns();
ensureAttendanceColumns();
ensureLeaveCreditsColumns();
ensureUsersAndRolesSchema();
ensurePfLedgerExtendedSources();

export const LOG_RETENTION_LIMITS = {
  loginHistory: 5000,
  securityAuditLogs: 5000,
  generalAuditLogs: 10000,
} as const;

export const LOG_DISPLAY_LIMITS = {
  securityLogsApi: 500,
  perUserModalLogs: 100,
  bootstrapAuditLogs: 200,
  monthlySettingsLogs: 50,
} as const;

const SECURITY_AUDIT_WHERE_SQL =
  "(action LIKE 'USER_%' OR action LIKE 'ROLE_%' OR action LIKE 'AUTH_%' OR action LIKE 'SESSION_%')";

function isSecurityAuditAction(action: string): boolean {
  const upper = String(action || '').toUpperCase();
  return (
    upper.startsWith('USER_') ||
    upper.startsWith('ROLE_') ||
    upper.startsWith('AUTH_') ||
    upper.startsWith('SESSION_')
  );
}

export function pruneLoginHistory(): void {
  db.prepare(
    `DELETE FROM login_history
     WHERE id NOT IN (
       SELECT id FROM login_history ORDER BY id DESC LIMIT ?
     )`
  ).run(LOG_RETENTION_LIMITS.loginHistory);
}

export function pruneSecurityAuditLogs(): void {
  db.prepare(
    `DELETE FROM audit_logs
     WHERE ${SECURITY_AUDIT_WHERE_SQL}
       AND id NOT IN (
         SELECT id FROM audit_logs
         WHERE ${SECURITY_AUDIT_WHERE_SQL}
         ORDER BY id DESC LIMIT ?
       )`
  ).run(LOG_RETENTION_LIMITS.securityAuditLogs);
}

export function pruneGeneralAuditLogs(): void {
  db.prepare(
    `DELETE FROM audit_logs
     WHERE NOT ${SECURITY_AUDIT_WHERE_SQL}
       AND id NOT IN (
         SELECT id FROM audit_logs
         WHERE NOT ${SECURITY_AUDIT_WHERE_SQL}
         ORDER BY id DESC LIMIT ?
       )`
  ).run(LOG_RETENTION_LIMITS.generalAuditLogs);
}

export function pruneAllLogs(): void {
  pruneLoginHistory();
  pruneSecurityAuditLogs();
  pruneGeneralAuditLogs();
}

pruneAllLogs();

export const DEFAULT_DEPARTMENTS = [
  'Sewing',
  'Cutting',
  'Finishing',
  'Quality',
  'Iron',
  'Packing',
  'Store',
  'Maintenance',
  'Admin & Compliance',
];

export function ensureDepartmentsInitialized(): void {
  const now = new Date().toISOString();
  const seededFlag = db.prepare("SELECT value FROM meta WHERE key = 'departments_seeded_v1'").get();
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM departments').get() as {cnt: number};
  const insertDept = db.prepare(
    'INSERT OR IGNORE INTO departments (name, createdAt, updatedAt) VALUES (?, ?, ?)'
  );

  if (!seededFlag && countRow.cnt === 0) {
    for (const deptName of DEFAULT_DEPARTMENTS) {
      insertDept.run(deptName, now, now);
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('departments_seeded_v1', '1')").run();
  } else if (countRow.cnt > 0 && !seededFlag) {
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('departments_seeded_v1', '1')").run();
  }

  // Ensure any existing employee departments are also registered in departments table
  const empDepts = db
    .prepare("SELECT DISTINCT department FROM employees WHERE TRIM(department) != ''")
    .all() as {department: string}[];
  for (const row of empDepts) {
    insertDept.run(row.department.trim(), now, now);
  }
}

export const DEFAULT_DESIGNATIONS = [
  'Helper',
  'Junior Operator',
  'Operator',
  'Senior Operator',
  'Cutting Master',
  'Quality Inspector',
  'Iron Man',
  'Folder / Packer',
  'Store Keeper',
  'Mechanic / Electrician',
  'Senior Technician',
  'Office Assistant / Security',
  'Supervisor',
  'Line Chief',
  'Floor In-Charge',
  'Junior Officer',
  'Officer',
  'Senior Officer',
  'Assistant Manager',
  'Manager',
];

export function ensureDesignationsInitialized(): void {
  const now = new Date().toISOString();
  const seededFlag = db.prepare("SELECT value FROM meta WHERE key = 'designations_seeded_v1'").get();
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM designations').get() as {cnt: number};
  const insertDesig = db.prepare(
    'INSERT OR IGNORE INTO designations (name, createdAt, updatedAt) VALUES (?, ?, ?)'
  );

  if (!seededFlag && countRow.cnt === 0) {
    for (const desigName of DEFAULT_DESIGNATIONS) {
      insertDesig.run(desigName, now, now);
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('designations_seeded_v1', '1')").run();
  } else if (countRow.cnt > 0 && !seededFlag) {
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('designations_seeded_v1', '1')").run();
  }

  // Ensure any existing employee designations are also registered in designations table
  const empDesigs = db
    .prepare("SELECT DISTINCT designation FROM employees WHERE TRIM(designation) != ''")
    .all() as {designation: string}[];
  for (const row of empDesigs) {
    insertDesig.run(row.designation.trim(), now, now);
  }
}

export const DEFAULT_SALARY_GRADES: Omit<
  SalaryGrade,
  'id' | 'employeeCount' | 'createdAt' | 'updatedAt'
>[] = [
  // Schedule A — Workers Division - RMG Minimum Wage Gazette 2023
  {
    category: 'worker',
    gradeName: 'Grade 1',
    designationHint: 'Senior Operator, Senior Cutter, Senior Quality Inspector',
    basicSalary: 8390,
    houseRent: 4195,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 1,
  },
  {
    category: 'worker',
    gradeName: 'Grade 2',
    designationHint: 'Operator, Cutter Man, Quality Inspector, Iron Man',
    basicSalary: 7882,
    houseRent: 3941,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 2,
  },
  {
    category: 'worker',
    gradeName: 'Grade 3',
    designationHint: 'Junior Operator, Assistant Cutter, Folder / Packer',
    basicSalary: 7400,
    houseRent: 3700,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 3,
  },
  {
    category: 'worker',
    gradeName: 'Grade 4',
    designationHint: 'Helper / Probationary General Worker',
    basicSalary: 6700,
    houseRent: 3350,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 4,
  },
  // Schedule B — Staff Division - RMG Gazette 2023
  {
    category: 'staff',
    gradeName: 'Staff Grade 1',
    designationHint: 'Senior Accountant, Head Storekeeper, Senior Officer',
    basicSalary: 10900,
    houseRent: 5450,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 1,
  },
  {
    category: 'staff',
    gradeName: 'Staff Grade 2',
    designationHint: 'Supervisor, Senior Clerk, QC In-Charge',
    basicSalary: 9000,
    houseRent: 4500,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 2,
  },
  {
    category: 'staff',
    gradeName: 'Staff Grade 3',
    designationHint: 'Junior Clerk, Store Assistant, Office Assistant',
    basicSalary: 8500,
    houseRent: 4250,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 3,
  },
  {
    category: 'staff',
    gradeName: 'Staff Grade 4',
    designationHint: 'Office Helper, Peon, Security Guard',
    basicSalary: 7500,
    houseRent: 3750,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 4,
  },
  // Officers Division - Editable Default Executive & Officer Grades
  {
    category: 'officer',
    gradeName: 'Officer Grade 1 (Manager)',
    designationHint: 'Manager, Production Manager, Factory In-Charge',
    basicSalary: 28000,
    houseRent: 14000,
    medicalAllowance: 1500,
    transportAllowance: 1500,
    otherAllowance: 2000,
    sortOrder: 1,
  },
  {
    category: 'officer',
    gradeName: 'Officer Grade 2 (Senior Officer)',
    designationHint: 'Assistant Manager, Senior Officer, Compliance Officer',
    basicSalary: 20000,
    houseRent: 10000,
    medicalAllowance: 1000,
    transportAllowance: 1000,
    otherAllowance: 1500,
    sortOrder: 2,
  },
  {
    category: 'officer',
    gradeName: 'Officer Grade 3 (Officer)',
    designationHint: 'Admin Officer, HR/Accounts Officer, IE Officer',
    basicSalary: 15000,
    houseRent: 7500,
    medicalAllowance: 750,
    transportAllowance: 750,
    otherAllowance: 1250,
    sortOrder: 3,
  },
  {
    category: 'officer',
    gradeName: 'Officer Grade 4 (Junior Officer)',
    designationHint: 'Junior Officer, Trainee Executive',
    basicSalary: 12000,
    houseRent: 6000,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 4,
  },
];

export function ensureSalaryGradesInitialized(): void {
  const seededFlag = db.prepare("SELECT value FROM meta WHERE key = 'grades_seeded_v1'").get();
  const officerSeededFlag = db
    .prepare("SELECT value FROM meta WHERE key = 'grades_officer_seeded_v1'")
    .get();
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM salary_grades').get() as {cnt: number};

  const now = new Date().toISOString();
  const insertGrade = db.prepare(`
    INSERT OR IGNORE INTO salary_grades (
      category, gradeName, designationHint, basicSalary, houseRent,
      medicalAllowance, transportAllowance, otherAllowance, sortOrder, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  if (!seededFlag && countRow.cnt === 0) {
    for (const g of DEFAULT_SALARY_GRADES) {
      insertGrade.run(
        g.category,
        g.gradeName,
        g.designationHint,
        g.basicSalary,
        g.houseRent,
        g.medicalAllowance,
        g.transportAllowance,
        g.otherAllowance,
        g.sortOrder,
        now,
        now
      );
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_seeded_v1', '1')").run();
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_officer_seeded_v1', '1')"
    ).run();
    return;
  }

  // Upgrade path for existing installations: seed default Officer grades if none exist yet
  if (!officerSeededFlag) {
    const officerCount = db
      .prepare("SELECT COUNT(*) as cnt FROM salary_grades WHERE category = 'officer'")
      .get() as {cnt: number};
    if (officerCount.cnt === 0) {
      for (const g of DEFAULT_SALARY_GRADES.filter((item) => item.category === 'officer')) {
        insertGrade.run(
          g.category,
          g.gradeName,
          g.designationHint,
          g.basicSalary,
          g.houseRent,
          g.medicalAllowance,
          g.transportAllowance,
          g.otherAllowance,
          g.sortOrder,
          now,
          now
        );
      }
    }
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_officer_seeded_v1', '1')"
    ).run();
  }
}

export function resetSalaryGradesToGazette2023(): SalaryGrade[] {
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE employees SET salaryGradeId = NULL').run();
    db.exec('DELETE FROM salary_grades');
    const insertGrade = db.prepare(`
      INSERT INTO salary_grades (
        category, gradeName, designationHint, basicSalary, houseRent,
        medicalAllowance, transportAllowance, otherAllowance, sortOrder, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const g of DEFAULT_SALARY_GRADES) {
      insertGrade.run(
        g.category,
        g.gradeName,
        g.designationHint,
        g.basicSalary,
        g.houseRent,
        g.medicalAllowance,
        g.transportAllowance,
        g.otherAllowance,
        g.sortOrder,
        now,
        now
      );
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_seeded_v1', '1')").run();
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_officer_seeded_v1', '1')"
    ).run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return listSalaryGrades();
}

export function listSalaryGrades(): SalaryGrade[] {
  const rows = db
    .prepare(
      `SELECT
        sg.id,
        sg.category,
        sg.gradeName,
        sg.designationHint,
        sg.basicSalary,
        sg.houseRent,
        sg.medicalAllowance,
        sg.transportAllowance,
        sg.otherAllowance,
        sg.sortOrder,
        sg.createdAt,
        sg.updatedAt,
        COUNT(e.id) AS employeeCount
      FROM salary_grades sg
      LEFT JOIN employees e ON e.salaryGradeId = sg.id
      GROUP BY sg.id
      ORDER BY sg.category ASC, sg.sortOrder ASC, sg.id ASC`
    )
    .all() as unknown as SalaryGrade[];
  return rows.map((r) => ({
    ...r,
    category: normalizeStaffCategory(r.category),
    basicSalary: Number(r.basicSalary) || 0,
    houseRent: Number(r.houseRent) || 0,
    medicalAllowance: Number(r.medicalAllowance) || 0,
    transportAllowance: Number(r.transportAllowance) || 0,
    otherAllowance: Number(r.otherAllowance) || 0,
    sortOrder: Number(r.sortOrder) || 0,
    employeeCount: Number(r.employeeCount) || 0,
  }));
}

export function listDepartments(): Department[] {
  const rows = db
    .prepare(
      `SELECT
        d.id,
        d.name,
        d.createdAt,
        d.updatedAt,
        COUNT(e.id) AS employeeCount,
        COALESCE(SUM(CASE WHEN e.status = 'Active' THEN 1 ELSE 0 END), 0) AS activeCount,
        COALESCE(SUM(CASE WHEN e.status = 'Inactive' THEN 1 ELSE 0 END), 0) AS inactiveCount
      FROM departments d
      LEFT JOIN employees e ON e.department = d.name
      GROUP BY d.id, d.name, d.createdAt, d.updatedAt
      ORDER BY d.id ASC`
    )
    .all() as unknown as Department[];
  return rows;
}

export function listDesignations(): Designation[] {
  const rows = db
    .prepare(
      `SELECT
        d.id,
        d.name,
        d.createdAt,
        d.updatedAt,
        COUNT(e.id) AS employeeCount,
        COALESCE(SUM(CASE WHEN e.status = 'Active' THEN 1 ELSE 0 END), 0) AS activeCount,
        COALESCE(SUM(CASE WHEN e.status = 'Inactive' THEN 1 ELSE 0 END), 0) AS inactiveCount
      FROM designations d
      LEFT JOIN employees e ON e.designation = d.name
      GROUP BY d.id, d.name, d.createdAt, d.updatedAt
      ORDER BY d.id ASC`
    )
    .all() as unknown as Designation[];
  return rows;
}

export const DEFAULT_SHIFTS: Omit<
  ShiftDefinition,
  'id' | 'employeeCount' | 'createdAt' | 'updatedAt'
>[] = [
  {
    code: 'D',
    name: 'Morning / General Shift (Day)',
    startTime: '08:00',
    endTime: '17:00',
    breakMinutes: 60,
    graceMinutes: 15,
    isNightShift: false,
    nightAllowanceRate: 0,
    colorKey: 'teal',
    sortOrder: 1,
  },
  {
    code: 'E',
    name: 'Evening Shift',
    startTime: '14:00',
    endTime: '22:00',
    breakMinutes: 30,
    graceMinutes: 15,
    isNightShift: false,
    nightAllowanceRate: 0,
    colorKey: 'amber',
    sortOrder: 2,
  },
  {
    code: 'N',
    name: 'Night Shift',
    startTime: '22:00',
    endTime: '06:00',
    breakMinutes: 60,
    graceMinutes: 15,
    isNightShift: true,
    nightAllowanceRate: 100,
    colorKey: 'indigo',
    sortOrder: 3,
  },
];

const VALID_SHIFT_COLORS = new Set<ShiftColorKey>([
  'teal',
  'sky',
  'indigo',
  'amber',
  'violet',
  'rose',
  'slate',
]);

export function normalizeShiftColor(val: unknown): ShiftColorKey {
  if (typeof val === 'string' && VALID_SHIFT_COLORS.has(val as ShiftColorKey)) {
    return val as ShiftColorKey;
  }
  return 'teal';
}

export function ensureShiftsInitialized(): void {
  const seededFlag = db.prepare("SELECT value FROM meta WHERE key = 'shifts_seeded_v1'").get();
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM shifts').get() as {cnt: number};
  if (!seededFlag && countRow.cnt === 0) {
    const now = new Date().toISOString();
    const insertShift = db.prepare(`
      INSERT OR IGNORE INTO shifts (
        code, name, startTime, endTime, breakMinutes, graceMinutes, isNightShift,
        nightAllowanceRate, colorKey, sortOrder, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const s of DEFAULT_SHIFTS) {
      insertShift.run(
        s.code,
        s.name,
        s.startTime,
        s.endTime,
        s.breakMinutes,
        s.graceMinutes ?? 15,
        s.isNightShift ? 1 : 0,
        s.nightAllowanceRate,
        s.colorKey,
        s.sortOrder,
        now,
        now
      );
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('shifts_seeded_v1', '1')").run();
  }
}

export function listShifts(): ShiftDefinition[] {
  const rows = db
    .prepare(
      `SELECT
        s.id,
        s.code,
        s.name,
        s.startTime,
        s.endTime,
        s.breakMinutes,
        s.graceMinutes,
        s.isNightShift,
        s.nightAllowanceRate,
        s.colorKey,
        s.sortOrder,
        s.createdAt,
        s.updatedAt,
        COUNT(e.id) AS employeeCount
      FROM shifts s
      LEFT JOIN employees e ON e.defaultShiftId = s.id
      GROUP BY s.id
      ORDER BY s.sortOrder ASC, s.id ASC`
    )
    .all() as unknown as Record<string, unknown>[];

  return rows.map((r) => ({
    id: Number(r.id),
    code: String(r.code),
    name: String(r.name),
    startTime: String(r.startTime),
    endTime: String(r.endTime),
    breakMinutes: Number(r.breakMinutes) || 0,
    graceMinutes: Number(r.graceMinutes) || 0,
    isNightShift: Boolean(r.isNightShift),
    nightAllowanceRate: Number(r.nightAllowanceRate) || 0,
    colorKey: normalizeShiftColor(r.colorKey),
    sortOrder: Number(r.sortOrder) || 0,
    employeeCount: Number(r.employeeCount) || 0,
    createdAt: String(r.createdAt || ''),
    updatedAt: String(r.updatedAt || ''),
  }));
}

export function getMonthRosterEntries(monthKey: string): RosterEntry[] {
  const rows = db
    .prepare(
      'SELECT monthKey, employeeId, day, shiftId, isWeeklyOff, note FROM roster_entries WHERE monthKey = ? ORDER BY employeeId, day'
    )
    .all(monthKey) as unknown as Record<string, unknown>[];

  return rows.map((r) => ({
    monthKey: String(r.monthKey),
    employeeId: String(r.employeeId),
    day: Number(r.day),
    shiftId: r.shiftId != null ? Number(r.shiftId) : null,
    isWeeklyOff: Boolean(r.isWeeklyOff),
    note: String(r.note || ''),
  }));
}

export function parseDefaultOffDays(val: unknown): number[] {
  if (Array.isArray(val)) {
    return Array.from(
      new Set(val.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
    ).sort((a, b) => a - b);
  }
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val) as unknown;
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(parsed.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
        ).sort((a, b) => a - b);
      }
    } catch {
      return [];
    }
  }
  return [];
}

export function syncRosterToAttendanceAndNightAllowance(
  year: number,
  month: number,
  options: {
    syncHolidays?: boolean;
    syncNightAllowance?: boolean;
    overwriteManualAttendance?: boolean;
    employeeIds?: string[];
  } = {}
): {updatedAttendanceCells: number; updatedNightEmployees: number} {
  const {
    syncHolidays = true,
    syncNightAllowance = true,
    overwriteManualAttendance = false,
    employeeIds,
  } = options;

  const monthKey = getMonthKey(year, month);
  const cfg = getOrCreateMonthConfig(year, month);
  const totalDays = getDaysInMonth(year, month);
  const allEmployees = listEmployees().filter((e) => e.status === 'Active');
  const targetSet =
    employeeIds && employeeIds.length > 0 ? new Set(employeeIds) : null;
  const targetEmployees = targetSet
    ? allEmployees.filter((e) => targetSet.has(e.employeeId))
    : allEmployees;

  const shifts = listShifts();
  const shiftById = new Map<number, ShiftDefinition>();
  for (const s of shifts) shiftById.set(s.id, s);

  const rosterEntries = getMonthRosterEntries(monthKey);
  const rosterByEmpDay = new Map<string, RosterEntry>();
  for (const r of rosterEntries) {
    rosterByEmpDay.set(`${r.employeeId}__${r.day}`, r);
  }

  let updatedAttendanceCells = 0;
  let updatedNightEmployees = 0;

  if (syncHolidays) {
    const currentAtt = getMonthAttendance(monthKey);
    const attByEmpDay = new Map<string, AttendanceRecord>();
    for (const a of currentAtt) {
      attByEmpDay.set(`${a.employeeId}__${a.day}`, a);
    }

    const upsertAtt = db.prepare(
      `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, compOffDays)
       VALUES (?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
         status = excluded.status,
         regularOtHours = excluded.regularOtHours,
         holidayOtHours = excluded.holidayOtHours,
         compOffDays = 0`
    );

    for (const emp of targetEmployees) {
      for (let d = 1; d <= totalDays; d++) {
        const resolved = resolveEmployeeDayRoster({
          year,
          month,
          day: d,
          employee: emp,
          monthWeeklyHolidays: cfg.weeklyHolidays,
          rosterEntry: rosterByEmpDay.get(`${emp.employeeId}__${d}`),
          shiftById,
        });
        const existing = attByEmpDay.get(`${emp.employeeId}__${d}`);
        if (resolved.isWeeklyOff) {
          if (!existing || existing.status === 'P' || overwriteManualAttendance) {
            upsertAtt.run(
              monthKey,
              emp.employeeId,
              d,
              'W',
              0,
              existing ? existing.holidayOtHours : 0
            );
            if (existing) {
              syncAttendanceCompOffCredit({
                monthKey,
                employeeId: emp.employeeId,
                day: d,
                status: 'W',
                compOffDays: 0,
              });
            }
            updatedAttendanceCells++;
          }
        } else {
          if (!existing || existing.status === 'W' || overwriteManualAttendance) {
            upsertAtt.run(
              monthKey,
              emp.employeeId,
              d,
              'P',
              existing ? existing.regularOtHours : 0,
              0
            );
            if (existing) {
              syncAttendanceCompOffCredit({
                monthKey,
                employeeId: emp.employeeId,
                day: d,
                status: 'P',
                compOffDays: 0,
              });
            }
            updatedAttendanceCells++;
          }
        }
      }
    }
  }

  if (syncNightAllowance) {
    const freshAtt = getMonthAttendance(monthKey);
    const attByEmp = new Map<string, AttendanceRecord[]>();
    for (const rec of freshAtt) {
      const list = attByEmp.get(rec.employeeId);
      if (list) list.push(rec);
      else attByEmp.set(rec.employeeId, [rec]);
    }

    const existingAdj = new Map<string, MonthlyAdjustment>();
    for (const adj of getMonthAdjustments(monthKey)) {
      existingAdj.set(adj.employeeId, adj);
    }

    const now = new Date().toISOString();
    const upsertAdj = db.prepare(
      `INSERT INTO monthly_adjustments (
        monthKey, employeeId, extraRegularOtHours, extraHolidayOtHours,
        attendanceBonus, attendanceBonusOverride, festivalBonus, productionBonus, nightAllowance,
        otherBonus, otherDeduction, deductionNote, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(monthKey, employeeId) DO UPDATE SET
        nightAllowance = excluded.nightAllowance,
        updatedAt = excluded.updatedAt`
    );

    for (const emp of targetEmployees) {
      const empRoster = rosterEntries.filter((r) => r.employeeId === emp.employeeId);
      const summary = calculateEmployeeRosterNightSummary({
        employee: emp,
        config: cfg,
        attendanceList: attByEmp.get(emp.employeeId) || [],
        rosterEntries: empRoster,
        shifts,
      });
      const prevAdj = existingAdj.get(emp.employeeId);
      const prevNight = prevAdj?.nightAllowance ?? 0;
      if (prevNight !== summary.nightAllowanceAmount || (summary.nightAllowanceAmount > 0 && !prevAdj)) {
        upsertAdj.run(
          monthKey,
          emp.employeeId,
          prevAdj?.extraRegularOtHours ?? 0,
          prevAdj?.extraHolidayOtHours ?? 0,
          prevAdj?.attendanceBonus ?? 0,
          prevAdj?.attendanceBonusOverride ?? null,
          prevAdj?.festivalBonus ?? 0,
          prevAdj?.productionBonus ?? 0,
          summary.nightAllowanceAmount,
          prevAdj?.otherBonus ?? 0,
          prevAdj?.otherDeduction ?? 0,
          prevAdj?.deductionNote ?? '',
          now
        );
        updatedNightEmployees++;
      }
    }
  }

  refreshMonthHashIfUnlocked(monthKey);
  return {updatedAttendanceCells, updatedNightEmployees};
}

export const DEFAULT_SETTINGS: AppSettings = {
  factoryName: 'Corporate HR & Payroll',
  factoryAddress: '',
  factoryLogo: '',
  defaultWeeklyHolidays: [5], // Friday
  regularOtRate: 65,
  holidayOtRate: 130,
  holidayOtMode: 'multiplier',
  holidayOtMultiplier: 2,
  payableDaysMode: 'fixed_30',
  customPayableDays: 30,
  attendanceDeductionEnabled: true,
  deductionBasis: 'basic',
  otFormulaMode: 'fixed_rate',
  defaultAttendanceBonus: 1000,
  currency: 'BDT',
  currencySymbol: '',
  language: 'en',
  idleTimeoutMinutes: 15,
  bankAdvice: {
    preparedByName: '',
    preparedByTitle: 'HR & Payroll Officer',
    checkedByName: '',
    checkedByTitle: 'Accounts Manager',
    authorizedByName: '',
    authorizedByTitle: 'Managing Director / Director',
    defaultSubject: 'Request for Salary Disbursement via Bank Transfer / MFS',
    defaultFooterNote: 'Please debit our company account and credit the respective employee accounts as listed above.',
  },
  taxConfig: {...DEFAULT_TAX_CONFIG, slabs: DEFAULT_TAX_CONFIG.slabs.map((s) => ({...s}))},
  pfConfig: {...DEFAULT_PF_CONFIG},
  latePolicyConfig: {...DEFAULT_LATE_POLICY_CONFIG},
};

export function normalizeIdleTimeoutMinutes(value: unknown): number {
  const num = Number(value);
  if (num === 0 || num === 5 || num === 10 || num === 15 || num === 30 || num === 60) {
    return num;
  }
  return 15;
}

export function normalizeTaxConfig(raw: unknown): AppSettings['taxConfig'] {
  if (!raw || typeof raw !== 'object') {
    return {...DEFAULT_TAX_CONFIG, slabs: DEFAULT_TAX_CONFIG.slabs.map((s) => ({...s}))};
  }
  const obj = raw as Record<string, unknown>;
  const slabs = Array.isArray(obj.slabs)
    ? obj.slabs
        .map((s) => {
          const item = s as Record<string, unknown>;
          const upTo =
            item.upToAnnualAmount === null || item.upToAnnualAmount === undefined || String(item.upToAnnualAmount).trim() === ''
              ? null
              : Math.max(0, Number(item.upToAnnualAmount) || 0);
          return {
            upToAnnualAmount: upTo === 0 ? null : upTo,
            ratePercent: Math.max(0, Math.min(100, Number(item.ratePercent) || 0)),
          };
        })
        .slice(0, 12)
    : DEFAULT_TAX_CONFIG.slabs.map((s) => ({...s}));
  return {
    enabled: Boolean(obj.enabled),
    basis: obj.basis === 'basic' ? 'basic' : 'gross',
    annualExemptionAmount: Math.max(0, Number(obj.annualExemptionAmount) || 0),
    slabs: slabs.length > 0 ? slabs : DEFAULT_TAX_CONFIG.slabs.map((s) => ({...s})),
  };
}

export function normalizePfConfig(raw: unknown): AppSettings['pfConfig'] {
  if (!raw || typeof raw !== 'object') return {...DEFAULT_PF_CONFIG};
  const obj = raw as Record<string, unknown>;
  return {
    enabled: Boolean(obj.enabled),
    basis: obj.basis === 'gross' ? 'gross' : 'basic',
    employeeContributionPercent: Math.max(0, Math.min(100, Number(obj.employeeContributionPercent) || 0)),
    employerContributionPercent: Math.max(0, Math.min(100, Number(obj.employerContributionPercent) || 0)),
  };
}

export function normalizeLatePolicyConfig(raw: unknown): AppSettings['latePolicyConfig'] {
  if (!raw || typeof raw !== 'object') return {...DEFAULT_LATE_POLICY_CONFIG};
  const obj = raw as Record<string, unknown>;
  const maxRaw =
    obj.maxPenaltyDaysPerMonth === null || obj.maxPenaltyDaysPerMonth === undefined || String(obj.maxPenaltyDaysPerMonth).trim() === ''
      ? null
      : Math.max(0, Number(obj.maxPenaltyDaysPerMonth) || 0);
  return {
    enabled: Boolean(obj.enabled),
    lateDaysPerPenalty: Math.max(1, Math.floor(Number(obj.lateDaysPerPenalty) || 3)),
    deductDaysPerPenalty: Math.max(0, Number(obj.deductDaysPerPenalty) || 0),
    basis: obj.basis === 'gross' ? 'gross' : 'basic',
    maxPenaltyDaysPerMonth: maxRaw,
  };
}

export function getSettings(): AppSettings {
  const row = db.prepare('SELECT data FROM settings WHERE id = 1').get() as {data: string} | undefined;
  if (!row) {
    const defaultSettings = {...DEFAULT_SETTINGS, language: 'en' as const};
    db.prepare('INSERT INTO settings (id, data) VALUES (1, ?)').run(JSON.stringify(defaultSettings));
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('default_lang_en_v1', '1')").run();
    return defaultSettings;
  }
  try {
    const parsed = JSON.parse(row.data) as Partial<AppSettings>;
    const langMigrated = db
      .prepare("SELECT value FROM meta WHERE key = 'default_lang_en_v1'")
      .get();
    if (!langMigrated) {
      const merged = {
        ...DEFAULT_SETTINGS,
        ...parsed,
        language: 'en' as const,
        idleTimeoutMinutes: normalizeIdleTimeoutMinutes(parsed.idleTimeoutMinutes),
        taxConfig: normalizeTaxConfig(parsed.taxConfig),
        pfConfig: normalizePfConfig(parsed.pfConfig),
        latePolicyConfig: normalizeLatePolicyConfig(parsed.latePolicyConfig),
      };
      db.prepare(
        'INSERT INTO settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data'
      ).run(JSON.stringify(merged));
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('default_lang_en_v1', '1')").run();
      return merged;
    }
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      language: parsed.language === 'bn' ? 'bn' : 'en',
      idleTimeoutMinutes: normalizeIdleTimeoutMinutes(parsed.idleTimeoutMinutes),
      taxConfig: normalizeTaxConfig(parsed.taxConfig),
      pfConfig: normalizePfConfig(parsed.pfConfig),
      latePolicyConfig: normalizeLatePolicyConfig(parsed.latePolicyConfig),
    };
  } catch {
    return {...DEFAULT_SETTINGS, language: 'en'};
  }
}

export function saveSettings(next: AppSettings): AppSettings {
  const merged: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...next,
    language: next.language === 'bn' ? 'bn' : 'en',
    currency: (next.currency || 'BDT').trim().toUpperCase() || 'BDT',
    currencySymbol: (next.currencySymbol || '').trim(),
    idleTimeoutMinutes: normalizeIdleTimeoutMinutes(next.idleTimeoutMinutes),
    taxConfig: normalizeTaxConfig(next.taxConfig),
    pfConfig: normalizePfConfig(next.pfConfig),
    latePolicyConfig: normalizeLatePolicyConfig(next.latePolicyConfig),
  };
  db.prepare(
    'INSERT INTO settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data'
  ).run(JSON.stringify(merged));
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('default_lang_en_v1', '1')").run();
  return merged;
}

export function addAuditLog(
  monthKey: string,
  action: string,
  details: string,
  actorUsername = '',
  targetUsername = ''
): void {
  db.prepare(
    'INSERT INTO audit_logs (monthKey, action, details, actorUsername, targetUsername, createdAt) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(monthKey, action, details, actorUsername, targetUsername, new Date().toISOString());
  if (isSecurityAuditAction(action)) {
    pruneSecurityAuditLogs();
  } else {
    pruneGeneralAuditLogs();
  }
}

export function computeMonthDataHash(monthKey: string): string {
  const cfg = db
    .prepare(
      'SELECT monthKey, year, month, weeklyHolidays, regularOtRate, holidayOtRate, holidayOtMode, holidayOtMultiplier, payableDaysMode, customPayableDays, attendanceDeductionEnabled, deductionBasis, otFormulaMode FROM month_configs WHERE monthKey = ?'
    )
    .get(monthKey);
  const att = db
    .prepare(
      "SELECT employeeId, day, status, regularOtHours, holidayOtHours, COALESCE(inTime, '') as inTime, COALESCE(outTime, '') as outTime, COALESCE(lateMinutes, 0) as lateMinutes, COALESCE(compOffDays, 0) as compOffDays FROM attendance WHERE monthKey = ? ORDER BY employeeId, day"
    )
    .all(monthKey);
  const adj = db
    .prepare(
      'SELECT employeeId, extraRegularOtHours, extraHolidayOtHours, attendanceBonus, festivalBonus, productionBonus, nightAllowance, otherBonus, otherDeduction, deductionNote FROM monthly_adjustments WHERE monthKey = ? ORDER BY employeeId'
    )
    .all(monthKey);

  return crypto.createHash('sha256').update(JSON.stringify({cfg, att, adj})).digest('hex');
}

export function refreshMonthHashIfUnlocked(monthKey: string): void {
  const row = db
    .prepare('SELECT isLocked FROM month_configs WHERE monthKey = ?')
    .get(monthKey) as {isLocked: number} | undefined;
  if (row && !row.isLocked) {
    const hash = computeMonthDataHash(monthKey);
    db.prepare('UPDATE month_configs SET dataHash = ? WHERE monthKey = ?').run(hash, monthKey);
  }
}

export function getOrCreateMonthConfig(year: number, month: number): MonthConfig {
  const monthKey = getMonthKey(year, month);
  const row = db
    .prepare('SELECT * FROM month_configs WHERE monthKey = ?')
    .get(monthKey) as Record<string, unknown> | undefined;

  if (!row) {
    const settings = getSettings();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO month_configs (
        monthKey, year, month, weeklyHolidays, regularOtRate, holidayOtRate,
        holidayOtMode, holidayOtMultiplier, payableDaysMode, customPayableDays,
        attendanceDeductionEnabled, deductionBasis, otFormulaMode, defaultAttendanceBonus, isLocked, dataHash, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?)`
    ).run(
      monthKey,
      year,
      month,
      JSON.stringify(settings.defaultWeeklyHolidays),
      round2(settings.regularOtRate),
      round2(settings.holidayOtRate),
      settings.holidayOtMode,
      round2(settings.holidayOtMultiplier),
      settings.payableDaysMode,
      settings.customPayableDays,
      settings.attendanceDeductionEnabled ? 1 : 0,
      settings.deductionBasis,
      settings.otFormulaMode,
      round2(settings.defaultAttendanceBonus),
      now
    );
    const hash = computeMonthDataHash(monthKey);
    db.prepare('UPDATE month_configs SET dataHash = ? WHERE monthKey = ?').run(hash, monthKey);
    return getOrCreateMonthConfig(year, month);
  }

  const isLocked = Boolean(row.isLocked);
  const storedHash = String(row.dataHash || '');
  const currentHash = computeMonthDataHash(monthKey);
  const integrityValid = !storedHash || storedHash === currentHash;

  return {
    monthKey: String(row.monthKey),
    year: Number(row.year),
    month: Number(row.month),
    weeklyHolidays: JSON.parse(String(row.weeklyHolidays || '[5]')) as number[],
    regularOtRate: Number(row.regularOtRate),
    holidayOtRate: Number(row.holidayOtRate),
    holidayOtMode: row.holidayOtMode as MonthConfig['holidayOtMode'],
    holidayOtMultiplier: Number(row.holidayOtMultiplier),
    payableDaysMode: row.payableDaysMode as MonthConfig['payableDaysMode'],
    customPayableDays: Number(row.customPayableDays),
    attendanceDeductionEnabled: Boolean(row.attendanceDeductionEnabled),
    deductionBasis: row.deductionBasis as MonthConfig['deductionBasis'],
    otFormulaMode: (row.otFormulaMode as MonthConfig['otFormulaMode']) || 'fixed_rate',
    defaultAttendanceBonus:
      row.defaultAttendanceBonus != null
        ? Number(row.defaultAttendanceBonus)
        : getSettings().defaultAttendanceBonus,
    isLocked,
    dataHash: storedHash,
    integrityValid,
    updatedAt: String(row.updatedAt || ''),
  };
}



function ensureEnglishLabelsMigrationV1(): void {
  const done = db.prepare("SELECT value FROM meta WHERE key = 'english_labels_migrated_v1'").get();
  if (done) return;

  const now = new Date().toISOString();
  const deptMap: Array<[string, string]> = [
    ['Sewing (সুইং)', 'Sewing'],
    ['Cutting (কাটিং)', 'Cutting'],
    ['Finishing (ফিনিশিং)', 'Finishing'],
    ['Quality (কোয়ালিটি)', 'Quality'],
    ['Iron (আয়রন)', 'Iron'],
    ['Packing (প্যাকিং)', 'Packing'],
    ['Store (স্টোর)', 'Store'],
    ['Maintenance (মেইনটেন্যান্স)', 'Maintenance'],
    ['Admin & Compliance (অ্যাডমিন)', 'Admin & Compliance'],
  ];

  const desigMap: Array<[string, string]> = [
    ['Helper (হেল্পার)', 'Helper'],
    ['Junior Operator (জুনিয়র অপারেটর)', 'Junior Operator'],
    ['Operator (অপারেটর)', 'Operator'],
    ['Senior Operator (সিনিয়র অপারেটর)', 'Senior Operator'],
    ['Cutting Master (কাটিং মাস্টার)', 'Cutting Master'],
    ['Quality Inspector (কোয়ালিটি ইন্সপেক্টর)', 'Quality Inspector'],
    ['Iron Man (আয়রন ম্যান)', 'Iron Man'],
    ['Folder / Packer (ফোল্ডার / প্যাকার)', 'Folder / Packer'],
    ['Store Keeper (স্টোর কিপার)', 'Store Keeper'],
    ['Mechanic / Electrician (মেকানিক / ইলেকট্রিশিয়ান)', 'Mechanic / Electrician'],
    ['Senior Technician (সিনিয়র টেকনিশিয়ান)', 'Senior Technician'],
    ['Office Assistant / Security (অফিস সহায়ক / সিকিউরিটি)', 'Office Assistant / Security'],
    ['Supervisor (সুপারভাইজার)', 'Supervisor'],
    ['Line Chief (লাইন চিফ)', 'Line Chief'],
    ['Floor In-Charge (ফ্লোর ইনচার্জ)', 'Floor In-Charge'],
    ['Junior Officer (জুনিয়র অফিসার)', 'Junior Officer'],
    ['Officer (অফিসার)', 'Officer'],
    ['Senior Officer (সিনিয়র অফিসার)', 'Senior Officer'],
    ['Assistant Manager (সহকারী ব্যবস্থাপক)', 'Assistant Manager'],
    ['Manager (ব্যবস্থাপক)', 'Manager'],
  ];

  const gradeRenames: Array<[string, string, string, string]> = [
    ['worker', 'গ্রেড-১ (Grade 1)', 'Grade 1', 'Senior Operator, Senior Cutter, Senior Quality Inspector'],
    ['worker', 'গ্রেড-২ (Grade 2)', 'Grade 2', 'Operator, Cutter Man, Quality Inspector, Iron Man'],
    ['worker', 'গ্রেড-৩ (Grade 3)', 'Grade 3', 'Junior Operator, Assistant Cutter, Folder / Packer'],
    ['worker', 'গ্রেড-৪ (Grade 4)', 'Grade 4', 'Helper / Probationary General Worker'],
    ['staff', 'গ্রেড-১ (Staff Grade 1)', 'Staff Grade 1', 'Senior Accountant, Head Storekeeper, Senior Officer'],
    ['staff', 'গ্রেড-২ (Staff Grade 2)', 'Staff Grade 2', 'Supervisor, Senior Clerk, QC In-Charge'],
    ['staff', 'গ্রেড-৩ (Staff Grade 3)', 'Staff Grade 3', 'Junior Clerk, Store Assistant, Office Assistant'],
    ['staff', 'গ্রেড-৪ (Staff Grade 4)', 'Staff Grade 4', 'Office Helper, Peon, Security Guard'],
    ['officer', 'অফিসার গ্রেড-১ (Manager)', 'Officer Grade 1 (Manager)', 'Manager, Production Manager, Factory In-Charge'],
    ['officer', 'অফিসার গ্রেড-২ (Senior Officer)', 'Officer Grade 2 (Senior Officer)', 'Assistant Manager, Senior Officer, Compliance Officer'],
    ['officer', 'অফিসার গ্রেড-৩ (Officer)', 'Officer Grade 3 (Officer)', 'Admin Officer, HR/Accounts Officer, IE Officer'],
    ['officer', 'অফিসার গ্রেড-৪ (Junior Officer)', 'Officer Grade 4 (Junior Officer)', 'Junior Officer, Trainee Executive'],
  ];

  const shiftRenames: Array<[string, string, string]> = [
    ['D', 'সকাল / জেনারেল শিফট (Day)', 'Morning / General Shift (Day)'],
    ['E', 'বিকাল শিফট (Evening)', 'Evening Shift'],
    ['N', 'নাইট শিফট (Night)', 'Night Shift'],
  ];

  db.exec('BEGIN');
  try {
    // 1. Departments
    for (const [oldName, newName] of deptMap) {
      db.prepare('UPDATE employees SET department = ? WHERE department = ?').run(newName, oldName);
      const existsNew = db.prepare('SELECT id FROM departments WHERE name = ?').get(newName);
      if (existsNew) {
        db.prepare('DELETE FROM departments WHERE name = ?').run(oldName);
      } else {
        db.prepare('UPDATE departments SET name = ?, updatedAt = ? WHERE name = ?').run(newName, now, oldName);
      }
    }

    // 2. Designations
    for (const [oldName, newName] of desigMap) {
      db.prepare('UPDATE employees SET designation = ? WHERE designation = ?').run(newName, oldName);
      const existsNew = db.prepare('SELECT id FROM designations WHERE name = ?').get(newName);
      if (existsNew) {
        db.prepare('DELETE FROM designations WHERE name = ?').run(oldName);
      } else {
        db.prepare('UPDATE designations SET name = ?, updatedAt = ? WHERE name = ?').run(newName, now, oldName);
      }
    }

    // 3. Salary Grades
    for (const [cat, oldGrade, newGrade, newHint] of gradeRenames) {
      const existsNew = db
        .prepare('SELECT id FROM salary_grades WHERE category = ? AND gradeName = ?')
        .get(cat, newGrade) as {id: number} | undefined;
      const oldRow = db
        .prepare('SELECT id FROM salary_grades WHERE category = ? AND gradeName = ?')
        .get(cat, oldGrade) as {id: number} | undefined;
      if (oldRow && existsNew) {
        db.prepare('UPDATE employees SET salaryGradeId = ? WHERE salaryGradeId = ?').run(existsNew.id, oldRow.id);
        db.prepare('DELETE FROM salary_grades WHERE id = ?').run(oldRow.id);
      } else if (oldRow) {
        db.prepare(
          'UPDATE salary_grades SET gradeName = ?, designationHint = ?, updatedAt = ? WHERE id = ?'
        ).run(newGrade, newHint, now, oldRow.id);
      }
    }

    // 4. Shifts
    for (const [code, oldName, newName] of shiftRenames) {
      db.prepare('UPDATE shifts SET name = ?, updatedAt = ? WHERE code = ? AND name = ?').run(
        newName,
        now,
        code,
        oldName
      );
    }


    // 6. Settings factory name & address if matching old Bengali defaults
    const sRow = db.prepare('SELECT data FROM settings WHERE id = 1').get() as {data: string} | undefined;
    if (sRow) {
      try {
        const parsed = JSON.parse(sRow.data) as Partial<AppSettings>;
        let changed = false;
        if (parsed.factoryName === 'পদ্মা অ্যাপারেলস লিমিটেড (Padma Apparels Ltd.)') {
          parsed.factoryName = DEFAULT_SETTINGS.factoryName;
          changed = true;
        }
        if (parsed.factoryAddress === 'প্লট-৪২, আশুলিয়া শিল্প এলাকা, সাভার, ঢাকা-১৩৪১') {
          parsed.factoryAddress = DEFAULT_SETTINGS.factoryAddress;
          changed = true;
        }
        if (changed) {
          db.prepare('UPDATE settings SET data = ? WHERE id = 1').run(JSON.stringify(parsed));
        }
      } catch {
        // ignore invalid settings JSON
      }
    }

    // 7. Monthly adjustments deductionNote
    db.prepare(
      "UPDATE monthly_adjustments SET deductionNote = 'Advance Adjustment' WHERE deductionNote = 'অ্যাডভান্স সমন্বয়'"
    ).run();

    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('english_labels_migrated_v1', '1')").run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function ensureRolesInitialized(): void {
  const now = new Date().toISOString();
  const seeds: Array<{
    slug: string;
    nameEn: string;
    nameBn: string;
    descriptionEn: string;
    descriptionBn: string;
    permissions: RolePermissions;
  }> = [
    {
      slug: 'admin',
      nameEn: 'Admin',
      nameBn: 'অ্যাডমিন',
      descriptionEn: 'Full system control including users, roles, settings, and backups.',
      descriptionBn: 'ইউজার, রোল, সেটিংস ও ব্যাকআপসহ সম্পূর্ণ সিস্টেম নিয়ন্ত্রণ।',
      permissions: DEFAULT_ROLE_PERMISSIONS.admin,
    },
    {
      slug: 'hr',
      nameEn: 'HR',
      nameBn: 'এইচআর (HR)',
      descriptionEn: 'Employees, attendance, shifts, roster, and attendance reports.',
      descriptionBn: 'কর্মী ব্যবস্থাপনা, হাজিরা, শিফট ও হাজিরা রিপোর্ট।',
      permissions: DEFAULT_ROLE_PERMISSIONS.hr,
    },
    {
      slug: 'accounts',
      nameEn: 'Accounts',
      nameBn: 'অ্যাকাউন্টস',
      descriptionEn: 'Overtime, bonus, salary sheet, payslips, and payroll reports.',
      descriptionBn: 'ওভারটাইম, বোনাস, বেতন শিট, পে-স্লিপ ও পেরোল রিপোর্ট।',
      permissions: DEFAULT_ROLE_PERMISSIONS.accounts,
    },
  ];

  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO roles (
      slug, nameEn, nameBn, descriptionEn, descriptionBn, isSystem, permissions, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
  `);

  for (const s of seeds) {
    insertStmt.run(
      s.slug,
      s.nameEn,
      s.nameBn,
      s.descriptionEn,
      s.descriptionBn,
      JSON.stringify(s.permissions),
      now,
      now
    );
  }
}

function ensureNumericPunchCardIdsV1(): void {
  const alreadyMigrated = db
    .prepare("SELECT value FROM meta WHERE key = 'zkteco_numeric_punch_card_v1'")
    .get();
  if (alreadyMigrated) return;

  const rows = db
    .prepare("SELECT employeeId, punchCardId FROM employees WHERE TRIM(COALESCE(punchCardId, '')) != ''")
    .all() as Array<{employeeId: string; punchCardId: string}>;

  const now = new Date().toISOString();
  const updateStmt = db.prepare(
    'UPDATE employees SET punchCardId = ?, updatedAt = ? WHERE employeeId = ?'
  );

  db.exec('BEGIN');
  try {
    for (const row of rows) {
      const m = /^(?:PC|P)-(\d+)$/i.exec(row.punchCardId.trim());
      if (m) {
        updateStmt.run(m[1], now, row.employeeId);
      }
    }
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('zkteco_numeric_punch_card_v1', '1')"
    ).run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export const DEFAULT_PAYMENT_METHODS: Array<Omit<PaymentMethodDefinition, 'id' | 'employeeCount' | 'createdAt' | 'updatedAt'>> = [
  {
    code: 'bank',
    nameEn: 'Bank Transfer',
    nameBn: 'ব্যাংক ট্রান্সফার',
    category: 'bank',
    requiresAccountNumber: true,
    requiresBankDetails: true,
    isActive: true,
    isSystem: true,
    sortOrder: 1,
  },
  {
    code: 'bkash',
    nameEn: 'bKash',
    nameBn: 'বিকাশ (bKash)',
    category: 'mfs',
    requiresAccountNumber: true,
    requiresBankDetails: false,
    isActive: true,
    isSystem: true,
    sortOrder: 2,
  },
  {
    code: 'nagad',
    nameEn: 'Nagad',
    nameBn: 'নগদ (Nagad)',
    category: 'mfs',
    requiresAccountNumber: true,
    requiresBankDetails: false,
    isActive: true,
    isSystem: true,
    sortOrder: 3,
  },
  {
    code: 'rocket',
    nameEn: 'Rocket',
    nameBn: 'রকেট (Rocket)',
    category: 'mfs',
    requiresAccountNumber: true,
    requiresBankDetails: false,
    isActive: true,
    isSystem: true,
    sortOrder: 4,
  },
  {
    code: 'cash',
    nameEn: 'Cash in Hand',
    nameBn: 'নগদ ক্যাশ',
    category: 'cash',
    requiresAccountNumber: false,
    requiresBankDetails: false,
    isActive: true,
    isSystem: true,
    sortOrder: 5,
  },
];

export function ensurePaymentMethodsInitialized(): void {
  const now = new Date().toISOString();
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM payment_methods').get() as {cnt: number};
  if (countRow.cnt === 0) {
    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO payment_methods (
        code, nameEn, nameBn, category, requiresAccountNumber, requiresBankDetails,
        isActive, isSystem, sortOrder, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const pm of DEFAULT_PAYMENT_METHODS) {
      insertStmt.run(
        pm.code,
        pm.nameEn,
        pm.nameBn,
        pm.category,
        pm.requiresAccountNumber ? 1 : 0,
        pm.requiresBankDetails ? 1 : 0,
        pm.isActive ? 1 : 0,
        pm.isSystem ? 1 : 0,
        pm.sortOrder,
        now,
        now
      );
    }
  }
}

export function ensureLegacyBankInfoMigratedV1(): void {
  const rows = db
    .prepare(
      `SELECT id, employeeId, name, bankInfo, paymentMethodId, bankName, accountHolderName, accountNumber
       FROM employees
       WHERE paymentMethodId IS NULL`
    )
    .all() as unknown as Array<{
      id: number;
      employeeId: string;
      name: string;
      bankInfo: string;
      paymentMethodId: number | null;
      bankName: string;
      accountHolderName: string;
      accountNumber: string;
    }>;

  if (rows.length === 0) return;

  const methods = listPaymentMethods();
  const byCode = new Map(methods.map((m) => [m.code.toLowerCase(), m]));
  const updateStmt = db.prepare(`
    UPDATE employees
    SET paymentMethodId = ?,
        bankName = ?,
        accountHolderName = ?,
        accountNumber = ?,
        bankInfo = ?
    WHERE id = ?
  `);

  db.exec('SAVEPOINT sp_legacy_bank_v1;');
  try {
    for (const row of rows) {
      const parsed = parseLegacyBankInfo(row.bankInfo);
      const matched = byCode.get(parsed.methodCode) || byCode.get('cash') || methods[0];
      if (!matched) continue;
      const bankName = (row.bankName || '').trim() || parsed.bankName || (matched.category === 'mfs' ? matched.nameEn : '');
      const accountNumber =
        matched.category === 'cash'
          ? ''
          : (row.accountNumber || '').trim() || parsed.accountNumber;
      const accountHolderName =
        matched.category === 'cash'
          ? ''
          : (row.accountHolderName || '').trim() || row.name;
      const summary = formatStructuredBankSummary(
        {
          paymentMethodId: matched.id,
          bankName,
          accountNumber,
          bankInfo: row.bankInfo,
        },
        methods
      );
      updateStmt.run(matched.id, bankName, accountHolderName, accountNumber, summary || row.bankInfo || '', row.id);
    }
    db.exec('RELEASE SAVEPOINT sp_legacy_bank_v1;');
  } catch (err) {
    db.exec('ROLLBACK TO SAVEPOINT sp_legacy_bank_v1; RELEASE SAVEPOINT sp_legacy_bank_v1;');
    throw err;
  }
}

export function listPaymentMethods(): PaymentMethodDefinition[] {
  const counts = db
    .prepare(
      `SELECT paymentMethodId, COUNT(*) as cnt
       FROM employees
       WHERE paymentMethodId IS NOT NULL
       GROUP BY paymentMethodId`
    )
    .all() as unknown as Array<{paymentMethodId: number; cnt: number}>;
  const countMap = new Map(counts.map((c) => [Number(c.paymentMethodId), Number(c.cnt)]));

  const rows = db
    .prepare('SELECT * FROM payment_methods ORDER BY sortOrder ASC, id ASC')
    .all() as unknown as Array<Record<string, unknown>>;

  return rows.map((row) => {
    const id = Number(row.id);
    const cat = String(row.category || 'other');
    const category: PaymentMethodCategory =
      cat === 'bank' || cat === 'mfs' || cat === 'cash' ? cat : 'other';
    return {
      id,
      code: String(row.code || ''),
      nameEn: String(row.nameEn || ''),
      nameBn: String(row.nameBn || ''),
      category,
      requiresAccountNumber: row.requiresAccountNumber !== 0,
      requiresBankDetails: row.requiresBankDetails === 1,
      isActive: row.isActive !== 0,
      isSystem: row.isSystem === 1,
      sortOrder: Number(row.sortOrder) || 0,
      employeeCount: countMap.get(id) || 0,
      createdAt: String(row.createdAt || ''),
      updatedAt: String(row.updatedAt || ''),
    };
  });
}

export function getPaymentMethodById(id: number): PaymentMethodDefinition | null {
  return listPaymentMethods().find((m) => m.id === id) || null;
}

export function listCompanyPaymentAccounts(): CompanyPaymentAccount[] {
  const rows = db
    .prepare('SELECT * FROM company_payment_accounts ORDER BY isDefault DESC, isActive DESC, id ASC')
    .all() as unknown as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: Number(row.id),
    label: String(row.label || ''),
    paymentMethodId: Number(row.paymentMethodId),
    bankOrProviderName: String(row.bankOrProviderName || ''),
    branchName: String(row.branchName || ''),
    accountName: String(row.accountName || ''),
    accountNumber: String(row.accountNumber || ''),
    routingNumber: String(row.routingNumber || ''),
    isDefault: row.isDefault === 1,
    isActive: row.isActive !== 0,
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  }));
}

export function getMonthDisbursements(monthKey: string): SalaryDisbursement[] {
  const rows = db
    .prepare(
      `SELECT id, monthKey, employeeId, status, paidAmount, paymentMethodId, companyAccountId,
              COALESCE(paymentDate, '') as paymentDate,
              COALESCE(referenceNo, '') as referenceNo,
              COALESCE(note, '') as note,
              COALESCE(updatedBy, '') as updatedBy,
              updatedAt
       FROM salary_disbursements
       WHERE monthKey = ?
       ORDER BY employeeId ASC`
    )
    .all(monthKey) as unknown as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: Number(row.id),
    monthKey: String(row.monthKey),
    employeeId: String(row.employeeId),
    status: row.status === 'paid' ? 'paid' : 'unpaid',
    paidAmount: Number(row.paidAmount) || 0,
    paymentMethodId: row.paymentMethodId != null ? Number(row.paymentMethodId) : null,
    companyAccountId: row.companyAccountId != null ? Number(row.companyAccountId) : null,
    paymentDate: String(row.paymentDate || ''),
    referenceNo: String(row.referenceNo || ''),
    note: String(row.note || ''),
    updatedBy: String(row.updatedBy || ''),
    updatedAt: String(row.updatedAt || ''),
  }));
}

export function upsertDisbursementsBatch(
  entries: Array<{
    monthKey: string;
    employeeId: string;
    status: DisbursementStatus;
    paidAmount: number;
    paymentMethodId: number | null;
    companyAccountId: number | null;
    paymentDate: string;
    referenceNo: string;
    note: string;
    updatedBy: string;
  }>
): number {
  if (entries.length === 0) return 0;
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO salary_disbursements (
      monthKey, employeeId, status, paidAmount, paymentMethodId, companyAccountId,
      paymentDate, referenceNo, note, updatedBy, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(monthKey, employeeId) DO UPDATE SET
      status = excluded.status,
      paidAmount = excluded.paidAmount,
      paymentMethodId = excluded.paymentMethodId,
      companyAccountId = excluded.companyAccountId,
      paymentDate = excluded.paymentDate,
      referenceNo = excluded.referenceNo,
      note = excluded.note,
      updatedBy = excluded.updatedBy,
      updatedAt = excluded.updatedAt
  `);
  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const e of entries) {
      stmt.run(
        e.monthKey,
        e.employeeId,
        e.status === 'paid' ? 'paid' : 'unpaid',
        e.status === 'paid' ? Math.max(0, round2(Number(e.paidAmount) || 0)) : 0,
        e.paymentMethodId,
        e.companyAccountId,
        e.status === 'paid' ? e.paymentDate : '',
        e.status === 'paid' ? e.referenceNo : '',
        e.note,
        e.updatedBy,
        now
      );
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  bumpDataRevision();
  return entries.length;
}

export function seedInitialDataIfNeeded(): void {
  ensureRolesInitialized();
  ensureDepartmentsInitialized();
  ensureDesignationsInitialized();
  ensureSalaryGradesInitialized();
  ensureShiftsInitialized();
  ensurePaymentMethodsInitialized();
  ensureEnglishLabelsMigrationV1();
  ensureNumericPunchCardIdsV1();
  ensureLegacyBankInfoMigratedV1();

  const seeded = db.prepare("SELECT value FROM meta WHERE key = 'seeded_v1'").get();
  if (seeded) {
    return;
  }

  const today = new Date();
  const monthKey = getMonthKey(today.getFullYear(), today.getMonth() + 1);

  db.exec('BEGIN');
  try {
    const existingSettings = db.prepare('SELECT id FROM settings WHERE id = 1').get();
    if (!existingSettings) {
      saveSettings(DEFAULT_SETTINGS);
    }

    addAuditLog(
      monthKey,
      'SYSTEM_INIT',
      'Initialized clean production database with master defaults'
    );

    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded_v1', '1')").run();
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('english_labels_migrated_v1', '1')"
    ).run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  ensureDepartmentsInitialized();
  ensureDesignationsInitialized();
}

export function listEmployees(): Employee[] {
  const rows = db.prepare('SELECT * FROM employees ORDER BY employeeId ASC').all() as unknown as Record<string, unknown>[];
  return rows.map((row) => ({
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
  }));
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

export function getMonthAdjustments(monthKey: string): MonthlyAdjustment[] {
  const rows = db
    .prepare(
      'SELECT monthKey, employeeId, extraRegularOtHours, extraHolidayOtHours, attendanceBonus, attendanceBonusOverride, festivalBonus, productionBonus, nightAllowance, otherBonus, otherDeduction, deductionNote, updatedAt FROM monthly_adjustments WHERE monthKey = ?'
    )
    .all(monthKey) as unknown as Record<string, unknown>[];

  return rows.map((row) => ({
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
  }));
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

export const ONBOARDING_META_KEY = 'onboarding_choice_status';
export type OnboardingChoiceStatus = 'pending' | 'loaded_demo' | 'skipped_clean';

export function getDemoDatabasePath(): string | null {
  const candidates = [
    process.env.DEMO_DB_PATH ? path.resolve(process.env.DEMO_DB_PATH) : '',
    path.resolve(process.cwd(), 'samples', 'demo.db'),
    path.resolve(process.cwd(), 'demo.db'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // ignore unreadable candidate path
    }
  }
  return null;
}

export function getOnboardingStatus(): {
  status: OnboardingChoiceStatus;
  needsOnboardingChoice: boolean;
  demoDbAvailable: boolean;
} {
  const row = db
    .prepare('SELECT value FROM meta WHERE key = ?')
    .get(ONBOARDING_META_KEY) as {value?: string} | undefined;
  const empCount = Number(
    (db.prepare('SELECT COUNT(*) as cnt FROM employees').get() as {cnt: number} | undefined)?.cnt ?? 0
  );
  const demoDbAvailable = Boolean(getDemoDatabasePath());

  if (row?.value === 'loaded_demo' || row?.value === 'skipped_clean') {
    return {
      status: row.value,
      needsOnboardingChoice: false,
      demoDbAvailable,
    };
  }
  if (empCount > 0) {
    return {
      status: 'loaded_demo',
      needsOnboardingChoice: false,
      demoDbAvailable,
    };
  }
  return {
    status: 'pending',
    needsOnboardingChoice: true,
    demoDbAvailable,
  };
}

export function markOnboardingChoice(
  choice: 'loaded_demo' | 'skipped_clean',
  actorUsername = ''
): void {
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(
    ONBOARDING_META_KEY,
    choice
  );
  if (choice === 'skipped_clean') {
    const now = new Date();
    addAuditLog(
      getMonthKey(now.getFullYear(), now.getMonth() + 1),
      'ONBOARDING_SKIPPED',
      'Administrator chose clean fresh installation without loading demo.db',
      actorUsername
    );
  }
  bumpDataRevision();
}

export function resetAllApplicationData(): void {
  const docFilesToRemove: string[] = [];
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN');
  try {
    const docRows = db
      .prepare('SELECT storedFilename FROM employee_documents')
      .all() as Array<{storedFilename: string}>;
    for (const r of docRows) {
      if (r.storedFilename) docFilesToRemove.push(r.storedFilename);
    }

    db.prepare('DELETE FROM monthly_payroll_snapshots').run();
    db.prepare('DELETE FROM tds_challans').run();
    db.prepare('DELETE FROM pf_ledger').run();
    db.prepare('DELETE FROM salary_arrears').run();
    db.prepare('DELETE FROM employee_recurring_items').run();
    db.prepare('DELETE FROM employee_documents').run();
    db.prepare('DELETE FROM employee_settlements').run();
    db.prepare('DELETE FROM employee_increments').run();
    db.prepare('DELETE FROM leave_credits').run();
    db.prepare('DELETE FROM leave_requests').run();
    db.prepare('DELETE FROM leave_types').run();
    db.prepare('DELETE FROM leave_quotas').run();
    db.prepare('DELETE FROM loan_repayments').run();
    db.prepare('DELETE FROM employee_loans').run();
    db.prepare('DELETE FROM salary_disbursements').run();
    db.prepare('DELETE FROM company_payment_accounts').run();
    db.prepare('DELETE FROM payment_methods').run();
    db.prepare('DELETE FROM roster_entries').run();
    db.prepare('DELETE FROM attendance').run();
    db.prepare('DELETE FROM monthly_adjustments').run();
    db.prepare('DELETE FROM month_configs').run();
    db.prepare('DELETE FROM audit_logs').run();
    db.prepare('DELETE FROM employees').run();
    db.prepare('DELETE FROM salary_grades').run();
    db.prepare('DELETE FROM shifts').run();
    db.prepare('DELETE FROM departments').run();
    db.prepare('DELETE FROM designations').run();
    db.prepare('DELETE FROM settings').run();
    db.prepare('DELETE FROM meta').run();

    try {
      db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('employees', 'departments', 'designations', 'salary_grades', 'shifts', 'payment_methods', 'company_payment_accounts', 'salary_disbursements', 'employee_loans', 'loan_repayments', 'leave_types', 'leave_credits', 'leave_requests', 'employee_increments', 'employee_settlements', 'employee_recurring_items', 'salary_arrears', 'pf_ledger', 'tds_challans', 'monthly_payroll_snapshots', 'employee_documents', 'attendance', 'monthly_adjustments', 'roster_entries', 'audit_logs')").run();
    } catch {
      // sqlite_sequence table may not exist if no rows were written
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }

  for (const fname of docFilesToRemove) {
    const resolved = resolveConfinedDocumentPath(fname);
    if (resolved && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
      } catch {
        // ignore missing file cleanup error
      }
    }
  }

  ensureDepartmentsInitialized();
  ensureDesignationsInitialized();
  ensureSalaryGradesInitialized();
  ensureShiftsInitialized();
  ensureLeaveTypesSeeded();
  seedInitialDataIfNeeded();

  // Explicit factory reset yields a clean production state unless user explicitly clicks Load Demo
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(
    ONBOARDING_META_KEY,
    'skipped_clean'
  );

  const now = new Date();
  const curMonthKey = getMonthKey(now.getFullYear(), now.getMonth() + 1);
  addAuditLog(
    curMonthKey,
    'FACTORY_RESET',
    'Reset all application data and restored factory defaults'
  );
  bumpDataRevision();
}

export interface CustomResetCategories {
  attendance: boolean;
  adjustments: boolean;
  employees: boolean;
  orgStructure: boolean;
  settings: boolean;
  auditAndLocks: boolean;
}

export interface DatabaseResetSummary {
  demoDbAvailable: boolean;
  onboardingStatus: OnboardingChoiceStatus;
  counts: {
    employees: number;
    attendance: number;
    rosterEntries: number;
    adjustments: number;
    disbursements: number;
    companyAccounts: number;
    departments: number;
    designations: number;
    shifts: number;
    salaryGrades: number;
    monthConfigs: number;
    lockedMonths: number;
    auditLogs: number;
  };
  availableMonths: Array<{
    monthKey: string;
    isLocked: boolean;
    attendanceCount: number;
    adjustmentCount: number;
  }>;
}

export function getDatabaseResetSummary(): DatabaseResetSummary {
  const getCount = (sql: string) =>
    Number((db.prepare(sql).get() as {cnt: number} | undefined)?.cnt ?? 0);

  const onboarding = getOnboardingStatus();

  const counts = {
    employees: getCount('SELECT COUNT(*) as cnt FROM employees'),
    attendance: getCount('SELECT COUNT(*) as cnt FROM attendance'),
    rosterEntries: getCount('SELECT COUNT(*) as cnt FROM roster_entries'),
    adjustments: getCount('SELECT COUNT(*) as cnt FROM monthly_adjustments'),
    disbursements: getCount('SELECT COUNT(*) as cnt FROM salary_disbursements'),
    companyAccounts: getCount('SELECT COUNT(*) as cnt FROM company_payment_accounts'),
    departments: getCount('SELECT COUNT(*) as cnt FROM departments'),
    designations: getCount('SELECT COUNT(*) as cnt FROM designations'),
    shifts: getCount('SELECT COUNT(*) as cnt FROM shifts'),
    salaryGrades: getCount('SELECT COUNT(*) as cnt FROM salary_grades'),
    monthConfigs: getCount('SELECT COUNT(*) as cnt FROM month_configs'),
    lockedMonths: getCount('SELECT COUNT(*) as cnt FROM month_configs WHERE isLocked = 1'),
    auditLogs: getCount('SELECT COUNT(*) as cnt FROM audit_logs'),
  };

  const monthKeyRows = db
    .prepare(
      `SELECT monthKey FROM month_configs
       UNION
       SELECT monthKey FROM attendance
       UNION
       SELECT monthKey FROM roster_entries
       UNION
       SELECT monthKey FROM monthly_adjustments
       UNION
       SELECT monthKey FROM salary_disbursements
       UNION
       SELECT monthKey FROM pf_ledger
       UNION
       SELECT monthKey FROM tds_challans
       UNION
       SELECT targetMonthKey AS monthKey FROM salary_arrears
       UNION
       SELECT monthKey FROM audit_logs
       ORDER BY monthKey DESC`
    )
    .all() as {monthKey: string}[];

  const cfgStmt = db.prepare('SELECT isLocked FROM month_configs WHERE monthKey = ?');
  const attStmt = db.prepare('SELECT COUNT(*) as cnt FROM attendance WHERE monthKey = ?');
  const adjStmt = db.prepare('SELECT COUNT(*) as cnt FROM monthly_adjustments WHERE monthKey = ?');

  const availableMonths = monthKeyRows
    .filter((r) => /^\d{4}-\d{2}$/.test(r.monthKey))
    .map((r) => {
      const cfg = cfgStmt.get(r.monthKey) as {isLocked?: number} | undefined;
      const att = attStmt.get(r.monthKey) as {cnt: number} | undefined;
      const adj = adjStmt.get(r.monthKey) as {cnt: number} | undefined;
      return {
        monthKey: r.monthKey,
        isLocked: Boolean(cfg?.isLocked),
        attendanceCount: Number(att?.cnt ?? 0),
        adjustmentCount: Number(adj?.cnt ?? 0),
      };
    });

  return {
    demoDbAvailable: onboarding.demoDbAvailable,
    onboardingStatus: onboarding.status,
    counts,
    availableMonths,
  };
}

export function executeCustomReset(params: {
  categories: CustomResetCategories;
  monthKey?: string | null;
}): {clearedSections: string[]; scopedMonthKey: string | null} {
  const {categories} = params;
  const rawMonthKey = typeof params.monthKey === 'string' ? params.monthKey.trim() : '';
  const hasGlobalCategory =
    categories.employees || categories.orgStructure || categories.settings;
  const scopedMonthKey =
    !hasGlobalCategory && /^\d{4}-\d{2}$/.test(rawMonthKey) ? rawMonthKey : null;

  const clearAttendance = Boolean(categories.attendance || categories.employees);
  const clearAdjustments = Boolean(categories.adjustments || categories.employees);
  const clearEmployees = Boolean(categories.employees);
  const clearOrgStructure = Boolean(categories.orgStructure);
  const clearSettings = Boolean(categories.settings);
  const clearAuditAndLocks = Boolean(categories.auditAndLocks);

  if (
    !clearAttendance &&
    !clearAdjustments &&
    !clearEmployees &&
    !clearOrgStructure &&
    !clearSettings &&
    !clearAuditAndLocks
  ) {
    throw new Error('Select at least one category to reset.');
  }

  const clearedSections: string[] = [];
  const docFilesToRemove: string[] = [];

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN');
  try {
    if (clearAttendance) {
      if (scopedMonthKey) {
        db.prepare('DELETE FROM attendance WHERE monthKey = ?').run(scopedMonthKey);
        db.prepare('DELETE FROM roster_entries WHERE monthKey = ?').run(scopedMonthKey);
        if (!clearEmployees) {
          db.prepare('DELETE FROM leave_credits WHERE sourceRef LIKE ?').run(`att:${scopedMonthKey}:%`);
        }
      } else {
        db.prepare('DELETE FROM attendance').run();
        db.prepare('DELETE FROM roster_entries').run();
        if (!clearEmployees) {
          db.prepare("DELETE FROM leave_credits WHERE sourceRef LIKE 'att:%'").run();
        }
      }
      clearedSections.push('Attendance & Rosters');
    }

    if (clearAdjustments) {
      if (scopedMonthKey) {
        db.prepare('DELETE FROM monthly_adjustments WHERE monthKey = ?').run(scopedMonthKey);
        db.prepare('DELETE FROM salary_disbursements WHERE monthKey = ?').run(scopedMonthKey);
        db.prepare('DELETE FROM monthly_payroll_snapshots WHERE monthKey = ?').run(scopedMonthKey);
        db.prepare("DELETE FROM pf_ledger WHERE monthKey = ? AND source = 'payroll'").run(scopedMonthKey);
        db.prepare('DELETE FROM tds_challans WHERE monthKey = ?').run(scopedMonthKey);
        db.prepare("UPDATE salary_arrears SET status = 'pending' WHERE targetMonthKey = ? AND status = 'posted'").run(scopedMonthKey);
        const affectedLoanRows = db
          .prepare("SELECT DISTINCT loanId FROM loan_repayments WHERE monthKey = ? AND source = 'payroll'")
          .all(scopedMonthKey) as Array<{loanId: number}>;
        db.prepare("DELETE FROM loan_repayments WHERE monthKey = ? AND source = 'payroll'").run(scopedMonthKey);
        for (const r of affectedLoanRows) {
          recalculateLoanPaidAmountTx(r.loanId);
        }
      } else {
        db.prepare('DELETE FROM monthly_adjustments').run();
        db.prepare('DELETE FROM salary_disbursements').run();
        db.prepare('DELETE FROM monthly_payroll_snapshots').run();
        db.prepare("DELETE FROM pf_ledger WHERE source = 'payroll'").run();
        db.prepare('DELETE FROM tds_challans').run();
        db.prepare("UPDATE salary_arrears SET status = 'pending' WHERE status = 'posted'").run();
        const affectedLoanRows = db
          .prepare("SELECT DISTINCT loanId FROM loan_repayments WHERE source = 'payroll'")
          .all() as Array<{loanId: number}>;
        db.prepare("DELETE FROM loan_repayments WHERE source = 'payroll'").run();
        for (const r of affectedLoanRows) {
          recalculateLoanPaidAmountTx(r.loanId);
        }
      }
      clearedSections.push('OT, Bonus, Disbursements, Snapshots, TDS Challans & Deductions');
    }

    if (clearEmployees) {
      const docRows = db
        .prepare('SELECT storedFilename FROM employee_documents')
        .all() as Array<{storedFilename: string}>;
      for (const r of docRows) {
        if (r.storedFilename) docFilesToRemove.push(r.storedFilename);
      }
      db.prepare('DELETE FROM monthly_payroll_snapshots').run();
      db.prepare('DELETE FROM pf_ledger').run();
      db.prepare('DELETE FROM salary_arrears').run();
      db.prepare('DELETE FROM employee_recurring_items').run();
      db.prepare('DELETE FROM employee_documents').run();
      db.prepare('DELETE FROM employee_settlements').run();
      db.prepare('DELETE FROM employee_increments').run();
      db.prepare('DELETE FROM leave_credits').run();
      db.prepare('DELETE FROM leave_requests').run();
      db.prepare('DELETE FROM loan_repayments').run();
      db.prepare('DELETE FROM employee_loans').run();
      db.prepare('DELETE FROM salary_disbursements').run();
      db.prepare('DELETE FROM employees').run();
      clearedSections.push('Employees');
    }

    if (clearOrgStructure) {
      if (!clearEmployees) {
        db.prepare('UPDATE employees SET salaryGradeId = NULL, defaultShiftId = NULL').run();
      }
      if (!clearAttendance) {
        db.prepare('UPDATE roster_entries SET shiftId = NULL').run();
      }
      db.prepare('DELETE FROM departments').run();
      db.prepare('DELETE FROM designations').run();
      db.prepare('DELETE FROM shifts').run();
      db.prepare('DELETE FROM salary_grades').run();
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('departments_seeded_v1', '1')").run();
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('designations_seeded_v1', '1')").run();
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_seeded_v1', '1')").run();
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_officer_seeded_v1', '1')").run();
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('shifts_seeded_v1', '1')").run();
      clearedSections.push('Departments, Designations, Shifts & Grades');
    }

    if (clearSettings) {
      db.prepare('DELETE FROM company_payment_accounts').run();
      const neutralSettings: AppSettings = {
        ...DEFAULT_SETTINGS,
        factoryName: 'My Company',
        factoryAddress: '',
        factoryLogo: '',
      };
      saveSettings(neutralSettings);
      clearedSections.push('Company Settings, Bank Accounts & Payroll Defaults');
    }

    if (clearAuditAndLocks) {
      if (scopedMonthKey) {
        db.prepare('DELETE FROM month_configs WHERE monthKey = ?').run(scopedMonthKey);
        db.prepare('DELETE FROM audit_logs WHERE monthKey = ?').run(scopedMonthKey);
      } else {
        db.prepare('DELETE FROM month_configs').run();
        db.prepare('DELETE FROM audit_logs').run();
      }
      clearedSections.push('Audit Logs & Month Configs');
    }

    // Keep initialization flags intact so empty resets remain empty on restart
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded_v1', '1')").run();
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('english_labels_migrated_v1', '1')").run();
    db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(
      ONBOARDING_META_KEY,
      'skipped_clean'
    );

    // Reset autoincrement counters for completely cleared global tables
    if (!scopedMonthKey) {
      const seqTargets: string[] = [];
      if (clearAttendance) seqTargets.push('attendance', 'roster_entries');
      if (clearAdjustments) seqTargets.push('monthly_adjustments', 'salary_disbursements', 'tds_challans', 'monthly_payroll_snapshots');
      if (clearEmployees) {
        seqTargets.push(
          'employees',
          'salary_disbursements',
          'employee_loans',
          'loan_repayments',
          'leave_credits',
          'leave_requests',
          'employee_increments',
          'employee_settlements',
          'employee_recurring_items',
          'salary_arrears',
          'pf_ledger',
          'monthly_payroll_snapshots',
          'employee_documents'
        );
      }
      if (clearOrgStructure) seqTargets.push('departments', 'designations', 'shifts', 'salary_grades');
      if (clearSettings) seqTargets.push('company_payment_accounts');
      if (clearAuditAndLocks) seqTargets.push('audit_logs');
      if (seqTargets.length > 0) {
        try {
          const placeholders = seqTargets.map(() => '?').join(', ');
          db.prepare(`DELETE FROM sqlite_sequence WHERE name IN (${placeholders})`).run(...seqTargets);
        } catch {
          // sqlite_sequence may not exist yet
        }
      }
    }

    // Refresh hashes for remaining unlocked months if attendance/adjustments changed
    if (!clearAuditAndLocks && (clearAttendance || clearAdjustments)) {
      if (scopedMonthKey) {
        refreshMonthHashIfUnlocked(scopedMonthKey);
      } else {
        const unlocked = db
          .prepare('SELECT monthKey FROM month_configs WHERE isLocked = 0')
          .all() as {monthKey: string}[];
        for (const row of unlocked) {
          refreshMonthHashIfUnlocked(row.monthKey);
        }
      }
    }

    if (!clearAuditAndLocks) {
      const now = new Date();
      const logMonthKey = scopedMonthKey || getMonthKey(now.getFullYear(), now.getMonth() + 1);
      addAuditLog(
        logMonthKey,
        'CUSTOM_RESET',
        `Custom reset cleared [${clearedSections.join(', ')}]${
          scopedMonthKey ? ` for ${scopedMonthKey}` : ' (All Months)'
        }`
      );
    }

    db.exec('COMMIT');
    for (const fname of docFilesToRemove) {
      const resolved = resolveConfinedDocumentPath(fname);
      if (resolved && fs.existsSync(resolved)) {
        try {
          fs.unlinkSync(resolved);
        } catch {
          // ignore missing file cleanup error
        }
      }
    }
    return {clearedSections, scopedMonthKey};
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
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

const VALID_PERMISSION_MODULES: PermissionModule[] = [
  'dashboard',
  'employees',
  'attendance',
  'leaves',
  'overtime',
  'bonus',
  'loans',
  'increments',
  'settlements',
  'payroll',
  'reports',
  'organization',
  'system',
  'users_security',
  'backup',
];

function maxPermissionLevel(a: PermissionLevel | undefined, b: PermissionLevel | undefined): PermissionLevel {
  const rank = (lvl: PermissionLevel | undefined) => (lvl === 'manage' ? 2 : lvl === 'view' ? 1 : 0);
  const best = Math.max(rank(a), rank(b));
  return best === 2 ? 'manage' : best === 1 ? 'view' : 'none';
}

export function normalizeRolePermissions(
  raw: unknown,
  fallback: RolePermissions = EMPTY_PERMISSIONS
): RolePermissions {
  const source =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : ({} as Record<string, unknown>);
  const out: RolePermissions = {...fallback};
  const validVal = (v: unknown): PermissionLevel | undefined =>
    v === 'none' || v === 'view' || v === 'manage' ? v : undefined;

  const legacySystemVal = validVal(source.system);
  const legacyAttendanceVal = validVal(source.attendance);
  const legacyEmployeesVal = validVal(source.employees);
  const legacyPayrollVal = validVal(source.payroll);

  for (const mod of VALID_PERMISSION_MODULES) {
    const val = validVal(source[mod]);
    if (val !== undefined) {
      out[mod] = mod === 'dashboard' && val === 'manage' ? 'view' : val;
    } else if ((mod === 'users_security' || mod === 'backup') && legacySystemVal !== undefined) {
      out[mod] = legacySystemVal;
    } else if (mod === 'leaves' && legacyAttendanceVal !== undefined) {
      out[mod] = legacyAttendanceVal;
    } else if ((mod === 'loans' || mod === 'settlements') && legacyPayrollVal !== undefined) {
      out[mod] = legacyPayrollVal;
    } else if (mod === 'increments' && (legacyEmployeesVal !== undefined || legacyPayrollVal !== undefined)) {
      out[mod] = maxPermissionLevel(legacyEmployeesVal, legacyPayrollVal);
    }
  }
  return out;
}

function parseRolePermissionsJson(raw: unknown, slug: string): RolePermissions {
  const defaultFallback =
    slug === 'admin'
      ? DEFAULT_ROLE_PERMISSIONS.admin
      : slug === 'hr'
        ? DEFAULT_ROLE_PERMISSIONS.hr
        : slug === 'accounts'
          ? DEFAULT_ROLE_PERMISSIONS.accounts
          : EMPTY_PERMISSIONS;
  if (typeof raw !== 'string' || !raw.trim()) return {...defaultFallback};
  try {
    return normalizeRolePermissions(JSON.parse(raw), defaultFallback);
  } catch {
    return {...defaultFallback};
  }
}

function mapRoleRow(row: Record<string, unknown>): RoleDefinition {
  const slug = String(row.slug || 'hr');
  const isSystem = Boolean(row.isSystem);
  const perms =
    slug === 'admin' ? {...FULL_ADMIN_PERMISSIONS} : parseRolePermissionsJson(row.permissions, slug);
  return {
    id: Number(row.id),
    slug,
    nameEn: String(row.nameEn || slug),
    nameBn: String(row.nameBn || row.nameEn || slug),
    descriptionEn: String(row.descriptionEn || ''),
    descriptionBn: String(row.descriptionBn || ''),
    isSystem,
    permissions: perms,
    userCount: row.userCount !== undefined ? Number(row.userCount) : undefined,
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function listRoles(): RoleDefinition[] {
  ensureRolesInitialized();
  const rows = db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM users u WHERE LOWER(u.role) = LOWER(r.slug)) AS userCount
       FROM roles r
       ORDER BY r.isSystem DESC, r.id ASC`
    )
    .all() as unknown as Record<string, unknown>[];
  return rows.map(mapRoleRow);
}

export function findRoleBySlug(slug: string): RoleDefinition | null {
  ensureRolesInitialized();
  const row = db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM users u WHERE LOWER(u.role) = LOWER(r.slug)) AS userCount
       FROM roles r
       WHERE LOWER(r.slug) = LOWER(?)`
    )
    .get(slug.trim()) as Record<string, unknown> | undefined;
  return row ? mapRoleRow(row) : null;
}

export function findRoleById(id: number): RoleDefinition | null {
  ensureRolesInitialized();
  const row = db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM users u WHERE LOWER(u.role) = LOWER(r.slug)) AS userCount
       FROM roles r
       WHERE r.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapRoleRow(row) : null;
}

export function countUsersWithRole(slug: string): number {
  const row = db
    .prepare('SELECT COUNT(*) AS cnt FROM users WHERE LOWER(role) = LOWER(?)')
    .get(slug.trim()) as {cnt: number};
  return Number(row?.cnt ?? 0);
}

export function parseAllowedDepartments(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((d) => (typeof d === 'string' ? d.trim() : ''))
          .filter(Boolean)
      )
    );
  }
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .map((d) => (typeof d === 'string' ? d.trim() : ''))
          .filter(Boolean)
      )
    );
  } catch {
    return [];
  }
}

export interface DbUserRow extends AuthUser {
  passwordHash: string;
  tokenVersion: number;
  totpEnabled: boolean;
  totpSecretEnc: string | null;
  totpBackupCodesHash: string[];
  totpEnabledAt: string | null;
}

function parseBackupCodeHashes(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '')).filter(Boolean);
  }
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map((x) => String(x || '')).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function resolveUserRoleMeta(roleSlug: string): {
  slug: string;
  nameEn: string;
  nameBn: string;
  permissions: RolePermissions;
} {
  const roleDef = findRoleBySlug(roleSlug);
  if (roleDef) {
    return {
      slug: roleDef.slug,
      nameEn: roleDef.nameEn,
      nameBn: roleDef.nameBn,
      permissions: roleDef.slug === 'admin' ? {...FULL_ADMIN_PERMISSIONS} : roleDef.permissions,
    };
  }
  if (roleSlug === 'admin') {
    return {slug: 'admin', nameEn: 'Admin', nameBn: 'অ্যাডমিন', permissions: {...FULL_ADMIN_PERMISSIONS}};
  }
  if (roleSlug === 'accounts') {
    return {
      slug: 'accounts',
      nameEn: 'Accounts',
      nameBn: 'অ্যাকাউন্টস',
      permissions: {...DEFAULT_ROLE_PERMISSIONS.accounts},
    };
  }
  return {
    slug: roleSlug || 'hr',
    nameEn: roleSlug || 'HR',
    nameBn: roleSlug || 'এইচআর (HR)',
    permissions: roleSlug === 'hr' ? {...DEFAULT_ROLE_PERMISSIONS.hr} : {...EMPTY_PERMISSIONS},
  };
}

function mapUserRow(row: Record<string, unknown>): DbUserRow {
  const rawRole = String(row.role || 'hr').trim();
  const roleMeta = resolveUserRoleMeta(rawRole);
  const allowedDepartments =
    roleMeta.slug === 'admin' ? [] : parseAllowedDepartments(row.allowedDepartments);
  const backupHashes = parseBackupCodeHashes(row.totpBackupCodesHash);
  const totpEnabled = Boolean(row.totpEnabled) && Boolean(row.totpSecretEnc);
  return {
    id: Number(row.id),
    username: String(row.username),
    displayName: String(row.displayName),
    role: roleMeta.slug,
    roleNameEn: roleMeta.nameEn,
    roleNameBn: roleMeta.nameBn,
    permissions: roleMeta.permissions,
    allowedDepartments,
    mustChangePassword: Boolean(row.mustChangePassword),
    isActive: Boolean(row.isActive),
    failedLoginAttempts: Number(row.failedLoginAttempts || 0),
    lockedUntil: row.lockedUntil ? String(row.lockedUntil) : null,
    lastLoginAt: row.lastLoginAt ? String(row.lastLoginAt) : null,
    tokenVersion: Math.max(1, Number(row.tokenVersion || 1)),
    passwordHash: String(row.passwordHash || ''),
    totpEnabled,
    totpSecretEnc: row.totpSecretEnc ? String(row.totpSecretEnc) : null,
    totpBackupCodesHash: backupHashes,
    totpEnabledAt: row.totpEnabledAt ? String(row.totpEnabledAt) : null,
    totpBackupCodesRemaining: backupHashes.length,
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function toAuthUser(row: DbUserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    roleNameEn: row.roleNameEn,
    roleNameBn: row.roleNameBn,
    permissions: row.permissions,
    allowedDepartments: row.allowedDepartments,
    mustChangePassword: row.mustChangePassword,
    isActive: row.isActive,
    failedLoginAttempts: row.failedLoginAttempts,
    lockedUntil: row.lockedUntil,
    lastLoginAt: row.lastLoginAt,
    totpEnabled: Boolean(row.totpEnabled),
    totpBackupCodesRemaining: row.totpBackupCodesHash.length,
    totpEnabledAt: row.totpEnabledAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function countUsers(): number {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as {cnt: number};
  return Number(row?.cnt ?? 0);
}

export function countActiveAdmins(): number {
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM users WHERE LOWER(role) = 'admin' AND isActive = 1")
    .get() as {cnt: number};
  return Number(row?.cnt ?? 0);
}

export function listUsers(): AuthUser[] {
  ensureRolesInitialized();
  const rows = db
    .prepare(
      `SELECT id, username, displayName, role, passwordHash, isActive,
              allowedDepartments, mustChangePassword, failedLoginAttempts,
              lockedUntil, lastLoginAt, tokenVersion,
              totpEnabled, totpSecretEnc, totpBackupCodesHash, totpEnabledAt,
              createdAt, updatedAt
       FROM users
       ORDER BY id ASC`
    )
    .all() as unknown as Record<string, unknown>[];
  return rows.map((r) => toAuthUser(mapUserRow(r)));
}

export function findUserByUsername(username: string): DbUserRow | null {
  ensureRolesInitialized();
  const row = db
    .prepare(
      `SELECT id, username, displayName, role, passwordHash, isActive,
              allowedDepartments, mustChangePassword, failedLoginAttempts,
              lockedUntil, lastLoginAt, tokenVersion,
              totpEnabled, totpSecretEnc, totpBackupCodesHash, totpEnabledAt,
              createdAt, updatedAt
       FROM users
       WHERE LOWER(username) = LOWER(?)`
    )
    .get(username.trim()) as Record<string, unknown> | undefined;
  return row ? mapUserRow(row) : null;
}

export function findUserById(id: number): DbUserRow | null {
  ensureRolesInitialized();
  const row = db
    .prepare(
      `SELECT id, username, displayName, role, passwordHash, isActive,
              allowedDepartments, mustChangePassword, failedLoginAttempts,
              lockedUntil, lastLoginAt, tokenVersion,
              totpEnabled, totpSecretEnc, totpBackupCodesHash, totpEnabledAt,
              createdAt, updatedAt
       FROM users
       WHERE id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapUserRow(row) : null;
}

export function getOrCreateDbMetaSecret(key: string, generator: () => string): string {
  const existing = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as {value: string} | undefined;
  if (existing?.value && existing.value.trim()) {
    return existing.value.trim();
  }
  const fresh = generator();
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, fresh);
  return fresh;
}

export interface DbLoginChallengeRow {
  id: string;
  userId: number;
  username: string;
  isEnvAdmin: boolean;
  failedAttempts: number;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export function createLoginChallenge(params: {
  id: string;
  userId: number;
  username: string;
  isEnvAdmin?: boolean;
  expiresAt: string;
}): void {
  const now = new Date().toISOString();
  db.prepare('DELETE FROM login_challenges WHERE expiresAt <= ? OR consumedAt IS NOT NULL').run(now);
  db.prepare(
    `INSERT INTO login_challenges (id, userId, username, isEnvAdmin, failedAttempts, expiresAt, consumedAt, createdAt)
     VALUES (?, ?, ?, ?, 0, ?, NULL, ?)`
  ).run(params.id, params.userId, params.username, params.isEnvAdmin ? 1 : 0, params.expiresAt, now);
}

export function findActiveLoginChallenge(id: string): DbLoginChallengeRow | null {
  const row = db.prepare('SELECT * FROM login_challenges WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row || row.consumedAt) return null;
  const expiresAt = String(row.expiresAt || '');
  if (!expiresAt || Date.parse(expiresAt) <= Date.now()) return null;
  return {
    id: String(row.id),
    userId: Number(row.userId),
    username: String(row.username),
    isEnvAdmin: Boolean(row.isEnvAdmin),
    failedAttempts: Number(row.failedAttempts || 0),
    expiresAt,
    consumedAt: null,
    createdAt: String(row.createdAt || ''),
  };
}

export function incrementLoginChallengeFailure(id: string): number {
  const row = db.prepare('SELECT failedAttempts FROM login_challenges WHERE id = ?').get(id) as {failedAttempts: number} | undefined;
  const next = Number(row?.failedAttempts || 0) + 1;
  if (next >= 5) {
    db.prepare('UPDATE login_challenges SET failedAttempts = ?, consumedAt = ? WHERE id = ?').run(
      next,
      new Date().toISOString(),
      id
    );
  } else {
    db.prepare('UPDATE login_challenges SET failedAttempts = ? WHERE id = ?').run(next, id);
  }
  return next;
}

export function consumeLoginChallenge(id: string): boolean {
  const now = new Date().toISOString();
  const info = db
    .prepare('UPDATE login_challenges SET consumedAt = ? WHERE id = ? AND consumedAt IS NULL')
    .run(now, id);
  return Number(info.changes) > 0;
}

export function consumeDestructiveReauthNonce(rid: string, expiresAtIso: string): boolean {
  const now = new Date().toISOString();
  db.prepare('DELETE FROM consumed_reauth_nonces WHERE expiresAt <= ?').run(now);
  try {
    db.prepare('INSERT INTO consumed_reauth_nonces (rid, expiresAt, consumedAt) VALUES (?, ?, ?)').run(
      rid,
      expiresAtIso,
      now
    );
    return true;
  } catch {
    return false;
  }
}

export interface DbSessionRow {
  id: number;
  jti: string;
  userId: number;
  username: string;
  role: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export function createUserSession(params: {
  jti: string;
  userId: number;
  username: string;
  role: string;
  ipAddress: string;
  userAgent: string;
  expiresAt: string;
}): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO user_sessions (
       jti, userId, username, role, ipAddress, userAgent, createdAt, lastSeenAt, expiresAt, revokedAt
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
  ).run(
    params.jti,
    params.userId,
    params.username,
    params.role,
    params.ipAddress.slice(0, 80),
    params.userAgent.slice(0, 220),
    now,
    now,
    params.expiresAt
  );
}

export function findActiveSessionByJti(jti: string): DbSessionRow | null {
  const row = db
    .prepare('SELECT * FROM user_sessions WHERE jti = ?')
    .get(jti) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (row.revokedAt) return null;
  const expiresAt = String(row.expiresAt || '');
  if (!expiresAt || Date.parse(expiresAt) <= Date.now()) return null;
  return {
    id: Number(row.id),
    jti: String(row.jti),
    userId: Number(row.userId),
    username: String(row.username),
    role: String(row.role),
    ipAddress: String(row.ipAddress || ''),
    userAgent: String(row.userAgent || ''),
    createdAt: String(row.createdAt || ''),
    lastSeenAt: String(row.lastSeenAt || ''),
    expiresAt,
    revokedAt: null,
  };
}

export function touchUserSession(jti: string, currentLastSeenAt: string): void {
  const lastMs = Date.parse(currentLastSeenAt);
  if (Number.isFinite(lastMs) && Date.now() - lastMs < 60_000) {
    return;
  }
  db.prepare('UPDATE user_sessions SET lastSeenAt = ? WHERE jti = ?').run(
    new Date().toISOString(),
    jti
  );
}

export function revokeSessionByJti(jti: string): {changed: number; session?: {userId: number; username: string}} {
  const row = db
    .prepare('SELECT userId, username FROM user_sessions WHERE jti = ? AND revokedAt IS NULL')
    .get(jti) as {userId: number; username: string} | undefined;
  if (!row) return {changed: 0};
  const info = db
    .prepare('UPDATE user_sessions SET revokedAt = ? WHERE jti = ? AND revokedAt IS NULL')
    .run(new Date().toISOString(), jti);
  return {changed: Number(info.changes), session: row};
}

export function revokeAllSessionsForUser(userId: number, exceptJti?: string): number {
  const now = new Date().toISOString();
  if (exceptJti) {
    const info = db
      .prepare('UPDATE user_sessions SET revokedAt = ? WHERE userId = ? AND jti != ? AND revokedAt IS NULL')
      .run(now, userId, exceptJti);
    return Number(info.changes);
  }
  const info = db
    .prepare('UPDATE user_sessions SET revokedAt = ? WHERE userId = ? AND revokedAt IS NULL')
    .run(now, userId);
  return Number(info.changes);
}

export function revokeOtherSessionsExcept(exceptJti?: string): number {
  const now = new Date().toISOString();
  if (exceptJti) {
    const info = db
      .prepare(
        'UPDATE user_sessions SET revokedAt = ? WHERE jti != ? AND revokedAt IS NULL AND expiresAt > ?'
      )
      .run(now, exceptJti, now);
    return Number(info.changes);
  }
  const info = db
    .prepare('UPDATE user_sessions SET revokedAt = ? WHERE revokedAt IS NULL AND expiresAt > ?')
    .run(now, now);
  return Number(info.changes);
}

export function listActiveSessions(currentJti?: string): UserSessionInfo[] {
  const nowIso = new Date().toISOString();
  const rows = db
    .prepare(
      `SELECT s.*, COALESCE(u.displayName, s.username) AS displayName
       FROM user_sessions s
       LEFT JOIN users u ON u.id = s.userId
       WHERE s.revokedAt IS NULL AND s.expiresAt > ?
       ORDER BY s.lastSeenAt DESC, s.id DESC
       LIMIT 100`
    )
    .all(nowIso) as unknown as Record<string, unknown>[];

  return rows.map((row) => {
    const roleSlug = String(row.role || 'hr');
    const roleMeta = resolveUserRoleMeta(roleSlug);
    const jti = String(row.jti);
    return {
      id: Number(row.id),
      jti,
      userId: Number(row.userId),
      username: String(row.username),
      displayName: String(row.displayName || row.username),
      role: roleSlug,
      roleNameEn: roleMeta.nameEn,
      roleNameBn: roleMeta.nameBn,
      ipAddress: String(row.ipAddress || ''),
      userAgent: String(row.userAgent || ''),
      createdAt: String(row.createdAt || ''),
      lastSeenAt: String(row.lastSeenAt || ''),
      expiresAt: String(row.expiresAt || ''),
      isCurrent: Boolean(currentJti && jti === currentJti),
    };
  });
}

export function recordLoginHistory(params: {
  userId?: number | null;
  username: string;
  eventType: LoginEventType;
  details?: string;
  ipAddress?: string;
  userAgent?: string;
}): void {
  db.prepare(
    `INSERT INTO login_history (userId, username, eventType, details, ipAddress, userAgent, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.userId ?? null,
    params.username.slice(0, 60),
    params.eventType,
    (params.details || '').slice(0, 260),
    (params.ipAddress || '').slice(0, 80),
    (params.userAgent || '').slice(0, 220),
    new Date().toISOString()
  );
  pruneLoginHistory();
}

export function listLoginHistory(
  limit: number = LOG_DISPLAY_LIMITS.securityLogsApi,
  filter?: {userId?: number | null; username?: string}
): LoginHistoryEntry[] {
  const safeLimit = Math.min(LOG_RETENTION_LIMITS.loginHistory, Math.max(1, Math.floor(limit || LOG_DISPLAY_LIMITS.securityLogsApi)));
  const cleanUsername = (filter?.username || '').trim().toLowerCase();
  const hasUserId = typeof filter?.userId === 'number' && Number.isFinite(filter.userId) && filter.userId > 0;

  let rows: Record<string, unknown>[];
  if (hasUserId && cleanUsername) {
    rows = db
      .prepare(
        `SELECT id, userId, username, eventType, details, ipAddress, userAgent, createdAt
         FROM login_history
         WHERE userId = ? OR LOWER(username) = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(Math.floor(filter!.userId!), cleanUsername, safeLimit) as unknown as Record<string, unknown>[];
  } else if (cleanUsername) {
    rows = db
      .prepare(
        `SELECT id, userId, username, eventType, details, ipAddress, userAgent, createdAt
         FROM login_history
         WHERE LOWER(username) = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(cleanUsername, safeLimit) as unknown as Record<string, unknown>[];
  } else if (hasUserId) {
    rows = db
      .prepare(
        `SELECT id, userId, username, eventType, details, ipAddress, userAgent, createdAt
         FROM login_history
         WHERE userId = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(Math.floor(filter!.userId!), safeLimit) as unknown as Record<string, unknown>[];
  } else {
    rows = db
      .prepare(
        `SELECT id, userId, username, eventType, details, ipAddress, userAgent, createdAt
         FROM login_history
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(safeLimit) as unknown as Record<string, unknown>[];
  }

  return rows.map((r) => ({
    id: Number(r.id),
    userId: r.userId !== null && r.userId !== undefined ? Number(r.userId) : null,
    username: String(r.username || ''),
    eventType: String(r.eventType || 'LOGIN_SUCCESS') as LoginEventType,
    details: String(r.details || ''),
    ipAddress: String(r.ipAddress || ''),
    userAgent: String(r.userAgent || ''),
    createdAt: String(r.createdAt || ''),
  }));
}

export function listSecurityAuditLogs(
  limit: number = LOG_DISPLAY_LIMITS.securityLogsApi,
  filter?: {username?: string}
): Array<{
  id: number;
  monthKey: string;
  action: string;
  details: string;
  actorUsername: string;
  targetUsername: string;
  createdAt: string;
}> {
  const safeLimit = Math.min(LOG_RETENTION_LIMITS.securityAuditLogs, Math.max(1, Math.floor(limit || LOG_DISPLAY_LIMITS.securityLogsApi)));
  const cleanUsername = (filter?.username || '').trim().toLowerCase();

  const rows = (cleanUsername
    ? db
        .prepare(
          `SELECT id, monthKey, action, details, COALESCE(actorUsername, '') AS actorUsername,
                  COALESCE(targetUsername, '') AS targetUsername, createdAt
           FROM audit_logs
           WHERE ${SECURITY_AUDIT_WHERE_SQL}
             AND (LOWER(COALESCE(targetUsername, '')) = ? OR LOWER(COALESCE(actorUsername, '')) = ?)
           ORDER BY id DESC
           LIMIT ?`
        )
        .all(cleanUsername, cleanUsername, safeLimit)
    : db
        .prepare(
          `SELECT id, monthKey, action, details, COALESCE(actorUsername, '') AS actorUsername,
                  COALESCE(targetUsername, '') AS targetUsername, createdAt
           FROM audit_logs
           WHERE ${SECURITY_AUDIT_WHERE_SQL}
           ORDER BY id DESC
           LIMIT ?`
        )
        .all(safeLimit)) as unknown as Record<string, unknown>[];

  return rows.map((r) => ({
    id: Number(r.id),
    monthKey: String(r.monthKey || ''),
    action: String(r.action || ''),
    details: String(r.details || ''),
    actorUsername: String(r.actorUsername || ''),
    targetUsername: String(r.targetUsername || ''),
    createdAt: String(r.createdAt || ''),
  }));
}

// --- SQLite (.db) & JSON Dual-Mode Backup/Restore Engine ---

export type RestoreMode = 'replace' | 'merge';

export interface PayrollBackupData {
  settings?: Partial<AppSettings> | null;
  departments?: Array<Record<string, unknown>>;
  designations?: Array<Record<string, unknown>>;
  salaryGrades?: Array<Record<string, unknown>>;
  shifts?: Array<Record<string, unknown>>;
  employees: Array<Record<string, unknown>>;
  monthConfigs?: Array<Record<string, unknown>>;
  attendance?: Array<Record<string, unknown>>;
  rosterEntries?: Array<Record<string, unknown>>;
  monthlyAdjustments?: Array<Record<string, unknown>>;
  paymentMethods?: Array<Record<string, unknown>>;
  companyPaymentAccounts?: Array<Record<string, unknown>>;
  salaryDisbursements?: Array<Record<string, unknown>>;
  employeeLoans?: Array<Record<string, unknown>>;
  loanRepayments?: Array<Record<string, unknown>>;
  leaveQuotas?: Array<Record<string, unknown>>;
  leaveTypes?: Array<Record<string, unknown>>;
  leaveCredits?: Array<Record<string, unknown>>;
  leaveRequests?: Array<Record<string, unknown>>;
  employeeIncrements?: Array<Record<string, unknown>>;
  employeeSettlements?: Array<Record<string, unknown>>;
  recurringItems?: Array<Record<string, unknown>>;
  salaryArrears?: Array<Record<string, unknown>>;
  pfLedger?: Array<Record<string, unknown>>;
  tdsChallans?: Array<Record<string, unknown>>;
  monthlyPayrollSnapshots?: Array<Record<string, unknown>>;
  employeeDocuments?: Array<Record<string, unknown>>;
  employeeDocumentBlobs?: Array<{storedFilename: string; contentBase64: string}>;
  customRoles?: Array<Record<string, unknown>>;
  auditLogs?: Array<Record<string, unknown>>;
}

const SQLITE_HEADER_MAGIC = 'SQLite format 3\0';
const REQUIRED_PAYROLL_DB_TABLES = [
  'settings',
  'employees',
  'departments',
  'designations',
  'salary_grades',
  'shifts',
  'month_configs',
  'attendance',
  'roster_entries',
  'monthly_adjustments',
] as const;

const RESTORE_VALID_ATTENDANCE_STATUSES = new Set<AttendanceStatus>([
  'P',
  'A',
  'H',
  'W',
  'L',
  'G',
]);

function sanitizeRestoreText(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

const SAFE_RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

function sanitizeImageDataUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 2_500_000) return '';
  if (SAFE_RASTER_DATA_URL_RE.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function sanitizeShiftTime(val: unknown, fallback: string): string {
  const s = sanitizeRestoreText(val, 10);
  if (/^([01]?\d|2[0-3]):[0-5]\d$/.test(s)) {
    const [h, m] = s.split(':');
    return `${h.padStart(2, '0')}:${m}`;
  }
  return fallback;
}

function normalizePositiveInt(val: unknown): number | null {
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const MAX_EMPLOYEE_DOC_BYTES = 5 * 1024 * 1024;
const MAX_RESTORE_TOTAL_DOC_BYTES = 150 * 1024 * 1024;

export function detectAllowedDocumentType(buf: Buffer): {mimeType: string; ext: string} | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return {mimeType: 'application/pdf', ext: '.pdf'};
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return {mimeType: 'image/jpeg', ext: '.jpg'};
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return {mimeType: 'image/png', ext: '.png'};
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return {mimeType: 'image/webp', ext: '.webp'};
  }
  return null;
}

export function collectEmployeeDocumentBlobs(): Array<{
  storedFilename: string;
  content: Buffer;
}> {
  const rows = db
    .prepare('SELECT DISTINCT storedFilename FROM employee_documents')
    .all() as Array<{storedFilename?: string}>;
  const blobs: Array<{storedFilename: string; content: Buffer}> = [];
  for (const row of rows) {
    const storedFilename = String(row.storedFilename || '').trim();
    if (!storedFilename) continue;
    const resolved = resolveConfinedDocumentPath(storedFilename);
    if (!resolved) continue;
    try {
      const stat = fs.statSync(resolved);
      if (!stat.isFile() || stat.size === 0 || stat.size > MAX_EMPLOYEE_DOC_BYTES) continue;
      const content = fs.readFileSync(resolved);
      if (!detectAllowedDocumentType(content)) continue;
      blobs.push({storedFilename, content});
    } catch {
      // Skip missing or unreadable files cleanly without aborting backup
    }
  }
  return blobs;
}

export async function exportDatabaseSnapshotBuffer(): Promise<Buffer> {
  const tempPath = path.join(os.tmpdir(), `payroll-bak-${crypto.randomUUID()}.db`);
  let snapDb: DatabaseSync | null = null;
  try {
    await backup(db, tempPath);
    const docBlobs = collectEmployeeDocumentBlobs();
    snapDb = new DatabaseSync(tempPath);
    snapDb.exec('BEGIN;');
    try {
      // Strip credentials, active sessions, TOTP secrets, signing keys, and security logs from exported backups
      snapDb.exec(
        `DELETE FROM users;
         DELETE FROM user_sessions;
         DELETE FROM login_challenges;
         DELETE FROM login_history;
         DELETE FROM consumed_reauth_nonces;
         DELETE FROM meta WHERE key IN ('session_signing_secret_v1', 'totp_master_key_v1');
         DELETE FROM audit_logs WHERE action LIKE 'USER_%' OR action LIKE 'ROLE_%' OR action LIKE 'AUTH_%' OR action LIKE 'SESSION_%';`
      );
      if (docBlobs.length > 0) {
        snapDb.exec(
          'CREATE TABLE IF NOT EXISTS employee_document_blobs (storedFilename TEXT PRIMARY KEY, content BLOB NOT NULL)'
        );
        const insertBlob = snapDb.prepare(
          'INSERT OR REPLACE INTO employee_document_blobs (storedFilename, content) VALUES (?, ?)'
        );
        for (const blob of docBlobs) {
          insertBlob.run(blob.storedFilename, blob.content);
        }
      }
      snapDb.exec('COMMIT;');
    } catch (err) {
      snapDb.exec('ROLLBACK;');
      throw err;
    }
    // Physically reclaim freed pages so deleted credential bytes cannot linger in unallocated space
    snapDb.exec('VACUUM;');
    snapDb.close();
    snapDb = null;
    return await fs.promises.readFile(tempPath);
  } finally {
    if (snapDb) {
      try {
        snapDb.close();
      } catch {
        // ignore close cleanup errors
      }
    }
    await Promise.allSettled([
      fs.promises.rm(tempPath, {force: true}),
      fs.promises.rm(`${tempPath}-wal`, {force: true}),
      fs.promises.rm(`${tempPath}-shm`, {force: true}),
    ]);
  }
}

export function readValidatedSqliteBackup(buffer: Buffer): PayrollBackupData {
  if (!Buffer.isBuffer(buffer) || buffer.length < 100) {
    throw new Error('Invalid or empty SQLite database file.');
  }
  const magic = buffer.subarray(0, 16).toString('utf8');
  if (magic !== SQLITE_HEADER_MAGIC) {
    throw new Error('Invalid SQLite database header. Please select a valid .db backup file.');
  }

  const tempPath = path.join(os.tmpdir(), `payroll-restore-${crypto.randomUUID()}.db`);
  let srcDb: DatabaseSync | null = null;
  try {
    fs.writeFileSync(tempPath, buffer, {mode: 0o600});
    srcDb = new DatabaseSync(tempPath, {readOnly: true});
    srcDb.exec('PRAGMA trusted_schema = OFF;');

    const integrityRows = srcDb
      .prepare('PRAGMA integrity_check;')
      .all() as Array<Record<string, unknown>>;
    const integrityValue =
      integrityRows.length === 1 ? String(Object.values(integrityRows[0])[0] || '').toLowerCase() : '';
    if (integrityValue !== 'ok') {
      throw new Error('SQLite integrity check failed. The backup file appears corrupted.');
    }

    const tableRows = srcDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{name: string}>;
    const tableSet = new Set(tableRows.map((r) => r.name));
    for (const required of REQUIRED_PAYROLL_DB_TABLES) {
      if (!tableSet.has(required)) {
        throw new Error(`Uploaded .db file is missing required payroll table: ${required}`);
      }
    }

    let settings: Partial<AppSettings> | null = null;
    const settingsRow = srcDb
      .prepare('SELECT data FROM settings WHERE id = 1')
      .get() as {data?: string} | undefined;
    if (settingsRow?.data) {
      try {
        const parsed = JSON.parse(settingsRow.data) as unknown;
        if (parsed && typeof parsed === 'object') {
          settings = parsed as Partial<AppSettings>;
        }
      } catch {
        settings = null;
      }
    }

    const readAll = (sql: string) =>
      srcDb!.prepare(sql).all() as unknown as Array<Record<string, unknown>>;

    const safeReadOptionalTable = (tableName: string, sql: string) => {
      const exists = srcDb!
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(tableName);
      return exists ? readAll(sql) : [];
    };

    return {
      settings,
      departments: readAll('SELECT * FROM departments ORDER BY id ASC'),
      designations: readAll('SELECT * FROM designations ORDER BY id ASC'),
      salaryGrades: readAll('SELECT * FROM salary_grades ORDER BY id ASC'),
      shifts: readAll('SELECT * FROM shifts ORDER BY sortOrder ASC, id ASC'),
      employees: readAll('SELECT * FROM employees ORDER BY employeeId ASC'),
      monthConfigs: readAll('SELECT * FROM month_configs'),
      attendance: readAll('SELECT * FROM attendance'),
      rosterEntries: readAll('SELECT * FROM roster_entries'),
      monthlyAdjustments: readAll('SELECT * FROM monthly_adjustments'),
      paymentMethods: safeReadOptionalTable('payment_methods', 'SELECT * FROM payment_methods ORDER BY sortOrder ASC, id ASC'),
      companyPaymentAccounts: safeReadOptionalTable('company_payment_accounts', 'SELECT * FROM company_payment_accounts ORDER BY id ASC'),
      salaryDisbursements: safeReadOptionalTable('salary_disbursements', 'SELECT * FROM salary_disbursements'),
      employeeLoans: safeReadOptionalTable('employee_loans', 'SELECT * FROM employee_loans ORDER BY id ASC'),
      loanRepayments: safeReadOptionalTable('loan_repayments', 'SELECT * FROM loan_repayments ORDER BY id ASC'),
      leaveQuotas: safeReadOptionalTable('leave_quotas', 'SELECT * FROM leave_quotas ORDER BY year ASC'),
      leaveTypes: safeReadOptionalTable('leave_types', 'SELECT * FROM leave_types ORDER BY sortOrder ASC, id ASC'),
      leaveCredits: safeReadOptionalTable('leave_credits', 'SELECT * FROM leave_credits ORDER BY id ASC'),
      leaveRequests: safeReadOptionalTable('leave_requests', 'SELECT * FROM leave_requests ORDER BY id ASC'),
      employeeIncrements: safeReadOptionalTable('employee_increments', 'SELECT * FROM employee_increments ORDER BY id ASC'),
      employeeSettlements: safeReadOptionalTable('employee_settlements', 'SELECT * FROM employee_settlements ORDER BY id ASC'),
      recurringItems: safeReadOptionalTable('employee_recurring_items', 'SELECT * FROM employee_recurring_items ORDER BY id ASC'),
      salaryArrears: safeReadOptionalTable('salary_arrears', 'SELECT * FROM salary_arrears ORDER BY id ASC'),
      pfLedger: safeReadOptionalTable('pf_ledger', 'SELECT * FROM pf_ledger ORDER BY id ASC'),
      tdsChallans: safeReadOptionalTable('tds_challans', 'SELECT * FROM tds_challans ORDER BY id ASC'),
      monthlyPayrollSnapshots: safeReadOptionalTable('monthly_payroll_snapshots', 'SELECT * FROM monthly_payroll_snapshots ORDER BY id ASC'),
      employeeDocuments: safeReadOptionalTable('employee_documents', 'SELECT * FROM employee_documents ORDER BY id ASC'),
      employeeDocumentBlobs: safeReadOptionalTable(
        'employee_document_blobs',
        'SELECT storedFilename, content FROM employee_document_blobs'
      )
        .map((row) => {
          const storedFilename = String(row.storedFilename || '').trim();
          const rawContent = row.content;
          if (!storedFilename || !resolveConfinedDocumentPath(storedFilename)) return null;
          const buf = Buffer.isBuffer(rawContent)
            ? rawContent
            : rawContent instanceof Uint8Array
              ? Buffer.from(rawContent)
              : null;
          if (!buf || buf.length === 0 || buf.length > MAX_EMPLOYEE_DOC_BYTES) return null;
          if (!detectAllowedDocumentType(buf)) return null;
          return {storedFilename, contentBase64: buf.toString('base64')};
        })
        .filter(
          (item): item is {storedFilename: string; contentBase64: string} => item !== null
        ),
      customRoles: safeReadOptionalTable('roles', 'SELECT * FROM roles WHERE isSystem = 0 ORDER BY id ASC'),
      auditLogs: safeReadOptionalTable(
        'audit_logs',
        `SELECT monthKey, action, details, actorUsername, targetUsername, createdAt
         FROM audit_logs
         WHERE action NOT LIKE 'USER_%' AND action NOT LIKE 'ROLE_%' AND action NOT LIKE 'AUTH_%' AND action NOT LIKE 'SESSION_%'
         ORDER BY id ASC`
      ),
    };
  } finally {
    if (srcDb) {
      try {
        srcDb.close();
      } catch {
        // ignore close cleanup errors
      }
    }
    try {
      fs.rmSync(tempPath, {force: true});
      fs.rmSync(`${tempPath}-wal`, {force: true});
      fs.rmSync(`${tempPath}-shm`, {force: true});
    } catch {
      // ignore temp file cleanup errors
    }
  }
}

export function restorePayrollDataPayload(
  payload: PayrollBackupData,
  options: {
    mode: RestoreMode;
    format: 'DB' | 'JSON';
    actorUsername?: string;
    includeCustomRolesAndAudits?: boolean;
  }
): {restoredEmployees: number; mode: RestoreMode} {
  if (!payload || !Array.isArray(payload.employees)) {
    throw new Error('Invalid backup payload: employees list is required.');
  }

  const mode: RestoreMode = options.mode === 'merge' ? 'merge' : 'replace';
    const {
      settings,
      departments = [],
      designations = [],
      salaryGrades = [],
      shifts = [],
      employees = [],
      monthConfigs = [],
      attendance = [],
      rosterEntries = [],
      monthlyAdjustments = [],
      paymentMethods = [],
      companyPaymentAccounts = [],
      salaryDisbursements = [],
      employeeLoans = [],
      loanRepayments = [],
      leaveQuotas = [],
      leaveTypes = [],
      leaveCredits = [],
      leaveRequests = [],
      employeeIncrements = [],
      employeeSettlements = [],
      recurringItems = [],
      salaryArrears = [],
      pfLedger = [],
      tdsChallans = [],
      monthlyPayrollSnapshots = [],
      employeeDocuments = [],
      employeeDocumentBlobs,
      customRoles = [],
      auditLogs = [],
    } = payload;
    const validRestoredDocFilenames = new Set<string>();

    const now = new Date().toISOString();
    let restoredEmployees = 0;
    const touchedMonthKeys = new Set<string>();

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      const validEmployeeIds = new Set<string>();

      if (mode === 'replace') {
        db.exec('DELETE FROM monthly_payroll_snapshots');
        db.exec('DELETE FROM tds_challans');
        db.exec('DELETE FROM pf_ledger');
        db.exec('DELETE FROM employee_documents');
        db.exec('DELETE FROM salary_arrears');
        db.exec('DELETE FROM employee_recurring_items');
        db.exec('DELETE FROM employee_settlements');
        db.exec('DELETE FROM employee_increments');
        db.exec('DELETE FROM leave_credits');
        db.exec('DELETE FROM leave_requests');
        db.exec('DELETE FROM leave_types');
        db.exec('DELETE FROM leave_quotas');
        db.exec('DELETE FROM loan_repayments');
        db.exec('DELETE FROM employee_loans');
        db.exec('DELETE FROM salary_disbursements');
        db.exec('DELETE FROM company_payment_accounts');
        db.exec('DELETE FROM payment_methods');
        db.exec('DELETE FROM roster_entries');
        db.exec('DELETE FROM attendance');
        db.exec('DELETE FROM monthly_adjustments');
        db.exec('DELETE FROM month_configs');
        db.exec('DELETE FROM employees');
        db.exec('DELETE FROM salary_grades');
        db.exec('DELETE FROM shifts');
        db.exec('DELETE FROM departments');
        db.exec('DELETE FROM designations');
        db.exec(
          "DELETE FROM audit_logs WHERE NOT (action LIKE 'USER_%' OR action LIKE 'ROLE_%' OR action LIKE 'AUTH_%' OR action LIKE 'SESSION_%')"
        );

        try {
          db.exec(
            "DELETE FROM sqlite_sequence WHERE name IN ('employees', 'departments', 'designations', 'salary_grades', 'shifts', 'payment_methods', 'company_payment_accounts', 'salary_disbursements', 'employee_loans', 'loan_repayments', 'leave_types', 'leave_credits', 'leave_requests', 'employee_increments', 'employee_settlements', 'employee_recurring_items', 'salary_arrears', 'pf_ledger', 'tds_challans', 'monthly_payroll_snapshots', 'employee_documents', 'attendance', 'monthly_adjustments', 'roster_entries')"
          );
        } catch {
          // sqlite_sequence may not exist yet
        }

        if (settings && typeof settings === 'object') {
          saveSettings({
            ...DEFAULT_SETTINGS,
            ...settings,
            factoryLogo: sanitizeImageDataUrl(settings.factoryLogo),
          });
        }
    } else {
      const existingSetting = db.prepare('SELECT id FROM settings WHERE id = 1').get();
      if (!existingSetting && settings && typeof settings === 'object') {
        saveSettings({
          ...DEFAULT_SETTINGS,
          ...settings,
          factoryLogo: sanitizeImageDataUrl(settings.factoryLogo),
        });
      }
      const existingEmpRows = db
        .prepare('SELECT employeeId FROM employees')
        .all() as Array<{employeeId: string}>;
      for (const row of existingEmpRows) {
        if (row.employeeId) validEmployeeIds.add(row.employeeId);
      }
    }

    const insertDept = db.prepare(
      'INSERT OR IGNORE INTO departments (name, createdAt, updatedAt) VALUES (?, ?, ?)'
    );
    for (const d of departments) {
      const dName = sanitizeRestoreText(d.name, 80);
      if (dName) {
        insertDept.run(
          dName,
          sanitizeRestoreText(d.createdAt, 40) || now,
          sanitizeRestoreText(d.updatedAt, 40) || now
        );
      }
    }

    const insertDesig = db.prepare(
      'INSERT OR IGNORE INTO designations (name, createdAt, updatedAt) VALUES (?, ?, ?)'
    );
    for (const d of designations) {
      const dName = sanitizeRestoreText(d.name, 80);
      if (dName) {
        insertDesig.run(
          dName,
          sanitizeRestoreText(d.createdAt, 40) || now,
          sanitizeRestoreText(d.updatedAt, 40) || now
        );
      }
    }

    const gradeIdMap = new Map<number, number>();
    const findGradeStmt = db.prepare(
      'SELECT id FROM salary_grades WHERE category = ? AND gradeName = ?'
    );
    const updateGradeStmt = db.prepare(`
      UPDATE salary_grades SET
        designationHint = ?, basicSalary = ?, houseRent = ?, medicalAllowance = ?,
        transportAllowance = ?, otherAllowance = ?, sortOrder = ?, updatedAt = ?
      WHERE id = ?
    `);
    const insertGradeStmt = db.prepare(`
      INSERT INTO salary_grades (
        category, gradeName, designationHint, basicSalary, houseRent,
        medicalAllowance, transportAllowance, otherAllowance, sortOrder, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const g of salaryGrades) {
      const gName = sanitizeRestoreText(g.gradeName, 80);
      if (!gName) continue;
      const gCat = normalizeStaffCategory(g.category);
      const hint = sanitizeRestoreText(g.designationHint, 180);
      const basic = Math.max(0, Number(g.basicSalary) || 0);
      const house = Math.max(0, Number(g.houseRent) || 0);
      const med = Math.max(0, Number(g.medicalAllowance) || 0);
      const trans = Math.max(0, Number(g.transportAllowance) || 0);
      const other = Math.max(0, Number(g.otherAllowance) || 0);
      const sortOrder = Math.max(1, Number(g.sortOrder) || 1);
      const createdAt = sanitizeRestoreText(g.createdAt, 40) || now;
      const updatedAt = sanitizeRestoreText(g.updatedAt, 40) || now;
      const oldGradeId = normalizePositiveInt(g.id);

      const existing = findGradeStmt.get(gCat, gName) as {id: number} | undefined;
      let targetGradeId: number;
      if (existing) {
        updateGradeStmt.run(hint, basic, house, med, trans, other, sortOrder, updatedAt, existing.id);
        targetGradeId = Number(existing.id);
      } else {
        const info = insertGradeStmt.run(
          gCat,
          gName,
          hint,
          basic,
          house,
          med,
          trans,
          other,
          sortOrder,
          createdAt,
          updatedAt
        );
        targetGradeId = Number(info.lastInsertRowid);
      }
      if (oldGradeId !== null) {
        gradeIdMap.set(oldGradeId, targetGradeId);
      }
    }

    const shiftIdMap = new Map<number, number>();
    const findShiftStmt = db.prepare('SELECT id FROM shifts WHERE code = ?');
    const updateShiftStmt = db.prepare(`
      UPDATE shifts SET
        name = ?, startTime = ?, endTime = ?, breakMinutes = ?, graceMinutes = ?,
        isNightShift = ?, nightAllowanceRate = ?, colorKey = ?, sortOrder = ?, updatedAt = ?
      WHERE id = ?
    `);
    const insertShiftStmt = db.prepare(`
      INSERT INTO shifts (
        code, name, startTime, endTime, breakMinutes, graceMinutes, isNightShift,
        nightAllowanceRate, colorKey, sortOrder, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const s of shifts) {
      const sCode = sanitizeRestoreText(s.code, 6).toUpperCase();
      const sName = sanitizeRestoreText(s.name, 80);
      if (!sCode || !sName) continue;
      const startTime = sanitizeShiftTime(s.startTime, '08:00');
      const endTime = sanitizeShiftTime(s.endTime, '17:00');
      const breakMinutes = Math.max(0, Number(s.breakMinutes) || 0);
      const graceMinutes = Math.max(0, Number(s.graceMinutes) || 0);
      const isNightShift = s.isNightShift ? 1 : 0;
      const nightRate = Math.max(0, Number(s.nightAllowanceRate) || 0);
      const colorKey = normalizeShiftColor(s.colorKey);
      const sortOrder = Math.max(1, Number(s.sortOrder) || 1);
      const createdAt = sanitizeRestoreText(s.createdAt, 40) || now;
      const updatedAt = sanitizeRestoreText(s.updatedAt, 40) || now;
      const oldShiftId = normalizePositiveInt(s.id);

      const existing = findShiftStmt.get(sCode) as {id: number} | undefined;
      let targetShiftId: number;
      if (existing) {
        updateShiftStmt.run(
          sName,
          startTime,
          endTime,
          breakMinutes,
          graceMinutes,
          isNightShift,
          nightRate,
          colorKey,
          sortOrder,
          updatedAt,
          existing.id
        );
        targetShiftId = Number(existing.id);
      } else {
        const info = insertShiftStmt.run(
          sCode,
          sName,
          startTime,
          endTime,
          breakMinutes,
          graceMinutes,
          isNightShift,
          nightRate,
          colorKey,
          sortOrder,
          createdAt,
          updatedAt
        );
        targetShiftId = Number(info.lastInsertRowid);
      }
      if (oldShiftId !== null) {
        shiftIdMap.set(oldShiftId, targetShiftId);
      }
    }

    const paymentMethodIdMap = new Map<number, number>();
    if (paymentMethods.length > 0) {
      const findPmByCode = db.prepare('SELECT id FROM payment_methods WHERE LOWER(code) = LOWER(?)');
      const insertPm = db.prepare(`
        INSERT INTO payment_methods (
          code, nameEn, nameBn, category, requiresAccountNumber, requiresBankDetails,
          isActive, isSystem, sortOrder, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const updatePm = db.prepare(`
        UPDATE payment_methods
        SET nameEn = ?, nameBn = ?, category = ?, requiresAccountNumber = ?, requiresBankDetails = ?,
            isActive = ?, sortOrder = ?, updatedAt = ?
        WHERE id = ?
      `);
      for (const pm of paymentMethods) {
        const code = sanitizeRestoreText(pm.code, 40).toLowerCase();
        const nameEn = sanitizeRestoreText(pm.nameEn, 80);
        if (!code || !nameEn) continue;
        const nameBn = sanitizeRestoreText(pm.nameBn, 80) || nameEn;
        const rawCat = sanitizeRestoreText(pm.category, 20);
        const category: PaymentMethodCategory =
          rawCat === 'bank' || rawCat === 'mfs' || rawCat === 'cash' ? rawCat : 'other';
        const reqAcc = pm.requiresAccountNumber === false || pm.requiresAccountNumber === 0 ? 0 : 1;
        const reqBank = pm.requiresBankDetails === true || pm.requiresBankDetails === 1 ? 1 : 0;
        const isActive = pm.isActive === false || pm.isActive === 0 ? 0 : 1;
        const isSystem = pm.isSystem === true || pm.isSystem === 1 ? 1 : 0;
        const sortOrder = Math.max(0, Number(pm.sortOrder) || 0);
        const oldPmId = normalizePositiveInt(pm.id);
        const existingPm = findPmByCode.get(code) as {id: number} | undefined;
        let targetPmId: number;
        if (existingPm) {
          updatePm.run(nameEn, nameBn, category, reqAcc, reqBank, isActive, sortOrder, now, existingPm.id);
          targetPmId = existingPm.id;
        } else {
          const info = insertPm.run(
            code,
            nameEn,
            nameBn,
            category,
            reqAcc,
            reqBank,
            isActive,
            isSystem,
            sortOrder,
            sanitizeRestoreText(pm.createdAt, 40) || now,
            sanitizeRestoreText(pm.updatedAt, 40) || now
          );
          targetPmId = Number(info.lastInsertRowid);
        }
        if (oldPmId !== null) paymentMethodIdMap.set(oldPmId, targetPmId);
      }
    } else {
      ensurePaymentMethodsInitialized();
    }

    const companyAccountIdMap = new Map<number, number>();
    if (companyPaymentAccounts.length > 0) {
      const insertAcc = db.prepare(`
        INSERT INTO company_payment_accounts (
          label, paymentMethodId, bankOrProviderName, branchName, accountName, accountNumber,
          routingNumber, isDefault, isActive, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const acc of companyPaymentAccounts) {
        const label = sanitizeRestoreText(acc.label, 100);
        const rawPmId = normalizePositiveInt(acc.paymentMethodId);
        const mappedPmId =
          rawPmId !== null && paymentMethodIdMap.has(rawPmId)
            ? paymentMethodIdMap.get(rawPmId)!
            : (db.prepare('SELECT id FROM payment_methods ORDER BY sortOrder ASC LIMIT 1').get() as {id: number} | undefined)?.id;
        if (!label || !mappedPmId) continue;
        const oldAccId = normalizePositiveInt(acc.id);
        const info = insertAcc.run(
          label,
          mappedPmId,
          sanitizeRestoreText(acc.bankOrProviderName, 100),
          sanitizeRestoreText(acc.branchName, 100),
          sanitizeRestoreText(acc.accountName, 120),
          sanitizeRestoreText(acc.accountNumber, 80),
          sanitizeRestoreText(acc.routingNumber, 30),
          acc.isDefault === true || acc.isDefault === 1 ? 1 : 0,
          acc.isActive === false || acc.isActive === 0 ? 0 : 1,
          sanitizeRestoreText(acc.createdAt, 40) || now,
          sanitizeRestoreText(acc.updatedAt, 40) || now
        );
        if (oldAccId !== null) companyAccountIdMap.set(oldAccId, Number(info.lastInsertRowid));
      }
    }

    const upsertEmpStmt = db.prepare(`
      INSERT INTO employees (
        employeeId, name, guardianName, mobile, nidNumber, presentAddress, permanentAddress,
        staffCategory, salaryGradeId, defaultShiftId, defaultOffDays, department, designation, section,
        joiningDate, basicSalary, houseRent, medicalAllowance, transportAllowance, otherAllowance,
        bankInfo, paymentMethodId, bankName, branchName, accountHolderName, accountNumber, routingNumber,
        isNightAllowanceEligible, isAttendanceBonusEligible, attendanceBonusAmount,
        isPfEnrolled, isTaxExempt, monthlyTaxOverride, isOvertimeEligible,
        email, maritalStatus, nationality, passportOrBirthNo, religion,
        employmentType, confirmationDate, contractEndDate, noticePeriodDays,
        workLocation, reportingManagerId, tinNumber, taxZone, pfJoinDate, pfMemberId,
        status,
        photo, dob, gender, bloodGroup, emergencyContactName, emergencyContactMobile,
        emergencyContactRelation, nomineeName, nomineeRelation, nomineeMobile, nomineeNid,
        education, experienceDetails, punchCardId, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(employeeId) DO UPDATE SET
        name = excluded.name,
        guardianName = excluded.guardianName,
        mobile = excluded.mobile,
        nidNumber = excluded.nidNumber,
        presentAddress = excluded.presentAddress,
        permanentAddress = excluded.permanentAddress,
        staffCategory = excluded.staffCategory,
        salaryGradeId = excluded.salaryGradeId,
        defaultShiftId = excluded.defaultShiftId,
        defaultOffDays = excluded.defaultOffDays,
        department = excluded.department,
        designation = excluded.designation,
        section = excluded.section,
        joiningDate = excluded.joiningDate,
        basicSalary = excluded.basicSalary,
        houseRent = excluded.houseRent,
        medicalAllowance = excluded.medicalAllowance,
        transportAllowance = excluded.transportAllowance,
        otherAllowance = excluded.otherAllowance,
        bankInfo = excluded.bankInfo,
        paymentMethodId = excluded.paymentMethodId,
        bankName = excluded.bankName,
        branchName = excluded.branchName,
        accountHolderName = excluded.accountHolderName,
        accountNumber = excluded.accountNumber,
        routingNumber = excluded.routingNumber,
        isNightAllowanceEligible = excluded.isNightAllowanceEligible,
        isAttendanceBonusEligible = excluded.isAttendanceBonusEligible,
        attendanceBonusAmount = excluded.attendanceBonusAmount,
        isPfEnrolled = excluded.isPfEnrolled,
        isTaxExempt = excluded.isTaxExempt,
        monthlyTaxOverride = excluded.monthlyTaxOverride,
        isOvertimeEligible = excluded.isOvertimeEligible,
        email = excluded.email,
        maritalStatus = excluded.maritalStatus,
        nationality = excluded.nationality,
        passportOrBirthNo = excluded.passportOrBirthNo,
        religion = excluded.religion,
        employmentType = excluded.employmentType,
        confirmationDate = excluded.confirmationDate,
        contractEndDate = excluded.contractEndDate,
        noticePeriodDays = excluded.noticePeriodDays,
        workLocation = excluded.workLocation,
        reportingManagerId = excluded.reportingManagerId,
        tinNumber = excluded.tinNumber,
        taxZone = excluded.taxZone,
        pfJoinDate = excluded.pfJoinDate,
        pfMemberId = excluded.pfMemberId,
        status = excluded.status,
        photo = excluded.photo,
        dob = excluded.dob,
        gender = excluded.gender,
        bloodGroup = excluded.bloodGroup,
        emergencyContactName = excluded.emergencyContactName,
        emergencyContactMobile = excluded.emergencyContactMobile,
        emergencyContactRelation = excluded.emergencyContactRelation,
        nomineeName = excluded.nomineeName,
        nomineeRelation = excluded.nomineeRelation,
        nomineeMobile = excluded.nomineeMobile,
        nomineeNid = excluded.nomineeNid,
        education = excluded.education,
        experienceDetails = excluded.experienceDetails,
        punchCardId = excluded.punchCardId,
        updatedAt = excluded.updatedAt
    `);

    for (const e of employees) {
      const empId = sanitizeRestoreText(e.employeeId, 40);
      const empName = sanitizeRestoreText(e.name, 120);
      if (!empId || !empName) continue;

      const rawGradeId = normalizePositiveInt(e.salaryGradeId);
      const mappedGradeId =
        rawGradeId !== null && gradeIdMap.has(rawGradeId) ? gradeIdMap.get(rawGradeId)! : null;
      const rawShiftId = normalizePositiveInt(e.defaultShiftId);
      const mappedShiftId =
        rawShiftId !== null && shiftIdMap.has(rawShiftId) ? shiftIdMap.get(rawShiftId)! : null;

      const rawGender = sanitizeRestoreText(e.gender, 20);
      const gender =
        rawGender === 'Male' || rawGender === 'Female' || rawGender === 'Other' ? rawGender : '';

      const isNightEligible =
        e.isNightAllowanceEligible === false || e.isNightAllowanceEligible === 0 ? 0 : 1;
      const isBonusEligible =
        e.isAttendanceBonusEligible === false || e.isAttendanceBonusEligible === 0 ? 0 : 1;

      upsertEmpStmt.run(
        empId,
        empName,
        sanitizeRestoreText(e.guardianName, 120),
        sanitizeRestoreText(e.mobile, 40),
        sanitizeRestoreText(e.nidNumber, 30),
        sanitizeRestoreText(e.presentAddress, 250),
        sanitizeRestoreText(e.permanentAddress, 250),
        normalizeStaffCategory(e.staffCategory),
        mappedGradeId,
        mappedShiftId,
        JSON.stringify(parseDefaultOffDays(e.defaultOffDays)),
        sanitizeRestoreText(e.department, 80) || 'Sewing',
        sanitizeRestoreText(e.designation, 80) || 'Operator',
        sanitizeRestoreText(e.section, 60),
        sanitizeRestoreText(e.joiningDate, 20) || now.slice(0, 10),
        Math.max(0, Number(e.basicSalary) || 0),
        Math.max(0, Number(e.houseRent) || 0),
        Math.max(0, Number(e.medicalAllowance) || 0),
        Math.max(0, Number(e.transportAllowance) || 0),
        Math.max(0, Number(e.otherAllowance) || 0),
        sanitizeRestoreText(e.bankInfo, 120),
        (() => {
          const rawPmId = normalizePositiveInt(e.paymentMethodId);
          return rawPmId !== null && paymentMethodIdMap.has(rawPmId)
            ? paymentMethodIdMap.get(rawPmId)!
            : null;
        })(),
        sanitizeRestoreText(e.bankName, 100),
        sanitizeRestoreText(e.branchName, 100),
        sanitizeRestoreText(e.accountHolderName, 120),
        sanitizeRestoreText(e.accountNumber, 80),
        sanitizeRestoreText(e.routingNumber, 30),
        isNightEligible,
        isBonusEligible,
        e.attendanceBonusAmount != null && Number.isFinite(Number(e.attendanceBonusAmount))
          ? Math.max(0, Number(e.attendanceBonusAmount))
          : null,
        e.isPfEnrolled === false || e.isPfEnrolled === 0 ? 0 : 1,
        e.isTaxExempt === true || e.isTaxExempt === 1 ? 1 : 0,
        e.monthlyTaxOverride != null && Number.isFinite(Number(e.monthlyTaxOverride))
          ? Math.max(0, Number(e.monthlyTaxOverride))
          : null,
        e.isOvertimeEligible === false || e.isOvertimeEligible === 0 ? 0 : 1,
        sanitizeRestoreText(e.email, 120),
        sanitizeRestoreText(e.maritalStatus, 20),
        sanitizeRestoreText(e.nationality, 60),
        sanitizeRestoreText(e.passportOrBirthNo, 50),
        sanitizeRestoreText(e.religion, 40),
        sanitizeRestoreText(e.employmentType, 30) || 'permanent',
        sanitizeRestoreText(e.confirmationDate, 20),
        sanitizeRestoreText(e.contractEndDate, 20),
        e.noticePeriodDays != null && Number.isFinite(Number(e.noticePeriodDays))
          ? Math.max(0, Math.floor(Number(e.noticePeriodDays)))
          : null,
        sanitizeRestoreText(e.workLocation, 100),
        sanitizeRestoreText(e.reportingManagerId, 40),
        sanitizeRestoreText(e.tinNumber, 40),
        sanitizeRestoreText(e.taxZone, 80),
        sanitizeRestoreText(e.pfJoinDate, 20),
        sanitizeRestoreText(e.pfMemberId, 40),
        e.status === 'Inactive' ? 'Inactive' : 'Active',
        sanitizeImageDataUrl(e.photo),
        sanitizeRestoreText(e.dob, 20),
        gender,
        sanitizeRestoreText(e.bloodGroup, 10),
        sanitizeRestoreText(e.emergencyContactName, 120),
        sanitizeRestoreText(e.emergencyContactMobile, 40),
        sanitizeRestoreText(e.emergencyContactRelation, 60),
        sanitizeRestoreText(e.nomineeName, 120),
        sanitizeRestoreText(e.nomineeRelation, 60),
        sanitizeRestoreText(e.nomineeMobile, 40),
        sanitizeRestoreText(e.nomineeNid, 30),
        sanitizeRestoreText(e.education, 160),
        sanitizeRestoreText(e.experienceDetails, 300),
        sanitizeRestoreText(e.punchCardId, 40),
        sanitizeRestoreText(e.createdAt, 40) || now,
        sanitizeRestoreText(e.updatedAt, 40) || now
      );
      validEmployeeIds.add(empId);
      restoredEmployees++;
    }

    const upsertCfgStmt = db.prepare(`
      INSERT INTO month_configs (
        monthKey, year, month, weeklyHolidays, regularOtRate, holidayOtRate,
        holidayOtMode, holidayOtMultiplier, payableDaysMode, customPayableDays,
        attendanceDeductionEnabled, deductionBasis, otFormulaMode, defaultAttendanceBonus, isLocked, dataHash, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(monthKey) DO UPDATE SET
        year = excluded.year,
        month = excluded.month,
        weeklyHolidays = excluded.weeklyHolidays,
        regularOtRate = excluded.regularOtRate,
        holidayOtRate = excluded.holidayOtRate,
        holidayOtMode = excluded.holidayOtMode,
        holidayOtMultiplier = excluded.holidayOtMultiplier,
        payableDaysMode = excluded.payableDaysMode,
        customPayableDays = excluded.customPayableDays,
        attendanceDeductionEnabled = excluded.attendanceDeductionEnabled,
        deductionBasis = excluded.deductionBasis,
        otFormulaMode = excluded.otFormulaMode,
        defaultAttendanceBonus = excluded.defaultAttendanceBonus,
        isLocked = excluded.isLocked,
        dataHash = excluded.dataHash,
        updatedAt = excluded.updatedAt
    `);

    for (const c of monthConfigs) {
      const mk = sanitizeRestoreText(c.monthKey, 10);
      if (!/^\d{4}-\d{2}$/.test(mk)) continue;
      const year = Number(c.year);
      const month = Number(c.month);
      if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) continue;
      const weeklyHolidays =
        typeof c.weeklyHolidays === 'string'
          ? c.weeklyHolidays
          : JSON.stringify(c.weeklyHolidays || [5]);
      const payableMode =
        c.payableDaysMode === 'calendar_days' ||
        c.payableDaysMode === 'working_days' ||
        c.payableDaysMode === 'custom'
          ? c.payableDaysMode
          : 'fixed_30';

      upsertCfgStmt.run(
        mk,
        year,
        month,
        weeklyHolidays,
        Math.max(0, Number(c.regularOtRate) || 65),
        Math.max(0, Number(c.holidayOtRate) || 130),
        c.holidayOtMode === 'fixed' ? 'fixed' : 'multiplier',
        Math.max(0, Number(c.holidayOtMultiplier) || 2),
        payableMode,
        Math.max(1, Number(c.customPayableDays) || 30),
        c.attendanceDeductionEnabled ? 1 : 0,
        c.deductionBasis === 'gross' ? 'gross' : 'basic',
        c.otFormulaMode === 'basic_based' ? 'basic_based' : 'fixed_rate',
        c.defaultAttendanceBonus != null ? Math.max(0, Number(c.defaultAttendanceBonus) || 0) : 1000,
        c.isLocked ? 1 : 0,
        sanitizeRestoreText(c.dataHash, 128),
        sanitizeRestoreText(c.updatedAt, 40) || now
      );
      touchedMonthKeys.add(mk);
    }

    const upsertAttStmt = db.prepare(`
      INSERT INTO attendance (
        monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
        status = excluded.status,
        regularOtHours = excluded.regularOtHours,
        holidayOtHours = excluded.holidayOtHours,
        inTime = excluded.inTime,
        outTime = excluded.outTime,
        lateMinutes = excluded.lateMinutes,
        compOffDays = excluded.compOffDays
    `);

    for (const a of attendance) {
      const mk = sanitizeRestoreText(a.monthKey, 10);
      const empId = sanitizeRestoreText(a.employeeId, 40);
      const day = Number(a.day);
      const st = String(a.status) as AttendanceStatus;
      if (
        !/^\d{4}-\d{2}$/.test(mk) ||
        !validEmployeeIds.has(empId) ||
        !Number.isInteger(day) ||
        day < 1 ||
        day > 31 ||
        !RESTORE_VALID_ATTENDANCE_STATUSES.has(st)
      ) {
        continue;
      }
      const restInTime = st === 'A' ? '' : normalizeTimeHHMM(typeof a.inTime === 'string' ? a.inTime : '');
      const restOutTime = st === 'A' ? '' : normalizeTimeHHMM(typeof a.outTime === 'string' ? a.outTime : '');
      const restLate = st === 'A' ? 0 : Math.max(0, Math.min(720, Math.round(Number(a.lateMinutes) || 0)));
      const rawCompOff = Number(a.compOffDays) || 0;
      const restCompOff =
        (st === 'W' || st === 'G') && (rawCompOff === 0.5 || rawCompOff === 1) ? rawCompOff : 0;
      upsertAttStmt.run(
        mk,
        empId,
        day,
        st,
        st === 'A' ? 0 : Math.max(0, Number(a.regularOtHours) || 0),
        st === 'A' ? 0 : Math.max(0, Number(a.holidayOtHours) || 0),
        restInTime,
        restOutTime,
        restLate,
        restCompOff
      );
      touchedMonthKeys.add(mk);
    }

    const upsertRosterStmt = db.prepare(`
      INSERT INTO roster_entries (monthKey, employeeId, day, shiftId, isWeeklyOff, note)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
        shiftId = excluded.shiftId,
        isWeeklyOff = excluded.isWeeklyOff,
        note = excluded.note
    `);

    for (const r of rosterEntries) {
      const mk = sanitizeRestoreText(r.monthKey, 10);
      const empId = sanitizeRestoreText(r.employeeId, 40);
      const day = Number(r.day);
      if (
        !/^\d{4}-\d{2}$/.test(mk) ||
        !validEmployeeIds.has(empId) ||
        !Number.isInteger(day) ||
        day < 1 ||
        day > 31
      ) {
        continue;
      }
      const rawShiftId = normalizePositiveInt(r.shiftId);
      const mappedShift =
        rawShiftId !== null && shiftIdMap.has(rawShiftId) ? shiftIdMap.get(rawShiftId)! : null;
      upsertRosterStmt.run(
        mk,
        empId,
        day,
        mappedShift,
        r.isWeeklyOff ? 1 : 0,
        sanitizeRestoreText(r.note, 120)
      );
    }

    const upsertAdjStmt = db.prepare(`
      INSERT INTO monthly_adjustments (
        monthKey, employeeId, extraRegularOtHours, extraHolidayOtHours,
        attendanceBonus, attendanceBonusOverride, festivalBonus, productionBonus, nightAllowance,
        otherBonus, otherDeduction, deductionNote, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(monthKey, employeeId) DO UPDATE SET
        extraRegularOtHours = excluded.extraRegularOtHours,
        extraHolidayOtHours = excluded.extraHolidayOtHours,
        attendanceBonus = excluded.attendanceBonus,
        attendanceBonusOverride = excluded.attendanceBonusOverride,
        festivalBonus = excluded.festivalBonus,
        productionBonus = excluded.productionBonus,
        nightAllowance = excluded.nightAllowance,
        otherBonus = excluded.otherBonus,
        otherDeduction = excluded.otherDeduction,
        deductionNote = excluded.deductionNote,
        updatedAt = excluded.updatedAt
    `);

    for (const m of monthlyAdjustments) {
      const mk = sanitizeRestoreText(m.monthKey, 10);
      const empId = sanitizeRestoreText(m.employeeId, 40);
      if (!/^\d{4}-\d{2}$/.test(mk) || !validEmployeeIds.has(empId)) {
        continue;
      }
      upsertAdjStmt.run(
        mk,
        empId,
        Math.max(0, Number(m.extraRegularOtHours) || 0),
        Math.max(0, Number(m.extraHolidayOtHours) || 0),
        Math.max(0, Number(m.attendanceBonus) || 0),
        m.attendanceBonusOverride != null && Number.isFinite(Number(m.attendanceBonusOverride))
          ? Math.max(0, Number(m.attendanceBonusOverride))
          : null,
        Math.max(0, Number(m.festivalBonus) || 0),
        Math.max(0, Number(m.productionBonus) || 0),
        Math.max(0, Number(m.nightAllowance) || 0),
        Math.max(0, Number(m.otherBonus) || 0),
        Math.max(0, Number(m.otherDeduction) || 0),
        sanitizeRestoreText(m.deductionNote, 200),
        sanitizeRestoreText(m.updatedAt, 40) || now
      );
      touchedMonthKeys.add(mk);
    }

    if (salaryDisbursements.length > 0) {
      const upsertDisbStmt = db.prepare(`
        INSERT INTO salary_disbursements (
          monthKey, employeeId, status, paidAmount, paymentMethodId, companyAccountId,
          paymentDate, referenceNo, note, updatedBy, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(monthKey, employeeId) DO UPDATE SET
          status = excluded.status,
          paidAmount = excluded.paidAmount,
          paymentMethodId = excluded.paymentMethodId,
          companyAccountId = excluded.companyAccountId,
          paymentDate = excluded.paymentDate,
          referenceNo = excluded.referenceNo,
          note = excluded.note,
          updatedBy = excluded.updatedBy,
          updatedAt = excluded.updatedAt
      `);
      for (const d of salaryDisbursements) {
        const mk = sanitizeRestoreText(d.monthKey, 10);
        const empId = sanitizeRestoreText(d.employeeId, 40);
        if (!mk || !empId || !validEmployeeIds.has(empId)) continue;
        const rawPmId = normalizePositiveInt(d.paymentMethodId);
        const rawAccId = normalizePositiveInt(d.companyAccountId);
        upsertDisbStmt.run(
          mk,
          empId,
          d.status === 'paid' ? 'paid' : 'unpaid',
          Math.max(0, Number(d.paidAmount) || 0),
          rawPmId !== null && paymentMethodIdMap.has(rawPmId) ? paymentMethodIdMap.get(rawPmId)! : null,
          rawAccId !== null && companyAccountIdMap.has(rawAccId) ? companyAccountIdMap.get(rawAccId)! : null,
          sanitizeRestoreText(d.paymentDate, 20),
          sanitizeRestoreText(d.referenceNo, 100),
          sanitizeRestoreText(d.note, 250),
          sanitizeRestoreText(d.updatedBy, 80),
          sanitizeRestoreText(d.updatedAt, 40) || now
        );
      }
    }

    if (employeeLoans.length > 0) {
      const loanIdMap = new Map<number, number>();
      const findExistingLoan = db.prepare(
        `SELECT id FROM employee_loans
         WHERE employeeId = ? AND startMonthKey = ? AND principalAmount = ? AND createdAt = ?
         LIMIT 1`
      );
      const insertLoanStmt = db.prepare(`
        INSERT INTO employee_loans (
          employeeId, loanType, principalAmount, monthlyInstallment, totalInstallments,
          paidAmount, startMonthKey, reason, status, createdBy, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const l of employeeLoans) {
        const empId = sanitizeRestoreText(l.employeeId, 40);
        const startMk = sanitizeRestoreText(l.startMonthKey, 10);
        const principal = Math.max(0.01, Number(l.principalAmount) || 0);
        const installment = Math.max(0.01, Number(l.monthlyInstallment) || principal);
        if (!empId || !validEmployeeIds.has(empId) || !/^\d{4}-\d{2}$/.test(startMk)) continue;
        const createdAt = sanitizeRestoreText(l.createdAt, 40) || now;
        const oldLoanId = normalizePositiveInt(l.id);
        let newLoanId: number | null = null;
        if (mode === 'merge') {
          const existing = findExistingLoan.get(empId, startMk, principal, createdAt) as {id: number} | undefined;
          if (existing) newLoanId = Number(existing.id);
        }
        if (newLoanId === null) {
          const rawStatus = sanitizeRestoreText(l.status, 20);
          const loanStatus: LoanStatus =
            rawStatus === 'paused' || rawStatus === 'paid' || rawStatus === 'cancelled' ? rawStatus : 'active';
          const info = insertLoanStmt.run(
            empId,
            l.loanType === 'loan' ? 'loan' : 'advance',
            principal,
            installment,
            Math.max(1, Math.round(Number(l.totalInstallments) || 1)),
            Math.max(0, Number(l.paidAmount) || 0),
            startMk,
            sanitizeRestoreText(l.reason, 240),
            loanStatus,
            sanitizeRestoreText(l.createdBy, 80),
            createdAt,
            sanitizeRestoreText(l.updatedAt, 40) || now
          );
          newLoanId = Number(info.lastInsertRowid);
        }
        if (oldLoanId !== null) {
          loanIdMap.set(oldLoanId, newLoanId);
        }
      }

      if (loanRepayments.length > 0) {
        const findExistingRep = db.prepare(
          `SELECT id FROM loan_repayments WHERE loanId = ? AND monthKey = ? AND amount = ? AND createdAt = ? LIMIT 1`
        );
        const insertRepStmt = db.prepare(`
          INSERT INTO loan_repayments (
            loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const affectedLoanIds = new Set<number>();
        for (const r of loanRepayments) {
          const oldLoanId = normalizePositiveInt(r.loanId);
          const mappedLoanId = oldLoanId !== null ? loanIdMap.get(oldLoanId) : undefined;
          const empId = sanitizeRestoreText(r.employeeId, 40);
          const mk = sanitizeRestoreText(r.monthKey, 10);
          const amt = Math.max(0.01, Number(r.amount) || 0);
          const createdAt = sanitizeRestoreText(r.createdAt, 40) || now;
          if (!mappedLoanId || !empId || !validEmployeeIds.has(empId) || !/^\d{4}-\d{2}$/.test(mk)) continue;
          if (mode === 'merge') {
            const existing = findExistingRep.get(mappedLoanId, mk, amt, createdAt);
            if (existing) continue;
          }
          insertRepStmt.run(
            mappedLoanId,
            empId,
            mk,
            amt,
            r.source === 'manual' ? 'manual' : 'payroll',
            sanitizeRestoreText(r.paymentMethod, 80),
            sanitizeRestoreText(r.note, 240),
            sanitizeRestoreText(r.recordedBy, 80),
            createdAt
          );
          affectedLoanIds.add(mappedLoanId);
        }
        for (const lid of affectedLoanIds) {
          recalculateLoanPaidAmountTx(lid);
        }
      }
    }

    if (leaveQuotas.length > 0) {
      const upsertQuotaStmt = db.prepare(`
        INSERT INTO leave_quotas (year, annualQuota, casualQuota, sickQuota, updatedAt)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(year) DO UPDATE SET
          annualQuota = excluded.annualQuota,
          casualQuota = excluded.casualQuota,
          sickQuota = excluded.sickQuota,
          updatedAt = excluded.updatedAt
      `);
      for (const q of leaveQuotas) {
        const yr = Number(q.year);
        if (!Number.isInteger(yr) || yr < 2000 || yr > 2100) continue;
        upsertQuotaStmt.run(
          yr,
          Math.max(0, Number(q.annualQuota) || 0),
          Math.max(0, Number(q.casualQuota) || 0),
          Math.max(0, Number(q.sickQuota) || 0),
          sanitizeRestoreText(q.updatedAt, 40) || now
        );
      }
    }

    if (leaveRequests.length > 0) {
      const findExistingLeave = db.prepare(
        `SELECT id FROM leave_requests WHERE employeeId = ? AND startDate = ? AND endDate = ? LIMIT 1`
      );
      const insertLeaveStmt = db.prepare(`
        INSERT INTO leave_requests (
          employeeId, leaveType, startDate, endDate, totalDays, isHalfDay, excludeHolidays,
          reason, status, reviewedBy, reviewedAt, reviewNote, syncedToAttendance, createdBy, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const lr of leaveRequests) {
        const empId = sanitizeRestoreText(lr.employeeId, 40);
        const startDate = sanitizeRestoreText(lr.startDate, 20);
        const endDate = sanitizeRestoreText(lr.endDate, 20);
        if (!empId || !validEmployeeIds.has(empId) || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) continue;
        if (mode === 'merge' && findExistingLeave.get(empId, startDate, endDate)) continue;
        const rawType = sanitizeRestoreText(lr.leaveType, 32)
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '_')
          .replace(/_+/g, '_');
        const lType: LeaveType = rawType || 'casual';
        const rawStatus = sanitizeRestoreText(lr.status, 20);
        const lStatus: LeaveStatus =
          rawStatus === 'approved' || rawStatus === 'rejected' || rawStatus === 'cancelled' ? rawStatus : 'pending';
        insertLeaveStmt.run(
          empId,
          lType,
          startDate,
          endDate,
          Math.max(0.5, Number(lr.totalDays) || 1),
          lr.isHalfDay ? 1 : 0,
          lr.excludeHolidays === 0 || lr.excludeHolidays === false ? 0 : 1,
          sanitizeRestoreText(lr.reason, 300),
          lStatus,
          sanitizeRestoreText(lr.reviewedBy, 80),
          sanitizeRestoreText(lr.reviewedAt, 40),
          sanitizeRestoreText(lr.reviewNote, 240),
          lr.syncedToAttendance ? 1 : 0,
          sanitizeRestoreText(lr.createdBy, 80),
          sanitizeRestoreText(lr.createdAt, 40) || now,
          sanitizeRestoreText(lr.updatedAt, 40) || now
        );
      }
    }

    if (employeeIncrements.length > 0) {
      const findExistingInc = db.prepare(
        `SELECT id FROM employee_increments WHERE employeeId = ? AND effectiveDate = ? AND changeType = ? AND newGross = ? LIMIT 1`
      );
      const insertIncStmt = db.prepare(`
        INSERT INTO employee_increments (
          employeeId, changeType, effectiveDate,
          prevBasic, newBasic, prevHouseRent, newHouseRent, prevMedical, newMedical,
          prevTransport, newTransport, prevOtherAllowance, newOtherAllowance, prevGross, newGross,
          prevDesignation, newDesignation, prevDepartment, newDepartment,
          prevSalaryGradeId, newSalaryGradeId, reason, appliedToProfile, status, appliedAt, revertedAt, recordedBy, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const inc of employeeIncrements) {
        const empId = sanitizeRestoreText(inc.employeeId, 40);
        const effDate = sanitizeRestoreText(inc.effectiveDate, 20);
        if (!empId || !validEmployeeIds.has(empId) || !/^\d{4}-\d{2}-\d{2}$/.test(effDate)) continue;
        const rawCt = sanitizeRestoreText(inc.changeType, 20);
        const ct: IncrementChangeType =
          rawCt === 'promotion' || rawCt === 'both' || rawCt === 'transfer' ? rawCt : 'increment';
        const newGross = Math.max(0, Number(inc.newGross) || 0);
        if (mode === 'merge' && findExistingInc.get(empId, effDate, ct, newGross)) continue;
        const prevGId = normalizePositiveInt(inc.prevSalaryGradeId);
        const newGId = normalizePositiveInt(inc.newSalaryGradeId);
        const rawSt = sanitizeRestoreText(inc.status, 20);
        const incStatus: IncrementStatus =
          rawSt === 'scheduled' || rawSt === 'reverted' ? rawSt : inc.appliedToProfile === 0 || inc.appliedToProfile === false ? 'scheduled' : 'applied';
        insertIncStmt.run(
          empId,
          ct,
          effDate,
          Math.max(0, Number(inc.prevBasic) || 0),
          Math.max(0, Number(inc.newBasic) || 0),
          Math.max(0, Number(inc.prevHouseRent) || 0),
          Math.max(0, Number(inc.newHouseRent) || 0),
          Math.max(0, Number(inc.prevMedical) || 0),
          Math.max(0, Number(inc.newMedical) || 0),
          Math.max(0, Number(inc.prevTransport) || 0),
          Math.max(0, Number(inc.newTransport) || 0),
          Math.max(0, Number(inc.prevOtherAllowance) || 0),
          Math.max(0, Number(inc.newOtherAllowance) || 0),
          Math.max(0, Number(inc.prevGross) || 0),
          newGross,
          sanitizeRestoreText(inc.prevDesignation, 80),
          sanitizeRestoreText(inc.newDesignation, 80),
          sanitizeRestoreText(inc.prevDepartment, 80),
          sanitizeRestoreText(inc.newDepartment, 80),
          prevGId !== null && gradeIdMap.has(prevGId) ? gradeIdMap.get(prevGId)! : null,
          newGId !== null && gradeIdMap.has(newGId) ? gradeIdMap.get(newGId)! : null,
          sanitizeRestoreText(inc.reason, 300),
          inc.appliedToProfile ? 1 : 0,
          incStatus,
          sanitizeRestoreText(inc.appliedAt, 40),
          sanitizeRestoreText(inc.revertedAt, 40),
          sanitizeRestoreText(inc.recordedBy, 80),
          sanitizeRestoreText(inc.createdAt, 40) || now
        );
      }
    }

    if (employeeSettlements.length > 0) {
      const findExistingSettle = db.prepare(
        `SELECT id FROM employee_settlements WHERE employeeId = ? AND lastWorkingDay = ? AND status = ? LIMIT 1`
      );
      const insertSettleStmt = db.prepare(`
        INSERT INTO employee_settlements (
          employeeId, employeeName, department, designation, joiningDate,
          separationType, lastWorkingDay, settlementMonthKey,
          workedDaysInMonth, payableDaysInMonth, proRataBasic, proRataGross,
          overtimeAmount, bonusAmount, leaveEncashmentDays, leaveEncashmentDivisor, leaveEncashmentAmount,
          serviceBenefitAmount, otherAddition, attendanceDeduction, loanRecoveryAmount,
          taxDeduction, otherDeduction, grossSettlement, totalDeduction, netPayable,
          note, status, loansSettled, employeeDeactivated, finalizedBy, finalizedAt,
          createdBy, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const st of employeeSettlements) {
        const empId = sanitizeRestoreText(st.employeeId, 40);
        const lwd = sanitizeRestoreText(st.lastWorkingDay, 20);
        if (!empId || !validEmployeeIds.has(empId) || !/^\d{4}-\d{2}-\d{2}$/.test(lwd)) continue;
        const stStatus: SettlementStatus = st.status === 'finalized' ? 'finalized' : 'draft';
        if (mode === 'merge' && findExistingSettle.get(empId, lwd, stStatus)) continue;
        const rawSep = sanitizeRestoreText(st.separationType, 20);
        const sepType: SettlementSeparationType =
          rawSep === 'terminated' || rawSep === 'retired' || rawSep === 'other' ? rawSep : 'resigned';
        insertSettleStmt.run(
          empId,
          sanitizeRestoreText(st.employeeName, 120) || empId,
          sanitizeRestoreText(st.department, 80),
          sanitizeRestoreText(st.designation, 80),
          sanitizeRestoreText(st.joiningDate, 20),
          sepType,
          lwd,
          sanitizeRestoreText(st.settlementMonthKey, 10) || lwd.slice(0, 7),
          Math.max(0, Number(st.workedDaysInMonth) || 0),
          Math.max(1, Number(st.payableDaysInMonth) || 30),
          Math.max(0, Number(st.proRataBasic) || 0),
          Math.max(0, Number(st.proRataGross) || 0),
          Math.max(0, Number(st.overtimeAmount) || 0),
          Math.max(0, Number(st.bonusAmount) || 0),
          Math.max(0, Number(st.leaveEncashmentDays) || 0),
          Number(st.leaveEncashmentDivisor) === 26 ? 26 : 30,
          Math.max(0, Number(st.leaveEncashmentAmount) || 0),
          Math.max(0, Number(st.serviceBenefitAmount) || 0),
          Math.max(0, Number(st.otherAddition) || 0),
          Math.max(0, Number(st.attendanceDeduction) || 0),
          Math.max(0, Number(st.loanRecoveryAmount) || 0),
          Math.max(0, Number(st.taxDeduction) || 0),
          Math.max(0, Number(st.otherDeduction) || 0),
          Math.max(0, Number(st.grossSettlement) || 0),
          Math.max(0, Number(st.totalDeduction) || 0),
          Number(st.netPayable) || 0,
          sanitizeRestoreText(st.note, 400),
          stStatus,
          st.loansSettled ? 1 : 0,
          st.employeeDeactivated ? 1 : 0,
          sanitizeRestoreText(st.finalizedBy, 80),
          sanitizeRestoreText(st.finalizedAt, 40),
          sanitizeRestoreText(st.createdBy, 80),
          sanitizeRestoreText(st.createdAt, 40) || now,
          sanitizeRestoreText(st.updatedAt, 40) || now
        );
      }
    }

    if (leaveTypes.length > 0) {
      const upsertLtStmt = db.prepare(`
        INSERT INTO leave_types (
          code, nameEn, nameBn, defaultQuota, isPaid, genderRule, allowHalfDay, isSystem, isActive, sortOrder, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(code) DO UPDATE SET
          nameEn = excluded.nameEn,
          nameBn = excluded.nameBn,
          defaultQuota = excluded.defaultQuota,
          isPaid = excluded.isPaid,
          genderRule = excluded.genderRule,
          allowHalfDay = excluded.allowHalfDay,
          isActive = excluded.isActive,
          sortOrder = excluded.sortOrder,
          updatedAt = excluded.updatedAt
      `);
      for (const lt of leaveTypes) {
        const code = sanitizeRestoreText(lt.code, 40).toLowerCase().replace(/[^a-z0-9_]/g, '_');
        if (!code) continue;
        const gRaw = sanitizeRestoreText(lt.genderRule, 10);
        const genderRule: LeaveGenderRule = gRaw === 'female' || gRaw === 'male' ? gRaw : 'all';
        upsertLtStmt.run(
          code,
          sanitizeRestoreText(lt.nameEn, 80) || code,
          sanitizeRestoreText(lt.nameBn, 80) || code,
          Math.max(0, Number(lt.defaultQuota) || 0),
          lt.isPaid === 0 || lt.isPaid === false ? 0 : 1,
          genderRule,
          lt.allowHalfDay === 0 || lt.allowHalfDay === false ? 0 : 1,
          lt.isSystem ? 1 : 0,
          lt.isActive === 0 || lt.isActive === false ? 0 : 1,
          Math.max(0, Number(lt.sortOrder) || 10),
          sanitizeRestoreText(lt.createdAt, 40) || now,
          sanitizeRestoreText(lt.updatedAt, 40) || now
        );
      }
    }
    ensureLeaveTypesSeeded();

    if (leaveCredits.length > 0) {
      const insertCreditStmt = db.prepare(`
        INSERT INTO leave_credits (employeeId, year, leaveTypeCode, days, reason, grantedBy, sourceRef, createdAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const lc of leaveCredits) {
        const empId = sanitizeRestoreText(lc.employeeId, 40);
        if (!empId || !validEmployeeIds.has(empId)) continue;
        const yr = Math.floor(Number(lc.year) || 0);
        const days = Number(lc.days) || 0;
        if (yr < 2000 || yr > 2100 || days === 0) continue;
        insertCreditStmt.run(
          empId,
          yr,
          sanitizeRestoreText(lc.leaveTypeCode, 40) || 'comp_off',
          days,
          sanitizeRestoreText(lc.reason, 200),
          sanitizeRestoreText(lc.grantedBy, 80),
          sanitizeRestoreText(lc.sourceRef, 100),
          sanitizeRestoreText(lc.createdAt, 40) || now
        );
      }
    }

    if (recurringItems.length > 0) {
      const insertRecStmt = db.prepare(`
        INSERT INTO employee_recurring_items (
          employeeId, itemType, name, calcMode, amount, startMonthKey, endMonthKey, isActive, note, createdBy, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const ri of recurringItems) {
        const empId = sanitizeRestoreText(ri.employeeId, 40);
        if (!empId || !validEmployeeIds.has(empId)) continue;
        const itemType: RecurringItemType = ri.itemType === 'deduction' ? 'deduction' : 'allowance';
        const calcMode: RecurringCalcMode = ri.calcMode === 'percent_basic' ? 'percent_basic' : 'fixed';
        insertRecStmt.run(
          empId,
          itemType,
          sanitizeRestoreText(ri.name, 80) || (itemType === 'allowance' ? 'Allowance' : 'Deduction'),
          calcMode,
          Math.max(0, Number(ri.amount) || 0),
          sanitizeRestoreText(ri.startMonthKey, 10) || now.slice(0, 7),
          ri.endMonthKey ? sanitizeRestoreText(ri.endMonthKey, 10) || null : null,
          ri.isActive === 0 || ri.isActive === false ? 0 : 1,
          sanitizeRestoreText(ri.note, 240),
          sanitizeRestoreText(ri.createdBy, 80),
          sanitizeRestoreText(ri.createdAt, 40) || now,
          sanitizeRestoreText(ri.updatedAt, 40) || now
        );
      }
    }

    if (salaryArrears.length > 0) {
      const insertArrStmt = db.prepare(`
        INSERT INTO salary_arrears (
          employeeId, incrementId, fromDate, toDate, monthsCount, monthlyDiff, amount, targetMonthKey, status, note, createdBy, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const ar of salaryArrears) {
        const empId = sanitizeRestoreText(ar.employeeId, 40);
        if (!empId || !validEmployeeIds.has(empId)) continue;
        const st: SalaryArrearStatus = ar.status === 'posted' ? 'posted' : 'pending';
        insertArrStmt.run(
          empId,
          ar.incrementId != null ? Number(ar.incrementId) : null,
          sanitizeRestoreText(ar.fromDate, 20),
          sanitizeRestoreText(ar.toDate, 20),
          Math.max(0, Number(ar.monthsCount) || 0),
          Number(ar.monthlyDiff) || 0,
          Math.max(0, Number(ar.amount) || 0),
          sanitizeRestoreText(ar.targetMonthKey, 10) || now.slice(0, 7),
          st,
          sanitizeRestoreText(ar.note, 240),
          sanitizeRestoreText(ar.createdBy, 80),
          sanitizeRestoreText(ar.createdAt, 40) || now
        );
      }
    }

    if (pfLedger.length > 0) {
      const insertPfStmt = db.prepare(`
        INSERT INTO pf_ledger (
          monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const pf of pfLedger) {
        const empId = sanitizeRestoreText(pf.employeeId, 40);
        if (!empId || !validEmployeeIds.has(empId)) continue;
        const rawSrc = sanitizeRestoreText(pf.source, 20);
        const src: PfLedgerSource =
          rawSrc === 'manual' || rawSrc === 'settlement' || rawSrc === 'profit' || rawSrc === 'withdrawal'
            ? rawSrc
            : 'payroll';
        insertPfStmt.run(
          sanitizeRestoreText(pf.monthKey, 10) || now.slice(0, 7),
          empId,
          Number(pf.employeeShare) || 0,
          Number(pf.employerShare) || 0,
          src,
          sanitizeRestoreText(pf.note, 240),
          sanitizeRestoreText(pf.recordedBy, 80),
          sanitizeRestoreText(pf.createdAt, 40) || now
        );
      }
    }

    if (tdsChallans.length > 0) {
      const insertTdsStmt = db.prepare(`
        INSERT INTO tds_challans (
          monthKey, challanNumber, depositDate, bankName, branchName, amount, employeeCount, status, note, recordedBy, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const tc of tdsChallans) {
        const mk = sanitizeRestoreText(tc.monthKey, 10);
        if (!/^\d{4}-\d{2}$/.test(mk)) continue;
        const st: TdsChallanStatus = sanitizeRestoreText(tc.status, 20) === 'pending' ? 'pending' : 'deposited';
        const amt = Number(tc.amount);
        const empCnt = Number(tc.employeeCount);
        insertTdsStmt.run(
          mk,
          sanitizeRestoreText(tc.challanNumber, 80),
          sanitizeRestoreText(tc.depositDate, 20),
          sanitizeRestoreText(tc.bankName, 120),
          sanitizeRestoreText(tc.branchName, 120),
          Number.isFinite(amt) && amt >= 0 ? round2(amt) : 0,
          Number.isFinite(empCnt) && empCnt >= 0 ? Math.floor(empCnt) : 0,
          st,
          sanitizeRestoreText(tc.note, 240),
          sanitizeRestoreText(tc.recordedBy, 80),
          sanitizeRestoreText(tc.createdAt, 40) || now,
          sanitizeRestoreText(tc.updatedAt, 40) || now
        );
      }
    }

    if (monthlyPayrollSnapshots.length > 0) {
      const insertSnapStmt = db.prepare(`
        INSERT OR REPLACE INTO monthly_payroll_snapshots (
          monthKey, employeeId, snapshotJson, frozenAt, frozenBy
        ) VALUES (?, ?, ?, ?, ?)
      `);
      for (const sn of monthlyPayrollSnapshots) {
        const mk = sanitizeRestoreText(sn.monthKey, 10);
        const empId = sanitizeRestoreText(sn.employeeId, 40);
        const rawJson = typeof sn.snapshotJson === 'string'
          ? sn.snapshotJson
          : sn.snapshot && typeof sn.snapshot === 'object'
            ? JSON.stringify(sn.snapshot)
            : '';
        if (!/^\d{4}-\d{2}$/.test(mk) || !empId || !validEmployeeIds.has(empId) || !rawJson) continue;
        insertSnapStmt.run(
          mk,
          empId,
          rawJson,
          sanitizeRestoreText(sn.frozenAt, 40) || now,
          sanitizeRestoreText(sn.frozenBy, 80)
        );
      }
    }

    if (employeeDocuments.length > 0) {
      const insertDocStmt = db.prepare(`
        INSERT INTO employee_documents (
          employeeId, docType, title, originalFilename, storedFilename, mimeType, sizeBytes, uploadedBy, uploadedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const d of employeeDocuments) {
        const empId = sanitizeRestoreText(d.employeeId, 40);
        const storedFilename = path.basename(sanitizeRestoreText(d.storedFilename, 120));
        if (!empId || !validEmployeeIds.has(empId) || !storedFilename) continue;
        insertDocStmt.run(
          empId,
          sanitizeRestoreText(d.docType, 40) || 'other',
          sanitizeRestoreText(d.title, 120) || 'Document',
          sanitizeRestoreText(d.originalFilename, 160) || storedFilename,
          storedFilename,
          sanitizeRestoreText(d.mimeType, 80) || 'application/octet-stream',
          Math.max(0, Math.floor(Number(d.sizeBytes) || 0)),
          sanitizeRestoreText(d.uploadedBy, 80),
          sanitizeRestoreText(d.uploadedAt, 40) || now
        );
        if (resolveConfinedDocumentPath(storedFilename)) {
          validRestoredDocFilenames.add(storedFilename);
        }
      }
    }

    ensureDepartmentsInitialized();
    ensureDesignationsInitialized();
    ensurePaymentMethodsInitialized();
    ensureLegacyBankInfoMigratedV1();
    if (salaryGrades.length === 0) {
      ensureSalaryGradesInitialized();
    } else {
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_seeded_v1', '1')").run();
      db.prepare(
        "INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_officer_seeded_v1', '1')"
      ).run();
    }
    if (shifts.length === 0) {
      ensureShiftsInitialized();
    } else {
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('shifts_seeded_v1', '1')").run();
    }
    if (options.includeCustomRolesAndAudits) {
      if (customRoles.length > 0) {
        ensureRolesInitialized();
        const insertRoleStmt = db.prepare(`
          INSERT OR IGNORE INTO roles (
            slug, nameEn, nameBn, descriptionEn, descriptionBn, isSystem, permissions, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)
        `);
        for (const r of customRoles) {
          const slug = sanitizeRestoreText(r.slug, 40).toLowerCase();
          if (
            !/^[a-z0-9_-]{2,40}$/.test(slug) ||
            slug === 'admin' ||
            slug === 'hr' ||
            slug === 'accounts'
          ) {
            continue;
          }
          const nameEn = sanitizeRestoreText(r.nameEn, 80);
          if (!nameEn) continue;
          const nameBn = sanitizeRestoreText(r.nameBn, 80) || nameEn;
          const descEn = sanitizeRestoreText(r.descriptionEn, 240);
          const descBn = sanitizeRestoreText(r.descriptionBn, 240);
          const perms = parseRolePermissionsJson(
            typeof r.permissions === 'string' ? r.permissions : JSON.stringify(r.permissions || {}),
            slug
          );
          insertRoleStmt.run(
            slug,
            nameEn,
            nameBn,
            descEn,
            descBn,
            JSON.stringify(perms),
            sanitizeRestoreText(r.createdAt, 40) || now,
            sanitizeRestoreText(r.updatedAt, 40) || now
          );
        }
      }

      if (auditLogs.length > 0) {
        const insertAuditStmt = db.prepare(`
          INSERT INTO audit_logs (monthKey, action, details, actorUsername, targetUsername, createdAt)
          VALUES (?, ?, ?, ?, ?, ?)
        `);
        for (const log of auditLogs) {
          const action = sanitizeRestoreText(log.action, 60).toUpperCase();
          const details = sanitizeRestoreText(log.details, 300);
          const mk = sanitizeRestoreText(log.monthKey, 10);
          if (
            !action ||
            !details ||
            action.startsWith('USER_') ||
            action.startsWith('ROLE_') ||
            action.startsWith('AUTH_') ||
            action.startsWith('SESSION_')
          ) {
            continue;
          }
          insertAuditStmt.run(
            /^\d{4}-\d{2}$/.test(mk) ? mk : getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
            action,
            details,
            sanitizeRestoreText(log.actorUsername, 60),
            sanitizeRestoreText(log.targetUsername, 60),
            sanitizeRestoreText(log.createdAt, 40) || now
          );
        }
        pruneGeneralAuditLogs();
      }
    }

    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded_v1', '1')").run();
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('english_labels_migrated_v1', '1')").run();
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('zkteco_numeric_punch_card_v1', '1')").run();
    if (restoredEmployees > 0) {
      db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(
        ONBOARDING_META_KEY,
        'loaded_demo'
      );
    }

    for (const mk of touchedMonthKeys) {
      refreshMonthHashIfUnlocked(mk);
    }

    const modeLabel = mode === 'merge' ? 'Replace & Merge' : 'Full Replace';
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      options.includeCustomRolesAndAudits ? 'DEMO_DB_LOAD' : 'BACKUP_RESTORE',
      options.includeCustomRolesAndAudits
        ? `Loaded ${restoredEmployees} demo employees & full multi-month showcase from demo.db (current user accounts preserved)`
        : `Restored ${options.format} backup (${modeLabel}) for ${restoredEmployees} employee(s) while preserving current users & roles`,
      options.actorUsername || ''
    );

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }

  // Sync validated employee document blobs onto disk after DB commit
  const hasEmbeddedBlobs = Array.isArray(employeeDocumentBlobs);
  if (hasEmbeddedBlobs && employeeDocumentBlobs.length > 0) {
    fs.mkdirSync(EMPLOYEE_DOCS_DIR, {recursive: true});
    let totalBytesWritten = 0;
    for (const item of employeeDocumentBlobs) {
      if (!item || typeof item.storedFilename !== 'string' || typeof item.contentBase64 !== 'string') {
        continue;
      }
      const safeFilename = path.basename(item.storedFilename.trim());
      if (!validRestoredDocFilenames.has(safeFilename)) continue;
      const targetPath = resolveConfinedDocumentPath(safeFilename);
      if (!targetPath) continue;
      const stripped = item.contentBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      if (!stripped || !/^[A-Za-z0-9+/=]+$/.test(stripped)) continue;
      const buf = Buffer.from(stripped, 'base64');
      if (buf.length === 0 || buf.length > MAX_EMPLOYEE_DOC_BYTES) continue;
      if (totalBytesWritten + buf.length > MAX_RESTORE_TOTAL_DOC_BYTES) break;
      if (!detectAllowedDocumentType(buf)) continue;
      try {
        fs.writeFileSync(targetPath, buf, {mode: 0o600});
        totalBytesWritten += buf.length;
      } catch {
        // Ignore individual file write error without invalidating restored DB state
      }
    }
  }

  // Only prune orphaned disk files in replace mode when the backup carried blobs or had zero docs
  if (mode === 'replace' && (hasEmbeddedBlobs || employeeDocuments.length === 0)) {
    try {
      if (fs.existsSync(EMPLOYEE_DOCS_DIR)) {
        for (const entry of fs.readdirSync(EMPLOYEE_DOCS_DIR)) {
          if (!validRestoredDocFilenames.has(entry)) {
            const orphanPath = resolveConfinedDocumentPath(entry);
            if (orphanPath) {
              fs.rmSync(orphanPath, {force: true});
            }
          }
        }
      }
    } catch {
      // ignore orphan cleanup failures
    }
  }

  bumpDataRevision();
  return {restoredEmployees, mode};
}

export function loadDemoDatabase(actorUsername = ''): {
  restoredEmployees: number;
  demoDbPath: string;
} {
  const demoPath = getDemoDatabasePath();
  if (!demoPath) {
    throw new Error('Standalone demo.db snapshot file was not found on the server.');
  }
  const buffer = fs.readFileSync(demoPath);
  const parsedData = readValidatedSqliteBackup(buffer);
  const result = restorePayrollDataPayload(parsedData, {
    mode: 'replace',
    format: 'DB',
    actorUsername,
    includeCustomRolesAndAudits: true,
  });
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(
    ONBOARDING_META_KEY,
    'loaded_demo'
  );
  return {
    restoredEmployees: result.restoredEmployees,
    demoDbPath: demoPath,
  };
}

// ===== Advance & Loan (EMI) Management Helpers =====

function mapLoanRepaymentRow(row: Record<string, unknown>): LoanRepayment {
  return {
    id: Number(row.id),
    loanId: Number(row.loanId),
    employeeId: String(row.employeeId || ''),
    monthKey: String(row.monthKey || ''),
    amount: round2(Number(row.amount) || 0),
    source: row.source === 'manual' ? 'manual' : 'payroll',
    paymentMethod: String(row.paymentMethod || ''),
    note: String(row.note || ''),
    recordedBy: String(row.recordedBy || ''),
    createdAt: String(row.createdAt || ''),
  };
}

function mapLoanRow(
  row: Record<string, unknown>,
  repayments: LoanRepayment[] = [],
  monthKey?: string
): EmployeeLoan {
  const principalAmount = round2(Number(row.principalAmount) || 0);
  const monthlyInstallment = round2(Number(row.monthlyInstallment) || 0);
  const paidAmount = round2(Number(row.paidAmount) || 0);
  const remainingBalance = round2(Math.max(0, principalAmount - paidAmount));
  const loanType: LoanType = row.loanType === 'loan' ? 'loan' : 'advance';
  const rawStatus = String(row.status || 'active');
  const status: LoanStatus =
    rawStatus === 'paused' || rawStatus === 'paid' || rawStatus === 'cancelled'
      ? rawStatus
      : 'active';

  const base: EmployeeLoan = {
    id: Number(row.id),
    employeeId: String(row.employeeId || ''),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    designation: row.designation ? String(row.designation) : undefined,
    loanType,
    principalAmount,
    monthlyInstallment,
    totalInstallments: Math.max(1, Number(row.totalInstallments) || 1),
    paidAmount,
    remainingBalance,
    startMonthKey: String(row.startMonthKey || ''),
    reason: String(row.reason || ''),
    status,
    createdBy: String(row.createdBy || ''),
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
    repayments,
  };

  if (monthKey) {
    const calc = computeLoanDeductionForMonth(base, monthKey, repayments);
    base.scheduledForMonth = calc.amount;
    base.postedForMonth = calc.posted ? calc.amount : 0;
  }

  return base;
}

export function listLoans(options?: {
  monthKey?: string;
  includeRepayments?: boolean;
}): EmployeeLoan[] {
  const includeRepayments = options?.includeRepayments !== false;
  const rows = db
    .prepare(
      `SELECT l.id, l.employeeId, l.loanType, l.principalAmount, l.monthlyInstallment,
              l.totalInstallments, l.paidAmount, l.startMonthKey, l.reason, l.status,
              l.createdBy, l.createdAt, l.updatedAt,
              e.name AS employeeName, e.department AS department, e.designation AS designation
       FROM employee_loans l
       LEFT JOIN employees e ON e.employeeId = l.employeeId
       ORDER BY
         CASE l.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'paid' THEN 2 ELSE 3 END,
         l.id DESC`
    )
    .all() as Record<string, unknown>[];

  const repaymentsByLoan = new Map<number, LoanRepayment[]>();
  if (includeRepayments || options?.monthKey) {
    const repRows = db
      .prepare(
        `SELECT id, loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
         FROM loan_repayments
         ORDER BY monthKey DESC, id DESC`
      )
      .all() as Record<string, unknown>[];
    for (const rr of repRows) {
      const mapped = mapLoanRepaymentRow(rr);
      const list = repaymentsByLoan.get(mapped.loanId);
      if (list) list.push(mapped);
      else repaymentsByLoan.set(mapped.loanId, [mapped]);
    }
  }

  return rows.map((row) => {
    const id = Number(row.id);
    const reps = repaymentsByLoan.get(id) || [];
    return mapLoanRow(row, includeRepayments ? reps : [], options?.monthKey);
  });
}

export function getLoanById(id: number, monthKey?: string): EmployeeLoan | null {
  const row = db
    .prepare(
      `SELECT l.id, l.employeeId, l.loanType, l.principalAmount, l.monthlyInstallment,
              l.totalInstallments, l.paidAmount, l.startMonthKey, l.reason, l.status,
              l.createdBy, l.createdAt, l.updatedAt,
              e.name AS employeeName, e.department AS department, e.designation AS designation
       FROM employee_loans l
       LEFT JOIN employees e ON e.employeeId = l.employeeId
       WHERE l.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;

  const repRows = db
    .prepare(
      `SELECT id, loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
       FROM loan_repayments
       WHERE loanId = ?
       ORDER BY monthKey DESC, id DESC`
    )
    .all(id) as Record<string, unknown>[];
  return mapLoanRow(row, repRows.map(mapLoanRepaymentRow), monthKey);
}

export function getMonthLoanDeductionsMap(monthKey: string): Map<string, number> {
  const map = new Map<string, number>();
  const loans = db
    .prepare(
      `SELECT id, employeeId, principalAmount, monthlyInstallment, paidAmount, startMonthKey, status
       FROM employee_loans`
    )
    .all() as Record<string, unknown>[];

  const repRows = db
    .prepare(
      `SELECT loanId, monthKey, amount, source
       FROM loan_repayments
       WHERE monthKey = ? AND source = 'payroll'`
    )
    .all(monthKey) as Record<string, unknown>[];

  const postedByLoan = new Map<number, Pick<LoanRepayment, 'monthKey' | 'amount' | 'source'>[]>();
  for (const r of repRows) {
    const loanId = Number(r.loanId);
    const entry = {
      monthKey: String(r.monthKey || ''),
      amount: round2(Number(r.amount) || 0),
      source: 'payroll' as LoanRepaymentSource,
    };
    const list = postedByLoan.get(loanId);
    if (list) list.push(entry);
    else postedByLoan.set(loanId, [entry]);
  }

  for (const l of loans) {
    const id = Number(l.id);
    const empId = String(l.employeeId || '');
    const calc = computeLoanDeductionForMonth(
      {
        principalAmount: Number(l.principalAmount) || 0,
        monthlyInstallment: Number(l.monthlyInstallment) || 0,
        paidAmount: Number(l.paidAmount) || 0,
        startMonthKey: String(l.startMonthKey || ''),
        status: (String(l.status || 'active') as LoanStatus),
      },
      monthKey,
      postedByLoan.get(id) || []
    );
    if (calc.amount > 0) {
      map.set(empId, round2((map.get(empId) || 0) + calc.amount));
    }
  }
  return map;
}

export function createLoan(input: {
  employeeId: string;
  loanType: LoanType;
  principalAmount: number;
  monthlyInstallment: number;
  startMonthKey: string;
  reason?: string;
  createdBy?: string;
}): EmployeeLoan {
  const now = new Date().toISOString();
  const principal = round2(input.principalAmount);
  const installment = round2(Math.min(input.monthlyInstallment, principal));
  const totalInstallments = Math.max(1, Math.ceil(principal / Math.max(0.01, installment)));
  const reason = String(input.reason || '').trim().slice(0, 300);

  const info = db
    .prepare(
      `INSERT INTO employee_loans (
        employeeId, loanType, principalAmount, monthlyInstallment, totalInstallments,
        paidAmount, startMonthKey, reason, status, createdBy, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'active', ?, ?, ?)`
    )
    .run(
      input.employeeId,
      input.loanType,
      principal,
      installment,
      totalInstallments,
      input.startMonthKey,
      reason,
      String(input.createdBy || ''),
      now,
      now
    );

  bumpDataRevision();
  const created = getLoanById(Number(info.lastInsertRowid), input.startMonthKey);
  if (!created) {
    throw new Error('Failed to load newly created loan.');
  }
  return created;
}

export function updateLoan(
  id: number,
  input: {
    monthlyInstallment?: number;
    startMonthKey?: string;
    reason?: string;
    status?: LoanStatus;
  }
): EmployeeLoan | null {
  const existing = getLoanById(id);
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextInstallment =
    input.monthlyInstallment !== undefined
      ? round2(Math.min(Math.max(1, input.monthlyInstallment), existing.principalAmount))
      : existing.monthlyInstallment;
  const totalInstallments = Math.max(
    1,
    Math.ceil(existing.principalAmount / Math.max(0.01, nextInstallment))
  );
  const nextStartMonthKey = input.startMonthKey ?? existing.startMonthKey;
  const nextReason =
    input.reason !== undefined ? String(input.reason).trim().slice(0, 300) : existing.reason;

  let nextStatus: LoanStatus = input.status ?? existing.status;
  if (existing.paidAmount >= existing.principalAmount - 0.005) {
    nextStatus = 'paid';
  }

  db.prepare(
    `UPDATE employee_loans
     SET monthlyInstallment = ?, totalInstallments = ?, startMonthKey = ?, reason = ?, status = ?, updatedAt = ?
     WHERE id = ?`
  ).run(nextInstallment, totalInstallments, nextStartMonthKey, nextReason, nextStatus, now, id);

  bumpDataRevision();
  return getLoanById(id, nextStartMonthKey);
}

function recalculateLoanPaidAmountTx(loanId: number): {paidAmount: number; status: LoanStatus} {
  const loanRow = db
    .prepare('SELECT principalAmount, status FROM employee_loans WHERE id = ?')
    .get(loanId) as {principalAmount: number; status: string} | undefined;
  if (!loanRow) throw new Error('Loan not found.');

  const sumRow = db
    .prepare('SELECT COALESCE(SUM(amount), 0) AS totalPaid FROM loan_repayments WHERE loanId = ?')
    .get(loanId) as {totalPaid: number};
  const paidAmount = round2(Math.min(Number(loanRow.principalAmount), Number(sumRow.totalPaid) || 0));
  const currentStatus = loanRow.status as LoanStatus;
  let nextStatus: LoanStatus = currentStatus;
  if (paidAmount >= Number(loanRow.principalAmount) - 0.005) {
    nextStatus = 'paid';
  } else if (currentStatus === 'paid') {
    nextStatus = 'active';
  }

  db.prepare(
    'UPDATE employee_loans SET paidAmount = ?, status = ?, updatedAt = ? WHERE id = ?'
  ).run(paidAmount, nextStatus, new Date().toISOString(), loanId);

  return {paidAmount, status: nextStatus};
}

export function recordLoanRepayment(input: {
  loanId: number;
  monthKey: string;
  amount: number;
  source: LoanRepaymentSource;
  paymentMethod?: string;
  note?: string;
  recordedBy?: string;
}): {loan: EmployeeLoan; repayment: LoanRepayment} {
  const now = new Date().toISOString();
  let insertedId = 0;

  db.exec('BEGIN');
  try {
    const loan = db
      .prepare('SELECT id, employeeId, principalAmount, paidAmount, status FROM employee_loans WHERE id = ?')
      .get(input.loanId) as
      | {id: number; employeeId: string; principalAmount: number; paidAmount: number; status: string}
      | undefined;
    if (!loan) {
      throw new Error('Loan record not found.');
    }
    if (loan.status === 'cancelled') {
      throw new Error('Cannot record repayment on a cancelled loan.');
    }
    const remaining = round2(Math.max(0, Number(loan.principalAmount) - Number(loan.paidAmount)));
    const amount = round2(input.amount);
    if (amount <= 0) {
      throw new Error('Repayment amount must be greater than zero.');
    }
    if (amount > remaining + 0.01) {
      throw new Error(`Repayment amount exceeds remaining balance (${remaining}).`);
    }

    const cappedAmount = round2(Math.min(amount, remaining));
    const info = db
      .prepare(
        `INSERT INTO loan_repayments (
          loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        loan.id,
        loan.employeeId,
        input.monthKey,
        cappedAmount,
        input.source,
        String(input.paymentMethod || '').trim().slice(0, 80),
        String(input.note || '').trim().slice(0, 240),
        String(input.recordedBy || ''),
        now
      );
    insertedId = Number(info.lastInsertRowid);
    recalculateLoanPaidAmountTx(loan.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const updatedLoan = getLoanById(input.loanId, input.monthKey);
  const repRow = db
    .prepare(
      `SELECT id, loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
       FROM loan_repayments WHERE id = ?`
    )
    .get(insertedId) as Record<string, unknown>;
  if (!updatedLoan || !repRow) {
    throw new Error('Failed to load recorded repayment.');
  }
  return {loan: updatedLoan, repayment: mapLoanRepaymentRow(repRow)};
}

export function deleteLoanRepayment(loanId: number, repaymentId: number): EmployeeLoan | null {
  let deleted = false;
  db.exec('BEGIN');
  try {
    const info = db
      .prepare('DELETE FROM loan_repayments WHERE id = ? AND loanId = ?')
      .run(repaymentId, loanId);
    if (info.changes > 0) {
      deleted = true;
      recalculateLoanPaidAmountTx(loanId);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  if (!deleted) return null;
  bumpDataRevision();
  return getLoanById(loanId);
}

export function applyMonthLoanEmis(
  monthKey: string,
  recordedBy: string,
  allowedEmployeeIds?: Set<string> | null,
  options?: {useExistingTransaction?: boolean}
): {postedCount: number; totalAmount: number; skippedCount: number} {
  const loans = listLoans({monthKey, includeRepayments: true});
  let postedCount = 0;
  let totalAmount = 0;
  let skippedCount = 0;
  const now = new Date().toISOString();
  const useOuterTx = Boolean(options?.useExistingTransaction);

  if (!useOuterTx) db.exec('BEGIN');
  try {
    for (const loan of loans) {
      if (allowedEmployeeIds && !allowedEmployeeIds.has(loan.employeeId)) continue;
      if (loan.status !== 'active') continue;
      const calc = computeLoanDeductionForMonth(loan, monthKey, loan.repayments || []);
      if (calc.posted) {
        skippedCount++;
        continue;
      }
      if (calc.amount <= 0) continue;

      db.prepare(
        `INSERT INTO loan_repayments (
          loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
        ) VALUES (?, ?, ?, ?, 'payroll', 'Salary Deduction', ?, ?, ?)`
      ).run(
        loan.id,
        loan.employeeId,
        monthKey,
        calc.amount,
        `Monthly EMI (${monthKey})`,
        recordedBy,
        now
      );
      recalculateLoanPaidAmountTx(loan.id);
      postedCount++;
      totalAmount = round2(totalAmount + calc.amount);
    }
    if (!useOuterTx) db.exec('COMMIT');
  } catch (err) {
    if (!useOuterTx) db.exec('ROLLBACK');
    throw err;
  }

  if (postedCount > 0) {
    bumpDataRevision();
  }
  return {postedCount, totalAmount, skippedCount};
}

// ===== Leave Management Helpers =====

function parseYmdDate(ymd: string): {year: number; month: number; day: number; utcMs: number} | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > getDaysInMonth(year, month)) return null;
  const utcMs = Date.UTC(year, month - 1, day);
  return {year, month, day, utcMs};
}

function enumerateYmdDates(startDate: string, endDate: string): Array<{year: number; month: number; day: number; monthKey: string}> {
  const s = parseYmdDate(startDate);
  const e = parseYmdDate(endDate);
  if (!s || !e || e.utcMs < s.utcMs) return [];
  const out: Array<{year: number; month: number; day: number; monthKey: string}> = [];
  const maxSpan = 120;
  for (let ms = s.utcMs, idx = 0; ms <= e.utcMs && idx < maxSpan; ms += 86_400_000, idx++) {
    const d = new Date(ms);
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    out.push({year, month, day, monthKey: getMonthKey(year, month)});
  }
  return out;
}

export function getLeaveQuotaConfig(year: number): LeaveQuotaConfig {
  const row = db
    .prepare('SELECT year, annualQuota, casualQuota, sickQuota, updatedAt FROM leave_quotas WHERE year = ?')
    .get(year) as {year: number; annualQuota: number; casualQuota: number; sickQuota: number; updatedAt: string} | undefined;
  if (row) {
    return {
      year: Number(row.year),
      annualQuota: round2(Number(row.annualQuota) || 0),
      casualQuota: round2(Number(row.casualQuota) || 0),
      sickQuota: round2(Number(row.sickQuota) || 0),
      updatedAt: String(row.updatedAt || ''),
    };
  }
  return {year, annualQuota: 18, casualQuota: 10, sickQuota: 14};
}

export function saveLeaveQuotaConfig(input: {
  year: number;
  annualQuota: number;
  casualQuota: number;
  sickQuota: number;
}): LeaveQuotaConfig {
  const now = new Date().toISOString();
  const annual = round2(Math.max(0, input.annualQuota));
  const casual = round2(Math.max(0, input.casualQuota));
  const sick = round2(Math.max(0, input.sickQuota));
  db.prepare(
    `INSERT INTO leave_quotas (year, annualQuota, casualQuota, sickQuota, updatedAt)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(year) DO UPDATE SET
       annualQuota = excluded.annualQuota,
       casualQuota = excluded.casualQuota,
       sickQuota = excluded.sickQuota,
       updatedAt = excluded.updatedAt`
  ).run(input.year, annual, casual, sick, now);
  bumpDataRevision();
  return {year: input.year, annualQuota: annual, casualQuota: casual, sickQuota: sick, updatedAt: now};
}

function mapLeaveRequestRow(row: Record<string, unknown>): LeaveRequest {
  const rawType = String(row.leaveType || 'casual').trim().toLowerCase();
  const leaveType: LeaveType = rawType || 'casual';
  const rawStatus = String(row.status || 'pending');
  const status: LeaveStatus =
    rawStatus === 'approved' || rawStatus === 'rejected' || rawStatus === 'cancelled'
      ? rawStatus
      : 'pending';
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId || ''),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    designation: row.designation ? String(row.designation) : undefined,
    leaveType,
    startDate: String(row.startDate || ''),
    endDate: String(row.endDate || ''),
    totalDays: round2(Number(row.totalDays) || 0),
    isHalfDay: Boolean(Number(row.isHalfDay)),
    excludeHolidays: row.excludeHolidays === undefined ? true : Boolean(Number(row.excludeHolidays)),
    reason: String(row.reason || ''),
    status,
    reviewedBy: String(row.reviewedBy || ''),
    reviewedAt: String(row.reviewedAt || ''),
    reviewNote: String(row.reviewNote || ''),
    syncedToAttendance: Boolean(Number(row.syncedToAttendance)),
    createdBy: String(row.createdBy || ''),
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

interface EvaluatedLeaveDay {
  year: number;
  month: number;
  day: number;
  monthKey: string;
  ymd: string;
  isHoliday: boolean;
  isWorking: boolean;
  existingStatus?: AttendanceStatus;
}

function enumerateWorkingLeaveDatesTx(
  employeeId: string,
  startDate: string,
  endDate: string,
  excludeHolidays = true
): EvaluatedLeaveDay[] {
  const calendarDays = enumerateYmdDates(startDate, endDate);
  if (calendarDays.length === 0) return [];

  const emp = listEmployees().find((e) => e.employeeId === employeeId) || null;
  const shifts = listShifts();
  const shiftById = new Map<number, ShiftDefinition>();
  for (const s of shifts) shiftById.set(s.id, s);

  const monthKeys = Array.from(new Set(calendarDays.map((d) => d.monthKey)));
  const cfgByMonth = new Map<string, MonthConfig>();
  const rosterByEmpMonthDay = new Map<string, RosterEntry>();
  const attByMonthDay = new Map<string, AttendanceStatus>();

  for (const mk of monthKeys) {
    const [yrStr, moStr] = mk.split('-');
    const cfg = getOrCreateMonthConfig(Number(yrStr), Number(moStr));
    cfgByMonth.set(mk, cfg);

    const rosterRows = getMonthRosterEntries(mk).filter((r) => r.employeeId === employeeId);
    for (const r of rosterRows) {
      rosterByEmpMonthDay.set(`${mk}__${r.day}`, r);
    }

    const attRows = db
      .prepare('SELECT day, status FROM attendance WHERE monthKey = ? AND employeeId = ?')
      .all(mk, employeeId) as Array<{day: number; status: AttendanceStatus}>;
    for (const a of attRows) {
      attByMonthDay.set(`${mk}__${a.day}`, a.status);
    }
  }

  return calendarDays.map((d) => {
    const cfg = cfgByMonth.get(d.monthKey)!;
    const existingStatus = attByMonthDay.get(`${d.monthKey}__${d.day}`);
    let isWeeklyOffByRoster = false;
    if (emp) {
      const resolved = resolveEmployeeDayRoster({
        year: d.year,
        month: d.month,
        day: d.day,
        employee: emp,
        monthWeeklyHolidays: cfg.weeklyHolidays,
        rosterEntry: rosterByEmpMonthDay.get(`${d.monthKey}__${d.day}`),
        shiftById,
      });
      isWeeklyOffByRoster = resolved.isWeeklyOff;
    } else {
      const dow = new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
      isWeeklyOffByRoster = cfg.weeklyHolidays.includes(dow);
    }

    const isHoliday =
      existingStatus === 'W' ||
      existingStatus === 'G' ||
      (existingStatus === undefined && isWeeklyOffByRoster);

    const ymd = `${String(d.year).padStart(4, '0')}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
    return {
      ...d,
      ymd,
      isHoliday,
      isWorking: excludeHolidays ? !isHoliday : true,
      existingStatus,
    };
  });
}

function getYearlyWorkingDayDistribution(
  employeeId: string,
  startDate: string,
  endDate: string,
  totalDays: number,
  isHalfDay: boolean,
  excludeHolidays: boolean
): Array<{year: number; days: number}> {
  const s = parseYmdDate(startDate);
  const e = parseYmdDate(endDate);
  if (!s || !e) return [];
  if (s.year === e.year) {
    return [{year: s.year, days: round2(totalDays)}];
  }
  if (isHalfDay) {
    return [{year: s.year, days: round2(totalDays)}];
  }

  const evaluated = enumerateWorkingLeaveDatesTx(employeeId, startDate, endDate, excludeHolidays);
  const working = evaluated.filter((d) => d.isWorking);
  const counts = new Map<number, number>();
  for (const d of working) {
    counts.set(d.year, (counts.get(d.year) || 0) + 1);
  }
  const totalWorking = working.length;
  if (totalWorking <= 0) {
    return [{year: s.year, days: round2(totalDays)}];
  }

  const entries = Array.from(counts.entries()).sort((a, b) => a[0] - b[0]);
  return entries.map(([yr, cnt]) => ({
    year: yr,
    days:
      Math.abs(totalWorking - totalDays) < 0.01
        ? cnt
        : round2((totalDays * cnt) / totalWorking),
  }));
}

export function previewLeaveRequestDays(input: {
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  isHalfDay?: boolean;
  excludeHolidays?: boolean;
}): LeaveDaysPreview {
  const s = parseYmdDate(input.startDate);
  const e = parseYmdDate(input.endDate);
  if (!s || !e) throw new Error('Start and end dates must be valid YYYY-MM-DD dates.');
  if (e.utcMs < s.utcMs) throw new Error('End date cannot be earlier than start date.');

  const isHalfDay = Boolean(input.isHalfDay);
  const excludeHolidays = input.excludeHolidays !== false;

  const evaluated = enumerateWorkingLeaveDatesTx(
    input.employeeId,
    input.startDate,
    input.endDate,
    excludeHolidays
  );
  const calendarDays = evaluated.length;
  if (calendarDays > 90) throw new Error('Single leave request cannot exceed 90 days.');

  const workingDaysList = evaluated.filter((d) => d.isWorking);
  const workingDays = workingDaysList.length;
  const excludedHolidayDays = evaluated.filter((d) => !d.isWorking).length;
  const effectiveDays = isHalfDay
    ? workingDays > 0 || !excludeHolidays
      ? 0.5
      : 0
    : workingDays;

  const yearlyBreakdown = getYearlyWorkingDayDistribution(
    input.employeeId,
    input.startDate,
    input.endDate,
    effectiveDays,
    isHalfDay,
    excludeHolidays
  );

  const leaveTypeMeta = listLeaveTypes(false).find((lt) => lt.code === input.leaveType);
  const isPaidType = leaveTypeMeta ? leaveTypeMeta.isPaid : input.leaveType !== 'unpaid';
  const emp = listEmployees().find((empItem) => empItem.employeeId === input.employeeId);
  const balance = emp ? computeEmployeeLeaveBalances(s.year, [emp])[0] : undefined;
  let remainingQuotaBefore = 0;
  if (balance) {
    if (input.leaveType === 'annual') remainingQuotaBefore = balance.annualRemaining;
    else if (input.leaveType === 'casual') remainingQuotaBefore = balance.casualRemaining;
    else if (input.leaveType === 'sick') remainingQuotaBefore = balance.sickRemaining;
    else {
      const custom = balance.customBalances?.find((cb) => cb.code === input.leaveType);
      remainingQuotaBefore = custom ? (custom.rawRemaining ?? custom.remaining) : 0;
    }
  }

  const startYearDays = yearlyBreakdown.find((b) => b.year === s.year)?.days ?? effectiveDays;
  const exceedsQuota = isPaidType && startYearDays > remainingQuotaBefore;
  const remainingQuotaAfter = !isPaidType
    ? 0
    : input.leaveType === 'comp_off'
      ? round2(remainingQuotaBefore - startYearDays)
      : round2(Math.max(0, remainingQuotaBefore - startYearDays));
  const excessDays = exceedsQuota ? round2(startYearDays - remainingQuotaBefore) : 0;

  return {
    employeeId: input.employeeId,
    startDate: input.startDate,
    endDate: input.endDate,
    calendarDays,
    workingDays,
    excludedHolidayDays,
    effectiveDays: round2(effectiveDays),
    isHalfDay,
    spansMultipleYears: yearlyBreakdown.length > 1,
    yearlyBreakdown,
    remainingQuotaBefore: round2(remainingQuotaBefore),
    remainingQuotaAfter,
    exceedsQuota,
    excessDays,
  };
}

export function listLeaveRequests(year?: number): LeaveRequest[] {
  const rows = year
    ? (db
        .prepare(
          `SELECT lr.*, e.name AS employeeName, e.department AS department, e.designation AS designation
           FROM leave_requests lr
           LEFT JOIN employees e ON e.employeeId = lr.employeeId
           WHERE substr(lr.startDate, 1, 4) = ? OR substr(lr.endDate, 1, 4) = ?
           ORDER BY CASE lr.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, lr.startDate DESC, lr.id DESC`
        )
        .all(String(year), String(year)) as Record<string, unknown>[])
    : (db
        .prepare(
          `SELECT lr.*, e.name AS employeeName, e.department AS department, e.designation AS designation
           FROM leave_requests lr
           LEFT JOIN employees e ON e.employeeId = lr.employeeId
           ORDER BY CASE lr.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, lr.startDate DESC, lr.id DESC`
        )
        .all() as Record<string, unknown>[]);
  return rows.map(mapLeaveRequestRow);
}

export function getLeaveRequestById(id: number): LeaveRequest | null {
  const row = db
    .prepare(
      `SELECT lr.*, e.name AS employeeName, e.department AS department, e.designation AS designation
       FROM leave_requests lr
       LEFT JOIN employees e ON e.employeeId = lr.employeeId
       WHERE lr.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapLeaveRequestRow(row) : null;
}

export function computeEmployeeLeaveBalances(year: number, employeesList?: Employee[]): EmployeeLeaveBalance[] {
  const quota = getLeaveQuotaConfig(year);
  const emps = employeesList || listEmployees();
  const requests = listLeaveRequests(year);
  const allLeaveTypes = listLeaveTypes(false);
  const customTypes = allLeaveTypes.filter(
    (lt) => lt.code !== 'annual' && lt.code !== 'casual' && lt.code !== 'sick' && lt.code !== 'unpaid'
  );
  const typeByCode = new Map<string, LeaveTypeDefinition>();
  for (const lt of allLeaveTypes) typeByCode.set(lt.code, lt);

  const credits = listLeaveCredits({year});
  const creditsByEmpType = new Map<string, number>();
  for (const c of credits) {
    const key = `${c.employeeId}__${c.leaveTypeCode}`;
    creditsByEmpType.set(key, round2((creditsByEmpType.get(key) || 0) + c.days));
  }

  const byEmp = new Map<
    string,
    {annual: number; casual: number; sick: number; unpaid: number; pending: number; custom: Record<string, number>}
  >();
  for (const r of requests) {
    let bucket = byEmp.get(r.employeeId);
    if (!bucket) {
      bucket = {annual: 0, casual: 0, sick: 0, unpaid: 0, pending: 0, custom: {}};
      byEmp.set(r.employeeId, bucket);
    }
    if (r.status === 'pending') {
      bucket.pending += 1;
    } else if (r.status === 'approved') {
      const dist = getYearlyWorkingDayDistribution(
        r.employeeId,
        r.startDate,
        r.endDate,
        r.totalDays,
        Boolean(r.isHalfDay),
        r.excludeHolidays !== false
      );
      const daysForYear = dist.find((d) => d.year === year)?.days ?? 0;
      if (daysForYear <= 0) continue;
      if (r.leaveType === 'annual') bucket.annual = round2(bucket.annual + daysForYear);
      else if (r.leaveType === 'casual') bucket.casual = round2(bucket.casual + daysForYear);
      else if (r.leaveType === 'sick') bucket.sick = round2(bucket.sick + daysForYear);
      else if (r.leaveType === 'unpaid') bucket.unpaid = round2(bucket.unpaid + daysForYear);
      else {
        bucket.custom[r.leaveType] = round2((bucket.custom[r.leaveType] || 0) + daysForYear);
        const def = typeByCode.get(r.leaveType);
        if (def && !def.isPaid) {
          bucket.unpaid = round2(bucket.unpaid + daysForYear);
        }
      }
    }
  }

  return emps.map((e) => {
    const used = byEmp.get(e.employeeId) || {annual: 0, casual: 0, sick: 0, unpaid: 0, pending: 0, custom: {}};
    const annualCredit = creditsByEmpType.get(`${e.employeeId}__annual`) || 0;
    const casualCredit = creditsByEmpType.get(`${e.employeeId}__casual`) || 0;
    const sickCredit = creditsByEmpType.get(`${e.employeeId}__sick`) || 0;
    const effAnnualQuota = round2(quota.annualQuota + annualCredit);
    const effCasualQuota = round2(quota.casualQuota + casualCredit);
    const effSickQuota = round2(quota.sickQuota + sickCredit);

    const customBalances = customTypes
      .filter((ct) => ct.isActive || (used.custom[ct.code] || 0) > 0 || (creditsByEmpType.get(`${e.employeeId}__${ct.code}`) || 0) !== 0)
      .map((ct) => {
        const credited = creditsByEmpType.get(`${e.employeeId}__${ct.code}`) || 0;
        const totalQuota = round2(ct.defaultQuota + credited);
        const usedDays = used.custom[ct.code] || 0;
        const rawRemaining = round2(totalQuota - usedDays);
        return {
          code: ct.code,
          nameEn: ct.nameEn,
          nameBn: ct.nameBn,
          quota: totalQuota,
          credited,
          used: usedDays,
          remaining: round2(Math.max(0, rawRemaining)),
          rawRemaining,
          isPaid: ct.isPaid,
        };
      });

    return {
      employeeId: e.employeeId,
      employeeName: e.name,
      department: e.department,
      designation: e.designation,
      year,
      annualQuota: effAnnualQuota,
      annualUsed: used.annual,
      annualRemaining: round2(Math.max(0, effAnnualQuota - used.annual)),
      casualQuota: effCasualQuota,
      casualUsed: used.casual,
      casualRemaining: round2(Math.max(0, effCasualQuota - used.casual)),
      sickQuota: effSickQuota,
      sickUsed: used.sick,
      sickRemaining: round2(Math.max(0, effSickQuota - used.sick)),
      unpaidUsed: used.unpaid,
      pendingCount: used.pending,
      customBalances,
    };
  });
}

function syncLeaveDatesToAttendanceTx(
  employeeId: string,
  startDate: string,
  endDate: string,
  mode: 'apply' | 'revert',
  leaveType: LeaveType,
  options: {isHalfDay?: boolean; excludeHolidays?: boolean} = {}
): {syncedCount: number; skippedLockedMonths: string[]} {
  const excludeHolidays = options.excludeHolidays !== false;
  const isHalfDay = Boolean(options.isHalfDay);

  const ltDef = listLeaveTypes(false).find((lt) => lt.code === leaveType);
  const isPaidLeave = ltDef ? ltDef.isPaid : leaveType !== 'unpaid';

  // Paid 0.5-day leave stays marked P on attendance so salary does not deduct 1.0 full day;
  // Unpaid 0.5-day leave sets H (Half Day = 0.5 present + 0.5 absent deduction).
  if (isHalfDay && isPaidLeave) {
    return {syncedCount: 0, skippedLockedMonths: []};
  }

  const days = enumerateWorkingLeaveDatesTx(employeeId, startDate, endDate, excludeHolidays);
  const cfgCache = new Map<string, MonthConfig>();
  const skippedSet = new Set<string>();
  let syncedCount = 0;

  const targetStatus: AttendanceStatus = isHalfDay
    ? 'H'
    : !isPaidLeave
      ? 'A'
      : 'L';
  const upsertStmt = db.prepare(
    `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays)
     VALUES (?, ?, ?, ?, 0, 0, '', '', 0, 0)
     ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
       status = excluded.status,
       regularOtHours = 0,
       holidayOtHours = 0,
       lateMinutes = 0,
       compOffDays = 0`
  );
  const deleteStmt = db.prepare(
    `DELETE FROM attendance WHERE monthKey = ? AND employeeId = ? AND day = ? AND status = ?`
  );

  for (const d of days) {
    if (!d.isWorking) continue;
    let cfg = cfgCache.get(d.monthKey);
    if (!cfg) {
      cfg = getOrCreateMonthConfig(d.year, d.month);
      cfgCache.set(d.monthKey, cfg);
    }
    if (cfg.isLocked) {
      skippedSet.add(d.monthKey);
      continue;
    }
    if (mode === 'apply') {
      // Never overwrite Weekly Holiday (W) or Public Holiday (G)
      if (d.existingStatus === 'W' || d.existingStatus === 'G') {
        continue;
      }
      upsertStmt.run(d.monthKey, employeeId, d.day, targetStatus);
      syncAttendanceCompOffCredit({
        monthKey: d.monthKey,
        employeeId,
        day: d.day,
        status: targetStatus,
        compOffDays: 0,
      });
      syncedCount++;
    } else {
      const info = deleteStmt.run(d.monthKey, employeeId, d.day, targetStatus);
      if (info.changes > 0) syncedCount++;
    }
  }

  return {syncedCount, skippedLockedMonths: Array.from(skippedSet)};
}

export function createLeaveRequest(input: {
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  totalDays?: number;
  isHalfDay?: boolean;
  excludeHolidays?: boolean;
  reason?: string;
  autoApprove?: boolean;
  syncAttendance?: boolean;
  createdBy?: string;
}): {leave: LeaveRequest; syncedDays: number; skippedLockedMonths: string[]} {
  const s = parseYmdDate(input.startDate);
  const e = parseYmdDate(input.endDate);
  if (!s || !e) throw new Error('Start and end dates must be valid YYYY-MM-DD dates.');
  if (e.utcMs < s.utcMs) throw new Error('End date cannot be earlier than start date.');

  const calendarDays = Math.round((e.utcMs - s.utcMs) / 86_400_000) + 1;
  if (calendarDays > 90) throw new Error('Single leave request cannot exceed 90 days.');

  const isHalfDay = Boolean(input.isHalfDay);
  const excludeHolidays = input.excludeHolidays !== false;
  if (isHalfDay && input.startDate !== input.endDate) {
    throw new Error('Half-day leave must be applied for a single date only.');
  }

  const evaluated = enumerateWorkingLeaveDatesTx(
    input.employeeId,
    input.startDate,
    input.endDate,
    excludeHolidays
  );
  const computedWorkingDays = evaluated.filter((d) => d.isWorking).length;
  if (excludeHolidays && computedWorkingDays <= 0) {
    throw new Error('Selected range contains only weekly/public holidays (0 working days).');
  }

  const totalDays = isHalfDay
    ? 0.5
    : input.totalDays !== undefined && Number.isFinite(input.totalDays) && input.totalDays > 0
      ? round2(Math.min(calendarDays, input.totalDays))
      : computedWorkingDays;

  const overlap = db
    .prepare(
      `SELECT id FROM leave_requests
       WHERE employeeId = ? AND status IN ('pending', 'approved')
         AND NOT (endDate < ? OR startDate > ?)
       LIMIT 1`
    )
    .get(input.employeeId, input.startDate, input.endDate) as {id: number} | undefined;
  if (overlap) {
    throw new Error('This employee already has a pending or approved leave overlapping these dates.');
  }

  const now = new Date().toISOString();
  const status: LeaveStatus = input.autoApprove ? 'approved' : 'pending';
  const reason = String(input.reason || '').trim().slice(0, 300);
  const actor = String(input.createdBy || '');

  let insertedId = 0;
  let syncRes = {syncedCount: 0, skippedLockedMonths: [] as string[]};

  db.exec('BEGIN');
  try {
    const info = db
      .prepare(
        `INSERT INTO leave_requests (
          employeeId, leaveType, startDate, endDate, totalDays, isHalfDay, excludeHolidays, reason, status,
          reviewedBy, reviewedAt, reviewNote, syncedToAttendance, createdBy, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?)`
      )
      .run(
        input.employeeId,
        input.leaveType,
        input.startDate,
        input.endDate,
        totalDays,
        isHalfDay ? 1 : 0,
        excludeHolidays ? 1 : 0,
        reason,
        status,
        input.autoApprove ? actor : '',
        input.autoApprove ? now : '',
        0,
        actor,
        now,
        now
      );
    insertedId = Number(info.lastInsertRowid);

    if (input.autoApprove && input.syncAttendance !== false) {
      syncRes = syncLeaveDatesToAttendanceTx(
        input.employeeId,
        input.startDate,
        input.endDate,
        'apply',
        input.leaveType,
        {isHalfDay, excludeHolidays}
      );
      if (syncRes.syncedCount > 0) {
        db.prepare('UPDATE leave_requests SET syncedToAttendance = 1 WHERE id = ?').run(insertedId);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const created = getLeaveRequestById(insertedId);
  if (!created) throw new Error('Failed to load leave request.');
  return {leave: created, syncedDays: syncRes.syncedCount, skippedLockedMonths: syncRes.skippedLockedMonths};
}

export function updateLeaveRequestStatus(input: {
  id: number;
  status: LeaveStatus;
  reviewNote?: string;
  reviewedBy?: string;
  syncAttendance?: boolean;
}): {leave: LeaveRequest; syncedDays: number; skippedLockedMonths: string[]} {
  const existing = getLeaveRequestById(input.id);
  if (!existing) throw new Error('Leave request not found.');

  const now = new Date().toISOString();
  const actor = String(input.reviewedBy || '');
  const reviewNote = String(input.reviewNote || '').trim().slice(0, 240);
  let syncRes = {syncedCount: 0, skippedLockedMonths: [] as string[]};
  let nextSyncedFlag = existing.syncedToAttendance ? 1 : 0;

  db.exec('BEGIN');
  try {
    if (existing.status !== 'approved' && input.status === 'approved') {
      if (input.syncAttendance !== false) {
        syncRes = syncLeaveDatesToAttendanceTx(
          existing.employeeId,
          existing.startDate,
          existing.endDate,
          'apply',
          existing.leaveType,
          {isHalfDay: existing.isHalfDay, excludeHolidays: existing.excludeHolidays}
        );
        if (syncRes.syncedCount > 0) nextSyncedFlag = 1;
      }
    } else if (
      existing.status === 'approved' &&
      (input.status === 'cancelled' || input.status === 'rejected')
    ) {
      const evalDays = enumerateWorkingLeaveDatesTx(
        existing.employeeId,
        existing.startDate,
        existing.endDate,
        existing.excludeHolidays
      );
      const lockedMonths = Array.from(
        new Set(
          evalDays
            .filter((d) => d.isWorking)
            .map((d) => d.monthKey)
            .filter((mk) => getOrCreateMonthConfig(Number(mk.slice(0, 4)), Number(mk.slice(5, 7))).isLocked)
        )
      );
      if (lockedMonths.length > 0) {
        throw new Error(
          `Cannot ${input.status === 'rejected' ? 'reject' : 'cancel'} an approved leave overlapping locked month(s): ${lockedMonths.join(', ')}. Unlock the month first.`
        );
      }
      if (existing.syncedToAttendance) {
        syncRes = syncLeaveDatesToAttendanceTx(
          existing.employeeId,
          existing.startDate,
          existing.endDate,
          'revert',
          existing.leaveType,
          {isHalfDay: existing.isHalfDay, excludeHolidays: existing.excludeHolidays}
        );
        nextSyncedFlag = 0;
      }
    }

    db.prepare(
      `UPDATE leave_requests
       SET status = ?, reviewedBy = ?, reviewedAt = ?, reviewNote = ?, syncedToAttendance = ?, updatedAt = ?
       WHERE id = ?`
    ).run(input.status, actor, now, reviewNote, nextSyncedFlag, now, input.id);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const updated = getLeaveRequestById(input.id);
  if (!updated) throw new Error('Leave request not found.');
  return {leave: updated, syncedDays: syncRes.syncedCount, skippedLockedMonths: syncRes.skippedLockedMonths};
}

export function deleteLeaveRequest(id: number): boolean {
  const existing = getLeaveRequestById(id);
  if (!existing) return false;
  db.exec('BEGIN');
  try {
    if (existing.status === 'approved') {
      const evalDays = enumerateWorkingLeaveDatesTx(
        existing.employeeId,
        existing.startDate,
        existing.endDate,
        existing.excludeHolidays
      );
      const lockedMonths = Array.from(
        new Set(
          evalDays
            .filter((d) => d.isWorking)
            .map((d) => d.monthKey)
            .filter((mk) => getOrCreateMonthConfig(Number(mk.slice(0, 4)), Number(mk.slice(5, 7))).isLocked)
        )
      );
      if (lockedMonths.length > 0) {
        throw new Error(
          `Cannot delete an approved leave overlapping locked month(s): ${lockedMonths.join(', ')}. Unlock the month first.`
        );
      }
      if (existing.syncedToAttendance) {
        syncLeaveDatesToAttendanceTx(
          existing.employeeId,
          existing.startDate,
          existing.endDate,
          'revert',
          existing.leaveType,
          {isHalfDay: existing.isHalfDay, excludeHolidays: existing.excludeHolidays}
        );
      }
    }
    db.prepare('DELETE FROM leave_requests WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  bumpDataRevision();
  return true;
}

// ===== Increment & Promotion History Helpers =====

function mapIncrementRow(row: Record<string, unknown>): EmployeeIncrementRecord {
  const rawType = String(row.changeType || 'increment');
  const changeType: IncrementChangeType =
    rawType === 'promotion' || rawType === 'both' || rawType === 'transfer'
      ? rawType
      : 'increment';
  const rawStatus = String(row.status || 'applied');
  const status: IncrementStatus =
    rawStatus === 'scheduled' || rawStatus === 'reverted' ? rawStatus : 'applied';
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId || ''),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    changeType,
    effectiveDate: String(row.effectiveDate || ''),
    prevBasic: round2(Number(row.prevBasic) || 0),
    newBasic: round2(Number(row.newBasic) || 0),
    prevHouseRent: round2(Number(row.prevHouseRent) || 0),
    newHouseRent: round2(Number(row.newHouseRent) || 0),
    prevMedical: round2(Number(row.prevMedical) || 0),
    newMedical: round2(Number(row.newMedical) || 0),
    prevTransport: round2(Number(row.prevTransport) || 0),
    newTransport: round2(Number(row.newTransport) || 0),
    prevOtherAllowance: round2(Number(row.prevOtherAllowance) || 0),
    newOtherAllowance: round2(Number(row.newOtherAllowance) || 0),
    prevGross: round2(Number(row.prevGross) || 0),
    newGross: round2(Number(row.newGross) || 0),
    prevDesignation: String(row.prevDesignation || ''),
    newDesignation: String(row.newDesignation || ''),
    prevDepartment: String(row.prevDepartment || ''),
    newDepartment: String(row.newDepartment || ''),
    prevSalaryGradeId: row.prevSalaryGradeId != null ? Number(row.prevSalaryGradeId) : null,
    newSalaryGradeId: row.newSalaryGradeId != null ? Number(row.newSalaryGradeId) : null,
    reason: String(row.reason || ''),
    appliedToProfile: Boolean(Number(row.appliedToProfile)),
    status,
    appliedAt: String(row.appliedAt || ''),
    revertedAt: String(row.revertedAt || ''),
    recordedBy: String(row.recordedBy || ''),
    createdAt: String(row.createdAt || ''),
  };
}

export function listIncrements(employeeId?: string): EmployeeIncrementRecord[] {
  const rows = employeeId
    ? (db
        .prepare(
          `SELECT ei.*, e.name AS employeeName, e.department AS department
           FROM employee_increments ei
           LEFT JOIN employees e ON e.employeeId = ei.employeeId
           WHERE ei.employeeId = ?
           ORDER BY ei.effectiveDate DESC, ei.id DESC`
        )
        .all(employeeId) as Record<string, unknown>[])
    : (db
        .prepare(
          `SELECT ei.*, e.name AS employeeName, e.department AS department
           FROM employee_increments ei
           LEFT JOIN employees e ON e.employeeId = ei.employeeId
           ORDER BY ei.effectiveDate DESC, ei.id DESC`
        )
        .all() as Record<string, unknown>[]);
  return rows.map(mapIncrementRow);
}

export function getIncrementById(id: number): EmployeeIncrementRecord | null {
  const row = db
    .prepare(
      `SELECT ei.*, e.name AS employeeName, e.department AS department
       FROM employee_increments ei
       LEFT JOIN employees e ON e.employeeId = ei.employeeId
       WHERE ei.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapIncrementRow(row) : null;
}

export function createIncrementRecord(input: {
  employeeId: string;
  changeType: IncrementChangeType;
  effectiveDate: string;
  newBasic: number;
  newHouseRent: number;
  newMedical: number;
  newTransport: number;
  newOtherAllowance: number;
  newDesignation: string;
  newDepartment: string;
  newSalaryGradeId?: number | null;
  reason?: string;
  applyToProfile?: boolean;
  scheduleForEffectiveDate?: boolean;
  skipEmployeeUpdate?: boolean;
  recordedBy?: string;
  prevSnapshot?: {
    basicSalary: number;
    houseRent: number;
    medicalAllowance: number;
    transportAllowance: number;
    otherAllowance: number;
    designation: string;
    department: string;
    salaryGradeId?: number | null;
  };
}): EmployeeIncrementRecord {
  const emp = listEmployees().find((e) => e.employeeId === input.employeeId);
  if (!emp && !input.prevSnapshot) {
    throw new Error('Employee not found.');
  }

  const prev = input.prevSnapshot || {
    basicSalary: emp!.basicSalary,
    houseRent: emp!.houseRent,
    medicalAllowance: emp!.medicalAllowance,
    transportAllowance: emp!.transportAllowance,
    otherAllowance: emp!.otherAllowance,
    designation: emp!.designation,
    department: emp!.department,
    salaryGradeId: emp!.salaryGradeId ?? null,
  };

  const prevBasic = round2(prev.basicSalary);
  const prevHouseRent = round2(prev.houseRent);
  const prevMedical = round2(prev.medicalAllowance);
  const prevTransport = round2(prev.transportAllowance);
  const prevOtherAllowance = round2(prev.otherAllowance);
  const prevGross = round2(prevBasic + prevHouseRent + prevMedical + prevTransport + prevOtherAllowance);

  const newBasic = round2(Math.max(0, input.newBasic));
  const newHouseRent = round2(Math.max(0, input.newHouseRent));
  const newMedical = round2(Math.max(0, input.newMedical));
  const newTransport = round2(Math.max(0, input.newTransport));
  const newOtherAllowance = round2(Math.max(0, input.newOtherAllowance));
  const newGross = round2(newBasic + newHouseRent + newMedical + newTransport + newOtherAllowance);

  const now = new Date().toISOString();
  const todayYmd = now.slice(0, 10);
  const isScheduled =
    Boolean(input.scheduleForEffectiveDate) &&
    input.effectiveDate > todayYmd &&
    !input.skipEmployeeUpdate;
  const applyToProfile = isScheduled ? false : input.applyToProfile !== false;
  const status: IncrementStatus = isScheduled ? 'scheduled' : 'applied';
  const appliedAt = !isScheduled && (applyToProfile || input.skipEmployeeUpdate) ? now : '';
  let insertedId = 0;

  db.exec('BEGIN');
  try {
    const info = db
      .prepare(
        `INSERT INTO employee_increments (
          employeeId, changeType, effectiveDate,
          prevBasic, newBasic, prevHouseRent, newHouseRent, prevMedical, newMedical,
          prevTransport, newTransport, prevOtherAllowance, newOtherAllowance, prevGross, newGross,
          prevDesignation, newDesignation, prevDepartment, newDepartment,
          prevSalaryGradeId, newSalaryGradeId, reason, appliedToProfile, status, appliedAt, revertedAt,
          recordedBy, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`
      )
      .run(
        input.employeeId,
        input.changeType,
        input.effectiveDate,
        prevBasic,
        newBasic,
        prevHouseRent,
        newHouseRent,
        prevMedical,
        newMedical,
        prevTransport,
        newTransport,
        prevOtherAllowance,
        newOtherAllowance,
        prevGross,
        newGross,
        prev.designation,
        input.newDesignation,
        prev.department,
        input.newDepartment,
        prev.salaryGradeId ?? null,
        input.newSalaryGradeId ?? null,
        String(input.reason || '').trim().slice(0, 300),
        applyToProfile || input.skipEmployeeUpdate ? 1 : 0,
        status,
        appliedAt,
        String(input.recordedBy || ''),
        now
      );
    insertedId = Number(info.lastInsertRowid);

    if (applyToProfile && emp && !input.skipEmployeeUpdate) {
      db.prepare(
        `UPDATE employees SET
          basicSalary = ?, houseRent = ?, medicalAllowance = ?, transportAllowance = ?, otherAllowance = ?,
          designation = ?, department = ?, salaryGradeId = ?, updatedAt = ?
         WHERE employeeId = ?`
      ).run(
        newBasic,
        newHouseRent,
        newMedical,
        newTransport,
        newOtherAllowance,
        input.newDesignation,
        input.newDepartment,
        input.newSalaryGradeId ?? null,
        now,
        input.employeeId
      );
    }
    if (applyToProfile && !isScheduled && newGross > prevGross && !input.skipEmployeeUpdate) {
      maybeCreateAutoArrearTx({
        employeeId: input.employeeId,
        incrementId: insertedId,
        effectiveDate: input.effectiveDate,
        monthlyDiff: round2(newGross - prevGross),
        actorUsername: String(input.recordedBy || ''),
      });
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const created = getIncrementById(insertedId);
  if (!created) throw new Error('Failed to load increment record.');
  return created;
}

export function applyIncrementRecord(id: number): EmployeeIncrementRecord {
  const existing = getIncrementById(id);
  if (!existing) throw new Error('Increment record not found.');
  if (existing.status !== 'scheduled') {
    throw new Error('Only scheduled increment records can be applied.');
  }
  const emp = listEmployees().find((e) => e.employeeId === existing.employeeId);
  if (!emp) throw new Error('Employee not found.');

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE employees SET
        basicSalary = ?, houseRent = ?, medicalAllowance = ?, transportAllowance = ?, otherAllowance = ?,
        designation = ?, department = ?, salaryGradeId = ?, updatedAt = ?
       WHERE employeeId = ?`
    ).run(
      existing.newBasic,
      existing.newHouseRent,
      existing.newMedical,
      existing.newTransport,
      existing.newOtherAllowance,
      existing.newDesignation || emp.designation,
      existing.newDepartment || emp.department,
      existing.newSalaryGradeId ?? null,
      now,
      existing.employeeId
    );
    db.prepare(
      `UPDATE employee_increments SET status = 'applied', appliedToProfile = 1, appliedAt = ? WHERE id = ?`
    ).run(now, id);
    if (existing.newGross > existing.prevGross) {
      maybeCreateAutoArrearTx({
        employeeId: existing.employeeId,
        incrementId: id,
        effectiveDate: existing.effectiveDate,
        monthlyDiff: round2(existing.newGross - existing.prevGross),
        actorUsername: 'system',
      });
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const updated = getIncrementById(id);
  if (!updated) throw new Error('Failed to load applied increment record.');
  return updated;
}

export function applyDueScheduledIncrements(): {appliedCount: number; appliedIds: number[]} {
  const todayYmd = new Date().toISOString().slice(0, 10);
  const dueRows = db
    .prepare(
      `SELECT id FROM employee_increments
       WHERE status = 'scheduled' AND effectiveDate <= ?
       ORDER BY effectiveDate ASC, id ASC`
    )
    .all(todayYmd) as Array<{id: number}>;

  if (dueRows.length === 0) return {appliedCount: 0, appliedIds: []};

  const appliedIds: number[] = [];
  for (const row of dueRows) {
    try {
      applyIncrementRecord(row.id);
      appliedIds.push(row.id);
    } catch {
      // Skip if employee was deleted or record invalid
    }
  }
  return {appliedCount: appliedIds.length, appliedIds};
}

export function revertIncrementRecord(id: number): EmployeeIncrementRecord {
  const existing = getIncrementById(id);
  if (!existing) throw new Error('Increment record not found.');
  if (existing.status !== 'applied' || !existing.appliedToProfile) {
    throw new Error('Only applied increments can be reverted.');
  }

  const newerApplied = db
    .prepare(
      `SELECT id FROM employee_increments
       WHERE employeeId = ? AND id > ? AND status = 'applied' AND appliedToProfile = 1
       LIMIT 1`
    )
    .get(existing.employeeId, existing.id) as {id: number} | undefined;
  if (newerApplied) {
    throw new Error('A newer increment is already applied for this employee. Revert the newest increment first.');
  }

  const emp = listEmployees().find((e) => e.employeeId === existing.employeeId);
  if (!emp) throw new Error('Employee not found.');

  const postedArrear = db
    .prepare("SELECT id FROM salary_arrears WHERE incrementId = ? AND status = 'posted' LIMIT 1")
    .get(id) as {id: number} | undefined;
  if (postedArrear) {
    throw new Error('The auto-generated salary arrear for this increment has already been posted to payroll and cannot be reverted automatically.');
  }

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE employees SET
        basicSalary = ?, houseRent = ?, medicalAllowance = ?, transportAllowance = ?, otherAllowance = ?,
        designation = ?, department = ?, salaryGradeId = ?, updatedAt = ?
       WHERE employeeId = ?`
    ).run(
      existing.prevBasic,
      existing.prevHouseRent,
      existing.prevMedical,
      existing.prevTransport,
      existing.prevOtherAllowance,
      existing.prevDesignation || emp.designation,
      existing.prevDepartment || emp.department,
      existing.prevSalaryGradeId ?? null,
      now,
      existing.employeeId
    );
    db.prepare("DELETE FROM salary_arrears WHERE incrementId = ? AND status = 'pending'").run(id);
    db.prepare(
      `UPDATE employee_increments SET status = 'reverted', appliedToProfile = 0, revertedAt = ? WHERE id = ?`
    ).run(now, id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const updated = getIncrementById(id);
  if (!updated) throw new Error('Failed to load reverted increment record.');
  return updated;
}

export function deleteIncrementRecord(id: number): boolean {
  const info = db.prepare('DELETE FROM employee_increments WHERE id = ?').run(id);
  if (info.changes > 0) {
    bumpDataRevision();
    return true;
  }
  return false;
}

// ===== Employee Cascade Delete / ID Rename Helpers =====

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

function mapSettlementRow(row: Record<string, unknown>): EmployeeSettlement {
  const rawSep = String(row.separationType || 'resigned');
  const separationType: SettlementSeparationType =
    rawSep === 'terminated' || rawSep === 'retired' || rawSep === 'other' ? rawSep : 'resigned';
  const leaveEncashmentDivisor: 30 | 26 = Number(row.leaveEncashmentDivisor) === 26 ? 26 : 30;
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId || ''),
    employeeName: String(row.employeeName || ''),
    department: String(row.department || ''),
    designation: String(row.designation || ''),
    joiningDate: String(row.joiningDate || ''),
    separationType,
    lastWorkingDay: String(row.lastWorkingDay || ''),
    settlementMonthKey: String(row.settlementMonthKey || ''),
    workedDaysInMonth: round2(Number(row.workedDaysInMonth) || 0),
    payableDaysInMonth: round2(Number(row.payableDaysInMonth) || 30),
    proRataBasic: round2(Number(row.proRataBasic) || 0),
    proRataGross: round2(Number(row.proRataGross) || 0),
    overtimeAmount: round2(Number(row.overtimeAmount) || 0),
    bonusAmount: round2(Number(row.bonusAmount) || 0),
    leaveEncashmentDays: round2(Number(row.leaveEncashmentDays) || 0),
    leaveEncashmentDivisor,
    leaveEncashmentAmount: round2(Number(row.leaveEncashmentAmount) || 0),
    serviceBenefitAmount: round2(Number(row.serviceBenefitAmount) || 0),
    otherAddition: round2(Number(row.otherAddition) || 0),
    pfPayoutAmount: round2(Number(row.pfPayoutAmount) || 0),
    attendanceDeduction: round2(Number(row.attendanceDeduction) || 0),
    loanRecoveryAmount: round2(Number(row.loanRecoveryAmount) || 0),
    taxDeduction: round2(Number(row.taxDeduction) || 0),
    otherDeduction: round2(Number(row.otherDeduction) || 0),
    grossSettlement: round2(Number(row.grossSettlement) || 0),
    totalDeduction: round2(Number(row.totalDeduction) || 0),
    netPayable: round2(Number(row.netPayable) || 0),
    note: String(row.note || ''),
    status: row.status === 'finalized' ? 'finalized' : 'draft',
    loansSettled: Boolean(Number(row.loansSettled)),
    pfSettled: Boolean(Number(row.pfSettled)),
    employeeDeactivated: Boolean(Number(row.employeeDeactivated)),
    finalizedBy: String(row.finalizedBy || ''),
    finalizedAt: String(row.finalizedAt || ''),
    createdBy: String(row.createdBy || ''),
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function listSettlements(): EmployeeSettlement[] {
  const rows = db
    .prepare(
      `SELECT * FROM employee_settlements
       ORDER BY CASE status WHEN 'draft' THEN 0 ELSE 1 END, lastWorkingDay DESC, id DESC`
    )
    .all() as Record<string, unknown>[];
  return rows.map(mapSettlementRow);
}

export function getSettlementById(id: number): EmployeeSettlement | null {
  const row = db
    .prepare('SELECT * FROM employee_settlements WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapSettlementRow(row) : null;
}

export function computeSettlementPreview(
  employeeId: string,
  lastWorkingDay: string,
  leaveEncashmentDivisor: 30 | 26 = 30
): SettlementPreview {
  const emp = listEmployees().find((e) => e.employeeId === employeeId);
  if (!emp) throw new Error('Employee not found.');

  const parsedLwd = parseYmdDate(lastWorkingDay);
  if (!parsedLwd) throw new Error('Last working day must be a valid YYYY-MM-DD date.');

  const monthKey = getMonthKey(parsedLwd.year, parsedLwd.month);
  const cfg = getOrCreateMonthConfig(parsedLwd.year, parsedLwd.month);
  const stats = getMonthCalendarStats(
    cfg.year,
    cfg.month,
    cfg.weeklyHolidays,
    cfg.payableDaysMode,
    cfg.customPayableDays
  );

  // Filter attendance up to lastWorkingDay only: post-LWD days stay non-absent ('W') so only pre-LWD absences/late penalties apply
  const allAtt = getMonthAttendance(monthKey).filter((a) => a.employeeId === employeeId);
  const attUpToLwd: AttendanceRecord[] = [];
  const attMap = new Map<number, AttendanceRecord>();
  for (const a of allAtt) attMap.set(a.day, a);
  for (let d = 1; d <= stats.totalCalendarDays; d++) {
    const existingRec = attMap.get(d);
    if (d <= parsedLwd.day) {
      if (existingRec) attUpToLwd.push(existingRec);
    } else {
      attUpToLwd.push({
        monthKey,
        employeeId,
        day: d,
        status: 'W',
        regularOtHours: 0,
        holidayOtHours: 0,
      });
    }
  }

  const settings = getSettings();
  const adj = getMonthAdjustments(monthKey).find((a) => a.employeeId === employeeId);
  const shifts = listShifts();
  const roster = getMonthRosterEntries(monthKey).filter((r) => r.employeeId === employeeId);
  const recurringItems = listRecurringItems(employeeId);
  const {recurringAllowance, recurringDeduction} = computeRecurringTotalsForMonth(
    recurringItems,
    emp,
    monthKey
  );
  const pendingArrears = listSalaryArrears({employeeId, status: 'pending'}).filter(
    (a) => a.targetMonthKey <= monthKey
  );
  const arrearAmount = round2(pendingArrears.reduce((s, a) => s + (Number(a.amount) || 0), 0));

  const calc = calculateEmployeeSalary(1, emp, cfg, attUpToLwd, adj, {
    rosterEntries: roster,
    shifts,
    loanDeduction: 0,
    recurringAllowance,
    recurringDeduction,
    arrearAmount,
    taxConfig: settings.taxConfig,
    pfConfig: settings.pfConfig,
    latePolicyConfig: settings.latePolicyConfig,
  });

  const grossSalary = calculateGrossSalary(emp);
  const payableDaysInMonth = Math.max(1, stats.payableDaysUsed);
  const workedDaysInMonth = Math.min(parsedLwd.day, stats.totalCalendarDays);
  const proRataRatio = Math.min(1, workedDaysInMonth / payableDaysInMonth);
  const proRataBasic = round2(emp.basicSalary * proRataRatio);
  const proRataSalary = round2(grossSalary * proRataRatio);
  const scaledTaxDeduction = round2((calc.taxDeduction || 0) * proRataRatio);

  // Leave encashment: remaining annual leave days for LWD year * (basic / 30 or 26)
  const leaveBal = computeEmployeeLeaveBalances(parsedLwd.year, [emp])[0];
  const remainingAnnualLeaveDays = leaveBal ? leaveBal.annualRemaining : 0;
  const dailyLeaveEncashmentRate = round2(emp.basicSalary / 30);
  const dailyLeaveEncashmentRate26 = round2(emp.basicSalary / 26);
  const activeDivisorRate =
    leaveEncashmentDivisor === 26 ? dailyLeaveEncashmentRate26 : dailyLeaveEncashmentRate;
  const suggestedLeaveEncashment = round2(remainingAnnualLeaveDays * activeDivisorRate);

  // Tenure calculation
  const joinParsed = parseYmdDate(emp.joiningDate);
  let totalMonths = 0;
  if (joinParsed && parsedLwd.utcMs >= joinParsed.utcMs) {
    totalMonths = Math.max(
      0,
      (parsedLwd.year - joinParsed.year) * 12 + (parsedLwd.month - joinParsed.month)
    );
  }
  const tenureYears = Math.floor(totalMonths / 12);
  const tenureMonths = totalMonths % 12;
  // Standard BD service benefit suggestion: 1 month basic per completed year if >= 1 year
  const suggestedServiceBenefit = tenureYears >= 1 ? round2(tenureYears * emp.basicSalary) : 0;

  // Outstanding active/paused loans
  const empLoans = listLoans({includeRepayments: false}).filter(
    (l) => l.employeeId === employeeId && (l.status === 'active' || l.status === 'paused') && l.remainingBalance > 0
  );
  const outstandingLoanBalance = round2(empLoans.reduce((s, l) => s + l.remainingBalance, 0));

  // Check if settlement month salary was already marked Paid in disbursement
  const disbRow = db
    .prepare('SELECT status, paidAmount FROM salary_disbursements WHERE monthKey = ? AND employeeId = ?')
    .get(monthKey, employeeId) as {status?: string; paidAmount?: number} | undefined;
  const alreadyPaidStatus: 'paid' | 'unpaid' = disbRow?.status === 'paid' ? 'paid' : 'unpaid';
  const alreadyPaidAmount = alreadyPaidStatus === 'paid' ? round2(Number(disbRow?.paidAmount) || 0) : 0;

  const finalizedRow = db
    .prepare("SELECT id FROM employee_settlements WHERE employeeId = ? AND status = 'finalized' LIMIT 1")
    .get(employeeId) as {id: number} | undefined;

  const existingRow = db
    .prepare('SELECT * FROM employee_settlements WHERE employeeId = ? ORDER BY id DESC LIMIT 1')
    .get(employeeId) as Record<string, unknown> | undefined;

  const pfBal = getEmployeePfBalance(employeeId);

  return {
    employee: emp,
    lastWorkingDay,
    settlementMonthKey: monthKey,
    tenureYears,
    tenureMonths,
    workedDaysInMonth,
    payableDaysInMonth,
    proRataBasic,
    proRataSalary,
    overtimeAmount: calc.totalOtAmount,
    bonusAmount: calc.totalBonus,
    otherAddition: round2(calc.recurringAllowance + calc.arrearAmount),
    attendanceDeduction: calc.attendanceDeduction,
    taxDeduction: scaledTaxDeduction,
    otherPayrollDeduction: round2(
      calc.otherDeduction + calc.recurringDeduction + calc.latePenaltyAmount
    ),
    remainingAnnualLeaveDays,
    dailyLeaveEncashmentRate,
    dailyLeaveEncashmentRate26,
    suggestedLeaveEncashment,
    suggestedServiceBenefit,
    outstandingLoanBalance,
    activeLoanCount: empLoans.length,
    pfEmployeeBalance: pfBal.employeeShare,
    pfEmployerBalance: pfBal.employerShare,
    pfTotalBalance: pfBal.totalBalance,
    monthIsLocked: Boolean(cfg.isLocked),
    alreadyPaidAmount,
    alreadyPaidStatus,
    hasFinalizedSettlement: Boolean(finalizedRow),
    existingSettlement: existingRow ? mapSettlementRow(existingRow) : null,
  };
}

export function saveSettlement(input: {
  id?: number;
  employeeId: string;
  separationType: SettlementSeparationType;
  lastWorkingDay: string;
  workedDaysInMonth: number;
  payableDaysInMonth: number;
  proRataBasic: number;
  proRataGross: number;
  overtimeAmount: number;
  bonusAmount: number;
  leaveEncashmentDays: number;
  leaveEncashmentDivisor?: 30 | 26;
  leaveEncashmentAmount: number;
  serviceBenefitAmount: number;
  otherAddition: number;
  pfPayoutAmount?: number;
  attendanceDeduction: number;
  loanRecoveryAmount: number;
  taxDeduction?: number;
  otherDeduction: number;
  note?: string;
  finalize?: boolean;
  settleLoans?: boolean;
  settlePf?: boolean;
  deactivateEmployee?: boolean;
  actorUsername?: string;
}): EmployeeSettlement {
  const emp = listEmployees().find((e) => e.employeeId === input.employeeId);
  if (!emp) throw new Error('Employee not found.');
  const parsedLwd = parseYmdDate(input.lastWorkingDay);
  if (!parsedLwd) throw new Error('Last working day must be YYYY-MM-DD.');

  const monthKey = getMonthKey(parsedLwd.year, parsedLwd.month);
  const now = new Date().toISOString();
  const actor = String(input.actorUsername || '');

  const leaveEncashmentDivisor: 30 | 26 = input.leaveEncashmentDivisor === 26 ? 26 : 30;
  const proRataBasic = round2(Math.max(0, input.proRataBasic));
  const proRataGross = round2(Math.max(0, input.proRataGross));
  const overtimeAmount = round2(Math.max(0, input.overtimeAmount));
  const bonusAmount = round2(Math.max(0, input.bonusAmount));
  const leaveEncashmentDays = round2(Math.max(0, input.leaveEncashmentDays));
  const leaveEncashmentAmount = round2(Math.max(0, input.leaveEncashmentAmount));
  const serviceBenefitAmount = round2(Math.max(0, input.serviceBenefitAmount));
  const otherAddition = round2(Math.max(0, input.otherAddition));
  const pfPayoutAmount = round2(Math.max(0, input.pfPayoutAmount ?? 0));
  const attendanceDeduction = round2(Math.max(0, input.attendanceDeduction));
  const loanRecoveryAmount = round2(Math.max(0, input.loanRecoveryAmount));
  const taxDeduction = round2(Math.max(0, input.taxDeduction ?? 0));
  const otherDeduction = round2(Math.max(0, input.otherDeduction));

  const grossSettlement = round2(
    proRataGross +
      overtimeAmount +
      bonusAmount +
      leaveEncashmentAmount +
      serviceBenefitAmount +
      otherAddition +
      pfPayoutAmount
  );
  const totalDeduction = round2(attendanceDeduction + loanRecoveryAmount + taxDeduction + otherDeduction);
  const netPayable = round2(grossSettlement - totalDeduction);

  const finalize = Boolean(input.finalize);
  const status: SettlementStatus = finalize ? 'finalized' : 'draft';
  let loansSettled = false;
  let pfSettled = false;
  let employeeDeactivated = false;
  let savedId = input.id || 0;

  if (finalize) {
    const otherFinalized = db
      .prepare("SELECT id FROM employee_settlements WHERE employeeId = ? AND status = 'finalized' AND id != ? LIMIT 1")
      .get(emp.employeeId, savedId) as {id: number} | undefined;
    if (otherFinalized) {
      throw new Error('A finalized Full & Final settlement already exists for this employee.');
    }
  }

  db.exec('BEGIN');
  try {
    if (savedId > 0) {
      const existing = getSettlementById(savedId);
      if (!existing) throw new Error('Settlement record not found.');
      if (existing.status === 'finalized') {
        throw new Error('This settlement has already been finalized and cannot be edited.');
      }

      db.prepare(
        `UPDATE employee_settlements SET
          separationType = ?, lastWorkingDay = ?, settlementMonthKey = ?,
          workedDaysInMonth = ?, payableDaysInMonth = ?, proRataBasic = ?, proRataGross = ?,
          overtimeAmount = ?, bonusAmount = ?, leaveEncashmentDays = ?, leaveEncashmentDivisor = ?, leaveEncashmentAmount = ?,
          serviceBenefitAmount = ?, otherAddition = ?, pfPayoutAmount = ?, attendanceDeduction = ?, loanRecoveryAmount = ?,
          taxDeduction = ?, otherDeduction = ?, grossSettlement = ?, totalDeduction = ?, netPayable = ?,
          note = ?, status = ?, finalizedBy = ?, finalizedAt = ?, updatedAt = ?
         WHERE id = ?`
      ).run(
        input.separationType,
        input.lastWorkingDay,
        monthKey,
        round2(Math.max(0, input.workedDaysInMonth)),
        round2(Math.max(1, input.payableDaysInMonth)),
        proRataBasic,
        proRataGross,
        overtimeAmount,
        bonusAmount,
        leaveEncashmentDays,
        leaveEncashmentDivisor,
        leaveEncashmentAmount,
        serviceBenefitAmount,
        otherAddition,
        pfPayoutAmount,
        attendanceDeduction,
        loanRecoveryAmount,
        taxDeduction,
        otherDeduction,
        grossSettlement,
        totalDeduction,
        netPayable,
        String(input.note || '').trim().slice(0, 400),
        status,
        finalize ? actor : '',
        finalize ? now : '',
        now,
        savedId
      );
    } else {
      const info = db
        .prepare(
          `INSERT INTO employee_settlements (
            employeeId, employeeName, department, designation, joiningDate,
            separationType, lastWorkingDay, settlementMonthKey,
            workedDaysInMonth, payableDaysInMonth, proRataBasic, proRataGross,
            overtimeAmount, bonusAmount, leaveEncashmentDays, leaveEncashmentDivisor, leaveEncashmentAmount,
            serviceBenefitAmount, otherAddition, pfPayoutAmount, attendanceDeduction, loanRecoveryAmount,
            taxDeduction, otherDeduction, grossSettlement, totalDeduction, netPayable,
            note, status, loansSettled, pfSettled, employeeDeactivated, finalizedBy, finalizedAt,
            createdBy, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?)`
        )
        .run(
          emp.employeeId,
          emp.name,
          emp.department,
          emp.designation,
          emp.joiningDate,
          input.separationType,
          input.lastWorkingDay,
          monthKey,
          round2(Math.max(0, input.workedDaysInMonth)),
          round2(Math.max(1, input.payableDaysInMonth)),
          proRataBasic,
          proRataGross,
          overtimeAmount,
          bonusAmount,
          leaveEncashmentDays,
          leaveEncashmentDivisor,
          leaveEncashmentAmount,
          serviceBenefitAmount,
          otherAddition,
          pfPayoutAmount,
          attendanceDeduction,
          loanRecoveryAmount,
          taxDeduction,
          otherDeduction,
          grossSettlement,
          totalDeduction,
          netPayable,
          String(input.note || '').trim().slice(0, 400),
          status,
          finalize ? actor : '',
          finalize ? now : '',
          actor,
          now,
          now
        );
      savedId = Number(info.lastInsertRowid);
    }

    if (finalize) {
      if (input.settleLoans !== false && loanRecoveryAmount > 0) {
        let remainingToApply = loanRecoveryAmount;
        const loanRows = db
          .prepare(
            `SELECT id, employeeId, principalAmount, paidAmount, status
             FROM employee_loans
             WHERE employeeId = ? AND status IN ('active', 'paused')
             ORDER BY id ASC`
          )
          .all(emp.employeeId) as Array<{
            id: number;
            employeeId: string;
            principalAmount: number;
            paidAmount: number;
            status: string;
          }>;

        for (const lr of loanRows) {
          if (remainingToApply <= 0.005) break;
          const owed = round2(Math.max(0, Number(lr.principalAmount) - Number(lr.paidAmount)));
          if (owed <= 0) continue;
          const payAmt = round2(Math.min(owed, remainingToApply));
          db.prepare(
            `INSERT INTO loan_repayments (
              loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
            ) VALUES (?, ?, ?, ?, 'manual', 'Full & Final Settlement', ?, ?, ?)`
          ).run(
            lr.id,
            emp.employeeId,
            monthKey,
            payAmt,
            `Settled in Final Settlement #${savedId}`,
            actor,
            now
          );
          recalculateLoanPaidAmountTx(lr.id);
          remainingToApply = round2(remainingToApply - payAmt);
          loansSettled = true;
        }
      }

      if (input.settlePf !== false && pfPayoutAmount > 0) {
        const pfBal = getEmployeePfBalance(emp.employeeId);
        if (pfBal.totalBalance > 0) {
          db.prepare(
            `INSERT INTO pf_ledger (
              monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt
            ) VALUES (?, ?, ?, ?, 'settlement', ?, ?, ?)`
          ).run(
            monthKey,
            emp.employeeId,
            -pfBal.employeeShare,
            -pfBal.employerShare,
            `PF Payout in Final Settlement #${savedId}`,
            actor,
            now
          );
          pfSettled = true;
        }
      }

      if (input.deactivateEmployee !== false && emp.status !== 'Inactive') {
        db.prepare("UPDATE employees SET status = 'Inactive', updatedAt = ? WHERE employeeId = ?").run(
          now,
          emp.employeeId
        );
        employeeDeactivated = true;
      }

      db.prepare(
        'UPDATE employee_settlements SET loansSettled = ?, pfSettled = ?, employeeDeactivated = ? WHERE id = ?'
      ).run(loansSettled ? 1 : 0, pfSettled ? 1 : 0, employeeDeactivated ? 1 : 0, savedId);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const saved = getSettlementById(savedId);
  if (!saved) throw new Error('Failed to load settlement record.');
  return saved;
}

export function deleteSettlement(id: number): boolean {
  const existing = getSettlementById(id);
  if (!existing) return false;
  if (existing.status === 'finalized') {
    throw new Error('Finalized settlements cannot be deleted.');
  }
  const info = db.prepare('DELETE FROM employee_settlements WHERE id = ?').run(id);
  if (info.changes > 0) {
    bumpDataRevision();
    return true;
  }
  return false;
}

// =========================================================================
// CUSTOM LEAVE TYPES & CREDITS (COMP-OFF / BONUS LEAVE)
// =========================================================================

function mapLeaveTypeRow(row: Record<string, unknown>): LeaveTypeDefinition {
  const gRaw = String(row.genderRule || 'all');
  const genderRule: LeaveGenderRule = gRaw === 'female' || gRaw === 'male' ? gRaw : 'all';
  return {
    id: Number(row.id),
    code: String(row.code || ''),
    nameEn: String(row.nameEn || ''),
    nameBn: String(row.nameBn || ''),
    defaultQuota: round2(Number(row.defaultQuota) || 0),
    isPaid: Boolean(Number(row.isPaid)),
    genderRule,
    allowHalfDay: Boolean(Number(row.allowHalfDay)),
    isSystem: Boolean(Number(row.isSystem)),
    isActive: Boolean(Number(row.isActive)),
    sortOrder: Number(row.sortOrder) || 10,
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function listLeaveTypes(activeOnly = false): LeaveTypeDefinition[] {
  const sql = activeOnly
    ? 'SELECT * FROM leave_types WHERE isActive = 1 ORDER BY sortOrder ASC, id ASC'
    : 'SELECT * FROM leave_types ORDER BY sortOrder ASC, id ASC';
  const rows = db.prepare(sql).all() as Record<string, unknown>[];
  return rows.map(mapLeaveTypeRow);
}

export function saveLeaveType(input: {
  id?: number;
  code: string;
  nameEn: string;
  nameBn: string;
  defaultQuota: number;
  isPaid: boolean;
  genderRule: LeaveGenderRule;
  allowHalfDay: boolean;
  isActive?: boolean;
  sortOrder?: number;
}): LeaveTypeDefinition {
  const now = new Date().toISOString();
  const code = input.code.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').slice(0, 32);
  if (!code) throw new Error('Valid leave type code is required.');
  const nameEn = input.nameEn.trim().slice(0, 80);
  const nameBn = (input.nameBn.trim() || nameEn).slice(0, 80);
  if (!nameEn) throw new Error('Leave type name is required.');
  const defaultQuota = round2(Math.max(0, Number(input.defaultQuota) || 0));
  const genderRule: LeaveGenderRule = input.genderRule === 'female' || input.genderRule === 'male' ? input.genderRule : 'all';
  const sortOrder = Math.max(0, Math.floor(Number(input.sortOrder) || 10));
  const isActive = input.isActive === false ? 0 : 1;

  if (input.id && input.id > 0) {
    db.prepare(
      `UPDATE leave_types SET
        nameEn = ?, nameBn = ?, defaultQuota = ?, isPaid = ?, genderRule = ?, allowHalfDay = ?, isActive = ?, sortOrder = ?, updatedAt = ?
       WHERE id = ?`
    ).run(nameEn, nameBn, defaultQuota, input.isPaid ? 1 : 0, genderRule, input.allowHalfDay ? 1 : 0, isActive, sortOrder, now, input.id);
    const updated = db.prepare('SELECT * FROM leave_types WHERE id = ?').get(input.id) as Record<string, unknown> | undefined;
    if (!updated) throw new Error('Leave type not found.');
    bumpDataRevision();
    return mapLeaveTypeRow(updated);
  }

  const info = db
    .prepare(
      `INSERT INTO leave_types (
        code, nameEn, nameBn, defaultQuota, isPaid, genderRule, allowHalfDay, isSystem, isActive, sortOrder, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
    )
    .run(code, nameEn, nameBn, defaultQuota, input.isPaid ? 1 : 0, genderRule, input.allowHalfDay ? 1 : 0, isActive, sortOrder, now, now);
  bumpDataRevision();
  const created = db.prepare('SELECT * FROM leave_types WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return mapLeaveTypeRow(created);
}

export function deleteLeaveType(id: number): boolean {
  const row = db.prepare('SELECT id, code, isSystem FROM leave_types WHERE id = ?').get(id) as
    | {id: number; code: string; isSystem: number}
    | undefined;
  if (!row) return false;
  if (row.isSystem) throw new Error('System leave types cannot be deleted.');
  const used = db.prepare('SELECT 1 FROM leave_requests WHERE leaveType = ? LIMIT 1').get(row.code);
  if (used) throw new Error('This leave type is used in existing leave requests and cannot be deleted. Disable it instead.');
  const info = db.prepare('DELETE FROM leave_types WHERE id = ?').run(id);
  if (info.changes > 0) bumpDataRevision();
  return info.changes > 0;
}

export function listLeaveCredits(filter?: {year?: number; employeeId?: string}): LeaveCredit[] {
  const conds: string[] = [];
  const params: Array<string | number> = [];
  if (filter?.year) {
    conds.push('lc.year = ?');
    params.push(filter.year);
  }
  if (filter?.employeeId) {
    conds.push('lc.employeeId = ?');
    params.push(filter.employeeId);
  }
  const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT lc.*, e.name AS employeeName, e.department AS department
       FROM leave_credits lc
       LEFT JOIN employees e ON e.employeeId = lc.employeeId
       ${where}
       ORDER BY lc.id DESC`
    )
    .all(...params) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: Number(r.id),
    employeeId: String(r.employeeId || ''),
    employeeName: r.employeeName ? String(r.employeeName) : undefined,
    department: r.department ? String(r.department) : undefined,
    year: Number(r.year),
    leaveTypeCode: String(r.leaveTypeCode || 'comp_off'),
    days: round2(Number(r.days) || 0),
    reason: String(r.reason || ''),
    grantedBy: String(r.grantedBy || ''),
    sourceRef: String(r.sourceRef || ''),
    createdAt: String(r.createdAt || ''),
  }));
}

export function addLeaveCredit(input: {
  employeeId: string;
  year: number;
  leaveTypeCode: string;
  days: number;
  reason?: string;
  grantedBy?: string;
  sourceRef?: string;
}): LeaveCredit {
  const now = new Date().toISOString();
  const days = round2(Number(input.days) || 0);
  if (!Number.isFinite(days) || days === 0 || Math.abs(days) > 365) {
    throw new Error('Credit adjustment days must be non-zero (within ±365 days).');
  }
  const info = db
    .prepare(
      `INSERT INTO leave_credits (employeeId, year, leaveTypeCode, days, reason, grantedBy, sourceRef, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.employeeId,
      Math.floor(input.year),
      input.leaveTypeCode.trim().toLowerCase() || 'comp_off',
      days,
      String(input.reason || '').trim().slice(0, 200),
      String(input.grantedBy || ''),
      String(input.sourceRef || '').trim().slice(0, 100),
      now
    );
  bumpDataRevision();
  const row = db
    .prepare(
      `SELECT lc.*, e.name AS employeeName, e.department AS department
       FROM leave_credits lc LEFT JOIN employees e ON e.employeeId = lc.employeeId WHERE lc.id = ?`
    )
    .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    year: Number(row.year),
    leaveTypeCode: String(row.leaveTypeCode),
    days: round2(Number(row.days)),
    reason: String(row.reason || ''),
    grantedBy: String(row.grantedBy || ''),
    sourceRef: String(row.sourceRef || ''),
    createdAt: String(row.createdAt || ''),
  };
}

export function addBulkLeaveCredits(inputs: Array<{
  employeeId: string;
  year: number;
  leaveTypeCode: string;
  days: number;
  reason?: string;
  grantedBy?: string;
}>): LeaveCredit[] {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    return [];
  }
  const now = new Date().toISOString();
  const insertStmt = db.prepare(
    `INSERT INTO leave_credits (employeeId, year, leaveTypeCode, days, reason, grantedBy, sourceRef, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, '', ?)`
  );
  const selectStmt = db.prepare(
    `SELECT lc.*, e.name AS employeeName, e.department AS department
     FROM leave_credits lc LEFT JOIN employees e ON e.employeeId = lc.employeeId WHERE lc.id = ?`
  );
  const created: LeaveCredit[] = [];
  db.exec('BEGIN');
  try {
    for (const item of inputs) {
      const days = round2(Number(item.days) || 0);
      if (!Number.isFinite(days) || days === 0 || Math.abs(days) > 365) {
        throw new Error('Credit adjustment days must be non-zero (within ±365 days).');
      }
      const info = insertStmt.run(
        item.employeeId,
        Math.floor(item.year),
        item.leaveTypeCode.trim().toLowerCase() || 'comp_off',
        days,
        String(item.reason || '').trim().slice(0, 200),
        String(item.grantedBy || ''),
        now
      );
      const row = selectStmt.get(Number(info.lastInsertRowid)) as Record<string, unknown>;
      if (row) {
        created.push({
          id: Number(row.id),
          employeeId: String(row.employeeId),
          employeeName: row.employeeName ? String(row.employeeName) : undefined,
          department: row.department ? String(row.department) : undefined,
          year: Number(row.year),
          leaveTypeCode: String(row.leaveTypeCode),
          days: round2(Number(row.days)),
          reason: String(row.reason || ''),
          grantedBy: String(row.grantedBy || ''),
          sourceRef: String(row.sourceRef || ''),
          createdAt: String(row.createdAt || ''),
        });
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  if (created.length > 0) bumpDataRevision();
  return created;
}

export function syncAttendanceCompOffCredit(params: {
  monthKey: string;
  employeeId: string;
  day: number;
  status: AttendanceStatus;
  compOffDays: number;
  isRosterWeeklyOff?: boolean;
  grantedBy?: string;
}): void {
  const {monthKey, employeeId, day, status, compOffDays, isRosterWeeklyOff, grantedBy} = params;
  const sourceRef = `att:${monthKey}:${employeeId}:${day}`;
  const validDays =
    (status === 'W' || status === 'G') && (compOffDays === 0.5 || compOffDays === 1)
      ? compOffDays
      : 0;

  if (validDays <= 0) {
    const info = db.prepare('DELETE FROM leave_credits WHERE sourceRef = ?').run(sourceRef);
    if (info.changes > 0) bumpDataRevision();
    return;
  }

  const year = Math.floor(Number(monthKey.slice(0, 4)));
  const dateStr = `${monthKey}-${String(day).padStart(2, '0')}`;
  const reason =
    status === 'G'
      ? `সরকারি ছুটির ডিউটি (${dateStr})`
      : isRosterWeeklyOff
        ? `রোস্টার সাপ্তাহিক ছুটির ডিউটি (${dateStr})`
        : `সাপ্তাহিক ছুটির ডিউটি (${dateStr})`;
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT id FROM leave_credits WHERE sourceRef = ? LIMIT 1')
    .get(sourceRef) as {id: number} | undefined;

  if (existing) {
    db.prepare(
      `UPDATE leave_credits
       SET year = ?, leaveTypeCode = 'comp_off', days = ?, reason = ?, grantedBy = ?
       WHERE id = ?`
    ).run(year, validDays, reason, String(grantedBy || ''), existing.id);
    bumpDataRevision();
  } else {
    db.prepare(
      `INSERT INTO leave_credits (employeeId, year, leaveTypeCode, days, reason, grantedBy, sourceRef, createdAt)
       VALUES (?, ?, 'comp_off', ?, ?, ?, ?, ?)`
    ).run(employeeId, year, validDays, reason, String(grantedBy || ''), sourceRef, now);
    bumpDataRevision();
  }
}

export function getLeaveCreditById(id: number): LeaveCredit | null {
  const row = db
    .prepare(
      `SELECT lc.*, e.name AS employeeName, e.department AS department
       FROM leave_credits lc LEFT JOIN employees e ON e.employeeId = lc.employeeId WHERE lc.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    year: Number(row.year),
    leaveTypeCode: String(row.leaveTypeCode),
    days: round2(Number(row.days)),
    reason: String(row.reason || ''),
    grantedBy: String(row.grantedBy || ''),
    sourceRef: String(row.sourceRef || ''),
    createdAt: String(row.createdAt || ''),
  };
}

export function deleteLeaveCredit(id: number): boolean {
  const existing = db
    .prepare('SELECT id, sourceRef FROM leave_credits WHERE id = ?')
    .get(id) as {id: number; sourceRef?: string} | undefined;
  if (!existing) return false;
  const sourceRef = String(existing.sourceRef || '');
  const match = /^att:(\d{4}-\d{2}):([^:]+):(\d{1,2})$/.exec(sourceRef);
  if (match) {
    const [, monthKey, employeeId, dayStr] = match;
    const cfg = db
      .prepare('SELECT isLocked FROM month_configs WHERE monthKey = ?')
      .get(monthKey) as {isLocked: number} | undefined;
    if (cfg?.isLocked) {
      throw new Error('Cannot delete attendance-linked credit for a locked month.');
    }
    db.prepare(
      'UPDATE attendance SET compOffDays = 0 WHERE monthKey = ? AND employeeId = ? AND day = ?'
    ).run(monthKey, employeeId, Number(dayStr));
    refreshMonthHashIfUnlocked(monthKey);
  }
  const info = db.prepare('DELETE FROM leave_credits WHERE id = ?').run(id);
  if (info.changes > 0) bumpDataRevision();
  return info.changes > 0;
}

export function previewAnnualLeaveCarryForward(
  sourceYear: number,
  targetYear: number,
  maxCarryDays = 0,
  allowedEmployeeIds?: Set<string>
): {
  sourceYear: number;
  targetYear: number;
  maxCarryDays: number;
  eligibleCount: number;
  alreadyAppliedCount: number;
  totalCarryDays: number;
  items: AnnualLeaveCarryForwardPreviewItem[];
} {
  if (!Number.isInteger(sourceYear) || sourceYear < 2000 || sourceYear > 2100) {
    throw new Error('Invalid source year.');
  }
  if (!Number.isInteger(targetYear) || targetYear <= sourceYear || targetYear > 2100) {
    throw new Error('Target year must be after source year.');
  }
  const cap = Number.isFinite(maxCarryDays) && maxCarryDays > 0 ? round2(maxCarryDays) : 0;
  const activeEmployees = listEmployees().filter(
    (e) => e.status === 'Active' && (!allowedEmployeeIds || allowedEmployeeIds.has(e.employeeId))
  );
  const sourceBalances = computeEmployeeLeaveBalances(sourceYear, activeEmployees);
  const existingRows = db
    .prepare(
      `SELECT employeeId FROM leave_credits
       WHERE year = ? AND leaveTypeCode = 'annual' AND reason LIKE ?`
    )
    .all(targetYear, `Carry-forward from ${sourceYear}%`) as Array<{employeeId: string}>;
  const alreadySet = new Set(existingRows.map((r) => String(r.employeeId)));

  const items: AnnualLeaveCarryForwardPreviewItem[] = [];
  let eligibleCount = 0;
  let alreadyAppliedCount = 0;
  let totalCarryDays = 0;

  for (const bal of sourceBalances) {
    const unused = round2(Math.max(0, bal.annualRemaining));
    if (unused <= 0) continue;
    const carryDays = cap > 0 ? round2(Math.min(unused, cap)) : unused;
    if (carryDays <= 0) continue;
    const alreadyCarriedForward = alreadySet.has(bal.employeeId);
    if (alreadyCarriedForward) {
      alreadyAppliedCount += 1;
    } else {
      eligibleCount += 1;
      totalCarryDays = round2(totalCarryDays + carryDays);
    }
    items.push({
      employeeId: bal.employeeId,
      employeeName: bal.employeeName,
      department: bal.department,
      designation: bal.designation,
      sourceUnusedDays: unused,
      carryDays,
      alreadyCarriedForward,
    });
  }

  return {
    sourceYear,
    targetYear,
    maxCarryDays: cap,
    eligibleCount,
    alreadyAppliedCount,
    totalCarryDays,
    items,
  };
}

export function executeAnnualLeaveCarryForward(input: {
  sourceYear: number;
  targetYear: number;
  maxCarryDays?: number;
  grantedBy?: string;
  allowedEmployeeIds?: Set<string>;
}): {createdCount: number; skippedCount: number; totalDaysCredited: number} {
  const cap = Number.isFinite(input.maxCarryDays) && (input.maxCarryDays || 0) > 0 ? round2(Number(input.maxCarryDays)) : 0;
  const preview = previewAnnualLeaveCarryForward(
    input.sourceYear,
    input.targetYear,
    cap,
    input.allowedEmployeeIds
  );
  const now = new Date().toISOString();
  const actor = String(input.grantedBy || '').slice(0, 80);

  let createdCount = 0;
  let skippedCount = 0;
  let totalDaysCredited = 0;

  const insertStmt = db.prepare(
    `INSERT INTO leave_credits (employeeId, year, leaveTypeCode, days, reason, grantedBy, createdAt)
     VALUES (?, ?, 'annual', ?, ?, ?, ?)`
  );

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const item of preview.items) {
      if (item.alreadyCarriedForward || item.carryDays <= 0) {
        skippedCount += 1;
        continue;
      }
      const reason = `Carry-forward from ${input.sourceYear} (${item.sourceUnusedDays}d unused)`;
      insertStmt.run(item.employeeId, input.targetYear, item.carryDays, reason, actor, now);
      createdCount += 1;
      totalDaysCredited = round2(totalDaysCredited + item.carryDays);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  if (createdCount > 0) bumpDataRevision();
  return {createdCount, skippedCount, totalDaysCredited};
}

// =========================================================================
// RECURRING ALLOWANCES & DEDUCTIONS
// =========================================================================

function mapRecurringItemRow(row: Record<string, unknown>): EmployeeRecurringItem {
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId || ''),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    itemType: row.itemType === 'deduction' ? 'deduction' : 'allowance',
    name: String(row.name || ''),
    calcMode: row.calcMode === 'percent_basic' ? 'percent_basic' : 'fixed',
    amount: round2(Number(row.amount) || 0),
    startMonthKey: String(row.startMonthKey || ''),
    endMonthKey: row.endMonthKey ? String(row.endMonthKey) : null,
    isActive: Boolean(Number(row.isActive)),
    note: String(row.note || ''),
    createdBy: String(row.createdBy || ''),
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function listRecurringItems(employeeId?: string): EmployeeRecurringItem[] {
  const rows = employeeId
    ? (db
        .prepare(
          `SELECT ri.*, e.name AS employeeName, e.department AS department
           FROM employee_recurring_items ri
           LEFT JOIN employees e ON e.employeeId = ri.employeeId
           WHERE ri.employeeId = ?
           ORDER BY ri.isActive DESC, ri.id DESC`
        )
        .all(employeeId) as Record<string, unknown>[])
    : (db
        .prepare(
          `SELECT ri.*, e.name AS employeeName, e.department AS department
           FROM employee_recurring_items ri
           LEFT JOIN employees e ON e.employeeId = ri.employeeId
           ORDER BY ri.isActive DESC, ri.employeeId ASC, ri.id DESC`
        )
        .all() as Record<string, unknown>[]);
  return rows.map(mapRecurringItemRow);
}

export function saveRecurringItem(input: {
  id?: number;
  employeeId: string;
  itemType: RecurringItemType;
  name: string;
  calcMode: RecurringCalcMode;
  amount: number;
  startMonthKey: string;
  endMonthKey?: string | null;
  isActive?: boolean;
  note?: string;
  actorUsername?: string;
}): EmployeeRecurringItem {
  const now = new Date().toISOString();
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new Error('Item name is required.');
  const amount = round2(Math.max(0, Number(input.amount) || 0));
  if (amount <= 0) throw new Error('Amount must be greater than zero.');
  const itemType: RecurringItemType = input.itemType === 'deduction' ? 'deduction' : 'allowance';
  const calcMode: RecurringCalcMode = input.calcMode === 'percent_basic' ? 'percent_basic' : 'fixed';
  const startMonthKey = input.startMonthKey.trim();
  const endMonthKey = input.endMonthKey && input.endMonthKey.trim() ? input.endMonthKey.trim() : null;
  const isActive = input.isActive === false ? 0 : 1;
  const note = String(input.note || '').trim().slice(0, 240);

  if (input.id && input.id > 0) {
    db.prepare(
      `UPDATE employee_recurring_items SET
        itemType = ?, name = ?, calcMode = ?, amount = ?, startMonthKey = ?, endMonthKey = ?, isActive = ?, note = ?, updatedAt = ?
       WHERE id = ?`
    ).run(itemType, name, calcMode, amount, startMonthKey, endMonthKey, isActive, note, now, input.id);
    bumpDataRevision();
    const row = db
      .prepare(
        `SELECT ri.*, e.name AS employeeName, e.department AS department
         FROM employee_recurring_items ri LEFT JOIN employees e ON e.employeeId = ri.employeeId WHERE ri.id = ?`
      )
      .get(input.id) as Record<string, unknown> | undefined;
    if (!row) throw new Error('Recurring item not found.');
    return mapRecurringItemRow(row);
  }

  const info = db
    .prepare(
      `INSERT INTO employee_recurring_items (
        employeeId, itemType, name, calcMode, amount, startMonthKey, endMonthKey, isActive, note, createdBy, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(input.employeeId, itemType, name, calcMode, amount, startMonthKey, endMonthKey, isActive, note, String(input.actorUsername || ''), now, now);
  bumpDataRevision();
  const row = db
    .prepare(
      `SELECT ri.*, e.name AS employeeName, e.department AS department
       FROM employee_recurring_items ri LEFT JOIN employees e ON e.employeeId = ri.employeeId WHERE ri.id = ?`
    )
    .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return mapRecurringItemRow(row);
}

export function getRecurringItemById(id: number): EmployeeRecurringItem | null {
  const row = db
    .prepare(
      `SELECT ri.*, e.name AS employeeName, e.department AS department
       FROM employee_recurring_items ri LEFT JOIN employees e ON e.employeeId = ri.employeeId WHERE ri.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapRecurringItemRow(row) : null;
}

export function deleteRecurringItem(id: number): boolean {
  const info = db.prepare('DELETE FROM employee_recurring_items WHERE id = ?').run(id);
  if (info.changes > 0) bumpDataRevision();
  return info.changes > 0;
}

// =========================================================================
// SALARY ARREARS (AUTO FROM BACKDATED INCREMENTS + MANUAL)
// =========================================================================

function mapArrearRow(row: Record<string, unknown>): SalaryArrear {
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId || ''),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    incrementId: row.incrementId != null ? Number(row.incrementId) : null,
    fromDate: String(row.fromDate || ''),
    toDate: String(row.toDate || ''),
    monthsCount: round2(Number(row.monthsCount) || 0),
    monthlyDiff: round2(Number(row.monthlyDiff) || 0),
    amount: round2(Number(row.amount) || 0),
    targetMonthKey: String(row.targetMonthKey || ''),
    status: row.status === 'posted' ? 'posted' : 'pending',
    note: String(row.note || ''),
    createdBy: String(row.createdBy || ''),
    createdAt: String(row.createdAt || ''),
  };
}

function maybeCreateAutoArrearTx(input: {
  employeeId: string;
  incrementId: number;
  effectiveDate: string;
  monthlyDiff: number;
  actorUsername: string;
}): void {
  if (input.monthlyDiff <= 0) return;
  const parsed = parseYmdDate(input.effectiveDate);
  if (!parsed) return;
  const nowDate = new Date();
  const curYear = nowDate.getFullYear();
  const curMonth = nowDate.getMonth() + 1;
  const curMonthKey = getMonthKey(curYear, curMonth);
  const effMonthKey = getMonthKey(parsed.year, parsed.month);
  if (effMonthKey >= curMonthKey) return; // Not backdated to a previous month

  // Calculate prorated months from effectiveDate through end of previous month
  let totalMonths = 0;
  let y = parsed.year;
  let m = parsed.month;
  while (getMonthKey(y, m) < curMonthKey) {
    const dim = getDaysInMonth(y, m);
    if (y === parsed.year && m === parsed.month && parsed.day > 1) {
      totalMonths += (dim - parsed.day + 1) / dim;
    } else {
      totalMonths += 1;
    }
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  totalMonths = round2(totalMonths);
  if (totalMonths <= 0) return;
  const amount = round2(totalMonths * input.monthlyDiff);
  if (amount <= 0) return;

  const prevMonthEnd = new Date(Date.UTC(curYear, curMonth - 1, 0)).toISOString().slice(0, 10);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO salary_arrears (
      employeeId, incrementId, fromDate, toDate, monthsCount, monthlyDiff, amount, targetMonthKey, status, note, createdBy, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
  ).run(
    input.employeeId,
    input.incrementId,
    input.effectiveDate,
    prevMonthEnd,
    totalMonths,
    input.monthlyDiff,
    amount,
    curMonthKey,
    `Auto-arrear from increment #${input.incrementId} (${input.effectiveDate})`,
    input.actorUsername || 'system',
    now
  );
}

export function listSalaryArrears(filter?: {employeeId?: string; status?: SalaryArrearStatus}): SalaryArrear[] {
  const conds: string[] = [];
  const params: Array<string> = [];
  if (filter?.employeeId) {
    conds.push('sa.employeeId = ?');
    params.push(filter.employeeId);
  }
  if (filter?.status) {
    conds.push('sa.status = ?');
    params.push(filter.status);
  }
  const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT sa.*, e.name AS employeeName, e.department AS department
       FROM salary_arrears sa
       LEFT JOIN employees e ON e.employeeId = sa.employeeId
       ${where}
       ORDER BY CASE sa.status WHEN 'pending' THEN 0 ELSE 1 END, sa.id DESC`
    )
    .all(...params) as Record<string, unknown>[];
  return rows.map(mapArrearRow);
}

export function createSalaryArrear(input: {
  employeeId: string;
  fromDate: string;
  toDate: string;
  monthsCount: number;
  monthlyDiff: number;
  amount: number;
  targetMonthKey: string;
  note?: string;
  createdBy?: string;
}): SalaryArrear {
  const amount = round2(Math.max(0, Number(input.amount) || 0));
  if (amount <= 0) throw new Error('Arrear amount must be greater than zero.');
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO salary_arrears (
        employeeId, incrementId, fromDate, toDate, monthsCount, monthlyDiff, amount, targetMonthKey, status, note, createdBy, createdAt
      ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
    )
    .run(
      input.employeeId,
      input.fromDate,
      input.toDate,
      round2(Math.max(0, Number(input.monthsCount) || 1)),
      round2(Number(input.monthlyDiff) || 0),
      amount,
      input.targetMonthKey,
      String(input.note || '').trim().slice(0, 240),
      String(input.createdBy || ''),
      now
    );
  bumpDataRevision();
  const row = db
    .prepare(
      `SELECT sa.*, e.name AS employeeName, e.department AS department
       FROM salary_arrears sa LEFT JOIN employees e ON e.employeeId = sa.employeeId WHERE sa.id = ?`
    )
    .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return mapArrearRow(row);
}

export function getSalaryArrearById(id: number): SalaryArrear | null {
  const row = db
    .prepare(
      `SELECT sa.*, e.name AS employeeName, e.department AS department
       FROM salary_arrears sa LEFT JOIN employees e ON e.employeeId = sa.employeeId WHERE sa.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapArrearRow(row) : null;
}

export function deleteSalaryArrear(id: number): boolean {
  const existing = db.prepare('SELECT status FROM salary_arrears WHERE id = ?').get(id) as {status?: string} | undefined;
  if (!existing) return false;
  if (existing.status === 'posted') {
    throw new Error('Posted arrears cannot be deleted.');
  }
  const info = db.prepare('DELETE FROM salary_arrears WHERE id = ?').run(id);
  if (info.changes > 0) bumpDataRevision();
  return info.changes > 0;
}

export function postPendingArrearsForMonth(monthKey: string): {postedCount: number; totalAmount: number} {
  const rows = db
    .prepare("SELECT id, amount FROM salary_arrears WHERE status = 'pending' AND targetMonthKey <= ?")
    .all(monthKey) as Array<{id: number; amount: number}>;
  if (rows.length === 0) return {postedCount: 0, totalAmount: 0};
  const totalAmount = round2(rows.reduce((s, r) => s + (Number(r.amount) || 0), 0));
  db.prepare(
    "UPDATE salary_arrears SET status = 'posted', targetMonthKey = ? WHERE status = 'pending' AND targetMonthKey <= ?"
  ).run(monthKey, monthKey);
  bumpDataRevision();
  return {postedCount: rows.length, totalAmount};
}

// =========================================================================
// PROVIDENT FUND (PF) LEDGER
// =========================================================================

function mapPfLedgerRow(row: Record<string, unknown>): PfLedgerEntry {
  const rawSrc = String(row.source || 'payroll');
  const source: PfLedgerSource =
    rawSrc === 'manual' || rawSrc === 'settlement' || rawSrc === 'profit' || rawSrc === 'withdrawal'
      ? rawSrc
      : 'payroll';
  return {
    id: Number(row.id),
    monthKey: String(row.monthKey || ''),
    employeeId: String(row.employeeId || ''),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    employeeShare: round2(Number(row.employeeShare) || 0),
    employerShare: round2(Number(row.employerShare) || 0),
    source,
    note: String(row.note || ''),
    recordedBy: String(row.recordedBy || ''),
    createdAt: String(row.createdAt || ''),
  };
}

export function listPfLedger(filter?: {employeeId?: string; monthKey?: string}): PfLedgerEntry[] {
  const conds: string[] = [];
  const params: Array<string> = [];
  if (filter?.employeeId) {
    conds.push('pf.employeeId = ?');
    params.push(filter.employeeId);
  }
  if (filter?.monthKey) {
    conds.push('pf.monthKey = ?');
    params.push(filter.monthKey);
  }
  const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT pf.*, e.name AS employeeName, e.department AS department
       FROM pf_ledger pf
       LEFT JOIN employees e ON e.employeeId = pf.employeeId
       ${where}
       ORDER BY pf.monthKey DESC, pf.id DESC`
    )
    .all(...params) as Record<string, unknown>[];
  return rows.map(mapPfLedgerRow);
}

export function getEmployeePfBalance(employeeId: string): {
  employeeShare: number;
  employerShare: number;
  totalBalance: number;
} {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(employeeShare), 0) AS empSum, COALESCE(SUM(employerShare), 0) AS erSum
       FROM pf_ledger WHERE employeeId = ?`
    )
    .get(employeeId) as {empSum?: number; erSum?: number};
  const employeeShare = round2(Math.max(0, Number(row?.empSum) || 0));
  const employerShare = round2(Math.max(0, Number(row?.erSum) || 0));
  return {
    employeeShare,
    employerShare,
    totalBalance: round2(employeeShare + employerShare),
  };
}

export function addManualPfEntry(input: {
  monthKey: string;
  employeeId: string;
  employeeShare: number;
  employerShare: number;
  note?: string;
  recordedBy?: string;
}): PfLedgerEntry {
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO pf_ledger (monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt)
       VALUES (?, ?, ?, ?, 'manual', ?, ?, ?)`
    )
    .run(
      input.monthKey,
      input.employeeId,
      round2(Number(input.employeeShare) || 0),
      round2(Number(input.employerShare) || 0),
      String(input.note || '').trim().slice(0, 240),
      String(input.recordedBy || ''),
      now
    );
  bumpDataRevision();
  const row = db
    .prepare(
      `SELECT pf.*, e.name AS employeeName, e.department AS department
       FROM pf_ledger pf LEFT JOIN employees e ON e.employeeId = pf.employeeId WHERE pf.id = ?`
    )
    .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return mapPfLedgerRow(row);
}

export function distributePfProfit(input: {
  monthKey: string;
  totalProfitAmount: number;
  method: 'proportional' | 'equal';
  note?: string;
  recordedBy?: string;
  allowedEmployeeIds?: Set<string> | null;
}): {
  distributedCount: number;
  totalDistributed: number;
  totalEmployeeProfit: number;
  totalEmployerProfit: number;
} {
  const totalProfit = round2(Number(input.totalProfitAmount));
  if (!Number.isFinite(totalProfit) || totalProfit <= 0) {
    throw new Error('Profit / interest amount must be a positive number.');
  }
  const method = input.method === 'equal' ? 'equal' : 'proportional';
  const rows = db
    .prepare(
      `SELECT employeeId, COALESCE(SUM(employeeShare), 0) AS empSum, COALESCE(SUM(employerShare), 0) AS erSum
       FROM pf_ledger
       GROUP BY employeeId`
    )
    .all() as Array<{employeeId: string; empSum: number; erSum: number}>;

  const eligible = rows
    .filter((r) => !input.allowedEmployeeIds || input.allowedEmployeeIds.has(r.employeeId))
    .map((r) => {
      const empBal = Math.max(0, round2(Number(r.empSum) || 0));
      const erBal = Math.max(0, round2(Number(r.erSum) || 0));
      return {
        employeeId: r.employeeId,
        empBal,
        erBal,
        totalBal: round2(empBal + erBal),
      };
    })
    .filter((r) => r.totalBal > 0);

  if (eligible.length === 0) {
    throw new Error('No employees with positive PF balance found to distribute profit.');
  }

  const grandTotalBal = eligible.reduce((sum, r) => sum + r.totalBal, 0);
  const allocations = eligible.map((r) => {
    const shareTotal =
      method === 'equal'
        ? round2(totalProfit / eligible.length)
        : round2((r.totalBal / grandTotalBal) * totalProfit);
    const empRatio = r.totalBal > 0 ? r.empBal / r.totalBal : 0.5;
    const empProfit = round2(shareTotal * empRatio);
    const erProfit = round2(shareTotal - empProfit);
    return {
      employeeId: r.employeeId,
      totalBal: r.totalBal,
      empProfit,
      erProfit,
      shareTotal,
      empRatio,
    };
  });

  // Assign rounding remainder to the largest-balance member so sum matches exact totalProfit
  const allocatedSum = round2(allocations.reduce((s, a) => s + a.shareTotal, 0));
  const diff = round2(totalProfit - allocatedSum);
  if (diff !== 0) {
    let largestIdx = 0;
    for (let i = 1; i < allocations.length; i++) {
      if (allocations[i].totalBal > allocations[largestIdx].totalBal) {
        largestIdx = i;
      }
    }
    const target = allocations[largestIdx];
    target.shareTotal = round2(target.shareTotal + diff);
    target.empProfit = round2(target.shareTotal * target.empRatio);
    target.erProfit = round2(target.shareTotal - target.empProfit);
  }

  const now = new Date().toISOString();
  const baseNote =
    String(input.note || '').trim().slice(0, 200) ||
    `PF profit/interest distribution (${method}) for ${input.monthKey}`;
  const insertStmt = db.prepare(
    `INSERT INTO pf_ledger (monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt)
     VALUES (?, ?, ?, ?, 'profit', ?, ?, ?)`
  );

  let totalEmployeeProfit = 0;
  let totalEmployerProfit = 0;
  let distributedCount = 0;

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const a of allocations) {
      if (a.empProfit === 0 && a.erProfit === 0) continue;
      insertStmt.run(
        input.monthKey,
        a.employeeId,
        a.empProfit,
        a.erProfit,
        baseNote,
        String(input.recordedBy || ''),
        now
      );
      totalEmployeeProfit = round2(totalEmployeeProfit + a.empProfit);
      totalEmployerProfit = round2(totalEmployerProfit + a.erProfit);
      distributedCount += 1;
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  if (distributedCount > 0) bumpDataRevision();
  return {
    distributedCount,
    totalDistributed: round2(totalEmployeeProfit + totalEmployerProfit),
    totalEmployeeProfit,
    totalEmployerProfit,
  };
}

export function recordPfWithdrawal(input: {
  monthKey: string;
  employeeId: string;
  employeeShare: number;
  employerShare: number;
  note?: string;
  recordedBy?: string;
}): PfLedgerEntry {
  const empW = round2(Number(input.employeeShare) || 0);
  const erW = round2(Number(input.employerShare) || 0);
  if (!Number.isFinite(empW) || !Number.isFinite(erW) || empW < 0 || erW < 0 || empW + erW <= 0) {
    throw new Error('Withdrawal amounts must be non-negative and total must be greater than zero.');
  }
  const bal = getEmployeePfBalance(input.employeeId);
  if (empW > bal.employeeShare + 0.005 || erW > bal.employerShare + 0.005) {
    throw new Error(
      `Insufficient PF balance. Available — Employee: ${bal.employeeShare.toFixed(2)}, Employer: ${bal.employerShare.toFixed(2)}.`
    );
  }
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO pf_ledger (monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt)
       VALUES (?, ?, ?, ?, 'withdrawal', ?, ?, ?)`
    )
    .run(
      input.monthKey,
      input.employeeId,
      empW > 0 ? -empW : 0,
      erW > 0 ? -erW : 0,
      String(input.note || '').trim().slice(0, 240) || `PF withdrawal (${input.monthKey})`,
      String(input.recordedBy || ''),
      now
    );
  bumpDataRevision();
  const row = db
    .prepare(
      `SELECT pf.*, e.name AS employeeName, e.department AS department
       FROM pf_ledger pf LEFT JOIN employees e ON e.employeeId = pf.employeeId WHERE pf.id = ?`
    )
    .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return mapPfLedgerRow(row);
}

// =========================================================================
// TDS CHALLANS / TREASURY DEPOSIT TRACKER
// =========================================================================

function mapTdsChallanRow(row: Record<string, unknown>): TdsChallan {
  return {
    id: Number(row.id),
    monthKey: String(row.monthKey || ''),
    challanNumber: String(row.challanNumber || ''),
    depositDate: String(row.depositDate || ''),
    bankName: String(row.bankName || ''),
    branchName: String(row.branchName || ''),
    amount: round2(Math.max(0, Number(row.amount) || 0)),
    employeeCount: Math.max(0, Math.floor(Number(row.employeeCount) || 0)),
    status: String(row.status) === 'pending' ? 'pending' : 'deposited',
    note: String(row.note || ''),
    recordedBy: String(row.recordedBy || ''),
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function listTdsChallans(filter?: {monthKey?: string}): TdsChallan[] {
  if (filter?.monthKey) {
    const rows = db
      .prepare('SELECT * FROM tds_challans WHERE monthKey = ? ORDER BY monthKey DESC, id DESC')
      .all(filter.monthKey) as Record<string, unknown>[];
    return rows.map(mapTdsChallanRow);
  }
  const rows = db
    .prepare('SELECT * FROM tds_challans ORDER BY monthKey DESC, id DESC')
    .all() as Record<string, unknown>[];
  return rows.map(mapTdsChallanRow);
}

export function getTdsChallanById(id: number): TdsChallan | null {
  const row = db
    .prepare('SELECT * FROM tds_challans WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapTdsChallanRow(row) : null;
}

export function saveTdsChallan(input: {
  id?: number | null;
  monthKey: string;
  challanNumber?: string;
  depositDate?: string;
  bankName?: string;
  branchName?: string;
  amount: number;
  employeeCount?: number;
  status: TdsChallanStatus;
  note?: string;
  recordedBy?: string;
}): TdsChallan {
  const amt = round2(Number(input.amount));
  if (!Number.isFinite(amt) || amt < 0) {
    throw new Error('TDS challan amount must be a valid non-negative number.');
  }
  const empCount = Math.max(0, Math.floor(Number(input.employeeCount) || 0));
  const status: TdsChallanStatus = input.status === 'pending' ? 'pending' : 'deposited';
  const challanNumber = String(input.challanNumber || '').trim().slice(0, 80);
  const depositDate = String(input.depositDate || '').trim().slice(0, 20);
  const bankName = String(input.bankName || '').trim().slice(0, 120);
  const branchName = String(input.branchName || '').trim().slice(0, 120);
  const note = String(input.note || '').trim().slice(0, 240);
  const recordedBy = String(input.recordedBy || '').trim().slice(0, 80);
  const now = new Date().toISOString();

  if (input.id && Number.isInteger(input.id) && input.id > 0) {
    const existing = getTdsChallanById(input.id);
    if (!existing) {
      throw new Error('TDS challan record not found.');
    }
    db.prepare(
      `UPDATE tds_challans
       SET monthKey = ?, challanNumber = ?, depositDate = ?, bankName = ?, branchName = ?,
           amount = ?, employeeCount = ?, status = ?, note = ?, recordedBy = ?, updatedAt = ?
       WHERE id = ?`
    ).run(
      input.monthKey,
      challanNumber,
      depositDate,
      bankName,
      branchName,
      amt,
      empCount,
      status,
      note,
      recordedBy || existing.recordedBy,
      now,
      input.id
    );
    bumpDataRevision();
    return getTdsChallanById(input.id)!;
  }

  const info = db
    .prepare(
      `INSERT INTO tds_challans (
        monthKey, challanNumber, depositDate, bankName, branchName, amount, employeeCount, status, note, recordedBy, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.monthKey,
      challanNumber,
      depositDate,
      bankName,
      branchName,
      amt,
      empCount,
      status,
      note,
      recordedBy,
      now,
      now
    );
  bumpDataRevision();
  return getTdsChallanById(Number(info.lastInsertRowid))!;
}

export function deleteTdsChallan(id: number): boolean {
  const info = db.prepare('DELETE FROM tds_challans WHERE id = ?').run(id);
  if (info.changes > 0) bumpDataRevision();
  return info.changes > 0;
}

export function getPfEntryById(id: number): PfLedgerEntry | null {
  const row = db
    .prepare(
      `SELECT pf.*, e.name AS employeeName, e.department AS department
       FROM pf_ledger pf LEFT JOIN employees e ON e.employeeId = pf.employeeId WHERE pf.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapPfLedgerRow(row) : null;
}

export function deletePfEntry(id: number): boolean {
  const existing = db.prepare('SELECT source FROM pf_ledger WHERE id = ?').get(id) as {source?: string} | undefined;
  if (!existing) return false;
  if (existing.source === 'settlement') {
    throw new Error('Settlement PF payout entries cannot be deleted.');
  }
  const info = db.prepare('DELETE FROM pf_ledger WHERE id = ?').run(id);
  if (info.changes > 0) bumpDataRevision();
  return info.changes > 0;
}

export function applyMonthPfContributions(
  monthKey: string,
  actorUsername: string,
  allowedEmployeeIds?: Set<string> | null
): {
  postedCount: number;
  totalEmployeeShare: number;
  totalEmployerShare: number;
} {
  const settings = getSettings();
  if (!settings.pfConfig?.enabled) {
    return {postedCount: 0, totalEmployeeShare: 0, totalEmployerShare: 0};
  }
  const activeEmployees = listEmployees().filter(
    (e) =>
      e.status === 'Active' &&
      e.isPfEnrolled !== false &&
      (!allowedEmployeeIds || allowedEmployeeIds.has(e.employeeId))
  );
  const existingEmpIds = new Set(
    (
      db
        .prepare("SELECT employeeId FROM pf_ledger WHERE monthKey = ? AND source = 'payroll'")
        .all(monthKey) as Array<{employeeId: string}>
    ).map((r) => r.employeeId)
  );
  const now = new Date().toISOString();
  const insertStmt = db.prepare(
    `INSERT INTO pf_ledger (monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt)
     VALUES (?, ?, ?, ?, 'payroll', ?, ?, ?)`
  );
  let postedCount = 0;
  let totalEmployeeShare = 0;
  let totalEmployerShare = 0;
  for (const emp of activeEmployees) {
    if (existingEmpIds.has(emp.employeeId)) continue;
    const gross = calculateGrossSalary(emp);
    const {employeeShare, employerShare} = computeMonthlyPfContribution(emp, settings.pfConfig, gross);
    if (employeeShare <= 0 && employerShare <= 0) continue;
    insertStmt.run(
      monthKey,
      emp.employeeId,
      employeeShare,
      employerShare,
      `Auto PF posting for ${monthKey}`,
      actorUsername || 'system',
      now
    );
    postedCount++;
    totalEmployeeShare = round2(totalEmployeeShare + employeeShare);
    totalEmployerShare = round2(totalEmployerShare + employerShare);
  }
  if (postedCount > 0) bumpDataRevision();
  return {postedCount, totalEmployeeShare, totalEmployerShare};
}

export function rollbackMonthPayrollAdjustmentsTx(monthKey: string): void {
  db.prepare('DELETE FROM monthly_adjustments WHERE monthKey = ?').run(monthKey);
  db.prepare('DELETE FROM salary_disbursements WHERE monthKey = ?').run(monthKey);
  db.prepare("DELETE FROM pf_ledger WHERE monthKey = ? AND source = 'payroll'").run(monthKey);
  db.prepare("UPDATE salary_arrears SET status = 'pending' WHERE targetMonthKey = ? AND status = 'posted'").run(monthKey);
  const affectedLoans = db
    .prepare("SELECT DISTINCT loanId FROM loan_repayments WHERE monthKey = ? AND source = 'payroll'")
    .all(monthKey) as Array<{loanId: number}>;
  db.prepare("DELETE FROM loan_repayments WHERE monthKey = ? AND source = 'payroll'").run(monthKey);
  for (const row of affectedLoans) {
    recalculateLoanPaidAmountTx(row.loanId);
  }
}

// ===== Employee Documents (Confined Disk Store + SQLite Metadata) =====
export const EMPLOYEE_DOCS_DIR = path.resolve(DATA_DIR, 'employee-documents');

export function resolveConfinedDocumentPath(storedFilename: string): string | null {
  const safeBase = path.basename(String(storedFilename || '').trim());
  if (!safeBase || safeBase !== storedFilename || !/^[a-zA-Z0-9._-]+$/.test(safeBase)) {
    return null;
  }
  const baseDir = path.resolve(EMPLOYEE_DOCS_DIR);
  const resolved = path.resolve(baseDir, safeBase);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

export interface StoredEmployeeDocumentRow {
  id: number;
  employeeId: string;
  docType: string;
  title: string;
  originalFilename: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  uploadedAt: string;
}

export function listEmployeeDocuments(employeeId: string): Array<Omit<StoredEmployeeDocumentRow, 'storedFilename'>> {
  const rows = db
    .prepare(
      `SELECT id, employeeId, docType, title, originalFilename, mimeType, sizeBytes, uploadedBy, uploadedAt
       FROM employee_documents
       WHERE employeeId = ?
       ORDER BY id DESC`
    )
    .all(employeeId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    employeeId: String(r.employeeId),
    docType: String(r.docType || 'other'),
    title: String(r.title || ''),
    originalFilename: String(r.originalFilename || ''),
    mimeType: String(r.mimeType || 'application/octet-stream'),
    sizeBytes: Number(r.sizeBytes) || 0,
    uploadedBy: String(r.uploadedBy || ''),
    uploadedAt: String(r.uploadedAt || ''),
  }));
}

export function listEmployeeDocumentSummary(): Array<{
  employeeId: string;
  totalCount: number;
  docTypes: string[];
}> {
  const rows = db
    .prepare(
      `SELECT employeeId, COUNT(*) AS totalCount, GROUP_CONCAT(DISTINCT docType) AS docTypesCsv
       FROM employee_documents
       GROUP BY employeeId`
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    employeeId: String(r.employeeId),
    totalCount: Number(r.totalCount) || 0,
    docTypes: String(r.docTypesCsv || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  }));
}

export function getEmployeeDocumentById(id: number): StoredEmployeeDocumentRow | null {
  const r = db
    .prepare('SELECT * FROM employee_documents WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: Number(r.id),
    employeeId: String(r.employeeId),
    docType: String(r.docType || 'other'),
    title: String(r.title || ''),
    originalFilename: String(r.originalFilename || ''),
    storedFilename: String(r.storedFilename || ''),
    mimeType: String(r.mimeType || 'application/octet-stream'),
    sizeBytes: Number(r.sizeBytes) || 0,
    uploadedBy: String(r.uploadedBy || ''),
    uploadedAt: String(r.uploadedAt || ''),
  };
}

export function saveEmployeeDocument(input: {
  employeeId: string;
  docType: string;
  title: string;
  originalFilename: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
}): Omit<StoredEmployeeDocumentRow, 'storedFilename'> {
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO employee_documents (
        employeeId, docType, title, originalFilename, storedFilename, mimeType, sizeBytes, uploadedBy, uploadedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.employeeId,
      input.docType,
      input.title,
      input.originalFilename,
      input.storedFilename,
      input.mimeType,
      input.sizeBytes,
      input.uploadedBy,
      now
    );
  bumpDataRevision();
  return {
    id: Number(info.lastInsertRowid),
    employeeId: input.employeeId,
    docType: input.docType,
    title: input.title,
    originalFilename: input.originalFilename,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    uploadedBy: input.uploadedBy,
    uploadedAt: now,
  };
}

export function deleteEmployeeDocument(id: number): StoredEmployeeDocumentRow | null {
  const existing = getEmployeeDocumentById(id);
  if (!existing) return null;
  db.prepare('DELETE FROM employee_documents WHERE id = ?').run(id);
  const resolved = resolveConfinedDocumentPath(existing.storedFilename);
  if (resolved && fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // ignore filesystem unlink errors
    }
  }
  bumpDataRevision();
  return existing;
}

// =========================================================================
// FROZEN MONTHLY PAYROLL SNAPSHOTS
// =========================================================================

export function clearMonthPayrollSnapshots(monthKey: string): void {
  db.prepare('DELETE FROM monthly_payroll_snapshots WHERE monthKey = ?').run(monthKey);
}

export function freezeMonthPayrollSnapshots(
  monthKey: string,
  actorUsername = 'system',
  useExistingTransaction = false
): number {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) throw new Error(`Invalid monthKey: ${monthKey}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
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
  const adjByEmp = new Map<string, MonthlyAdjustment>();
  for (const a of monthAdj) adjByEmp.set(a.employeeId, a);
  const activityEmpIds = new Set<string>([
    ...attByEmp.keys(),
    ...adjByEmp.keys(),
    ...monthDisb.map((d) => d.employeeId),
    ...monthLoanDedMap.keys(),
  ]);

  const includedEmployees = allEmployees.filter(
    (e) => e.status === 'Active' || activityEmpIds.has(e.employeeId)
  );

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
    includedEmployees.forEach((emp, idx) => {
      const recTotals = computeRecurringTotalsForMonth(allRec, emp, monthKey);
      const empArrears = allArrears.filter(
        (a) =>
          a.employeeId === emp.employeeId &&
          ((a.status === 'pending' && a.targetMonthKey <= monthKey) ||
            (a.status === 'posted' && a.targetMonthKey === monthKey))
      );
      const arrearAmount = round2(empArrears.reduce((s, a) => s + a.amount, 0));
      const calc = calculateEmployeeSalary(
        idx + 1,
        emp,
        cfg,
        attByEmp.get(emp.employeeId) || [],
        adjByEmp.get(emp.employeeId),
        {
          rosterEntries: monthRoster,
          shifts,
          loanDeduction: monthLoanDedMap.get(emp.employeeId) || 0,
          recurringAllowance: recTotals.recurringAllowance,
          recurringDeduction: recTotals.recurringDeduction,
          arrearAmount,
          taxConfig: appSettings.taxConfig,
          pfConfig: appSettings.pfConfig,
          latePolicyConfig: appSettings.latePolicyConfig,
        }
      );
      upsertStmt.run(monthKey, emp.employeeId, JSON.stringify(calc), now, actor);
    });
    if (!useExistingTransaction) db.exec('COMMIT;');
  } catch (err) {
    if (!useExistingTransaction) db.exec('ROLLBACK;');
    throw err;
  }

  return includedEmployees.length;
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





