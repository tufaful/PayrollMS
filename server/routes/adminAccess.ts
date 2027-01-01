import {type Express} from 'express';
import {
  extractClientMeta,
  getAllowedDepartmentSet,
  hashPassword,
  requireAnyPermission,
  requireReauth,
  validatePasswordStrength,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  addAuditLog,
  countActiveAdmins,
  countUsersWithRole,
  db,
  findActiveSessionByJti,
  findRoleById,
  findRoleBySlug,
  findUserById,
  findUserByUsername,
  listActiveSessions,
  listLoginHistory,
  listRoles,
  listSecurityAuditLogs,
  listUsers,
  LOG_DISPLAY_LIMITS,
  normalizeRolePermissions,
  parseAllowedDepartments,
  recordLoginHistory,
  revokeAllSessionsForUser,
  revokeOtherSessionsExcept,
  revokeSessionByJti,
  toAuthUser,
} from '../db.ts';
import {isValidUsername, normalizeRoleSlug, sanitizeString} from '../httpHelpers.ts';
import {isDepartmentScopeCovered, type MessageFn} from '../rbac.ts';
import {
  FULL_ADMIN_PERMISSIONS,
  getMonthKey,
  type PermissionLevel,
  type PermissionModule,
  type RolePermissions,
} from '../../src/shared/payrollEngine.ts';

function permRank(level: PermissionLevel | undefined): number {
  return level === 'manage' ? 2 : level === 'view' ? 1 : 0;
}

export function registerAdminAccessRoutes(app: Express, msg: MessageFn): void {
  const isActorAdmin = (req: AuthenticatedRequest): boolean =>
    Boolean(req.isEnvAdmin || req.authUser?.role === 'admin');

  const actorCoversPermissions = (req: AuthenticatedRequest, target: RolePermissions): boolean => {
    if (isActorAdmin(req)) return true;
    const actorPerms = req.authUser?.permissions;
    if (!actorPerms) return false;
    return (Object.keys(target) as PermissionModule[]).every(
      (mod) => permRank(target[mod]) <= permRank(actorPerms[mod])
    );
  };

  const actorDeptScope = (req: AuthenticatedRequest): Set<string> | null =>
    isActorAdmin(req) ? null : getAllowedDepartmentSet(req.authUser);

  const canManageTargetUser = (
    req: AuthenticatedRequest,
    target: {role: string; permissions: RolePermissions; allowedDepartments?: string[]}
  ): boolean => {
    if (isActorAdmin(req)) return true;
    if (target.role === 'admin') return false;
    if (!actorCoversPermissions(req, target.permissions)) return false;
    if (
      target.allowedDepartments !== undefined &&
      !isDepartmentScopeCovered(actorDeptScope(req), target.allowedDepartments)
    ) {
      return false;
    }
    return true;
  };

  const listScopedUsers = (req: AuthenticatedRequest) => {
    const users = listUsers();
    const scope = actorDeptScope(req);
    if (!scope) return users;
    return users.filter(
      (u) => u.role !== 'admin' && isDepartmentScopeCovered(scope, u.allowedDepartments)
    );
  };

  const listScopedSessions = (req: AuthenticatedRequest) => {
    const sessions = listActiveSessions(req.authSessionJti);
    const scope = actorDeptScope(req);
    if (!scope) return sessions;
    const allowedUserIds = new Set(listScopedUsers(req).map((u) => u.id));
    return sessions.filter((s) => allowedUserIds.has(s.userId));
  };

  const denyEscalation = (res: import('express').Response): void => {
    res.status(403).json({
      error: msg(
        'নিজের অনুমতির চেয়ে বেশি ক্ষমতাসম্পন্ন রোল বা অ্যাডমিন অ্যাকাউন্ট পরিচালনা করার অনুমতি আপনার নেই।',
        'You cannot assign, modify, or manage roles or accounts with privileges higher than your own.'
      ),
    });
  };
  // 0B. Custom Roles & Permission Matrix CRUD (System Admin)
  app.get('/api/roles', requireAnyPermission([{module: 'users_security', level: 'manage'}]), (_req, res) => {
    try {
      res.json({roles: listRoles()});
    } catch {
      res.status(500).json({error: msg('রোল তালিকা লোড করা যায়নি।', 'Failed to load roles.')});
    }
  });

  app.post('/api/roles', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const nameEn = sanitizeString(req.body?.nameEn, 60);
      const nameBn = sanitizeString(req.body?.nameBn, 60) || nameEn;
      const descriptionEn = sanitizeString(req.body?.descriptionEn, 180);
      const descriptionBn = sanitizeString(req.body?.descriptionBn, 180) || descriptionEn;
      const rawSlug = sanitizeString(req.body?.slug, 40) || nameEn;
      const slug = normalizeRoleSlug(rawSlug);

      if (!nameEn) {
        res.status(400).json({error: msg('রোলের নাম অবশ্যই দিতে হবে।', 'Role name is required.')});
        return;
      }
      if (!slug || slug.length < 2 || !/^[a-z0-9][a-z0-9_-]*$/.test(slug)) {
        res.status(400).json({
          error: msg(
            'রোলের ইংরেজি স্লাগ ২-৪০ অক্ষরের হতে হবে (ইংরেজি অক্ষর, সংখ্যা, _ বা -)।',
            'Role key must be 2-40 characters (letters, numbers, _, -).'
          ),
        });
        return;
      }
      if (findRoleBySlug(slug)) {
        res.status(409).json({
          error: msg(`"${slug}" রোলটি ইতিমধ্যেই বিদ্যমান।`, `Role "${slug}" already exists.`),
        });
        return;
      }

      const permissions = normalizeRolePermissions(req.body?.permissions);
      if (!actorCoversPermissions(req, permissions)) {
        denyEscalation(res);
        return;
      }
      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO roles (slug, nameEn, nameBn, descriptionEn, descriptionBn, isSystem, permissions, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
        )
        .run(slug, nameEn, nameBn, descriptionEn, descriptionBn, JSON.stringify(permissions), now, now);

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'ROLE_CREATE',
        msg(
          `${req.authUser?.username || 'admin'} নতুন কাস্টম রোল তৈরি করেছেন: ${nameEn} (${slug})`,
          `${req.authUser?.username || 'admin'} created custom role ${nameEn} (${slug})`
        ),
        req.authUser?.username || 'admin',
        slug
      );

      const created = findRoleById(Number(info.lastInsertRowid));
      res.status(201).json({role: created, roles: listRoles()});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('রোল তৈরি করা যায়নি।', 'Failed to create role.')});
    }
  });

  app.put('/api/roles/:id', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ রোল আইডি।', 'Invalid role ID.')});
        return;
      }
      const current = findRoleById(id);
      if (!current) {
        res.status(404).json({error: msg('রোল খুঁজে পাওয়া যায়নি।', 'Role not found.')});
        return;
      }

      if (!isActorAdmin(req) && (current.slug === 'admin' || !actorCoversPermissions(req, current.permissions))) {
        denyEscalation(res);
        return;
      }

      const nameEn = sanitizeString(req.body?.nameEn ?? current.nameEn, 60) || current.nameEn;
      const nameBn = sanitizeString(req.body?.nameBn ?? current.nameBn, 60) || nameEn;
      const descriptionEn = sanitizeString(req.body?.descriptionEn ?? current.descriptionEn, 180);
      const descriptionBn = sanitizeString(req.body?.descriptionBn ?? current.descriptionBn, 180);
      const permissions =
        current.slug === 'admin'
          ? {...FULL_ADMIN_PERMISSIONS}
          : normalizeRolePermissions(req.body?.permissions, current.permissions);
      if (!actorCoversPermissions(req, permissions)) {
        denyEscalation(res);
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE roles
         SET nameEn = ?, nameBn = ?, descriptionEn = ?, descriptionBn = ?, permissions = ?, updatedAt = ?
         WHERE id = ?`
      ).run(nameEn, nameBn, descriptionEn, descriptionBn, JSON.stringify(permissions), now, id);

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'ROLE_UPDATE',
        msg(
          `${req.authUser?.username || 'admin'} রোল পারমিশন আপডেট করেছেন: ${current.slug}`,
          `${req.authUser?.username || 'admin'} updated role permissions for ${current.slug}`
        ),
        req.authUser?.username || 'admin',
        current.slug
      );

      const updated = findRoleById(id);
      res.json({role: updated, roles: listRoles()});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('রোল আপডেট করা যায়নি।', 'Failed to update role.')});
    }
  });

  app.delete('/api/roles/:id', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ রোল আইডি।', 'Invalid role ID.')});
        return;
      }
      const current = findRoleById(id);
      if (!current) {
        res.status(404).json({error: msg('রোল খুঁজে পাওয়া যায়নি।', 'Role not found.')});
        return;
      }
      if (current.isSystem || current.slug === 'admin') {
        res.status(409).json({
          error: msg('সিস্টেমের ডিফল্ট রোল মুছে ফেলা যাবে না।', 'Built-in system roles cannot be deleted.'),
        });
        return;
      }
      if (!actorCoversPermissions(req, current.permissions)) {
        denyEscalation(res);
        return;
      }
      const assignedCount = countUsersWithRole(current.slug);
      if (assignedCount > 0) {
        res.status(409).json({
          error: msg(
            `এই রোলে এখনো ${assignedCount} জন ইউজার যুক্ত আছেন। আগে তাদের রোল পরিবর্তন করুন।`,
            `Cannot delete this role while ${assignedCount} user(s) are assigned to it.`
          ),
        });
        return;
      }

      db.prepare('DELETE FROM roles WHERE id = ?').run(id);
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'ROLE_DELETE',
        msg(
          `${req.authUser?.username || 'admin'} কাস্টম রোল মুছে ফেলেছেন: ${current.slug}`,
          `${req.authUser?.username || 'admin'} deleted custom role ${current.slug}`
        ),
        req.authUser?.username || 'admin',
        current.slug
      );
      res.json({success: true, roles: listRoles()});
    } catch {
      res.status(500).json({error: msg('রোল মুছে ফেলা যায়নি।', 'Failed to delete role.')});
    }
  });

  // 0C. Admin User & Access Control Management
  app.get('/api/users', requireAnyPermission([{module: 'users_security', level: 'manage'}]), (req: AuthenticatedRequest, res) => {
    try {
      res.json({users: listScopedUsers(req), roles: listRoles()});
    } catch {
      res.status(500).json({error: msg('ইউজার তালিকা লোড করা যায়নি।', 'Failed to load users.')});
    }
  });

  app.post('/api/users', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const username = sanitizeString(req.body?.username, 40);
      const displayName = sanitizeString(req.body?.displayName, 100);
      const roleSlug = normalizeRoleSlug(req.body?.role);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const isActive = req.body?.isActive !== false ? 1 : 0;
      const mustChangePassword = req.body?.mustChangePassword ? 1 : 0;

      if (!isValidUsername(username)) {
        res.status(400).json({
          error: msg(
            'ইউজারনেম ৩–৪০ অক্ষরের হতে হবে (ইংরেজি অক্ষর, সংখ্যা, _, ., -)।',
            'Username must be 3-40 characters (letters, numbers, _, ., -).'
          ),
        });
        return;
      }
      if (!displayName) {
        res.status(400).json({error: msg('পূর্ণ নাম অবশ্যই দিতে হবে।', 'Display name is required.')});
        return;
      }
      const roleDef = roleSlug ? findRoleBySlug(roleSlug) : null;
      if (!roleDef) {
        res.status(400).json({error: msg('সঠিক রোল নির্বাচন করুন।', 'Select a valid role.')});
        return;
      }
      if (!canManageTargetUser(req, {role: roleDef.slug, permissions: roleDef.permissions})) {
        denyEscalation(res);
        return;
      }
      const pwCheck = validatePasswordStrength(password);
      if (!pwCheck.ok) {
        res.status(400).json({error: pwCheck.message});
        return;
      }

      if (findUserByUsername(username)) {
        res.status(409).json({
          error: msg(`এই ইউজারনেম (${username}) ইতিমধ্যেই ব্যবহৃত হচ্ছে।`, `Username "${username}" already exists.`),
        });
        return;
      }

      const allowedDepartments =
        roleDef.slug === 'admin' ? [] : parseAllowedDepartments(req.body?.allowedDepartments);
      if (!isDepartmentScopeCovered(actorDeptScope(req), allowedDepartments)) {
        denyEscalation(res);
        return;
      }

      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO users (
             username, displayName, role, passwordHash, isActive, allowedDepartments,
             mustChangePassword, failedLoginAttempts, lockedUntil, lastLoginAt, tokenVersion, createdAt, updatedAt
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, 1, ?, ?)`
        )
        .run(
          username,
          displayName,
          roleDef.slug,
          hashPassword(password),
          isActive,
          JSON.stringify(allowedDepartments),
          mustChangePassword,
          now,
          now
        );

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'USER_CREATE',
        msg(
          `${req.authUser?.username || 'admin'} নতুন ইউজার যুক্ত করেছেন: ${username} (${roleDef.slug})`,
          `${req.authUser?.username || 'admin'} created user ${username} (${roleDef.slug})`
        ),
        req.authUser?.username || 'admin',
        username
      );

      const created = findUserById(Number(info.lastInsertRowid));
      res.status(201).json({
        user: created ? toAuthUser(created) : null,
        users: listScopedUsers(req),
      });
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('ইউজার তৈরি করা যায়নি।', 'Failed to create user.')});
    }
  });

  app.put('/api/users/:id', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ ইউজার আইডি।', 'Invalid user ID.')});
        return;
      }
      const current = findUserById(id);
      if (!current) {
        res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
        return;
      }
      if (!canManageTargetUser(req, current)) {
        denyEscalation(res);
        return;
      }

      const displayName = sanitizeString(req.body?.displayName ?? current.displayName, 100);
      const requestedRoleSlug =
        req.body?.role !== undefined ? normalizeRoleSlug(req.body.role) : current.role;
      const roleDef = requestedRoleSlug ? findRoleBySlug(requestedRoleSlug) : null;
      const isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : current.isActive;
      const newPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      const mustChangePassword =
        req.body?.mustChangePassword !== undefined
          ? Boolean(req.body.mustChangePassword)
          : current.mustChangePassword;

      if (!displayName) {
        res.status(400).json({error: msg('পূর্ণ নাম খালি রাখা যাবে না।', 'Display name cannot be empty.')});
        return;
      }
      if (!roleDef) {
        res.status(400).json({error: msg('সঠিক রোল নির্বাচন করুন।', 'Select a valid role.')});
        return;
      }
      if (!canManageTargetUser(req, {role: roleDef.slug, permissions: roleDef.permissions})) {
        denyEscalation(res);
        return;
      }
      if (newPassword) {
        const pwCheck = validatePasswordStrength(newPassword);
        if (!pwCheck.ok) {
          res.status(400).json({error: pwCheck.message});
          return;
        }
      }

      const wasActiveAdmin = current.role === 'admin' && current.isActive;
      const willBeActiveAdmin = roleDef.slug === 'admin' && isActive;
      if (wasActiveAdmin && !willBeActiveAdmin && countActiveAdmins() <= 1) {
        res.status(409).json({
          error: msg(
            'সিস্টেমে অন্তত একজন সক্রিয় অ্যাডমিন থাকতে হবে।',
            'Cannot deactivate or demote the last active Admin account.'
          ),
        });
        return;
      }
      if (req.authUser?.id === id && !isActive) {
        res.status(409).json({
          error: msg('আপনি নিজের অ্যাকাউন্ট নিষ্ক্রিয় করতে পারবেন না।', 'You cannot deactivate your own account.'),
        });
        return;
      }

      const allowedDepartments =
        roleDef.slug === 'admin'
          ? []
          : req.body?.allowedDepartments !== undefined
            ? parseAllowedDepartments(req.body.allowedDepartments)
            : current.allowedDepartments;
      if (!isDepartmentScopeCovered(actorDeptScope(req), allowedDepartments)) {
        denyEscalation(res);
        return;
      }

      const passwordHash = newPassword ? hashPassword(newPassword) : current.passwordHash;
      const shouldBumpTokenVersion = Boolean(newPassword) || !isActive || roleDef.slug !== current.role;
      const tokenVersion = shouldBumpTokenVersion ? current.tokenVersion + 1 : current.tokenVersion;
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE users
         SET displayName = ?, role = ?, passwordHash = ?, isActive = ?, allowedDepartments = ?,
             mustChangePassword = ?, tokenVersion = ?, updatedAt = ?
         WHERE id = ?`
      ).run(
        displayName,
        roleDef.slug,
        passwordHash,
        isActive ? 1 : 0,
        JSON.stringify(allowedDepartments),
        mustChangePassword ? 1 : 0,
        tokenVersion,
        now,
        id
      );

      if (shouldBumpTokenVersion) {
        const keepSelfSession =
          req.authUser?.id === id && isActive && roleDef.slug === current.role;
        revokeAllSessionsForUser(id, keepSelfSession ? req.authSessionJti : undefined);
      }

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'USER_UPDATE',
        msg(
          `${req.authUser?.username || 'admin'} ইউজার আপডেট করেছেন: ${current.username} (${roleDef.slug})`,
          `${req.authUser?.username || 'admin'} updated user ${current.username} (${roleDef.slug})`
        ),
        req.authUser?.username || 'admin',
        current.username
      );

      const updated = findUserById(id);
      res.json({
        user: updated ? toAuthUser(updated) : null,
        users: listScopedUsers(req),
      });
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('ইউজার আপডেট করা যায়নি।', 'Failed to update user.')});
    }
  });

  app.post('/api/users/:id/toggle-status', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ ইউজার আইডি।', 'Invalid user ID.')});
        return;
      }
      const current = findUserById(id);
      if (!current) {
        res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
        return;
      }
      if (!canManageTargetUser(req, current)) {
        denyEscalation(res);
        return;
      }
      const nextActive = !current.isActive;
      if (req.authUser?.id === id && !nextActive) {
        res.status(409).json({
          error: msg('আপনি নিজের অ্যাকাউন্ট নিষ্ক্রিয় করতে পারবেন না।', 'You cannot deactivate your own account.'),
        });
        return;
      }
      if (current.role === 'admin' && current.isActive && !nextActive && countActiveAdmins() <= 1) {
        res.status(409).json({
          error: msg(
            'সিস্টেমে অন্তত একজন সক্রিয় অ্যাডমিন থাকতে হবে।',
            'Cannot deactivate the last active Admin account.'
          ),
        });
        return;
      }

      const nextVersion = nextActive ? current.tokenVersion : current.tokenVersion + 1;
      db.prepare(
        'UPDATE users SET isActive = ?, tokenVersion = ?, updatedAt = ? WHERE id = ?'
      ).run(nextActive ? 1 : 0, nextVersion, new Date().toISOString(), id);

      if (!nextActive) {
        revokeAllSessionsForUser(id);
      }

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'USER_STATUS_TOGGLE',
        msg(
          `${req.authUser?.username || 'admin'} ইউজার ${current.username}-কে ${nextActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করেছেন`,
          `${req.authUser?.username || 'admin'} ${nextActive ? 'activated' : 'deactivated'} user ${current.username}`
        ),
        req.authUser?.username || 'admin',
        current.username
      );
      res.json({users: listScopedUsers(req)});
    } catch {
      res.status(500).json({error: msg('অবস্থা পরিবর্তন করা যায়নি।', 'Failed to toggle user status.')});
    }
  });

  app.post('/api/users/:id/unlock', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const current = Number.isInteger(id) && id > 0 ? findUserById(id) : null;
      if (!current) {
        res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
        return;
      }
      if (!canManageTargetUser(req, current)) {
        denyEscalation(res);
        return;
      }
      db.prepare(
        'UPDATE users SET failedLoginAttempts = 0, lockedUntil = NULL, updatedAt = ? WHERE id = ?'
      ).run(new Date().toISOString(), id);
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'USER_UNLOCK',
        msg(
          `${req.authUser?.username || 'admin'} ইউজার ${current.username}-এর লকআউট আনলক করেছেন`,
          `${req.authUser?.username || 'admin'} unlocked user ${current.username}`
        ),
        req.authUser?.username || 'admin',
        current.username
      );
      res.json({users: listScopedUsers(req)});
    } catch {
      res.status(500).json({error: msg('অ্যাকাউন্ট আনলক করা যায়নি।', 'Failed to unlock user.')});
    }
  });

  app.post('/api/users/:id/force-password-reset', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const current = Number.isInteger(id) && id > 0 ? findUserById(id) : null;
      if (!current) {
        res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
        return;
      }
      if (!canManageTargetUser(req, current)) {
        denyEscalation(res);
        return;
      }
      if (req.authUser?.id === id) {
        res.status(409).json({
          error: msg(
            'নিজের অ্যাকাউন্টে ফোর্স পাসওয়ার্ড রিসেট ব্যবহার না করে হেডার থেকে পাসওয়ার্ড পরিবর্তন করুন।',
            'Use Change Password from the header for your own account.'
          ),
        });
        return;
      }

      const tempPassword = typeof req.body?.tempPassword === 'string' ? req.body.tempPassword : '';
      let passwordHash = current.passwordHash;
      if (tempPassword) {
        const pwCheck = validatePasswordStrength(tempPassword);
        if (!pwCheck.ok) {
          res.status(400).json({error: pwCheck.message});
          return;
        }
        passwordHash = hashPassword(tempPassword);
      }

      const nextVersion = current.tokenVersion + 1;
      db.prepare(
        `UPDATE users
         SET passwordHash = ?, mustChangePassword = 1, tokenVersion = ?, updatedAt = ?
         WHERE id = ?`
      ).run(passwordHash, nextVersion, new Date().toISOString(), id);

      revokeAllSessionsForUser(id);

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'USER_FORCE_RESET',
        msg(
          `${req.authUser?.username || 'admin'} ইউজার ${current.username}-এর জন্য বাধ্যতামূলক পাসওয়ার্ড পরিবর্তন সেট করেছেন`,
          `${req.authUser?.username || 'admin'} required password change on next sign-in for ${current.username}`
        ),
        req.authUser?.username || 'admin',
        current.username
      );
      res.json({users: listScopedUsers(req)});
    } catch {
      res.status(500).json({error: msg('ফোর্স পাসওয়ার্ড রিসেট সেট করা যায়নি।', 'Failed to force password reset.')});
    }
  });

  app.post('/api/users/:id/reset-2fa', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const current = Number.isInteger(id) && id > 0 ? findUserById(id) : null;
      if (!current) {
        res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
        return;
      }
      if (!canManageTargetUser(req, current)) {
        denyEscalation(res);
        return;
      }
      if (!current.totpEnabled) {
        res.status(400).json({error: msg('এই ইউজারের অ্যাকাউন্টে ২এফএ চালু নেই।', '2FA is not enabled for this user.')});
        return;
      }

      const nextVersion = current.tokenVersion + 1;
      db.prepare(
        `UPDATE users
         SET totpEnabled = 0, totpSecretEnc = NULL, totpBackupCodesHash = '[]', totpEnabledAt = NULL, tokenVersion = ?, updatedAt = ?
         WHERE id = ?`
      ).run(nextVersion, new Date().toISOString(), id);

      if (req.authUser?.id !== id) {
        revokeAllSessionsForUser(id);
      }

      const meta = extractClientMeta(req);
      recordLoginHistory({
        userId: current.id,
        username: current.username,
        eventType: 'TOTP_RESET',
        details: `2FA reset by admin (${req.authUser?.username || 'admin'})`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'USER_2FA_RESET',
        msg(
          `${req.authUser?.username || 'admin'} ইউজার ${current.username}-এর ২এফএ (2FA) রিসেট করেছেন`,
          `${req.authUser?.username || 'admin'} reset 2FA for user ${current.username}`
        ),
        req.authUser?.username || 'admin',
        current.username
      );

      res.json({users: listScopedUsers(req)});
    } catch {
      res.status(500).json({error: msg('২এফএ রিসেট করা যায়নি।', 'Failed to reset user 2FA.')});
    }
  });

  app.post('/api/users/:id/revoke-sessions', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const current = Number.isInteger(id) && id > 0 ? findUserById(id) : null;
      if (!current) {
        res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
        return;
      }
      if (!canManageTargetUser(req, current)) {
        denyEscalation(res);
        return;
      }
      const exceptJti = req.authUser?.id === id ? req.authSessionJti : undefined;
      const revokedCount = revokeAllSessionsForUser(id, exceptJti);
      const meta = extractClientMeta(req);
      recordLoginHistory({
        userId: current.id,
        username: current.username,
        eventType: 'SESSION_REVOKED',
        details: `${revokedCount} active session(s) signed out by ${req.authUser?.username || 'admin'}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'SESSION_REVOKE_ALL',
        msg(
          `${req.authUser?.username || 'admin'} ইউজার ${current.username}-এর ${revokedCount}টি সেশন লগআউট করেছেন`,
          `${req.authUser?.username || 'admin'} signed out ${revokedCount} active session(s) for ${current.username}`
        ),
        req.authUser?.username || 'admin',
        current.username
      );
      res.json({
        revokedCount,
        sessions: listScopedSessions(req),
      });
    } catch {
      res.status(500).json({error: msg('সেশন বাতিল করা যায়নি।', 'Failed to revoke user sessions.')});
    }
  });

  app.delete('/api/users/:id', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ ইউজার আইডি।', 'Invalid user ID.')});
        return;
      }
      if (req.authUser?.id === id) {
        res.status(409).json({
          error: msg('আপনি নিজের অ্যাকাউন্ট মুছে ফেলতে পারবেন না।', 'You cannot delete your own active account.'),
        });
        return;
      }
      const current = findUserById(id);
      if (!current) {
        res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
        return;
      }
      if (!canManageTargetUser(req, current)) {
        denyEscalation(res);
        return;
      }
      if (current.role === 'admin' && current.isActive && countActiveAdmins() <= 1) {
        res.status(409).json({
          error: msg(
            'সিস্টেমের শেষ সক্রিয় অ্যাডমিন অ্যাকাউন্ট মুছে ফেলা যাবে না।',
            'Cannot delete the last active Admin account.'
          ),
        });
        return;
      }

      revokeAllSessionsForUser(id);
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'USER_DELETE',
        msg(
          `${req.authUser?.username || 'admin'} ইউজার মুছে ফেলেছেন: ${current.username}`,
          `${req.authUser?.username || 'admin'} deleted user ${current.username}`
        ),
        req.authUser?.username || 'admin',
        current.username
      );
      res.json({success: true, users: listScopedUsers(req)});
    } catch {
      res.status(500).json({error: msg('ইউজার মুছে ফেলা যায়নি।', 'Failed to delete user.')});
    }
  });

  // 0D. Active Sessions & Security Logs (System Admin)
  app.get('/api/sessions', requireAnyPermission([{module: 'users_security', level: 'manage'}]), (req: AuthenticatedRequest, res) => {
    try {
      res.json({sessions: listScopedSessions(req)});
    } catch {
      res.status(500).json({error: msg('অ্যাক্টিভ সেশন লোড করা যায়নি।', 'Failed to load active sessions.')});
    }
  });

  app.post('/api/sessions/revoke-other', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      if (!isActorAdmin(req)) {
        denyEscalation(res);
        return;
      }
      const revokedCount = revokeOtherSessionsExcept(req.authSessionJti);
      const meta = extractClientMeta(req);
      recordLoginHistory({
        userId: req.authUser?.id ?? null,
        username: req.authUser?.username || 'admin',
        eventType: 'SESSION_REVOKED',
        details: `${revokedCount} other active session(s) signed out by ${req.authUser?.username || 'admin'}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'SESSION_REVOKE_OTHERS',
        msg(
          `${req.authUser?.username || 'admin'} বর্তমান সেশন বাদে অন্য ${revokedCount}টি সক্রিয় সেশন লগআউট করেছেন`,
          `${req.authUser?.username || 'admin'} signed out ${revokedCount} other active session(s)`
        ),
        req.authUser?.username || 'admin',
        ''
      );
      res.json({
        revokedCount,
        sessions: listActiveSessions(req.authSessionJti),
      });
    } catch {
      res.status(500).json({error: msg('অন্যান্য সেশন বাতিল করা যায়নি।', 'Failed to revoke other sessions.')});
    }
  });

  app.delete('/api/sessions/:jti', requireAnyPermission([{module: 'users_security', level: 'manage'}]), requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const jti = sanitizeString(req.params.jti, 80);
      if (!jti) {
        res.status(400).json({error: msg('অবৈধ সেশন আইডি।', 'Invalid session ID.')});
        return;
      }
      if (jti === req.authSessionJti) {
        res.status(409).json({
          error: msg(
            'আপনার নিজের বর্তমান সেশন এখান থেকে বাতিল করতে পারবেন না; হেডার থেকে Sign Out ব্যবহার করুন।',
            'Cannot revoke your current active session here; use Sign Out in the header.'
          ),
        });
        return;
      }
      const existingSession = findActiveSessionByJti(jti);
      if (!existingSession) {
        res.status(404).json({error: msg('সক্রিয় সেশনটি খুঁজে পাওয়া যায়নি।', 'Active session not found.')});
        return;
      }
      if (!isActorAdmin(req)) {
        const targetRole = findRoleBySlug(existingSession.role);
        const targetUser = findUserById(existingSession.userId);
        if (
          existingSession.role === 'admin' ||
          (targetRole && !actorCoversPermissions(req, targetRole.permissions)) ||
          (actorDeptScope(req) && (!targetUser || !canManageTargetUser(req, targetUser)))
        ) {
          denyEscalation(res);
          return;
        }
      }
      const result = revokeSessionByJti(jti);
      if (result.changed === 0) {
        res.status(404).json({error: msg('সক্রিয় সেশনটি খুঁজে পাওয়া যায়নি।', 'Active session not found.')});
        return;
      }
      const meta = extractClientMeta(req);
      recordLoginHistory({
        userId: result.session?.userId ?? null,
        username: result.session?.username || 'unknown',
        eventType: 'SESSION_REVOKED',
        details: `Session revoked remotely by ${req.authUser?.username || 'admin'}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'SESSION_REVOKED',
        msg(
          `${req.authUser?.username || 'admin'} ইউজার ${result.session?.username || ''}-এর একটি সেশন বাতিল করেছেন`,
          `${req.authUser?.username || 'admin'} revoked a session for ${result.session?.username || ''}`
        ),
        req.authUser?.username || 'admin',
        result.session?.username || ''
      );
      res.json({success: true, sessions: listScopedSessions(req)});
    } catch {
      res.status(500).json({error: msg('সেশন বাতিল করা যায়নি।', 'Failed to revoke session.')});
    }
  });

  app.get('/api/security/logs', requireAnyPermission([{module: 'users_security', level: 'manage'}]), (req: AuthenticatedRequest, res) => {
    try {
      const rawLimit = Number(req.query.limit);
      const limit =
        Number.isFinite(rawLimit) && rawLimit > 0
          ? Math.min(LOG_DISPLAY_LIMITS.securityLogsApi, Math.floor(rawLimit))
          : LOG_DISPLAY_LIMITS.securityLogsApi;
      const username = typeof req.query.username === 'string' ? req.query.username.trim().slice(0, 60) : '';
      const rawUserId = Number(req.query.userId);
      const userId = Number.isFinite(rawUserId) && rawUserId > 0 ? Math.floor(rawUserId) : null;

      const scope = actorDeptScope(req);
      if (scope) {
        const scopedUsers = listScopedUsers(req);
        const allowedUserIds = new Set(scopedUsers.map((u) => u.id));
        const allowedUsernames = new Set(scopedUsers.map((u) => u.username.toLowerCase()));
        if (
          (username && !allowedUsernames.has(username.toLowerCase())) ||
          (userId !== null && !allowedUserIds.has(userId))
        ) {
          res.json({loginHistory: [], securityAuditLogs: []});
          return;
        }
        const fetchLimit = LOG_DISPLAY_LIMITS.securityLogsApi;
        const loginHistory = listLoginHistory(
          fetchLimit,
          username || userId ? {userId, username} : undefined
        )
          .filter(
            (entry) =>
              (entry.userId !== null && allowedUserIds.has(entry.userId)) ||
              allowedUsernames.has(entry.username.toLowerCase())
          )
          .slice(0, limit);
        const securityAuditLogs = listSecurityAuditLogs(
          fetchLimit,
          username ? {username} : undefined
        )
          .filter((entry) => {
            const action = entry.action.toUpperCase();
            if (action.startsWith('ROLE_')) {
              return Boolean(entry.actorUsername) && allowedUsernames.has(entry.actorUsername.toLowerCase());
            }
            if (entry.targetUsername) {
              return allowedUsernames.has(entry.targetUsername.toLowerCase());
            }
            return Boolean(entry.actorUsername) && allowedUsernames.has(entry.actorUsername.toLowerCase());
          })
          .slice(0, limit);
        res.json({loginHistory, securityAuditLogs});
        return;
      }

      res.json({
        loginHistory: listLoginHistory(limit, username || userId ? {userId, username} : undefined),
        securityAuditLogs: listSecurityAuditLogs(limit, username ? {username} : undefined),
      });
    } catch {
      res.status(500).json({error: msg('সিকিউরিটি লগ লোড করা যায়নি।', 'Failed to load security logs.')});
    }
  });
}
