import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  Plus,
  Search,
  Trash2,
  CheckCircle2,
  RefreshCw,
  Edit3,
  X,
  Percent,
  ArrowDownCircle,
  Landmark,
  BookOpen,
  Printer,
} from 'lucide-react';
import {formatBDT, getCurrencySymbol} from '../shared/formatters';
import {
  getMonthKey,
  round2,
  type AppSettings,
  type CalculatedSalaryRow,
  type Employee,
  type EmployeeRecurringItem,
  type EmployeeSettlement,
  type MonthConfig,
  type PfLedgerEntry,
  type PfLedgerSource,
  type RecurringCalcMode,
  type RecurringItemType,
  type SalaryArrear,
  type TdsChallan,
  type TdsChallanStatus,
} from '../shared/payrollEngine';
import {apiFetch} from '../utils/authClient';
import {triggerPrintPdf} from '../utils/exportUtils';
import {useEscapeKey} from '../hooks/useEscapeKey';
import ConfirmDialog from './ConfirmDialog';
import SearchableWorkerSelect from './SearchableWorkerSelect';

export type CompliancePanelTab = 'recurring' | 'arrears' | 'pf-ledger' | 'tds-challans';

interface PayrollCompliancePanelProps {
  activeTab: CompliancePanelTab;
  settings: AppSettings;
  monthConfig: MonthConfig;
  employees: Employee[];
  salaryRows?: CalculatedSalaryRow[];
  recurringItems: EmployeeRecurringItem[];
  salaryArrears: SalaryArrear[];
  pfLedger: PfLedgerEntry[];
  tdsChallans?: TdsChallan[];
  settlements?: EmployeeSettlement[];
  canManage: boolean;
  canManageTdsChallans?: boolean;
  initialSearch?: string;
  deepLinkNonce?: number;
  initialPassbookEmpId?: string | null;
  passbookNonce?: number;
  onRefresh: () => Promise<void>;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

export default function PayrollCompliancePanel({
  activeTab,
  settings,
  monthConfig,
  employees,
  salaryRows = [],
  recurringItems,
  salaryArrears,
  pfLedger,
  tdsChallans = [],
  settlements = [],
  canManage,
  canManageTdsChallans = canManage,
  initialSearch,
  deepLinkNonce,
  initialPassbookEmpId = null,
  passbookNonce,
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

  const [search, setSearch] = useState(() => initialSearch || '');
  useEffect(() => {
    if (deepLinkNonce && initialSearch !== undefined) {
      setSearch(initialSearch);
    }
  }, [deepLinkNonce, initialSearch]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{
    type: 'recurring' | 'arrear' | 'pf' | 'tds';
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

  // PF Action Mode & forms
  const [pfActionMode, setPfActionMode] = useState<'manual' | 'profit' | 'withdrawal'>('manual');
  const [passbookEmpId, setPassbookEmpId] = useState<string | null>(() => initialPassbookEmpId || null);
  useEscapeKey(Boolean(passbookEmpId), () => setPassbookEmpId(null));
  useEffect(() => {
    if (passbookNonce && initialPassbookEmpId) {
      setPassbookEmpId(initialPassbookEmpId);
    }
  }, [passbookNonce, initialPassbookEmpId]);
  const [pfForm, setPfForm] = useState({
    employeeId: activeEmployees[0]?.employeeId || '',
    monthKey: currentMonthKey,
    employeeShare: '',
    employerShare: '',
    note: '',
  });
  const [pfProfitForm, setPfProfitForm] = useState({
    monthKey: currentMonthKey,
    totalProfitAmount: '',
    method: 'proportional' as 'proportional' | 'equal',
    note: '',
  });
  const [pfWithdrawForm, setPfWithdrawForm] = useState({
    employeeId: activeEmployees[0]?.employeeId || '',
    monthKey: currentMonthKey,
    employeeShare: '',
    employerShare: '',
    note: '',
  });

  // TDS Challan form
  const [tdsEditingId, setTdsEditingId] = useState<number | null>(null);
  const [tdsForm, setTdsForm] = useState({
    monthKey: currentMonthKey,
    challanNumber: '',
    depositDate: new Date().toISOString().slice(0, 10),
    bankName: '',
    branchName: '',
    amount: '',
    employeeCount: '',
    status: 'deposited' as TdsChallanStatus,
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
    setPfProfitForm((prev) => ({...prev, monthKey: currentMonthKey}));
    setPfWithdrawForm((prev) => ({...prev, monthKey: currentMonthKey}));
    setTdsForm((prev) => (tdsEditingId ? prev : {...prev, monthKey: currentMonthKey}));
  }, [currentMonthKey, recEditingId, tdsEditingId]);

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

  const pfBalanceByEmp = useMemo(() => {
    const map = new Map<string, {empBal: number; erBal: number; totalBal: number}>();
    for (const row of pfLedger) {
      const cur = map.get(row.employeeId) || {empBal: 0, erBal: 0, totalBal: 0};
      cur.empBal = round2(cur.empBal + row.employeeShare);
      cur.erBal = round2(cur.erBal + row.employerShare);
      cur.totalBal = round2(cur.empBal + cur.erBal);
      map.set(row.employeeId, cur);
    }
    return map;
  }, [pfLedger]);

  const pfPositiveMembersCount = useMemo(() => {
    let count = 0;
    for (const b of pfBalanceByEmp.values()) {
      if (b.totalBal > 0) count += 1;
    }
    return count;
  }, [pfBalanceByEmp]);

  const selectedWithdrawBal = useMemo(() => {
    const b = pfBalanceByEmp.get(pfWithdrawForm.employeeId);
    if (!b) return {empBal: 0, erBal: 0, totalBal: 0};
    return {
      empBal: Math.max(0, b.empBal),
      erBal: Math.max(0, b.erBal),
      totalBal: Math.max(0, round2(Math.max(0, b.empBal) + Math.max(0, b.erBal))),
    };
  }, [pfBalanceByEmp, pfWithdrawForm.employeeId]);

  const pfSummary = useMemo(() => {
    const byEmp = new Map<
      string,
      {employeeId: string; name: string; department: string; empShare: number; erShare: number}
    >();
    let totalEmp = 0;
    let totalEr = 0;
    let contributionsTotal = 0;
    let profitTotal = 0;
    let payoutsTotal = 0;
    for (const row of filteredPf) {
      const rowTotal = round2(row.employeeShare + row.employerShare);
      totalEmp = round2(totalEmp + row.employeeShare);
      totalEr = round2(totalEr + row.employerShare);
      if (row.source === 'profit') {
        profitTotal = round2(profitTotal + rowTotal);
      } else if (row.source === 'withdrawal' || row.source === 'settlement') {
        payoutsTotal = round2(payoutsTotal + Math.abs(rowTotal));
      } else {
        contributionsTotal = round2(contributionsTotal + rowTotal);
      }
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
      contributionsTotal,
      profitTotal,
      payoutsTotal,
      grandTotal: round2(totalEmp + totalEr),
      employees: Array.from(byEmp.values()),
    };
  }, [filteredPf]);

  const filteredTdsChallans = useMemo(() => {
    return tdsChallans.filter((tc) => {
      if (!q) return true;
      return (
        tc.monthKey.toLowerCase().includes(q) ||
        tc.challanNumber.toLowerCase().includes(q) ||
        tc.bankName.toLowerCase().includes(q) ||
        tc.branchName.toLowerCase().includes(q) ||
        tc.note.toLowerCase().includes(q)
      );
    });
  }, [tdsChallans, q]);

  const currentMonthTdsStats = useMemo(() => {
    let payrollTax = 0;
    let settlementTax = 0;
    let employeeCount = 0;
    let settlementCount = 0;
    for (const r of salaryRows) {
      const t = Number(r.taxDeduction) || 0;
      if (t > 0) {
        payrollTax = round2(payrollTax + t);
        employeeCount += 1;
      }
    }
    for (const st of settlements) {
      if (st.status !== 'finalized' || st.settlementMonthKey !== currentMonthKey) continue;
      const stTax = Number(st.taxDeduction) || 0;
      if (stTax > 0) {
        settlementTax = round2(settlementTax + stTax);
        settlementCount += 1;
      }
    }
    const collected = round2(payrollTax + settlementTax);
    let deposited = 0;
    let pendingChallanAmt = 0;
    for (const c of tdsChallans) {
      if (c.monthKey !== currentMonthKey) continue;
      if (c.status === 'deposited') {
        deposited = round2(deposited + c.amount);
      } else {
        pendingChallanAmt = round2(pendingChallanAmt + c.amount);
      }
    }
    return {
      collected,
      payrollTax,
      settlementTax,
      settlementCount,
      employeeCount: employeeCount + settlementCount,
      deposited,
      pendingChallanAmt,
      remainingDue: round2(Math.max(0, collected - deposited)),
    };
  }, [salaryRows, settlements, tdsChallans, currentMonthKey]);

  const passbookData = useMemo(() => {
    if (!passbookEmpId) return null;
    const emp = employees.find((e) => e.employeeId === passbookEmpId) || null;
    const entries = pfLedger
      .filter((p) => p.employeeId === passbookEmpId)
      .slice()
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey) || a.id - b.id);
    let runningEmp = 0;
    let runningEr = 0;
    let totalContributions = 0;
    let totalProfit = 0;
    let totalWithdrawals = 0;
    const rows = entries.map((entry) => {
      const entryTotal = round2(entry.employeeShare + entry.employerShare);
      runningEmp = round2(runningEmp + entry.employeeShare);
      runningEr = round2(runningEr + entry.employerShare);
      const runningTotal = round2(runningEmp + runningEr);
      if (entry.source === 'profit') totalProfit = round2(totalProfit + entryTotal);
      else if (entry.source === 'withdrawal' || entry.source === 'settlement') {
        totalWithdrawals = round2(totalWithdrawals + Math.abs(entryTotal));
      } else {
        totalContributions = round2(totalContributions + entryTotal);
      }
      return {entry, entryTotal, runningEmp, runningEr, runningTotal};
    });
    return {
      emp,
      employeeId: passbookEmpId,
      employeeName: emp?.name || entries[0]?.employeeName || passbookEmpId,
      rows,
      totalContributions,
      totalProfit,
      totalWithdrawals,
      closingEmp: runningEmp,
      closingEr: runningEr,
      closingBalance: round2(runningEmp + runningEr),
    };
  }, [passbookEmpId, employees, pfLedger]);

  const getPfSourceBadge = (source: PfLedgerSource) => {
    if (source === 'profit') {
      return {
        label: isEn ? 'Profit / Interest' : 'মুনাফা / সুদ',
        cls: 'text-emerald-700',
      };
    }
    if (source === 'withdrawal') {
      return {
        label: isEn ? 'Withdrawal' : 'উত্তোলন',
        cls: 'text-amber-700',
      };
    }
    if (source === 'settlement') {
      return {
        label: isEn ? 'F&F Settlement' : 'F&F নিষ্পত্তি',
        cls: 'text-rose-700',
      };
    }
    if (source === 'manual') {
      return {
        label: isEn ? 'Opening / Manual' : 'ওপেনিং / ম্যানুয়াল',
        cls: 'text-sky-700',
      };
    }
    return {
      label: isEn ? 'Payroll' : 'বেতন কর্তন',
      cls: 'text-slate-600',
    };
  };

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

  const handleDistributePfProfit = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    const amount = Number(pfProfitForm.totalProfitAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setErr(isEn ? 'Enter a positive profit / interest amount.' : 'সঠিক মুনাফা/সুদের পরিমাণ লিখুন।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/pf-ledger/distribute-profit', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: pfProfitForm.monthKey,
          totalProfitAmount: amount,
          method: pfProfitForm.method,
          note: pfProfitForm.note.trim(),
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        distributedCount?: number;
        totalDistributed?: number;
      };
      if (!res.ok) {
        setErr(json.error || (isEn ? 'Failed to distribute profit.' : 'মুনাফা বণ্টন করা যায়নি।'));
        return;
      }
      setMsg(
        isEn
          ? `Distributed ${formatBDT(json.totalDistributed || 0, settings.currency)} PF profit across ${json.distributedCount || 0} member(s).`
          : `${json.distributedCount || 0} জন সদস্যের মধ্যে মোট ${formatBDT(json.totalDistributed || 0, settings.currency)} PF মুনাফা বণ্টন করা হয়েছে।`
      );
      setPfProfitForm((prev) => ({...prev, totalProfitAmount: '', note: ''}));
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while distributing PF profit.' : 'নেটওয়ার্ক ত্রুটি: PF মুনাফা বণ্টন করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPfWithdrawal = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!pfWithdrawForm.employeeId) {
      setErr(isEn ? 'Select an employee.' : 'একজন কর্মী নির্বাচন করুন।');
      return;
    }
    const empW = Number(pfWithdrawForm.employeeShare) || 0;
    const erW = Number(pfWithdrawForm.employerShare) || 0;
    if (empW < 0 || erW < 0 || empW + erW <= 0) {
      setErr(isEn ? 'Enter a valid withdrawal amount.' : 'সঠিক উত্তোলনের পরিমাণ লিখুন।');
      return;
    }
    if (empW > selectedWithdrawBal.empBal + 0.005 || erW > selectedWithdrawBal.erBal + 0.005) {
      setErr(
        isEn
          ? 'Withdrawal cannot exceed the employee’s available PF balance.'
          : 'উত্তোলনের পরিমাণ কর্মীর বর্তমান PF ব্যালেন্সের বেশি হতে পারবে না।'
      );
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/pf-ledger/withdraw', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId: pfWithdrawForm.employeeId,
          monthKey: pfWithdrawForm.monthKey,
          employeeShare: empW,
          employerShare: erW,
          note: pfWithdrawForm.note.trim(),
        }),
      });
      const json = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(json.error || (isEn ? 'Failed to record withdrawal.' : 'PF উত্তোলন সংরক্ষণ করা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'PF withdrawal recorded.' : 'PF উত্তোলনের হিসাব সংরক্ষিত হয়েছে।');
      setPfWithdrawForm((prev) => ({...prev, employeeShare: '', employerShare: '', note: ''}));
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while recording withdrawal.' : 'নেটওয়ার্ক ত্রুটি: PF উত্তোলন সংরক্ষণ হয়নি।');
    } finally {
      setBusy(false);
    }
  };

  const resetTdsForm = () => {
    setTdsEditingId(null);
    setTdsForm({
      monthKey: currentMonthKey,
      challanNumber: '',
      depositDate: new Date().toISOString().slice(0, 10),
      bankName: '',
      branchName: '',
      amount: '',
      employeeCount: '',
      status: 'deposited',
      note: '',
    });
  };

  const handleEditTds = (tc: TdsChallan) => {
    setTdsEditingId(tc.id);
    setTdsForm({
      monthKey: tc.monthKey,
      challanNumber: tc.challanNumber,
      depositDate: tc.depositDate || new Date().toISOString().slice(0, 10),
      bankName: tc.bankName,
      branchName: tc.branchName,
      amount: String(tc.amount),
      employeeCount: tc.employeeCount ? String(tc.employeeCount) : '',
      status: tc.status,
      note: tc.note,
    });
    resetMessages();
  };

  const handleSaveTdsChallan = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    const amount = Number(tdsForm.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      setErr(isEn ? 'Enter a valid non-negative deposit amount.' : 'সঠিক জমার পরিমাণ লিখুন।');
      return;
    }
    if (tdsForm.status === 'deposited' && !tdsForm.challanNumber.trim()) {
      setErr(isEn ? 'Challan number is required for deposited entries.' : 'জমা দেওয়া চালানের জন্য চালান নম্বর দিন।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/tds-challans', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          id: tdsEditingId || undefined,
          monthKey: tdsForm.monthKey,
          challanNumber: tdsForm.challanNumber.trim(),
          depositDate: tdsForm.depositDate.trim(),
          bankName: tdsForm.bankName.trim(),
          branchName: tdsForm.branchName.trim(),
          amount,
          employeeCount: Number(tdsForm.employeeCount) || 0,
          status: tdsForm.status,
          note: tdsForm.note.trim(),
        }),
      });
      const json = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(json.error || (isEn ? 'Failed to save TDS challan.' : 'TDS চালান সংরক্ষণ করা যায়নি।'));
        return;
      }
      setMsg(
        tdsEditingId
          ? isEn
            ? 'TDS challan updated.'
            : 'TDS চালান হালনাগাদ হয়েছে।'
          : isEn
            ? 'TDS challan recorded.'
            : 'TDS চালান সংরক্ষিত হয়েছে।'
      );
      resetTdsForm();
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while saving TDS challan.' : 'নেটওয়ার্ক ত্রুটি: TDS চালান সংরক্ষণ হয়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTds = async (id: number) => {
    resetMessages();
    setBusy(true);
    try {
      const res = await apiFetch(`/api/tds-challans/${id}`, {method: 'DELETE'});
      if (!res.ok) {
        const json = (await res.json()) as {error?: string};
        setErr(json.error || (isEn ? 'Failed to delete TDS challan.' : 'TDS চালান মুছে ফেলা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'TDS challan deleted.' : 'TDS চালান মুছে ফেলা হয়েছে।');
      if (tdsEditingId === id) resetTdsForm();
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error while deleting TDS challan.' : 'নেটওয়ার্ক ত্রুটি: TDS চালান মুছে ফেলা যায়নি।');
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
    } else if (target.type === 'tds') {
      await handleDeleteTds(target.id);
    } else {
      await handleDeletePf(target.id);
    }
  };

  const searchToolbar = (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative flex-1 max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            activeTab === 'tds-challans'
              ? isEn
                ? 'Search challan no., bank, month, or note...'
                : 'চালান নম্বর, ব্যাংক, মাস বা নোট খুঁজুন...'
              : isEn
                ? 'Search employee ID, name, or note...'
                : 'কর্মী আইডি, নাম বা নোট খুঁজুন...'
          }
          className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-8 text-sm focus:border-teal-600 focus:outline-none"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
            title={isEn ? 'Clear search' : 'সার্চ মুছুন'}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {activeTab === 'pf-ledger' && canManage && (
        <button
          type="button"
          disabled={busy || !settings.pfConfig?.enabled}
          onClick={handleApplyMonthPf}
          className="inline-flex min-h-[36px] items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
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
  );

  return (
    <div className="space-y-4">
      <div className={passbookData ? 'space-y-4 print:hidden' : 'space-y-4'}>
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

      {/* RECURRING ITEMS TAB */}
      {activeTab === 'recurring' && (
        <div className="space-y-4">
          {searchToolbar}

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
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 items-end">
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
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
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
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
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="allowance">{isEn ? 'Allowance (+)' : 'ভাতা (+)'}</option>
                    <option value="deduction">{isEn ? 'Deduction (-)' : 'কর্তন (-)'}</option>
                  </select>
                </div>
                <div className="lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Item Name (e.g., Tiffin, Mess)' : 'আইটেমের নাম (যেমন টিফিন, মেস)'}
                  </label>
                  <input
                    type="text"
                    value={recForm.name}
                    onChange={(e) => setRecForm({...recForm, name: e.target.value})}
                    placeholder={isEn ? 'Mobile / Mess / Insurance' : 'মোবাইল / মেস / ইনসুরেন্স'}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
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
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="fixed">{isEn ? `Fixed (${currSym})` : `নির্দিষ্ট (${currSym})`}</option>
                    <option value="percent_basic">{isEn ? '% Basic' : '% বেসিক'}</option>
                  </select>
                </div>
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {recForm.calcMode === 'percent_basic'
                      ? isEn ? 'Rate (%)' : 'হার (%)'
                      : isEn ? `Amount (${currSym})` : `পরিমাণ (${currSym})`}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={recForm.amount}
                    onChange={(e) => setRecForm({...recForm, amount: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Start Month' : 'শুরুর মাস'}
                  </label>
                  <input
                    type="month"
                    value={recForm.startMonthKey}
                    onChange={(e) => setRecForm({...recForm, startMonthKey: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'End Month (optional)' : 'শেষের মাস (ঐচ্ছিক)'}
                  </label>
                  <input
                    type="month"
                    value={recForm.endMonthKey}
                    onChange={(e) => setRecForm({...recForm, endMonthKey: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-5">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Note (optional)' : 'নোট (ঐচ্ছিক)'}
                  </label>
                  <input
                    type="text"
                    value={recForm.note}
                    onChange={(e) => setRecForm({...recForm, note: e.target.value})}
                    placeholder={isEn ? 'Optional note' : 'ঐচ্ছিক নোট'}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between sm:justify-end gap-3">
                  <label className="inline-flex h-[34px] items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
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
                    className="inline-flex min-h-[34px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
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
          {searchToolbar}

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
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 items-end">
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">{isEn ? 'Employee' : 'কর্মী'}</label>
                  <SearchableWorkerSelect
                    employees={activeEmployees}
                    value={arrForm.employeeId}
                    onChange={(employeeId) => setArrForm({...arrForm, employeeId})}
                    language={isEn ? 'en' : 'bn'}
                    compact
                    placeholder={isEn ? 'Select employee...' : 'কর্মী নির্বাচন করুন...'}
                    ariaLabel={isEn ? 'Employee' : 'কর্মী'}
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">{isEn ? 'Target Payroll Month' : 'বেতনে যোগের মাস'}</label>
                  <input
                    type="month"
                    value={arrForm.targetMonthKey}
                    onChange={(e) => setArrForm({...arrForm, targetMonthKey: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">{isEn ? `Arrear Amount (${currSym})` : `এরিয়া পরিমাণ (${currSym})`}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={arrForm.amount}
                    onChange={(e) => setArrForm({...arrForm, amount: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">{isEn ? 'From Date' : 'হতে তারিখ'}</label>
                  <input
                    type="date"
                    value={arrForm.fromDate}
                    onChange={(e) => setArrForm({...arrForm, fromDate: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-2 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">{isEn ? 'To Date' : 'পর্যন্ত তারিখ'}</label>
                  <input
                    type="date"
                    value={arrForm.toDate}
                    onChange={(e) => setArrForm({...arrForm, toDate: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-2 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-9">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">{isEn ? 'Reason / Note' : 'কারণ বা নোট'}</label>
                  <input
                    type="text"
                    value={arrForm.note}
                    onChange={(e) => setArrForm({...arrForm, note: e.target.value})}
                    placeholder={isEn ? 'Reason / note (e.g., Backdated promotion adjustment)' : 'কারণ বা নোট'}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex min-h-[34px] w-full sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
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
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Contributions (Emp + Er)' : 'মোট জমা (কর্মী + কোম্পানি)'}
              </div>
              <div className="font-mono-num mt-1 text-xl font-bold text-slate-900">
                {formatBDT(pfSummary.contributionsTotal, settings.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Profit / Interest Added' : 'মোট মুনাফা / সুদ যোগ'}
              </div>
              <div className="font-mono-num mt-1 text-xl font-bold text-emerald-700">
                +{formatBDT(pfSummary.profitTotal, settings.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Withdrawals & F&F Payouts' : 'মোট উত্তোলন ও F&F নিষ্পত্তি'}
              </div>
              <div className="font-mono-num mt-1 text-xl font-bold text-amber-700">
                −{formatBDT(pfSummary.payoutsTotal, settings.currency)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Net Combined PF Balance' : 'নিট মোট PF ব্যালেন্স'}
              </div>
              <div className="font-mono-num mt-1 text-xl font-bold text-teal-800">
                {formatBDT(pfSummary.grandTotal, settings.currency)}
              </div>
              <div className="mt-0.5 font-mono-num text-[11px] text-slate-500">
                {isEn ? 'Emp' : 'কর্মী'}: {formatBDT(pfSummary.totalEmp, settings.currency)} · {isEn ? 'Er' : 'কোম্পানি'}: {formatBDT(pfSummary.totalEr, settings.currency)}
              </div>
            </div>
          </div>

          {searchToolbar}

          {canManage && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-1">
                  {(
                    [
                      {id: 'manual', en: 'Manual / Opening Balance', bn: 'ওপেনিং / ম্যানুয়াল এন্ট্রি', Icon: Plus},
                      {id: 'profit', en: 'Distribute Profit / Interest', bn: 'মুনাফা / সুদ বণ্টন', Icon: Percent},
                      {id: 'withdrawal', en: 'Record PF Withdrawal', bn: 'PF উত্তোলন রেকর্ড', Icon: ArrowDownCircle},
                    ] as const
                  ).map(({id, en, bn, Icon}) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setPfActionMode(id);
                        resetMessages();
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        pfActionMode === id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Icon className={`h-3.5 w-3.5 ${pfActionMode === id ? 'text-teal-700' : 'text-slate-500'}`} />
                      {isEn ? en : bn}
                    </button>
                  ))}
                </div>
              </div>

              {pfActionMode === 'manual' && (
                <form onSubmit={handleAddPfEntry} className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 items-end">
                    <div className="sm:col-span-2 lg:col-span-4">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? 'Employee' : 'কর্মী'}
                      </label>
                      <SearchableWorkerSelect
                        employees={employees}
                        value={pfForm.employeeId}
                        onChange={(employeeId) => setPfForm({...pfForm, employeeId})}
                        language={isEn ? 'en' : 'bn'}
                        compact
                        placeholder={isEn ? 'Select employee...' : 'কর্মী নির্বাচন করুন...'}
                        ariaLabel={isEn ? 'Employee' : 'কর্মী'}
                      />
                    </div>
                    <div className="lg:col-span-2">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? 'Month' : 'মাস'}
                      </label>
                      <input
                        type="month"
                        value={pfForm.monthKey}
                        onChange={(e) => setPfForm({...pfForm, monthKey: e.target.value})}
                        className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div className="lg:col-span-3">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? `Employee Share (${currSym})` : `কর্মীর অংশ (${currSym})`}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={pfForm.employeeShare}
                        onChange={(e) => setPfForm({...pfForm, employeeShare: e.target.value})}
                        placeholder="0.00"
                        className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div className="lg:col-span-3">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? `Employer Share (${currSym})` : `কোম্পানির অংশ (${currSym})`}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={pfForm.employerShare}
                        onChange={(e) => setPfForm({...pfForm, employerShare: e.target.value})}
                        placeholder="0.00"
                        className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-9">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? 'Note (optional)' : 'নোট (ঐচ্ছিক)'}
                      </label>
                      <input
                        type="text"
                        value={pfForm.note}
                        onChange={(e) => setPfForm({...pfForm, note: e.target.value})}
                        placeholder={isEn ? 'e.g., Opening PF balance brought forward' : 'যেমন পূর্ববর্তী জের'}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
                      <button
                        type="submit"
                        disabled={busy}
                        className="inline-flex min-h-[34px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {isEn ? 'Add Entry' : 'এন্ট্রি যোগ করুন'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {pfActionMode === 'profit' && (
                <form onSubmit={handleDistributePfProfit} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      {isEn
                        ? 'Distribute annual or periodic PF profit/interest across all members with positive balances.'
                        : 'ধনাত্মক ব্যালেন্স থাকা সকল PF সদস্যের মধ্যে বার্ষিক বা নির্দিষ্ট সময়ের মুনাফা/সুদ বণ্টন করুন।'}
                    </span>
                    <span className="font-mono-num font-semibold text-teal-800">
                      {isEn ? `Eligible: ${pfPositiveMembersCount} members` : `যোগ্য সদস্য: ${pfPositiveMembersCount} জন`}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 items-end">
                    <div className="lg:col-span-3">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? 'Posting Month' : 'পোস্টিং মাস'}
                      </label>
                      <input
                        type="month"
                        value={pfProfitForm.monthKey}
                        onChange={(e) => setPfProfitForm({...pfProfitForm, monthKey: e.target.value})}
                        className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div className="lg:col-span-4">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? `Total Profit / Interest (${currSym})` : `মোট মুনাফা / সুদ (${currSym})`}
                      </label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={pfProfitForm.totalProfitAmount}
                        onChange={(e) => setPfProfitForm({...pfProfitForm, totalProfitAmount: e.target.value})}
                        placeholder="0.00"
                        className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-5">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? 'Distribution Method' : 'বণ্টন পদ্ধতি'}
                      </label>
                      <select
                        value={pfProfitForm.method}
                        onChange={(e) =>
                          setPfProfitForm({
                            ...pfProfitForm,
                            method: e.target.value === 'equal' ? 'equal' : 'proportional',
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                      >
                        <option value="proportional">
                          {isEn ? 'Proportional to PF Balance' : 'বর্তমান ব্যালেন্স অনুপাতে'}
                        </option>
                        <option value="equal">
                          {isEn ? 'Equal Share per Member' : 'সকল সদস্যের সমান ভাগ'}
                        </option>
                      </select>
                    </div>
                    <div className="sm:col-span-2 lg:col-span-9">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? 'Note (optional)' : 'নোট (ঐচ্ছিক)'}
                      </label>
                      <input
                        type="text"
                        value={pfProfitForm.note}
                        onChange={(e) => setPfProfitForm({...pfProfitForm, note: e.target.value})}
                        placeholder={isEn ? 'e.g., FY2026 FDR interest distribution' : 'যেমন FY2026 FDR মুনাফা বণ্টন'}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
                      <button
                        type="submit"
                        disabled={busy || pfPositiveMembersCount === 0}
                        className="inline-flex min-h-[34px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Percent className="h-3.5 w-3.5" />
                        {isEn ? 'Distribute Profit' : 'মুনাফা বণ্টন করুন'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {pfActionMode === 'withdrawal' && (
                <form onSubmit={handleRecordPfWithdrawal} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      {isEn
                        ? 'Record an in-service partial PF withdrawal. Amounts are subtracted automatically from the balance.'
                        : 'চাকরিরত অবস্থায় আংশিক PF উত্তোলন নথিভুক্ত করুন। এটি ব্যালেন্স থেকে স্বয়ংক্রিয়ভাবে বিয়োগ হবে।'}
                    </span>
                    <span className="font-mono-num text-xs font-semibold text-teal-800">
                      {isEn ? 'Available' : 'উত্তোলনযোগ্য'}: {formatBDT(selectedWithdrawBal.totalBal, settings.currency)}{' '}
                      <span className="font-normal text-slate-500">
                        ({isEn ? 'Emp' : 'কর্মী'}: {formatBDT(selectedWithdrawBal.empBal, settings.currency)} · {isEn ? 'Er' : 'কোম্পানি'}: {formatBDT(selectedWithdrawBal.erBal, settings.currency)})
                      </span>
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 items-end">
                    <div className="sm:col-span-2 lg:col-span-4">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? 'Employee' : 'কর্মী'}
                      </label>
                      <SearchableWorkerSelect
                        employees={employees}
                        value={pfWithdrawForm.employeeId}
                        onChange={(employeeId) => setPfWithdrawForm({...pfWithdrawForm, employeeId})}
                        language={isEn ? 'en' : 'bn'}
                        compact
                        placeholder={isEn ? 'Select employee...' : 'কর্মী নির্বাচন করুন...'}
                        ariaLabel={isEn ? 'Employee' : 'কর্মী'}
                      />
                    </div>
                    <div className="lg:col-span-2">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? 'Month' : 'মাস'}
                      </label>
                      <input
                        type="month"
                        value={pfWithdrawForm.monthKey}
                        onChange={(e) => setPfWithdrawForm({...pfWithdrawForm, monthKey: e.target.value})}
                        className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div className="lg:col-span-3">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? `Emp Withdrawal (${currSym})` : `কর্মীর অংশ উত্তোলন (${currSym})`}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={pfWithdrawForm.employeeShare}
                        onChange={(e) => setPfWithdrawForm({...pfWithdrawForm, employeeShare: e.target.value})}
                        placeholder="0.00"
                        className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div className="lg:col-span-3">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? `Er Withdrawal (${currSym})` : `কোম্পানির অংশ উত্তোলন (${currSym})`}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={pfWithdrawForm.employerShare}
                        onChange={(e) => setPfWithdrawForm({...pfWithdrawForm, employerShare: e.target.value})}
                        placeholder="0.00"
                        className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-9">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {isEn ? 'Reason / Approval Ref' : 'কারণ / অনুমোদন নম্বর'}
                      </label>
                      <input
                        type="text"
                        value={pfWithdrawForm.note}
                        onChange={(e) => setPfWithdrawForm({...pfWithdrawForm, note: e.target.value})}
                        placeholder={isEn ? 'e.g., Medical partial withdrawal' : 'যেমন চিকিৎসার জন্য আংশিক উত্তোলন'}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
                      <button
                        type="submit"
                        disabled={busy || selectedWithdrawBal.totalBal <= 0}
                        className="inline-flex min-h-[34px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-amber-700 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <ArrowDownCircle className="h-3.5 w-3.5" />
                        {isEn ? 'Record Withdrawal' : 'উত্তোলন যোগ করুন'}
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          )}

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white no-print">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <BookOpen className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                <span>
                  {isEn ? 'PF Transaction Ledger & Member Passbooks' : 'PF লেনদেন তালিকা ও সদস্য পাসবুক'}
                </span>
              </div>
              <div className="w-full sm:w-64">
                <SearchableWorkerSelect
                  employees={employees}
                  value={passbookEmpId || ''}
                  onChange={(id) => id && setPassbookEmpId(id)}
                  language={isEn ? 'en' : 'bn'}
                  compact
                  placeholder={isEn ? 'Open member passbook...' : 'সদস্যের পাসবুক খুলুন...'}
                  ariaLabel={isEn ? 'Open PF Member Passbook' : 'PF পাসবুক খুলুন'}
                />
              </div>
            </div>
            <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Month' : 'মাস'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Employee' : 'কর্মী'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Employee Share' : 'কর্মীর অংশ'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Employer Share' : 'কোম্পানির অংশ'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Total' : 'মোট'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Type' : 'ধরন'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Note' : 'নোট'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Action' : 'অ্যাকশন'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredPf.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      {isEn ? 'No PF ledger entries yet.' : 'PF লেজারে এখনও কোনো এন্ট্রি নেই।'}
                    </td>
                  </tr>
                ) : (
                  filteredPf.map((p) => {
                    const rowTotal = round2(p.employeeShare + p.employerShare);
                    const badge = getPfSourceBadge(p.source);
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
                        <td className={`px-3 py-2.5 text-right font-mono-num font-semibold ${rowTotal < 0 ? 'text-rose-700' : p.source === 'profit' ? 'text-emerald-700' : 'text-teal-800'}`}>
                          {formatBDT(rowTotal, settings.currency)}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`font-medium whitespace-nowrap ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{p.note || '—'}</td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setPassbookEmpId(p.employeeId)}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-50 mr-1"
                            title={isEn ? 'Member PF Passbook' : 'PF পাসবুক'}
                          >
                            <BookOpen className="h-3 w-3" />
                            <span>{isEn ? 'Passbook' : 'পাসবুক'}</span>
                          </button>
                          {canManage && p.source !== 'settlement' && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDelete({
                                  type: 'pf',
                                  id: p.id,
                                  label: `${p.monthKey} · ${p.employeeName || p.employeeId}`,
                                })
                              }
                              className="rounded p-1 text-rose-600 hover:bg-rose-50 align-middle"
                              title={isEn ? 'Delete entry' : 'মুছুন'}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {/* TDS CHALLANS TAB */}
      {activeTab === 'tds-challans' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? `TDS Collected (${currentMonthKey})` : `${currentMonthKey} মাসে কর্তিত TDS`}
              </div>
              <div className="font-mono-num mt-1 text-xl font-bold text-slate-900">
                {formatBDT(currentMonthTdsStats.collected, settings.currency)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {isEn
                  ? `${currentMonthTdsStats.employeeCount} deduction(s)`
                  : `${currentMonthTdsStats.employeeCount} জনের কর্তন`}
                {currentMonthTdsStats.settlementTax > 0
                  ? isEn
                    ? ` (incl. ${formatBDT(currentMonthTdsStats.settlementTax, settings.currency)} F&F)`
                    : ` (F&F সহ ${formatBDT(currentMonthTdsStats.settlementTax, settings.currency)})`
                  : ''}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? `Deposited to Treasury (${currentMonthKey})` : `${currentMonthKey} মাসে সরকারি জমা`}
              </div>
              <div className="font-mono-num mt-1 text-xl font-bold text-emerald-700">
                {formatBDT(currentMonthTdsStats.deposited, settings.currency)}
              </div>
              {currentMonthTdsStats.pendingChallanAmt > 0 && (
                <div className="mt-0.5 font-mono-num text-[11px] text-amber-700">
                  {isEn ? 'Pending challan' : 'অপেক্ষমাণ চালান'}: {formatBDT(currentMonthTdsStats.pendingChallanAmt, settings.currency)}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? `Remaining Due (${currentMonthKey})` : `${currentMonthKey} মাসে জমা বাকি`}
              </div>
              <div className={`font-mono-num mt-1 text-xl font-bold ${currentMonthTdsStats.remainingDue > 0 ? 'text-amber-700' : 'text-teal-800'}`}>
                {formatBDT(currentMonthTdsStats.remainingDue, settings.currency)}
              </div>
            </div>
          </div>

          {searchToolbar}

          {!canManageTdsChallans && tdsChallans.length === 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
              {isEn
                ? 'Company-wide TDS treasury challans require full company access to view or record.'
                : 'কোম্পানি-ভিত্তিক TDS চালান দেখতে বা রেকর্ড করতে সম্পূর্ণ কোম্পানি অ্যাক্সেস প্রয়োজন।'}
            </div>
          )}

          {canManageTdsChallans && (
            <form
              onSubmit={handleSaveTdsChallan}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Landmark className="h-4 w-4 text-teal-700" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    {tdsEditingId
                      ? isEn
                        ? 'Edit TDS Treasury / e-Challan'
                        : 'TDS চালান সম্পাদনা করুন'
                      : isEn
                        ? 'Record TDS Treasury / e-Challan Deposit'
                        : 'TDS ট্রেজারি / ই-চালান জমা নথিভুক্ত করুন'}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  {!tdsEditingId && currentMonthTdsStats.remainingDue > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setTdsForm((prev) => ({
                          ...prev,
                          monthKey: currentMonthKey,
                          amount: String(currentMonthTdsStats.remainingDue),
                          employeeCount: String(currentMonthTdsStats.employeeCount),
                        }))
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-50"
                    >
                      {isEn
                        ? `Fill Due (${formatBDT(currentMonthTdsStats.remainingDue, settings.currency)})`
                        : `বাকি TDS বসান (${formatBDT(currentMonthTdsStats.remainingDue, settings.currency)})`}
                    </button>
                  )}
                  {tdsEditingId && (
                    <button
                      type="button"
                      onClick={resetTdsForm}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      {isEn ? 'Cancel' : 'বাতিল'}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 items-end">
                <div className="lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Payroll Month' : 'বেতনের মাস'}
                  </label>
                  <input
                    type="month"
                    required
                    value={tdsForm.monthKey}
                    onChange={(e) => setTdsForm({...tdsForm, monthKey: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Challan / e-Challan No.' : 'চালান / ই-চালান নম্বর'}
                  </label>
                  <input
                    type="text"
                    value={tdsForm.challanNumber}
                    onChange={(e) => setTdsForm({...tdsForm, challanNumber: e.target.value})}
                    placeholder={isEn ? 'e.g., 2627-00192837' : 'যেমন 2627-00192837'}
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Deposit Date' : 'জমার তারিখ'}
                  </label>
                  <input
                    type="date"
                    value={tdsForm.depositDate}
                    onChange={(e) => setTdsForm({...tdsForm, depositDate: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Status' : 'অবস্থা'}
                  </label>
                  <select
                    value={tdsForm.status}
                    onChange={(e) =>
                      setTdsForm({...tdsForm, status: e.target.value === 'pending' ? 'pending' : 'deposited'})
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="deposited">{isEn ? 'Deposited' : 'জমা হয়েছে'}</option>
                    <option value="pending">{isEn ? 'Pending Deposit' : 'জমা অপেক্ষমাণ'}</option>
                  </select>
                </div>

                <div className="lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Bank Name' : 'ব্যাংকের নাম'}
                  </label>
                  <input
                    type="text"
                    value={tdsForm.bankName}
                    onChange={(e) => setTdsForm({...tdsForm, bankName: e.target.value})}
                    placeholder={isEn ? 'e.g., Sonali Bank' : 'যেমন সোনালী ব্যাংক'}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Branch Name' : 'শাখার নাম'}
                  </label>
                  <input
                    type="text"
                    value={tdsForm.branchName}
                    onChange={(e) => setTdsForm({...tdsForm, branchName: e.target.value})}
                    placeholder={isEn ? 'Branch name' : 'শাখার নাম'}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? `Deposit Amount (${currSym})` : `জমার পরিমাণ (${currSym})`}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={tdsForm.amount}
                    onChange={(e) => setTdsForm({...tdsForm, amount: e.target.value})}
                    placeholder="0.00"
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="lg:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Staff Count' : 'কর্মী সংখ্যা'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={tdsForm.employeeCount}
                    onChange={(e) => setTdsForm({...tdsForm, employeeCount: e.target.value})}
                    placeholder="0"
                    className="font-mono-num w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-9">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {isEn ? 'Note (optional)' : 'নোট (ঐচ্ছিক)'}
                  </label>
                  <input
                    type="text"
                    value={tdsForm.note}
                    onChange={(e) => setTdsForm({...tdsForm, note: e.target.value})}
                    placeholder={isEn ? 'e.g., Tax Zone / NBR e-Challan ref' : 'যেমন ট্যাক্স জোন / NBR ই-চালান তথ্য'}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex min-h-[34px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {tdsEditingId
                      ? isEn
                        ? 'Update Challan'
                        : 'হালনাগাদ করুন'
                      : isEn
                        ? 'Save Challan'
                        : 'চালান সংরক্ষণ করুন'}
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Month' : 'মাস'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Challan No.' : 'চালান নম্বর'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Deposit Date' : 'জমার তারিখ'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Bank / Branch' : 'ব্যাংক / শাখা'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Staff' : 'কর্মী'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Amount' : 'পরিমাণ'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Status' : 'অবস্থা'}</th>
                  <th className="border-b border-slate-200 px-3 py-2.5 text-left font-semibold">{isEn ? 'Note' : 'নোট'}</th>
                  {canManageTdsChallans && (
                    <th className="border-b border-slate-200 px-3 py-2.5 text-right font-semibold">{isEn ? 'Action' : 'অ্যাকশন'}</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredTdsChallans.length === 0 ? (
                  <tr>
                    <td colSpan={canManageTdsChallans ? 9 : 8} className="px-4 py-8 text-center text-slate-500">
                      {isEn ? 'No TDS challan records yet.' : 'এখনও কোনো TDS চালান নথিভুক্ত হয়নি।'}
                    </td>
                  </tr>
                ) : (
                  filteredTdsChallans.map((tc) => (
                    <tr key={tc.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-mono-num text-slate-700">{tc.monthKey}</td>
                      <td className="px-3 py-2.5 font-mono-num font-semibold text-slate-900">
                        {tc.challanNumber || '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono-num text-slate-600">{tc.depositDate || '—'}</td>
                      <td className="px-3 py-2.5 text-slate-700">
                        {tc.bankName || '—'}
                        {tc.branchName ? <span className="text-slate-500"> · {tc.branchName}</span> : null}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num text-slate-700">
                        {tc.employeeCount || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num font-semibold text-teal-800">
                        {formatBDT(tc.amount, settings.currency)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`font-medium whitespace-nowrap ${
                            tc.status === 'deposited' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {tc.status === 'deposited'
                            ? isEn
                              ? 'Deposited'
                              : 'জমা হয়েছে'
                            : isEn
                              ? 'Pending'
                              : 'অপেক্ষমাণ'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{tc.note || '—'}</td>
                      {canManageTdsChallans && (
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleEditTds(tc)}
                            className="rounded p-1 text-teal-700 hover:bg-teal-50 mr-1"
                            title={isEn ? 'Edit challan' : 'সম্পাদনা'}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDelete({
                                type: 'tds',
                                id: tc.id,
                                label: `${tc.monthKey} · ${tc.challanNumber || formatBDT(tc.amount, settings.currency)}`,
                              })
                            }
                            className="rounded p-1 text-rose-600 hover:bg-rose-50"
                            title={isEn ? 'Delete challan' : 'মুছুন'}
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
        </div>
      )}
      </div>

      {/* PF Member Passbook Modal */}
      {passbookData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6 overflow-y-auto print:static print:inset-auto print:block print:bg-white print:p-0 print:overflow-visible"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl print:max-h-none print:max-w-none print:rounded-none print:border-0 print:shadow-none">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5 no-print">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <BookOpen className="h-4 w-4 text-teal-700" />
                <span>
                  {isEn
                    ? `Provident Fund Member Passbook — ${passbookData.employeeName}`
                    : `প্রভিডেন্ট ফান্ড সদস্য পাসবুক — ${passbookData.employeeName}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={triggerPrintPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Print / PDF' : 'প্রিন্ট / PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPassbookEmpId(null)}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-5 text-xs print:overflow-visible">
              <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{settings.factoryName}</h3>
                  {settings.factoryAddress && (
                    <p className="text-[11px] text-slate-600">{settings.factoryAddress}</p>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold uppercase tracking-wider text-teal-800">
                    {isEn ? 'PF Member Passbook' : 'PF সদস্য পাসবুক'}
                  </div>
                  <div className="font-mono-num text-[11px] text-slate-600">
                    {isEn ? 'Generated:' : 'তারিখ:'} {new Date().toISOString().slice(0, 10)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div>
                  <div className="text-[11px] text-slate-500">{isEn ? 'Employee' : 'কর্মী'}</div>
                  <div className="font-semibold text-slate-900">{passbookData.employeeName}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{isEn ? 'ID / Dept' : 'আইডি ও বিভাগ'}</div>
                  <div className="font-mono-num text-slate-800">
                    {passbookData.employeeId}
                    {passbookData.emp?.department ? ` · ${passbookData.emp.department}` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{isEn ? 'PF Member ID' : 'PF মেম্বার আইডি'}</div>
                  <div className="font-mono-num text-slate-800">
                    {passbookData.emp?.pfMemberId || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{isEn ? 'Closing Balance' : 'বর্তমান ব্যালেন্স'}</div>
                  <div className="font-mono-num font-bold text-teal-800 text-sm">
                    {formatBDT(passbookData.closingBalance, settings.currency)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="text-[11px] text-slate-500">{isEn ? 'Contributions' : 'মোট জমা'}</div>
                  <div className="font-mono-num font-bold text-slate-900">
                    {formatBDT(passbookData.totalContributions, settings.currency)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="text-[11px] text-slate-500">{isEn ? 'Profit / Interest' : 'মুনাফা / সুদ'}</div>
                  <div className="font-mono-num font-bold text-emerald-700">
                    +{formatBDT(passbookData.totalProfit, settings.currency)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="text-[11px] text-slate-500">{isEn ? 'Withdrawals / F&F' : 'উত্তোলন / নিষ্পত্তি'}</div>
                  <div className="font-mono-num font-bold text-amber-700">
                    −{formatBDT(passbookData.totalWithdrawals, settings.currency)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="text-[11px] text-slate-500">{isEn ? 'Emp / Er Split' : 'কর্মী / প্রতিষ্ঠান অংশ'}</div>
                  <div className="font-mono-num text-[11px] font-semibold text-teal-800">
                    {formatBDT(passbookData.closingEmp, settings.currency)} /{' '}
                    {formatBDT(passbookData.closingEr, settings.currency)}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-700 font-semibold">
                    <tr>
                      <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Month' : 'মাস'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Type' : 'ধরন'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Emp Share' : 'কর্মী অংশ'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Er Share' : 'কোম্পানি অংশ'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Net Entry' : 'নিট পরিবর্তন'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Running Balance' : 'চলমান ব্যালেন্স'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-left">{isEn ? 'Note' : 'নোট'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {passbookData.rows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                          {isEn ? 'No PF transactions recorded for this employee.' : 'এই কর্মীর কোনো PF লেনদেন নেই।'}
                        </td>
                      </tr>
                    ) : (
                      passbookData.rows.map(({entry, entryTotal, runningTotal}) => {
                        const badge = getPfSourceBadge(entry.source);
                        return (
                          <tr key={entry.id} className="border-b border-slate-100 last:border-b-0">
                            <td className="px-3 py-2 font-mono-num text-slate-700">{entry.monthKey}</td>
                            <td className="px-3 py-2">
                              <span className={`font-medium whitespace-nowrap ${badge.cls}`}>
                                {badge.label}
                              </span>
                            </td>
                            <td className={`px-3 py-2 text-right font-mono-num ${entry.employeeShare < 0 ? 'text-rose-700' : 'text-slate-800'}`}>
                              {formatBDT(entry.employeeShare, settings.currency)}
                            </td>
                            <td className={`px-3 py-2 text-right font-mono-num ${entry.employerShare < 0 ? 'text-rose-700' : 'text-slate-800'}`}>
                              {formatBDT(entry.employerShare, settings.currency)}
                            </td>
                            <td className={`px-3 py-2 text-right font-mono-num font-semibold ${entryTotal < 0 ? 'text-rose-700' : 'text-teal-800'}`}>
                              {entryTotal >= 0 ? `+${formatBDT(entryTotal, settings.currency)}` : formatBDT(entryTotal, settings.currency)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num font-bold text-slate-900">
                              {formatBDT(runningTotal, settings.currency)}
                            </td>
                            <td className="px-3 py-2 text-slate-600">{entry.note || '—'}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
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
              : confirmDelete?.type === 'tds'
                ? isEn
                  ? 'Delete TDS Challan?'
                  : 'TDS চালান মুছতে চান?'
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
