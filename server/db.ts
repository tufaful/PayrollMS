import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {
  calculateEmployeeRosterNightSummary,
  getDefaultStatusForDay,
  getDaysInMonth,
  getMonthKey,
  normalizeStaffCategory,
  resolveEmployeeDayRoster,
  round2,
  DEFAULT_ROLE_PERMISSIONS,
  EMPTY_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  type AppSettings,
  type AttendanceRecord,
  type Department,
  type Designation,
  type Employee,
  type LoginEventType,
  type LoginHistoryEntry,
  type MonthConfig,
  type MonthlyAdjustment,
  type PermissionLevel,
  type PermissionModule,
  type RoleDefinition,
  type RolePermissions,
  type RosterEntry,
  type SalaryGrade,
  type ShiftColorKey,
  type ShiftDefinition,
  type UserRole,
  type AuthUser,
  type UserSessionInfo,
} from '../src/shared/payrollEngine.ts';
import {DEMO_EMPLOYEE_SEEDS, type DemoEmployeeSeed} from './demoEmployeesSeed.ts';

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
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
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
  factoryName: 'Padma Apparels Ltd.',
  factoryAddress: 'Plot-42, Ashulia Industrial Area, Savar, Dhaka-1341',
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
};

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
      const merged = {...DEFAULT_SETTINGS, ...parsed, language: 'en' as const};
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

function insertDemoEmployeesBatch(
  targetEmployees: DemoEmployeeSeed[],
  now: string
): DemoEmployeeSeed[] {
  if (targetEmployees.length === 0) return [];

  const existingIds = new Set(
    (db.prepare('SELECT employeeId FROM employees').all() as {employeeId: string}[]).map(
      (r) => r.employeeId
    )
  );

  const shifts = listShifts();
  const shiftIdByCode = new Map<string, number>();
  for (const s of shifts) shiftIdByCode.set(s.code, s.id);

  const grades = listSalaryGrades();
  const gradeIdByCatAndName = new Map<string, number>();
  for (const g of grades) gradeIdByCatAndName.set(`${g.category}__${g.gradeName}`, g.id);

  const insertEmp = db.prepare(`
    INSERT OR IGNORE INTO employees (
      employeeId, name, guardianName, mobile, nidNumber, presentAddress, permanentAddress,
      staffCategory, salaryGradeId, defaultShiftId, defaultOffDays,
      department, designation, section, joiningDate, basicSalary, houseRent,
      medicalAllowance, transportAllowance, otherAllowance, bankInfo, status,
      photo, dob, gender, bloodGroup,
      emergencyContactName, emergencyContactMobile, emergencyContactRelation,
      nomineeName, nomineeRelation, nomineeMobile, nomineeNid,
      education, experienceDetails, punchCardId,
      isNightAllowanceEligible, isAttendanceBonusEligible, attendanceBonusAmount,
      createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const inserted: DemoEmployeeSeed[] = [];
  for (const emp of targetEmployees) {
    if (existingIds.has(emp.employeeId)) continue;
    const shiftId = shiftIdByCode.get(emp.shiftCode) ?? null;
    const gradeId = gradeIdByCatAndName.get(`${emp.staffCategory}__${emp.gradeNameMatch}`) ?? null;
    const info = insertEmp.run(
      emp.employeeId,
      emp.name,
      emp.guardianName,
      emp.mobile,
      emp.nidNumber,
      emp.presentAddress,
      emp.permanentAddress,
      emp.staffCategory,
      gradeId,
      shiftId,
      JSON.stringify(emp.defaultOffDays || [5]),
      emp.department,
      emp.designation,
      emp.section,
      emp.joiningDate,
      emp.basicSalary,
      emp.houseRent,
      emp.medicalAllowance,
      emp.transportAllowance,
      emp.otherAllowance,
      emp.bankInfo,
      emp.status,
      emp.photo || '',
      emp.dob || '',
      emp.gender || '',
      emp.bloodGroup || '',
      emp.emergencyContactName || '',
      emp.emergencyContactMobile || '',
      emp.emergencyContactRelation || '',
      emp.nomineeName || '',
      emp.nomineeRelation || '',
      emp.nomineeMobile || '',
      emp.nomineeNid || '',
      emp.education || '',
      emp.experienceDetails || '',
      emp.punchCardId || '',
      emp.isNightAllowanceEligible === false ? 0 : 1,
      emp.isAttendanceBonusEligible === false ? 0 : 1,
      emp.attendanceBonusAmount ?? null,
      now,
      now
    );
    if (Number(info.changes) > 0) {
      inserted.push(emp);
    }
  }
  return inserted;
}

function seedDemoAttendanceAndAdjustmentsForEmployees(
  employeesToSeed: DemoEmployeeSeed[],
  curYear: number,
  curMonth: number,
  now: string
): void {
  if (employeesToSeed.length === 0) return;

  const monthKey = getMonthKey(curYear, curMonth);
  const cfg = getOrCreateMonthConfig(curYear, curMonth);
  if (cfg.isLocked) return;

  const totalDays = getDaysInMonth(curYear, curMonth);
  const today = new Date();
  const isCurrentOrPastMonth =
    curYear < today.getFullYear() ||
    (curYear === today.getFullYear() && curMonth <= today.getMonth() + 1);
  const maxSeedDay =
    curYear === today.getFullYear() && curMonth === today.getMonth() + 1
      ? Math.min(today.getDate(), totalDays)
      : isCurrentOrPastMonth
        ? totalDays
        : 0;

  const shifts = listShifts();
  const shiftByCode = new Map<string, ShiftDefinition>();
  for (const s of shifts) shiftByCode.set(s.code, s);

  const insertAtt = db.prepare(`
    INSERT OR IGNORE INTO attendance (
      monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertAdj = db.prepare(`
    INSERT OR IGNORE INTO monthly_adjustments (
      monthKey, employeeId, extraRegularOtHours, extraHolidayOtHours,
      attendanceBonus, festivalBonus, productionBonus, nightAllowance,
      otherBonus, otherDeduction, deductionNote, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (let i = 0; i < employeesToSeed.length; i++) {
    const emp = employeesToSeed[i];
    const empNum = Number.parseInt(emp.employeeId.replace(/\D/g, ''), 10) || i + 1001;
    const idx = empNum - 1001;
    const empShift = shiftByCode.get(emp.shiftCode);
    const isOfficer = emp.staffCategory === 'officer';

    let hasAbsentOrLeave = false;
    let hasLate = false;
    let presentNightDays = 0;

    for (let d = 1; d <= maxSeedDay; d++) {
      let status = getDefaultStatusForDay(curYear, curMonth, d, cfg.weeklyHolidays);
      let regularOt = 0;
      let holidayOt = 0;
      let inTime = '';
      let outTime = '';
      let lateMinutes = 0;

      if (status !== 'W') {
        if (!isOfficer && idx % 9 === 3 && (d === 9 || d === 16)) {
          status = 'A';
          hasAbsentOrLeave = true;
        } else if (!isOfficer && idx % 11 === 6 && d === 12) {
          status = 'H';
          inTime = empShift?.startTime || '14:00';
          outTime = '18:00';
        } else if (!isOfficer && idx % 13 === 1 && d === 20) {
          status = 'L';
          hasAbsentOrLeave = true;
        } else if (d === 16 && curMonth === 12) {
          status = 'G';
          if (!isOfficer && idx % 3 === 0) {
            holidayOt = 4;
            inTime = '08:00';
            outTime = '12:00';
          }
        } else {
          if (!isOfficer && d <= 24 && idx % 5 !== 0) {
            regularOt = emp.staffCategory === 'staff' ? ((idx + d) % 4 === 0 ? 1 : 0) : (idx + d) % 3 === 0 ? 2 : 1.5;
          }
          if (empShift) {
            if (emp.shiftCode === 'N') {
              const isLateToday = !isOfficer && idx % 7 === 4 && d === 5;
              inTime = isLateToday ? '22:25' : '21:56';
              lateMinutes = isLateToday ? 25 : 0;
              outTime = regularOt === 2 ? '08:00' : regularOt === 1.5 ? '07:30' : regularOt === 1 ? '07:00' : '06:00';
              presentNightDays++;
            } else if (emp.shiftCode === 'E') {
              const isLateToday = !isOfficer && idx % 8 === 6 && d === 7;
              inTime = isLateToday ? '14:20' : '13:57';
              lateMinutes = isLateToday ? 20 : 0;
              outTime = regularOt === 2 ? '00:00' : regularOt === 1.5 ? '23:30' : regularOt === 1 ? '23:00' : '22:00';
            } else {
              const isLateToday = !isOfficer && idx % 10 === 2 && (d === 4 || d === 11);
              inTime = isLateToday ? '08:22' : '07:55';
              lateMinutes = isLateToday ? 22 : 0;
              outTime = regularOt === 2 ? '19:00' : regularOt === 1.5 ? '18:30' : regularOt === 1 ? '18:00' : '17:00';
            }
            if (lateMinutes > 0) hasLate = true;
          }
        }
      } else {
        if (emp.staffCategory === 'worker' && (idx % 6 === 0 || idx % 6 === 4) && d < 15) {
          holidayOt = 4;
          inTime = '08:00';
          outTime = '12:00';
        }
      }

      insertAtt.run(
        monthKey,
        emp.employeeId,
        d,
        status,
        regularOt,
        holidayOt,
        inTime,
        outTime,
        lateMinutes
      );
    }

    const attBonus =
      emp.isAttendanceBonusEligible !== false && !hasAbsentOrLeave && !hasLate
        ? cfg.defaultAttendanceBonus || 1000
        : 0;
    const prodBonus =
      emp.staffCategory === 'worker' && (idx % 7 === 0 || idx % 7 === 2)
        ? idx % 2 === 0
          ? 600
          : 400
        : 0;
    const nightAllow =
      emp.isNightAllowanceEligible !== false && emp.shiftCode === 'N' && presentNightDays > 0
        ? presentNightDays * (empShift?.nightAllowanceRate || 100)
        : 0;
    const otherDed = !isOfficer && idx % 12 === 3 ? 300 : 0;
    const dedNote = otherDed > 0 ? 'Advance Adjustment' : '';

    insertAdj.run(
      monthKey,
      emp.employeeId,
      0,
      0,
      attBonus,
      0,
      prodBonus,
      nightAllow,
      0,
      otherDed,
      dedNote,
      now
    );
  }

  refreshMonthHashIfUnlocked(monthKey);
}

function ensureDemoEmployeesUpdatedToRecruitmentV2(): void {
  const alreadyUpdated = db
    .prepare("SELECT value FROM meta WHERE key = 'demo_employees_recruitment_v2'")
    .get();
  if (alreadyUpdated) return;

  const shifts = listShifts();
  const shiftIdByCode = new Map<string, number>();
  for (const s of shifts) shiftIdByCode.set(s.code, s.id);

  const grades = listSalaryGrades();
  const gradeIdByCatAndName = new Map<string, number>();
  for (const g of grades) gradeIdByCatAndName.set(`${g.category}__${g.gradeName}`, g.id);

  const now = new Date().toISOString();
  const updateStmt = db.prepare(`
    UPDATE employees SET
      photo = COALESCE(NULLIF(TRIM(photo), ''), ?),
      dob = COALESCE(NULLIF(TRIM(dob), ''), ?),
      gender = COALESCE(NULLIF(TRIM(gender), ''), ?),
      bloodGroup = COALESCE(NULLIF(TRIM(bloodGroup), ''), ?),
      nidNumber = COALESCE(NULLIF(TRIM(nidNumber), ''), ?),
      presentAddress = COALESCE(NULLIF(TRIM(presentAddress), ''), ?),
      permanentAddress = COALESCE(NULLIF(TRIM(permanentAddress), ''), ?),
      emergencyContactName = COALESCE(NULLIF(TRIM(emergencyContactName), ''), ?),
      emergencyContactMobile = COALESCE(NULLIF(TRIM(emergencyContactMobile), ''), ?),
      emergencyContactRelation = COALESCE(NULLIF(TRIM(emergencyContactRelation), ''), ?),
      nomineeName = COALESCE(NULLIF(TRIM(nomineeName), ''), ?),
      nomineeRelation = COALESCE(NULLIF(TRIM(nomineeRelation), ''), ?),
      nomineeMobile = COALESCE(NULLIF(TRIM(nomineeMobile), ''), ?),
      nomineeNid = COALESCE(NULLIF(TRIM(nomineeNid), ''), ?),
      education = COALESCE(NULLIF(TRIM(education), ''), ?),
      experienceDetails = COALESCE(NULLIF(TRIM(experienceDetails), ''), ?),
      punchCardId = CASE WHEN TRIM(COALESCE(punchCardId, '')) IN ('', 'P-1001', 'PC-1001') THEN ? ELSE punchCardId END,
      defaultShiftId = COALESCE(defaultShiftId, ?),
      defaultOffDays = CASE WHEN defaultOffDays IS NULL OR TRIM(defaultOffDays) IN ('', '[]') THEN ? ELSE defaultOffDays END,
      salaryGradeId = COALESCE(salaryGradeId, ?),
      updatedAt = ?
    WHERE employeeId = ?
  `);

  db.exec('BEGIN');
  try {
    for (const demo of DEMO_EMPLOYEE_SEEDS) {
      const shiftId = shiftIdByCode.get(demo.shiftCode) ?? null;
      const gradeId = gradeIdByCatAndName.get(`${demo.staffCategory}__${demo.gradeNameMatch}`) ?? null;
      updateStmt.run(
        demo.photo || '',
        demo.dob || '',
        demo.gender || '',
        demo.bloodGroup || '',
        demo.nidNumber || '',
        demo.presentAddress || '',
        demo.permanentAddress || '',
        demo.emergencyContactName || '',
        demo.emergencyContactMobile || '',
        demo.emergencyContactRelation || '',
        demo.nomineeName || '',
        demo.nomineeRelation || '',
        demo.nomineeMobile || '',
        demo.nomineeNid || '',
        demo.education || '',
        demo.experienceDetails || '',
        demo.punchCardId || '',
        shiftId,
        JSON.stringify(demo.defaultOffDays || [5]),
        gradeId,
        now,
        demo.employeeId
      );
    }
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('demo_employees_recruitment_v2', '1')"
    ).run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function ensureFivePerDeptDemoSeededV3(): void {
  const alreadyMigrated = db
    .prepare("SELECT value FROM meta WHERE key = 'demo_employees_5_per_dept_v3'")
    .get();
  if (alreadyMigrated) return;

  const existingCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM employees').get() as {cnt: number}
  ).cnt;
  // Fresh empty DBs will be populated cleanly by seedInitialDataIfNeeded right below
  if (existingCount === 0) return;

  const now = new Date().toISOString();
  const today = new Date();
  const curYear = today.getFullYear();
  const curMonth = today.getMonth() + 1;
  const monthKey = getMonthKey(curYear, curMonth);

  db.exec('BEGIN');
  try {
    const inserted = insertDemoEmployeesBatch(DEMO_EMPLOYEE_SEEDS, now);
    if (inserted.length > 0) {
      seedDemoAttendanceAndAdjustmentsForEmployees(inserted, curYear, curMonth, now);
      addAuditLog(
        monthKey,
        'DEMO_SEED_5_PER_DEPT',
        `Added ${inserted.length} demo employees across 9 departments with current month attendance`
      );
    }
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('demo_employees_5_per_dept_v3', '1')"
    ).run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  ensureDepartmentsInitialized();
  ensureDesignationsInitialized();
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

    // 5. Demo Employee fields (for seeded demo employees still containing Bengali strings)
    const updateDemoEmp = db.prepare(`
      UPDATE employees SET
        name = ?,
        guardianName = ?,
        presentAddress = ?,
        permanentAddress = ?,
        emergencyContactName = ?,
        emergencyContactRelation = ?,
        nomineeName = ?,
        nomineeRelation = ?,
        education = ?,
        experienceDetails = ?,
        department = ?,
        designation = ?,
        updatedAt = ?
      WHERE employeeId = ?
    `);
    const empRowStmt = db.prepare('SELECT name, guardianName, presentAddress FROM employees WHERE employeeId = ?');
    for (const demo of DEMO_EMPLOYEE_SEEDS) {
      const existing = empRowStmt.get(demo.employeeId) as
        | {name: string; guardianName: string; presentAddress: string}
        | undefined;
      if (
        existing &&
        (/[\u0980-\u09FF]/.test(existing.name) ||
          /[\u0980-\u09FF]/.test(existing.guardianName) ||
          /[\u0980-\u09FF]/.test(existing.presentAddress))
      ) {
        updateDemoEmp.run(
          demo.name,
          demo.guardianName,
          demo.presentAddress,
          demo.permanentAddress,
          demo.emergencyContactName || '',
          demo.emergencyContactRelation || '',
          demo.nomineeName || '',
          demo.nomineeRelation || '',
          demo.education || '',
          demo.experienceDetails || '',
          demo.department,
          demo.designation,
          now,
          demo.employeeId
        );
      }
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

export function seedInitialDataIfNeeded(): void {
  ensureRolesInitialized();
  ensureDepartmentsInitialized();
  ensureDesignationsInitialized();
  ensureSalaryGradesInitialized();
  ensureShiftsInitialized();
  ensureDemoEmployeesUpdatedToRecruitmentV2();
  ensureFivePerDeptDemoSeededV3();
  ensureEnglishLabelsMigrationV1();
  ensureNumericPunchCardIdsV1();

  const seeded = db.prepare("SELECT value FROM meta WHERE key = 'seeded_v1'").get();
  const empCount = db.prepare('SELECT COUNT(*) as cnt FROM employees').get() as {cnt: number};
  if (seeded || empCount.cnt > 0) {
    return;
  }

  const now = new Date().toISOString();
  const today = new Date();
  const curYear = today.getFullYear();
  const curMonth = today.getMonth() + 1;
  const monthKey = getMonthKey(curYear, curMonth);

  db.exec('BEGIN');
  try {
    saveSettings(DEFAULT_SETTINGS);
    const inserted = insertDemoEmployeesBatch(DEMO_EMPLOYEE_SEEDS, now);
    seedDemoAttendanceAndAdjustmentsForEmployees(inserted, curYear, curMonth, now);

    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded_v1', '1')").run();
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('demo_employees_recruitment_v2', '1')"
    ).run();
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('demo_employees_5_per_dept_v3', '1')"
    ).run();
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('english_labels_migrated_v1', '1')"
    ).run();
    addAuditLog(
      monthKey,
      'SYSTEM_SEED',
      `Seeded ${inserted.length} demo employees across departments with current month attendance`
    );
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

export function resetAllApplicationData(): void {
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN');
  try {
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
      db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('employees', 'departments', 'designations', 'salary_grades', 'shifts', 'attendance', 'monthly_adjustments', 'roster_entries', 'audit_logs')").run();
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

  const now = new Date();
  const curMonthKey = getMonthKey(now.getFullYear(), now.getMonth() + 1);
  addAuditLog(
    curMonthKey,
    'FACTORY_RESET',
    'Reset all application data and restored factory defaults'
  );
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
  counts: {
    employees: number;
    attendance: number;
    rosterEntries: number;
    adjustments: number;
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

  const counts = {
    employees: getCount('SELECT COUNT(*) as cnt FROM employees'),
    attendance: getCount('SELECT COUNT(*) as cnt FROM attendance'),
    rosterEntries: getCount('SELECT COUNT(*) as cnt FROM roster_entries'),
    adjustments: getCount('SELECT COUNT(*) as cnt FROM monthly_adjustments'),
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

  return {counts, availableMonths};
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
      } else {
        db.prepare('DELETE FROM monthly_adjustments').run();
      }
      clearedSections.push('OT, Bonus & Deductions');
    }

    if (clearEmployees) {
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
      const neutralSettings: AppSettings = {
        ...DEFAULT_SETTINGS,
        factoryName: 'My Company',
        factoryAddress: '',
        factoryLogo: '',
      };
      saveSettings(neutralSettings);
      clearedSections.push('Company Settings & Payroll Defaults');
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

    // Keep seed prevention flags intact so empty resets remain empty on restart
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded_v1', '1')").run();
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('demo_employees_recruitment_v2', '1')").run();
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('demo_employees_5_per_dept_v3', '1')").run();
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('english_labels_migrated_v1', '1')").run();

    // Reset autoincrement counters for completely cleared global tables
    if (!scopedMonthKey) {
      const seqTargets: string[] = [];
      if (clearAttendance) seqTargets.push('attendance', 'roster_entries');
      if (clearAdjustments) seqTargets.push('monthly_adjustments');
      if (clearEmployees) seqTargets.push('employees');
      if (clearOrgStructure) seqTargets.push('departments', 'designations', 'shifts', 'salary_grades');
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
              lockedUntil, lastLoginAt, tokenVersion, createdAt, updatedAt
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
              lockedUntil, lastLoginAt, tokenVersion, createdAt, updatedAt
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
              lockedUntil, lastLoginAt, tokenVersion, createdAt, updatedAt
       FROM users
       WHERE id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapUserRow(row) : null;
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

