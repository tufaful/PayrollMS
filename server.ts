import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';
import express, {type NextFunction, type Response} from 'express';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer as createViteServer} from 'vite';
import {
  buildOtpAuthUri,
  clearSessionCookie,
  decryptTotpSecret,
  encryptTotpSecret,
  extractClientMeta,
  generateBackupCodes,
  generateTotpSecret,
  getAllowedDepartmentSet,
  getConfiguredAdminPasscode,
  hashBackupCodes,
  hashPassword,
  isDepartmentAllowed,
  issueTrackedSession,
  LOGIN_CHALLENGE_TTL_MS,
  LOGIN_LOCKOUT_MS,
  MAX_FAILED_LOGIN_ATTEMPTS,
  PASSWORD_RESET_TOKEN_TTL_MS,
  REAUTH_DESTRUCTIVE_TTL_MS,
  requireAnyPermission,
  requireAuth,
  requireReauth,
  setSessionCookie,
  signLoginChallengeToken,
  signPasswordResetToken,
  signReauthToken,
  signTotpSetupToken,
  validatePasswordStrength,
  verifyAndConsumeBackupCode,
  verifyConstantTimePasscode,
  verifyLoginChallengeToken,
  verifyPassword,
  verifyPasswordResetToken,
  verifyTotpCode,
  verifyTotpSetupToken,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  createDailyThrottledRunner,
  createGzipMiddleware,
  getEmployeeVisibilityForUser,
  isValidMonthKey,
  isValidUsername,
  normalizeRoleSlug,
  redactEmployeeByPermissions,
  sanitizeImageDataUrl,
  sanitizeString,
} from './server/httpHelpers.ts';
import {
  addAuditLog,
  addBulkLeaveCredits,
  addLeaveCredit,
  addManualPfEntry,
  applyDueScheduledIncrements,
  applyIncrementRecord,
  applyMonthLoanEmis,
  applyMonthPfContributions,
  bulkAssignDefaultShiftAndOffDays,
  bumpDataRevision,
  clearFutureAttendance,
  clearMonthPayrollSnapshots,
  collectEmployeeDocumentBlobs,
  computeEmployeeLeaveBalances,
  computeMonthDataHash,
  computeSettlementPreview,
  consumeLoginChallenge,
  countActiveAdmins,
  countUsers,
  countUsersWithRole,
  createIncrementRecord,
  createLeaveRequest,
  createLoan,
  createLoginChallenge,
  createSalaryArrear,
  db,
  deleteEmployeeCascade,
  deleteEmployeeDocument,
  deleteIncrementRecord,
  deleteLeaveCredit,
  deleteLeaveRequest,
  deleteLeaveType,
  deleteLoanRepayment,
  deletePfEntry,
  deleteRecurringItem,
  deleteSalaryArrear,
  deleteSettlement,
  detectAllowedDocumentType,
  EMPLOYEE_DOCS_DIR,
  MAX_EMPLOYEE_DOC_BYTES,
  ensureDepartmentsInitialized,
  ensureDesignationsInitialized,
  ensureSalaryGradesInitialized,
  ensureShiftsInitialized,
  executeAnnualLeaveCarryForward,
  executeCustomReset,
  exportDatabaseSnapshotBuffer,
  findActiveLoginChallenge,
  findRoleById,
  findRoleBySlug,
  findUserById,
  findUserByUsername,
  freezeMonthPayrollSnapshots,
  getDatabaseResetSummary,
  getEmployeeDocumentById,
  getEmployeePayrollSnapshotMap,
  getLeaveCreditById,
  getLeaveQuotaConfig,
  getLeaveRequestById,
  getLoanById,
  getMonthAdjustments,
  getMonthAttendance,
  getMonthDisbursements,
  getMonthLoanDeductionsMap,
  getMonthPayrollSnapshotMap,
  getMonthRosterEntries,
  getOnboardingStatus,
  getOrCreateMonthConfig,
  getPaymentMethodById,
  getPfEntryById,
  getRecurringItemById,
  getSalaryArrearById,
  getSettlementById,
  getSettings,
  getCurrentDataRevision,
  incrementLoginChallengeFailure,
  listActiveSessions,
  listCompanyPaymentAccounts,
  listDepartments,
  listDesignations,
  listEmployeeDocuments,
  listEmployeeDocumentSummary,
  listEmployees,
  listIncrements,
  listLeaveCredits,
  listLeaveRequests,
  listLeaveTypes,
  listLoans,
  listLoginHistory,
  listPaymentMethods,
  deleteTdsChallan,
  distributePfProfit,
  getTdsChallanById,
  listPfLedger,
  listRecurringItems,
  listRoles,
  listSalaryArrears,
  listSalaryGrades,
  listSecurityAuditLogs,
  listSettlements,
  listShifts,
  listTdsChallans,
  listUsers,
  loadDemoDatabase,
  syncAttendanceCompOffCredit,
  recordPfWithdrawal,
  saveTdsChallan,
  rollbackMonthPayrollAdjustmentsTx,
  LOG_DISPLAY_LIMITS,
  markOnboardingChoice,
  normalizeIdleTimeoutMinutes,
  normalizeLatePolicyConfig,
  normalizePfConfig,
  normalizeRolePermissions,
  normalizeShiftColor,
  normalizeTaxConfig,
  parseAllowedDepartments,
  parseDefaultOffDays,
  postPendingArrearsForMonth,
  previewAnnualLeaveCarryForward,
  previewLeaveRequestDays,
  readValidatedSqliteBackup,
  recordLoanRepayment,
  recordLoginHistory,
  refreshMonthHashIfUnlocked,
  resetAllApplicationData,
  resetSalaryGradesToGazette2023,
  resolveConfinedDocumentPath,
  restorePayrollDataPayload,
  revertIncrementRecord,
  revokeAllSessionsForUser,
  revokeOtherSessionsExcept,
  revokeSessionByJti,
  saveEmployeeDocument,
  saveLeaveQuotaConfig,
  saveLeaveType,
  saveRecurringItem,
  saveSettings,
  saveSettlement,
  seedInitialDataIfNeeded,
  syncRenamedEmployeeIdTables,
  syncRosterToAttendanceAndNightAllowance,
  toAuthUser,
  updateLeaveRequestStatus,
  updateLoan,
  upsertDisbursementsBatch,
  type CustomResetCategories,
  type PayrollBackupData,
  type RestoreMode,
} from './server/db.ts';
import {
  BENGALI_WEEKDAYS,
  BENGALI_WEEKDAYS_SHORT,
  ENGLISH_WEEKDAYS,
  formatShiftTime12h,
} from './src/shared/formatters.ts';
import {
  calculateAttendanceTimeMetrics,
  calculateEmployeeSalary,
  computeRecurringTotalsForMonth,
  formatStructuredBankSummary,
  FULL_ADMIN_PERMISSIONS,
  getDaysInMonth,
  getDefaultOtEligibilityForCategory,
  getMonthKey,
  hasModulePermission,
  normalizeStaffCategory,
  normalizeTimeHHMM,
  resolveEmployeeDayRoster,
  round2,
  STAFF_CATEGORY_LABELS,
  type AppSettings,
  type AttendanceRangeEmployeeRow,
  type AttendanceRecord,
  type AttendanceReportDailyCell,
  type AttendanceReportDateColumn,
  type AttendanceStatus,
  type AuthUser,
  type CalculatedSalaryRow,
  type BankAdviceSettings,
  type Department,
  type Designation,
  type DisbursementStatus,
  type Employee,
  type EmployeeAttendanceLogRow,
  type EmployeeAttendanceLogSummary,
  type EmployeeDocumentType,
  type EmploymentType,
  type IncrementChangeType,
  type LeaveStatus,
  type LeaveType,
  type LoanRepaymentSource,
  type LoanStatus,
  type LoanType,
  type MaritalStatus,
  type MonthConfig,
  type MonthlyAdjustment,
  type MultiMonthPayrollSummaryItem,
  type PaymentMethodCategory,
  type PermissionModule,
  type RosterEntry,
  type SalaryGrade,
  type SettlementSeparationType,
  type ShiftDefinition,
  type SingleDayAttendanceReportRow,
  type StaffCategory,
  type TdsYtdEmployeeSummary,
  type TdsYtdMonthItem,
} from './src/shared/payrollEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

seedInitialDataIfNeeded();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
// Lightweight gzip compression for JSON/text responses (zero extra dependencies)
app.use(createGzipMiddleware());
const defaultJsonParser = express.json({limit: '10mb'});
app.use((req, res, next) => {
  if (req.path === '/api/restore' || req.path === '/api/restore/db') {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});

const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_FAILED_PER_IP = 20;
const authFailureBuckets = new Map<string, {count: number; resetAt: number}>();

function isAuthRateLimited(ipKey: string): {limited: boolean; remainingMins: number} {
  const now = Date.now();
  const entry = authFailureBuckets.get(ipKey);
  if (!entry || entry.resetAt <= now) {
    if (entry) authFailureBuckets.delete(ipKey);
    return {limited: false, remainingMins: 0};
  }
  if (entry.count >= AUTH_MAX_FAILED_PER_IP) {
    return {limited: true, remainingMins: Math.max(1, Math.ceil((entry.resetAt - now) / 60_000))};
  }
  return {limited: false, remainingMins: 0};
}

function recordAuthFailure(ipKey: string): void {
  const now = Date.now();
  if (authFailureBuckets.size > 2000) {
    for (const [k, v] of authFailureBuckets.entries()) {
      if (v.resetAt <= now) authFailureBuckets.delete(k);
    }
  }
  const existing = authFailureBuckets.get(ipKey);
  if (!existing || existing.resetAt <= now) {
    authFailureBuckets.set(ipKey, {count: 1, resetAt: now + AUTH_RATE_WINDOW_MS});
    return;
  }
  existing.count += 1;
}

function clearAuthFailures(ipKey: string): void {
  authFailureBuckets.delete(ipKey);
}

const VALID_ATTENDANCE_STATUSES = new Set<AttendanceStatus>(['P', 'A', 'H', 'W', 'L', 'G']);

function msg(bn: string, en: string): string {
  return getSettings().language === 'bn' ? bn : en;
}

function assertNonNegativeNumber(val: unknown, fieldName: string): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(
      msg(`${fieldName} ঋণাত্মক বা অবৈধ হতে পারবে না।`, `${fieldName} cannot be negative or invalid.`)
    );
  }
  return round2(num);
}

function assertHoursRange(val: unknown, fieldName: string): number {
  const num = assertNonNegativeNumber(val, fieldName);
  if (num > 24) {
    throw new Error(
      msg(`${fieldName} ২৪ ঘণ্টার বেশি হতে পারবে না।`, `${fieldName} cannot exceed 24 hours.`)
    );
  }
  return num;
}

function sanitizeOptionalTimeHHMM(val: unknown, fieldName: string): string {
  if (val === null || val === undefined) return '';
  if (typeof val !== 'string') {
    throw new Error(
      msg(`${fieldName} সঠিক HH:mm ফরম্যাটে হতে হবে।`, `${fieldName} must be in valid HH:mm format.`)
    );
  }
  const trimmed = val.trim();
  if (!trimmed) return '';
  const normalized = normalizeTimeHHMM(trimmed);
  if (!normalized) {
    throw new Error(
      msg(
        `${fieldName} অবৈধ (সঠিক ফরম্যাট HH:mm, যেমন 08:30)।`,
        `${fieldName} is invalid (use HH:mm format, e.g., 08:30).`
      )
    );
  }
  return normalized;
}



function checkMonthUnlocked(monthKey: string): {ok: boolean; message?: string} {
  const row = db
    .prepare('SELECT isLocked FROM month_configs WHERE monthKey = ?')
    .get(monthKey) as {isLocked: number} | undefined;
  if (row && row.isLocked === 1) {
    return {
      ok: false,
      message: msg(
        `এই মাসটি (${monthKey}) লক করা আছে। পরিবর্তনের আগে 'মাসিক বেতন সেটিংস' থেকে মাসটি আনলক করুন।`,
        `Month (${monthKey}) is locked. Unlock it in Monthly Salary Settings before making changes.`
      ),
    };
  }
  return {ok: true};
}



function filterEmployeesForUser(user: AuthUser | undefined, employees: Employee[]): Employee[] {
  const allowed = getAllowedDepartmentSet(user);
  if (!allowed) return employees;
  return employees.filter((e) => allowed.has(e.department.trim().toLowerCase()));
}

const runScheduledIncrementsThrottled = createDailyThrottledRunner(
  () => applyDueScheduledIncrements(),
  60_000
);

function getAllowedEmployeeIdSet(user: AuthUser | undefined): Set<string> | null {
  const allowedDepts = getAllowedDepartmentSet(user);
  if (!allowedDepts) return null;
  const permitted = listEmployees().filter((e) =>
    allowedDepts.has(e.department.trim().toLowerCase())
  );
  return new Set(permitted.map((e) => e.employeeId));
}

function filterMonthAttendanceForUser(user: AuthUser | undefined, monthKey: string) {
  const rows = getMonthAttendance(monthKey);
  const idSet = getAllowedEmployeeIdSet(user);
  return idSet ? rows.filter((r) => idSet.has(r.employeeId)) : rows;
}

function filterMonthRosterForUser(user: AuthUser | undefined, monthKey: string) {
  const rows = getMonthRosterEntries(monthKey);
  const idSet = getAllowedEmployeeIdSet(user);
  return idSet ? rows.filter((r) => idSet.has(r.employeeId)) : rows;
}

function filterMonthAdjustmentsForUser(user: AuthUser | undefined, monthKey: string) {
  const rows = getMonthAdjustments(monthKey);
  const idSet = getAllowedEmployeeIdSet(user);
  return idSet ? rows.filter((r) => idSet.has(r.employeeId)) : rows;
}

function assertDepartmentAccess(
  req: AuthenticatedRequest,
  res: Response,
  department: string
): boolean {
  if (isDepartmentAllowed(req.authUser, department)) return true;
  res.status(403).json({
    error: msg(
      `আপনার অ্যাকাউন্টে "${department}" ডিপার্টমেন্টের ডেটা পরিবর্তনের অনুমতি নেই।`,
      `Your account does not have permission to modify data in the "${department}" department.`
    ),
  });
  return false;
}

// 0. Public Healthcheck & Authentication Endpoints
app.get('/api/health', (_req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ok: true, status: 'healthy'});
  } catch {
    res.status(500).json({ok: false, status: 'unhealthy'});
  }
});

app.get('/api/auth/status', (_req, res) => {
  try {
    const settings = getSettings();
    const envPasscode = getConfiguredAdminPasscode();
    const needsSetup = !envPasscode && countUsers() === 0;
    res.json({
      needsSetup,
      language: settings.language,
      factoryName: settings.factoryName,
    });
  } catch {
    res.status(500).json({error: msg('সার্ভার স্ট্যাটাস লোড করা যায়নি।', 'Failed to load server status.')});
  }
});

app.post('/api/auth/setup-admin', (req, res) => {
  const meta = extractClientMeta(req);
  const rateKey = `setup:${meta.ipAddress || 'unknown'}`;
  const rateStatus = isAuthRateLimited(rateKey);
  if (rateStatus.limited) {
    res.status(429).json({
      error: msg(
        `অতিরিক্ত চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। ${rateStatus.remainingMins} মিনিট পর আবার চেষ্টা করুন।`,
        `Too many attempts. Please wait ${rateStatus.remainingMins} minute(s) and try again.`
      ),
    });
    return;
  }
  try {
    const envPasscode = getConfiguredAdminPasscode();
    if (envPasscode) {
      recordAuthFailure(rateKey);
      res.status(409).json({
        error: msg(
          'সার্ভার কনফিগারেশনে ইতিমধ্যেই অ্যাডমিন পাসকোড নির্ধারিত আছে। সাইন ইন করুন।',
          'Admin passcode is configured on the server. Please sign in.'
        ),
      });
      return;
    }

    const username = sanitizeString(req.body?.username, 40) || 'admin';
    const displayName = sanitizeString(req.body?.displayName, 100) || 'System Admin';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidUsername(username)) {
      res.status(400).json({
        error: msg(
          'ইউজারনেম ৩–৪০ অক্ষরের হতে হবে (শুধু ইংরেজি অক্ষর, সংখ্যা, _, ., -)।',
          'Username must be 3-40 characters (letters, numbers, _, ., -).'
        ),
      });
      return;
    }

    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.ok) {
      res.status(400).json({error: pwCheck.message});
      return;
    }

    const passwordHash = hashPassword(password);
    const now = new Date().toISOString();
    let createdId = 0;

    db.exec('BEGIN IMMEDIATE');
    try {
      if (countUsers() > 0) {
        db.exec('ROLLBACK');
        res.status(409).json({
          error: msg(
            'অ্যাডমিন অ্যাকাউন্ট ইতিমধ্যেই তৈরি হয়েছে। অনুগ্রহ করে সাইন ইন করুন।',
            'Initial admin account has already been claimed. Please sign in.'
          ),
        });
        return;
      }

      const info = db
        .prepare(
          `INSERT INTO users (
             username, displayName, role, passwordHash, isActive, allowedDepartments,
             mustChangePassword, failedLoginAttempts, lockedUntil, lastLoginAt, tokenVersion, createdAt, updatedAt
           ) VALUES (?, ?, 'admin', ?, 1, '[]', 0, 0, NULL, ?, 1, ?, ?)`
        )
        .run(username, displayName, passwordHash, now, now, now);
      createdId = Number(info.lastInsertRowid);

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'AUTH_ADMIN_SETUP',
        msg(`প্রাথমিক অ্যাডমিন অ্যাকাউন্ট তৈরি করা হয়েছে: ${username}`, `Initial admin account created: ${username}`),
        username,
        username
      );
      db.exec('COMMIT');
    } catch (e) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback if already rolled back
      }
      throw e;
    }

    const createdUser = findUserById(createdId);
    if (!createdUser) {
      res.status(500).json({error: msg('অ্যাকাউন্ট তৈরি করা যায়নি।', 'Failed to create admin account.')});
      return;
    }
    const authUser = toAuthUser(createdUser);
    const {token} = issueTrackedSession({
      user: authUser,
      tokenVersion: createdUser.tokenVersion,
      req,
      isEnvAdmin: false,
    });
    recordLoginHistory({
      userId: authUser.id,
      username: authUser.username,
      eventType: 'LOGIN_SUCCESS',
      details: 'Initial admin account setup & sign-in',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    clearAuthFailures(rateKey);
    setSessionCookie(res, token);
    res.status(201).json({token, user: authUser});
  } catch (err) {
    recordAuthFailure(rateKey);
    console.error('Admin setup error:', err);
    res.status(400).json({
      error: msg('অ্যাডমিন সেটআপ ব্যর্থ হয়েছে।', 'Admin setup failed.'),
    });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const username = sanitizeString(req.body?.username, 40);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const meta = extractClientMeta(req);

    if (!username || !password) {
      res.status(400).json({
        error: msg('ইউজারনেম এবং পাসওয়ার্ড উভয়ই লিখুন।', 'Username and password are required.'),
      });
      return;
    }

    const rateKey = `${meta.ipAddress || 'unknown'}`;
    const rateStatus = isAuthRateLimited(rateKey);
    if (rateStatus.limited) {
      res.status(429).json({
        error: msg(
          `অতিরিক্ত ভুল লগইন চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। ${rateStatus.remainingMins} মিনিট পর আবার চেষ্টা করুন।`,
          `Too many failed sign-in attempts. Please wait ${rateStatus.remainingMins} minute(s) and try again.`
        ),
      });
      return;
    }

    const envPasscode = getConfiguredAdminPasscode();
    if (envPasscode && username.toLowerCase() === 'admin') {
      const existingAdmin = findUserByUsername('admin');
      const matchesEnvPasscode = verifyConstantTimePasscode(password, envPasscode);
      const matchesDbPassword = existingAdmin
        ? verifyPassword(password, existingAdmin.passwordHash)
        : false;

      if (existingAdmin && existingAdmin.lockedUntil && !matchesEnvPasscode) {
        const lockExpiry = Date.parse(existingAdmin.lockedUntil);
        if (Number.isFinite(lockExpiry) && lockExpiry > Date.now()) {
          const remainingMins = Math.max(1, Math.ceil((lockExpiry - Date.now()) / 60_000));
          res.status(423).json({
            error: msg(
              `অতিরিক্ত ভুল পাসওয়ার্ডের কারণে অ্যাকাউন্টটি সাময়িকভাবে লক করা আছে। ${remainingMins} মিনিট পর চেষ্টা করুন।`,
              `Account temporarily locked due to too many failed attempts. Try again in ${remainingMins} minute(s).`
            ),
          });
          return;
        }
      }

      if (existingAdmin && !existingAdmin.isActive && (matchesEnvPasscode || matchesDbPassword)) {
        recordLoginHistory({
          userId: existingAdmin.id,
          username: existingAdmin.username,
          eventType: 'LOGIN_FAILED',
          details: 'Attempted sign-in on deactivated admin account',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(403).json({
          error: msg(
            'এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। অ্যাডমিনের সাথে যোগাযোগ করুন।',
            'This account has been deactivated. Contact an administrator.'
          ),
        });
        return;
      }

      if (matchesEnvPasscode || (matchesDbPassword && existingAdmin?.isActive)) {
        clearAuthFailures(rateKey);
        const now = new Date().toISOString();
        if (existingAdmin && existingAdmin.totpEnabled && existingAdmin.totpSecretEnc) {
          const challengeId = crypto.randomUUID();
          createLoginChallenge({
            id: challengeId,
            userId: existingAdmin.id,
            username: existingAdmin.username,
            isEnvAdmin: false,
            expiresAt: new Date(Date.now() + LOGIN_CHALLENGE_TTL_MS).toISOString(),
          });
          res.json({
            requires2fa: true,
            challengeToken: signLoginChallengeToken(challengeId, existingAdmin.id),
            username: existingAdmin.username,
            backupCodesRemaining: existingAdmin.totpBackupCodesHash.length,
          });
          return;
        }
        if (existingAdmin) {
          db.prepare('UPDATE users SET failedLoginAttempts = 0, lockedUntil = NULL, lastLoginAt = ? WHERE id = ?').run(
            now,
            existingAdmin.id
          );
        }
        const refreshedAdmin = existingAdmin ? findUserById(existingAdmin.id) : null;
        const authUser: AuthUser = refreshedAdmin
          ? toAuthUser(refreshedAdmin)
          : {
              id: 0,
              username: 'admin',
              displayName: 'System Admin',
              role: 'admin',
              roleNameEn: 'Admin',
              roleNameBn: 'অ্যাডমিন',
              permissions: {...FULL_ADMIN_PERMISSIONS},
              allowedDepartments: [],
              mustChangePassword: false,
              isActive: true,
              failedLoginAttempts: 0,
              lockedUntil: null,
              lastLoginAt: now,
              totpEnabled: false,
              totpBackupCodesRemaining: 0,
              totpEnabledAt: null,
              createdAt: now,
              updatedAt: now,
            };
        const {token} = issueTrackedSession({
          user: authUser,
          tokenVersion: refreshedAdmin?.tokenVersion ?? 1,
          req,
          isEnvAdmin: !refreshedAdmin,
        });
        recordLoginHistory({
          userId: authUser.id || null,
          username: authUser.username,
          eventType: 'LOGIN_SUCCESS',
          details: matchesDbPassword ? 'Signed in with Password' : 'Signed in via server ADMIN_PASSCODE',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        setSessionCookie(res, token);
        res.json({token, user: authUser});
        return;
      }

      recordAuthFailure(rateKey);
      recordLoginHistory({
        userId: existingAdmin?.id || null,
        username,
        eventType: 'LOGIN_FAILED',
        details: 'Invalid admin password or passcode',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      res.status(401).json({
        error: msg('ইউজারনেম বা পাসওয়ার্ড সঠিক নয়।', 'Invalid username or password.'),
      });
      return;
    }

    const userRow = findUserByUsername(username);

    if (userRow && userRow.lockedUntil) {
      const lockExpiry = Date.parse(userRow.lockedUntil);
      if (Number.isFinite(lockExpiry) && lockExpiry > Date.now()) {
        const remainingMins = Math.max(1, Math.ceil((lockExpiry - Date.now()) / 60_000));
        recordLoginHistory({
          userId: userRow.id,
          username: userRow.username,
          eventType: 'ACCOUNT_LOCKED',
          details: `Blocked attempt while account locked (${remainingMins}m remaining)`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(423).json({
          error: msg(
            `অতিরিক্ত ভুল পাসওয়ার্ডের কারণে অ্যাকাউন্টটি সাময়িকভাবে লক করা আছে। ${remainingMins} মিনিট পর চেষ্টা করুন অথবা অ্যাডমিনকে আনলক করতে বলুন।`,
            `Account temporarily locked due to too many failed attempts. Try again in ${remainingMins} minute(s) or ask an Admin to unlock.`
          ),
        });
        return;
      }
    }

    if (!userRow || !verifyPassword(password, userRow.passwordHash)) {
      recordAuthFailure(rateKey);
      if (userRow) {
        const nextAttempts =
          userRow.lockedUntil && Date.parse(userRow.lockedUntil) <= Date.now()
            ? 1
            : userRow.failedLoginAttempts + 1;
        if (nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
          const lockedUntil = new Date(Date.now() + LOGIN_LOCKOUT_MS).toISOString();
          db.prepare('UPDATE users SET failedLoginAttempts = ?, lockedUntil = ? WHERE id = ?').run(
            nextAttempts,
            lockedUntil,
            userRow.id
          );
          recordLoginHistory({
            userId: userRow.id,
            username: userRow.username,
            eventType: 'ACCOUNT_LOCKED',
            details: `Locked for 15 minutes after ${nextAttempts} failed login attempts`,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          addAuditLog(
            getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
            'AUTH_LOCKOUT',
            msg(
              `${nextAttempts} বার ভুল পাসওয়ার্ডের কারণে ${userRow.username} অ্যাকাউন্ট ১৫ মিনিটের জন্য লক হয়েছে`,
              `Locked ${userRow.username} for 15 minutes after ${nextAttempts} failed attempts`
            ),
            userRow.username,
            userRow.username
          );
          res.status(423).json({
            error: msg(
              'পরপর ৫ বার ভুল পাসওয়ার্ড দেওয়ার কারণে অ্যাকাউন্টটি ১৫ মিনিটের জন্য লক করা হয়েছে।',
              'Account locked for 15 minutes after 5 consecutive failed sign-in attempts.'
            ),
          });
          return;
        }
        db.prepare('UPDATE users SET failedLoginAttempts = ?, lockedUntil = NULL WHERE id = ?').run(
          nextAttempts,
          userRow.id
        );
        recordLoginHistory({
          userId: userRow.id,
          username: userRow.username,
          eventType: 'LOGIN_FAILED',
          details: `Invalid password (attempt ${nextAttempts} of ${MAX_FAILED_LOGIN_ATTEMPTS})`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      } else {
        recordLoginHistory({
          userId: null,
          username,
          eventType: 'LOGIN_FAILED',
          details: 'Unknown username',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      }
      res.status(401).json({
        error: msg('ইউজারনেম বা পাসওয়ার্ড সঠিক নয়।', 'Invalid username or password.'),
      });
      return;
    }

    if (!userRow.isActive) {
      recordLoginHistory({
        userId: userRow.id,
        username: userRow.username,
        eventType: 'LOGIN_FAILED',
        details: 'Attempted sign-in on deactivated account',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      res.status(403).json({
        error: msg(
          'এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। অ্যাডমিনের সাথে যোগাযোগ করুন।',
          'This account has been deactivated. Contact an administrator.'
        ),
      });
      return;
    }

    clearAuthFailures(rateKey);

    if (userRow.totpEnabled && userRow.totpSecretEnc) {
      const challengeId = crypto.randomUUID();
      createLoginChallenge({
        id: challengeId,
        userId: userRow.id,
        username: userRow.username,
        isEnvAdmin: false,
        expiresAt: new Date(Date.now() + LOGIN_CHALLENGE_TTL_MS).toISOString(),
      });
      res.json({
        requires2fa: true,
        challengeToken: signLoginChallengeToken(challengeId, userRow.id),
        username: userRow.username,
        backupCodesRemaining: userRow.totpBackupCodesHash.length,
      });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      'UPDATE users SET failedLoginAttempts = 0, lockedUntil = NULL, lastLoginAt = ? WHERE id = ?'
    ).run(now, userRow.id);

    const freshUser = findUserById(userRow.id) || userRow;
    const authUser = toAuthUser(freshUser);
    const {token} = issueTrackedSession({
      user: authUser,
      tokenVersion: freshUser.tokenVersion,
      req,
      isEnvAdmin: false,
    });
    recordLoginHistory({
      userId: authUser.id,
      username: authUser.username,
      eventType: 'LOGIN_SUCCESS',
      details: authUser.mustChangePassword
        ? 'Signed in (password reset required)'
        : 'Signed in successfully',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    setSessionCookie(res, token);
    res.json({token, user: authUser});
  } catch {
    res.status(500).json({error: msg('লগইন করা যায়নি।', 'Failed to sign in.')});
  }
});

app.post('/api/auth/login/2fa', (req, res) => {
  try {
    const challengeToken = typeof req.body?.challengeToken === 'string' ? req.body.challengeToken.trim() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const isRecoveryMode = Boolean(req.body?.isRecoveryCode);
    const meta = extractClientMeta(req);

    if (!challengeToken || !code) {
      res.status(400).json({
        error: msg('যাচাইকরণ কোড লিখুন।', 'Enter your verification code.'),
      });
      return;
    }

    const rateKey = `${meta.ipAddress || 'unknown'}`;
    const rateStatus = isAuthRateLimited(rateKey);
    if (rateStatus.limited) {
      res.status(429).json({
        error: msg(
          `অতিরিক্ত ভুল চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। ${rateStatus.remainingMins} মিনিট পর আবার চেষ্টা করুন।`,
          `Too many failed attempts. Please wait ${rateStatus.remainingMins} minute(s) and try again.`
        ),
      });
      return;
    }

    const payload = verifyLoginChallengeToken(challengeToken);
    const challenge = payload ? findActiveLoginChallenge(payload.cid) : null;
    if (!payload || !challenge || challenge.userId !== payload.sub) {
      res.status(401).json({
        error: msg(
          '২-ধাপের সেশন মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে পুনরায় পাসওয়ার্ড দিয়ে লগইন করুন।',
          'Two-factor challenge expired or invalid. Please sign in again with your password.'
        ),
      });
      return;
    }

    const userRow = findUserById(challenge.userId);
    if (!userRow || !userRow.isActive || !userRow.totpEnabled || !userRow.totpSecretEnc) {
      res.status(401).json({
        error: msg('অ্যাকাউন্ট সক্রিয় নয় বা ২এফএ কনফিগার করা নেই।', 'Account unavailable or 2FA not configured.'),
      });
      return;
    }

    if (userRow.lockedUntil) {
      const lockExpiry = Date.parse(userRow.lockedUntil);
      if (Number.isFinite(lockExpiry) && lockExpiry > Date.now()) {
        const remainingMins = Math.max(1, Math.ceil((lockExpiry - Date.now()) / 60_000));
        res.status(423).json({
          error: msg(
            `অ্যাকাউন্টটি সাময়িকভাবে লক করা আছে। ${remainingMins} মিনিট পর চেষ্টা করুন।`,
            `Account temporarily locked. Try again in ${remainingMins} minute(s).`
          ),
        });
        return;
      }
    }

    const secret = decryptTotpSecret(userRow.totpSecretEnc);
    if (!secret) {
      res.status(500).json({error: msg('২এফএ সিক্রেট পাঠ করা যায়নি।', 'Could not verify 2FA configuration.')});
      return;
    }

    const cleanDigits = code.replace(/\s|-/g, '');
    let verifiedViaTotp = false;
    let verifiedViaBackup = false;
    let nextBackupHashes = userRow.totpBackupCodesHash;

    if (!isRecoveryMode && /^\d{6}$/.test(cleanDigits)) {
      verifiedViaTotp = verifyTotpCode(secret, cleanDigits, 1);
    } else {
      const backupRes = verifyAndConsumeBackupCode(code, userRow.totpBackupCodesHash);
      verifiedViaBackup = backupRes.matched;
      nextBackupHashes = backupRes.remainingHashes;
    }

    if (!verifiedViaTotp && !verifiedViaBackup) {
      recordAuthFailure(rateKey);
      incrementLoginChallengeFailure(challenge.id);

      const nextAttempts =
        userRow.lockedUntil && Date.parse(userRow.lockedUntil) <= Date.now()
          ? 1
          : userRow.failedLoginAttempts + 1;

      if (nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
        const lockedUntil = new Date(Date.now() + LOGIN_LOCKOUT_MS).toISOString();
        db.prepare('UPDATE users SET failedLoginAttempts = ?, lockedUntil = ? WHERE id = ?').run(
          nextAttempts,
          lockedUntil,
          userRow.id
        );
        recordLoginHistory({
          userId: userRow.id,
          username: userRow.username,
          eventType: 'ACCOUNT_LOCKED',
          details: `Locked for 15 minutes after ${nextAttempts} failed 2FA attempts`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(423).json({
          error: msg(
            'পরপর ৫ বার ভুল কোড দেওয়ার কারণে অ্যাকাউন্টটি ১৫ মিনিটের জন্য লক করা হয়েছে।',
            'Account locked for 15 minutes after 5 consecutive failed verification attempts.'
          ),
        });
        return;
      }

      db.prepare('UPDATE users SET failedLoginAttempts = ?, lockedUntil = NULL WHERE id = ?').run(
        nextAttempts,
        userRow.id
      );
      recordLoginHistory({
        userId: userRow.id,
        username: userRow.username,
        eventType: 'LOGIN_FAILED',
        details: `Invalid 2FA code (attempt ${nextAttempts} of ${MAX_FAILED_LOGIN_ATTEMPTS})`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      res.status(401).json({
        error: isRecoveryMode
          ? msg('ব্যাকআপ রিকভারি কোড সঠিক নয় বা ইতিমধ্যে ব্যবহৃত হয়েছে।', 'Invalid or already used backup recovery code.')
          : msg('৬-ডিজিটের Authenticator কোড সঠিক নয়।', 'Invalid 6-digit authenticator code.'),
      });
      return;
    }

    if (!consumeLoginChallenge(challenge.id)) {
      res.status(401).json({
        error: msg(
          'এই যাচাইকরণ সেশনটি ইতিমধ্যে ব্যবহৃত বা বাতিল হয়েছে। আবার লগইন করুন।',
          'This 2FA challenge has already been used or expired. Please sign in again.'
        ),
      });
      return;
    }

    clearAuthFailures(rateKey);
    const now = new Date().toISOString();
    if (verifiedViaBackup) {
      db.prepare(
        'UPDATE users SET failedLoginAttempts = 0, lockedUntil = NULL, lastLoginAt = ?, totpBackupCodesHash = ?, updatedAt = ? WHERE id = ?'
      ).run(now, JSON.stringify(nextBackupHashes), now, userRow.id);
      recordLoginHistory({
        userId: userRow.id,
        username: userRow.username,
        eventType: 'TOTP_BACKUP_USED',
        details: `Signed in using backup recovery code (${nextBackupHashes.length} remaining)`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    } else {
      db.prepare(
        'UPDATE users SET failedLoginAttempts = 0, lockedUntil = NULL, lastLoginAt = ? WHERE id = ?'
      ).run(now, userRow.id);
    }

    const freshUser = findUserById(userRow.id) || userRow;
    const authUser = toAuthUser(freshUser);
    const {token} = issueTrackedSession({
      user: authUser,
      tokenVersion: freshUser.tokenVersion,
      req,
      isEnvAdmin: false,
    });
    recordLoginHistory({
      userId: authUser.id,
      username: authUser.username,
      eventType: 'LOGIN_SUCCESS',
      details: verifiedViaBackup
        ? 'Signed in with Password + Backup Recovery Code'
        : 'Signed in with Password + 2FA Authenticator',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    setSessionCookie(res, token);
    res.json({token, user: authUser, usedRecoveryCode: verifiedViaBackup});
  } catch {
    res.status(500).json({error: msg('২-ধাপের যাচাই সম্পন্ন করা যায়নি।', 'Failed to complete 2FA verification.')});
  }
});

// Self-service Forgot Password via 2FA (works for all users including Admins when 2FA is enabled)
app.post('/api/auth/forgot-password/verify-2fa', (req, res) => {
  try {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const isRecoveryMode = Boolean(req.body?.isRecoveryCode);
    const meta = extractClientMeta(req);

    if (!username || !code) {
      res.status(400).json({
        error: msg(
          'অনুগ্রহ করে ইউজারনেম এবং যাচাইকরণ কোড লিখুন।',
          'Please enter both your username and verification code.'
        ),
      });
      return;
    }

    const rateKey = `pwreset:${meta.ipAddress || 'unknown'}`;
    const rateStatus = isAuthRateLimited(rateKey);
    if (rateStatus.limited) {
      res.status(429).json({
        error: msg(
          `অতিরিক্ত ভুল চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। ${rateStatus.remainingMins} মিনিট পর আবার চেষ্টা করুন।`,
          `Too many failed attempts. Please wait ${rateStatus.remainingMins} minute(s) and try again.`
        ),
      });
      return;
    }

    const neutralError = msg(
      'ইউজারনেম বা কোড সঠিক নয়, অথবা এই অ্যাকাউন্টে ২এফএ চালু নেই। সহায়তার জন্য অ্যাডমিনের সাথে যোগাযোগ করুন।',
      'Invalid username or code, or 2FA is not enabled on this account. Contact an admin for assistance.'
    );

    const userRow = findUserByUsername(username);
    if (!userRow || !userRow.isActive || !userRow.totpEnabled || !userRow.totpSecretEnc) {
      recordAuthFailure(rateKey);
      res.status(401).json({error: neutralError});
      return;
    }

    if (userRow.lockedUntil) {
      const lockExpiry = Date.parse(userRow.lockedUntil);
      if (Number.isFinite(lockExpiry) && lockExpiry > Date.now()) {
        const remainingMins = Math.max(1, Math.ceil((lockExpiry - Date.now()) / 60_000));
        res.status(423).json({
          error: msg(
            `অ্যাকাউন্টটি সাময়িকভাবে লক করা আছে। ${remainingMins} মিনিট পর চেষ্টা করুন।`,
            `Account temporarily locked. Try again in ${remainingMins} minute(s).`
          ),
        });
        return;
      }
    }

    const secret = decryptTotpSecret(userRow.totpSecretEnc);
    if (!secret) {
      res.status(500).json({error: msg('২এফএ যাচাই করা যায়নি।', 'Could not verify 2FA configuration.')});
      return;
    }

    const cleanDigits = code.replace(/\s|-/g, '');
    let verifiedViaTotp = false;
    let verifiedViaBackup = false;
    let nextBackupHashes = userRow.totpBackupCodesHash;

    if (!isRecoveryMode && /^\d{6}$/.test(cleanDigits)) {
      verifiedViaTotp = verifyTotpCode(secret, cleanDigits, 1);
    } else {
      const backupRes = verifyAndConsumeBackupCode(code, userRow.totpBackupCodesHash);
      verifiedViaBackup = backupRes.matched;
      nextBackupHashes = backupRes.remainingHashes;
    }

    if (!verifiedViaTotp && !verifiedViaBackup) {
      recordAuthFailure(rateKey);
      const nextAttempts =
        userRow.lockedUntil && Date.parse(userRow.lockedUntil) <= Date.now()
          ? 1
          : userRow.failedLoginAttempts + 1;

      if (nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
        const lockedUntil = new Date(Date.now() + LOGIN_LOCKOUT_MS).toISOString();
        db.prepare('UPDATE users SET failedLoginAttempts = ?, lockedUntil = ? WHERE id = ?').run(
          nextAttempts,
          lockedUntil,
          userRow.id
        );
        recordLoginHistory({
          userId: userRow.id,
          username: userRow.username,
          eventType: 'ACCOUNT_LOCKED',
          details: `Locked for 15 minutes after ${nextAttempts} failed password-reset 2FA attempts`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(423).json({
          error: msg(
            'পরপর ৫ বার ভুল কোড দেওয়ার কারণে অ্যাকাউন্টটি ১৫ মিনিটের জন্য লক করা হয়েছে।',
            'Account locked for 15 minutes after 5 consecutive failed verification attempts.'
          ),
        });
        return;
      }

      db.prepare('UPDATE users SET failedLoginAttempts = ?, lockedUntil = NULL WHERE id = ?').run(
        nextAttempts,
        userRow.id
      );
      recordLoginHistory({
        userId: userRow.id,
        username: userRow.username,
        eventType: 'LOGIN_FAILED',
        details: `Invalid password-reset 2FA code (attempt ${nextAttempts} of ${MAX_FAILED_LOGIN_ATTEMPTS})`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      res.status(401).json({error: neutralError});
      return;
    }

    clearAuthFailures(rateKey);
    const now = new Date().toISOString();
    if (verifiedViaBackup) {
      db.prepare(
        'UPDATE users SET totpBackupCodesHash = ?, updatedAt = ? WHERE id = ?'
      ).run(JSON.stringify(nextBackupHashes), now, userRow.id);
      recordLoginHistory({
        userId: userRow.id,
        username: userRow.username,
        eventType: 'TOTP_BACKUP_USED',
        details: `Backup recovery code used for password reset (${nextBackupHashes.length} remaining)`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }

    const challengeId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TOKEN_TTL_MS).toISOString();
    createLoginChallenge({
      id: challengeId,
      userId: userRow.id,
      username: userRow.username,
      isEnvAdmin: false,
      expiresAt,
    });
    const resetToken = signPasswordResetToken(challengeId, userRow.id);

    res.json({
      resetToken,
      username: userRow.username,
      usedRecoveryCode: verifiedViaBackup,
      backupCodesRemaining: nextBackupHashes.length,
    });
  } catch {
    res.status(500).json({error: msg('২এফএ যাচাই সম্পন্ন করা যায়নি।', 'Failed to verify 2FA code.')});
  }
});

app.post('/api/auth/forgot-password/reset', (req, res) => {
  try {
    const resetToken = typeof req.body?.resetToken === 'string' ? req.body.resetToken.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const meta = extractClientMeta(req);

    if (!resetToken) {
      res.status(400).json({
        error: msg(
          'পাসওয়ার্ড রিসেট সেশন মেয়াদোত্তীর্ণ হয়েছে। আবার শুরু করুন।',
          'Password reset session expired or missing. Please start again.'
        ),
      });
      return;
    }

    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.ok) {
      res.status(400).json({error: pwCheck.message});
      return;
    }

    const payload = verifyPasswordResetToken(resetToken);
    const challenge = payload ? findActiveLoginChallenge(payload.cid) : null;
    if (!payload || !challenge || challenge.userId !== payload.sub) {
      res.status(401).json({
        error: msg(
          'রিসেট সেশনের মেয়াদ শেষ বা ইতিমধ্যে ব্যবহৃত হয়েছে। আবার ২এফএ যাচাই করুন।',
          'Password reset session expired or already used. Please verify 2FA again.'
        ),
      });
      return;
    }

    const userRow = findUserById(challenge.userId);
    if (!userRow || !userRow.isActive || !userRow.totpEnabled) {
      res.status(401).json({
        error: msg('অ্যাকাউন্ট সক্রিয় নয় বা ২এফএ চালু নেই।', 'Account unavailable or 2FA not enabled.'),
      });
      return;
    }

    if (!consumeLoginChallenge(challenge.id)) {
      res.status(401).json({
        error: msg(
          'এই রিসেট লিংকটি ইতিমধ্যে ব্যবহৃত হয়েছে।',
          'This password reset session has already been used.'
        ),
      });
      return;
    }

    const nextHash = hashPassword(newPassword);
    const nextTokenVersion = userRow.tokenVersion + 1;
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE users
       SET passwordHash = ?, mustChangePassword = 0, failedLoginAttempts = 0, lockedUntil = NULL, tokenVersion = ?, updatedAt = ?
       WHERE id = ?`
    ).run(nextHash, nextTokenVersion, now, userRow.id);

    revokeAllSessionsForUser(userRow.id);

    recordLoginHistory({
      userId: userRow.id,
      username: userRow.username,
      eventType: 'PASSWORD_CHANGED',
      details: 'Password reset via 2FA from sign-in screen',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'USER_PASSWORD_RESET_2FA',
      msg(
        `ইউজার ${userRow.username} ২এফএ যাচাই করে নিজেই পাসওয়ার্ড রিসেট করেছেন`,
        `${userRow.username} reset their password via 2FA from the sign-in screen`
      ),
      userRow.username,
      userRow.username
    );

    res.json({success: true});
  } catch {
    res.status(500).json({error: msg('পাসওয়ার্ড রিসেট সম্পন্ন করা যায়নি।', 'Failed to reset password.')});
  }
});

// Centralized Authentication & Dynamic Module-Based RBAC for all /api/* routes
function getRequiredChecksForRoute(
  method: string,
  reqPath: string
): Array<{module: PermissionModule; level: 'view' | 'manage'}> {
  const m = method.toUpperCase();
  const p = reqPath;

  if (
    p === '/auth/me' ||
    p === '/auth/logout' ||
    p === '/auth/change-password' ||
    p === '/auth/reauthenticate' ||
    p.startsWith('/auth/2fa/') ||
    p === '/sync/revision' ||
    (p === '/bootstrap' && m === 'GET')
  ) {
    return [];
  }

  if (
    (p === '/departments' ||
      p === '/designations' ||
      p === '/shifts' ||
      p === '/payment-methods') &&
    m === 'GET'
  ) {
    return [];
  }
  if (p === '/company-payment-accounts' && m === 'GET') {
    return [
      {module: 'payroll', level: 'view'},
      {module: 'payroll', level: 'manage'},
      {module: 'reports', level: 'view'},
      {module: 'system', level: 'manage'},
    ];
  }

  if (
    p === '/payment-methods' ||
    p.startsWith('/payment-methods/') ||
    p === '/company-payment-accounts' ||
    p.startsWith('/company-payment-accounts/') ||
    p === '/bank-advice-settings'
  ) {
    return [
      {module: 'payroll', level: 'manage'},
      {module: 'system', level: 'manage'},
    ];
  }

  if (p === '/disbursements' && m === 'GET') {
    return [
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/disbursements/batch' && m === 'PUT') {
    return [
      {module: 'payroll', level: 'manage'},
      {module: 'reports', level: 'manage'},
    ];
  }

  if (p === '/loans' && m === 'GET') {
    return [
      {module: 'loans', level: 'view'},
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/loans' || p.startsWith('/loans/')) {
    return [{module: 'loans', level: 'manage'}];
  }

  if (p === '/leaves/preview-days' && m === 'POST') {
    return [{module: 'leaves', level: 'view'}];
  }
  if ((p === '/leaves' || p.startsWith('/leaves/')) && m === 'GET') {
    return [
      {module: 'leaves', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/leaves' || p.startsWith('/leaves/')) {
    return [{module: 'leaves', level: 'manage'}];
  }

  if ((p === '/increments' || p.startsWith('/increments/')) && m === 'GET') {
    return [
      {module: 'increments', level: 'view'},
      {module: 'employees', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/increments' || p.startsWith('/increments/')) {
    return [{module: 'increments', level: 'manage'}];
  }

  if ((p === '/settlements' || p.startsWith('/settlements/')) && m === 'GET') {
    return [
      {module: 'settlements', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/settlements' || p.startsWith('/settlements/')) {
    return [{module: 'settlements', level: 'manage'}];
  }
  if ((p === '/leave-types' || p.startsWith('/leave-types/') || p === '/leave-credits' || p.startsWith('/leave-credits/')) && m === 'GET') {
    return [
      {module: 'leaves', level: 'view'},
      {module: 'employees', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/leave-types' || p.startsWith('/leave-types/') || p === '/leave-credits' || p.startsWith('/leave-credits/')) {
    return [{module: 'leaves', level: 'manage'}];
  }
  if ((p === '/recurring-items' || p.startsWith('/recurring-items/') || p === '/arrears' || p.startsWith('/arrears/') || p === '/pf-ledger' || p.startsWith('/pf-ledger/')) && m === 'GET') {
    return [
      {module: 'payroll', level: 'view'},
      {module: 'employees', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/recurring-items' || p.startsWith('/recurring-items/') || p === '/arrears' || p.startsWith('/arrears/') || p === '/pf-ledger' || p.startsWith('/pf-ledger/')) {
    return [{module: 'payroll', level: 'manage'}];
  }
  if ((p === '/tds-challans' || p.startsWith('/tds-challans/')) && m === 'GET') {
    return [
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/tds-challans' || p.startsWith('/tds-challans/')) {
    return [{module: 'payroll', level: 'manage'}];
  }

  if (p === '/employees' && m === 'GET') {
    return [
      {module: 'employees', level: 'view'},
      {module: 'attendance', level: 'view'},
      {module: 'overtime', level: 'view'},
      {module: 'bonus', level: 'view'},
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/employees' || p.startsWith('/employees/')) {
    return [{module: 'employees', level: 'manage'}];
  }
  if ((p === '/employee-documents' || /^\/employee-documents\/\d+\/download$/.test(p)) && m === 'GET') {
    return [
      {module: 'employees', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/employee-documents' || p.startsWith('/employee-documents/')) {
    return [{module: 'employees', level: 'manage'}];
  }

  if (
    p === '/departments' ||
    p.startsWith('/departments/') ||
    p === '/designations' ||
    p.startsWith('/designations/') ||
    p === '/shifts' ||
    p.startsWith('/shifts/')
  ) {
    return [{module: 'organization', level: 'manage'}];
  }

  if (p === '/salary-grades' && m === 'GET') {
    return [
      {module: 'payroll', level: 'view'},
      {module: 'employees', level: 'view'},
      {module: 'employees', level: 'manage'},
    ];
  }
  if (p === '/salary-grades' || p.startsWith('/salary-grades/')) {
    return [{module: 'payroll', level: 'manage'}];
  }

  if (p === '/roster' || p.startsWith('/roster/')) {
    return [{module: 'attendance', level: 'manage'}];
  }

  if (p === '/attendance/cell' && m === 'PUT') {
    return [
      {module: 'attendance', level: 'manage'},
      {module: 'overtime', level: 'manage'},
    ];
  }
  if (p.startsWith('/attendance/')) {
    return [{module: 'attendance', level: 'manage'}];
  }

  if (p === '/adjustments' || p.startsWith('/adjustments/')) {
    return [
      {module: 'overtime', level: 'manage'},
      {module: 'bonus', level: 'manage'},
    ];
  }

  if (p === '/month-config' || p === '/month-config/toggle-lock') {
    return [{module: 'payroll', level: 'manage'}];
  }
  if (
    p === '/roles' ||
    p.startsWith('/roles/') ||
    p === '/users' ||
    p.startsWith('/users/') ||
    p === '/sessions' ||
    p.startsWith('/sessions/') ||
    p === '/security/logs'
  ) {
    return [{module: 'users_security', level: 'manage'}];
  }
  if (
    p === '/month-config/selective' ||
    p === '/backup' ||
    p === '/backup/db' ||
    p === '/restore' ||
    p === '/restore/db' ||
    p === '/system/reset-all' ||
    p === '/system/custom-reset' ||
    p === '/system/reset-summary'
  ) {
    return [{module: 'backup', level: 'manage'}];
  }
  if (p === '/system/onboarding/load-demo' || p === '/system/onboarding/skip') {
    return [
      {module: 'system', level: 'manage'},
      {module: 'backup', level: 'manage'},
    ];
  }

  if (p.startsWith('/employee-history/')) {
    return [
      {module: 'employees', level: 'view'},
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/employee-attendance-log') {
    return [
      {module: 'employees', level: 'view'},
      {module: 'attendance', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/reports/attendance') {
    return [
      {module: 'reports', level: 'view'},
      {module: 'attendance', level: 'view'},
    ];
  }
  if (p === '/reports/multi-month-summary' || p === '/reports/tds-ytd') {
    return [
      {module: 'reports', level: 'view'},
      {module: 'payroll', level: 'view'},
    ];
  }

  return [{module: 'system', level: 'manage'}];
}

function rbacMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const user = req.authUser;
  if (!user) {
    res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
    return;
  }
  if (user.role === 'admin') {
    next();
    return;
  }
  const requiredAny = getRequiredChecksForRoute(req.method, req.path);
  if (requiredAny.length === 0) {
    next();
    return;
  }
  const allowed = requiredAny.some((check) =>
    hasModulePermission(user.permissions, check.module, check.level)
  );
  if (!allowed) {
    res.status(403).json({
      error: msg(
        'এই কাজটি করার অনুমতি আপনার রোলে নেই।',
        'Your role does not have permission to access this resource.'
      ),
    });
    return;
  }
  next();
}

app.use('/api', (req, res, next) => {
  const method = req.method.toUpperCase();
  if (method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH') {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        const p = req.path;
        if (!p.startsWith('/auth/login') && !p.startsWith('/auth/logout') && !p.startsWith('/sync')) {
          bumpDataRevision();
        }
      }
    });
  }
  next();
});

app.use('/api', requireAuth, rbacMiddleware);

app.get('/api/sync/revision', (_req: AuthenticatedRequest, res) => {
  try {
    const {revision, lastModifiedAt} = getCurrentDataRevision();
    res.json({revision, lastModifiedAt});
  } catch {
    res.status(500).json({error: 'Failed to read sync revision.'});
  }
});

app.get('/api/auth/me', (req: AuthenticatedRequest, res) => {
  res.json({user: req.authUser});
});

app.post('/api/auth/logout', (req: AuthenticatedRequest, res) => {
  try {
    const meta = extractClientMeta(req);
    const isIdle = req.body?.reason === 'idle';
    if (req.authSessionJti) {
      revokeSessionByJti(req.authSessionJti);
    }
    if (req.authUser) {
      recordLoginHistory({
        userId: req.authUser.id || null,
        username: req.authUser.username,
        eventType: isIdle ? 'IDLE_LOGOUT' : 'LOGOUT',
        details: isIdle
          ? 'Signed out automatically due to inactivity timeout'
          : 'Signed out by user',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }
    clearSessionCookie(res);
    res.json({success: true});
  } catch {
    clearSessionCookie(res);
    res.json({success: true});
  }
});

app.post('/api/auth/reauthenticate', (req: AuthenticatedRequest, res) => {
  try {
    const authUser = req.authUser;
    const sessionJti = req.authSessionJti;
    if (!authUser || !sessionJti) {
      res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
      return;
    }

    const meta = extractClientMeta(req);
    const rateKey = `reauth:${meta.ipAddress || 'unknown'}:${authUser.username}`;
    const rateStatus = isAuthRateLimited(rateKey);
    if (rateStatus.limited) {
      res.status(429).json({
        error: msg(
          `অতিরিক্ত ভুল যাচাই চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। ${rateStatus.remainingMins} মিনিট পর চেষ্টা করুন।`,
          `Too many failed verification attempts. Wait ${rateStatus.remainingMins} minute(s).`
        ),
      });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!password) {
      res.status(400).json({error: msg('বর্তমান পাসওয়ার্ড লিখুন।', 'Enter your current password.')});
      return;
    }

    const envPasscode = getConfiguredAdminPasscode();
    const userRow = authUser.id > 0 ? findUserById(authUser.id) : null;

    let passwordOk = false;
    if (req.isEnvAdmin) {
      passwordOk = Boolean(envPasscode) && verifyConstantTimePasscode(password, envPasscode);
    } else if (userRow) {
      passwordOk =
        verifyPassword(password, userRow.passwordHash) ||
        (Boolean(envPasscode) &&
          userRow.username.toLowerCase() === 'admin' &&
          verifyConstantTimePasscode(password, envPasscode));
    }

    if (!passwordOk) {
      recordAuthFailure(rateKey);
      recordLoginHistory({
        userId: authUser.id || null,
        username: authUser.username,
        eventType: 'REAUTH_FAILED',
        details: 'Incorrect password during sensitive action verification',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      res.status(400).json({
        error: msg('বর্তমান পাসওয়ার্ড সঠিক নয়।', 'Current password is incorrect.'),
      });
      return;
    }

    if (userRow?.totpEnabled && userRow.totpSecretEnc) {
      if (!code) {
        res.status(400).json({
          requires2fa: true,
          error: msg(
            '৬-ডিজিটের Authenticator কোড বা ব্যাকআপ কোড লিখুন।',
            'Enter your 6-digit authenticator or backup code.'
          ),
        });
        return;
      }
      const secret = decryptTotpSecret(userRow.totpSecretEnc);
      const cleanDigits = code.replace(/\s|-/g, '');
      let totpOk = false;
      let backupUsed = false;
      let nextBackupHashes = userRow.totpBackupCodesHash;
      if (secret && /^\d{6}$/.test(cleanDigits)) {
        totpOk = verifyTotpCode(secret, cleanDigits, 1);
      }
      if (!totpOk) {
        const backupRes = verifyAndConsumeBackupCode(code, userRow.totpBackupCodesHash);
        if (backupRes.matched) {
          totpOk = true;
          backupUsed = true;
          nextBackupHashes = backupRes.remainingHashes;
        }
      }
      if (!totpOk) {
        recordAuthFailure(rateKey);
        recordLoginHistory({
          userId: userRow.id,
          username: userRow.username,
          eventType: 'REAUTH_FAILED',
          details: 'Invalid 2FA code during sensitive action verification',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(400).json({
          requires2fa: true,
          error: msg('২এফএ (Authenticator) কোড সঠিক নয়।', 'Invalid 2FA verification code.'),
        });
        return;
      }
      if (backupUsed) {
        db.prepare('UPDATE users SET totpBackupCodesHash = ?, updatedAt = ? WHERE id = ?').run(
          JSON.stringify(nextBackupHashes),
          new Date().toISOString(),
          userRow.id
        );
        recordLoginHistory({
          userId: userRow.id,
          username: userRow.username,
          eventType: 'TOTP_BACKUP_USED',
          details: `Used backup recovery code during re-authentication (${nextBackupHashes.length} remaining)`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      }
    }

    clearAuthFailures(rateKey);
    const issued = signReauthToken({sessionJti, userId: authUser.id});
    recordLoginHistory({
      userId: authUser.id || null,
      username: authUser.username,
      eventType: 'REAUTH_SUCCESS',
      details: 'Verified identity for sensitive action',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    res.json(issued);
  } catch {
    res.status(500).json({error: msg('পুনরায় যাচাই করা যায়নি।', 'Failed to re-authenticate.')});
  }
});

app.post('/api/auth/2fa/setup', (req: AuthenticatedRequest, res) => {
  try {
    const authUser = req.authUser;
    if (!authUser) {
      res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
      return;
    }
    if (req.isEnvAdmin || authUser.id <= 0) {
      res.status(400).json({
        error: msg(
          'সার্ভার এনভায়রনমেন্ট-ভিত্তিক অস্থায়ী অ্যাডমিনের জন্য ২এফএ সেটআপ করতে ডাটাবেসে একটি "admin" ইউজার থাকা প্রয়োজন।',
          'Database user account is required to enable persistent 2FA.'
        ),
      });
      return;
    }
    const settings = getSettings();
    const secret = generateTotpSecret();
    const issuer = settings.factoryName || 'Corporate HR & Payroll';
    const otpauthUri = buildOtpAuthUri({
      secret,
      username: authUser.username,
      issuer,
    });
    const setupToken = signTotpSetupToken(authUser.id, secret);
    res.json({secret, otpauthUri, setupToken});
  } catch {
    res.status(500).json({error: msg('২এফএ সেটআপ শুরু করা যায়নি।', 'Failed to initialize 2FA setup.')});
  }
});

app.post('/api/auth/2fa/verify-enable', (req: AuthenticatedRequest, res) => {
  try {
    const authUser = req.authUser;
    if (!authUser || req.isEnvAdmin || authUser.id <= 0) {
      res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
      return;
    }

    const setupToken = typeof req.body?.setupToken === 'string' ? req.body.setupToken.trim() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';

    const userRow = findUserById(authUser.id);
    if (!userRow) {
      res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
      return;
    }

    const envPasscode = getConfiguredAdminPasscode();
    const passwordOk =
      verifyPassword(currentPassword, userRow.passwordHash) ||
      (Boolean(envPasscode) &&
        userRow.username.toLowerCase() === 'admin' &&
        verifyConstantTimePasscode(currentPassword, envPasscode));
    if (!passwordOk) {
      res.status(400).json({error: msg('বর্তমান পাসওয়ার্ড সঠিক নয়।', 'Current password is incorrect.')});
      return;
    }

    const secret = verifyTotpSetupToken(setupToken, authUser.id);
    if (!secret) {
      res.status(400).json({
        error: msg(
          '২এফএ সেটআপ সেশন মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে নতুন QR কোড তৈরি করুন।',
          '2FA setup session expired. Please generate a new QR code.'
        ),
      });
      return;
    }

    if (!verifyTotpCode(secret, code, 1)) {
      res.status(400).json({
        error: msg(
          'Authenticator অ্যাপের ৬-ডিজিট কোডটি সঠিক নয়। অনুগ্রহ করে আবার দেখে লিখুন।',
          'Invalid 6-digit code from your authenticator app. Please check the time sync and try again.'
        ),
      });
      return;
    }

    const backupCodes = generateBackupCodes(8);
    const backupHashes = hashBackupCodes(backupCodes);
    const secretEnc = encryptTotpSecret(secret);
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE users
       SET totpEnabled = 1, totpSecretEnc = ?, totpBackupCodesHash = ?, totpEnabledAt = ?, updatedAt = ?
       WHERE id = ?`
    ).run(secretEnc, JSON.stringify(backupHashes), now, now, userRow.id);

    const meta = extractClientMeta(req);
    recordLoginHistory({
      userId: userRow.id,
      username: userRow.username,
      eventType: 'TOTP_ENABLED',
      details: 'Two-Factor Authentication (Authenticator) enabled',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'USER_2FA_ENABLED',
      msg(`${userRow.username} অ্যাকাউন্টে ২এফএ (2FA) চালু করেছেন`, `${userRow.username} enabled 2FA`),
      userRow.username,
      userRow.username
    );

    const updated = findUserById(userRow.id)!;
    res.json({success: true, user: toAuthUser(updated), backupCodes});
  } catch {
    res.status(500).json({error: msg('২এফএ চালু করা যায়নি।', 'Failed to enable 2FA.')});
  }
});

app.post('/api/auth/2fa/disable', (req: AuthenticatedRequest, res) => {
  try {
    const authUser = req.authUser;
    if (!authUser || req.isEnvAdmin || authUser.id <= 0) {
      res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

    const userRow = findUserById(authUser.id);
    if (!userRow || !userRow.totpEnabled || !userRow.totpSecretEnc) {
      res.status(400).json({error: msg('এই অ্যাকাউন্টে ২এফএ চালু নেই।', '2FA is not currently enabled.')});
      return;
    }

    const envPasscode = getConfiguredAdminPasscode();
    const passwordOk =
      verifyPassword(currentPassword, userRow.passwordHash) ||
      (Boolean(envPasscode) &&
        userRow.username.toLowerCase() === 'admin' &&
        verifyConstantTimePasscode(currentPassword, envPasscode));
    if (!passwordOk) {
      res.status(400).json({error: msg('বর্তমান পাসওয়ার্ড সঠিক নয়।', 'Current password is incorrect.')});
      return;
    }

    const secret = decryptTotpSecret(userRow.totpSecretEnc);
    const cleanDigits = code.replace(/\s|-/g, '');
    const totpOk =
      (secret && /^\d{6}$/.test(cleanDigits) && verifyTotpCode(secret, cleanDigits, 1)) ||
      verifyAndConsumeBackupCode(code, userRow.totpBackupCodesHash).matched;
    if (!totpOk) {
      res.status(400).json({
        error: msg(
          '২এফএ বন্ধ করতে সঠিক ৬-ডিজিট কোড বা ব্যাকআপ কোড দিন।',
          'Provide a valid 6-digit authenticator or backup code to disable 2FA.'
        ),
      });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE users
       SET totpEnabled = 0, totpSecretEnc = NULL, totpBackupCodesHash = '[]', totpEnabledAt = NULL, updatedAt = ?
       WHERE id = ?`
    ).run(now, userRow.id);

    const meta = extractClientMeta(req);
    recordLoginHistory({
      userId: userRow.id,
      username: userRow.username,
      eventType: 'TOTP_DISABLED',
      details: 'Two-Factor Authentication disabled by account owner',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'USER_2FA_DISABLED',
      msg(`${userRow.username} অ্যাকাউন্ট থেকে ২এফএ (2FA) বন্ধ করেছেন`, `${userRow.username} disabled 2FA`),
      userRow.username,
      userRow.username
    );

    const updated = findUserById(userRow.id)!;
    res.json({success: true, user: toAuthUser(updated)});
  } catch {
    res.status(500).json({error: msg('২এফএ বন্ধ করা যায়নি।', 'Failed to disable 2FA.')});
  }
});

app.post('/api/auth/2fa/regenerate-codes', (req: AuthenticatedRequest, res) => {
  try {
    const authUser = req.authUser;
    if (!authUser || req.isEnvAdmin || authUser.id <= 0) {
      res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

    const userRow = findUserById(authUser.id);
    if (!userRow || !userRow.totpEnabled || !userRow.totpSecretEnc) {
      res.status(400).json({error: msg('আগে ২এফএ (2FA) চালু করুন।', 'Enable 2FA first.')});
      return;
    }

    const envPasscode = getConfiguredAdminPasscode();
    const passwordOk =
      verifyPassword(currentPassword, userRow.passwordHash) ||
      (Boolean(envPasscode) &&
        userRow.username.toLowerCase() === 'admin' &&
        verifyConstantTimePasscode(currentPassword, envPasscode));
    if (!passwordOk) {
      res.status(400).json({error: msg('বর্তমান পাসওয়ার্ড সঠিক নয়।', 'Current password is incorrect.')});
      return;
    }

    const secret = decryptTotpSecret(userRow.totpSecretEnc);
    if (!secret || !verifyTotpCode(secret, code, 1)) {
      res.status(400).json({
        error: msg(
          'নতুন ব্যাকআপ কোড তৈরি করতে Authenticator অ্যাপের ৬-ডিজিট কোড দিন।',
          'Enter a valid 6-digit authenticator code to regenerate backup codes.'
        ),
      });
      return;
    }

    const backupCodes = generateBackupCodes(8);
    const backupHashes = hashBackupCodes(backupCodes);
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET totpBackupCodesHash = ?, updatedAt = ? WHERE id = ?').run(
      JSON.stringify(backupHashes),
      now,
      userRow.id
    );

    const updated = findUserById(userRow.id)!;
    res.json({success: true, user: toAuthUser(updated), backupCodes});
  } catch {
    res.status(500).json({error: msg('নতুন ব্যাকআপ কোড তৈরি করা যায়নি।', 'Failed to regenerate backup codes.')});
  }
});

app.post('/api/auth/change-password', (req: AuthenticatedRequest, res) => {
  try {
    const authUser = req.authUser;
    if (!authUser) {
      res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
      return;
    }
    if (req.isEnvAdmin) {
      res.status(400).json({
        error: msg(
          'সার্ভার এনভায়রনমেন্ট পাসকোডের পাসওয়ার্ড এখান থেকে পরিবর্তন করা যাবে না।',
          'Password for server-configured ADMIN_PASSCODE cannot be changed in the UI.'
        ),
      });
      return;
    }

    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.ok) {
      res.status(400).json({error: pwCheck.message});
      return;
    }

    const userRow = findUserById(authUser.id);
    if (!userRow || !verifyPassword(currentPassword, userRow.passwordHash)) {
      res.status(400).json({
        error: msg('বর্তমান পাসওয়ার্ড সঠিক নয়।', 'Current password is incorrect.'),
      });
      return;
    }
    if (userRow.mustChangePassword && verifyPassword(newPassword, userRow.passwordHash)) {
      res.status(400).json({
        error: msg(
          'নতুন পাসওয়ার্ড অস্থায়ী পাসওয়ার্ডের চেয়ে আলাদা হতে হবে।',
          'New password must be different from your temporary password.'
        ),
      });
      return;
    }

    const nextHash = hashPassword(newPassword);
    const nextTokenVersion = userRow.tokenVersion + 1;
    const now = new Date().toISOString();
    db.prepare(
      'UPDATE users SET passwordHash = ?, mustChangePassword = 0, tokenVersion = ?, updatedAt = ? WHERE id = ?'
    ).run(nextHash, nextTokenVersion, now, userRow.id);

    revokeAllSessionsForUser(userRow.id);
    const updatedUser = findUserById(userRow.id)!;
    const nextAuthUser = toAuthUser(updatedUser);
    const {token} = issueTrackedSession({
      user: nextAuthUser,
      tokenVersion: nextTokenVersion,
      req,
      isEnvAdmin: false,
    });

    const meta = extractClientMeta(req);
    recordLoginHistory({
      userId: userRow.id,
      username: userRow.username,
      eventType: 'PASSWORD_CHANGED',
      details: userRow.mustChangePassword
        ? 'Completed forced password reset'
        : 'Updated account password',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'USER_PASSWORD_CHANGE',
      msg(
        `${userRow.username} নিজস্ব পাসওয়ার্ড পরিবর্তন করেছেন`,
        `${userRow.username} updated their own password`
      ),
      userRow.username,
      userRow.username
    );

    setSessionCookie(res, token);
    res.json({success: true, token, user: nextAuthUser});
  } catch {
    res.status(500).json({error: msg('পাসওয়ার্ড পরিবর্তন করা যায়নি।', 'Failed to update password.')});
  }
});

// 0B. Custom Roles & Permission Matrix CRUD (System Admin)
app.get('/api/roles', requireAnyPermission([{module: 'users_security', level: 'manage'}]), (_req, res) => {
  try {
    res.json({roles: listRoles()});
  } catch {
    res.status(500).json({error: msg('রোল তালিকা লোড করা যায়নি।', 'Failed to load roles.')});
  }
});

app.post('/api/roles', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const nameEn = sanitizeString(req.body?.nameEn, 60);
    const nameBn = sanitizeString(req.body?.nameBn, 60) || nameEn;
    const descriptionEn = sanitizeString(req.body?.descriptionEn, 180);
    const descriptionBn = sanitizeString(req.body?.descriptionBn, 180) || descriptionEn;
    const rawSlug = sanitizeString(req.body?.slug, 40) || nameEn;
    const slug = normalizeRoleSlug(rawSlug);

    if (!nameEn) {
      res.status(400).json({error: msg('রোলের নাম অবশ্যই দিতে হবে।', 'Role name is required.')});
      return;
    }
    if (!slug || slug.length < 2 || !/^[a-z0-9][a-z0-9_-]*$/.test(slug)) {
      res.status(400).json({
        error: msg(
          'রোলের ইংরেজি স্লাগ ২-৪০ অক্ষরের হতে হবে (ইংরেজি অক্ষর, সংখ্যা, _ বা -)।',
          'Role key must be 2-40 characters (letters, numbers, _, -).'
        ),
      });
      return;
    }
    if (findRoleBySlug(slug)) {
      res.status(409).json({
        error: msg(`"${slug}" রোলটি ইতিমধ্যেই বিদ্যমান।`, `Role "${slug}" already exists.`),
      });
      return;
    }

    const permissions = normalizeRolePermissions(req.body?.permissions);
    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO roles (slug, nameEn, nameBn, descriptionEn, descriptionBn, isSystem, permissions, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(slug, nameEn, nameBn, descriptionEn, descriptionBn, JSON.stringify(permissions), now, now);

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'ROLE_CREATE',
      msg(
        `${req.authUser?.username || 'admin'} নতুন কাস্টম রোল তৈরি করেছেন: ${nameEn} (${slug})`,
        `${req.authUser?.username || 'admin'} created custom role ${nameEn} (${slug})`
      ),
      req.authUser?.username || 'admin',
      slug
    );

    const created = findRoleById(Number(info.lastInsertRowid));
    res.status(201).json({role: created, roles: listRoles()});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('রোল তৈরি করা যায়নি।', 'Failed to create role.')});
  }
});

app.put('/api/roles/:id', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ রোল আইডি।', 'Invalid role ID.')});
      return;
    }
    const current = findRoleById(id);
    if (!current) {
      res.status(404).json({error: msg('রোল খুঁজে পাওয়া যায়নি।', 'Role not found.')});
      return;
    }

    const nameEn = sanitizeString(req.body?.nameEn ?? current.nameEn, 60) || current.nameEn;
    const nameBn = sanitizeString(req.body?.nameBn ?? current.nameBn, 60) || nameEn;
    const descriptionEn = sanitizeString(req.body?.descriptionEn ?? current.descriptionEn, 180);
    const descriptionBn = sanitizeString(req.body?.descriptionBn ?? current.descriptionBn, 180);
    const permissions =
      current.slug === 'admin'
        ? {...FULL_ADMIN_PERMISSIONS}
        : normalizeRolePermissions(req.body?.permissions, current.permissions);

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE roles
       SET nameEn = ?, nameBn = ?, descriptionEn = ?, descriptionBn = ?, permissions = ?, updatedAt = ?
       WHERE id = ?`
    ).run(nameEn, nameBn, descriptionEn, descriptionBn, JSON.stringify(permissions), now, id);

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'ROLE_UPDATE',
      msg(
        `${req.authUser?.username || 'admin'} রোল পারমিশন আপডেট করেছেন: ${current.slug}`,
        `${req.authUser?.username || 'admin'} updated role permissions for ${current.slug}`
      ),
      req.authUser?.username || 'admin',
      current.slug
    );

    const updated = findRoleById(id);
    res.json({role: updated, roles: listRoles()});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('রোল আপডেট করা যায়নি।', 'Failed to update role.')});
  }
});

app.delete('/api/roles/:id', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ রোল আইডি।', 'Invalid role ID.')});
      return;
    }
    const current = findRoleById(id);
    if (!current) {
      res.status(404).json({error: msg('রোল খুঁজে পাওয়া যায়নি।', 'Role not found.')});
      return;
    }
    if (current.isSystem || current.slug === 'admin') {
      res.status(409).json({
        error: msg('সিস্টেমের ডিফল্ট রোল মুছে ফেলা যাবে না।', 'Built-in system roles cannot be deleted.'),
      });
      return;
    }
    const assignedCount = countUsersWithRole(current.slug);
    if (assignedCount > 0) {
      res.status(409).json({
        error: msg(
          `এই রোলে এখনো ${assignedCount} জন ইউজার যুক্ত আছেন। আগে তাদের রোল পরিবর্তন করুন।`,
          `Cannot delete this role while ${assignedCount} user(s) are assigned to it.`
        ),
      });
      return;
    }

    db.prepare('DELETE FROM roles WHERE id = ?').run(id);
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'ROLE_DELETE',
      msg(
        `${req.authUser?.username || 'admin'} কাস্টম রোল মুছে ফেলেছেন: ${current.slug}`,
        `${req.authUser?.username || 'admin'} deleted custom role ${current.slug}`
      ),
      req.authUser?.username || 'admin',
      current.slug
    );
    res.json({success: true, roles: listRoles()});
  } catch {
    res.status(500).json({error: msg('রোল মুছে ফেলা যায়নি।', 'Failed to delete role.')});
  }
});

// 0C. Admin User & Access Control Management
app.get('/api/users', requireAnyPermission([{module: 'users_security', level: 'manage'}]), (_req, res) => {
  try {
    res.json({users: listUsers(), roles: listRoles()});
  } catch {
    res.status(500).json({error: msg('ইউজার তালিকা লোড করা যায়নি।', 'Failed to load users.')});
  }
});

app.post('/api/users', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const username = sanitizeString(req.body?.username, 40);
    const displayName = sanitizeString(req.body?.displayName, 100);
    const roleSlug = normalizeRoleSlug(req.body?.role);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const isActive = req.body?.isActive !== false ? 1 : 0;
    const mustChangePassword = req.body?.mustChangePassword ? 1 : 0;

    if (!isValidUsername(username)) {
      res.status(400).json({
        error: msg(
          'ইউজারনেম ৩–৪০ অক্ষরের হতে হবে (ইংরেজি অক্ষর, সংখ্যা, _, ., -)।',
          'Username must be 3-40 characters (letters, numbers, _, ., -).'
        ),
      });
      return;
    }
    if (!displayName) {
      res.status(400).json({error: msg('পূর্ণ নাম অবশ্যই দিতে হবে।', 'Display name is required.')});
      return;
    }
    const roleDef = roleSlug ? findRoleBySlug(roleSlug) : null;
    if (!roleDef) {
      res.status(400).json({error: msg('সঠিক রোল নির্বাচন করুন।', 'Select a valid role.')});
      return;
    }
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.ok) {
      res.status(400).json({error: pwCheck.message});
      return;
    }

    if (findUserByUsername(username)) {
      res.status(409).json({
        error: msg(`এই ইউজারনেম (${username}) ইতিমধ্যেই ব্যবহৃত হচ্ছে।`, `Username "${username}" already exists.`),
      });
      return;
    }

    const allowedDepartments =
      roleDef.slug === 'admin' ? [] : parseAllowedDepartments(req.body?.allowedDepartments);

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO users (
           username, displayName, role, passwordHash, isActive, allowedDepartments,
           mustChangePassword, failedLoginAttempts, lockedUntil, lastLoginAt, tokenVersion, createdAt, updatedAt
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, 1, ?, ?)`
      )
      .run(
        username,
        displayName,
        roleDef.slug,
        hashPassword(password),
        isActive,
        JSON.stringify(allowedDepartments),
        mustChangePassword,
        now,
        now
      );

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'USER_CREATE',
      msg(
        `${req.authUser?.username || 'admin'} নতুন ইউজার যুক্ত করেছেন: ${username} (${roleDef.slug})`,
        `${req.authUser?.username || 'admin'} created user ${username} (${roleDef.slug})`
      ),
      req.authUser?.username || 'admin',
      username
    );

    const created = findUserById(Number(info.lastInsertRowid));
    res.status(201).json({
      user: created ? toAuthUser(created) : null,
      users: listUsers(),
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('ইউজার তৈরি করা যায়নি।', 'Failed to create user.')});
  }
});

app.put('/api/users/:id', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ ইউজার আইডি।', 'Invalid user ID.')});
      return;
    }
    const current = findUserById(id);
    if (!current) {
      res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
      return;
    }

    const displayName = sanitizeString(req.body?.displayName ?? current.displayName, 100);
    const requestedRoleSlug =
      req.body?.role !== undefined ? normalizeRoleSlug(req.body.role) : current.role;
    const roleDef = requestedRoleSlug ? findRoleBySlug(requestedRoleSlug) : null;
    const isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : current.isActive;
    const newPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    const mustChangePassword =
      req.body?.mustChangePassword !== undefined
        ? Boolean(req.body.mustChangePassword)
        : current.mustChangePassword;

    if (!displayName) {
      res.status(400).json({error: msg('পূর্ণ নাম খালি রাখা যাবে না।', 'Display name cannot be empty.')});
      return;
    }
    if (!roleDef) {
      res.status(400).json({error: msg('সঠিক রোল নির্বাচন করুন।', 'Select a valid role.')});
      return;
    }
    if (newPassword) {
      const pwCheck = validatePasswordStrength(newPassword);
      if (!pwCheck.ok) {
        res.status(400).json({error: pwCheck.message});
        return;
      }
    }

    const wasActiveAdmin = current.role === 'admin' && current.isActive;
    const willBeActiveAdmin = roleDef.slug === 'admin' && isActive;
    if (wasActiveAdmin && !willBeActiveAdmin && countActiveAdmins() <= 1) {
      res.status(409).json({
        error: msg(
          'সিস্টেমে অন্তত একজন সক্রিয় অ্যাডমিন থাকতে হবে।',
          'Cannot deactivate or demote the last active Admin account.'
        ),
      });
      return;
    }
    if (req.authUser?.id === id && !isActive) {
      res.status(409).json({
        error: msg('আপনি নিজের অ্যাকাউন্ট নিষ্ক্রিয় করতে পারবেন না।', 'You cannot deactivate your own account.'),
      });
      return;
    }

    const allowedDepartments =
      roleDef.slug === 'admin'
        ? []
        : req.body?.allowedDepartments !== undefined
          ? parseAllowedDepartments(req.body.allowedDepartments)
          : current.allowedDepartments;

    const passwordHash = newPassword ? hashPassword(newPassword) : current.passwordHash;
    const shouldBumpTokenVersion = Boolean(newPassword) || !isActive || roleDef.slug !== current.role;
    const tokenVersion = shouldBumpTokenVersion ? current.tokenVersion + 1 : current.tokenVersion;
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE users
       SET displayName = ?, role = ?, passwordHash = ?, isActive = ?, allowedDepartments = ?,
           mustChangePassword = ?, tokenVersion = ?, updatedAt = ?
       WHERE id = ?`
    ).run(
      displayName,
      roleDef.slug,
      passwordHash,
      isActive ? 1 : 0,
      JSON.stringify(allowedDepartments),
      mustChangePassword ? 1 : 0,
      tokenVersion,
      now,
      id
    );

    if (!isActive || newPassword) {
      revokeAllSessionsForUser(id, req.authUser?.id === id ? req.authSessionJti : undefined);
    }

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'USER_UPDATE',
      msg(
        `${req.authUser?.username || 'admin'} ইউজার আপডেট করেছেন: ${current.username} (${roleDef.slug})`,
        `${req.authUser?.username || 'admin'} updated user ${current.username} (${roleDef.slug})`
      ),
      req.authUser?.username || 'admin',
      current.username
    );

    const updated = findUserById(id);
    res.json({
      user: updated ? toAuthUser(updated) : null,
      users: listUsers(),
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('ইউজার আপডেট করা যায়নি।', 'Failed to update user.')});
  }
});

app.post('/api/users/:id/toggle-status', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ ইউজার আইডি।', 'Invalid user ID.')});
      return;
    }
    const current = findUserById(id);
    if (!current) {
      res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
      return;
    }
    const nextActive = !current.isActive;
    if (req.authUser?.id === id && !nextActive) {
      res.status(409).json({
        error: msg('আপনি নিজের অ্যাকাউন্ট নিষ্ক্রিয় করতে পারবেন না।', 'You cannot deactivate your own account.'),
      });
      return;
    }
    if (current.role === 'admin' && current.isActive && !nextActive && countActiveAdmins() <= 1) {
      res.status(409).json({
        error: msg(
          'সিস্টেমে অন্তত একজন সক্রিয় অ্যাডমিন থাকতে হবে।',
          'Cannot deactivate the last active Admin account.'
        ),
      });
      return;
    }

    const nextVersion = nextActive ? current.tokenVersion : current.tokenVersion + 1;
    db.prepare(
      'UPDATE users SET isActive = ?, tokenVersion = ?, updatedAt = ? WHERE id = ?'
    ).run(nextActive ? 1 : 0, nextVersion, new Date().toISOString(), id);

    if (!nextActive) {
      revokeAllSessionsForUser(id);
    }

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'USER_STATUS_TOGGLE',
      msg(
        `${req.authUser?.username || 'admin'} ইউজার ${current.username}-কে ${nextActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করেছেন`,
        `${req.authUser?.username || 'admin'} ${nextActive ? 'activated' : 'deactivated'} user ${current.username}`
      ),
      req.authUser?.username || 'admin',
      current.username
    );
    res.json({users: listUsers()});
  } catch {
    res.status(500).json({error: msg('অবস্থা পরিবর্তন করা যায়নি।', 'Failed to toggle user status.')});
  }
});

app.post('/api/users/:id/unlock', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const current = Number.isInteger(id) && id > 0 ? findUserById(id) : null;
    if (!current) {
      res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
      return;
    }
    db.prepare(
      'UPDATE users SET failedLoginAttempts = 0, lockedUntil = NULL, updatedAt = ? WHERE id = ?'
    ).run(new Date().toISOString(), id);
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'USER_UNLOCK',
      msg(
        `${req.authUser?.username || 'admin'} ইউজার ${current.username}-এর লকআউট আনলক করেছেন`,
        `${req.authUser?.username || 'admin'} unlocked user ${current.username}`
      ),
      req.authUser?.username || 'admin',
      current.username
    );
    res.json({users: listUsers()});
  } catch {
    res.status(500).json({error: msg('অ্যাকাউন্ট আনলক করা যায়নি।', 'Failed to unlock user.')});
  }
});

app.post('/api/users/:id/force-password-reset', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const current = Number.isInteger(id) && id > 0 ? findUserById(id) : null;
    if (!current) {
      res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
      return;
    }
    if (req.authUser?.id === id) {
      res.status(409).json({
        error: msg(
          'নিজের অ্যাকাউন্টে ফোর্স পাসওয়ার্ড রিসেট ব্যবহার না করে হেডার থেকে পাসওয়ার্ড পরিবর্তন করুন।',
          'Use Change Password from the header for your own account.'
        ),
      });
      return;
    }

    const tempPassword = typeof req.body?.tempPassword === 'string' ? req.body.tempPassword : '';
    let passwordHash = current.passwordHash;
    if (tempPassword) {
      const pwCheck = validatePasswordStrength(tempPassword);
      if (!pwCheck.ok) {
        res.status(400).json({error: pwCheck.message});
        return;
      }
      passwordHash = hashPassword(tempPassword);
    }

    const nextVersion = current.tokenVersion + 1;
    db.prepare(
      `UPDATE users
       SET passwordHash = ?, mustChangePassword = 1, tokenVersion = ?, updatedAt = ?
       WHERE id = ?`
    ).run(passwordHash, nextVersion, new Date().toISOString(), id);

    revokeAllSessionsForUser(id);

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'USER_FORCE_RESET',
      msg(
        `${req.authUser?.username || 'admin'} ইউজার ${current.username}-এর জন্য বাধ্যতামূলক পাসওয়ার্ড পরিবর্তন সেট করেছেন`,
        `${req.authUser?.username || 'admin'} required password change on next sign-in for ${current.username}`
      ),
      req.authUser?.username || 'admin',
      current.username
    );
    res.json({users: listUsers()});
  } catch {
    res.status(500).json({error: msg('ফোর্স পাসওয়ার্ড রিসেট সেট করা যায়নি।', 'Failed to force password reset.')});
  }
});

app.post('/api/users/:id/reset-2fa', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const current = Number.isInteger(id) && id > 0 ? findUserById(id) : null;
    if (!current) {
      res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
      return;
    }
    if (!current.totpEnabled) {
      res.status(400).json({error: msg('এই ইউজারের অ্যাকাউন্টে ২এফএ চালু নেই।', '2FA is not enabled for this user.')});
      return;
    }

    const nextVersion = current.tokenVersion + 1;
    db.prepare(
      `UPDATE users
       SET totpEnabled = 0, totpSecretEnc = NULL, totpBackupCodesHash = '[]', totpEnabledAt = NULL, tokenVersion = ?, updatedAt = ?
       WHERE id = ?`
    ).run(nextVersion, new Date().toISOString(), id);

    if (req.authUser?.id !== id) {
      revokeAllSessionsForUser(id);
    }

    const meta = extractClientMeta(req);
    recordLoginHistory({
      userId: current.id,
      username: current.username,
      eventType: 'TOTP_RESET',
      details: `2FA reset by admin (${req.authUser?.username || 'admin'})`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'USER_2FA_RESET',
      msg(
        `${req.authUser?.username || 'admin'} ইউজার ${current.username}-এর ২এফএ (2FA) রিসেট করেছেন`,
        `${req.authUser?.username || 'admin'} reset 2FA for user ${current.username}`
      ),
      req.authUser?.username || 'admin',
      current.username
    );

    res.json({users: listUsers()});
  } catch {
    res.status(500).json({error: msg('২এফএ রিসেট করা যায়নি।', 'Failed to reset user 2FA.')});
  }
});

app.post('/api/users/:id/revoke-sessions', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const current = Number.isInteger(id) && id > 0 ? findUserById(id) : null;
    if (!current) {
      res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
      return;
    }
    const exceptJti = req.authUser?.id === id ? req.authSessionJti : undefined;
    const revokedCount = revokeAllSessionsForUser(id, exceptJti);
    const meta = extractClientMeta(req);
    recordLoginHistory({
      userId: current.id,
      username: current.username,
      eventType: 'SESSION_REVOKED',
      details: `${revokedCount} active session(s) signed out by ${req.authUser?.username || 'admin'}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'SESSION_REVOKE_ALL',
      msg(
        `${req.authUser?.username || 'admin'} ইউজার ${current.username}-এর ${revokedCount}টি সেশন লগআউট করেছেন`,
        `${req.authUser?.username || 'admin'} signed out ${revokedCount} active session(s) for ${current.username}`
      ),
      req.authUser?.username || 'admin',
      current.username
    );
    res.json({
      revokedCount,
      sessions: listActiveSessions(req.authSessionJti),
    });
  } catch {
    res.status(500).json({error: msg('সেশন বাতিল করা যায়নি।', 'Failed to revoke user sessions.')});
  }
});

app.delete('/api/users/:id', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ ইউজার আইডি।', 'Invalid user ID.')});
      return;
    }
    if (req.authUser?.id === id) {
      res.status(409).json({
        error: msg('আপনি নিজের অ্যাকাউন্ট মুছে ফেলতে পারবেন না।', 'You cannot delete your own active account.'),
      });
      return;
    }
    const current = findUserById(id);
    if (!current) {
      res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
      return;
    }
    if (current.role === 'admin' && current.isActive && countActiveAdmins() <= 1) {
      res.status(409).json({
        error: msg(
          'সিস্টেমের শেষ সক্রিয় অ্যাডমিন অ্যাকাউন্ট মুছে ফেলা যাবে না।',
          'Cannot delete the last active Admin account.'
        ),
      });
      return;
    }

    revokeAllSessionsForUser(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'USER_DELETE',
      msg(
        `${req.authUser?.username || 'admin'} ইউজার মুছে ফেলেছেন: ${current.username}`,
        `${req.authUser?.username || 'admin'} deleted user ${current.username}`
      ),
      req.authUser?.username || 'admin',
      current.username
    );
    res.json({success: true, users: listUsers()});
  } catch {
    res.status(500).json({error: msg('ইউজার মুছে ফেলা যায়নি।', 'Failed to delete user.')});
  }
});

// 0D. Active Sessions & Security Logs (System Admin)
app.get('/api/sessions', requireAnyPermission([{module: 'users_security', level: 'manage'}]), (req: AuthenticatedRequest, res) => {
  try {
    res.json({sessions: listActiveSessions(req.authSessionJti)});
  } catch {
    res.status(500).json({error: msg('অ্যাক্টিভ সেশন লোড করা যায়নি।', 'Failed to load active sessions.')});
  }
});

app.post('/api/sessions/revoke-other', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const revokedCount = revokeOtherSessionsExcept(req.authSessionJti);
    const meta = extractClientMeta(req);
    recordLoginHistory({
      userId: req.authUser?.id ?? null,
      username: req.authUser?.username || 'admin',
      eventType: 'SESSION_REVOKED',
      details: `${revokedCount} other active session(s) signed out by ${req.authUser?.username || 'admin'}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'SESSION_REVOKE_OTHERS',
      msg(
        `${req.authUser?.username || 'admin'} বর্তমান সেশন বাদে অন্য ${revokedCount}টি সক্রিয় সেশন লগআউট করেছেন`,
        `${req.authUser?.username || 'admin'} signed out ${revokedCount} other active session(s)`
      ),
      req.authUser?.username || 'admin',
      ''
    );
    res.json({
      revokedCount,
      sessions: listActiveSessions(req.authSessionJti),
    });
  } catch {
    res.status(500).json({error: msg('অন্যান্য সেশন বাতিল করা যায়নি।', 'Failed to revoke other sessions.')});
  }
});

app.delete('/api/sessions/:jti', requireAnyPermission([{module: 'users_security', level: 'manage'}]), (req: AuthenticatedRequest, res) => {
  try {
    const jti = sanitizeString(req.params.jti, 80);
    if (!jti) {
      res.status(400).json({error: msg('অবৈধ সেশন আইডি।', 'Invalid session ID.')});
      return;
    }
    if (jti === req.authSessionJti) {
      res.status(409).json({
        error: msg(
          'আপনার নিজের বর্তমান সেশন এখান থেকে বাতিল করতে পারবেন না; হেডার থেকে Sign Out ব্যবহার করুন।',
          'Cannot revoke your current active session here; use Sign Out in the header.'
        ),
      });
      return;
    }
    const result = revokeSessionByJti(jti);
    if (result.changed === 0) {
      res.status(404).json({error: msg('সক্রিয় সেশনটি খুঁজে পাওয়া যায়নি।', 'Active session not found.')});
      return;
    }
    const meta = extractClientMeta(req);
    recordLoginHistory({
      userId: result.session?.userId ?? null,
      username: result.session?.username || 'unknown',
      eventType: 'SESSION_REVOKED',
      details: `Session revoked remotely by ${req.authUser?.username || 'admin'}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'SESSION_REVOKED',
      msg(
        `${req.authUser?.username || 'admin'} ইউজার ${result.session?.username || ''}-এর একটি সেশন বাতিল করেছেন`,
        `${req.authUser?.username || 'admin'} revoked a session for ${result.session?.username || ''}`
      ),
      req.authUser?.username || 'admin',
      result.session?.username || ''
    );
    res.json({success: true, sessions: listActiveSessions(req.authSessionJti)});
  } catch {
    res.status(500).json({error: msg('সেশন বাতিল করা যায়নি।', 'Failed to revoke session.')});
  }
});

app.get('/api/security/logs', requireAnyPermission([{module: 'users_security', level: 'manage'}]), (req, res) => {
  try {
    const rawLimit = Number(req.query.limit);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(LOG_DISPLAY_LIMITS.securityLogsApi, Math.floor(rawLimit))
        : LOG_DISPLAY_LIMITS.securityLogsApi;
    const username = typeof req.query.username === 'string' ? req.query.username.trim().slice(0, 60) : '';
    const rawUserId = Number(req.query.userId);
    const userId = Number.isFinite(rawUserId) && rawUserId > 0 ? Math.floor(rawUserId) : null;

    res.json({
      loginHistory: listLoginHistory(limit, username || userId ? {userId, username} : undefined),
      securityAuditLogs: listSecurityAuditLogs(limit, username ? {username} : undefined),
    });
  } catch {
    res.status(500).json({error: msg('সিকিউরিটি লগ লোড করা যায়নি।', 'Failed to load security logs.')});
  }
});

// 1. Bootstrap endpoint for selected month/year
app.get('/api/bootstrap', (req: AuthenticatedRequest, res) => {
  try {
    const now = new Date();
    const year = Math.min(2100, Math.max(2000, Number(req.query.year) || now.getFullYear()));
    const month = Math.min(12, Math.max(1, Number(req.query.month) || now.getMonth() + 1));
    const monthKey = getMonthKey(year, month);

    const isAdmin = req.authUser?.role === 'admin';
    const perms = req.authUser?.permissions;
    const empVisibility = getEmployeeVisibilityForUser(req.authUser);
    const canSeePayrollOrReports =
      isAdmin ||
      hasModulePermission(perms, 'payroll', 'view') ||
      hasModulePermission(perms, 'payroll', 'manage') ||
      hasModulePermission(perms, 'reports', 'view') ||
      hasModulePermission(perms, 'system', 'manage');
    const canSeeAttendance =
      isAdmin ||
      hasModulePermission(perms, 'attendance', 'view') ||
      hasModulePermission(perms, 'overtime', 'view') ||
      hasModulePermission(perms, 'payroll', 'view') ||
      hasModulePermission(perms, 'reports', 'view') ||
      hasModulePermission(perms, 'dashboard', 'view');
    const canSeeAdjustments =
      isAdmin ||
      hasModulePermission(perms, 'overtime', 'view') ||
      hasModulePermission(perms, 'bonus', 'view') ||
      hasModulePermission(perms, 'payroll', 'view') ||
      hasModulePermission(perms, 'reports', 'view') ||
      hasModulePermission(perms, 'dashboard', 'view');

    runScheduledIncrementsThrottled();

    const settings = getSettings();
    const departments = listDepartments();
    const designations = listDesignations();
    const salaryGrades = empVisibility.canSeeSalary ? listSalaryGrades() : [];
    const shifts = listShifts();
    const paymentMethods = listPaymentMethods();
    const companyPaymentAccounts = canSeePayrollOrReports ? listCompanyPaymentAccounts() : [];
    const allEmployees = listEmployees();
    const scopedEmployees = filterEmployeesForUser(req.authUser, allEmployees);
    const employees = scopedEmployees.map((e) => redactEmployeeByPermissions(e, empVisibility));
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : null;

    const monthConfig = getOrCreateMonthConfig(year, month);
    const rawAttendance = canSeeAttendance ? getMonthAttendance(monthKey) : [];
    const rawRoster = canSeeAttendance ? getMonthRosterEntries(monthKey) : [];
    const rawAdjustments = canSeeAdjustments ? getMonthAdjustments(monthKey) : [];
    const rawDisbursements = canSeePayrollOrReports ? getMonthDisbursements(monthKey) : [];
    const canSeeLoans =
      isAdmin ||
      hasModulePermission(perms, 'loans', 'view') ||
      hasModulePermission(perms, 'payroll', 'view') ||
      hasModulePermission(perms, 'reports', 'view');
    const canSeeLeaves =
      isAdmin ||
      hasModulePermission(perms, 'leaves', 'view') ||
      hasModulePermission(perms, 'employees', 'view') ||
      hasModulePermission(perms, 'reports', 'view');
    const canSeeIncrements =
      isAdmin ||
      hasModulePermission(perms, 'increments', 'view') ||
      hasModulePermission(perms, 'employees', 'view') ||
      hasModulePermission(perms, 'reports', 'view');
    const canSeeSettlements =
      isAdmin ||
      hasModulePermission(perms, 'settlements', 'view') ||
      hasModulePermission(perms, 'employees', 'view') ||
      hasModulePermission(perms, 'reports', 'view');

    const rawLoans = canSeeLoans
      ? listLoans({monthKey, includeRepayments: true})
      : [];
    const leaveQuota = canSeeLeaves ? getLeaveQuotaConfig(year) : undefined;
    const rawLeaveRequests = canSeeLeaves ? listLeaveRequests(year) : [];
    const leaveBalances = canSeeLeaves ? computeEmployeeLeaveBalances(year, scopedEmployees) : [];
    const rawIncrements = canSeeIncrements ? listIncrements() : [];
    const rawSettlements = canSeeSettlements ? listSettlements() : [];
    const leaveTypes = canSeeLeaves ? listLeaveTypes(false) : [];
    const rawLeaveCredits = canSeeLeaves ? listLeaveCredits({year}) : [];
    const rawRecurringItems = canSeePayrollOrReports ? listRecurringItems() : [];
    const rawSalaryArrears = canSeePayrollOrReports ? listSalaryArrears() : [];
    const rawPfLedger = canSeePayrollOrReports || canSeeSettlements ? listPfLedger() : [];
    const tdsChallans = canSeePayrollOrReports && !allowedDepts ? listTdsChallans() : [];
    const frozenSalaryRows =
      monthConfig.isLocked && canSeePayrollOrReports && empVisibility.canSeeSalary
        ? Array.from(getMonthPayrollSnapshotMap(monthKey).values())
            .map((s) => s.snapshot)
            .filter((row) => !allowedEmpIds || allowedEmpIds.has(row.employee.employeeId))
            .sort((a, b) => a.serial - b.serial)
        : undefined;

    const canSeeEmpDocs =
      isAdmin ||
      hasModulePermission(perms, 'employees', 'view') ||
      hasModulePermission(perms, 'reports', 'view');
    const rawEmpDocSummary = canSeeEmpDocs ? listEmployeeDocumentSummary() : [];

    const attendance = allowedEmpIds
      ? rawAttendance.filter((a) => allowedEmpIds.has(a.employeeId))
      : rawAttendance;
    const rosterEntries = allowedEmpIds
      ? rawRoster.filter((r) => allowedEmpIds.has(r.employeeId))
      : rawRoster;
    const adjustments = allowedEmpIds
      ? rawAdjustments.filter((adj) => allowedEmpIds.has(adj.employeeId))
      : rawAdjustments;
    const disbursements = allowedEmpIds
      ? rawDisbursements.filter((d) => allowedEmpIds.has(d.employeeId))
      : rawDisbursements;
    const loans = allowedEmpIds
      ? rawLoans.filter((l) => allowedEmpIds.has(l.employeeId))
      : rawLoans;
    const leaveRequests = allowedEmpIds
      ? rawLeaveRequests.filter((lr) => allowedEmpIds.has(lr.employeeId))
      : rawLeaveRequests;
    const leaveCredits = allowedEmpIds
      ? rawLeaveCredits.filter((lc) => allowedEmpIds.has(lc.employeeId))
      : rawLeaveCredits;
    const increments = allowedEmpIds
      ? rawIncrements.filter((inc) => allowedEmpIds.has(inc.employeeId))
      : rawIncrements;
    const settlements = allowedEmpIds
      ? rawSettlements.filter((s) => allowedEmpIds.has(s.employeeId))
      : rawSettlements;
    const recurringItems = allowedEmpIds
      ? rawRecurringItems.filter((ri) => allowedEmpIds.has(ri.employeeId))
      : rawRecurringItems;
    const salaryArrears = allowedEmpIds
      ? rawSalaryArrears.filter((sa) => allowedEmpIds.has(sa.employeeId))
      : rawSalaryArrears;
    const pfLedger = allowedEmpIds
      ? rawPfLedger.filter((pf) => allowedEmpIds.has(pf.employeeId))
      : rawPfLedger;
    const employeeDocumentSummary = allowedEmpIds
      ? rawEmpDocSummary.filter((d) => allowedEmpIds.has(d.employeeId))
      : rawEmpDocSummary;

    const canSeeSecurityLogs =
      isAdmin ||
      hasModulePermission(perms, 'users_security', 'manage');
    const auditLogs = canSeeSecurityLogs
      ? db
          .prepare('SELECT id, monthKey, action, details, createdAt FROM audit_logs ORDER BY id DESC LIMIT ?')
          .all(LOG_DISPLAY_LIMITS.bootstrapAuditLogs)
      : db
          .prepare(
            `SELECT id, monthKey, action, details, createdAt
             FROM audit_logs
             WHERE action NOT LIKE 'USER_%' AND action NOT LIKE 'ROLE_%' AND action NOT LIKE 'AUTH_%' AND action NOT LIKE 'SESSION_%'
             ORDER BY id DESC LIMIT ?`
          )
          .all(LOG_DISPLAY_LIMITS.bootstrapAuditLogs);

    const {revision, lastModifiedAt} = getCurrentDataRevision();
    const onboarding = getOnboardingStatus();
    const canManageSystem =
      isAdmin ||
      hasModulePermission(perms, 'backup', 'manage') ||
      hasModulePermission(perms, 'system', 'manage');
    res.json({
      revision,
      lastModifiedAt,
      onboarding: {
        needsOnboardingChoice: canManageSystem && onboarding.needsOnboardingChoice,
        demoDbAvailable: onboarding.demoDbAvailable,
        status: onboarding.status,
      },
      settings,
      departments,
      designations,
      salaryGrades,
      shifts,
      paymentMethods,
      companyPaymentAccounts,
      employees,
      monthConfig,
      attendance,
      rosterEntries,
      adjustments,
      disbursements,
      loans,
      leaveQuota,
      leaveTypes,
      leaveCredits,
      leaveRequests,
      leaveBalances,
      increments,
      settlements,
      recurringItems,
      salaryArrears,
      pfLedger,
      tdsChallans,
      frozenSalaryRows,
      employeeDocumentSummary,
      auditLogs,
    });
  } catch (err) {
    console.error('Bootstrap error:', err);
    res.status(500).json({error: msg('ডাটা লোড করতে সমস্যা হয়েছে।', 'Failed to load application data.')});
  }
});

// 2. Employees CRUD
app.get('/api/employees', (req: AuthenticatedRequest, res) => {
  try {
    const empVisibility = getEmployeeVisibilityForUser(req.authUser);
    const scoped = filterEmployeesForUser(req.authUser, listEmployees());
    const employees = scoped.map((e) => redactEmployeeByPermissions(e, empVisibility));
    res.json({employees});
  } catch {
    res.status(500).json({error: msg('শ্রমিক তালিকা লোড করা যায়নি।', 'Failed to load employee list.')});
  }
});

app.post('/api/employees', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body as Partial<Employee>;
    const employeeId = sanitizeString(body.employeeId, 40);
    const name = sanitizeString(body.name, 120);
    const department = sanitizeString(body.department, 80);
    const designation = sanitizeString(body.designation, 80);
    const joiningDate = sanitizeString(body.joiningDate, 20) || new Date().toISOString().slice(0, 10);

    if (!employeeId) {
      res.status(400).json({error: msg('শ্রমিক আইডি (Employee ID) অবশ্যই দিতে হবে।', 'Employee ID is required.')});
      return;
    }
    if (!name) {
      res.status(400).json({error: msg('শ্রমিকের নাম অবশ্যই দিতে হবে।', 'Employee name is required.')});
      return;
    }
    if (!department || !designation) {
      res.status(400).json({
        error: msg('ডিপার্টমেন্ট ও পদবি অবশ্যই নির্বাচন করতে হবে।', 'Department and designation are required.'),
      });
      return;
    }

    const deptRecord = db
      .prepare('SELECT name FROM departments WHERE name = ?')
      .get(department) as {name: string} | undefined;
    if (!deptRecord) {
      res.status(400).json({
        error: msg(
          'নির্বাচিত ডিপার্টমেন্টটি সেটিংসে বিদ্যমান নেই। অনুগ্রহ করে সেটিংস থেকে ডিপার্টমেন্ট যোগ করুন।',
          'Selected department does not exist in Settings. Please add it in Settings first.'
        ),
      });
      return;
    }
    if (!assertDepartmentAccess(req, res, deptRecord.name)) return;

    const desigRecord = db
      .prepare('SELECT name FROM designations WHERE name = ?')
      .get(designation) as {name: string} | undefined;
    if (!desigRecord) {
      res.status(400).json({
        error: msg(
          'নির্বাচিত পদবিটি সেটিংসে বিদ্যমান নেই। অনুগ্রহ করে সেটিংস থেকে পদবি যোগ করুন।',
          'Selected designation does not exist in Settings. Please add it in Settings first.'
        ),
      });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM employees WHERE LOWER(employeeId) = LOWER(?)')
      .get(employeeId);
    if (existing) {
      res.status(409).json({
        error: msg(
          `এই শ্রমিক আইডি (${employeeId}) ইতিমধ্যেই বিদ্যমান আছে!`,
          `Employee ID (${employeeId}) already exists!`
        ),
      });
      return;
    }

    const basicSalary = assertNonNegativeNumber(body.basicSalary ?? 0, msg('মূল বেতন', 'Basic Salary'));
    const houseRent = assertNonNegativeNumber(body.houseRent ?? 0, msg('বাড়িভাড়া', 'House Rent'));
    const medicalAllowance = assertNonNegativeNumber(body.medicalAllowance ?? 0, msg('চিকিৎসা ভাতা', 'Medical Allowance'));
    const transportAllowance = assertNonNegativeNumber(body.transportAllowance ?? 0, msg('যাতায়াত ভাতা', 'Transport Allowance'));
    const otherAllowance = assertNonNegativeNumber(body.otherAllowance ?? 0, msg('অন্যান্য ভাতা', 'Other Allowance'));
    const status = body.status === 'Inactive' ? 'Inactive' : 'Active';
    const staffCategory: StaffCategory = normalizeStaffCategory(body.staffCategory);
    let salaryGradeId: number | null = null;
    if (body.salaryGradeId != null && Number.isInteger(Number(body.salaryGradeId)) && Number(body.salaryGradeId) > 0) {
      const gradeRow = db
        .prepare('SELECT id FROM salary_grades WHERE id = ?')
        .get(Number(body.salaryGradeId)) as {id: number} | undefined;
      if (gradeRow) {
        salaryGradeId = gradeRow.id;
      }
    }

    let defaultShiftId: number | null = null;
    if (body.defaultShiftId != null && Number.isInteger(Number(body.defaultShiftId)) && Number(body.defaultShiftId) > 0) {
      const shiftRow = db
        .prepare('SELECT id FROM shifts WHERE id = ?')
        .get(Number(body.defaultShiftId)) as {id: number} | undefined;
      if (shiftRow) {
        defaultShiftId = shiftRow.id;
      }
    }
    const defaultOffDays = parseDefaultOffDays(body.defaultOffDays);

    const photo = sanitizeImageDataUrl(body.photo, 2_500_000);
    const dob = sanitizeString(body.dob, 20);
    const gender = body.gender === 'Male' || body.gender === 'Female' || body.gender === 'Other' ? body.gender : '';
    const bloodGroup = sanitizeString(body.bloodGroup, 10);
    const emergencyContactName = sanitizeString(body.emergencyContactName, 120);
    const emergencyContactMobile = sanitizeString(body.emergencyContactMobile, 40);
    const emergencyContactRelation = sanitizeString(body.emergencyContactRelation, 60);
    const nomineeName = sanitizeString(body.nomineeName, 120);
    const nomineeRelation = sanitizeString(body.nomineeRelation, 60);
    const nomineeMobile = sanitizeString(body.nomineeMobile, 40);
    const nomineeNid = sanitizeString(body.nomineeNid, 40);
    const education = sanitizeString(body.education, 100);
    const experienceDetails = sanitizeString(body.experienceDetails, 250);
    const punchCardId = sanitizeString(body.punchCardId, 40);
    const isNightAllowanceEligible = body.isNightAllowanceEligible !== false ? 1 : 0;
    const isAttendanceBonusEligible = body.isAttendanceBonusEligible !== false ? 1 : 0;
    const attendanceBonusAmount =
      body.attendanceBonusAmount !== null &&
      body.attendanceBonusAmount !== undefined &&
      String(body.attendanceBonusAmount).trim() !== ''
        ? assertNonNegativeNumber(body.attendanceBonusAmount, msg('হাজিরা বোনাসের পরিমাণ', 'Attendance Bonus Amount'))
        : null;
    const isPfEnrolled = body.isPfEnrolled !== false ? 1 : 0;
    const isTaxExempt = body.isTaxExempt ? 1 : 0;
    const monthlyTaxOverride =
      body.monthlyTaxOverride !== null &&
      body.monthlyTaxOverride !== undefined &&
      String(body.monthlyTaxOverride).trim() !== ''
        ? assertNonNegativeNumber(body.monthlyTaxOverride, msg('মাসিক কর নির্ধারণ', 'Monthly Tax Override'))
        : null;
    const isOvertimeEligible =
      body.isOvertimeEligible === undefined
        ? (getDefaultOtEligibilityForCategory(staffCategory) ? 1 : 0)
        : (body.isOvertimeEligible ? 1 : 0);
    const email = sanitizeString(body.email, 120);
    const validMarital: MaritalStatus[] = ['', 'Single', 'Married', 'Divorced', 'Widowed'];
    const maritalStatus: MaritalStatus = validMarital.includes(body.maritalStatus as MaritalStatus)
      ? (body.maritalStatus as MaritalStatus)
      : '';
    const nationality = sanitizeString(body.nationality, 60);
    const passportOrBirthNo = sanitizeString(body.passportOrBirthNo, 60);
    const religion = sanitizeString(body.religion, 40);
    const validEmpTypes: EmploymentType[] = ['permanent', 'probation', 'contractual', 'intern', 'part_time', 'daily_wage'];
    const employmentType: EmploymentType = validEmpTypes.includes(body.employmentType as EmploymentType)
      ? (body.employmentType as EmploymentType)
      : 'permanent';
    const confirmationDate = sanitizeString(body.confirmationDate, 20);
    const contractEndDate = sanitizeString(body.contractEndDate, 20);
    const noticePeriodDays =
      body.noticePeriodDays !== null &&
      body.noticePeriodDays !== undefined &&
      String(body.noticePeriodDays).trim() !== ''
        ? Math.min(365, Math.max(0, Math.floor(assertNonNegativeNumber(body.noticePeriodDays, msg('নোটিশ পিরিয়ড (দিন)', 'Notice Period (days)')))))
        : null;
    const workLocation = sanitizeString(body.workLocation, 100);
    const rawManagerId = sanitizeString(body.reportingManagerId, 40);
    const reportingManagerId =
      rawManagerId && rawManagerId.toLowerCase() !== employeeId.toLowerCase() ? rawManagerId : '';
    const tinNumber = sanitizeString(body.tinNumber, 40);
    const taxZone = sanitizeString(body.taxZone, 60);
    const pfJoinDate = sanitizeString(body.pfJoinDate, 20);
    const pfMemberId = sanitizeString(body.pfMemberId, 60);
    const allPaymentMethods = listPaymentMethods();
    let paymentMethodId: number | null = null;
    if (body.paymentMethodId != null && Number.isInteger(Number(body.paymentMethodId)) && Number(body.paymentMethodId) > 0) {
      const pm = allPaymentMethods.find((m) => m.id === Number(body.paymentMethodId));
      if (pm) paymentMethodId = pm.id;
    }
    const selectedMethod = paymentMethodId ? allPaymentMethods.find((m) => m.id === paymentMethodId) : undefined;
    const bankName =
      selectedMethod?.category === 'cash'
        ? ''
        : sanitizeString(body.bankName, 100) || (selectedMethod?.category === 'mfs' ? selectedMethod.nameEn : '');
    const branchName = selectedMethod?.category === 'cash' ? '' : sanitizeString(body.branchName, 100);
    const accountHolderName =
      selectedMethod?.category === 'cash' ? '' : sanitizeString(body.accountHolderName, 120) || name;
    const accountNumber = selectedMethod?.category === 'cash' ? '' : sanitizeString(body.accountNumber, 80);
    const routingNumber = selectedMethod?.category === 'cash' ? '' : sanitizeString(body.routingNumber, 30);
    const syncedBankInfo = sanitizeString(
      paymentMethodId
        ? formatStructuredBankSummary(
            {paymentMethodId, bankName, accountNumber, bankInfo: body.bankInfo},
            allPaymentMethods
          )
        : body.bankInfo,
      120
    );

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO employees (
          employeeId, name, guardianName, mobile, nidNumber, presentAddress, permanentAddress,
          staffCategory, salaryGradeId, defaultShiftId, defaultOffDays, department, designation, section, joiningDate, basicSalary, houseRent,
          medicalAllowance, transportAllowance, otherAllowance, bankInfo,
          paymentMethodId, bankName, branchName, accountHolderName, accountNumber, routingNumber,
          isNightAllowanceEligible, isAttendanceBonusEligible, attendanceBonusAmount,
          isPfEnrolled, isTaxExempt, monthlyTaxOverride, isOvertimeEligible, status,
          photo, dob, gender, bloodGroup, emergencyContactName, emergencyContactMobile, emergencyContactRelation,
          nomineeName, nomineeRelation, nomineeMobile, nomineeNid, education, experienceDetails, punchCardId,
          email, maritalStatus, nationality, passportOrBirthNo, religion,
          employmentType, confirmationDate, contractEndDate, noticePeriodDays, workLocation, reportingManagerId,
          tinNumber, taxZone, pfJoinDate, pfMemberId,
          createdAt, updatedAt
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?
        )`
      )
      .run(
        employeeId,
        name,
        sanitizeString(body.guardianName, 120),
        sanitizeString(body.mobile, 40),
        sanitizeString(body.nidNumber, 30),
        sanitizeString(body.presentAddress, 250),
        sanitizeString(body.permanentAddress, 250),
        staffCategory,
        salaryGradeId,
        defaultShiftId,
        JSON.stringify(defaultOffDays),
        department,
        designation,
        sanitizeString(body.section, 60),
        joiningDate,
        basicSalary,
        houseRent,
        medicalAllowance,
        transportAllowance,
        otherAllowance,
        syncedBankInfo,
        paymentMethodId,
        bankName,
        branchName,
        accountHolderName,
        accountNumber,
        routingNumber,
        isNightAllowanceEligible,
        isAttendanceBonusEligible,
        attendanceBonusAmount,
        isPfEnrolled,
        isTaxExempt,
        monthlyTaxOverride,
        isOvertimeEligible,
        status,
        photo,
        dob,
        gender,
        bloodGroup,
        emergencyContactName,
        emergencyContactMobile,
        emergencyContactRelation,
        nomineeName,
        nomineeRelation,
        nomineeMobile,
        nomineeNid,
        education,
        experienceDetails,
        punchCardId,
        email,
        maritalStatus,
        nationality,
        passportOrBirthNo,
        religion,
        employmentType,
        confirmationDate,
        contractEndDate,
        noticePeriodDays,
        workLocation,
        reportingManagerId,
        tinNumber,
        taxZone,
        pfJoinDate,
        pfMemberId,
        now,
        now
      );

    const created = listEmployees().find((e) => e.id === Number(info.lastInsertRowid));

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'EMPLOYEE_ADD',
      msg(`${employeeId} (${name}) যুক্ত করা হয়েছে`, `Added employee ${employeeId} (${name})`)
    );
    res.status(201).json({employee: created});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('শ্রমিক যোগ করা যায়নি।', 'Failed to add employee.')});
  }
});

app.put('/api/employees/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ শ্রমিক রেকর্ড আইডি।', 'Invalid employee record ID.')});
      return;
    }

    const current = db.prepare('SELECT * FROM employees WHERE id = ?').get(id) as unknown as Employee | undefined;
    if (!current) {
      res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, current.department)) return;

    const body = req.body as Partial<Employee>;
    const employeeId = sanitizeString(body.employeeId, 40);
    const name = sanitizeString(body.name, 120);
    const department = sanitizeString(body.department, 80);
    const designation = sanitizeString(body.designation, 80);

    if (!employeeId || !name || !department || !designation) {
      res.status(400).json({
        error: msg(
          'আইডি, নাম, ডিপার্টমেন্ট ও পদবি পূরণ করা আবশ্যক।',
          'Employee ID, name, department, and designation are required.'
        ),
      });
      return;
    }

    const deptRecord = db
      .prepare('SELECT name FROM departments WHERE name = ?')
      .get(department) as {name: string} | undefined;
    if (!deptRecord) {
      res.status(400).json({
        error: msg(
          'নির্বাচিত ডিপার্টমেন্টটি সেটিংসে বিদ্যমান নেই। অনুগ্রহ করে সেটিংস থেকে ডিপার্টমেন্ট যোগ করুন।',
          'Selected department does not exist in Settings. Please add it in Settings first.'
        ),
      });
      return;
    }
    if (!assertDepartmentAccess(req, res, deptRecord.name)) return;

    const desigRecord = db
      .prepare('SELECT name FROM designations WHERE name = ?')
      .get(designation) as {name: string} | undefined;
    if (!desigRecord) {
      res.status(400).json({
        error: msg(
          'নির্বাচিত পদবিটি সেটিংসে বিদ্যমান নেই। অনুগ্রহ করে সেটিংস থেকে পদবি যোগ করুন।',
          'Selected designation does not exist in Settings. Please add it in Settings first.'
        ),
      });
      return;
    }

    const dup = db
      .prepare('SELECT id FROM employees WHERE LOWER(employeeId) = LOWER(?) AND id != ?')
      .get(employeeId, id);
    if (dup) {
      res.status(409).json({
        error: msg(
          `এই শ্রমিক আইডি (${employeeId}) অন্য একজনের জন্য ব্যবহৃত হচ্ছে!`,
          `Employee ID (${employeeId}) is already assigned to another employee!`
        ),
      });
      return;
    }

    const basicSalary = assertNonNegativeNumber(body.basicSalary ?? 0, msg('মূল বেতন', 'Basic Salary'));
    const houseRent = assertNonNegativeNumber(body.houseRent ?? 0, msg('বাড়িভাড়া', 'House Rent'));
    const medicalAllowance = assertNonNegativeNumber(body.medicalAllowance ?? 0, msg('চিকিৎসা ভাতা', 'Medical Allowance'));
    const transportAllowance = assertNonNegativeNumber(body.transportAllowance ?? 0, msg('যাতায়াত ভাতা', 'Transport Allowance'));
    const otherAllowance = assertNonNegativeNumber(body.otherAllowance ?? 0, msg('অন্যান্য ভাতা', 'Other Allowance'));
    const status = body.status === 'Inactive' ? 'Inactive' : 'Active';
    const staffCategory: StaffCategory = normalizeStaffCategory(body.staffCategory);
    let salaryGradeId: number | null = null;
    if (body.salaryGradeId != null && Number.isInteger(Number(body.salaryGradeId)) && Number(body.salaryGradeId) > 0) {
      const gradeRow = db
        .prepare('SELECT id FROM salary_grades WHERE id = ?')
        .get(Number(body.salaryGradeId)) as {id: number} | undefined;
      if (gradeRow) {
        salaryGradeId = gradeRow.id;
      }
    }
    let defaultShiftId: number | null = null;
    if (body.defaultShiftId != null && Number.isInteger(Number(body.defaultShiftId)) && Number(body.defaultShiftId) > 0) {
      const shiftRow = db
        .prepare('SELECT id FROM shifts WHERE id = ?')
        .get(Number(body.defaultShiftId)) as {id: number} | undefined;
      if (shiftRow) {
        defaultShiftId = shiftRow.id;
      }
    }
    const defaultOffDays = parseDefaultOffDays(body.defaultOffDays);
    const joiningDate = sanitizeString(body.joiningDate, 20) || current.joiningDate;

    const photo = body.photo !== undefined ? sanitizeImageDataUrl(body.photo, 2_500_000) : sanitizeImageDataUrl(current.photo, 2_500_000);
    const dob = body.dob !== undefined ? sanitizeString(body.dob, 20) : (current.dob || '');
    const gender = body.gender === 'Male' || body.gender === 'Female' || body.gender === 'Other'
      ? body.gender
      : (body.gender === '' ? '' : (current.gender || ''));
    const bloodGroup = body.bloodGroup !== undefined ? sanitizeString(body.bloodGroup, 10) : (current.bloodGroup || '');
    const emergencyContactName = body.emergencyContactName !== undefined ? sanitizeString(body.emergencyContactName, 120) : (current.emergencyContactName || '');
    const emergencyContactMobile = body.emergencyContactMobile !== undefined ? sanitizeString(body.emergencyContactMobile, 40) : (current.emergencyContactMobile || '');
    const emergencyContactRelation = body.emergencyContactRelation !== undefined ? sanitizeString(body.emergencyContactRelation, 60) : (current.emergencyContactRelation || '');
    const nomineeName = body.nomineeName !== undefined ? sanitizeString(body.nomineeName, 120) : (current.nomineeName || '');
    const nomineeRelation = body.nomineeRelation !== undefined ? sanitizeString(body.nomineeRelation, 60) : (current.nomineeRelation || '');
    const nomineeMobile = body.nomineeMobile !== undefined ? sanitizeString(body.nomineeMobile, 40) : (current.nomineeMobile || '');
    const nomineeNid = body.nomineeNid !== undefined ? sanitizeString(body.nomineeNid, 40) : (current.nomineeNid || '');
    const education = body.education !== undefined ? sanitizeString(body.education, 100) : (current.education || '');
    const experienceDetails = body.experienceDetails !== undefined ? sanitizeString(body.experienceDetails, 250) : (current.experienceDetails || '');
    const punchCardId = body.punchCardId !== undefined ? sanitizeString(body.punchCardId, 40) : (current.punchCardId || '');
    const isNightAllowanceEligible = body.isNightAllowanceEligible !== false ? 1 : 0;
    const isAttendanceBonusEligible = body.isAttendanceBonusEligible !== false ? 1 : 0;
    const attendanceBonusAmount =
      body.attendanceBonusAmount === undefined
        ? (current.attendanceBonusAmount ?? null)
        : body.attendanceBonusAmount === null || String(body.attendanceBonusAmount).trim() === ''
          ? null
          : assertNonNegativeNumber(body.attendanceBonusAmount, msg('হাজিরা বোনাসের পরিমাণ', 'Attendance Bonus Amount'));
    const isPfEnrolled =
      body.isPfEnrolled === undefined
        ? (current.isPfEnrolled !== false ? 1 : 0)
        : (body.isPfEnrolled !== false ? 1 : 0);
    const isTaxExempt =
      body.isTaxExempt === undefined
        ? (current.isTaxExempt ? 1 : 0)
        : (body.isTaxExempt ? 1 : 0);
    const monthlyTaxOverride =
      body.monthlyTaxOverride === undefined
        ? (current.monthlyTaxOverride ?? null)
        : body.monthlyTaxOverride === null || String(body.monthlyTaxOverride).trim() === ''
          ? null
          : assertNonNegativeNumber(body.monthlyTaxOverride, msg('মাসিক কর নির্ধারণ', 'Monthly Tax Override'));
    const isOvertimeEligible =
      body.isOvertimeEligible === undefined
        ? (current.isOvertimeEligible !== false && Number(current.isOvertimeEligible) !== 0 ? 1 : 0)
        : (body.isOvertimeEligible ? 1 : 0);
    const email = body.email !== undefined ? sanitizeString(body.email, 120) : (current.email || '');
    const validMarital: MaritalStatus[] = ['', 'Single', 'Married', 'Divorced', 'Widowed'];
    const maritalStatus: MaritalStatus =
      body.maritalStatus === undefined
        ? (validMarital.includes(current.maritalStatus as MaritalStatus) ? (current.maritalStatus as MaritalStatus) : '')
        : (validMarital.includes(body.maritalStatus as MaritalStatus) ? (body.maritalStatus as MaritalStatus) : '');
    const nationality = body.nationality !== undefined ? sanitizeString(body.nationality, 60) : (current.nationality || '');
    const passportOrBirthNo = body.passportOrBirthNo !== undefined ? sanitizeString(body.passportOrBirthNo, 60) : (current.passportOrBirthNo || '');
    const religion = body.religion !== undefined ? sanitizeString(body.religion, 40) : (current.religion || '');
    const validEmpTypes: EmploymentType[] = ['permanent', 'probation', 'contractual', 'intern', 'part_time', 'daily_wage'];
    const employmentType: EmploymentType =
      body.employmentType === undefined
        ? (validEmpTypes.includes(current.employmentType as EmploymentType) ? (current.employmentType as EmploymentType) : 'permanent')
        : (validEmpTypes.includes(body.employmentType as EmploymentType) ? (body.employmentType as EmploymentType) : 'permanent');
    const confirmationDate = body.confirmationDate !== undefined ? sanitizeString(body.confirmationDate, 20) : (current.confirmationDate || '');
    const contractEndDate = body.contractEndDate !== undefined ? sanitizeString(body.contractEndDate, 20) : (current.contractEndDate || '');
    const noticePeriodDays =
      body.noticePeriodDays === undefined
        ? (current.noticePeriodDays ?? null)
        : body.noticePeriodDays === null || String(body.noticePeriodDays).trim() === ''
          ? null
          : Math.min(365, Math.max(0, Math.floor(assertNonNegativeNumber(body.noticePeriodDays, msg('নোটিশ পিরিয়ড (দিন)', 'Notice Period (days)')))));
    const workLocation = body.workLocation !== undefined ? sanitizeString(body.workLocation, 100) : (current.workLocation || '');
    const rawManagerId = body.reportingManagerId !== undefined ? sanitizeString(body.reportingManagerId, 40) : (current.reportingManagerId || '');
    const reportingManagerId =
      rawManagerId && rawManagerId.toLowerCase() !== employeeId.toLowerCase() ? rawManagerId : '';
    const tinNumber = body.tinNumber !== undefined ? sanitizeString(body.tinNumber, 40) : (current.tinNumber || '');
    const taxZone = body.taxZone !== undefined ? sanitizeString(body.taxZone, 60) : (current.taxZone || '');
    const pfJoinDate = body.pfJoinDate !== undefined ? sanitizeString(body.pfJoinDate, 20) : (current.pfJoinDate || '');
    const pfMemberId = body.pfMemberId !== undefined ? sanitizeString(body.pfMemberId, 60) : (current.pfMemberId || '');
    const allPaymentMethods = listPaymentMethods();
    let paymentMethodId: number | null =
      body.paymentMethodId === undefined
        ? (current.paymentMethodId ?? null)
        : body.paymentMethodId != null && Number.isInteger(Number(body.paymentMethodId)) && Number(body.paymentMethodId) > 0
          ? Number(body.paymentMethodId)
          : null;
    if (paymentMethodId !== null && !allPaymentMethods.some((m) => m.id === paymentMethodId)) {
      paymentMethodId = current.paymentMethodId ?? null;
    }
    const selectedMethod = paymentMethodId ? allPaymentMethods.find((m) => m.id === paymentMethodId) : undefined;
    const isCashMethod = selectedMethod?.category === 'cash';
    const bankName = isCashMethod
      ? ''
      : body.bankName !== undefined
        ? sanitizeString(body.bankName, 100)
        : (current.bankName || (selectedMethod?.category === 'mfs' ? selectedMethod.nameEn : ''));
    const branchName = isCashMethod
      ? ''
      : body.branchName !== undefined
        ? sanitizeString(body.branchName, 100)
        : (current.branchName || '');
    const accountHolderName = isCashMethod
      ? ''
      : body.accountHolderName !== undefined
        ? sanitizeString(body.accountHolderName, 120)
        : (current.accountHolderName || name);
    const accountNumber = isCashMethod
      ? ''
      : body.accountNumber !== undefined
        ? sanitizeString(body.accountNumber, 80)
        : (current.accountNumber || '');
    const routingNumber = isCashMethod
      ? ''
      : body.routingNumber !== undefined
        ? sanitizeString(body.routingNumber, 30)
        : (current.routingNumber || '');
    const syncedBankInfo = sanitizeString(
      paymentMethodId
        ? formatStructuredBankSummary(
            {paymentMethodId, bankName, accountNumber, bankInfo: body.bankInfo ?? current.bankInfo},
            allPaymentMethods
          )
        : body.bankInfo ?? current.bankInfo,
      120
    );

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE employees SET
        employeeId = ?, name = ?, guardianName = ?, mobile = ?, nidNumber = ?,
        presentAddress = ?, permanentAddress = ?, staffCategory = ?, salaryGradeId = ?,
        defaultShiftId = ?, defaultOffDays = ?,
        department = ?, designation = ?, section = ?, joiningDate = ?, basicSalary = ?, houseRent = ?,
        medicalAllowance = ?, transportAllowance = ?, otherAllowance = ?, bankInfo = ?,
        paymentMethodId = ?, bankName = ?, branchName = ?, accountHolderName = ?, accountNumber = ?, routingNumber = ?,
        isNightAllowanceEligible = ?, isAttendanceBonusEligible = ?, attendanceBonusAmount = ?,
        isPfEnrolled = ?, isTaxExempt = ?, monthlyTaxOverride = ?, isOvertimeEligible = ?,
        status = ?, photo = ?, dob = ?, gender = ?, bloodGroup = ?,
        emergencyContactName = ?, emergencyContactMobile = ?, emergencyContactRelation = ?,
        nomineeName = ?, nomineeRelation = ?, nomineeMobile = ?, nomineeNid = ?,
        education = ?, experienceDetails = ?, punchCardId = ?,
        email = ?, maritalStatus = ?, nationality = ?, passportOrBirthNo = ?, religion = ?,
        employmentType = ?, confirmationDate = ?, contractEndDate = ?, noticePeriodDays = ?, workLocation = ?, reportingManagerId = ?,
        tinNumber = ?, taxZone = ?, pfJoinDate = ?, pfMemberId = ?,
        updatedAt = ?
      WHERE id = ?`
    ).run(
      employeeId,
      name,
      sanitizeString(body.guardianName, 120),
      sanitizeString(body.mobile, 40),
      sanitizeString(body.nidNumber, 30),
      sanitizeString(body.presentAddress, 250),
      sanitizeString(body.permanentAddress, 250),
      staffCategory,
      salaryGradeId,
      defaultShiftId,
      JSON.stringify(defaultOffDays),
      department,
      designation,
      sanitizeString(body.section, 60),
      joiningDate,
      basicSalary,
      houseRent,
      medicalAllowance,
      transportAllowance,
      otherAllowance,
      syncedBankInfo,
      paymentMethodId,
      bankName,
      branchName,
      accountHolderName,
      accountNumber,
      routingNumber,
      isNightAllowanceEligible,
      isAttendanceBonusEligible,
      attendanceBonusAmount,
      isPfEnrolled,
      isTaxExempt,
      monthlyTaxOverride,
      isOvertimeEligible,
      status,
      photo,
      dob,
      gender,
      bloodGroup,
      emergencyContactName,
      emergencyContactMobile,
      emergencyContactRelation,
      nomineeName,
      nomineeRelation,
      nomineeMobile,
      nomineeNid,
      education,
      experienceDetails,
      punchCardId,
      email,
      maritalStatus,
      nationality,
      passportOrBirthNo,
      religion,
      employmentType,
      confirmationDate,
      contractEndDate,
      noticePeriodDays,
      workLocation,
      reportingManagerId,
      tinNumber,
      taxZone,
      pfJoinDate,
      pfMemberId,
      now,
      id
    );

    if (current.employeeId !== employeeId) {
      syncRenamedEmployeeIdTables(current.employeeId, employeeId);
    }

    const salaryChanged =
      round2(Number(current.basicSalary) || 0) !== round2(basicSalary) ||
      round2(Number(current.houseRent) || 0) !== round2(houseRent) ||
      round2(Number(current.medicalAllowance) || 0) !== round2(medicalAllowance) ||
      round2(Number(current.transportAllowance) || 0) !== round2(transportAllowance) ||
      round2(Number(current.otherAllowance) || 0) !== round2(otherAllowance);
    const roleChanged =
      String(current.designation || '') !== designation ||
      (current.salaryGradeId ?? null) !== salaryGradeId;
    const deptChanged = String(current.department || '') !== department;

    if (salaryChanged || roleChanged || deptChanged) {
      const changeType: IncrementChangeType =
        salaryChanged && roleChanged
          ? 'both'
          : roleChanged
            ? 'promotion'
            : salaryChanged
              ? 'increment'
              : 'transfer';
      createIncrementRecord({
        employeeId,
        changeType,
        effectiveDate: now.slice(0, 10),
        newBasic: basicSalary,
        newHouseRent: houseRent,
        newMedical: medicalAllowance,
        newTransport: transportAllowance,
        newOtherAllowance: otherAllowance,
        newDesignation: designation,
        newDepartment: department,
        newSalaryGradeId: salaryGradeId,
        reason: 'Updated via Employee Profile',
        applyToProfile: true,
        skipEmployeeUpdate: true,
        recordedBy: req.authUser?.username || '',
        prevSnapshot: {
          basicSalary: Number(current.basicSalary) || 0,
          houseRent: Number(current.houseRent) || 0,
          medicalAllowance: Number(current.medicalAllowance) || 0,
          transportAllowance: Number(current.transportAllowance) || 0,
          otherAllowance: Number(current.otherAllowance) || 0,
          designation: String(current.designation || ''),
          department: String(current.department || ''),
          salaryGradeId: current.salaryGradeId ?? null,
        },
      });
    }

    const updated = listEmployees().find((e) => e.id === id);
    res.json({employee: updated});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('তথ্য আপডেট করা যায়নি।', 'Failed to update employee.')});
  }
});

app.delete('/api/employees/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid ID.')});
      return;
    }
    const current = db.prepare('SELECT employeeId, name, department FROM employees WHERE id = ?').get(id) as
      | {employeeId: string; name: string; department: string}
      | undefined;
    if (!current) {
      res.status(404).json({error: msg('শ্রমিক পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, current.department)) return;

    deleteEmployeeCascade(id);
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'EMPLOYEE_DELETE',
      msg(`${current.employeeId} (${current.name}) মুছে ফেলা হয়েছে`, `Deleted employee ${current.employeeId} (${current.name})`)
    );
    res.json({success: true});
  } catch {
    res.status(500).json({error: msg('শ্রমিক মুছতে সমস্যা হয়েছে।', 'Failed to delete employee.')});
  }
});

// 2A-Docs. Secure Employee Document Uploads (Confined Disk Storage + Magic-Byte Check + RBAC)
const ALLOWED_EMPLOYEE_DOC_TYPES: EmployeeDocumentType[] = [
  'nid',
  'passport',
  'appointment_letter',
  'etin',
  'education_cert',
  'medical_cert',
  'other',
];

function sanitizeDownloadFilename(rawName: string, fallbackExt: string): string {
  const base = path.basename(String(rawName || 'document')).replace(/[\r\n"\\/:*?<>|]+/g, '_').trim();
  const clean = base.slice(0, 120) || `document${fallbackExt}`;
  return clean.toLowerCase().endsWith(fallbackExt) ? clean : `${clean}${fallbackExt}`;
}

app.get('/api/employee-documents', (req: AuthenticatedRequest, res) => {
  try {
    const employeeId = sanitizeString(req.query.employeeId, 40);
    if (!employeeId) {
      res.status(400).json({error: msg('কর্মী আইডি প্রয়োজন।', 'Employee ID is required.')});
      return;
    }
    const emp = db
      .prepare('SELECT employeeId, department FROM employees WHERE employeeId = ?')
      .get(employeeId) as {employeeId: string; department: string} | undefined;
    if (!emp) {
      res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;
    res.json({documents: listEmployeeDocuments(emp.employeeId)});
  } catch {
    res.status(500).json({error: msg('ডকুমেন্ট তালিকা লোড করা যায়নি।', 'Failed to load documents.')});
  }
});

app.post('/api/employee-documents', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body as {
      employeeId?: unknown;
      docType?: unknown;
      title?: unknown;
      filename?: unknown;
      contentBase64?: unknown;
    };
    const employeeId = sanitizeString(body.employeeId, 40);
    if (!employeeId) {
      res.status(400).json({error: msg('কর্মী আইডি প্রয়োজন।', 'Employee ID is required.')});
      return;
    }
    const emp = db
      .prepare('SELECT employeeId, name, department FROM employees WHERE employeeId = ?')
      .get(employeeId) as {employeeId: string; name: string; department: string} | undefined;
    if (!emp) {
      res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;

    const rawDocType = sanitizeString(body.docType, 40) as EmployeeDocumentType;
    const docType: EmployeeDocumentType = ALLOWED_EMPLOYEE_DOC_TYPES.includes(rawDocType)
      ? rawDocType
      : 'other';
    const rawBase64 = typeof body.contentBase64 === 'string' ? body.contentBase64.trim() : '';
    if (!rawBase64) {
      res.status(400).json({error: msg('ফাইলের তথ্য পাওয়া যায়নি।', 'File content is required.')});
      return;
    }
    const stripped = rawBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/=]+$/.test(stripped)) {
      res.status(400).json({error: msg('অবৈধ ফাইল ফরম্যাট।', 'Invalid base64 file encoding.')});
      return;
    }
    const buffer = Buffer.from(stripped, 'base64');
    if (buffer.length === 0) {
      res.status(400).json({error: msg('খালি ফাইল আপলোড করা যাবে না।', 'Empty files are not allowed.')});
      return;
    }
    if (buffer.length > MAX_EMPLOYEE_DOC_BYTES) {
      res.status(413).json({
        error: msg('ফাইলের আকার সর্বোচ্চ ৫ এমবি হতে পারবে।', 'File size must not exceed 5 MB.'),
      });
      return;
    }
    const detected = detectAllowedDocumentType(buffer);
    if (!detected) {
      res.status(400).json({
        error: msg(
          'শুধুমাত্র PDF, JPG, PNG বা WEBP ফাইল আপলোড করা যাবে।',
          'Only valid PDF, JPG, PNG, or WEBP files are allowed.'
        ),
      });
      return;
    }

    const originalFilename = sanitizeDownloadFilename(
      sanitizeString(body.filename, 140) || `document${detected.ext}`,
      detected.ext
    );
    const title = sanitizeString(body.title, 120) || originalFilename;
    const storedFilename = `${crypto.randomUUID()}${detected.ext}`;
    fs.mkdirSync(EMPLOYEE_DOCS_DIR, {recursive: true});
    const targetPath = resolveConfinedDocumentPath(storedFilename);
    if (!targetPath) {
      res.status(400).json({error: msg('নিরাপদ ফাইল পাথ তৈরি করা যায়নি।', 'Invalid document storage path.')});
      return;
    }
    fs.writeFileSync(targetPath, buffer, {flag: 'wx'});

    let doc;
    try {
      doc = saveEmployeeDocument({
        employeeId: emp.employeeId,
        docType,
        title,
        originalFilename,
        storedFilename,
        mimeType: detected.mimeType,
        sizeBytes: buffer.length,
        uploadedBy: req.authUser?.username || '',
      });
    } catch (dbErr) {
      fs.rmSync(targetPath, {force: true});
      throw dbErr;
    }

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'EMPLOYEE_DOC_UPLOAD',
      msg(
        `${emp.employeeId} (${emp.name})-এর ডকুমেন্ট আপলোড: ${title}`,
        `Uploaded document for ${emp.employeeId} (${emp.name}): ${title}`
      )
    );
    res.status(201).json({document: doc});
  } catch {
    res.status(500).json({error: msg('ডকুমেন্ট আপলোড করা যায়নি।', 'Failed to upload document.')});
  }
});

app.get('/api/employee-documents/:id/download', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ ডকুমেন্ট আইডি।', 'Invalid document ID.')});
      return;
    }
    const doc = getEmployeeDocumentById(id);
    if (!doc) {
      res.status(404).json({error: msg('ডকুমেন্ট পাওয়া যায়নি।', 'Document not found.')});
      return;
    }
    const emp = db
      .prepare('SELECT department FROM employees WHERE employeeId = ?')
      .get(doc.employeeId) as {department: string} | undefined;
    if (!emp) {
      res.status(404).json({error: msg('সংশ্লিষ্ট কর্মী পাওয়া যায়নি।', 'Associated employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;

    const resolvedPath = resolveConfinedDocumentPath(doc.storedFilename);
    if (!resolvedPath || !fs.existsSync(resolvedPath)) {
      res.status(404).json({error: msg('ফাইলটি সার্ভারে পাওয়া যায়নি।', 'Document file not found on server.')});
      return;
    }

    const ext = path.extname(doc.storedFilename) || '';
    const safeName = sanitizeDownloadFilename(doc.originalFilename, ext);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName.replace(/[^A-Za-z0-9._ -]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
    );
    fs.createReadStream(resolvedPath).pipe(res);
  } catch {
    res.status(500).json({error: msg('ডকুমেন্ট ডাউনলোড করা যায়নি।', 'Failed to download document.')});
  }
});

app.delete('/api/employee-documents/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ ডকুমেন্ট আইডি।', 'Invalid document ID.')});
      return;
    }
    const doc = getEmployeeDocumentById(id);
    if (!doc) {
      res.status(404).json({error: msg('ডকুমেন্ট পাওয়া যায়নি।', 'Document not found.')});
      return;
    }
    const emp = db
      .prepare('SELECT employeeId, name, department FROM employees WHERE employeeId = ?')
      .get(doc.employeeId) as {employeeId: string; name: string; department: string} | undefined;
    if (emp && !assertDepartmentAccess(req, res, emp.department)) return;

    deleteEmployeeDocument(id);
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'EMPLOYEE_DOC_DELETE',
      msg(
        `${doc.employeeId}-এর ডকুমেন্ট মুছে ফেলা হয়েছে: ${doc.title}`,
        `Deleted document for ${doc.employeeId}: ${doc.title}`
      )
    );
    res.json({success: true});
  } catch {
    res.status(500).json({error: msg('ডকুমেন্ট মুছে ফেলা যায়নি।', 'Failed to delete document.')});
  }
});

// 2B. Departments CRUD (with cascading rename and strict delete guard)
app.get('/api/departments', (_req, res) => {
  try {
    res.json({departments: listDepartments()});
  } catch {
    res.status(500).json({error: msg('ডিপার্টমেন্ট তালিকা লোড করা যায়নি।', 'Failed to load department list.')});
  }
});

app.post('/api/departments', (req, res) => {
  try {
    const name = sanitizeString((req.body as {name?: unknown}).name, 80);
    if (!name) {
      res.status(400).json({error: msg('ডিপার্টমেন্টের নাম অবশ্যই লিখতে হবে।', 'Department name is required.')});
      return;
    }

    const existing = db
      .prepare('SELECT id FROM departments WHERE LOWER(name) = LOWER(?)')
      .get(name);
    if (existing) {
      res.status(409).json({error: msg(`এই ডিপার্টমেন্টটি (${name}) ইতিমধ্যেই যুক্ত আছে!`, `Department (${name}) already exists!`)});
      return;
    }

    const now = new Date().toISOString();
    const info = db
      .prepare('INSERT INTO departments (name, createdAt, updatedAt) VALUES (?, ?, ?)')
      .run(name, now, now);

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'DEPARTMENT_ADD',
      msg(`নতুন ডিপার্টমেন্ট যুক্ত করা হয়েছে: ${name}`, `Added department: ${name}`)
    );

    const departments = listDepartments();
    const created = departments.find((d) => d.id === Number(info.lastInsertRowid));
    res.status(201).json({department: created, departments});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('ডিপার্টমেন্ট যোগ করা যায়নি।', 'Failed to add department.')});
  }
});

app.put('/api/departments/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ ডিপার্টমেন্ট আইডি।', 'Invalid department ID.')});
      return;
    }

    const current = db.prepare('SELECT * FROM departments WHERE id = ?').get(id) as
      | {id: number; name: string}
      | undefined;
    if (!current) {
      res.status(404).json({error: msg('ডিপার্টমেন্ট খুঁজে পাওয়া যায়নি।', 'Department not found.')});
      return;
    }

    const name = sanitizeString((req.body as {name?: unknown}).name, 80);
    if (!name) {
      res.status(400).json({error: msg('ডিপার্টমেন্টের নাম খালি রাখা যাবে না।', 'Department name cannot be empty.')});
      return;
    }

    const dup = db
      .prepare('SELECT id FROM departments WHERE LOWER(name) = LOWER(?) AND id != ?')
      .get(name, id);
    if (dup) {
      res.status(409).json({
        error: msg(`এই নামে (${name}) আরেকটি ডিপার্টমেন্ট ইতিমধ্যেই রয়েছে!`, `Another department named "${name}" already exists!`),
      });
      return;
    }

    const now = new Date().toISOString();
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE departments SET name = ?, updatedAt = ? WHERE id = ?').run(name, now, id);
      if (current.name !== name) {
        db.prepare('UPDATE employees SET department = ?, updatedAt = ? WHERE department = ?').run(
          name,
          now,
          current.name
        );
        addAuditLog(
          getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
          'DEPARTMENT_RENAME',
          msg(
            `ডিপার্টমেন্ট "${current.name}" পরিবর্তন করে "${name}" করা হয়েছে (যুক্ত শ্রমিকসহ)`,
            `Renamed department "${current.name}" to "${name}" (including assigned employees)`
          )
        );
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    const departments = listDepartments();
    const updated = departments.find((d) => d.id === id);
    res.json({department: updated, departments});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('ডিপার্টমেন্ট আপডেট করা যায়নি।', 'Failed to update department.')});
  }
});

app.delete('/api/departments/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ ডিপার্টমেন্ট আইডি।', 'Invalid department ID.')});
      return;
    }

    const current = db.prepare('SELECT * FROM departments WHERE id = ?').get(id) as
      | {id: number; name: string}
      | undefined;
    if (!current) {
      res.status(404).json({error: msg('ডিপার্টমেন্ট খুঁজে পাওয়া যায়নি।', 'Department not found.')});
      return;
    }

    const counts = db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          COALESCE(SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END), 0) AS active,
          COALESCE(SUM(CASE WHEN status = 'Inactive' THEN 1 ELSE 0 END), 0) AS inactive
        FROM employees WHERE department = ?`
      )
      .get(current.name) as {total: number; active: number; inactive: number};

    if (counts.total > 0) {
      res.status(409).json({
        error: msg(
          `এই ডিপার্টমেন্টটি (${current.name}) মুছে ফেলা যাবে না! এর অধীনে বর্তমানে ${counts.total} জন শ্রমিক (সক্রিয়: ${counts.active}, নিষ্ক্রিয়: ${counts.inactive}) যুক্ত রয়েছেন। ডিলিট করার আগে শ্রমিকদের ডিপার্টমেন্ট পরিবর্তন করুন।`,
          `Cannot delete department (${current.name}). It currently has ${counts.total} employees (Active: ${counts.active}, Inactive: ${counts.inactive}). Reassign employees before deleting.`
        ),
      });
      return;
    }

    db.prepare('DELETE FROM departments WHERE id = ?').run(id);
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'DEPARTMENT_DELETE',
      msg(`ডিপার্টমেন্ট মুছে ফেলা হয়েছে: ${current.name}`, `Deleted department: ${current.name}`)
    );

    res.json({success: true, departments: listDepartments()});
  } catch {
    res.status(500).json({error: msg('ডিপার্টমেন্ট মুছতে সমস্যা হয়েছে।', 'Failed to delete department.')});
  }
});

// 2B-2. Designations CRUD (with Cascading Rename & Delete Guard)
app.get('/api/designations', (_req, res) => {
  try {
    res.json({designations: listDesignations()});
  } catch {
    res.status(500).json({error: msg('পদবি তালিকা লোড করা যায়নি।', 'Failed to load designations.')});
  }
});

app.post('/api/designations', (req, res) => {
  try {
    const name = sanitizeString((req.body as {name?: unknown}).name, 80);
    if (!name) {
      res.status(400).json({error: msg('পদবির নাম অবশ্যই লিখতে হবে।', 'Designation name is required.')});
      return;
    }

    const existing = db
      .prepare('SELECT id FROM designations WHERE LOWER(name) = LOWER(?)')
      .get(name);
    if (existing) {
      res.status(409).json({error: msg(`এই পদবিটি (${name}) ইতিমধ্যেই যুক্ত আছে!`, `Designation (${name}) already exists!`)});
      return;
    }

    const now = new Date().toISOString();
    const info = db
      .prepare('INSERT INTO designations (name, createdAt, updatedAt) VALUES (?, ?, ?)')
      .run(name, now, now);

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'DESIGNATION_ADD',
      msg(`নতুন পদবি যুক্ত করা হয়েছে: ${name}`, `Added designation: ${name}`)
    );

    const designations = listDesignations();
    const created = designations.find((d) => d.id === Number(info.lastInsertRowid));
    res.status(201).json({designation: created, designations});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('পদবি যোগ করা যায়নি।', 'Failed to add designation.')});
  }
});

app.put('/api/designations/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ পদবি আইডি।', 'Invalid designation ID.')});
      return;
    }

    const current = db.prepare('SELECT * FROM designations WHERE id = ?').get(id) as
      | {id: number; name: string}
      | undefined;
    if (!current) {
      res.status(404).json({error: msg('পদবি খুঁজে পাওয়া যায়নি।', 'Designation not found.')});
      return;
    }

    const name = sanitizeString((req.body as {name?: unknown}).name, 80);
    if (!name) {
      res.status(400).json({error: msg('পদবির নাম খালি রাখা যাবে না।', 'Designation name cannot be empty.')});
      return;
    }

    const dup = db
      .prepare('SELECT id FROM designations WHERE LOWER(name) = LOWER(?) AND id != ?')
      .get(name, id);
    if (dup) {
      res.status(409).json({
        error: msg(`এই নামে (${name}) আরেকটি পদবি ইতিমধ্যেই রয়েছে!`, `Another designation named "${name}" already exists!`),
      });
      return;
    }

    const now = new Date().toISOString();
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE designations SET name = ?, updatedAt = ? WHERE id = ?').run(name, now, id);
      if (current.name !== name) {
        db.prepare('UPDATE employees SET designation = ?, updatedAt = ? WHERE designation = ?').run(
          name,
          now,
          current.name
        );
        addAuditLog(
          getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
          'DESIGNATION_RENAME',
          msg(
            `পদবি "${current.name}" পরিবর্তন করে "${name}" করা হয়েছে (যুক্ত শ্রমিকসহ)`,
            `Renamed designation "${current.name}" to "${name}" (including assigned employees)`
          )
        );
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    const designations = listDesignations();
    const updated = designations.find((d) => d.id === id);
    res.json({designation: updated, designations});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('পদবি আপডেট করা যায়নি।', 'Failed to update designation.')});
  }
});

app.delete('/api/designations/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ পদবি আইডি।', 'Invalid designation ID.')});
      return;
    }

    const current = db.prepare('SELECT * FROM designations WHERE id = ?').get(id) as
      | {id: number; name: string}
      | undefined;
    if (!current) {
      res.status(404).json({error: msg('পদবি খুঁজে পাওয়া যায়নি।', 'Designation not found.')});
      return;
    }

    const counts = db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          COALESCE(SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END), 0) AS active,
          COALESCE(SUM(CASE WHEN status = 'Inactive' THEN 1 ELSE 0 END), 0) AS inactive
        FROM employees WHERE designation = ?`
      )
      .get(current.name) as {total: number; active: number; inactive: number};

    if (counts.total > 0) {
      res.status(409).json({
        error: msg(
          `এই পদবিটি (${current.name}) মুছে ফেলা যাবে না! এর অধীনে বর্তমানে ${counts.total} জন কর্মী (সক্রিয়: ${counts.active}, নিষ্ক্রিয়: ${counts.inactive}) যুক্ত রয়েছেন। ডিলিট করার আগে কর্মীদের পদবি পরিবর্তন করুন।`,
          `Cannot delete designation (${current.name}). It currently has ${counts.total} employees (Active: ${counts.active}, Inactive: ${counts.inactive}). Reassign employees before deleting.`
        ),
      });
      return;
    }

    db.prepare('DELETE FROM designations WHERE id = ?').run(id);
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'DESIGNATION_DELETE',
      msg(`পদবি মুছে ফেলা হয়েছে: ${current.name}`, `Deleted designation: ${current.name}`)
    );

    res.json({success: true, designations: listDesignations()});
  } catch {
    res.status(500).json({error: msg('পদবি মুছতে সমস্যা হয়েছে।', 'Failed to delete designation.')});
  }
});

// 2C. Salary Grades CRUD (Labour Law: Workers Schedule Ka & Staff Schedule Kha)
app.get('/api/salary-grades', (_req, res) => {
  try {
    res.json({salaryGrades: listSalaryGrades()});
  } catch {
    res.status(500).json({error: msg('বেতন গ্রেড তালিকা লোড করা যায়নি।', 'Failed to load salary grades.')});
  }
});

app.post('/api/salary-grades', (req, res) => {
  try {
    const body = req.body as Partial<SalaryGrade>;
    const category: StaffCategory = normalizeStaffCategory(body.category);
    const gradeName = sanitizeString(body.gradeName, 80);
    const designationHint = sanitizeString(body.designationHint, 180);

    if (!gradeName) {
      res.status(400).json({error: msg('গ্রেডের নাম অবশ্যই লিখতে হবে।', 'Grade name is required.')});
      return;
    }

    const dup = db
      .prepare('SELECT id FROM salary_grades WHERE category = ? AND LOWER(gradeName) = LOWER(?)')
      .get(category, gradeName);
    if (dup) {
      res.status(409).json({
        error: msg(
          `এই বিভাগে "${gradeName}" নামের গ্রেড ইতিমধ্যেই রয়েছে!`,
          `A grade named "${gradeName}" already exists in this category!`
        ),
      });
      return;
    }

    const basicSalary = assertNonNegativeNumber(body.basicSalary ?? 0, msg('মূল বেতন', 'Basic Salary'));
    const houseRent = assertNonNegativeNumber(body.houseRent ?? 0, msg('বাড়িভাড়া', 'House Rent'));
    const medicalAllowance = assertNonNegativeNumber(body.medicalAllowance ?? 0, msg('চিকিৎসা ভাতা', 'Medical Allowance'));
    const transportAllowance = assertNonNegativeNumber(body.transportAllowance ?? 0, msg('যাতায়াত ভাতা', 'Transport Allowance'));
    const otherAllowance = assertNonNegativeNumber(body.otherAllowance ?? 0, msg('খাদ্য/অন্যান্য ভাতা', 'Food / Other Allowance'));
    const maxOrderRow = db
      .prepare('SELECT COALESCE(MAX(sortOrder), 0) as maxOrder FROM salary_grades WHERE category = ?')
      .get(category) as {maxOrder: number};
    const sortOrder = Number.isFinite(Number(body.sortOrder))
      ? Math.max(1, Math.round(Number(body.sortOrder)))
      : (maxOrderRow.maxOrder || 0) + 1;

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO salary_grades (
          category, gradeName, designationHint, basicSalary, houseRent,
          medicalAllowance, transportAllowance, otherAllowance, sortOrder, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        category,
        gradeName,
        designationHint,
        basicSalary,
        houseRent,
        medicalAllowance,
        transportAllowance,
        otherAllowance,
        sortOrder,
        now,
        now
      );

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'SALARY_GRADE_ADD',
      msg(
        `${STAFF_CATEGORY_LABELS[category].bn} বিভাগে নতুন গ্রেড যুক্ত হয়েছে: ${gradeName}`,
        `Added salary grade "${gradeName}" under ${STAFF_CATEGORY_LABELS[category].en}`
      )
    );

    const salaryGrades = listSalaryGrades();
    const created = salaryGrades.find((g) => g.id === Number(info.lastInsertRowid));
    res.status(201).json({salaryGrade: created, salaryGrades});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('গ্রেড যোগ করা যায়নি।', 'Failed to add salary grade.')});
  }
});

app.put('/api/salary-grades/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ গ্রেড আইডি।', 'Invalid salary grade ID.')});
      return;
    }

    const current = db.prepare('SELECT * FROM salary_grades WHERE id = ?').get(id) as
      | SalaryGrade
      | undefined;
    if (!current) {
      res.status(404).json({error: msg('বেতন গ্রেড খুঁজে পাওয়া যায়নি।', 'Salary grade not found.')});
      return;
    }

    const body = req.body as Partial<SalaryGrade>;
    const category: StaffCategory = normalizeStaffCategory(body.category);
    const gradeName = sanitizeString(body.gradeName, 80);
    const designationHint = sanitizeString(body.designationHint, 180);

    if (!gradeName) {
      res.status(400).json({error: msg('গ্রেডের নাম খালি রাখা যাবে না।', 'Grade name cannot be empty.')});
      return;
    }

    const dup = db
      .prepare('SELECT id FROM salary_grades WHERE category = ? AND LOWER(gradeName) = LOWER(?) AND id != ?')
      .get(category, gradeName, id);
    if (dup) {
      res.status(409).json({
        error: msg(
          `এই বিভাগে "${gradeName}" নামের আরেকটি গ্রেড ইতিমধ্যেই রয়েছে!`,
          `Another grade named "${gradeName}" already exists in this category!`
        ),
      });
      return;
    }

    const basicSalary = assertNonNegativeNumber(body.basicSalary ?? 0, msg('মূল বেতন', 'Basic Salary'));
    const houseRent = assertNonNegativeNumber(body.houseRent ?? 0, msg('বাড়িভাড়া', 'House Rent'));
    const medicalAllowance = assertNonNegativeNumber(body.medicalAllowance ?? 0, msg('চিকিৎসা ভাতা', 'Medical Allowance'));
    const transportAllowance = assertNonNegativeNumber(body.transportAllowance ?? 0, msg('যাতায়াত ভাতা', 'Transport Allowance'));
    const otherAllowance = assertNonNegativeNumber(body.otherAllowance ?? 0, msg('খাদ্য/অন্যান্য ভাতা', 'Food / Other Allowance'));
    const sortOrder = Number.isFinite(Number(body.sortOrder))
      ? Math.max(1, Math.round(Number(body.sortOrder)))
      : current.sortOrder;

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE salary_grades SET
        category = ?, gradeName = ?, designationHint = ?, basicSalary = ?, houseRent = ?,
        medicalAllowance = ?, transportAllowance = ?, otherAllowance = ?, sortOrder = ?, updatedAt = ?
      WHERE id = ?`
    ).run(
      category,
      gradeName,
      designationHint,
      basicSalary,
      houseRent,
      medicalAllowance,
      transportAllowance,
      otherAllowance,
      sortOrder,
      now,
      id
    );

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'SALARY_GRADE_UPDATE',
      msg(`বেতন গ্রেড "${gradeName}" আপডেট করা হয়েছে`, `Updated salary grade "${gradeName}"`)
    );

    const salaryGrades = listSalaryGrades();
    const updated = salaryGrades.find((g) => g.id === id);
    res.json({salaryGrade: updated, salaryGrades});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('গ্রেড আপডেট করা যায়নি।', 'Failed to update salary grade.')});
  }
});

app.delete('/api/salary-grades/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ গ্রেড আইডি।', 'Invalid salary grade ID.')});
      return;
    }

    const current = db.prepare('SELECT * FROM salary_grades WHERE id = ?').get(id) as
      | SalaryGrade
      | undefined;
    if (!current) {
      res.status(404).json({error: msg('বেতন গ্রেড খুঁজে পাওয়া যায়নি।', 'Salary grade not found.')});
      return;
    }

    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    if (allowedDepts) {
      const assignedDepts = db
        .prepare('SELECT DISTINCT department FROM employees WHERE salaryGradeId = ?')
        .all(id) as Array<{department: string}>;
      const outOfScope = assignedDepts.find((row) => !isDepartmentAllowed(req.authUser, row.department));
      if (outOfScope) {
        res.status(403).json({
          error: msg(
            `আপনার অ্যাকাউন্টে "${outOfScope.department}" ডিপার্টমেন্টের সাথে যুক্ত গ্রেড মুছে ফেলার অনুমতি নেই।`,
            `Your account cannot delete a salary grade assigned to employees in the "${outOfScope.department}" department.`
          ),
        });
        return;
      }
    }

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE employees SET salaryGradeId = NULL WHERE salaryGradeId = ?').run(id);
      db.prepare('DELETE FROM salary_grades WHERE id = ?').run(id);
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'SALARY_GRADE_DELETE',
        msg(`বেতন গ্রেড মুছে ফেলা হয়েছে: ${current.gradeName}`, `Deleted salary grade: ${current.gradeName}`)
      );
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    res.json({success: true, salaryGrades: listSalaryGrades()});
  } catch {
    res.status(500).json({error: msg('গ্রেড মুছতে সমস্যা হয়েছে।', 'Failed to delete salary grade.')});
  }
});

app.post('/api/salary-grades/:id/sync-employees', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ গ্রেড আইডি।', 'Invalid salary grade ID.')});
      return;
    }

    const grade = db.prepare('SELECT * FROM salary_grades WHERE id = ?').get(id) as
      | SalaryGrade
      | undefined;
    if (!grade) {
      res.status(404).json({error: msg('বেতন গ্রেড খুঁজে পাওয়া যায়নি।', 'Salary grade not found.')});
      return;
    }

    const allowedEmpIds = getAllowedEmployeeIdSet(req.authUser);
    const now = new Date().toISOString();
    let updatedCount = 0;

    if (allowedEmpIds) {
      const targetIds = Array.from(allowedEmpIds);
      if (targetIds.length > 0) {
        const placeholders = targetIds.map(() => '?').join(', ');
        const result = db
          .prepare(
            `UPDATE employees SET
              staffCategory = ?,
              basicSalary = ?,
              houseRent = ?,
              medicalAllowance = ?,
              transportAllowance = ?,
              otherAllowance = ?,
              updatedAt = ?
            WHERE salaryGradeId = ? AND employeeId IN (${placeholders})`
          )
          .run(
            normalizeStaffCategory(grade.category),
            round2(grade.basicSalary),
            round2(grade.houseRent),
            round2(grade.medicalAllowance),
            round2(grade.transportAllowance),
            round2(grade.otherAllowance),
            now,
            id,
            ...targetIds
          );
        updatedCount = Number(result.changes) || 0;
      }
    } else {
      const result = db
        .prepare(
          `UPDATE employees SET
            staffCategory = ?,
            basicSalary = ?,
            houseRent = ?,
            medicalAllowance = ?,
            transportAllowance = ?,
            otherAllowance = ?,
            updatedAt = ?
          WHERE salaryGradeId = ?`
        )
        .run(
          normalizeStaffCategory(grade.category),
          round2(grade.basicSalary),
          round2(grade.houseRent),
          round2(grade.medicalAllowance),
          round2(grade.transportAllowance),
          round2(grade.otherAllowance),
          now,
          id
        );
      updatedCount = Number(result.changes) || 0;
    }

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'SALARY_GRADE_SYNC',
      msg(
        `"${grade.gradeName}" গ্রেডের নতুন বেতন কাঠামো অনুযায়ী ${updatedCount} জন শ্রমিক/কর্মচারীর বেতন আপডেট করা হয়েছে`,
        `Synced salaries for ${updatedCount} employees from grade "${grade.gradeName}"`
      ),
      req.authUser?.username || ''
    );

    res.json({
      updatedCount,
      employees: filterEmployeesForUser(req.authUser, listEmployees()),
      salaryGrades: listSalaryGrades(),
    });
  } catch {
    res.status(500).json({error: msg('যুক্ত শ্রমিকদের বেতন আপডেট করা যায়নি।', 'Failed to sync assigned employees.')});
  }
});

app.post('/api/salary-grades/reset-defaults', (req: AuthenticatedRequest, res) => {
  try {
    if (getAllowedDepartmentSet(req.authUser)) {
      res.status(403).json({
        error: msg(
          'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল বেতন গ্রেড রিসেট করা যাবে না।',
          'Department-scoped roles cannot reset global salary grades.'
        ),
      });
      return;
    }
    const salaryGrades = resetSalaryGradesToGazette2023();
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'SALARY_GRADE_RESET',
      msg(
        '২০২৩ সালের শ্রম আইন গেজেট অনুযায়ী ডিফল্ট বেতন গ্রেড পুনরায় সেট করা হয়েছে',
        'Reset default salary grades to Bangladesh Labour Gazette 2023'
      ),
      req.authUser?.username || ''
    );
    res.json({salaryGrades});
  } catch {
    res.status(500).json({error: msg('ডিফল্ট গেজেট গ্রেড রিসেট করা যায়নি।', 'Failed to reset default gazette grades.')});
  }
});

// 2D. Custom Shifts CRUD & Roster Endpoints
function sanitizeTimeHHMM(val: unknown, fallback: string): string {
  const s = sanitizeString(val, 10);
  if (/^([01]?\d|2[0-3]):[0-5]\d$/.test(s)) {
    const [h, m] = s.split(':');
    return `${h.padStart(2, '0')}:${m}`;
  }
  return fallback;
}

app.get('/api/shifts', (_req, res) => {
  try {
    res.json({shifts: listShifts()});
  } catch {
    res.status(500).json({error: msg('শিফট তালিকা লোড করা যায়নি।', 'Failed to load shift list.')});
  }
});

app.post('/api/shifts', (req, res) => {
  try {
    const body = req.body as Partial<ShiftDefinition>;
    const code = sanitizeString(body.code, 6).toUpperCase();
    const name = sanitizeString(body.name, 80);
    if (!code) {
      res.status(400).json({error: msg('শিফট কোড (যেমন D, E, N) অবশ্যই দিতে হবে।', 'Shift code (e.g. D, E, N) is required.')});
      return;
    }
    if (!name) {
      res.status(400).json({error: msg('শিফটের নাম অবশ্যই লিখতে হবে।', 'Shift name is required.')});
      return;
    }

    const dup = db
      .prepare('SELECT id FROM shifts WHERE LOWER(code) = LOWER(?)')
      .get(code);
    if (dup) {
      res.status(409).json({error: msg(`"${code}" কোডের শিফট ইতিমধ্যেই বিদ্যমান আছে!`, `Shift code "${code}" already exists!`)});
      return;
    }

    const startTime = sanitizeTimeHHMM(body.startTime, '08:00');
    const endTime = sanitizeTimeHHMM(body.endTime, '17:00');
    const breakMinutes = Math.max(0, Math.min(300, Math.round(Number(body.breakMinutes) || 0)));
    const graceMinutes = Math.max(0, Math.min(180, Math.round(Number(body.graceMinutes) || 0)));
    const isNightShift = Boolean(body.isNightShift);
    const nightAllowanceRate = isNightShift
      ? assertNonNegativeNumber(body.nightAllowanceRate ?? 0, msg('নাইট ভাতা', 'Night Allowance'))
      : 0;
    const colorKey = normalizeShiftColor(body.colorKey);
    const maxOrderRow = db
      .prepare('SELECT COALESCE(MAX(sortOrder), 0) as maxOrder FROM shifts')
      .get() as {maxOrder: number};
    const sortOrder = Number.isFinite(Number(body.sortOrder))
      ? Math.max(1, Math.round(Number(body.sortOrder)))
      : (maxOrderRow.maxOrder || 0) + 1;

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO shifts (
          code, name, startTime, endTime, breakMinutes, graceMinutes, isNightShift,
          nightAllowanceRate, colorKey, sortOrder, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        name,
        startTime,
        endTime,
        breakMinutes,
        graceMinutes,
        isNightShift ? 1 : 0,
        nightAllowanceRate,
        colorKey,
        sortOrder,
        now,
        now
      );

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'SHIFT_ADD',
      msg(`নতুন কাস্টম শিফট যুক্ত হয়েছে: ${code} (${name})`, `Added custom shift: ${code} (${name})`)
    );

    const shifts = listShifts();
    const created = shifts.find((s) => s.id === Number(info.lastInsertRowid));
    res.status(201).json({shift: created, shifts});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('শিফট তৈরি করা যায়নি।', 'Failed to create shift.')});
  }
});

app.put('/api/shifts/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ শিফট আইডি।', 'Invalid shift ID.')});
      return;
    }

    const current = db.prepare('SELECT id, sortOrder FROM shifts WHERE id = ?').get(id) as
      | {id: number; sortOrder: number}
      | undefined;
    if (!current) {
      res.status(404).json({error: msg('শিফট খুঁজে পাওয়া যায়নি।', 'Shift not found.')});
      return;
    }

    const body = req.body as Partial<ShiftDefinition>;
    const code = sanitizeString(body.code, 6).toUpperCase();
    const name = sanitizeString(body.name, 80);
    if (!code || !name) {
      res.status(400).json({error: msg('শিফট কোড ও নাম অবশ্যই পূরণ করতে হবে।', 'Shift code and name are required.')});
      return;
    }

    const dup = db
      .prepare('SELECT id FROM shifts WHERE LOWER(code) = LOWER(?) AND id != ?')
      .get(code, id);
    if (dup) {
      res.status(409).json({
        error: msg(`"${code}" কোডের আরেকটি শিফট ইতিমধ্যেই রয়েছে!`, `Another shift with code "${code}" already exists!`),
      });
      return;
    }

    const startTime = sanitizeTimeHHMM(body.startTime, '08:00');
    const endTime = sanitizeTimeHHMM(body.endTime, '17:00');
    const breakMinutes = Math.max(0, Math.min(300, Math.round(Number(body.breakMinutes) || 0)));
    const graceMinutes = Math.max(0, Math.min(180, Math.round(Number(body.graceMinutes) || 0)));
    const isNightShift = Boolean(body.isNightShift);
    const nightAllowanceRate = isNightShift
      ? assertNonNegativeNumber(body.nightAllowanceRate ?? 0, msg('নাইট ভাতা', 'Night Allowance'))
      : 0;
    const colorKey = normalizeShiftColor(body.colorKey);
    const sortOrder = Number.isFinite(Number(body.sortOrder))
      ? Math.max(1, Math.round(Number(body.sortOrder)))
      : current.sortOrder;

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE shifts SET
        code = ?, name = ?, startTime = ?, endTime = ?, breakMinutes = ?, graceMinutes = ?,
        isNightShift = ?, nightAllowanceRate = ?, colorKey = ?, sortOrder = ?, updatedAt = ?
      WHERE id = ?`
    ).run(
      code,
      name,
      startTime,
      endTime,
      breakMinutes,
      graceMinutes,
      isNightShift ? 1 : 0,
      nightAllowanceRate,
      colorKey,
      sortOrder,
      now,
      id
    );

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'SHIFT_UPDATE',
      msg(`শিফট "${code} (${name})" আপডেট করা হয়েছে`, `Updated shift "${code} (${name})"`)
    );

    const shifts = listShifts();
    const updated = shifts.find((s) => s.id === id);
    res.json({shift: updated, shifts});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('শিফট আপডেট করা যায়নি।', 'Failed to update shift.')});
  }
});

app.delete('/api/shifts/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ শিফট আইডি।', 'Invalid shift ID.')});
      return;
    }

    const current = db.prepare('SELECT id, code, name FROM shifts WHERE id = ?').get(id) as
      | {id: number; code: string; name: string}
      | undefined;
    if (!current) {
      res.status(404).json({error: msg('শিফট খুঁজে পাওয়া যায়নি।', 'Shift not found.')});
      return;
    }

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE employees SET defaultShiftId = NULL WHERE defaultShiftId = ?').run(id);
      db.prepare('UPDATE roster_entries SET shiftId = NULL WHERE shiftId = ?').run(id);
      db.prepare('DELETE FROM shifts WHERE id = ?').run(id);
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'SHIFT_DELETE',
        msg(`শিফট মুছে ফেলা হয়েছে: ${current.code} (${current.name})`, `Deleted shift: ${current.code} (${current.name})`)
      );
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    res.json({success: true, shifts: listShifts()});
  } catch {
    res.status(500).json({error: msg('শিফট মুছে ফেলা যায়নি।', 'Failed to delete shift.')});
  }
});

app.post('/api/shifts/bulk-assign', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body as {
      employeeIds?: string[];
      defaultShiftId?: number | null;
      defaultOffDays?: number[];
      applyToRosterMonth?: {year: number; month: number} | null;
    };
    const employeeIds = Array.isArray(body.employeeIds)
      ? body.employeeIds.map((x: unknown) => sanitizeString(x, 40)).filter(Boolean)
      : [];
    if (employeeIds.length === 0) {
      res.status(400).json({error: msg('অন্তত একজন কর্মী নির্বাচন করুন।', 'Select at least one employee.')});
      return;
    }

    const empMap = new Map<string, Employee>();
    listEmployees().forEach((e) => empMap.set(e.employeeId, e));
    for (const eid of employeeIds) {
      const emp = empMap.get(eid);
      if (emp && !assertDepartmentAccess(req, res, emp.department)) return;
    }

    const defaultShiftId =
      body.defaultShiftId != null &&
      Number.isInteger(Number(body.defaultShiftId)) &&
      Number(body.defaultShiftId) > 0
        ? Number(body.defaultShiftId)
        : null;

    const result = bulkAssignDefaultShiftAndOffDays({
      employeeIds,
      defaultShiftId,
      defaultOffDays: body.defaultOffDays,
      applyToRosterMonth: body.applyToRosterMonth,
    });

    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'SHIFT_BULK_ASSIGN',
      msg(
        `${result.updatedCount} জন কর্মীর ডিফল্ট শিফট ও সাপ্তাহিক ছুটি পরিবর্তন করা হয়েছে`,
        `Updated default shift and weekly off days for ${result.updatedCount} employees`
      )
    );

    res.json({
      success: true,
      updatedCount: result.updatedCount,
      employees: filterEmployeesForUser(req.authUser, listEmployees()),
      shifts: listShifts(),
    });
  } catch (err) {
    res
      .status(400)
      .json({error: err instanceof Error ? err.message : msg('বাল্ক শিফট অ্যাসাইনমেন্ট ব্যর্থ হয়েছে।', 'Bulk shift assignment failed.')});
  }
});

app.put('/api/roster/cell', (req: AuthenticatedRequest, res) => {
  try {
    const monthKey = sanitizeString(req.body.monthKey, 10);
    const employeeId = sanitizeString(req.body.employeeId, 40);
    const day = Number(req.body.day);
    const isWeeklyOff = Boolean(req.body.isWeeklyOff);
    const note = sanitizeString(req.body.note, 120);
    const rawShiftId = req.body.shiftId != null ? Number(req.body.shiftId) : null;

    if (!monthKey || !employeeId || !Number.isInteger(day) || day < 1 || day > 31) {
      res.status(400).json({error: msg('সঠিক মাস, শ্রমিক ও তারিখ নির্বাচন করুন।', 'Select a valid month, employee, and day.')});
      return;
    }

    const lockCheck = checkMonthUnlocked(monthKey);
    if (!lockCheck.ok) {
      res.status(423).json({error: lockCheck.message});
      return;
    }

    const empExists = db
      .prepare('SELECT employeeId, department FROM employees WHERE employeeId = ?')
      .get(employeeId) as {employeeId: string; department: string} | undefined;
    if (!empExists) {
      res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, empExists.department)) return;

    let shiftId: number | null = null;
    if (!isWeeklyOff && rawShiftId != null && Number.isInteger(rawShiftId) && rawShiftId > 0) {
      const shiftExists = db.prepare('SELECT id FROM shifts WHERE id = ?').get(rawShiftId);
      if (!shiftExists) {
        res.status(400).json({error: msg('নির্বাচিত শিফটটি খুঁজে পাওয়া যায়নি।', 'Selected shift not found.')});
        return;
      }
      shiftId = rawShiftId;
    }

    db.prepare(
      `INSERT INTO roster_entries (monthKey, employeeId, day, shiftId, isWeeklyOff, note)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
         shiftId = excluded.shiftId,
         isWeeklyOff = excluded.isWeeklyOff,
         note = excluded.note`
    ).run(monthKey, employeeId, day, shiftId, isWeeklyOff ? 1 : 0, note);

    const [yStr, mStr] = monthKey.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    if (req.body.autoSync && Number.isInteger(year) && Number.isInteger(month)) {
      syncRosterToAttendanceAndNightAllowance(year, month, {
        syncHolidays: true,
        syncNightAllowance: true,
        overwriteManualAttendance: false,
        employeeIds: [employeeId],
      });
    }

    res.json({
      rosterEntries: filterMonthRosterForUser(req.authUser, monthKey),
      attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
      adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('রোস্টার সংরক্ষণ করা যায়নি।', 'Failed to save roster.')});
  }
});

app.delete('/api/roster/cell', (req: AuthenticatedRequest, res) => {
  try {
    const monthKey = sanitizeString(req.body?.monthKey ?? req.query?.monthKey, 10);
    const employeeId = sanitizeString(req.body?.employeeId ?? req.query?.employeeId, 40);
    const day = Number(req.body?.day ?? req.query?.day);

    if (!monthKey || !employeeId || !Number.isInteger(day) || day < 1 || day > 31) {
      res.status(400).json({error: msg('সঠিক মাস, শ্রমিক ও তারিখ নির্বাচন করুন।', 'Select a valid month, employee, and day.')});
      return;
    }

    const lockCheck = checkMonthUnlocked(monthKey);
    if (!lockCheck.ok) {
      res.status(423).json({error: lockCheck.message});
      return;
    }

    const empExists = db
      .prepare('SELECT employeeId, department FROM employees WHERE employeeId = ?')
      .get(employeeId) as {employeeId: string; department: string} | undefined;
    if (empExists && !assertDepartmentAccess(req, res, empExists.department)) return;

    db.prepare(
      'DELETE FROM roster_entries WHERE monthKey = ? AND employeeId = ? AND day = ?'
    ).run(monthKey, employeeId, day);

    const [yStr, mStr] = monthKey.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    if (Number.isInteger(year) && Number.isInteger(month)) {
      syncRosterToAttendanceAndNightAllowance(year, month, {
        syncHolidays: true,
        syncNightAllowance: true,
        employeeIds: [employeeId],
      });
    }

    res.json({rosterEntries: filterMonthRosterForUser(req.authUser, monthKey)});
  } catch {
    res.status(400).json({error: msg('রোস্টার এন্ট্রি রিসেট করা যায়নি।', 'Failed to reset roster entry.')});
  }
});

app.put('/api/roster/bulk', (req: AuthenticatedRequest, res) => {
  try {
    const year = Number(req.body.year);
    const month = Number(req.body.month);
    const mode = sanitizeString(req.body.mode, 30);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      res.status(400).json({error: msg('সঠিক মাস ও বছর নির্বাচন করুন।', 'Select a valid month and year.')});
      return;
    }

    const monthKey = getMonthKey(year, month);
    const lockCheck = checkMonthUnlocked(monthKey);
    if (!lockCheck.ok) {
      res.status(423).json({error: lockCheck.message});
      return;
    }

    const allEmps = listEmployees();
    const empById = new Map<string, Employee>();
    allEmps.forEach((e) => empById.set(e.employeeId, e));

    const reqEmpIds = Array.isArray(req.body.employeeIds)
      ? req.body.employeeIds.map((x: unknown) => sanitizeString(x, 40)).filter(Boolean)
      : [];
    for (const eid of reqEmpIds) {
      const emp = empById.get(eid);
      if (emp && !assertDepartmentAccess(req, res, emp.department)) return;
    }

    const activeEmployees = filterEmployeesForUser(req.authUser, allEmps).filter((e) => e.status === 'Active');
    const targetEmployees =
      reqEmpIds.length > 0
        ? activeEmployees.filter((e) => reqEmpIds.includes(e.employeeId))
        : activeEmployees;

    const totalDays = getDaysInMonth(year, month);
    const cfg = getOrCreateMonthConfig(year, month);
    const upsertStmt = db.prepare(
      `INSERT INTO roster_entries (monthKey, employeeId, day, shiftId, isWeeklyOff, note)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
         shiftId = excluded.shiftId,
         isWeeklyOff = excluded.isWeeklyOff,
         note = excluded.note`
    );

    db.exec('BEGIN');
    try {
      if (mode === 'assign_days') {
        const isWeeklyOff = Boolean(req.body.isWeeklyOff);
        const rawShiftId = req.body.shiftId != null ? Number(req.body.shiftId) : null;
        let shiftId: number | null = null;
        if (!isWeeklyOff && rawShiftId != null && Number.isInteger(rawShiftId) && rawShiftId > 0) {
          const shiftExists = db.prepare('SELECT id FROM shifts WHERE id = ?').get(rawShiftId);
          if (!shiftExists) {
            throw new Error(msg('নির্বাচিত শিফটটি খুঁজে পাওয়া যায়নি।', 'Selected shift not found.'));
          }
          shiftId = rawShiftId;
        }
        const days = Array.isArray(req.body.days)
          ? req.body.days
              .map(Number)
              .filter((d: number) => Number.isInteger(d) && d >= 1 && d <= totalDays)
          : [];
        if (days.length === 0) {
          throw new Error(msg('অন্তত একটি তারিখ নির্বাচন করুন।', 'Select at least one day.'));
        }
        for (const emp of targetEmployees) {
          for (const d of days) {
            upsertStmt.run(monthKey, emp.employeeId, d, shiftId, isWeeklyOff ? 1 : 0, '');
          }
        }
      } else if (mode === 'apply_defaults') {
        for (const emp of targetEmployees) {
          const offDays =
            Array.isArray(emp.defaultOffDays) && emp.defaultOffDays.length > 0
              ? emp.defaultOffDays
              : cfg.weeklyHolidays;
          for (let d = 1; d <= totalDays; d++) {
            const dow = new Date(year, month - 1, d).getDay();
            const isOff = offDays.includes(dow);
            upsertStmt.run(
              monthKey,
              emp.employeeId,
              d,
              isOff ? null : emp.defaultShiftId ?? null,
              isOff ? 1 : 0,
              ''
            );
          }
        }
      } else if (mode === 'copy_week1') {
        const shifts = listShifts();
        const shiftById = new Map<number, ShiftDefinition>();
        shifts.forEach((s) => shiftById.set(s.id, s));
        const existingEntries = getMonthRosterEntries(monthKey);
        const byEmpDay = new Map<string, RosterEntry>();
        existingEntries.forEach((r) => byEmpDay.set(`${r.employeeId}__${r.day}`, r));

        for (const emp of targetEmployees) {
          for (let d = 8; d <= totalDays; d++) {
            const sourceDay = ((d - 1) % 7) + 1;
            const resolved = resolveEmployeeDayRoster({
              year,
              month,
              day: sourceDay,
              employee: emp,
              monthWeeklyHolidays: cfg.weeklyHolidays,
              rosterEntry: byEmpDay.get(`${emp.employeeId}__${sourceDay}`),
              shiftById,
            });
            upsertStmt.run(
              monthKey,
              emp.employeeId,
              d,
              resolved.isWeeklyOff ? null : resolved.shift?.id ?? null,
              resolved.isWeeklyOff ? 1 : 0,
              resolved.note
            );
          }
        }
      } else {
        throw new Error(msg('অবৈধ রোস্টার বাল্ক মোড।', 'Invalid bulk roster mode.'));
      }

      addAuditLog(
        monthKey,
        'ROSTER_BULK_UPDATE',
        msg(
          `${monthKey} মাসে ${targetEmployees.length} জন কর্মীর রোস্টার আপডেট করা হয়েছে (${mode})`,
          `Updated roster for ${targetEmployees.length} employees in ${monthKey} (${mode})`
        )
      );
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    res.json({rosterEntries: filterMonthRosterForUser(req.authUser, monthKey)});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('রোস্টার বাল্ক আপডেট ব্যর্থ হয়েছে।', 'Bulk roster update failed.')});
  }
});

app.post('/api/roster/sync-attendance', (req: AuthenticatedRequest, res) => {
  try {
    const year = Number(req.body.year);
    const month = Number(req.body.month);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      res.status(400).json({error: msg('সঠিক মাস ও বছর নির্বাচন করুন।', 'Select a valid month and year.')});
      return;
    }
    const monthKey = getMonthKey(year, month);
    getOrCreateMonthConfig(year, month);

    const lockCheck = checkMonthUnlocked(monthKey);
    if (!lockCheck.ok) {
      res.status(423).json({error: lockCheck.message});
      return;
    }

    const syncHolidays = req.body.syncHolidays !== false;
    const syncNightAllowance = req.body.syncNightAllowance !== false;
    const overwriteManualAttendance = Boolean(req.body.overwriteManualAttendance);
    const rawEmployeeIds = Array.isArray(req.body.employeeIds)
      ? req.body.employeeIds.map((x: unknown) => sanitizeString(x, 40)).filter(Boolean)
      : undefined;

    const allEmps = listEmployees();
    const empById = new Map<string, Employee>();
    allEmps.forEach((e) => empById.set(e.employeeId, e));
    if (rawEmployeeIds) {
      for (const eid of rawEmployeeIds) {
        const emp = empById.get(eid);
        if (emp && !assertDepartmentAccess(req, res, emp.department)) return;
      }
    }

    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const employeeIds = allowedDepts
      ? rawEmployeeIds ?? filterEmployeesForUser(req.authUser, allEmps).map((e) => e.employeeId)
      : rawEmployeeIds;

    let result = {updatedAttendanceCells: 0, updatedNightEmployees: 0};
    db.exec('BEGIN');
    try {
      result = syncRosterToAttendanceAndNightAllowance(year, month, {
        syncHolidays,
        syncNightAllowance,
        overwriteManualAttendance,
        employeeIds,
      });
      addAuditLog(
        monthKey,
        'ROSTER_SYNC_ATTENDANCE',
        msg(
          `${monthKey} মাসে রোস্টার থেকে হাজিরা (${result.updatedAttendanceCells} সেল) ও নাইট ভাতা (${result.updatedNightEmployees} জন) সিঙ্ক করা হয়েছে`,
          `Synced attendance (${result.updatedAttendanceCells} cells) and night allowance (${result.updatedNightEmployees} employees) from roster for ${monthKey}`
        )
      );
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    res.json({
      ...result,
      attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
      adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
      monthConfig: getOrCreateMonthConfig(year, month),
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('রোস্টার সিঙ্ক করা যায়নি।', 'Failed to sync roster.')});
  }
});

// 3. Settings
app.put('/api/settings', (req, res) => {
  try {
    const body = req.body as Partial<AppSettings>;
    const factoryName = sanitizeString(body.factoryName, 160);
    const factoryAddress = sanitizeString(body.factoryAddress, 250);
    if (!factoryName) {
      res.status(400).json({error: msg('ফ্যাক্টরির নাম খালি রাখা যাবে না।', 'Factory/Company name cannot be empty.')});
      return;
    }

    const regularOtRate = assertNonNegativeNumber(body.regularOtRate ?? 65, 'Regular OT Rate');
    const holidayOtRate = assertNonNegativeNumber(body.holidayOtRate ?? 130, 'Holiday OT Rate');
    const holidayOtMultiplier = assertNonNegativeNumber(body.holidayOtMultiplier ?? 2, 'Holiday OT Multiplier');
    const customPayableDays = Math.max(1, Math.min(31, Math.round(Number(body.customPayableDays) || 30)));
    const defaultAttendanceBonus = assertNonNegativeNumber(
      body.defaultAttendanceBonus ?? 1000,
      msg('ডিফল্ট হাজিরা বোনাস', 'Default Attendance Bonus')
    );

    const weeklyHolidays = Array.isArray(body.defaultWeeklyHolidays)
      ? body.defaultWeeklyHolidays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      : [5];

    const currentSettings = getSettings();
    const saved = saveSettings({
      factoryName,
      factoryAddress,
      factoryLogo: sanitizeImageDataUrl(body.factoryLogo, 1_500_000),
      defaultWeeklyHolidays: weeklyHolidays,
      regularOtRate,
      holidayOtRate,
      holidayOtMode: body.holidayOtMode === 'fixed' ? 'fixed' : 'multiplier',
      holidayOtMultiplier: holidayOtMultiplier || 2,
      payableDaysMode: ['fixed_30', 'calendar_days', 'working_days', 'custom'].includes(
        String(body.payableDaysMode)
      )
        ? (body.payableDaysMode as AppSettings['payableDaysMode'])
        : 'fixed_30',
      customPayableDays,
      attendanceDeductionEnabled: Boolean(body.attendanceDeductionEnabled),
      deductionBasis: body.deductionBasis === 'gross' ? 'gross' : 'basic',
      otFormulaMode: body.otFormulaMode === 'basic_based' ? 'basic_based' : 'fixed_rate',
      defaultAttendanceBonus,
      currency: sanitizeString(body.currency, 10) || 'BDT',
      currencySymbol: sanitizeString(body.currencySymbol, 12),
      language: body.language === 'bn' ? 'bn' : 'en',
      idleTimeoutMinutes: normalizeIdleTimeoutMinutes(
        body.idleTimeoutMinutes !== undefined
          ? body.idleTimeoutMinutes
          : currentSettings.idleTimeoutMinutes
      ),
      bankAdvice: body.bankAdvice
        ? {
            preparedByName: sanitizeString(body.bankAdvice.preparedByName, 100),
            preparedByTitle: sanitizeString(body.bankAdvice.preparedByTitle, 100),
            checkedByName: sanitizeString(body.bankAdvice.checkedByName, 100),
            checkedByTitle: sanitizeString(body.bankAdvice.checkedByTitle, 100),
            authorizedByName: sanitizeString(body.bankAdvice.authorizedByName, 100),
            authorizedByTitle: sanitizeString(body.bankAdvice.authorizedByTitle, 100),
            defaultSubject: sanitizeString(body.bankAdvice.defaultSubject, 180),
            defaultFooterNote: sanitizeString(body.bankAdvice.defaultFooterNote, 300),
          }
        : currentSettings.bankAdvice,
      taxConfig:
        body.taxConfig !== undefined
          ? normalizeTaxConfig(body.taxConfig)
          : currentSettings.taxConfig,
      pfConfig:
        body.pfConfig !== undefined
          ? normalizePfConfig(body.pfConfig)
          : currentSettings.pfConfig,
      latePolicyConfig:
        body.latePolicyConfig !== undefined
          ? normalizeLatePolicyConfig(body.latePolicyConfig)
          : currentSettings.latePolicyConfig,
    });

    // Keep unlocked month configs synced with global defaultAttendanceBonus
    const unlockedMonths = db
      .prepare('SELECT monthKey FROM month_configs WHERE isLocked = 0')
      .all() as {monthKey: string}[];
    db.prepare('UPDATE month_configs SET defaultAttendanceBonus = ? WHERE isLocked = 0').run(
      defaultAttendanceBonus
    );
    for (const row of unlockedMonths) {
      refreshMonthHashIfUnlocked(row.monthKey);
    }

    res.json({settings: saved});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('সেটিংস সংরক্ষণ করা যায়নি।', 'Failed to save settings.')});
  }
});

// 3b. Payment Methods CRUD (Custom & System)
app.get('/api/payment-methods', (_req, res) => {
  try {
    res.json({paymentMethods: listPaymentMethods()});
  } catch {
    res.status(500).json({error: msg('পেমেন্ট মেথড তালিকা লোড করা যায়নি।', 'Failed to load payment methods.')});
  }
});

app.post('/api/payment-methods', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body as Partial<{
      code: string;
      nameEn: string;
      nameBn: string;
      category: PaymentMethodCategory;
      requiresAccountNumber: boolean;
      requiresBankDetails: boolean;
      isActive: boolean;
    }>;
    const nameEn = sanitizeString(body.nameEn, 60);
    if (!nameEn) {
      res.status(400).json({error: msg('পেমেন্ট মেথডের নাম (ইংরেজি) দিন।', 'Payment method name (English) is required.')});
      return;
    }
    const nameBn = sanitizeString(body.nameBn, 60) || nameEn;
    const rawCode = sanitizeString(body.code, 30) || nameEn;
    const code = rawCode
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 30);
    if (!code) {
      res.status(400).json({error: msg('সঠিক শর্ট কোড দিন।', 'Please provide a valid short code.')});
      return;
    }
    const dup = db.prepare('SELECT id FROM payment_methods WHERE LOWER(code) = LOWER(?)').get(code);
    if (dup) {
      res.status(409).json({error: msg('এই কোডের পেমেন্ট মেথড ইতোমধ্যে আছে।', 'A payment method with this code already exists.')});
      return;
    }
    const category: PaymentMethodCategory =
      body.category === 'bank' || body.category === 'mfs' || body.category === 'cash'
        ? body.category
        : 'other';
    const requiresAccountNumber =
      category === 'cash' ? 0 : body.requiresAccountNumber !== false ? 1 : 0;
    const requiresBankDetails =
      category === 'bank' ? 1 : body.requiresBankDetails === true ? 1 : 0;
    const isActive = body.isActive !== false ? 1 : 0;
    const maxSort = (db.prepare('SELECT COALESCE(MAX(sortOrder), 0) as m FROM payment_methods').get() as {m: number}).m;
    const now = new Date().toISOString();

    const info = db
      .prepare(
        `INSERT INTO payment_methods (
          code, nameEn, nameBn, category, requiresAccountNumber, requiresBankDetails,
          isActive, isSystem, sortOrder, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(code, nameEn, nameBn, category, requiresAccountNumber, requiresBankDetails, isActive, maxSort + 1, now, now);

    bumpDataRevision();
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'PAYMENT_METHOD_ADD',
      `Added payment method "${nameEn}" (${category})`,
      req.authUser?.username || ''
    );
    const created = getPaymentMethodById(Number(info.lastInsertRowid));
    res.status(201).json({paymentMethod: created, paymentMethods: listPaymentMethods()});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('পেমেন্ট মেথড যোগ করা যায়নি।', 'Failed to add payment method.')});
  }
});

app.put('/api/payment-methods/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const existing = getPaymentMethodById(id);
    if (!existing) {
      res.status(404).json({error: msg('পেমেন্ট মেথড পাওয়া যায়নি।', 'Payment method not found.')});
      return;
    }
    const body = req.body as Partial<{
      nameEn: string;
      nameBn: string;
      category: PaymentMethodCategory;
      requiresAccountNumber: boolean;
      requiresBankDetails: boolean;
      isActive: boolean;
      sortOrder: number;
    }>;
    const nameEn = sanitizeString(body.nameEn ?? existing.nameEn, 60);
    if (!nameEn) {
      res.status(400).json({error: msg('পেমেন্ট মেথডের নাম খালি রাখা যাবে না।', 'Payment method name cannot be empty.')});
      return;
    }
    const nameBn = sanitizeString(body.nameBn ?? existing.nameBn, 60) || nameEn;
    const category: PaymentMethodCategory = existing.isSystem
      ? existing.category
      : body.category === 'bank' || body.category === 'mfs' || body.category === 'cash' || body.category === 'other'
        ? body.category
        : existing.category;
    const requiresAccountNumber =
      category === 'cash' ? 0 : body.requiresAccountNumber !== undefined ? (body.requiresAccountNumber ? 1 : 0) : existing.requiresAccountNumber ? 1 : 0;
    const requiresBankDetails =
      category === 'bank' ? 1 : body.requiresBankDetails !== undefined ? (body.requiresBankDetails ? 1 : 0) : existing.requiresBankDetails ? 1 : 0;
    const isActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.isActive ? 1 : 0;
    const sortOrder = body.sortOrder !== undefined ? Math.max(0, Math.round(Number(body.sortOrder) || 0)) : existing.sortOrder;
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE payment_methods
       SET nameEn = ?, nameBn = ?, category = ?, requiresAccountNumber = ?, requiresBankDetails = ?,
           isActive = ?, sortOrder = ?, updatedAt = ?
       WHERE id = ?`
    ).run(nameEn, nameBn, category, requiresAccountNumber, requiresBankDetails, isActive, sortOrder, now, id);

    bumpDataRevision();
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'PAYMENT_METHOD_UPDATE',
      `Updated payment method "${nameEn}" (active=${Boolean(isActive)})`,
      req.authUser?.username || ''
    );
    res.json({paymentMethod: getPaymentMethodById(id), paymentMethods: listPaymentMethods()});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('পেমেন্ট মেথড আপডেট করা যায়নি।', 'Failed to update payment method.')});
  }
});

app.delete('/api/payment-methods/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const existing = getPaymentMethodById(id);
    if (!existing) {
      res.status(404).json({error: msg('পেমেন্ট মেথড পাওয়া যায়নি।', 'Payment method not found.')});
      return;
    }
    if (existing.isSystem) {
      res.status(400).json({error: msg('ডিফল্ট পেমেন্ট মেথড ডিলিট করা যাবে না; চাইলে নিষ্ক্রিয় (Inactive) করুন।', 'Built-in payment methods cannot be deleted. You can deactivate them instead.')});
      return;
    }
    const empCount = (db.prepare('SELECT COUNT(*) as cnt FROM employees WHERE paymentMethodId = ?').get(id) as {cnt: number}).cnt;
    const accCount = (db.prepare('SELECT COUNT(*) as cnt FROM company_payment_accounts WHERE paymentMethodId = ?').get(id) as {cnt: number}).cnt;
    const disbCount = (db.prepare('SELECT COUNT(*) as cnt FROM salary_disbursements WHERE paymentMethodId = ?').get(id) as {cnt: number}).cnt;
    if (empCount > 0 || accCount > 0 || disbCount > 0) {
      res.status(409).json({
        error: msg(
          `এই মাধ্যমটি ${empCount} জন কর্মী বা অ্যাকাউন্ট/পেমেন্ট রেকর্ডে ব্যবহৃত হচ্ছে। ডিলিট না করে নিষ্ক্রিয় করুন।`,
          `This method is in use (${empCount} employee(s), ${accCount} company account(s), ${disbCount} disbursement(s)). Deactivate it instead of deleting.`
        ),
      });
      return;
    }
    db.prepare('DELETE FROM payment_methods WHERE id = ?').run(id);
    bumpDataRevision();
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'PAYMENT_METHOD_DELETE',
      `Deleted custom payment method "${existing.nameEn}"`,
      req.authUser?.username || ''
    );
    res.json({paymentMethods: listPaymentMethods()});
  } catch {
    res.status(500).json({error: msg('পেমেন্ট মেথড ডিলিট করা যায়নি।', 'Failed to delete payment method.')});
  }
});

// 3c. Company Payroll Payment Accounts CRUD
app.get('/api/company-payment-accounts', (_req, res) => {
  try {
    res.json({companyPaymentAccounts: listCompanyPaymentAccounts()});
  } catch {
    res.status(500).json({error: msg('কোম্পানির অ্যাকাউন্ট তালিকা লোড করা যায়নি।', 'Failed to load company payment accounts.')});
  }
});

app.post('/api/company-payment-accounts', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body as Partial<{
      label: string;
      paymentMethodId: number;
      bankOrProviderName: string;
      branchName: string;
      accountName: string;
      accountNumber: string;
      routingNumber: string;
      isDefault: boolean;
      isActive: boolean;
    }>;
    const label = sanitizeString(body.label, 100);
    const paymentMethodId = Number(body.paymentMethodId);
    const pm = getPaymentMethodById(paymentMethodId);
    if (!label) {
      res.status(400).json({error: msg('অ্যাকাউন্টের নাম (Label) দিন।', 'Account label is required.')});
      return;
    }
    if (!pm) {
      res.status(400).json({error: msg('সঠিক পেমেন্ট মেথড নির্বাচন করুন।', 'Please select a valid payment method.')});
      return;
    }
    const accountNumber = sanitizeString(body.accountNumber, 80);
    if (pm.requiresAccountNumber && !accountNumber) {
      res.status(400).json({error: msg('অ্যাকাউন্ট / ওয়ালেট নম্বর দিন।', 'Account or wallet number is required.')});
      return;
    }
    const isDefault = body.isDefault === true ? 1 : 0;
    const isActive = body.isActive !== false ? 1 : 0;
    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE;');
    try {
      if (isDefault === 1) {
        db.prepare('UPDATE company_payment_accounts SET isDefault = 0').run();
      }
      db.prepare(
        `INSERT INTO company_payment_accounts (
          label, paymentMethodId, bankOrProviderName, branchName, accountName, accountNumber,
          routingNumber, isDefault, isActive, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        label,
        paymentMethodId,
        sanitizeString(body.bankOrProviderName, 100) || pm.nameEn,
        sanitizeString(body.branchName, 100),
        sanitizeString(body.accountName, 120),
        accountNumber,
        sanitizeString(body.routingNumber, 30),
        isDefault,
        isActive,
        now,
        now
      );
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    bumpDataRevision();
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'COMPANY_ACCOUNT_ADD',
      `Added company payroll account "${label}"`,
      req.authUser?.username || ''
    );
    res.status(201).json({companyPaymentAccounts: listCompanyPaymentAccounts()});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('কোম্পানির অ্যাকাউন্ট যোগ করা যায়নি।', 'Failed to add company account.')});
  }
});

app.put('/api/company-payment-accounts/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const existing = listCompanyPaymentAccounts().find((a) => a.id === id);
    if (!existing) {
      res.status(404).json({error: msg('কোম্পানির অ্যাকাউন্ট পাওয়া যায়নি।', 'Company account not found.')});
      return;
    }
    const body = req.body as Partial<{
      label: string;
      paymentMethodId: number;
      bankOrProviderName: string;
      branchName: string;
      accountName: string;
      accountNumber: string;
      routingNumber: string;
      isDefault: boolean;
      isActive: boolean;
    }>;
    const label = sanitizeString(body.label ?? existing.label, 100);
    const paymentMethodId = body.paymentMethodId !== undefined ? Number(body.paymentMethodId) : existing.paymentMethodId;
    const pm = getPaymentMethodById(paymentMethodId);
    if (!label || !pm) {
      res.status(400).json({error: msg('সঠিক লেবেল ও পেমেন্ট মেথড দিন।', 'Valid label and payment method are required.')});
      return;
    }
    const accountNumber = body.accountNumber !== undefined ? sanitizeString(body.accountNumber, 80) : existing.accountNumber;
    if (pm.requiresAccountNumber && !accountNumber) {
      res.status(400).json({error: msg('অ্যাকাউন্ট / ওয়ালেট নম্বর দিন।', 'Account or wallet number is required.')});
      return;
    }
    const isDefault = body.isDefault !== undefined ? (body.isDefault ? 1 : 0) : existing.isDefault ? 1 : 0;
    const isActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.isActive ? 1 : 0;
    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE;');
    try {
      if (isDefault === 1) {
        db.prepare('UPDATE company_payment_accounts SET isDefault = 0 WHERE id != ?').run(id);
      }
      db.prepare(
        `UPDATE company_payment_accounts
         SET label = ?, paymentMethodId = ?, bankOrProviderName = ?, branchName = ?, accountName = ?,
             accountNumber = ?, routingNumber = ?, isDefault = ?, isActive = ?, updatedAt = ?
         WHERE id = ?`
      ).run(
        label,
        paymentMethodId,
        body.bankOrProviderName !== undefined ? sanitizeString(body.bankOrProviderName, 100) : existing.bankOrProviderName,
        body.branchName !== undefined ? sanitizeString(body.branchName, 100) : existing.branchName,
        body.accountName !== undefined ? sanitizeString(body.accountName, 120) : existing.accountName,
        accountNumber,
        body.routingNumber !== undefined ? sanitizeString(body.routingNumber, 30) : existing.routingNumber,
        isDefault,
        isActive,
        now,
        id
      );
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    bumpDataRevision();
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'COMPANY_ACCOUNT_UPDATE',
      `Updated company payroll account "${label}"`,
      req.authUser?.username || ''
    );
    res.json({companyPaymentAccounts: listCompanyPaymentAccounts()});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('কোম্পানির অ্যাকাউন্ট আপডেট করা যায়নি।', 'Failed to update company account.')});
  }
});

app.delete('/api/company-payment-accounts/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const existing = listCompanyPaymentAccounts().find((a) => a.id === id);
    if (!existing) {
      res.status(404).json({error: msg('কোম্পানির অ্যাকাউন্ট পাওয়া যায়নি।', 'Company account not found.')});
      return;
    }
    const usedCount = (db.prepare('SELECT COUNT(*) as cnt FROM salary_disbursements WHERE companyAccountId = ?').get(id) as {cnt: number}).cnt;
    if (usedCount > 0) {
      res.status(409).json({
        error: msg(
          `এই অ্যাকাউন্টটি ${usedCount}টি পেমেন্ট রেকর্ডে ব্যবহৃত হয়েছে। ডিলিট না করে নিষ্ক্রিয় করুন।`,
          `This account is referenced by ${usedCount} disbursement record(s). Deactivate it instead of deleting.`
        ),
      });
      return;
    }
    db.prepare('DELETE FROM company_payment_accounts WHERE id = ?').run(id);
    bumpDataRevision();
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'COMPANY_ACCOUNT_DELETE',
      `Deleted company payroll account "${existing.label}"`,
      req.authUser?.username || ''
    );
    res.json({companyPaymentAccounts: listCompanyPaymentAccounts()});
  } catch {
    res.status(500).json({error: msg('কোম্পানির অ্যাকাউন্ট ডিলিট করা যায়নি।', 'Failed to delete company account.')});
  }
});

// 3d. Bank Advice Signatory Settings (accessible to payroll:manage and system:manage)
app.put('/api/bank-advice-settings', requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body as Partial<BankAdviceSettings>;
    const current = getSettings();
    const saved = saveSettings({
      ...current,
      bankAdvice: {
        preparedByName: sanitizeString(body.preparedByName, 100),
        preparedByTitle: sanitizeString(body.preparedByTitle, 100),
        checkedByName: sanitizeString(body.checkedByName, 100),
        checkedByTitle: sanitizeString(body.checkedByTitle, 100),
        authorizedByName: sanitizeString(body.authorizedByName, 100),
        authorizedByTitle: sanitizeString(body.authorizedByTitle, 100),
        defaultSubject: sanitizeString(body.defaultSubject, 180),
        defaultFooterNote: sanitizeString(body.defaultFooterNote, 300),
      },
    });
    bumpDataRevision();
    addAuditLog(
      getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
      'BANK_ADVICE_SETTINGS_UPDATE',
      'Updated Bank Advice signatories and defaults',
      req.authUser?.username || ''
    );
    res.json({settings: saved});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('স্বাক্ষরকারী তথ্য সংরক্ষণ করা যায়নি।', 'Failed to save bank advice settings.')});
  }
});

// 3e. Monthly Salary Disbursement Tracking (independent from calculation lock!)
app.get('/api/disbursements', (req: AuthenticatedRequest, res) => {
  try {
    const monthKey = sanitizeString(req.query.monthKey, 10);
    if (!/^\d{4}-\d{2}$/.test(monthKey)) {
      res.status(400).json({error: msg('সঠিক মাস নির্বাচন করুন।', 'Valid monthKey (YYYY-MM) is required.')});
      return;
    }
    const allDisb = getMonthDisbursements(monthKey);
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    if (!allowedDepts) {
      res.json({disbursements: allDisb});
      return;
    }
    const allowedEmpIds = new Set(filterEmployeesForUser(req.authUser, listEmployees()).map((e) => e.employeeId));
    res.json({disbursements: allDisb.filter((d) => allowedEmpIds.has(d.employeeId))});
  } catch {
    res.status(500).json({error: msg('পেমেন্ট স্ট্যাটাস লোড করা যায়নি।', 'Failed to load disbursement records.')});
  }
});

app.put('/api/disbursements/batch', requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body as {
      monthKey?: string;
      status?: DisbursementStatus;
      companyAccountId?: number | null;
      paymentDate?: string;
      referenceNo?: string;
      note?: string;
      items?: Array<{
        employeeId?: string;
        paidAmount?: number;
        paymentMethodId?: number | null;
      }>;
    };
    const monthKey = sanitizeString(body.monthKey, 10);
    if (!/^\d{4}-\d{2}$/.test(monthKey)) {
      res.status(400).json({error: msg('সঠিক মাস নির্বাচন করুন।', 'Valid monthKey (YYYY-MM) is required.')});
      return;
    }
    const status: DisbursementStatus = body.status === 'paid' ? 'paid' : 'unpaid';
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      res.status(400).json({error: msg('কমপক্ষে একজন কর্মী নির্বাচন করুন।', 'Select at least one employee.')});
      return;
    }

    const paymentDate = sanitizeString(body.paymentDate, 20) || new Date().toISOString().slice(0, 10);
    const referenceNo = sanitizeString(body.referenceNo, 100);
    const note = sanitizeString(body.note, 250);
    let companyAccountId: number | null = null;
    if (body.companyAccountId != null && Number.isInteger(Number(body.companyAccountId)) && Number(body.companyAccountId) > 0) {
      const exists = listCompanyPaymentAccounts().some((a) => a.id === Number(body.companyAccountId));
      if (exists) companyAccountId = Number(body.companyAccountId);
    }

    const allowedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
    const allowedEmpMap = new Map(allowedEmployees.map((e) => [e.employeeId, e]));
    const pmIds = new Set(listPaymentMethods().map((m) => m.id));

    const entries = items
      .map((item) => {
        const empId = sanitizeString(item.employeeId, 40);
        const emp = allowedEmpMap.get(empId);
        if (!emp) return null;
        const rawPmId = item.paymentMethodId != null ? Number(item.paymentMethodId) : emp.paymentMethodId ?? null;
        const paymentMethodId = rawPmId && pmIds.has(rawPmId) ? rawPmId : emp.paymentMethodId ?? null;
        return {
          monthKey,
          employeeId: empId,
          status,
          paidAmount: status === 'paid' ? Math.max(0, round2(Number(item.paidAmount) || 0)) : 0,
          paymentMethodId,
          companyAccountId: status === 'paid' ? companyAccountId : null,
          paymentDate: status === 'paid' ? paymentDate : '',
          referenceNo: status === 'paid' ? referenceNo : '',
          note,
          updatedBy: req.authUser?.username || '',
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (entries.length === 0) {
      res.status(403).json({error: msg('নির্বাচিত কর্মীদের পেমেন্ট আপডেট করার অনুমতি নেই।', 'No permitted employees found in selection.')});
      return;
    }
    if (status === 'paid' && entries.some((e) => e.paidAmount <= 0)) {
      res.status(400).json({error: msg('পরিশোধিত টাকার পরিমাণ শূন্যের বেশি হতে হবে।', 'Paid amount must be greater than zero.')});
      return;
    }

    const count = upsertDisbursementsBatch(entries);
    addAuditLog(
      monthKey,
      status === 'paid' ? 'DISBURSEMENT_MARK_PAID' : 'DISBURSEMENT_MARK_UNPAID',
      status === 'paid'
        ? `Marked ${count} employee(s) as Paid (Total: ${round2(entries.reduce((s, e) => s + e.paidAmount, 0))})${referenceNo ? ` (Ref: ${referenceNo})` : ''}`
        : `Reverted ${count} employee(s) to Unpaid${note ? ` (Note: ${note})` : ''}`,
      req.authUser?.username || ''
    );
    const updatedAll = getMonthDisbursements(monthKey);
    const visible = updatedAll.filter((d) => allowedEmpMap.has(d.employeeId));
    res.json({updatedCount: count, disbursements: visible});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('পেমেন্ট স্ট্যাটাস আপডেট করা যায়নি।', 'Failed to update disbursement status.')});
  }
});

// 4. Month Config & Lock
app.put('/api/month-config', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body as Partial<MonthConfig> & {syncWeeklyHolidaysToAttendance?: boolean};
    const year = Number(body.year);
    const month = Number(body.month);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      res.status(400).json({error: msg('সঠিক মাস ও বছর নির্বাচন করুন।', 'Select a valid month and year.')});
      return;
    }
    const monthKey = getMonthKey(year, month);
    getOrCreateMonthConfig(year, month);

    const lockCheck = checkMonthUnlocked(monthKey);
    if (!lockCheck.ok) {
      res.status(423).json({error: lockCheck.message});
      return;
    }

    const weeklyHolidays = Array.isArray(body.weeklyHolidays)
      ? body.weeklyHolidays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      : [5];
    const regularOtRate = assertNonNegativeNumber(body.regularOtRate ?? 65, 'Regular OT Rate');
    const holidayOtRate = assertNonNegativeNumber(body.holidayOtRate ?? 130, 'Holiday OT Rate');
    const holidayOtMultiplier = assertNonNegativeNumber(body.holidayOtMultiplier ?? 2, 'Holiday OT Multiplier');
    const customPayableDays = Math.max(1, Math.min(31, Math.round(Number(body.customPayableDays) || 30)));
    const holidayOtMode = body.holidayOtMode === 'fixed' ? 'fixed' : 'multiplier';
    const payableDaysMode = ['fixed_30', 'calendar_days', 'working_days', 'custom'].includes(
      String(body.payableDaysMode)
    )
      ? (body.payableDaysMode as MonthConfig['payableDaysMode'])
      : 'fixed_30';
    const attendanceDeductionEnabled = body.attendanceDeductionEnabled ? 1 : 0;
    const deductionBasis = body.deductionBasis === 'gross' ? 'gross' : 'basic';
    const otFormulaMode = body.otFormulaMode === 'basic_based' ? 'basic_based' : 'fixed_rate';
    const defaultAttendanceBonus = assertNonNegativeNumber(
      body.defaultAttendanceBonus ?? getSettings().defaultAttendanceBonus,
      msg('ডিফল্ট হাজিরা বোনাস', 'Default Attendance Bonus')
    );
    const now = new Date().toISOString();

    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE month_configs SET
          weeklyHolidays = ?, regularOtRate = ?, holidayOtRate = ?, holidayOtMode = ?,
          holidayOtMultiplier = ?, payableDaysMode = ?, customPayableDays = ?,
          attendanceDeductionEnabled = ?, deductionBasis = ?, otFormulaMode = ?, defaultAttendanceBonus = ?, updatedAt = ?
        WHERE monthKey = ?`
      ).run(
        JSON.stringify(weeklyHolidays),
        regularOtRate,
        holidayOtRate,
        holidayOtMode,
        holidayOtMultiplier || 2,
        payableDaysMode,
        customPayableDays,
        attendanceDeductionEnabled,
        deductionBasis,
        otFormulaMode,
        defaultAttendanceBonus,
        now,
        monthKey
      );

      // If weekly holidays changed and sync requested, update existing attendance rows for this month
      if (body.syncWeeklyHolidaysToAttendance) {
        const totalDays = getDaysInMonth(year, month);
        const holidaySet = new Set(weeklyHolidays);
        const existingRows = getMonthAttendance(monthKey);
        const updateAtt = db.prepare(
          'UPDATE attendance SET status = ?, compOffDays = 0 WHERE monthKey = ? AND employeeId = ? AND day = ?'
        );
        for (const rec of existingRows) {
          if (rec.day >= 1 && rec.day <= totalDays) {
            const dow = new Date(year, month - 1, rec.day).getDay();
            // Preserve Government Holiday (G) and Approved Leave (L) when syncing weekly holidays
            if (holidaySet.has(dow) && (rec.status === 'P' || rec.status === 'A' || rec.status === 'H')) {
              updateAtt.run('W', monthKey, rec.employeeId, rec.day);
              syncAttendanceCompOffCredit({
                monthKey,
                employeeId: rec.employeeId,
                day: rec.day,
                status: 'W',
                compOffDays: 0,
              });
            } else if (!holidaySet.has(dow) && rec.status === 'W') {
              updateAtt.run('P', monthKey, rec.employeeId, rec.day);
              syncAttendanceCompOffCredit({
                monthKey,
                employeeId: rec.employeeId,
                day: rec.day,
                status: 'P',
                compOffDays: 0,
              });
            }
          }
        }
      }

      refreshMonthHashIfUnlocked(monthKey);
      addAuditLog(
        monthKey,
        'MONTH_CONFIG_UPDATE',
        msg(`${monthKey} মাসের বেতন সেটিংস আপডেট করা হয়েছে`, `Updated monthly salary settings for ${monthKey}`)
      );
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    res.json({
      monthConfig: getOrCreateMonthConfig(year, month),
      attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('মাসের সেটিংস আপডেট করা যায়নি।', 'Failed to update monthly settings.')});
  }
});

app.post('/api/month-config/toggle-lock', requireReauth(), (req: AuthenticatedRequest, res) => {
  try {
    const year = Number(req.body.year);
    const month = Number(req.body.month);
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
      res.status(400).json({error: msg('সঠিক মাস ও বছর নির্বাচন করুন।', 'Select a valid month and year.')});
      return;
    }
    const lock = Boolean(req.body.lock);
    const monthKey = getMonthKey(year, month);
    getOrCreateMonthConfig(year, month);

    let autoPostedEmis = {postedCount: 0, totalAmount: 0, skippedCount: 0};
    let autoPostedPf = {postedCount: 0, totalEmployeeShare: 0, totalEmployerShare: 0};
    let autoPostedArrears = {postedCount: 0, totalAmount: 0};
    const actor = req.authUser?.username || 'system';

    db.exec('BEGIN');
    try {
      if (lock) {
        autoPostedEmis = applyMonthLoanEmis(monthKey, actor, null, {useExistingTransaction: true});
        if (autoPostedEmis.postedCount > 0) {
          addAuditLog(
            monthKey,
            'LOAN_EMIS_AUTO_POSTED_ON_LOCK',
            msg(
              `${monthKey} লক করার পূর্বে স্বয়ংক্রিয়ভাবে ${autoPostedEmis.postedCount}টি লোনের কিস্তি (${autoPostedEmis.totalAmount}) সমন্বয় করা হয়েছে`,
              `Auto-posted ${autoPostedEmis.postedCount} pending loan EMI(s) totaling ${autoPostedEmis.totalAmount} before locking ${monthKey}`
            ),
            req.authUser?.username || ''
          );
        }
        autoPostedPf = applyMonthPfContributions(monthKey, actor);
        if (autoPostedPf.postedCount > 0) {
          addAuditLog(
            monthKey,
            'PF_AUTO_POSTED_ON_LOCK',
            `Auto-posted PF contributions for ${autoPostedPf.postedCount} employee(s) (Emp: ${autoPostedPf.totalEmployeeShare}, Er: ${autoPostedPf.totalEmployerShare})`,
            req.authUser?.username || ''
          );
        }
        autoPostedArrears = postPendingArrearsForMonth(monthKey);
        if (autoPostedArrears.postedCount > 0) {
          addAuditLog(
            monthKey,
            'ARREARS_AUTO_POSTED_ON_LOCK',
            `Auto-posted ${autoPostedArrears.postedCount} pending arrear(s) totaling ${autoPostedArrears.totalAmount}`,
            req.authUser?.username || ''
          );
        }
        freezeMonthPayrollSnapshots(monthKey, actor, true);
      } else {
        clearMonthPayrollSnapshots(monthKey);
      }

      const hash = computeMonthDataHash(monthKey);
      db.prepare('UPDATE month_configs SET isLocked = ?, dataHash = ?, updatedAt = ? WHERE monthKey = ?').run(
        lock ? 1 : 0,
        hash,
        new Date().toISOString(),
        monthKey
      );

      addAuditLog(
        monthKey,
        lock ? 'MONTH_LOCKED' : 'MONTH_UNLOCKED',
        lock
          ? msg(`${monthKey} মাসের হিসাব চূড়ান্ত ও লক করা হয়েছে`, `Finalized and locked payroll for ${monthKey}`)
          : msg(`${monthKey} মাসের হিসাব সম্পাদনার জন্য আনলক করা হয়েছে`, `Unlocked payroll for editing in ${monthKey}`),
        req.authUser?.username || ''
      );
      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    bumpDataRevision();
    res.json({
      monthConfig: getOrCreateMonthConfig(year, month),
      autoPostedEmis,
      autoPostedPf,
      autoPostedArrears,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : msg('লক অবস্থা পরিবর্তন করা যায়নি।', 'Failed to toggle lock status.'),
    });
  }
});

// 5. Attendance Updates
app.put('/api/attendance/cell', (req: AuthenticatedRequest, res) => {
  try {
    const monthKey = sanitizeString(req.body.monthKey, 10);
    const employeeId = sanitizeString(req.body.employeeId, 40);
    const day = Number(req.body.day);
    let status = req.body.status as AttendanceStatus;
    let regularOtHours = assertHoursRange(req.body.regularOtHours ?? 0, 'Regular OT');
    let holidayOtHours = assertHoursRange(req.body.holidayOtHours ?? 0, 'Holiday OT');
    let inTime = sanitizeOptionalTimeHHMM(req.body.inTime, msg('ইন টাইম', 'IN Time'));
    let outTime = sanitizeOptionalTimeHHMM(req.body.outTime, msg('আউট টাইম', 'OUT Time'));

    if (!isValidMonthKey(monthKey) || !employeeId || !Number.isInteger(day) || day < 1 || day > 31) {
      res.status(400).json({error: msg('সঠিক তারিখ ও শ্রমিক নির্বাচন করুন।', 'Select a valid date and employee.')});
      return;
    }
    if (!VALID_ATTENDANCE_STATUSES.has(status)) {
      res.status(400).json({error: msg('অবৈধ হাজিরা স্ট্যাটাস।', 'Invalid attendance status.')});
      return;
    }

    const lockCheck = checkMonthUnlocked(monthKey);
    if (!lockCheck.ok) {
      res.status(423).json({error: lockCheck.message});
      return;
    }

    const [yStr, mStr] = monthKey.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    const allEmps = listEmployees();
    const emp = allEmps.find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;

    const canManageAttendance =
      req.authUser?.role === 'admin' ||
      hasModulePermission(req.authUser?.permissions, 'attendance', 'manage');
    const rawCompOffInput = req.body.compOffDays;
    let compOffDays =
      rawCompOffInput === 0.5 || rawCompOffInput === '0.5'
        ? 0.5
        : rawCompOffInput === 1 || rawCompOffInput === '1'
          ? 1
          : 0;
    let isRosterWeeklyOff = false;

    const existingRow = db
      .prepare('SELECT status, inTime, outTime, COALESCE(compOffDays, 0) as compOffDays FROM attendance WHERE monthKey = ? AND employeeId = ? AND day = ?')
      .get(monthKey, employeeId, day) as {status: AttendanceStatus; inTime: string; outTime: string; compOffDays: number} | undefined;
    if (!canManageAttendance) {
      // Overtime-only user: keep existing attendance status, punch times & comp-off credit intact
      if (existingRow) {
        status = existingRow.status;
        inTime = existingRow.inTime || '';
        outTime = existingRow.outTime || '';
        compOffDays = Number(existingRow.compOffDays) || 0;
      } else if (status !== 'P' && status !== 'W') {
        res.status(403).json({
          error: msg('হাজিরার স্ট্যাটাস পরিবর্তনের অনুমতি আপনার রোলে নেই।', 'Your role cannot modify attendance status.'),
        });
        return;
      } else {
        compOffDays = 0;
      }
    }

    if (status !== 'W' && status !== 'G') {
      compOffDays = 0;
    } else if (compOffDays > 0) {
      // Prevent double-counting: Comp-Off credit replaces OT pay for this duty day
      regularOtHours = 0;
      holidayOtHours = 0;
    }

    const shifts = listShifts();
    const shiftById = new Map<number, ShiftDefinition>();
    shifts.forEach((s) => shiftById.set(s.id, s));
    const roster = getMonthRosterEntries(monthKey).filter((r) => r.employeeId === employeeId);
    const rosterEntry = roster.find((r) => r.day === day);
    isRosterWeeklyOff = Boolean(rosterEntry?.isWeeklyOff);

    let lateMinutes = 0;
    if (status === 'A') {
      inTime = '';
      outTime = '';
      lateMinutes = 0;
      regularOtHours = 0;
      holidayOtHours = 0;
      compOffDays = 0;
    } else if (Number.isInteger(year) && Number.isInteger(month)) {
      const cfg = getOrCreateMonthConfig(year, month);
      const resolved = resolveEmployeeDayRoster({
        year,
        month,
        day,
        employee: emp,
        monthWeeklyHolidays: cfg.weeklyHolidays,
        rosterEntry,
        shiftById,
      });
      if (resolved.isWeeklyOff && rosterEntry?.isWeeklyOff) {
        isRosterWeeklyOff = true;
      }
      const effectiveShift =
        resolved.shift ||
        ((status === 'P' || status === 'H') && emp.defaultShiftId != null
          ? shiftById.get(emp.defaultShiftId) || null
          : null);
      const metrics = calculateAttendanceTimeMetrics({
        status,
        inTime,
        outTime,
        shift: effectiveShift,
      });
      lateMinutes = metrics.lateMinutes;
    }

    db.prepare(
      `INSERT INTO attendance (
         monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
         status = excluded.status,
         regularOtHours = excluded.regularOtHours,
         holidayOtHours = excluded.holidayOtHours,
         inTime = excluded.inTime,
         outTime = excluded.outTime,
         lateMinutes = excluded.lateMinutes,
         compOffDays = excluded.compOffDays`
    ).run(monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays);

    syncAttendanceCompOffCredit({
      monthKey,
      employeeId,
      day,
      status,
      compOffDays,
      isRosterWeeklyOff,
      grantedBy: req.authUser?.username || '',
    });

    if (Number.isInteger(year) && Number.isInteger(month)) {
      const nightShiftIds = new Set(shifts.filter((s) => s.isNightShift).map((s) => s.id));
      const hasNightShift =
        (emp.defaultShiftId != null && nightShiftIds.has(emp.defaultShiftId)) ||
        roster.some((r) => r.shiftId != null && nightShiftIds.has(r.shiftId));
      if (hasNightShift) {
        syncRosterToAttendanceAndNightAllowance(year, month, {
          syncHolidays: false,
          syncNightAllowance: true,
          employeeIds: [employeeId],
        });
      }
    }

    refreshMonthHashIfUnlocked(monthKey);
    res.json({
      attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
      adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('হাজিরা সংরক্ষণ করা যায়নি।', 'Failed to save attendance.')});
  }
});

app.put('/api/attendance/bulk-time-sheet', (req: AuthenticatedRequest, res) => {
  try {
    const monthKey = sanitizeString(req.body.monthKey, 10);
    const day = Number(req.body.day);
    const entries = req.body.entries as Array<{
      employeeId?: unknown;
      status?: unknown;
      inTime?: unknown;
      outTime?: unknown;
      regularOtHours?: unknown;
      holidayOtHours?: unknown;
    }>;

    if (!monthKey || !Number.isInteger(day) || day < 1 || day > 31) {
      res.status(400).json({error: msg('সঠিক মাস ও তারিখ নির্বাচন করুন।', 'Select a valid month and day.')});
      return;
    }
    if (!Array.isArray(entries) || entries.length === 0 || entries.length > 5000) {
      res.status(400).json({error: msg('সংরক্ষণের জন্য বৈধ ইন-আউট শীট এন্ট্রি প্রদান করুন।', 'Provide valid in-out time sheet entries to save.')});
      return;
    }

    const lockCheck = checkMonthUnlocked(monthKey);
    if (!lockCheck.ok) {
      res.status(423).json({error: lockCheck.message});
      return;
    }

    const [yStr, mStr] = monthKey.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    if (!Number.isInteger(year) || !Number.isInteger(month)) {
      res.status(400).json({error: msg('অবৈধ মাস কী।', 'Invalid month key.')});
      return;
    }

    const cfg = getOrCreateMonthConfig(year, month);
    const allEmps = listEmployees();
    const empById = new Map<string, Employee>();
    allEmps.forEach((e) => empById.set(e.employeeId, e));

    const shifts = listShifts();
    const shiftById = new Map<number, ShiftDefinition>();
    shifts.forEach((s) => shiftById.set(s.id, s));
    const nightShiftIds = new Set(shifts.filter((s) => s.isNightShift).map((s) => s.id));

    const monthRoster = getMonthRosterEntries(monthKey);
    const rosterByEmp = new Map<string, RosterEntry>();
    monthRoster.forEach((r) => {
      if (r.day === day) rosterByEmp.set(r.employeeId, r);
    });

    const sanitizedRows: Array<{
      employeeId: string;
      status: AttendanceStatus;
      inTime: string;
      outTime: string;
      lateMinutes: number;
      regularOtHours: number;
      holidayOtHours: number;
    }> = [];

    for (const raw of entries) {
      const employeeId = sanitizeString(raw.employeeId, 40);
      const emp = empById.get(employeeId);
      if (!emp) {
        res.status(400).json({error: msg(`অজানা শ্রমিক আইডি: ${employeeId || '(খালি)'}`, `Unknown employee ID: ${employeeId || '(empty)'}`)});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;
      const status = raw.status as AttendanceStatus;
      if (!VALID_ATTENDANCE_STATUSES.has(status)) {
        res.status(400).json({error: msg(`${employeeId} এর জন্য অবৈধ হাজিরা স্ট্যাটাস।`, `Invalid attendance status for ${employeeId}.`)});
        return;
      }

      let inTime = sanitizeOptionalTimeHHMM(raw.inTime, msg(`${employeeId} ইন টাইম`, `${employeeId} IN time`));
      let outTime = sanitizeOptionalTimeHHMM(raw.outTime, msg(`${employeeId} আউট টাইম`, `${employeeId} OUT time`));
      let regularOtHours = assertHoursRange(raw.regularOtHours ?? 0, `${employeeId} Regular OT`);
      let holidayOtHours = assertHoursRange(raw.holidayOtHours ?? 0, `${employeeId} Holiday OT`);
      let lateMinutes = 0;

      if (status === 'A') {
        inTime = '';
        outTime = '';
        lateMinutes = 0;
        regularOtHours = 0;
        holidayOtHours = 0;
      } else {
        const resolved = resolveEmployeeDayRoster({
          year,
          month,
          day,
          employee: emp,
          monthWeeklyHolidays: cfg.weeklyHolidays,
          rosterEntry: rosterByEmp.get(employeeId),
          shiftById,
        });
        const effectiveShift =
          resolved.shift ||
          ((status === 'P' || status === 'H') && emp.defaultShiftId != null
            ? shiftById.get(emp.defaultShiftId) || null
            : null);
        const metrics = calculateAttendanceTimeMetrics({
          status,
          inTime,
          outTime,
          shift: effectiveShift,
        });
        lateMinutes = metrics.lateMinutes;
      }

      sanitizedRows.push({
        employeeId,
        status,
        inTime,
        outTime,
        lateMinutes,
        regularOtHours,
        holidayOtHours,
      });
    }

    const upsertStmt = db.prepare(
      `INSERT INTO attendance (
         monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
         status = excluded.status,
         regularOtHours = excluded.regularOtHours,
         holidayOtHours = excluded.holidayOtHours,
         inTime = excluded.inTime,
         outTime = excluded.outTime,
         lateMinutes = excluded.lateMinutes,
         compOffDays = 0`
    );

    db.exec('BEGIN');
    try {
      for (const row of sanitizedRows) {
        upsertStmt.run(
          monthKey,
          row.employeeId,
          day,
          row.status,
          row.regularOtHours,
          row.holidayOtHours,
          row.inTime,
          row.outTime,
          row.lateMinutes
        );
        syncAttendanceCompOffCredit({
          monthKey,
          employeeId: row.employeeId,
          day,
          status: row.status,
          compOffDays: 0,
        });
      }

      if (nightShiftIds.size > 0) {
        const affectedNightIds = sanitizedRows
          .map((r) => r.employeeId)
          .filter((eid) => {
            const emp = empById.get(eid);
            return (
              (emp?.defaultShiftId != null && nightShiftIds.has(emp.defaultShiftId)) ||
              monthRoster.some(
                (r) => r.employeeId === eid && r.shiftId != null && nightShiftIds.has(r.shiftId)
              )
            );
          });
        if (affectedNightIds.length > 0) {
          syncRosterToAttendanceAndNightAllowance(year, month, {
            syncHolidays: false,
            syncNightAllowance: true,
            employeeIds: affectedNightIds,
          });
        }
      }

      addAuditLog(
        monthKey,
        'DAILY_TIME_SHEET_UPDATE',
        msg(
          `${monthKey}-${String(day).padStart(2, '0')} তারিখের ${sanitizedRows.length} জন কর্মীর ইন-আউট টাইম শীট আপডেট করা হয়েছে`,
          `Updated daily in-out time sheet for ${sanitizedRows.length} employees on ${monthKey}-${String(day).padStart(2, '0')}`
        )
      );
      refreshMonthHashIfUnlocked(monthKey);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    res.json({
      updatedCount: sanitizedRows.length,
      attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
      adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : msg('দৈনিক ইন-আউট শীট সংরক্ষণ করা যায়নি।', 'Failed to save daily in-out sheet.'),
    });
  }
});

app.put('/api/attendance/bulk-cells', (req: AuthenticatedRequest, res) => {
  try {
    const conflictMode =
      req.body?.conflictMode === 'skip_existing' ? 'skip_existing' : 'overwrite';
    const items = req.body.items as Array<{
      date?: unknown;
      monthKey?: unknown;
      day?: unknown;
      employeeId?: unknown;
      status?: unknown;
      inTime?: unknown;
      outTime?: unknown;
      regularOtHours?: unknown;
      holidayOtHours?: unknown;
    }>;

    if (!Array.isArray(items) || items.length === 0 || items.length > 20000) {
      res.status(400).json({
        error: msg(
          'ইমপোর্ট করার জন্য বৈধ হাজিরা সারি প্রদান করুন (সর্বোচ্চ ২০,০০০টি)।',
          'Provide valid attendance rows to import (maximum 20,000 rows).'
        ),
      });
      return;
    }

    const allEmps = listEmployees();
    const empById = new Map<string, Employee>();
    allEmps.forEach((e) => empById.set(e.employeeId, e));

    const shifts = listShifts();
    const shiftById = new Map<number, ShiftDefinition>();
    shifts.forEach((s) => shiftById.set(s.id, s));
    const nightShiftIds = new Set(shifts.filter((s) => s.isNightShift).map((s) => s.id));

    const monthConfigCache = new Map<string, ReturnType<typeof getOrCreateMonthConfig>>();
    const monthRosterCache = new Map<string, Map<string, RosterEntry>>();
    const touchedMonths = new Set<string>();
    const touchedNightEmployeesByMonth = new Map<string, Set<string>>();

    const sanitizedRows: Array<{
      monthKey: string;
      year: number;
      month: number;
      day: number;
      employeeId: string;
      status: AttendanceStatus;
      inTime: string;
      outTime: string;
      lateMinutes: number;
      regularOtHours: number;
      holidayOtHours: number;
    }> = [];

    for (const raw of items) {
      const employeeId = sanitizeString(raw.employeeId, 40);
      const emp = empById.get(employeeId);
      if (!emp) {
        res.status(400).json({error: msg(`অজানা শ্রমিক আইডি: ${employeeId || '(খালি)'}`, `Unknown employee ID: ${employeeId || '(empty)'}`)});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;

      let monthKey = sanitizeString(raw.monthKey, 10);
      let day = Number(raw.day);
      const dateStr = sanitizeString(raw.date, 20);
      if (dateStr) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
        if (!m) {
          res.status(400).json({error: msg(`${employeeId} এর জন্য অবৈধ তারিখ ফরম্যাট: ${dateStr}`, `Invalid date format for ${employeeId}: ${dateStr}`)});
          return;
        }
        monthKey = `${m[1]}-${m[2]}`;
        day = Number(m[3]);
      }

      const mkMatch = /^(\d{4})-(\d{2})$/.exec(monthKey);
      if (!mkMatch || !Number.isInteger(day) || day < 1 || day > 31) {
        res.status(400).json({
          error: msg(`${employeeId} এর জন্য সঠিক মাস ও তারিখ (১-৩১) আবশ্যক।`, `Valid month and day (1-31) required for ${employeeId}.`),
        });
        return;
      }
      const year = Number(mkMatch[1]);
      const month = Number(mkMatch[2]);
      const maxDays = getDaysInMonth(year, month);
      if (day > maxDays) {
        res.status(400).json({error: msg(`${monthKey} মাসে ${day} তারিখ নেই।`, `Day ${day} does not exist in ${monthKey}.`)});
        return;
      }

      if (!touchedMonths.has(monthKey)) {
        const lockCheck = checkMonthUnlocked(monthKey);
        if (!lockCheck.ok) {
          res.status(423).json({error: `${monthKey}: ${lockCheck.message}`});
          return;
        }
        touchedMonths.add(monthKey);
      }

      const status = raw.status as AttendanceStatus;
      if (!VALID_ATTENDANCE_STATUSES.has(status)) {
        res.status(400).json({
          error: msg(
            `${employeeId} (${monthKey}-${String(day).padStart(2, '0')}): অবৈধ স্ট্যাটাস।`,
            `${employeeId} (${monthKey}-${String(day).padStart(2, '0')}): Invalid attendance status.`
          ),
        });
        return;
      }

      let inTime = sanitizeOptionalTimeHHMM(raw.inTime, msg(`${employeeId} ইন টাইম`, `${employeeId} IN time`));
      let outTime = sanitizeOptionalTimeHHMM(raw.outTime, msg(`${employeeId} আউট টাইম`, `${employeeId} OUT time`));
      const hasExplicitReg =
        raw.regularOtHours !== undefined &&
        raw.regularOtHours !== null &&
        String(raw.regularOtHours).trim() !== '';
      const hasExplicitHol =
        raw.holidayOtHours !== undefined &&
        raw.holidayOtHours !== null &&
        String(raw.holidayOtHours).trim() !== '';

      let regularOtHours = hasExplicitReg
        ? assertHoursRange(raw.regularOtHours, `${employeeId} Regular OT`)
        : 0;
      let holidayOtHours = hasExplicitHol
        ? assertHoursRange(raw.holidayOtHours, `${employeeId} Holiday OT`)
        : 0;
      let lateMinutes = 0;

      if (status === 'A') {
        inTime = '';
        outTime = '';
        lateMinutes = 0;
        regularOtHours = 0;
        holidayOtHours = 0;
      } else {
        let cfg = monthConfigCache.get(monthKey);
        if (!cfg) {
          cfg = getOrCreateMonthConfig(year, month);
          monthConfigCache.set(monthKey, cfg);
        }
        let rosterByKey = monthRosterCache.get(monthKey);
        if (!rosterByKey) {
          rosterByKey = new Map<string, RosterEntry>();
          for (const r of getMonthRosterEntries(monthKey)) {
            rosterByKey.set(`${r.employeeId}__${r.day}`, r);
          }
          monthRosterCache.set(monthKey, rosterByKey);
        }
        const resolved = resolveEmployeeDayRoster({
          year,
          month,
          day,
          employee: emp,
          monthWeeklyHolidays: cfg.weeklyHolidays,
          rosterEntry: rosterByKey.get(`${employeeId}__${day}`),
          shiftById,
        });
        const effectiveShift =
          resolved.shift ||
          ((status === 'P' || status === 'H') && emp.defaultShiftId != null
            ? shiftById.get(emp.defaultShiftId) || null
            : null);
        const metrics = calculateAttendanceTimeMetrics({
          status,
          inTime,
          outTime,
          shift: effectiveShift,
        });
        lateMinutes = metrics.lateMinutes;
        if (inTime && outTime) {
          if (!hasExplicitReg) regularOtHours = metrics.regularOtHours;
          if (!hasExplicitHol) holidayOtHours = metrics.holidayOtHours;
        }
      }

      if (nightShiftIds.size > 0) {
        const rosterByKey = monthRosterCache.get(monthKey);
        const rosterEntry = rosterByKey?.get(`${employeeId}__${day}`);
        const isNight =
          (emp.defaultShiftId != null && nightShiftIds.has(emp.defaultShiftId)) ||
          (rosterEntry?.shiftId != null && nightShiftIds.has(rosterEntry.shiftId));
        if (isNight) {
          let set = touchedNightEmployeesByMonth.get(monthKey);
          if (!set) {
            set = new Set<string>();
            touchedNightEmployeesByMonth.set(monthKey, set);
          }
          set.add(employeeId);
        }
      }

      sanitizedRows.push({
        monthKey,
        year,
        month,
        day,
        employeeId,
        status,
        inTime,
        outTime,
        lateMinutes,
        regularOtHours,
        holidayOtHours,
      });
    }

    const upsertStmt = db.prepare(
      conflictMode === 'skip_existing'
        ? `INSERT INTO attendance (
             monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
           ON CONFLICT(monthKey, employeeId, day) DO NOTHING`
        : `INSERT INTO attendance (
             monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
           ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
             status = excluded.status,
             regularOtHours = excluded.regularOtHours,
             holidayOtHours = excluded.holidayOtHours,
             inTime = excluded.inTime,
             outTime = excluded.outTime,
             lateMinutes = excluded.lateMinutes,
             compOffDays = 0`
    );

    let updatedCount = 0;
    let skippedCount = 0;
    const updatedByMonth = new Map<string, number>();
    const skippedByMonth = new Map<string, number>();

    db.exec('BEGIN');
    try {
      for (const row of sanitizedRows) {
        const result = upsertStmt.run(
          row.monthKey,
          row.employeeId,
          row.day,
          row.status,
          row.regularOtHours,
          row.holidayOtHours,
          row.inTime,
          row.outTime,
          row.lateMinutes
        );
        const changed = Number(result.changes || 0);
        if (changed > 0) {
          updatedCount += 1;
          updatedByMonth.set(row.monthKey, (updatedByMonth.get(row.monthKey) || 0) + 1);
          if (conflictMode !== 'skip_existing') {
            syncAttendanceCompOffCredit({
              monthKey: row.monthKey,
              employeeId: row.employeeId,
              day: row.day,
              status: row.status,
              compOffDays: 0,
            });
          }
        } else {
          skippedCount += 1;
          skippedByMonth.set(row.monthKey, (skippedByMonth.get(row.monthKey) || 0) + 1);
        }
      }

      for (const mk of touchedMonths) {
        const [yStr, mStr] = mk.split('-');
        const year = Number(yStr);
        const month = Number(mStr);
        const nightSet = touchedNightEmployeesByMonth.get(mk);
        if (nightSet && nightSet.size > 0) {
          syncRosterToAttendanceAndNightAllowance(year, month, {
            syncHolidays: false,
            syncNightAllowance: true,
            employeeIds: Array.from(nightSet),
          });
        }
        const mkUpdated = updatedByMonth.get(mk) || 0;
        const mkSkipped = skippedByMonth.get(mk) || 0;
        addAuditLog(
          mk,
          'EXCEL_ATTENDANCE_IMPORT',
          mkSkipped > 0
            ? msg(
                `${mk} মাসে Excel/CSV থেকে ${mkUpdated}টি হাজিরা সংরক্ষণ ও ${mkSkipped}টি বিদ্যমান এন্ট্রি অপরিবর্তিত রাখা হয়েছে`,
                `Imported ${mkUpdated} attendance rows from Excel/CSV for ${mk} (${mkSkipped} existing kept)`
              )
            : msg(
                `${mk} মাসে Excel/CSV থেকে ${mkUpdated}টি হাজিরা এন্ট্রি ইমপোর্ট করা হয়েছে`,
                `Imported ${mkUpdated} attendance entries from Excel/CSV for ${mk}`
              )
        );
        refreshMonthHashIfUnlocked(mk);
      }

      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    res.json({
      updatedCount,
      skippedCount,
      conflictMode,
      touchedMonths: Array.from(touchedMonths),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : msg('Excel/CSV হাজিরা ইমপোর্ট সংরক্ষণ করা যায়নি।', 'Failed to save Excel/CSV attendance import.'),
    });
  }
});

app.put('/api/attendance/bulk-day', (req: AuthenticatedRequest, res) => {
  try {
    const monthKey = sanitizeString(req.body.monthKey, 10);
    const day = Number(req.body.day);
    const status = req.body.status as AttendanceStatus;
    const employeeIds = Array.isArray(req.body.employeeIds)
      ? req.body.employeeIds.map((x: unknown) => sanitizeString(x, 40)).filter(Boolean)
      : [];

    if (!monthKey || !Number.isInteger(day) || day < 1 || day > 31 || !VALID_ATTENDANCE_STATUSES.has(status)) {
      res.status(400).json({error: msg('অবৈধ তারিখ বা হাজিরা স্ট্যাটাস।', 'Invalid date or attendance status.')});
      return;
    }

    const lockCheck = checkMonthUnlocked(monthKey);
    if (!lockCheck.ok) {
      res.status(423).json({error: lockCheck.message});
      return;
    }

    const allEmps = listEmployees();
    const empById = new Map<string, Employee>();
    allEmps.forEach((e) => empById.set(e.employeeId, e));

    if (employeeIds.length > 0) {
      for (const eid of employeeIds) {
        const emp = empById.get(eid);
        if (emp && !assertDepartmentAccess(req, res, emp.department)) return;
      }
    }

    const targets: string[] =
      Array.isArray(employeeIds) && employeeIds.length > 0
        ? employeeIds.map((id) => String(id).trim()).filter(Boolean)
        : filterEmployeesForUser(req.authUser, allEmps)
            .filter((e) => e.status === 'Active')
            .map((e) => e.employeeId);

    const rawBulkCompOff = req.body.compOffDays;
    const bulkCompOffDays =
      (status === 'W' || status === 'G') && (rawBulkCompOff === 0.5 || rawBulkCompOff === '0.5')
        ? 0.5
        : (status === 'W' || status === 'G') && (rawBulkCompOff === 1 || rawBulkCompOff === '1')
          ? 1
          : 0;
    const rosterForMonth =
      bulkCompOffDays > 0 ? getMonthRosterEntries(monthKey) : [];
    const rosterByEmpDay = new Map<string, RosterEntry>();
    for (const r of rosterForMonth) {
      rosterByEmpDay.set(`${r.employeeId}__${r.day}`, r);
    }

    const stmt =
      status === 'A'
        ? db.prepare(
            `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays)
             VALUES (?, ?, ?, ?, 0, 0, '', '', 0, 0)
             ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
               status = excluded.status,
               regularOtHours = 0,
               holidayOtHours = 0,
               inTime = '',
               outTime = '',
               lateMinutes = 0,
               compOffDays = 0`
          )
        : bulkCompOffDays > 0
          ? db.prepare(
              `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays)
               VALUES (?, ?, ?, ?, 0, 0, '', '', 0, ?)
               ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
                 status = excluded.status,
                 regularOtHours = 0,
                 holidayOtHours = 0,
                 compOffDays = excluded.compOffDays`
            )
          : db.prepare(
              `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays)
               VALUES (?, ?, ?, ?, 0, 0, '', '', 0, 0)
               ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
                 status = excluded.status,
                 compOffDays = 0`
            );

    db.exec('BEGIN');
    try {
      for (const empId of targets) {
        if (bulkCompOffDays > 0) {
          stmt.run(monthKey, empId, day, status, bulkCompOffDays);
          const rosterHit = rosterByEmpDay.get(`${empId}__${day}`);
          syncAttendanceCompOffCredit({
            monthKey,
            employeeId: empId,
            day,
            status,
            compOffDays: bulkCompOffDays,
            isRosterWeeklyOff: Boolean(rosterHit?.isWeeklyOff),
            grantedBy: req.authUser?.username || '',
          });
        } else {
          stmt.run(monthKey, empId, day, status);
          syncAttendanceCompOffCredit({monthKey, employeeId: empId, day, status, compOffDays: 0});
        }
      }
      const [yStr, mStr] = monthKey.split('-');
      const year = Number(yStr);
      const month = Number(mStr);
      if (Number.isInteger(year) && Number.isInteger(month)) {
        const shifts = listShifts();
        const nightShiftIds = new Set(shifts.filter((s) => s.isNightShift).map((s) => s.id));
        if (nightShiftIds.size > 0) {
          const roster = getMonthRosterEntries(monthKey);
          const nightTargetIds = targets.filter((eid) => {
            const emp = empById.get(eid);
            return (
              (emp?.defaultShiftId != null && nightShiftIds.has(emp.defaultShiftId)) ||
              roster.some((r) => r.employeeId === eid && r.shiftId != null && nightShiftIds.has(r.shiftId))
            );
          });
          if (nightTargetIds.length > 0) {
            syncRosterToAttendanceAndNightAllowance(year, month, {
              syncHolidays: false,
              syncNightAllowance: true,
              employeeIds: nightTargetIds,
            });
          }
        }
      }
      refreshMonthHashIfUnlocked(monthKey);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    res.json({
      attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
      adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('বাল্ক হাজিরা আপডেট করা যায়নি।', 'Failed to update bulk attendance.')});
  }
});

app.put('/api/attendance/bulk-employee', (req: AuthenticatedRequest, res) => {
  try {
    const year = Number(req.body.year);
    const month = Number(req.body.month);
    const employeeId = sanitizeString(req.body.employeeId, 40);
    const status = req.body.status as AttendanceStatus;
    const includeHolidays = Boolean(req.body.includeHolidays);

    if (!Number.isInteger(year) || !Number.isInteger(month) || !employeeId || !VALID_ATTENDANCE_STATUSES.has(status)) {
      res.status(400).json({error: msg('অবৈধ তথ্য।', 'Invalid request payload.')});
      return;
    }
    const monthKey = getMonthKey(year, month);
    const lockCheck = checkMonthUnlocked(monthKey);
    if (!lockCheck.ok) {
      res.status(423).json({error: lockCheck.message});
      return;
    }

    const cfg = getOrCreateMonthConfig(year, month);
    const totalDays = getDaysInMonth(year, month);
    const emp = listEmployees().find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;

    const shifts = listShifts();
    const shiftById = new Map<number, ShiftDefinition>();
    shifts.forEach((s) => shiftById.set(s.id, s));
    const empRoster = getMonthRosterEntries(monthKey).filter((r) => r.employeeId === employeeId);
    const rosterByDay = new Map<number, RosterEntry>();
    empRoster.forEach((r) => rosterByDay.set(r.day, r));

    const stmt =
      status === 'A'
        ? db.prepare(
            `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes)
             VALUES (?, ?, ?, ?, 0, 0, '', '', 0)
             ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
               status = excluded.status,
               regularOtHours = 0,
               holidayOtHours = 0,
               inTime = '',
               outTime = '',
               lateMinutes = 0`
          )
        : db.prepare(
            `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes)
             VALUES (?, ?, ?, ?, 0, 0, '', '', 0)
             ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET status = excluded.status`
          );

    db.exec('BEGIN');
    try {
      for (let d = 1; d <= totalDays; d++) {
        const resolved = resolveEmployeeDayRoster({
          year,
          month,
          day: d,
          employee: emp,
          monthWeeklyHolidays: cfg.weeklyHolidays,
          rosterEntry: rosterByDay.get(d),
          shiftById,
        });
        const nextStatus = resolved.isWeeklyOff && !includeHolidays ? 'W' : status;
        stmt.run(monthKey, employeeId, d, nextStatus);
        if (nextStatus !== 'W' && nextStatus !== 'G') {
          db.prepare('UPDATE attendance SET compOffDays = 0 WHERE monthKey = ? AND employeeId = ? AND day = ?').run(monthKey, employeeId, d);
          syncAttendanceCompOffCredit({monthKey, employeeId, day: d, status: nextStatus, compOffDays: 0});
        }
      }
      const nightShiftIds = new Set(shifts.filter((s) => s.isNightShift).map((s) => s.id));
      const hasNightShift =
        (emp.defaultShiftId != null && nightShiftIds.has(emp.defaultShiftId)) ||
        empRoster.some((r) => r.shiftId != null && nightShiftIds.has(r.shiftId));
      if (hasNightShift) {
        syncRosterToAttendanceAndNightAllowance(year, month, {
          syncHolidays: false,
          syncNightAllowance: true,
          employeeIds: [employeeId],
        });
      }
      refreshMonthHashIfUnlocked(monthKey);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    res.json({
      attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
      adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('হাজিরা আপডেট করা যায়নি।', 'Failed to update attendance.')});
  }
});

// 3E. Clear Future Attendance (Purges advance attendance records from tomorrow onward)
app.post('/api/attendance/clear-future', (req: AuthenticatedRequest, res) => {
  try {
    const {year, month} = req.body as {year?: number; month?: number};
    const now = new Date();
    const y = Number(year) || now.getFullYear();
    const m = Number(month) || now.getMonth() + 1;
    const monthKey = getMonthKey(y, m);

    const unlockCheck = checkMonthUnlocked(monthKey);
    if (!unlockCheck.ok) {
      res.status(403).json({error: unlockCheck.message});
      return;
    }

    let fromDay = 1;
    if (y === now.getFullYear() && m === now.getMonth() + 1) {
      fromDay = now.getDate() + 1;
    } else if (y < now.getFullYear() || (y === now.getFullYear() && m < now.getMonth() + 1)) {
      res.status(400).json({
        error: msg(
          'অতীতের সমাপ্ত মাসের ক্ষেত্রে ভবিষ্যতের হাজিরা প্রযোজ্য নয়।',
          'Clearing future attendance is not applicable to past months.'
        ),
      });
      return;
    }

    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const allowedEmpIds = allowedDepts
      ? filterEmployeesForUser(req.authUser, listEmployees()).map((e) => e.employeeId)
      : undefined;

    const {deletedCount} = clearFutureAttendance(monthKey, fromDay, allowedEmpIds);
    res.json({
      success: true,
      deletedCount,
      fromDay,
      message: msg(
        `${fromDay} তারিখ থেকে পরবর্তী সকল অগ্রিম হাজিরা রেকর্ড সফলভাবে মুছে ফেলা হয়েছে (${deletedCount} টি)।`,
        `Cleared ${deletedCount} advance attendance records from day ${fromDay} onward.`
      ),
      attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
    });
  } catch (err) {
    console.error('Clear future attendance error:', err);
    res.status(500).json({error: msg('ভবিষ্যতের হাজিরা মুছতে সমস্যা হয়েছে।', 'Failed to clear future attendance.')});
  }
});


// 6. Monthly Adjustments (Extra OT, 5 Bonuses, Other Deduction)
app.put('/api/adjustments', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body as Partial<MonthlyAdjustment>;
    const monthKey = sanitizeString(body.monthKey, 10);
    const employeeId = sanitizeString(body.employeeId, 40);
    if (!isValidMonthKey(monthKey) || !employeeId) {
      res.status(400).json({error: msg('মাস ও শ্রমিক নির্বাচন আবশ্যক।', 'Month and employee selection are required.')});
      return;
    }

    const lockCheck = checkMonthUnlocked(monthKey);
    if (!lockCheck.ok) {
      res.status(423).json({error: lockCheck.message});
      return;
    }

    const emp = listEmployees().find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;

    const canManageOt =
      req.authUser?.role === 'admin' ||
      hasModulePermission(req.authUser?.permissions, 'overtime', 'manage');
    const canManageBonus =
      req.authUser?.role === 'admin' ||
      hasModulePermission(req.authUser?.permissions, 'bonus', 'manage');

    const existingAdj = db
      .prepare('SELECT * FROM monthly_adjustments WHERE monthKey = ? AND employeeId = ?')
      .get(monthKey, employeeId) as unknown as MonthlyAdjustment | undefined;

    const extraRegularOtHours = canManageOt
      ? assertNonNegativeNumber(body.extraRegularOtHours ?? 0, msg('অতিরিক্ত Regular OT', 'Extra Regular OT'))
      : Number(existingAdj?.extraRegularOtHours ?? 0);
    const extraHolidayOtHours = canManageOt
      ? assertNonNegativeNumber(body.extraHolidayOtHours ?? 0, msg('অতিরিক্ত Holiday OT', 'Extra Holiday OT'))
      : Number(existingAdj?.extraHolidayOtHours ?? 0);
    const attendanceBonusOverride = canManageBonus
      ? body.attendanceBonusOverride !== null &&
        body.attendanceBonusOverride !== undefined &&
        String(body.attendanceBonusOverride).trim() !== ''
        ? assertNonNegativeNumber(body.attendanceBonusOverride, 'Attendance Bonus')
        : null
      : existingAdj?.attendanceBonusOverride ?? null;
    const attendanceBonus = canManageBonus
      ? attendanceBonusOverride !== null
        ? attendanceBonusOverride
        : assertNonNegativeNumber(body.attendanceBonus ?? 0, 'Attendance Bonus')
      : Number(existingAdj?.attendanceBonus ?? 0);
    const festivalBonus = canManageBonus
      ? assertNonNegativeNumber(body.festivalBonus ?? 0, 'Festival Bonus')
      : Number(existingAdj?.festivalBonus ?? 0);
    const productionBonus = canManageBonus
      ? assertNonNegativeNumber(body.productionBonus ?? 0, 'Production Bonus')
      : Number(existingAdj?.productionBonus ?? 0);
    const nightAllowance = canManageBonus
      ? assertNonNegativeNumber(body.nightAllowance ?? 0, 'Night Allowance')
      : Number(existingAdj?.nightAllowance ?? 0);
    const otherBonus = canManageBonus
      ? assertNonNegativeNumber(body.otherBonus ?? 0, 'Other Bonus')
      : Number(existingAdj?.otherBonus ?? 0);
    const otherDeduction = canManageBonus
      ? assertNonNegativeNumber(body.otherDeduction ?? 0, 'Other Deduction')
      : Number(existingAdj?.otherDeduction ?? 0);
    const deductionNote = canManageBonus
      ? sanitizeString(body.deductionNote, 200)
      : String(existingAdj?.deductionNote || '');
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO monthly_adjustments (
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
        updatedAt = excluded.updatedAt`
    ).run(
      monthKey,
      employeeId,
      extraRegularOtHours,
      extraHolidayOtHours,
      attendanceBonus,
      attendanceBonusOverride,
      festivalBonus,
      productionBonus,
      nightAllowance,
      otherBonus,
      otherDeduction,
      deductionNote,
      now
    );

    refreshMonthHashIfUnlocked(monthKey);
    res.json({adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey)});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('সমন্বয় সংরক্ষণ করা যায়নি।', 'Failed to save adjustment.')});
  }
});

app.put('/api/adjustments/bulk', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body as {
      monthKey?: unknown;
      items?: Array<Partial<MonthlyAdjustment>>;
    };
    const monthKey = sanitizeString(body.monthKey, 10);
    if (!monthKey) {
      res.status(400).json({error: msg('মাস নির্বাচন আবশ্যক।', 'Month selection is required.')});
      return;
    }

    const lockCheck = checkMonthUnlocked(monthKey);
    if (!lockCheck.ok) {
      res.status(423).json({error: lockCheck.message});
      return;
    }

    if (!Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({error: msg('আপডেট করার জন্য কমপক্ষে একটি কর্মীর তথ্য প্রয়োজন।', 'At least one employee item is required.')});
      return;
    }
    if (body.items.length > 5000) {
      res.status(400).json({error: msg('একসাথে সর্বোচ্চ ৫,০০০ জন কর্মীর ডাটা আপডেট করা যাবে।', 'Maximum 5,000 employee records can be updated at once.')});
      return;
    }

    const allEmps = listEmployees();
    const empById = new Map<string, Employee>();
    allEmps.forEach((e) => empById.set(e.employeeId, e));

    const canManageOt =
      req.authUser?.role === 'admin' ||
      hasModulePermission(req.authUser?.permissions, 'overtime', 'manage');
    const canManageBonus =
      req.authUser?.role === 'admin' ||
      hasModulePermission(req.authUser?.permissions, 'bonus', 'manage');

    const existingAdjMap = new Map<string, MonthlyAdjustment>();
    getMonthAdjustments(monthKey).forEach((a) => existingAdjMap.set(a.employeeId, a));

    for (const item of body.items) {
      const employeeId = sanitizeString(item.employeeId, 40);
      const emp = empById.get(employeeId);
      if (!emp) {
        res.status(404).json({error: msg(`অজানা শ্রমিক আইডি: ${employeeId || '(খালি)'}`, `Unknown employee ID: ${employeeId || '(empty)'}`)});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;
    }

    const now = new Date().toISOString();
    const upsertStmt = db.prepare(
      `INSERT INTO monthly_adjustments (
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
        updatedAt = excluded.updatedAt`
    );

    const validatedRows = body.items.map((item) => {
      const employeeId = sanitizeString(item.employeeId, 40);
      if (!employeeId) {
        throw new Error(msg('প্রতিটি সারিতে বৈধ কর্মী আইডি থাকতে হবে।', 'Each row must include a valid Employee ID.'));
      }
      const existingAdj = existingAdjMap.get(employeeId);
      const extraRegularOtHours = canManageOt
        ? assertNonNegativeNumber(
            item.extraRegularOtHours ?? 0,
            msg('অতিরিক্ত Regular OT', 'Extra Regular OT')
          )
        : Number(existingAdj?.extraRegularOtHours ?? 0);
      const extraHolidayOtHours = canManageOt
        ? assertNonNegativeNumber(
            item.extraHolidayOtHours ?? 0,
            msg('অতিরিক্ত Holiday OT', 'Extra Holiday OT')
          )
        : Number(existingAdj?.extraHolidayOtHours ?? 0);
      const attendanceBonusOverride = canManageBonus
        ? item.attendanceBonusOverride !== null &&
          item.attendanceBonusOverride !== undefined &&
          String(item.attendanceBonusOverride).trim() !== ''
          ? assertNonNegativeNumber(item.attendanceBonusOverride, 'Attendance Bonus')
          : null
        : existingAdj?.attendanceBonusOverride ?? null;
      const attendanceBonus = canManageBonus
        ? attendanceBonusOverride !== null
          ? attendanceBonusOverride
          : assertNonNegativeNumber(item.attendanceBonus ?? 0, 'Attendance Bonus')
        : Number(existingAdj?.attendanceBonus ?? 0);
      const festivalBonus = canManageBonus
        ? assertNonNegativeNumber(item.festivalBonus ?? 0, 'Festival Bonus')
        : Number(existingAdj?.festivalBonus ?? 0);
      const productionBonus = canManageBonus
        ? assertNonNegativeNumber(item.productionBonus ?? 0, 'Production Bonus')
        : Number(existingAdj?.productionBonus ?? 0);
      const nightAllowance = canManageBonus
        ? assertNonNegativeNumber(item.nightAllowance ?? 0, 'Night Allowance')
        : Number(existingAdj?.nightAllowance ?? 0);
      const otherBonus = canManageBonus
        ? assertNonNegativeNumber(item.otherBonus ?? 0, 'Other Bonus')
        : Number(existingAdj?.otherBonus ?? 0);
      const otherDeduction = canManageBonus
        ? assertNonNegativeNumber(item.otherDeduction ?? 0, 'Other Deduction')
        : Number(existingAdj?.otherDeduction ?? 0);
      const deductionNote = canManageBonus
        ? sanitizeString(item.deductionNote, 200)
        : String(existingAdj?.deductionNote || '');
      return {
        employeeId,
        extraRegularOtHours,
        extraHolidayOtHours,
        attendanceBonus,
        attendanceBonusOverride,
        festivalBonus,
        productionBonus,
        nightAllowance,
        otherBonus,
        otherDeduction,
        deductionNote,
      };
    });

    db.exec('BEGIN');
    try {
      for (const r of validatedRows) {
        upsertStmt.run(
          monthKey,
          r.employeeId,
          r.extraRegularOtHours,
          r.extraHolidayOtHours,
          r.attendanceBonus,
          r.attendanceBonusOverride,
          r.festivalBonus,
          r.productionBonus,
          r.nightAllowance,
          r.otherBonus,
          r.otherDeduction,
          r.deductionNote,
          now
        );
      }
      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    refreshMonthHashIfUnlocked(monthKey);
    res.json({
      adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
      updatedCount: validatedRows.length,
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('বাল্ক সমন্বয় সংরক্ষণ করা যায়নি।', 'Failed to save bulk adjustments.')});
  }
});

// 7. Employee-wise multi-month Salary History
app.get('/api/employee-history/:employeeId', (req: AuthenticatedRequest, res) => {
  try {
    const employeeId = sanitizeString(req.params.employeeId, 40);
    const employee = listEmployees().find((e) => e.employeeId === employeeId);
    if (!employee) {
      res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, employee.department)) return;

    const monthRows = db
      .prepare('SELECT year, month FROM month_configs ORDER BY year DESC, month DESC')
      .all() as {year: number; month: number}[];
    const shifts = listShifts();
    const snapMap = getEmployeePayrollSnapshotMap(employeeId);

    const history = monthRows.map(({year, month}, idx) => {
      const monthKey = getMonthKey(year, month);
      const cfg = getOrCreateMonthConfig(year, month);
      const frozenSnap = snapMap.get(monthKey);
      let calc: CalculatedSalaryRow;
      let isSnapshotFrozen = false;

      if (frozenSnap) {
        calc = frozenSnap.snapshot;
        isSnapshotFrozen = true;
      } else {
        const att = db
          .prepare(
            `SELECT
               monthKey, employeeId, day, status, regularOtHours, holidayOtHours,
               COALESCE(inTime, '') as inTime, COALESCE(outTime, '') as outTime, COALESCE(lateMinutes, 0) as lateMinutes
             FROM attendance WHERE monthKey = ? AND employeeId = ?`
          )
          .all(monthKey, employeeId) as unknown as ReturnType<typeof getMonthAttendance>;
        const rosterEntries = getMonthRosterEntries(monthKey);
        const adj = db
          .prepare('SELECT * FROM monthly_adjustments WHERE monthKey = ? AND employeeId = ?')
          .get(monthKey, employeeId) as unknown as MonthlyAdjustment | undefined;
        const loanDedMap = getMonthLoanDeductionsMap(monthKey);
        const loanDeduction = loanDedMap.get(employeeId) ?? 0;
        const appSettings = getSettings();
        const recItems = listRecurringItems(employeeId);
        const recTotals = computeRecurringTotalsForMonth(recItems, employee, monthKey);
        const empArrears = listSalaryArrears({employeeId}).filter(
          (a) => (a.status === 'pending' && a.targetMonthKey <= monthKey) || (a.status === 'posted' && a.targetMonthKey === monthKey)
        );
        const arrearAmount = round2(empArrears.reduce((s, a) => s + a.amount, 0));

        calc = calculateEmployeeSalary(idx + 1, employee, cfg, att, adj, {
          rosterEntries,
          shifts,
          loanDeduction,
          recurringAllowance: recTotals.recurringAllowance,
          recurringDeduction: recTotals.recurringDeduction,
          arrearAmount,
          taxConfig: appSettings.taxConfig,
          pfConfig: appSettings.pfConfig,
          latePolicyConfig: appSettings.latePolicyConfig,
        });
      }

      const disbRow = db
        .prepare(
          `SELECT d.status, d.paidAmount, d.paymentDate, d.referenceNo, COALESCE(a.label, '') as companyAccountLabel
           FROM salary_disbursements d
           LEFT JOIN company_payment_accounts a ON a.id = d.companyAccountId
           WHERE d.monthKey = ? AND d.employeeId = ?`
        )
        .get(monthKey, employeeId) as
        | {status: string; paidAmount: number; paymentDate: string; referenceNo: string; companyAccountLabel: string}
        | undefined;
      return {
        monthKey,
        year,
        month,
        isLocked: cfg.isLocked,
        isSnapshotFrozen,
        disbursement: disbRow
          ? {
              status: disbRow.status === 'paid' ? 'paid' : 'unpaid',
              paidAmount: round2(Number(disbRow.paidAmount) || 0),
              paymentDate: disbRow.paymentDate || '',
              referenceNo: disbRow.referenceNo || '',
              companyAccountLabel: disbRow.companyAccountLabel || '',
            }
          : null,
        ...calc,
      };
    });

    res.json({employee, history});
  } catch {
    res.status(500).json({error: msg('বেতন ইতিহাস লোড করা যায়নি।', 'Failed to load salary history.')});
  }
});

function parseStrictYmd(raw: unknown): {year: number; month: number; day: number; utcMs: number; ymd: string} | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() + 1 !== month || dt.getUTCDate() !== day) {
    return null;
  }
  return {
    year,
    month,
    day,
    utcMs: dt.getTime(),
    ymd: trimmed,
  };
}

// 7b. Employee-wise monthly or custom date-range attendance log (Job Card)
app.get('/api/employee-attendance-log', (req: AuthenticatedRequest, res) => {
  try {
    const employeeId = sanitizeString(req.query.employeeId, 40);
    if (!employeeId) {
      res.status(400).json({error: msg('শ্রমিকের আইডি (employeeId) নির্বাচন করুন।', 'Please select an Employee ID.')});
      return;
    }

    const employee = listEmployees().find((e) => e.employeeId === employeeId);
    if (!employee) {
      res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, employee.department)) return;

    const rawMode = sanitizeString(req.query.mode, 16);
    const mode: 'month' | 'custom' = rawMode === 'custom' ? 'custom' : 'month';

    let startParsed: {year: number; month: number; day: number; utcMs: number; ymd: string};
    let endParsed: {year: number; month: number; day: number; utcMs: number; ymd: string};

    if (mode === 'month') {
      const now = new Date();
      const rawYear = req.query.year !== undefined ? Number(req.query.year) : now.getFullYear();
      const rawMonth = req.query.month !== undefined ? Number(req.query.month) : now.getMonth() + 1;
      if (!Number.isInteger(rawYear) || rawYear < 2000 || rawYear > 2100) {
        res.status(400).json({error: msg('অবৈধ বছর। ২০০০ থেকে ২১০০-এর মধ্যে নির্বাচন করুন।', 'Invalid year. Select between 2000 and 2100.')});
        return;
      }
      if (!Number.isInteger(rawMonth) || rawMonth < 1 || rawMonth > 12) {
        res.status(400).json({error: msg('অবৈধ মাস। ১ থেকে ১২-এর মধ্যে নির্বাচন করুন।', 'Invalid month. Select between 1 and 12.')});
        return;
      }
      const lastDay = getDaysInMonth(rawYear, rawMonth);
      const startYmd = `${rawYear}-${String(rawMonth).padStart(2, '0')}-01`;
      const endYmd = `${rawYear}-${String(rawMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      startParsed = parseStrictYmd(startYmd)!;
      endParsed = parseStrictYmd(endYmd)!;
    } else {
      const parsedStart = parseStrictYmd(req.query.startDate);
      const parsedEnd = parseStrictYmd(req.query.endDate);
      if (!parsedStart || !parsedEnd) {
        res.status(400).json({error: msg('সঠিক শুরুর ও শেষের তারিখ (YYYY-MM-DD) দিন।', 'Provide valid start and end dates (YYYY-MM-DD).')});
        return;
      }
      if (parsedStart.utcMs > parsedEnd.utcMs) {
        res.status(400).json({error: msg('শুরুর তারিখ শেষের তারিখের চেয়ে বড় হতে পারবে না।', 'Start date cannot be after end date.')});
        return;
      }
      startParsed = parsedStart;
      endParsed = parsedEnd;
    }

    const totalDays = Math.floor((endParsed.utcMs - startParsed.utcMs) / 86_400_000) + 1;
    if (totalDays < 1 || totalDays > 366) {
      res.status(400).json({error: msg('সর্বোচ্চ ৩৬৬ দিনের (১ বছর) অ্যাটেন্ডেন্স লিস্ট দেখা যাবে।', 'Attendance log supports up to 366 days (1 year).')});
      return;
    }

    // Collect distinct monthKeys spanned by [startDate, endDate]
    const monthKeys: string[] = [];
    let cy = startParsed.year;
    let cm = startParsed.month;
    while (cy < endParsed.year || (cy === endParsed.year && cm <= endParsed.month)) {
      monthKeys.push(getMonthKey(cy, cm));
      cm += 1;
      if (cm > 12) {
        cm = 1;
        cy += 1;
      }
    }

    const settings = getSettings();
    const shifts = listShifts();
    const shiftById = new Map<number, ShiftDefinition>();
    for (const s of shifts) shiftById.set(s.id, s);

    const placeholders = monthKeys.map(() => '?').join(', ');

    // Load month weekly holidays read-only (fallback to factory default if month_config doesn't exist yet)
    const weeklyHolidayByMonth = new Map<string, number[]>();
    const cfgRows = db
      .prepare(`SELECT monthKey, weeklyHolidays FROM month_configs WHERE monthKey IN (${placeholders})`)
      .all(...monthKeys) as {monthKey: string; weeklyHolidays: string}[];
    for (const c of cfgRows) {
      try {
        const parsed = JSON.parse(String(c.weeklyHolidays || '[5]')) as unknown;
        if (Array.isArray(parsed)) {
          weeklyHolidayByMonth.set(
            c.monthKey,
            parsed.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
          );
        }
      } catch {
        weeklyHolidayByMonth.set(c.monthKey, settings.defaultWeeklyHolidays);
      }
    }

    // Load saved attendance rows for employee across spanned months
    const attRows = db
      .prepare(
        `SELECT monthKey, employeeId, day, status, regularOtHours, holidayOtHours,
                COALESCE(inTime, '') as inTime, COALESCE(outTime, '') as outTime, COALESCE(lateMinutes, 0) as lateMinutes
         FROM attendance
         WHERE employeeId = ? AND monthKey IN (${placeholders})`
      )
      .all(employeeId, ...monthKeys) as unknown as AttendanceRecord[];
    const attByMonthDay = new Map<string, AttendanceRecord>();
    for (const rec of attRows) {
      attByMonthDay.set(`${rec.monthKey}__${rec.day}`, rec);
    }

    // Load roster overrides for employee across spanned months
    const rosterRows = db
      .prepare(
        `SELECT monthKey, employeeId, day, shiftId, isWeeklyOff, note
         FROM roster_entries
         WHERE employeeId = ? AND monthKey IN (${placeholders})`
      )
      .all(employeeId, ...monthKeys) as unknown as Record<string, unknown>[];
    const rosterByMonthDay = new Map<string, RosterEntry>();
    for (const r of rosterRows) {
      const entry: RosterEntry = {
        monthKey: String(r.monthKey),
        employeeId: String(r.employeeId),
        day: Number(r.day),
        shiftId: r.shiftId != null ? Number(r.shiftId) : null,
        isWeeklyOff: Boolean(r.isWeeklyOff),
        note: String(r.note || ''),
      };
      rosterByMonthDay.set(`${entry.monthKey}__${entry.day}`, entry);
    }

    const rows: EmployeeAttendanceLogRow[] = [];
    let presentDays = 0;
    let absentDays = 0;
    let halfDays = 0;
    let weeklyHolidayDays = 0;
    let paidLeaveDays = 0;
    let publicHolidayDays = 0;
    let lateDays = 0;
    let totalLateMinutes = 0;
    let totalRegularOtHours = 0;
    let totalHolidayOtHours = 0;
    let nightShiftDays = 0;

    const cursor = new Date(startParsed.utcMs);
    for (let i = 0; i < totalDays; i++) {
      const year = cursor.getUTCFullYear();
      const month = cursor.getUTCMonth() + 1;
      const day = cursor.getUTCDate();
      const weekdayIndex = cursor.getUTCDay();
      const monthKey = getMonthKey(year, month);
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

      const monthWeeklyHolidays =
        weeklyHolidayByMonth.get(monthKey) ?? settings.defaultWeeklyHolidays;
      const rosterEntry = rosterByMonthDay.get(`${monthKey}__${day}`);
      const resolved = resolveEmployeeDayRoster({
        year,
        month,
        day,
        employee,
        monthWeeklyHolidays,
        rosterEntry,
        shiftById,
      });

      const attRec = attByMonthDay.get(`${monthKey}__${day}`);
      const status: AttendanceStatus = attRec
        ? attRec.status
        : resolved.isWeeklyOff
          ? 'W'
          : 'P';

      if (status === 'P') presentDays++;
      else if (status === 'A') absentDays++;
      else if (status === 'H') halfDays++;
      else if (status === 'W') weeklyHolidayDays++;
      else if (status === 'L') paidLeaveDays++;
      else if (status === 'G') publicHolidayDays++;

      const inTime = status === 'A' ? '' : String(attRec?.inTime || '');
      const outTime = status === 'A' ? '' : String(attRec?.outTime || '');
      const lateMinutes =
        status === 'P' || status === 'H'
          ? Math.max(0, Math.round(Number(attRec?.lateMinutes) || 0))
          : 0;
      if (lateMinutes > 0) {
        lateDays += 1;
        totalLateMinutes += lateMinutes;
      }

      const regularOtHours = round2(Number(attRec?.regularOtHours) || 0);
      const holidayOtHours = round2(Number(attRec?.holidayOtHours) || 0);
      const totalOtHours = round2(regularOtHours + holidayOtHours);

      totalRegularOtHours += regularOtHours;
      totalHolidayOtHours += holidayOtHours;

      const isNightShift = !resolved.isWeeklyOff && Boolean(resolved.shift?.isNightShift);
      const isNightWorked = isNightShift && (status === 'P' || status === 'H');
      if (isNightShift) {
        if (status === 'P') nightShiftDays += 1;
        else if (status === 'H') nightShiftDays += 0.5;
      }

      const shiftId = resolved.isWeeklyOff ? null : resolved.shift?.id ?? null;
      const shiftCode = resolved.isWeeklyOff ? 'OFF' : resolved.shift?.code || '';
      const shiftName = resolved.isWeeklyOff
        ? msg('সাপ্তাহিক ছুটি', 'Weekly Off')
        : resolved.shift?.name || msg('শিফট অনির্ধারিত', 'Unassigned Shift');
      const shiftTimeLabel =
        !resolved.isWeeklyOff && resolved.shift
          ? `${formatShiftTime12h(resolved.shift.startTime)} – ${formatShiftTime12h(resolved.shift.endTime)}`
          : '';
      const shiftColorKey = resolved.isWeeklyOff
        ? 'sky'
        : resolved.shift?.colorKey ?? null;

      rows.push({
        date: dateStr,
        year,
        month,
        day,
        weekdayIndex,
        weekdayBn: BENGALI_WEEKDAYS[weekdayIndex],
        weekdayEn: ENGLISH_WEEKDAYS[weekdayIndex],
        status,
        isSavedRecord: Boolean(attRec),
        shiftId,
        shiftCode,
        shiftName,
        shiftTimeLabel,
        shiftColorKey,
        isNightShift,
        isNightWorked,
        isWeeklyOff: resolved.isWeeklyOff,
        isRosterOverride: resolved.isOverride,
        rosterNote: resolved.note,
        inTime,
        outTime,
        lateMinutes,
        regularOtHours,
        holidayOtHours,
        totalOtHours,
      });

      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    const summary: EmployeeAttendanceLogSummary = {
      totalDays,
      presentDays,
      absentDays,
      halfDays,
      weeklyHolidayDays,
      paidLeaveDays,
      publicHolidayDays,
      effectivePresentDays: round2(presentDays + halfDays * 0.5),
      effectiveAbsentDays: round2(absentDays + halfDays * 0.5),
      lateDays,
      totalLateMinutes,
      regularOtHours: round2(totalRegularOtHours),
      holidayOtHours: round2(totalHolidayOtHours),
      totalOtHours: round2(totalRegularOtHours + totalHolidayOtHours),
      nightShiftDays: round2(nightShiftDays),
    };

    res.json({
      employee,
      mode,
      startDate: startParsed.ymd,
      endDate: endParsed.ymd,
      totalDays,
      rows,
      summary,
    });
  } catch (err) {
    console.error('Employee attendance log error:', err);
    res.status(500).json({error: msg('শ্রমিকের অ্যাটেন্ডেন্স লিস্ট লোড করা যায়নি।', 'Failed to load employee attendance log.')});
  }
});

// 7b. Advance & Loan (EMI) Management Endpoints
function isLoanMonthLocked(monthKey: string): boolean {
  const parts = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!parts) return false;
  const cfg = getOrCreateMonthConfig(Number(parts[1]), Number(parts[2]));
  return Boolean(cfg.isLocked);
}

app.get('/api/loans', (req: AuthenticatedRequest, res) => {
  try {
    const rawYear = Number(req.query.year);
    const rawMonth = Number(req.query.month);
    const monthKey =
      Number.isInteger(rawYear) &&
      rawYear >= 2000 &&
      rawYear <= 2100 &&
      Number.isInteger(rawMonth) &&
      rawMonth >= 1 &&
      rawMonth <= 12
        ? getMonthKey(rawYear, rawMonth)
        : undefined;

    const allLoans = listLoans({monthKey, includeRepayments: true});
    const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : null;

    let loans = allowedEmpIds ? allLoans.filter((l) => allowedEmpIds.has(l.employeeId)) : allLoans;

    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    if (statusFilter && ['active', 'paused', 'paid', 'cancelled'].includes(statusFilter)) {
      loans = loans.filter((l) => l.status === statusFilter);
    }
    const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : '';
    if (typeFilter && ['advance', 'loan'].includes(typeFilter)) {
      loans = loans.filter((l) => l.loanType === typeFilter);
    }

    res.json({loans});
  } catch (err) {
    console.error('List loans error:', err);
    res.status(500).json({error: msg('লোন ও অগ্রিম তালিকা লোড করা যায়নি।', 'Failed to load loans and advances.')});
  }
});

app.post('/api/loans', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const employeeId = String(body.employeeId || '').trim();
    if (!employeeId) {
      res.status(400).json({error: msg('অনুগ্রহ করে একজন কর্মী নির্বাচন করুন।', 'Please select an employee.')});
      return;
    }

    const emp = listEmployees().find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!isDepartmentAllowed(req.authUser, emp.department)) {
      res.status(403).json({error: msg('এই ডিপার্টমেন্টের কর্মীর জন্য অনুমতি নেই।', 'Access denied for this employee department.')});
      return;
    }

    const loanType: LoanType = body.loanType === 'loan' ? 'loan' : 'advance';
    const principalAmount = assertNonNegativeNumber(body.principalAmount, msg('মোট পরিমাণ', 'Principal Amount'));
    const monthlyInstallment = assertNonNegativeNumber(body.monthlyInstallment, msg('মাসিক কিস্তি', 'Monthly Installment'));
    if (principalAmount <= 0) {
      res.status(400).json({error: msg('মোট পরিমাণ শূন্যের বেশি হতে হবে।', 'Principal amount must be greater than zero.')});
      return;
    }
    if (monthlyInstallment <= 0) {
      res.status(400).json({error: msg('মাসিক কিস্তি শূন্যের বেশি হতে হবে।', 'Monthly installment must be greater than zero.')});
      return;
    }
    const startMonthKey = String(body.startMonthKey || '').trim();
    if (!isValidMonthKey(startMonthKey)) {
      res.status(400).json({error: msg('শুরুর মাস সঠিক ফরম্যাটে (YYYY-MM) দিন।', 'Start month must be in YYYY-MM format.')});
      return;
    }
    const reason = String(body.reason || '').trim().slice(0, 300);

    const created = createLoan({
      employeeId,
      loanType,
      principalAmount,
      monthlyInstallment,
      startMonthKey,
      reason,
      createdBy: req.authUser?.username || '',
    });

    addAuditLog(
      startMonthKey,
      'LOAN_CREATED',
      `${loanType === 'loan' ? 'Loan' : 'Advance'} of ${created.principalAmount} (EMI ${created.monthlyInstallment}) issued to ${employeeId}`,
      req.authUser?.username || ''
    );

    res.status(201).json({loan: created});
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create loan.';
    res.status(400).json({error: message});
  }
});

app.post('/api/loans/apply-month', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const monthKey = String(body.monthKey || '').trim();
    if (!isValidMonthKey(monthKey)) {
      res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন করুন।', 'Valid month (YYYY-MM) is required.')});
      return;
    }
    if (isLoanMonthLocked(monthKey)) {
      res.status(409).json({error: msg('এই মাসটি লক করা আছে। কিস্তি পোস্ট করতে হলে আগে মাস আনলক করুন।', 'This month is locked. Unlock the month before posting EMIs.')});
      return;
    }

    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const allowedEmpIds = allowedDepts
      ? new Set(filterEmployeesForUser(req.authUser, listEmployees()).map((e) => e.employeeId))
      : null;

    const result = applyMonthLoanEmis(monthKey, req.authUser?.username || '', allowedEmpIds);
    if (result.postedCount > 0) {
      addAuditLog(
        monthKey,
        'LOAN_EMIS_POSTED',
        `Posted ${result.postedCount} monthly EMI repayment(s) totaling ${result.totalAmount} for ${monthKey}`,
        req.authUser?.username || ''
      );
    }
    res.json(result);
  } catch (err) {
    console.error('Apply month EMIs error:', err);
    res.status(500).json({error: msg('মাসিক কিস্তি পোস্ট করা যায়নি।', 'Failed to post monthly EMIs.')});
  }
});

app.put('/api/loans/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ লোন আইডি।', 'Invalid loan ID.')});
      return;
    }
    const existing = getLoanById(id);
    if (!existing) {
      res.status(404).json({error: msg('লোন বা অগ্রিম পাওয়া যায়নি।', 'Loan record not found.')});
      return;
    }
    if (!isDepartmentAllowed(req.authUser, existing.department || '')) {
      res.status(403).json({error: msg('এই ডিপার্টমেন্টের রেকর্ড সম্পাদনার অনুমতি নেই।', 'Access denied for this department.')});
      return;
    }

    const body = req.body || {};
    const patch: {
      monthlyInstallment?: number;
      startMonthKey?: string;
      reason?: string;
      status?: LoanStatus;
    } = {};

    if (body.monthlyInstallment !== undefined) {
      const nextInst = assertNonNegativeNumber(body.monthlyInstallment, msg('মাসিক কিস্তি', 'Monthly Installment'));
      if (nextInst <= 0) {
        res.status(400).json({error: msg('মাসিক কিস্তি শূন্যের বেশি হতে হবে।', 'Monthly installment must be greater than zero.')});
        return;
      }
      patch.monthlyInstallment = nextInst;
    }
    if (body.startMonthKey !== undefined) {
      const mk = String(body.startMonthKey || '').trim();
      if (!isValidMonthKey(mk)) {
        res.status(400).json({error: msg('শুরুর মাস সঠিক ফরম্যাটে (YYYY-MM) দিন।', 'Start month must be in YYYY-MM format.')});
        return;
      }
      patch.startMonthKey = mk;
    }
    if (body.reason !== undefined) {
      patch.reason = String(body.reason || '').trim().slice(0, 300);
    }
    if (body.status !== undefined) {
      const s = String(body.status);
      if (!['active', 'paused', 'paid', 'cancelled'].includes(s)) {
        res.status(400).json({error: msg('অবৈধ স্ট্যাটাস।', 'Invalid loan status.')});
        return;
      }
      patch.status = s as LoanStatus;
    }

    const updated = updateLoan(id, patch);
    if (!updated) {
      res.status(404).json({error: msg('লোন রেকর্ড পাওয়া যায়নি।', 'Loan record not found.')});
      return;
    }

    addAuditLog(
      updated.startMonthKey,
      'LOAN_UPDATED',
      `Updated loan #${id} (${updated.employeeId}): status=${updated.status}, EMI=${updated.monthlyInstallment}`,
      req.authUser?.username || ''
    );
    res.json({loan: updated});
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update loan.';
    res.status(400).json({error: message});
  }
});

app.post('/api/loans/:id/repayments', (req: AuthenticatedRequest, res) => {
  try {
    const loanId = Number(req.params.id);
    if (!Number.isInteger(loanId) || loanId <= 0) {
      res.status(400).json({error: msg('অবৈধ লোন আইডি।', 'Invalid loan ID.')});
      return;
    }
    const existing = getLoanById(loanId);
    if (!existing) {
      res.status(404).json({error: msg('লোন বা অগ্রিম পাওয়া যায়নি।', 'Loan record not found.')});
      return;
    }
    if (!isDepartmentAllowed(req.authUser, existing.department || '')) {
      res.status(403).json({error: msg('এই ডিপার্টমেন্টে পরিশোধ এন্ট্রির অনুমতি নেই।', 'Access denied for this department.')});
      return;
    }

    const body = req.body || {};
    const monthKey = String(body.monthKey || '').trim();
    if (!isValidMonthKey(monthKey)) {
      res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন করুন।', 'Valid month (YYYY-MM) is required.')});
      return;
    }
    const source: LoanRepaymentSource = body.source === 'payroll' ? 'payroll' : 'manual';
    if (source === 'payroll' && isLoanMonthLocked(monthKey)) {
      res.status(409).json({error: msg('এই মাসটি লক করা আছে। বেতন কর্তনের কিস্তি যোগ করতে আগে মাস আনলক করুন।', 'This month is locked. Unlock it before recording a payroll EMI.')});
      return;
    }
    const amount = assertNonNegativeNumber(body.amount, msg('পরিশোধের পরিমাণ', 'Repayment Amount'));
    if (amount <= 0) {
      res.status(400).json({error: msg('পরিশোধের পরিমাণ শূন্যের বেশি হতে হবে।', 'Repayment amount must be greater than zero.')});
      return;
    }

    const result = recordLoanRepayment({
      loanId,
      monthKey,
      amount,
      source,
      paymentMethod: String(body.paymentMethod || (source === 'payroll' ? 'Salary Deduction' : 'Cash')),
      note: String(body.note || ''),
      recordedBy: req.authUser?.username || '',
    });

    addAuditLog(
      monthKey,
      'LOAN_REPAYMENT_RECORDED',
      `Recorded ${source} repayment of ${result.repayment.amount} for loan #${loanId} (${existing.employeeId}), remaining=${result.loan.remainingBalance}`,
      req.authUser?.username || ''
    );

    res.status(201).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to record repayment.';
    res.status(400).json({error: message});
  }
});

app.delete('/api/loans/:id/repayments/:repaymentId', (req: AuthenticatedRequest, res) => {
  try {
    const loanId = Number(req.params.id);
    const repaymentId = Number(req.params.repaymentId);
    if (!Number.isInteger(loanId) || loanId <= 0 || !Number.isInteger(repaymentId) || repaymentId <= 0) {
      res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid ID.')});
      return;
    }
    const existing = getLoanById(loanId);
    if (!existing) {
      res.status(404).json({error: msg('লোন রেকর্ড পাওয়া যায়নি।', 'Loan record not found.')});
      return;
    }
    if (!isDepartmentAllowed(req.authUser, existing.department || '')) {
      res.status(403).json({error: msg('এই ডিপার্টমেন্টের রেকর্ড মুছতে অনুমতি নেই।', 'Access denied for this department.')});
      return;
    }

    const rep = (existing.repayments || []).find((r) => r.id === repaymentId);
    if (!rep) {
      res.status(404).json({error: msg('পরিশোধের রেকর্ড পাওয়া যায়নি।', 'Repayment record not found.')});
      return;
    }
    if (rep.source === 'payroll' && isLoanMonthLocked(rep.monthKey)) {
      res.status(409).json({error: msg('লক করা মাসের বেতন কিস্তি বাতিল করা যাবে না।', 'Cannot undo a payroll EMI from a locked month.')});
      return;
    }

    const updated = deleteLoanRepayment(loanId, repaymentId);
    if (!updated) {
      res.status(404).json({error: msg('পরিশোধের রেকর্ড পাওয়া যায়নি।', 'Repayment record not found.')});
      return;
    }

    addAuditLog(
      rep.monthKey,
      'LOAN_REPAYMENT_UNDONE',
      `Undid ${rep.source} repayment of ${rep.amount} from loan #${loanId} (${existing.employeeId})`,
      req.authUser?.username || ''
    );
    res.json({loan: updated});
  } catch (err) {
    console.error('Delete loan repayment error:', err);
    res.status(500).json({error: msg('পরিশোধের রেকর্ড বাতিল করা যায়নি।', 'Failed to undo repayment.')});
  }
});

// 7b-2. Leave Management Endpoints
app.get('/api/leaves', (req: AuthenticatedRequest, res) => {
  try {
    const rawYear = Number(req.query.year);
    const year =
      Number.isInteger(rawYear) && rawYear >= 2000 && rawYear <= 2100
        ? rawYear
        : new Date().getFullYear();

    const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : null;

    const quota = getLeaveQuotaConfig(year);
    let requests = listLeaveRequests(year);
    if (allowedEmpIds) {
      requests = requests.filter((r) => allowedEmpIds.has(r.employeeId));
    }
    const balances = computeEmployeeLeaveBalances(year, scopedEmployees);
    res.json({year, quota, requests, balances});
  } catch (err) {
    console.error('List leaves error:', err);
    res.status(500).json({error: msg('ছুটির তথ্য লোড করা যায়নি।', 'Failed to load leave records.')});
  }
});

app.put('/api/leaves/quotas', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const year = Number(body.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      res.status(400).json({error: msg('সঠিক বছর নির্বাচন করুন।', 'Valid year is required.')});
      return;
    }
    const annualQuota = assertNonNegativeNumber(body.annualQuota ?? 18, 'Annual Quota');
    const casualQuota = assertNonNegativeNumber(body.casualQuota ?? 10, 'Casual Quota');
    const sickQuota = assertNonNegativeNumber(body.sickQuota ?? 14, 'Sick Quota');

    const quota = saveLeaveQuotaConfig({year, annualQuota, casualQuota, sickQuota});
    addAuditLog(
      getMonthKey(year, 1),
      'LEAVE_QUOTA_UPDATED',
      `Updated ${year} leave quotas: Annual=${quota.annualQuota}, Casual=${quota.casualQuota}, Sick=${quota.sickQuota}`,
      req.authUser?.username || ''
    );
    res.json({quota});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('কোটা সংরক্ষণ করা যায়নি।', 'Failed to update leave quotas.')});
  }
});

app.get('/api/leaves/carry-forward/preview', (req: AuthenticatedRequest, res) => {
  try {
    const rawTarget = Number(req.query.targetYear) || new Date().getFullYear();
    const rawSource = Number(req.query.sourceYear) || rawTarget - 1;
    const rawMax = req.query.maxCarryDays !== undefined ? Number(req.query.maxCarryDays) : 0;
    const maxCarryDays = Number.isFinite(rawMax) && rawMax >= 0 ? rawMax : 0;

    const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : undefined;

    const preview = previewAnnualLeaveCarryForward(rawSource, rawTarget, maxCarryDays, allowedEmpIds);
    res.json({preview});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('ক্যারি-ফরওয়ার্ড হিসাব করা যায়নি।', 'Failed to preview leave carry-forward.')});
  }
});

app.post('/api/leaves/carry-forward', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const targetYear = Number(body.targetYear) || new Date().getFullYear();
    const sourceYear = Number(body.sourceYear) || targetYear - 1;
    const maxCarryDays =
      body.maxCarryDays !== undefined && body.maxCarryDays !== ''
        ? assertNonNegativeNumber(body.maxCarryDays, 'Max Carry-Forward Days')
        : 0;

    const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : undefined;

    const result = executeAnnualLeaveCarryForward({
      sourceYear,
      targetYear,
      maxCarryDays,
      grantedBy: req.authUser?.username || '',
      allowedEmployeeIds: allowedEmpIds,
    });

    if (result.createdCount > 0) {
      addAuditLog(
        getMonthKey(targetYear, 1),
        'LEAVE_CARRY_FORWARD',
        `Carried forward ${result.totalDaysCredited} unused annual leave day(s) from ${sourceYear} to ${targetYear} for ${result.createdCount} employee(s) (cap=${maxCarryDays || 'unlimited'})`,
        req.authUser?.username || ''
      );
    }
    res.status(201).json({result});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('ছুটি ক্যারি-ফরওয়ার্ড করা যায়নি।', 'Failed to execute leave carry-forward.')});
  }
});

app.post('/api/leaves/preview-days', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const employeeId = String(body.employeeId || '').trim();
    const emp = listEmployees().find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;

    const leaveType: LeaveType = String(body.leaveType || 'casual').trim().toLowerCase() || 'casual';
    const startDate = String(body.startDate || '').trim();
    const endDate = String(body.endDate || '').trim();
    const isHalfDay = Boolean(body.isHalfDay);
    const excludeHolidays = body.excludeHolidays !== false;

    const preview = previewLeaveRequestDays({
      employeeId,
      leaveType,
      startDate,
      endDate,
      isHalfDay,
      excludeHolidays,
    });
    res.json({preview});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('দিন গণনা করা যায়নি।', 'Failed to preview leave days.')});
  }
});

app.post('/api/leaves', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const employeeId = String(body.employeeId || '').trim();
    const emp = listEmployees().find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;

    const leaveType: LeaveType = String(body.leaveType || 'casual').trim().toLowerCase() || 'casual';
    const startDate = String(body.startDate || '').trim();
    const endDate = String(body.endDate || '').trim();
    const isHalfDay = Boolean(body.isHalfDay);
    const excludeHolidays = body.excludeHolidays !== false;
    const totalDays =
      !isHalfDay && body.totalDays !== undefined && body.totalDays !== ''
        ? assertNonNegativeNumber(body.totalDays, msg('ছুটির দিনসংখ্যা', 'Leave Days'))
        : undefined;
    const autoApprove = Boolean(body.autoApprove);
    const syncAttendance = body.syncAttendance !== false;

    const result = createLeaveRequest({
      employeeId,
      leaveType,
      startDate,
      endDate,
      totalDays,
      isHalfDay,
      excludeHolidays,
      reason: String(body.reason || ''),
      autoApprove,
      syncAttendance,
      createdBy: req.authUser?.username || '',
    });

    addAuditLog(
      startDate.slice(0, 7),
      autoApprove ? 'LEAVE_APPROVED' : 'LEAVE_REQUESTED',
      `${leaveType} leave (${startDate} to ${endDate}, ${result.leave.totalDays}d${isHalfDay ? ' half-day' : ''}) for ${employeeId} [${result.leave.status}]`,
      req.authUser?.username || ''
    );
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('ছুটির আবেদন সংরক্ষণ করা যায়নি।', 'Failed to create leave request.')});
  }
});

app.put('/api/leaves/:id/status', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid leave ID.')});
      return;
    }
    const existing = getLeaveRequestById(id);
    if (!existing) {
      res.status(404).json({error: msg('ছুটির আবেদন পাওয়া যায়নি।', 'Leave request not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, existing.department || '')) return;

    const body = req.body || {};
    const status = String(body.status || '') as LeaveStatus;
    if (!['pending', 'approved', 'rejected', 'cancelled'].includes(status)) {
      res.status(400).json({error: msg('অবৈধ স্ট্যাটাস।', 'Invalid leave status.')});
      return;
    }

    const result = updateLeaveRequestStatus({
      id,
      status,
      reviewNote: String(body.reviewNote || ''),
      reviewedBy: req.authUser?.username || '',
      syncAttendance: body.syncAttendance !== false,
    });

    addAuditLog(
      existing.startDate.slice(0, 7),
      `LEAVE_${status.toUpperCase()}`,
      `Leave #${id} (${existing.employeeId}, ${existing.startDate}..${existing.endDate}) marked ${status}`,
      req.authUser?.username || ''
    );
    res.json(result);
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('স্ট্যাটাস আপডেট করা যায়নি।', 'Failed to update leave status.')});
  }
});

app.delete('/api/leaves/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid leave ID.')});
      return;
    }
    const existing = getLeaveRequestById(id);
    if (!existing) {
      res.status(404).json({error: msg('ছুটির আবেদন পাওয়া যায়নি।', 'Leave request not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, existing.department || '')) return;

    deleteLeaveRequest(id);
    addAuditLog(
      existing.startDate.slice(0, 7),
      'LEAVE_DELETED',
      `Deleted leave request #${id} (${existing.employeeId}, ${existing.startDate}..${existing.endDate})`,
      req.authUser?.username || ''
    );
    res.json({success: true});
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : msg('ছুটির আবেদন মুছা যায়নি।', 'Failed to delete leave request.'),
    });
  }
});

// 7b-3. Increment & Promotion History Endpoints
app.get('/api/increments', (req: AuthenticatedRequest, res) => {
  try {
    applyDueScheduledIncrements();
    const employeeId = typeof req.query.employeeId === 'string' ? req.query.employeeId.trim() : undefined;
    const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : null;

    let increments = listIncrements(employeeId || undefined);
    if (allowedEmpIds) {
      increments = increments.filter((inc) => allowedEmpIds.has(inc.employeeId));
    }
    res.json({increments});
  } catch (err) {
    console.error('List increments error:', err);
    res.status(500).json({error: msg('ইনক্রিমেন্ট ও পদোন্নতি ইতিহাস লোড করা যায়নি।', 'Failed to load increment history.')});
  }
});

app.post('/api/increments', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const employeeId = String(body.employeeId || '').trim();
    const emp = listEmployees().find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;

    const rawType = String(body.changeType || 'increment');
    const changeType: IncrementChangeType =
      rawType === 'promotion' || rawType === 'both' || rawType === 'transfer'
        ? rawType
        : 'increment';
    const effectiveDate = String(body.effectiveDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
      res.status(400).json({error: msg('সঠিক কার্যকর তারিখ (YYYY-MM-DD) দিন।', 'Effective date must be YYYY-MM-DD.')});
      return;
    }

    const newBasic = assertNonNegativeNumber(body.newBasic ?? emp.basicSalary, 'New Basic Salary');
    const newHouseRent = assertNonNegativeNumber(body.newHouseRent ?? emp.houseRent, 'New House Rent');
    const newMedical = assertNonNegativeNumber(body.newMedical ?? emp.medicalAllowance, 'New Medical Allowance');
    const newTransport = assertNonNegativeNumber(body.newTransport ?? emp.transportAllowance, 'New Transport Allowance');
    const newOtherAllowance = assertNonNegativeNumber(body.newOtherAllowance ?? emp.otherAllowance, 'New Other Allowance');
    const newDesignation = sanitizeString(body.newDesignation, 80) || emp.designation;
    const newDepartment = sanitizeString(body.newDepartment, 80) || emp.department;
    if (!assertDepartmentAccess(req, res, newDepartment)) return;

    const newSalaryGradeId =
      body.newSalaryGradeId != null && Number.isInteger(Number(body.newSalaryGradeId)) && Number(body.newSalaryGradeId) > 0
        ? Number(body.newSalaryGradeId)
        : emp.salaryGradeId ?? null;

    const scheduleForEffectiveDate = Boolean(body.scheduleForEffectiveDate);
    const applyToProfile = scheduleForEffectiveDate ? false : body.applyToProfile !== false;
    const created = createIncrementRecord({
      employeeId,
      changeType,
      effectiveDate,
      newBasic,
      newHouseRent,
      newMedical,
      newTransport,
      newOtherAllowance,
      newDesignation,
      newDepartment,
      newSalaryGradeId,
      reason: String(body.reason || ''),
      applyToProfile,
      scheduleForEffectiveDate,
      recordedBy: req.authUser?.username || '',
    });

    addAuditLog(
      effectiveDate.slice(0, 7),
      created.status === 'scheduled' ? 'EMPLOYEE_INCREMENT_SCHEDULED' : 'EMPLOYEE_INCREMENT_RECORDED',
      `${created.status === 'scheduled' ? 'Scheduled' : 'Recorded'} ${changeType} for ${employeeId}: Gross ${created.prevGross} -> ${created.newGross}, Desig ${created.prevDesignation} -> ${created.newDesignation}`,
      req.authUser?.username || ''
    );
    res.status(201).json({increment: created});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('ইনক্রিমেন্ট রেকর্ড সংরক্ষণ করা যায়নি।', 'Failed to record increment/promotion.')});
  }
});

app.post('/api/increments/:id/apply', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid ID.')});
      return;
    }
    const existing = listIncrements().find((i) => i.id === id);
    if (!existing) {
      res.status(404).json({error: msg('রেকর্ড পাওয়া যায়নি।', 'Record not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, existing.department || existing.newDepartment || '')) return;

    const updated = applyIncrementRecord(id);
    addAuditLog(
      updated.effectiveDate.slice(0, 7),
      'EMPLOYEE_INCREMENT_APPLIED',
      `Applied scheduled increment #${id} for ${updated.employeeId}`,
      req.authUser?.username || ''
    );
    res.json({increment: updated});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('ইনক্রিমেন্ট প্রয়োগ করা যায়নি।', 'Failed to apply scheduled increment.')});
  }
});

app.post('/api/increments/:id/revert', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid ID.')});
      return;
    }
    const existing = listIncrements().find((i) => i.id === id);
    if (!existing) {
      res.status(404).json({error: msg('রেকর্ড পাওয়া যায়নি।', 'Record not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, existing.department || existing.newDepartment || '')) return;

    const updated = revertIncrementRecord(id);
    addAuditLog(
      updated.effectiveDate.slice(0, 7),
      'EMPLOYEE_INCREMENT_REVERTED',
      `Reverted increment #${id} for ${updated.employeeId}: Gross ${updated.newGross} -> ${updated.prevGross}`,
      req.authUser?.username || ''
    );
    res.json({increment: updated});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('ইনক্রিমেন্ট রিভার্ট করা যায়নি।', 'Failed to revert increment.')});
  }
});

app.delete('/api/increments/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid ID.')});
      return;
    }
    const item = listIncrements().find((i) => i.id === id);
    if (!item) {
      res.status(404).json({error: msg('রেকর্ড পাওয়া যায়নি।', 'Record not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, item.department || item.newDepartment || '')) return;

    deleteIncrementRecord(id);
    addAuditLog(
      item.effectiveDate.slice(0, 7),
      'EMPLOYEE_INCREMENT_DELETED',
      `Deleted increment/promotion record #${id} for ${item.employeeId}`,
      req.authUser?.username || ''
    );
    res.json({success: true});
  } catch (err) {
    res.status(500).json({error: msg('রেকর্ড মুছা যায়নি।', 'Failed to delete record.')});
  }
});

// 7b-4. Full & Final Settlement Endpoints
app.get('/api/settlements', (req: AuthenticatedRequest, res) => {
  try {
    const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : null;

    let settlements = listSettlements();
    if (allowedEmpIds) {
      settlements = settlements.filter((s) => allowedEmpIds.has(s.employeeId));
    }
    res.json({settlements});
  } catch (err) {
    console.error('List settlements error:', err);
    res.status(500).json({error: msg('চূড়ান্ত হিসাবের তালিকা লোড করা যায়নি।', 'Failed to load settlements.')});
  }
});

app.get('/api/settlements/preview', (req: AuthenticatedRequest, res) => {
  try {
    const employeeId = String(req.query.employeeId || '').trim();
    const lastWorkingDay = String(req.query.lastWorkingDay || '').trim();
    const leaveEncashmentDivisor: 30 | 26 = Number(req.query.divisor) === 26 ? 26 : 30;
    if (!employeeId || !lastWorkingDay) {
      res.status(400).json({error: msg('কর্মী এবং শেষ কর্মদিবস নির্বাচন করুন।', 'Employee and last working day are required.')});
      return;
    }
    const emp = listEmployees().find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;

    const preview = computeSettlementPreview(employeeId, lastWorkingDay, leaveEncashmentDivisor);
    res.json({preview});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('হিসাব প্রিভিউ তৈরি করা যায়নি।', 'Failed to compute settlement preview.')});
  }
});

app.post(
  '/api/settlements',
  (req: AuthenticatedRequest, res: Response, next: NextFunction) =>
    req.body?.finalize ? requireReauth()(req, res, next) : next(),
  (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body || {};
      const employeeId = String(body.employeeId || '').trim();
      const emp = listEmployees().find((e) => e.employeeId === employeeId);
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;

      const rawSep = String(body.separationType || 'resigned');
      const separationType: SettlementSeparationType =
        rawSep === 'terminated' || rawSep === 'retired' || rawSep === 'other' ? rawSep : 'resigned';
      const leaveEncashmentDivisor: 30 | 26 = Number(body.leaveEncashmentDivisor) === 26 ? 26 : 30;

      const saved = saveSettlement({
        id: body.id ? Number(body.id) : undefined,
        employeeId,
        separationType,
        lastWorkingDay: String(body.lastWorkingDay || '').trim(),
        workedDaysInMonth: assertNonNegativeNumber(body.workedDaysInMonth ?? 0, 'Worked Days'),
        payableDaysInMonth: assertNonNegativeNumber(body.payableDaysInMonth ?? 30, 'Payable Days'),
        proRataBasic: assertNonNegativeNumber(body.proRataBasic ?? 0, 'Pro-rata Basic'),
        proRataGross: assertNonNegativeNumber(body.proRataGross ?? 0, 'Pro-rata Salary'),
        overtimeAmount: assertNonNegativeNumber(body.overtimeAmount ?? 0, 'Overtime Amount'),
        bonusAmount: assertNonNegativeNumber(body.bonusAmount ?? 0, 'Bonus Amount'),
        leaveEncashmentDays: assertNonNegativeNumber(body.leaveEncashmentDays ?? 0, 'Leave Encashment Days'),
        leaveEncashmentDivisor,
        leaveEncashmentAmount: assertNonNegativeNumber(body.leaveEncashmentAmount ?? 0, 'Leave Encashment'),
        serviceBenefitAmount: assertNonNegativeNumber(body.serviceBenefitAmount ?? 0, 'Service Benefit'),
        otherAddition: assertNonNegativeNumber(body.otherAddition ?? 0, 'Other Addition'),
        pfPayoutAmount: assertNonNegativeNumber(body.pfPayoutAmount ?? 0, 'PF Payout'),
        attendanceDeduction: assertNonNegativeNumber(body.attendanceDeduction ?? 0, 'Attendance Deduction'),
        loanRecoveryAmount: assertNonNegativeNumber(body.loanRecoveryAmount ?? 0, 'Loan Recovery'),
        taxDeduction: assertNonNegativeNumber(body.taxDeduction ?? 0, 'Tax / TDS Deduction'),
        otherDeduction: assertNonNegativeNumber(body.otherDeduction ?? 0, 'Other Deduction'),
        note: String(body.note || ''),
        finalize: Boolean(body.finalize),
        settleLoans: body.settleLoans !== false,
        settlePf: body.settlePf !== false,
        deactivateEmployee: body.deactivateEmployee !== false,
        actorUsername: req.authUser?.username || '',
      });

      addAuditLog(
        saved.settlementMonthKey,
        saved.status === 'finalized' ? 'SETTLEMENT_FINALIZED' : 'SETTLEMENT_SAVED',
        `Full & Final Settlement #${saved.id} for ${saved.employeeId} (${saved.status}): Net=${saved.netPayable}, LoanRecovery=${saved.loanRecoveryAmount}`,
        req.authUser?.username || ''
      );
      res.status(body.id ? 200 : 201).json({settlement: saved});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('চূড়ান্ত হিসাব সংরক্ষণ করা যায়নি।', 'Failed to save settlement.')});
    }
  }
);

app.delete('/api/settlements/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid ID.')});
      return;
    }
    const existing = getSettlementById(id);
    if (!existing) {
      res.status(404).json({error: msg('চূড়ান্ত হিসাব পাওয়া যায়নি।', 'Settlement not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, existing.department || '')) return;

    deleteSettlement(id);
    addAuditLog(
      existing.settlementMonthKey,
      'SETTLEMENT_DELETED',
      `Deleted draft settlement #${id} for ${existing.employeeId}`,
      req.authUser?.username || ''
    );
    res.json({success: true});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : msg('চূড়ান্ত হিসাব মুছা যায়নি।', 'Failed to delete settlement.')});
  }
});

// =========================================================================
// 7b-2. Custom Leave Types & Credits
// =========================================================================
app.get('/api/leave-types', (req: AuthenticatedRequest, res) => {
  try {
    const activeOnly = req.query.activeOnly === '1' || req.query.activeOnly === 'true';
    res.json({leaveTypes: listLeaveTypes(activeOnly)});
  } catch (err) {
    res.status(500).json({error: err instanceof Error ? err.message : 'Failed to load leave types.'});
  }
});

app.post('/api/leave-types', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const saved = saveLeaveType({
      id: body.id ? Number(body.id) : undefined,
      code: String(body.code || ''),
      nameEn: String(body.nameEn || ''),
      nameBn: String(body.nameBn || ''),
      defaultQuota: assertNonNegativeNumber(body.defaultQuota ?? 0, 'Default Quota'),
      isPaid: body.isPaid !== false,
      genderRule: body.genderRule === 'female' || body.genderRule === 'male' ? body.genderRule : 'all',
      allowHalfDay: body.allowHalfDay !== false,
      isActive: body.isActive !== false,
      sortOrder: body.sortOrder !== undefined ? Number(body.sortOrder) : undefined,
    });
    addAuditLog(new Date().toISOString().slice(0, 7), 'LEAVE_TYPE_SAVED', `Leave type ${saved.code} (${saved.nameEn}) saved`, req.authUser?.username || '');
    res.status(body.id ? 200 : 201).json({leaveType: saved});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to save leave type.'});
  }
});

app.delete('/api/leave-types/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: 'Invalid ID.'});
      return;
    }
    deleteLeaveType(id);
    res.json({success: true});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete leave type.'});
  }
});

app.get('/api/leave-credits', (req: AuthenticatedRequest, res) => {
  try {
    const year = req.query.year ? Number(req.query.year) : undefined;
    const employeeId = req.query.employeeId ? String(req.query.employeeId) : undefined;
    const credits = listLeaveCredits({year, employeeId});
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    res.json({
      credits: allowedDepts
        ? credits.filter((c) => !c.department || isDepartmentAllowed(req.authUser, c.department))
        : credits,
    });
  } catch (err) {
    res.status(500).json({error: err instanceof Error ? err.message : 'Failed to load leave credits.'});
  }
});

app.post('/api/leave-credits', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const employeeId = String(body.employeeId || '').trim();
    const emp = listEmployees().find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;
    const rawDays = Number(body.days);
    if (!Number.isFinite(rawDays) || rawDays === 0 || Math.abs(rawDays) > 365) {
      res.status(400).json({
        error: msg(
          'সঠিক দিন সংখ্যা দিন (শূন্য নয় এবং ±৩৬৫ দিনের মধ্যে)।',
          'Enter valid non-zero days (within ±365).'
        ),
      });
      return;
    }
    const credit = addLeaveCredit({
      employeeId,
      year: Number(body.year) || new Date().getFullYear(),
      leaveTypeCode: String(body.leaveTypeCode || 'comp_off'),
      days: rawDays,
      reason: String(body.reason || ''),
      grantedBy: req.authUser?.username || '',
    });
    const signedLabel = credit.days > 0 ? `+${credit.days}d` : `${credit.days}d`;
    addAuditLog(`${credit.year}-01`, 'LEAVE_CREDIT_GRANTED', `Adjusted ${signedLabel} ${credit.leaveTypeCode} for ${employeeId}`, req.authUser?.username || '');
    res.status(201).json({credit});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to grant leave credit.'});
  }
});

app.post('/api/leave-credits/bulk', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const year = Math.floor(Number(body.year) || new Date().getFullYear());
    if (year < 2000 || year > 2100) {
      res.status(400).json({error: msg('সঠিক বছর নির্বাচন করুন (২০০০–২১০০)।', 'Select a valid year (2000–2100).')});
      return;
    }
    const leaveTypeCode = String(body.leaveTypeCode || 'comp_off').trim().toLowerCase() || 'comp_off';
    const reason = String(body.reason || '');
    const rawEntries = Array.isArray(body.entries) ? body.entries : [];
    if (rawEntries.length === 0) {
      res.status(400).json({error: msg('কমপক্ষে একজন কর্মী নির্বাচন করুন।', 'Select at least one employee.')});
      return;
    }
    const empById = new Map<string, Employee>();
    listEmployees().forEach((e) => empById.set(e.employeeId, e));

    const validInputs: Array<{
      employeeId: string;
      year: number;
      leaveTypeCode: string;
      days: number;
      reason: string;
      grantedBy: string;
    }> = [];
    for (const entry of rawEntries) {
      const empId = String((entry as {employeeId?: unknown})?.employeeId || '').trim();
      const emp = empById.get(empId);
      if (!emp) {
        res.status(404).json({error: msg(`কর্মী (${empId}) পাওয়া যায়নি।`, `Employee (${empId}) not found.`)});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;
      const rawDays = Number((entry as {days?: unknown})?.days);
      if (!Number.isFinite(rawDays) || rawDays === 0 || Math.abs(rawDays) > 365) {
        res.status(400).json({
          error: msg(
            `কর্মী ${empId}-এর জন্য সঠিক দিন দিন (শূন্য নয় এবং ±৩৬৫ এর মধ্যে)।`,
            `Enter valid non-zero days (within ±365) for ${empId}.`
          ),
        });
        return;
      }
      validInputs.push({
        employeeId: empId,
        year,
        leaveTypeCode,
        days: rawDays,
        reason,
        grantedBy: req.authUser?.username || '',
      });
    }

    const credits = addBulkLeaveCredits(validInputs);
    addAuditLog(
      `${year}-01`,
      'LEAVE_CREDIT_BULK_ADJUSTED',
      `Bulk adjusted ${credits.length} employee(s) for ${leaveTypeCode}`,
      req.authUser?.username || ''
    );
    res.status(201).json({credits, count: credits.length});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to save bulk leave adjustments.'});
  }
});

app.delete('/api/leave-credits/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: 'Invalid ID.'});
      return;
    }
    const existing = getLeaveCreditById(id);
    if (!existing) {
      res.status(404).json({error: msg('ছুটি ক্রেডিট রেকর্ড পাওয়া যায়নি।', 'Leave credit record not found.')});
      return;
    }
    if (existing.department && !assertDepartmentAccess(req, res, existing.department)) return;
    deleteLeaveCredit(id);
    res.json({success: true});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete leave credit.'});
  }
});

// =========================================================================
// 7b-3. Recurring Allowances & Deductions
// =========================================================================
app.get('/api/recurring-items', (req: AuthenticatedRequest, res) => {
  try {
    const employeeId = req.query.employeeId ? String(req.query.employeeId) : undefined;
    const items = listRecurringItems(employeeId);
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    res.json({
      items: allowedDepts
        ? items.filter((i) => !i.department || isDepartmentAllowed(req.authUser, i.department))
        : items,
    });
  } catch (err) {
    res.status(500).json({error: err instanceof Error ? err.message : 'Failed to load recurring items.'});
  }
});

app.post('/api/recurring-items', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const employeeId = String(body.employeeId || '').trim();
    const emp = listEmployees().find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;
    const item = saveRecurringItem({
      id: body.id ? Number(body.id) : undefined,
      employeeId,
      itemType: body.itemType === 'deduction' ? 'deduction' : 'allowance',
      name: String(body.name || ''),
      calcMode: body.calcMode === 'percent_basic' ? 'percent_basic' : 'fixed',
      amount: assertNonNegativeNumber(body.amount, 'Amount'),
      startMonthKey: String(body.startMonthKey || new Date().toISOString().slice(0, 7)),
      endMonthKey: body.endMonthKey ? String(body.endMonthKey) : null,
      isActive: body.isActive !== false,
      note: String(body.note || ''),
      actorUsername: req.authUser?.username || '',
    });
    addAuditLog(item.startMonthKey, 'RECURRING_ITEM_SAVED', `Recurring ${item.itemType} "${item.name}" (${item.amount}) for ${employeeId}`, req.authUser?.username || '');
    res.status(body.id ? 200 : 201).json({item});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to save recurring item.'});
  }
});

app.delete('/api/recurring-items/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: 'Invalid ID.'});
      return;
    }
    const existing = getRecurringItemById(id);
    if (!existing) {
      res.status(404).json({error: msg('রিকারিং আইটেম পাওয়া যায়নি।', 'Recurring item not found.')});
      return;
    }
    if (existing.department && !assertDepartmentAccess(req, res, existing.department)) return;
    deleteRecurringItem(id);
    res.json({success: true});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete recurring item.'});
  }
});

// =========================================================================
// 7b-4. Salary Arrears
// =========================================================================
app.get('/api/arrears', (req: AuthenticatedRequest, res) => {
  try {
    const employeeId = req.query.employeeId ? String(req.query.employeeId) : undefined;
    const status = req.query.status === 'pending' || req.query.status === 'posted' ? req.query.status : undefined;
    const items = listSalaryArrears({employeeId, status});
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    res.json({
      arrears: allowedDepts
        ? items.filter((a) => !a.department || isDepartmentAllowed(req.authUser, a.department))
        : items,
    });
  } catch (err) {
    res.status(500).json({error: err instanceof Error ? err.message : 'Failed to load salary arrears.'});
  }
});

app.post('/api/arrears', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const employeeId = String(body.employeeId || '').trim();
    const emp = listEmployees().find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;
    const targetMonthKey = String(body.targetMonthKey || new Date().toISOString().slice(0, 7)).trim();
    if (!isValidMonthKey(targetMonthKey)) {
      res.status(400).json({error: msg('সঠিক লক্ষ্য মাস (YYYY-MM) নির্বাচন করুন।', 'Select a valid target month (YYYY-MM).')});
      return;
    }
    const lock = checkMonthUnlocked(targetMonthKey);
    if (!lock.ok) {
      res.status(409).json({error: lock.message});
      return;
    }
    const arrear = createSalaryArrear({
      employeeId,
      fromDate: String(body.fromDate || ''),
      toDate: String(body.toDate || ''),
      monthsCount: assertNonNegativeNumber(body.monthsCount ?? 1, 'Months'),
      monthlyDiff: Number(body.monthlyDiff) || 0,
      amount: assertNonNegativeNumber(body.amount, 'Amount'),
      targetMonthKey,
      note: String(body.note || ''),
      createdBy: req.authUser?.username || '',
    });
    addAuditLog(arrear.targetMonthKey, 'ARREAR_CREATED', `Created arrear ${arrear.amount} for ${employeeId}`, req.authUser?.username || '');
    res.status(201).json({arrear});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to create arrear.'});
  }
});

app.delete('/api/arrears/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: 'Invalid ID.'});
      return;
    }
    const existing = getSalaryArrearById(id);
    if (!existing) {
      res.status(404).json({error: msg('বকেয়া রেকর্ড পাওয়া যায়নি।', 'Salary arrear not found.')});
      return;
    }
    if (existing.department && !assertDepartmentAccess(req, res, existing.department)) return;
    if (isValidMonthKey(existing.targetMonthKey)) {
      const lock = checkMonthUnlocked(existing.targetMonthKey);
      if (!lock.ok) {
        res.status(409).json({error: lock.message});
        return;
      }
    }
    deleteSalaryArrear(id);
    res.json({success: true});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete arrear.'});
  }
});

// =========================================================================
// 7b-5. Provident Fund (PF) Ledger
// =========================================================================
app.get('/api/pf-ledger', (req: AuthenticatedRequest, res) => {
  try {
    const employeeId = req.query.employeeId ? String(req.query.employeeId) : undefined;
    const monthKey = req.query.monthKey ? String(req.query.monthKey) : undefined;
    const entries = listPfLedger({employeeId, monthKey});
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    res.json({
      entries: allowedDepts
        ? entries.filter((e) => !e.department || isDepartmentAllowed(req.authUser, e.department))
        : entries,
    });
  } catch (err) {
    res.status(500).json({error: err instanceof Error ? err.message : 'Failed to load PF ledger.'});
  }
});

app.post('/api/pf-ledger', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const employeeId = String(body.employeeId || '').trim();
    const emp = listEmployees().find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;
    const monthKey = String(body.monthKey || new Date().toISOString().slice(0, 7)).trim();
    if (!isValidMonthKey(monthKey)) {
      res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন করুন।', 'Select a valid month (YYYY-MM).')});
      return;
    }
    const lock = checkMonthUnlocked(monthKey);
    if (!lock.ok) {
      res.status(409).json({error: lock.message});
      return;
    }
    const entry = addManualPfEntry({
      monthKey,
      employeeId,
      employeeShare: Number(body.employeeShare) || 0,
      employerShare: Number(body.employerShare) || 0,
      note: String(body.note || ''),
      recordedBy: req.authUser?.username || '',
    });
    addAuditLog(entry.monthKey, 'PF_ENTRY_ADDED', `Manual PF entry for ${employeeId}: Emp=${entry.employeeShare}, Er=${entry.employerShare}`, req.authUser?.username || '');
    res.status(201).json({entry});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to add PF entry.'});
  }
});

app.post('/api/pf-ledger/apply-month', (req: AuthenticatedRequest, res) => {
  try {
    const monthKey = String(req.body?.monthKey || '').trim();
    if (!isValidMonthKey(monthKey)) {
      res.status(400).json({error: msg('সঠিক মাস নির্বাচন করুন।', 'Select a valid month.')});
      return;
    }
    const lock = checkMonthUnlocked(monthKey);
    if (!lock.ok) {
      res.status(409).json({error: lock.message});
      return;
    }
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const allowedEmpIds = allowedDepts
      ? new Set(filterEmployeesForUser(req.authUser, listEmployees()).map((e) => e.employeeId))
      : null;
    const result = applyMonthPfContributions(monthKey, req.authUser?.username || '', allowedEmpIds);
    addAuditLog(
      monthKey,
      'PF_MONTH_POSTED',
      `Posted monthly PF contributions for ${result.postedCount} employee(s) (Emp: ${result.totalEmployeeShare}, Er: ${result.totalEmployerShare})`,
      req.authUser?.username || ''
    );
    res.json(result);
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to post PF contributions.'});
  }
});

app.post('/api/pf-ledger/distribute-profit', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const monthKey = String(body.monthKey || '').trim();
    if (!isValidMonthKey(monthKey)) {
      res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন করুন।', 'Select a valid month (YYYY-MM).')});
      return;
    }
    const lock = checkMonthUnlocked(monthKey);
    if (!lock.ok) {
      res.status(409).json({error: lock.message});
      return;
    }
    const totalProfitAmount = Number(body.totalProfitAmount);
    if (!Number.isFinite(totalProfitAmount) || totalProfitAmount <= 0) {
      res.status(400).json({error: msg('মুনাফা/সুদের পরিমাণ অবশ্যই ০ এর বেশি হতে হবে।', 'Profit / interest amount must be greater than zero.')});
      return;
    }
    const method = body.method === 'equal' ? 'equal' : 'proportional';
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const allowedEmpIds = allowedDepts
      ? new Set(filterEmployeesForUser(req.authUser, listEmployees()).map((e) => e.employeeId))
      : null;
    const result = distributePfProfit({
      monthKey,
      totalProfitAmount,
      method,
      note: String(body.note || ''),
      recordedBy: req.authUser?.username || '',
      allowedEmployeeIds: allowedEmpIds,
    });
    addAuditLog(
      monthKey,
      'PF_PROFIT_DISTRIBUTED',
      `Distributed PF profit (${method}) total=${result.totalDistributed} across ${result.distributedCount} member(s) (Emp: ${result.totalEmployeeProfit}, Er: ${result.totalEmployerProfit})`,
      req.authUser?.username || ''
    );
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to distribute PF profit.'});
  }
});

app.post('/api/pf-ledger/withdraw', (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const employeeId = String(body.employeeId || '').trim();
    const emp = listEmployees().find((e) => e.employeeId === employeeId);
    if (!emp) {
      res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
      return;
    }
    if (!assertDepartmentAccess(req, res, emp.department)) return;
    const monthKey = String(body.monthKey || new Date().toISOString().slice(0, 7)).trim();
    if (!isValidMonthKey(monthKey)) {
      res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন করুন।', 'Select a valid month (YYYY-MM).')});
      return;
    }
    const lock = checkMonthUnlocked(monthKey);
    if (!lock.ok) {
      res.status(409).json({error: lock.message});
      return;
    }
    const entry = recordPfWithdrawal({
      monthKey,
      employeeId,
      employeeShare: Number(body.employeeShare) || 0,
      employerShare: Number(body.employerShare) || 0,
      note: String(body.note || ''),
      recordedBy: req.authUser?.username || '',
    });
    addAuditLog(
      entry.monthKey,
      'PF_WITHDRAWAL_RECORDED',
      `PF withdrawal for ${employeeId}: Emp=${entry.employeeShare}, Er=${entry.employerShare}`,
      req.authUser?.username || ''
    );
    res.status(201).json({entry});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to record PF withdrawal.'});
  }
});

app.delete('/api/pf-ledger/:id', (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: 'Invalid ID.'});
      return;
    }
    const existing = getPfEntryById(id);
    if (!existing) {
      res.status(404).json({error: msg('PF এন্ট্রি পাওয়া যায়নি।', 'PF ledger entry not found.')});
      return;
    }
    if (existing.department && !assertDepartmentAccess(req, res, existing.department)) return;
    if (isValidMonthKey(existing.monthKey)) {
      const lock = checkMonthUnlocked(existing.monthKey);
      if (!lock.ok) {
        res.status(409).json({error: lock.message});
        return;
      }
    }
    deletePfEntry(id);
    addAuditLog(
      existing.monthKey,
      'PF_ENTRY_DELETED',
      `Deleted PF entry #${id} (${existing.source}) for ${existing.employeeId}`,
      req.authUser?.username || ''
    );
    res.json({success: true});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete PF entry.'});
  }
});

// =========================================================================
// 7b-6. TDS Challans / Treasury Deposit Tracker
// =========================================================================
app.get('/api/tds-challans', (req: AuthenticatedRequest, res) => {
  try {
    if (getAllowedDepartmentSet(req.authUser)) {
      res.json({challans: []});
      return;
    }
    const monthKey = req.query.monthKey ? String(req.query.monthKey).trim() : undefined;
    if (monthKey && !isValidMonthKey(monthKey)) {
      res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) দিন।', 'Provide a valid month (YYYY-MM).')});
      return;
    }
    res.json({challans: listTdsChallans({monthKey})});
  } catch (err) {
    res.status(500).json({error: err instanceof Error ? err.message : 'Failed to load TDS challans.'});
  }
});

app.post('/api/tds-challans', (req: AuthenticatedRequest, res) => {
  try {
    if (getAllowedDepartmentSet(req.authUser)) {
      res.status(403).json({
        error: msg(
          'কোম্পানি-ভিত্তিক TDS চালান পরিচালনা করতে সম্পূর্ণ অ্যাক্সেস প্রয়োজন।',
          'Full company access is required to manage treasury TDS challans.'
        ),
      });
      return;
    }
    const body = req.body || {};
    const monthKey = String(body.monthKey || '').trim();
    if (!isValidMonthKey(monthKey)) {
      res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন করুন।', 'Select a valid month (YYYY-MM).')});
      return;
    }
    const depositDate = String(body.depositDate || '').trim();
    if (depositDate && !/^\d{4}-\d{2}-\d{2}$/.test(depositDate)) {
      res.status(400).json({error: msg('সঠিক জমার তারিখ (YYYY-MM-DD) দিন।', 'Provide a valid deposit date (YYYY-MM-DD).')});
      return;
    }
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      res.status(400).json({error: msg('সঠিক জমার পরিমাণ লিখুন।', 'Enter a valid non-negative deposit amount.')});
      return;
    }
    const status = body.status === 'pending' ? 'pending' : 'deposited';
    const id = body.id !== undefined && body.id !== null && body.id !== '' ? Number(body.id) : null;
    if (id !== null && (!Number.isInteger(id) || id <= 0)) {
      res.status(400).json({error: 'Invalid challan ID.'});
      return;
    }
    if (status === 'deposited' && !String(body.challanNumber || '').trim()) {
      res.status(400).json({
        error: msg('জমা দেওয়া চালানের জন্য চালান নম্বর দিন।', 'Challan number is required when status is Deposited.'),
      });
      return;
    }
    const challan = saveTdsChallan({
      id,
      monthKey,
      challanNumber: String(body.challanNumber || ''),
      depositDate,
      bankName: String(body.bankName || ''),
      branchName: String(body.branchName || ''),
      amount,
      employeeCount: Number(body.employeeCount) || 0,
      status,
      note: String(body.note || ''),
      recordedBy: req.authUser?.username || '',
    });
    addAuditLog(
      challan.monthKey,
      id ? 'TDS_CHALLAN_UPDATED' : 'TDS_CHALLAN_CREATED',
      `${id ? 'Updated' : 'Recorded'} TDS challan ${challan.challanNumber || '(pending)'} amount=${challan.amount} (${challan.status})`,
      req.authUser?.username || ''
    );
    res.status(id ? 200 : 201).json({challan});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to save TDS challan.'});
  }
});

app.delete('/api/tds-challans/:id', (req: AuthenticatedRequest, res) => {
  try {
    if (getAllowedDepartmentSet(req.authUser)) {
      res.status(403).json({
        error: msg(
          'কোম্পানি-ভিত্তিক TDS চালান মুছতে সম্পূর্ণ অ্যাক্সেস প্রয়োজন।',
          'Full company access is required to delete treasury TDS challans.'
        ),
      });
      return;
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({error: 'Invalid ID.'});
      return;
    }
    const existing = getTdsChallanById(id);
    if (!existing) {
      res.status(404).json({error: msg('TDS চালান রেকর্ড পাওয়া যায়নি।', 'TDS challan record not found.')});
      return;
    }
    deleteTdsChallan(id);
    addAuditLog(
      existing.monthKey,
      'TDS_CHALLAN_DELETED',
      `Deleted TDS challan #${id} (${existing.challanNumber || 'pending'}) amount=${existing.amount}`,
      req.authUser?.username || ''
    );
    res.json({success: true});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete TDS challan.'});
  }
});

// 7c. Multi-month Payroll Comparison Summary
app.get('/api/reports/multi-month-summary', (req: AuthenticatedRequest, res) => {
  try {
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 24;
    const limit = Number.isInteger(rawLimit)
      ? Math.min(60, Math.max(1, rawLimit))
      : 24;

    const monthRows = db
      .prepare('SELECT year, month FROM month_configs ORDER BY year ASC, month ASC')
      .all() as {year: number; month: number}[];

    const slicedMonths =
      monthRows.length > limit ? monthRows.slice(monthRows.length - limit) : monthRows;

    const allScopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const activeEmployees = allScopedEmployees.filter((e) => e.status === 'Active');
    const shifts = listShifts();

    let prevNet: number | null = null;
    const chronological: MultiMonthPayrollSummaryItem[] = slicedMonths.map(({year, month}) => {
      const monthKey = getMonthKey(year, month);
      const cfg = getOrCreateMonthConfig(year, month);
      const snapMap = getMonthPayrollSnapshotMap(monthKey);

      let totalBasic = 0;
      let totalGross = 0;
      let totalRegularOtHours = 0;
      let totalHolidayOtHours = 0;
      let totalOtAmount = 0;
      let totalBonus = 0;
      let totalDeduction = 0;
      let totalNetPayable = 0;
      let workerCount = 0;
      let isSnapshotFrozen = false;

      if (cfg.isLocked && snapMap.size > 0) {
        isSnapshotFrozen = true;
        for (const snap of snapMap.values()) {
          const row = snap.snapshot;
          if (!isDepartmentAllowed(req.authUser, row.employee.department)) continue;
          workerCount += 1;
          totalBasic += row.employee.basicSalary;
          totalGross += row.grossSalary;
          totalRegularOtHours += row.totalRegularOtHours;
          totalHolidayOtHours += row.totalHolidayOtHours;
          totalOtAmount += row.totalOtAmount;
          totalBonus += row.totalBonus;
          totalDeduction += row.totalDeduction;
          totalNetPayable += row.netSalary;
        }
      } else {
        const monthAtt = getMonthAttendance(monthKey);
        const monthRoster = getMonthRosterEntries(monthKey);
        const monthAdj = getMonthAdjustments(monthKey);
        const monthLoanDedMap = getMonthLoanDeductionsMap(monthKey);

        const attByEmp = new Map<string, AttendanceRecord[]>();
        for (const rec of monthAtt) {
          const list = attByEmp.get(rec.employeeId);
          if (list) list.push(rec);
          else attByEmp.set(rec.employeeId, [rec]);
        }

        const adjByEmp = new Map<string, MonthlyAdjustment>();
        for (const adj of monthAdj) {
          adjByEmp.set(adj.employeeId, adj);
        }

        const appSettings = getSettings();
        const allRecurring = listRecurringItems();
        const allArrears = listSalaryArrears();
        workerCount = activeEmployees.length;
        activeEmployees.forEach((emp, idx) => {
          const recTotals = computeRecurringTotalsForMonth(allRecurring, emp, monthKey);
          const empArrears = allArrears.filter(
            (a) =>
              a.employeeId === emp.employeeId &&
              ((a.status === 'pending' && a.targetMonthKey <= monthKey) || (a.status === 'posted' && a.targetMonthKey === monthKey))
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
          totalBasic += emp.basicSalary;
          totalGross += calc.grossSalary;
          totalRegularOtHours += calc.totalRegularOtHours;
          totalHolidayOtHours += calc.totalHolidayOtHours;
          totalOtAmount += calc.totalOtAmount;
          totalBonus += calc.totalBonus;
          totalDeduction += calc.totalDeduction;
          totalNetPayable += calc.netSalary;
        });
      }

      const roundedNet = round2(totalNetPayable);
      const netChangeFromPrev = prevNet !== null ? round2(roundedNet - prevNet) : null;
      prevNet = roundedNet;

      return {
        monthKey,
        year,
        month,
        isLocked: cfg.isLocked,
        isSnapshotFrozen,
        activeWorkers: workerCount,
        totalBasic: round2(totalBasic),
        totalGross: round2(totalGross),
        totalRegularOtHours: round2(totalRegularOtHours),
        totalHolidayOtHours: round2(totalHolidayOtHours),
        totalOtHours: round2(totalRegularOtHours + totalHolidayOtHours),
        totalOtAmount: round2(totalOtAmount),
        totalBonus: round2(totalBonus),
        totalDeduction: round2(totalDeduction),
        totalNetPayable: roundedNet,
        netChangeFromPrev,
      };
    });

    res.json({months: chronological.reverse()});
  } catch (err) {
    console.error('Multi-month summary error:', err);
    res.status(500).json({error: msg('বহু-মাসের তুলনামূলক রিপোর্ট লোড করা যায়নি।', 'Failed to load multi-month comparison report.')});
  }
});

// 7c-2. YTD / Fiscal Period Employee Tax (TDS) Summary & Certificate Data
app.get('/api/reports/tds-ytd', (req: AuthenticatedRequest, res) => {
  try {
    const now = new Date();
    const fallbackYear = now.getFullYear();
    const rawFrom = sanitizeString(req.query.fromMonth, 10) || `${fallbackYear}-01`;
    const rawTo = sanitizeString(req.query.toMonth, 10) || `${fallbackYear}-12`;
    if (!isValidMonthKey(rawFrom) || !isValidMonthKey(rawTo) || rawFrom > rawTo) {
      res.status(400).json({error: msg('সঠিক মাস-পরিসর (YYYY-MM) দিন।', 'Select a valid fromMonth and toMonth range (YYYY-MM).')});
      return;
    }

    const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
    const allowedDepts = getAllowedDepartmentSet(req.authUser);
    const empById = new Map(scopedEmployees.map((e) => [e.employeeId, e]));
    const activeEmployees = scopedEmployees.filter((e) => e.status === 'Active');

    const monthRows = (db
      .prepare('SELECT year, month, monthKey FROM month_configs WHERE monthKey >= ? AND monthKey <= ? ORDER BY year ASC, month ASC')
      .all(rawFrom, rawTo) as Array<{year: number; month: number; monthKey: string}>);

    const shifts = listShifts();
    const appSettings = getSettings();
    const allRecurring = listRecurringItems();
    const allArrears = listSalaryArrears();

    const byEmp = new Map<string, TdsYtdEmployeeSummary>();
    const ensureEmpSummary = (emp: Employee) => {
      let cur = byEmp.get(emp.employeeId);
      if (!cur) {
        cur = {
          employeeId: emp.employeeId,
          employeeName: emp.name,
          department: emp.department,
          designation: emp.designation,
          joiningDate: emp.joiningDate,
          tinNumber: emp.tinNumber || '',
          taxZone: emp.taxZone || '',
          totalGross: 0,
          payrollTaxTotal: 0,
          settlementTaxTotal: 0,
          totalTaxDeducted: 0,
          months: [],
        };
        byEmp.set(emp.employeeId, cur);
      }
      return cur;
    };

    const monthsIncluded: string[] = [];
    for (const {year, month, monthKey} of monthRows) {
      monthsIncluded.push(monthKey);
      const cfg = getOrCreateMonthConfig(year, month);
      const snapMap = getMonthPayrollSnapshotMap(monthKey);
      if (snapMap.size > 0) {
        for (const snap of snapMap.values()) {
          const r = snap.snapshot;
          if (!isDepartmentAllowed(req.authUser, r.employee.department)) continue;
          const summary = ensureEmpSummary(r.employee);
          const tds = round2(r.taxDeduction || 0);
          const gross = round2(r.grossSalary || 0);
          const item: TdsYtdMonthItem = {
            monthKey,
            year,
            month,
            source: 'payroll',
            grossAmount: gross,
            taxDeduction: tds,
            isSnapshotFrozen: true,
          };
          summary.months.push(item);
          summary.totalGross = round2(summary.totalGross + gross);
          summary.payrollTaxTotal = round2(summary.payrollTaxTotal + tds);
          summary.totalTaxDeducted = round2(summary.totalTaxDeducted + tds);
        }
      } else {
        const monthAtt = getMonthAttendance(monthKey);
        const monthRoster = getMonthRosterEntries(monthKey);
        const monthAdj = getMonthAdjustments(monthKey);
        const monthLoanDedMap = getMonthLoanDeductionsMap(monthKey);
        const attByEmp = new Map<string, AttendanceRecord[]>();
        for (const rec of monthAtt) {
          const list = attByEmp.get(rec.employeeId);
          if (list) list.push(rec);
          else attByEmp.set(rec.employeeId, [rec]);
        }
        const adjByEmp = new Map<string, MonthlyAdjustment>();
        for (const adj of monthAdj) adjByEmp.set(adj.employeeId, adj);

        activeEmployees.forEach((emp, idx) => {
          const recTotals = computeRecurringTotalsForMonth(allRecurring, emp, monthKey);
          const empArrears = allArrears.filter(
            (a) =>
              a.employeeId === emp.employeeId &&
              ((a.status === 'pending' && a.targetMonthKey <= monthKey) || (a.status === 'posted' && a.targetMonthKey === monthKey))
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
          const summary = ensureEmpSummary(emp);
          const tds = round2(calc.taxDeduction || 0);
          const gross = round2(calc.grossSalary || 0);
          summary.months.push({
            monthKey,
            year,
            month,
            source: 'payroll',
            grossAmount: gross,
            taxDeduction: tds,
            isSnapshotFrozen: false,
          });
          summary.totalGross = round2(summary.totalGross + gross);
          summary.payrollTaxTotal = round2(summary.payrollTaxTotal + tds);
          summary.totalTaxDeducted = round2(summary.totalTaxDeducted + tds);
        });
      }
    }

    // Include finalized Full & Final settlement TDS in range
    const settlements = listSettlements().filter(
      (st) =>
        st.status === 'finalized' &&
        st.settlementMonthKey >= rawFrom &&
        st.settlementMonthKey <= rawTo &&
        (st.taxDeduction || 0) > 0 &&
        isDepartmentAllowed(req.authUser, st.department)
    );
    for (const st of settlements) {
      const emp = empById.get(st.employeeId);
      if (!emp) continue;
      const summary = ensureEmpSummary(emp);
      const [yStr, mStr] = st.settlementMonthKey.split('-');
      const tds = round2(st.taxDeduction || 0);
      summary.months.push({
        monthKey: st.settlementMonthKey,
        year: Number(yStr) || fallbackYear,
        month: Number(mStr) || 1,
        source: 'settlement',
        grossAmount: round2(st.proRataGross || 0),
        taxDeduction: tds,
      });
      summary.settlementTaxTotal = round2(summary.settlementTaxTotal + tds);
      summary.totalTaxDeducted = round2(summary.totalTaxDeducted + tds);
    }

    const employees = Array.from(byEmp.values())
      .map((item) => ({
        ...item,
        months: item.months.sort((a, b) => a.monthKey.localeCompare(b.monthKey)),
      }))
      .sort((a, b) => b.totalTaxDeducted - a.totalTaxDeducted || a.employeeId.localeCompare(b.employeeId));

    const challans = !allowedDepts
      ? listTdsChallans().filter((tc) => tc.monthKey >= rawFrom && tc.monthKey <= rawTo)
      : [];

    res.json({
      fromMonth: rawFrom,
      toMonth: rawTo,
      monthsIncluded,
      employees,
      challans,
    });
  } catch (err) {
    console.error('TDS YTD summary error:', err);
    res.status(500).json({error: msg('বাৎসরিক TDS রিপোর্ট লোড করা যায়নি।', 'Failed to load YTD TDS report.')});
  }
});

// 7d. All-Employees Attendance Report (Monthly / Custom Date Range / Single Day)
app.get('/api/reports/attendance', (req: AuthenticatedRequest, res) => {
  try {
    const rawMode = sanitizeString(req.query.mode, 16);
    const mode: 'month' | 'custom' | 'single' =
      rawMode === 'single' ? 'single' : rawMode === 'custom' ? 'custom' : 'month';

    let startParsed: {year: number; month: number; day: number; utcMs: number; ymd: string};
    let endParsed: {year: number; month: number; day: number; utcMs: number; ymd: string};

    if (mode === 'month') {
      const now = new Date();
      const rawYear = req.query.year !== undefined ? Number(req.query.year) : now.getFullYear();
      const rawMonth = req.query.month !== undefined ? Number(req.query.month) : now.getMonth() + 1;
      if (!Number.isInteger(rawYear) || rawYear < 2000 || rawYear > 2100) {
        res.status(400).json({error: msg('অবৈধ বছর। ২০০০ থেকে ২১০০-এর মধ্যে নির্বাচন করুন।', 'Invalid year. Select between 2000 and 2100.')});
        return;
      }
      if (!Number.isInteger(rawMonth) || rawMonth < 1 || rawMonth > 12) {
        res.status(400).json({error: msg('অবৈধ মাস। ১ থেকে ১২-এর মধ্যে নির্বাচন করুন।', 'Invalid month. Select between 1 and 12.')});
        return;
      }
      const lastDay = getDaysInMonth(rawYear, rawMonth);
      startParsed = parseStrictYmd(`${rawYear}-${String(rawMonth).padStart(2, '0')}-01`)!;
      endParsed = parseStrictYmd(
        `${rawYear}-${String(rawMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
      )!;
    } else if (mode === 'single') {
      const parsedDate = parseStrictYmd(req.query.date ?? req.query.startDate);
      if (!parsedDate) {
        res.status(400).json({error: msg('সঠিক তারিখ (YYYY-MM-DD) দিন।', 'Provide a valid date (YYYY-MM-DD).')});
        return;
      }
      startParsed = parsedDate;
      endParsed = parsedDate;
    } else {
      const parsedStart = parseStrictYmd(req.query.startDate);
      const parsedEnd = parseStrictYmd(req.query.endDate);
      if (!parsedStart || !parsedEnd) {
        res.status(400).json({error: msg('সঠিক শুরুর ও শেষের তারিখ (YYYY-MM-DD) দিন।', 'Provide valid start and end dates (YYYY-MM-DD).')});
        return;
      }
      if (parsedStart.utcMs > parsedEnd.utcMs) {
        res.status(400).json({error: msg('শুরুর তারিখ শেষের তারিখের চেয়ে বড় হতে পারবে না।', 'Start date cannot be after end date.')});
        return;
      }
      startParsed = parsedStart;
      endParsed = parsedEnd;
    }

    const totalDays = Math.floor((endParsed.utcMs - startParsed.utcMs) / 86_400_000) + 1;
    if (totalDays < 1 || totalDays > 366) {
      res.status(400).json({error: msg('সর্বোচ্চ ৩৬৬ দিনের হাজিরা রিপোর্ট তৈরি করা যাবে।', 'Attendance report supports up to 366 days.')});
      return;
    }

    const monthKeys: string[] = [];
    let cy = startParsed.year;
    let cm = startParsed.month;
    while (cy < endParsed.year || (cy === endParsed.year && cm <= endParsed.month)) {
      monthKeys.push(getMonthKey(cy, cm));
      cm += 1;
      if (cm > 12) {
        cm = 1;
        cy += 1;
      }
    }

    const settings = getSettings();
    const shifts = listShifts();
    const shiftById = new Map<number, ShiftDefinition>();
    for (const s of shifts) shiftById.set(s.id, s);

    const activeEmployees = filterEmployeesForUser(req.authUser, listEmployees()).filter(
      (e) => e.status === 'Active'
    );
    const placeholders = monthKeys.map(() => '?').join(', ');

    const includeDaily = req.query.includeDaily === '1';
    const weeklyHolidayByMonth = new Map<string, number[]>();
    const lockedMonthKeys: string[] = [];
    const cfgRows = db
      .prepare(`SELECT monthKey, weeklyHolidays, isLocked FROM month_configs WHERE monthKey IN (${placeholders})`)
      .all(...monthKeys) as {monthKey: string; weeklyHolidays: string; isLocked: number}[];
    for (const c of cfgRows) {
      if (c.isLocked) lockedMonthKeys.push(c.monthKey);
      try {
        const parsed = JSON.parse(String(c.weeklyHolidays || '[5]')) as unknown;
        if (Array.isArray(parsed)) {
          weeklyHolidayByMonth.set(
            c.monthKey,
            parsed.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
          );
        }
      } catch {
        weeklyHolidayByMonth.set(c.monthKey, settings.defaultWeeklyHolidays);
      }
    }

    const attRows = db
      .prepare(
        `SELECT monthKey, employeeId, day, status, regularOtHours, holidayOtHours,
                COALESCE(inTime, '') as inTime, COALESCE(outTime, '') as outTime, COALESCE(lateMinutes, 0) as lateMinutes,
                COALESCE(compOffDays, 0) as compOffDays
         FROM attendance
         WHERE monthKey IN (${placeholders})`
      )
      .all(...monthKeys) as unknown as AttendanceRecord[];
    const attMap = new Map<string, AttendanceRecord>();
    for (const rec of attRows) {
      attMap.set(`${rec.monthKey}__${rec.employeeId}__${rec.day}`, rec);
    }

    const rosterRows = db
      .prepare(
        `SELECT monthKey, employeeId, day, shiftId, isWeeklyOff, note
         FROM roster_entries
         WHERE monthKey IN (${placeholders})`
      )
      .all(...monthKeys) as unknown as Record<string, unknown>[];
    const rosterMap = new Map<string, RosterEntry>();
    for (const r of rosterRows) {
      const entry: RosterEntry = {
        monthKey: String(r.monthKey),
        employeeId: String(r.employeeId),
        day: Number(r.day),
        shiftId: r.shiftId != null ? Number(r.shiftId) : null,
        isWeeklyOff: Boolean(r.isWeeklyOff),
        note: String(r.note || ''),
      };
      rosterMap.set(`${entry.monthKey}__${entry.employeeId}__${entry.day}`, entry);
    }

    if (mode === 'single') {
      const {year, month, day, ymd} = startParsed;
      const monthKey = getMonthKey(year, month);
      const weekdayIndex = new Date(startParsed.utcMs).getUTCDay();
      const weekdayBn = BENGALI_WEEKDAYS[weekdayIndex];
      const monthWeeklyHolidays =
        weeklyHolidayByMonth.get(monthKey) ?? settings.defaultWeeklyHolidays;

      const singleDayRows: SingleDayAttendanceReportRow[] = activeEmployees.map((emp) => {
        const rosterEntry = rosterMap.get(`${monthKey}__${emp.employeeId}__${day}`);
        const resolved = resolveEmployeeDayRoster({
          year,
          month,
          day,
          employee: emp,
          monthWeeklyHolidays,
          rosterEntry,
          shiftById,
        });
        const attRec = attMap.get(`${monthKey}__${emp.employeeId}__${day}`);
        const status: AttendanceStatus = attRec
          ? attRec.status
          : resolved.isWeeklyOff
            ? 'W'
            : 'P';

        const inTime = status === 'A' ? '' : String(attRec?.inTime || '');
        const outTime = status === 'A' ? '' : String(attRec?.outTime || '');
        const lateMinutes =
          status === 'P' || status === 'H'
            ? Math.max(0, Math.round(Number(attRec?.lateMinutes) || 0))
            : 0;

        const regularOtHours = round2(Number(attRec?.regularOtHours) || 0);
        const holidayOtHours = round2(Number(attRec?.holidayOtHours) || 0);
        const totalOtHours = round2(regularOtHours + holidayOtHours);

        const isNightShift = !resolved.isWeeklyOff && Boolean(resolved.shift?.isNightShift);
        const shiftCode = resolved.isWeeklyOff ? 'OFF' : resolved.shift?.code || '';
        const shiftName = resolved.isWeeklyOff
          ? msg('সাপ্তাহিক ছুটি', 'Weekly Off')
          : resolved.shift?.name || msg('শিফট অনির্ধারিত', 'Unassigned Shift');
        const shiftTimeLabel =
          !resolved.isWeeklyOff && resolved.shift
            ? `${formatShiftTime12h(resolved.shift.startTime)} – ${formatShiftTime12h(resolved.shift.endTime)}`
            : '';

        return {
          employeeId: emp.employeeId,
          punchCardId: emp.punchCardId || '',
          name: emp.name,
          staffCategory: normalizeStaffCategory(emp.staffCategory),
          department: emp.department,
          designation: emp.designation,
          section: emp.section || '',
          date: ymd,
          weekdayBn,
          status,
          shiftCode,
          shiftName,
          shiftTimeLabel,
          isNightShift,
          isWeeklyOff: resolved.isWeeklyOff,
          rosterNote: resolved.note,
          inTime,
          outTime,
          lateMinutes,
          regularOtHours,
          holidayOtHours,
          totalOtHours,
        };
      });

      res.json({
        mode,
        startDate: startParsed.ymd,
        endDate: endParsed.ymd,
        totalDays: 1,
        weekdayBn,
        rangeRows: [],
        singleDayRows,
      });
      return;
    }

    const nowLocal = new Date();
    const todayYmd = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(
      nowLocal.getDate()
    ).padStart(2, '0')}`;

    const dates: AttendanceReportDateColumn[] = [];
    if (includeDaily) {
      const dateCursor = new Date(startParsed.utcMs);
      for (let i = 0; i < totalDays; i++) {
        const year = dateCursor.getUTCFullYear();
        const month = dateCursor.getUTCMonth() + 1;
        const day = dateCursor.getUTCDate();
        const monthKey = getMonthKey(year, month);
        const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const dow = dateCursor.getUTCDay();
        const monthWeeklyHolidays =
          weeklyHolidayByMonth.get(monthKey) ?? settings.defaultWeeklyHolidays;
        dates.push({
          date: ymd,
          year,
          month,
          day,
          monthKey,
          weekdayBn: BENGALI_WEEKDAYS[dow],
          weekdayShortBn: BENGALI_WEEKDAYS_SHORT[dow],
          isWeeklyHoliday: monthWeeklyHolidays.includes(dow),
          isFuture: ymd > todayYmd,
        });
        dateCursor.setUTCDate(dateCursor.getUTCDate() + 1);
      }
    }

    const dailyCells: AttendanceReportDailyCell[] = [];

    const rangeRows: AttendanceRangeEmployeeRow[] = activeEmployees.map((emp) => {
      let presentDays = 0;
      let absentDays = 0;
      let halfDays = 0;
      let weeklyHolidayDays = 0;
      let paidLeaveDays = 0;
      let publicHolidayDays = 0;
      let lateDays = 0;
      let totalLateMinutes = 0;
      let nightShiftDays = 0;
      let regularOtHours = 0;
      let holidayOtHours = 0;

      const cursor = new Date(startParsed.utcMs);
      for (let i = 0; i < totalDays; i++) {
        const year = cursor.getUTCFullYear();
        const month = cursor.getUTCMonth() + 1;
        const day = cursor.getUTCDate();
        const monthKey = getMonthKey(year, month);
        const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const isFutureDay = ymd > todayYmd;

        const monthWeeklyHolidays =
          weeklyHolidayByMonth.get(monthKey) ?? settings.defaultWeeklyHolidays;
        const rosterEntry = rosterMap.get(`${monthKey}__${emp.employeeId}__${day}`);
        const resolved = resolveEmployeeDayRoster({
          year,
          month,
          day,
          employee: emp,
          monthWeeklyHolidays,
          rosterEntry,
          shiftById,
        });

        const attRec = attMap.get(`${monthKey}__${emp.employeeId}__${day}`);
        const hasRecord = Boolean(attRec);
        const isPendingFuture = includeDaily && isFutureDay && !hasRecord && !resolved.isWeeklyOff;
        const status: AttendanceStatus = attRec
          ? attRec.status
          : resolved.isWeeklyOff
            ? 'W'
            : 'P';

        if (!isPendingFuture) {
          if (status === 'P') presentDays++;
          else if (status === 'A') absentDays++;
          else if (status === 'H') halfDays++;
          else if (status === 'W') weeklyHolidayDays++;
          else if (status === 'L') paidLeaveDays++;
          else if (status === 'G') publicHolidayDays++;

          if (!resolved.isWeeklyOff && resolved.shift?.isNightShift) {
            if (status === 'P') nightShiftDays += 1;
            else if (status === 'H') nightShiftDays += 0.5;
          }
        }

        const regOt = attRec ? round2(Number(attRec.regularOtHours) || 0) : 0;
        const holOt = attRec ? round2(Number(attRec.holidayOtHours) || 0) : 0;
        const recLate =
          attRec && (status === 'P' || status === 'H')
            ? Math.max(0, Math.round(Number(attRec.lateMinutes) || 0))
            : 0;

        if (attRec) {
          regularOtHours += regOt;
          holidayOtHours += holOt;
          if (recLate > 0) {
            lateDays += 1;
            totalLateMinutes += recLate;
          }
        }

        if (includeDaily) {
          dailyCells.push({
            employeeId: emp.employeeId,
            date: ymd,
            monthKey,
            day,
            status,
            hasRecord,
            isPendingFuture,
            isWeeklyOff: resolved.isWeeklyOff,
            shiftCode: resolved.isWeeklyOff ? 'OFF' : resolved.shift?.code || '',
            shiftName: resolved.isWeeklyOff
              ? msg('সাপ্তাহিক ছুটি', 'Weekly Off')
              : resolved.shift?.name || msg('শিফট অনির্ধারিত', 'Unassigned Shift'),
            isNightShift: !resolved.isWeeklyOff && Boolean(resolved.shift?.isNightShift),
            inTime: status === 'A' ? '' : String(attRec?.inTime || ''),
            outTime: status === 'A' ? '' : String(attRec?.outTime || ''),
            lateMinutes: recLate,
            regularOtHours: regOt,
            holidayOtHours: holOt,
            compOffDays: attRec ? Number(attRec.compOffDays) || 0 : 0,
          });
        }

        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }

      const regRounded = round2(regularOtHours);
      const holRounded = round2(holidayOtHours);

      return {
        employeeId: emp.employeeId,
        punchCardId: emp.punchCardId || '',
        name: emp.name,
        staffCategory: normalizeStaffCategory(emp.staffCategory),
        department: emp.department,
        designation: emp.designation,
        section: emp.section || '',
        presentDays,
        absentDays,
        halfDays,
        weeklyHolidayDays,
        paidLeaveDays,
        publicHolidayDays,
        effectivePresentDays: round2(presentDays + halfDays * 0.5),
        effectiveAbsentDays: round2(absentDays + halfDays * 0.5),
        lateDays,
        totalLateMinutes,
        nightShiftDays: round2(nightShiftDays),
        regularOtHours: regRounded,
        holidayOtHours: holRounded,
        totalOtHours: round2(regRounded + holRounded),
      };
    });

    res.json({
      mode,
      startDate: startParsed.ymd,
      endDate: endParsed.ymd,
      totalDays,
      rangeRows,
      singleDayRows: [],
      ...(includeDaily ? {dates, dailyCells, lockedMonthKeys} : {}),
    });
  } catch (err) {
    console.error('Attendance report error:', err);
    res.status(500).json({error: msg('হাজিরা রিপোর্ট লোড করা যায়নি।', 'Failed to load attendance report.')});
  }
});

// 8. Backup & Restore
app.get('/api/backup', requireReauth(), (_req, res) => {
  try {
    const settings = getSettings();
    const departments = db.prepare('SELECT * FROM departments ORDER BY id ASC').all();
    const designations = db.prepare('SELECT * FROM designations ORDER BY id ASC').all();
    const salaryGrades = db.prepare('SELECT * FROM salary_grades ORDER BY id ASC').all();
    const shifts = db.prepare('SELECT * FROM shifts ORDER BY sortOrder ASC, id ASC').all();
    const paymentMethods = db.prepare('SELECT * FROM payment_methods ORDER BY sortOrder ASC, id ASC').all();
    const companyPaymentAccounts = db.prepare('SELECT * FROM company_payment_accounts ORDER BY id ASC').all();
    const employees = listEmployees();
    const monthConfigs = db.prepare('SELECT * FROM month_configs').all();
    const attendance = db.prepare('SELECT * FROM attendance').all();
    const rosterEntries = db.prepare('SELECT * FROM roster_entries').all();
    const monthlyAdjustments = db.prepare('SELECT * FROM monthly_adjustments').all();
    const salaryDisbursements = db.prepare('SELECT * FROM salary_disbursements').all();
    const employeeLoans = db.prepare('SELECT * FROM employee_loans ORDER BY id ASC').all();
    const loanRepayments = db.prepare('SELECT * FROM loan_repayments ORDER BY id ASC').all();
    const leaveQuotas = db.prepare('SELECT * FROM leave_quotas ORDER BY year ASC').all();
    const leaveTypes = db.prepare('SELECT * FROM leave_types ORDER BY sortOrder ASC, id ASC').all();
    const leaveCredits = db.prepare('SELECT * FROM leave_credits ORDER BY id ASC').all();
    const leaveRequests = db.prepare('SELECT * FROM leave_requests ORDER BY id ASC').all();
    const employeeIncrements = db.prepare('SELECT * FROM employee_increments ORDER BY id ASC').all();
    const employeeSettlements = db.prepare('SELECT * FROM employee_settlements ORDER BY id ASC').all();
    const recurringItems = db.prepare('SELECT * FROM employee_recurring_items ORDER BY id ASC').all();
    const salaryArrears = db.prepare('SELECT * FROM salary_arrears ORDER BY id ASC').all();
    const pfLedger = db.prepare('SELECT * FROM pf_ledger ORDER BY id ASC').all();
    const tdsChallans = db.prepare('SELECT * FROM tds_challans ORDER BY id ASC').all();
    const monthlyPayrollSnapshots = db.prepare('SELECT * FROM monthly_payroll_snapshots ORDER BY id ASC').all();
    const employeeDocuments = db.prepare('SELECT * FROM employee_documents ORDER BY id ASC').all();
    const employeeDocumentBlobs = collectEmployeeDocumentBlobs().map((b) => ({
      storedFilename: b.storedFilename,
      contentBase64: b.content.toString('base64'),
    }));
    const auditLogs = db.prepare('SELECT * FROM audit_logs').all();

    res.json({
      app: 'Garments Payroll Management System BD',
      version: 3,
      exportedAt: new Date().toISOString(),
      data: {
        settings,
        departments,
        designations,
        salaryGrades,
        shifts,
        paymentMethods,
        companyPaymentAccounts,
        employees,
        monthConfigs,
        attendance,
        rosterEntries,
        monthlyAdjustments,
        salaryDisbursements,
        employeeLoans,
        loanRepayments,
        leaveQuotas,
        leaveTypes,
        leaveCredits,
        leaveRequests,
        employeeIncrements,
        employeeSettlements,
        recurringItems,
        salaryArrears,
        pfLedger,
        tdsChallans,
        monthlyPayrollSnapshots,
        employeeDocuments,
        employeeDocumentBlobs,
        auditLogs,
      },
    });
  } catch {
    res.status(500).json({error: msg('ব্যাকআপ তৈরি করা যায়নি।', 'Failed to generate backup.')});
  }
});

app.get('/api/backup/db', requireReauth(), async (_req, res) => {
  try {
    const dbBuffer = await exportDatabaseSnapshotBuffer();
    const dateStamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/vnd.sqlite3');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="corporate_payroll_backup_${dateStamp}.db"`
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(dbBuffer);
  } catch (err) {
    console.error('SQLite DB backup error:', err);
    res.status(500).json({
      error: msg(
        'ডাটাবেস ব্যাকআপ (.db) তৈরি করা যায়নি।',
        'Failed to generate SQLite (.db) backup.'
      ),
    });
  }
});

app.post(
  '/api/restore/db',
  requireReauth({freshWithinMs: REAUTH_DESTRUCTIVE_TTL_MS, consumeDestructive: true}),
  express.raw({
    type: ['application/octet-stream', 'application/vnd.sqlite3', 'application/x-sqlite3'],
    limit: '100mb',
  }),
  (req: AuthenticatedRequest, res) => {
    try {
      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({
          error: msg(
            'অবৈধ বাইনারি ফাইল! অনুগ্রহ করে সঠিক SQLite (.db) ব্যাকআপ ফাইল দিন।',
            'Invalid binary upload! Please select a valid SQLite (.db) backup file.'
          ),
        });
        return;
      }

      const mode: RestoreMode = req.query.mode === 'merge' ? 'merge' : 'replace';
      const parsedData = readValidatedSqliteBackup(req.body);
      const result = restorePayrollDataPayload(parsedData, {
        mode,
        format: 'DB',
        actorUsername: req.authUser?.username || '',
      });

      res.json({
        success: true,
        ...result,
        message: msg(
          mode === 'merge'
            ? 'ডাটাবেস ফাইল (.db) থেকে ব্যাকআপ সফলভাবে মার্জ ও রিস্টোর করা হয়েছে (বর্তমান ইউজার অ্যাকাউন্ট অপরিবর্তিত আছে)।'
            : 'ডাটাবেস ফাইল (.db) থেকে সম্পূর্ণ পেরোল ডাটা রিস্টোর করা হয়েছে (বর্তমান ইউজার অ্যাকাউন্ট অপরিবর্তিত আছে)।',
          mode === 'merge'
            ? 'Database (.db) backup merged and restored successfully (current user accounts preserved).'
            : 'Payroll data restored from SQLite (.db) backup successfully (current user accounts preserved).'
        ),
      });
    } catch (err) {
      console.error('SQLite DB restore error:', err);
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : msg(
                'ডাটাবেস ফাইল (.db) রিস্টোর করতে ব্যর্থ হয়েছে। ফাইলটি সঠিক কিনা যাচাই করুন।',
                'Failed to restore SQLite (.db) backup. Please verify the file.'
              ),
      });
    }
  }
);

app.post(
  '/api/restore',
  requireReauth({freshWithinMs: REAUTH_DESTRUCTIVE_TTL_MS, consumeDestructive: true}),
  express.json({limit: '100mb'}),
  (req: AuthenticatedRequest, res) => {
    try {
      const payload = req.body as {
        mode?: RestoreMode;
        data?: PayrollBackupData;
      };

      if (!payload?.data || !Array.isArray(payload.data.employees)) {
        res.status(400).json({
          error: msg(
            'অবৈধ ব্যাকআপ ফাইল! অনুগ্রহ করে সঠিক JSON ব্যাকআপ ফাইল দিন।',
            'Invalid backup file! Please provide a valid JSON backup file.'
          ),
        });
        return;
      }

      const mode: RestoreMode =
        payload.mode === 'merge' || req.query.mode === 'merge' ? 'merge' : 'replace';

      const result = restorePayrollDataPayload(payload.data, {
        mode,
        format: 'JSON',
        actorUsername: req.authUser?.username || '',
      });

      res.json({
        success: true,
        ...result,
        message: msg(
          mode === 'merge'
            ? 'JSON ব্যাকআপ সফলভাবে মার্জ ও রিস্টোর করা হয়েছে (বর্তমান ইউজার অ্যাকাউন্ট অপরিবর্তিত আছে)।'
            : 'JSON ব্যাকআপ থেকে সম্পূর্ণ পেরোল ডাটা রিস্টোর করা হয়েছে (বর্তমান ইউজার অ্যাকাউন্ট অপরিবর্তিত আছে)।',
          mode === 'merge'
            ? 'JSON backup merged and restored successfully (current user accounts preserved).'
            : 'Payroll data restored from JSON backup successfully (current user accounts preserved).'
        ),
      });
    } catch (err) {
      console.error('Restore error:', err);
      res.status(400).json({
        error: msg(
          'ডাটা রিস্টোর করতে ব্যর্থ হয়েছে। ফাইলের ফরম্যাট পরীক্ষা করুন।',
          'Failed to restore data. Please verify the backup file format.'
        ),
      });
    }
  }
);

// 8B. Factory Data Reset (Purges all database records and re-seeds clean default state)
app.post(
  '/api/system/reset-all',
  requireReauth({freshWithinMs: REAUTH_DESTRUCTIVE_TTL_MS, consumeDestructive: true}),
  (_req, res) => {
    try {
      resetAllApplicationData();
      res.json({
        success: true,
        summary: getDatabaseResetSummary(),
        message: msg(
          'অ্যাপ্লিকেশনের সকল ডাটা সফলভাবে রিসেট করে ডিফল্ট অবস্থায় আনা হয়েছে।',
          'All application data has been reset to factory defaults.'
        ),
      });
    } catch (err) {
      console.error('Factory reset error:', err);
      res.status(500).json({error: msg('ডাটা রিসেট করতে ব্যর্থ হয়েছে।', 'Failed to reset application data.')});
    }
  }
);

// 8B-2. Clean Install Onboarding & Standalone demo.db Showcase Loader
app.post(
  '/api/system/onboarding/load-demo',
  requireReauth({freshWithinMs: REAUTH_DESTRUCTIVE_TTL_MS, consumeDestructive: true}),
  (req: AuthenticatedRequest, res) => {
    try {
      const result = loadDemoDatabase(req.authUser?.username || '');
      res.json({
        success: true,
        restoredEmployees: result.restoredEmployees,
        summary: getDatabaseResetSummary(),
        message: msg(
          `demo.db থেকে ${result.restoredEmployees} জন কর্মী ও সম্পূর্ণ ডেমো ডাটা সফলভাবে লোড হয়েছে।`,
          `Loaded ${result.restoredEmployees} employees & complete demo showcase from demo.db (user accounts preserved).`
        ),
      });
    } catch (err) {
      console.error('Load demo.db error:', err);
      res.status(500).json({
        error: msg(
          'demo.db থেকে ডেমো ডাটা লোড করতে ব্যর্থ হয়েছে।',
          'Failed to load demo showcase from demo.db.'
        ),
      });
    }
  }
);

app.post('/api/system/onboarding/skip', (req: AuthenticatedRequest, res) => {
  try {
    markOnboardingChoice('skipped_clean', req.authUser?.username || '');
    res.json({
      success: true,
      summary: getDatabaseResetSummary(),
      message: msg(
        'ক্লিন ফ্রেশ ইন্সটল মোড নিশ্চিত করা হয়েছে। ভবিষ্যতে Backup & Restore থেকে demo.db লোড করতে পারবেন।',
        'Clean fresh installation confirmed. You can still load demo.db anytime from Backup & Restore.'
      ),
    });
  } catch (err) {
    console.error('Skip onboarding error:', err);
    res.status(500).json({
      error: msg('অনবোর্ডিং অবস্থা সংরক্ষণ করা যায়নি।', 'Failed to save onboarding preference.'),
    });
  }
});

// 8C. Custom Data Reset Summary & Selective Zero-Record Reset
app.get('/api/system/reset-summary', (_req, res) => {
  try {
    res.json(getDatabaseResetSummary());
  } catch (err) {
    console.error('Reset summary error:', err);
    res.status(500).json({
      error: msg('ডাটাবেস সারসংক্ষেপ লোড করা যায়নি।', 'Failed to load database reset summary.'),
    });
  }
});

app.post(
  '/api/system/custom-reset',
  requireReauth({freshWithinMs: REAUTH_DESTRUCTIVE_TTL_MS, consumeDestructive: true}),
  (req, res) => {
  try {
    const rawCats = (req.body?.categories || {}) as Partial<CustomResetCategories>;
    const categories: CustomResetCategories = {
      attendance: Boolean(rawCats.attendance),
      adjustments: Boolean(rawCats.adjustments),
      employees: Boolean(rawCats.employees),
      orgStructure: Boolean(rawCats.orgStructure),
      settings: Boolean(rawCats.settings),
      auditAndLocks: Boolean(rawCats.auditAndLocks),
    };
    const monthKey = typeof req.body?.monthKey === 'string' ? req.body.monthKey.trim() : null;
    if (monthKey && !/^\d{4}-\d{2}$/.test(monthKey)) {
      res.status(400).json({
        error: msg('সঠিক মাস নির্বাচন করুন।', 'Invalid month filter specified.'),
      });
      return;
    }

    const result = executeCustomReset({categories, monthKey});
    res.json({
      success: true,
      ...result,
      summary: getDatabaseResetSummary(),
      message: msg(
        `নির্বাচিত ডাটা (${result.clearedSections.join(', ')}) সফলভাবে শূন্যে রিসেট করা হয়েছে।`,
        `Selected categories (${result.clearedSections.join(', ')}) have been reset cleanly.`
      ),
    });
  } catch (err) {
    console.error('Custom reset error:', err);
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : msg('কাস্টম ডাটা রিসেট ব্যর্থ হয়েছে।', 'Failed to perform custom data reset.'),
    });
  }
});

// 5b. Biometric Punch Machine (ZKTeco / CSV / Excel) Import Endpoint
app.post('/api/attendance/import-punch', (req: AuthenticatedRequest, res) => {
  try {
    const monthKey = sanitizeString(req.body.monthKey, 10);
    const conflictPolicy =
      req.body.conflictPolicy === 'fill_missing' ? 'fill_missing' : 'overwrite';
    const summaries = req.body.summaries as Array<{
      employeeId?: unknown;
      date?: unknown;
      inTime?: unknown;
      outTime?: unknown;
    }>;

    if (!monthKey || !Array.isArray(summaries) || summaries.length === 0) {
      res.status(400).json({error: msg('সঠিক মাস ও পাঞ্চ সামারি ডাটা প্রদান করুন।', 'Provide a valid month and punch summary data.')});
      return;
    }

    const lockCheck = checkMonthUnlocked(monthKey);
    if (!lockCheck.ok) {
      res.status(423).json({error: lockCheck.message});
      return;
    }

    if (!isValidMonthKey(monthKey)) {
      res.status(400).json({error: msg('অবৈধ মাস কী।', 'Invalid month key.')});
      return;
    }
    const [yStr, mStr] = monthKey.split('-');
    const year = Number(yStr);
    const month = Number(mStr);

    const cfg = getOrCreateMonthConfig(year, month);
    const totalDays = getDaysInMonth(year, month);
    const allEmps = listEmployees();
    const empMap = new Map<string, Employee>();
    allEmps.forEach((e) => empMap.set(e.employeeId, e));

    for (const s of summaries) {
      const empId = sanitizeString(s.employeeId, 40);
      const emp = empMap.get(empId);
      if (emp && !assertDepartmentAccess(req, res, emp.department)) return;
    }

    const shifts = listShifts();
    const shiftById = new Map<number, ShiftDefinition>();
    shifts.forEach((s) => shiftById.set(s.id, s));
    const nightShiftIds = new Set(shifts.filter((s) => s.isNightShift).map((s) => s.id));

    const monthRoster = getMonthRosterEntries(monthKey);
    const rosterByEmpDay = new Map<string, RosterEntry>();
    monthRoster.forEach((r) => {
      rosterByEmpDay.set(`${r.employeeId}_${r.day}`, r);
    });

    const existingRows = db
      .prepare('SELECT employeeId, day, status, inTime, outTime FROM attendance WHERE monthKey = ?')
      .all(monthKey) as Array<{
      employeeId: string;
      day: number;
      status: AttendanceStatus;
      inTime: string;
      outTime: string;
    }>;
    const existingByEmpDay = new Map<string, (typeof existingRows)[number]>();
    for (const row of existingRows) {
      existingByEmpDay.set(`${row.employeeId}_${row.day}`, row);
    }

    const upsertStmt = db.prepare(
      `INSERT INTO attendance (
         monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
         status = excluded.status,
         regularOtHours = excluded.regularOtHours,
         holidayOtHours = excluded.holidayOtHours,
         inTime = excluded.inTime,
         outTime = excluded.outTime,
         lateMinutes = excluded.lateMinutes,
         compOffDays = 0`
    );

    let updatedCount = 0;
    let skippedCount = 0;
    const affectedEmps = new Set<string>();

    db.exec('BEGIN');
    try {
      for (const s of summaries) {
        const employeeId = sanitizeString(s.employeeId, 40);
        const rawDate = sanitizeString(s.date, 20);
        const emp = empMap.get(employeeId);
        if (!emp) continue;

        const dateParsed = parseStrictYmd(rawDate);
        if (!dateParsed) continue;
        if (dateParsed.year !== year || dateParsed.month !== month) continue; // skip out of month
        const day = dateParsed.day;
        if (day < 1 || day > totalDays) continue;

        const inTime = sanitizeOptionalTimeHHMM(s.inTime, 'IN time');
        const outTime = sanitizeOptionalTimeHHMM(s.outTime, 'OUT time');
        if (!inTime && !outTime) continue;

        const existing = existingByEmpDay.get(`${employeeId}_${day}`);
        if (
          conflictPolicy === 'fill_missing' &&
          existing &&
          (Boolean(existing.inTime) ||
            Boolean(existing.outTime) ||
            existing.status === 'P' ||
            existing.status === 'H')
        ) {
          skippedCount++;
          continue;
        }

        const resolved = resolveEmployeeDayRoster({
          year,
          month,
          day,
          employee: emp,
          monthWeeklyHolidays: cfg.weeklyHolidays,
          rosterEntry: rosterByEmpDay.get(`${employeeId}_${day}`),
          shiftById,
        });

        // Preserve Government Holiday (G) or Weekly Off (W) so Holiday OT is computed accurately
        const status: AttendanceStatus =
          existing?.status === 'G'
            ? 'G'
            : resolved.isWeeklyOff
              ? 'W'
              : 'P';

        const metrics = calculateAttendanceTimeMetrics({
          status,
          inTime,
          outTime,
          shift: resolved.shift,
        });

        upsertStmt.run(
          monthKey,
          employeeId,
          day,
          status,
          metrics.regularOtHours,
          metrics.holidayOtHours,
          inTime,
          outTime,
          metrics.lateMinutes
        );
        syncAttendanceCompOffCredit({
          monthKey,
          employeeId,
          day,
          status,
          compOffDays: 0,
        });

        updatedCount++;
        affectedEmps.add(employeeId);
      }

      if (nightShiftIds.size > 0 && affectedEmps.size > 0) {
        const nightTargetIds = Array.from(affectedEmps).filter((eid) => {
          const emp = empMap.get(eid);
          return (
            (emp?.defaultShiftId != null && nightShiftIds.has(emp.defaultShiftId)) ||
            monthRoster.some((r) => r.employeeId === eid && r.shiftId != null && nightShiftIds.has(r.shiftId))
          );
        });
        if (nightTargetIds.length > 0) {
          syncRosterToAttendanceAndNightAllowance(year, month, {
            syncHolidays: false,
            syncNightAllowance: true,
            employeeIds: nightTargetIds,
          });
        }
      }

      addAuditLog(
        monthKey,
        'BIOMETRIC_PUNCH_IMPORT',
        msg(
          `${monthKey} মাসে বায়োমেট্রিক পাঞ্চ মেশিন থেকে ${updatedCount}টি হাজিরা রেকর্ড ইমপোর্ট করা হয়েছে${skippedCount > 0 ? ` (${skippedCount}টি বিদ্যমান রেকর্ড অপরিবর্তিত)` : ''}`,
          `Imported ${updatedCount} attendance records from biometric punch machine for ${monthKey}${skippedCount > 0 ? ` (${skippedCount} existing skipped)` : ''}`
        )
      );
      refreshMonthHashIfUnlocked(monthKey);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    res.json({
      updatedCount,
      skippedCount,
      attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
      adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : msg('পাঞ্চ ডাটা ইমপোর্ট করা যায়নি।', 'Failed to import punch data.'),
    });
  }
});

// Selective month cleanup endpoint
app.delete(
  '/api/month-config/selective',
  requireReauth({freshWithinMs: REAUTH_DESTRUCTIVE_TTL_MS, consumeDestructive: true}),
  (req: AuthenticatedRequest, res) => {
    try {
      const year = Number(req.body?.year);
      const month = Number(req.body?.month);
      const removeSummary = Boolean(req.body?.removeSummary);
      const removeAttendance = Boolean(req.body?.removeAttendance);
      const removeAdjustments = Boolean(req.body?.removeAdjustments);

      if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
        res.status(400).json({error: msg('সঠিক মাস ও বছর নির্বাচন করুন।', 'Select a valid month and year.')});
        return;
      }

      if (!removeSummary && !removeAttendance && !removeAdjustments) {
        res.status(400).json({error: msg('অন্তত একটি অংশ নির্বাচন করুন।', 'Select at least one record category to clear.')});
        return;
      }

      const monthKey = getMonthKey(year, month);
      const lock = checkMonthUnlocked(monthKey);
      if (!lock.ok) {
        res.status(423).json({error: lock.message});
        return;
      }

    db.exec('BEGIN');
    try {
      if (removeSummary) {
        db.prepare('DELETE FROM month_configs WHERE monthKey = ?').run(monthKey);
      }
      if (removeAttendance) {
        db.prepare('DELETE FROM attendance WHERE monthKey = ?').run(monthKey);
        db.prepare('DELETE FROM roster_entries WHERE monthKey = ?').run(monthKey);
      }
      if (removeAdjustments) {
        rollbackMonthPayrollAdjustmentsTx(monthKey);
      }
      if (!removeSummary) {
        refreshMonthHashIfUnlocked(monthKey);
      }

      addAuditLog(
        monthKey,
        'MONTH_SELECTIVE_CLEANUP',
        msg(
          `${monthKey} মাসের রেকর্ড সিলেক্টিভলি রিসেট/মুছে ফেলা হয়েছে (Summary: ${removeSummary}, Attendance: ${removeAttendance}, Adjustments: ${removeAdjustments})`,
          `Selectively cleared records for ${monthKey} (Summary: ${removeSummary}, Attendance: ${removeAttendance}, Adjustments: ${removeAdjustments})`
        ),
        req.authUser?.username || ''
      );
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    bumpDataRevision();
    res.json({success: true, monthKey});
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : msg('মাসের রেকর্ড মুছে ফেলা যায়নি।', 'Failed to clear month records.'),
    });
  }
});

// Return JSON 404 for unknown /api/* routes instead of falling through to SPA HTML
app.all('/api/*', (_req, res) => {
  res.status(404).json({error: msg('অনুরোধকৃত API পাথ পাওয়া যায়নি।', 'API endpoint not found.')});
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    // Serve gzip-compressed static JS/CSS/HTML/SVG when client accepts gzip
    app.use((req, res, next) => {
      if (
        (req.method !== 'GET' && req.method !== 'HEAD') ||
        req.path.startsWith('/api/') ||
        !/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))
      ) {
        next();
        return;
      }
      const ext = path.extname(req.path).toLowerCase();
      const mimeMap: Record<string, string> = {
        '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.html': 'text/html; charset=utf-8',
        '.svg': 'image/svg+xml; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
      };
      const mime = mimeMap[ext];
      if (!mime) {
        next();
        return;
      }
      const candidate = path.resolve(distPath, `.${req.path}`);
      if (!candidate.startsWith(distPath + path.sep)) {
        next();
        return;
      }
      try {
        const stat = fs.statSync(candidate);
        if (!stat.isFile() || stat.size < 1024) {
          next();
          return;
        }
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        if (req.path.startsWith('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
        const readStream = fs.createReadStream(candidate);
        const gzipStream = zlib.createGzip({level: 6});
        const onStreamErr = () => {
          readStream.destroy();
          gzipStream.destroy();
          if (!res.headersSent) {
            next();
          } else {
            res.end();
          }
        };
        readStream.on('error', onStreamErr);
        gzipStream.on('error', onStreamErr);
        readStream.pipe(gzipStream).pipe(res);
        return;
      } catch {
        next();
      }
    });
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Garments Payroll Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

