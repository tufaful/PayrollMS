import crypto from 'node:crypto';
import type {NextFunction, Request, Response} from 'express';
import {
  consumeDestructiveReauthNonce,
  createUserSession,
  findActiveSessionByJti,
  findUserById,
  getOrCreateDbMetaSecret,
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
import {isCookieCsrfOriginAllowed} from './httpHelpers.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
export const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const SESSION_COOKIE_NAME = 'payroll_session';
export const LOGIN_CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const TOTP_SETUP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const REAUTH_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const REAUTH_DESTRUCTIVE_TTL_MS = 90 * 1000; // 90 seconds for restore/reset
export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

function getSigningSecret(): string {
  const configured = (process.env.SESSION_SECRET || '').trim();
  return (
    configured ||
    getOrCreateDbMetaSecret('session_signing_secret_v1', () => EPHEMERAL_SECRET)
  );
}

function getTotpEncryptionKey(): Buffer {
  const configured = (process.env.SESSION_SECRET || '').trim();
  const material =
    configured ||
    getOrCreateDbMetaSecret('totp_master_key_v1', () => crypto.randomBytes(32).toString('hex'));
  return crypto.createHash('sha256').update(`payroll-totp-aes:${material}`).digest();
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
  const rawIp = req.ip || req.socket.remoteAddress || '';
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
  return {
    ipAddress: String(rawIp || '').trim().slice(0, 80),
    userAgent: ua.trim().slice(0, 220),
  };
}

export function isSecureCookieRequest(req?: Request): boolean {
  if (!req) return false;
  if (req.secure) return true;
  const protoHeader = req.headers?.['x-forwarded-proto'];
  const rawProto = Array.isArray(protoHeader) ? protoHeader[0] : protoHeader;
  const firstProto = String(rawProto || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return firstProto === 'https';
}

export function buildSessionCookieHeader(token: string, secure: boolean, maxAgeSec: number): string {
  if (secure) {
    return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`;
  }
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

export function setSessionCookie(res: Response, token: string, req?: Request): void {
  const maxAgeSec = Math.floor(TOKEN_TTL_MS / 1000);
  res.setHeader('Set-Cookie', buildSessionCookieHeader(token, isSecureCookieRequest(req), maxAgeSec));
}

export function clearSessionCookie(res: Response, req?: Request): void {
  res.setHeader('Set-Cookie', buildSessionCookieHeader('', isSecureCookieRequest(req), 0));
}

function parseSessionCookie(req: Request): string | null {
  const rawCookie = req.headers.cookie;
  if (!rawCookie || typeof rawCookie !== 'string') return null;
  const pairs = rawCookie.split(';');
  for (const part of pairs) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === SESSION_COOKIE_NAME) {
      try {
        const val = decodeURIComponent(part.slice(eqIdx + 1).trim());
        return val || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function isCookieCsrfValid(req: Request): boolean {
  return isCookieCsrfOriginAllowed({
    method: req.method,
    originHeader: req.headers.origin,
    forwardedHostHeader: req.headers['x-forwarded-host'],
    hostHeader: req.headers.host,
    requestedWithHeader: req.headers['x-requested-with'],
  });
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
      !Number.isInteger(decoded.sub) ||
      !Number.isFinite(decoded.exp) ||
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

export function resolveOptionalSessionUser(req: Request): AuthUser | null {
  const header = req.headers.authorization || '';
  let token = '';
  let usedCookieAuth = false;

  if (header.startsWith('Bearer ')) {
    token = header.slice('Bearer '.length).trim();
  } else {
    const cookieToken = parseSessionCookie(req);
    if (cookieToken) {
      token = cookieToken;
      usedCookieAuth = true;
    }
  }

  if (!token) return null;
  if (usedCookieAuth && !isCookieCsrfValid(req)) return null;

  const payload = verifyAuthToken(token);
  if (!payload) return null;

  const session = findActiveSessionByJti(payload.jti);
  if (!session) return null;

  touchUserSession(session.jti, session.lastSeenAt);

  if (payload.isEnvAdmin) {
    if (!getConfiguredAdminPasscode()) return null;
    return {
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
  }

  const dbUser = findUserById(payload.sub);
  if (!dbUser || !dbUser.isActive) return null;
  if (dbUser.tokenVersion !== payload.tokenVersion) return null;
  if (dbUser.lockedUntil && Date.parse(dbUser.lockedUntil) > Date.now()) return null;

  return toAuthUser(dbUser);
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  let token = '';
  let usedCookieAuth = false;

  if (header.startsWith('Bearer ')) {
    token = header.slice('Bearer '.length).trim();
  } else {
    const cookieToken = parseSessionCookie(req);
    if (cookieToken) {
      token = cookieToken;
      usedCookieAuth = true;
    }
  }

  if (!token) {
    res.status(401).json({
      error: authMessage('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required. Please sign in.'),
    });
    return;
  }

  if (usedCookieAuth && !isCookieCsrfValid(req)) {
    res.status(403).json({
      error: authMessage(
        'নিরাপত্তা যাচাই ব্যর্থ হয়েছে। অনুগ্রহ করে পেজটি রিলোড করে আবার চেষ্টা করুন।',
        'Request origin verification failed. Please reload and try again.'
      ),
    });
    return;
  }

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

// ==========================================
// Two-Factor Authentication (RFC 6238 TOTP)
// ==========================================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BACKUP_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildOtpAuthUri(params: {
  secret: string;
  username: string;
  issuer: string;
}): string {
  const safeIssuer = (params.issuer || 'Corporate Payroll').replace(/:/g, ' ').trim();
  const safeAccount = (params.username || 'user').replace(/:/g, '_').trim();
  const label = `${encodeURIComponent(safeIssuer)}:${encodeURIComponent(safeAccount)}`;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(params.secret)}&issuer=${encodeURIComponent(safeIssuer)}&algorithm=SHA1&digits=6&period=30`;
}

function computeTotpAtStep(secretBase32: string, counter: number): string {
  const key = base32Decode(secretBase32);
  const msgBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  msgBuf.writeUInt32BE(high, 0);
  msgBuf.writeUInt32BE(low, 4);
  const hmac = crypto.createHmac('sha1', key).update(msgBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secretBase32: string, rawCode: string, windowSteps = 1): boolean {
  const cleanCode = String(rawCode || '').replace(/\s|-/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return false;
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  const providedBuf = Buffer.from(cleanCode, 'utf8');
  let matchedStep: number | null = null;
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidateStep = currentStep + delta;
    const candidate = computeTotpAtStep(secretBase32, candidateStep);
    const candidateBuf = Buffer.from(candidate, 'utf8');
    if (
      candidateBuf.length === providedBuf.length &&
      crypto.timingSafeEqual(candidateBuf, providedBuf)
    ) {
      matchedStep = candidateStep;
    }
  }
  if (matchedStep === null) return false;

  const secretHash = crypto.createHash('sha256').update(secretBase32).digest('hex').slice(0, 32);
  const nonceKey = `totp:${secretHash}:${matchedStep}`;
  const expiresAtIso = new Date((matchedStep + windowSteps + 2) * 30_000).toISOString();
  return consumeDestructiveReauthNonce(nonceKey, expiresAtIso);
}

export function encryptTotpSecret(secretBase32: string): string {
  const key = getTotpEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptTotpSecret(payload: string | null | undefined): string | null {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.split('.');
  if (parts.length !== 3) return null;
  const [ivB64, tagB64, encB64] = parts;
  try {
    const key = getTotpEncryptionKey();
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const enc = Buffer.from(encB64, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function generateBackupCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(8);
    let chars = '';
    for (let j = 0; j < 8; j++) {
      chars += BACKUP_CODE_ALPHABET[raw[j] % BACKUP_CODE_ALPHABET.length];
    }
    codes.push(`${chars.slice(0, 4)}-${chars.slice(4, 8)}`);
  }
  return codes;
}

export function normalizeBackupCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function hashBackupCodes(codes: string[]): string[] {
  return codes.map((c) => hashPassword(normalizeBackupCode(c)));
}

export function verifyAndConsumeBackupCode(
  rawInput: string,
  storedHashes: string[]
): {matched: boolean; remainingHashes: string[]} {
  const clean = normalizeBackupCode(rawInput);
  if (clean.length !== 8 || !Array.isArray(storedHashes) || storedHashes.length === 0) {
    return {matched: false, remainingHashes: storedHashes || []};
  }
  let matchedIdx = -1;
  for (let i = 0; i < storedHashes.length; i++) {
    if (matchedIdx === -1 && verifyPassword(clean, storedHashes[i])) {
      matchedIdx = i;
    }
  }
  if (matchedIdx === -1) {
    return {matched: false, remainingHashes: storedHashes};
  }
  return {
    matched: true,
    remainingHashes: storedHashes.filter((_, idx) => idx !== matchedIdx),
  };
}

function signScopedPayload(payload: object): string {
  const body = toBase64Url(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

function verifyScopedPayload<T extends {exp: number}>(token: string): T | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [body, providedSig] = parts;
  if (!body || !providedSig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
    if (!decoded || !Number.isFinite(decoded.exp) || Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

interface LoginChallengePayload {
  kind: 'login_2fa';
  cid: string;
  sub: number;
  iat: number;
  exp: number;
}

export function signLoginChallengeToken(cid: string, userId: number): string {
  const now = Date.now();
  const payload: LoginChallengePayload = {
    kind: 'login_2fa',
    cid,
    sub: userId,
    iat: now,
    exp: now + LOGIN_CHALLENGE_TTL_MS,
  };
  return signScopedPayload(payload);
}

export function verifyLoginChallengeToken(token: string): LoginChallengePayload | null {
  const decoded = verifyScopedPayload<LoginChallengePayload>(token);
  if (!decoded || decoded.kind !== 'login_2fa' || !decoded.cid) return null;
  return decoded;
}

export const PASSWORD_RESET_TOKEN_TTL_MS = 5 * 60_000;

interface PasswordResetPayload {
  kind: 'pw_reset_2fa';
  cid: string;
  sub: number;
  iat: number;
  exp: number;
}

export function signPasswordResetToken(cid: string, userId: number): string {
  const now = Date.now();
  const payload: PasswordResetPayload = {
    kind: 'pw_reset_2fa',
    cid,
    sub: userId,
    iat: now,
    exp: now + PASSWORD_RESET_TOKEN_TTL_MS,
  };
  return signScopedPayload(payload);
}

export function verifyPasswordResetToken(token: string): PasswordResetPayload | null {
  const decoded = verifyScopedPayload<PasswordResetPayload>(token);
  if (!decoded || decoded.kind !== 'pw_reset_2fa' || !decoded.cid) return null;
  return decoded;
}

interface TotpSetupPayload {
  kind: 'totp_setup';
  sub: number;
  secretEnc: string;
  iat: number;
  exp: number;
}

export function signTotpSetupToken(userId: number, secretBase32: string): string {
  const now = Date.now();
  const payload: TotpSetupPayload = {
    kind: 'totp_setup',
    sub: userId,
    secretEnc: encryptTotpSecret(secretBase32),
    iat: now,
    exp: now + TOTP_SETUP_TTL_MS,
  };
  return signScopedPayload(payload);
}

export function verifyTotpSetupToken(token: string, expectedUserId: number): string | null {
  const decoded = verifyScopedPayload<TotpSetupPayload>(token);
  if (!decoded || decoded.kind !== 'totp_setup' || decoded.sub !== expectedUserId) return null;
  return decryptTotpSecret(decoded.secretEnc);
}

// ==========================================
// Sensitive Action Re-Authentication Tokens
// ==========================================

interface ReauthTokenPayload {
  kind: 'reauth';
  rid: string;
  jti: string;
  sub: number;
  iat: number;
  exp: number;
}

export function signReauthToken(params: {
  sessionJti: string;
  userId: number;
}): {reauthToken: string; expiresAt: string; ttlMs: number} {
  const now = Date.now();
  const exp = now + REAUTH_TTL_MS;
  const payload: ReauthTokenPayload = {
    kind: 'reauth',
    rid: crypto.randomUUID(),
    jti: params.sessionJti,
    sub: params.userId,
    iat: now,
    exp,
  };
  return {
    reauthToken: signScopedPayload(payload),
    expiresAt: new Date(exp).toISOString(),
    ttlMs: REAUTH_TTL_MS,
  };
}

export function verifyReauthToken(
  token: string,
  expectedSessionJti: string,
  expectedUserId: number
): ReauthTokenPayload | null {
  const decoded = verifyScopedPayload<ReauthTokenPayload>(token);
  if (
    !decoded ||
    decoded.kind !== 'reauth' ||
    !decoded.rid ||
    decoded.jti !== expectedSessionJti ||
    decoded.sub !== expectedUserId
  ) {
    return null;
  }
  return decoded;
}

export function requireReauth(options?: {freshWithinMs?: number; consumeDestructive?: boolean}) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const authUser = req.authUser;
    const sessionJti = req.authSessionJti;
    if (!authUser || !sessionJti) {
      res.status(401).json({
        error: authMessage('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.'),
      });
      return;
    }

    const rawHeader = req.headers['x-reauth-token'];
    const token = Array.isArray(rawHeader) ? rawHeader[0] : typeof rawHeader === 'string' ? rawHeader : '';
    const payload = verifyReauthToken(token.trim(), sessionJti, authUser.id);
    if (!payload) {
      res.status(403).json({
        code: 'REAUTH_REQUIRED',
        freshRequired: Boolean(options?.consumeDestructive),
        error: authMessage(
          'এই স্পর্শকাতর কাজটি করার জন্য পুনরায় পাসওয়ার্ড যাচাই প্রয়োজন।',
          'Password re-verification is required for this sensitive action.'
        ),
      });
      return;
    }

    if (options?.freshWithinMs && Date.now() - payload.iat > options.freshWithinMs) {
      res.status(403).json({
        code: 'REAUTH_REQUIRED',
        freshRequired: true,
        error: authMessage(
          'নিরাপত্তার স্বার্থে এই গুরুত্বপূর্ণ কাজটির আগে অনুগ্রহ করে নতুন করে পাসওয়ার্ড যাচাই করুন।',
          'Please re-verify your password immediately before performing this destructive action.'
        ),
      });
      return;
    }

    if (options?.consumeDestructive) {
      const consumed = consumeDestructiveReauthNonce(
        payload.rid,
        new Date(payload.exp).toISOString()
      );
      if (!consumed) {
        res.status(403).json({
          code: 'REAUTH_REQUIRED',
          freshRequired: true,
          error: authMessage(
            'এই যাচাই টোকেনটি ইতিমধ্যে ব্যবহৃত হয়েছে। অনুগ্রহ করে পুনরায় পাসওয়ার্ড দিন।',
            'This verification token has already been used. Please re-verify your password.'
          ),
        });
        return;
      }
    }

    next();
  };
}
