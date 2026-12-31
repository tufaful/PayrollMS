import type {MessageFn} from '../rbac.ts';
import {getAllowedDepartmentSet, type AuthenticatedRequest} from '../auth.ts';
import {createDailyThrottledRunner, getEmployeeVisibilityForUser, redactEmployeeByPermissions} from '../httpHelpers.ts';
import {
  applyDueScheduledIncrements,
  computeEmployeeLeaveBalances,
  db,
  getLeaveQuotaConfig,
  getMonthAdjustments,
  getMonthAttendance,
  getMonthDisbursements,
  getMonthPayrollSnapshotMap,
  getMonthRosterEntries,
  getOnboardingStatus,
  getOrCreateMonthConfig,
  getSettings,
  getCurrentDataRevision,
  listCompanyPaymentAccounts,
  listDepartments,
  listDesignations,
  listEmployeeDocumentSummary,
  listEmployees,
  listIncrements,
  listLeaveCredits,
  listLeaveRequests,
  listLeaveTypes,
  listLoans,
  listPaymentMethods,
  listPfLedger,
  listRecurringItems,
  listSalaryArrears,
  listSalaryGrades,
  listSettlements,
  listShifts,
  listTdsChallans,
  LOG_DISPLAY_LIMITS,
} from '../db.ts';
import {
  getMonthKey,
  hasModulePermission,
  type AuthUser,
  type Employee,
} from '../../src/shared/payrollEngine.ts';
import {type Express} from 'express';

const runScheduledIncrementsThrottled = createDailyThrottledRunner(
  () => applyDueScheduledIncrements(),
  60_000
);

export interface BootstrapRouteDeps {
  msg: MessageFn;
  filterEmployeesForUser: (user: AuthUser | undefined, employees: Employee[]) => Employee[];
}

export function registerBootstrapRoute(app: Express, deps: BootstrapRouteDeps): void {
  const {msg, filterEmployeesForUser} = deps;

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
}
