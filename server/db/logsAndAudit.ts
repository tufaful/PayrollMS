import {type LoginEventType, type LoginHistoryEntry} from '../../src/shared/payrollEngine.ts';
import {db} from './connection.ts';

export const LOG_RETENTION_LIMITS = {
  loginHistory: 5000,
  securityAuditLogs: 5000,
  generalAuditLogs: 10000,
} as const;

export const LOG_DISPLAY_LIMITS = {
  securityLogsApi: 500,
  perUserModalLogs: 100,
  bootstrapAuditLogs: 200,
  monthlySettingsLogs: 50,
} as const;

const SECURITY_AUDIT_WHERE_SQL =
  "(action LIKE 'USER_%' OR action LIKE 'ROLE_%' OR action LIKE 'AUTH_%' OR action LIKE 'SESSION_%')";

function isSecurityAuditAction(action: string): boolean {
  const upper = String(action || '').toUpperCase();
  return (
    upper.startsWith('USER_') ||
    upper.startsWith('ROLE_') ||
    upper.startsWith('AUTH_') ||
    upper.startsWith('SESSION_')
  );
}

export function pruneLoginHistory(): void {
  db.prepare(
    `DELETE FROM login_history
     WHERE id NOT IN (
       SELECT id FROM login_history ORDER BY id DESC LIMIT ?
     )`
  ).run(LOG_RETENTION_LIMITS.loginHistory);
}

export function pruneSecurityAuditLogs(): void {
  db.prepare(
    `DELETE FROM audit_logs
     WHERE ${SECURITY_AUDIT_WHERE_SQL}
       AND id NOT IN (
         SELECT id FROM audit_logs
         WHERE ${SECURITY_AUDIT_WHERE_SQL}
         ORDER BY id DESC LIMIT ?
       )`
  ).run(LOG_RETENTION_LIMITS.securityAuditLogs);
}

export function pruneGeneralAuditLogs(): void {
  db.prepare(
    `DELETE FROM audit_logs
     WHERE NOT ${SECURITY_AUDIT_WHERE_SQL}
       AND id NOT IN (
         SELECT id FROM audit_logs
         WHERE NOT ${SECURITY_AUDIT_WHERE_SQL}
         ORDER BY id DESC LIMIT ?
       )`
  ).run(LOG_RETENTION_LIMITS.generalAuditLogs);
}

export function pruneAllLogs(): void {
  pruneLoginHistory();
  pruneSecurityAuditLogs();
  pruneGeneralAuditLogs();
}


const PRUNE_EVERY_N_WRITES = 50;
let securityAuditWritesSincePrune = 0;
let generalAuditWritesSincePrune = 0;
let loginHistoryWritesSincePrune = 0;

export function addAuditLog(
  monthKey: string,
  action: string,
  details: string,
  actorUsername = '',
  targetUsername = ''
): void {
  db.prepare(
    'INSERT INTO audit_logs (monthKey, action, details, actorUsername, targetUsername, createdAt) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(monthKey, action, details, actorUsername, targetUsername, new Date().toISOString());
  if (isSecurityAuditAction(action)) {
    securityAuditWritesSincePrune += 1;
    if (securityAuditWritesSincePrune >= PRUNE_EVERY_N_WRITES) {
      securityAuditWritesSincePrune = 0;
      pruneSecurityAuditLogs();
    }
  } else {
    generalAuditWritesSincePrune += 1;
    if (generalAuditWritesSincePrune >= PRUNE_EVERY_N_WRITES) {
      generalAuditWritesSincePrune = 0;
      pruneGeneralAuditLogs();
    }
  }
}

export function recordLoginHistory(params: {
  userId?: number | null;
  username: string;
  eventType: LoginEventType;
  details?: string;
  ipAddress?: string;
  userAgent?: string;
}): void {
  db.prepare(
    `INSERT INTO login_history (userId, username, eventType, details, ipAddress, userAgent, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.userId ?? null,
    params.username.slice(0, 60),
    params.eventType,
    (params.details || '').slice(0, 260),
    (params.ipAddress || '').slice(0, 80),
    (params.userAgent || '').slice(0, 220),
    new Date().toISOString()
  );
  loginHistoryWritesSincePrune += 1;
  if (loginHistoryWritesSincePrune >= PRUNE_EVERY_N_WRITES) {
    loginHistoryWritesSincePrune = 0;
    pruneLoginHistory();
  }
}

export function listLoginHistory(
  limit: number = LOG_DISPLAY_LIMITS.securityLogsApi,
  filter?: {userId?: number | null; username?: string}
): LoginHistoryEntry[] {
  const safeLimit = Math.min(LOG_RETENTION_LIMITS.loginHistory, Math.max(1, Math.floor(limit || LOG_DISPLAY_LIMITS.securityLogsApi)));
  const cleanUsername = (filter?.username || '').trim().toLowerCase();
  const hasUserId = typeof filter?.userId === 'number' && Number.isFinite(filter.userId) && filter.userId > 0;

  let rows: Record<string, unknown>[];
  if (hasUserId && cleanUsername) {
    rows = db
      .prepare(
        `SELECT id, userId, username, eventType, details, ipAddress, userAgent, createdAt
         FROM login_history
         WHERE userId = ? OR LOWER(username) = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(Math.floor(filter!.userId!), cleanUsername, safeLimit) as unknown as Record<string, unknown>[];
  } else if (cleanUsername) {
    rows = db
      .prepare(
        `SELECT id, userId, username, eventType, details, ipAddress, userAgent, createdAt
         FROM login_history
         WHERE LOWER(username) = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(cleanUsername, safeLimit) as unknown as Record<string, unknown>[];
  } else if (hasUserId) {
    rows = db
      .prepare(
        `SELECT id, userId, username, eventType, details, ipAddress, userAgent, createdAt
         FROM login_history
         WHERE userId = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(Math.floor(filter!.userId!), safeLimit) as unknown as Record<string, unknown>[];
  } else {
    rows = db
      .prepare(
        `SELECT id, userId, username, eventType, details, ipAddress, userAgent, createdAt
         FROM login_history
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(safeLimit) as unknown as Record<string, unknown>[];
  }

  return rows.map((r) => ({
    id: Number(r.id),
    userId: r.userId !== null && r.userId !== undefined ? Number(r.userId) : null,
    username: String(r.username || ''),
    eventType: String(r.eventType || 'LOGIN_SUCCESS') as LoginEventType,
    details: String(r.details || ''),
    ipAddress: String(r.ipAddress || ''),
    userAgent: String(r.userAgent || ''),
    createdAt: String(r.createdAt || ''),
  }));
}

export function listSecurityAuditLogs(
  limit: number = LOG_DISPLAY_LIMITS.securityLogsApi,
  filter?: {username?: string}
): Array<{
  id: number;
  monthKey: string;
  action: string;
  details: string;
  actorUsername: string;
  targetUsername: string;
  createdAt: string;
}> {
  const safeLimit = Math.min(LOG_RETENTION_LIMITS.securityAuditLogs, Math.max(1, Math.floor(limit || LOG_DISPLAY_LIMITS.securityLogsApi)));
  const cleanUsername = (filter?.username || '').trim().toLowerCase();

  const rows = (cleanUsername
    ? db
        .prepare(
          `SELECT id, monthKey, action, details, COALESCE(actorUsername, '') AS actorUsername,
                  COALESCE(targetUsername, '') AS targetUsername, createdAt
           FROM audit_logs
           WHERE ${SECURITY_AUDIT_WHERE_SQL}
             AND (LOWER(COALESCE(targetUsername, '')) = ? OR LOWER(COALESCE(actorUsername, '')) = ?)
           ORDER BY id DESC
           LIMIT ?`
        )
        .all(cleanUsername, cleanUsername, safeLimit)
    : db
        .prepare(
          `SELECT id, monthKey, action, details, COALESCE(actorUsername, '') AS actorUsername,
                  COALESCE(targetUsername, '') AS targetUsername, createdAt
           FROM audit_logs
           WHERE ${SECURITY_AUDIT_WHERE_SQL}
           ORDER BY id DESC
           LIMIT ?`
        )
        .all(safeLimit)) as unknown as Record<string, unknown>[];

  return rows.map((r) => ({
    id: Number(r.id),
    monthKey: String(r.monthKey || ''),
    action: String(r.action || ''),
    details: String(r.details || ''),
    actorUsername: String(r.actorUsername || ''),
    targetUsername: String(r.targetUsername || ''),
    createdAt: String(r.createdAt || ''),
  }));
}

// --- SQLite (.db) & JSON Dual-Mode Backup/Restore Engine ---
