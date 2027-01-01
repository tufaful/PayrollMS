import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type {NextFunction, Request, Response} from 'express';
import {
  hasModulePermission,
  round2,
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

export function isValidYmdDate(
  val: string,
  options?: {minYear?: number; maxYear?: number}
): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const minYear = options?.minYear ?? 2000;
  const maxYear = options?.maxYear ?? 2100;
  if (year < minYear || year > maxYear || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

export function parseValidYear(val: unknown, minYear = 2000, maxYear = 2100): number | null {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  const num = Number(val);
  if (!Number.isInteger(num) || num < minYear || num > maxYear) return null;
  return num;
}

export function isCookieCsrfOriginAllowed(params: {
  method: string;
  originHeader?: string | string[];
  forwardedHostHeader?: string | string[];
  hostHeader?: string | string[];
  requestedWithHeader?: string | string[];
}): boolean {
  const method = params.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const originRaw = Array.isArray(params.originHeader) ? params.originHeader[0] : params.originHeader;
  if (typeof originRaw === 'string' && originRaw.trim()) {
    try {
      const originHost = new URL(originRaw).host.toLowerCase();
      const rawForwardedHost = params.forwardedHostHeader;
      const forwardedHost = Array.isArray(rawForwardedHost)
        ? rawForwardedHost[0]
        : typeof rawForwardedHost === 'string'
          ? rawForwardedHost.split(',')[0].trim()
          : '';
      const rawHost = Array.isArray(params.hostHeader) ? params.hostHeader[0] : params.hostHeader;
      const expectedHost = (forwardedHost || rawHost || '').toLowerCase();
      return Boolean(expectedHost && originHost === expectedHost);
    } catch {
      return false;
    }
  }
  const xrwRaw = Array.isArray(params.requestedWithHeader)
    ? params.requestedWithHeader[0]
    : params.requestedWithHeader;
  return typeof xrwRaw === 'string' && xrwRaw.trim().length > 0;
}

export function validateDisbursementPaidAmount(
  rawPaidAmount: unknown,
  authoritativeNetSalary: number | undefined
): {ok: true; paidAmount: number} | {ok: false; reason: 'invalid' | 'no_payable' | 'exceeds_net'; maxNet?: number; paid?: number} {
  const parsed = Number(rawPaidAmount);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {ok: false, reason: 'invalid'};
  }
  const paid = round2(parsed);
  if (paid <= 0) {
    return {ok: false, reason: 'invalid'};
  }
  if (authoritativeNetSalary === undefined || !Number.isFinite(authoritativeNetSalary) || authoritativeNetSalary <= 0) {
    return {ok: false, reason: 'no_payable'};
  }
  const maxNet = round2(authoritativeNetSalary);
  if (paid > maxNet + 0.01) {
    return {ok: false, reason: 'exceeds_net', maxNet, paid};
  }
  return {ok: true, paidAmount: Math.min(paid, maxNet)};
}

export function validateSettlementAmounts(
  input: {
    workedDaysInMonth: number;
    payableDaysInMonth: number;
    proRataGross: number;
    overtimeAmount: number;
    bonusAmount: number;
    leaveEncashmentDays: number;
    leaveEncashmentDivisor: 30 | 26;
    leaveEncashmentAmount: number;
    serviceBenefitAmount: number;
    otherAddition: number;
    pfPayoutAmount: number;
    attendanceDeduction: number;
    loanRecoveryAmount: number;
    taxDeduction: number;
    otherDeduction: number;
  },
  context: {
    basicSalary: number;
    fullMonthlyGross: number;
    totalCalendarDays: number;
    outstandingLoanBalance: number;
    pfTotalBalance: number;
  }
): {
  workedDaysInMonth: number;
  payableDaysInMonth: number;
  proRataBasic: number;
  proRataGross: number;
  overtimeAmount: number;
  bonusAmount: number;
  leaveEncashmentDays: number;
  leaveEncashmentDivisor: 30 | 26;
  leaveEncashmentAmount: number;
  serviceBenefitAmount: number;
  otherAddition: number;
  pfPayoutAmount: number;
  attendanceDeduction: number;
  loanRecoveryAmount: number;
  taxDeduction: number;
  otherDeduction: number;
  grossSettlement: number;
  totalDeduction: number;
  netPayable: number;
} {
  const MAX_AMOUNT = 10_000_000;
  const assertBounded = (val: number, label: string, max = MAX_AMOUNT): number => {
    if (!Number.isFinite(val) || val < 0) {
      throw new Error(`${label} must be a valid non-negative number.`);
    }
    const rounded = round2(val);
    if (rounded > max + 0.01) {
      throw new Error(`${label} (${rounded.toFixed(2)}) exceeds maximum allowed (${round2(max).toFixed(2)}).`);
    }
    return rounded;
  };

  if (!Number.isFinite(input.payableDaysInMonth) || input.payableDaysInMonth < 1 || input.payableDaysInMonth > 31) {
    throw new Error('Payable days in month must be between 1 and 31.');
  }
  const payableDaysInMonth = round2(input.payableDaysInMonth);

  const maxWorkedDays = Math.max(context.totalCalendarDays, payableDaysInMonth);
  if (!Number.isFinite(input.workedDaysInMonth) || input.workedDaysInMonth < 0 || input.workedDaysInMonth > maxWorkedDays + 0.01) {
    throw new Error(`Worked days in month must be between 0 and ${round2(maxWorkedDays)}.`);
  }
  const workedDaysInMonth = round2(Math.min(input.workedDaysInMonth, maxWorkedDays));

  const basicSalary = Math.max(0, Number(context.basicSalary) || 0);
  const fullMonthlyGross = Math.max(0, round2(Number(context.fullMonthlyGross) || 0));
  const proRataRatio = Math.min(1, workedDaysInMonth / payableDaysInMonth);
  const proRataBasic = round2(basicSalary * proRataRatio);

  const proRataGross = Math.min(
    fullMonthlyGross,
    assertBounded(input.proRataGross, 'Pro-rata Salary', fullMonthlyGross)
  );
  const overtimeAmount = assertBounded(input.overtimeAmount, 'Overtime Amount');
  const bonusAmount = assertBounded(input.bonusAmount, 'Bonus Amount');

  const leaveEncashmentDivisor: 30 | 26 = input.leaveEncashmentDivisor === 26 ? 26 : 30;
  const leaveEncashmentDays = assertBounded(input.leaveEncashmentDays, 'Leave Encashment Days', 365);
  const dailyLeaveRate = round2(basicSalary / leaveEncashmentDivisor);
  const maxLeaveEncashment = round2(leaveEncashmentDays * dailyLeaveRate);
  if (!Number.isFinite(input.leaveEncashmentAmount) || input.leaveEncashmentAmount < 0) {
    throw new Error('Leave Encashment must be a valid non-negative number.');
  }
  const rawLeaveEncashment = round2(input.leaveEncashmentAmount);
  if (rawLeaveEncashment > maxLeaveEncashment + 1) {
    throw new Error(
      `Leave Encashment (${rawLeaveEncashment.toFixed(2)}) exceeds maximum for ${leaveEncashmentDays} days (${maxLeaveEncashment.toFixed(2)}).`
    );
  }
  const leaveEncashmentAmount = Math.min(rawLeaveEncashment, maxLeaveEncashment);

  const serviceBenefitAmount = assertBounded(input.serviceBenefitAmount, 'Service Benefit');
  const otherAddition = assertBounded(input.otherAddition, 'Other Addition');

  const pfMax = Math.max(0, round2(Number(context.pfTotalBalance) || 0));
  const pfPayoutAmount = Math.min(
    pfMax,
    assertBounded(input.pfPayoutAmount, 'PF Payout', pfMax)
  );

  const attendanceDeduction = Math.min(
    fullMonthlyGross,
    assertBounded(input.attendanceDeduction, 'Attendance Deduction', fullMonthlyGross)
  );

  const loanMax = Math.max(0, round2(Number(context.outstandingLoanBalance) || 0));
  const loanRecoveryAmount = Math.min(
    loanMax,
    assertBounded(input.loanRecoveryAmount, 'Loan Recovery', loanMax)
  );

  const taxDeduction = assertBounded(input.taxDeduction, 'Tax / TDS Deduction');
  const otherDeduction = assertBounded(input.otherDeduction, 'Other Deduction');

  const grossSettlement = round2(
    proRataGross +
      overtimeAmount +
      bonusAmount +
      leaveEncashmentAmount +
      serviceBenefitAmount +
      otherAddition +
      pfPayoutAmount
  );
  const totalDeduction = round2(attendanceDeduction + loanRecoveryAmount + taxDeduction + otherDeduction);
  const netPayable = round2(grossSettlement - totalDeduction);

  return {
    workedDaysInMonth,
    payableDaysInMonth,
    proRataBasic,
    proRataGross: round2(proRataGross),
    overtimeAmount,
    bonusAmount,
    leaveEncashmentDays,
    leaveEncashmentDivisor,
    leaveEncashmentAmount: round2(leaveEncashmentAmount),
    serviceBenefitAmount,
    otherAddition,
    pfPayoutAmount: round2(pfPayoutAmount),
    attendanceDeduction: round2(attendanceDeduction),
    loanRecoveryAmount: round2(loanRecoveryAmount),
    taxDeduction,
    otherDeduction,
    grossSettlement,
    totalDeduction,
    netPayable,
  };
}

export function validateRecurringMonthWindow(
  startMonthKey: string,
  endMonthKey: string | null | undefined,
  calcMode: 'fixed' | 'percent_basic',
  amount: number
): {ok: true; startMonthKey: string; endMonthKey: string | null} | {ok: false; message: string} {
  const start = startMonthKey.trim();
  if (!isValidMonthKey(start)) {
    return {ok: false, message: 'Start month must be a valid YYYY-MM value.'};
  }
  const end = endMonthKey && endMonthKey.trim() ? endMonthKey.trim() : null;
  if (end) {
    if (!isValidMonthKey(end)) {
      return {ok: false, message: 'End month must be a valid YYYY-MM value.'};
    }
    if (end < start) {
      return {ok: false, message: 'End month cannot be earlier than start month.'};
    }
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return {ok: false, message: 'Amount must be a valid number greater than zero.'};
  }
  if (calcMode === 'percent_basic' && amount > 100) {
    return {ok: false, message: 'Percentage of basic salary cannot exceed 100%.'};
  }
  return {ok: true, startMonthKey: start, endMonthKey: end};
}

export function validateLoanStatusTransition(params: {
  currentStatus: 'active' | 'paused' | 'paid' | 'cancelled';
  requestedStatus: 'active' | 'paused' | 'paid' | 'cancelled' | undefined;
  paidAmount: number;
  principalAmount: number;
  modifyingTerms: boolean;
}): {ok: true; nextStatus: 'active' | 'paused' | 'paid' | 'cancelled'} | {ok: false; message: string} {
  const {currentStatus, requestedStatus, paidAmount, principalAmount, modifyingTerms} = params;
  const isSettled = paidAmount >= principalAmount - 0.005;

  if (currentStatus === 'cancelled' && modifyingTerms) {
    return {ok: false, message: 'Cannot modify terms of a cancelled loan.'};
  }
  if (currentStatus === 'paid' && modifyingTerms) {
    return {ok: false, message: 'Cannot modify terms of a fully paid loan.'};
  }
  if (requestedStatus === undefined) {
    return {ok: true, nextStatus: isSettled ? 'paid' : currentStatus};
  }
  if (requestedStatus === 'paid' && !isSettled) {
    return {
      ok: false,
      message: 'A loan cannot be manually marked as paid while a remaining balance exists. Record repayments instead.',
    };
  }
  if (currentStatus === 'cancelled' && requestedStatus !== 'cancelled') {
    return {
      ok: false,
      message: 'A cancelled loan cannot be reopened. Issue a new loan instead.',
    };
  }
  if (isSettled && requestedStatus !== 'paid') {
    return {ok: true, nextStatus: 'paid'};
  }
  return {ok: true, nextStatus: requestedStatus};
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

const INTERNAL_ERROR_RE =
  /(\bsqlite\b|err_sqlite|constraint failed|unique constraint|foreign key constraint|no such (table|column|index)|syntax error|database is locked|cannot read propert|is not a function|is not defined|unexpected token|out of memory|\b(ENOENT|EACCES|EPERM|EISDIR|ENOTDIR|ENOSPC|EBUSY|EMFILE)\b|node_modules|\/(app|home|tmp|var|usr|etc)\/|[a-zA-Z]:\\)/i;

const INTERNAL_ERROR_NAMES = new Set([
  'TypeError',
  'ReferenceError',
  'RangeError',
  'SyntaxError',
  'URIError',
  'EvalError',
]);

export function toSafeClientError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message.trim();
  if (!raw || raw.length > 320) return fallback;
  if (INTERNAL_ERROR_NAMES.has(err.name)) return fallback;
  if (INTERNAL_ERROR_RE.test(raw) || raw.includes('\n')) return fallback;
  return raw;
}

export function isInternalServerError(err: unknown): boolean {
  if (!(err instanceof Error)) return true;
  if (INTERNAL_ERROR_NAMES.has(err.name)) return true;
  const raw = err.message.trim();
  return !raw || INTERNAL_ERROR_RE.test(raw) || raw.includes('\n');
}
