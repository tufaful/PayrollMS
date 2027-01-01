import {
  Download,
  History,
  LogOut,
  Monitor,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  IDLE_TIMEOUT_OPTIONS,
  type AppLanguage,
  type AppSettings,
  type AuditLog,
  type LoginEventType,
  type LoginHistoryEntry,
  type UserSessionInfo,
} from '../shared/payrollEngine';
import {
  apiFetch,
  ensureReauthenticated,
  fetchActiveSessions,
  fetchSecurityLogs,
  revokeOtherSessions,
  revokeSessionById,
} from '../utils/authClient';
import {exportToCSV} from '../utils/exportUtils';
import {usePagination} from '../hooks/usePagination';
import ConfirmDialog from './ConfirmDialog';
import TablePagination from './TablePagination';

interface SecuritySessionsSubTabProps {
  language: AppLanguage;
  settings?: AppSettings;
  canEditPolicy?: boolean;
  onRefresh?: () => Promise<void>;
}

function summarizeClientAgent(ua: string, isEn: boolean): string {
  if (!ua) return isEn ? 'Unknown Client' : 'অজানা ডিভাইস';
  let browser = isEn ? 'Browser' : 'ব্রাউজার';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/curl/i.test(ua)) browser = 'API / curl';

  let os = '';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return os ? `${browser} · ${os}` : browser;
}

function formatDateTime(iso: string | null | undefined, isEn: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleString(isEn ? 'en-US' : 'bn-BD', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function getLoginEventDisplay(
  eventType: LoginEventType,
  isEn: boolean
): {label: string; toneClass: string} {
  switch (eventType) {
    case 'LOGIN_SUCCESS':
      return {
        label: isEn ? 'Signed In' : 'সফল লগইন',
        toneClass: 'text-emerald-700',
      };
    case 'LOGIN_FAILED':
      return {
        label: isEn ? 'Failed Attempt' : 'ব্যর্থ চেষ্টা',
        toneClass: 'text-amber-700',
      };
    case 'ACCOUNT_LOCKED':
      return {
        label: isEn ? 'Account Locked' : 'অ্যাকাউন্ট লক',
        toneClass: 'text-rose-700',
      };
    case 'LOGOUT':
      return {
        label: isEn ? 'Signed Out' : 'লগআউট',
        toneClass: 'text-slate-600',
      };
    case 'IDLE_LOGOUT':
      return {
        label: isEn ? 'Idle Auto-Logout' : 'নিষ্ক্রিয়তায় অটো-লগআউট',
        toneClass: 'text-amber-700',
      };
    case 'SESSION_REVOKED':
      return {
        label: isEn ? 'Session Revoked' : 'সেশন বাতিল',
        toneClass: 'text-rose-700',
      };
    case 'PASSWORD_CHANGED':
      return {
        label: isEn ? 'Password Changed' : 'পাসওয়ার্ড পরিবর্তন',
        toneClass: 'text-teal-700',
      };
    case 'TOTP_ENABLED':
      return {
        label: isEn ? '2FA Enabled' : '২এফএ চালু হয়েছে',
        toneClass: 'text-teal-700',
      };
    case 'TOTP_DISABLED':
      return {
        label: isEn ? '2FA Disabled' : '২এফএ বন্ধ হয়েছে',
        toneClass: 'text-amber-700',
      };
    case 'TOTP_RESET':
      return {
        label: isEn ? '2FA Reset by Admin' : 'অ্যাডমিন ২এফএ রিসেট',
        toneClass: 'text-rose-700',
      };
    case 'TOTP_BACKUP_USED':
      return {
        label: isEn ? 'Backup Code Used' : 'ব্যাকআপ কোড ব্যবহৃত',
        toneClass: 'text-teal-700',
      };
    case 'REAUTH_SUCCESS':
      return {
        label: isEn ? 'Action Re-verified' : 'সংবেদনশীল যাচাই সফল',
        toneClass: 'text-emerald-700',
      };
    case 'REAUTH_FAILED':
      return {
        label: isEn ? 'Re-verify Failed' : 'সংবেদনশীল যাচাই ব্যর্থ',
        toneClass: 'text-rose-700',
      };
    default:
      return {label: eventType, toneClass: 'text-slate-700'};
  }
}

export default function SecuritySessionsSubTab({
  language,
  settings,
  canEditPolicy = true,
  onRefresh,
}: SecuritySessionsSubTabProps) {
  const isEn = language === 'en';
  const [sessions, setSessions] = useState<UserSessionInfo[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Global inactivity timeout policy
  const [idleTimeoutMinutes, setIdleTimeoutMinutes] = useState<number>(
    settings?.idleTimeoutMinutes ?? 15
  );
  const [policySaving, setPolicySaving] = useState(false);
  const [policyMsg, setPolicyMsg] = useState('');
  const [policyError, setPolicyError] = useState('');

  useEffect(() => {
    if (settings) {
      setIdleTimeoutMinutes(settings.idleTimeoutMinutes ?? 15);
    }
  }, [settings?.idleTimeoutMinutes]);

  const handleSaveTimeoutPolicy = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setPolicyMsg('');
    setPolicyError('');
    const verified = await ensureReauthenticated({
      actionLabel: isEn ? 'Update Auto-Logout Policy' : 'অটো-লগআউট সময় পরিবর্তন',
    });
    if (!verified) {
      setPolicyError(isEn ? 'Identity verification was cancelled.' : 'পরিচয় যাচাই বাতিল করা হয়েছে।');
      return;
    }
    setPolicySaving(true);
    try {
      const payload: AppSettings = {
        ...settings,
        idleTimeoutMinutes,
      };
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setPolicyError(
          data.error ||
            (isEn
              ? 'Failed to save security timeout policy.'
              : 'সিকিউরিটি টাইমআউট সংরক্ষণ করা যায়নি।')
        );
        return;
      }
      setPolicyMsg(
        isEn
          ? 'Auto-logout policy updated.'
          : 'স্বয়ংক্রিয় লগআউট সময় সফলভাবে সংরক্ষণ হয়েছে।'
      );
      await onRefresh?.();
    } catch {
      setPolicyError(isEn ? 'Could not connect to server.' : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setPolicySaving(false);
    }
  };

  const [sessionSearch, setSessionSearch] = useState('');
  const [logMode, setLogMode] = useState<'login' | 'audit'>('login');
  const [searchQuery, setSearchQuery] = useState('');
  const [eventFilter, setEventFilter] = useState<string>('ALL');

  const [revokeTarget, setRevokeTarget] = useState<UserSessionInfo | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeOtherOpen, setRevokeOtherOpen] = useState(false);
  const [revokingOthers, setRevokingOthers] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [activeSessions, logsRes] = await Promise.all([
        fetchActiveSessions(),
        fetchSecurityLogs({limit: 500}),
      ]);
      setSessions(activeSessions);
      setLoginHistory(logsRes.loginHistory || []);
      setAuditLogs(logsRes.securityAuditLogs || []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to load sessions and security logs.'
            : 'সেশন ও সিকিউরিটি লগ লোড করা যায়নি।'
      );
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const securityStats = useMemo(() => {
    const otherSessions = sessions.filter((s) => !s.isCurrent).length;
    const successfulLogins = loginHistory.filter((e) => e.eventType === 'LOGIN_SUCCESS').length;
    const failedAttempts = loginHistory.filter(
      (e) => e.eventType === 'LOGIN_FAILED' || e.eventType === 'REAUTH_FAILED'
    ).length;
    const criticalActions = loginHistory.filter(
      (e) =>
        e.eventType === 'ACCOUNT_LOCKED' ||
        e.eventType === 'TOTP_RESET' ||
        e.eventType === 'SESSION_REVOKED'
    ).length;
    return {
      totalSessions: sessions.length,
      otherSessions,
      successfulLogins,
      failedAttempts,
      criticalActions,
    };
  }, [sessions, loginHistory]);

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.username.toLowerCase().includes(q) ||
        s.displayName.toLowerCase().includes(q) ||
        s.ipAddress.toLowerCase().includes(q) ||
        s.userAgent.toLowerCase().includes(q) ||
        s.roleNameEn.toLowerCase().includes(q) ||
        s.roleNameBn.toLowerCase().includes(q)
    );
  }, [sessions, sessionSearch]);

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const updated = await revokeSessionById(revokeTarget.jti);
      setSessions(updated);
      setSuccessMsg(
        isEn
          ? `Session for "${revokeTarget.username}" has been signed out.`
          : `"${revokeTarget.username}"-এর সেশনটি লগআউট করা হয়েছে।`
      );
      setRevokeTarget(null);
      const logsRes = await fetchSecurityLogs({limit: 500});
      setLoginHistory(logsRes.loginHistory || []);
      setAuditLogs(logsRes.securityAuditLogs || []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to revoke session.'
            : 'সেশন বাতিল করা যায়নি।'
      );
      setRevokeTarget(null);
    } finally {
      setRevoking(false);
    }
  };

  const handleConfirmRevokeOther = async () => {
    setRevokingOthers(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await revokeOtherSessions();
      setSessions(res.sessions);
      setRevokeOtherOpen(false);
      setSuccessMsg(
        isEn
          ? `Signed out ${res.revokedCount} other active session(s).`
          : `বর্তমান সেশন বাদে অন্য ${res.revokedCount}টি সক্রিয় সেশন লগআউট করা হয়েছে।`
      );
      const logsRes = await fetchSecurityLogs({limit: 500});
      setLoginHistory(logsRes.loginHistory || []);
      setAuditLogs(logsRes.securityAuditLogs || []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to revoke other active sessions.'
            : 'অন্যান্য সেশন বাতিল করা যায়নি।'
      );
      setRevokeOtherOpen(false);
    } finally {
      setRevokingOthers(false);
    }
  };

  const filteredLoginHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return loginHistory.filter((entry) => {
      if (eventFilter !== 'ALL' && entry.eventType !== eventFilter) return false;
      if (!q) return true;
      return (
        entry.username.toLowerCase().includes(q) ||
        entry.details.toLowerCase().includes(q) ||
        entry.ipAddress.toLowerCase().includes(q)
      );
    });
  }, [loginHistory, searchQuery, eventFilter]);

  const filteredAuditLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (eventFilter !== 'ALL' && !entry.action.startsWith(eventFilter)) return false;
      if (!q) return true;
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.details.toLowerCase().includes(q) ||
        (entry.actorUsername || '').toLowerCase().includes(q) ||
        (entry.targetUsername || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, searchQuery, eventFilter]);

  const loginPagination = usePagination(filteredLoginHistory, {
    initialPageSize: 25,
    resetKey: `${logMode}|${eventFilter}|${searchQuery}`,
  });
  const auditPagination = usePagination(filteredAuditLogs, {
    initialPageSize: 25,
    resetKey: `${logMode}|${eventFilter}|${searchQuery}`,
  });

  const handleExportLogsCsv = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (logMode === 'login') {
      const headers = isEn
        ? ['Time', 'Username', 'Event', 'Client', 'IP Address', 'Details']
        : ['সময়', 'ইউজারনেম', 'ইভেন্ট', 'ডিভাইস', 'আইপি ঠিকানা', 'বিস্তারিত'];
      const rows = filteredLoginHistory.map((item) => [
        formatDateTime(item.createdAt, isEn),
        item.username,
        getLoginEventDisplay(item.eventType, isEn).label,
        summarizeClientAgent(item.userAgent, isEn),
        item.ipAddress || 'unknown',
        item.details || '',
      ]);
      exportToCSV(`login_history_${stamp}.csv`, headers, rows);
    } else {
      const headers = isEn
        ? ['Time', 'Actor', 'Target', 'Action', 'Summary']
        : ['সময়', 'কার্যকারী', 'লক্ষ্য', 'অ্যাকশন', 'বিবরণ'];
      const rows = filteredAuditLogs.map((log) => [
        formatDateTime(log.createdAt, isEn),
        log.actorUsername || '',
        log.targetUsername || '',
        log.action,
        log.details,
      ]);
      exportToCSV(`security_audit_logs_${stamp}.csv`, headers, rows);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h4 className="text-sm font-bold text-slate-900">
            {isEn ? 'Active Sessions & Security Audit' : 'সক্রিয় সেশন ও সিকিউরিটি লগ'}
          </h4>
          <p className="mt-0.5 text-xs text-slate-500">
            {isEn
              ? 'Monitor signed-in devices, terminate remote sessions, and review authentication history.'
              : 'সকল সক্রিয় লগইন সেশন দেখুন, প্রয়োজনে রিমোট সেশন লগআউট করুন এবং নিরাপত্তা অডিট লগ পর্যালোচনা করুন।'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {isEn ? 'Refresh' : 'রিফ্রেশ'}
        </button>
      </div>

      {/* 4-Metric Live Security Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Active Sessions' : 'সক্রিয় সেশন'}
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono-num text-xl font-bold text-slate-900">
              {securityStats.totalSessions}
            </span>
            {securityStats.otherSessions > 0 && (
              <span className="font-mono-num text-[11px] text-slate-500">
                · {securityStats.otherSessions} {isEn ? 'other' : 'অন্য'}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Successful Sign-Ins' : 'সফল লগইন'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-emerald-700">
            {securityStats.successfulLogins}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Failed Attempts' : 'ব্যর্থ চেষ্টা'}
          </div>
          <div
            className={`mt-1 font-mono-num text-xl font-bold ${
              securityStats.failedAttempts > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {securityStats.failedAttempts}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Lockouts & Resets' : 'লকআউট ও রিসেট'}
          </div>
          <div
            className={`mt-1 font-mono-num text-xl font-bold ${
              securityStats.criticalActions > 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {securityStats.criticalActions}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          {successMsg}
        </div>
      )}

      {/* Global Session Security Policy */}
      {settings && (
        <form
          onSubmit={handleSaveTimeoutPolicy}
          className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-3"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" />
                <label
                  htmlFor="security-idle-timeout"
                  className="text-xs font-bold text-slate-900"
                >
                  {isEn
                    ? 'Auto-Logout on Inactivity (Global Security Policy)'
                    : 'নিষ্ক্রিয়তায় স্বয়ংক্রিয় লগআউট সময় (সিকিউরিটি পলিসি)'}
                </label>
              </div>
              <p className="text-[11px] text-slate-500">
                {isEn
                  ? 'Shows a 60-second countdown warning before automatically signing out inactive users.'
                  : 'স্বয়ংক্রিয় লগআউটের আগে ৬০ সেকেন্ডের সতর্কতা পপ-আপ দেখানো হবে।'}
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center shrink-0">
              <select
                id="security-idle-timeout"
                disabled={!canEditPolicy || policySaving}
                value={idleTimeoutMinutes}
                onChange={(e) => {
                  setIdleTimeoutMinutes(Number(e.target.value));
                  setPolicyMsg('');
                }}
                className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
              >
                {IDLE_TIMEOUT_OPTIONS.map((mins) => (
                  <option key={mins} value={mins}>
                    {mins === 0
                      ? isEn
                        ? 'Disabled (Never auto-logout)'
                        : 'বন্ধ (স্বয়ংক্রিয় লগআউট হবে না)'
                      : isEn
                        ? `${mins} minutes of inactivity`
                        : `${mins} মিনিট নিষ্ক্রিয় থাকলে`}
                  </option>
                ))}
              </select>
              {canEditPolicy ? (
                <button
                  type="submit"
                  disabled={policySaving}
                  className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  {policySaving
                    ? isEn
                      ? 'Saving...'
                      : 'সংরক্ষণ...'
                    : isEn
                      ? 'Save Policy'
                      : 'সংরক্ষণ করুন'}
                </button>
              ) : (
                <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                  {isEn ? 'Managed in System Settings' : 'সিস্টেম সেটিংস পারমিশন প্রয়োজন'}
                </span>
              )}
            </div>
          </div>
          {policyError && (
            <div className="text-xs font-medium text-rose-700">{policyError}</div>
          )}
          {policyMsg && (
            <div className="text-xs font-medium text-emerald-700">{policyMsg}</div>
          )}
        </form>
      )}

      {/* Active Sessions Table */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Monitor className="h-4 w-4 text-teal-700" />
            <h5 className="text-sm font-semibold text-slate-900">
              {isEn ? 'Active Sign-In Sessions' : 'সক্রিয় লগইন সেশনসমূহ'}
            </h5>
            <span className="font-mono-num text-xs font-medium text-slate-500">
              · {sessions.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sessions.length > 1 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={sessionSearch}
                  onChange={(e) => setSessionSearch(e.target.value)}
                  placeholder={isEn ? 'Filter sessions...' : 'সেশন খুঁজুন...'}
                  className="w-44 sm:w-52 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>
            )}

            {securityStats.otherSessions > 0 && (
              <button
                type="button"
                onClick={() => setRevokeOtherOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
                {isEn
                  ? `Sign Out Other (${securityStats.otherSessions})`
                  : `অন্যান্য লগআউট (${securityStats.otherSessions})`}
              </button>
            )}
          </div>
        </div>

        {loading && sessions.length === 0 ? (
          <div className="space-y-2">
            {[1, 2].map((i) => (
              <div key={i} className="h-12 rounded-lg bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : filteredSessions.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
            {sessions.length === 0
              ? isEn
                ? 'No active sessions recorded.'
                : 'কোনো সক্রিয় সেশন পাওয়া যায়নি।'
              : isEn
                ? 'No active sessions match your search.'
                : 'ফিল্টারের সাথে কোনো সক্রিয় সেশন মেলেনি।'}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">{isEn ? 'Account' : 'অ্যাকাউন্ট'}</th>
                  <th className="px-4 py-2.5">{isEn ? 'Client & IP' : 'ডিভাইস ও আইপি'}</th>
                  <th className="px-4 py-2.5">{isEn ? 'Last Active' : 'সর্বশেষ সক্রিয়'}</th>
                  <th className="px-4 py-2.5">{isEn ? 'Expires' : 'মেয়াদ শেষ'}</th>
                  <th className="px-4 py-2.5 text-right">{isEn ? 'Action' : 'অ্যাকশন'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSessions.map((s) => (
                  <tr key={s.jti} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="text-sm font-semibold text-slate-900">{s.displayName}</div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        <span className="font-mono-num">@{s.username}</span>
                        <span className="mx-1.5" aria-hidden="true">
                          ·
                        </span>
                        <span>{isEn ? s.roleNameEn : s.roleNameBn}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-medium text-slate-800">
                        {summarizeClientAgent(s.userAgent, isEn)}
                      </div>
                      <div className="mt-0.5 font-mono-num text-[11px] text-slate-500">
                        {s.ipAddress || 'unknown'}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono-num text-xs text-slate-700 whitespace-nowrap">
                      {formatDateTime(s.lastSeenAt, isEn)}
                    </td>
                    <td className="px-4 py-3 font-mono-num text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTime(s.expiresAt, isEn)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {s.isCurrent ? (
                        <span className="text-xs font-semibold text-teal-700">
                          {isEn ? 'Current Session' : 'বর্তমান সেশন'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setRevokeTarget(s)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 whitespace-nowrap"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          {isEn ? 'Force Logout' : 'লগআউট করুন'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Login History & Security Audit Trail */}
      <div className="border-t border-slate-200 pt-6 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="tablist"
            aria-label={isEn ? 'Security Log View' : 'নিরাপত্তা লগ ভিউ'}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={logMode === 'login'}
              onClick={() => {
                setLogMode('login');
                setEventFilter('ALL');
              }}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                logMode === 'login'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className={`h-3.5 w-3.5 shrink-0 ${logMode === 'login' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
              {isEn ? 'Login History' : 'লগইন ইতিহাস'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={logMode === 'audit'}
              onClick={() => {
                setLogMode('audit');
                setEventFilter('ALL');
              }}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                logMode === 'audit'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              {isEn ? 'Security Audit Trail' : 'সিকিউরিটি অডিট ট্রেইল'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 w-full lg:w-auto sm:flex sm:flex-wrap sm:items-center">
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isEn ? 'Search user or IP...' : 'ইউজার বা আইপি খুঁজুন...'}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs focus:border-teal-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              {logMode === 'login' ? (
                <select
                  value={eventFilter}
                  onChange={(e) => setEventFilter(e.target.value)}
                  className="min-h-[38px] min-w-0 flex-1 sm:flex-initial rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none"
                >
                  <option value="ALL">{isEn ? 'All Events' : 'সকল ইভেন্ট'}</option>
                  <option value="LOGIN_SUCCESS">{isEn ? 'Signed In' : 'সফল লগইন'}</option>
                  <option value="LOGIN_FAILED">{isEn ? 'Failed Attempts' : 'ব্যর্থ চেষ্টা'}</option>
                  <option value="ACCOUNT_LOCKED">{isEn ? 'Account Locked' : 'অ্যাকাউন্ট লক'}</option>
                  <option value="PASSWORD_CHANGED">{isEn ? 'Password Changed' : 'পাসওয়ার্ড পরিবর্তন'}</option>
                  <option value="TOTP_ENABLED">{isEn ? '2FA Enabled' : '২এফএ চালু'}</option>
                  <option value="TOTP_DISABLED">{isEn ? '2FA Disabled' : '২এফএ বন্ধ'}</option>
                  <option value="TOTP_RESET">{isEn ? '2FA Reset' : '২এফএ রিসেট'}</option>
                  <option value="TOTP_BACKUP_USED">{isEn ? 'Backup Code Used' : 'ব্যাকআপ কোড'}</option>
                  <option value="REAUTH_SUCCESS">{isEn ? 'Re-verify Success' : 'যাচাই সফল'}</option>
                  <option value="REAUTH_FAILED">{isEn ? 'Re-verify Failed' : 'যাচাই ব্যর্থ'}</option>
                  <option value="SESSION_REVOKED">{isEn ? 'Session Revoked' : 'সেশন বাতিল'}</option>
                  <option value="IDLE_LOGOUT">{isEn ? 'Idle Auto-Logout' : 'নিষ্ক্রিয়তায় লগআউট'}</option>
                  <option value="LOGOUT">{isEn ? 'Signed Out' : 'লগআউট'}</option>
                </select>
              ) : (
                <select
                  value={eventFilter}
                  onChange={(e) => setEventFilter(e.target.value)}
                  className="min-h-[38px] min-w-0 flex-1 sm:flex-initial rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none"
                >
                  <option value="ALL">{isEn ? 'All Actions' : 'সকল কার্যক্রম'}</option>
                  <option value="USER_">{isEn ? 'User Changes' : 'ইউজার পরিবর্তন'}</option>
                  <option value="ROLE_">{isEn ? 'Role & Matrix' : 'রোল ও পারমিশন'}</option>
                  <option value="SESSION_">{isEn ? 'Session Revocations' : 'সেশন বাতিল'}</option>
                  <option value="AUTH_LOCKOUT">{isEn ? 'Lockout Alerts' : 'লকআউট সতর্কতা'}</option>
                  <option value="AUTH_">{isEn ? 'Auth & Setup' : 'অথেনটিকেশন ও সেটআপ'}</option>
                </select>
              )}

              {(searchQuery || eventFilter !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setEventFilter('ALL');
                  }}
                  className="px-2 py-1 text-xs font-medium text-teal-700 hover:underline whitespace-nowrap shrink-0"
                >
                  {isEn ? 'Clear' : 'মুছুন'}
                </button>
              )}

              <button
                type="button"
                onClick={handleExportLogsCsv}
                disabled={
                  logMode === 'login'
                    ? filteredLoginHistory.length === 0
                    : filteredAuditLogs.length === 0
                }
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                {isEn ? 'Export CSV' : 'সিএসভি এক্সপোর্ট'}
              </button>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-500">
          {logMode === 'login'
            ? isEn
              ? 'Showing up to latest 500 login events · Database retains up to 5,000.'
              : 'সর্বশেষ ৫০০টি লগইন ইভেন্ট প্রদর্শিত · ডাটাবেজে সর্বোচ্চ ৫,০০০টি সংরক্ষিত থাকে।'
            : isEn
              ? 'Showing up to latest 500 security audit logs · Database retains up to 5,000.'
              : 'সর্বশেষ ৫০০টি সিকিউরিটি অডিট লগ প্রদর্শিত · ডাটাবেজে সর্বোচ্চ ৫,০০০টি সংরক্ষিত থাকে।'}
        </p>

        {logMode === 'login' ? (
          filteredLoginHistory.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              {isEn ? 'No matching login events found.' : 'কোনো লগইন তথ্য পাওয়া যায়নি।'}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">{isEn ? 'Time' : 'সময়'}</th>
                    <th className="px-4 py-2.5">{isEn ? 'Username' : 'ইউজারনেম'}</th>
                    <th className="px-4 py-2.5">{isEn ? 'Event' : 'ইভেন্ট'}</th>
                    <th className="px-4 py-2.5">{isEn ? 'Client & IP' : 'ডিভাইস ও আইপি'}</th>
                    <th className="px-4 py-2.5">{isEn ? 'Details' : 'বিস্তারিত'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loginPagination.pagedItems.map((item) => {
                    const ev = getLoginEventDisplay(item.eventType, isEn);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono-num text-slate-600 whitespace-nowrap">
                          {formatDateTime(item.createdAt, isEn)}
                        </td>
                        <td className="px-4 py-2.5 font-mono-num font-semibold text-slate-900">
                          {item.username}
                        </td>
                        <td className={`px-4 py-2.5 font-semibold whitespace-nowrap ${ev.toneClass}`}>
                          {ev.label}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          <div>{summarizeClientAgent(item.userAgent, isEn)}</div>
                          <div className="font-mono-num text-[11px] text-slate-400">
                            {item.ipAddress || 'unknown'}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{item.details || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="px-3 pb-3">
                <TablePagination
                  page={loginPagination.page}
                  pageSize={loginPagination.pageSize}
                  totalItems={loginPagination.totalItems}
                  totalPages={loginPagination.totalPages}
                  startIndex={loginPagination.startIndex}
                  endIndex={loginPagination.endIndex}
                  onPageChange={loginPagination.setPage}
                  onPageSizeChange={loginPagination.setPageSize}
                  isEn={isEn}
                />
              </div>
            </div>
          )
        ) : filteredAuditLogs.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
            {isEn ? 'No security audit entries found.' : 'কোনো সিকিউরিটি অডিট লগ পাওয়া যায়নি।'}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">{isEn ? 'Time' : 'সময়'}</th>
                  <th className="px-4 py-2.5">{isEn ? 'Actor' : 'কার্যকারী'}</th>
                  <th className="px-4 py-2.5">{isEn ? 'Target' : 'লক্ষ্য'}</th>
                  <th className="px-4 py-2.5">{isEn ? 'Action' : 'অ্যাকশন'}</th>
                  <th className="px-4 py-2.5">{isEn ? 'Summary' : 'বিবরণ'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditPagination.pagedItems.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono-num text-slate-600 whitespace-nowrap">
                      {formatDateTime(log.createdAt, isEn)}
                    </td>
                    <td className="px-4 py-2.5 font-mono-num font-semibold text-slate-900">
                      {log.actorUsername || '—'}
                    </td>
                    <td className="px-4 py-2.5 font-mono-num text-slate-700">
                      {log.targetUsername || '—'}
                    </td>
                    <td className="px-4 py-2.5 font-mono-num font-medium text-teal-800 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-3 pb-3">
              <TablePagination
                page={auditPagination.page}
                pageSize={auditPagination.pageSize}
                totalItems={auditPagination.totalItems}
                totalPages={auditPagination.totalPages}
                startIndex={auditPagination.startIndex}
                endIndex={auditPagination.endIndex}
                onPageChange={auditPagination.setPage}
                onPageSizeChange={auditPagination.setPageSize}
                isEn={isEn}
              />
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title={isEn ? 'Force Sign Out Session' : 'সেশন লগআউট করুন'}
        message={
          revokeTarget
            ? isEn
              ? `Sign out the active session for "${revokeTarget.username}" (${revokeTarget.ipAddress || 'unknown IP'})?`
              : `আপনি কি "${revokeTarget.username}"-এর সক্রিয় সেশনটি (${revokeTarget.ipAddress || 'unknown'}) বাতিল করতে চান?`
            : ''
        }
        confirmLabel={isEn ? 'Force Logout' : 'লগআউট করুন'}
        cancelLabel={isEn ? 'Cancel' : 'বাতিল'}
        language={language}
        danger
        loading={revoking}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={handleConfirmRevoke}
      />

      <ConfirmDialog
        open={revokeOtherOpen}
        title={isEn ? 'Sign Out All Other Sessions' : 'অন্যান্য সকল সেশন লগআউট'}
        message={
          isEn
            ? `This will immediately sign out ${securityStats.otherSessions} other active session(s) across the system, leaving only your current session active.`
            : `এটি আপনার বর্তমান সেশন বাদে সিস্টেমের অন্য ${securityStats.otherSessions}টি সক্রিয় সেশন তাৎক্ষণিকভাবে লগআউট করবে।`
        }
        confirmLabel={isEn ? 'Sign Out Others' : 'অন্যান্য লগআউট করুন'}
        cancelLabel={isEn ? 'Cancel' : 'বাতিল'}
        language={language}
        danger
        loading={revokingOthers}
        onCancel={() => setRevokeOtherOpen(false)}
        onConfirm={handleConfirmRevokeOther}
      />
    </div>
  );
}
