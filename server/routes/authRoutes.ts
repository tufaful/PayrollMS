import type {MessageFn} from '../rbac.ts';
import crypto from 'node:crypto';
import {
  buildOtpAuthUri,
  clearSessionCookie,
  decryptTotpSecret,
  encryptTotpSecret,
  extractClientMeta,
  generateBackupCodes,
  generateTotpSecret,
  getConfiguredAdminPasscode,
  hashBackupCodes,
  hashPassword,
  issueTrackedSession,
  LOGIN_CHALLENGE_TTL_MS,
  LOGIN_LOCKOUT_MS,
  MAX_FAILED_LOGIN_ATTEMPTS,
  PASSWORD_RESET_TOKEN_TTL_MS,
  resolveOptionalSessionUser,
  setSessionCookie,
  signLoginChallengeToken,
  signPasswordResetToken,
  signReauthToken,
  signTotpSetupToken,
  validatePasswordStrength,
  verifyAndConsumeBackupCode,
  verifyConstantTimePasscode,
  verifyLoginChallengeToken,
  verifyPassword,
  verifyPasswordResetToken,
  verifyTotpCode,
  verifyTotpSetupToken,
  type AuthenticatedRequest,
} from '../auth.ts';
import {isValidUsername, sanitizeString} from '../httpHelpers.ts';
import {
  addAuditLog,
  consumeLoginChallenge,
  countUsers,
  createLoginChallenge,
  db,
  findActiveLoginChallenge,
  findUserById,
  findUserByUsername,
  getSettings,
  getCurrentDataRevision,
  incrementLoginChallengeFailure,
  recordLoginHistory,
  revokeAllSessionsForUser,
  revokeSessionByJti,
  toAuthUser,
} from '../db.ts';
import {clearAuthFailures, isAuthRateLimited, recordAuthFailure} from '../security.ts';
import {FULL_ADMIN_PERMISSIONS, getMonthKey, type AuthUser} from '../../src/shared/payrollEngine.ts';
import {type Express} from 'express';

export function registerPublicAuthRoutes(app: Express, msg: MessageFn): void {
  // 0. Public Healthcheck & Authentication Endpoints
  app.get('/api/health', (_req, res) => {
    try {
      db.prepare('SELECT 1').get();
      res.json({ok: true, status: 'healthy'});
    } catch {
      res.status(500).json({ok: false, status: 'unhealthy'});
    }
  });

  app.get('/api/auth/status', (_req, res) => {
    try {
      const settings = getSettings();
      const envPasscode = getConfiguredAdminPasscode();
      const needsSetup = !envPasscode && countUsers() === 0;
      res.json({
        needsSetup,
        language: settings.language,
        factoryName: settings.factoryName,
      });
    } catch {
      res.status(500).json({error: msg('সার্ভার স্ট্যাটাস লোড করা যায়নি।', 'Failed to load server status.')});
    }
  });

  app.get('/api/auth/session', (req, res) => {
    try {
      const user = resolveOptionalSessionUser(req);
      if (!user) {
        res.json({authenticated: false, user: null});
        return;
      }
      res.json({authenticated: true, user});
    } catch {
      res.json({authenticated: false, user: null});
    }
  });

  app.post('/api/auth/setup-admin', (req, res) => {
    const meta = extractClientMeta(req);
    const rateKey = `setup:${meta.ipAddress || 'unknown'}`;
    const rateStatus = isAuthRateLimited(rateKey);
    if (rateStatus.limited) {
      res.status(429).json({
        error: msg(
          `অতিরিক্ত চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। ${rateStatus.remainingMins} মিনিট পর আবার চেষ্টা করুন।`,
          `Too many attempts. Please wait ${rateStatus.remainingMins} minute(s) and try again.`
        ),
      });
      return;
    }
    try {
      const envPasscode = getConfiguredAdminPasscode();
      if (envPasscode) {
        recordAuthFailure(rateKey);
        res.status(409).json({
          error: msg(
            'সার্ভার কনফিগারেশনে ইতিমধ্যেই অ্যাডমিন পাসকোড নির্ধারিত আছে। সাইন ইন করুন।',
            'Admin passcode is configured on the server. Please sign in.'
          ),
        });
        return;
      }

      const username = sanitizeString(req.body?.username, 40) || 'admin';
      const displayName = sanitizeString(req.body?.displayName, 100) || 'System Admin';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!isValidUsername(username)) {
        res.status(400).json({
          error: msg(
            'ইউজারনেম ৩–৪০ অক্ষরের হতে হবে (শুধু ইংরেজি অক্ষর, সংখ্যা, _, ., -)।',
            'Username must be 3-40 characters (letters, numbers, _, ., -).'
          ),
        });
        return;
      }

      const pwCheck = validatePasswordStrength(password);
      if (!pwCheck.ok) {
        res.status(400).json({error: pwCheck.message});
        return;
      }

      const passwordHash = hashPassword(password);
      const now = new Date().toISOString();
      let createdId = 0;

      db.exec('BEGIN IMMEDIATE');
      try {
        if (countUsers() > 0) {
          db.exec('ROLLBACK');
          res.status(409).json({
            error: msg(
              'অ্যাডমিন অ্যাকাউন্ট ইতিমধ্যেই তৈরি হয়েছে। অনুগ্রহ করে সাইন ইন করুন।',
              'Initial admin account has already been claimed. Please sign in.'
            ),
          });
          return;
        }

        const info = db
          .prepare(
            `INSERT INTO users (
               username, displayName, role, passwordHash, isActive, allowedDepartments,
               mustChangePassword, failedLoginAttempts, lockedUntil, lastLoginAt, tokenVersion, createdAt, updatedAt
             ) VALUES (?, ?, 'admin', ?, 1, '[]', 0, 0, NULL, ?, 1, ?, ?)`
          )
          .run(username, displayName, passwordHash, now, now, now);
        createdId = Number(info.lastInsertRowid);

        addAuditLog(
          getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
          'AUTH_ADMIN_SETUP',
          msg(`প্রাথমিক অ্যাডমিন অ্যাকাউন্ট তৈরি করা হয়েছে: ${username}`, `Initial admin account created: ${username}`),
          username,
          username
        );
        db.exec('COMMIT');
      } catch (e) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // Ignore rollback if already rolled back
        }
        throw e;
      }

      const createdUser = findUserById(createdId);
      if (!createdUser) {
        res.status(500).json({error: msg('অ্যাকাউন্ট তৈরি করা যায়নি।', 'Failed to create admin account.')});
        return;
      }
      const authUser = toAuthUser(createdUser);
      const {token} = issueTrackedSession({
        user: authUser,
        tokenVersion: createdUser.tokenVersion,
        req,
        isEnvAdmin: false,
      });
      recordLoginHistory({
        userId: authUser.id,
        username: authUser.username,
        eventType: 'LOGIN_SUCCESS',
        details: 'Initial admin account setup & sign-in',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      clearAuthFailures(rateKey);
      setSessionCookie(res, token, req);
      res.status(201).json({token, user: authUser});
    } catch (err) {
      recordAuthFailure(rateKey);
      console.error('Admin setup error:', err);
      res.status(400).json({
        error: msg('অ্যাডমিন সেটআপ ব্যর্থ হয়েছে।', 'Admin setup failed.'),
      });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const username = sanitizeString(req.body?.username, 40);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const meta = extractClientMeta(req);

      if (!username || !password) {
        res.status(400).json({
          error: msg('ইউজারনেম এবং পাসওয়ার্ড উভয়ই লিখুন।', 'Username and password are required.'),
        });
        return;
      }

      const rateKey = `${meta.ipAddress || 'unknown'}:${username.toLowerCase()}`;
      const rateStatus = isAuthRateLimited(rateKey);
      if (rateStatus.limited) {
        res.status(429).json({
          error: msg(
            `অতিরিক্ত ভুল লগইন চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। ${rateStatus.remainingMins} মিনিট পর আবার চেষ্টা করুন।`,
            `Too many failed sign-in attempts. Please wait ${rateStatus.remainingMins} minute(s) and try again.`
          ),
        });
        return;
      }

      const envPasscode = getConfiguredAdminPasscode();
      if (envPasscode && username.toLowerCase() === 'admin') {
        const existingAdmin = findUserByUsername('admin');
        const matchesEnvPasscode = verifyConstantTimePasscode(password, envPasscode);
        const matchesDbPassword = existingAdmin
          ? verifyPassword(password, existingAdmin.passwordHash)
          : false;

        if (existingAdmin && existingAdmin.lockedUntil && !matchesEnvPasscode) {
          const lockExpiry = Date.parse(existingAdmin.lockedUntil);
          if (Number.isFinite(lockExpiry) && lockExpiry > Date.now()) {
            const remainingMins = Math.max(1, Math.ceil((lockExpiry - Date.now()) / 60_000));
            res.status(423).json({
              error: msg(
                `অতিরিক্ত ভুল পাসওয়ার্ডের কারণে অ্যাকাউন্টটি সাময়িকভাবে লক করা আছে। ${remainingMins} মিনিট পর চেষ্টা করুন।`,
                `Account temporarily locked due to too many failed attempts. Try again in ${remainingMins} minute(s).`
              ),
            });
            return;
          }
        }

        if (existingAdmin && !existingAdmin.isActive && (matchesEnvPasscode || matchesDbPassword)) {
          recordLoginHistory({
            userId: existingAdmin.id,
            username: existingAdmin.username,
            eventType: 'LOGIN_FAILED',
            details: 'Attempted sign-in on deactivated admin account',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          res.status(403).json({
            error: msg(
              'এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। অ্যাডমিনের সাথে যোগাযোগ করুন।',
              'This account has been deactivated. Contact an administrator.'
            ),
          });
          return;
        }

        if (matchesEnvPasscode || (matchesDbPassword && existingAdmin?.isActive)) {
          clearAuthFailures(rateKey);
          const now = new Date().toISOString();
          if (existingAdmin && existingAdmin.totpEnabled && existingAdmin.totpSecretEnc) {
            const challengeId = crypto.randomUUID();
            createLoginChallenge({
              id: challengeId,
              userId: existingAdmin.id,
              username: existingAdmin.username,
              isEnvAdmin: false,
              expiresAt: new Date(Date.now() + LOGIN_CHALLENGE_TTL_MS).toISOString(),
            });
            res.json({
              requires2fa: true,
              challengeToken: signLoginChallengeToken(challengeId, existingAdmin.id),
              username: existingAdmin.username,
              backupCodesRemaining: existingAdmin.totpBackupCodesHash.length,
            });
            return;
          }
          if (existingAdmin) {
            db.prepare('UPDATE users SET failedLoginAttempts = 0, lockedUntil = NULL, lastLoginAt = ? WHERE id = ?').run(
              now,
              existingAdmin.id
            );
          }
          const refreshedAdmin = existingAdmin ? findUserById(existingAdmin.id) : null;
          const authUser: AuthUser = refreshedAdmin
            ? toAuthUser(refreshedAdmin)
            : {
                id: 0,
                username: 'admin',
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
                lastLoginAt: now,
                totpEnabled: false,
                totpBackupCodesRemaining: 0,
                totpEnabledAt: null,
                createdAt: now,
                updatedAt: now,
              };
          const {token} = issueTrackedSession({
            user: authUser,
            tokenVersion: refreshedAdmin?.tokenVersion ?? 1,
            req,
            isEnvAdmin: !refreshedAdmin,
          });
          recordLoginHistory({
            userId: authUser.id || null,
            username: authUser.username,
            eventType: 'LOGIN_SUCCESS',
            details: matchesDbPassword ? 'Signed in with Password' : 'Signed in via server ADMIN_PASSCODE',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          setSessionCookie(res, token, req);
          res.json({token, user: authUser});
          return;
        }

        recordAuthFailure(rateKey);
        recordLoginHistory({
          userId: existingAdmin?.id || null,
          username,
          eventType: 'LOGIN_FAILED',
          details: 'Invalid admin password or passcode',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(401).json({
          error: msg('ইউজারনেম বা পাসওয়ার্ড সঠিক নয়।', 'Invalid username or password.'),
        });
        return;
      }

      const userRow = findUserByUsername(username);

      if (userRow && userRow.lockedUntil) {
        const lockExpiry = Date.parse(userRow.lockedUntil);
        if (Number.isFinite(lockExpiry) && lockExpiry > Date.now()) {
          const remainingMins = Math.max(1, Math.ceil((lockExpiry - Date.now()) / 60_000));
          recordLoginHistory({
            userId: userRow.id,
            username: userRow.username,
            eventType: 'ACCOUNT_LOCKED',
            details: `Blocked attempt while account locked (${remainingMins}m remaining)`,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          res.status(423).json({
            error: msg(
              `অতিরিক্ত ভুল পাসওয়ার্ডের কারণে অ্যাকাউন্টটি সাময়িকভাবে লক করা আছে। ${remainingMins} মিনিট পর চেষ্টা করুন অথবা অ্যাডমিনকে আনলক করতে বলুন।`,
              `Account temporarily locked due to too many failed attempts. Try again in ${remainingMins} minute(s) or ask an Admin to unlock.`
            ),
          });
          return;
        }
      }

      if (!userRow || !verifyPassword(password, userRow.passwordHash)) {
        recordAuthFailure(rateKey);
        if (userRow) {
          const nextAttempts =
            userRow.lockedUntil && Date.parse(userRow.lockedUntil) <= Date.now()
              ? 1
              : userRow.failedLoginAttempts + 1;
          if (nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
            const lockedUntil = new Date(Date.now() + LOGIN_LOCKOUT_MS).toISOString();
            db.prepare('UPDATE users SET failedLoginAttempts = ?, lockedUntil = ? WHERE id = ?').run(
              nextAttempts,
              lockedUntil,
              userRow.id
            );
            recordLoginHistory({
              userId: userRow.id,
              username: userRow.username,
              eventType: 'ACCOUNT_LOCKED',
              details: `Locked for 15 minutes after ${nextAttempts} failed login attempts`,
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
            });
            addAuditLog(
              getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
              'AUTH_LOCKOUT',
              msg(
                `${nextAttempts} বার ভুল পাসওয়ার্ডের কারণে ${userRow.username} অ্যাকাউন্ট ১৫ মিনিটের জন্য লক হয়েছে`,
                `Locked ${userRow.username} for 15 minutes after ${nextAttempts} failed attempts`
              ),
              userRow.username,
              userRow.username
            );
            res.status(423).json({
              error: msg(
                'পরপর ৫ বার ভুল পাসওয়ার্ড দেওয়ার কারণে অ্যাকাউন্টটি ১৫ মিনিটের জন্য লক করা হয়েছে।',
                'Account locked for 15 minutes after 5 consecutive failed sign-in attempts.'
              ),
            });
            return;
          }
          db.prepare('UPDATE users SET failedLoginAttempts = ?, lockedUntil = NULL WHERE id = ?').run(
            nextAttempts,
            userRow.id
          );
          recordLoginHistory({
            userId: userRow.id,
            username: userRow.username,
            eventType: 'LOGIN_FAILED',
            details: `Invalid password (attempt ${nextAttempts} of ${MAX_FAILED_LOGIN_ATTEMPTS})`,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
        } else {
          recordLoginHistory({
            userId: null,
            username,
            eventType: 'LOGIN_FAILED',
            details: 'Unknown username',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
        }
        res.status(401).json({
          error: msg('ইউজারনেম বা পাসওয়ার্ড সঠিক নয়।', 'Invalid username or password.'),
        });
        return;
      }

      if (!userRow.isActive) {
        recordLoginHistory({
          userId: userRow.id,
          username: userRow.username,
          eventType: 'LOGIN_FAILED',
          details: 'Attempted sign-in on deactivated account',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(403).json({
          error: msg(
            'এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। অ্যাডমিনের সাথে যোগাযোগ করুন।',
            'This account has been deactivated. Contact an administrator.'
          ),
        });
        return;
      }

      clearAuthFailures(rateKey);

      if (userRow.totpEnabled && userRow.totpSecretEnc) {
        const challengeId = crypto.randomUUID();
        createLoginChallenge({
          id: challengeId,
          userId: userRow.id,
          username: userRow.username,
          isEnvAdmin: false,
          expiresAt: new Date(Date.now() + LOGIN_CHALLENGE_TTL_MS).toISOString(),
        });
        res.json({
          requires2fa: true,
          challengeToken: signLoginChallengeToken(challengeId, userRow.id),
          username: userRow.username,
          backupCodesRemaining: userRow.totpBackupCodesHash.length,
        });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        'UPDATE users SET failedLoginAttempts = 0, lockedUntil = NULL, lastLoginAt = ? WHERE id = ?'
      ).run(now, userRow.id);

      const freshUser = findUserById(userRow.id) || userRow;
      const authUser = toAuthUser(freshUser);
      const {token} = issueTrackedSession({
        user: authUser,
        tokenVersion: freshUser.tokenVersion,
        req,
        isEnvAdmin: false,
      });
      recordLoginHistory({
        userId: authUser.id,
        username: authUser.username,
        eventType: 'LOGIN_SUCCESS',
        details: authUser.mustChangePassword
          ? 'Signed in (password reset required)'
          : 'Signed in successfully',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      setSessionCookie(res, token, req);
      res.json({token, user: authUser});
    } catch {
      res.status(500).json({error: msg('লগইন করা যায়নি।', 'Failed to sign in.')});
    }
  });

  app.post('/api/auth/login/2fa', (req, res) => {
    try {
      const challengeToken = typeof req.body?.challengeToken === 'string' ? req.body.challengeToken.trim() : '';
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      const isRecoveryMode = Boolean(req.body?.isRecoveryCode);
      const meta = extractClientMeta(req);

      if (!challengeToken || !code) {
        res.status(400).json({
          error: msg('যাচাইকরণ কোড লিখুন।', 'Enter your verification code.'),
        });
        return;
      }

      const payload = verifyLoginChallengeToken(challengeToken);
      const rateKey = `${meta.ipAddress || 'unknown'}:2fa:${payload?.sub ?? 'invalid'}`;
      const rateStatus = isAuthRateLimited(rateKey);
      if (rateStatus.limited) {
        res.status(429).json({
          error: msg(
            `অতিরিক্ত ভুল চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। ${rateStatus.remainingMins} মিনিট পর আবার চেষ্টা করুন।`,
            `Too many failed attempts. Please wait ${rateStatus.remainingMins} minute(s) and try again.`
          ),
        });
        return;
      }

      const challenge = payload ? findActiveLoginChallenge(payload.cid) : null;
      if (!payload || !challenge || challenge.userId !== payload.sub) {
        recordAuthFailure(rateKey);
        res.status(401).json({
          error: msg(
            '২-ধাপের সেশন মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে পুনরায় পাসওয়ার্ড দিয়ে লগইন করুন।',
            'Two-factor challenge expired or invalid. Please sign in again with your password.'
          ),
        });
        return;
      }

      const userRow = findUserById(challenge.userId);
      if (!userRow || !userRow.isActive || !userRow.totpEnabled || !userRow.totpSecretEnc) {
        res.status(401).json({
          error: msg('অ্যাকাউন্ট সক্রিয় নয় বা ২এফএ কনফিগার করা নেই।', 'Account unavailable or 2FA not configured.'),
        });
        return;
      }

      if (userRow.lockedUntil) {
        const lockExpiry = Date.parse(userRow.lockedUntil);
        if (Number.isFinite(lockExpiry) && lockExpiry > Date.now()) {
          const remainingMins = Math.max(1, Math.ceil((lockExpiry - Date.now()) / 60_000));
          res.status(423).json({
            error: msg(
              `অ্যাকাউন্টটি সাময়িকভাবে লক করা আছে। ${remainingMins} মিনিট পর চেষ্টা করুন।`,
              `Account temporarily locked. Try again in ${remainingMins} minute(s).`
            ),
          });
          return;
        }
      }

      const secret = decryptTotpSecret(userRow.totpSecretEnc);
      if (!secret) {
        res.status(500).json({error: msg('২এফএ সিক্রেট পাঠ করা যায়নি।', 'Could not verify 2FA configuration.')});
        return;
      }

      const cleanDigits = code.replace(/\s|-/g, '');
      let verifiedViaTotp = false;
      let verifiedViaBackup = false;
      let nextBackupHashes = userRow.totpBackupCodesHash;

      if (!isRecoveryMode && /^\d{6}$/.test(cleanDigits)) {
        verifiedViaTotp = verifyTotpCode(secret, cleanDigits, 1);
      } else {
        const backupRes = verifyAndConsumeBackupCode(code, userRow.totpBackupCodesHash);
        verifiedViaBackup = backupRes.matched;
        nextBackupHashes = backupRes.remainingHashes;
      }

      if (!verifiedViaTotp && !verifiedViaBackup) {
        recordAuthFailure(rateKey);
        incrementLoginChallengeFailure(challenge.id);

        const nextAttempts =
          userRow.lockedUntil && Date.parse(userRow.lockedUntil) <= Date.now()
            ? 1
            : userRow.failedLoginAttempts + 1;

        if (nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
          const lockedUntil = new Date(Date.now() + LOGIN_LOCKOUT_MS).toISOString();
          db.prepare('UPDATE users SET failedLoginAttempts = ?, lockedUntil = ? WHERE id = ?').run(
            nextAttempts,
            lockedUntil,
            userRow.id
          );
          recordLoginHistory({
            userId: userRow.id,
            username: userRow.username,
            eventType: 'ACCOUNT_LOCKED',
            details: `Locked for 15 minutes after ${nextAttempts} failed 2FA attempts`,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          res.status(423).json({
            error: msg(
              'পরপর ৫ বার ভুল কোড দেওয়ার কারণে অ্যাকাউন্টটি ১৫ মিনিটের জন্য লক করা হয়েছে।',
              'Account locked for 15 minutes after 5 consecutive failed verification attempts.'
            ),
          });
          return;
        }

        db.prepare('UPDATE users SET failedLoginAttempts = ?, lockedUntil = NULL WHERE id = ?').run(
          nextAttempts,
          userRow.id
        );
        recordLoginHistory({
          userId: userRow.id,
          username: userRow.username,
          eventType: 'LOGIN_FAILED',
          details: `Invalid 2FA code (attempt ${nextAttempts} of ${MAX_FAILED_LOGIN_ATTEMPTS})`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(401).json({
          error: isRecoveryMode
            ? msg('ব্যাকআপ রিকভারি কোড সঠিক নয় বা ইতিমধ্যে ব্যবহৃত হয়েছে।', 'Invalid or already used backup recovery code.')
            : msg('৬-ডিজিটের Authenticator কোড সঠিক নয়।', 'Invalid 6-digit authenticator code.'),
        });
        return;
      }

      if (!consumeLoginChallenge(challenge.id)) {
        res.status(401).json({
          error: msg(
            'এই যাচাইকরণ সেশনটি ইতিমধ্যে ব্যবহৃত বা বাতিল হয়েছে। আবার লগইন করুন।',
            'This 2FA challenge has already been used or expired. Please sign in again.'
          ),
        });
        return;
      }

      clearAuthFailures(rateKey);
      const now = new Date().toISOString();
      if (verifiedViaBackup) {
        db.prepare(
          'UPDATE users SET failedLoginAttempts = 0, lockedUntil = NULL, lastLoginAt = ?, totpBackupCodesHash = ?, updatedAt = ? WHERE id = ?'
        ).run(now, JSON.stringify(nextBackupHashes), now, userRow.id);
        recordLoginHistory({
          userId: userRow.id,
          username: userRow.username,
          eventType: 'TOTP_BACKUP_USED',
          details: `Signed in using backup recovery code (${nextBackupHashes.length} remaining)`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      } else {
        db.prepare(
          'UPDATE users SET failedLoginAttempts = 0, lockedUntil = NULL, lastLoginAt = ? WHERE id = ?'
        ).run(now, userRow.id);
      }

      const freshUser = findUserById(userRow.id) || userRow;
      const authUser = toAuthUser(freshUser);
      const {token} = issueTrackedSession({
        user: authUser,
        tokenVersion: freshUser.tokenVersion,
        req,
        isEnvAdmin: false,
      });
      recordLoginHistory({
        userId: authUser.id,
        username: authUser.username,
        eventType: 'LOGIN_SUCCESS',
        details: verifiedViaBackup
          ? 'Signed in with Password + Backup Recovery Code'
          : 'Signed in with Password + 2FA Authenticator',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      setSessionCookie(res, token, req);
      res.json({token, user: authUser, usedRecoveryCode: verifiedViaBackup});
    } catch {
      res.status(500).json({error: msg('২-ধাপের যাচাই সম্পন্ন করা যায়নি।', 'Failed to complete 2FA verification.')});
    }
  });

  // Self-service Forgot Password via 2FA (works for all users including Admins when 2FA is enabled)
  app.post('/api/auth/forgot-password/verify-2fa', (req, res) => {
    try {
      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      const isRecoveryMode = Boolean(req.body?.isRecoveryCode);
      const meta = extractClientMeta(req);

      if (!username || !code) {
        res.status(400).json({
          error: msg(
            'অনুগ্রহ করে ইউজারনেম এবং যাচাইকরণ কোড লিখুন।',
            'Please enter both your username and verification code.'
          ),
        });
        return;
      }

      const rateKey = `pwreset:${meta.ipAddress || 'unknown'}`;
      const rateStatus = isAuthRateLimited(rateKey);
      if (rateStatus.limited) {
        res.status(429).json({
          error: msg(
            `অতিরিক্ত ভুল চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। ${rateStatus.remainingMins} মিনিট পর আবার চেষ্টা করুন।`,
            `Too many failed attempts. Please wait ${rateStatus.remainingMins} minute(s) and try again.`
          ),
        });
        return;
      }

      const neutralError = msg(
        'ইউজারনেম বা কোড সঠিক নয়, অথবা এই অ্যাকাউন্টে ২এফএ চালু নেই। সহায়তার জন্য অ্যাডমিনের সাথে যোগাযোগ করুন।',
        'Invalid username or code, or 2FA is not enabled on this account. Contact an admin for assistance.'
      );

      const userRow = findUserByUsername(username);
      if (!userRow || !userRow.isActive || !userRow.totpEnabled || !userRow.totpSecretEnc) {
        recordAuthFailure(rateKey);
        res.status(401).json({error: neutralError});
        return;
      }

      if (userRow.lockedUntil) {
        const lockExpiry = Date.parse(userRow.lockedUntil);
        if (Number.isFinite(lockExpiry) && lockExpiry > Date.now()) {
          recordAuthFailure(rateKey);
          res.status(401).json({error: neutralError});
          return;
        }
      }

      const secret = decryptTotpSecret(userRow.totpSecretEnc);
      if (!secret) {
        res.status(500).json({error: msg('২এফএ যাচাই করা যায়নি।', 'Could not verify 2FA configuration.')});
        return;
      }

      const cleanDigits = code.replace(/\s|-/g, '');
      let verifiedViaTotp = false;
      let verifiedViaBackup = false;
      let nextBackupHashes = userRow.totpBackupCodesHash;

      if (!isRecoveryMode && /^\d{6}$/.test(cleanDigits)) {
        verifiedViaTotp = verifyTotpCode(secret, cleanDigits, 1);
      } else {
        const backupRes = verifyAndConsumeBackupCode(code, userRow.totpBackupCodesHash);
        verifiedViaBackup = backupRes.matched;
        nextBackupHashes = backupRes.remainingHashes;
      }

      if (!verifiedViaTotp && !verifiedViaBackup) {
        recordAuthFailure(rateKey);
        const nextAttempts =
          userRow.lockedUntil && Date.parse(userRow.lockedUntil) <= Date.now()
            ? 1
            : userRow.failedLoginAttempts + 1;

        if (nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
          const lockedUntil = new Date(Date.now() + LOGIN_LOCKOUT_MS).toISOString();
          db.prepare('UPDATE users SET failedLoginAttempts = ?, lockedUntil = ? WHERE id = ?').run(
            nextAttempts,
            lockedUntil,
            userRow.id
          );
          recordLoginHistory({
            userId: userRow.id,
            username: userRow.username,
            eventType: 'ACCOUNT_LOCKED',
            details: `Locked for 15 minutes after ${nextAttempts} failed password-reset 2FA attempts`,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          res.status(423).json({
            error: msg(
              'পরপর ৫ বার ভুল কোড দেওয়ার কারণে অ্যাকাউন্টটি ১৫ মিনিটের জন্য লক করা হয়েছে।',
              'Account locked for 15 minutes after 5 consecutive failed verification attempts.'
            ),
          });
          return;
        }

        db.prepare('UPDATE users SET failedLoginAttempts = ?, lockedUntil = NULL WHERE id = ?').run(
          nextAttempts,
          userRow.id
        );
        recordLoginHistory({
          userId: userRow.id,
          username: userRow.username,
          eventType: 'LOGIN_FAILED',
          details: `Invalid password-reset 2FA code (attempt ${nextAttempts} of ${MAX_FAILED_LOGIN_ATTEMPTS})`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(401).json({error: neutralError});
        return;
      }

      clearAuthFailures(rateKey);
      const now = new Date().toISOString();
      if (verifiedViaBackup) {
        db.prepare(
          'UPDATE users SET totpBackupCodesHash = ?, updatedAt = ? WHERE id = ?'
        ).run(JSON.stringify(nextBackupHashes), now, userRow.id);
        recordLoginHistory({
          userId: userRow.id,
          username: userRow.username,
          eventType: 'TOTP_BACKUP_USED',
          details: `Backup recovery code used for password reset (${nextBackupHashes.length} remaining)`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      }

      const challengeId = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + PASSWORD_RESET_TOKEN_TTL_MS).toISOString();
      createLoginChallenge({
        id: challengeId,
        userId: userRow.id,
        username: userRow.username,
        isEnvAdmin: false,
        expiresAt,
      });
      const resetToken = signPasswordResetToken(challengeId, userRow.id);

      res.json({
        resetToken,
        username: userRow.username,
        usedRecoveryCode: verifiedViaBackup,
        backupCodesRemaining: nextBackupHashes.length,
      });
    } catch {
      res.status(500).json({error: msg('২এফএ যাচাই সম্পন্ন করা যায়নি।', 'Failed to verify 2FA code.')});
    }
  });

  app.post('/api/auth/forgot-password/reset', (req, res) => {
    try {
      const resetToken = typeof req.body?.resetToken === 'string' ? req.body.resetToken.trim() : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const meta = extractClientMeta(req);

      if (!resetToken) {
        res.status(400).json({
          error: msg(
            'পাসওয়ার্ড রিসেট সেশন মেয়াদোত্তীর্ণ হয়েছে। আবার শুরু করুন।',
            'Password reset session expired or missing. Please start again.'
          ),
        });
        return;
      }

      const pwCheck = validatePasswordStrength(newPassword);
      if (!pwCheck.ok) {
        res.status(400).json({error: pwCheck.message});
        return;
      }

      const payload = verifyPasswordResetToken(resetToken);
      const challenge = payload ? findActiveLoginChallenge(payload.cid) : null;
      if (!payload || !challenge || challenge.userId !== payload.sub) {
        res.status(401).json({
          error: msg(
            'রিসেট সেশনের মেয়াদ শেষ বা ইতিমধ্যে ব্যবহৃত হয়েছে। আবার ২এফএ যাচাই করুন।',
            'Password reset session expired or already used. Please verify 2FA again.'
          ),
        });
        return;
      }

      const userRow = findUserById(challenge.userId);
      if (!userRow || !userRow.isActive || !userRow.totpEnabled) {
        res.status(401).json({
          error: msg('অ্যাকাউন্ট সক্রিয় নয় বা ২এফএ চালু নেই।', 'Account unavailable or 2FA not enabled.'),
        });
        return;
      }

      if (!consumeLoginChallenge(challenge.id)) {
        res.status(401).json({
          error: msg(
            'এই রিসেট লিংকটি ইতিমধ্যে ব্যবহৃত হয়েছে।',
            'This password reset session has already been used.'
          ),
        });
        return;
      }

      const nextHash = hashPassword(newPassword);
      const nextTokenVersion = userRow.tokenVersion + 1;
      const now = new Date().toISOString();
      db.prepare(
        `UPDATE users
         SET passwordHash = ?, mustChangePassword = 0, failedLoginAttempts = 0, lockedUntil = NULL, tokenVersion = ?, updatedAt = ?
         WHERE id = ?`
      ).run(nextHash, nextTokenVersion, now, userRow.id);

      revokeAllSessionsForUser(userRow.id);

      recordLoginHistory({
        userId: userRow.id,
        username: userRow.username,
        eventType: 'PASSWORD_CHANGED',
        details: 'Password reset via 2FA from sign-in screen',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'USER_PASSWORD_RESET_2FA',
        msg(
          `ইউজার ${userRow.username} ২এফএ যাচাই করে নিজেই পাসওয়ার্ড রিসেট করেছেন`,
          `${userRow.username} reset their password via 2FA from the sign-in screen`
        ),
        userRow.username,
        userRow.username
      );

      res.json({success: true});
    } catch {
      res.status(500).json({error: msg('পাসওয়ার্ড রিসেট সম্পন্ন করা যায়নি।', 'Failed to reset password.')});
    }
  });
}

export function registerProtectedAuthRoutes(app: Express, msg: MessageFn): void {
  app.get('/api/sync/revision', (_req: AuthenticatedRequest, res) => {
    try {
      const {revision, lastModifiedAt, revisions} = getCurrentDataRevision();
      res.json({revision, lastModifiedAt, revisions});
    } catch {
      res.status(500).json({error: 'Failed to read sync revision.'});
    }
  });

  app.get('/api/auth/me', (req: AuthenticatedRequest, res) => {
    res.json({user: req.authUser});
  });

  app.post('/api/auth/logout', (req: AuthenticatedRequest, res) => {
    try {
      const meta = extractClientMeta(req);
      const isIdle = req.body?.reason === 'idle';
      if (req.authSessionJti) {
        revokeSessionByJti(req.authSessionJti);
      }
      if (req.authUser) {
        recordLoginHistory({
          userId: req.authUser.id || null,
          username: req.authUser.username,
          eventType: isIdle ? 'IDLE_LOGOUT' : 'LOGOUT',
          details: isIdle
            ? 'Signed out automatically due to inactivity timeout'
            : 'Signed out by user',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      }
      clearSessionCookie(res, req);
      res.json({success: true});
    } catch {
      clearSessionCookie(res, req);
      res.json({success: true});
    }
  });

  app.post('/api/auth/reauthenticate', (req: AuthenticatedRequest, res) => {
    try {
      const authUser = req.authUser;
      const sessionJti = req.authSessionJti;
      if (!authUser || !sessionJti) {
        res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
        return;
      }

      const meta = extractClientMeta(req);
      const rateKey = `reauth:${meta.ipAddress || 'unknown'}:${authUser.username}`;
      const rateStatus = isAuthRateLimited(rateKey);
      if (rateStatus.limited) {
        res.status(429).json({
          error: msg(
            `অতিরিক্ত ভুল যাচাই চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। ${rateStatus.remainingMins} মিনিট পর চেষ্টা করুন।`,
            `Too many failed verification attempts. Wait ${rateStatus.remainingMins} minute(s).`
          ),
        });
        return;
      }

      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      if (!password) {
        res.status(400).json({error: msg('বর্তমান পাসওয়ার্ড লিখুন।', 'Enter your current password.')});
        return;
      }

      const envPasscode = getConfiguredAdminPasscode();
      const userRow = authUser.id > 0 ? findUserById(authUser.id) : null;

      let passwordOk = false;
      if (req.isEnvAdmin) {
        passwordOk = Boolean(envPasscode) && verifyConstantTimePasscode(password, envPasscode);
      } else if (userRow) {
        passwordOk =
          verifyPassword(password, userRow.passwordHash) ||
          (Boolean(envPasscode) &&
            userRow.username.toLowerCase() === 'admin' &&
            verifyConstantTimePasscode(password, envPasscode));
      }

      if (!passwordOk) {
        recordAuthFailure(rateKey);
        recordLoginHistory({
          userId: authUser.id || null,
          username: authUser.username,
          eventType: 'REAUTH_FAILED',
          details: 'Incorrect password during sensitive action verification',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        res.status(400).json({
          error: msg('বর্তমান পাসওয়ার্ড সঠিক নয়।', 'Current password is incorrect.'),
        });
        return;
      }

      if (userRow?.totpEnabled && userRow.totpSecretEnc) {
        if (!code) {
          res.status(400).json({
            requires2fa: true,
            error: msg(
              '৬-ডিজিটের Authenticator কোড বা ব্যাকআপ কোড লিখুন।',
              'Enter your 6-digit authenticator or backup code.'
            ),
          });
          return;
        }
        const secret = decryptTotpSecret(userRow.totpSecretEnc);
        const cleanDigits = code.replace(/\s|-/g, '');
        let totpOk = false;
        let backupUsed = false;
        let nextBackupHashes = userRow.totpBackupCodesHash;
        if (secret && /^\d{6}$/.test(cleanDigits)) {
          totpOk = verifyTotpCode(secret, cleanDigits, 1);
        }
        if (!totpOk) {
          const backupRes = verifyAndConsumeBackupCode(code, userRow.totpBackupCodesHash);
          if (backupRes.matched) {
            totpOk = true;
            backupUsed = true;
            nextBackupHashes = backupRes.remainingHashes;
          }
        }
        if (!totpOk) {
          recordAuthFailure(rateKey);
          recordLoginHistory({
            userId: userRow.id,
            username: userRow.username,
            eventType: 'REAUTH_FAILED',
            details: 'Invalid 2FA code during sensitive action verification',
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
          res.status(400).json({
            requires2fa: true,
            error: msg('২এফএ (Authenticator) কোড সঠিক নয়।', 'Invalid 2FA verification code.'),
          });
          return;
        }
        if (backupUsed) {
          db.prepare('UPDATE users SET totpBackupCodesHash = ?, updatedAt = ? WHERE id = ?').run(
            JSON.stringify(nextBackupHashes),
            new Date().toISOString(),
            userRow.id
          );
          recordLoginHistory({
            userId: userRow.id,
            username: userRow.username,
            eventType: 'TOTP_BACKUP_USED',
            details: `Used backup recovery code during re-authentication (${nextBackupHashes.length} remaining)`,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });
        }
      }

      clearAuthFailures(rateKey);
      const issued = signReauthToken({sessionJti, userId: authUser.id});
      recordLoginHistory({
        userId: authUser.id || null,
        username: authUser.username,
        eventType: 'REAUTH_SUCCESS',
        details: 'Verified identity for sensitive action',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      res.json(issued);
    } catch {
      res.status(500).json({error: msg('পুনরায় যাচাই করা যায়নি।', 'Failed to re-authenticate.')});
    }
  });

  app.post('/api/auth/2fa/setup', (req: AuthenticatedRequest, res) => {
    try {
      const authUser = req.authUser;
      if (!authUser) {
        res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
        return;
      }
      if (req.isEnvAdmin || authUser.id <= 0) {
        res.status(400).json({
          error: msg(
            'সার্ভার এনভায়রনমেন্ট-ভিত্তিক অস্থায়ী অ্যাডমিনের জন্য ২এফএ সেটআপ করতে ডাটাবেসে একটি "admin" ইউজার থাকা প্রয়োজন।',
            'Database user account is required to enable persistent 2FA.'
          ),
        });
        return;
      }
      const settings = getSettings();
      const secret = generateTotpSecret();
      const issuer = settings.factoryName || 'Corporate HR & Payroll';
      const otpauthUri = buildOtpAuthUri({
        secret,
        username: authUser.username,
        issuer,
      });
      const setupToken = signTotpSetupToken(authUser.id, secret);
      res.json({secret, otpauthUri, setupToken});
    } catch {
      res.status(500).json({error: msg('২এফএ সেটআপ শুরু করা যায়নি।', 'Failed to initialize 2FA setup.')});
    }
  });

  app.post('/api/auth/2fa/verify-enable', (req: AuthenticatedRequest, res) => {
    try {
      const authUser = req.authUser;
      if (!authUser || req.isEnvAdmin || authUser.id <= 0) {
        res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
        return;
      }

      const setupToken = typeof req.body?.setupToken === 'string' ? req.body.setupToken.trim() : '';
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';

      const userRow = findUserById(authUser.id);
      if (!userRow) {
        res.status(404).json({error: msg('ইউজার খুঁজে পাওয়া যায়নি।', 'User not found.')});
        return;
      }

      const envPasscode = getConfiguredAdminPasscode();
      const passwordOk =
        verifyPassword(currentPassword, userRow.passwordHash) ||
        (Boolean(envPasscode) &&
          userRow.username.toLowerCase() === 'admin' &&
          verifyConstantTimePasscode(currentPassword, envPasscode));
      if (!passwordOk) {
        res.status(400).json({error: msg('বর্তমান পাসওয়ার্ড সঠিক নয়।', 'Current password is incorrect.')});
        return;
      }

      const secret = verifyTotpSetupToken(setupToken, authUser.id);
      if (!secret) {
        res.status(400).json({
          error: msg(
            '২এফএ সেটআপ সেশন মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে নতুন QR কোড তৈরি করুন।',
            '2FA setup session expired. Please generate a new QR code.'
          ),
        });
        return;
      }

      if (!verifyTotpCode(secret, code, 1)) {
        res.status(400).json({
          error: msg(
            'Authenticator অ্যাপের ৬-ডিজিট কোডটি সঠিক নয়। অনুগ্রহ করে আবার দেখে লিখুন।',
            'Invalid 6-digit code from your authenticator app. Please check the time sync and try again.'
          ),
        });
        return;
      }

      const backupCodes = generateBackupCodes(8);
      const backupHashes = hashBackupCodes(backupCodes);
      const secretEnc = encryptTotpSecret(secret);
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE users
         SET totpEnabled = 1, totpSecretEnc = ?, totpBackupCodesHash = ?, totpEnabledAt = ?, updatedAt = ?
         WHERE id = ?`
      ).run(secretEnc, JSON.stringify(backupHashes), now, now, userRow.id);

      const meta = extractClientMeta(req);
      recordLoginHistory({
        userId: userRow.id,
        username: userRow.username,
        eventType: 'TOTP_ENABLED',
        details: 'Two-Factor Authentication (Authenticator) enabled',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'USER_2FA_ENABLED',
        msg(`${userRow.username} অ্যাকাউন্টে ২এফএ (2FA) চালু করেছেন`, `${userRow.username} enabled 2FA`),
        userRow.username,
        userRow.username
      );

      const updated = findUserById(userRow.id)!;
      res.json({success: true, user: toAuthUser(updated), backupCodes});
    } catch {
      res.status(500).json({error: msg('২এফএ চালু করা যায়নি।', 'Failed to enable 2FA.')});
    }
  });

  app.post('/api/auth/2fa/disable', (req: AuthenticatedRequest, res) => {
    try {
      const authUser = req.authUser;
      if (!authUser || req.isEnvAdmin || authUser.id <= 0) {
        res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
        return;
      }
      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

      const userRow = findUserById(authUser.id);
      if (!userRow || !userRow.totpEnabled || !userRow.totpSecretEnc) {
        res.status(400).json({error: msg('এই অ্যাকাউন্টে ২এফএ চালু নেই।', '2FA is not currently enabled.')});
        return;
      }

      const envPasscode = getConfiguredAdminPasscode();
      const passwordOk =
        verifyPassword(currentPassword, userRow.passwordHash) ||
        (Boolean(envPasscode) &&
          userRow.username.toLowerCase() === 'admin' &&
          verifyConstantTimePasscode(currentPassword, envPasscode));
      if (!passwordOk) {
        res.status(400).json({error: msg('বর্তমান পাসওয়ার্ড সঠিক নয়।', 'Current password is incorrect.')});
        return;
      }

      const secret = decryptTotpSecret(userRow.totpSecretEnc);
      const cleanDigits = code.replace(/\s|-/g, '');
      const totpOk =
        (secret && /^\d{6}$/.test(cleanDigits) && verifyTotpCode(secret, cleanDigits, 1)) ||
        verifyAndConsumeBackupCode(code, userRow.totpBackupCodesHash).matched;
      if (!totpOk) {
        res.status(400).json({
          error: msg(
            '২এফএ বন্ধ করতে সঠিক ৬-ডিজিট কোড বা ব্যাকআপ কোড দিন।',
            'Provide a valid 6-digit authenticator or backup code to disable 2FA.'
          ),
        });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE users
         SET totpEnabled = 0, totpSecretEnc = NULL, totpBackupCodesHash = '[]', totpEnabledAt = NULL, updatedAt = ?
         WHERE id = ?`
      ).run(now, userRow.id);

      const meta = extractClientMeta(req);
      recordLoginHistory({
        userId: userRow.id,
        username: userRow.username,
        eventType: 'TOTP_DISABLED',
        details: 'Two-Factor Authentication disabled by account owner',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'USER_2FA_DISABLED',
        msg(`${userRow.username} অ্যাকাউন্ট থেকে ২এফএ (2FA) বন্ধ করেছেন`, `${userRow.username} disabled 2FA`),
        userRow.username,
        userRow.username
      );

      const updated = findUserById(userRow.id)!;
      res.json({success: true, user: toAuthUser(updated)});
    } catch {
      res.status(500).json({error: msg('২এফএ বন্ধ করা যায়নি।', 'Failed to disable 2FA.')});
    }
  });

  app.post('/api/auth/2fa/regenerate-codes', (req: AuthenticatedRequest, res) => {
    try {
      const authUser = req.authUser;
      if (!authUser || req.isEnvAdmin || authUser.id <= 0) {
        res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
        return;
      }
      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

      const userRow = findUserById(authUser.id);
      if (!userRow || !userRow.totpEnabled || !userRow.totpSecretEnc) {
        res.status(400).json({error: msg('আগে ২এফএ (2FA) চালু করুন।', 'Enable 2FA first.')});
        return;
      }

      const envPasscode = getConfiguredAdminPasscode();
      const passwordOk =
        verifyPassword(currentPassword, userRow.passwordHash) ||
        (Boolean(envPasscode) &&
          userRow.username.toLowerCase() === 'admin' &&
          verifyConstantTimePasscode(currentPassword, envPasscode));
      if (!passwordOk) {
        res.status(400).json({error: msg('বর্তমান পাসওয়ার্ড সঠিক নয়।', 'Current password is incorrect.')});
        return;
      }

      const secret = decryptTotpSecret(userRow.totpSecretEnc);
      if (!secret || !verifyTotpCode(secret, code, 1)) {
        res.status(400).json({
          error: msg(
            'নতুন ব্যাকআপ কোড তৈরি করতে Authenticator অ্যাপের ৬-ডিজিট কোড দিন।',
            'Enter a valid 6-digit authenticator code to regenerate backup codes.'
          ),
        });
        return;
      }

      const backupCodes = generateBackupCodes(8);
      const backupHashes = hashBackupCodes(backupCodes);
      const now = new Date().toISOString();
      db.prepare('UPDATE users SET totpBackupCodesHash = ?, updatedAt = ? WHERE id = ?').run(
        JSON.stringify(backupHashes),
        now,
        userRow.id
      );

      const updated = findUserById(userRow.id)!;
      res.json({success: true, user: toAuthUser(updated), backupCodes});
    } catch {
      res.status(500).json({error: msg('নতুন ব্যাকআপ কোড তৈরি করা যায়নি।', 'Failed to regenerate backup codes.')});
    }
  });

  app.post('/api/auth/change-password', (req: AuthenticatedRequest, res) => {
    try {
      const authUser = req.authUser;
      if (!authUser) {
        res.status(401).json({error: msg('অনুগ্রহ করে আগে লগইন করুন।', 'Authentication required.')});
        return;
      }
      if (req.isEnvAdmin) {
        res.status(400).json({
          error: msg(
            'সার্ভার এনভায়রনমেন্ট পাসকোডের পাসওয়ার্ড এখান থেকে পরিবর্তন করা যাবে না।',
            'Password for server-configured ADMIN_PASSCODE cannot be changed in the UI.'
          ),
        });
        return;
      }

      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const pwCheck = validatePasswordStrength(newPassword);
      if (!pwCheck.ok) {
        res.status(400).json({error: pwCheck.message});
        return;
      }

      const userRow = findUserById(authUser.id);
      if (!userRow || !verifyPassword(currentPassword, userRow.passwordHash)) {
        res.status(400).json({
          error: msg('বর্তমান পাসওয়ার্ড সঠিক নয়।', 'Current password is incorrect.'),
        });
        return;
      }
      if (userRow.mustChangePassword && verifyPassword(newPassword, userRow.passwordHash)) {
        res.status(400).json({
          error: msg(
            'নতুন পাসওয়ার্ড অস্থায়ী পাসওয়ার্ডের চেয়ে আলাদা হতে হবে।',
            'New password must be different from your temporary password.'
          ),
        });
        return;
      }

      const nextHash = hashPassword(newPassword);
      const nextTokenVersion = userRow.tokenVersion + 1;
      const now = new Date().toISOString();
      db.prepare(
        'UPDATE users SET passwordHash = ?, mustChangePassword = 0, tokenVersion = ?, updatedAt = ? WHERE id = ?'
      ).run(nextHash, nextTokenVersion, now, userRow.id);

      revokeAllSessionsForUser(userRow.id);
      const updatedUser = findUserById(userRow.id)!;
      const nextAuthUser = toAuthUser(updatedUser);
      const {token} = issueTrackedSession({
        user: nextAuthUser,
        tokenVersion: nextTokenVersion,
        req,
        isEnvAdmin: false,
      });

      const meta = extractClientMeta(req);
      recordLoginHistory({
        userId: userRow.id,
        username: userRow.username,
        eventType: 'PASSWORD_CHANGED',
        details: userRow.mustChangePassword
          ? 'Completed forced password reset'
          : 'Updated account password',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'USER_PASSWORD_CHANGE',
        msg(
          `${userRow.username} নিজস্ব পাসওয়ার্ড পরিবর্তন করেছেন`,
          `${userRow.username} updated their own password`
        ),
        userRow.username,
        userRow.username
      );

      setSessionCookie(res, token, req);
      res.json({success: true, token, user: nextAuthUser});
    } catch {
      res.status(500).json({error: msg('পাসওয়ার্ড পরিবর্তন করা যায়নি।', 'Failed to update password.')});
    }
  });
}
