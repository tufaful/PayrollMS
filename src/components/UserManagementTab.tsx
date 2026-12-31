import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  LockOpen,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  ShieldOff,
  Users,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  hasModulePermission,
  PERMISSION_MODULES,
  type AppLanguage,
  type AppSettings,
  type AuthUser,
  type Department,
  type RoleDefinition,
} from '../shared/payrollEngine';
import {
  checkPasswordStrength,
  createUserAccount,
  fetchUsersAndRoles,
  getRoleDisplayLabel,
  unlockUserAccount,
} from '../utils/authClient';
import {exportToCSV} from '../utils/exportUtils';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {usePagination} from '../hooks/usePagination';
import RolesMatrixSubTab from './RolesMatrixSubTab';
import SecuritySessionsSubTab from './SecuritySessionsSubTab';
import TablePagination from './TablePagination';
import UnifiedUserAccountModal, {
  type UserAccountModalTab,
} from './UnifiedUserAccountModal';

interface UserManagementTabProps {
  language: AppLanguage;
  currentUser: AuthUser;
  departments?: Department[];
  settings?: AppSettings;
  onRefresh?: () => Promise<void>;
  onCurrentUserUpdated?: (updatedUser: AuthUser) => void;
}

type ConsoleSubTab = 'users' | 'roles' | 'security';
type UserStatusFilter =
  | 'ALL'
  | 'active'
  | 'inactive'
  | 'locked'
  | 'reset_pending'
  | 'action_needed';
type TwoFactorFilter = 'ALL' | '2fa_on' | '2fa_off';

interface AddUserFormState {
  username: string;
  displayName: string;
  role: string;
  password: string;
  mustChangePassword: boolean;
  scopeAllDepartments: boolean;
  allowedDepartments: string[];
}

const emptyAddUserForm: AddUserFormState = {
  username: '',
  displayName: '',
  role: 'hr',
  password: '',
  mustChangePassword: false,
  scopeAllDepartments: true,
  allowedDepartments: [],
};

function isUserLockedNow(u: AuthUser): boolean {
  if (!u.lockedUntil) return false;
  const until = new Date(u.lockedUntil).getTime();
  return Number.isFinite(until) && until > Date.now();
}

function formatLastLogin(iso: string | null, isEn: boolean): string {
  if (!iso) return isEn ? 'Never' : 'কখনো নয়';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleString(isEn ? 'en-US' : 'bn-BD', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function generateStrongPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const buf = new Uint32Array(length);
  crypto.getRandomValues(buf);
  const chars = [
    upper[buf[0] % upper.length],
    lower[buf[1] % lower.length],
    digits[buf[2] % digits.length],
  ];
  for (let i = 3; i < length; i += 1) {
    chars.push(all[buf[i] % all.length]);
  }
  const shuffle = new Uint32Array(chars.length);
  crypto.getRandomValues(shuffle);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = shuffle[i] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export default function UserManagementTab({
  language,
  currentUser,
  departments = [],
  settings,
  onRefresh,
  onCurrentUserUpdated,
}: UserManagementTabProps) {
  const isEn = language === 'en';
  const [subTab, setSubTab] = useState<ConsoleSubTab>('users');

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Directory filters
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<UserStatusFilter>('ALL');
  const [twoFactorFilter, setTwoFactorFilter] = useState<TwoFactorFilter>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [unlockingUserId, setUnlockingUserId] = useState<number | null>(null);

  // Add new user modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [form, setForm] = useState<AddUserFormState>(emptyAddUserForm);
  const [showPassword, setShowPassword] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [saving, setSaving] = useState(false);

  useEscapeKey(addModalOpen && !saving, () => setAddModalOpen(false));

  // Unified per-user management modal
  const [managedUserId, setManagedUserId] = useState<number | null>(null);
  const [managedInitialTab, setManagedInitialTab] = useState<UserAccountModalTab>('profile');

  const loadUsersAndRoles = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetchUsersAndRoles();
      setUsers(res.users || []);
      setRoles(res.roles || []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to load users and roles.'
            : 'ইউজার ও রোল তালিকা লোড করা যায়নি।'
      );
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    loadUsersAndRoles();
  }, [loadUsersAndRoles]);

  const roleMap = useMemo(() => {
    const map = new Map<string, RoleDefinition>();
    for (const r of roles) map.set(r.slug, r);
    return map;
  }, [roles]);

  const activeAdminCount = useMemo(
    () => users.filter((u) => u.role === 'admin' && u.isActive).length,
    [users]
  );

  const managedUser = useMemo(
    () => (managedUserId !== null ? users.find((u) => u.id === managedUserId) ?? null : null),
    [managedUserId, users]
  );

  const kpiStats = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => u.isActive).length;
    const twoFaEnabled = users.filter((u) => u.totpEnabled).length;
    const locked = users.filter((u) => isUserLockedNow(u)).length;
    const resetPending = users.filter((u) => u.mustChangePassword).length;
    const actionNeeded = users.filter((u) => isUserLockedNow(u) || u.mustChangePassword).length;
    return {
      total,
      active,
      twoFaEnabled,
      locked,
      resetPending,
      actionNeeded,
      rolesCount: roles.length,
    };
  }, [users, roles.length]);

  const departmentNames = useMemo(() => {
    const names = new Set<string>();
    for (const d of departments) {
      if (d.name) names.add(d.name);
    }
    for (const u of users) {
      for (const dep of u.allowedDepartments || []) {
        if (dep) names.add(dep);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [departments, users]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'inactive' && u.isActive) return false;
      if (statusFilter === 'locked' && !isUserLockedNow(u)) return false;
      if (statusFilter === 'reset_pending' && !u.mustChangePassword) return false;
      if (statusFilter === 'action_needed' && !isUserLockedNow(u) && !u.mustChangePassword) {
        return false;
      }
      if (twoFactorFilter === '2fa_on' && !u.totpEnabled) return false;
      if (twoFactorFilter === '2fa_off' && u.totpEnabled) return false;
      if (deptFilter !== 'ALL') {
        const scoped = u.role !== 'admin' && u.allowedDepartments.length > 0;
        if (scoped && !u.allowedDepartments.includes(deptFilter)) return false;
      }
      if (q) {
        const roleObj = roleMap.get(u.role);
        const matches =
          u.username.toLowerCase().includes(q) ||
          u.displayName.toLowerCase().includes(q) ||
          u.role.toLowerCase().includes(q) ||
          (roleObj?.nameEn.toLowerCase().includes(q) ?? false) ||
          (roleObj?.nameBn.toLowerCase().includes(q) ?? false) ||
          (u.allowedDepartments || []).some((d) => d.toLowerCase().includes(q));
        if (!matches) return false;
      }
      return true;
    });
  }, [users, roleFilter, statusFilter, twoFactorFilter, deptFilter, searchQuery, roleMap]);

  const pagination = usePagination(filteredUsers, {
    initialPageSize: 25,
    resetKey: `${searchQuery}|${roleFilter}|${statusFilter}|${twoFactorFilter}|${deptFilter}`,
  });

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    roleFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    twoFactorFilter !== 'ALL' ||
    deptFilter !== 'ALL';

  const clearAllFilters = () => {
    setSearchQuery('');
    setRoleFilter('ALL');
    setStatusFilter('ALL');
    setTwoFactorFilter('ALL');
    setDeptFilter('ALL');
  };

  const selectedAddRole = useMemo(
    () => roleMap.get(form.role) || null,
    [roleMap, form.role]
  );

  const selectedRolePreview = useMemo(() => {
    if (!selectedAddRole) return {manage: [], view: []};
    const manage: string[] = [];
    const view: string[] = [];
    for (const mod of PERMISSION_MODULES) {
      const level = selectedAddRole.permissions[mod.key] || 'none';
      const label = isEn ? mod.labelEn : mod.labelBn;
      if (level === 'manage') manage.push(label);
      else if (level === 'view') view.push(label);
    }
    return {manage, view};
  }, [selectedAddRole, isEn]);

  const openAddModal = () => {
    const defaultRole =
      roles.find((r) => r.slug === 'hr')?.slug ||
      roles.find((r) => r.slug !== 'admin')?.slug ||
      'hr';
    setForm({...emptyAddUserForm, role: defaultRole});
    setShowPassword(false);
    setCopiedPassword(false);
    setErrorMsg('');
    setSuccessMsg('');
    setAddModalOpen(true);
  };

  const openManageUser = (u: AuthUser) => {
    setManagedInitialTab(isUserLockedNow(u) ? 'security' : 'profile');
    setManagedUserId(u.id);
    setErrorMsg('');
    setSuccessMsg('');
  };

  const handleQuickUnlock = async (u: AuthUser) => {
    setUnlockingUserId(u.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const updated = await unlockUserAccount(u.id);
      setUsers(updated);
      setSuccessMsg(
        isEn
          ? `Account "@${u.username}" unlocked.`
          : `"@${u.username}" অ্যাকাউন্ট আনলক করা হয়েছে।`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to unlock user account.'
            : 'অ্যাকাউন্ট আনলক করা যায়নি।'
      );
    } finally {
      setUnlockingUserId(null);
    }
  };

  const handleGeneratePassword = () => {
    const generated = generateStrongPassword(12);
    setForm((prev) => ({...prev, password: generated}));
    setShowPassword(true);
    setCopiedPassword(false);
  };

  const handleCopyPassword = async () => {
    if (!form.password) return;
    try {
      await navigator.clipboard.writeText(form.password);
      setCopiedPassword(true);
      setTimeout(() => setCopiedPassword(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const toggleDeptSelection = (deptName: string) => {
    setForm((prev) => {
      const exists = prev.allowedDepartments.includes(deptName);
      return {
        ...prev,
        allowedDepartments: exists
          ? prev.allowedDepartments.filter((d) => d !== deptName)
          : [...prev.allowedDepartments, deptName],
      };
    });
  };

  const passwordStrength = checkPasswordStrength(form.password);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!form.username.trim()) {
      setErrorMsg(isEn ? 'Username is required.' : 'ইউজারনেম অবশ্যই দিতে হবে।');
      return;
    }
    if (!form.displayName.trim()) {
      setErrorMsg(isEn ? 'Full name is required.' : 'পূর্ণ নাম অবশ্যই দিতে হবে।');
      return;
    }
    if (!passwordStrength.valid) {
      setErrorMsg(isEn ? passwordStrength.errorEn : passwordStrength.errorBn);
      return;
    }
    if (form.role !== 'admin' && !form.scopeAllDepartments && form.allowedDepartments.length === 0) {
      setErrorMsg(
        isEn
          ? 'Select at least one department or choose All Departments.'
          : 'অন্তত একটি ডিপার্টমেন্ট নির্বাচন করুন অথবা "সকল ডিপার্টমেন্ট" বেছে নিন।'
      );
      return;
    }

    setSaving(true);
    try {
      const res = await createUserAccount({
        username: form.username.trim(),
        displayName: form.displayName.trim(),
        role: form.role,
        password: form.password,
        isActive: true,
        allowedDepartments:
          form.role === 'admin' || form.scopeAllDepartments ? [] : form.allowedDepartments,
        mustChangePassword: form.mustChangePassword,
      });
      setUsers(res.users);
      setSuccessMsg(isEn ? 'New user created successfully.' : 'নতুন ইউজার তৈরি হয়েছে।');
      setAddModalOpen(false);
      fetchUsersAndRoles()
        .then((fresh) => {
          setUsers(fresh.users);
          setRoles(fresh.roles);
        })
        .catch(() => {});
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to create user.'
            : 'ইউজার তৈরি করা যায়নি।'
      );
    } finally {
      setSaving(false);
    }
  };

  const resolveRoleLabel = (u: AuthUser): string => {
    const def = roleMap.get(u.role);
    if (def) return isEn ? def.nameEn : def.nameBn;
    return getRoleDisplayLabel(u, isEn);
  };

  const handleExportDirectoryCsv = () => {
    const headers = isEn
      ? [
          'Username',
          'Full Name',
          'Role',
          'Department Scope',
          'Account Status',
          '2FA Status',
          'Password Reset Pending',
          'Failed Attempts',
          'Locked',
          'Last Login',
        ]
      : [
          'ইউজারনেম',
          'পূর্ণ নাম',
          'রোল',
          'ডিপার্টমেন্ট সীমা',
          'অ্যাকাউন্ট অবস্থা',
          '২এফএ অবস্থা',
          'পাসওয়ার্ড পরিবর্তন বাকি',
          'ব্যর্থ চেষ্টা',
          'লকআউট',
          'সর্বশেষ লগইন',
        ];
    const rows = filteredUsers.map((u) => {
      const scopedDepts =
        u.role === 'admin'
          ? []
          : Array.isArray(u.allowedDepartments)
            ? u.allowedDepartments
            : [];
      const scopeText =
        scopedDepts.length === 0
          ? isEn
            ? 'All Departments'
            : 'সকল ডিপার্টমেন্ট'
          : scopedDepts.join(', ');
      return [
        u.username,
        u.displayName,
        resolveRoleLabel(u),
        scopeText,
        u.isActive ? (isEn ? 'Active' : 'সক্রিয়') : isEn ? 'Inactive' : 'নিষ্ক্রিয়',
        u.totpEnabled ? (isEn ? 'Enabled' : 'চালু') : isEn ? 'Disabled' : 'বন্ধ',
        u.mustChangePassword ? (isEn ? 'Yes' : 'হ্যাঁ') : isEn ? 'No' : 'না',
        u.failedLoginAttempts,
        isUserLockedNow(u) ? (isEn ? 'Yes' : 'হ্যাঁ') : isEn ? 'No' : 'না',
        formatLastLogin(u.lastLoginAt, isEn),
      ];
    });
    const stamp = new Date().toISOString().slice(0, 10);
    exportToCSV(`users_directory_${stamp}.csv`, headers, rows);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
      {/* Header + Sub-Tab Navigation */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-teal-700" />
            <h3 className="text-base font-bold text-slate-900">
              {isEn ? 'Users, Roles & Security Console' : 'ইউজার, রোল ও সিকিউরিটি কনসোল'}
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {isEn
              ? 'Manage user accounts, role permissions across modules, active sign-in sessions, and security logs.'
              : 'ইউজার অ্যাকাউন্ট, মডিউলভিত্তিক রোল পারমিশন, সক্রিয় সেশন এবং নিরাপত্তা লগ এক জায়গা থেকে পরিচালনা করুন।'}
          </p>
        </div>

        <div
          role="tablist"
          aria-label={isEn ? 'User Management Sections' : 'ইউজার ম্যানেজমেন্ট বিভাগ'}
          className="grid grid-cols-3 w-full sm:inline-flex sm:w-auto items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 self-stretch lg:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'users'}
            onClick={() => {
              setSubTab('users');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`min-w-0 min-h-[36px] px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-md transition-colors truncate cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
              subTab === 'users'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="sm:hidden">{isEn ? 'Users' : 'ইউজার'}</span>
            <span className="hidden sm:inline">{isEn ? 'Users Directory' : 'ইউজার তালিকা'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'roles'}
            onClick={() => {
              setSubTab('roles');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`min-w-0 min-h-[36px] px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-md transition-colors truncate cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
              subTab === 'roles'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="sm:hidden">{isEn ? 'Roles' : 'রোল'}</span>
            <span className="hidden sm:inline">{isEn ? 'Roles & Permissions' : 'রোল ও পারমিশন'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'security'}
            onClick={() => {
              setSubTab('security');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`min-w-0 min-h-[36px] px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-md transition-colors truncate cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
              subTab === 'security'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="sm:hidden">{isEn ? 'Logs' : 'লগ'}</span>
            <span className="hidden sm:inline">{isEn ? 'Sessions & Logs' : 'সেশন ও লগ'}</span>
          </button>
        </div>
      </div>

      {/* Sub-tab: Users Directory */}
      {subTab === 'users' && (
        <div className="space-y-5">
          {/* 5-Metric Interactive Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <button
              type="button"
              onClick={clearAllFilters}
              className={`rounded-lg border px-4 py-3 text-left transition-colors ${
                !hasActiveFilters
                  ? 'border-teal-600 bg-teal-50/50'
                  : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
              }`}
            >
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Total Accounts' : 'মোট অ্যাকাউন্ট'}
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">
                {kpiStats.total}
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setStatusFilter((prev) => (prev === 'active' ? 'ALL' : 'active'))
              }
              className={`rounded-lg border px-4 py-3 text-left transition-colors ${
                statusFilter === 'active'
                  ? 'border-teal-600 bg-teal-50/50'
                  : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
              }`}
            >
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Active Accounts' : 'সক্রিয় অ্যাকাউন্ট'}
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-emerald-700">
                {kpiStats.active}
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setTwoFactorFilter((prev) => (prev === '2fa_on' ? 'ALL' : '2fa_on'))
              }
              className={`rounded-lg border px-4 py-3 text-left transition-colors ${
                twoFactorFilter === '2fa_on'
                  ? 'border-teal-600 bg-teal-50/50'
                  : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
              }`}
            >
              <div className="text-xs font-medium text-slate-500">
                {isEn ? '2FA Protected' : '২এফএ সুরক্ষিত'}
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono-num text-xl font-bold text-teal-700">
                  {kpiStats.twoFaEnabled}
                </span>
                <span className="font-mono-num text-[11px] text-slate-500">
                  / {kpiStats.total}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setStatusFilter((prev) => (prev === 'action_needed' ? 'ALL' : 'action_needed'))
              }
              className={`rounded-lg border px-4 py-3 text-left transition-colors ${
                statusFilter === 'action_needed' ||
                statusFilter === 'locked' ||
                statusFilter === 'reset_pending'
                  ? 'border-teal-600 bg-teal-50/50'
                  : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
              }`}
            >
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Action Needed' : 'সতর্কতা / রিসেট'}
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span
                  className={`font-mono-num text-xl font-bold ${
                    kpiStats.actionNeeded > 0 ? 'text-rose-700' : 'text-slate-900'
                  }`}
                >
                  {kpiStats.actionNeeded}
                </span>
                {kpiStats.actionNeeded > 0 && (
                  <span className="font-mono-num text-[11px] text-slate-500 truncate">
                    {kpiStats.locked}L · {kpiStats.resetPending}R
                  </span>
                )}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab('roles');
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className="rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3 text-left transition-colors hover:border-teal-300 hover:bg-slate-50 col-span-2 sm:col-span-1"
            >
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Configured Roles' : 'মোট রোল'}
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-mono-num text-xl font-bold text-slate-900">
                  {kpiStats.rolesCount}
                </span>
                <span className="text-[11px] font-semibold text-teal-700">
                  {isEn ? 'Matrix →' : 'ম্যাট্রিক্স →'}
                </span>
              </div>
            </button>
          </div>

          {/* Search, Filter Toolbar & Action Buttons */}
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center flex-1 min-w-0">
              <div className="relative col-span-2 sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isEn ? 'Search user, role, dept...' : 'ইউজার, রোল বা বিভাগ খুঁজুন...'}
                  className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                aria-label={isEn ? 'Filter by role' : 'রোল অনুযায়ী ফিল্টার'}
                className="min-h-[38px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none"
              >
                <option value="ALL">{isEn ? 'All Roles' : 'সকল রোল'}</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.slug}>
                    {isEn ? r.nameEn : r.nameBn}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as UserStatusFilter)}
                aria-label={isEn ? 'Filter by status' : 'অবস্থা অনুযায়ী ফিল্টার'}
                className="min-h-[38px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none"
              >
                <option value="ALL">{isEn ? 'All Statuses' : 'সকল অবস্থা'}</option>
                <option value="active">{isEn ? 'Active' : 'সক্রিয়'}</option>
                <option value="inactive">{isEn ? 'Inactive' : 'নিষ্ক্রিয়'}</option>
                <option value="action_needed">
                  {isEn ? 'Locked or Reset Pending' : 'লক বা রিসেট বাকি'}
                </option>
                <option value="locked">{isEn ? 'Locked Out' : 'লকআউট'}</option>
                <option value="reset_pending">{isEn ? 'Reset Pending' : 'পাসওয়ার্ড রিসেট বাকি'}</option>
              </select>

              <select
                value={twoFactorFilter}
                onChange={(e) => setTwoFactorFilter(e.target.value as TwoFactorFilter)}
                aria-label={isEn ? 'Filter by 2FA' : '২এফএ অনুযায়ী ফিল্টার'}
                className="min-h-[38px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none"
              >
                <option value="ALL">{isEn ? 'All 2FA' : 'সকল ২এফএ'}</option>
                <option value="2fa_on">{isEn ? '2FA Enabled' : '২এফএ চালু'}</option>
                <option value="2fa_off">{isEn ? '2FA Off' : '২এফএ বন্ধ'}</option>
              </select>

              {departmentNames.length > 0 && (
                <select
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  aria-label={isEn ? 'Filter by department scope' : 'ডিপার্টমেন্ট অনুযায়ী ফিল্টার'}
                  className="min-h-[38px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none"
                >
                  <option value="ALL">{isEn ? 'All Departments' : 'সকল ডিপার্টমেন্ট'}</option>
                  {departmentNames.map((dep) => (
                    <option key={dep} value={dep}>
                      {dep}
                    </option>
                  ))}
                </select>
              )}

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="col-span-2 justify-self-start sm:col-span-1 px-2 py-1 text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                >
                  {isEn ? 'Clear' : 'মুছুন'}
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center shrink-0">
              <button
                type="button"
                onClick={loadUsersAndRoles}
                disabled={loading}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
                {isEn ? 'Refresh' : 'রিফ্রেশ'}
              </button>
              <button
                type="button"
                onClick={handleExportDirectoryCsv}
                disabled={filteredUsers.length === 0}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                {isEn ? 'Export CSV' : 'সিএসভি এক্সপোর্ট'}
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="col-span-2 sm:col-span-1 inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4 shrink-0" />
                {isEn ? 'Add User' : 'নতুন ইউজার'}
              </button>
            </div>
          </div>

          {errorMsg && !addModalOpen && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
              {successMsg}
            </div>
          )}

          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-lg bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-8 text-center space-y-2">
              <Users className="mx-auto h-7 w-7 text-slate-400" />
              <p className="text-sm font-medium text-slate-700">
                {users.length === 0
                  ? isEn
                    ? 'No user accounts found.'
                    : 'কোনো ইউজার অ্যাকাউন্ট পাওয়া যায়নি।'
                  : isEn
                    ? 'No users match the current search or filter.'
                    : 'ফিল্টারের সাথে কোনো ইউজার মেলেনি।'}
              </p>
            </div>
          ) : (
            <div>
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">{isEn ? 'User' : 'ইউজার'}</th>
                      <th className="px-4 py-3">{isEn ? 'Role & Scope' : 'রোল ও সীমা'}</th>
                      <th className="px-4 py-3">{isEn ? 'Security' : 'সিকিউরিটি'}</th>
                      <th className="px-4 py-3">{isEn ? 'Last Login' : 'সর্বশেষ লগইন'}</th>
                      <th className="px-4 py-3">{isEn ? 'Status' : 'অবস্থা'}</th>
                      <th className="px-4 py-3 text-right">{isEn ? 'Action' : 'অ্যাকশন'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagination.pagedItems.map((u) => {
                      const isSelf = currentUser.id === u.id;
                      const locked = isUserLockedNow(u);
                      const scopedDepts =
                        u.role === 'admin'
                          ? []
                          : Array.isArray(u.allowedDepartments)
                            ? u.allowedDepartments
                            : [];
                      const scopeSummary =
                        scopedDepts.length === 0
                          ? isEn
                            ? 'All Departments'
                            : 'সকল ডিপার্টমেন্ট'
                          : scopedDepts.length <= 2
                            ? scopedDepts.join(', ')
                            : `${scopedDepts.slice(0, 2).join(', ')} (+${scopedDepts.length - 2})`;

                      return (
                        <tr
                          key={u.id}
                          onClick={() => openManageUser(u)}
                          className="cursor-pointer transition-colors hover:bg-slate-50/80"
                        >
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">
                              {u.displayName}
                              {isSelf && (
                                <span className="ml-1.5 text-xs font-medium text-teal-700">
                                  · {isEn ? 'You' : 'আপনি'}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 font-mono-num text-xs text-slate-500">
                              @{u.username}
                            </div>
                          </td>

                          <td className="px-4 py-3 max-w-[240px]">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                              <span>{resolveRoleLabel(u)}</span>
                              <span className="font-mono-num text-[11px] font-normal text-slate-400">
                                · {u.role}
                              </span>
                            </div>
                            <div
                              className="mt-0.5 text-xs text-slate-500 truncate"
                              title={scopedDepts.length > 0 ? scopedDepts.join(', ') : undefined}
                            >
                              {scopeSummary}
                            </div>
                          </td>

                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1.5 text-xs">
                              {u.totpEnabled ? (
                                <span className="inline-flex items-center gap-1 font-medium text-teal-700 whitespace-nowrap">
                                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                                  {isEn ? '2FA On' : '২এফএ চালু'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-slate-500 whitespace-nowrap">
                                  <ShieldOff className="h-3.5 w-3.5 shrink-0" />
                                  {isEn ? '2FA Off' : '২এফএ বন্ধ'}
                                </span>
                              )}
                            </div>
                            {(locked || u.mustChangePassword || u.failedLoginAttempts > 0) && (
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px]">
                                {locked && (
                                  <span className="font-semibold text-rose-700">
                                    {isEn ? 'Locked Out' : 'লকআউট'}
                                  </span>
                                )}
                                {!locked && u.failedLoginAttempts > 0 && (
                                  <span className="font-mono-num text-amber-700">
                                    {isEn
                                      ? `${u.failedLoginAttempts} failed`
                                      : `${u.failedLoginAttempts} ব্যর্থ`}
                                  </span>
                                )}
                                {u.mustChangePassword && (
                                  <span className="font-semibold text-amber-700">
                                    {(locked || u.failedLoginAttempts > 0) && '· '}
                                    {isEn ? 'Reset Pending' : 'পাসওয়ার্ড পরিবর্তন বাকি'}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                            {formatLastLogin(u.lastLoginAt, isEn)}
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`text-xs font-semibold ${
                                !u.isActive
                                  ? 'text-rose-700'
                                  : locked
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {!u.isActive
                                ? isEn
                                  ? 'Inactive'
                                  : 'নিষ্ক্রিয়'
                                : locked
                                  ? isEn
                                    ? 'Active · Locked'
                                    : 'সক্রিয় · লক'
                                  : isEn
                                    ? 'Active'
                                    : 'সক্রিয়'}
                            </span>
                          </td>

                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {locked && (
                                <button
                                  type="button"
                                  disabled={unlockingUserId === u.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleQuickUnlock(u);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                                >
                                  <LockOpen className="h-3.5 w-3.5" />
                                  {unlockingUserId === u.id
                                    ? isEn
                                      ? 'Unlocking...'
                                      : 'আনলক...'
                                    : isEn
                                      ? 'Unlock'
                                      : 'আনলক'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openManageUser(u);
                                }}
                                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-teal-600 hover:text-teal-700 whitespace-nowrap shrink-0"
                              >
                                <Settings2 className="h-3.5 w-3.5" />
                                {isEn ? 'Manage' : 'পরিচালনা'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <TablePagination
                page={pagination.page}
                pageSize={pagination.pageSize}
                totalItems={pagination.totalItems}
                totalPages={pagination.totalPages}
                startIndex={pagination.startIndex}
                endIndex={pagination.endIndex}
                onPageChange={pagination.setPage}
                onPageSizeChange={pagination.setPageSize}
                isEn={isEn}
              />
            </div>
          )}
        </div>
      )}

      {/* Sub-tab: Roles & Module Permission Matrix */}
      {subTab === 'roles' && (
        <RolesMatrixSubTab
          language={language}
          roles={roles}
          loading={loading}
          onViewUsersForRole={(slug) => {
            setRoleFilter(slug);
            setStatusFilter('ALL');
            setTwoFactorFilter('ALL');
            setDeptFilter('ALL');
            setSearchQuery('');
            setSubTab('users');
          }}
          onRolesUpdated={(updatedRoles) => {
            setRoles(updatedRoles);
            fetchUsersAndRoles()
              .then((fresh) => {
                setUsers(fresh.users);
                setRoles(fresh.roles);
              })
              .catch(() => {});
          }}
        />
      )}

      {/* Sub-tab: Global Security Policy, Active Sessions & Logs */}
      {subTab === 'security' && (
        <SecuritySessionsSubTab
          language={language}
          settings={settings}
          canEditPolicy={
            currentUser.role === 'admin' ||
            hasModulePermission(currentUser.permissions, 'system', 'manage')
          }
          onRefresh={onRefresh}
        />
      )}

      {/* Add New User Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print"
          role="dialog"
          aria-modal="true"
          onClick={() => setAddModalOpen(false)}
        >
          <div
            className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-bold text-slate-900">
                {isEn ? 'Add New User' : 'নতুন ইউজার তৈরি করুন'}
              </h4>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleCreateUser} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isEn ? 'Username' : 'ইউজারনেম'}
                  </label>
                  <input
                    type="text"
                    required
                    value={form.username}
                    onChange={(e) => setForm({...form, username: e.target.value})}
                    placeholder={isEn ? 'e.g. hr_officer' : 'যেমন: hr_officer'}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isEn ? 'Full Name' : 'পূর্ণ নাম'}
                  </label>
                  <input
                    type="text"
                    required
                    value={form.displayName}
                    onChange={(e) => setForm({...form, displayName: e.target.value})}
                    placeholder={isEn ? 'e.g. Nusrat Jahan (HR)' : 'যেমন: নুসরাত জাহান (HR)'}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isEn ? 'Access Role' : 'অ্যাক্সেস রোল'}
                </label>
                <select
                  value={form.role}
                  onChange={(e) => setForm({...form, role: e.target.value})}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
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

                {/* Live Role Permission Preview */}
                {selectedAddRole && (
                  <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-600 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 font-semibold text-slate-700">
                      <span>{isEn ? 'Role Access Summary:' : 'রোলের অ্যাক্সেস সারসংক্ষেপ:'}</span>
                      <span className="font-mono-num text-teal-700">
                        {selectedRolePreview.manage.length} {isEn ? 'Manage' : 'সম্পূর্ণ'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num text-slate-700">
                        {selectedRolePreview.view.length} {isEn ? 'View' : 'দেখা'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num text-slate-500">
                        {PERMISSION_MODULES.length -
                          selectedRolePreview.manage.length -
                          selectedRolePreview.view.length}{' '}
                        {isEn ? 'Hidden' : 'বন্ধ'}
                      </span>
                    </div>
                    {selectedRolePreview.manage.length > 0 && (
                      <div className="text-slate-500 truncate" title={selectedRolePreview.manage.join(', ')}>
                        {isEn ? 'Manage: ' : 'সম্পূর্ণ: '}
                        {selectedRolePreview.manage.join(', ')}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="text-xs font-semibold text-slate-800">
                  {isEn ? 'Department Access Scope' : 'ডিপার্টমেন্ট অ্যাক্সেস সীমা'}
                </div>

                {form.role === 'admin' ? (
                  <p className="text-xs text-slate-500">
                    {isEn
                      ? 'System Admin always has full access to every department.'
                      : 'অ্যাডমিন রোলের জন্য সর্বদা সকল ডিপার্টমেন্টের পূর্ণ অ্যাক্সেস থাকে।'}
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap gap-3">
                        <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
                          <input
                            type="radio"
                            name="addDeptScope"
                            checked={form.scopeAllDepartments}
                            onChange={() => setForm({...form, scopeAllDepartments: true})}
                            className="text-teal-700"
                          />
                          {isEn ? 'All Departments' : 'সকল ডিপার্টমেন্ট'}
                        </label>
                        <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
                          <input
                            type="radio"
                            name="addDeptScope"
                            checked={!form.scopeAllDepartments}
                            onChange={() => setForm({...form, scopeAllDepartments: false})}
                            className="text-teal-700"
                          />
                          {isEn ? 'Specific Departments Only' : 'নির্দিষ্ট ডিপার্টমেন্ট'}
                        </label>
                      </div>

                      {!form.scopeAllDepartments && departmentNames.length > 0 && (
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                allowedDepartments: [...departmentNames],
                              }))
                            }
                            className="font-semibold text-teal-700 hover:underline whitespace-nowrap"
                          >
                            {isEn ? 'Select All' : 'সব নির্বাচন'}
                          </button>
                          <span className="text-slate-300">|</span>
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({...prev, allowedDepartments: []}))
                            }
                            className="font-medium text-slate-600 hover:underline whitespace-nowrap"
                          >
                            {isEn ? 'Clear' : 'মুছুন'}
                          </button>
                        </div>
                      )}
                    </div>

                    {!form.scopeAllDepartments && (
                      <div className="mt-2 max-h-36 overflow-y-auto rounded-md border border-slate-200 bg-white p-2.5">
                        {departmentNames.length === 0 ? (
                          <p className="text-xs text-slate-500">
                            {isEn
                              ? 'No departments configured yet.'
                              : 'এখনো কোনো ডিপার্টমেন্ট তৈরি করা হয়নি।'}
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {departmentNames.map((dept) => (
                              <label
                                key={dept}
                                className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer py-0.5"
                              >
                                <input
                                  type="checkbox"
                                  checked={form.allowedDepartments.includes(dept)}
                                  onChange={() => toggleDeptSelection(dept)}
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

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn
                      ? 'Initial Password (8+ chars, letter + number)'
                      : 'প্রাথমিক পাসওয়ার্ড (৮+ অক্ষর, ইংরেজি অক্ষর ও সংখ্যা)'}
                  </label>
                  <div className="flex items-center gap-2">
                    {form.password && (
                      <button
                        type="button"
                        onClick={handleCopyPassword}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-teal-700 whitespace-nowrap"
                      >
                        {copiedPassword ? (
                          <Check className="h-3 w-3 text-emerald-700" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedPassword
                          ? isEn
                            ? 'Copied'
                            : 'কপি হয়েছে'
                          : isEn
                            ? 'Copy'
                            : 'কপি'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleGeneratePassword}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline whitespace-nowrap"
                    >
                      <KeyRound className="h-3 w-3" />
                      {isEn ? 'Generate Strong' : 'শক্তিশালী তৈরি করুন'}
                    </button>
                  </div>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={form.password}
                    onChange={(e) => setForm({...form, password: e.target.value})}
                    placeholder={
                      isEn
                        ? 'Minimum 8 characters with letter & number'
                        : 'কমপক্ষে ৮ অক্ষর (অক্ষর ও সংখ্যা)'
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-3 pr-10 py-2 text-sm font-mono-num focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={isEn ? 'Toggle password visibility' : 'পাসওয়ার্ড দেখান বা লুকান'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                  <span
                    className={`inline-flex items-center gap-1 ${
                      passwordStrength.hasMinLength && passwordStrength.hasMaxLength
                        ? 'text-emerald-700 font-medium'
                        : 'text-slate-500'
                    }`}
                  >
                    <Check className="h-3 w-3" />
                    {isEn ? '8+ chars' : '৮+ অক্ষর'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 ${
                      passwordStrength.hasLetter ? 'text-emerald-700 font-medium' : 'text-slate-500'
                    }`}
                  >
                    <Check className="h-3 w-3" />
                    {isEn ? 'Letter (A-Z)' : 'অক্ষর (A-Z)'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 ${
                      passwordStrength.hasNumber ? 'text-emerald-700 font-medium' : 'text-slate-500'
                    }`}
                  >
                    <Check className="h-3 w-3" />
                    {isEn ? 'Number (0-9)' : 'সংখ্যা (0-9)'}
                  </span>
                </div>
              </div>

              <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.mustChangePassword}
                  onChange={(e) => setForm({...form, mustChangePassword: e.target.checked})}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                {isEn
                  ? 'Require password change on next sign-in'
                  : 'পরবর্তী লগইনে পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক করুন'}
              </label>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {saving
                    ? isEn
                      ? 'Creating...'
                      : 'তৈরি হচ্ছে...'
                    : isEn
                      ? 'Create User'
                      : 'ইউজার তৈরি করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Unified Per-User Account & Security Modal */}
      <UnifiedUserAccountModal
        open={Boolean(managedUser)}
        language={language}
        currentUser={currentUser}
        targetUser={managedUser}
        roles={roles}
        departmentNames={departmentNames}
        activeAdminCount={activeAdminCount}
        initialTab={managedInitialTab}
        onClose={() => setManagedUserId(null)}
        onUsersUpdated={(updatedUsers) => {
          setUsers(updatedUsers);
          fetchUsersAndRoles()
            .then((fresh) => {
              setUsers(fresh.users);
              setRoles(fresh.roles);
            })
            .catch(() => {});
        }}
        onCurrentUserUpdated={(updatedUser) => {
          setUsers((prev) =>
            prev.map((item) => (item.id === updatedUser.id ? updatedUser : item))
          );
          onCurrentUserUpdated?.(updatedUser);
        }}
      />
    </div>
  );
}
