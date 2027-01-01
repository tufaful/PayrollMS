import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {describe, it} from 'node:test';
import zlib from 'node:zlib';
import type {Request, Response} from 'express';
import {
  createGzipMiddleware,
  getEmployeeVisibilityForUser,
  isCookieCsrfOriginAllowed,
  isValidMonthKey,
  isValidUsername,
  isValidYmdDate,
  normalizeRoleSlug,
  parseValidYear,
  redactEmployeeByPermissions,
  sanitizeImageDataUrl,
  toSafeClientError,
  validateDisbursementPaidAmount,
  validateLoanStatusTransition,
  validateRecurringMonthWindow,
  validateSettlementAmounts,
} from '../server/httpHelpers.ts';
import {
  createRbacMiddleware,
  getBootstrapAuditLogAccess,
  getRequiredChecksForRoute,
  isDepartmentScopeCovered,
} from '../server/rbac.ts';
import {
  clearAuthFailures,
  isAuthRateLimited,
  recordAuthFailure,
  securityHeadersMiddleware,
} from '../server/security.ts';
import {buildSessionCookieHeader, isSecureCookieRequest} from '../server/auth.ts';
import {findDisallowedAdjustmentModification} from '../server/routes/payrollMonth.ts';
import {resolveEmployeeForHistoricalMonth} from '../server/routes/reports.ts';
import {
  EMPTY_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  type AuthUser,
  type Employee,
  type EmployeeIncrementRecord,
  type MonthlyAdjustment,
} from '../src/shared/payrollEngine.ts';

function makeUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 2,
    username: 'staff_user',
    displayName: 'Staff User',
    role: 'custom',
    roleNameEn: 'Custom',
    roleNameBn: 'কাস্টম',
    permissions: {...EMPTY_PERMISSIONS},
    allowedDepartments: [],
    mustChangePassword: false,
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

function makeEmployee(): Employee {
  return {
    id: 1,
    employeeId: 'EMP-100',
    name: 'Karim Mia',
    guardianName: 'Rahim Mia',
    mobile: '01711111111',
    nidNumber: '1990123456789',
    presentAddress: 'Mirpur, Dhaka',
    permanentAddress: 'Bogura',
    staffCategory: 'worker',
    salaryGradeId: 2,
    department: 'Sewing',
    designation: 'Operator',
    section: 'Line 1',
    joiningDate: '2024-01-01',
    basicSalary: 12000,
    houseRent: 6000,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 800,
    bankInfo: 'DBBL - 1234567890',
    accountNumber: '1234567890',
    status: 'Active',
  };
}

describe('security headers & auth rate limiter', () => {
  it('sets baseline security headers including CSP in dev and full CSP in production', () => {
    const prevEnv = process.env.NODE_ENV;
    try {
      const headers = new Map<string, string>();
      const res = {
        setHeader: (k: string, v: string) => {
          headers.set(k.toLowerCase(), v);
        },
      } as unknown as Response;

      process.env.NODE_ENV = 'development';
      let called = false;
      securityHeadersMiddleware({} as Request, res, () => {
        called = true;
      });
      assert.equal(called, true);
      assert.equal(headers.get('x-content-type-options'), 'nosniff');
      assert.equal(headers.get('referrer-policy'), 'same-origin');
      assert.match(headers.get('content-security-policy') || '', /object-src 'none'/);

      headers.clear();
      process.env.NODE_ENV = 'production';
      securityHeadersMiddleware({} as Request, res, () => {});
      const prodCsp = headers.get('content-security-policy') || '';
      assert.match(prodCsp, /default-src 'self'/);
      assert.match(prodCsp, /frame-src 'self' blob:/);
      assert.match(prodCsp, /object-src 'none'/);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('rate-limits after 20 failures within window and resets after clear or expiry', () => {
    const ip = 'test-ip-rate-limit';
    const t0 = 1_000_000;
    clearAuthFailures(ip);

    for (let i = 0; i < 19; i++) {
      recordAuthFailure(ip, t0);
    }
    assert.equal(isAuthRateLimited(ip, t0).limited, false);

    recordAuthFailure(ip, t0);
    const limited = isAuthRateLimited(ip, t0 + 1000);
    assert.equal(limited.limited, true);
    assert.ok(limited.remainingMins >= 1);

    // Expires after 15 minutes
    assert.equal(isAuthRateLimited(ip, t0 + 15 * 60 * 1000 + 1).limited, false);

    // Manual clear works immediately
    for (let i = 0; i < 20; i++) recordAuthFailure(ip, t0);
    assert.equal(isAuthRateLimited(ip, t0).limited, true);
    clearAuthFailures(ip);
    assert.equal(isAuthRateLimited(ip, t0).limited, false);
  });

  it('builds adaptive session cookies for plain HTTP LAN and HTTPS proxy origins', () => {
    const httpReq = {secure: false, headers: {}} as unknown as Request;
    const httpsProxyReq = {
      secure: false,
      headers: {'x-forwarded-proto': 'https, http'},
    } as unknown as Request;
    const tlsReq = {secure: true, headers: {}} as unknown as Request;

    assert.equal(isSecureCookieRequest(httpReq), false);
    assert.equal(isSecureCookieRequest(httpsProxyReq), true);
    assert.equal(isSecureCookieRequest(tlsReq), true);

    const lanCookie = buildSessionCookieHeader('tok1', false, 3600);
    assert.match(lanCookie, /HttpOnly; SameSite=Lax; Max-Age=3600$/);
    assert.doesNotMatch(lanCookie, /\bSecure\b/);

    const secureCookie = buildSessionCookieHeader('tok1', true, 3600);
    assert.match(secureCookie, /HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=3600$/);
  });
});

describe('RBAC route matrix & middleware', () => {
  it('restricts employee document listing and download strictly to employees:view', () => {
    assert.deepEqual(getRequiredChecksForRoute('GET', '/employee-documents'), [
      {module: 'employees', level: 'view'},
    ]);
    assert.deepEqual(getRequiredChecksForRoute('GET', '/employee-documents/42/download'), [
      {module: 'employees', level: 'view'},
    ]);
    assert.deepEqual(getRequiredChecksForRoute('POST', '/employee-documents'), [
      {module: 'employees', level: 'manage'},
    ]);
  });

  it('denies unknown routes by default unless user has system:manage', () => {
    assert.deepEqual(getRequiredChecksForRoute('POST', '/some-new-admin-route'), [
      {module: 'system', level: 'manage'},
    ]);
  });

  it('restricts salary disbursement batch updates strictly to payroll:manage', () => {
    assert.deepEqual(getRequiredChecksForRoute('PUT', '/disbursements/batch'), [
      {module: 'payroll', level: 'manage'},
    ]);
  });

  it('enforces 401/403 and allows admin or permitted role through middleware', () => {
    const rbac = createRbacMiddleware((_bn, en) => en);

    const run = (user: AuthUser | undefined, method: string, path: string) => {
      let status = 200;
      let nextCalled = false;
      const req = {authUser: user, method, path} as Parameters<typeof rbac>[0];
      const res = {
        status(code: number) {
          status = code;
          return this;
        },
        json: () => res,
      } as unknown as Response;
      rbac(req, res, () => {
        nextCalled = true;
      });
      return {status, nextCalled};
    };

    assert.equal(run(undefined, 'GET', '/employees').status, 401);
    assert.equal(
      run(makeUser({role: 'admin', permissions: {...FULL_ADMIN_PERMISSIONS}}), 'DELETE', '/backup')
        .nextCalled,
      true
    );

    const reportsOnly = makeUser({
      permissions: {...EMPTY_PERMISSIONS, reports: 'view'},
    });
    assert.equal(run(reportsOnly, 'GET', '/employee-documents/5/download').status, 403);
    assert.equal(run(reportsOnly, 'GET', '/reports/attendance').nextCalled, true);

    const employeesViewer = makeUser({
      permissions: {...EMPTY_PERMISSIONS, employees: 'view'},
    });
    assert.equal(run(undefined, 'GET', '/employees/paged').status, 401);
    assert.equal(run(employeesViewer, 'GET', '/employees/paged').nextCalled, true);
    assert.equal(run(employeesViewer, 'GET', '/roster/paged').status, 403);
    assert.equal(run(employeesViewer, 'GET', '/attendance/paged').status, 403);
    const attendanceViewer = makeUser({
      permissions: {...EMPTY_PERMISSIONS, attendance: 'view'},
    });
    assert.equal(run(undefined, 'GET', '/roster/paged').status, 401);
    assert.equal(run(undefined, 'GET', '/attendance/paged').status, 401);
    assert.equal(run(undefined, 'GET', '/salary/paged').status, 401);
    assert.equal(run(attendanceViewer, 'GET', '/roster/paged').nextCalled, true);
    assert.equal(run(attendanceViewer, 'GET', '/attendance/paged').nextCalled, true);
    assert.equal(run(attendanceViewer, 'GET', '/salary/paged').status, 403);
    assert.equal(run(attendanceViewer, 'PUT', '/roster/bulk').status, 403);
    const payrollViewer = makeUser({
      permissions: {...EMPTY_PERMISSIONS, payroll: 'view'},
    });
    assert.equal(run(payrollViewer, 'GET', '/salary/paged').nextCalled, true);
    assert.equal(run(reportsOnly, 'GET', '/salary/paged').nextCalled, true);
    assert.equal(run(employeesViewer, 'GET', '/employee-documents/5/download').nextCalled, true);
    assert.equal(run(employeesViewer, 'DELETE', '/employee-documents/5').status, 403);
  });

  it('prevents department-restricted managers from escalating to all or foreign departments', () => {
    const scope = new Set(['sewing', 'finishing']);
    assert.equal(isDepartmentScopeCovered(null, []), true);
    assert.equal(isDepartmentScopeCovered(null, ['Cutting']), true);
    assert.equal(isDepartmentScopeCovered(scope, []), false);
    assert.equal(isDepartmentScopeCovered(scope, ['Sewing']), true);
    assert.equal(isDepartmentScopeCovered(scope, [' sewing ', 'FINISHING']), true);
    assert.equal(isDepartmentScopeCovered(scope, ['Sewing', 'Cutting']), false);
    assert.equal(isDepartmentScopeCovered(scope, ['   ']), false);
    assert.equal(isDepartmentScopeCovered(new Set(), ['Sewing']), false);
  });

  it('gates bootstrap audit log visibility by department scope and role permissions', () => {
    const admin = makeUser({role: 'admin', permissions: {...FULL_ADMIN_PERMISSIONS}});
    const secManager = makeUser({
      permissions: {...EMPTY_PERMISSIONS, users_security: 'manage'},
    });
    const hrManager = makeUser({
      permissions: {...EMPTY_PERMISSIONS, reports: 'view'},
    });
    const payrollManager = makeUser({
      permissions: {...EMPTY_PERMISSIONS, payroll: 'manage'},
    });
    const attendanceOnly = makeUser({
      permissions: {...EMPTY_PERMISSIONS, attendance: 'view'},
    });

    assert.equal(getBootstrapAuditLogAccess(undefined, null), 'none');
    assert.equal(getBootstrapAuditLogAccess(admin, null), 'all');
    assert.equal(getBootstrapAuditLogAccess(secManager, null), 'all');
    assert.equal(getBootstrapAuditLogAccess(secManager, new Set(['sewing'])), 'none');
    assert.equal(getBootstrapAuditLogAccess(hrManager, null), 'general');
    assert.equal(getBootstrapAuditLogAccess(hrManager, new Set(['sewing'])), 'none');
    assert.equal(getBootstrapAuditLogAccess(payrollManager, null), 'general');
    assert.equal(getBootstrapAuditLogAccess(attendanceOnly, null), 'none');
  });

  it('restricts GET /pf-ledger and PUT /settings/language appropriately', () => {
    assert.deepEqual(getRequiredChecksForRoute('GET', '/pf-ledger'), [
      {module: 'payroll', level: 'view'},
      {module: 'settlements', level: 'view'},
      {module: 'reports', level: 'view'},
    ]);
    assert.deepEqual(getRequiredChecksForRoute('PUT', '/settings/language'), [
      {module: 'system', level: 'manage'},
    ]);
  });

  it('rejects unauthorized OT or bonus field mutations while allowing unchanged echoed values', () => {
    const existing: MonthlyAdjustment = {
      monthKey: '2026-12',
      employeeId: 'EMP-100',
      extraRegularOtHours: 4,
      extraHolidayOtHours: 2,
      attendanceBonus: 1000,
      attendanceBonusOverride: 1000,
      festivalBonus: 2000,
      productionBonus: 0,
      nightAllowance: 0,
      otherBonus: 0,
      otherDeduction: 150,
      deductionNote: 'Uniform',
      updatedAt: '',
    };

    // OT-only manager echoing existing bonus fields while changing OT -> allowed
    assert.equal(
      findDisallowedAdjustmentModification({
        canManageOt: true,
        canManageBonus: false,
        existing,
        incoming: {
          extraRegularOtHours: 8,
          extraHolidayOtHours: 2,
          attendanceBonus: 1000,
          attendanceBonusOverride: 1000,
          festivalBonus: 2000,
          productionBonus: 0,
          nightAllowance: 0,
          otherBonus: 0,
          otherDeduction: 150,
          deductionNote: 'Uniform',
        },
      }),
      null
    );

    // OT-only manager trying to modify festivalBonus -> blocked ('bonus')
    assert.equal(
      findDisallowedAdjustmentModification({
        canManageOt: true,
        canManageBonus: false,
        existing,
        incoming: {
          extraRegularOtHours: 8,
          festivalBonus: 2500,
        },
      }),
      'bonus'
    );

    // Bonus-only manager trying to modify OT hours -> blocked ('overtime')
    assert.equal(
      findDisallowedAdjustmentModification({
        canManageOt: false,
        canManageBonus: true,
        existing,
        incoming: {
          extraRegularOtHours: 10,
          festivalBonus: 3000,
        },
      }),
      'overtime'
    );

    // Bonus-only manager echoing existing OT hours while modifying bonus -> allowed
    assert.equal(
      findDisallowedAdjustmentModification({
        canManageOt: false,
        canManageBonus: true,
        existing,
        incoming: {
          extraRegularOtHours: 4,
          extraHolidayOtHours: 2,
          festivalBonus: 3000,
        },
      }),
      null
    );
  });

  it('reconstructs historical employees and salaries accurately for unlocked report months', () => {
    const emp = makeEmployee();
    emp.joiningDate = '2025-03-10';
    emp.basicSalary = 15000;
    emp.houseRent = 7500;
    const futureInc: EmployeeIncrementRecord = {
      id: 1,
      employeeId: emp.employeeId,
      changeType: 'increment',
      effectiveDate: '2025-06-01',
      prevBasic: 12000,
      newBasic: 15000,
      prevHouseRent: 6000,
      newHouseRent: 7500,
      prevMedical: 750,
      newMedical: 750,
      prevTransport: 450,
      newTransport: 450,
      prevOtherAllowance: 800,
      newOtherAllowance: 800,
      prevGross: 20000,
      newGross: 24500,
      prevDesignation: 'Operator',
      newDesignation: 'Operator',
      prevDepartment: 'Sewing',
      newDepartment: 'Sewing',
      prevSalaryGradeId: 2,
      newSalaryGradeId: 2,
      reason: 'Annual increment',
      appliedToProfile: true,
      status: 'applied',
      appliedAt: '2025-06-01T00:00:00.000Z',
      revertedAt: '',
      recordedBy: 'admin',
      createdAt: '2025-06-01T00:00:00.000Z',
    };

    // Before joining date -> excluded
    assert.equal(resolveEmployeeForHistoricalMonth(emp, '2025-02', [futureInc]), null);
    // Before increment -> uses prevBasic/prevHouseRent
    const mayEmp = resolveEmployeeForHistoricalMonth(emp, '2025-05', [futureInc]);
    assert.ok(mayEmp);
    assert.equal(mayEmp.basicSalary, 12000);
    assert.equal(mayEmp.houseRent, 6000);
    // At or after increment -> uses current salary
    const junEmp = resolveEmployeeForHistoricalMonth(emp, '2025-06', [futureInc]);
    assert.ok(junEmp);
    assert.equal(junEmp.basicSalary, 15000);
    // Inactive employee included only up to finalized settlement month
    const inactiveEmp: Employee = {...emp, status: 'Inactive'};
    assert.equal(resolveEmployeeForHistoricalMonth(inactiveEmp, '2025-05', [], null), null);
    assert.ok(resolveEmployeeForHistoricalMonth(inactiveEmp, '2025-05', [], '2025-05'));
    assert.equal(resolveEmployeeForHistoricalMonth(inactiveEmp, '2025-06', [], '2025-05'), null);
  });
});

describe('httpHelpers validation, redaction & async gzip', () => {
  it('blocks SVG and javascript data URLs while permitting valid raster images', () => {
    assert.equal(sanitizeImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='), '');
    assert.equal(sanitizeImageDataUrl('javascript:alert(1)'), '');
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    assert.equal(sanitizeImageDataUrl(png), png);
  });

  it('validates month keys, usernames, and role slugs cleanly', () => {
    assert.equal(isValidMonthKey('2025-04'), true);
    assert.equal(isValidMonthKey('2025-13'), false);
    assert.equal(isValidMonthKey('1999-01'), false);
    assert.equal(isValidUsername('hr_manager.01'), true);
    assert.equal(isValidUsername('ab'), false);
    assert.equal(isValidUsername('bad user!'), false);
    assert.equal(normalizeRoleSlug('  HR Manager!! '), 'hr_manager');
  });

  it('redacts PII and salary fields according to user module permissions', () => {
    const emp = makeEmployee();
    const attendanceOnly = makeUser({
      permissions: {...EMPTY_PERMISSIONS, attendance: 'view'},
    });
    const vis = getEmployeeVisibilityForUser(attendanceOnly);
    assert.deepEqual(vis, {canSeePii: false, canSeeSalary: false});
    const redacted = redactEmployeeByPermissions(emp, vis);
    assert.equal(redacted.nidNumber, '');
    assert.equal(redacted.accountNumber, '');
    assert.equal(redacted.basicSalary, 0);
    assert.equal(redacted.name, 'Karim Mia');
  });

  it('compresses large JSON responses asynchronously with gzip and skips downloads', async () => {
    const mw = createGzipMiddleware();
    const payload = JSON.stringify({data: 'A'.repeat(2500)});

    const compressedBody = await new Promise<Buffer>((resolve, reject) => {
      const headers: Record<string, string> = {'content-type': 'application/json; charset=utf-8'};
      const req = {
        method: 'GET',
        path: '/api/bootstrap',
        headers: {'accept-encoding': 'gzip'},
      } as unknown as Request;
      const res = Object.assign(new EventEmitter(), {
        headersSent: false,
        writableEnded: false,
        destroyed: false,
        getHeader: (k: string) => headers[k.toLowerCase()],
        setHeader: (k: string, v: string) => {
          headers[k.toLowerCase()] = v;
        },
        send(body: unknown) {
          if (headers['content-encoding'] !== 'gzip' || !Buffer.isBuffer(body)) {
            reject(new Error('Expected gzipped Buffer response'));
            return this;
          }
          resolve(body);
          return this;
        },
      }) as unknown as Response;

      mw(req, res, () => {
        res.send(payload);
      });
    });

    assert.equal(zlib.gunzipSync(compressedBody).toString('utf8'), payload);
    assert.ok(compressedBody.length < payload.length);

    // Should skip gzip for binary download routes
    let skipped = false;
    const dlReq = {
      method: 'GET',
      path: '/api/employee-documents/1/download',
      headers: {'accept-encoding': 'gzip'},
    } as unknown as Request;
    const dlRes = {
      headersSent: false,
      getHeader: () => 'application/pdf',
      setHeader: () => {
        throw new Error('Should not set gzip headers on download');
      },
      send: () => {
        skipped = true;
      },
    } as unknown as Response;
    mw(dlReq, dlRes, () => {
      dlRes.send('raw');
    });
    assert.equal(skipped, true);
  });
});

describe('financial amount server-side validation', () => {
  it('validates ISO payment dates including calendar bounds', () => {
    assert.equal(isValidYmdDate('2026-02-28'), true);
    assert.equal(isValidYmdDate('2024-02-29'), true);
    assert.equal(isValidYmdDate('2026-02-29'), false);
    assert.equal(isValidYmdDate('2026-13-01'), false);
    assert.equal(isValidYmdDate('2026/02/01'), false);
  });

  it('allows partial/full disbursement payments and blocks overpayment or invalid amounts', () => {
    assert.deepEqual(validateDisbursementPaidAmount(5000, 12500.5), {
      ok: true,
      paidAmount: 5000,
    });
    assert.deepEqual(validateDisbursementPaidAmount(12500.5, 12500.5), {
      ok: true,
      paidAmount: 12500.5,
    });
    // Tiny rounding tolerance clamps strictly to authoritative netSalary
    assert.deepEqual(validateDisbursementPaidAmount(12500.509, 12500.5), {
      ok: true,
      paidAmount: 12500.5,
    });
    assert.equal(validateDisbursementPaidAmount(12501, 12500.5).ok, false);
    assert.deepEqual(validateDisbursementPaidAmount(12501, 12500.5), {
      ok: false,
      reason: 'exceeds_net',
      maxNet: 12500.5,
      paid: 12501,
    });
    assert.deepEqual(validateDisbursementPaidAmount(0, 10000), {ok: false, reason: 'invalid'});
    assert.deepEqual(validateDisbursementPaidAmount(-500, 10000), {ok: false, reason: 'invalid'});
    assert.deepEqual(validateDisbursementPaidAmount(Number.NaN, 10000), {ok: false, reason: 'invalid'});
    assert.deepEqual(validateDisbursementPaidAmount(500, undefined), {
      ok: false,
      reason: 'no_payable',
    });
    assert.deepEqual(validateDisbursementPaidAmount(500, 0), {ok: false, reason: 'no_payable'});
  });

  it('recomputes proRataBasic/totals and caps settlement fields against authoritative balances', () => {
    const baseInput = {
      workedDaysInMonth: 15,
      payableDaysInMonth: 30,
      proRataGross: 10000,
      overtimeAmount: 1200,
      bonusAmount: 500,
      leaveEncashmentDays: 5,
      leaveEncashmentDivisor: 30 as const,
      leaveEncashmentAmount: 2000,
      serviceBenefitAmount: 12000,
      otherAddition: 300,
      pfPayoutAmount: 4000,
      attendanceDeduction: 500,
      loanRecoveryAmount: 2500,
      taxDeduction: 200,
      otherDeduction: 100,
    };
    const baseContext = {
      basicSalary: 12000,
      fullMonthlyGross: 20000,
      totalCalendarDays: 31,
      outstandingLoanBalance: 3000,
      pfTotalBalance: 5000,
    };

    const result = validateSettlementAmounts(baseInput, baseContext);
    assert.equal(result.proRataBasic, 6000);
    assert.equal(result.grossSettlement, 30000);
    assert.equal(result.totalDeduction, 3300);
    assert.equal(result.netPayable, 26700);

    // Rejects pro-rata gross above full monthly gross
    assert.throws(
      () => validateSettlementAmounts({...baseInput, proRataGross: 25000}, baseContext),
      /Pro-rata Salary/
    );
    // Rejects PF payout above PF balance
    assert.throws(
      () => validateSettlementAmounts({...baseInput, pfPayoutAmount: 5001}, baseContext),
      /PF Payout/
    );
    // Rejects loan recovery above outstanding balance
    assert.throws(
      () => validateSettlementAmounts({...baseInput, loanRecoveryAmount: 3500}, baseContext),
      /Loan Recovery/
    );
    // Rejects leave encashment exceeding days * daily rate
    assert.throws(
      () => validateSettlementAmounts({...baseInput, leaveEncashmentAmount: 2500}, baseContext),
      /Leave Encashment/
    );
    // Rejects leave encashment with zero days and non-zero payout
    assert.throws(
      () =>
        validateSettlementAmounts(
          {...baseInput, leaveEncashmentDays: 0, leaveEncashmentAmount: 500},
          baseContext
        ),
      /Leave Encashment/
    );
    // Rejects out-of-range worked/payable days
    assert.throws(
      () => validateSettlementAmounts({...baseInput, payableDaysInMonth: 0}, baseContext),
      /Payable days/
    );
    assert.throws(
      () => validateSettlementAmounts({...baseInput, workedDaysInMonth: 45}, baseContext),
      /Worked days/
    );
    // Rejects attendance deduction exceeding full monthly gross
    assert.throws(
      () => validateSettlementAmounts({...baseInput, attendanceDeduction: 25000}, baseContext),
      /Attendance Deduction/
    );
    // Accepts minor rounding difference on leave encashment and clamps cleanly
    const roundedLeave = validateSettlementAmounts(
      {...baseInput, leaveEncashmentDays: 3, leaveEncashmentAmount: 1000},
      {...baseContext, basicSalary: 10000}
    );
    assert.equal(roundedLeave.leaveEncashmentAmount, 999.99);
  });

  it('validates recurring item month windows and percentage bounds', () => {
    assert.deepEqual(validateRecurringMonthWindow('2026-01', '2026-06', 'fixed', 500), {
      ok: true,
      startMonthKey: '2026-01',
      endMonthKey: '2026-06',
    });
    assert.equal(validateRecurringMonthWindow('2026-06', '2026-01', 'fixed', 500).ok, false);
    assert.equal(validateRecurringMonthWindow('2026-13', null, 'fixed', 500).ok, false);
    assert.equal(validateRecurringMonthWindow('2026-01', '2026-00', 'fixed', 500).ok, false);
    assert.equal(validateRecurringMonthWindow('2026-01', null, 'percent_basic', 120).ok, false);
    assert.equal(validateRecurringMonthWindow('2026-01', null, 'percent_basic', 15).ok, true);
    assert.equal(validateRecurringMonthWindow('2026-01', null, 'fixed', 0).ok, false);
  });

  it('enforces safe loan status transitions and blocks invalid term edits', () => {
    // Allow pausing or cancelling an active loan
    assert.deepEqual(
      validateLoanStatusTransition({
        currentStatus: 'active',
        requestedStatus: 'paused',
        paidAmount: 2000,
        principalAmount: 10000,
        modifyingTerms: false,
      }),
      {ok: true, nextStatus: 'paused'}
    );
    assert.deepEqual(
      validateLoanStatusTransition({
        currentStatus: 'active',
        requestedStatus: 'cancelled',
        paidAmount: 0,
        principalAmount: 10000,
        modifyingTerms: false,
      }),
      {ok: true, nextStatus: 'cancelled'}
    );
    // Reject manual paid status while balance remains
    assert.equal(
      validateLoanStatusTransition({
        currentStatus: 'active',
        requestedStatus: 'paid',
        paidAmount: 5000,
        principalAmount: 10000,
        modifyingTerms: false,
      }).ok,
      false
    );
    // Reject reopening a cancelled loan
    assert.equal(
      validateLoanStatusTransition({
        currentStatus: 'cancelled',
        requestedStatus: 'active',
        paidAmount: 0,
        principalAmount: 10000,
        modifyingTerms: false,
      }).ok,
      false
    );
    // Reject modifying terms on paid or cancelled loans
    assert.equal(
      validateLoanStatusTransition({
        currentStatus: 'cancelled',
        requestedStatus: undefined,
        paidAmount: 0,
        principalAmount: 10000,
        modifyingTerms: true,
      }).ok,
      false
    );
    assert.equal(
      validateLoanStatusTransition({
        currentStatus: 'paid',
        requestedStatus: undefined,
        paidAmount: 10000,
        principalAmount: 10000,
        modifyingTerms: true,
      }).ok,
      false
    );
    // Keep fully settled loan status as paid
    assert.deepEqual(
      validateLoanStatusTransition({
        currentStatus: 'active',
        requestedStatus: 'paused',
        paidAmount: 10000,
        principalAmount: 10000,
        modifyingTerms: false,
      }),
      {ok: true, nextStatus: 'paid'}
    );
  });

  it('supports historical employee date bounds and strict year parsing', () => {
    assert.equal(isValidYmdDate('1988-05-14'), false);
    assert.equal(isValidYmdDate('1988-05-14', {minYear: 1900, maxYear: 2100}), true);
    assert.equal(isValidYmdDate('1899-12-31', {minYear: 1900, maxYear: 2100}), false);
    assert.equal(isValidYmdDate('1991-02-29', {minYear: 1900, maxYear: 2100}), false);
    assert.equal(isValidYmdDate('1992-02-29', {minYear: 1900, maxYear: 2100}), true);

    assert.equal(parseValidYear(2026), 2026);
    assert.equal(parseValidYear('2000'), 2000);
    assert.equal(parseValidYear('2100'), 2100);
    assert.equal(parseValidYear('1999'), null);
    assert.equal(parseValidYear('2101'), null);
    assert.equal(parseValidYear('2026.5'), null);
    assert.equal(parseValidYear(''), null);
  });

  it('validates Origin before falling back to X-Requested-With on cookie CSRF checks', () => {
    // Safe methods are always allowed
    assert.equal(isCookieCsrfOriginAllowed({method: 'GET'}), true);
    assert.equal(isCookieCsrfOriginAllowed({method: 'HEAD'}), true);

    // Mismatched Origin is rejected even if X-Requested-With is set
    assert.equal(
      isCookieCsrfOriginAllowed({
        method: 'POST',
        originHeader: 'https://evil.example',
        hostHeader: 'payroll.local',
        requestedWithHeader: 'XMLHttpRequest',
      }),
      false
    );

    // Malformed Origin is rejected even if X-Requested-With is set
    assert.equal(
      isCookieCsrfOriginAllowed({
        method: 'PUT',
        originHeader: 'not-a-url',
        hostHeader: 'payroll.local',
        requestedWithHeader: 'XMLHttpRequest',
      }),
      false
    );

    // Matching Origin against Host or X-Forwarded-Host is allowed
    assert.equal(
      isCookieCsrfOriginAllowed({
        method: 'POST',
        originHeader: 'https://payroll.example.com',
        forwardedHostHeader: 'payroll.example.com, proxy.internal',
        hostHeader: '127.0.0.1:3000',
      }),
      true
    );

    // Absent Origin falls back to non-empty X-Requested-With
    assert.equal(
      isCookieCsrfOriginAllowed({
        method: 'DELETE',
        hostHeader: 'payroll.local',
        requestedWithHeader: 'XMLHttpRequest',
      }),
      true
    );

    // Missing both Origin and X-Requested-With is rejected
    assert.equal(
      isCookieCsrfOriginAllowed({
        method: 'POST',
        hostHeader: 'payroll.local',
      }),
      false
    );
  });

  it('masks internal SQLite, path, and runtime errors while preserving safe validation text', () => {
    const fallback = 'Operation failed.';
    assert.equal(toSafeClientError(new Error('Month (2026-12) is locked.'), fallback), 'Month (2026-12) is locked.');
    assert.equal(toSafeClientError(new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed: users.username'), fallback), fallback);
    assert.equal(toSafeClientError(new Error('ENOENT: no such file or directory, open /app/data/payroll.db'), fallback), fallback);
    assert.equal(toSafeClientError(new TypeError('Cannot read properties of undefined'), fallback), fallback);
    assert.equal(toSafeClientError('non-error value', fallback), fallback);
  });
});

