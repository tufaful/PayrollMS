import {
  Check,
  Copy,
  Download,
  History,
  KeyRound,
  LockOpen,
  LogOut,
  Monitor,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
  User,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {
  hasModulePermission,
  type AppLanguage,
  type AuditLog,
  type AuthUser,
  type LoginEventType,
  type LoginHistoryEntry,
  type RoleDefinition,
  type UserSessionInfo,
} from '../shared/payrollEngine';
import {
  apiFetch,
  checkPasswordStrength,
  deleteUserAccount,
  disableTotp,
  enableTotp,
  fetchActiveSessions,
  fetchSecurityLogs,
  forceUserPasswordReset,
  getRoleDisplayLabel,
  regenerateTotpBackupCodes,
  requestTotpSetup,
  resetUserTwoFactor,
  revokeSessionById,
  revokeUserSessions,
  setAccessToken,
  unlockUserAccount,
  updateUserAccount,
} from '../utils/authClient';
import {usePagination} from '../hooks/usePagination';
import ConfirmDialog from './ConfirmDialog';
import TablePagination from './TablePagination';

export type UserAccountModalTab = 'profile' | 'security' | 'sessions';

interface UnifiedUserAccountModalProps {
  open: boolean;
  language: AppLanguage;
  currentUser: AuthUser;
  targetUser: AuthUser | null;
  roles?: RoleDefinition[];
  departmentNames?: string[];
  activeAdminCount?: number;
  initialTab?: UserAccountModalTab;
  onClose: () => void;
  onUsersUpdated?: (users: AuthUser[]) => void;
  onCurrentUserUpdated?: (updatedUser: AuthUser) => void;
  onSignOut?: () => void;
}

function isUserLockedNow(u: AuthUser): boolean {
  if (!u.lockedUntil) return false;
  const until = new Date(u.lockedUntil).getTime();
  return Number.isFinite(until) && until > Date.now();
}

function formatDateTime(iso: string | null | undefined, isEn: boolean): string {
  if (!iso) return isEn ? 'Never' : 'কখনো নয়';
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

function getLoginEventDisplay(
  eventType: LoginEventType,
  isEn: boolean
): {label: string; toneClass: string} {
  switch (eventType) {
    case 'LOGIN_SUCCESS':
      return {label: isEn ? 'Signed In' : 'সফল লগইন', toneClass: 'text-emerald-700'};
    case 'LOGIN_FAILED':
      return {label: isEn ? 'Failed Attempt' : 'ব্যর্থ চেষ্টা', toneClass: 'text-amber-700'};
    case 'ACCOUNT_LOCKED':
      return {label: isEn ? 'Account Locked' : 'অ্যাকাউন্ট লক', toneClass: 'text-rose-700'};
    case 'LOGOUT':
      return {label: isEn ? 'Signed Out' : 'লগআউট', toneClass: 'text-slate-600'};
    case 'IDLE_LOGOUT':
      return {label: isEn ? 'Idle Auto-Logout' : 'নিষ্ক্রিয়তায় লগআউট', toneClass: 'text-amber-700'};
    case 'SESSION_REVOKED':
      return {label: isEn ? 'Session Revoked' : 'সেশন বাতিল', toneClass: 'text-rose-700'};
    case 'PASSWORD_CHANGED':
      return {label: isEn ? 'Password Changed' : 'পাসওয়ার্ড পরিবর্তন', toneClass: 'text-teal-700'};
    case 'TOTP_ENABLED':
      return {label: isEn ? '2FA Enabled' : '২এফএ চালু হয়েছে', toneClass: 'text-teal-700'};
    case 'TOTP_DISABLED':
      return {label: isEn ? '2FA Disabled' : '২এফএ বন্ধ হয়েছে', toneClass: 'text-amber-700'};
    case 'TOTP_RESET':
      return {label: isEn ? '2FA Reset' : '২এফএ রিসেট', toneClass: 'text-rose-700'};
    case 'TOTP_BACKUP_USED':
      return {label: isEn ? 'Backup Code Used' : 'ব্যাকআপ কোড ব্যবহৃত', toneClass: 'text-teal-700'};
    case 'REAUTH_SUCCESS':
      return {label: isEn ? 'Action Re-verified' : 'যাচাই সফল', toneClass: 'text-emerald-700'};
    case 'REAUTH_FAILED':
      return {label: isEn ? 'Re-verify Failed' : 'যাচাই ব্যর্থ', toneClass: 'text-rose-700'};
    default:
      return {label: eventType, toneClass: 'text-slate-700'};
  }
}

export default function UnifiedUserAccountModal({
  open,
  language,
  currentUser,
  targetUser,
  roles = [],
  departmentNames = [],
  activeAdminCount = 1,
  initialTab,
  onClose,
  onUsersUpdated,
  onCurrentUserUpdated,
  onSignOut,
}: UnifiedUserAccountModalProps) {
  const isEn = language === 'en';
  const user = targetUser;
  const isSelf = Boolean(user && currentUser.id === user.id);
  const canManageSystem =
    currentUser.role === 'admin' ||
    hasModulePermission(currentUser.permissions, 'users_security', 'manage');
  const canEditProfile = Boolean(user && canManageSystem && roles.length > 0);
  const isLastAdmin = Boolean(
    user && user.role === 'admin' && user.isActive && activeAdminCount <= 1
  );

  const [activeTab, setActiveTab] = useState<UserAccountModalTab>('profile');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEscapeKey(open, onClose);

  // Profile tab state (admin edit)
  const [displayName, setDisplayName] = useState('');
  const [roleSlug, setRoleSlug] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [scopeAllDepartments, setScopeAllDepartments] = useState(true);
  const [allowedDepartments, setAllowedDepartments] = useState<string[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletingUser, setDeletingUser] = useState(false);

  // Security tab state — Self-service password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Security tab state — Self-service 2FA
  const [setupLoading, setSetupLoading] = useState(false);
  const [setupSecret, setSetupSecret] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [totpPassword, setTotpPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [totpSubmitting, setTotpSubmitting] = useState(false);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [manageMode, setManageMode] = useState<'status' | 'regenerate' | 'disable'>('status');

  // Security tab state — Admin managing another user
  const [tempPassword, setTempPassword] = useState('');
  const [forcingReset, setForcingReset] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [reset2faConfirmOpen, setReset2faConfirmOpen] = useState(false);
  const [resetting2fa, setResetting2fa] = useState(false);

  // Sessions tab state
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState('');
  const [userSessions, setUserSessions] = useState<UserSessionInfo[]>([]);
  const [userLoginHistory, setUserLoginHistory] = useState<LoginHistoryEntry[]>([]);
  const [userAuditLogs, setUserAuditLogs] = useState<AuditLog[]>([]);
  const [revokeSessionTarget, setRevokeSessionTarget] = useState<UserSessionInfo | null>(null);
  const [revokingSingle, setRevokingSingle] = useState(false);
  const [revokeAllConfirmOpen, setRevokeAllConfirmOpen] = useState(false);
  const [revokingAll, setRevokingAll] = useState(false);
  const [activityView, setActivityView] = useState<'login' | 'audit'>('login');
  const loginHistoryPagination = usePagination(userLoginHistory, {
    initialPageSize: 25,
    resetKey: `${user?.id ?? 0}|${activityView}|login`,
  });
  const auditLogsPagination = usePagination(userAuditLogs, {
    initialPageSize: 25,
    resetKey: `${user?.id ?? 0}|${activityView}|audit`,
  });

  useEffect(() => {
    if (!open || !user) return;
    const defaultTab: UserAccountModalTab =
      initialTab || (isSelf ? 'security' : isUserLockedNow(user) ? 'security' : 'profile');
    setActiveTab(defaultTab);
    setErrorMsg('');
    setSuccessMsg('');

    setDisplayName(user.displayName);
    setRoleSlug(user.role);
    setIsActive(user.isActive);
    setMustChangePassword(user.mustChangePassword);
    const hasScoped =
      user.role !== 'admin' &&
      Array.isArray(user.allowedDepartments) &&
      user.allowedDepartments.length > 0;
    setScopeAllDepartments(!hasScoped);
    setAllowedDepartments(hasScoped ? [...user.allowedDepartments] : []);

    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setTempPassword('');
    setSetupSecret('');
    setSetupToken('');
    setQrDataUrl('');
    setTotpPassword('');
    setTotpCode('');
    setBackupCodes([]);
    setManageMode('status');
    setSessionsError('');
    setActivityView('login');
  }, [open, user?.id, initialTab, isSelf]);

  // Keep profile fields fresh when parent updates targetUser
  useEffect(() => {
    if (!open || !user) return;
    setDisplayName(user.displayName);
    setRoleSlug(user.role);
    setIsActive(user.isActive);
    setMustChangePassword(user.mustChangePassword);
    const hasScoped =
      user.role !== 'admin' &&
      Array.isArray(user.allowedDepartments) &&
      user.allowedDepartments.length > 0;
    setScopeAllDepartments(!hasScoped);
    setAllowedDepartments(hasScoped ? [...user.allowedDepartments] : []);
  }, [
    open,
    user?.displayName,
    user?.role,
    user?.isActive,
    user?.mustChangePassword,
    user?.totpEnabled,
    user?.failedLoginAttempts,
    user?.lockedUntil,
  ]);

  const loadUserSessionsAndLogs = useCallback(async () => {
    if (!user || !canManageSystem) return;
    setSessionsLoading(true);
    setSessionsError('');
    try {
      const [allSessions, logsRes] = await Promise.all([
        fetchActiveSessions(),
        fetchSecurityLogs({limit: 100, userId: user.id, username: user.username}),
      ]);
      const uname = user.username.toLowerCase();
      setUserSessions(
        allSessions.filter(
          (s) => s.userId === user.id || s.username.toLowerCase() === uname
        )
      );
      setUserLoginHistory(
        (logsRes.loginHistory || []).filter(
          (h) => h.userId === user.id || h.username.toLowerCase() === uname
        )
      );
      setUserAuditLogs(
        (logsRes.securityAuditLogs || []).filter(
          (a) =>
            (a.targetUsername || '').toLowerCase() === uname ||
            (a.actorUsername || '').toLowerCase() === uname
        )
      );
    } catch (err) {
      setSessionsError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to load sessions and activity.'
            : 'সেশন ও কার্যক্রম লোড করা যায়নি।'
      );
    } finally {
      setSessionsLoading(false);
    }
  }, [user, canManageSystem, isEn]);

  useEffect(() => {
    if (open && activeTab === 'sessions' && canManageSystem && user) {
      loadUserSessionsAndLogs();
    }
  }, [open, activeTab, canManageSystem, user?.id, loadUserSessionsAndLogs]);

  const availableDepts = useMemo(() => {
    const set = new Set<string>(departmentNames);
    if (user?.allowedDepartments) {
      for (const d of user.allowedDepartments) {
        if (d) set.add(d);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [departmentNames, user?.allowedDepartments]);

  const roleMap = useMemo(() => {
    const m = new Map<string, RoleDefinition>();
    for (const r of roles) m.set(r.slug, r);
    return m;
  }, [roles]);

  if (!open || !user) return null;

  const resolvedRoleLabel =
    roleMap.get(user.role)?.[isEn ? 'nameEn' : 'nameBn'] ||
    getRoleDisplayLabel(user, isEn);

  const locked = isUserLockedNow(user);
  const is2faEnabled = Boolean(user.totpEnabled);
  const canManageSelf2fa = isSelf && user.id > 0;
  const selfPwStrength = checkPasswordStrength(newPassword);
  const tempPwStrength = checkPasswordStrength(tempPassword);

  const toggleDept = (deptName: string) => {
    setAllowedDepartments((prev) =>
      prev.includes(deptName) ? prev.filter((d) => d !== deptName) : [...prev, deptName]
    );
  };

  const syncUpdatedUsersList = (users: AuthUser[]) => {
    onUsersUpdated?.(users);
    const refreshedSelf = users.find((item) => item.id === currentUser.id);
    if (refreshedSelf) {
      onCurrentUserUpdated?.(refreshedSelf);
    }
  };

  // --- Profile Handlers ---
  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEditProfile) return;
    setErrorMsg('');
    setSuccessMsg('');

    if (!displayName.trim()) {
      setErrorMsg(isEn ? 'Full name is required.' : 'পূর্ণ নাম অবশ্যই দিতে হবে।');
      return;
    }
    if (roleSlug !== 'admin' && !scopeAllDepartments && allowedDepartments.length === 0) {
      setErrorMsg(
        isEn
          ? 'Select at least one department or choose All Departments.'
          : 'অন্তত একটি ডিপার্টমেন্ট নির্বাচন করুন অথবা "সকল ডিপার্টমেন্ট" বেছে নিন।'
      );
      return;
    }

    setSavingProfile(true);
    try {
      const res = await updateUserAccount(user.id, {
        displayName: displayName.trim(),
        role: roleSlug,
        isActive: isSelf || isLastAdmin ? true : isActive,
        allowedDepartments: roleSlug === 'admin' || scopeAllDepartments ? [] : allowedDepartments,
        mustChangePassword,
      });
      syncUpdatedUsersList(res.users);
      setSuccessMsg(isEn ? 'Profile & access saved.' : 'প্রোফাইল ও অ্যাক্সেস সংরক্ষণ হয়েছে।');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to update profile.'
            : 'প্রোফাইল আপডেট করা যায়নি।'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleConfirmDelete = async () => {
    setDeletingUser(true);
    setErrorMsg('');
    try {
      const updated = await deleteUserAccount(user.id);
      syncUpdatedUsersList(updated);
      setDeleteConfirmOpen(false);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to delete user.'
            : 'ইউজার মুছে ফেলা যায়নি।'
      );
      setDeleteConfirmOpen(false);
    } finally {
      setDeletingUser(false);
    }
  };

  // --- Self-Service Security Handlers ---
  const handleSubmitSelfPassword = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (!selfPwStrength.valid) {
      setErrorMsg(isEn ? selfPwStrength.errorEn : selfPwStrength.errorBn);
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg(isEn ? 'New passwords do not match.' : 'নতুন পাসওয়ার্ড দুটি মিলছে না।');
      return;
    }
    setSavingPassword(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({currentPassword, newPassword}),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(
          data.error || (isEn ? 'Could not update password.' : 'পাসওয়ার্ড পরিবর্তন করা যায়নি।')
        );
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (data.token) setAccessToken(data.token);
      if (data.user) {
        onCurrentUserUpdated?.(data.user);
      }
      setSuccessMsg(
        isEn ? 'Password updated successfully.' : 'আপনার পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।'
      );
    } catch {
      setErrorMsg(isEn ? 'Server connection failed.' : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleStart2faSetup = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setBackupCodes([]);
    setSetupLoading(true);
    try {
      const setup = await requestTotpSetup();
      const dataUrl = await QRCode.toDataURL(setup.otpauthUri, {
        width: 184,
        margin: 1,
        color: {dark: '#0f172a', light: '#ffffff'},
      });
      setSetupSecret(setup.secret);
      setSetupToken(setup.setupToken);
      setQrDataUrl(dataUrl);
      setTotpPassword('');
      setTotpCode('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to initialize 2FA setup.'
            : '২এফএ সেটআপ শুরু করা যায়নি।'
      );
    } finally {
      setSetupLoading(false);
    }
  };

  const handleConfirmEnable2fa = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setTotpSubmitting(true);
    try {
      const res = await enableTotp({
        setupToken,
        code: totpCode.trim(),
        currentPassword: totpPassword,
      });
      setBackupCodes(res.backupCodes || []);
      setSetupSecret('');
      setSetupToken('');
      setQrDataUrl('');
      setTotpPassword('');
      setTotpCode('');
      onCurrentUserUpdated?.(res.user);
      setSuccessMsg(
        isEn
          ? 'Two-Factor Authentication is now active. Save your backup recovery codes below!'
          : '২এফএ (2FA) সফলভাবে চালু হয়েছে। নিচের ব্যাকআপ কোডগুলো নিরাপদে সংরক্ষণ করুন!'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to verify and enable 2FA.'
            : '২এফএ যাচাই করে চালু করা যায়নি।'
      );
    } finally {
      setTotpSubmitting(false);
    }
  };

  const handleManage2faAction = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setTotpSubmitting(true);
    try {
      if (manageMode === 'disable') {
        const res = await disableTotp({
          currentPassword: totpPassword,
          code: totpCode.trim(),
        });
        onCurrentUserUpdated?.(res.user);
        setBackupCodes([]);
        setManageMode('status');
        setTotpPassword('');
        setTotpCode('');
        setSuccessMsg(
          isEn ? 'Two-Factor Authentication has been disabled.' : '২এফএ (2FA) বন্ধ করা হয়েছে।'
        );
      } else if (manageMode === 'regenerate') {
        const res = await regenerateTotpBackupCodes({
          currentPassword: totpPassword,
          code: totpCode.trim(),
        });
        onCurrentUserUpdated?.(res.user);
        setBackupCodes(res.backupCodes || []);
        setManageMode('status');
        setTotpPassword('');
        setTotpCode('');
        setSuccessMsg(
          isEn
            ? '8 fresh backup recovery codes generated. Previous codes are now invalid.'
            : '৮টি নতুন ব্যাকআপ কোড তৈরি হয়েছে। পুরোনো কোডগুলো বাতিল করা হয়েছে।'
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? '2FA update failed.'
            : '২এফএ আপডেট সম্পন্ন করা যায়নি।'
      );
    } finally {
      setTotpSubmitting(false);
    }
  };

  const handleCopySecret = async () => {
    if (!setupSecret) return;
    try {
      await navigator.clipboard.writeText(setupSecret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyBackupCodes = async () => {
    if (backupCodes.length === 0) return;
    try {
      await navigator.clipboard.writeText(backupCodes.join('\n'));
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadBackupCodes = () => {
    if (backupCodes.length === 0) return;
    const text = [
      'Corporate Payroll - 2FA Backup Recovery Codes',
      `Account: @${user.username}`,
      `Generated: ${new Date().toISOString()}`,
      '',
      'Each code can be used ONCE if you lose access to your Authenticator app:',
      ...backupCodes.map((c, i) => `${i + 1}. ${c}`),
    ].join('\n');
    const blob = new Blob([text], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `payroll_2fa_backup_codes_${user.username}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // --- Admin Security Recovery Handlers ---
  const handleUnlockUser = async () => {
    setUnlocking(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const updated = await unlockUserAccount(user.id);
      syncUpdatedUsersList(updated);
      setSuccessMsg(
        isEn ? `Account "${user.username}" unlocked.` : `"${user.username}" অ্যাকাউন্ট আনলক করা হয়েছে।`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to unlock user.'
            : 'অ্যাকাউন্ট আনলক করা যায়নি।'
      );
    } finally {
      setUnlocking(false);
    }
  };

  const handleForcePasswordReset = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (tempPassword && !tempPwStrength.valid) {
      setErrorMsg(isEn ? tempPwStrength.errorEn : tempPwStrength.errorBn);
      return;
    }
    setForcingReset(true);
    try {
      const updated = await forceUserPasswordReset(user.id, tempPassword || undefined);
      syncUpdatedUsersList(updated);
      setTempPassword('');
      setSuccessMsg(
        isEn
          ? `Password reset enforced for "${user.username}". Active sessions were signed out.`
          : `"${user.username}"-এর জন্য পরবর্তী লগইনে পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক করা হয়েছে ও সেশন লগআউট করা হয়েছে।`
      );
      if (activeTab === 'sessions') loadUserSessionsAndLogs();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to force password reset.'
            : 'ফোর্স পাসওয়ার্ড রিসেট করা যায়নি।'
      );
    } finally {
      setForcingReset(false);
    }
  };

  const handleConfirmReset2fa = async () => {
    setResetting2fa(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const updated = await resetUserTwoFactor(user.id);
      syncUpdatedUsersList(updated);
      setReset2faConfirmOpen(false);
      setSuccessMsg(
        isEn
          ? `Two-factor authentication has been reset for "${user.username}".`
          : `"${user.username}" অ্যাকাউন্টের ২এফএ (2FA) রিসেট করা হয়েছে।`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to reset 2FA.'
            : '২এফএ রিসেট করা যায়নি।'
      );
      setReset2faConfirmOpen(false);
    } finally {
      setResetting2fa(false);
    }
  };

  // --- Sessions Handlers ---
  const handleConfirmRevokeSingle = async () => {
    if (!revokeSessionTarget) return;
    setRevokingSingle(true);
    setSessionsError('');
    setSuccessMsg('');
    try {
      const updatedAll = await revokeSessionById(revokeSessionTarget.jti);
      const uname = user.username.toLowerCase();
      setUserSessions(
        updatedAll.filter((s) => s.userId === user.id || s.username.toLowerCase() === uname)
      );
      setSuccessMsg(isEn ? 'Session signed out.' : 'সেশনটি লগআউট করা হয়েছে।');
      setRevokeSessionTarget(null);
      loadUserSessionsAndLogs();
    } catch (err) {
      setSessionsError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to revoke session.'
            : 'সেশন বাতিল করা যায়নি।'
      );
      setRevokeSessionTarget(null);
    } finally {
      setRevokingSingle(false);
    }
  };

  const handleConfirmRevokeAll = async () => {
    setRevokingAll(true);
    setSessionsError('');
    setSuccessMsg('');
    try {
      const res = await revokeUserSessions(user.id);
      setRevokeAllConfirmOpen(false);
      setSuccessMsg(
        isEn
          ? `Signed out ${res.revokedCount} active session(s) for "${user.username}".`
          : `"${user.username}"-এর ${res.revokedCount}টি সক্রিয় সেশন লগআউট করা হয়েছে।`
      );
      loadUserSessionsAndLogs();
    } catch (err) {
      setSessionsError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to sign out sessions.'
            : 'সেশন লগআউট করা যায়নি।'
      );
      setRevokeAllConfirmOpen(false);
    } finally {
      setRevokingAll(false);
    }
  };

  const deptScopeSummary =
    user.role === 'admin' || !user.allowedDepartments || user.allowedDepartments.length === 0
      ? isEn
        ? 'All Departments'
        : 'সকল ডিপার্টমেন্ট'
      : user.allowedDepartments.join(', ');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 truncate">
              {user.displayName}
              {isSelf && (
                <span className="ml-1.5 text-xs font-medium text-teal-700">
                  · {isEn ? 'You' : 'আপনি'}
                </span>
              )}
            </h3>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span className="font-mono-num">@{user.username}</span>
              <span aria-hidden="true">·</span>
              <span>{resolvedRoleLabel}</span>
              <span aria-hidden="true">·</span>
              <span className={user.isActive ? 'font-medium text-emerald-700' : 'font-medium text-rose-700'}>
                {user.isActive ? (isEn ? 'Active' : 'সক্রিয়') : isEn ? 'Inactive' : 'নিষ্ক্রিয়'}
              </span>
              {is2faEnabled && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-teal-700">{isEn ? '2FA On' : '২এফএ চালু'}</span>
                </>
              )}
              {locked && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-rose-700">{isEn ? 'Locked Out' : 'লকআউট'}</span>
                </>
              )}
              {user.mustChangePassword && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-amber-700">
                    {isEn ? 'Password reset pending' : 'পাসওয়ার্ড পরিবর্তন বাকি'}
                  </span>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Unified 3-Tab Segmented Bar */}
        <div className="border-b border-slate-100 bg-slate-50/60 px-6 py-2.5">
          <div role="tablist" className="grid grid-cols-3 gap-1 rounded-lg bg-slate-200/70 p-1">
            {(
              [
                {id: 'profile', labelEn: 'Profile & Access', labelBn: 'প্রোফাইল ও অ্যাক্সেস', icon: User},
                {id: 'security', labelEn: 'Security & 2FA', labelBn: 'নিরাপত্তা ও ২এফএ', icon: ShieldCheck},
                {id: 'sessions', labelEn: 'Sessions & Activity', labelBn: 'সেশন ও কার্যক্রম', icon: Monitor},
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setErrorMsg('');
                    setSuccessMsg('');
                  }}
                  className={`inline-flex min-h-[36px] min-w-0 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{isEn ? tab.labelEn : tab.labelBn}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              {successMsg}
            </div>
          )}

          {/* TAB 1: PROFILE & ACCESS */}
          {activeTab === 'profile' && (
            canEditProfile ? (
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isEn ? 'Username' : 'ইউজারনেম'}
                    </label>
                    <input
                      type="text"
                      disabled
                      value={user.username}
                      className="font-mono-num min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isEn ? 'Full Name' : 'পূর্ণ নাম'}
                    </label>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isEn ? 'Access Role' : 'অ্যাক্সেস রোল'}
                  </label>
                  <select
                    value={roleSlug}
                    disabled={isLastAdmin}
                    onChange={(e) => setRoleSlug(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none disabled:opacity-60"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.slug}>
                        {isEn ? r.nameEn : r.nameBn}
                        {r.descriptionEn || r.descriptionBn
                          ? ` — ${isEn ? r.descriptionEn : r.descriptionBn}`
                          : ''}
                      </option>
                    ))}
                  </select>
                  {isLastAdmin && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      {isEn
                        ? 'At least one active Admin account must remain.'
                        : 'অন্তত একজন সক্রিয় অ্যাডমিন থাকতে হবে।'}
                    </p>
                  )}
                </div>

                {/* Department Access Scope */}
                <div className="space-y-2 border-t border-slate-100 pt-4">
                  <div className="text-xs font-semibold text-slate-800">
                    {isEn ? 'Department Access Scope' : 'ডিপার্টমেন্ট অ্যাক্সেস সীমা'}
                  </div>
                  {roleSlug === 'admin' ? (
                    <p className="text-xs text-slate-500">
                      {isEn
                        ? 'System Admin always has full access to every department.'
                        : 'অ্যাডমিন রোলের জন্য সর্বদা সকল ডিপার্টমেন্টের পূর্ণ অ্যাক্সেস থাকে।'}
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-4 text-xs">
                        <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
                          <input
                            type="radio"
                            name="modalDeptScope"
                            checked={scopeAllDepartments}
                            onChange={() => setScopeAllDepartments(true)}
                            className="text-teal-700"
                          />
                          {isEn ? 'All Departments' : 'সকল ডিপার্টমেন্ট'}
                        </label>
                        <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
                          <input
                            type="radio"
                            name="modalDeptScope"
                            checked={!scopeAllDepartments}
                            onChange={() => setScopeAllDepartments(false)}
                            className="text-teal-700"
                          />
                          {isEn ? 'Specific Departments Only' : 'নির্দিষ্ট ডিপার্টমেন্ট'}
                        </label>
                      </div>

                      {!scopeAllDepartments && (
                        <div className="mt-2 max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                          {availableDepts.length === 0 ? (
                            <p className="text-xs text-slate-500">
                              {isEn
                                ? 'No departments configured yet.'
                                : 'এখনো কোনো ডিপার্টমেন্ট তৈরি করা হয়নি।'}
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                              {availableDepts.map((dept) => (
                                <label
                                  key={dept}
                                  className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer py-0.5"
                                >
                                  <input
                                    type="checkbox"
                                    checked={allowedDepartments.includes(dept)}
                                    onChange={() => toggleDept(dept)}
                                    className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                                  />
                                  <span className="truncate">{dept}</span>
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Account Status Toggle */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">
                      {isEn ? 'Account Status' : 'অ্যাকাউন্ট অবস্থা'}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {isSelf
                        ? isEn
                          ? 'You cannot deactivate your own account.'
                          : 'নিজের অ্যাকাউন্ট নিষ্ক্রিয় করা যাবে না।'
                        : isLastAdmin
                          ? isEn
                            ? 'At least one active Admin is required.'
                            : 'অন্তত একজন সক্রিয় অ্যাডমিন থাকতে হবে।'
                          : isEn
                            ? 'Inactive accounts are immediately blocked from signing in.'
                            : 'নিষ্ক্রিয় করলে এই ইউজার আর লগইন করতে পারবেন না।'}
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isActive}
                      disabled={isSelf || isLastAdmin}
                      onClick={() => setIsActive((prev) => !prev)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-teal-600 disabled:opacity-45 disabled:cursor-not-allowed ${
                        isActive ? 'bg-teal-700' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                          isActive ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                    <span
                      className={`text-xs font-semibold ${
                        isActive ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {isActive ? (isEn ? 'Active' : 'সক্রিয়') : isEn ? 'Inactive' : 'নিষ্ক্রিয়'}
                    </span>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                  <div>
                    {!isSelf && !isLastAdmin && (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmOpen(true)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {isEn ? 'Delete Account' : 'অ্যাকাউন্ট মুছুন'}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {isEn ? 'Close' : 'বন্ধ করুন'}
                    </button>
                    <button
                      type="submit"
                      disabled={savingProfile}
                      className="min-h-[38px] rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {savingProfile
                        ? isEn
                          ? 'Saving...'
                          : 'সংরক্ষণ হচ্ছে...'
                        : isEn
                          ? 'Save Profile'
                          : 'প্রোফাইল সংরক্ষণ করুন'}
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <div className="space-y-4 text-sm">
                <dl className="divide-y divide-slate-100">
                  <div className="grid grid-cols-3 gap-2 py-2.5 text-xs">
                    <dt className="font-medium text-slate-500">{isEn ? 'Full Name' : 'পূর্ণ নাম'}</dt>
                    <dd className="col-span-2 font-semibold text-slate-900">{user.displayName}</dd>
                  </div>
                  <div className="grid grid-cols-3 gap-2 py-2.5 text-xs">
                    <dt className="font-medium text-slate-500">{isEn ? 'Username' : 'ইউজারনেম'}</dt>
                    <dd className="col-span-2 font-mono-num text-slate-800">@{user.username}</dd>
                  </div>
                  <div className="grid grid-cols-3 gap-2 py-2.5 text-xs">
                    <dt className="font-medium text-slate-500">{isEn ? 'Role' : 'রোল'}</dt>
                    <dd className="col-span-2 font-semibold text-slate-800">{resolvedRoleLabel}</dd>
                  </div>
                  <div className="grid grid-cols-3 gap-2 py-2.5 text-xs">
                    <dt className="font-medium text-slate-500">
                      {isEn ? 'Department Scope' : 'ডিপার্টমেন্ট সীমা'}
                    </dt>
                    <dd className="col-span-2 text-slate-700">{deptScopeSummary}</dd>
                  </div>
                  <div className="grid grid-cols-3 gap-2 py-2.5 text-xs">
                    <dt className="font-medium text-slate-500">{isEn ? 'Last Login' : 'সর্বশেষ লগইন'}</dt>
                    <dd className="col-span-2 font-mono-num text-slate-700">
                      {formatDateTime(user.lastLoginAt, isEn)}
                    </dd>
                  </div>
                </dl>
                <p className="text-[11px] text-slate-500">
                  {isEn
                    ? 'Contact a System Admin if you need to change your role or department access.'
                    : 'রোল বা ডিপার্টমেন্ট সীমা পরিবর্তন করতে অ্যাডমিনের সাথে যোগাযোগ করুন।'}
                </p>
              </div>
            )
          )}

          {/* TAB 2: SECURITY & 2FA */}
          {activeTab === 'security' && (
            isSelf ? (
              <div className="space-y-6">
                {/* Password Section */}
                <form onSubmit={handleSubmitSelfPassword} className="space-y-3.5">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                    <KeyRound className="h-4 w-4 text-teal-700" />
                    <h4 className="text-sm font-bold text-slate-900">
                      {isEn ? 'Change Password' : 'পাসওয়ার্ড পরিবর্তন'}
                    </h4>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isEn ? 'Current Password' : 'বর্তমান পাসওয়ার্ড'}
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {isEn ? 'New Password' : 'নতুন পাসওয়ার্ড'}
                      </label>
                      <input
                        type="password"
                        required
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {isEn ? 'Confirm New Password' : 'নতুন পাসওয়ার্ড নিশ্চিত করুন'}
                      </label>
                      <input
                        type="password"
                        required
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          selfPwStrength.hasMinLength && selfPwStrength.hasMaxLength
                            ? 'text-emerald-700 font-medium'
                            : 'text-slate-500'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {isEn ? '8+ chars' : '৮+ অক্ষর'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          selfPwStrength.hasLetter ? 'text-emerald-700 font-medium' : 'text-slate-500'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {isEn ? 'Letter (A-Z)' : 'অক্ষর (A-Z)'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          selfPwStrength.hasNumber ? 'text-emerald-700 font-medium' : 'text-slate-500'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {isEn ? 'Number (0-9)' : 'সংখ্যা (0-9)'}
                      </span>
                    </div>
                    <button
                      type="submit"
                      disabled={savingPassword}
                      className="min-h-[38px] rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {savingPassword
                        ? isEn
                          ? 'Updating...'
                          : 'আপডেট হচ্ছে...'
                        : isEn
                          ? 'Update Password'
                          : 'পাসওয়ার্ড আপডেট করুন'}
                    </button>
                  </div>
                </form>

                {/* Two-Factor Authentication Section */}
                {canManageSelf2fa && (
                  <div className="space-y-4 border-t border-slate-200 pt-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="h-4 w-4 text-teal-700" />
                          <h4 className="text-sm font-bold text-slate-900">
                            {is2faEnabled
                              ? isEn
                                ? 'Two-Factor Auth (2FA) · Enabled'
                                : '২এফএ নিরাপত্তা (2FA) · সক্রিয়'
                              : isEn
                                ? 'Two-Factor Auth (2FA) · Disabled'
                                : '২এফএ নিরাপত্তা (2FA) · বন্ধ আছে'}
                          </h4>
                        </div>
                        <p className="text-xs text-slate-500">
                          {is2faEnabled
                            ? isEn
                              ? `${user.totpBackupCodesRemaining ?? 0} backup recovery codes remaining`
                              : `${user.totpBackupCodesRemaining ?? 0}টি ব্যাকআপ রিকভারি কোড অবশিষ্ট`
                            : isEn
                              ? 'Use Google Authenticator, Microsoft Authenticator, or Authy for extra login & action protection.'
                              : 'লগইন ও স্পর্শকাতর কাজে অতিরিক্ত সুরক্ষার জন্য Authenticator অ্যাপ (Google/Microsoft/Authy) যুক্ত করুন।'}
                        </p>
                      </div>

                      {is2faEnabled && manageMode === 'status' && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setManageMode('regenerate');
                              setTotpPassword('');
                              setTotpCode('');
                              setErrorMsg('');
                              setSuccessMsg('');
                            }}
                            className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            {isEn ? 'New Codes' : 'নতুন কোড'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setManageMode('disable');
                              setTotpPassword('');
                              setTotpCode('');
                              setErrorMsg('');
                              setSuccessMsg('');
                            }}
                            className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                          >
                            <ShieldOff className="h-3.5 w-3.5" />
                            {isEn ? 'Disable' : 'বন্ধ করুন'}
                          </button>
                        </div>
                      )}
                    </div>

                    {backupCodes.length > 0 && (
                      <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/70 p-4">
                        <div className="text-xs font-semibold text-amber-950">
                          {isEn
                            ? 'Save these 8 single-use backup recovery codes in a safe place'
                            : 'এই ৮টি একবার-ব্যবহারযোগ্য ব্যাকআপ কোড নিরাপদ স্থানে সংরক্ষণ করুন'}
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {backupCodes.map((codeItem) => (
                            <div
                              key={codeItem}
                              className="font-mono-num rounded border border-amber-200 bg-white px-2.5 py-1.5 text-center text-xs font-semibold tracking-wider text-slate-900"
                            >
                              {codeItem}
                            </div>
                          ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={handleCopyBackupCodes}
                            className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            {copiedCodes ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            {copiedCodes
                              ? isEn
                                ? 'Copied'
                                : 'কপি হয়েছে'
                              : isEn
                                ? 'Copy All'
                                : 'সব কপি করুন'}
                          </button>
                          <button
                            type="button"
                            onClick={handleDownloadBackupCodes}
                            className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            {isEn ? 'Download (.txt)' : 'ডাউনলোড (.txt)'}
                          </button>
                        </div>
                      </div>
                    )}

                    {!is2faEnabled && !setupToken && (
                      <button
                        type="button"
                        onClick={handleStart2faSetup}
                        disabled={setupLoading}
                        className="min-h-[40px] inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        {setupLoading
                          ? isEn
                            ? 'Generating QR Code...'
                            : 'QR কোড তৈরি হচ্ছে...'
                          : isEn
                            ? 'Set Up Two-Factor Authentication'
                            : '২এফএ (2FA) সেটআপ শুরু করুন'}
                      </button>
                    )}

                    {!is2faEnabled && setupToken && (
                      <form onSubmit={handleConfirmEnable2fa} className="space-y-4">
                        <div className="flex flex-col sm:flex-row items-center gap-4 border-b border-slate-100 pb-4">
                          {qrDataUrl && (
                            <img
                              src={qrDataUrl}
                              alt="2FA Authenticator QR Code"
                              referrerPolicy="no-referrer"
                              className="h-40 w-40 shrink-0 rounded-lg border border-slate-200 bg-white p-1.5"
                            />
                          )}
                          <div className="min-w-0 flex-1 space-y-2 text-xs">
                            <div className="font-semibold text-slate-900">
                              {isEn
                                ? '1. Scan QR code in your Authenticator app'
                                : '১. Authenticator অ্যাপ দিয়ে QR কোডটি স্ক্যান করুন'}
                            </div>
                            <p className="text-slate-600">
                              {isEn
                                ? 'Cannot scan? Enter this secret key manually:'
                                : 'স্ক্যান করতে না পারলে নিচের সিক্রেট কোডটি ম্যানুয়ালি লিখুন:'}
                            </p>
                            <div className="flex items-center gap-2">
                              <code className="font-mono-num flex-1 truncate rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800">
                                {setupSecret}
                              </code>
                              <button
                                type="button"
                                onClick={handleCopySecret}
                                className="min-h-[34px] inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                {copiedSecret ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                                {copiedSecret ? (isEn ? 'Copied' : 'কপি') : isEn ? 'Copy' : 'কপি'}
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {isEn ? '2. Current Password' : '২. বর্তমান পাসওয়ার্ড'}
                            </label>
                            <input
                              type="password"
                              required
                              autoComplete="current-password"
                              value={totpPassword}
                              onChange={(e) => setTotpPassword(e.target.value)}
                              className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {isEn ? '3. 6-Digit App Code' : '৩. অ্যাপের ৬-ডিজিট কোড'}
                            </label>
                            <input
                              type="text"
                              required
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={7}
                              value={totpCode}
                              onChange={(e) => setTotpCode(e.target.value)}
                              placeholder="000000"
                              className="font-mono-num min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-center text-sm font-semibold tracking-[0.2em] focus:border-teal-600 focus:bg-white focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSetupToken('');
                              setSetupSecret('');
                              setQrDataUrl('');
                              setErrorMsg('');
                            }}
                            className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {isEn ? 'Cancel' : 'বাতিল'}
                          </button>
                          <button
                            type="submit"
                            disabled={totpSubmitting}
                            className="min-h-[38px] rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                          >
                            {totpSubmitting
                              ? isEn
                                ? 'Verifying...'
                                : 'যাচাই হচ্ছে...'
                              : isEn
                                ? 'Verify & Enable 2FA'
                                : 'যাচাই করে চালু করুন'}
                          </button>
                        </div>
                      </form>
                    )}

                    {is2faEnabled && manageMode !== 'status' && (
                      <form
                        onSubmit={handleManage2faAction}
                        className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
                      >
                        <div className="text-xs font-semibold text-slate-900">
                          {manageMode === 'disable'
                            ? isEn
                              ? 'Confirm to Disable 2FA'
                              : '২এফএ (2FA) বন্ধ করতে নিশ্চিত করুন'
                            : isEn
                              ? 'Generate 8 Fresh Backup Recovery Codes'
                              : '৮টি নতুন ব্যাকআপ রিকভারি কোড তৈরি করুন'}
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {isEn ? 'Current Password' : 'বর্তমান পাসওয়ার্ড'}
                            </label>
                            <input
                              type="password"
                              required
                              autoComplete="current-password"
                              value={totpPassword}
                              onChange={(e) => setTotpPassword(e.target.value)}
                              className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {manageMode === 'disable'
                                ? isEn
                                  ? '6-Digit or Backup Code'
                                  : '৬-ডিজিট বা ব্যাকআপ কোড'
                                : isEn
                                  ? '6-Digit Authenticator Code'
                                  : 'Authenticator ৬-ডিজিট কোড'}
                            </label>
                            <input
                              type="text"
                              required
                              autoComplete="one-time-code"
                              value={totpCode}
                              onChange={(e) => setTotpCode(e.target.value)}
                              placeholder="000000"
                              className="font-mono-num min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tracking-wider focus:border-teal-600 focus:outline-none"
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setManageMode('status');
                              setTotpPassword('');
                              setTotpCode('');
                              setErrorMsg('');
                            }}
                            className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {isEn ? 'Cancel' : 'বাতিল'}
                          </button>
                          <button
                            type="submit"
                            disabled={totpSubmitting}
                            className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${
                              manageMode === 'disable'
                                ? 'bg-rose-600 hover:bg-rose-700'
                                : 'bg-teal-700 hover:bg-teal-800'
                            }`}
                          >
                            {totpSubmitting
                              ? isEn
                                ? 'Processing...'
                                : 'প্রসেস হচ্ছে...'
                              : manageMode === 'disable'
                                ? isEn
                                  ? 'Disable 2FA'
                                  : '২এফএ বন্ধ করুন'
                                : isEn
                                  ? 'Regenerate Codes'
                                  : 'নতুন কোড তৈরি করুন'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* Admin Managing Another User's Security */
              <div className="space-y-6">
                {/* Lockout & Failed Attempts */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      {isEn ? 'Sign-In Lockout Status' : 'লগইন লকআউট অবস্থা'}
                    </h4>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {locked
                        ? isEn
                          ? `Temporarily locked (${user.failedLoginAttempts} failed attempts).`
                          : `সাময়িকভাবে লক করা আছে (${user.failedLoginAttempts} বার ব্যর্থ চেষ্টা)।`
                        : user.failedLoginAttempts > 0
                          ? isEn
                            ? `${user.failedLoginAttempts} recent failed sign-in attempt(s).`
                            : `সাম্প্রতিক ${user.failedLoginAttempts} বার ভুল লগইন চেষ্টা হয়েছে।`
                          : isEn
                            ? 'Account is unlocked with no failed attempts.'
                            : 'অ্যাকাউন্ট স্বাভাবিক অবস্থায় আছে।'}
                    </p>
                  </div>
                  {(locked || user.failedLoginAttempts > 0) && (
                    <button
                      type="button"
                      disabled={unlocking}
                      onClick={handleUnlockUser}
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      <LockOpen className="h-3.5 w-3.5" />
                      {unlocking
                        ? isEn
                          ? 'Unlocking...'
                          : 'আনলক হচ্ছে...'
                        : isEn
                          ? 'Unlock Account'
                          : 'অ্যাকাউন্ট আনলক করুন'}
                    </button>
                  )}
                </div>

                {/* Force Password Reset */}
                <form
                  onSubmit={handleForcePasswordReset}
                  className="space-y-3 border-b border-slate-100 pb-5"
                >
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-teal-700" />
                    <h4 className="text-sm font-bold text-slate-900">
                      {isEn ? 'Force Password Reset' : 'ফোর্স পাসওয়ার্ড রিসেট'}
                    </h4>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-500">
                    {isEn
                      ? 'Signs out all active sessions immediately and requires the user to choose a new password on next sign-in.'
                      : 'এই ইউজারের সকল সক্রিয় সেশন এখনই লগআউট হবে এবং পরবর্তী লগইনে নতুন পাসওয়ার্ড সেট করা বাধ্যতামূলক হবে।'}
                  </p>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isEn ? 'Optional Temporary Password' : 'অস্থায়ী পাসওয়ার্ড (ঐচ্ছিক)'}
                    </label>
                    <input
                      type="password"
                      value={tempPassword}
                      onChange={(e) => setTempPassword(e.target.value)}
                      placeholder={
                        isEn
                          ? 'Leave blank to keep existing password as temporary'
                          : 'খালি রাখলে বর্তমান পাসওয়ার্ডই অস্থায়ী হিসেবে থাকবে'
                      }
                      className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                    {tempPassword.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                        <span
                          className={`inline-flex items-center gap-1 ${
                            tempPwStrength.hasMinLength && tempPwStrength.hasMaxLength
                              ? 'text-emerald-700 font-medium'
                              : 'text-slate-500'
                          }`}
                        >
                          <Check className="h-3 w-3" />
                          {isEn ? '8+ chars' : '৮+ অক্ষর'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 ${
                            tempPwStrength.hasLetter ? 'text-emerald-700 font-medium' : 'text-slate-500'
                          }`}
                        >
                          <Check className="h-3 w-3" />
                          {isEn ? 'Letter (A-Z)' : 'অক্ষর (A-Z)'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 ${
                            tempPwStrength.hasNumber ? 'text-emerald-700 font-medium' : 'text-slate-500'
                          }`}
                        >
                          <Check className="h-3 w-3" />
                          {isEn ? 'Number (0-9)' : 'সংখ্যা (0-9)'}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={forcingReset}
                      className="min-h-[38px] rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {forcingReset
                        ? isEn
                          ? 'Applying...'
                          : 'কার্যকর হচ্ছে...'
                        : isEn
                          ? 'Require Password Reset'
                          : 'রিসেট বাধ্যতামূলক করুন'}
                    </button>
                  </div>
                </form>

                {/* Admin 2FA Status & Recovery Reset */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-teal-700" />
                      <h4 className="text-sm font-bold text-slate-900">
                        {is2faEnabled
                          ? isEn
                            ? 'Two-Factor Auth (2FA) · Enabled'
                            : '২এফএ নিরাপত্তা (2FA) · চালু আছে'
                          : isEn
                            ? 'Two-Factor Auth (2FA) · Disabled'
                            : '২এফএ নিরাপত্তা (2FA) · বন্ধ আছে'}
                      </h4>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {is2faEnabled
                        ? isEn
                          ? `${user.totpBackupCodesRemaining ?? 0} backup codes remaining. Reset only if this user lost their device and recovery codes.`
                          : `${user.totpBackupCodesRemaining ?? 0}টি ব্যাকআপ কোড অবশিষ্ট। ডিভাইস ও রিকভারি কোড হারিয়ে গেলে রিসেট করুন।`
                        : isEn
                          ? 'Users enable 2FA themselves from their own Security tab after signing in.'
                          : 'লগইনের পর ইউজার নিজেই তার প্রোফাইল থেকে ২এফএ চালু করতে পারবেন।'}
                    </p>
                  </div>
                  {is2faEnabled && (
                    <button
                      type="button"
                      onClick={() => setReset2faConfirmOpen(true)}
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      <ShieldOff className="h-3.5 w-3.5" />
                      {isEn ? 'Reset 2FA' : '২এফএ রিসেট'}
                    </button>
                  )}
                </div>
              </div>
            )
          )}

          {/* TAB 3: SESSIONS & ACTIVITY */}
          {activeTab === 'sessions' && (
            canManageSystem ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      {isEn ? 'Active Sign-In Sessions' : 'সক্রিয় লগইন সেশনসমূহ'}
                    </h4>
                    <p className="text-xs text-slate-500">
                      <span className="font-mono-num">{userSessions.length}</span>{' '}
                      {isEn ? 'active session(s) for this account' : 'টি সক্রিয় সেশন'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={loadUserSessionsAndLogs}
                      disabled={sessionsLoading}
                      className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${sessionsLoading ? 'animate-spin' : ''}`} />
                      {isEn ? 'Refresh' : 'রিফ্রেশ'}
                    </button>
                    {userSessions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setRevokeAllConfirmOpen(true)}
                        className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        {isEn ? 'Sign Out All' : 'সব সেশন লগআউট'}
                      </button>
                    )}
                  </div>
                </div>

                {sessionsError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                    {sessionsError}
                  </div>
                )}

                {sessionsLoading && userSessions.length === 0 ? (
                  <div className="space-y-2">
                    {[1, 2].map((i) => (
                      <div key={i} className="h-12 rounded-lg bg-slate-100 animate-pulse" />
                    ))}
                  </div>
                ) : userSessions.length === 0 ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500">
                    {isEn
                      ? 'No active sessions for this account.'
                      : 'এই অ্যাকাউন্টের কোনো সক্রিয় সেশন নেই।'}
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                        <tr>
                          <th className="px-3.5 py-2">{isEn ? 'Client & IP' : 'ডিভাইস ও আইপি'}</th>
                          <th className="px-3.5 py-2">{isEn ? 'Last Active' : 'সর্বশেষ সক্রিয়'}</th>
                          <th className="px-3.5 py-2 text-right">{isEn ? 'Action' : 'অ্যাকশন'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {userSessions.map((s) => (
                          <tr key={s.jti}>
                            <td className="px-3.5 py-2.5">
                              <div className="font-medium text-slate-900">
                                {summarizeClientAgent(s.userAgent, isEn)}
                              </div>
                              <div className="font-mono-num text-[11px] text-slate-500">
                                {s.ipAddress || 'unknown'}
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono-num text-slate-600 whitespace-nowrap">
                              {formatDateTime(s.lastSeenAt, isEn)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                              {s.isCurrent ? (
                                <span className="font-semibold text-teal-700">
                                  {isEn ? 'Current Session' : 'বর্তমান সেশন'}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setRevokeSessionTarget(s)}
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                                >
                                  <LogOut className="h-3 w-3" />
                                  {isEn ? 'Force Logout' : 'লগআউট'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Per-user Activity History */}
                <div className="border-t border-slate-100 pt-4 space-y-3">
                  <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setActivityView('login')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                        activityView === 'login'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <History className="h-3.5 w-3.5" />
                      {isEn ? 'Login History' : 'লগইন ইতিহাস'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActivityView('audit')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                        activityView === 'audit'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {isEn ? 'Audit Events' : 'অডিট ইভেন্ট'}
                    </button>
                  </div>

                  {activityView === 'login' ? (
                    userLoginHistory.length === 0 ? (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500">
                        {isEn
                          ? 'No sign-in history recorded for this user yet.'
                          : 'এই ইউজারের কোনো লগইন ইতিহাস এখনো নেই।'}
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                            <tr>
                              <th className="px-3 py-2">{isEn ? 'Time' : 'সময়'}</th>
                              <th className="px-3 py-2">{isEn ? 'Event' : 'ইভেন্ট'}</th>
                              <th className="px-3 py-2">{isEn ? 'Details' : 'বিস্তারিত'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {loginHistoryPagination.pagedItems.map((item) => {
                              const ev = getLoginEventDisplay(item.eventType, isEn);
                              return (
                                <tr key={item.id}>
                                  <td className="px-3 py-2 font-mono-num text-slate-600 whitespace-nowrap">
                                    {formatDateTime(item.createdAt, isEn)}
                                  </td>
                                  <td className={`px-3 py-2 font-semibold whitespace-nowrap ${ev.toneClass}`}>
                                    {ev.label}
                                  </td>
                                  <td className="px-3 py-2 text-slate-700">
                                    {item.details || '—'}
                                    {item.ipAddress && (
                                      <span className="ml-1.5 font-mono-num text-[11px] text-slate-400">
                                        · {item.ipAddress}
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                        <div className="px-2.5 pb-2.5">
                          <TablePagination
                            page={loginHistoryPagination.page}
                            pageSize={loginHistoryPagination.pageSize}
                            totalItems={loginHistoryPagination.totalItems}
                            totalPages={loginHistoryPagination.totalPages}
                            startIndex={loginHistoryPagination.startIndex}
                            endIndex={loginHistoryPagination.endIndex}
                            onPageChange={loginHistoryPagination.setPage}
                            onPageSizeChange={loginHistoryPagination.setPageSize}
                            isEn={isEn}
                          />
                        </div>
                      </div>
                    )
                  ) : userAuditLogs.length === 0 ? (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500">
                      {isEn
                        ? 'No security audit events involving this user.'
                        : 'এই ইউজারের সাথে সংশ্লিষ্ট কোনো অডিট লগ নেই।'}
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                          <tr>
                            <th className="px-3 py-2">{isEn ? 'Time' : 'সময়'}</th>
                            <th className="px-3 py-2">{isEn ? 'Action' : 'অ্যাকশন'}</th>
                            <th className="px-3 py-2">{isEn ? 'Summary' : 'বিবরণ'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {auditLogsPagination.pagedItems.map((log) => (
                            <tr key={log.id}>
                              <td className="px-3 py-2 font-mono-num text-slate-600 whitespace-nowrap">
                                {formatDateTime(log.createdAt, isEn)}
                              </td>
                              <td className="px-3 py-2 font-mono-num font-medium text-teal-800 whitespace-nowrap">
                                {log.action}
                              </td>
                              <td className="px-3 py-2 text-slate-700">{log.details}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="px-2.5 pb-2.5">
                        <TablePagination
                          page={auditLogsPagination.page}
                          pageSize={auditLogsPagination.pageSize}
                          totalItems={auditLogsPagination.totalItems}
                          totalPages={auditLogsPagination.totalPages}
                          startIndex={auditLogsPagination.startIndex}
                          endIndex={auditLogsPagination.endIndex}
                          onPageChange={auditLogsPagination.setPage}
                          onPageSizeChange={auditLogsPagination.setPageSize}
                          isEn={isEn}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Non-admin self-view */
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 text-xs">
                    <div className="font-semibold text-slate-900">
                      {isEn ? 'Current Active Session' : 'বর্তমান সক্রিয় সেশন'}
                    </div>
                    <div className="text-slate-600">
                      {isEn ? 'Last sign-in:' : 'সর্বশেষ লগইন:'}{' '}
                      <span className="font-mono-num">{formatDateTime(user.lastLoginAt, isEn)}</span>
                    </div>
                  </div>
                  {onSignOut && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSignOut();
                      }}
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      {isEn ? 'Sign Out Now' : 'এখনই লগআউট'}
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  {isEn
                    ? 'Full device history and security logs are visible to System Administrators.'
                    : 'সকল ডিভাইসের ইতিহাস ও সিকিউরিটি লগ কেবল অ্যাডমিন দেখতে পারবেন।'}
                </p>
              </div>
            )
          )}
        </div>
      </div>

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={reset2faConfirmOpen}
        title={isEn ? 'Reset Two-Factor Authentication' : '২এফএ (2FA) রিসেট করুন'}
        message={
          isEn
            ? `Disable 2FA and remove recovery codes for "${user.username}"? They will be able to sign in with password only until they set up 2FA again.`
            : `আপনি কি "${user.username}"-এর ২এফএ (2FA) এবং ব্যাকআপ কোড মুছে ফেলতে চান? এরপর তারা কেবল পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।`
        }
        confirmLabel={isEn ? 'Reset 2FA' : '২এফএ রিসেট'}
        cancelLabel={isEn ? 'Cancel' : 'বাতিল'}
        language={language}
        danger
        loading={resetting2fa}
        onCancel={() => setReset2faConfirmOpen(false)}
        onConfirm={handleConfirmReset2fa}
      />

      <ConfirmDialog
        open={deleteConfirmOpen}
        title={isEn ? 'Delete User Account' : 'ইউজার অ্যাকাউন্ট মুছুন'}
        message={
          isEn
            ? `Are you sure you want to delete user "${user.username}"? They will no longer be able to sign in.`
            : `আপনি কি নিশ্চিত যে "${user.username}" অ্যাকাউন্টটি মুছে ফেলতে চান?`
        }
        confirmLabel={isEn ? 'Delete User' : 'মুছে ফেলুন'}
        cancelLabel={isEn ? 'Cancel' : 'বাতিল'}
        language={language}
        danger
        loading={deletingUser}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={handleConfirmDelete}
      />

      <ConfirmDialog
        open={Boolean(revokeSessionTarget)}
        title={isEn ? 'Force Sign Out Session' : 'সেশন লগআউট করুন'}
        message={
          revokeSessionTarget
            ? isEn
              ? `Sign out the active session for "${revokeSessionTarget.username}" (${revokeSessionTarget.ipAddress || 'unknown IP'})?`
              : `আপনি কি "${revokeSessionTarget.username}"-এর সক্রিয় সেশনটি (${revokeSessionTarget.ipAddress || 'unknown'}) বাতিল করতে চান?`
            : ''
        }
        confirmLabel={isEn ? 'Force Logout' : 'লগআউট করুন'}
        cancelLabel={isEn ? 'Cancel' : 'বাতিল'}
        language={language}
        danger
        loading={revokingSingle}
        onCancel={() => setRevokeSessionTarget(null)}
        onConfirm={handleConfirmRevokeSingle}
      />

      <ConfirmDialog
        open={revokeAllConfirmOpen}
        title={isEn ? 'Sign Out All Sessions' : 'সকল সেশন লগআউট করুন'}
        message={
          isEn
            ? `Sign out all active login sessions for "${user.username}"?`
            : `আপনি কি "${user.username}"-এর সকল সক্রিয় লগইন সেশন লগআউট করতে চান?`
        }
        confirmLabel={isEn ? 'Sign Out Sessions' : 'সেশন লগআউট'}
        cancelLabel={isEn ? 'Cancel' : 'বাতিল'}
        language={language}
        danger
        loading={revokingAll}
        onCancel={() => setRevokeAllConfirmOpen(false)}
        onConfirm={handleConfirmRevokeAll}
      />
    </div>
  );
}
