import {
  Check,
  Copy,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Search,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {Fragment, useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  EMPTY_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  PERMISSION_MODULES,
  type AppLanguage,
  type PermissionLevel,
  type PermissionModule,
  type RoleDefinition,
  type RolePermissions,
} from '../shared/payrollEngine';
import {createRole, deleteRole, updateRole} from '../utils/authClient';
import {useEscapeKey} from '../hooks/useEscapeKey';
import ConfirmDialog from './ConfirmDialog';

interface RolesMatrixSubTabProps {
  language: AppLanguage;
  roles: RoleDefinition[];
  loading?: boolean;
  onRolesUpdated: (roles: RoleDefinition[]) => void;
  onViewUsersForRole?: (roleSlug: string) => void;
}

type ModuleGroupKey = 'workforce' | 'finance' | 'governance';

const MODULE_GROUPS: Array<{
  key: ModuleGroupKey;
  labelEn: string;
  labelBn: string;
  modules: PermissionModule[];
}> = [
  {
    key: 'workforce',
    labelEn: 'Workforce & Operations',
    labelBn: 'কর্মী ও দৈনিক কার্যক্রম',
    modules: ['dashboard', 'employees', 'attendance', 'leaves', 'overtime', 'organization'],
  },
  {
    key: 'finance',
    labelEn: 'Payroll & Finance',
    labelBn: 'বেতন ও আর্থিক হিসাব',
    modules: ['payroll', 'bonus', 'loans', 'increments', 'settlements', 'reports'],
  },
  {
    key: 'governance',
    labelEn: 'System & Governance',
    labelBn: 'সিস্টেম ও নিরাপত্তা',
    modules: ['system', 'users_security', 'backup'],
  },
];

function suggestSlug(nameEn: string): string {
  return nameEn
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

function summarizeRolePermissions(perms: RolePermissions): {manage: number; view: number} {
  let manage = 0;
  let view = 0;
  for (const mod of PERMISSION_MODULES) {
    const lvl = perms[mod.key] || 'none';
    if (lvl === 'manage') manage += 1;
    else if (lvl === 'view') view += 1;
  }
  return {manage, view};
}

export default function RolesMatrixSubTab({
  language,
  roles,
  loading = false,
  onRolesUpdated,
  onViewUsersForRole,
}: RolesMatrixSubTabProps) {
  const isEn = language === 'en';
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [roleSearch, setRoleSearch] = useState('');
  const [moduleSearch, setModuleSearch] = useState('');

  const [draftNameEn, setDraftNameEn] = useState('');
  const [draftNameBn, setDraftNameBn] = useState('');
  const [draftDescEn, setDraftDescEn] = useState('');
  const [draftDescBn, setDraftDescBn] = useState('');
  const [draftPerms, setDraftPerms] = useState<RolePermissions>({...EMPTY_PERMISSIONS});

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [createNameEn, setCreateNameEn] = useState('');
  const [createNameBn, setCreateNameBn] = useState('');
  const [createSlug, setCreateSlug] = useState('');
  const [slugEditedManually, setSlugEditedManually] = useState(false);
  const [createDescEn, setCreateDescEn] = useState('');
  const [createDescBn, setCreateDescBn] = useState('');
  const [cloneFromSlug, setCloneFromSlug] = useState<string>('');
  const [creating, setCreating] = useState(false);

  useEscapeKey(createOpen && !creating, () => setCreateOpen(false));

  const [deleteTarget, setDeleteTarget] = useState<RoleDefinition | null>(null);
  const [deleting, setDeleting] = useState(false);

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) || roles[0] || null,
    [roles, selectedRoleId]
  );

  const filteredRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    if (!q) return roles;
    return roles.filter(
      (r) =>
        r.nameEn.toLowerCase().includes(q) ||
        r.nameBn.toLowerCase().includes(q) ||
        r.slug.toLowerCase().includes(q)
    );
  }, [roles, roleSearch]);

  useEffect(() => {
    if (!selectedRole) return;
    if (selectedRoleId !== selectedRole.id) {
      setSelectedRoleId(selectedRole.id);
    }
    setDraftNameEn(selectedRole.nameEn);
    setDraftNameBn(selectedRole.nameBn);
    setDraftDescEn(selectedRole.descriptionEn);
    setDraftDescBn(selectedRole.descriptionBn);
    setDraftPerms({...selectedRole.permissions});
    setErrorMsg('');
  }, [selectedRole, selectedRoleId]);

  const isLockedAdmin = selectedRole?.slug === 'admin';

  const moduleMap = useMemo(() => {
    const map = new Map(PERMISSION_MODULES.map((m) => [m.key, m]));
    return map;
  }, []);

  const filteredGroups = useMemo(() => {
    const q = moduleSearch.trim().toLowerCase();
    return MODULE_GROUPS.map((group) => {
      const items = group.modules
        .map((key) => moduleMap.get(key))
        .filter((mod): mod is (typeof PERMISSION_MODULES)[number] => Boolean(mod))
        .filter((mod) => {
          if (!q) return true;
          return (
            mod.labelEn.toLowerCase().includes(q) ||
            mod.labelBn.toLowerCase().includes(q) ||
            mod.descEn.toLowerCase().includes(q) ||
            mod.descBn.toLowerCase().includes(q) ||
            mod.key.toLowerCase().includes(q)
          );
        });
      return {...group, items};
    }).filter((g) => g.items.length > 0);
  }, [moduleMap, moduleSearch]);

  const changedModuleCount = useMemo(() => {
    if (!selectedRole || isLockedAdmin) return 0;
    return PERMISSION_MODULES.filter((m) => draftPerms[m.key] !== selectedRole.permissions[m.key])
      .length;
  }, [selectedRole, isLockedAdmin, draftPerms]);

  const hasUnsavedChanges = useMemo(() => {
    if (!selectedRole) return false;
    if (
      draftNameEn !== selectedRole.nameEn ||
      draftNameBn !== selectedRole.nameBn ||
      draftDescEn !== selectedRole.descriptionEn ||
      draftDescBn !== selectedRole.descriptionBn
    ) {
      return true;
    }
    return changedModuleCount > 0;
  }, [selectedRole, draftNameEn, draftNameBn, draftDescEn, draftDescBn, changedModuleCount]);

  const handleSetLevel = (modKey: PermissionModule, level: PermissionLevel) => {
    if (isLockedAdmin) return;
    setSuccessMsg('');
    setDraftPerms((prev) => ({
      ...prev,
      [modKey]: modKey === 'dashboard' && level === 'manage' ? 'view' : level,
    }));
  };

  const handlePresetAllManage = () => {
    if (isLockedAdmin) return;
    setSuccessMsg('');
    const next: RolePermissions = {...EMPTY_PERMISSIONS};
    for (const m of PERMISSION_MODULES) {
      next[m.key] = m.supportsManage ? 'manage' : 'view';
    }
    setDraftPerms(next);
  };

  const handlePresetAllView = () => {
    if (isLockedAdmin) return;
    setSuccessMsg('');
    const next: RolePermissions = {...EMPTY_PERMISSIONS};
    for (const m of PERMISSION_MODULES) {
      next[m.key] = 'view';
    }
    setDraftPerms(next);
  };

  const handlePresetClear = () => {
    if (isLockedAdmin) return;
    setSuccessMsg('');
    setDraftPerms({...EMPTY_PERMISSIONS, dashboard: 'view'});
  };

  const handleSaveRole = async () => {
    if (!selectedRole || isLockedAdmin) return;
    setErrorMsg('');
    setSuccessMsg('');
    if (!draftNameEn.trim()) {
      setErrorMsg(isEn ? 'Role name (English) is required.' : 'রোলের ইংরেজি নাম অবশ্যই দিতে হবে।');
      return;
    }

    setSaving(true);
    try {
      const res = await updateRole(selectedRole.id, {
        nameEn: draftNameEn.trim(),
        nameBn: draftNameBn.trim() || draftNameEn.trim(),
        descriptionEn: draftDescEn.trim(),
        descriptionBn: draftDescBn.trim(),
        permissions: draftPerms,
      });
      onRolesUpdated(res.roles);
      setSuccessMsg(
        isEn
          ? `Permissions saved for "${res.role.nameEn}".`
          : `"${res.role.nameBn}" রোলের পারমিশন সংরক্ষণ করা হয়েছে।`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to update role.'
            : 'রোল আপডেট করা যায়নি।'
      );
    } finally {
      setSaving(false);
    }
  };

  const openCreateModal = (seedSlug?: string) => {
    const sourceRole = seedSlug ? roles.find((r) => r.slug === seedSlug) : undefined;
    setCreateNameEn(sourceRole ? `${sourceRole.nameEn} Copy` : '');
    setCreateNameBn(sourceRole ? `${sourceRole.nameBn} কপি` : '');
    const suggested = sourceRole ? suggestSlug(`${sourceRole.slug}_copy`) : '';
    setCreateSlug(suggested);
    setSlugEditedManually(false);
    setCreateDescEn(sourceRole?.descriptionEn || '');
    setCreateDescBn(sourceRole?.descriptionBn || '');
    setCloneFromSlug(seedSlug || 'hr');
    setErrorMsg('');
    setSuccessMsg('');
    setCreateOpen(true);
  };

  const handleCreateRole = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanNameEn = createNameEn.trim();
    const cleanSlug = (createSlug.trim() || suggestSlug(cleanNameEn)).toLowerCase();
    if (!cleanNameEn) {
      setErrorMsg(isEn ? 'Role name (English) is required.' : 'রোলের ইংরেজি নাম অবশ্যই দিতে হবে।');
      return;
    }
    if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(cleanSlug)) {
      setErrorMsg(
        isEn
          ? 'Role key must be 2–40 lowercase letters, numbers, _ or -.'
          : 'রোল কী ২–৪০ অক্ষরের ছোট হাতের ইংরেজি অক্ষর, সংখ্যা, _ বা - হতে হবে।'
      );
      return;
    }

    const templateRole = roles.find((r) => r.slug === cloneFromSlug);
    const initialPermissions = templateRole
      ? {...templateRole.permissions}
      : {...EMPTY_PERMISSIONS};

    setCreating(true);
    try {
      const res = await createRole({
        slug: cleanSlug,
        nameEn: cleanNameEn,
        nameBn: createNameBn.trim() || cleanNameEn,
        descriptionEn: createDescEn.trim(),
        descriptionBn: createDescBn.trim() || createDescEn.trim(),
        permissions: initialPermissions,
      });
      onRolesUpdated(res.roles);
      setSelectedRoleId(res.role.id);
      setCreateOpen(false);
      setSuccessMsg(
        isEn
          ? `Custom role "${res.role.nameEn}" created. Adjust module permissions below.`
          : `নতুন কাস্টম রোল "${res.role.nameBn}" তৈরি হয়েছে। নিচে থেকে মডিউল পারমিশন নির্ধারণ করুন।`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to create role.'
            : 'কাস্টম রোল তৈরি করা যায়নি।'
      );
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const updated = await deleteRole(deleteTarget.id);
      onRolesUpdated(updated);
      setDeleteTarget(null);
      if (selectedRoleId === deleteTarget.id) {
        setSelectedRoleId(updated[0]?.id ?? null);
      }
      setSuccessMsg(isEn ? 'Custom role deleted.' : 'কাস্টম রোল মুছে ফেলা হয়েছে।');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Failed to delete role.'
            : 'রোল মুছে ফেলা যায়নি।'
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  if (loading && roles.length === 0) {
    return (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-4 space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded-lg bg-slate-100 animate-pulse" />
          ))}
        </div>
        <div className="lg:col-span-8 h-80 rounded-lg bg-slate-100 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h4 className="text-sm font-bold text-slate-900">
            {isEn
              ? `Custom Roles & ${PERMISSION_MODULES.length}-Module Permission Matrix`
              : `কাস্টম রোল ও ${PERMISSION_MODULES.length}-মডিউল পারমিশন ম্যাট্রিক্স`}
          </h4>
          <p className="mt-0.5 text-xs text-slate-500">
            {isEn
              ? 'Define exact View or Manage access across every payroll, HR, and governance module.'
              : 'প্রতিটি বিল্ট-ইন বা কাস্টম রোলের জন্য প্রতিটি মডিউলে দেখা (View) অথবা সম্পূর্ণ (Manage) অ্যাক্সেস নির্ধারণ করুন।'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => openCreateModal()}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          {isEn ? 'Create Custom Role' : 'নতুন কাস্টম রোল'}
        </button>
      </div>

      {errorMsg && !createOpen && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          {successMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left Role Selector List */}
        <div className="lg:col-span-4 border border-slate-200 rounded-lg bg-white overflow-hidden">
          {roles.length > 4 && (
            <div className="border-b border-slate-100 p-2.5 bg-slate-50/70">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={roleSearch}
                  onChange={(e) => setRoleSearch(e.target.value)}
                  placeholder={isEn ? 'Filter roles...' : 'রোল খুঁজুন...'}
                  className="w-full rounded-md border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="divide-y divide-slate-100">
            {filteredRoles.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500">
                {isEn ? 'No matching roles found.' : 'কোনো রোল পাওয়া যায়নি।'}
              </div>
            ) : (
              filteredRoles.map((r) => {
                const active = selectedRole?.id === r.id;
                const userCount = r.userCount ?? 0;
                const counts = summarizeRolePermissions(r.permissions);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSelectedRoleId(r.id);
                      setSuccessMsg('');
                    }}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      active ? 'bg-teal-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-semibold truncate ${
                          active ? 'text-teal-900' : 'text-slate-900'
                        }`}
                      >
                        {isEn ? r.nameEn : r.nameBn}
                      </span>
                      <span className="font-mono-num text-xs font-medium text-slate-600 whitespace-nowrap shrink-0">
                        {userCount} {isEn ? (userCount === 1 ? 'user' : 'users') : 'জন'}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="font-mono-num">{r.slug}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {r.isSystem
                          ? isEn
                            ? 'System'
                            : 'সিস্টেম'
                          : isEn
                            ? 'Custom'
                            : 'কাস্টম'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num text-teal-700 font-medium">
                        {counts.manage}M / {counts.view}V
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Permission Matrix Editor */}
        {selectedRole && (
          <div className="lg:col-span-8 border border-slate-200 rounded-lg bg-white p-5 space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-slate-100 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-teal-700" />
                  <h5 className="text-base font-bold text-slate-900">
                    {isEn ? selectedRole.nameEn : selectedRole.nameBn}
                  </h5>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono-num">{selectedRole.slug}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {selectedRole.isSystem
                      ? isEn
                        ? 'Built-in Role'
                        : 'সিস্টেমের রোল'
                      : isEn
                        ? 'Custom Role'
                        : 'কাস্টম রোল'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">
                    {selectedRole.userCount ?? 0} {isEn ? 'assigned users' : 'জন ইউজার যুক্ত'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onViewUsersForRole && (
                  <button
                    type="button"
                    onClick={() => onViewUsersForRole(selectedRole.slug)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-teal-600 hover:text-teal-700 whitespace-nowrap"
                  >
                    <Users className="h-3.5 w-3.5" />
                    {isEn ? 'View Users' : 'ইউজার দেখুন'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openCreateModal(selectedRole.slug)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {isEn ? 'Clone Role' : 'ক্লোন করুন'}
                </button>
                {!isLockedAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={handlePresetAllManage}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 whitespace-nowrap"
                    >
                      {isEn ? 'All Manage' : 'সব Manage'}
                    </button>
                    <button
                      type="button"
                      onClick={handlePresetAllView}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {isEn ? 'All View' : 'সব View'}
                    </button>
                    <button
                      type="button"
                      onClick={handlePresetClear}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {isEn ? 'Clear' : 'রিসেট'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {isLockedAdmin && (
              <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                <Lock className="h-4 w-4 text-slate-500 shrink-0" />
                <span>
                  {isEn
                    ? 'The System Admin role always retains full access to every module and cannot be restricted or deleted.'
                    : 'সিস্টেম অ্যাডমিন রোলের জন্য সর্বদা সকল মডিউলের পূর্ণ অ্যাক্সেস সংরক্ষিত থাকে এবং এটি সীমাবদ্ধ বা মুছে ফেলা যায় না।'}
                </span>
              </div>
            )}

            {/* Editable Metadata for non-admin roles */}
            {!isLockedAdmin && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isEn ? 'Role Name (English)' : 'রোলের নাম (ইংরেজি)'}
                  </label>
                  <input
                    type="text"
                    value={draftNameEn}
                    onChange={(e) => setDraftNameEn(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isEn ? 'Role Name (Bengali)' : 'রোলের নাম (বাংলা)'}
                  </label>
                  <input
                    type="text"
                    value={draftNameBn}
                    onChange={(e) => setDraftNameBn(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isEn ? 'Description (English)' : 'রোলের বিবরণ (ইংরেজি)'}
                  </label>
                  <input
                    type="text"
                    value={draftDescEn}
                    onChange={(e) => setDraftDescEn(e.target.value)}
                    placeholder={
                      isEn ? 'Summary of responsibilities' : 'ইংরেজিতে দায়িত্বের সংক্ষিপ্ত বিবরণ'
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isEn ? 'Description (Bengali)' : 'রোলের বিবরণ (বাংলা)'}
                  </label>
                  <input
                    type="text"
                    value={draftDescBn}
                    onChange={(e) => setDraftDescBn(e.target.value)}
                    placeholder={
                      isEn ? 'Bengali summary of responsibilities' : 'বাংলায় দায়িত্বের সংক্ষিপ্ত বিবরণ'
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* Module Search Filter */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={moduleSearch}
                  onChange={(e) => setModuleSearch(e.target.value)}
                  placeholder={isEn ? 'Filter modules...' : 'মডিউল খুঁজুন...'}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="font-mono-num text-[11px] text-slate-500">
                {(() => {
                  const counts = summarizeRolePermissions(
                    isLockedAdmin ? FULL_ADMIN_PERMISSIONS : draftPerms
                  );
                  return isEn
                    ? `${counts.manage} Manage · ${counts.view} View · ${PERMISSION_MODULES.length - counts.manage - counts.view} None`
                    : `${counts.manage} সম্পূর্ণ · ${counts.view} দেখা · ${PERMISSION_MODULES.length - counts.manage - counts.view} বন্ধ`;
                })()}
              </div>
            </div>

            {/* Grouped 15-Module Permission Matrix */}
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">{isEn ? 'Module' : 'মডিউল'}</th>
                    <th className="px-4 py-2.5 text-right">{isEn ? 'Access Level' : 'অ্যাক্সেস স্তর'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredGroups.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="px-4 py-8 text-center text-xs text-slate-500">
                        {isEn ? 'No modules match your search.' : 'কোনো মডিউল পাওয়া যায়নি।'}
                      </td>
                    </tr>
                  ) : (
                    filteredGroups.map((group) => (
                      <Fragment key={group.key}>
                        <tr className="bg-slate-50/90 border-y border-slate-200/80">
                          <td
                            colSpan={2}
                            className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-600"
                          >
                            {isEn ? group.labelEn : group.labelBn}
                          </td>
                        </tr>
                        {group.items.map((mod) => {
                          const currentLevel = isLockedAdmin
                            ? FULL_ADMIN_PERMISSIONS[mod.key]
                            : draftPerms[mod.key] || 'none';
                          const savedLevel = selectedRole.permissions[mod.key] || 'none';
                          const isChanged = !isLockedAdmin && currentLevel !== savedLevel;
                          const options: PermissionLevel[] = mod.supportsManage
                            ? ['none', 'view', 'manage']
                            : ['none', 'view'];

                          return (
                            <tr
                              key={mod.key}
                              className={
                                isChanged ? 'bg-amber-50/40 hover:bg-amber-50/60' : 'hover:bg-slate-50/60'
                              }
                            >
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                                  <span>{isEn ? mod.labelEn : mod.labelBn}</span>
                                  {isChanged && (
                                    <span className="text-[11px] font-semibold text-amber-700">
                                      · {isEn ? 'Modified' : 'পরিবর্তিত'}
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500">
                                  {isEn ? mod.descEn : mod.descBn}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                                  {options.map((lvl) => {
                                    const active = currentLevel === lvl;
                                    const label =
                                      lvl === 'none'
                                        ? isEn
                                          ? 'None'
                                          : 'বন্ধ'
                                        : lvl === 'view'
                                          ? isEn
                                            ? 'View'
                                            : 'দেখা'
                                          : isEn
                                            ? 'Manage'
                                            : 'সম্পূর্ণ';
                                    return (
                                      <button
                                        key={lvl}
                                        type="button"
                                        disabled={isLockedAdmin}
                                        onClick={() => handleSetLevel(mod.key, lvl)}
                                        className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                                          active
                                            ? lvl === 'manage'
                                              ? 'bg-teal-700 text-white shadow-xs'
                                              : lvl === 'view'
                                                ? 'bg-white text-slate-900 shadow-xs'
                                                : 'bg-white text-slate-700 shadow-xs'
                                            : 'text-slate-600 hover:text-slate-900'
                                        } disabled:cursor-not-allowed`}
                                      >
                                        {label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {!isLockedAdmin && (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center gap-3">
                  {!selectedRole.isSystem && (
                    <button
                      type="button"
                      disabled={(selectedRole.userCount ?? 0) > 0}
                      onClick={() => setDeleteTarget(selectedRole)}
                      title={
                        (selectedRole.userCount ?? 0) > 0
                          ? isEn
                            ? 'Reassign users before deleting this role'
                            : 'মুছে ফেলার আগে যুক্ত ইউজারদের অন্য রোলে নিন'
                          : undefined
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {isEn ? 'Delete Role' : 'রোল মুছুন'}
                    </button>
                  )}
                  {hasUnsavedChanges && (
                    <span className="text-xs font-medium text-amber-700">
                      {changedModuleCount > 0
                        ? isEn
                          ? `${changedModuleCount} module change(s) pending save`
                          : `${changedModuleCount}টি মডিউল পরিবর্তন সংরক্ষণ বাকি`
                        : isEn
                          ? 'Role details modified (unsaved)'
                          : 'রোলের তথ্য পরিবর্তিত (সংরক্ষণ বাকি)'}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={saving || !hasUnsavedChanges}
                  onClick={handleSaveRole}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving
                    ? isEn
                      ? 'Saving...'
                      : 'সংরক্ষণ হচ্ছে...'
                    : isEn
                      ? 'Save Permissions'
                      : 'পারমিশন সংরক্ষণ করুন'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create Custom Role Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-base font-bold text-slate-900">
                {isEn ? 'Create Custom Role' : 'নতুন কাস্টম রোল তৈরি করুন'}
              </h4>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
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

            <form onSubmit={handleCreateRole} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isEn ? 'Role Name (English)' : 'রোলের নাম (ইংরেজি)'}
                </label>
                <input
                  type="text"
                  required
                  value={createNameEn}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCreateNameEn(val);
                    if (!slugEditedManually) {
                      setCreateSlug(suggestSlug(val));
                    }
                  }}
                  placeholder={isEn ? 'e.g. Floor Supervisor' : 'যেমন: Floor Supervisor'}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isEn ? 'Role Name (Bengali)' : 'রোলের নাম (বাংলা)'}
                </label>
                <input
                  type="text"
                  value={createNameBn}
                  onChange={(e) => setCreateNameBn(e.target.value)}
                  placeholder={isEn ? 'e.g. ফ্লোর সুপারভাইজার' : 'যেমন: ফ্লোর সুপারভাইজার'}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isEn ? 'Role Key (Slug)' : 'রোল কী (Slug)'}
                </label>
                <input
                  type="text"
                  required
                  value={createSlug}
                  onChange={(e) => {
                    setSlugEditedManually(true);
                    setCreateSlug(e.target.value.toLowerCase());
                  }}
                  placeholder="floor_supervisor"
                  className="font-mono-num w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isEn ? 'Copy Initial Permissions From' : 'প্রাথমিক পারমিশন কপি করুন'}
                </label>
                <select
                  value={cloneFromSlug}
                  onChange={(e) => setCloneFromSlug(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                >
                  <option value="">
                    {isEn ? 'Minimal (Dashboard View Only)' : 'ন্যূনতম (শুধুমাত্র ড্যাশবোর্ড)'}
                  </option>
                  {roles
                    .filter((r) => r.slug !== 'admin')
                    .map((r) => (
                      <option key={r.id} value={r.slug}>
                        {isEn ? r.nameEn : r.nameBn} ({r.slug})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isEn ? 'Description (optional)' : 'বিবরণ (ঐচ্ছিক)'}
                </label>
                <input
                  type="text"
                  value={isEn ? createDescEn : createDescBn}
                  onChange={(e) =>
                    isEn ? setCreateDescEn(e.target.value) : setCreateDescBn(e.target.value)
                  }
                  placeholder={
                    isEn ? 'e.g. Manage attendance for assigned departments' : 'যেমন: নির্ধারিত ডিপার্টমেন্টের হাজিরা পরিচালনা'
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Check className="h-4 w-4" />
                  {creating
                    ? isEn
                      ? 'Creating...'
                      : 'তৈরি হচ্ছে...'
                    : isEn
                      ? 'Create Role'
                      : 'রোল তৈরি করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={isEn ? 'Delete Custom Role' : 'কাস্টম রোল মুছুন'}
        message={
          deleteTarget
            ? isEn
              ? `Are you sure you want to delete the "${deleteTarget.nameEn}" role?`
              : `আপনি কি নিশ্চিত যে "${deleteTarget.nameBn}" রোলটি মুছে ফেলতে চান?`
            : ''
        }
        confirmLabel={isEn ? 'Delete Role' : 'মুছে ফেলুন'}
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
