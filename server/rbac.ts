import type {NextFunction, Response} from 'express';
import type {AuthenticatedRequest} from './auth.ts';
import {
  hasModulePermission,
  type AuthUser,
  type PermissionModule,
} from '../src/shared/payrollEngine.ts';

export type RoutePermissionCheck = {module: PermissionModule; level: 'view' | 'manage'};
export type MessageFn = (bn: string, en: string) => string;

export function isDepartmentScopeCovered(
  actorAllowedDepartments: Set<string> | null,
  targetAllowedDepartments: string[]
): boolean {
  if (!actorAllowedDepartments) return true;
  if (actorAllowedDepartments.size === 0) return false;
  if (targetAllowedDepartments.length === 0) return false;
  return targetAllowedDepartments.every((dept) => {
    const normalized = dept.trim().toLowerCase();
    return Boolean(normalized) && actorAllowedDepartments.has(normalized);
  });
}

export function getBootstrapAuditLogAccess(
  user: AuthUser | undefined,
  allowedDepts: Set<string> | null
): 'all' | 'general' | 'none' {
  if (!user) return 'none';
  if (user.role === 'admin') return 'all';
  if (allowedDepts) return 'none';
  const perms = user.permissions;
  if (hasModulePermission(perms, 'users_security', 'manage')) return 'all';
  if (
    hasModulePermission(perms, 'system', 'manage') ||
    hasModulePermission(perms, 'reports', 'view') ||
    hasModulePermission(perms, 'payroll', 'manage')
  ) {
    return 'general';
  }
  return 'none';
}

// Centralized Dynamic Module-Based RBAC matrix for all /api/* routes
export function getRequiredChecksForRoute(
  method: string,
  reqPath: string
): RoutePermissionCheck[] {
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

  if (p === '/settings/language' && m === 'PUT') {
    return [{module: 'system', level: 'manage'}];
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

  if ((p === '/disbursements' || p === '/disbursements/paged') && m === 'GET') {
    return [
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/disbursements/batch' && m === 'PUT') {
    return [{module: 'payroll', level: 'manage'}];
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
  if (
    (p === '/leave-types' ||
      p.startsWith('/leave-types/') ||
      p === '/leave-credits' ||
      p.startsWith('/leave-credits/')) &&
    m === 'GET'
  ) {
    return [
      {module: 'leaves', level: 'view'},
      {module: 'employees', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (
    p === '/leave-types' ||
    p.startsWith('/leave-types/') ||
    p === '/leave-credits' ||
    p.startsWith('/leave-credits/')
  ) {
    return [{module: 'leaves', level: 'manage'}];
  }
  if (
    (p === '/recurring-items' ||
      p.startsWith('/recurring-items/') ||
      p === '/arrears' ||
      p.startsWith('/arrears/')) &&
    m === 'GET'
  ) {
    return [
      {module: 'payroll', level: 'view'},
      {module: 'employees', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if ((p === '/pf-ledger' || p.startsWith('/pf-ledger/')) && m === 'GET') {
    return [
      {module: 'payroll', level: 'view'},
      {module: 'settlements', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (
    p === '/recurring-items' ||
    p.startsWith('/recurring-items/') ||
    p === '/arrears' ||
    p.startsWith('/arrears/') ||
    p === '/pf-ledger' ||
    p.startsWith('/pf-ledger/')
  ) {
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

  if ((p === '/employees' || p === '/employees/paged') && m === 'GET') {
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
  if (
    (p === '/employee-documents' || /^\/employee-documents\/\d+\/download$/.test(p)) &&
    m === 'GET'
  ) {
    return [{module: 'employees', level: 'view'}];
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

  if (p === '/roster/paged' && m === 'GET') {
    return [
      {module: 'attendance', level: 'view'},
      {module: 'overtime', level: 'view'},
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/roster' || p.startsWith('/roster/')) {
    return [{module: 'attendance', level: 'manage'}];
  }

  if (p === '/attendance/paged' && m === 'GET') {
    return [
      {module: 'attendance', level: 'view'},
      {module: 'overtime', level: 'view'},
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/salary/paged' && m === 'GET') {
    return [
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/ot/paged' && m === 'GET') {
    return [
      {module: 'overtime', level: 'view'},
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p === '/bonus/paged' && m === 'GET') {
    return [
      {module: 'bonus', level: 'view'},
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }
  if (p.startsWith('/payslip/') && m === 'GET') {
    return [
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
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
  if (p === '/dashboard/summary' && m === 'GET') {
    return [
      {module: 'dashboard', level: 'view'},
      {module: 'attendance', level: 'view'},
      {module: 'payroll', level: 'view'},
      {module: 'reports', level: 'view'},
    ];
  }

  return [{module: 'system', level: 'manage'}];
}

export function createRbacMiddleware(msg: MessageFn) {
  return function rbacMiddleware(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void {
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
  };
}
