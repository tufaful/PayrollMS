import {backup} from 'node:sqlite';
import {
  DEFAULT_ROLE_PERMISSIONS,
  EMPTY_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  type PermissionLevel,
  type PermissionModule,
  type RoleDefinition,
  type RolePermissions,
  type AuthUser,
  type UserSessionInfo,
} from '../../src/shared/payrollEngine.ts';
import {db} from './connection.ts';

export function ensureRolesInitialized(): void {
  const now = new Date().toISOString();
  const seeds: Array<{
    slug: string;
    nameEn: string;
    nameBn: string;
    descriptionEn: string;
    descriptionBn: string;
    permissions: RolePermissions;
  }> = [
    {
      slug: 'admin',
      nameEn: 'Admin',
      nameBn: 'অ্যাডমিন',
      descriptionEn: 'Full system control including users, roles, settings, and backups.',
      descriptionBn: 'ইউজার, রোল, সেটিংস ও ব্যাকআপসহ সম্পূর্ণ সিস্টেম নিয়ন্ত্রণ।',
      permissions: DEFAULT_ROLE_PERMISSIONS.admin,
    },
    {
      slug: 'hr',
      nameEn: 'HR',
      nameBn: 'এইচআর (HR)',
      descriptionEn: 'Employees, attendance, shifts, roster, and attendance reports.',
      descriptionBn: 'কর্মী ব্যবস্থাপনা, হাজিরা, শিফট ও হাজিরা রিপোর্ট।',
      permissions: DEFAULT_ROLE_PERMISSIONS.hr,
    },
    {
      slug: 'accounts',
      nameEn: 'Accounts',
      nameBn: 'অ্যাকাউন্টস',
      descriptionEn: 'Overtime, bonus, salary sheet, payslips, and payroll reports.',
      descriptionBn: 'ওভারটাইম, বোনাস, বেতন শিট, পে-স্লিপ ও পেরোল রিপোর্ট।',
      permissions: DEFAULT_ROLE_PERMISSIONS.accounts,
    },
  ];

  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO roles (
      slug, nameEn, nameBn, descriptionEn, descriptionBn, isSystem, permissions, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
  `);

  for (const s of seeds) {
    insertStmt.run(
      s.slug,
      s.nameEn,
      s.nameBn,
      s.descriptionEn,
      s.descriptionBn,
      JSON.stringify(s.permissions),
      now,
      now
    );
  }
}


const VALID_PERMISSION_MODULES: PermissionModule[] = [
  'dashboard',
  'employees',
  'attendance',
  'leaves',
  'overtime',
  'bonus',
  'loans',
  'increments',
  'settlements',
  'payroll',
  'reports',
  'organization',
  'system',
  'users_security',
  'backup',
];

function maxPermissionLevel(a: PermissionLevel | undefined, b: PermissionLevel | undefined): PermissionLevel {
  const rank = (lvl: PermissionLevel | undefined) => (lvl === 'manage' ? 2 : lvl === 'view' ? 1 : 0);
  const best = Math.max(rank(a), rank(b));
  return best === 2 ? 'manage' : best === 1 ? 'view' : 'none';
}

export function normalizeRolePermissions(
  raw: unknown,
  fallback: RolePermissions = EMPTY_PERMISSIONS
): RolePermissions {
  const source =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : ({} as Record<string, unknown>);
  const out: RolePermissions = {...fallback};
  const validVal = (v: unknown): PermissionLevel | undefined =>
    v === 'none' || v === 'view' || v === 'manage' ? v : undefined;

  const legacySystemVal = validVal(source.system);
  const legacyAttendanceVal = validVal(source.attendance);
  const legacyEmployeesVal = validVal(source.employees);
  const legacyPayrollVal = validVal(source.payroll);

  for (const mod of VALID_PERMISSION_MODULES) {
    const val = validVal(source[mod]);
    if (val !== undefined) {
      out[mod] = mod === 'dashboard' && val === 'manage' ? 'view' : val;
    } else if ((mod === 'users_security' || mod === 'backup') && legacySystemVal !== undefined) {
      out[mod] = legacySystemVal;
    } else if (mod === 'leaves' && legacyAttendanceVal !== undefined) {
      out[mod] = legacyAttendanceVal;
    } else if ((mod === 'loans' || mod === 'settlements') && legacyPayrollVal !== undefined) {
      out[mod] = legacyPayrollVal;
    } else if (mod === 'increments' && (legacyEmployeesVal !== undefined || legacyPayrollVal !== undefined)) {
      out[mod] = maxPermissionLevel(legacyEmployeesVal, legacyPayrollVal);
    }
  }
  return out;
}

export function parseRolePermissionsJson(raw: unknown, slug: string): RolePermissions {
  const defaultFallback =
    slug === 'admin'
      ? DEFAULT_ROLE_PERMISSIONS.admin
      : slug === 'hr'
        ? DEFAULT_ROLE_PERMISSIONS.hr
        : slug === 'accounts'
          ? DEFAULT_ROLE_PERMISSIONS.accounts
          : EMPTY_PERMISSIONS;
  if (typeof raw !== 'string' || !raw.trim()) return {...defaultFallback};
  try {
    return normalizeRolePermissions(JSON.parse(raw), defaultFallback);
  } catch {
    return {...defaultFallback};
  }
}

function mapRoleRow(row: Record<string, unknown>): RoleDefinition {
  const slug = String(row.slug || 'hr');
  const isSystem = Boolean(row.isSystem);
  const perms =
    slug === 'admin' ? {...FULL_ADMIN_PERMISSIONS} : parseRolePermissionsJson(row.permissions, slug);
  return {
    id: Number(row.id),
    slug,
    nameEn: String(row.nameEn || slug),
    nameBn: String(row.nameBn || row.nameEn || slug),
    descriptionEn: String(row.descriptionEn || ''),
    descriptionBn: String(row.descriptionBn || ''),
    isSystem,
    permissions: perms,
    userCount: row.userCount !== undefined ? Number(row.userCount) : undefined,
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function listRoles(): RoleDefinition[] {
  ensureRolesInitialized();
  const rows = db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM users u WHERE LOWER(u.role) = LOWER(r.slug)) AS userCount
       FROM roles r
       ORDER BY r.isSystem DESC, r.id ASC`
    )
    .all() as unknown as Record<string, unknown>[];
  return rows.map(mapRoleRow);
}

export function findRoleBySlug(slug: string): RoleDefinition | null {
  ensureRolesInitialized();
  const row = db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM users u WHERE LOWER(u.role) = LOWER(r.slug)) AS userCount
       FROM roles r
       WHERE LOWER(r.slug) = LOWER(?)`
    )
    .get(slug.trim()) as Record<string, unknown> | undefined;
  return row ? mapRoleRow(row) : null;
}

export function findRoleById(id: number): RoleDefinition | null {
  ensureRolesInitialized();
  const row = db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM users u WHERE LOWER(u.role) = LOWER(r.slug)) AS userCount
       FROM roles r
       WHERE r.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapRoleRow(row) : null;
}

export function countUsersWithRole(slug: string): number {
  const row = db
    .prepare('SELECT COUNT(*) AS cnt FROM users WHERE LOWER(role) = LOWER(?)')
    .get(slug.trim()) as {cnt: number};
  return Number(row?.cnt ?? 0);
}

export function parseAllowedDepartments(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((d) => (typeof d === 'string' ? d.trim() : ''))
          .filter(Boolean)
      )
    );
  }
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .map((d) => (typeof d === 'string' ? d.trim() : ''))
          .filter(Boolean)
      )
    );
  } catch {
    return [];
  }
}

export interface DbUserRow extends AuthUser {
  passwordHash: string;
  tokenVersion: number;
  totpEnabled: boolean;
  totpSecretEnc: string | null;
  totpBackupCodesHash: string[];
  totpEnabledAt: string | null;
}

function parseBackupCodeHashes(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '')).filter(Boolean);
  }
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map((x) => String(x || '')).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function resolveUserRoleMeta(roleSlug: string): {
  slug: string;
  nameEn: string;
  nameBn: string;
  permissions: RolePermissions;
} {
  const roleDef = findRoleBySlug(roleSlug);
  if (roleDef) {
    return {
      slug: roleDef.slug,
      nameEn: roleDef.nameEn,
      nameBn: roleDef.nameBn,
      permissions: roleDef.slug === 'admin' ? {...FULL_ADMIN_PERMISSIONS} : roleDef.permissions,
    };
  }
  if (roleSlug === 'admin') {
    return {slug: 'admin', nameEn: 'Admin', nameBn: 'অ্যাডমিন', permissions: {...FULL_ADMIN_PERMISSIONS}};
  }
  if (roleSlug === 'accounts') {
    return {
      slug: 'accounts',
      nameEn: 'Accounts',
      nameBn: 'অ্যাকাউন্টস',
      permissions: {...DEFAULT_ROLE_PERMISSIONS.accounts},
    };
  }
  return {
    slug: roleSlug || 'hr',
    nameEn: roleSlug || 'HR',
    nameBn: roleSlug || 'এইচআর (HR)',
    permissions: roleSlug === 'hr' ? {...DEFAULT_ROLE_PERMISSIONS.hr} : {...EMPTY_PERMISSIONS},
  };
}

function mapUserRow(row: Record<string, unknown>): DbUserRow {
  const rawRole = String(row.role || 'hr').trim();
  const roleMeta = resolveUserRoleMeta(rawRole);
  const allowedDepartments =
    roleMeta.slug === 'admin' ? [] : parseAllowedDepartments(row.allowedDepartments);
  const backupHashes = parseBackupCodeHashes(row.totpBackupCodesHash);
  const totpEnabled = Boolean(row.totpEnabled) && Boolean(row.totpSecretEnc);
  return {
    id: Number(row.id),
    username: String(row.username),
    displayName: String(row.displayName),
    role: roleMeta.slug,
    roleNameEn: roleMeta.nameEn,
    roleNameBn: roleMeta.nameBn,
    permissions: roleMeta.permissions,
    allowedDepartments,
    mustChangePassword: Boolean(row.mustChangePassword),
    isActive: Boolean(row.isActive),
    failedLoginAttempts: Number(row.failedLoginAttempts || 0),
    lockedUntil: row.lockedUntil ? String(row.lockedUntil) : null,
    lastLoginAt: row.lastLoginAt ? String(row.lastLoginAt) : null,
    tokenVersion: Math.max(1, Number(row.tokenVersion || 1)),
    passwordHash: String(row.passwordHash || ''),
    totpEnabled,
    totpSecretEnc: row.totpSecretEnc ? String(row.totpSecretEnc) : null,
    totpBackupCodesHash: backupHashes,
    totpEnabledAt: row.totpEnabledAt ? String(row.totpEnabledAt) : null,
    totpBackupCodesRemaining: backupHashes.length,
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function toAuthUser(row: DbUserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    roleNameEn: row.roleNameEn,
    roleNameBn: row.roleNameBn,
    permissions: row.permissions,
    allowedDepartments: row.allowedDepartments,
    mustChangePassword: row.mustChangePassword,
    isActive: row.isActive,
    failedLoginAttempts: row.failedLoginAttempts,
    lockedUntil: row.lockedUntil,
    lastLoginAt: row.lastLoginAt,
    totpEnabled: Boolean(row.totpEnabled),
    totpBackupCodesRemaining: row.totpBackupCodesHash.length,
    totpEnabledAt: row.totpEnabledAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function countUsers(): number {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as {cnt: number};
  return Number(row?.cnt ?? 0);
}

export function countActiveAdmins(): number {
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM users WHERE LOWER(role) = 'admin' AND isActive = 1")
    .get() as {cnt: number};
  return Number(row?.cnt ?? 0);
}

export function listUsers(): AuthUser[] {
  ensureRolesInitialized();
  const rows = db
    .prepare(
      `SELECT id, username, displayName, role, passwordHash, isActive,
              allowedDepartments, mustChangePassword, failedLoginAttempts,
              lockedUntil, lastLoginAt, tokenVersion,
              totpEnabled, totpSecretEnc, totpBackupCodesHash, totpEnabledAt,
              createdAt, updatedAt
       FROM users
       ORDER BY id ASC`
    )
    .all() as unknown as Record<string, unknown>[];
  return rows.map((r) => toAuthUser(mapUserRow(r)));
}

export function findUserByUsername(username: string): DbUserRow | null {
  ensureRolesInitialized();
  const row = db
    .prepare(
      `SELECT id, username, displayName, role, passwordHash, isActive,
              allowedDepartments, mustChangePassword, failedLoginAttempts,
              lockedUntil, lastLoginAt, tokenVersion,
              totpEnabled, totpSecretEnc, totpBackupCodesHash, totpEnabledAt,
              createdAt, updatedAt
       FROM users
       WHERE LOWER(username) = LOWER(?)`
    )
    .get(username.trim()) as Record<string, unknown> | undefined;
  return row ? mapUserRow(row) : null;
}

export function findUserById(id: number): DbUserRow | null {
  ensureRolesInitialized();
  const row = db
    .prepare(
      `SELECT id, username, displayName, role, passwordHash, isActive,
              allowedDepartments, mustChangePassword, failedLoginAttempts,
              lockedUntil, lastLoginAt, tokenVersion,
              totpEnabled, totpSecretEnc, totpBackupCodesHash, totpEnabledAt,
              createdAt, updatedAt
       FROM users
       WHERE id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapUserRow(row) : null;
}

export function getOrCreateDbMetaSecret(key: string, generator: () => string): string {
  const existing = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as {value: string} | undefined;
  if (existing?.value && existing.value.trim()) {
    return existing.value.trim();
  }
  const fresh = generator();
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, fresh);
  return fresh;
}

export interface DbLoginChallengeRow {
  id: string;
  userId: number;
  username: string;
  isEnvAdmin: boolean;
  failedAttempts: number;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export function createLoginChallenge(params: {
  id: string;
  userId: number;
  username: string;
  isEnvAdmin?: boolean;
  expiresAt: string;
}): void {
  const now = new Date().toISOString();
  db.prepare('DELETE FROM login_challenges WHERE expiresAt <= ? OR consumedAt IS NOT NULL').run(now);
  db.prepare(
    `INSERT INTO login_challenges (id, userId, username, isEnvAdmin, failedAttempts, expiresAt, consumedAt, createdAt)
     VALUES (?, ?, ?, ?, 0, ?, NULL, ?)`
  ).run(params.id, params.userId, params.username, params.isEnvAdmin ? 1 : 0, params.expiresAt, now);
}

export function findActiveLoginChallenge(id: string): DbLoginChallengeRow | null {
  const row = db.prepare('SELECT * FROM login_challenges WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row || row.consumedAt) return null;
  const expiresAt = String(row.expiresAt || '');
  if (!expiresAt || Date.parse(expiresAt) <= Date.now()) return null;
  return {
    id: String(row.id),
    userId: Number(row.userId),
    username: String(row.username),
    isEnvAdmin: Boolean(row.isEnvAdmin),
    failedAttempts: Number(row.failedAttempts || 0),
    expiresAt,
    consumedAt: null,
    createdAt: String(row.createdAt || ''),
  };
}

export function incrementLoginChallengeFailure(id: string): number {
  const row = db.prepare('SELECT failedAttempts FROM login_challenges WHERE id = ?').get(id) as {failedAttempts: number} | undefined;
  const next = Number(row?.failedAttempts || 0) + 1;
  if (next >= 5) {
    db.prepare('UPDATE login_challenges SET failedAttempts = ?, consumedAt = ? WHERE id = ?').run(
      next,
      new Date().toISOString(),
      id
    );
  } else {
    db.prepare('UPDATE login_challenges SET failedAttempts = ? WHERE id = ?').run(next, id);
  }
  return next;
}

export function consumeLoginChallenge(id: string): boolean {
  const now = new Date().toISOString();
  const info = db
    .prepare('UPDATE login_challenges SET consumedAt = ? WHERE id = ? AND consumedAt IS NULL')
    .run(now, id);
  return Number(info.changes) > 0;
}

export function consumeDestructiveReauthNonce(rid: string, expiresAtIso: string): boolean {
  const now = new Date().toISOString();
  db.prepare('DELETE FROM consumed_reauth_nonces WHERE expiresAt <= ?').run(now);
  try {
    db.prepare('INSERT INTO consumed_reauth_nonces (rid, expiresAt, consumedAt) VALUES (?, ?, ?)').run(
      rid,
      expiresAtIso,
      now
    );
    return true;
  } catch {
    return false;
  }
}

export interface DbSessionRow {
  id: number;
  jti: string;
  userId: number;
  username: string;
  role: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export function createUserSession(params: {
  jti: string;
  userId: number;
  username: string;
  role: string;
  ipAddress: string;
  userAgent: string;
  expiresAt: string;
}): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO user_sessions (
       jti, userId, username, role, ipAddress, userAgent, createdAt, lastSeenAt, expiresAt, revokedAt
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
  ).run(
    params.jti,
    params.userId,
    params.username,
    params.role,
    params.ipAddress.slice(0, 80),
    params.userAgent.slice(0, 220),
    now,
    now,
    params.expiresAt
  );
}

export function findActiveSessionByJti(jti: string): DbSessionRow | null {
  const row = db
    .prepare('SELECT * FROM user_sessions WHERE jti = ?')
    .get(jti) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (row.revokedAt) return null;
  const expiresAt = String(row.expiresAt || '');
  if (!expiresAt || Date.parse(expiresAt) <= Date.now()) return null;
  return {
    id: Number(row.id),
    jti: String(row.jti),
    userId: Number(row.userId),
    username: String(row.username),
    role: String(row.role),
    ipAddress: String(row.ipAddress || ''),
    userAgent: String(row.userAgent || ''),
    createdAt: String(row.createdAt || ''),
    lastSeenAt: String(row.lastSeenAt || ''),
    expiresAt,
    revokedAt: null,
  };
}

export function touchUserSession(jti: string, currentLastSeenAt: string): void {
  const lastMs = Date.parse(currentLastSeenAt);
  if (Number.isFinite(lastMs) && Date.now() - lastMs < 60_000) {
    return;
  }
  db.prepare('UPDATE user_sessions SET lastSeenAt = ? WHERE jti = ?').run(
    new Date().toISOString(),
    jti
  );
}

export function revokeSessionByJti(jti: string): {changed: number; session?: {userId: number; username: string}} {
  const row = db
    .prepare('SELECT userId, username FROM user_sessions WHERE jti = ? AND revokedAt IS NULL')
    .get(jti) as {userId: number; username: string} | undefined;
  if (!row) return {changed: 0};
  const info = db
    .prepare('UPDATE user_sessions SET revokedAt = ? WHERE jti = ? AND revokedAt IS NULL')
    .run(new Date().toISOString(), jti);
  return {changed: Number(info.changes), session: row};
}

export function revokeAllSessionsForUser(userId: number, exceptJti?: string): number {
  const now = new Date().toISOString();
  if (exceptJti) {
    const info = db
      .prepare('UPDATE user_sessions SET revokedAt = ? WHERE userId = ? AND jti != ? AND revokedAt IS NULL')
      .run(now, userId, exceptJti);
    return Number(info.changes);
  }
  const info = db
    .prepare('UPDATE user_sessions SET revokedAt = ? WHERE userId = ? AND revokedAt IS NULL')
    .run(now, userId);
  return Number(info.changes);
}

export function revokeOtherSessionsExcept(exceptJti?: string): number {
  const now = new Date().toISOString();
  if (exceptJti) {
    const info = db
      .prepare(
        'UPDATE user_sessions SET revokedAt = ? WHERE jti != ? AND revokedAt IS NULL AND expiresAt > ?'
      )
      .run(now, exceptJti, now);
    return Number(info.changes);
  }
  const info = db
    .prepare('UPDATE user_sessions SET revokedAt = ? WHERE revokedAt IS NULL AND expiresAt > ?')
    .run(now, now);
  return Number(info.changes);
}

export function listActiveSessions(currentJti?: string): UserSessionInfo[] {
  const nowIso = new Date().toISOString();
  const rows = db
    .prepare(
      `SELECT s.*, COALESCE(u.displayName, s.username) AS displayName
       FROM user_sessions s
       LEFT JOIN users u ON u.id = s.userId
       WHERE s.revokedAt IS NULL AND s.expiresAt > ?
       ORDER BY s.lastSeenAt DESC, s.id DESC
       LIMIT 100`
    )
    .all(nowIso) as unknown as Record<string, unknown>[];

  return rows.map((row) => {
    const roleSlug = String(row.role || 'hr');
    const roleMeta = resolveUserRoleMeta(roleSlug);
    const jti = String(row.jti);
    return {
      id: Number(row.id),
      jti,
      userId: Number(row.userId),
      username: String(row.username),
      displayName: String(row.displayName || row.username),
      role: roleSlug,
      roleNameEn: roleMeta.nameEn,
      roleNameBn: roleMeta.nameBn,
      ipAddress: String(row.ipAddress || ''),
      userAgent: String(row.userAgent || ''),
      createdAt: String(row.createdAt || ''),
      lastSeenAt: String(row.lastSeenAt || ''),
      expiresAt: String(row.expiresAt || ''),
      isCurrent: Boolean(currentJti && jti === currentJti),
    };
  });
}
