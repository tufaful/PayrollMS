import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type {NextFunction, Request, Response} from 'express';
import {
  hasModulePermission,
  type AuthUser,
  type Employee,
} from '../src/shared/payrollEngine.ts';

const SAFE_RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const COMPRESSIBLE_CT_RE =
  /^(application\/(json|javascript|xml)|text\/(plain|html|css|javascript|csv)|image\/svg\+xml)\b/i;

export function sanitizeImageDataUrl(val: unknown, maxLen = 2_500_000): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > maxLen) return '';
  return SAFE_RASTER_DATA_URL_RE.test(trimmed) ? trimmed : '';
}

export function isValidMonthKey(val: string): boolean {
  const m = /^(\d{4})-(\d{2})$/.exec(val);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  return year >= 2000 && year <= 2100 && month >= 1 && month <= 12;
}

export function sanitizeString(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function isValidUsername(username: string): boolean {
  return /^[a-zA-Z0-9_.-]{3,40}$/.test(username);
}

export function normalizeRoleSlug(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

export interface EmployeeVisibility {
  canSeePii: boolean;
  canSeeSalary: boolean;
}

export function getEmployeeVisibilityForUser(user: AuthUser | undefined): EmployeeVisibility {
  const isAdmin = user?.role === 'admin';
  const perms = user?.permissions;
  const canSeePii =
    isAdmin ||
    hasModulePermission(perms, 'employees', 'view') ||
    hasModulePermission(perms, 'payroll', 'view') ||
    hasModulePermission(perms, 'reports', 'view');
  const canSeeSalary =
    canSeePii ||
    hasModulePermission(perms, 'overtime', 'view') ||
    hasModulePermission(perms, 'bonus', 'view') ||
    hasModulePermission(perms, 'loans', 'view') ||
    hasModulePermission(perms, 'increments', 'view') ||
    hasModulePermission(perms, 'settlements', 'view');
  return {canSeePii, canSeeSalary};
}

export function redactEmployeeByPermissions(
  e: Employee,
  visibility: EmployeeVisibility
): Employee {
  if (visibility.canSeePii && visibility.canSeeSalary) return e;
  let next: Employee = e;
  if (!visibility.canSeePii) {
    next = {
      ...next,
      guardianName: '',
      mobile: '',
      email: '',
      nidNumber: '',
      passportOrBirthNo: '',
      tinNumber: '',
      taxZone: '',
      pfMemberId: '',
      presentAddress: '',
      permanentAddress: '',
      bankInfo: '',
      bankName: '',
      branchName: '',
      accountHolderName: '',
      accountNumber: '',
      routingNumber: '',
      dob: '',
      bloodGroup: '',
      maritalStatus: undefined,
      education: '',
      experienceDetails: '',
      emergencyContactName: '',
      emergencyContactMobile: '',
      emergencyContactRelation: '',
      nomineeName: '',
      nomineeRelation: '',
      nomineeMobile: '',
      nomineeNid: '',
    };
  }
  if (!visibility.canSeeSalary) {
    next = {
      ...next,
      salaryGradeId: null,
      basicSalary: 0,
      houseRent: 0,
      medicalAllowance: 0,
      transportAllowance: 0,
      otherAllowance: 0,
      attendanceBonusAmount: null,
      monthlyTaxOverride: null,
    };
  }
  return next;
}

export function createGzipMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (
      req.method === 'HEAD' ||
      !/\bgzip\b/i.test(acceptEncoding) ||
      req.path === '/api/backup/db' ||
      req.path.endsWith('/download')
    ) {
      next();
      return;
    }
    const origSend = res.send.bind(res);
    res.send = (body?: unknown): Response => {
      if (res.headersSent || res.getHeader('Content-Encoding')) {
        return origSend(body);
      }
      const contentType = String(res.getHeader('Content-Type') || '');
      const isCandidate = contentType
        ? COMPRESSIBLE_CT_RE.test(contentType)
        : typeof body === 'string';
      if (!isCandidate) {
        return origSend(body);
      }
      const buf = Buffer.isBuffer(body)
        ? body
        : typeof body === 'string'
          ? Buffer.from(body, 'utf8')
          : null;
      if (!buf || buf.length < 1024) {
        return origSend(body);
      }
      zlib.gzip(buf, {level: 6}, (err, compressed) => {
        if (res.destroyed || res.writableEnded || res.headersSent) {
          return;
        }
        if (!err && compressed && compressed.length < buf.length) {
          if (!contentType && typeof body === 'string') {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
          }
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Length', String(compressed.length));
          origSend(compressed);
          return;
        }
        origSend(body);
      });
      return res;
    };
    next();
  };
}

/**
 * Throttles periodic maintenance sweeps triggered from read routes so
 * background polling does not perform redundant database writes.
 */
export function createDailyThrottledRunner(fn: () => void, minIntervalMs = 60_000): () => void {
  let lastRunMs = 0;
  let lastDateKey = '';
  return () => {
    const nowMs = Date.now();
    const todayKey = new Date(nowMs).toISOString().slice(0, 10);
    if (todayKey === lastDateKey && nowMs - lastRunMs < minIntervalMs) {
      return;
    }
    lastRunMs = nowMs;
    lastDateKey = todayKey;
    fn();
  };
}

export function hashForReplayKey(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}
