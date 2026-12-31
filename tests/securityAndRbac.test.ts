import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {describe, it} from 'node:test';
import zlib from 'node:zlib';
import type {Request, Response} from 'express';
import {
  createGzipMiddleware,
  getEmployeeVisibilityForUser,
  isValidMonthKey,
  isValidUsername,
  normalizeRoleSlug,
  redactEmployeeByPermissions,
  sanitizeImageDataUrl,
} from '../server/httpHelpers.ts';
import {createRbacMiddleware, getRequiredChecksForRoute} from '../server/rbac.ts';
import {
  clearAuthFailures,
  isAuthRateLimited,
  recordAuthFailure,
  securityHeadersMiddleware,
} from '../server/security.ts';
import {
  EMPTY_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  type AuthUser,
  type Employee,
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
    assert.equal(run(employeesViewer, 'GET', '/employee-documents/5/download').nextCalled, true);
    assert.equal(run(employeesViewer, 'DELETE', '/employee-documents/5').status, 403);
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
