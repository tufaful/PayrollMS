import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {Plus, Search, Trash2, CheckCircle2, RefreshCw, Edit3, X} from 'lucide-react';
import {formatBDT, getCurrencySymbol} from '../shared/formatters';
import {
  getMonthKey,
  round2,
  type AppSettings,
  type Employee,
  type EmployeeRecurringItem,
  type MonthConfig,
  type PfLedgerEntry,
  type RecurringCalcMode,
  type RecurringItemType,
  type SalaryArrear,
} from '../shared/payrollEngine';
import {apiFetch} from '../utils/authClient';
import ConfirmDialog from './ConfirmDialog';
import SearchableWorkerSelect from './SearchableWorkerSelect';

export type CompliancePanelTab = 'recurring' | 'arrears' | 'pf-ledger';

interface PayrollCompliancePanelProps {
  activeTab: CompliancePanelTab;
  settings: AppSettings;
  monthConfig: MonthConfig;
  employees: Employee[];
  recurringItems: EmployeeRecurringItem[];
  salaryArrears: SalaryArrear[];
  pfLedger: PfLedgerEntry[];
  canManage: boolean;
  onRefresh: () => Promise<void>;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

export default function PayrollCompliancePanel({
  activeTab,
  settings,
  monthConfig,
  employees,
  recurringItems,
  salaryArrears,
  pfLedger,
  canManage,
  onRefresh,
  onOpenEmployeeProfile,
}: PayrollCompliancePanelProps) {
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency);
  const currentMonthKey = getMonthKey(monthConfig.year, monthConfig.month);
  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'Active'),
    [employees]
  );

  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{
    type: 'recurring' | 'arrear' | 'pf';
    id: number;
    label: string;
  } | null>(null);

  // Recurring Item form
  const [recEditingId, setRecEditingId] = useState<number | null>(null);
  const [recForm, setRecForm] = useState({
    employeeId: activeEmployees[0]?.employeeId || '',
    itemType: 'allowance' as RecurringItemType,
    name: '',
    calcMode: 'fixed' as RecurringCalcMode,
    amount: '',
    startMonthKey: currentMonthKey,
    endMonthKey: '',
    isActive: true,
    note: '',
  });

  // Arrear form
  const [arrForm, setArrForm] = useState({
    employeeId: activeEmployees[0]?.employeeId || '',
    fromDate: `${currentMonthKey}-01`,
    toDate: `${currentMonthKey}-01`,
    monthsCount: '1',
    monthlyDiff: '',
    amount: '',
    targetMonthKey: currentMonthKey,
    note: '',
  });

  // PF Manual Entry form
  const [pfForm, setPfForm] = useState({
    employeeId: activeEmployees[0]?.employeeId || '',
    monthKey: currentMonthKey,
    employeeShare: '',
    employerShare: '',
    note: '',
  });

  useEffect(() => {
    setRecForm((prev) => (recEditingId ? prev : {...prev, startMonthKey: currentMonthKey}));
    setArrForm((prev) => ({
      ...prev,
      fromDate: `${currentMonthKey}-01`,
      toDate: `${currentMonthKey}-01`,
      targetMonthKey: currentMonthKey,
    }));
    setPfForm((prev) => ({...prev, monthKey: currentMonthKey}));
  }, [currentMonthKey, recEditingId]);

  const q = search.trim().toLowerCase();

  const filteredRecurring = useMemo(() => {
    return recurringItems.filter((item) => {
      if (!q) return true;
      return (
        item.employeeId.toLowerCase().includes(q) ||
        (item.employeeName || '').toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q)
      );
    });
  }, [recurringItems, q]);

  const filteredArrears = useMemo(() => {
    return salaryArrears.filter((a) => {
      if (!q) return true;
      return (
        a.employeeId.toLowerCase().includes(q) ||
        (a.employeeName || '').toLowerCase().includes(q) ||
        (a.note || '').toLowerCase().includes(q)
      );
    });
  }, [salaryArrears, q]);

  const filteredPf = useMemo(() => {
    return pfLedger.filter((p) => {
      if (!q) return true;
      return (
        p.employeeId.toLowerCase().includes(q) ||
        (p.employeeName || '').toLowerCase().includes(q) ||
        p.monthKey.toLowerCase().includes(q) ||
        (p.note || '').toLowerCase().includes(q)
      );
    });
  }, [pfLedger, q]);

  const pfSummary = useMemo(() => {
    const byEmp = new Map<
      string,
      {employeeId: string; name: string; department: string; empShare: number; erShare: number}
    >();
    let totalEmp = 0;
    let totalEr = 0;
    for (const row of filteredPf) {
      totalEmp = round2(totalEmp + row.employeeShare);
      totalEr = round2(totalEr + row.employerShare);
      const cur = byEmp.get(row.employeeId) || {
        employeeId: row.employeeId,
        name: row.employeeName || row.employeeId,
        department: row.department || '',
        empShare: 0,
        erShare: 0,
      };
      cur.empShare = round2(cur.empShare + row.employeeShare);
      cur.erShare = round2(cur.erShare + row.employerShare);
      byEmp.set(row.employeeId, cur);
    }
    return {
      totalEmp,
      totalEr,
      grandTotal: round2(totalEmp + totalEr),
      employees: Array.from(byEmp.values()),
    };
  }, [filteredPf]);

  const resetMessages = () => {
    setMsg('');
    setErr('');
  };

  const handleSaveRecurring = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!recForm.employeeId || !recForm.name.trim()) {
      setErr(isEn ? 'Select an employee and enter item name.' : 'কর্মী ও আইটেমের নাম দিন।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/recurring-items', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          id: recEditingId || undefined,
          employeeId: recForm.employeeId,
          itemType: recForm.itemType,
          name: recForm.name.trim(),
          calcMode: recForm.calcMode,
          amount: Number(recForm.amount) || 0,
          startMonthKey: recForm.startMonthKey,
          endMonthKey: recForm.endMonthKey.trim() || null,
          isActive: recForm.isActive,
          note: recForm.note.trim(),
        }),
      });
      const json = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(json.error || (isEn ? 'Failed to save item.' : 'সংরক্ষণ করা যায়নি।'));
        return;
      }
      setMsg(
        isEn
          ? 'Recurring item saved. Payroll automatically includes it during active months.'
          : 'স্থায়ী ভাতা/কর্তন সংরক্ষিত হয়েছে। সক্রিয় মাসে স্বয়ংক্রিয়ভাবে বেতনে যুক্ত হবে।'
      );
      setRecEditingId(null);
      setRecForm((prev) => ({...prev, name: '', amount: '', endMonthKey: '', note: '', isActive: true}));
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while saving item.' : 'নেটওয়ার্ক ত্রুটি: সংরক্ষণ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleEditRecurring = (item: EmployeeRecurringItem) => {
    resetMessages();
    setRecEditingId(item.id);
    setRecForm({
      employeeId: item.employeeId,
      itemType: item.itemType,
      name: item.name,
      calcMode: item.calcMode,
      amount: String(item.amount),
      startMonthKey: item.startMonthKey,
      endMonthKey: item.endMonthKey || '',
      isActive: item.isActive,
      note: item.note || '',
    });
  };

  const handleDeleteRecurring = async (id: number) => {
    resetMessages();
    setBusy(true);
    try {
      const res = await apiFetch(`/api/recurring-items/${id}`, {method: 'DELETE'});
      if (!res.ok) {
        const json = (await res.json()) as {error?: string};
        setErr(json.error || (isEn ? 'Failed to delete item.' : 'মুছে ফেলা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'Recurring item deleted.' : 'স্থায়ী আইটেম মুছে ফেলা হয়েছে।');
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while deleting item.' : 'নেটওয়ার্ক ত্রুটি: মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveArrear = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!arrForm.employeeId || (Number(arrForm.amount) || 0) <= 0) {
      setErr(isEn ? 'Select an employee and enter a valid amount.' : 'কর্মী ও সঠিক পরিমাণ দিন।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/arrears', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId: arrForm.employeeId,
          fromDate: arrForm.fromDate,
          toDate: arrForm.toDate,
          monthsCount: Number(arrForm.monthsCount) || 1,
          monthlyDiff: Number(arrForm.monthlyDiff) || 0,
          amount: Number(arrForm.amount) || 0,
          targetMonthKey: arrForm.targetMonthKey,
          note: arrForm.note.trim(),
        }),
      });
      const json = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(json.error || (isEn ? 'Failed to create arrear.' : 'এরিয়া যোগ করা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'Salary arrear queued for payroll.' : 'বেতনের এরিয়া সফলভাবে যোগ হয়েছে।');
      setArrForm((prev) => ({...prev, amount: '', monthlyDiff: '', note: ''}));
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while saving arrear.' : 'নেটওয়ার্ক ত্রুটি: এরিয়া যোগ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteArrear = async (id: number) => {
    resetMessages();
    setBusy(true);
    try {
      const res = await apiFetch(`/api/arrears/${id}`, {method: 'DELETE'});
      if (!res.ok) {
        const json = (await res.json()) as {error?: string};
        setErr(json.error || (isEn ? 'Failed to delete arrear.' : 'মুছে ফেলা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'Arrear deleted.' : 'এরিয়া মুছে ফেলা হয়েছে।');
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while deleting arrear.' : 'নেটওয়ার্ক ত্রুটি: মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyMonthPf = async () => {
    resetMessages();
    setBusy(true);
    try {
      const res = await apiFetch('/api/pf-ledger/apply-month', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({monthKey: currentMonthKey}),
      });
      const json = (await res.json()) as {
        error?: string;
        postedCount?: number;
        totalEmployeeShare?: number;
        totalEmployerShare?: number;
      };
      if (!res.ok) {
        setErr(json.error || (isEn ? 'Failed to post PF.' : 'PF পোস্ট করা যায়নি।'));
        return;
      }
      setMsg(
        isEn
          ? `Posted PF for ${json.postedCount || 0} employee(s) in ${currentMonthKey}.`
          : `${currentMonthKey} মাসের জন্য ${json.postedCount || 0} জন কর্মীর PF লেজারে জমা হয়েছে।`
      );
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while posting PF.' : 'নেটওয়ার্ক ত্রুটি: PF পোস্ট করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleAddPfEntry = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!pfForm.employeeId) {
      setErr(isEn ? 'Select an employee.' : 'একজন কর্মী নির্বাচন করুন।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/pf-ledger', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId: pfForm.employeeId,
          monthKey: pfForm.monthKey,
          employeeShare: Number(pfForm.employeeShare) || 0,
          employerShare: Number(pfForm.employerShare) || 0,
          note: pfForm.note.trim(),
        }),
      });
      const json = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(json.error || (isEn ? 'Failed to save PF entry.' : 'PF এন্ট্রি সংরক্ষণ হয়নি।'));
        return;
      }
      setMsg(isEn ? 'Manual PF entry recorded.' : 'ম্যানুয়াল PF এন্ট্রি সংরক্ষিত হয়েছে।');
      setPfForm((prev) => ({...prev, employeeShare: '', employerShare: '', note: ''}));
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while saving PF entry.' : 'নেটওয়ার্ক ত্রুটি: PF এন্ট্রি সংরক্ষণ হয়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePf = async (id: number) => {
    resetMessages();
    setBusy(true);
    try {
      const res = await apiFetch(`/api/pf-ledger/${id}`, {method: 'DELETE'});
      if (!res.ok) {
        const json = (await res.json()) as {error?: string};
        setErr(json.error || (isEn ? 'Failed to delete entry.' : 'এন্ট্রি মুছে ফেলা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'PF ledger entry deleted.' : 'PF এন্ট্রি মুছে ফেলা হয়েছে।');
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while deleting PF entry.' : 'নেটওয়ার্ক ত্রুটি: এন্ট্রি মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setConfirmDelete(null);
    if (target.type === 'recurring') {
      await handleDeleteRecurring(target.id);
    } else if (target.type === 'arrear') {
      await handleDeleteArrear(target.id);
    } else {
      await handleDeletePf(target.id);
    }
  };

  return (
    <div className="space-y-4">
      {msg && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
          {err}
        </div>
      )}

      {/* Search Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isEn ? 'Search employee ID, name, or note...' : 'কর্মী আইডি, নাম বা নোট খুঁজুন...'}
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm focus:border-teal-600 focus:outline-none"
          />
        </div>
        {activeTab === 'pf-ledger' && canManage && (
          <button
            type="button"
            disabled={busy || !settings.pfConfig?.enabled}
            onClick={handleApplyMonthPf}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            title={
              !settings.pfConfig?.enabled
                ? isEn
                  ? 'Enable PF in Settings first'
                  : 'প্রথমে সেটিংস থেকে PF চালু করুন'
                : undefined
            }
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {isEn
              ? `Post PF for ${currentMonthKey}`
              : `${currentMonthKey} মাসের PF পোস্ট করুন`}
          </button>
        )}
      </div>

      {/* RECURRING ITEMS TAB */}
      {activeTab === 'recurring' && (
        <div className="space-y-4">
          {canManage && (
            <form
              onSubmit={handleSaveRecurring}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  {recEditingId
                    ? isEn
                      ? 'Edit Recurring Allowance / Deduction'
                      : 'স্থায়ী ভাতা/কর্তন সম্পাদনা'
                    : isEn
                      ? 'Add Recurring Monthly Allowance / Deduction'
                      : 'নতুন স্থায়ী মাসিক ভাতা/কর্তন যোগ করুন'}
                </h3>
                {recEditingId && (
                  <button
                    type="button"
                    onClick={() => {
                      setRecEditingId(null);
                      setRecForm((prev) => ({...prev, name: '', amount: '', endMonthKey: '', note: ''}));
                    }}
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
                  >
                    <X className="h-3.5 w-3.5" />
                    {isEn ? 'Cancel' : 'বাতিল'}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Employee' : 'কর্মী'}
                  </label>
                  <SearchableWorkerSelect
                    employees={activeEmployees}
                    value={recForm.employeeId}
                    onChange={(employeeId) => setRecForm({...recForm, employeeId})}
                    language={isEn ? 'en' : 'bn'}
                    compact
                    placeholder={isEn ? 'Select employee...' : 'কর্মী নির্বাচন করুন...'}
                    ariaLabel={isEn ? 'Employee' : 'কর্মী'}
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Type' : 'ধরন'}
                  </label>
                  <select
                    value={recForm.itemType}
                    onChange={(e) =>
                      setRecForm({
                        ...recForm,
                        itemType: e.target.value === 'deduction' ? 'deduction' : 'allowance',
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="allowance">{isEn ? 'Allowance (+)' : 'ভাতা (+)'}</option>
                    <option value="deduction">{isEn ? 'Deduction (-)' : 'কর্তন (-)'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Item Name (e.g., Tiffin, Mess)' : 'আইটেমের নাম (যেমন টিফিন, মেস)'}
                  </label>
                  <input
                    type="text"
                    value={recForm.name}
                    onChange={(e) => setRecForm({...recForm, name: e.target.value})}
                    placeholder={isEn ? 'Mobile / Mess / Insurance' : 'মোবাইল / মেস / ইনসুরেন্স'}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">
                      {isEn ? 'Mode' : 'পদ্ধতি'}
                    </label>
                    <select
                      value={recForm.calcMode}
                      onChange={(e) =>
                        setRecForm({
                          ...recForm,
                          calcMode: e.target.value === 'percent_basic' ? 'percent_basic' : 'fixed',
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs"
                    >
                      <option value="fixed">{isEn ? `Fixed (${currSym})` : `নির্দিষ্ট (${currSym})`}</option>
                      <option value="percent_basic">{isEn ? '% Basic' : '% বেসিক'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">
                      {recForm.calcMode === 'percent_basic' ? '%' : currSym}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={recForm.amount}
                      onChange={(e) => setRecForm({...recForm, amount: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Start Month' : 'শুরুর মাস'}
                  </label>
                  <input
                    type="month"
                    value={recForm.startMonthKey}
                    onChange={(e) => setRecForm({...recForm, startMonthKey: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'End Month (optional)' : 'শেষের মাস (ঐচ্ছিক)'}
                  </label>
                  <input
                    type="month"
                    value={recForm.endMonthKey}
                    onChange={(e) => setRecForm({...recForm, endMonthKey: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-2 flex items-end gap-2">
                  <input
                    type="text"
                    value={recForm.note}
                    onChange={(e) => setRecForm({...recForm, note: e.target.value})}
                    placeholder={isEn ? 'Optional note' : 'ঐচ্ছিক নোট'}
                    className="flex-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                  <label className="flex items-center gap-1.5 pb-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={recForm.isActive}
                      onChange={(e) => setRecForm({...recForm, isActive: e.target.checked})}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700"
                    />
                    {isEn ? 'Active' : 'সক্রিয়'}
                  </label>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {recEditingId ? (isEn ? 'Update' : 'আপডেট') : isEn ? 'Add Item' : 'যোগ করুন'}
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Employee' : 'কর্মী'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Type' : 'ধরন'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Item' : 'বিবরণ'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Value' : 'পরিমাণ'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Active Period' : 'মেয়াদ'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Status' : 'অবস্থা'}</th>
                  {canManage && <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Actions' : 'অ্যাকশন'}</th>}
                </tr>
              </thead>
              <tbody>
                {filteredRecurring.length === 0 ? (
                  <tr>
                    <td colSpan={canManage ? 7 : 6} className="px-4 py-8 text-center text-slate-500">
                      {isEn
                        ? 'No recurring allowances or deductions configured yet.'
                        : 'এখনও কোনো স্থায়ী ভাতা বা কর্তন যোগ করা হয়নি।'}
                    </td>
                  </tr>
                ) : (
                  filteredRecurring.map((item) => (
                    <tr key={item.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenEmployeeProfile?.(item.employeeId)}
                          className="text-left font-medium text-teal-800 hover:underline"
                        >
                          {item.employeeName || item.employeeId}
                        </button>
                        <div className="font-mono-num text-[11px] text-slate-500">{item.employeeId}</div>
                      </td>
                      <td className="px-3 py-2.5 font-medium">
                        <span className={item.itemType === 'allowance' ? 'text-emerald-700' : 'text-rose-700'}>
                          {item.itemType === 'allowance'
                            ? isEn ? 'Allowance' : 'ভাতা'
                            : isEn ? 'Deduction' : 'কর্তন'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-800">
                        <div className="font-medium">{item.name}</div>
                        {item.note && <div className="text-[11px] text-slate-500">{item.note}</div>}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num font-semibold text-slate-900">
                        {item.calcMode === 'percent_basic'
                          ? `${item.amount}% Basic`
                          : formatBDT(item.amount, settings.currency)}
                      </td>
                      <td className="px-3 py-2.5 font-mono-num text-slate-600">
                        {item.startMonthKey} → {item.endMonthKey || (isEn ? 'Ongoing' : 'চলমান')}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={item.isActive ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                          {item.isActive ? (isEn ? 'Active' : 'সক্রিয়') : isEn ? 'Paused' : 'বন্ধ'}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleEditRecurring(item)}
                              className="rounded p-1 text-slate-600 hover:bg-slate-100"
                              title={isEn ? 'Edit' : 'সম্পাদনা'}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDelete({
                                  type: 'recurring',
                                  id: item.id,
                                  label: `${item.name} (${item.employeeName || item.employeeId})`,
                                })
                              }
                              className="rounded p-1 text-rose-600 hover:bg-rose-50"
                              title={isEn ? 'Delete' : 'মুছুন'}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SALARY ARREARS TAB */}
      {activeTab === 'arrears' && (
        <div className="space-y-4">
          {canManage && (
            <form
              onSubmit={handleSaveArrear}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {isEn ? 'Add Manual Salary Arrear' : 'নতুন বেতনের এরিয়া (Arrear) যোগ করুন'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isEn
                    ? 'Backdated increments automatically generate pending arrears here and post into payroll on month lock.'
                    : 'পেছনের কার্যকর তারিখের ইনক্রিমেন্ট থেকে স্বয়ংক্রিয়ভাবে এরিয়া তৈরি হয় এবং মাস লক করার সময় বেতনে পোস্ট হয়।'}
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'Employee' : 'কর্মী'}</label>
                  <SearchableWorkerSelect
                    employees={activeEmployees}
                    value={arrForm.employeeId}
                    onChange={(employeeId) => setArrForm({...arrForm, employeeId})}
                    language={isEn ? 'en' : 'bn'}
                    compact
                    placeholder={isEn ? 'Select employee...' : 'কর্মী নির্বাচন করুন...'}
                    ariaLabel={isEn ? 'Employee' : 'কর্মী'}
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'Target Payroll Month' : 'বেতনে যোগের মাস'}</label>
                  <input
                    type="month"
                    value={arrForm.targetMonthKey}
                    onChange={(e) => setArrForm({...arrForm, targetMonthKey: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">{isEn ? `Arrear Amount (${currSym})` : `এরিয়া পরিমাণ (${currSym})`}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={arrForm.amount}
                    onChange={(e) => setArrForm({...arrForm, amount: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'From' : 'হতে'}</label>
                    <input
                      type="date"
                      value={arrForm.fromDate}
                      onChange={(e) => setArrForm({...arrForm, fromDate: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-1.5 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'To' : 'পর্যন্ত'}</label>
                    <input
                      type="date"
                      value={arrForm.toDate}
                      onChange={(e) => setArrForm({...arrForm, toDate: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-1.5 py-2 text-xs"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2 lg:col-span-4 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={arrForm.note}
                    onChange={(e) => setArrForm({...arrForm, note: e.target.value})}
                    placeholder={isEn ? 'Reason / note (e.g., Backdated promotion adjustment)' : 'কারণ বা নোট'}
                    className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {isEn ? 'Add Arrear' : 'এরিয়া যোগ করুন'}
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Employee' : 'কর্মী'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Period' : 'সময়কাল'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Target Month' : 'বেতনের মাস'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Amount' : 'পরিমাণ'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Status' : 'অবস্থা'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Note' : 'নোট'}</th>
                  {canManage && <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Action' : 'অ্যাকশন'}</th>}
                </tr>
              </thead>
              <tbody>
                {filteredArrears.length === 0 ? (
                  <tr>
                    <td colSpan={canManage ? 7 : 6} className="px-4 py-8 text-center text-slate-500">
                      {isEn ? 'No salary arrears found.' : 'কোনো এরিয়া রেকর্ড পাওয়া যায়নি।'}
                    </td>
                  </tr>
                ) : (
                  filteredArrears.map((a) => (
                    <tr key={a.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenEmployeeProfile?.(a.employeeId)}
                          className="font-medium text-teal-800 hover:underline"
                        >
                          {a.employeeName || a.employeeId}
                        </button>
                        <div className="font-mono-num text-[11px] text-slate-500">{a.employeeId}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono-num text-slate-600">
                        {a.fromDate} → {a.toDate}
                        <span className="ml-1 text-slate-400">({a.monthsCount}m)</span>
                      </td>
                      <td className="px-3 py-2.5 font-mono-num text-slate-800">{a.targetMonthKey}</td>
                      <td className="px-3 py-2.5 text-right font-mono-num font-semibold text-emerald-700">
                        +{formatBDT(a.amount, settings.currency)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={a.status === 'posted' ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                          {a.status === 'posted' ? (isEn ? 'Posted' : 'পোস্ট হয়েছে') : isEn ? 'Pending' : 'বকেয়া'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{a.note || '—'}</td>
                      {canManage && (
                        <td className="px-3 py-2.5 text-right">
                          {a.status === 'pending' ? (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDelete({
                                  type: 'arrear',
                                  id: a.id,
                                  label: `${a.employeeName || a.employeeId} (${formatBDT(a.amount, settings.currency)})`,
                                })
                              }
                              className="rounded p-1 text-rose-600 hover:bg-rose-50"
                              title={isEn ? 'Delete pending arrear' : 'মুছুন'}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">{isEn ? 'Locked' : 'লকড'}</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PF LEDGER TAB */}
      {activeTab === 'pf-ledger' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">{isEn ? 'Total Employee Share' : 'মোট কর্মীর অংশ'}</div>
              <div className="font-mono-num mt-1 text-lg font-bold text-slate-900">
                {formatBDT(pfSummary.totalEmp, settings.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">{isEn ? 'Total Employer Share' : 'মোট কোম্পানির অংশ'}</div>
              <div className="font-mono-num mt-1 text-lg font-bold text-slate-900">
                {formatBDT(pfSummary.totalEr, settings.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-4">
              <div className="text-xs text-teal-800">{isEn ? 'Combined PF Balance' : 'মোট PF ব্যালেন্স'}</div>
              <div className="font-mono-num mt-1 text-lg font-bold text-teal-900">
                {formatBDT(pfSummary.grandTotal, settings.currency)}
              </div>
            </div>
          </div>

          {canManage && (
            <form
              onSubmit={handleAddPfEntry}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <h3 className="text-sm font-semibold text-slate-900">
                {isEn ? 'Manual PF Adjustment / Opening Balance' : 'ম্যানুয়াল PF এন্ট্রি / ওপেনিং ব্যালেন্স'}
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <SearchableWorkerSelect
                  employees={employees}
                  value={pfForm.employeeId}
                  onChange={(employeeId) => setPfForm({...pfForm, employeeId})}
                  language={isEn ? 'en' : 'bn'}
                  compact
                  placeholder={isEn ? 'Select employee...' : 'কর্মী নির্বাচন করুন...'}
                  ariaLabel={isEn ? 'Employee' : 'কর্মী'}
                />
                <input
                  type="month"
                  value={pfForm.monthKey}
                  onChange={(e) => setPfForm({...pfForm, monthKey: e.target.value})}
                  className="font-mono-num rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  value={pfForm.employeeShare}
                  onChange={(e) => setPfForm({...pfForm, employeeShare: e.target.value})}
                  placeholder={isEn ? `Emp Share (${currSym})` : `কর্মীর অংশ (${currSym})`}
                  className="font-mono-num rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  value={pfForm.employerShare}
                  onChange={(e) => setPfForm({...pfForm, employerShare: e.target.value})}
                  placeholder={isEn ? `Employer Share (${currSym})` : `কোম্পানির অংশ (${currSym})`}
                  className="font-mono-num rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {isEn ? 'Add Entry' : 'এন্ট্রি যোগ করুন'}
                </button>
              </div>
              <input
                type="text"
                value={pfForm.note}
                onChange={(e) => setPfForm({...pfForm, note: e.target.value})}
                placeholder={isEn ? 'Note (e.g., Opening PF balance brought forward)' : 'নোট (যেমন পূর্ববর্তী জের)'}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Month' : 'মাস'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Employee' : 'কর্মী'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Employee Share' : 'কর্মীর অংশ'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Employer Share' : 'কোম্পানির অংশ'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Total' : 'মোট'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Source' : 'উৎস'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Note' : 'নোট'}</th>
                  {canManage && <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Action' : 'অ্যাকশন'}</th>}
                </tr>
              </thead>
              <tbody>
                {filteredPf.length === 0 ? (
                  <tr>
                    <td colSpan={canManage ? 8 : 7} className="px-4 py-8 text-center text-slate-500">
                      {isEn ? 'No PF ledger entries yet.' : 'PF লেজারে এখনও কোনো এন্ট্রি নেই।'}
                    </td>
                  </tr>
                ) : (
                  filteredPf.map((p) => {
                    const rowTotal = round2(p.employeeShare + p.employerShare);
                    return (
                      <tr key={p.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-mono-num text-slate-700">{p.monthKey}</td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => onOpenEmployeeProfile?.(p.employeeId)}
                            className="font-medium text-teal-800 hover:underline"
                          >
                            {p.employeeName || p.employeeId}
                          </button>
                          <div className="font-mono-num text-[11px] text-slate-500">{p.employeeId}</div>
                        </td>
                        <td className={`px-3 py-2.5 text-right font-mono-num ${p.employeeShare < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                          {formatBDT(p.employeeShare, settings.currency)}
                        </td>
                        <td className={`px-3 py-2.5 text-right font-mono-num ${p.employerShare < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                          {formatBDT(p.employerShare, settings.currency)}
                        </td>
                        <td className={`px-3 py-2.5 text-right font-mono-num font-semibold ${rowTotal < 0 ? 'text-rose-700' : 'text-teal-800'}`}>
                          {formatBDT(rowTotal, settings.currency)}
                        </td>
                        <td className="px-3 py-2.5 uppercase text-[11px] text-slate-500">{p.source}</td>
                        <td className="px-3 py-2.5 text-slate-600">{p.note || '—'}</td>
                        {canManage && (
                          <td className="px-3 py-2.5 text-right">
                            {p.source !== 'settlement' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDelete({
                                    type: 'pf',
                                    id: p.id,
                                    label: `${p.monthKey} · ${p.employeeName || p.employeeId}`,
                                  })
                                }
                                className="rounded p-1 text-rose-600 hover:bg-rose-50"
                                title={isEn ? 'Delete entry' : 'মুছুন'}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        language={settings.language}
        danger
        loading={busy}
        title={
          confirmDelete?.type === 'recurring'
            ? isEn
              ? 'Delete Recurring Item?'
              : 'স্থায়ী ভাতা/কর্তন মুছতে চান?'
            : confirmDelete?.type === 'arrear'
              ? isEn
                ? 'Delete Salary Arrear?'
                : 'বকেয়া বেতনের এরিয়া মুছতে চান?'
              : isEn
                ? 'Delete PF Ledger Entry?'
                : 'PF লেজার এন্ট্রি মুছতে চান?'
        }
        message={
          confirmDelete
            ? isEn
              ? `Are you sure you want to permanently delete "${confirmDelete.label}"? This action cannot be undone.`
              : `আপনি কি নিশ্চিতভাবে "${confirmDelete.label}" স্থায়ীভাবে মুছে ফেলতে চান? এটি পুনরুদ্ধার করা যাবে না।`
            : ''
        }
        confirmLabel={isEn ? 'Delete' : 'মুছে ফেলুন'}
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
