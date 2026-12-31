import fs from 'node:fs';
import path from 'node:path';
import {getMonthKey, type AppSettings} from '../../src/shared/payrollEngine.ts';
import {db, bumpDataRevision} from './connection.ts';
import {ensureLeaveTypesSeeded} from './schema.ts';
import {addAuditLog} from './logsAndAudit.ts';
import {ensureDepartmentsInitialized, ensureDesignationsInitialized, ensureSalaryGradesInitialized} from './organization.ts';
import {ensureShiftsInitialized} from './shiftsRoster.ts';
import {DEFAULT_SETTINGS, saveSettings, refreshMonthHashIfUnlocked} from './settingsAndConfig.ts';
import {recalculateLoanPaidAmountTx} from './loans.ts';
import {resolveConfinedDocumentPath} from './documents.ts';
import {seedInitialDataIfNeeded} from './seed.ts';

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

