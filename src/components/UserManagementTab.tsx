import {
  Check,
  Edit2,
  KeyRound,
  LockOpen,
  LogOut,
  Plus,
  Search,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  type AppLanguage,
  type AuthUser,
  type Department,
  type RoleDefinition,
} from '../shared/payrollEngine';
import {
  checkPasswordStrength,
  createUserAccount,
  deleteUserAccount,
  fetchUsersAndRoles,
  forceUserPasswordReset,
  getRoleDisplayLabel,
  resetUserTwoFactor,
  revokeUserSessions,
  toggleUserStatus,
  unlockUserAccount,
  updateUserAccount,
} from '../utils/authClient';
import ConfirmDialog from './ConfirmDialog';
import RolesMatrixSubTab from './RolesMatrixSubTab';
import SecuritySessionsSubTab from './SecuritySessionsSubTab';

interface UserManagementTabProps {
  language: AppLanguage;
  currentUser: AuthUser;
  departments?: Department[];
}

type ConsoleSubTab = 'users' | 'roles' | 'security';

interface UserFormState {
  username: string;
  displayName: string;
  role: string;
  password: string;
  isActive: boolean;
  mustChangePassword: boolean;
  scopeAllDepartments: boolean;
  allowedDepartments: string[];
}

const emptyUserForm: UserFormState = {
  username: '',
  displayName: '',
  role: 'hr',
  password: '',
  isActive: true,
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

export default function UserManagementTab({
  language,
  currentUser,
  departments = [],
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
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'active' | 'inactive' | 'locked' | 'reset_pending'
  >('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');

  // Add/Edit user modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [form, setForm] = useState<UserFormState>(emptyUserForm);
  const [saving, setSaving] = useState(false);

  // Force password reset modal
  const [resetTarget, setResetTarget] = useState<AuthUser | null>(null);
  const [tempPassword, setTempPassword] = useState('');
  const [resetting, setResetting] = useState(false);

  // Quick status / unlock / revoke / delete states
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AuthUser | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [revokeUserTarget, setRevokeUserTarget] = useState<AuthUser | null>(null);
  const [revokingUser, setRevokingUser] = useState(false);
  const [reset2faTarget, setReset2faTarget] = useState<AuthUser | null>(null);
  const [resetting2fa, setResetting2fa] = useState(false);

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

  const kpiStats = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => u.isActive).length;
    const locked = users.filter((u) => isUserLockedNow(u)).length;
    return {total, active, locked, rolesCount: roles.length};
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
          (roleObj?.nameBn.toLowerCase().includes(q) ?? false);
        if (!matches) return false;
      }
      return true;
    });
  }, [users, roleFilter, statusFilter, deptFilter, searchQuery, roleMap]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    roleFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    deptFilter !== 'ALL';

  const openAddModal = () => {
    const defaultRole =
      roles.find((r) => r.slug === 'hr')?.slug ||
      roles.find((r) => r.slug !== 'admin')?.slug ||
      'hr';
    setEditingUser(null);
    setForm({...emptyUserForm, role: defaultRole});
    setErrorMsg('');
    setSuccessMsg('');
    setModalOpen(true);
  };

  const openEditModal = (u: AuthUser) => {
    setEditingUser(u);
    const hasScopedDepts = u.role !== 'admin' && Array.isArray(u.allowedDepartments) && u.allowedDepartments.length > 0;
    setForm({
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      password: '',
      isActive: u.isActive,
      mustChangePassword: u.mustChangePassword,
      scopeAllDepartments: !hasScopedDepts,
      allowedDepartments: hasScopedDepts ? [...u.allowedDepartments] : [],
    });
    setErrorMsg('');
    setSuccessMsg('');
    setModalOpen(true);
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
  const resetPasswordStrength = checkPasswordStrength(tempPassword);

  const handleSaveUser = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!editingUser && !form.username.trim()) {
      setErrorMsg(isEn ? 'Username is required.' : 'ইউজারনেম অবশ্যই দিতে হবে।');
      return;
    }
    if (!form.displayName.trim()) {
      setErrorMsg(isEn ? 'Full name is required.' : 'পূর্ণ নাম অবশ্যই দিতে হবে।');
      return;
    }
    if (!editingUser || form.password) {
      if (!passwordStrength.valid) {
        setErrorMsg(isEn ? passwordStrength.errorEn : passwordStrength.errorBn);
        return;
      }
    }
    if (form.role !== 'admin' && !form.scopeAllDepartments && form.allowedDepartments.length === 0) {
      setErrorMsg(
        isEn
          ? 'Select at least one department or choose All Departments.'
          : 'অন্তত একটি ডিপার্টমেন্ট নির্বাচন করুন অথবা "সকল ডিপার্টমেন্ট" বেছে নিন।'
      );
      return;
    }

    const effectiveAllowedDepartments =
      form.role === 'admin' || form.scopeAllDepartments ? [] : form.allowedDepartments;

    setSaving(true);
    try {
      if (editingUser) {
        const res = await updateUserAccount(editingUser.id, {
          displayName: form.displayName.trim(),
          role: form.role,
          isActive: form.isActive,
          allowedDepartments: effectiveAllowedDepartments,
          mustChangePassword: form.mustChangePassword,
          ...(form.password ? {password: form.password} : {}),
        });
        setUsers(res.users);
        setSuccessMsg(isEn ? 'User updated successfully.' : 'ইউজার তথ্য আপডেট হয়েছে।');
      } else {
        const res = await createUserAccount({
          username: form.username.trim(),
          displayName: form.displayName.trim(),
          role: form.role,
          password: form.password,
          isActive: form.isActive,
          allowedDepartments: effectiveAllowedDepartments,
          mustChangePassword: form.mustChangePassword,
        });
        setUsers(res.users);
        setSuccessMsg(isEn ? 'New user created successfully.' : 'নতুন ইউজার তৈরি হয়েছে।');
      }
      setModalOpen(false);
      // Refresh role counts in background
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
            ? 'Failed to save user.'
            : 'ইউজার সংরক্ষণ করা যায়নি।'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (u: AuthUser) => {
    setBusyUserId(u.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const updated = await toggleUserStatus(u.id);
      setUsers(updated);
      setSuccessMsg(
        u.isActive
          ? isEn
            ? `User "${u.username}" deactivated.`
            : `"${u.username}" অ্যাকাউন্ট নিষ্ক্রিয় করা হয়েছে।`
          : isEn
            ? `User "${u.username}" activated.`
            : `"${u.username}" অ্যাকাউন্ট সক্রিয় করা হয়েছে।`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to change user status.'
            : 'অবস্থা পরিবর্তন করা যায়নি।'
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const handleUnlock = async (u: AuthUser) => {
    setBusyUserId(u.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const updated = await unlockUserAccount(u.id);
      setUsers(updated);
      setSuccessMsg(
        isEn ? `Account "${u.username}" unlocked.` : `"${u.username}" অ্যাকাউন্ট আনলক করা হয়েছে।`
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
      setBusyUserId(null);
    }
  };

  const handleForceResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setErrorMsg('');
    setSuccessMsg('');

    if (tempPassword && !resetPasswordStrength.valid) {
      setErrorMsg(isEn ? resetPasswordStrength.errorEn : resetPasswordStrength.errorBn);
      return;
    }

    setResetting(true);
    try {
      const updated = await forceUserPasswordReset(resetTarget.id, tempPassword || undefined);
      setUsers(updated);
      setSuccessMsg(
        isEn
          ? `Password reset enforced for "${resetTarget.username}". Active sessions were signed out.`
          : `"${resetTarget.username}"-এর জন্য পরবর্তী লগইনে পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক করা হয়েছে।`
      );
      setResetTarget(null);
      setTempPassword('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to force password reset.'
            : 'ফোর্স পাসওয়ার্ড রিসেট করা যায়নি।'
      );
    } finally {
      setResetting(false);
    }
  };

  const handleConfirmRevokeUserSessions = async () => {
    if (!revokeUserTarget) return;
    setRevokingUser(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await revokeUserSessions(revokeUserTarget.id);
      setSuccessMsg(
        isEn
          ? `Signed out ${res.revokedCount} active session(s) for "${revokeUserTarget.username}".`
          : `"${revokeUserTarget.username}"-এর ${res.revokedCount}টি সক্রিয় সেশন লগআউট করা হয়েছে।`
      );
      setRevokeUserTarget(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to sign out sessions.'
            : 'সেশন লগআউট করা যায়নি।'
      );
      setRevokeUserTarget(null);
    } finally {
      setRevokingUser(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const updated = await deleteUserAccount(deleteTarget.id);
      setUsers(updated);
      setDeleteTarget(null);
      setSuccessMsg(isEn ? 'User account deleted.' : 'ইউজার অ্যাকাউন্ট মুছে ফেলা হয়েছে।');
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
            ? 'Failed to delete user.'
            : 'ইউজার মুছে ফেলা যায়নি।'
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmReset2fa = async () => {
    if (!reset2faTarget) return;
    setResetting2fa(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const updated = await resetUserTwoFactor(reset2faTarget.id);
      setUsers(updated);
      setSuccessMsg(
        isEn
          ? `Two-factor authentication has been reset for "${reset2faTarget.username}".`
          : `"${reset2faTarget.username}" অ্যাকাউন্টের ২এফএ (2FA) রিসেট করা হয়েছে।`
      );
      setReset2faTarget(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to reset 2FA.'
            : '২এফএ রিসেট করা যায়নি।'
      );
      setReset2faTarget(null);
    } finally {
      setResetting2fa(false);
    }
  };

  const resolveRoleLabel = (u: AuthUser): string => {
    const def = roleMap.get(u.role);
    if (def) return isEn ? def.nameEn : def.nameBn;
    return getRoleDisplayLabel(u, isEn);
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
              ? 'Manage user accounts, department scoping, custom role permissions, active sessions, and audit trails.'
              : 'ইউজার অ্যাকাউন্ট, ডিপার্টমেন্ট সীমা, কাস্টম রোল পারমিশন, সক্রিয় সেশন ও অডিট লগ পরিচালনা করুন।'}
          </p>
        </div>

        <div className="grid grid-cols-3 w-full sm:inline-flex sm:w-auto items-center gap-1 rounded-lg bg-slate-100 p-1 self-stretch lg:self-auto">
          <button
            type="button"
            onClick={() => {
              setSubTab('users');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`min-w-0 px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-md transition-colors truncate ${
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
            onClick={() => {
              setSubTab('roles');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`min-w-0 px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-md transition-colors truncate ${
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
            onClick={() => {
              setSubTab('security');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`min-w-0 px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-md transition-colors truncate ${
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
          {/* 4-Card KPI Summary Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Total Accounts' : 'মোট ইউজার'}
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">
                {kpiStats.total}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Active Accounts' : 'সক্রিয় অ্যাকাউন্ট'}
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-emerald-700">
                {kpiStats.active}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Locked Out' : 'লকআউট অবস্থায়'}
              </div>
              <div
                className={`mt-1 font-mono-num text-xl font-bold ${
                  kpiStats.locked > 0 ? 'text-rose-700' : 'text-slate-900'
                }`}
              >
                {kpiStats.locked}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Configured Roles' : 'মোট রোল'}
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">
                {kpiStats.rolesCount}
              </div>
            </div>
          </div>

          {/* Search, Filter Toolbar & Add User CTA */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isEn ? 'Search user or name...' : 'ইউজার বা নাম খুঁজুন...'}
                  className="w-48 sm:w-56 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                aria-label={isEn ? 'Filter by role' : 'রোল অনুযায়ী ফিল্টার'}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none"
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
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as 'ALL' | 'active' | 'inactive' | 'locked' | 'reset_pending'
                  )
                }
                aria-label={isEn ? 'Filter by status' : 'অবস্থা অনুযায়ী ফিল্টার'}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none"
              >
                <option value="ALL">{isEn ? 'All Statuses' : 'সকল অবস্থা'}</option>
                <option value="active">{isEn ? 'Active' : 'সক্রিয়'}</option>
                <option value="inactive">{isEn ? 'Inactive' : 'নিষ্ক্রিয়'}</option>
                <option value="locked">{isEn ? 'Locked Out' : 'লকআউট'}</option>
                <option value="reset_pending">{isEn ? 'Reset Pending' : 'পাসওয়ার্ড রিসেট বাকি'}</option>
              </select>

              {departmentNames.length > 0 && (
                <select
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  aria-label={isEn ? 'Filter by department scope' : 'ডিপার্টমেন্ট অনুযায়ী ফিল্টার'}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:bg-white focus:outline-none"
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
                  onClick={() => {
                    setSearchQuery('');
                    setRoleFilter('ALL');
                    setStatusFilter('ALL');
                    setDeptFilter('ALL');
                  }}
                  className="px-2 py-1 text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                >
                  {isEn ? 'Clear' : 'মুছুন'}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              {isEn ? 'Add User' : 'নতুন ইউজার'}
            </button>
          </div>

          {errorMsg && !modalOpen && !resetTarget && (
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
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">{isEn ? 'User' : 'ইউজার'}</th>
                    <th className="px-4 py-3">{isEn ? 'Role' : 'রোল'}</th>
                    <th className="px-4 py-3">{isEn ? 'Department Scope' : 'ডিপার্টমেন্ট সীমা'}</th>
                    <th className="px-4 py-3">{isEn ? 'Last Login' : 'সর্বশেষ লগইন'}</th>
                    <th className="px-4 py-3">{isEn ? 'Active' : 'সক্রিয়'}</th>
                    <th className="px-4 py-3 text-right">{isEn ? 'Actions' : 'অ্যাকশন'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.map((u) => {
                    const isSelf = currentUser.id === u.id;
                    const isLastAdmin = u.role === 'admin' && u.isActive && activeAdminCount <= 1;
                    const locked = isUserLockedNow(u);
                    const isBusy = busyUserId === u.id;
                    const scopedDepts =
                      u.role === 'admin' ? [] : Array.isArray(u.allowedDepartments) ? u.allowedDepartments : [];
                    const scopeSummary =
                      scopedDepts.length === 0
                        ? isEn
                          ? 'All Departments'
                          : 'সকল ডিপার্টমেন্ট'
                        : scopedDepts.length <= 2
                          ? scopedDepts.join(', ')
                          : `${scopedDepts.slice(0, 2).join(', ')} (+${scopedDepts.length - 2})`;

                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">
                            {u.displayName}
                            {isSelf && (
                              <span className="ml-1.5 text-xs font-medium text-teal-700">
                                · {isEn ? 'You' : 'আপনি'}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                            <span className="font-mono-num">@{u.username}</span>
                            {locked && (
                              <span className="font-semibold text-rose-700">
                                · {isEn ? 'Locked Out' : 'লকআউট'}
                              </span>
                            )}
                            {!locked && u.failedLoginAttempts > 0 && (
                              <span className="font-mono-num text-amber-700">
                                · {isEn ? `${u.failedLoginAttempts} failed` : `${u.failedLoginAttempts} ব্যর্থ`}
                              </span>
                            )}
                            {u.mustChangePassword && (
                              <span className="font-semibold text-amber-700">
                                · {isEn ? 'Password reset pending' : 'পাসওয়ার্ড পরিবর্তন বাকি'}
                              </span>
                            )}
                            {u.totpEnabled && (
                              <span className="font-semibold text-teal-700">
                                · {isEn ? '2FA On' : '২এফএ চালু'}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <div className="text-xs font-semibold text-slate-800">{resolveRoleLabel(u)}</div>
                          <div className="font-mono-num text-[11px] text-slate-400">{u.role}</div>
                        </td>

                        <td
                          className="px-4 py-3 text-xs text-slate-700 max-w-[200px] truncate"
                          title={scopedDepts.length > 0 ? scopedDepts.join(', ') : undefined}
                        >
                          {scopeSummary}
                        </td>

                        <td className="px-4 py-3 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                          {formatLastLogin(u.lastLoginAt, isEn)}
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={u.isActive}
                              disabled={isBusy || isSelf || isLastAdmin}
                              onClick={() => handleToggleStatus(u)}
                              title={
                                isSelf
                                  ? isEn
                                    ? 'Cannot deactivate your own account'
                                    : 'নিজের অ্যাকাউন্ট নিষ্ক্রিয় করা যাবে না'
                                  : isLastAdmin
                                    ? isEn
                                      ? 'At least one active Admin is required'
                                      : 'অন্তত একজন সক্রিয় অ্যাডমিন থাকতে হবে'
                                    : undefined
                              }
                              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 disabled:opacity-45 disabled:cursor-not-allowed ${
                                u.isActive ? 'bg-teal-700' : 'bg-slate-300'
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                  u.isActive ? 'translate-x-4.5' : 'translate-x-1'
                                }`}
                              />
                            </button>
                            <span
                              className={`text-xs font-medium ${
                                u.isActive ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {u.isActive ? (isEn ? 'Active' : 'সক্রিয়') : isEn ? 'Inactive' : 'নিষ্ক্রিয়'}
                            </span>
                          </div>
                        </td>

                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {(locked || u.failedLoginAttempts > 0) && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleUnlock(u)}
                                className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 whitespace-nowrap"
                              >
                                <LockOpen className="h-3.5 w-3.5" />
                                {isEn ? 'Unlock' : 'আনলক'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(u)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              {isEn ? 'Edit' : 'এডিট'}
                            </button>
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => {
                                  setErrorMsg('');
                                  setTempPassword('');
                                  setResetTarget(u);
                                }}
                                title={
                                  isEn
                                    ? 'Force password reset on next sign-in'
                                    : 'পরবর্তী লগইনে পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক করুন'
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                {isEn ? 'Reset' : 'রিসেট'}
                              </button>
                            )}
                            {!isSelf && u.totpEnabled && (
                              <button
                                type="button"
                                onClick={() => setReset2faTarget(u)}
                                title={
                                  isEn
                                    ? 'Disable / reset 2FA if user lost their authenticator device'
                                    : 'ডিভাইস হারিয়ে গেলে ইউজারের ২এফএ (2FA) রিসেট করুন'
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 whitespace-nowrap"
                              >
                                <ShieldOff className="h-3.5 w-3.5" />
                                {isEn ? 'Reset 2FA' : '২এফএ রিসেট'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setRevokeUserTarget(u)}
                              title={
                                isEn ? 'Sign out all active sessions' : 'সকল সক্রিয় সেশন লগআউট করুন'
                              }
                              aria-label={
                                isEn ? 'Sign out all active sessions' : 'সকল সক্রিয় সেশন লগআউট করুন'
                              }
                              className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                            >
                              <LogOut className="h-3.5 w-3.5" />
                            </button>
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(u)}
                                aria-label={isEn ? 'Delete user' : 'ইউজার মুছুন'}
                                className="inline-flex items-center justify-center rounded-md border border-rose-200 bg-white p-1.5 text-rose-700 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Sub-tab: Roles & 9-Module Permission Matrix */}
      {subTab === 'roles' && (
        <RolesMatrixSubTab
          language={language}
          roles={roles}
          loading={loading}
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

      {/* Sub-tab: Active Sessions, Login History & Audit Trail */}
      {subTab === 'security' && <SecuritySessionsSubTab language={language} />}

      {/* Add / Edit User Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print"
          role="dialog"
          aria-modal="true"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-bold text-slate-900">
                {editingUser
                  ? isEn
                    ? `Edit User — ${editingUser.username}`
                    : `ইউজার এডিট — ${editingUser.username}`
                  : isEn
                    ? 'Add New User'
                    : 'নতুন ইউজার তৈরি করুন'}
              </h4>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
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

            <form onSubmit={handleSaveUser} className="space-y-4">
              {!editingUser && (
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
              )}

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
              </div>

              {/* Department Access Scoping */}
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
                    <div className="flex flex-wrap gap-3 text-xs">
                      <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
                        <input
                          type="radio"
                          name="deptScope"
                          checked={form.scopeAllDepartments}
                          onChange={() => setForm({...form, scopeAllDepartments: true})}
                          className="text-teal-700"
                        />
                        {isEn ? 'All Departments' : 'সকল ডিপার্টমেন্ট'}
                      </label>
                      <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
                        <input
                          type="radio"
                          name="deptScope"
                          checked={!form.scopeAllDepartments}
                          onChange={() => setForm({...form, scopeAllDepartments: false})}
                          className="text-teal-700"
                        />
                        {isEn ? 'Specific Departments Only' : 'নির্দিষ্ট ডিপার্টমেন্ট'}
                      </label>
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
                            {departmentNames.map((dept) => {
                              const checked = form.allowedDepartments.includes(dept);
                              return (
                                <label
                                  key={dept}
                                  className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer py-0.5"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleDeptSelection(dept)}
                                    className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                                  />
                                  <span className="truncate">{dept}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {editingUser
                    ? isEn
                      ? 'New Password (optional)'
                      : 'নতুন পাসওয়ার্ড (পরিবর্তন করতে চাইলে)'
                    : isEn
                      ? 'Password (8+ chars, letter + number)'
                      : 'পাসওয়ার্ড (৮+ অক্ষর, ইংরেজি অক্ষর ও সংখ্যা)'}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  value={form.password}
                  onChange={(e) => setForm({...form, password: e.target.value})}
                  placeholder={
                    editingUser
                      ? isEn
                        ? 'Leave blank to keep existing password'
                        : 'আগের পাসওয়ার্ড রাখতে খালি রাখুন'
                      : isEn
                        ? 'Minimum 8 characters with letter & number'
                        : 'কমপক্ষে ৮ অক্ষর (অক্ষর ও সংখ্যা)'
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                />
                {(!editingUser || form.password.length > 0) && (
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
                )}
              </div>

              <div className="space-y-2">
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

                {editingUser && (
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isActive}
                      onChange={(e) => setForm({...form, isActive: e.target.checked})}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700"
                    />
                    {isEn ? 'Account is Active' : 'অ্যাকাউন্ট সক্রিয় (Active)'}
                  </label>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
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
                      ? 'Saving...'
                      : 'সংরক্ষণ হচ্ছে...'
                    : editingUser
                      ? isEn
                        ? 'Save Changes'
                        : 'পরিবর্তন সংরক্ষণ করুন'
                      : isEn
                        ? 'Create User'
                        : 'ইউজার তৈরি করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Force Password Reset Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print"
          role="dialog"
          aria-modal="true"
          onClick={() => setResetTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-teal-700" />
                <h4 className="text-base font-bold text-slate-900">
                  {isEn
                    ? `Force Password Reset — ${resetTarget.username}`
                    : `ফোর্স পাসওয়ার্ড রিসেট — ${resetTarget.username}`}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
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

            <p className="text-xs leading-relaxed text-slate-600">
              {isEn
                ? 'Active sessions for this account will be signed out immediately, and the user will be required to choose a new strong password on their next login.'
                : 'এই অ্যাকাউন্টের সকল সক্রিয় সেশন এখনই লগআউট হবে এবং পরবর্তী লগইনের সময় ইউজারকে নতুন শক্তিশালী পাসওয়ার্ড সেট করতে হবে।'}
            </p>

            <form onSubmit={handleForceResetSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isEn
                    ? 'Optional Temporary Password'
                    : 'অস্থায়ী পাসওয়ার্ড (ঐচ্ছিক)'}
                </label>
                <input
                  type="password"
                  value={tempPassword}
                  onChange={(e) => setTempPassword(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Leave blank to keep current password until next sign-in'
                      : 'খালি রাখলে বর্তমান পাসওয়ার্ডই অস্থায়ী হিসেবে থাকবে'
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                />
                {tempPassword.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                    <span
                      className={`inline-flex items-center gap-1 ${
                        resetPasswordStrength.hasMinLength && resetPasswordStrength.hasMaxLength
                          ? 'text-emerald-700 font-medium'
                          : 'text-slate-500'
                      }`}
                    >
                      <Check className="h-3 w-3" />
                      {isEn ? '8+ chars' : '৮+ অক্ষর'}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 ${
                        resetPasswordStrength.hasLetter
                          ? 'text-emerald-700 font-medium'
                          : 'text-slate-500'
                      }`}
                    >
                      <Check className="h-3 w-3" />
                      {isEn ? 'Letter (A-Z)' : 'অক্ষর (A-Z)'}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 ${
                        resetPasswordStrength.hasNumber
                          ? 'text-emerald-700 font-medium'
                          : 'text-slate-500'
                      }`}
                    >
                      <Check className="h-3 w-3" />
                      {isEn ? 'Number (0-9)' : 'সংখ্যা (0-9)'}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {resetting
                    ? isEn
                      ? 'Applying...'
                      : 'কার্যকর হচ্ছে...'
                    : isEn
                      ? 'Require Password Reset'
                      : 'রিসেট বাধ্যতামূলক করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(revokeUserTarget)}
        title={isEn ? 'Sign Out All Sessions' : 'সকল সেশন লগআউট করুন'}
        message={
          revokeUserTarget
            ? isEn
              ? `Sign out all active login sessions for "${revokeUserTarget.username}"?`
              : `আপনি কি "${revokeUserTarget.username}"-এর সকল সক্রিয় লগইন সেশন লগআউট করতে চান?`
            : ''
        }
        confirmLabel={isEn ? 'Sign Out Sessions' : 'সেশন লগআউট'}
        cancelLabel={isEn ? 'Cancel' : 'বাতিল'}
        language={language}
        danger
        loading={revokingUser}
        onCancel={() => setRevokeUserTarget(null)}
        onConfirm={handleConfirmRevokeUserSessions}
      />

      <ConfirmDialog
        open={Boolean(reset2faTarget)}
        title={isEn ? 'Reset Two-Factor Authentication' : '২এফএ (2FA) রিসেট করুন'}
        message={
          reset2faTarget
            ? isEn
              ? `Disable 2FA and remove recovery codes for "${reset2faTarget.username}"? They will be able to sign in with password only until they set up 2FA again.`
              : `আপনি কি "${reset2faTarget.username}"-এর ২এফএ (2FA) এবং ব্যাকআপ কোড মুছে ফেলতে চান? এরপর তারা কেবল পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।`
            : ''
        }
        confirmLabel={isEn ? 'Reset 2FA' : '২এফএ রিসেট'}
        cancelLabel={isEn ? 'Cancel' : 'বাতিল'}
        language={language}
        danger
        loading={resetting2fa}
        onCancel={() => setReset2faTarget(null)}
        onConfirm={handleConfirmReset2fa}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={isEn ? 'Delete User Account' : 'ইউজার অ্যাকাউন্ট মুছুন'}
        message={
          deleteTarget
            ? isEn
              ? `Are you sure you want to delete user "${deleteTarget.username}"? They will no longer be able to sign in.`
              : `আপনি কি নিশ্চিত যে "${deleteTarget.username}" অ্যাকাউন্টটি মুছে ফেলতে চান?`
            : ''
        }
        confirmLabel={isEn ? 'Delete User' : 'মুছে ফেলুন'}
        cancelLabel={isEn ? 'Cancel' : 'বাতিল'}
        language={language}
        danger
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
