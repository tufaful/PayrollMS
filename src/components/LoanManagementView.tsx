import {
  AlertCircle,
  Ban,
  Banknote,
  CalendarClock,
  CheckCircle2,
  History,
  Lock,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {usePagination} from '../hooks/usePagination';
import {BENGALI_MONTHS, ENGLISH_MONTHS, formatBDT} from '../shared/formatters';
import {
  computeLoanDeductionForMonth,
  getMonthKey,
  round2,
  type AppSettings,
  type Employee,
  type EmployeeLoan,
  type EmployeeModuleDeepLink,
  type LoanRepaymentSource,
  type LoanStatus,
  type LoanType,
  type MonthConfig,
} from '../shared/payrollEngine';
import {apiFetch} from '../utils/authClient';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import ConfirmDialog from './ConfirmDialog';
import SearchableWorkerSelect from './SearchableWorkerSelect';
import TablePagination from './TablePagination';
import {useToast} from './ToastProvider';

interface LoanManagementViewProps {
  settings: AppSettings;
  employees: Employee[];
  monthConfig: MonthConfig;
  loans: EmployeeLoan[];
  canManage: boolean;
  deepLink?: EmployeeModuleDeepLink | null;
  onRefresh: () => Promise<void> | void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

const STATUS_LABELS: Record<LoanStatus, {en: string; bn: string; textClass: string}> = {
  active: {en: 'Active', bn: 'চলমান', textClass: 'text-emerald-700 font-medium'},
  paused: {en: 'Paused', bn: 'স্থগিত', textClass: 'text-amber-700 font-medium'},
  paid: {en: 'Paid Off', bn: 'পরিশোধিত', textClass: 'text-slate-600 font-medium'},
  cancelled: {en: 'Cancelled', bn: 'বাতিল', textClass: 'text-rose-700 font-medium'},
};

const TYPE_LABELS: Record<LoanType, {en: string; bn: string}> = {
  advance: {en: 'Advance', bn: 'অগ্রিম বেতন'},
  loan: {en: 'Loan', bn: 'লোন'},
};

export default function LoanManagementView({
  settings,
  employees,
  monthConfig,
  loans,
  canManage,
  deepLink = null,
  onRefresh,
  onOpenEmployeeProfile,
}: LoanManagementViewProps) {
  const isEn = settings.language === 'en';
  const monthKey = getMonthKey(monthConfig.year, monthConfig.month);
  const monthLabel = isEn
    ? `${ENGLISH_MONTHS[monthConfig.month - 1]} ${monthConfig.year}`
    : `${BENGALI_MONTHS[monthConfig.month - 1]} ${monthConfig.year}`;

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | LoanType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LoanStatus>('all');

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'loans') return;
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

  // Create / Edit Loan Modal
  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [editingLoan, setEditingLoan] = useState<EmployeeLoan | null>(null);
  const [formEmployeeId, setFormEmployeeId] = useState('');
  const [formType, setFormType] = useState<LoanType>('advance');
  const [formPrincipal, setFormPrincipal] = useState('');
  const [formInterestRate, setFormInterestRate] = useState('0');
  const [formInstallment, setFormInstallment] = useState('');
  const [formStartMonth, setFormStartMonth] = useState(monthKey);
  const [formReason, setFormReason] = useState('');
  const [formError, setFormError] = useState('');
  useEffect(() => {
    if (formError) toast.error(formError);
  }, [formError, toast]);

  // Record Payment Modal
  const [payLoan, setPayLoan] = useState<EmployeeLoan | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMonthKey, setPayMonthKey] = useState(monthKey);
  const [paySource, setPaySource] = useState<LoanRepaymentSource>('manual');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState('');

  // History Modal
  const [historyLoanId, setHistoryLoanId] = useState<number | null>(null);

  // Confirm Dialogs
  const [confirmApplyMonth, setConfirmApplyMonth] = useState(false);
  const [confirmCancelLoan, setConfirmCancelLoan] = useState<EmployeeLoan | null>(null);
  const [confirmUndoRep, setConfirmUndoRep] = useState<{
    loanId: number;
    repaymentId: number;
    amount: number;
    monthKey: string;
  } | null>(null);

  useEscapeKey(loanModalOpen && !busy, () => setLoanModalOpen(false));
  useEscapeKey(Boolean(payLoan) && !busy, () => setPayLoan(null));
  useEscapeKey(historyLoanId !== null, () => setHistoryLoanId(null));

  const activeEmployees = useMemo(
    () =>
      employees
        .filter((e) => e.status === 'Active')
        .sort((a, b) => a.employeeId.localeCompare(b.employeeId)),
    [employees]
  );

  const empById = useMemo(() => {
    const map = new Map<string, Employee>();
    for (const e of employees) map.set(e.employeeId, e);
    return map;
  }, [employees]);

  const enrichedLoans = useMemo(() => {
    return loans.map((l) => {
      const emp = empById.get(l.employeeId);
      const calc = computeLoanDeductionForMonth(l, monthKey, l.repayments || []);
      return {
        ...l,
        employeeName: l.employeeName || emp?.name || l.employeeId,
        department: l.department || emp?.department || '',
        designation: l.designation || emp?.designation || '',
        dueThisMonth: calc.amount,
        postedThisMonth: calc.posted,
      };
    });
  }, [loans, empById, monthKey]);

  const summary = useMemo(() => {
    let totalDisbursed = 0;
    let totalRecovered = 0;
    let totalRemaining = 0;
    let dueThisMonth = 0;
    let unpostedDueCount = 0;
    let activeCount = 0;

    for (const l of enrichedLoans) {
      if (l.status !== 'cancelled') {
        totalDisbursed = round2(totalDisbursed + l.principalAmount);
        totalRecovered = round2(totalRecovered + l.paidAmount);
        totalRemaining = round2(totalRemaining + l.remainingBalance);
      }
      if (l.status === 'active') activeCount++;
      if (l.dueThisMonth > 0) {
        dueThisMonth = round2(dueThisMonth + l.dueThisMonth);
        if (!l.postedThisMonth && l.status === 'active') {
          unpostedDueCount++;
        }
      }
    }
    return {
      totalDisbursed,
      totalRecovered,
      totalRemaining,
      dueThisMonth,
      unpostedDueCount,
      activeCount,
    };
  }, [enrichedLoans]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedLoans.filter((l) => {
      if (typeFilter !== 'all' && l.loanType !== typeFilter) return false;
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (!q) return true;
      return (
        l.employeeId.toLowerCase().includes(q) ||
        (l.employeeName || '').toLowerCase().includes(q) ||
        (l.department || '').toLowerCase().includes(q) ||
        (l.reason || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedLoans, search, typeFilter, statusFilter]);

  const pagination = usePagination(filtered, {
    initialPageSize: 25,
    resetKey: `${search}|${typeFilter}|${statusFilter}|${monthKey}`,
  });

  const historyLoan = useMemo(
    () => (historyLoanId !== null ? enrichedLoans.find((l) => l.id === historyLoanId) || null : null),
    [historyLoanId, enrichedLoans]
  );

  const openCreateModal = () => {
    setEditingLoan(null);
    setFormEmployeeId(activeEmployees[0]?.employeeId || '');
    setFormType('advance');
    setFormPrincipal('');
    setFormInterestRate('0');
    setFormInstallment('');
    setFormStartMonth(monthKey);
    setFormReason('');
    setFormError('');
    setLoanModalOpen(true);
  };

  const openEditModal = (loan: EmployeeLoan) => {
    setEditingLoan(loan);
    setFormEmployeeId(loan.employeeId);
    setFormType(loan.loanType);
    setFormPrincipal(String(loan.principalAmount));
    setFormInterestRate(String(loan.interestRatePercent || 0));
    setFormInstallment(String(loan.monthlyInstallment));
    setFormStartMonth(loan.startMonthKey);
    setFormReason(loan.reason || '');
    setFormError('');
    setLoanModalOpen(true);
  };

  const applyInstallmentPreset = (months: number) => {
    const p = Number(formPrincipal);
    if (!Number.isFinite(p) || p <= 0) return;
    const rate = Math.max(0, Math.min(100, Number(formInterestRate) || 0));
    const totalPayable = round2(p * (1 + rate / 100));
    setFormInstallment(String(round2(Math.ceil((totalPayable / months) * 100) / 100)));
  };

  const handleSaveLoan = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    const inst = Number(formInstallment);
    if (!Number.isFinite(inst) || inst <= 0) {
      setFormError(isEn ? 'Enter a valid monthly installment.' : 'সঠিক মাসিক কিস্তি লিখুন।');
      return;
    }

    setBusy(true);
    try {
      if (editingLoan) {
        const res = await apiFetch(`/api/loans/${editingLoan.id}`, {
          method: 'PUT',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            monthlyInstallment: inst,
            startMonthKey: formStartMonth,
            reason: formReason.trim(),
          }),
        });
        const data = (await res.json()) as {error?: string};
        if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to update loan.' : 'অগ্রিম/লোন আপডেট করা যায়নি।'));
        setFeedback({
          type: 'success',
          text: isEn ? 'Loan details updated.' : 'অগ্রিম / লোনের তথ্য আপডেট হয়েছে।',
        });
      } else {
        const principal = Number(formPrincipal);
        if (!formEmployeeId) {
          setFormError(isEn ? 'Please select an employee.' : 'একজন কর্মী নির্বাচন করুন।');
          setBusy(false);
          return;
        }
        if (!Number.isFinite(principal) || principal <= 0) {
          setFormError(isEn ? 'Enter a valid principal amount.' : 'সঠিক মোট পরিমাণ লিখুন।');
          setBusy(false);
          return;
        }
        const interestRatePercent = Math.max(0, Math.min(100, Number(formInterestRate) || 0));
        const totalPayable = round2(principal * (1 + interestRatePercent / 100));
        const res = await apiFetch('/api/loans', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            employeeId: formEmployeeId,
            loanType: formType,
            principalAmount: principal,
            interestRatePercent,
            monthlyInstallment: Math.min(inst, totalPayable),
            startMonthKey: formStartMonth,
            reason: formReason.trim(),
          }),
        });
        const data = (await res.json()) as {error?: string};
        if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to create loan.' : 'অগ্রিম/লোন তৈরি করা যায়নি।'));
        setFeedback({
          type: 'success',
          text: isEn ? 'Advance / loan created and added to payroll.' : 'নতুন অগ্রিম / লোন যুক্ত হয়েছে।',
        });
      }
      setLoanModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : isEn ? 'Operation failed.' : 'অপারেশন ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const openPayModal = (loan: typeof enrichedLoans[number]) => {
    setPayLoan(loan);
    const defaultAmt =
      loan.dueThisMonth > 0 && !loan.postedThisMonth
        ? loan.dueThisMonth
        : Math.min(loan.monthlyInstallment, loan.remainingBalance);
    setPayAmount(String(defaultAmt));
    setPayMonthKey(monthKey);
    setPaySource('manual');
    setPayMethod('Cash');
    setPayNote('');
    setPayError('');
  };

  const handleRecordPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!payLoan) return;
    setPayError('');
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayError(isEn ? 'Enter a valid payment amount.' : 'সঠিক পরিশোধের পরিমাণ লিখুন।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch(`/api/loans/${payLoan.id}/repayments`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: payMonthKey,
          amount: amt,
          source: paySource,
          paymentMethod: paySource === 'payroll' ? 'Salary Deduction' : payMethod,
          note: payNote.trim(),
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to record repayment.' : 'পরিশোধ সংরক্ষণ করা যায়নি।'));
      setFeedback({
        type: 'success',
        text: isEn ? 'Repayment recorded successfully.' : 'কিস্তি / পরিশোধ সফলভাবে যুক্ত হয়েছে।',
      });
      setPayLoan(null);
      await onRefresh();
    } catch (err) {
      setPayError(err instanceof Error ? err.message : isEn ? 'Failed to record repayment.' : 'পরিশোধ সংরক্ষণ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePause = async (loan: EmployeeLoan) => {
    const nextStatus: LoanStatus = loan.status === 'paused' ? 'active' : 'paused';
    setBusy(true);
    try {
      const res = await apiFetch(`/api/loans/${loan.id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({status: nextStatus}),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to update status.' : 'অবস্থা পরিবর্তন করা যায়নি।'));
      setFeedback({
        type: 'success',
        text:
          nextStatus === 'paused'
            ? isEn
              ? 'Loan deductions paused.'
              : 'কিস্তি কর্তন স্থগিত করা হয়েছে।'
            : isEn
              ? 'Loan deductions resumed.'
              : 'কিস্তি কর্তন পুনরায় চালু হয়েছে।',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({type: 'error', text: err instanceof Error ? err.message : isEn ? 'Update failed.' : 'আপডেট ব্যর্থ হয়েছে।'});
    } finally {
      setBusy(false);
    }
  };

  const handleCancelLoan = async () => {
    if (!confirmCancelLoan) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/loans/${confirmCancelLoan.id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({status: 'cancelled'}),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to cancel loan.' : 'লোন বাতিল করা যায়নি।'));
      setFeedback({
        type: 'success',
        text: isEn ? 'Loan cancelled.' : 'অগ্রিম / লোন বাতিল করা হয়েছে।',
      });
      setConfirmCancelLoan(null);
      await onRefresh();
    } catch (err) {
      setFeedback({type: 'error', text: err instanceof Error ? err.message : isEn ? 'Cancel failed.' : 'বাতিল করা যায়নি।'});
    } finally {
      setBusy(false);
    }
  };

  const handleApplyMonthEmis = async () => {
    setBusy(true);
    try {
      const res = await apiFetch('/api/loans/apply-month', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({monthKey}),
      });
      const data = (await res.json()) as {
        postedCount?: number;
        totalAmount?: number;
        skippedCount?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to post EMIs.' : 'কিস্তি পোস্ট করা যায়নি।'));
      const count = data.postedCount || 0;
      setFeedback({
        type: 'success',
        text:
          count > 0
            ? isEn
              ? `Posted ${count} EMI repayment(s) totaling ${formatBDT(data.totalAmount || 0, settings.currency)} for ${monthLabel}.`
              : `${monthLabel} মাসের ${count}টি কিস্তি (${formatBDT(data.totalAmount || 0, settings.currency)}) পোস্ট করা হয়েছে।`
            : isEn
              ? `No new unposted EMIs found for ${monthLabel}.`
              : `${monthLabel} মাসের জন্য নতুন কোনো বাকি কিস্তি নেই।`,
      });
      setConfirmApplyMonth(false);
      await onRefresh();
    } catch (err) {
      setFeedback({type: 'error', text: err instanceof Error ? err.message : isEn ? 'Failed to post EMIs.' : 'কিস্তি পোস্ট করা যায়নি।'});
      setConfirmApplyMonth(false);
    } finally {
      setBusy(false);
    }
  };

  const handleUndoRepayment = async () => {
    if (!confirmUndoRep) return;
    setBusy(true);
    try {
      const res = await apiFetch(
        `/api/loans/${confirmUndoRep.loanId}/repayments/${confirmUndoRep.repaymentId}`,
        {method: 'DELETE'}
      );
      const data = (await res.json()) as {error?: string};
      if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to undo repayment.' : 'পরিশোধ বাতিল করা যায়নি।'));
      setFeedback({
        type: 'success',
        text: isEn ? 'Repayment entry removed and balance restored.' : 'পরিশোধের রেকর্ড মুছে বকেয়া হালনাগাদ করা হয়েছে।',
      });
      setConfirmUndoRep(null);
      await onRefresh();
    } catch (err) {
      setFeedback({type: 'error', text: err instanceof Error ? err.message : isEn ? 'Undo failed.' : 'বাতিল করা যায়নি।'});
      setConfirmUndoRep(null);
    } finally {
      setBusy(false);
    }
  };

  const formTotalPayable = useMemo(() => {
    const p = Number(formPrincipal);
    if (!Number.isFinite(p) || p <= 0) return 0;
    const rate = Math.max(0, Math.min(100, Number(formInterestRate) || 0));
    return round2(p * (1 + rate / 100));
  }, [formPrincipal, formInterestRate]);

  const estInstallments = useMemo(() => {
    const i = Number(formInstallment);
    if (formTotalPayable <= 0 || !Number.isFinite(i) || i <= 0) return null;
    return Math.ceil(formTotalPayable / i);
  }, [formTotalPayable, formInstallment]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isEn ? 'Advance & Loan Management' : 'অগ্রিম বেতন ও লোন ব্যবস্থাপনা'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {isEn
              ? `Monthly EMI deductions apply automatically to Salary Sheet & Payslips for ${monthLabel}.`
              : `${monthLabel} মাসের বেতন শিট ও স্লিপে সক্রিয় কিস্তি স্বয়ংক্রিয়ভাবে কর্তন হিসেবে যুক্ত হবে।`}
          </p>
        </div>
        {canManage && (
          <div className="grid grid-cols-1 gap-2 w-full sm:w-auto sm:flex sm:items-center">
            <button
              type="button"
              disabled={monthConfig.isLocked || summary.unpostedDueCount === 0 || busy}
              onClick={() => setConfirmApplyMonth(true)}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {monthConfig.isLocked ? (
                <Lock className="h-4 w-4 text-slate-500 shrink-0" />
              ) : (
                <CalendarClock className="h-4 w-4 text-teal-700 shrink-0" />
              )}
              <span>
                {isEn
                  ? `Post Month EMIs${summary.unpostedDueCount > 0 ? ` (${summary.unpostedDueCount})` : ''}`
                  : `মাসের কিস্তি পোস্ট করুন${summary.unpostedDueCount > 0 ? ` (${summary.unpostedDueCount})` : ''}`}
              </span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs sm:text-sm font-medium text-white hover:bg-teal-800 whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>{isEn ? 'New Advance / Loan' : 'নতুন অগ্রিম / লোন'}</span>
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
            className="rounded p-0.5 hover:bg-black/5"
            aria-label={isEn ? 'Dismiss' : 'বন্ধ করুন'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Total Disbursed' : 'মোট প্রদত্ত'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">
            {formatBDT(summary.totalDisbursed, settings.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isEn ? `${summary.activeCount} active` : `${summary.activeCount}টি চলমান`}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Total Recovered' : 'মোট আদায়'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-emerald-700">
            {formatBDT(summary.totalRecovered, settings.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {summary.totalDisbursed > 0
              ? `${Math.round((summary.totalRecovered / summary.totalDisbursed) * 100)}%`
              : '0%'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Remaining Balance' : 'মোট বকেয়া'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-rose-700">
            {formatBDT(summary.totalRemaining, settings.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isEn ? 'Across active & paused' : 'চলমান ও স্থগিত মিলে'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? `Due (${monthLabel})` : `চলতি মাসের কর্তন (${monthLabel})`}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-teal-800">
            {formatBDT(summary.dueThisMonth, settings.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {summary.unpostedDueCount > 0
              ? isEn
                ? `${summary.unpostedDueCount} pending post`
                : `${summary.unpostedDueCount}টি পোস্ট বাকি`
              : isEn
                ? 'All posted / up to date'
                : 'সব হালনাগাদ'}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isEn ? 'Search ID, name, department, reason...' : 'আইডি, নাম, ডিপার্টমেন্ট বা কারণ খুঁজুন...'}
            className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:items-center">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | LoanType)}
            className="min-h-[40px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="all">{isEn ? 'All Types' : 'সকল ধরন'}</option>
            <option value="advance">{isEn ? 'Advance' : 'অগ্রিম বেতন'}</option>
            <option value="loan">{isEn ? 'Loan' : 'লোন'}</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | LoanStatus)}
            className="min-h-[40px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="all">{isEn ? 'All Status' : 'সকল অবস্থা'}</option>
            <option value="active">{isEn ? 'Active' : 'চলমান'}</option>
            <option value="paused">{isEn ? 'Paused' : 'স্থগিত'}</option>
            <option value="paid">{isEn ? 'Paid Off' : 'পরিশোধিত'}</option>
            <option value="cancelled">{isEn ? 'Cancelled' : 'বাতিল'}</option>
          </select>
        </div>
      </div>

      {/* Loans Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <Banknote className="h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-medium text-slate-700">
              {isEn ? 'No advance or loan records found' : 'কোনো অগ্রিম বা লোনের রেকর্ড নেই'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {isEn
                ? 'Issue an advance or loan to automatically deduct monthly EMI installments from payroll.'
                : 'কর্মীদের অগ্রিম বা লোন যুক্ত করলে প্রতি মাসের বেতন থেকে কিস্তি স্বয়ংক্রিয়ভাবে কর্তন হবে।'}
            </p>
            {canManage && enrichedLoans.length === 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800"
              >
                <Plus className="h-4 w-4" />
                <span>{isEn ? 'New Advance / Loan' : 'নতুন অগ্রিম / লোন'}</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="border-b border-slate-200 px-4 py-3">{isEn ? 'Employee' : 'কর্মী'}</th>
                    <th className="border-b border-slate-200 px-3 py-3">{isEn ? 'Type / Start' : 'ধরন / শুরু'}</th>
                    <th className="border-b border-slate-200 px-3 py-3 text-right">{isEn ? 'Principal' : 'মোট টাকা'}</th>
                    <th className="border-b border-slate-200 px-3 py-3 text-right">{isEn ? 'Paid' : 'আদায়'}</th>
                    <th className="border-b border-slate-200 px-3 py-3 text-right">{isEn ? 'EMI' : 'মাসিক কিস্তি'}</th>
                    <th className="border-b border-slate-200 px-3 py-3 text-right">{isEn ? 'This Month' : 'চলতি মাস'}</th>
                    <th className="border-b border-slate-200 px-3 py-3 text-right">{isEn ? 'Remaining' : 'বকেয়া'}</th>
                    <th className="border-b border-slate-200 px-3 py-3">{isEn ? 'Status' : 'অবস্থা'}</th>
                    <th className="border-b border-slate-200 px-4 py-3 text-right">{isEn ? 'Actions' : 'পদক্ষেপ'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagination.pagedItems.map((loan) => {
                    const payableBase =
                      loan.totalPayableAmount && loan.totalPayableAmount > 0
                        ? Math.max(loan.principalAmount, loan.totalPayableAmount)
                        : loan.principalAmount;
                    const pct =
                      payableBase > 0
                        ? Math.min(100, Math.round((loan.paidAmount / payableBase) * 100))
                        : 0;
                    const st = STATUS_LABELS[loan.status];
                    return (
                      <tr key={loan.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="flex flex-col">
                            <ClickableWorkerTrigger
                              employeeId={loan.employeeId}
                              label={loan.employeeName || loan.employeeId}
                              variant="name"
                              onOpenProfile={onOpenEmployeeProfile}
                              language={settings.language}
                            />
                            <span className="font-mono-num text-xs text-slate-500">
                              {loan.employeeId}
                              {loan.department ? ` · ${loan.department}` : ''}
                            </span>
                            {loan.reason && (
                              <span className="mt-0.5 max-w-[220px] truncate text-xs text-slate-500" title={loan.reason}>
                                {loan.reason}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="font-medium text-slate-800">
                            {isEn ? TYPE_LABELS[loan.loanType].en : TYPE_LABELS[loan.loanType].bn}
                          </div>
                          <div className="font-mono-num text-xs text-slate-500">{loan.startMonthKey}</div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num font-medium text-slate-900 whitespace-nowrap">
                          {formatBDT(loan.principalAmount, settings.currency)}
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div className="font-mono-num text-emerald-700">
                            {formatBDT(loan.paidAmount, settings.currency)}
                          </div>
                          <div className="mt-1 ml-auto h-1.5 w-20 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full bg-emerald-600 transition-all"
                              style={{width: `${pct}%`}}
                            />
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num text-slate-700 whitespace-nowrap">
                          {formatBDT(loan.monthlyInstallment, settings.currency)}
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          {loan.dueThisMonth > 0 ? (
                            <div>
                              <div className="font-mono-num font-medium text-teal-800">
                                {formatBDT(loan.dueThisMonth, settings.currency)}
                              </div>
                              <div
                                className={`text-[11px] ${
                                  loan.postedThisMonth ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {loan.postedThisMonth
                                  ? isEn
                                    ? 'Posted'
                                    : 'পোস্টেড'
                                  : isEn
                                    ? 'Scheduled'
                                    : 'নির্ধারিত'}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num font-semibold text-rose-700 whitespace-nowrap">
                          {formatBDT(loan.remainingBalance, settings.currency)}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-xs">
                          <span className={st.textClass}>{isEn ? st.en : st.bn}</span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setHistoryLoanId(loan.id)}
                              title={isEn ? 'Repayment History' : 'পরিশোধের ইতিহাস'}
                              aria-label={isEn ? 'Repayment History' : 'পরিশোধের ইতিহাস'}
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                            >
                              <History className="h-4 w-4" />
                            </button>
                            {canManage && loan.status !== 'cancelled' && loan.status !== 'paid' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openPayModal(loan)}
                                  title={isEn ? 'Record Payment' : 'পরিশোধ এন্ট্রি'}
                                  aria-label={isEn ? 'Record Payment' : 'পরিশোধ এন্ট্রি'}
                                  className="rounded p-1.5 text-emerald-700 hover:bg-emerald-100"
                                >
                                  <Banknote className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(loan)}
                                  title={isEn ? 'Edit EMI / Reason' : 'কিস্তি সম্পাদনা'}
                                  aria-label={isEn ? 'Edit EMI / Reason' : 'কিস্তি সম্পাদনা'}
                                  className="rounded p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleTogglePause(loan)}
                                  title={
                                    loan.status === 'paused'
                                      ? isEn
                                        ? 'Resume Deductions'
                                        : 'চালু করুন'
                                      : isEn
                                        ? 'Pause Deductions'
                                        : 'স্থগিত করুন'
                                  }
                                  aria-label={
                                    loan.status === 'paused'
                                      ? isEn
                                        ? 'Resume Deductions'
                                        : 'চালু করুন'
                                      : isEn
                                        ? 'Pause Deductions'
                                        : 'স্থগিত করুন'
                                  }
                                  className="rounded p-1.5 text-amber-700 hover:bg-amber-100"
                                >
                                  {loan.status === 'paused' ? (
                                    <Play className="h-4 w-4" />
                                  ) : (
                                    <Pause className="h-4 w-4" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCancelLoan(loan)}
                                  title={isEn ? 'Cancel Loan' : 'বাতিল করুন'}
                                  aria-label={isEn ? 'Cancel Loan' : 'বাতিল করুন'}
                                  className="rounded p-1.5 text-rose-600 hover:bg-rose-100"
                                >
                                  <Ban className="h-4 w-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="divide-y divide-slate-200 md:hidden">
              {pagination.pagedItems.map((loan) => {
                const st = STATUS_LABELS[loan.status];
                return (
                  <div key={loan.id} className="space-y-2.5 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <ClickableWorkerTrigger
                          employeeId={loan.employeeId}
                          label={loan.employeeName || loan.employeeId}
                          variant="name"
                          onOpenProfile={onOpenEmployeeProfile}
                          language={settings.language}
                        />
                        <div className="font-mono-num text-xs text-slate-500">
                          {loan.employeeId} · {isEn ? TYPE_LABELS[loan.loanType].en : TYPE_LABELS[loan.loanType].bn} · {loan.startMonthKey}
                        </div>
                      </div>
                      <span className={`text-xs ${st.textClass}`}>{isEn ? st.en : st.bn}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2.5 text-xs">
                      <div>
                        <div className="text-slate-500">{isEn ? 'Principal' : 'মোট'}</div>
                        <div className="font-mono-num font-semibold text-slate-900">
                          {formatBDT(loan.principalAmount, settings.currency)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">{isEn ? 'EMI' : 'কিস্তি'}</div>
                        <div className="font-mono-num font-semibold text-teal-800">
                          {formatBDT(loan.monthlyInstallment, settings.currency)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">{isEn ? 'Remaining' : 'বকেয়া'}</div>
                        <div className="font-mono-num font-semibold text-rose-700">
                          {formatBDT(loan.remainingBalance, settings.currency)}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setHistoryLoanId(loan.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700"
                      >
                        <History className="h-3.5 w-3.5" />
                        <span>{isEn ? 'History' : 'ইতিহাস'}</span>
                      </button>
                      {canManage && loan.status !== 'cancelled' && loan.status !== 'paid' && (
                        <>
                          <button
                            type="button"
                            onClick={() => openPayModal(loan)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-medium text-white"
                          >
                            <Banknote className="h-3.5 w-3.5" />
                            <span>{isEn ? 'Pay' : 'পরিশোধ'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(loan)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>{isEn ? 'Edit' : 'সম্পাদনা'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTogglePause(loan)}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 px-2.5 py-1.5 text-xs font-medium text-amber-800"
                          >
                            {loan.status === 'paused' ? (
                              <>
                                <Play className="h-3.5 w-3.5" />
                                <span>{isEn ? 'Resume' : 'চালু'}</span>
                              </>
                            ) : (
                              <>
                                <Pause className="h-3.5 w-3.5" />
                                <span>{isEn ? 'Pause' : 'স্থগিত'}</span>
                              </>
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-slate-200 px-3 py-2 sm:px-4">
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
          </>
        )}
      </div>

      {/* Create / Edit Loan Modal */}
      {loanModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-900">
                {editingLoan
                  ? isEn
                    ? 'Edit Advance / Loan'
                    : 'অগ্রিম / লোন সম্পাদনা'
                  : isEn
                    ? 'New Advance / Loan'
                    : 'নতুন অগ্রিম / লোন'}
              </h3>
              <button
                type="button"
                onClick={() => setLoanModalOpen(false)}
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveLoan} className="mt-4 space-y-4">
              {formError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {formError}
                </div>
              )}

              {!editingLoan && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {isEn ? 'Employee' : 'কর্মী'}
                    </label>
                    <SearchableWorkerSelect
                      employees={activeEmployees}
                      value={formEmployeeId}
                      onChange={setFormEmployeeId}
                      language={isEn ? 'en' : 'bn'}
                      placeholder={isEn ? 'Select Employee' : 'কর্মী নির্বাচন করুন'}
                      ariaLabel={isEn ? 'Employee' : 'কর্মী'}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {isEn ? 'Type' : 'ধরন'}
                      </label>
                      <select
                        value={formType}
                        onChange={(e) => setFormType(e.target.value as LoanType)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                      >
                        <option value="advance">{isEn ? 'Salary Advance' : 'অগ্রিম বেতন'}</option>
                        <option value="loan">{isEn ? 'Employee Loan (EMI)' : 'লোন (কিস্তি)'}</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {isEn ? 'Principal Amount' : 'মূল পরিমাণ'}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        required
                        value={formPrincipal}
                        onChange={(e) => {
                          setFormPrincipal(e.target.value);
                          if (!formInstallment && formType === 'advance') {
                            setFormInstallment(e.target.value);
                          }
                        }}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {isEn ? 'Flat Interest (%)' : 'ফ্ল্যাট সুদ (%)'}
                      </label>
                      <input
                        type="number"
                        step="0.25"
                        min="0"
                        max="100"
                        value={formInterestRate}
                        onChange={(e) => setFormInterestRate(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                  {Number(formInterestRate) > 0 && formTotalPayable > 0 && (
                    <p className="text-xs text-teal-800 bg-teal-50 border border-teal-100 rounded-lg px-3 py-1.5 font-mono-num">
                      {isEn
                        ? `Total Payable (Principal + ${Number(formInterestRate)}% flat): ${formatBDT(formTotalPayable, settings.currency)}`
                        : `মোট পরিশোধযোগ্য (মূল + ${Number(formInterestRate)}% সুদ): ${formatBDT(formTotalPayable, settings.currency)}`}
                    </p>
                  )}
                </>
              )}

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700">
                    {isEn ? 'Monthly Installment (EMI)' : 'মাসিক কিস্তি'}
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {[1, 2, 3, 6, 12].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => applyInstallmentPreset(m)}
                        className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                      >
                        {m}×
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={formInstallment}
                  onChange={(e) => setFormInstallment(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
                {estInstallments !== null && (
                  <p className="mt-1 text-xs text-slate-500">
                    {isEn
                      ? `Estimated duration: ~${estInstallments} month(s)`
                      : `আনুমানিক সময়কাল: ~${estInstallments} মাস`}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {isEn ? 'Start Deduction Month (YYYY-MM)' : 'কর্তন শুরুর মাস (YYYY-MM)'}
                </label>
                <input
                  type="month"
                  required
                  value={formStartMonth}
                  onChange={(e) => setFormStartMonth(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {isEn ? 'Reason / Note (Optional)' : 'কারণ / মন্তব্য (ঐচ্ছিক)'}
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={formReason}
                  onChange={(e) => setFormReason(e.target.value)}
                  placeholder={isEn ? 'e.g., Medical emergency, Eid advance' : 'যেমন: চিকিৎসা, জরুরি প্রয়োজন'}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLoanModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {busy
                    ? isEn
                      ? 'Saving...'
                      : 'সংরক্ষণ হচ্ছে...'
                    : editingLoan
                      ? isEn
                        ? 'Save Changes'
                        : 'পরিবর্তন সংরক্ষণ'
                      : isEn
                        ? 'Create Record'
                        : 'যুক্ত করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Repayment Modal */}
      {payLoan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {isEn ? 'Record Repayment' : 'পরিশোধ / কিস্তি এন্ট্রি'}
                </h3>
                <p className="text-xs text-slate-500">
                  {payLoan.employeeName || payLoan.employeeId} ({payLoan.employeeId}) ·{' '}
                  {isEn ? 'Remaining:' : 'বকেয়া:'}{' '}
                  <strong className="font-mono-num text-rose-700">
                    {formatBDT(payLoan.remainingBalance, settings.currency)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayLoan(null)}
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="mt-4 space-y-4">
              {payError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {payError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {isEn ? 'Repayment Source' : 'পরিশোধের মাধ্যম'}
                </label>
                <select
                  value={paySource}
                  onChange={(e) => setPaySource(e.target.value as LoanRepaymentSource)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  <option value="manual">{isEn ? 'Direct / Extra Payment (Cash/Bank)' : 'সরাসরি পরিশোধ (ক্যাশ / ব্যাংক)'}</option>
                  <option value="payroll" disabled={monthConfig.isLocked}>
                    {isEn
                      ? `Monthly Salary Deduction (EMI)${monthConfig.isLocked ? ' — Locked' : ''}`
                      : `মাসিক বেতন থেকে কর্তন (EMI)${monthConfig.isLocked ? ' — লক করা' : ''}`}
                  </option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Month' : 'মাস'}
                  </label>
                  <input
                    type="month"
                    required
                    value={payMonthKey}
                    onChange={(e) => setPayMonthKey(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700">
                      {isEn ? 'Amount' : 'পরিমাণ'}
                    </label>
                    <button
                      type="button"
                      onClick={() => setPayAmount(String(payLoan.remainingBalance))}
                      className="text-[11px] font-medium text-teal-700 hover:underline"
                    >
                      {isEn ? 'Full' : 'সম্পূর্ণ'}
                    </button>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    max={payLoan.remainingBalance}
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              {paySource === 'manual' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Payment Method' : 'পদ্ধতি'}
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="Cash">{isEn ? 'Cash' : 'ক্যাশ'}</option>
                    <option value="Bank Transfer">{isEn ? 'Bank Transfer' : 'ব্যাংক ট্রান্সফার'}</option>
                    <option value="MFS">{isEn ? 'MFS (bKash/Nagad)' : 'মোবাইল ব্যাংকিং'}</option>
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {isEn ? 'Note (Optional)' : 'নোট (ঐচ্ছিক)'}
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayLoan(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {busy ? (isEn ? 'Recording...' : 'সংরক্ষণ হচ্ছে...') : isEn ? 'Record Payment' : 'পরিশোধ যুক্ত করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Repayment History Modal */}
      {historyLoan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {isEn ? 'Repayment History' : 'পরিশোধের ইতিহাস'}
                </h3>
                <p className="text-xs text-slate-500">
                  {historyLoan.employeeName} ({historyLoan.employeeId}) ·{' '}
                  {isEn ? 'Paid' : 'আদায়'}:{' '}
                  <span className="font-mono-num font-semibold text-emerald-700">
                    {formatBDT(historyLoan.paidAmount, settings.currency)}
                  </span>{' '}
                  / {formatBDT(
                    historyLoan.totalPayableAmount && historyLoan.totalPayableAmount > 0
                      ? Math.max(historyLoan.principalAmount, historyLoan.totalPayableAmount)
                      : historyLoan.principalAmount,
                    settings.currency
                  )}
                  {(historyLoan.interestRatePercent || 0) > 0 && (
                    <span className="ml-1.5 text-[11px] text-slate-400">
                      ({historyLoan.interestRatePercent}% {isEn ? 'flat' : 'ফ্ল্যাট'})
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryLoanId(null)}
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4">
              {!historyLoan.repayments || historyLoan.repayments.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
                  {isEn ? 'No repayments recorded yet.' : 'এখনও কোনো পরিশোধ রেকর্ড করা হয়নি।'}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {historyLoan.repayments.map((rep) => (
                    <div key={rep.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-num font-medium text-slate-900">{rep.monthKey}</span>
                          <span className="text-xs text-slate-500">
                            {rep.source === 'payroll'
                              ? isEn
                                ? 'Salary Deduction'
                                : 'বেতন কর্তন'
                              : rep.paymentMethod || (isEn ? 'Direct Payment' : 'সরাসরি পরিশোধ')}
                          </span>
                        </div>
                        {rep.note && <div className="truncate text-xs text-slate-500">{rep.note}</div>}
                        <div className="text-[11px] text-slate-400">
                          {new Date(rep.createdAt).toLocaleDateString()}
                          {rep.recordedBy ? ` · ${rep.recordedBy}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-num font-semibold text-emerald-700">
                          {formatBDT(rep.amount, settings.currency)}
                        </span>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmUndoRep({
                                loanId: historyLoan.id,
                                repaymentId: rep.id,
                                amount: rep.amount,
                                monthKey: rep.monthKey,
                              })
                            }
                            title={isEn ? 'Undo Repayment' : 'বাতিল করুন'}
                            aria-label={isEn ? 'Undo Repayment' : 'পরিশোধ বাতিল করুন'}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            {rep.source === 'payroll' ? (
                              <RotateCcw className="h-3.5 w-3.5" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setHistoryLoanId(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {isEn ? 'Close' : 'বন্ধ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Post Month EMIs */}
      <ConfirmDialog
        open={confirmApplyMonth}
        language={settings.language}
        danger={false}
        loading={busy}
        title={isEn ? 'Post Monthly EMI Deductions' : 'মাসিক কিস্তি পোস্ট করুন'}
        message={
          isEn
            ? `Record payroll EMI deductions for all active unposted loans due in ${monthLabel}? This updates each employee's paid amount and remaining balance.`
            : `${monthLabel} মাসের সকল চলমান ও বাকি কিস্তি পরিশোধ হিসেবে রেকর্ড করবেন? এতে প্রত্যেকের বকেয়া আপডেট হবে।`
        }
        confirmLabel={isEn ? 'Post EMIs' : 'পোস্ট করুন'}
        onConfirm={handleApplyMonthEmis}
        onCancel={() => setConfirmApplyMonth(false)}
      />

      {/* Confirm Cancel Loan */}
      <ConfirmDialog
        open={Boolean(confirmCancelLoan)}
        language={settings.language}
        danger
        loading={busy}
        title={isEn ? 'Cancel Advance / Loan' : 'অগ্রিম / লোন বাতিল করুন'}
        message={
          confirmCancelLoan
            ? isEn
              ? `Cancel this ${confirmCancelLoan.loanType} for ${confirmCancelLoan.employeeName || confirmCancelLoan.employeeId}? Future payroll deductions will stop immediately.`
              : `${confirmCancelLoan.employeeName || confirmCancelLoan.employeeId}-এর এই রেকর্ডটি বাতিল করবেন? পরবর্তী মাস থেকে কিস্তি কর্তন বন্ধ হবে।`
            : ''
        }
        confirmLabel={isEn ? 'Cancel Record' : 'বাতিল করুন'}
        onConfirm={handleCancelLoan}
        onCancel={() => setConfirmCancelLoan(null)}
      />

      {/* Confirm Undo Repayment */}
      <ConfirmDialog
        open={Boolean(confirmUndoRep)}
        language={settings.language}
        danger
        loading={busy}
        title={isEn ? 'Remove Repayment Entry' : 'পরিশোধের রেকর্ড মুছুন'}
        message={
          confirmUndoRep
            ? isEn
              ? `Undo repayment of ${formatBDT(confirmUndoRep.amount, settings.currency)} (${confirmUndoRep.monthKey})? The remaining balance will increase accordingly.`
              : `${confirmUndoRep.monthKey} মাসের ${formatBDT(confirmUndoRep.amount, settings.currency)} পরিশোধের রেকর্ডটি মুছে ফেলবেন? বকেয়া সেই অনুযায়ী বৃদ্ধি পাবে।`
            : ''
        }
        confirmLabel={isEn ? 'Remove' : 'মুছে ফেলুন'}
        onConfirm={handleUndoRepayment}
        onCancel={() => setConfirmUndoRep(null)}
      />
    </div>
  );
}
