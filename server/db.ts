import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {backup, DatabaseSync} from 'node:sqlite';
import {
  calculateEmployeeRosterNightSummary,
  getDaysInMonth,
  getMonthKey,
  normalizeStaffCategory,
  normalizeTimeHHMM,
  resolveEmployeeDayRoster,
  formatStructuredBankSummary,
  parseLegacyBankInfo,
  round2,
  DEFAULT_ROLE_PERMISSIONS,
  EMPTY_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  type AppSettings,
  type AttendanceRecord,
  type AttendanceStatus,
  type CompanyPaymentAccount,
  type Department,
  type Designation,
  type DisbursementStatus,
  type Employee,
  type LoginEventType,
  type LoginHistoryEntry,
  type MonthConfig,
  type MonthlyAdjustment,
  type PaymentMethodCategory,
  type PaymentMethodDefinition,
  type PermissionLevel,
  type PermissionModule,
  type RoleDefinition,
  type RolePermissions,
  type RosterEntry,
  type SalaryDisbursement,
  type SalaryGrade,
  type ShiftColorKey,
  type ShiftDefinition,
  type UserRole,
  type AuthUser,
  type UserSessionInfo,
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
}

function ensureMonthConfigColumns(): void {
  const columns = db.prepare('PRAGMA table_info(month_configs)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('defaultAttendanceBonus')) {
    db.exec('ALTER TABLE month_configs ADD COLUMN defaultAttendanceBonus REAL NOT NULL DEFAULT 1000');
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

ensureEmployeeColumns();
ensureMonthConfigColumns();
ensureAdjustmentColumns();
ensureShiftColumns();
ensureAttendanceColumns();
ensureThreeCategoryConstraints();
ensureUsersAndRolesSchema();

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
      `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
         status = excluded.status,
         regularOtHours = excluded.regularOtHours,
         holidayOtHours = excluded.holidayOtHours`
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
};

export function normalizeIdleTimeoutMinutes(value: unknown): number {
  const num = Number(value);
  if (num === 0 || num === 5 || num === 10 || num === 15 || num === 30 || num === 60) {
    return num;
  }
  return 15;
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
}

export function computeMonthDataHash(monthKey: string): string {
  const cfg = db
    .prepare(
      'SELECT monthKey, year, month, weeklyHolidays, regularOtRate, holidayOtRate, holidayOtMode, holidayOtMultiplier, payableDaysMode, customPayableDays, attendanceDeductionEnabled, deductionBasis, otFormulaMode FROM month_configs WHERE monthKey = ?'
    )
    .get(monthKey);
  const att = db
    .prepare(
      "SELECT employeeId, day, status, regularOtHours, holidayOtHours, COALESCE(inTime, '') as inTime, COALESCE(outTime, '') as outTime, COALESCE(lateMinutes, 0) as lateMinutes FROM attendance WHERE monthKey = ? ORDER BY employeeId, day"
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

  db.exec('BEGIN');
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
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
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
        COALESCE(lateMinutes, 0) as lateMinutes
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
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN');
  try {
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
      db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('employees', 'departments', 'designations', 'salary_grades', 'shifts', 'payment_methods', 'company_payment_accounts', 'salary_disbursements', 'attendance', 'monthly_adjustments', 'roster_entries', 'audit_logs')").run();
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

  ensureDepartmentsInitialized();
  ensureDesignationsInitialized();
  ensureSalaryGradesInitialized();
  ensureShiftsInitialized();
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

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN');
  try {
    if (clearAttendance) {
      if (scopedMonthKey) {
        db.prepare('DELETE FROM attendance WHERE monthKey = ?').run(scopedMonthKey);
        db.prepare('DELETE FROM roster_entries WHERE monthKey = ?').run(scopedMonthKey);
      } else {
        db.prepare('DELETE FROM attendance').run();
        db.prepare('DELETE FROM roster_entries').run();
      }
      clearedSections.push('Attendance & Rosters');
    }

    if (clearAdjustments) {
      if (scopedMonthKey) {
        db.prepare('DELETE FROM monthly_adjustments WHERE monthKey = ?').run(scopedMonthKey);
        db.prepare('DELETE FROM salary_disbursements WHERE monthKey = ?').run(scopedMonthKey);
      } else {
        db.prepare('DELETE FROM monthly_adjustments').run();
        db.prepare('DELETE FROM salary_disbursements').run();
      }
      clearedSections.push('OT, Bonus, Disbursements & Deductions');
    }

    if (clearEmployees) {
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
      if (clearAdjustments) seqTargets.push('monthly_adjustments', 'salary_disbursements');
      if (clearEmployees) seqTargets.push('employees', 'salary_disbursements');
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
  if (Array.isArray(allowedEmployeeIds)) {
    if (allowedEmployeeIds.length === 0) {
      return {deletedCount: 0};
    }
    const placeholders = allowedEmployeeIds.map(() => '?').join(', ');
    const result = db
      .prepare(`DELETE FROM attendance WHERE monthKey = ? AND day >= ? AND employeeId IN (${placeholders})`)
      .run(monthKey, fromDay, ...allowedEmployeeIds);
    deletedCount = Number(result.changes);
  } else {
    const result = db
      .prepare('DELETE FROM attendance WHERE monthKey = ? AND day >= ?')
      .run(monthKey, fromDay);
    deletedCount = Number(result.changes);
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
  return { deletedCount };
}

const VALID_PERMISSION_MODULES: PermissionModule[] = [
  'dashboard',
  'employees',
  'attendance',
  'overtime',
  'bonus',
  'payroll',
  'reports',
  'organization',
  'system',
];

export function normalizeRolePermissions(
  raw: unknown,
  fallback: RolePermissions = EMPTY_PERMISSIONS
): RolePermissions {
  const source =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : ({} as Record<string, unknown>);
  const out: RolePermissions = {...fallback};
  for (const mod of VALID_PERMISSION_MODULES) {
    const val = source[mod];
    if (val === 'none' || val === 'view' || val === 'manage') {
      out[mod] = mod === 'dashboard' && val === 'manage' ? 'view' : val;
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
}

export function listLoginHistory(limit = 150): LoginHistoryEntry[] {
  const safeLimit = Math.min(300, Math.max(1, limit));
  const rows = db
    .prepare(
      `SELECT id, userId, username, eventType, details, ipAddress, userAgent, createdAt
       FROM login_history
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(safeLimit) as unknown as Record<string, unknown>[];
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

export function listSecurityAuditLogs(limit = 150): Array<{
  id: number;
  monthKey: string;
  action: string;
  details: string;
  actorUsername: string;
  targetUsername: string;
  createdAt: string;
}> {
  const safeLimit = Math.min(300, Math.max(1, limit));
  const rows = db
    .prepare(
      `SELECT id, monthKey, action, details, COALESCE(actorUsername, '') AS actorUsername,
              COALESCE(targetUsername, '') AS targetUsername, createdAt
       FROM audit_logs
       WHERE action LIKE 'USER_%' OR action LIKE 'ROLE_%' OR action LIKE 'AUTH_%' OR action LIKE 'SESSION_%'
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(safeLimit) as unknown as Record<string, unknown>[];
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

export async function exportDatabaseSnapshotBuffer(): Promise<Buffer> {
  const tempPath = path.join(os.tmpdir(), `payroll-bak-${crypto.randomUUID()}.db`);
  try {
    await backup(db, tempPath);
    return await fs.promises.readFile(tempPath);
  } finally {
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
      customRoles: safeReadOptionalTable('roles', 'SELECT * FROM roles WHERE isSystem = 0 ORDER BY id ASC'),
      auditLogs: safeReadOptionalTable(
        'audit_logs',
        `SELECT monthKey, action, details, actorUsername, targetUsername, createdAt
         FROM audit_logs
         WHERE action NOT LIKE 'USER_%' AND action NOT LIKE 'ROLE_%' AND action NOT LIKE 'AUTH_%' AND action NOT LIKE 'SESSION_%'
         ORDER BY id ASC LIMIT 250`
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
      customRoles = [],
      auditLogs = [],
    } = payload;

    const now = new Date().toISOString();
    let restoredEmployees = 0;
    const touchedMonthKeys = new Set<string>();

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      const validEmployeeIds = new Set<string>();

      if (mode === 'replace') {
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
            "DELETE FROM sqlite_sequence WHERE name IN ('employees', 'departments', 'designations', 'salary_grades', 'shifts', 'payment_methods', 'company_payment_accounts', 'salary_disbursements', 'attendance', 'monthly_adjustments', 'roster_entries')"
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
        isNightAllowanceEligible, isAttendanceBonusEligible, attendanceBonusAmount, status,
        photo, dob, gender, bloodGroup, emergencyContactName, emergencyContactMobile,
        emergencyContactRelation, nomineeName, nomineeRelation, nomineeMobile, nomineeNid,
        education, experienceDetails, punchCardId, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
        monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
        status = excluded.status,
        regularOtHours = excluded.regularOtHours,
        holidayOtHours = excluded.holidayOtHours,
        inTime = excluded.inTime,
        outTime = excluded.outTime,
        lateMinutes = excluded.lateMinutes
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
      upsertAttStmt.run(
        mk,
        empId,
        day,
        st,
        st === 'A' ? 0 : Math.max(0, Number(a.regularOtHours) || 0),
        st === 'A' ? 0 : Math.max(0, Number(a.holidayOtHours) || 0),
        restInTime,
        restOutTime,
        restLate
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



