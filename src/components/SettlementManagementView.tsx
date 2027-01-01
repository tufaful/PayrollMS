import {
  AlertCircle,
  BadgeCheck,
  Calculator,
  CheckCircle2,
  Eye,
  FileCheck2,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {usePagination} from '../hooks/usePagination';
import {formatBDT} from '../shared/formatters';
import {
  round2,
  type AppSettings,
  type Employee,
  type EmployeeModuleDeepLink,
  type EmployeeSettlement,
  type SettlementPreview,
  type SettlementSeparationType,
} from '../shared/payrollEngine';
import {apiFetch, ensureReauthenticated} from '../utils/authClient';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import ConfirmDialog from './ConfirmDialog';
import SearchableWorkerSelect from './SearchableWorkerSelect';
import TablePagination from './TablePagination';
import {useToast} from './ToastProvider';

interface SettlementManagementViewProps {
  settings: AppSettings;
  employees: Employee[];
  settlements: EmployeeSettlement[];
  canManage: boolean;
  deepLink?: EmployeeModuleDeepLink | null;
  onRefresh: () => Promise<void> | void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

const SEP_LABELS: Record<SettlementSeparationType, {en: string; bn: string}> = {
  resigned: {en: 'Resigned', bn: 'পদত্যাগ'},
  terminated: {en: 'Terminated', bn: 'বরখাস্ত'},
  retired: {en: 'Retired', bn: 'অবসরপ্রাপ্ত'},
  other: {en: 'Other', bn: 'অন্যান্য'},
};

export default function SettlementManagementView({
  settings,
  employees,
  settlements,
  canManage,
  deepLink = null,
  onRefresh,
  onOpenEmployeeProfile,
}: SettlementManagementViewProps) {
  const isEn = settings.language === 'en';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'finalized'>('all');
  const [feedback, setFeedback] = useState<{type: 'success' | 'error'; text: string} | null>(null);
  const toast = useToast();
  useEffect(() => {
    if (!feedback) return;
    if (feedback.type === 'success') toast.success(feedback.text);
    else toast.error(feedback.text);
  }, [feedback, toast]);
  const [busy, setBusy] = useState(false);

  // Builder Modal
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | undefined>(undefined);
  const [empId, setEmpId] = useState('');
  const [sepType, setSepType] = useState<SettlementSeparationType>('resigned');
  const [lastWorkingDay, setLastWorkingDay] = useState(new Date().toISOString().slice(0, 10));
  const [preview, setPreview] = useState<SettlementPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Editable settlement fields
  const [workedDays, setWorkedDays] = useState('0');
  const [payableDays, setPayableDays] = useState('30');
  const [proRataBasic, setProRataBasic] = useState('0');
  const [proRataSalary, setProRataSalary] = useState('0');
  const [otAmount, setOtAmount] = useState('0');
  const [bonusAmount, setBonusAmount] = useState('0');
  const [leaveDivisor, setLeaveDivisor] = useState<30 | 26>(30);
  const [leaveDays, setLeaveDays] = useState('0');
  const [leaveEncashment, setLeaveEncashment] = useState('0');
  const [serviceBenefit, setServiceBenefit] = useState('0');
  const [pfPayoutAmount, setPfPayoutAmount] = useState('0');
  const [otherAddition, setOtherAddition] = useState('0');
  const [attendanceDed, setAttendanceDed] = useState('0');
  const [loanRecovery, setLoanRecovery] = useState('0');
  const [taxDed, setTaxDed] = useState('0');
  const [otherDed, setOtherDed] = useState('0');
  const [note, setNote] = useState('');
  const [settleLoans, setSettleLoans] = useState(true);
  const [settlePf, setSettlePf] = useState(true);
  const [deactivateEmp, setDeactivateEmp] = useState(true);
  const [builderError, setBuilderError] = useState('');

  // Voucher Modal
  const [voucher, setVoucher] = useState<EmployeeSettlement | null>(null);

  // Confirm Dialogs
  const [confirmFinalize, setConfirmFinalize] = useState<boolean>(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  useEscapeKey(builderOpen && !busy, () => setBuilderOpen(false));
  useEscapeKey(Boolean(voucher), () => setVoucher(null));

  const summary = useMemo(() => {
    let drafts = 0;
    let finalized = 0;
    let totalSettledNet = 0;
    let totalLoansRecovered = 0;
    for (const s of settlements) {
      if (s.status === 'draft') drafts++;
      else {
        finalized++;
        totalSettledNet = round2(totalSettledNet + s.netPayable);
        totalLoansRecovered = round2(totalLoansRecovered + s.loanRecoveryAmount);
      }
    }
    return {drafts, finalized, totalSettledNet, totalLoansRecovered};
  }, [settlements]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return settlements.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.employeeId.toLowerCase().includes(q) ||
        s.employeeName.toLowerCase().includes(q) ||
        s.department.toLowerCase().includes(q) ||
        s.designation.toLowerCase().includes(q)
      );
    });
  }, [settlements, search, statusFilter]);

  const pagination = usePagination(filtered, {
    initialPageSize: 25,
    resetKey: `${search}|${statusFilter}`,
  });

  const loadPreview = async (
    targetEmpId: string,
    lwd: string,
    hydrateFields = true,
    divisor: 30 | 26 = leaveDivisor
  ) => {
    if (!targetEmpId || !lwd) return;
    setPreviewLoading(true);
    setBuilderError('');
    try {
      const res = await apiFetch(
        `/api/settlements/preview?employeeId=${encodeURIComponent(targetEmpId)}&lastWorkingDay=${encodeURIComponent(lwd)}&divisor=${divisor}`
      );
      const data = (await res.json()) as {preview?: SettlementPreview; error?: string};
      if (!res.ok || !data.preview) throw new Error(data.error || (isEn ? 'Failed to compute preview.' : 'হিসাব প্রিভিউ তৈরি করা যায়নি।'));
      const p = data.preview;
      setPreview(p);
      if (hydrateFields) {
        setWorkedDays(String(p.workedDaysInMonth));
        setPayableDays(String(p.payableDaysInMonth));
        setProRataBasic(String(p.proRataBasic));
        setProRataSalary(String(p.proRataSalary));
        setOtAmount(String(p.overtimeAmount));
        setBonusAmount(String(p.bonusAmount));
        setLeaveDays(String(p.remainingAnnualLeaveDays));
        setLeaveEncashment(String(p.suggestedLeaveEncashment));
        setServiceBenefit(String(p.suggestedServiceBenefit));
        setPfPayoutAmount(String(p.pfTotalBalance || 0));
        setOtherAddition(String(p.otherAddition || 0));
        setAttendanceDed(String(p.attendanceDeduction));
        setLoanRecovery(String(p.outstandingLoanBalance));
        setTaxDed(String(p.taxDeduction || 0));
        setOtherDed(String(p.otherPayrollDeduction));
      }
    } catch (err) {
      setBuilderError(err instanceof Error ? err.message : isEn ? 'Preview failed.' : 'প্রিভিউ লোড করা যায়নি।');
    } finally {
      setPreviewLoading(false);
    }
  };

  useEffect(() => {
    if (builderOpen && !editingId && empId && lastWorkingDay) {
      loadPreview(empId, lastWorkingDay, true, leaveDivisor);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [builderOpen, empId, lastWorkingDay]);

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'settlements' || !deepLink.employeeId) return;
    setSearch(deepLink.employeeId);
    if (deepLink.openModal && canManage) {
      setEditingId(undefined);
      setEmpId(deepLink.employeeId);
      setSepType('resigned');
      const today = new Date().toISOString().slice(0, 10);
      setLastWorkingDay(today);
      setLeaveDivisor(30);
      setProRataBasic('0');
      setPfPayoutAmount('0');
      setTaxDed('0');
      setNote('');
      setSettleLoans(true);
      setSettlePf(true);
      setDeactivateEmp(true);
      setBuilderError('');
      setPreview(null);
      setBuilderOpen(true);
    }
  }, [deepLink, canManage]);

  const openNewBuilder = () => {
    const first = employees[0]?.employeeId || '';
    setEditingId(undefined);
    setEmpId(first);
    setSepType('resigned');
    const today = new Date().toISOString().slice(0, 10);
    setLastWorkingDay(today);
    setLeaveDivisor(30);
    setProRataBasic('0');
    setPfPayoutAmount('0');
    setTaxDed('0');
    setNote('');
    setSettleLoans(true);
    setSettlePf(true);
    setDeactivateEmp(true);
    setBuilderError('');
    setPreview(null);
    setBuilderOpen(true);
  };

  const openEditDraft = (s: EmployeeSettlement) => {
    const div: 30 | 26 = s.leaveEncashmentDivisor === 26 ? 26 : 30;
    setEditingId(s.id);
    setEmpId(s.employeeId);
    setSepType(s.separationType);
    setLastWorkingDay(s.lastWorkingDay);
    setWorkedDays(String(s.workedDaysInMonth));
    setPayableDays(String(s.payableDaysInMonth));
    setProRataBasic(String(s.proRataBasic));
    setProRataSalary(String(s.proRataGross));
    setOtAmount(String(s.overtimeAmount));
    setBonusAmount(String(s.bonusAmount));
    setLeaveDivisor(div);
    setLeaveDays(String(s.leaveEncashmentDays));
    setLeaveEncashment(String(s.leaveEncashmentAmount));
    setServiceBenefit(String(s.serviceBenefitAmount));
    setPfPayoutAmount(String(s.pfPayoutAmount || 0));
    setOtherAddition(String(s.otherAddition));
    setAttendanceDed(String(s.attendanceDeduction));
    setLoanRecovery(String(s.loanRecoveryAmount));
    setTaxDed(String(s.taxDeduction || 0));
    setOtherDed(String(s.otherDeduction));
    setNote(s.note);
    setSettleLoans(true);
    setSettlePf(!s.pfSettled);
    setDeactivateEmp(true);
    setBuilderError('');
    setBuilderOpen(true);
    loadPreview(s.employeeId, s.lastWorkingDay, false, div);
  };

  const handleDivisorChange = (nextDiv: 30 | 26) => {
    setLeaveDivisor(nextDiv);
    if (preview) {
      const rate = nextDiv === 26 ? preview.dailyLeaveEncashmentRate26 : preview.dailyLeaveEncashmentRate;
      setLeaveEncashment(String(round2((Number(leaveDays) || 0) * rate)));
    }
  };

  const grossTotal = round2(
    (Number(proRataSalary) || 0) +
      (Number(otAmount) || 0) +
      (Number(bonusAmount) || 0) +
      (Number(leaveEncashment) || 0) +
      (Number(serviceBenefit) || 0) +
      (Number(pfPayoutAmount) || 0) +
      (Number(otherAddition) || 0)
  );
  const deductionTotal = round2(
    (Number(attendanceDed) || 0) + (Number(loanRecovery) || 0) + (Number(taxDed) || 0) + (Number(otherDed) || 0)
  );
  const netPayableTotal = round2(grossTotal - deductionTotal);

  const submitSettlement = async (finalize: boolean) => {
    setBuilderError('');
    if (!empId) {
      setBuilderError(isEn ? 'Select an employee.' : 'একজন কর্মী নির্বাচন করুন।');
      return;
    }
    if (finalize) {
      const verified = await ensureReauthenticated({
        actionLabel: isEn ? 'Finalize F&F Settlement' : 'চূড়ান্ত হিসাব (F&F) চূড়ান্তকরণ',
      });
      if (!verified) {
        setBuilderError(isEn ? 'Identity verification was cancelled.' : 'পরিচয় যাচাই বাতিল করা হয়েছে।');
        return;
      }
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/settlements', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          id: editingId,
          employeeId: empId,
          separationType: sepType,
          lastWorkingDay,
          workedDaysInMonth: Number(workedDays) || 0,
          payableDaysInMonth: Number(payableDays) || 30,
          proRataBasic: Number(proRataBasic) || preview?.proRataBasic || 0,
          proRataGross: Number(proRataSalary) || 0,
          overtimeAmount: Number(otAmount) || 0,
          bonusAmount: Number(bonusAmount) || 0,
          leaveEncashmentDays: Number(leaveDays) || 0,
          leaveEncashmentDivisor: leaveDivisor,
          leaveEncashmentAmount: Number(leaveEncashment) || 0,
          serviceBenefitAmount: Number(serviceBenefit) || 0,
          pfPayoutAmount: Number(pfPayoutAmount) || 0,
          otherAddition: Number(otherAddition) || 0,
          attendanceDeduction: Number(attendanceDed) || 0,
          loanRecoveryAmount: Number(loanRecovery) || 0,
          taxDeduction: Number(taxDed) || 0,
          otherDeduction: Number(otherDed) || 0,
          note: note.trim(),
          finalize,
          settleLoans,
          settlePf,
          deactivateEmployee: deactivateEmp,
        }),
      });
      const data = (await res.json()) as {settlement?: EmployeeSettlement; error?: string};
      if (!res.ok || !data.settlement) throw new Error(data.error || (isEn ? 'Failed to save settlement.' : 'চূড়ান্ত হিসাব সংরক্ষণ করা যায়নি।'));

      setFeedback({
        type: 'success',
        text: finalize
          ? isEn
            ? `Final settlement completed for ${data.settlement.employeeName}.`
            : `${data.settlement.employeeName}-এর চূড়ান্ত হিসাব সম্পন্ন হয়েছে।`
          : isEn
            ? 'Settlement draft saved.'
            : 'চূড়ান্ত হিসাবের খসড়া সংরক্ষিত হয়েছে।',
      });
      setConfirmFinalize(false);
      setBuilderOpen(false);
      if (finalize) {
        setVoucher(data.settlement);
      }
      await onRefresh();
    } catch (err) {
      setBuilderError(err instanceof Error ? err.message : isEn ? 'Save failed.' : 'সংরক্ষণ ব্যর্থ হয়েছে।');
      setConfirmFinalize(false);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDraft = async () => {
    if (!confirmDeleteId) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/settlements/${confirmDeleteId}`, {method: 'DELETE'});
      const data = (await res.json()) as {error?: string};
      if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to delete draft.' : 'খসড়া হিসাব মুছে ফেলা যায়নি।'));
      setFeedback({
        type: 'success',
        text: isEn ? 'Draft settlement deleted.' : 'খসড়া হিসাবটি মুছে ফেলা হয়েছে।',
      });
      setConfirmDeleteId(null);
      await onRefresh();
    } catch (err) {
      setFeedback({type: 'error', text: err instanceof Error ? err.message : isEn ? 'Delete failed.' : 'মুছে ফেলা যায়নি।'});
      setConfirmDeleteId(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isEn ? 'Full & Final Settlement' : 'চূড়ান্ত হিসাব (Full & Final Settlement)'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {isEn
              ? 'Calculate exit salary, OT, leave encashment, service benefit, and settle outstanding loans in one step.'
              : 'কর্মী চাকরি ছাড়লে বকেয়া বেতন, ওভারটাইম, ছুটির টাকা, সার্ভিস বেনিফিট ও লোন সমন্বয় করে চূড়ান্ত বিল তৈরি করুন।'}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openNewBuilder}
            className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs sm:text-sm font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>{isEn ? 'Calculate Settlement' : 'নতুন চূড়ান্ত হিসাব'}</span>
          </button>
        )}
      </div>

      {/* Feedback */}
      {feedback && (
        <div
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm no-print ${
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

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 no-print">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Finalized Settlements' : 'সম্পন্ন চূড়ান্ত হিসাব'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-emerald-700">{summary.finalized}</div>
          <div className="mt-1 text-xs text-slate-500">{isEn ? 'Completed exits' : 'চূড়ান্ত বিল'}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Drafts' : 'খসড়া'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-amber-700">{summary.drafts}</div>
          <div className="mt-1 text-xs text-slate-500">{isEn ? 'Pending finalization' : 'চূড়ান্ত হওয়ার অপেক্ষায়'}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Total Net Paid' : 'মোট নিট পরিশোধ'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-teal-800">
            {formatBDT(summary.totalSettledNet, settings.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">{isEn ? 'Across finalized bills' : 'চূড়ান্ত বিলসমূহ'}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Loans Recovered' : 'সমন্বয়কৃত লোন'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-rose-700">
            {formatBDT(summary.totalLoansRecovered, settings.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">{isEn ? 'Settled via exit bills' : 'বিল থেকে আদায়'}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between no-print">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isEn ? 'Search ID, name, department...' : 'আইডি, নাম বা ডিপার্টমেন্ট খুঁজুন...'}
            className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'draft' | 'finalized')}
          className="min-h-[40px] w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
        >
          <option value="all">{isEn ? 'All Status' : 'সকল অবস্থা'}</option>
          <option value="draft">{isEn ? 'Draft Only' : 'শুধু খসড়া'}</option>
          <option value="finalized">{isEn ? 'Finalized Only' : 'শুধু সম্পন্ন'}</option>
        </select>
      </div>

      {/* List */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white no-print">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <FileCheck2 className="h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-medium text-slate-700">
              {isEn ? 'No settlement records found' : 'কোনো চূড়ান্ত হিসাবের রেকর্ড নেই'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {isEn
                ? 'Select an employee and their last working day to auto-calculate a Full & Final Settlement bill.'
                : 'কর্মী ও শেষ কর্মদিবস নির্বাচন করে স্বয়ংক্রিয়ভাবে চূড়ান্ত হিসাব তৈরি করুন।'}
            </p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="border-b border-slate-200 px-4 py-3">{isEn ? 'Employee' : 'কর্মী'}</th>
                    <th className="border-b border-slate-200 px-3 py-3">{isEn ? 'Separation / LWD' : 'ধরন / শেষ দিন'}</th>
                    <th className="border-b border-slate-200 px-3 py-3 text-right">{isEn ? 'Gross Payable' : 'মোট প্রাপ্য'}</th>
                    <th className="border-b border-slate-200 px-3 py-3 text-right">{isEn ? 'Deductions & Loans' : 'কর্তন ও লোন'}</th>
                    <th className="border-b border-slate-200 px-3 py-3 text-right">{isEn ? 'Net Settlement' : 'নিট প্রদেয়'}</th>
                    <th className="border-b border-slate-200 px-3 py-3">{isEn ? 'Status' : 'অবস্থা'}</th>
                    <th className="border-b border-slate-200 px-4 py-3 text-right">{isEn ? 'Actions' : 'পদক্ষেপ'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagination.pagedItems.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <ClickableWorkerTrigger
                          employeeId={s.employeeId}
                          label={s.employeeName}
                          variant="name"
                          onOpenProfile={onOpenEmployeeProfile}
                          language={settings.language}
                        />
                        <div className="font-mono-num text-xs text-slate-500">
                          {s.employeeId} · {s.department}
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="text-xs font-medium text-slate-800">
                          {isEn ? SEP_LABELS[s.separationType].en : SEP_LABELS[s.separationType].bn}
                        </div>
                        <div className="font-mono-num text-xs text-slate-500">{s.lastWorkingDay}</div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num text-slate-900 whitespace-nowrap">
                        {formatBDT(s.grossSettlement, settings.currency)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num text-rose-700 whitespace-nowrap">
                        -{formatBDT(s.totalDeduction, settings.currency)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num font-bold text-teal-800 whitespace-nowrap">
                        {formatBDT(s.netPayable, settings.currency)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-xs">
                        <span
                          className={
                            s.status === 'finalized'
                              ? 'font-medium text-emerald-700'
                              : 'font-medium text-amber-700'
                          }
                        >
                          {s.status === 'finalized'
                            ? isEn
                              ? 'Finalized'
                              : 'সম্পন্ন'
                            : isEn
                              ? 'Draft'
                              : 'খসড়া'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setVoucher(s)}
                            title={isEn ? 'View / Print Voucher' : 'ভাউচার দেখুন / প্রিন্ট'}
                            aria-label={isEn ? 'View / Print Voucher' : 'ভাউচার দেখুন / প্রিন্ট'}
                            className="rounded p-1.5 text-teal-700 hover:bg-teal-100"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          {canManage && s.status === 'draft' && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditDraft(s)}
                                title={isEn ? 'Edit / Finalize' : 'সম্পাদনা / চূড়ান্ত করুন'}
                                aria-label={isEn ? 'Edit / Finalize' : 'সম্পাদনা / চূড়ান্ত করুন'}
                                className="rounded p-1.5 text-slate-600 hover:bg-slate-200"
                              >
                                <Calculator className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(s.id)}
                                title={isEn ? 'Delete Draft' : 'খসড়া মুছুন'}
                                aria-label={isEn ? 'Delete Draft' : 'খসড়া মুছুন'}
                                className="rounded p-1.5 text-rose-600 hover:bg-rose-100"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile card list */}
            <div className="divide-y divide-slate-200 md:hidden">
              {pagination.pagedItems.map((s) => (
                <div key={`ms-${s.id}`} className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <ClickableWorkerTrigger
                        employeeId={s.employeeId}
                        label={s.employeeName}
                        variant="name"
                        onOpenProfile={onOpenEmployeeProfile}
                        language={settings.language}
                      />
                      <div className="font-mono-num text-[11px] text-slate-500 truncate">
                        {s.employeeId} · {s.department}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 text-xs font-medium ${
                        s.status === 'finalized' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {s.status === 'finalized'
                        ? isEn ? 'Finalized' : 'সম্পন্ন'
                        : isEn ? 'Draft' : 'খসড়া'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>
                      {isEn ? SEP_LABELS[s.separationType].en : SEP_LABELS[s.separationType].bn}
                    </span>
                    <span className="font-mono-num">{s.lastWorkingDay}</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2 text-center text-xs">
                    <div>
                      <div className="text-[11px] text-slate-500">{isEn ? 'Gross' : 'প্রাপ্য'}</div>
                      <div className="font-mono-num font-semibold text-slate-800">
                        {formatBDT(s.grossSettlement, settings.currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{isEn ? 'Deduction' : 'কর্তন'}</div>
                      <div className="font-mono-num font-semibold text-rose-700">
                        -{formatBDT(s.totalDeduction, settings.currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{isEn ? 'Net' : 'নিট'}</div>
                      <div className="font-mono-num font-bold text-teal-800">
                        {formatBDT(s.netPayable, settings.currency)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setVoucher(s)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-medium text-teal-800"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {isEn ? 'Voucher' : 'ভাউচার'}
                    </button>
                    {canManage && s.status === 'draft' && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditDraft(s)}
                          aria-label={isEn ? 'Edit / Finalize' : 'সম্পাদনা / চূড়ান্ত করুন'}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700"
                        >
                          <Calculator className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(s.id)}
                          aria-label={isEn ? 'Delete Draft' : 'খসড়া মুছুন'}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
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

      {/* Settlement Builder Modal */}
      {builderOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-900">
                {editingId
                  ? isEn
                    ? 'Edit Settlement Draft'
                    : 'চূড়ান্ত হিসাব সম্পাদনা'
                  : isEn
                    ? 'Calculate Full & Final Settlement'
                    : 'চূড়ান্ত হিসাব ক্যালকুলেটর'}
              </h3>
              <button
                type="button"
                onClick={() => setBuilderOpen(false)}
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {builderError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {builderError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Employee' : 'কর্মী'}
                  </label>
                  <SearchableWorkerSelect
                    employees={employees}
                    value={empId}
                    onChange={setEmpId}
                    disabled={Boolean(editingId)}
                    language={isEn ? 'en' : 'bn'}
                    placeholder={isEn ? 'Select Employee' : 'কর্মী নির্বাচন করুন'}
                    ariaLabel={isEn ? 'Employee' : 'কর্মী'}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Separation Type' : 'অব্যাহতির ধরন'}
                  </label>
                  <select
                    value={sepType}
                    onChange={(e) => setSepType(e.target.value as SettlementSeparationType)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="resigned">{isEn ? 'Resigned' : 'পদত্যাগ'}</option>
                    <option value="terminated">{isEn ? 'Terminated' : 'বরখাস্ত'}</option>
                    <option value="retired">{isEn ? 'Retired' : 'অবসর'}</option>
                    <option value="other">{isEn ? 'Other' : 'অন্যান্য'}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Last Working Day' : 'শেষ কর্মদিবস'}
                  </label>
                  <input
                    type="date"
                    value={lastWorkingDay}
                    onChange={(e) => setLastWorkingDay(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm"
                  />
                </div>
              </div>

              {preview && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
                    <span>
                      {isEn ? 'Service Tenure:' : 'চাকরিকাল:'}{' '}
                      <strong className="font-mono-num">
                        {preview.tenureYears}y {preview.tenureMonths}m
                      </strong>
                    </span>
                    <span>
                      {isEn ? 'Annual Leave Balance:' : 'অবশিষ্ট বার্ষিক ছুটি:'}{' '}
                      <strong className="font-mono-num">{preview.remainingAnnualLeaveDays}d</strong>
                    </span>
                    <span>
                      {isEn ? 'Active Loans:' : 'চলমান লোন বকেয়া:'}{' '}
                      <strong className="font-mono-num text-rose-700">
                        {formatBDT(preview.outstandingLoanBalance, settings.currency)}
                      </strong>
                    </span>
                    {(() => {
                      const empRecord = employees.find((e) => e.employeeId === empId);
                      if (empRecord?.noticePeriodDays == null) return null;
                      return (
                        <span>
                          {isEn ? 'Notice Period:' : 'নোটিশ পিরিয়ড:'}{' '}
                          <strong className="font-mono-num">
                            {empRecord.noticePeriodDays} {isEn ? 'd' : 'দিন'}
                          </strong>
                        </span>
                      );
                    })()}
                  </div>

                  {preview.hasFinalizedSettlement && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800">
                      {isEn
                        ? 'A finalized Full & Final Settlement already exists for this employee. Duplicate finalization is blocked.'
                        : 'এই কর্মীর জন্য ইতোমধ্যে একটি সম্পন্ন (Finalized) চূড়ান্ত হিসাব বিদ্যমান আছে। পুনরায় চূড়ান্ত অনুমোদন করা যাবে না।'}
                    </div>
                  )}

                  {preview.alreadyPaidStatus === 'paid' && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900">
                      {isEn
                        ? `Notice: Salary for ${preview.settlementMonthKey} is already marked Paid (${formatBDT(preview.alreadyPaidAmount, settings.currency)}). Verify Pro-Rata Salary so it is not double-paid.`
                        : `সতর্কতা: ${preview.settlementMonthKey} মাসের বেতন ইতোমধ্যে পরিশোধিত (${formatBDT(preview.alreadyPaidAmount, settings.currency)}) দেখানো আছে। ডাবল পেমেন্ট এড়াতে আনুপাতিক বেতন যাচাই করুন।`}
                    </div>
                  )}
                </div>
              )}

              {previewLoading ? (
                <div className="py-6 text-center text-sm text-slate-500">
                  {isEn ? 'Calculating employee dues...' : 'হিসাব গণনা হচ্ছে...'}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* Earnings */}
                  <div className="space-y-3 rounded-lg border border-slate-200 p-4">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                      {isEn ? 'Earnings & Benefits' : 'প্রাপ্য ও সুবিধাদি'}
                    </h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {isEn ? 'Worked Days' : 'কর্মদিবস'}
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={workedDays}
                          onChange={(e) => setWorkedDays(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {isEn ? 'Payable Days Base' : 'মাসের ভিত্তি দিন'}
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={payableDays}
                          onChange={(e) => setPayableDays(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        {isEn ? 'Pro-Rata Month Salary' : 'চলতি মাসের আনুপাতিক বেতন'}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={proRataSalary}
                        onChange={(e) => setProRataSalary(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {isEn ? 'Overtime (OT)' : 'ওভারটাইম'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={otAmount}
                          onChange={(e) => setOtAmount(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {isEn ? 'Bonus / Allowance' : 'বোনাস ও ভাতা'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={bonusAmount}
                          onChange={(e) => setBonusAmount(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3 items-end">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {isEn ? 'Encashed Leave Days' : 'অর্জিত ছুটির দিন'}
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={leaveDays}
                          onChange={(e) => {
                            setLeaveDays(e.target.value);
                            if (preview) {
                              const rate =
                                leaveDivisor === 26
                                  ? preview.dailyLeaveEncashmentRate26
                                  : preview.dailyLeaveEncashmentRate;
                              setLeaveEncashment(
                                String(round2((Number(e.target.value) || 0) * rate))
                              );
                            }
                          }}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex items-center justify-between gap-1">
                          <label className="block text-[11px] font-medium text-slate-600">
                            {isEn ? 'Leave Encashment' : 'ছুটির টাকা'}
                          </label>
                          <div className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => handleDivisorChange(30)}
                              className={`rounded px-1.5 py-0.5 font-mono-num font-semibold ${
                                leaveDivisor === 30 ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                              }`}
                            >
                              /30
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDivisorChange(26)}
                              className={`rounded px-1.5 py-0.5 font-mono-num font-semibold ${
                                leaveDivisor === 26 ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                              }`}
                            >
                              /26
                            </button>
                          </div>
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={leaveEncashment}
                          onChange={(e) => setLeaveEncashment(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {isEn ? 'Service Benefit' : 'সার্ভিস বেনিফিট'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={serviceBenefit}
                          onChange={(e) => setServiceBenefit(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {isEn ? 'PF Balance Payout' : 'প্রভিডেন্ট ফান্ড (PF)'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={pfPayoutAmount}
                          onChange={(e) => setPfPayoutAmount(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                        />
                        {preview && (preview.pfTotalBalance || 0) > 0 && (
                          <div className="mt-1 text-[11px] font-mono-num text-teal-700">
                            {isEn ? 'Emp' : 'কর্মী'}: {formatBDT(preview.pfEmployeeBalance || 0, settings.currency)} ·{' '}
                            {isEn ? 'Er' : 'কোম্পানি'}: {formatBDT(preview.pfEmployerBalance || 0, settings.currency)}
                          </div>
                        )}
                      </div>
                      <div className="col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {isEn ? 'Other Addition' : 'অন্যান্য যোগ'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={otherAddition}
                          onChange={(e) => setOtherAddition(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Deductions & Options */}
                  <div className="space-y-3 rounded-lg border border-slate-200 p-4">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-rose-700">
                      {isEn ? 'Deductions & Loan Recovery' : 'কর্তন ও লোন সমন্বয়'}
                    </h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {isEn ? 'Loan / Advance Recovery' : 'অগ্রিম / লোন বকেয়া কর্তন'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={loanRecovery}
                          onChange={(e) => setLoanRecovery(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm text-rose-700 font-semibold"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {isEn ? 'Attendance / Notice Ded.' : 'অনুপস্থিতি / নোটিশ কর্তন'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={attendanceDed}
                          onChange={(e) => setAttendanceDed(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {isEn ? 'Income Tax / TDS Ded.' : 'আয়কর / TDS কর্তন'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={taxDed}
                          onChange={(e) => setTaxDed(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">
                          {isEn ? 'Other Deduction' : 'অন্যান্য কর্তন'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={otherDed}
                          onChange={(e) => setOtherDed(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        {isEn ? 'Settlement Note' : 'মন্তব্য'}
                      </label>
                      <input
                        type="text"
                        maxLength={400}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm"
                      />
                    </div>

                    <div className="space-y-1.5 pt-1 text-xs text-slate-700">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settleLoans}
                          onChange={(e) => setSettleLoans(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-teal-700"
                        />
                        <span>
                          {isEn
                            ? 'Mark recovered loans as paid on finalize'
                            : 'চূড়ান্ত করলে লোন বকেয়া পরিশোধিত হিসেবে সমন্বয় হবে'}
                        </span>
                      </label>
                      {(Number(pfPayoutAmount) || 0) > 0 && (
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settlePf}
                            onChange={(e) => setSettlePf(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-teal-700"
                          />
                          <span>
                            {isEn
                              ? 'Clear PF Ledger balance on finalize'
                              : 'চূড়ান্ত করলে PF লেজার ব্যালেন্স শূন্য হিসেবে সমন্বয় হবে'}
                          </span>
                        </label>
                      )}
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={deactivateEmp}
                          onChange={(e) => setDeactivateEmp(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-teal-700"
                        />
                        <span>
                          {isEn
                            ? 'Mark employee Inactive on finalize'
                            : 'চূড়ান্ত করলে কর্মীর অবস্থা Inactive হবে'}
                        </span>
                      </label>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1 text-xs">
                      <div className="flex justify-between text-slate-700">
                        <span>{isEn ? 'Gross Settlement:' : 'মোট প্রাপ্য:'}</span>
                        <span className="font-mono-num font-semibold">
                          {formatBDT(grossTotal, settings.currency)}
                        </span>
                      </div>
                      <div className="flex justify-between text-rose-700">
                        <span>{isEn ? 'Total Deductions:' : 'মোট কর্তন:'}</span>
                        <span className="font-mono-num font-semibold">
                          −{formatBDT(deductionTotal, settings.currency)}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-teal-800">
                        <span>{isEn ? 'Net Payable:' : 'নিট প্রদেয়:'}</span>
                        <span className="font-mono-num">{formatBDT(netPayableTotal, settings.currency)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setBuilderOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="button"
                  disabled={busy || previewLoading}
                  onClick={() => submitSettlement(false)}
                  className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-50"
                >
                  {isEn ? 'Save Draft' : 'খসড়া সংরক্ষণ'}
                </button>
                <button
                  type="button"
                  disabled={busy || previewLoading || Boolean(preview?.hasFinalizedSettlement)}
                  onClick={() => setConfirmFinalize(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <BadgeCheck className="h-4 w-4" />
                  <span>{isEn ? 'Finalize Settlement' : 'চূড়ান্ত অনুমোদন'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Printable Voucher Modal */}
      {voucher && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-4 print:static print:inset-auto print:block print:bg-white print:p-0"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl print:max-h-none print:max-w-none print:border-0 print:shadow-none">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">{settings.factoryName}</h3>
                {settings.factoryAddress && (
                  <p className="text-xs text-slate-500">{settings.factoryAddress}</p>
                )}
                <div className="mt-2 text-sm font-bold uppercase tracking-wide text-teal-800">
                  {isEn ? 'Full & Final Settlement Statement' : 'চূড়ান্ত হিসাব বিবরণী (Full & Final)'}
                </div>
              </div>
              <div className="flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Print' : 'প্রিন্ট'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVoucher(null)}
                  aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs">
              <div>
                <div><span className="text-slate-500">{isEn ? 'Employee:' : 'নাম:'}</span> <strong>{voucher.employeeName}</strong> ({voucher.employeeId})</div>
                <div><span className="text-slate-500">{isEn ? 'Department:' : 'বিভাগ:'}</span> {voucher.department} · {voucher.designation}</div>
              </div>
              <div>
                <div><span className="text-slate-500">{isEn ? 'Joining:' : 'যোগদান:'}</span> <span className="font-mono-num">{voucher.joiningDate}</span></div>
                <div><span className="text-slate-500">{isEn ? 'Last Working Day:' : 'শেষ কর্মদিবস:'}</span> <span className="font-mono-num font-semibold">{voucher.lastWorkingDay}</span> ({isEn ? SEP_LABELS[voucher.separationType].en : SEP_LABELS[voucher.separationType].bn})</div>
              </div>
            </div>

            <div className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">
                  {isEn
                    ? `Pro-Rata Salary (${voucher.workedDaysInMonth}/${voucher.payableDaysInMonth} days)`
                    : `আনুপাতিক বেতন (${voucher.workedDaysInMonth}/${voucher.payableDaysInMonth} দিন)`}
                </span>
                <span className="font-mono-num">{formatBDT(voucher.proRataGross, settings.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{isEn ? 'Overtime Payable' : 'ওভারটাইম প্রাপ্য'}</span>
                <span className="font-mono-num">{formatBDT(voucher.overtimeAmount, settings.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{isEn ? 'Bonus & Allowances' : 'বোনাস ও ভাতা'}</span>
                <span className="font-mono-num">{formatBDT(voucher.bonusAmount, settings.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">
                  {isEn
                    ? `Annual Leave Encashment (${voucher.leaveEncashmentDays} days · Basic ÷ ${voucher.leaveEncashmentDivisor || 30})`
                    : `অবশিষ্ট ছুটির টাকা (${voucher.leaveEncashmentDays} দিন · মূল বেতন ÷ ${voucher.leaveEncashmentDivisor || 30})`}
                </span>
                <span className="font-mono-num">{formatBDT(voucher.leaveEncashmentAmount, settings.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{isEn ? 'Service Benefit / Gratuity' : 'সার্ভিস বেনিফিট'}</span>
                <span className="font-mono-num">{formatBDT(voucher.serviceBenefitAmount, settings.currency)}</span>
              </div>
              {(voucher.pfPayoutAmount || 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">{isEn ? 'Provident Fund (PF) Payout' : 'প্রভিডেন্ট ফান্ড (PF) প্রদান'}</span>
                  <span className="font-mono-num">{formatBDT(voucher.pfPayoutAmount || 0, settings.currency)}</span>
                </div>
              )}
              {voucher.otherAddition > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">{isEn ? 'Other Addition' : 'অন্যান্য প্রাপ্য'}</span>
                  <span className="font-mono-num">{formatBDT(voucher.otherAddition, settings.currency)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold text-slate-900">
                <span>{isEn ? 'Gross Payable' : 'মোট প্রাপ্য'}</span>
                <span className="font-mono-num">{formatBDT(voucher.grossSettlement, settings.currency)}</span>
              </div>

              <div className="flex justify-between text-rose-700">
                <span>{isEn ? 'Advance / Loan Recovery' : 'অগ্রিম / লোন কর্তন'}</span>
                <span className="font-mono-num">-{formatBDT(voucher.loanRecoveryAmount, settings.currency)}</span>
              </div>
              {voucher.attendanceDeduction > 0 && (
                <div className="flex justify-between text-rose-700">
                  <span>{isEn ? 'Notice / Attendance Deduction' : 'অনুপস্থিতি / নোটিশ কর্তন'}</span>
                  <span className="font-mono-num">-{formatBDT(voucher.attendanceDeduction, settings.currency)}</span>
                </div>
              )}
              {(voucher.taxDeduction || 0) > 0 && (
                <div className="flex justify-between text-rose-700">
                  <span>{isEn ? 'Income Tax / TDS Deduction' : 'আয়কর / TDS কর্তন'}</span>
                  <span className="font-mono-num">-{formatBDT(voucher.taxDeduction || 0, settings.currency)}</span>
                </div>
              )}
              {voucher.otherDeduction > 0 && (
                <div className="flex justify-between text-rose-700">
                  <span>{isEn ? 'Other Deduction' : 'অন্যান্য কর্তন'}</span>
                  <span className="font-mono-num">-{formatBDT(voucher.otherDeduction, settings.currency)}</span>
                </div>
              )}

              <div className="flex justify-between border-t-2 border-slate-800 pt-2 text-base font-bold text-teal-800">
                <span>{isEn ? 'Net Full & Final Payable' : 'চূড়ান্ত নিট প্রদেয়'}</span>
                <span className="font-mono-num">{formatBDT(voucher.netPayable, settings.currency)}</span>
              </div>

              {voucher.note && (
                <div className="pt-2 text-xs text-slate-600">
                  {isEn ? 'Note:' : 'মন্তব্য:'} {voucher.note}
                </div>
              )}
            </div>

            <div className="mt-10 grid grid-cols-3 gap-6 pt-6 text-center text-xs text-slate-600">
              <div className="border-t border-slate-400 pt-1.5">
                {isEn ? 'Prepared By (HR/Accounts)' : 'প্রস্তুতকারী (এইচআর/হিসাব)'}
              </div>
              <div className="border-t border-slate-400 pt-1.5">
                {isEn ? 'Approved By' : 'অনুমোদনকারী'}
              </div>
              <div className="border-t border-slate-400 pt-1.5">
                {isEn ? 'Employee Signature' : 'কর্মীর স্বাক্ষর'}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmFinalize}
        language={settings.language}
        danger={false}
        loading={busy}
        title={isEn ? 'Finalize Full & Final Settlement' : 'চূড়ান্ত হিসাব অনুমোদন করুন'}
        message={
          isEn
            ? `Finalize this settlement (Net: ${formatBDT(netPayableTotal, settings.currency)})?${settleLoans ? ' Recovered loan balances will be marked paid.' : ''}${deactivateEmp ? ' Employee will be marked Inactive.' : ''}`
            : `এই চূড়ান্ত হিসাবটি (নিট: ${formatBDT(netPayableTotal, settings.currency)}) সম্পন্ন করবেন? চূড়ান্ত হলে আর পরিবর্তন করা যাবে না।`
        }
        confirmLabel={isEn ? 'Finalize Now' : 'চূড়ান্ত করুন'}
        onConfirm={() => submitSettlement(true)}
        onCancel={() => setConfirmFinalize(false)}
      />

      <ConfirmDialog
        open={confirmDeleteId !== null}
        language={settings.language}
        danger
        loading={busy}
        title={isEn ? 'Delete Draft Settlement' : 'খসড়া হিসাব মুছুন'}
        message={isEn ? 'Delete this draft settlement record?' : 'এই খসড়া হিসাবটি মুছে ফেলবেন?'}
        onConfirm={handleDeleteDraft}
        onCancel={() => setConfirmDeleteId(null)}
      />
    </div>
  );
}
