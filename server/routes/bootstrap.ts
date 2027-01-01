import {getBootstrapAuditLogAccess, type MessageFn} from '../rbac.ts';
import {getAllowedDepartmentSet, type AuthenticatedRequest} from '../auth.ts';
import {createDailyThrottledRunner, getEmployeeVisibilityForUser, redactEmployeeByPermissions} from '../httpHelpers.ts';
import {
  applyDueScheduledIncrements,
  computeEmployeeLeaveBalances,
  DATA_DOMAINS,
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
  type DataDomain,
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

const VALID_DOMAIN_SET = new Set<string>(DATA_DOMAINS);

function parseRequestedSections(rawQuery: unknown): Set<DataDomain> | null {
  if (typeof rawQuery !== 'string' || !rawQuery.trim()) return null;
  const parts = rawQuery
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is DataDomain => VALID_DOMAIN_SET.has(s));
  return parts.length > 0 ? new Set<DataDomain>(parts) : null;
}

export interface BootstrapRouteDeps {
  msg: MessageFn;
  filterEmployeesForUser: (user: AuthUser | undefined, employees: Employee[]) => Employee[];
}

export function registerBootstrapRoute(app: Express, deps: BootstrapRouteDeps): void {
  const {msg, filterEmployeesForUser} = deps;

  // 1. Bootstrap endpoint for selected month/year (supports optional ?sections= for delta sync)
  app.get('/api/bootstrap', (req: AuthenticatedRequest, res) => {
    try {
      const now = new Date();
      const year = Math.min(2100, Math.max(2000, Number(req.query.year) || now.getFullYear()));
      const month = Math.min(12, Math.max(1, Number(req.query.month) || now.getMonth() + 1));
      const monthKey = getMonthKey(year, month);
      const requested = parseRequestedSections(req.query.sections);
      const want = (domain: DataDomain) => !requested || requested.has(domain);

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
      const canSeePfLedger =
        canSeePayrollOrReports ||
        hasModulePermission(perms, 'settlements', 'view');
      const canSeeEmpDocs =
        isAdmin ||
        hasModulePermission(perms, 'employees', 'view') ||
        hasModulePermission(perms, 'reports', 'view');

      if (!requested || requested.has('increments') || requested.has('employees')) {
        runScheduledIncrementsThrottled();
      }

      const allowedDepts = getAllowedDepartmentSet(req.authUser);

      // Only query employees table when at least one requested section needs employee scoping or employee data
      const needsEmployees =
        want('employees') ||
        (Boolean(allowedDepts) &&
          (want('attendance') ||
            want('roster') ||
            want('adjustments') ||
            want('disbursements') ||
            want('loans') ||
            want('leaves') ||
            want('increments') ||
            want('settlements') ||
            want('compliance') ||
            want('settings'))) ||
        (want('leaves') && canSeeLeaves);

      const scopedEmployees = needsEmployees
        ? filterEmployeesForUser(req.authUser, listEmployees())
        : [];
      const allowedEmpIds =
        allowedDepts && needsEmployees
          ? new Set(scopedEmployees.map((e) => e.employeeId))
          : null;

      const {revision, lastModifiedAt, revisions} = getCurrentDataRevision();
      const canManageSystem =
        isAdmin ||
        hasModulePermission(perms, 'backup', 'manage') ||
        hasModulePermission(perms, 'system', 'manage');

      const payload: Record<string, unknown> = {
        revision,
        lastModifiedAt,
        revisions,
      };
      if (requested) {
        payload.sections = Array.from(requested);
      }

      if (want('settings')) {
        const onboarding = getOnboardingStatus();
        const monthConfig = getOrCreateMonthConfig(year, month);
        payload.onboarding = {
          needsOnboardingChoice: canManageSystem && onboarding.needsOnboardingChoice,
          demoDbAvailable: onboarding.demoDbAvailable,
          status: onboarding.status,
        };
        payload.settings = getSettings();
        payload.paymentMethods = listPaymentMethods();
        payload.companyPaymentAccounts = canSeePayrollOrReports ? listCompanyPaymentAccounts() : [];
        payload.monthConfig = monthConfig;
        payload.frozenSalaryRows =
          monthConfig.isLocked && canSeePayrollOrReports && empVisibility.canSeeSalary
            ? Array.from(getMonthPayrollSnapshotMap(monthKey).values())
                .map((s) => s.snapshot)
                .filter((row) => !allowedEmpIds || allowedEmpIds.has(row.employee.employeeId))
                .sort((a, b) => a.serial - b.serial)
            : undefined;
      }

      if (want('org')) {
        payload.departments = listDepartments();
        payload.designations = listDesignations();
        payload.salaryGrades = empVisibility.canSeeSalary ? listSalaryGrades() : [];
        payload.shifts = listShifts();
      }

      if (want('employees')) {
        payload.employees = scopedEmployees.map((e) => redactEmployeeByPermissions(e, empVisibility));
        const rawEmpDocSummary = canSeeEmpDocs ? listEmployeeDocumentSummary() : [];
        payload.employeeDocumentSummary = allowedEmpIds
          ? rawEmpDocSummary.filter((d) => allowedEmpIds.has(d.employeeId))
          : rawEmpDocSummary;
      }

      if (want('attendance')) {
        const rawAttendance = canSeeAttendance ? getMonthAttendance(monthKey) : [];
        payload.attendance = allowedEmpIds
          ? rawAttendance.filter((a) => allowedEmpIds.has(a.employeeId))
          : rawAttendance;
      }

      if (want('roster')) {
        const rawRoster = canSeeAttendance ? getMonthRosterEntries(monthKey) : [];
        payload.rosterEntries = allowedEmpIds
          ? rawRoster.filter((r) => allowedEmpIds.has(r.employeeId))
          : rawRoster;
      }

      if (want('adjustments')) {
        const rawAdjustments = canSeeAdjustments ? getMonthAdjustments(monthKey) : [];
        payload.adjustments = allowedEmpIds
          ? rawAdjustments.filter((adj) => allowedEmpIds.has(adj.employeeId))
          : rawAdjustments;
      }

      if (want('disbursements')) {
        const rawDisbursements = canSeePayrollOrReports ? getMonthDisbursements(monthKey) : [];
        payload.disbursements = allowedEmpIds
          ? rawDisbursements.filter((d) => allowedEmpIds.has(d.employeeId))
          : rawDisbursements;
      }

      if (want('loans')) {
        const rawLoans = canSeeLoans
          ? listLoans({monthKey, includeRepayments: true})
          : [];
        payload.loans = allowedEmpIds
          ? rawLoans.filter((l) => allowedEmpIds.has(l.employeeId))
          : rawLoans;
      }

      if (want('leaves')) {
        payload.leaveQuota = canSeeLeaves ? getLeaveQuotaConfig(year) : undefined;
        payload.leaveTypes = canSeeLeaves ? listLeaveTypes(false) : [];
        const rawLeaveRequests = canSeeLeaves ? listLeaveRequests(year) : [];
        const rawLeaveCredits = canSeeLeaves ? listLeaveCredits({year}) : [];
        payload.leaveBalances = canSeeLeaves ? computeEmployeeLeaveBalances(year, scopedEmployees) : [];
        payload.leaveRequests = allowedEmpIds
          ? rawLeaveRequests.filter((lr) => allowedEmpIds.has(lr.employeeId))
          : rawLeaveRequests;
        payload.leaveCredits = allowedEmpIds
          ? rawLeaveCredits.filter((lc) => allowedEmpIds.has(lc.employeeId))
          : rawLeaveCredits;
      }

      if (want('increments')) {
        const rawIncrements = canSeeIncrements ? listIncrements() : [];
        payload.increments = allowedEmpIds
          ? rawIncrements.filter((inc) => allowedEmpIds.has(inc.employeeId))
          : rawIncrements;
      }

      if (want('settlements')) {
        const rawSettlements = canSeeSettlements ? listSettlements() : [];
        payload.settlements = allowedEmpIds
          ? rawSettlements.filter((s) => allowedEmpIds.has(s.employeeId))
          : rawSettlements;
      }

      if (want('compliance')) {
        const rawRecurringItems = canSeePayrollOrReports ? listRecurringItems() : [];
        const rawSalaryArrears = canSeePayrollOrReports ? listSalaryArrears() : [];
        const rawPfLedger = canSeePfLedger ? listPfLedger() : [];
        payload.recurringItems = allowedEmpIds
          ? rawRecurringItems.filter((ri) => allowedEmpIds.has(ri.employeeId))
          : rawRecurringItems;
        payload.salaryArrears = allowedEmpIds
          ? rawSalaryArrears.filter((sa) => allowedEmpIds.has(sa.employeeId))
          : rawSalaryArrears;
        payload.pfLedger = allowedEmpIds
          ? rawPfLedger.filter((pf) => allowedEmpIds.has(pf.employeeId))
          : rawPfLedger;
        payload.tdsChallans = canSeePayrollOrReports && !allowedDepts ? listTdsChallans() : [];
      }

      if (want('audit')) {
        const auditLogAccess = getBootstrapAuditLogAccess(req.authUser, allowedDepts);
        payload.auditLogs =
          auditLogAccess === 'all'
            ? db
                .prepare('SELECT id, monthKey, action, details, createdAt FROM audit_logs ORDER BY id DESC LIMIT ?')
                .all(LOG_DISPLAY_LIMITS.bootstrapAuditLogs)
            : auditLogAccess === 'general'
              ? db
                  .prepare(
                    `SELECT id, monthKey, action, details, createdAt
                     FROM audit_logs
                     WHERE action NOT LIKE 'USER_%' AND action NOT LIKE 'ROLE_%' AND action NOT LIKE 'AUTH_%' AND action NOT LIKE 'SESSION_%'
                     ORDER BY id DESC LIMIT ?`
                  )
                  .all(LOG_DISPLAY_LIMITS.bootstrapAuditLogs)
              : [];
      }

      res.json(payload);
    } catch (err) {
      console.error('Bootstrap error:', err);
      res.status(500).json({error: msg('ডাটা লোড করতে সমস্যা হয়েছে।', 'Failed to load application data.')});
    }
  });
}
