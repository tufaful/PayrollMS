import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import zlib from 'node:zlib';
import express, {type Response} from 'express';
import {createServer as createViteServer} from 'vite';
import {
  getAllowedDepartmentSet,
  isDepartmentAllowed,
  requireAuth,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  bumpDataRevision,
  db,
  getMonthAdjustments,
  getMonthAttendance,
  getMonthRosterEntries,
  getSettings,
  invalidateMonthHashCache,
  listEmployees,
  seedInitialDataIfNeeded,
  type DataDomain,
} from './server/db.ts';
import {createGzipMiddleware} from './server/httpHelpers.ts';
import {createRbacMiddleware} from './server/rbac.ts';
import {registerAdjustmentsComplianceRoutes} from './server/routes/adjustmentsCompliance.ts';
import {registerAdminAccessRoutes} from './server/routes/adminAccess.ts';
import {registerAttendanceRoutes} from './server/routes/attendance.ts';
import {registerProtectedAuthRoutes, registerPublicAuthRoutes} from './server/routes/authRoutes.ts';
import {registerBackupRoutes} from './server/routes/backup.ts';
import {registerBootstrapRoute} from './server/routes/bootstrap.ts';
import {registerDocumentRoutes} from './server/routes/documents.ts';
import {registerEmployeeRoutes} from './server/routes/employees.ts';
import {registerLeaveRoutes} from './server/routes/leaves.ts';
import {registerLifecycleRoutes} from './server/routes/lifecycle.ts';
import {registerLoanRoutes} from './server/routes/loans.ts';
import {registerOrganizationRoutes} from './server/routes/organization.ts';
import {registerPayrollMonthRoutes} from './server/routes/payrollMonth.ts';
import {registerReportRoutes} from './server/routes/reports.ts';
import {registerSettingsPaymentsRoutes} from './server/routes/settingsPayments.ts';
import {registerShiftsRosterRoutes} from './server/routes/shiftsRoster.ts';
import {securityHeadersMiddleware} from './server/security.ts';
import {round2, type AuthUser, type Employee} from './src/shared/payrollEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

seedInitialDataIfNeeded();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeadersMiddleware);
// Lightweight gzip compression for JSON/text responses (zero extra dependencies)
app.use(createGzipMiddleware());
const defaultJsonParser = express.json({limit: '10mb'});
const heavyImportJsonParser = express.json({limit: '50mb'});
const HEAVY_IMPORT_PATHS = new Set([
  '/api/attendance/import-punch',
  '/api/attendance/bulk-cells',
  '/api/attendance/bulk-time-sheet',
]);
app.use((req, res, next) => {
  if (req.path === '/api/restore' || req.path === '/api/restore/db') {
    next();
    return;
  }
  if (HEAVY_IMPORT_PATHS.has(req.path)) {
    heavyImportJsonParser(req, res, next);
    return;
  }
  defaultJsonParser(req, res, next);
});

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

// 0. Public Healthcheck & Authentication Endpoints (extracted)
registerPublicAuthRoutes(app, msg);

const rbacMiddleware = createRbacMiddleware(msg);

function resolveDataDomainsForMutation(reqPath: string): DataDomain[] | 'all' | 'none' {
  const p = reqPath;
  if (
    p.startsWith('/auth/') ||
    p.startsWith('/sync') ||
    p.startsWith('/users') ||
    p.startsWith('/roles') ||
    p.startsWith('/sessions')
  ) {
    return 'none';
  }
  if (p.startsWith('/restore') || p.startsWith('/system/')) {
    return 'all';
  }
  if (p.startsWith('/month-config')) {
    return ['settings', 'attendance', 'adjustments', 'loans', 'compliance', 'audit'];
  }
  if (p.startsWith('/attendance')) {
    return ['attendance', 'adjustments', 'leaves', 'settings', 'audit'];
  }
  if (p.startsWith('/roster')) {
    return ['roster', 'attendance', 'adjustments', 'settings', 'audit'];
  }
  if (p.startsWith('/shifts')) {
    return ['org', 'roster', 'audit'];
  }
  if (
    p.startsWith('/departments') ||
    p.startsWith('/designations') ||
    p.startsWith('/salary-grades')
  ) {
    return ['org', 'employees', 'audit'];
  }
  if (p.startsWith('/employee-documents')) {
    return ['employees', 'audit'];
  }
  if (p.startsWith('/employees')) {
    return ['employees', 'leaves', 'audit'];
  }
  if (p.startsWith('/adjustments')) {
    return ['adjustments', 'settings', 'audit'];
  }
  if (p.startsWith('/disbursements')) {
    return ['disbursements', 'audit'];
  }
  if (p.startsWith('/loans')) {
    return ['loans', 'audit'];
  }
  if (p.startsWith('/leave')) {
    return ['leaves', 'attendance', 'settings', 'audit'];
  }
  if (p.startsWith('/increments')) {
    return ['increments', 'employees', 'audit'];
  }
  if (p.startsWith('/settlements')) {
    return ['settlements', 'employees', 'loans', 'compliance', 'audit'];
  }
  if (
    p.startsWith('/recurring-items') ||
    p.startsWith('/arrears') ||
    p.startsWith('/salary-arrears') ||
    p.startsWith('/pf-ledger') ||
    p.startsWith('/tds-challans')
  ) {
    return ['compliance', 'audit'];
  }
  if (
    p.startsWith('/settings') ||
    p.startsWith('/payment-methods') ||
    p.startsWith('/company-payment-accounts') ||
    p.startsWith('/bank-advice-settings')
  ) {
    return ['settings', 'audit'];
  }
  return 'all';
}

app.use('/api', (req, res, next) => {
  const method = req.method.toUpperCase();
  if (method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH') {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        const target = resolveDataDomainsForMutation(req.path);
        if (target === 'none') return;
        if (
          target === 'all' ||
          req.path.startsWith('/month-config') ||
          req.path.startsWith('/attendance') ||
          req.path.startsWith('/roster') ||
          req.path.startsWith('/adjustments')
        ) {
          invalidateMonthHashCache();
        }
        bumpDataRevision(target === 'all' ? undefined : target);
      }
    });
  }
  next();
});

app.use('/api', requireAuth, rbacMiddleware);

// 0A. Sync revision, active session, re-auth, 2FA & password management (extracted)
registerProtectedAuthRoutes(app, msg);

// 0B-0D. Roles, Users, Active Sessions & Security Logs (extracted)
registerAdminAccessRoutes(app, msg);

// 1. Bootstrap endpoint for selected month/year (extracted)
registerBootstrapRoute(app, {msg, filterEmployeesForUser});

// 2. Employees CRUD (extracted)
registerEmployeeRoutes(app, {
  msg,
  assertNonNegativeNumber,
  assertDepartmentAccess,
  filterEmployeesForUser,
});

// 2A-Docs. Secure Employee Document Uploads (extracted)
registerDocumentRoutes(app, {msg, assertDepartmentAccess});

// 2B-2C. Departments, Designations & Salary Grades CRUD (extracted)
registerOrganizationRoutes(app, {
  msg,
  assertNonNegativeNumber,
  filterEmployeesForUser,
  getAllowedEmployeeIdSet,
});

// 2D. Custom Shifts CRUD & Roster Endpoints (extracted)
registerShiftsRosterRoutes(app, {
  msg,
  assertNonNegativeNumber,
  assertDepartmentAccess,
  checkMonthUnlocked,
  filterEmployeesForUser,
  filterMonthRosterForUser,
  filterMonthAttendanceForUser,
  filterMonthAdjustmentsForUser,
});

// 3-3e. Settings, Payment Methods, Company Accounts, Bank Advice & Disbursements (extracted)
registerSettingsPaymentsRoutes(app, {msg, assertNonNegativeNumber, filterEmployeesForUser});

// 4 & 6. Month Config, Lock & Monthly Adjustments (extracted)
registerPayrollMonthRoutes(app, {
  msg,
  assertNonNegativeNumber,
  assertDepartmentAccess,
  checkMonthUnlocked,
  filterMonthAttendanceForUser,
  filterMonthAdjustmentsForUser,
});

// 5 & 5b. Attendance Updates, Clear Future & Biometric Punch Import (extracted)
registerAttendanceRoutes(app, {
  msg,
  assertNonNegativeNumber,
  assertDepartmentAccess,
  checkMonthUnlocked,
  filterEmployeesForUser,
  filterMonthAttendanceForUser,
  filterMonthAdjustmentsForUser,
});

// 7b-domain. Advance & Loan (EMI), Leaves, Increments, Settlements, Recurring Items, Arrears, PF Ledger & TDS Challans (extracted)
registerLoanRoutes(app, {msg, assertNonNegativeNumber, filterEmployeesForUser});
registerLeaveRoutes(app, {msg, assertNonNegativeNumber, assertDepartmentAccess, filterEmployeesForUser});
registerLifecycleRoutes(app, {msg, assertNonNegativeNumber, assertDepartmentAccess, filterEmployeesForUser});
registerAdjustmentsComplianceRoutes(app, {
  msg,
  assertNonNegativeNumber,
  assertDepartmentAccess,
  checkMonthUnlocked,
  filterEmployeesForUser,
});

// 7, 7b, 7c, 7c-2 & 7d. Salary History, Job Card & Reports (extracted)
registerReportRoutes(app, {msg, assertDepartmentAccess, filterEmployeesForUser});

// 8. Backup, Restore, Onboarding & System Reset routes (extracted)
registerBackupRoutes(app, msg);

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

