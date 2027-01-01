import express, {type Express} from 'express';
import {
  getAllowedDepartmentSet,
  REAUTH_DESTRUCTIVE_TTL_MS,
  requireReauth,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  collectEmployeeDocumentBlobs,
  db,
  executeCustomReset,
  exportDatabaseSnapshotBuffer,
  getDatabaseResetSummary,
  getSettings,
  listEmployees,
  loadDemoDatabase,
  markOnboardingChoice,
  readValidatedSqliteBackup,
  resetAllApplicationData,
  restorePayrollDataPayload,
  type CustomResetCategories,
  type PayrollBackupData,
  type RestoreMode,
} from '../db.ts';
import {isValidMonthKey} from '../httpHelpers.ts';
import type {MessageFn} from '../rbac.ts';

export function registerBackupRoutes(app: Express, msg: MessageFn): void {
  const denyScopedSystemAccess = (
    req: AuthenticatedRequest,
    res: import('express').Response
  ): boolean => {
    if (getAllowedDepartmentSet(req.authUser)) {
      res.status(403).json({
        error: msg(
          'ডিপার্টমেন্ট-সীমিত ব্যবহারকারীরা সম্পূর্ণ ডাটাবেস ব্যাকআপ, রিস্টোর বা রিসেট করতে পারবেন না।',
          'Department-scoped users cannot access full-database backup, restore, reset, or onboarding operations.'
        ),
      });
      return true;
    }
    return false;
  };

  // 8. Backup & Restore
  app.get('/api/backup', requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      if (denyScopedSystemAccess(req, res)) return;
      const settings = getSettings();
      const departments = db.prepare('SELECT * FROM departments ORDER BY id ASC').all();
      const designations = db.prepare('SELECT * FROM designations ORDER BY id ASC').all();
      const salaryGrades = db.prepare('SELECT * FROM salary_grades ORDER BY id ASC').all();
      const shifts = db.prepare('SELECT * FROM shifts ORDER BY sortOrder ASC, id ASC').all();
      const paymentMethods = db
        .prepare('SELECT * FROM payment_methods ORDER BY sortOrder ASC, id ASC')
        .all();
      const companyPaymentAccounts = db
        .prepare('SELECT * FROM company_payment_accounts ORDER BY id ASC')
        .all();
      const employees = listEmployees();
      const monthConfigs = db.prepare('SELECT * FROM month_configs').all();
      const attendance = db.prepare('SELECT * FROM attendance').all();
      const rosterEntries = db.prepare('SELECT * FROM roster_entries').all();
      const monthlyAdjustments = db.prepare('SELECT * FROM monthly_adjustments').all();
      const salaryDisbursements = db.prepare('SELECT * FROM salary_disbursements').all();
      const employeeLoans = db.prepare('SELECT * FROM employee_loans ORDER BY id ASC').all();
      const loanRepayments = db.prepare('SELECT * FROM loan_repayments ORDER BY id ASC').all();
      const leaveQuotas = db.prepare('SELECT * FROM leave_quotas ORDER BY year ASC').all();
      const leaveTypes = db
        .prepare('SELECT * FROM leave_types ORDER BY sortOrder ASC, id ASC')
        .all();
      const leaveCredits = db.prepare('SELECT * FROM leave_credits ORDER BY id ASC').all();
      const leaveRequests = db.prepare('SELECT * FROM leave_requests ORDER BY id ASC').all();
      const employeeIncrements = db
        .prepare('SELECT * FROM employee_increments ORDER BY id ASC')
        .all();
      const employeeSettlements = db
        .prepare('SELECT * FROM employee_settlements ORDER BY id ASC')
        .all();
      const recurringItems = db
        .prepare('SELECT * FROM employee_recurring_items ORDER BY id ASC')
        .all();
      const salaryArrears = db.prepare('SELECT * FROM salary_arrears ORDER BY id ASC').all();
      const pfLedger = db.prepare('SELECT * FROM pf_ledger ORDER BY id ASC').all();
      const tdsChallans = db.prepare('SELECT * FROM tds_challans ORDER BY id ASC').all();
      const monthlyPayrollSnapshots = db
        .prepare('SELECT * FROM monthly_payroll_snapshots ORDER BY id ASC')
        .all();
      const employeeDocuments = db
        .prepare('SELECT * FROM employee_documents ORDER BY id ASC')
        .all();
      const employeeDocumentBlobs = collectEmployeeDocumentBlobs().map((b) => ({
        storedFilename: b.storedFilename,
        contentBase64: b.content.toString('base64'),
      }));
      const customRoles = db
        .prepare('SELECT * FROM roles WHERE isSystem = 0 ORDER BY id ASC')
        .all();
      const auditLogs = db
        .prepare(
          `SELECT monthKey, action, details, actorUsername, targetUsername, createdAt
           FROM audit_logs
           WHERE action NOT LIKE 'USER_%' AND action NOT LIKE 'ROLE_%' AND action NOT LIKE 'AUTH_%' AND action NOT LIKE 'SESSION_%'
           ORDER BY id ASC`
        )
        .all();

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
          customRoles,
          auditLogs,
        },
      });
    } catch {
      res.status(500).json({error: msg('ব্যাকআপ তৈরি করা যায়নি।', 'Failed to generate backup.')});
    }
  });

  app.get('/api/backup/db', requireReauth(), async (req: AuthenticatedRequest, res) => {
    try {
      if (denyScopedSystemAccess(req, res)) return;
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
        if (denyScopedSystemAccess(req, res)) return;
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
          includeCustomRolesAndAudits: true,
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
        const rawMsg = err instanceof Error ? err.message : '';
        const isSafeValidationMsg =
          /^(Invalid |SQLite integrity|Uploaded \.db file|Backup file)/.test(rawMsg);
        res.status(400).json({
          error: isSafeValidationMsg
            ? rawMsg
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
    express.json({limit: '50mb'}),
    (req: AuthenticatedRequest, res) => {
      try {
        if (denyScopedSystemAccess(req, res)) return;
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
          includeCustomRolesAndAudits: true,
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
    (req: AuthenticatedRequest, res) => {
      try {
        if (denyScopedSystemAccess(req, res)) return;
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
        res.status(500).json({
          error: msg('ডাটা রিসেট করতে ব্যর্থ হয়েছে।', 'Failed to reset application data.'),
        });
      }
    }
  );

  // 8B-2. Clean Install Onboarding & Standalone demo.db Showcase Loader
  app.post(
    '/api/system/onboarding/load-demo',
    requireReauth({freshWithinMs: REAUTH_DESTRUCTIVE_TTL_MS, consumeDestructive: true}),
    (req: AuthenticatedRequest, res) => {
      try {
        if (denyScopedSystemAccess(req, res)) return;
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
      if (denyScopedSystemAccess(req, res)) return;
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
  app.get('/api/system/reset-summary', (req: AuthenticatedRequest, res) => {
    try {
      if (denyScopedSystemAccess(req, res)) return;
      res.json(getDatabaseResetSummary());
    } catch (err) {
      console.error('Reset summary error:', err);
      res.status(500).json({
        error: msg(
          'ডাটাবেস সারসংক্ষেপ লোড করা যায়নি।',
          'Failed to load database reset summary.'
        ),
      });
    }
  });

  app.post(
    '/api/system/custom-reset',
    requireReauth({freshWithinMs: REAUTH_DESTRUCTIVE_TTL_MS, consumeDestructive: true}),
    (req: AuthenticatedRequest, res) => {
      try {
        if (denyScopedSystemAccess(req, res)) return;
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
        if (monthKey && !isValidMonthKey(monthKey)) {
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
        const rawMsg = err instanceof Error ? err.message : '';
        const isSafeValidationMsg = rawMsg === 'Select at least one category to reset.';
        res.status(isSafeValidationMsg ? 400 : 500).json({
          error: isSafeValidationMsg
            ? rawMsg
            : msg('কাস্টম ডাটা রিসেট ব্যর্থ হয়েছে।', 'Failed to perform custom data reset.'),
        });
      }
    }
  );
}
