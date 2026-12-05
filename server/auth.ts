import crypto from 'node:crypto';
import type {NextFunction, Request, Response} from 'express';
import {
  createUserSession,
  findActiveSessionByJti,
  findUserById,
  getSettings,
  toAuthUser,
  touchUserSession,
} from './db.ts';
import {
  FULL_ADMIN_PERMISSIONS,
  hasModulePermission,
  type AuthUser,
  type PermissionModule,
} from '../src/shared/payrollEngine.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
export const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

function getSigningSecret(): string {
  const configured = (process.env.SESSION_SECRET || '').trim();
  return configured || EPHEMERAL_SECRET;
}

export function getConfiguredAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const expected = Buffer.from(expectedHex, 'hex');
    const actual = crypto.scryptSync(password, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function verifyConstantTimePasscode(input: string, expected: string): boolean {
  if (!input || !expected) return false;
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export function validatePasswordStrength(password: string): {ok: boolean; message?: string} {
  const isBn = getSettings().language === 'bn';
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return {
      ok: false,
      message: isBn
        ? 'পাসওয়ার্ড অবশ্যই ৮ থেকে ১২৮ অক্ষরের মধ্যে হতে হবে।'
        : 'Password must be between 8 and 128 characters long.',
    };
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return {
      ok: false,
      message: isBn
        ? 'পাসওয়ার্ডে অন্তত ১টি ইংরেজি অক্ষর (A-Z) এবং ১টি সংখ্যা (0-9) থাকতে হবে।'
        : 'Password must include at least one letter (A-Z) and one number (0-9).',
    };
  }
  return {ok: true};
}

export function extractClientMeta(req: Request): {ipAddress: string; userAgent: string} {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : req.ip || req.socket.remoteAddress || '';
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
  return {
    ipAddress: String(rawIp || '').trim().slice(0, 80),
    userAgent: ua.trim().slice(0, 220),
  };
}

interface TokenPayload {
  jti: string;
  sub: number;
  username: string;
  role: string;
  tokenVersion: number;
  isEnvAdmin?: boolean;
  iat: number;
  exp: number;
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

export function signAuthToken(params: {
  jti: string;
  userId: number;
  username: string;
  role: string;
  tokenVersion: number;
  isEnvAdmin?: boolean;
  nowMs?: number;
}): string {
  const now = params.nowMs ?? Date.now();
  const payload: TokenPayload = {
    jti: params.jti,
    sub: params.userId,
    username: params.username,
    role: params.role,
    tokenVersion: params.tokenVersion,
    isEnvAdmin: params.isEnvAdmin,
    iat: now,
    exp: now + TOKEN_TTL_MS,
  };
  const body = toBase64Url(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function issueTrackedSession(params: {
  user: AuthUser;
  tokenVersion: number;
  req: Request;
  isEnvAdmin?: boolean;
}): {token: string; jti: string; expiresAt: string} {
  const nowMs = Date.now();
  const jti = crypto.randomUUID();
  const expiresAt = new Date(nowMs + TOKEN_TTL_MS).toISOString();
  const {ipAddress, userAgent} = extractClientMeta(params.req);

  createUserSession({
    jti,
    userId: params.user.id,
    username: params.user.username,
    role: params.user.role,
    ipAddress,
    userAgent,
    expiresAt,
  });

  const token = signAuthToken({
    jti,
    userId: params.user.id,
    username: params.user.username,
    role: params.user.role,
    tokenVersion: params.tokenVersion,
    isEnvAdmin: Boolean(params.isEnvAdmin),
    nowMs,
  });

  return {token, jti, expiresAt};
}

export function verifyAuthToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, providedSig] = parts;
  if (!body || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (
      !decoded ||
      typeof decoded.jti !== 'string' ||
      !decoded.jti ||
      typeof decoded.exp !== 'number' ||
      Date.now() > decoded.exp
    ) {
      return null;
    }
    if (typeof decoded.role !== 'string' || !decoded.role.trim()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
  authSessionJti?: string;
  isEnvAdmin?: boolean;
}

function authMessage(bn: string, en: string): string {
  return getSettings().language === 'bn' ? bn : en;
}

const PASSWORD_RESET_ALLOWED_PATHS = new Set([
  '/auth/me',
  '/auth/logout',
  '/auth/change-password',
  '/health',
]);

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({
      error: authMessage('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required. Please sign in.'),
    });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({
      error: authMessage(
        'আপনার সেশন মেয়াদোত্তীর্ণ বা অবৈধ হয়েছে। অনুগ্রহ করে আবার লগইন করুন।',
        'Session expired or invalid. Please sign in again.'
      ),
    });
    return;
  }

  const session = findActiveSessionByJti(payload.jti);
  if (!session) {
    res.status(401).json({
      error: authMessage(
        'এই সেশনটি বাতিল বা মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে পুনরায় লগইন করুন।',
        'This session has been signed out or expired. Please sign in again.'
      ),
    });
    return;
  }

  touchUserSession(session.jti, session.lastSeenAt);
  req.authSessionJti = session.jti;

  if (payload.isEnvAdmin) {
    if (!getConfiguredAdminPasscode()) {
      res.status(401).json({
        error: authMessage('সেশন অবৈধ হয়েছে। আবার লগইন করুন।', 'Session invalid. Please sign in again.'),
      });
      return;
    }
    req.authUser = {
      id: payload.sub || 0,
      username: payload.username,
      displayName: 'System Admin',
      role: 'admin',
      roleNameEn: 'Admin',
      roleNameBn: 'অ্যাডমিন',
      permissions: {...FULL_ADMIN_PERMISSIONS},
      allowedDepartments: [],
      mustChangePassword: false,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: new Date().toISOString(),
      createdAt: '',
      updatedAt: '',
    };
    req.isEnvAdmin = true;
    next();
    return;
  }

  const dbUser = findUserById(payload.sub);
  if (!dbUser || !dbUser.isActive) {
    res.status(401).json({
      error: authMessage(
        'এই অ্যাকাউন্টটি নিষ্ক্রিয় বা মুছে ফেলা হয়েছে।',
        'Account is inactive or no longer exists.'
      ),
    });
    return;
  }

  if (dbUser.tokenVersion !== payload.tokenVersion) {
    res.status(401).json({
      error: authMessage(
        'নিরাপত্তার কারণে আপনার সেশন রিসেট করা হয়েছে। অনুগ্রহ করে আবার লগইন করুন।',
        'Your session was reset for security reasons. Please sign in again.'
      ),
    });
    return;
  }

  if (dbUser.lockedUntil && Date.parse(dbUser.lockedUntil) > Date.now()) {
    res.status(423).json({
      error: authMessage(
        'অ্যাকাউন্টটি সাময়িকভাবে লক করা হয়েছে।',
        'Account is temporarily locked.'
      ),
    });
    return;
  }

  req.authUser = toAuthUser(dbUser);

  if (req.authUser.mustChangePassword && !PASSWORD_RESET_ALLOWED_PATHS.has(req.path)) {
    res.status(403).json({
      code: 'PASSWORD_CHANGE_REQUIRED',
      error: authMessage(
        'প্রবেশের আগে অনুগ্রহ করে আপনার নতুন পাসওয়ার্ড সেট করুন।',
        'You must update your password before accessing this resource.'
      ),
    });
    return;
  }

  next();
}

export function requireAnyPermission(
  checks: Array<{module: PermissionModule; level: 'view' | 'manage'}>
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({
        error: authMessage('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.'),
      });
      return;
    }
    const ok =
      user.role === 'admin' ||
      checks.some((c) => hasModulePermission(user.permissions, c.module, c.level));
    if (!ok) {
      res.status(403).json({
        error: authMessage(
          'এই কাজটি করার অনুমতি আপনার রোলে নেই।',
          'Your role does not have permission to perform this action.'
        ),
      });
      return;
    }
    next();
  };
}

export function getAllowedDepartmentSet(user?: AuthUser | null): Set<string> | null {
  if (!user || user.role === 'admin') return null;
  if (!Array.isArray(user.allowedDepartments) || user.allowedDepartments.length === 0) {
    return null;
  }
  return new Set(user.allowedDepartments.map((d) => d.trim().toLowerCase()).filter(Boolean));
}

export function isDepartmentAllowed(user: AuthUser | undefined | null, department: string): boolean {
  const allowed = getAllowedDepartmentSet(user);
  if (!allowed) return true;
  return allowed.has(department.trim().toLowerCase());
}
