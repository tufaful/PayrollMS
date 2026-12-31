import {
  AlertCircle,
  ArrowDownCircle,
  ArrowRight,
  Banknote,
  BookOpen,
  CheckCircle2,
  Clock,
  Gift,
  Landmark,
  Lock,
  Plus,
  Receipt,
  Repeat,
  Save,
  Trash2,
} from 'lucide-react';
import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {formatBDT, formatHours, formatMonthLabel, getCurrencySymbol} from '../shared/formatters';
import {
  getMonthKey,
  round2,
  type AppSettings,
  type CalculatedSalaryRow,
  type Employee,
  type EmployeeModuleDeepLink,
  type EmployeeRecurringItem,
  type EmployeeSettlement,
  type MonthConfig,
  type MonthlyAdjustment,
  type PfLedgerEntry,
  type PfLedgerSource,
  type RecurringCalcMode,
  type RecurringItemType,
  type SalaryArrear,
  type SalaryDisbursement,
} from '../shared/payrollEngine';
import {apiFetch} from '../utils/authClient';

interface EmployeeProfilePayPfTabProps {
  mode: 'pay_adjustments' | 'pf_tax';
  employee: Employee;
  settings: AppSettings;
  monthConfig: MonthConfig;
  salaryRow?: CalculatedSalaryRow;
  adjustment?: MonthlyAdjustment;
  disbursement?: SalaryDisbursement;
  recurringItems: EmployeeRecurringItem[];
  salaryArrears: SalaryArrear[];
  pfLedger: PfLedgerEntry[];
  settlements: EmployeeSettlement[];
  canManageOt: boolean;
  canManageBonus: boolean;
  canManagePayroll: boolean;
  canAccessSalarySheet: boolean;
  canAccessOt: boolean;
  canAccessBonus: boolean;
  canAccessPayslip: boolean;
  canAccessReports: boolean;
  onRefresh: () => Promise<void>;
  onOpenPayslip?: (employeeId: string, year?: number, month?: number) => void;
  onNavigateModule?: (link: Omit<EmployeeModuleDeepLink, 'nonce'>) => void;
}

export default function EmployeeProfilePayPfTab({
  mode,
  employee,
  settings,
  monthConfig,
  salaryRow,
  adjustment,
  disbursement,
  recurringItems,
  salaryArrears,
  pfLedger,
  settlements,
  canManageOt,
  canManageBonus,
  canManagePayroll,
  canAccessSalarySheet,
  canAccessOt,
  canAccessBonus,
  canAccessPayslip,
  canAccessReports,
  onRefresh,
  onOpenPayslip,
  onNavigateModule,
}: EmployeeProfilePayPfTabProps) {
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency);
  const currentMonthKey = getMonthKey(monthConfig.year, monthConfig.month);
  const monthLabel = formatMonthLabel(monthConfig.year, monthConfig.month, settings.language);
  const isLocked = Boolean(monthConfig.isLocked);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Inline Monthly Adjustments (OT + Bonus + Other Deduction)
  const [adjForm, setAdjForm] = useState({
    extraRegularOtHours: String(adjustment?.extraRegularOtHours ?? 0),
    extraHolidayOtHours: String(adjustment?.extraHolidayOtHours ?? 0),
    attendanceBonusOverride:
      adjustment?.attendanceBonusOverride !== null && adjustment?.attendanceBonusOverride !== undefined
        ? String(adjustment.attendanceBonusOverride)
        : '',
    festivalBonus: String(adjustment?.festivalBonus ?? 0),
    productionBonus: String(adjustment?.productionBonus ?? 0),
    nightAllowance: String(adjustment?.nightAllowance ?? 0),
    otherBonus: String(adjustment?.otherBonus ?? 0),
    otherDeduction: String(adjustment?.otherDeduction ?? 0),
    deductionNote: adjustment?.deductionNote || '',
  });

  useEffect(() => {
    setAdjForm({
      extraRegularOtHours: String(adjustment?.extraRegularOtHours ?? 0),
      extraHolidayOtHours: String(adjustment?.extraHolidayOtHours ?? 0),
      attendanceBonusOverride:
        adjustment?.attendanceBonusOverride !== null && adjustment?.attendanceBonusOverride !== undefined
          ? String(adjustment.attendanceBonusOverride)
          : '',
      festivalBonus: String(adjustment?.festivalBonus ?? 0),
      productionBonus: String(adjustment?.productionBonus ?? 0),
      nightAllowance: String(adjustment?.nightAllowance ?? 0),
      otherBonus: String(adjustment?.otherBonus ?? 0),
      otherDeduction: String(adjustment?.otherDeduction ?? 0),
      deductionNote: adjustment?.deductionNote || '',
    });
  }, [employee.employeeId, currentMonthKey, adjustment]);

  // Inline Recurring Item Add Form
  const [showRecForm, setShowRecForm] = useState(false);
  const [recForm, setRecForm] = useState({
    itemType: 'allowance' as RecurringItemType,
    name: '',
    calcMode: 'fixed' as RecurringCalcMode,
    amount: '',
    startMonthKey: currentMonthKey,
    endMonthKey: '',
    note: '',
  });

  // Inline Salary Arrear Add Form
  const [showArrForm, setShowArrForm] = useState(false);
  const [arrForm, setArrForm] = useState({
    fromDate: `${currentMonthKey}-01`,
    toDate: `${currentMonthKey}-01`,
    monthsCount: '1',
    amount: '',
    targetMonthKey: currentMonthKey,
    note: '',
  });

  // Inline PF Actions
  const [pfFormMode, setPfFormMode] = useState<'none' | 'manual' | 'withdrawal'>('none');
  const [pfEntryForm, setPfEntryForm] = useState({
    monthKey: currentMonthKey,
    employeeShare: '',
    employerShare: '',
    note: '',
  });
  const [pfWithdrawForm, setPfWithdrawForm] = useState({
    monthKey: currentMonthKey,
    employeeShare: '',
    employerShare: '',
    note: '',
  });

  const empRecurring = useMemo(
    () => recurringItems.filter((r) => r.employeeId === employee.employeeId),
    [recurringItems, employee.employeeId]
  );

  const empArrears = useMemo(
    () => salaryArrears.filter((a) => a.employeeId === employee.employeeId),
    [salaryArrears, employee.employeeId]
  );

  const empPfPassbook = useMemo(() => {
    const entries = pfLedger
      .filter((p) => p.employeeId === employee.employeeId)
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey) || a.id - b.id);
    let runningEmp = 0;
    let runningEr = 0;
    let runningTotal = 0;
    let totalContributions = 0;
    let totalProfit = 0;
    let totalWithdrawals = 0;
    const rows = entries.map((entry) => {
      const entryTotal = round2(entry.employeeShare + entry.employerShare);
      runningEmp = round2(runningEmp + entry.employeeShare);
      runningEr = round2(runningEr + entry.employerShare);
      runningTotal = round2(runningTotal + entryTotal);
      if (entry.source === 'profit') {
        totalProfit = round2(totalProfit + entryTotal);
      } else if (entry.source === 'withdrawal' || entry.source === 'settlement') {
        totalWithdrawals = round2(totalWithdrawals + Math.abs(entryTotal));
      } else {
        totalContributions = round2(totalContributions + entryTotal);
      }
      return {entry, entryTotal, runningTotal};
    });
    return {
      rows,
      totalContributions,
      totalProfit,
      totalWithdrawals,
      closingEmp: runningEmp,
      closingEr: runningEr,
      closingBalance: runningTotal,
    };
  }, [pfLedger, employee.employeeId]);

  const empSettlementTax = useMemo(
    () =>
      settlements
        .filter((s) => s.employeeId === employee.employeeId && s.status === 'finalized')
        .reduce((sum, s) => round2(sum + (Number(s.taxDeduction) || 0)), 0),
    [settlements, employee.employeeId]
  );

  const disbursementSummary = useMemo(() => {
    const net = salaryRow ? round2(salaryRow.netSalary) : 0;
    const isPaid = disbursement?.status === 'paid';
    const rawPaid = Number(disbursement?.paidAmount || 0);
    const paidAmount = isPaid ? (rawPaid > 0 ? Math.min(net || rawPaid, rawPaid) : net) : 0;
    const dueAmount = net > 0 ? round2(Math.max(0, net - paidAmount)) : 0;
    const isPartial = isPaid && paidAmount > 0.01 && dueAmount > 0.01;
    const isFull = isPaid && !isPartial;
    return {isPaid, isPartial, isFull, paidAmount, dueAmount};
  }, [disbursement, salaryRow]);

  const jumpToModule = (link: Omit<EmployeeModuleDeepLink, 'nonce'>) => {
    onNavigateModule?.(link);
  };

  const handleSaveAdjustments = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    setBusy(true);
    try {
      const overrideTrim = adjForm.attendanceBonusOverride.trim();
      const payload = {
        monthKey: currentMonthKey,
        employeeId: employee.employeeId,
        extraRegularOtHours: Number(adjForm.extraRegularOtHours) || 0,
        extraHolidayOtHours: Number(adjForm.extraHolidayOtHours) || 0,
        attendanceBonusOverride: overrideTrim === '' ? null : Number(overrideTrim),
        attendanceBonus:
          overrideTrim === ''
            ? Number(adjustment?.attendanceBonus ?? salaryRow?.attendanceBonus ?? 0)
            : Number(overrideTrim),
        festivalBonus: Number(adjForm.festivalBonus) || 0,
        productionBonus: Number(adjForm.productionBonus) || 0,
        nightAllowance: Number(adjForm.nightAllowance) || 0,
        otherBonus: Number(adjForm.otherBonus) || 0,
        otherDeduction: Number(adjForm.otherDeduction) || 0,
        deductionNote: adjForm.deductionNote.trim(),
      };
      const res = await apiFetch('/api/adjustments', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(data.error || (isEn ? 'Failed to update adjustments.' : 'সমন্বয় সংরক্ষণ করা যায়নি।'));
        return;
      }
      setMsg(
        isEn
          ? `Saved ${monthLabel} OT, bonus & deduction adjustments.`
          : `${monthLabel} মাসের ওভারটাইম, বোনাস ও কর্তন সংরক্ষিত হয়েছে।`
      );
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while saving adjustments.' : 'সংরক্ষণের সময় নেটওয়ার্ক ত্রুটি হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleAddRecurring = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    const amt = Number(recForm.amount);
    if (!recForm.name.trim() || !Number.isFinite(amt) || amt <= 0) {
      setErr(isEn ? 'Enter item name and positive amount.' : 'আইটেমের নাম ও সঠিক পরিমাণ দিন।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/recurring-items', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId: employee.employeeId,
          itemType: recForm.itemType,
          name: recForm.name.trim(),
          calcMode: recForm.calcMode,
          amount: amt,
          startMonthKey: recForm.startMonthKey,
          endMonthKey: recForm.endMonthKey.trim() || null,
          isActive: true,
          note: recForm.note.trim(),
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(data.error || (isEn ? 'Failed to add recurring item.' : 'স্থায়ী ভাতা/কর্তন যোগ করা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'Recurring item added.' : 'স্থায়ী ভাতা/কর্তন যুক্ত হয়েছে।');
      setRecForm((prev) => ({...prev, name: '', amount: '', endMonthKey: '', note: ''}));
      setShowRecForm(false);
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error.' : 'নেটওয়ার্ক ত্রুটি হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRecurring = async (id: number) => {
    setMsg('');
    setErr('');
    setBusy(true);
    try {
      const res = await apiFetch(`/api/recurring-items/${id}`, {method: 'DELETE'});
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {error?: string};
        setErr(data.error || (isEn ? 'Failed to delete item.' : 'আইটেম মুছে ফেলা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'Recurring item removed.' : 'স্থায়ী আইটেম মুছে ফেলা হয়েছে।');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleAddArrear = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    const amt = Number(arrForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErr(isEn ? 'Enter a valid arrear amount.' : 'বকেয়ার সঠিক পরিমাণ লিখুন।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/arrears', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId: employee.employeeId,
          fromDate: arrForm.fromDate,
          toDate: arrForm.toDate,
          monthsCount: Number(arrForm.monthsCount) || 1,
          monthlyDiff: round2(amt / Math.max(1, Number(arrForm.monthsCount) || 1)),
          amount: amt,
          targetMonthKey: arrForm.targetMonthKey,
          note: arrForm.note.trim(),
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(data.error || (isEn ? 'Failed to add arrear.' : 'বকেয়া বেতন যোগ করা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'Salary arrear recorded.' : 'বকেয়া বেতন সংরক্ষণ করা হয়েছে।');
      setArrForm((prev) => ({...prev, amount: '', note: ''}));
      setShowArrForm(false);
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error.' : 'নেটওয়ার্ক ত্রুটি হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteArrear = async (id: number) => {
    setMsg('');
    setErr('');
    setBusy(true);
    try {
      const res = await apiFetch(`/api/arrears/${id}`, {method: 'DELETE'});
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {error?: string};
        setErr(data.error || (isEn ? 'Failed to delete arrear.' : 'বকেয়া মুছে ফেলা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'Salary arrear deleted.' : 'বকেয়া রেকর্ড মুছে ফেলা হয়েছে।');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleAddPfEntry = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    const empS = Number(pfEntryForm.employeeShare) || 0;
    const erS = Number(pfEntryForm.employerShare) || 0;
    if (empS === 0 && erS === 0) {
      setErr(isEn ? 'Enter employee or employer share amount.' : 'কর্মী বা প্রতিষ্ঠানের অংশ লিখুন।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/pf-ledger', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId: employee.employeeId,
          monthKey: pfEntryForm.monthKey,
          employeeShare: empS,
          employerShare: erS,
          note: pfEntryForm.note.trim(),
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(data.error || (isEn ? 'Failed to add PF entry.' : 'PF এন্ট্রি যোগ করা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'PF entry saved.' : 'PF লেজার এন্ট্রি সংরক্ষিত হয়েছে।');
      setPfEntryForm((prev) => ({...prev, employeeShare: '', employerShare: '', note: ''}));
      setPfFormMode('none');
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error.' : 'নেটওয়ার্ক ত্রুটি হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPfWithdraw = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    const empS = Number(pfWithdrawForm.employeeShare) || 0;
    const erS = Number(pfWithdrawForm.employerShare) || 0;
    if (empS <= 0 && erS <= 0) {
      setErr(isEn ? 'Enter withdrawal amount.' : 'উত্তোলনের পরিমাণ লিখুন।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/pf-ledger/withdraw', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId: employee.employeeId,
          monthKey: pfWithdrawForm.monthKey,
          employeeShare: empS,
          employerShare: erS,
          note: pfWithdrawForm.note.trim(),
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(data.error || (isEn ? 'Failed to record PF withdrawal.' : 'PF উত্তোলন যোগ করা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'PF withdrawal recorded.' : 'PF উত্তোলন সংরক্ষিত হয়েছে।');
      setPfWithdrawForm((prev) => ({...prev, employeeShare: '', employerShare: '', note: ''}));
      setPfFormMode('none');
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error.' : 'নেটওয়ার্ক ত্রুটি হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const getPfSourceLabel = (source: PfLedgerSource) => {
    if (source === 'profit') return isEn ? 'Profit / Interest' : 'মুনাফা / সুদ';
    if (source === 'withdrawal') return isEn ? 'Withdrawal' : 'আংশিক উত্তোলন';
    if (source === 'settlement') return isEn ? 'F&F Settlement' : 'চূড়ান্ত নিষ্পত্তি';
    if (source === 'manual') return isEn ? 'Manual / Opening' : 'ম্যানুয়াল / জের';
    return isEn ? 'Monthly Payroll' : 'মাসিক বেতন';
  };

  if (mode === 'pf_tax') {
    return (
      <div className="space-y-5">
        {msg && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{msg}</span>
          </div>
        )}
        {err && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{err}</span>
          </div>
        )}

        {/* Provident Fund Section */}
        <div className="space-y-4 rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                <BookOpen className="h-4 w-4 text-teal-700" />
                {isEn ? 'Provident Fund (PF) Member Passbook' : 'প্রভিডেন্ট ফান্ড (PF) সদস্য পাসবুক'}
              </h4>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {employee.isPfEnrolled
                  ? isEn
                    ? `Enrolled${employee.pfMemberId ? ` · ID: ${employee.pfMemberId}` : ''}${employee.pfJoinDate ? ` · Joined ${employee.pfJoinDate}` : ''}`
                    : `সদস্যভুক্ত${employee.pfMemberId ? ` · আইডি: ${employee.pfMemberId}` : ''}${employee.pfJoinDate ? ` · যোগদান ${employee.pfJoinDate}` : ''}`
                  : isEn
                    ? 'PF enrollment is currently off on this employee profile'
                    : 'এই কর্মীর প্রোফাইলে বর্তমানে PF চালু নেই'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canManagePayroll && !isLocked && (
                <>
                  <button
                    type="button"
                    onClick={() => setPfFormMode((m) => (m === 'manual' ? 'none' : 'manual'))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5 text-teal-700" />
                    {isEn ? 'Manual PF Entry' : 'ম্যানুয়াল এন্ট্রি'}
                  </button>
                  <button
                    type="button"
                    disabled={empPfPassbook.closingBalance <= 0}
                    onClick={() => setPfFormMode((m) => (m === 'withdrawal' ? 'none' : 'withdrawal'))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50 whitespace-nowrap"
                  >
                    <ArrowDownCircle className="h-3.5 w-3.5" />
                    {isEn ? 'PF Withdrawal' : 'PF উত্তোলন'}
                  </button>
                </>
              )}
              {(canAccessSalarySheet || canAccessReports) && onNavigateModule && (
                <button
                  type="button"
                  onClick={() =>
                    jumpToModule({tab: 'pf-tax', subTab: 'pf-ledger', employeeId: employee.employeeId})
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 whitespace-nowrap"
                >
                  <span>{isEn ? 'Open PF Ledger' : 'PF লেজার খুলুন'}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
              {(canAccessSalarySheet || canAccessReports) && onNavigateModule && (
                <button
                  type="button"
                  onClick={() =>
                    jumpToModule({
                      tab: 'pf-tax',
                      subTab: 'pf-ledger',
                      employeeId: employee.employeeId,
                      openModal: true,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                >
                  <span>{isEn ? 'Printable Passbook' : 'পাসবুক প্রিন্ট'}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-slate-500">{isEn ? 'Contributions' : 'মোট জমা'}</div>
              <div className="font-mono-num mt-1 text-sm font-bold text-slate-900">
                {formatBDT(empPfPassbook.totalContributions, settings.currency)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-slate-500">{isEn ? 'Profit / Interest' : 'মুনাফা / সুদ'}</div>
              <div className="font-mono-num mt-1 text-sm font-bold text-emerald-700">
                +{formatBDT(empPfPassbook.totalProfit, settings.currency)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-slate-500">{isEn ? 'Withdrawals / F&F' : 'উত্তোলন / নিষ্পত্তি'}</div>
              <div className="font-mono-num mt-1 text-sm font-bold text-amber-700">
                -{formatBDT(empPfPassbook.totalWithdrawals, settings.currency)}
              </div>
            </div>
            <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3">
              <div className="text-teal-800">{isEn ? 'Closing Balance' : 'বর্তমান ব্যালেন্স'}</div>
              <div className="font-mono-num mt-1 text-sm font-bold text-teal-900">
                {formatBDT(empPfPassbook.closingBalance, settings.currency)}
              </div>
              <div className="font-mono-num mt-0.5 text-[10.5px] text-teal-700">
                {isEn ? 'Emp' : 'কর্মী'}: {formatBDT(empPfPassbook.closingEmp, settings.currency)} ·{' '}
                {isEn ? 'Er' : 'প্রতিষ্ঠান'}: {formatBDT(empPfPassbook.closingEr, settings.currency)}
              </div>
            </div>
          </div>

          {pfFormMode === 'manual' && (
            <form onSubmit={handleAddPfEntry} className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
              <div className="text-xs font-semibold text-slate-800">
                {isEn ? 'Add Manual / Opening PF Entry' : 'ম্যানুয়াল / পূর্বের জের PF এন্ট্রি'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="month"
                  value={pfEntryForm.monthKey}
                  onChange={(e) => setPfEntryForm({...pfEntryForm, monthKey: e.target.value})}
                  className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  value={pfEntryForm.employeeShare}
                  onChange={(e) => setPfEntryForm({...pfEntryForm, employeeShare: e.target.value})}
                  placeholder={isEn ? `Emp Share (${currSym})` : `কর্মী অংশ (${currSym})`}
                  className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  value={pfEntryForm.employerShare}
                  onChange={(e) => setPfEntryForm({...pfEntryForm, employerShare: e.target.value})}
                  placeholder={isEn ? `Employer Share (${currSym})` : `প্রতিষ্ঠান অংশ (${currSym})`}
                  className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {isEn ? 'Save PF Entry' : 'সংরক্ষণ করুন'}
                </button>
              </div>
              <input
                type="text"
                value={pfEntryForm.note}
                onChange={(e) => setPfEntryForm({...pfEntryForm, note: e.target.value})}
                placeholder={isEn ? 'Note (e.g., Opening balance brought forward)' : 'নোট (যেমন পূর্বের জের)'}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              />
            </form>
          )}

          {pfFormMode === 'withdrawal' && (
            <form onSubmit={handleRecordPfWithdraw} className="rounded-lg border border-amber-200 bg-amber-50/40 p-3 space-y-2.5">
              <div className="text-xs font-semibold text-amber-900">
                {isEn ? 'Record In-Service Partial PF Withdrawal' : 'চাকরিরত অবস্থায় আংশিক PF উত্তোলন'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="month"
                  value={pfWithdrawForm.monthKey}
                  onChange={(e) => setPfWithdrawForm({...pfWithdrawForm, monthKey: e.target.value})}
                  className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={pfWithdrawForm.employeeShare}
                  onChange={(e) => setPfWithdrawForm({...pfWithdrawForm, employeeShare: e.target.value})}
                  placeholder={isEn ? `Emp Withdraw (${currSym})` : `কর্মী অংশ (${currSym})`}
                  className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={pfWithdrawForm.employerShare}
                  onChange={(e) => setPfWithdrawForm({...pfWithdrawForm, employerShare: e.target.value})}
                  placeholder={isEn ? `Er Withdraw (${currSym})` : `প্রতিষ্ঠান অংশ (${currSym})`}
                  className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  {isEn ? 'Record Withdrawal' : 'উত্তোলন যোগ করুন'}
                </button>
              </div>
              <input
                type="text"
                value={pfWithdrawForm.note}
                onChange={(e) => setPfWithdrawForm({...pfWithdrawForm, note: e.target.value})}
                placeholder={isEn ? 'Reason / approval ref' : 'কারণ / অনুমোদন তথ্য'}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              />
            </form>
          )}

          {empPfPassbook.rows.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">{isEn ? 'Month' : 'মাস'}</th>
                    <th className="px-3 py-2">{isEn ? 'Type' : 'ধরন'}</th>
                    <th className="px-3 py-2 text-right">{isEn ? 'Emp' : 'কর্মী'}</th>
                    <th className="px-3 py-2 text-right">{isEn ? 'Employer' : 'প্রতিষ্ঠান'}</th>
                    <th className="px-3 py-2 text-right">{isEn ? 'Balance' : 'ব্যালেন্স'}</th>
                    <th className="px-3 py-2">{isEn ? 'Note' : 'নোট'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {empPfPassbook.rows.map(({entry, runningTotal}) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="font-mono-num px-3 py-2 text-slate-800">{entry.monthKey}</td>
                      <td className="px-3 py-2 font-medium text-slate-700">{getPfSourceLabel(entry.source)}</td>
                      <td className={`font-mono-num px-3 py-2 text-right ${entry.employeeShare < 0 ? 'text-rose-700' : 'text-slate-800'}`}>
                        {formatBDT(entry.employeeShare, settings.currency)}
                      </td>
                      <td className={`font-mono-num px-3 py-2 text-right ${entry.employerShare < 0 ? 'text-rose-700' : 'text-slate-800'}`}>
                        {formatBDT(entry.employerShare, settings.currency)}
                      </td>
                      <td className="font-mono-num px-3 py-2 text-right font-bold text-teal-800">
                        {formatBDT(runningTotal, settings.currency)}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{entry.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {isEn ? 'No PF transactions recorded yet for this employee.' : 'এই কর্মীর জন্য এখনো কোনো PF লেনদেন নেই।'}
            </p>
          )}
        </div>

        {/* Income Tax / TDS Summary & Certificate Shortcut */}
        <div className="space-y-3 rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                <Landmark className="h-4 w-4 text-teal-700" />
                {isEn ? 'Income Tax (TDS) & Tax Certificate' : 'আয়কর (TDS) ও বাৎসরিক কর সনদ'}
              </h4>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {employee.tinNumber
                  ? `e-TIN: ${employee.tinNumber}${employee.taxZone ? ` · ${employee.taxZone}` : ''}`
                  : isEn
                    ? 'No e-TIN recorded on employee profile'
                    : 'প্রোফাইলে e-TIN নম্বর যুক্ত নেই'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(canAccessSalarySheet || canAccessReports) && onNavigateModule && (
                <button
                  type="button"
                  onClick={() =>
                    jumpToModule({tab: 'pf-tax', subTab: 'tds-challans', employeeId: employee.employeeId})
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <span>{isEn ? 'TDS Challans' : 'TDS চালান'}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
              {(canAccessSalarySheet || canAccessReports) && onNavigateModule && (
                <button
                  type="button"
                  onClick={() =>
                    jumpToModule({
                      tab: 'pf-tax',
                      subTab: 'tds-ytd',
                      employeeId: employee.employeeId,
                      openModal: true,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                >
                  <span>{isEn ? 'Open YTD TDS Certificate' : 'বাৎসরিক TDS সার্টিফিকেট'}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-slate-500">{isEn ? `TDS (${monthLabel})` : `মাসিক TDS (${monthLabel})`}</div>
              <div className="font-mono-num mt-1 text-sm font-bold text-slate-900">
                {formatBDT(salaryRow?.taxDeduction || 0, settings.currency)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-slate-500">{isEn ? 'F&F Settlement TDS' : 'চূড়ান্ত হিসাবে (F&F) কর'}</div>
              <div className="font-mono-num mt-1 text-sm font-bold text-slate-900">
                {formatBDT(empSettlementTax, settings.currency)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-slate-500">{isEn ? 'Tax Exemption' : 'কর অব্যাহতি'}</div>
              <div className="mt-1 font-semibold text-slate-800">
                {employee.isTaxExempt ? (isEn ? 'Exempt' : 'অব্যাহতিপ্রাপ্ত') : isEn ? 'Standard Rules' : 'নিয়মিত স্ল্যাব'}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // PAY, OT, BONUS, RECURRING & ARREARS TAB
  return (
    <div className="space-y-5">
      {msg && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {/* Current Month Payroll & Disbursement Snapshot */}
      <div className="rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
              <Banknote className="h-4 w-4 text-teal-700" />
              {isEn ? `Current Month Payroll — ${monthLabel}` : `চলতি মাসের বেতন ও পরিশোধ — ${monthLabel}`}
            </h4>
            {isLocked && (
              <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-amber-700">
                <Lock className="h-3 w-3" />
                {isEn ? 'This month is locked (read-only snapshot).' : 'এই মাসটি লক করা আছে (শুধুমাত্র দেখার জন্য)।'}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canAccessPayslip && onOpenPayslip && employee.status === 'Active' && (
              <button
                type="button"
                onClick={() => onOpenPayslip(employee.employeeId, monthConfig.year, monthConfig.month)}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
              >
                <Receipt className="h-3.5 w-3.5" />
                <span>{isEn ? 'Open Payslip' : 'বেতন স্লিপ'}</span>
              </button>
            )}
            {canAccessSalarySheet && onNavigateModule && (
              <button
                type="button"
                onClick={() => jumpToModule({tab: 'salary-sheet', subTab: 'sheet', employeeId: employee.employeeId})}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <span>{isEn ? 'Salary Sheet' : 'বেতন শিট'}</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
            {(canAccessSalarySheet || canAccessReports) && onNavigateModule && (
              <button
                type="button"
                onClick={() => jumpToModule({tab: 'disbursement', employeeId: employee.employeeId})}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 whitespace-nowrap"
              >
                <span>{isEn ? 'Bank / MFS Disbursement' : 'বেতন পরিশোধ মডিউল'}</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {salaryRow ? (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
              <div className="text-slate-500">{isEn ? 'Gross Salary' : 'গ্রস বেতন'}</div>
              <div className="font-mono-num mt-0.5 font-bold text-slate-900">
                {formatBDT(salaryRow.grossSalary, settings.currency)}
              </div>
              <div className="font-mono-num text-[10.5px] text-slate-500">
                {isEn ? 'Present:' : 'উপস্থিত:'} {salaryRow.effectivePresentDays} · {isEn ? 'Abs:' : 'অনু:'} {salaryRow.effectiveAbsentDays}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
              <div className="text-slate-500">{isEn ? 'OT Pay' : 'ওভারটাইম'}</div>
              <div className="font-mono-num mt-0.5 font-bold text-slate-900">
                {formatBDT(salaryRow.totalOtAmount, settings.currency)}
              </div>
              <div className="font-mono-num text-[10.5px] text-slate-500">
                {formatHours(salaryRow.totalRegularOtHours + salaryRow.totalHolidayOtHours)} {isEn ? 'hrs' : 'ঘণ্টা'}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
              <div className="text-slate-500">{isEn ? 'Bonus + Arr' : 'বোনাস ও বকেয়া'}</div>
              <div className="font-mono-num mt-0.5 font-bold text-emerald-700">
                +{formatBDT(round2(salaryRow.totalBonus + salaryRow.recurringAllowance + salaryRow.arrearAmount), settings.currency)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
              <div className="text-slate-500">{isEn ? 'Total Deduction' : 'মোট কর্তন'}</div>
              <div className="font-mono-num mt-0.5 font-bold text-rose-700">
                -{formatBDT(salaryRow.totalDeduction, settings.currency)}
              </div>
            </div>
            <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-2.5">
              <div className="text-teal-800">{isEn ? 'Net & Status' : 'নিট বেতন ও অবস্থা'}</div>
              <div className="font-mono-num mt-0.5 font-bold text-teal-900">
                {formatBDT(salaryRow.netSalary, settings.currency)}
              </div>
              <div className="font-mono-num text-[10.5px] font-semibold">
                {disbursementSummary.isPartial ? (
                  <span className="text-amber-700">
                    {isEn ? 'Partial' : 'আংশিক'} ({formatBDT(disbursementSummary.paidAmount, settings.currency)} · {isEn ? 'Due' : 'বাকি'}{' '}
                    {formatBDT(disbursementSummary.dueAmount, settings.currency)})
                  </span>
                ) : disbursementSummary.isFull ? (
                  <span className="text-emerald-700">{isEn ? 'Paid' : 'পরিশোধিত'}</span>
                ) : (
                  <span className="text-amber-700">{isEn ? 'Unpaid' : 'বাকি (Unpaid)'}</span>
                )}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            {isEn
              ? 'No active monthly salary sheet row found for this month (e.g., employee is inactive).'
              : 'চলতি মাসের বেতন শিটে এই কর্মীর সক্রিয় হিসাব নেই।'}
          </p>
        )}
      </div>

      {/* Built-in OT, Bonus & Deduction Adjustments Editor */}
      <form onSubmit={handleSaveAdjustments} className="rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
            <Gift className="h-4 w-4 text-teal-700" />
            {isEn ? `OT, Bonus & Other Deduction (${monthLabel})` : `ওভারটাইম, বোনাস ও অন্যান্য কর্তন (${monthLabel})`}
          </h4>
          <div className="flex flex-wrap items-center gap-2">
            {canAccessOt && onNavigateModule && (
              <button
                type="button"
                onClick={() => jumpToModule({tab: 'ot', employeeId: employee.employeeId})}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Clock className="h-3 w-3 text-teal-700" />
                <span>{isEn ? 'OT Module' : 'OT মডিউল'}</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
            {canAccessBonus && onNavigateModule && (
              <button
                type="button"
                onClick={() => jumpToModule({tab: 'bonus', employeeId: employee.employeeId})}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Gift className="h-3 w-3 text-teal-700" />
                <span>{isEn ? 'Bonus Module' : 'বোনাস মডিউল'}</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">
              {isEn ? 'Extra Regular OT (hrs)' : 'অতিরিক্ত Regular OT (ঘণ্টা)'}
            </label>
            <input
              type="number"
              min="0"
              step="0.25"
              disabled={!canManageOt || isLocked}
              value={adjForm.extraRegularOtHours}
              onChange={(e) => setAdjForm({...adjForm, extraRegularOtHours: e.target.value})}
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">
              {isEn ? 'Extra Holiday OT (hrs)' : 'অতিরিক্ত Holiday OT (ঘণ্টা)'}
            </label>
            <input
              type="number"
              min="0"
              step="0.25"
              disabled={!canManageOt || isLocked}
              value={adjForm.extraHolidayOtHours}
              onChange={(e) => setAdjForm({...adjForm, extraHolidayOtHours: e.target.value})}
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">
              {isEn ? 'Att. Bonus Override' : 'হাজিরা বোনাস (ওভাররাইড)'}
            </label>
            <input
              type="number"
              min="0"
              step="1"
              disabled={!canManageBonus || isLocked}
              value={adjForm.attendanceBonusOverride}
              onChange={(e) => setAdjForm({...adjForm, attendanceBonusOverride: e.target.value})}
              placeholder={isEn ? 'Blank = Auto' : 'খালি = অটো'}
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">
              {isEn ? `Festival Bonus (${currSym})` : `উৎসব বোনাস (${currSym})`}
            </label>
            <input
              type="number"
              min="0"
              step="1"
              disabled={!canManageBonus || isLocked}
              value={adjForm.festivalBonus}
              onChange={(e) => setAdjForm({...adjForm, festivalBonus: e.target.value})}
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">
              {isEn ? `Production Bonus (${currSym})` : `প্রোডাকশন বোনাস (${currSym})`}
            </label>
            <input
              type="number"
              min="0"
              step="1"
              disabled={!canManageBonus || isLocked}
              value={adjForm.productionBonus}
              onChange={(e) => setAdjForm({...adjForm, productionBonus: e.target.value})}
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">
              {isEn ? `Night Allowance (${currSym})` : `নাইট ভাতা (${currSym})`}
            </label>
            <input
              type="number"
              min="0"
              step="1"
              disabled={!canManageBonus || isLocked}
              value={adjForm.nightAllowance}
              onChange={(e) => setAdjForm({...adjForm, nightAllowance: e.target.value})}
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">
              {isEn ? `Other Bonus (${currSym})` : `অন্যান্য বোনাস (${currSym})`}
            </label>
            <input
              type="number"
              min="0"
              step="1"
              disabled={!canManageBonus || isLocked}
              value={adjForm.otherBonus}
              onChange={(e) => setAdjForm({...adjForm, otherBonus: e.target.value})}
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">
              {isEn ? `Other Deduction (${currSym})` : `অন্যান্য কর্তন (${currSym})`}
            </label>
            <input
              type="number"
              min="0"
              step="1"
              disabled={!canManageBonus || isLocked}
              value={adjForm.otherDeduction}
              onChange={(e) => setAdjForm({...adjForm, otherDeduction: e.target.value})}
              className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            disabled={!canManageBonus || isLocked}
            value={adjForm.deductionNote}
            onChange={(e) => setAdjForm({...adjForm, deductionNote: e.target.value})}
            placeholder={isEn ? 'Deduction / bonus note (optional)' : 'কর্তন বা বোনাসের নোট (ঐচ্ছিক)'}
            className="flex-1 min-w-[200px] rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
          />
          {(canManageOt || canManageBonus) && !isLocked && (
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {isEn ? 'Save Monthly Adjustments' : 'মাসিক সমন্বয় সেভ করুন'}
            </button>
          )}
        </div>
      </form>

      {/* Recurring Items & Salary Arrears */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recurring Items */}
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-800">
              <Repeat className="h-3.5 w-3.5 text-teal-700" />
              {isEn ? 'Recurring Allowances & Deductions' : 'স্থায়ী মাসিক ভাতা ও কর্তন'}
            </h4>
            <div className="flex items-center gap-1.5">
              {canManagePayroll && (
                <button
                  type="button"
                  onClick={() => setShowRecForm((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3 w-3 text-teal-700" />
                  {isEn ? 'Add' : 'যোগ করুন'}
                </button>
              )}
              {(canAccessSalarySheet || canAccessReports) && onNavigateModule && (
                <button
                  type="button"
                  onClick={() =>
                    jumpToModule({tab: 'adjustments', subTab: 'recurring', employeeId: employee.employeeId})
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-50"
                >
                  <span>{isEn ? 'Module' : 'মডিউল'}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {showRecForm && canManagePayroll && (
            <form onSubmit={handleAddRecurring} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">{isEn ? 'Type' : 'ধরন'}</label>
                  <select
                    value={recForm.itemType}
                    onChange={(e) => setRecForm({...recForm, itemType: e.target.value === 'deduction' ? 'deduction' : 'allowance'})}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="allowance">{isEn ? 'Allowance (+)' : 'ভাতা (+)'}</option>
                    <option value="deduction">{isEn ? 'Deduction (-)' : 'কর্তন (-)'}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">{isEn ? 'Title' : 'বিবরণ'}</label>
                  <input
                    type="text"
                    value={recForm.name}
                    onChange={(e) => setRecForm({...recForm, name: e.target.value})}
                    placeholder={isEn ? 'e.g., Tiffin' : 'যেমন টিফিন'}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">{isEn ? 'Mode' : 'পদ্ধতি'}</label>
                  <select
                    value={recForm.calcMode}
                    onChange={(e) => setRecForm({...recForm, calcMode: e.target.value === 'percent_basic' ? 'percent_basic' : 'fixed'})}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="fixed">{isEn ? `Fixed (${currSym})` : `নির্দিষ্ট (${currSym})`}</option>
                    <option value="percent_basic">{isEn ? '% Basic' : '% বেসিক'}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    {recForm.calcMode === 'percent_basic' ? (isEn ? 'Rate (%)' : 'হার (%)') : isEn ? `Amount (${currSym})` : `পরিমাণ (${currSym})`}
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={recForm.amount}
                    onChange={(e) => setRecForm({...recForm, amount: e.target.value})}
                    placeholder="0.00"
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">{isEn ? 'Start Month' : 'শুরুর মাস'}</label>
                  <input
                    type="month"
                    value={recForm.startMonthKey}
                    onChange={(e) => setRecForm({...recForm, startMonthKey: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">{isEn ? 'End (optional)' : 'শেষ (ঐচ্ছিক)'}</label>
                  <input
                    type="month"
                    value={recForm.endMonthKey}
                    onChange={(e) => setRecForm({...recForm, endMonthKey: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRecForm(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {isEn ? 'Save' : 'সংরক্ষণ'}
                </button>
              </div>
            </form>
          )}

          {empRecurring.length > 0 ? (
            <div className="divide-y divide-slate-100 text-xs">
              {empRecurring.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">
                      {item.name} ·{' '}
                      <span className={item.itemType === 'deduction' ? 'text-rose-700' : 'text-emerald-700'}>
                        {item.itemType === 'deduction' ? '-' : '+'}
                        {item.calcMode === 'percent_basic'
                          ? `${item.amount}% Basic`
                          : formatBDT(item.amount, settings.currency)}
                      </span>
                    </div>
                    <div className="font-mono-num text-[11px] text-slate-500">
                      {item.startMonthKey} → {item.endMonthKey || (isEn ? 'Ongoing' : 'চলমান')}
                      {!item.isActive ? (isEn ? ' · Inactive' : ' · নিষ্ক্রিয়') : ''}
                    </div>
                  </div>
                  {canManagePayroll && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeleteRecurring(item.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={isEn ? 'Delete item' : 'মুছুন'}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {isEn ? 'No recurring allowances or deductions.' : 'কোনো স্থায়ী ভাতা বা কর্তন যুক্ত নেই।'}
            </p>
          )}
        </div>

        {/* Salary Arrears */}
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-800">
              <Banknote className="h-3.5 w-3.5 text-teal-700" />
              {isEn ? 'Salary Arrears' : 'বকেয়া বেতন (Arrears)'}
            </h4>
            <div className="flex items-center gap-1.5">
              {canManagePayroll && !isLocked && (
                <button
                  type="button"
                  onClick={() => setShowArrForm((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3 w-3 text-teal-700" />
                  {isEn ? 'Add' : 'যোগ করুন'}
                </button>
              )}
              {(canAccessSalarySheet || canAccessReports) && onNavigateModule && (
                <button
                  type="button"
                  onClick={() =>
                    jumpToModule({tab: 'adjustments', subTab: 'arrears', employeeId: employee.employeeId})
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-50"
                >
                  <span>{isEn ? 'Module' : 'মডিউল'}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {showArrForm && canManagePayroll && (
            <form onSubmit={handleAddArrear} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">{isEn ? 'Target Month' : 'বেতনের মাস'}</label>
                  <input
                    type="month"
                    value={arrForm.targetMonthKey}
                    onChange={(e) => setArrForm({...arrForm, targetMonthKey: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">{isEn ? `Amount (${currSym})` : `পরিমাণ (${currSym})`}</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={arrForm.amount}
                    onChange={(e) => setArrForm({...arrForm, amount: e.target.value})}
                    placeholder="0.00"
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">{isEn ? 'Reason / Reference' : 'কারণ / তথ্য'}</label>
                <input
                  type="text"
                  value={arrForm.note}
                  onChange={(e) => setArrForm({...arrForm, note: e.target.value})}
                  placeholder={isEn ? 'e.g., Backdated increment' : 'যেমন আগের মাসের বকেয়া'}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowArrForm(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {isEn ? 'Save' : 'সংরক্ষণ'}
                </button>
              </div>
            </form>
          )}

          {empArrears.length > 0 ? (
            <div className="divide-y divide-slate-100 text-xs">
              {empArrears.map((ar) => (
                <div key={ar.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <div className="font-mono-num font-semibold text-slate-900">
                      {ar.targetMonthKey} · {formatBDT(ar.amount, settings.currency)}{' '}
                      <span className={ar.status === 'posted' ? 'text-emerald-700' : 'text-amber-700'}>
                        ({ar.status === 'posted' ? (isEn ? 'Posted' : 'পোস্টকৃত') : isEn ? 'Pending' : 'অপেক্ষমাণ'})
                      </span>
                    </div>
                    {ar.note && <div className="text-[11px] text-slate-500 truncate">{ar.note}</div>}
                  </div>
                  {canManagePayroll && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeleteArrear(ar.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={isEn ? 'Delete arrear' : 'মুছুন'}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {isEn ? 'No salary arrears recorded for this employee.' : 'এই কর্মীর কোনো বকেয়া বেতন রেকর্ড নেই।'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
