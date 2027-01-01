import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {backup, DatabaseSync} from 'node:sqlite';
import {
  getMonthKey,
  normalizeStaffCategory,
  normalizeTimeHHMM,
  round2,
  type AppSettings,
  type AttendanceStatus,
  type IncrementChangeType,
  type IncrementStatus,
  type LeaveGenderRule,
  type LeaveStatus,
  type LeaveType,
  type LoanStatus,
  type PaymentMethodCategory,
  type PfLedgerSource,
  type RecurringCalcMode,
  type RecurringItemType,
  type SalaryArrearStatus,
  type SettlementSeparationType,
  type SettlementStatus,
  type TdsChallanStatus,
} from '../../src/shared/payrollEngine.ts';
import {db, bumpDataRevision} from './connection.ts';
import {ensureLeaveTypesSeeded} from './schema.ts';
import {pruneGeneralAuditLogs, addAuditLog} from './logsAndAudit.ts';
import {ensureDepartmentsInitialized, ensureDesignationsInitialized, ensureSalaryGradesInitialized} from './organization.ts';
import {normalizeShiftColor, ensureShiftsInitialized, parseDefaultOffDays} from './shiftsRoster.ts';
import {DEFAULT_SETTINGS, saveSettings, refreshMonthHashIfUnlocked} from './settingsAndConfig.ts';
import {ensurePaymentMethodsInitialized, ensureLegacyBankInfoMigratedV1} from './payments.ts';
import {ensureRolesInitialized, parseRolePermissionsJson} from './authSessions.ts';
import {recalculateLoanPaidAmountTx} from './loans.ts';
import {EMPLOYEE_DOCS_DIR, resolveConfinedDocumentPath} from './documents.ts';
import {ONBOARDING_META_KEY, getDemoDatabasePath} from './resetAndOnboarding.ts';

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
      auditLogs: (() => {
        const exists = srcDb!
          .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'audit_logs'")
          .get();
        if (!exists) return [];
        const cols = srcDb!.prepare('PRAGMA table_info(audit_logs)').all() as Array<{name: string}>;
        const colSet = new Set(cols.map((c) => c.name));
        const actorCol = colSet.has('actorUsername') ? 'actorUsername' : "'' AS actorUsername";
        const targetCol = colSet.has('targetUsername') ? 'targetUsername' : "'' AS targetUsername";
        return readAll(
          `SELECT monthKey, action, details, ${actorCol}, ${targetCol}, createdAt
           FROM audit_logs
           WHERE action NOT LIKE 'USER_%' AND action NOT LIKE 'ROLE_%' AND action NOT LIKE 'AUTH_%' AND action NOT LIKE 'SESSION_%'
           ORDER BY id ASC`
        );
      })(),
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
    isDemoLoad?: boolean;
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
        transportAllowance = ?, otherAllowance = ?,
        prevBasicSalary = ?, prevHouseRent = ?, prevMedicalAllowance = ?,
        prevTransportAllowance = ?, prevOtherAllowance = ?,
        sortOrder = ?, updatedAt = ?
      WHERE id = ?
    `);
    const insertGradeStmt = db.prepare(`
      INSERT INTO salary_grades (
        category, gradeName, designationHint, basicSalary, houseRent,
        medicalAllowance, transportAllowance, otherAllowance,
        prevBasicSalary, prevHouseRent, prevMedicalAllowance,
        prevTransportAllowance, prevOtherAllowance,
        sortOrder, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      const prevBasic = g.prevBasicSalary !== undefined ? Math.max(0, Number(g.prevBasicSalary) || 0) : basic;
      const prevHouse = g.prevHouseRent !== undefined ? Math.max(0, Number(g.prevHouseRent) || 0) : house;
      const prevMed = g.prevMedicalAllowance !== undefined ? Math.max(0, Number(g.prevMedicalAllowance) || 0) : med;
      const prevTrans = g.prevTransportAllowance !== undefined ? Math.max(0, Number(g.prevTransportAllowance) || 0) : trans;
      const prevOther = g.prevOtherAllowance !== undefined ? Math.max(0, Number(g.prevOtherAllowance) || 0) : other;
      const sortOrder = Math.max(1, Number(g.sortOrder) || 1);
      const createdAt = sanitizeRestoreText(g.createdAt, 40) || now;
      const updatedAt = sanitizeRestoreText(g.updatedAt, 40) || now;
      const oldGradeId = normalizePositiveInt(g.id);

      const existing = findGradeStmt.get(gCat, gName) as {id: number} | undefined;
      let targetGradeId: number;
      if (existing) {
        updateGradeStmt.run(
          hint, basic, house, med, trans, other,
          prevBasic, prevHouse, prevMed, prevTrans, prevOther,
          sortOrder, updatedAt, existing.id
        );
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
          prevBasic,
          prevHouse,
          prevMed,
          prevTrans,
          prevOther,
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
        if (!/^\d{4}-\d{2}$/.test(mk) || !empId || !validEmployeeIds.has(empId)) continue;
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
          employeeId, loanType, principalAmount, interestRatePercent, totalPayableAmount,
          monthlyInstallment, totalInstallments,
          paidAmount, startMonthKey, reason, status, createdBy, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const l of employeeLoans) {
        const empId = sanitizeRestoreText(l.employeeId, 40);
        const startMk = sanitizeRestoreText(l.startMonthKey, 10);
        const principal = Math.max(0.01, Number(l.principalAmount) || 0);
        const rawInterestRate = Number(l.interestRatePercent);
        const interestRatePercent =
          Number.isFinite(rawInterestRate) && rawInterestRate > 0 ? rawInterestRate : 0;
        const rawTotalPayable = Number(l.totalPayableAmount);
        const totalPayableAmount =
          Number.isFinite(rawTotalPayable) && rawTotalPayable >= principal
            ? rawTotalPayable
            : interestRatePercent > 0
              ? Math.round(principal * (1 + interestRatePercent / 100) * 100) / 100
              : principal;
        const installment = Math.max(0.01, Number(l.monthlyInstallment) || totalPayableAmount);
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
            interestRatePercent,
            totalPayableAmount,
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

    const incrementIdMap = new Map<number, number>();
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
        const oldIncId = normalizePositiveInt(inc.id);
        if (mode === 'merge') {
          const existingInc = findExistingInc.get(empId, effDate, ct, newGross) as {id: number} | undefined;
          if (existingInc) {
            if (oldIncId !== null) incrementIdMap.set(oldIncId, Number(existingInc.id));
            continue;
          }
        }
        const prevGId = normalizePositiveInt(inc.prevSalaryGradeId);
        const newGId = normalizePositiveInt(inc.newSalaryGradeId);
        const rawSt = sanitizeRestoreText(inc.status, 20);
        const incStatus: IncrementStatus =
          rawSt === 'scheduled' || rawSt === 'reverted' ? rawSt : inc.appliedToProfile === 0 || inc.appliedToProfile === false ? 'scheduled' : 'applied';
        const info = insertIncStmt.run(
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
        if (oldIncId !== null) {
          incrementIdMap.set(oldIncId, Number(info.lastInsertRowid));
        }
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
          serviceBenefitAmount, otherAddition, pfPayoutAmount, attendanceDeduction, loanRecoveryAmount,
          taxDeduction, otherDeduction, grossSettlement, totalDeduction, netPayable,
          note, status, loansSettled, pfSettled, employeeDeactivated, finalizedBy, finalizedAt,
          createdBy, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
          Math.max(0, Number(st.pfPayoutAmount) || 0),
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
          st.pfSettled ? 1 : 0,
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
        const oldIncRef = normalizePositiveInt(ar.incrementId);
        const mappedIncId =
          oldIncRef !== null && incrementIdMap.has(oldIncRef)
            ? incrementIdMap.get(oldIncRef)!
            : null;
        insertArrStmt.run(
          empId,
          mappedIncId,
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
        const mk = sanitizeRestoreText(pf.monthKey, 10);
        const empShare = Number(pf.employeeShare);
        const erShare = Number(pf.employerShare);
        if (!empId || !validEmployeeIds.has(empId) || !/^\d{4}-\d{2}$/.test(mk)) continue;
        if (!Number.isFinite(empShare) || !Number.isFinite(erShare)) continue;
        const rawSrc = sanitizeRestoreText(pf.source, 20);
        const src: PfLedgerSource =
          rawSrc === 'manual' || rawSrc === 'settlement' || rawSrc === 'profit' || rawSrc === 'withdrawal'
            ? rawSrc
            : 'payroll';
        insertPfStmt.run(
          mk,
          empId,
          round2(empShare),
          round2(erShare),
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
    const isDemo = Boolean(options.isDemoLoad);
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      isDemo ? 'DEMO_DB_LOAD' : 'BACKUP_RESTORE',
      isDemo
        ? `Loaded ${restoredEmployees} demo employees & full multi-month showcase from demo.db (current user accounts preserved)`
        : `Restored ${options.format} backup (${modeLabel}) for ${restoredEmployees} employee(s) while preserving current users & existing roles`,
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
    isDemoLoad: true,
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
