import {
  AlertCircle,
  ArrowRightLeft,
  Ban,
  CalendarDays,
  Check,
  CheckCircle2,
  Plus,
  Search,
  SlidersHorizontal,
  Tags,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import CreateLeaveModal from './leave/CreateLeaveModal';
import LeaveCarryForwardModal from './leave/LeaveCarryForwardModal';
import LeaveQuotaModal from './leave/LeaveQuotaModal';
import LeaveTypesModal from './leave/LeaveTypesModal';
import {usePagination} from '../hooks/usePagination';
import {
  type AnnualLeaveCarryForwardPreviewItem,
  type AppSettings,
  type Employee,
  type EmployeeLeaveBalance,
  type EmployeeModuleDeepLink,
  type LeaveCredit,
  type LeaveDaysPreview,
  type LeaveGenderRule,
  type LeaveQuotaConfig,
  type LeaveRequest,
  type LeaveStatus,
  type LeaveType,
  type LeaveTypeDefinition,
  type RosterEntry,
  type ShiftDefinition,
} from '../shared/payrollEngine';
import {apiFetch} from '../utils/authClient';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import ConfirmDialog from './ConfirmDialog';
import SearchableWorkerSelect from './SearchableWorkerSelect';
import TablePagination from './TablePagination';
import {useToast} from './ToastProvider';
import WorkerFilterBar, {
  buildRosterShiftMap,
  createDefaultWorkerFilters,
  FilteredEmptyState,
  hasActiveWorkerFilters,
  matchesWorkerFilters,
  type ConditionFilterOption,
  type WorkerFilterState,
} from './WorkerFilterBar';

const LEAVE_FILTER_CONDITIONS_BN: ConditionFilterOption[] = [
  {value: 'CO_POSITIVE', label: 'বদলি ছুটি জমা আছে (>0)'},
  {value: 'CO_NEGATIVE', label: 'পাওনা / ঋণাত্মক স্থিতি আছে (<0)'},
  {value: 'CO_ZERO', label: 'বদলি ছুটি শূন্য (0)'},
  {value: 'HAS_ANNUAL_LEFT', label: 'বার্ষিক ছুটি বাকি আছে'},
];

const LEAVE_FILTER_CONDITIONS_EN: ConditionFilterOption[] = [
  {value: 'CO_POSITIVE', label: 'Has Comp-Off Credit (>0)'},
  {value: 'CO_NEGATIVE', label: 'Has Advance Due Comp-Off (<0)'},
  {value: 'CO_ZERO', label: 'Comp-Off Balance Zero (0)'},
  {value: 'HAS_ANNUAL_LEFT', label: 'Has Annual Leave Left'},
];

interface LeaveManagementViewProps {
  settings: AppSettings;
  employees: Employee[];
  selectedYear: number;
  quota: LeaveQuotaConfig;
  requests: LeaveRequest[];
  balances: EmployeeLeaveBalance[];
  leaveTypes?: LeaveTypeDefinition[];
  leaveCredits?: LeaveCredit[];
  shifts?: ShiftDefinition[];
  rosterEntries?: RosterEntry[];
  canManage: boolean;
  deepLink?: EmployeeModuleDeepLink | null;
  onRefresh: () => Promise<void> | void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

const LEAVE_TYPE_LABELS: Record<string, {en: string; bn: string}> = {
  annual: {en: 'Annual / Earned', bn: 'বার্ষিক / অর্জিত'},
  casual: {en: 'Casual Leave', bn: 'নৈমিত্তিক ছুটি'},
  sick: {en: 'Sick Leave', bn: 'অসুস্থতা ছুটি'},
  unpaid: {en: 'Leave Without Pay', bn: 'বিনা বেতনে ছুটি'},
  maternity: {en: 'Maternity Leave', bn: 'মাতৃত্বকালীন ছুটি'},
  paternity: {en: 'Paternity Leave', bn: 'পিতৃত্বকালীন ছুটি'},
  comp_off: {en: 'Compensatory Off', bn: 'বদলি ছুটি (Comp-Off)'},
};

const LEAVE_STATUS_LABELS: Record<LeaveStatus, {en: string; bn: string; textClass: string}> = {
  pending: {en: 'Pending', bn: 'অপেক্ষমাণ', textClass: 'text-amber-700 font-medium'},
  approved: {en: 'Approved', bn: 'অনুমোদিত', textClass: 'text-emerald-700 font-medium'},
  rejected: {en: 'Rejected', bn: 'প্রত্যাখ্যাত', textClass: 'text-rose-700 font-medium'},
  cancelled: {en: 'Cancelled', bn: 'বাতিল', textClass: 'text-slate-500 font-medium'},
};

function calcInclusiveDays(start: string, end: string): number {
  const s = Date.parse(`${start}T00:00:00Z`);
  const e = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 0;
  return Math.round((e - s) / 86_400_000) + 1;
}

export default function LeaveManagementView({
  settings,
  employees,
  selectedYear,
  quota,
  requests,
  balances,
  leaveTypes = [],
  leaveCredits = [],
  shifts = [],
  rosterEntries = [],
  canManage,
  deepLink = null,
  onRefresh,
  onOpenEmployeeProfile,
}: LeaveManagementViewProps) {
  const isEn = settings.language === 'en';
  const [subTab, setSubTab] = useState<'requests' | 'balances' | 'credits'>('requests');
  const [search, setSearch] = useState('');
  const [workerFilters, setWorkerFilters] = useState<WorkerFilterState>(() =>
    createDefaultWorkerFilters()
  );
  const [statusFilter, setStatusFilter] = useState<'all' | LeaveStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | LeaveType>('all');

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'leaves') return;
    if (deepLink.subTab === 'balances' || deepLink.subTab === 'credits' || deepLink.subTab === 'requests') {
      setSubTab(deepLink.subTab);
    } else {
      setSubTab('requests');
    }
    if (deepLink.employeeId) {
      setSearch(deepLink.employeeId);
    }
  }, [deepLink]);
  const [feedback, setFeedback] = useState<{type: 'success' | 'error'; text: string} | null>(null);
  const toast = useToast();
  useEffect(() => {
    if (!feedback) return;
    if (feedback.type === 'success') toast.success(feedback.text);
    else toast.error(feedback.text);
  }, [feedback, toast]);
  const [busy, setBusy] = useState(false);

  // Create Leave Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [formEmpId, setFormEmpId] = useState('');
  const [formType, setFormType] = useState<LeaveType>('casual');
  const todayStr = new Date().toISOString().slice(0, 10);
  const [formStartDate, setFormStartDate] = useState(todayStr);
  const [formEndDate, setFormEndDate] = useState(todayStr);
  const [formHalfDay, setFormHalfDay] = useState(false);
  const [formExcludeHolidays, setFormExcludeHolidays] = useState(true);
  const [daysPreview, setDaysPreview] = useState<LeaveDaysPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [formReason, setFormReason] = useState('');
  const [formAutoApprove, setFormAutoApprove] = useState(true);
  const [formSyncAttendance, setFormSyncAttendance] = useState(true);
  const [formError, setFormError] = useState('');
  useEffect(() => {
    if (formError) toast.error(formError);
  }, [formError, toast]);

  // Quota Settings Modal
  const [quotaOpen, setQuotaOpen] = useState(false);
  const [qAnnual, setQAnnual] = useState(String(quota.annualQuota));
  const [qCasual, setQCasual] = useState(String(quota.casualQuota));
  const [qSick, setQSick] = useState(String(quota.sickQuota));
  const [quotaError, setQuotaError] = useState('');

  // Leave Types Manager Modal
  const [typesOpen, setTypesOpen] = useState(false);
  const [typeEditingId, setTypeEditingId] = useState<number | null>(null);
  const [typeForm, setTypeForm] = useState({
    code: '',
    nameEn: '',
    nameBn: '',
    defaultQuota: '0',
    isPaid: true,
    genderRule: 'all' as LeaveGenderRule,
    allowHalfDay: true,
    isActive: true,
  });
  const [typeError, setTypeError] = useState('');

  // Comp-Off / Leave Credit Bulk & Custom Adjustment Form
  const [creditForm, setCreditForm] = useState({
    leaveTypeCode: 'comp_off',
    mode: 'add' as 'add' | 'deduct',
    days: '1',
    reason: '',
  });
  const [selectedCreditEmpIds, setSelectedCreditEmpIds] = useState<string[]>([]);
  const [customDaysByEmp, setCustomDaysByEmp] = useState<Record<string, string>>({});

  // Confirm Dialogs
  const [confirmAction, setConfirmAction] = useState<{
    id: number;
    employeeName: string;
    action: 'approved' | 'rejected' | 'cancelled' | 'delete' | 'delete_credit' | 'delete_leave_type';
  } | null>(null);

  // Annual Leave Carry-Forward Modal
  const [carryOpen, setCarryOpen] = useState(false);
  const [carrySourceYear, setCarrySourceYear] = useState(selectedYear - 1);
  const [carryCap, setCarryCap] = useState('18');
  const [carryLoading, setCarryLoading] = useState(false);
  const [carryError, setCarryError] = useState('');
  const [carryPreview, setCarryPreview] = useState<{
    sourceYear: number;
    targetYear: number;
    maxCarryDays: number;
    eligibleCount: number;
    alreadyAppliedCount: number;
    totalCarryDays: number;
    items: AnnualLeaveCarryForwardPreviewItem[];
  } | null>(null);

  const loadCarryForwardPreview = async (srcYear: number, capStr: string) => {
    setCarryLoading(true);
    setCarryError('');
    try {
      const capNum = Math.max(0, Number(capStr) || 0);
      const res = await apiFetch(
        `/api/leaves/carry-forward/preview?sourceYear=${srcYear}&targetYear=${selectedYear}&maxCarryDays=${capNum}`
      );
      const json = (await res.json()) as {
        preview?: {
          sourceYear: number;
          targetYear: number;
          maxCarryDays: number;
          eligibleCount: number;
          alreadyAppliedCount: number;
          totalCarryDays: number;
          items: AnnualLeaveCarryForwardPreviewItem[];
        };
        error?: string;
      };
      if (!res.ok || !json.preview) {
        throw new Error(json.error || (isEn ? 'Failed to load carry-forward preview.' : 'ক্যারি-ফরওয়ার্ড হিসাব লোড করা যায়নি।'));
      }
      setCarryPreview(json.preview);
    } catch (err) {
      setCarryError(err instanceof Error ? err.message : isEn ? 'Failed to preview carry-forward.' : 'প্রিভিউ লোড করা যায়নি।');
    } finally {
      setCarryLoading(false);
    }
  };

  const openCarryForwardModal = () => {
    const src = selectedYear - 1;
    setCarrySourceYear(src);
    setCarryError('');
    setCarryOpen(true);
    loadCarryForwardPreview(src, carryCap);
  };

  const handleExecuteCarryForward = async () => {
    setBusy(true);
    setCarryError('');
    try {
      const capNum = Math.max(0, Number(carryCap) || 0);
      const res = await apiFetch('/api/leaves/carry-forward', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          sourceYear: carrySourceYear,
          targetYear: selectedYear,
          maxCarryDays: capNum,
        }),
      });
      const json = (await res.json()) as {
        result?: {createdCount: number; skippedCount: number; totalDaysCredited: number};
        error?: string;
      };
      if (!res.ok || !json.result) {
        throw new Error(json.error || (isEn ? 'Carry-forward failed.' : 'ছুটি ক্যারি-ফরওয়ার্ড সম্পন্ন হয়নি।'));
      }
      setCarryOpen(false);
      setFeedback({
        type: 'success',
        text:
          json.result.createdCount > 0
            ? isEn
              ? `Carried forward ${json.result.totalDaysCredited} annual leave day(s) from ${carrySourceYear} to ${selectedYear} for ${json.result.createdCount} employee(s).`
              : `${carrySourceYear} সাল থেকে ${selectedYear} সালে ${json.result.createdCount} জন কর্মীর মোট ${json.result.totalDaysCredited} দিন বার্ষিক ছুটি ক্যারি-ফরওয়ার্ড হয়েছে।`
            : isEn
              ? `No new carry-forward entries were added (already applied or 0 unused days in ${carrySourceYear}).`
              : `${carrySourceYear} সালে নতুন করে যোগ করার মতো অবশিষ্ট বার্ষিক ছুটি নেই বা ইতোমধ্যেই যুক্ত হয়েছে।`,
      });
      await onRefresh();
    } catch (err) {
      setCarryError(err instanceof Error ? err.message : isEn ? 'Carry-forward failed.' : 'ছুটি ক্যারি-ফরওয়ার্ড ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  useEscapeKey(createOpen && !busy, () => setCreateOpen(false));
  useEscapeKey(quotaOpen && !busy, () => setQuotaOpen(false));
  useEscapeKey(typesOpen && !busy, () => setTypesOpen(false));
  useEscapeKey(carryOpen && !busy, () => setCarryOpen(false));

  const effectiveLeaveTypes = useMemo<LeaveTypeDefinition[]>(() => {
    if (leaveTypes.length > 0) return leaveTypes;
    return [
      {code: 'annual', nameEn: 'Annual / Earned', nameBn: 'বার্ষিক / অর্জিত', defaultQuota: quota.annualQuota, isPaid: true, genderRule: 'all', allowHalfDay: true, isSystem: true, isActive: true, sortOrder: 1},
      {code: 'casual', nameEn: 'Casual Leave', nameBn: 'নৈমিত্তিক ছুটি', defaultQuota: quota.casualQuota, isPaid: true, genderRule: 'all', allowHalfDay: true, isSystem: true, isActive: true, sortOrder: 2},
      {code: 'sick', nameEn: 'Sick Leave', nameBn: 'অসুস্থতা ছুটি', defaultQuota: quota.sickQuota, isPaid: true, genderRule: 'all', allowHalfDay: true, isSystem: true, isActive: true, sortOrder: 3},
      {code: 'unpaid', nameEn: 'Leave Without Pay', nameBn: 'বিনা বেতনে ছুটি', defaultQuota: 0, isPaid: false, genderRule: 'all', allowHalfDay: true, isSystem: true, isActive: true, sortOrder: 4},
    ];
  }, [leaveTypes, quota]);

  const leaveTypeByCode = useMemo(() => {
    const map = new Map<string, LeaveTypeDefinition>();
    for (const lt of effectiveLeaveTypes) map.set(lt.code, lt);
    return map;
  }, [effectiveLeaveTypes]);

  const getLeaveTypeLabel = (code: string) => {
    const def = leaveTypeByCode.get(code);
    if (def) return isEn ? def.nameEn : def.nameBn || def.nameEn;
    const fallback = LEAVE_TYPE_LABELS[code];
    if (fallback) return isEn ? fallback.en : fallback.bn;
    return code;
  };

  const selectedFormTypeDef = leaveTypeByCode.get(formType);
  const selectedFormIsPaid = selectedFormTypeDef ? selectedFormTypeDef.isPaid : formType !== 'unpaid';

  const handleSaveLeaveType = async (e: FormEvent) => {
    e.preventDefault();
    setTypeError('');
    if (!typeForm.code.trim() || !typeForm.nameEn.trim()) {
      setTypeError(isEn ? 'Code and English name are required.' : 'কোড এবং নাম আবশ্যক।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/leave-types', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          id: typeEditingId || undefined,
          code: typeForm.code.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_'),
          nameEn: typeForm.nameEn.trim(),
          nameBn: typeForm.nameBn.trim() || typeForm.nameEn.trim(),
          defaultQuota: Math.max(0, Number(typeForm.defaultQuota) || 0),
          isPaid: typeForm.isPaid,
          genderRule: typeForm.genderRule,
          allowHalfDay: typeForm.allowHalfDay,
          isActive: typeForm.isActive,
        }),
      });
      const json = (await res.json()) as {error?: string};
      if (!res.ok) {
        setTypeError(json.error || (isEn ? 'Failed to save leave type.' : 'সংরক্ষণ করা যায়নি।'));
        return;
      }
      setTypeEditingId(null);
      setTypeForm({
        code: '',
        nameEn: '',
        nameBn: '',
        defaultQuota: '0',
        isPaid: true,
        genderRule: 'all',
        allowHalfDay: true,
        isActive: true,
      });
      setFeedback({
        type: 'success',
        text: isEn ? 'Leave type saved.' : 'ছুটির ধরন সংরক্ষিত হয়েছে।',
      });
      await onRefresh();
    } catch {
      setTypeError(isEn ? 'Network error while saving leave type.' : 'নেটওয়ার্ক ত্রুটি: সংরক্ষণ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLeaveType = async (id: number) => {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/leave-types/${id}`, {method: 'DELETE'});
      const json = (await res.json()) as {error?: string};
      if (!res.ok) {
        setTypeError(json.error || (isEn ? 'Failed to delete leave type.' : 'মুছে ফেলা যায়নি।'));
        return;
      }
      await onRefresh();
    } catch {
      setTypeError(isEn ? 'Network error while deleting leave type.' : 'নেটওয়ার্ক ত্রুটি: মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleAddCredit = async (e: FormEvent) => {
    e.preventDefault();
    const defaultAbs = Math.abs(Number(creditForm.days) || 0);
    if (selectedCreditEmpIds.length === 0) {
      setFeedback({
        type: 'error',
        text: isEn ? 'Select at least one employee.' : 'কমপক্ষে একজন কর্মী নির্বাচন করুন।',
      });
      return;
    }

    const entries: Array<{employeeId: string; days: number}> = [];
    for (const empId of selectedCreditEmpIds) {
      const overrideRaw = customDaysByEmp[empId];
      const absDays =
        overrideRaw !== undefined && overrideRaw.trim() !== ''
          ? Math.abs(Number(overrideRaw) || 0)
          : defaultAbs;
      if (!Number.isFinite(absDays) || absDays <= 0 || absDays > 365) {
        setFeedback({
          type: 'error',
          text: isEn
            ? `Enter valid days (> 0 and ≤ 365) for ${empId}.`
            : `কর্মী ${empId}-এর জন্য সঠিক দিন সংখ্যা দিন (> ০ এবং ≤ ৩৬৫)।`,
        });
        return;
      }
      entries.push({
        employeeId: empId,
        days: creditForm.mode === 'deduct' ? -absDays : absDays,
      });
    }

    setBusy(true);
    try {
      const res = await apiFetch('/api/leave-credits/bulk', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          year: selectedYear,
          leaveTypeCode: creditForm.leaveTypeCode || 'comp_off',
          reason: creditForm.reason.trim(),
          entries,
        }),
      });
      const json = (await res.json()) as {error?: string; count?: number};
      if (!res.ok) {
        setFeedback({type: 'error', text: json.error || (isEn ? 'Failed to save adjustment.' : 'সমন্বয় সংরক্ষণ করা যায়নি।')});
        return;
      }
      setFeedback({
        type: 'success',
        text:
          creditForm.mode === 'deduct'
            ? isEn
              ? `Deducted leave balance for ${entries.length} employee(s).`
              : `${entries.length} জন কর্মীর পাওনা ছুটি কর্তন/সমন্বয় সংরক্ষণ হয়েছে।`
            : isEn
              ? `Granted leave credit to ${entries.length} employee(s).`
              : `${entries.length} জন কর্মীর জন্য বদলি/পাওনা ছুটি ক্রেডিট যোগ হয়েছে।`,
      });
      setSelectedCreditEmpIds([]);
      setCustomDaysByEmp({});
      setCreditForm((prev) => ({...prev, days: '1', reason: ''}));
      await onRefresh();
    } catch {
      setFeedback({type: 'error', text: isEn ? 'Network error while saving adjustment.' : 'নেটওয়ার্ক ত্রুটি: সমন্বয় সংরক্ষণ করা যায়নি।'});
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCredit = async (id: number): Promise<boolean> => {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/leave-credits/${id}`, {method: 'DELETE'});
      if (!res.ok) {
        const json = (await res.json()) as {error?: string};
        setFeedback({type: 'error', text: json.error || (isEn ? 'Failed to delete credit.' : 'ক্রেডিট মুছে ফেলা যায়নি।')});
        return false;
      }
      setFeedback({
        type: 'success',
        text: isEn ? 'Leave credit deleted.' : 'বদলি ছুটি ক্রেডিট মুছে ফেলা হয়েছে।',
      });
      await onRefresh();
      return true;
    } catch {
      setFeedback({type: 'error', text: isEn ? 'Network error while deleting credit.' : 'নেটওয়ার্ক ত্রুটি: ক্রেডিট মুছে ফেলা যায়নি।'});
      return false;
    } finally {
      setBusy(false);
    }
  };

  const activeEmployees = useMemo(
    () =>
      employees
        .filter((e) => e.status === 'Active')
        .sort((a, b) => a.employeeId.localeCompare(b.employeeId)),
    [employees]
  );

  const employeeById = useMemo(() => {
    const map = new Map<string, Employee>();
    for (const e of employees) map.set(e.employeeId, e);
    return map;
  }, [employees]);

  const rosterShiftMap = useMemo(() => buildRosterShiftMap(rosterEntries), [rosterEntries]);
  const hasWorkerFiltersActive = hasActiveWorkerFilters(workerFilters);

  const balanceByEmp = useMemo(() => {
    const map = new Map<string, EmployeeLeaveBalance>();
    for (const b of balances) map.set(b.employeeId, b);
    return map;
  }, [balances]);

  const matchesBalanceCondition = (empId: string, cond: string): boolean => {
    if (!cond || cond === 'ALL') return true;
    const b = balanceByEmp.get(empId);
    const compOff = b?.customBalances?.find((cb) => cb.code === 'comp_off');
    const compNet = compOff ? (compOff.rawRemaining ?? compOff.remaining) : 0;
    if (cond === 'CO_POSITIVE') return compNet > 0;
    if (cond === 'CO_NEGATIVE') return compNet < 0;
    if (cond === 'CO_ZERO') return compNet === 0;
    if (cond === 'HAS_ANNUAL_LEFT') return (b?.annualRemaining ?? 0) > 0;
    return true;
  };

  const filteredCreditEmployees = useMemo(() => {
    return activeEmployees.filter((e) => {
      if (!matchesWorkerFilters(e, workerFilters, rosterShiftMap)) return false;
      return matchesBalanceCondition(e.employeeId, workerFilters.conditionFilter);
    });
  }, [activeEmployees, workerFilters, rosterShiftMap, balanceByEmp]);

  const filteredCredits = useMemo(() => {
    if (!hasWorkerFiltersActive) return leaveCredits;
    return leaveCredits.filter((c) => {
      const emp = employeeById.get(c.employeeId);
      if (!emp) {
        const q = workerFilters.search.trim().toLowerCase();
        if (!q) return false;
        return (
          c.employeeId.toLowerCase().includes(q) ||
          (c.employeeName || '').toLowerCase().includes(q) ||
          (c.reason || '').toLowerCase().includes(q)
        );
      }
      if (!matchesWorkerFilters(emp, workerFilters, rosterShiftMap)) return false;
      return matchesBalanceCondition(emp.employeeId, workerFilters.conditionFilter);
    });
  }, [leaveCredits, hasWorkerFiltersActive, employeeById, workerFilters, rosterShiftMap, balanceByEmp]);

  const toggleCreditEmpSelection = (empId: string) => {
    setSelectedCreditEmpIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const toggleSelectAllFilteredCredits = () => {
    const visibleIds = filteredCreditEmployees.map((e) => e.employeeId);
    if (visibleIds.length === 0) return;
    const allSelected = visibleIds.every((id) => selectedCreditEmpIds.includes(id));
    if (allSelected) {
      setSelectedCreditEmpIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedCreditEmpIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const stats = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let approvedDays = 0;
    for (const r of requests) {
      if (r.status === 'pending') pending++;
      else if (r.status === 'approved') {
        approved++;
        approvedDays += r.totalDays;
      }
    }
    return {pending, approved, approvedDays};
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (typeFilter !== 'all' && r.leaveType !== typeFilter) return false;
      if (!q) return true;
      return (
        r.employeeId.toLowerCase().includes(q) ||
        (r.employeeName || '').toLowerCase().includes(q) ||
        (r.department || '').toLowerCase().includes(q) ||
        (r.reason || '').toLowerCase().includes(q)
      );
    });
  }, [requests, search, statusFilter, typeFilter]);

  const filteredBalances = useMemo(() => {
    return balances.filter((b) => {
      const emp = employeeById.get(b.employeeId);
      if (hasWorkerFiltersActive) {
        if (emp) {
          if (!matchesWorkerFilters(emp, workerFilters, rosterShiftMap)) return false;
          if (!matchesBalanceCondition(emp.employeeId, workerFilters.conditionFilter)) return false;
        } else {
          const q = workerFilters.search.trim().toLowerCase();
          if (q && !b.employeeId.toLowerCase().includes(q) && !b.employeeName.toLowerCase().includes(q)) {
            return false;
          }
        }
      }
      return true;
    });
  }, [balances, employeeById, hasWorkerFiltersActive, workerFilters, rosterShiftMap, balanceByEmp]);

  const reqPagination = usePagination(filteredRequests, {
    initialPageSize: 25,
    resetKey: `req|${search}|${statusFilter}|${typeFilter}|${selectedYear}`,
  });

  const balPagination = usePagination(filteredBalances, {
    initialPageSize: 25,
    resetKey: `bal|${JSON.stringify(workerFilters)}|${selectedYear}`,
  });

  const creditPagination = usePagination(filteredCredits, {
    initialPageSize: 25,
    resetKey: `crd|${JSON.stringify(workerFilters)}|${selectedYear}`,
  });

  useEffect(() => {
    if (!createOpen || !formEmpId || !formStartDate || !formEndDate) {
      setDaysPreview(null);
      return;
    }
    if (formEndDate < formStartDate) {
      setDaysPreview(null);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    apiFetch('/api/leaves/preview-days', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        employeeId: formEmpId,
        leaveType: formType,
        startDate: formStartDate,
        endDate: formHalfDay ? formStartDate : formEndDate,
        isHalfDay: formHalfDay,
        excludeHolidays: formExcludeHolidays,
      }),
    })
      .then(async (res) => {
        const data = (await res.json()) as {preview?: LeaveDaysPreview};
        if (!cancelled && res.ok && data.preview) {
          setDaysPreview(data.preview);
        }
      })
      .catch(() => {
        if (!cancelled) setDaysPreview(null);
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [createOpen, formEmpId, formType, formStartDate, formEndDate, formHalfDay, formExcludeHolidays]);

  const openCreateModal = () => {
    setFormEmpId(activeEmployees[0]?.employeeId || '');
    setFormType('casual');
    const defDate = `${selectedYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`;
    setFormStartDate(defDate);
    setFormEndDate(defDate);
    setFormHalfDay(false);
    setFormExcludeHolidays(true);
    setDaysPreview(null);
    setFormReason('');
    setFormAutoApprove(true);
    setFormSyncAttendance(true);
    setFormError('');
    setCreateOpen(true);
  };

  const openQuotaModal = () => {
    setQAnnual(String(quota.annualQuota));
    setQCasual(String(quota.casualQuota));
    setQSick(String(quota.sickQuota));
    setQuotaError('');
    setQuotaOpen(true);
  };

  const handleCreateLeave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!formEmpId) {
      setFormError(isEn ? 'Please select an employee.' : 'একজন কর্মী নির্বাচন করুন।');
      return;
    }
    const effectiveEndDate = formHalfDay ? formStartDate : formEndDate;
    const calDays = calcInclusiveDays(formStartDate, effectiveEndDate);
    if (calDays <= 0) {
      setFormError(isEn ? 'End date cannot be before start date.' : 'শেষ তারিখ শুরুর তারিখের আগে হতে পারবে না।');
      return;
    }
    if (daysPreview && daysPreview.effectiveDays <= 0) {
      setFormError(
        isEn
          ? 'Selected range contains 0 working days (all days are weekly/public holidays).'
          : 'নির্বাচিত তারিখে কোনো কর্মদিবস নেই (সব দিন সাপ্তাহিক বা সরকারি ছুটি)।'
      );
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch('/api/leaves', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId: formEmpId,
          leaveType: formType,
          startDate: formStartDate,
          endDate: effectiveEndDate,
          isHalfDay: formHalfDay,
          excludeHolidays: formExcludeHolidays,
          reason: formReason.trim(),
          autoApprove: formAutoApprove,
          syncAttendance: formSyncAttendance,
        }),
      });
      const data = (await res.json()) as {
        leave?: LeaveRequest;
        syncedDays?: number;
        skippedLockedMonths?: string[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to save leave request.' : 'ছুটির আবেদন সংরক্ষণ করা যায়নি।'));

      const savedDays = data.leave?.totalDays ?? (formHalfDay ? 0.5 : daysPreview?.effectiveDays ?? calDays);
      let msgText = formAutoApprove
        ? isEn
          ? `Leave approved (${savedDays} day(s)).`
          : `ছুটি অনুমোদিত হয়েছে (${savedDays} দিন)।`
        : isEn
          ? `Leave request submitted (${savedDays} day(s)).`
          : `ছুটির আবেদন জমা হয়েছে (${savedDays} দিন)।`;
      if (data.syncedDays && data.syncedDays > 0) {
        msgText += isEn
          ? ` Synced ${data.syncedDays} day(s) to attendance.`
          : ` হাজিরায় ${data.syncedDays} দিন আপডেট হয়েছে।`;
      }
      if (data.skippedLockedMonths && data.skippedLockedMonths.length > 0) {
        msgText += isEn
          ? ` (Locked month skipped: ${data.skippedLockedMonths.join(', ')})`
          : ` (লক করা মাস বাদ দেওয়া হয়েছে: ${data.skippedLockedMonths.join(', ')})`;
      }
      setFeedback({type: 'success', text: msgText});
      setCreateOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : isEn ? 'Failed to save leave.' : 'ছুটি সংরক্ষণ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveQuota = async (e: FormEvent) => {
    e.preventDefault();
    setQuotaError('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/leaves/quotas', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          year: selectedYear,
          annualQuota: Number(qAnnual),
          casualQuota: Number(qCasual),
          sickQuota: Number(qSick),
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to update leave quotas.' : 'ছুটির কোটা হালনাগাদ করা যায়নি।'));
      setFeedback({
        type: 'success',
        text: isEn
          ? `Updated ${selectedYear} annual leave quotas.`
          : `${selectedYear} সালের ছুটির কোটা হালনাগাদ হয়েছে।`,
      });
      setQuotaOpen(false);
      await onRefresh();
    } catch (err) {
      setQuotaError(err instanceof Error ? err.message : isEn ? 'Failed to save quotas.' : 'কোটা সংরক্ষণ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    setBusy(true);
    try {
      if (confirmAction.action === 'delete_credit') {
        await handleDeleteCredit(confirmAction.id);
        setConfirmAction(null);
        return;
      }
      if (confirmAction.action === 'delete_leave_type') {
        await handleDeleteLeaveType(confirmAction.id);
        setConfirmAction(null);
        return;
      }
      if (confirmAction.action === 'delete') {
        const res = await apiFetch(`/api/leaves/${confirmAction.id}`, {method: 'DELETE'});
        const data = (await res.json()) as {error?: string};
        if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to delete leave.' : 'ছুটি মুছে ফেলা যায়নি।'));
        setFeedback({
          type: 'success',
          text: isEn ? 'Leave record deleted.' : 'ছুটির রেকর্ড মুছে ফেলা হয়েছে।',
        });
      } else {
        const res = await apiFetch(`/api/leaves/${confirmAction.id}/status`, {
          method: 'PUT',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({status: confirmAction.action, syncAttendance: true}),
        });
        const data = (await res.json()) as {syncedDays?: number; error?: string};
        if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to update leave status.' : 'ছুটির অবস্থা আপডেট করা যায়নি।'));
        setFeedback({
          type: 'success',
          text: isEn
            ? `Leave marked ${confirmAction.action}.${data.syncedDays ? ` (${data.syncedDays} attendance day(s) updated)` : ''}`
            : `ছুটির অবস্থা '${LEAVE_STATUS_LABELS[confirmAction.action].bn}' করা হয়েছে।`,
        });
      }
      setConfirmAction(null);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : isEn ? 'Action failed.' : 'অপারেশন ব্যর্থ হয়েছে।',
      });
      setConfirmAction(null);
    } finally {
      setBusy(false);
    }
  };

  const selectedBalance = formEmpId ? balanceByEmp.get(formEmpId) : undefined;
  const formDaysCount = calcInclusiveDays(formStartDate, formEndDate);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isEn ? `Leave Management (${selectedYear})` : `ছুটি ব্যবস্থাপনা (${selectedYear})`}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {isEn
              ? 'Manage Annual, Casual & Sick leave quotas, approvals, and automatic Attendance sync.'
              : 'বার্ষিক, নৈমিত্তিক ও অসুস্থতা ছুটির কোটা, অনুমোদন এবং হাজিরায় স্বয়ংক্রিয় সমন্বয়।'}
          </p>
        </div>
        {canManage && (
          <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={() => {
                setTypeError('');
                setTypesOpen(true);
              }}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Tags className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
              <span className="truncate">{isEn ? 'Leave Types' : 'ছুটির ধরন'}</span>
            </button>
            <button
              type="button"
              onClick={openQuotaModal}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
              <span className="truncate">{isEn ? 'Leave Quotas' : 'ছুটির কোটা'}</span>
            </button>
            <button
              type="button"
              onClick={openCarryForwardModal}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <ArrowRightLeft className="h-3.5 w-3.5 text-teal-700 shrink-0" aria-hidden="true" />
              <span className="truncate">{isEn ? 'Carry Forward' : 'ছুটি ক্যারি-ফরওয়ার্ড'}</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{isEn ? 'New Leave Entry' : 'নতুন ছুটি যুক্ত করুন'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label={isEn ? 'Dismiss message' : 'বার্তা বন্ধ করুন'}
            className="rounded p-0.5 hover:bg-black/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Pending Approval' : 'অনুমোদনের অপেক্ষায়'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-amber-700">{stats.pending}</div>
          <div className="mt-1 text-xs text-slate-500">
            {isEn ? 'Requests awaiting review' : 'আবেদন পর্যালোচনায়'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Approved Leaves' : 'অনুমোদিত ছুটি'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-emerald-700">{stats.approved}</div>
          <div className="mt-1 text-xs text-slate-500">
            {isEn ? `${stats.approvedDays} total days` : `মোট ${stats.approvedDays} দিন`}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Annual / Casual Quota' : 'বার্ষিক / নৈমিত্তিক কোটা'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">
            {quota.annualQuota} / {quota.casualQuota}
          </div>
          <div className="mt-1 text-xs text-slate-500">{isEn ? 'Days per year' : 'দিন প্রতি বছর'}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Sick Leave Quota' : 'অসুস্থতা ছুটির কোটা'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-teal-800">{quota.sickQuota}</div>
          <div className="mt-1 text-xs text-slate-500">{isEn ? 'Days per year' : 'দিন প্রতি বছর'}</div>
        </div>
      </div>

      {/* Sub-tabs & Filters */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label={isEn ? 'Leave Management Views' : 'ছুটি ব্যবস্থাপনা বিভাগ'}
            className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'requests'}
              onClick={() => setSubTab('requests')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                subTab === 'requests' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn ? `Leave Requests (${requests.length})` : `ছুটির তালিকা (${requests.length})`}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'balances'}
              onClick={() => setSubTab('balances')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                subTab === 'balances' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn ? 'Yearly Leave Balances' : 'বাৎসরিক অবশিষ্ট ছুটি'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'credits'}
              onClick={() => setSubTab('credits')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                subTab === 'credits' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isEn ? `Comp-Off Credits (${leaveCredits.length})` : `বদলি ছুটি ক্রেডিট (${leaveCredits.length})`}
            </button>
          </div>

          {subTab === 'requests' && (
            <div className="grid grid-cols-2 gap-2 w-full lg:w-auto sm:flex sm:flex-wrap sm:items-center">
              <div className="relative col-span-2 sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={isEn ? 'Search ID, name, dept...' : 'আইডি, নাম বা বিভাগ...'}
                  className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | LeaveType)}
                className="min-h-[38px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
              >
                <option value="all">{isEn ? 'All Types' : 'সকল ধরন'}</option>
                {effectiveLeaveTypes.map((lt) => (
                  <option key={lt.code} value={lt.code}>
                    {isEn ? lt.nameEn : lt.nameBn || lt.nameEn}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | LeaveStatus)}
                className="min-h-[38px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
              >
                <option value="all">{isEn ? 'All Status' : 'সকল অবস্থা'}</option>
                <option value="pending">{isEn ? 'Pending' : 'অপেক্ষমাণ'}</option>
                <option value="approved">{isEn ? 'Approved' : 'অনুমোদিত'}</option>
                <option value="rejected">{isEn ? 'Rejected' : 'প্রত্যাখ্যাত'}</option>
                <option value="cancelled">{isEn ? 'Cancelled' : 'বাতিল'}</option>
              </select>
            </div>
          )}
        </div>

        {(subTab === 'balances' || subTab === 'credits') && (
          <WorkerFilterBar
            filters={workerFilters}
            onChange={setWorkerFilters}
            onReset={() => setWorkerFilters(createDefaultWorkerFilters())}
            employees={activeEmployees}
            shifts={shifts}
            language={settings.language}
            conditionOptions={isEn ? LEAVE_FILTER_CONDITIONS_EN : LEAVE_FILTER_CONDITIONS_BN}
            conditionDefaultLabel={isEn ? 'All Comp-Off / Balance States' : 'সকল বদলি/ব্যালেন্স অবস্থা'}
            totalCount={activeEmployees.length}
            filteredCount={subTab === 'balances' ? filteredBalances.length : filteredCreditEmployees.length}
          />
        )}
      </div>

      {/* Main Content */}
      {subTab === 'requests' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {filteredRequests.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <CalendarDays className="h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-700">
                {isEn ? `No leave records for ${selectedYear}` : `${selectedYear} সালে কোনো ছুটির রেকর্ড নেই`}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {isEn
                  ? 'Add a leave request to track balances and auto-sync Paid Leave (L) to attendance.'
                  : 'ছুটির আবেদন যুক্ত করলে সারা বছরের হিসাব ও হাজিরায় স্বয়ংক্রিয়ভাবে আপডেট হবে।'}
              </p>
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="border-b border-slate-200 px-4 py-3">{isEn ? 'Employee' : 'কর্মী'}</th>
                      <th className="border-b border-slate-200 px-3 py-3">{isEn ? 'Type' : 'ছুটির ধরন'}</th>
                      <th className="border-b border-slate-200 px-3 py-3">{isEn ? 'Dates' : 'তারিখ'}</th>
                      <th className="border-b border-slate-200 px-3 py-3 text-center">{isEn ? 'Days' : 'দিন'}</th>
                      <th className="border-b border-slate-200 px-3 py-3">{isEn ? 'Reason' : 'কারণ'}</th>
                      <th className="border-b border-slate-200 px-3 py-3">{isEn ? 'Status' : 'অবস্থা'}</th>
                      <th className="border-b border-slate-200 px-4 py-3 text-right">{isEn ? 'Actions' : 'পদক্ষেপ'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reqPagination.pagedItems.map((req) => {
                      const st = LEAVE_STATUS_LABELS[req.status];
                      return (
                        <tr key={req.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3">
                            <div className="flex flex-col">
                              <ClickableWorkerTrigger
                                employeeId={req.employeeId}
                                label={req.employeeName || req.employeeId}
                                variant="name"
                                onOpenProfile={onOpenEmployeeProfile}
                                language={settings.language}
                              />
                              <span className="font-mono-num text-xs text-slate-500">
                                {req.employeeId}
                                {req.department ? ` · ${req.department}` : ''}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-slate-800">
                            {getLeaveTypeLabel(req.leaveType)}
                          </td>
                          <td className="px-3 py-3 font-mono-num text-xs text-slate-700 whitespace-nowrap">
                            {req.startDate === req.endDate
                              ? req.startDate
                              : `${req.startDate} → ${req.endDate}`}
                            {req.syncedToAttendance && (
                              <div className="text-[11px] font-sans text-teal-700">
                                {isEn ? 'Synced to Attendance' : 'হাজিরায় যুক্ত'}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-center font-mono-num font-semibold text-slate-900">
                            {req.totalDays}
                            {req.isHalfDay && (
                              <div className="text-[11px] font-sans font-normal text-amber-700">
                                {isEn ? 'Half-Day' : 'অর্ধ-দিবস'}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-xs text-slate-600 max-w-[200px] truncate" title={req.reason}>
                            {req.reason || '—'}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-xs">
                            <span className={st.textClass}>{isEn ? st.en : st.bn}</span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {canManage && (
                              <div className="inline-flex items-center gap-1">
                                {req.status === 'pending' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmAction({
                                          id: req.id,
                                          employeeName: req.employeeName || req.employeeId,
                                          action: 'approved',
                                        })
                                      }
                                      title={isEn ? 'Approve & Sync' : 'অনুমোদন করুন'}
                                      aria-label={isEn ? 'Approve & Sync' : 'অনুমোদন করুন'}
                                      className="rounded p-1.5 text-emerald-700 hover:bg-emerald-100"
                                    >
                                      <Check className="h-4 w-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmAction({
                                          id: req.id,
                                          employeeName: req.employeeName || req.employeeId,
                                          action: 'rejected',
                                        })
                                      }
                                      title={isEn ? 'Reject' : 'প্রত্যাখ্যান'}
                                      aria-label={isEn ? 'Reject' : 'প্রত্যাখ্যান'}
                                      className="rounded p-1.5 text-rose-600 hover:bg-rose-100"
                                    >
                                      <XCircle className="h-4 w-4" />
                                    </button>
                                  </>
                                )}
                                {req.status === 'approved' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmAction({
                                        id: req.id,
                                        employeeName: req.employeeName || req.employeeId,
                                        action: 'cancelled',
                                      })
                                    }
                                    title={isEn ? 'Cancel Approved Leave' : 'অনুমোদিত ছুটি বাতিল'}
                                    aria-label={isEn ? 'Cancel Approved Leave' : 'অনুমোদিত ছুটি বাতিল'}
                                    className="rounded p-1.5 text-amber-700 hover:bg-amber-100"
                                  >
                                    <Ban className="h-4 w-4" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmAction({
                                      id: req.id,
                                      employeeName: req.employeeName || req.employeeId,
                                      action: 'delete',
                                    })
                                  }
                                  title={isEn ? 'Delete Record' : 'মুছে ফেলুন'}
                                  aria-label={isEn ? 'Delete Record' : 'মুছে ফেলুন'}
                                  className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile card list */}
              <div className="divide-y divide-slate-200 md:hidden">
                {reqPagination.pagedItems.map((req) => {
                  const st = LEAVE_STATUS_LABELS[req.status];
                  return (
                    <div key={`m-${req.id}`} className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <ClickableWorkerTrigger
                            employeeId={req.employeeId}
                            label={req.employeeName || req.employeeId}
                            variant="name"
                            onOpenProfile={onOpenEmployeeProfile}
                            language={settings.language}
                          />
                          <div className="font-mono-num text-[11px] text-slate-500 truncate">
                            {req.employeeId}
                            {req.department ? ` · ${req.department}` : ''}
                          </div>
                        </div>
                        <span className={`shrink-0 text-xs ${st.textClass}`}>
                          {isEn ? st.en : st.bn}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700">
                        <span className="font-medium text-slate-900">
                          {getLeaveTypeLabel(req.leaveType)}
                        </span>
                        <span className="font-mono-num text-slate-600">
                          {req.startDate === req.endDate
                            ? req.startDate
                            : `${req.startDate} → ${req.endDate}`}
                        </span>
                        <span className="font-mono-num font-semibold text-teal-800">
                          {req.totalDays} {isEn ? 'd' : 'দিন'}
                          {req.isHalfDay ? (isEn ? ' (Half)' : ' (অর্ধ)') : ''}
                        </span>
                      </div>

                      {req.syncedToAttendance && (
                        <div className="text-[11px] text-teal-700">
                          {isEn ? 'Synced to Attendance' : 'হাজিরায় যুক্ত'}
                        </div>
                      )}
                      {req.reason && (
                        <p className="text-xs text-slate-600 break-words">{req.reason}</p>
                      )}

                      {canManage && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          {req.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmAction({
                                    id: req.id,
                                    employeeName: req.employeeName || req.employeeId,
                                    action: 'approved',
                                  })
                                }
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-800"
                              >
                                <Check className="h-3.5 w-3.5" />
                                {isEn ? 'Approve' : 'অনুমোদন'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmAction({
                                    id: req.id,
                                    employeeName: req.employeeName || req.employeeId,
                                    action: 'rejected',
                                  })
                                }
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-medium text-rose-700"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                {isEn ? 'Reject' : 'প্রত্যাখ্যান'}
                              </button>
                            </>
                          )}
                          {req.status === 'approved' && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({
                                  id: req.id,
                                  employeeName: req.employeeName || req.employeeId,
                                  action: 'cancelled',
                                })
                              }
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 text-xs font-medium text-amber-800"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              {isEn ? 'Cancel' : 'বাতিল'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({
                                id: req.id,
                                employeeName: req.employeeName || req.employeeId,
                                action: 'delete',
                              })
                            }
                            aria-label={isEn ? 'Delete Record' : 'মুছে ফেলুন'}
                            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-600 ml-auto"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="border-t border-slate-200 px-3 py-2 sm:px-4">
                <TablePagination
                  page={reqPagination.page}
                  pageSize={reqPagination.pageSize}
                  totalItems={reqPagination.totalItems}
                  totalPages={reqPagination.totalPages}
                  startIndex={reqPagination.startIndex}
                  endIndex={reqPagination.endIndex}
                  onPageChange={reqPagination.setPage}
                  onPageSizeChange={reqPagination.setPageSize}
                  isEn={isEn}
                />
              </div>
            </>
          )}
        </div>
      ) : subTab === 'balances' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="border-b border-slate-200 px-4 py-3">{isEn ? 'Employee' : 'কর্মী'}</th>
                  <th className="border-b border-slate-200 px-3 py-3 text-center">
                    {isEn ? `Annual (${quota.annualQuota})` : `বার্ষিক (${quota.annualQuota})`}
                  </th>
                  <th className="border-b border-slate-200 px-3 py-3 text-center">
                    {isEn ? `Casual (${quota.casualQuota})` : `নৈমিত্তিক (${quota.casualQuota})`}
                  </th>
                  <th className="border-b border-slate-200 px-3 py-3 text-center">
                    {isEn ? `Sick (${quota.sickQuota})` : `অসুস্থতা (${quota.sickQuota})`}
                  </th>
                  <th className="border-b border-slate-200 px-3 py-3 text-left">
                    {isEn ? 'Custom / Comp-Off' : 'কাস্টম / বদলি ছুটি'}
                  </th>
                  <th className="border-b border-slate-200 px-3 py-3 text-center">
                    {isEn ? 'Unpaid Used' : 'বিনা বেতন'}
                  </th>
                  <th className="border-b border-slate-200 px-4 py-3 text-center">
                    {isEn ? 'Pending' : 'অপেক্ষমাণ'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {balPagination.pagedItems.map((b) => (
                  <tr key={b.employeeId} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <ClickableWorkerTrigger
                        employeeId={b.employeeId}
                        label={b.employeeName}
                        variant="name"
                        onOpenProfile={onOpenEmployeeProfile}
                        language={settings.language}
                      />
                      <div className="font-mono-num text-xs text-slate-500">
                        {b.employeeId} · {b.department}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center font-mono-num">
                      <span className="font-semibold text-teal-800">{b.annualRemaining}</span>
                      <span className="text-xs text-slate-400"> {isEn ? 'left' : 'বাকি'} ({b.annualUsed} {isEn ? 'used' : 'ভোগ'})</span>
                    </td>
                    <td className="px-3 py-3 text-center font-mono-num">
                      <span className="font-semibold text-teal-800">{b.casualRemaining}</span>
                      <span className="text-xs text-slate-400"> {isEn ? 'left' : 'বাকি'} ({b.casualUsed} {isEn ? 'used' : 'ভোগ'})</span>
                    </td>
                    <td className="px-3 py-3 text-center font-mono-num">
                      <span className="font-semibold text-teal-800">{b.sickRemaining}</span>
                      <span className="text-xs text-slate-400"> {isEn ? 'left' : 'বাকি'} ({b.sickUsed} {isEn ? 'used' : 'ভোগ'})</span>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700">
                      {(b.customBalances || []).length === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <div className="space-y-0.5">
                          {(b.customBalances || []).map((cb) => {
                            const net = cb.rawRemaining ?? cb.remaining;
                            const isDue = net < 0;
                            return (
                              <div key={cb.code} className="font-mono-num whitespace-nowrap">
                                <span className="font-sans text-slate-600">
                                  {isEn ? cb.nameEn : cb.nameBn || cb.nameEn}:
                                </span>{' '}
                                {isDue ? (
                                  <span className="font-semibold text-rose-700">
                                    {net} {isEn ? 'due' : 'পাওনা'}
                                  </span>
                                ) : (
                                  <span className="font-semibold text-teal-800">{net}</span>
                                )}
                                <span className="text-slate-400">
                                  /{cb.quota}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center font-mono-num text-rose-700">{b.unpaidUsed}</td>
                    <td className="px-4 py-3 text-center font-mono-num text-amber-700">{b.pendingCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile card list */}
          <div className="divide-y divide-slate-200 md:hidden">
            {balPagination.pagedItems.map((b) => (
              <div key={`mb-${b.employeeId}`} className="p-3.5 space-y-2.5">
                <div>
                  <ClickableWorkerTrigger
                    employeeId={b.employeeId}
                    label={b.employeeName}
                    variant="name"
                    onOpenProfile={onOpenEmployeeProfile}
                    language={settings.language}
                  />
                  <div className="font-mono-num text-[11px] text-slate-500">
                    {b.employeeId} · {b.department}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg bg-slate-50 p-2">
                    <div className="text-[11px] text-slate-500">{isEn ? 'Annual' : 'বার্ষিক'}</div>
                    <div className="font-mono-num font-bold text-teal-800">{b.annualRemaining}</div>
                    <div className="font-mono-num text-[11px] text-slate-400">
                      {b.annualUsed}/{quota.annualQuota}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2">
                    <div className="text-[11px] text-slate-500">{isEn ? 'Casual' : 'নৈমিত্তিক'}</div>
                    <div className="font-mono-num font-bold text-teal-800">{b.casualRemaining}</div>
                    <div className="font-mono-num text-[11px] text-slate-400">
                      {b.casualUsed}/{quota.casualQuota}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2">
                    <div className="text-[11px] text-slate-500">{isEn ? 'Sick' : 'অসুস্থতা'}</div>
                    <div className="font-mono-num font-bold text-teal-800">{b.sickRemaining}</div>
                    <div className="font-mono-num text-[11px] text-slate-400">
                      {b.sickUsed}/{quota.sickQuota}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    {isEn ? 'Unpaid:' : 'বিনা বেতন:'}{' '}
                    <strong className="font-mono-num text-rose-700">{b.unpaidUsed}</strong>
                  </span>
                  <span>
                    {isEn ? 'Pending:' : 'অপেক্ষমাণ:'}{' '}
                    <strong className="font-mono-num text-amber-700">{b.pendingCount}</strong>
                  </span>
                </div>
                {(b.customBalances || []).length > 0 && (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600">
                    {(b.customBalances || []).map((cb) => {
                      const net = cb.rawRemaining ?? cb.remaining;
                      const isDue = net < 0;
                      return (
                        <span key={cb.code} className="font-mono-num">
                          <span className="font-sans">{isEn ? cb.nameEn : cb.nameBn || cb.nameEn}:</span>{' '}
                          {isDue ? (
                            <strong className="text-rose-700">
                              {net} {isEn ? 'due' : 'পাওনা'}
                            </strong>
                          ) : (
                            <strong className="text-teal-800">{net}</strong>
                          )}
                          /{cb.quota}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="border-t border-slate-200 px-3 py-2 sm:px-4">
            <TablePagination
              page={balPagination.page}
              pageSize={balPagination.pageSize}
              totalItems={balPagination.totalItems}
              totalPages={balPagination.totalPages}
              startIndex={balPagination.startIndex}
              endIndex={balPagination.endIndex}
              onPageChange={balPagination.setPage}
              onPageSizeChange={balPagination.setPageSize}
              isEn={isEn}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {canManage && (
            <form
              onSubmit={handleAddCredit}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-4"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {isEn
                      ? 'Bulk & Customized Comp-Off Credit / Deduction Adjustment'
                      : 'বাল্ক ও কাস্টমাইজড বদলি / পাওনা ছুটি জমা ও কর্তন'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isEn
                      ? `Filter employees above, select one or multiple workers, customize days per employee if needed, and apply to ${selectedYear} balances.`
                      : `উপরের ফিল্টার দিয়ে ডিপার্টমেন্ট, শিফট বা লাইন অনুযায়ী কর্মী বাছুন, এক বা একাধিক জন নির্বাচন করুন এবং প্রয়োজনে আলাদা দিন বসিয়ে ${selectedYear} সালের ব্যালেন্সে জমা বা কর্তন করুন।`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {(() => {
                    const visibleSet = new Set(filteredCreditEmployees.map((e) => e.employeeId));
                    const visibleSelectedCount = selectedCreditEmpIds.filter((id) =>
                      visibleSet.has(id)
                    ).length;
                    const hiddenSelectedCount = selectedCreditEmpIds.length - visibleSelectedCount;
                    return (
                      <>
                        <span className="rounded-md bg-slate-100 px-2.5 py-1 font-mono-num font-semibold text-slate-800">
                          {isEn
                            ? `Selected: ${selectedCreditEmpIds.length}`
                            : `নির্বাচিত: ${selectedCreditEmpIds.length} জন`}
                          {hiddenSelectedCount > 0 && (
                            <span className="ml-1 font-normal text-amber-700">
                              ({isEn
                                ? `${visibleSelectedCount} in filter`
                                : `ফিল্টারে ${visibleSelectedCount} জন`})
                            </span>
                          )}
                        </span>
                        {hiddenSelectedCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedCreditEmpIds((prev) =>
                                prev.filter((id) => visibleSet.has(id))
                              )
                            }
                            className="font-semibold text-teal-700 hover:underline"
                          >
                            {isEn ? 'Keep filtered only' : 'শুধু ফিল্টারকৃতরা রাখুন'}
                          </button>
                        )}
                        {selectedCreditEmpIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCreditEmpIds([]);
                              setCustomDaysByEmp({});
                            }}
                            className="font-semibold text-rose-600 hover:underline"
                          >
                            {isEn ? 'Clear Selection' : 'নির্বাচন মুছুন'}
                          </button>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* Bulk Settings Row */}
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2 lg:grid-cols-12 items-end">
                <div className="lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Leave Type' : 'ছুটির ধরন'}
                  </label>
                  <select
                    value={creditForm.leaveTypeCode}
                    onChange={(e) => setCreditForm({...creditForm, leaveTypeCode: e.target.value})}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800"
                  >
                    {effectiveLeaveTypes
                      .filter((lt) => lt.isActive && lt.code !== 'unpaid')
                      .map((lt) => (
                        <option key={lt.code} value={lt.code}>
                          {isEn ? lt.nameEn : lt.nameBn || lt.nameEn}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Action' : 'কার্যক্রম'}
                  </label>
                  <div className="grid grid-cols-2 rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setCreditForm({...creditForm, mode: 'add'})}
                      className={`rounded-md px-2 py-1.5 font-semibold transition-colors whitespace-nowrap ${
                        creditForm.mode === 'add'
                          ? 'bg-teal-700 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {isEn ? '+ Credit' : '+ জমা'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreditForm({...creditForm, mode: 'deduct'})}
                      className={`rounded-md px-2 py-1.5 font-semibold transition-colors whitespace-nowrap ${
                        creditForm.mode === 'deduct'
                          ? 'bg-rose-700 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {isEn ? '- Deduct' : '- কর্তন'}
                    </button>
                  </div>
                </div>
                <div className="lg:col-span-2">
                  <div className="mb-1 flex items-center justify-between gap-1">
                    <label className="block text-[11px] font-semibold text-slate-600">
                      {isEn ? 'Default Days' : 'ডিফল্ট দিন'}
                    </label>
                    {Object.keys(customDaysByEmp).length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCustomDaysByEmp({})}
                        className="shrink-0 text-[11px] font-semibold text-teal-700 hover:underline"
                        title={isEn ? 'Reset custom per-worker days' : 'কাস্টম দিন রিসেট করুন'}
                      >
                        {isEn ? 'Reset' : 'রিসেট'}
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    min="0.5"
                    max="365"
                    step="0.5"
                    value={creditForm.days}
                    onChange={(e) => setCreditForm({...creditForm, days: e.target.value})}
                    placeholder={isEn ? 'Days' : 'দিন'}
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Reason / Reference' : 'কারণ / তথ্য'}
                  </label>
                  <input
                    type="text"
                    value={creditForm.reason}
                    onChange={(e) => setCreditForm({...creditForm, reason: e.target.value})}
                    placeholder={
                      creditForm.mode === 'deduct'
                        ? isEn
                          ? 'e.g., Advance leave adjustment'
                          : 'যেমন অগ্রিম ছুটি কর্তন'
                        : isEn
                          ? 'e.g., Holiday / Off-day duty'
                          : 'যেমন সরকারি/সাপ্তাহিক ছুটির ডিউটি'
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-2">
                  <button
                    type="submit"
                    disabled={busy || selectedCreditEmpIds.length === 0}
                    className={`inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap ${
                      creditForm.mode === 'deduct'
                        ? 'bg-rose-700 hover:bg-rose-800'
                        : 'bg-teal-700 hover:bg-teal-800'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    {creditForm.mode === 'deduct'
                      ? isEn
                        ? `Deduct (${selectedCreditEmpIds.length})`
                        : `কর্তন (${selectedCreditEmpIds.length})`
                      : isEn
                        ? `Apply (${selectedCreditEmpIds.length})`
                        : `জমা (${selectedCreditEmpIds.length})`}
                  </button>
                </div>
              </div>

              {/* Selectable & Customizable Multi-Employee List */}
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={
                        filteredCreditEmployees.length > 0 &&
                        filteredCreditEmployees.every((e) =>
                          selectedCreditEmpIds.includes(e.employeeId)
                        )
                      }
                      onChange={toggleSelectAllFilteredCredits}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700"
                    />
                    <span>
                      {isEn
                        ? `Select all ${filteredCreditEmployees.length} filtered employee(s)`
                        : `ফিল্টারকৃত ${filteredCreditEmployees.length} জন কর্মীর সবাইকে নির্বাচন করুন`}
                    </span>
                  </label>
                  <span className="text-[11px] text-slate-500">
                    {isEn
                      ? 'Tip: Leave custom days blank to use the default days above.'
                      : 'টিপস: নির্দিষ্ট কারও আলাদা দিন দিতে চাইলে তার ঘরের "কাস্টম দিন" লিখুন, নইলে উপরের ডিফল্ট দিন বসবে।'}
                  </span>
                </div>

                {filteredCreditEmployees.length === 0 ? (
                  <FilteredEmptyState
                    hasActiveFilters={hasWorkerFiltersActive}
                    onReset={() => setWorkerFilters(createDefaultWorkerFilters())}
                    language={settings.language}
                  />
                ) : (
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {filteredCreditEmployees.map((emp) => {
                      const checked = selectedCreditEmpIds.includes(emp.employeeId);
                      const empBal = balanceByEmp.get(emp.employeeId);
                      const targetType = creditForm.leaveTypeCode || 'comp_off';
                      let netCurrent = 0;
                      if (empBal) {
                        if (targetType === 'annual') netCurrent = empBal.annualRemaining;
                        else if (targetType === 'casual') netCurrent = empBal.casualRemaining;
                        else if (targetType === 'sick') netCurrent = empBal.sickRemaining;
                        else {
                          const cb = empBal.customBalances?.find((c) => c.code === targetType);
                          netCurrent = cb ? (cb.rawRemaining ?? cb.remaining) : 0;
                        }
                      }
                      const customVal = customDaysByEmp[emp.employeeId] ?? '';
                      return (
                        <div
                          key={emp.employeeId}
                          onClick={() => toggleCreditEmpSelection(emp.employeeId)}
                          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer transition-colors hover:bg-slate-50 ${
                            checked ? 'bg-teal-50/50' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCreditEmpSelection(emp.employeeId)}
                              onClick={(e) => e.stopPropagation()}
                              className="h-4 w-4 rounded border-slate-300 text-teal-700 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono-num font-semibold text-slate-900">
                                  {emp.employeeId}
                                </span>
                                <span className="font-medium text-slate-800 truncate">{emp.name}</span>
                                <span
                                  className={`font-mono-num text-[11px] font-semibold ${
                                    netCurrent < 0
                                      ? 'text-rose-700'
                                      : netCurrent > 0
                                        ? 'text-teal-700'
                                        : 'text-slate-400'
                                  }`}
                                >
                                  {netCurrent < 0
                                    ? `(${netCurrent} ${isEn ? 'due' : 'পাওনা'})`
                                    : netCurrent > 0
                                      ? `(+${netCurrent})`
                                      : '(0)'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {emp.department}
                                {emp.section ? ` · ${emp.section}` : ''}
                                {emp.designation ? ` · ${emp.designation}` : ''}
                              </div>
                            </div>
                          </div>

                          <div
                            className="flex items-center gap-1.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span className="text-[11px] text-slate-500">
                              {creditForm.mode === 'deduct' ? '-' : '+'}
                            </span>
                            <input
                              type="number"
                              min="0.5"
                              max="365"
                              step="0.5"
                              value={customVal}
                              placeholder={creditForm.days || '1'}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCustomDaysByEmp((prev) => ({...prev, [emp.employeeId]: val}));
                                if (val.trim() !== '' && !selectedCreditEmpIds.includes(emp.employeeId)) {
                                  setSelectedCreditEmpIds((prev) => [...prev, emp.employeeId]);
                                }
                              }}
                              aria-label={isEn ? `Custom days for ${emp.employeeId}` : `${emp.employeeId} কাস্টম দিন`}
                              className="font-mono-num w-20 rounded border border-slate-200 bg-white px-2 py-1 text-right text-xs focus:border-teal-600 focus:outline-none"
                            />
                            <span className="text-[11px] text-slate-500">{isEn ? 'd' : 'দিন'}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </form>
          )}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs">
              <span className="font-semibold text-slate-800">
                {isEn ? `Adjustment History (${filteredCredits.length})` : `বদলি / পাওনা ছুটি সমন্বয়ের ইতিহাস (${filteredCredits.length})`}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="border-b border-slate-200 px-4 py-2.5 text-left font-semibold">{isEn ? 'Employee' : 'কর্মী'}</th>
                    <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Leave Type' : 'ছুটির ধরন'}</th>
                    <th className="border-b border-slate-200 px-3 py-2.5 text-center font-semibold">{isEn ? 'Days' : 'দিন'}</th>
                    <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Reason' : 'কারণ'}</th>
                    <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Granted By' : 'প্রদানকারী'}</th>
                    {canManage && <th className="border-b border-slate-200 px-4 py-2.5 text-right font-semibold">{isEn ? 'Action' : 'অ্যাকশন'}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {creditPagination.pagedItems.length === 0 ? (
                    <tr>
                      <td colSpan={canManage ? 6 : 5} className="px-4 py-8 text-center text-slate-500">
                        {isEn ? `No leave credits found for ${selectedYear}.` : `${selectedYear} সালে কোনো বদলি ছুটি ক্রেডিট পাওয়া যায়নি।`}
                      </td>
                    </tr>
                  ) : (
                    creditPagination.pagedItems.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900">{c.employeeName || c.employeeId}</div>
                          <div className="font-mono-num text-[11px] text-slate-500">{c.employeeId}</div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-800">{getLeaveTypeLabel(c.leaveTypeCode)}</td>
                        <td
                          className={`px-3 py-2.5 text-center font-mono-num font-semibold ${
                            c.days < 0 ? 'text-rose-700' : 'text-teal-800'
                          }`}
                        >
                          {c.days > 0 ? `+${c.days}` : c.days}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          <div>{c.reason || '—'}</div>
                          {c.sourceRef?.startsWith('att:') && (
                            <div className="mt-0.5 text-[11px] font-medium text-cyan-800">
                              {isEn ? 'Linked from Attendance' : 'হাজিরা থেকে স্বয়ংক্রিয়ভাবে যুক্ত'}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-slate-500">{c.grantedBy || '—'}</td>
                        {canManage && (
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({
                                  id: c.id,
                                  employeeName: `${c.employeeName || c.employeeId} (${c.days > 0 ? `+${c.days}` : c.days}d)`,
                                  action: 'delete_credit',
                                })
                              }
                              className="rounded p-1 text-rose-600 hover:bg-rose-50"
                              title={isEn ? 'Delete credit' : 'মুছুন'}
                              aria-label={isEn ? 'Delete credit' : 'মুছুন'}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="border-t border-slate-200 px-3 py-2 sm:px-4">
              <TablePagination
                page={creditPagination.page}
                pageSize={creditPagination.pageSize}
                totalItems={creditPagination.totalItems}
                totalPages={creditPagination.totalPages}
                startIndex={creditPagination.startIndex}
                endIndex={creditPagination.endIndex}
                onPageChange={creditPagination.setPage}
                onPageSizeChange={creditPagination.setPageSize}
                isEn={isEn}
              />
            </div>
          </div>
        </div>
      )}
      <CreateLeaveModal
        open={createOpen}
        isEn={isEn}
        language={settings.language}
        busy={busy}
        activeEmployees={activeEmployees}
        effectiveLeaveTypes={effectiveLeaveTypes}
        formEmpId={formEmpId}
        setFormEmpId={setFormEmpId}
        formType={formType}
        setFormType={setFormType}
        formStartDate={formStartDate}
        setFormStartDate={setFormStartDate}
        formEndDate={formEndDate}
        setFormEndDate={setFormEndDate}
        formHalfDay={formHalfDay}
        setFormHalfDay={setFormHalfDay}
        formExcludeHolidays={formExcludeHolidays}
        setFormExcludeHolidays={setFormExcludeHolidays}
        daysPreview={daysPreview}
        previewLoading={previewLoading}
        selectedFormIsPaid={selectedFormIsPaid}
        selectedBalance={selectedBalance}
        formDaysCount={formDaysCount}
        formReason={formReason}
        setFormReason={setFormReason}
        formAutoApprove={formAutoApprove}
        setFormAutoApprove={setFormAutoApprove}
        formSyncAttendance={formSyncAttendance}
        setFormSyncAttendance={setFormSyncAttendance}
        formError={formError}
        onSubmit={handleCreateLeave}
        onClose={() => setCreateOpen(false)}
      />

      <LeaveQuotaModal
        open={quotaOpen}
        isEn={isEn}
        selectedYear={selectedYear}
        busy={busy}
        qAnnual={qAnnual}
        setQAnnual={setQAnnual}
        qCasual={qCasual}
        setQCasual={setQCasual}
        qSick={qSick}
        setQSick={setQSick}
        quotaError={quotaError}
        onSubmit={handleSaveQuota}
        onClose={() => setQuotaOpen(false)}
      />

      <LeaveTypesModal
        open={typesOpen}
        isEn={isEn}
        busy={busy}
        effectiveLeaveTypes={effectiveLeaveTypes}
        typeEditingId={typeEditingId}
        setTypeEditingId={setTypeEditingId}
        typeForm={typeForm}
        setTypeForm={setTypeForm}
        typeError={typeError}
        onSubmit={handleSaveLeaveType}
        onDeleteRequest={(id, name) => setConfirmAction({action: 'delete_leave_type', id, employeeName: name})}
        onClose={() => setTypesOpen(false)}
      />

      {/* Confirm Status / Delete */}
      <ConfirmDialog
        open={Boolean(confirmAction)}
        language={settings.language}
        danger={confirmAction?.action !== 'approved'}
        loading={busy}
        title={
          confirmAction?.action === 'approved'
            ? isEn
              ? 'Approve Leave Request'
              : 'ছুটি অনুমোদন করুন'
            : confirmAction?.action === 'delete'
              ? isEn
                ? 'Delete Leave Record'
                : 'ছুটির রেকর্ড মুছুন'
              : confirmAction?.action === 'delete_credit'
                ? isEn
                  ? 'Delete Leave Credit'
                  : 'বদলি ছুটি ক্রেডিট মুছুন'
                : confirmAction?.action === 'delete_leave_type'
                  ? isEn
                    ? 'Delete Custom Leave Type'
                    : 'কাস্টম ছুটির ধরন মুছুন'
                  : isEn
                    ? 'Update Leave Status'
                    : 'ছুটির অবস্থা পরিবর্তন করুন'
        }
        message={
          confirmAction
            ? confirmAction.action === 'approved'
              ? isEn
                ? `Approve leave for ${confirmAction.employeeName} and sync dates to Attendance?`
                : `${confirmAction.employeeName}-এর ছুটি অনুমোদন করে হাজিরায় আপডেট করবেন?`
              : confirmAction.action === 'delete'
                ? isEn
                  ? `Delete leave record for ${confirmAction.employeeName}? Any synced attendance marks on unlocked months will be reverted.`
                  : `${confirmAction.employeeName}-এর এই ছুটির রেকর্ডটি মুছে ফেলবেন?`
                : confirmAction.action === 'delete_credit'
                  ? isEn
                    ? `Delete leave credit for ${confirmAction.employeeName}?`
                    : `${confirmAction.employeeName}-এর বদলি ছুটি ক্রেডিট মুছে ফেলবেন?`
                  : confirmAction.action === 'delete_leave_type'
                    ? isEn
                      ? `Delete leave type "${confirmAction.employeeName}"?`
                      : `"${confirmAction.employeeName}" ছুটির ধরনটি মুছে ফেলবেন?`
                    : isEn
                      ? `Mark leave for ${confirmAction.employeeName} as ${confirmAction.action}? Synced attendance days on unlocked months will be reverted.`
                      : `${confirmAction.employeeName}-এর ছুটিটি '${LEAVE_STATUS_LABELS[confirmAction.action as LeaveStatus].bn}' করবেন?`
            : ''
        }
        onConfirm={handleConfirmAction}
        onCancel={() => setConfirmAction(null)}
      />

      <LeaveCarryForwardModal
        open={carryOpen}
        isEn={isEn}
        selectedYear={selectedYear}
        busy={busy}
        carrySourceYear={carrySourceYear}
        setCarrySourceYear={setCarrySourceYear}
        carryCap={carryCap}
        setCarryCap={setCarryCap}
        carryLoading={carryLoading}
        carryError={carryError}
        carryPreview={carryPreview}
        onLoadPreview={loadCarryForwardPreview}
        onExecute={handleExecuteCarryForward}
        onClose={() => setCarryOpen(false)}
      />
    </div>
  );
}
