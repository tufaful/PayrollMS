import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {usePagination} from '../hooks/usePagination';
import {formatBDT} from '../shared/formatters';
import {
  calculateGrossSalary,
  getEmployeeGradeVariance,
  round2,
  type AppSettings,
  type Department,
  type Designation,
  type Employee,
  type EmployeeIncrementRecord,
  type EmployeeModuleDeepLink,
  type IncrementChangeType,
  type IncrementStatus,
  type SalaryGrade,
} from '../shared/payrollEngine';
import {apiFetch} from '../utils/authClient';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import ConfirmDialog from './ConfirmDialog';
import SearchableWorkerSelect from './SearchableWorkerSelect';
import TablePagination from './TablePagination';
import {useToast} from './ToastProvider';

interface IncrementManagementViewProps {
  settings: AppSettings;
  employees: Employee[];
  departments: Department[];
  designations: Designation[];
  salaryGrades: SalaryGrade[];
  increments: EmployeeIncrementRecord[];
  canManage: boolean;
  deepLink?: EmployeeModuleDeepLink | null;
  onRefresh: () => Promise<void> | void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

const CHANGE_TYPE_LABELS: Record<IncrementChangeType, {en: string; bn: string; textClass: string}> = {
  increment: {en: 'Salary Increment', bn: 'বেতন বৃদ্ধি', textClass: 'text-emerald-700 font-medium'},
  promotion: {en: 'Promotion', bn: 'পদোন্নতি', textClass: 'text-teal-700 font-medium'},
  both: {en: 'Increment & Promotion', bn: 'বেতন বৃদ্ধি ও পদোন্নতি', textClass: 'text-indigo-700 font-medium'},
  transfer: {en: 'Dept. Transfer', bn: 'বিভাগ পরিবর্তন', textClass: 'text-amber-700 font-medium'},
};

export default function IncrementManagementView({
  settings,
  employees,
  departments,
  designations,
  salaryGrades,
  increments,
  canManage,
  deepLink = null,
  onRefresh,
  onOpenEmployeeProfile,
}: IncrementManagementViewProps) {
  const isEn = settings.language === 'en';
  const todayStr = new Date().toISOString().slice(0, 10);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | IncrementChangeType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | IncrementStatus>('all');

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'increments' || !deepLink.employeeId) return;
    setSearch(deepLink.employeeId);
  }, [deepLink]);
  const [feedback, setFeedback] = useState<{type: 'success' | 'error'; text: string} | null>(null);
  const toast = useToast();
  useEffect(() => {
    if (!feedback) return;
    if (feedback.type === 'success') toast.success(feedback.text);
    else toast.error(feedback.text);
  }, [feedback, toast]);
  const [busy, setBusy] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [formEmpId, setFormEmpId] = useState('');
  const [formType, setFormType] = useState<IncrementChangeType>('increment');
  const [formDate, setFormDate] = useState(todayStr);
  const [formBasic, setFormBasic] = useState('0');
  const [formHouseRent, setFormHouseRent] = useState('0');
  const [formMedical, setFormMedical] = useState('0');
  const [formTransport, setFormTransport] = useState('0');
  const [formOtherAllow, setFormOtherAllow] = useState('0');
  const [formDesig, setFormDesig] = useState('');
  const [formDept, setFormDept] = useState('');
  const [formGradeId, setFormGradeId] = useState<string>('');
  const [formReason, setFormReason] = useState('');
  const [formApplyProfile, setFormApplyProfile] = useState(true);
  const [formSchedule, setFormSchedule] = useState(false);
  const [formError, setFormError] = useState('');
  useEffect(() => {
    if (formError) toast.error(formError);
  }, [formError, toast]);

  const [letterRecord, setLetterRecord] = useState<EmployeeIncrementRecord | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    id: number;
    action: 'delete' | 'apply' | 'revert';
    label: string;
  } | null>(null);

  useEscapeKey(modalOpen && !busy, () => setModalOpen(false));
  useEscapeKey(Boolean(letterRecord), () => setLetterRecord(null));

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

  const summary = useMemo(() => {
    let salaryIncCount = 0;
    let promoCount = 0;
    let totalMonthlyGain = 0;
    for (const r of increments) {
      if (r.newGross > r.prevGross) {
        salaryIncCount++;
        totalMonthlyGain = round2(totalMonthlyGain + (r.newGross - r.prevGross));
      }
      if (r.changeType === 'promotion' || r.changeType === 'both' || r.newDesignation !== r.prevDesignation) {
        promoCount++;
      }
    }
    return {
      total: increments.length,
      salaryIncCount,
      promoCount,
      totalMonthlyGain,
    };
  }, [increments]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return increments.filter((r) => {
      if (typeFilter !== 'all' && r.changeType !== typeFilter) return false;
      if (statusFilter !== 'all' && (r.status || 'applied') !== statusFilter) return false;
      if (!q) return true;
      const emp = empById.get(r.employeeId);
      const name = r.employeeName || emp?.name || '';
      return (
        r.employeeId.toLowerCase().includes(q) ||
        name.toLowerCase().includes(q) ||
        r.prevDesignation.toLowerCase().includes(q) ||
        r.newDesignation.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q)
      );
    });
  }, [increments, search, typeFilter, statusFilter, empById]);

  const pagination = usePagination(filtered, {
    initialPageSize: 25,
    resetKey: `${search}|${typeFilter}|${statusFilter}`,
  });

  const populateFromEmployee = (empId: string) => {
    setFormEmpId(empId);
    const emp = empById.get(empId);
    if (!emp) return;
    setFormBasic(String(emp.basicSalary));
    setFormHouseRent(String(emp.houseRent));
    setFormMedical(String(emp.medicalAllowance));
    setFormTransport(String(emp.transportAllowance));
    setFormOtherAllow(String(emp.otherAllowance));
    setFormDesig(emp.designation);
    setFormDept(emp.department);
    setFormGradeId(emp.salaryGradeId ? String(emp.salaryGradeId) : '');
  };

  const openModal = () => {
    const first = activeEmployees[0]?.employeeId || employees[0]?.employeeId || '';
    populateFromEmployee(first);
    setFormType('increment');
    setFormDate(todayStr);
    setFormReason('');
    setFormApplyProfile(true);
    setFormSchedule(false);
    setFormError('');
    setModalOpen(true);
  };

  const applyPctRaise = (pct: number) => {
    const emp = empById.get(formEmpId);
    if (!emp) return;
    const factor = 1 + pct / 100;
    const nextBasic = Math.round(emp.basicSalary * factor);
    const nextHouse = Math.round(emp.houseRent * factor);
    setFormBasic(String(nextBasic));
    setFormHouseRent(String(nextHouse));
  };

  const applyGradePreset = (gradeIdStr: string) => {
    setFormGradeId(gradeIdStr);
    const gId = Number(gradeIdStr);
    if (!gId) return;
    const grade = salaryGrades.find((g) => g.id === gId);
    if (!grade) return;
    setFormBasic(String(grade.basicSalary));
    setFormHouseRent(String(grade.houseRent));
    setFormMedical(String(grade.medicalAllowance));
    setFormTransport(String(grade.transportAllowance));
    setFormOtherAllow(String(grade.otherAllowance));
  };

  const selectedEmp = empById.get(formEmpId);
  const newGrossPreview = round2(
    (Number(formBasic) || 0) +
      (Number(formHouseRent) || 0) +
      (Number(formMedical) || 0) +
      (Number(formTransport) || 0) +
      (Number(formOtherAllow) || 0)
  );
  const prevGrossPreview = selectedEmp ? calculateGrossSalary(selectedEmp) : 0;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!formEmpId) {
      setFormError(isEn ? 'Select an employee.' : 'একজন কর্মী নির্বাচন করুন।');
      return;
    }
    const isFutureSchedule = formSchedule && formDate > todayStr;
    setBusy(true);
    try {
      const res = await apiFetch('/api/increments', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId: formEmpId,
          changeType: formType,
          effectiveDate: formDate,
          newBasic: Number(formBasic) || 0,
          newHouseRent: Number(formHouseRent) || 0,
          newMedical: Number(formMedical) || 0,
          newTransport: Number(formTransport) || 0,
          newOtherAllowance: Number(formOtherAllow) || 0,
          newDesignation: formDesig,
          newDepartment: formDept,
          newSalaryGradeId: formGradeId ? Number(formGradeId) : null,
          reason: formReason.trim(),
          applyToProfile: isFutureSchedule ? false : formApplyProfile,
          scheduleForEffectiveDate: isFutureSchedule,
        }),
      });
      const data = (await res.json()) as {increment?: EmployeeIncrementRecord; error?: string};
      if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to save increment record.' : 'বেতন বৃদ্ধি রেকর্ড সংরক্ষণ করা যায়নি।'));
      setFeedback({
        type: 'success',
        text: isFutureSchedule
          ? isEn
            ? `Scheduled increment/promotion for ${formDate}.`
            : `${formDate} তারিখের জন্য বেতন বৃদ্ধি / পদোন্নতি নির্ধারিত হয়েছে।`
          : formApplyProfile
            ? isEn
              ? 'Increment / promotion recorded and applied to employee profile.'
              : 'বেতন বৃদ্ধি / পদোন্নতি সংরক্ষণ ও কর্মীর প্রোফাইলে প্রয়োগ করা হয়েছে।'
            : isEn
              ? 'Historical increment / promotion record added.'
              : 'ইতিহাস রেকর্ড হিসেবে সংরক্ষণ করা হয়েছে।',
      });
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : isEn ? 'Save failed.' : 'সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmedAction = async () => {
    if (!confirmAction) return;
    setBusy(true);
    try {
      if (confirmAction.action === 'delete') {
        const res = await apiFetch(`/api/increments/${confirmAction.id}`, {method: 'DELETE'});
        const data = (await res.json()) as {error?: string};
        if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to delete record.' : 'রেকর্ড মুছে ফেলা যায়নি।'));
        setFeedback({
          type: 'success',
          text: isEn ? 'History entry deleted.' : 'ইতিহাস রেকর্ডটি মুছে ফেলা হয়েছে।',
        });
      } else if (confirmAction.action === 'apply') {
        const res = await apiFetch(`/api/increments/${confirmAction.id}/apply`, {method: 'POST'});
        const data = (await res.json()) as {error?: string};
        if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to apply scheduled increment.' : 'নির্ধারিত পরিবর্তন প্রয়োগ করা যায়নি।'));
        setFeedback({
          type: 'success',
          text: isEn
            ? 'Scheduled revision applied to employee profile.'
            : 'নির্ধারিত পরিবর্তন কর্মীর প্রোফাইলে প্রয়োগ করা হয়েছে।',
        });
      } else {
        const res = await apiFetch(`/api/increments/${confirmAction.id}/revert`, {method: 'POST'});
        const data = (await res.json()) as {error?: string};
        if (!res.ok) throw new Error(data.error || (isEn ? 'Failed to revert increment.' : 'পরিবর্তন বাতিল করা যায়নি।'));
        setFeedback({
          type: 'success',
          text: isEn
            ? 'Increment reverted and previous salary/role restored.'
            : 'পরিবর্তনটি বাতিল করে পূর্বের বেতন ও পদবি পুনরুদ্ধার করা হয়েছে।',
        });
      }
      setConfirmAction(null);
      await onRefresh();
    } catch (err) {
      setFeedback({type: 'error', text: err instanceof Error ? err.message : isEn ? 'Action failed.' : 'অপারেশন ব্যর্থ হয়েছে।'});
      setConfirmAction(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isEn ? 'Increments & Promotion History' : 'বেতন বৃদ্ধি ও পদোন্নতি ইতিহাস'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {isEn
              ? 'Full audit timeline of salary revisions, promotions, grade upgrades, and transfers.'
              : 'কর্মীদের বেতন বৃদ্ধি, পদোন্নতি, গ্রেড পরিবর্তন ও বিভাগ বদলের পূর্ণাঙ্গ রেকর্ড।'}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openModal}
            className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs sm:text-sm font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>{isEn ? 'New Increment / Promotion' : 'নতুন ইনক্রিমেন্ট / পদোন্নতি'}</span>
          </button>
        )}
      </div>

      {/* Feedback */}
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
            {isEn ? 'Total Revisions' : 'মোট পরিবর্তন রেকর্ড'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">{summary.total}</div>
          <div className="mt-1 text-xs text-slate-500">{isEn ? 'Recorded events' : 'সংরক্ষিত এন্ট্রি'}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Salary Increments' : 'বেতন বৃদ্ধি'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-emerald-700">{summary.salaryIncCount}</div>
          <div className="mt-1 text-xs text-slate-500">{isEn ? 'Upward revisions' : 'বেতন বৃদ্ধির সংখ্যা'}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Promotions' : 'পদোন্নতি'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-teal-800">{summary.promoCount}</div>
          <div className="mt-1 text-xs text-slate-500">{isEn ? 'Designation upgrades' : 'পদবি পরিবর্তন'}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Net Gross Increase' : 'মোট গ্রস বৃদ্ধি'}
          </div>
          <div className="mt-1 font-mono-num text-xl font-bold text-indigo-700">
            +{formatBDT(summary.totalMonthlyGain, settings.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">{isEn ? 'Cumulative monthly impact' : 'মাসিক বেতন পার্থক্য'}</div>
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
            placeholder={isEn ? 'Search employee, designation, reason...' : 'কর্মী, পদবি বা কারণ খুঁজুন...'}
            className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:items-center">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | IncrementChangeType)}
            className="min-h-[40px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="all">{isEn ? 'All Change Types' : 'সকল ধরন'}</option>
            <option value="increment">{isEn ? 'Salary Increment' : 'বেতন বৃদ্ধি'}</option>
            <option value="promotion">{isEn ? 'Promotion' : 'পদোন্নতি'}</option>
            <option value="both">{isEn ? 'Increment & Promotion' : 'উভয়ই'}</option>
            <option value="transfer">{isEn ? 'Transfer' : 'বিভাগ পরিবর্তন'}</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | IncrementStatus)}
            className="min-h-[40px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="all">{isEn ? 'All Status' : 'সকল অবস্থা'}</option>
            <option value="applied">{isEn ? 'Applied' : 'কার্যকর'}</option>
            <option value="scheduled">{isEn ? 'Scheduled' : 'নির্ধারিত'}</option>
            <option value="reverted">{isEn ? 'Reverted' : 'বাতিল/রিভার্ট'}</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <TrendingUp className="h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-medium text-slate-700">
              {isEn ? 'No increment or promotion history yet' : 'এখনও কোনো বেতন বৃদ্ধি বা পদোন্নতির ইতিহাস নেই'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {isEn
                ? 'Records are logged automatically when employee salary/designation is edited, or created directly here.'
                : 'কর্মীর বেতন বা পদবি পরিবর্তন করলে স্বয়ংক্রিয়ভাবে অথবা এখান থেকে সরাসরি রেকর্ড তৈরি করা যাবে।'}
            </p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="border-b border-slate-200 px-4 py-3">{isEn ? 'Effective Date' : 'কার্যকর তারিখ'}</th>
                    <th className="border-b border-slate-200 px-3 py-3">{isEn ? 'Employee' : 'কর্মী'}</th>
                    <th className="border-b border-slate-200 px-3 py-3">{isEn ? 'Change Type' : 'ধরন'}</th>
                    <th className="border-b border-slate-200 px-3 py-3">{isEn ? 'Designation / Dept' : 'পদবি / বিভাগ'}</th>
                    <th className="border-b border-slate-200 px-3 py-3 text-right">{isEn ? 'Gross Revision' : 'গ্রস বেতন পরিবর্তন'}</th>
                    <th className="border-b border-slate-200 px-3 py-3">{isEn ? 'Reason' : 'কারণ'}</th>
                    <th className="border-b border-slate-200 px-4 py-3 text-right">{isEn ? 'Action' : 'পদক্ষেপ'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagination.pagedItems.map((rec) => {
                    const diff = round2(rec.newGross - rec.prevGross);
                    const pct = rec.prevGross > 0 ? round2((diff / rec.prevGross) * 100) : 0;
                    const ct = CHANGE_TYPE_LABELS[rec.changeType];
                    const recStatus = rec.status || 'applied';
                    const empName = rec.employeeName || empById.get(rec.employeeId)?.name || rec.employeeId;
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono-num text-xs font-medium text-slate-700 whitespace-nowrap">
                          <div>{rec.effectiveDate}</div>
                          <div
                            className={`font-sans text-[11px] font-medium ${
                              recStatus === 'scheduled'
                                ? 'text-amber-700'
                                : recStatus === 'reverted'
                                  ? 'text-slate-500'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {recStatus === 'scheduled'
                              ? isEn
                                ? 'Scheduled'
                                : 'নির্ধারিত'
                              : recStatus === 'reverted'
                                ? isEn
                                  ? 'Reverted'
                                  : 'রিভার্টকৃত'
                                : isEn
                                  ? 'Applied'
                                  : 'কার্যকর'}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <ClickableWorkerTrigger
                            employeeId={rec.employeeId}
                            label={empName}
                            variant="name"
                            onOpenProfile={onOpenEmployeeProfile}
                            language={settings.language}
                          />
                          <div className="font-mono-num text-xs text-slate-500">{rec.employeeId}</div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-xs">
                          <span className={ct.textClass}>{isEn ? ct.en : ct.bn}</span>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-700">
                          {rec.prevDesignation !== rec.newDesignation ? (
                            <div className="flex items-center gap-1 flex-wrap">
                              <span className="text-slate-500">{rec.prevDesignation}</span>
                              <ArrowRight className="h-3 w-3 text-slate-400" />
                              <span className="font-semibold text-teal-800">{rec.newDesignation}</span>
                            </div>
                          ) : (
                            <span>{rec.newDesignation}</span>
                          )}
                          {rec.prevDepartment !== rec.newDepartment && (
                            <div className="mt-0.5 text-[11px] text-amber-700">
                              {rec.prevDepartment} → {rec.newDepartment}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <div className="font-mono-num text-xs text-slate-500">
                            {formatBDT(rec.prevGross, settings.currency)} →{' '}
                            <strong className="text-slate-900">{formatBDT(rec.newGross, settings.currency)}</strong>
                          </div>
                          {diff !== 0 && (
                            <div
                              className={`font-mono-num text-xs font-semibold ${
                                diff > 0 ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {diff > 0 ? '+' : ''}
                              {formatBDT(diff, settings.currency)} ({diff > 0 ? '+' : ''}
                              {pct}%)
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600 max-w-[200px] truncate" title={rec.reason}>
                          {rec.reason || '—'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setLetterRecord(rec)}
                              title={isEn ? 'Print Letter' : 'চিঠি প্রিন্ট'}
                              aria-label={isEn ? 'Print Letter' : 'চিঠি প্রিন্ট'}
                              className="rounded p-1.5 text-teal-700 hover:bg-teal-100"
                            >
                              <Printer className="h-4 w-4" />
                            </button>
                            {canManage && recStatus === 'scheduled' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmAction({
                                    id: rec.id,
                                    action: 'apply',
                                    label: empName,
                                  })
                                }
                                title={isEn ? 'Apply Now' : 'এখনই কার্যকর করুন'}
                                aria-label={isEn ? 'Apply Now' : 'এখনই কার্যকর করুন'}
                                className="rounded p-1.5 text-emerald-700 hover:bg-emerald-100"
                              >
                                <Play className="h-4 w-4" />
                              </button>
                            )}
                            {canManage && recStatus === 'applied' && rec.appliedToProfile && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmAction({
                                    id: rec.id,
                                    action: 'revert',
                                    label: empName,
                                  })
                                }
                                title={isEn ? 'Revert Increment' : 'রিভার্ট করুন'}
                                aria-label={isEn ? 'Revert Increment' : 'রিভার্ট করুন'}
                                className="rounded p-1.5 text-amber-700 hover:bg-amber-100"
                              >
                                <RotateCcw className="h-4 w-4" />
                              </button>
                            )}
                            {canManage && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmAction({
                                    id: rec.id,
                                    action: 'delete',
                                    label: empName,
                                  })
                                }
                                title={isEn ? 'Delete Log' : 'মুছে ফেলুন'}
                                aria-label={isEn ? 'Delete Log' : 'মুছে ফেলুন'}
                                className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-4 w-4" />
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

            {/* Mobile card list */}
            <div className="divide-y divide-slate-200 md:hidden">
              {pagination.pagedItems.map((rec) => {
                const diff = round2(rec.newGross - rec.prevGross);
                const pct = rec.prevGross > 0 ? round2((diff / rec.prevGross) * 100) : 0;
                const ct = CHANGE_TYPE_LABELS[rec.changeType];
                const recStatus = rec.status || 'applied';
                const empName = rec.employeeName || empById.get(rec.employeeId)?.name || rec.employeeId;
                return (
                  <div key={`mi-${rec.id}`} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <ClickableWorkerTrigger
                          employeeId={rec.employeeId}
                          label={empName}
                          variant="name"
                          onOpenProfile={onOpenEmployeeProfile}
                          language={settings.language}
                        />
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {rec.employeeId} · {rec.effectiveDate}
                        </div>
                      </div>
                      <span className={`shrink-0 text-xs ${ct.textClass}`}>
                        {isEn ? ct.en : ct.bn}
                      </span>
                    </div>

                    <div className="text-xs text-slate-700">
                      {rec.prevDesignation !== rec.newDesignation ? (
                        <span className="font-medium">
                          {rec.prevDesignation} →{' '}
                          <span className="text-teal-800">{rec.newDesignation}</span>
                        </span>
                      ) : (
                        <span>{rec.newDesignation}</span>
                      )}
                      {rec.prevDepartment !== rec.newDepartment && (
                        <span className="ml-2 text-[11px] text-amber-700">
                          ({rec.prevDepartment} → {rec.newDepartment})
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                      <span className="font-mono-num text-slate-600">
                        {formatBDT(rec.prevGross, settings.currency)} →{' '}
                        <strong className="text-slate-900">
                          {formatBDT(rec.newGross, settings.currency)}
                        </strong>
                      </span>
                      {diff !== 0 && (
                        <span
                          className={`font-mono-num font-semibold ${
                            diff > 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {diff > 0 ? '+' : ''}
                          {formatBDT(diff, settings.currency)} ({diff > 0 ? '+' : ''}
                          {pct}%)
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-medium ${
                          recStatus === 'scheduled'
                            ? 'text-amber-700'
                            : recStatus === 'reverted'
                              ? 'text-slate-500'
                              : 'text-emerald-700'
                        }`}
                      >
                        {recStatus === 'scheduled'
                          ? isEn ? 'Scheduled' : 'নির্ধারিত'
                          : recStatus === 'reverted'
                            ? isEn ? 'Reverted' : 'রিভার্টকৃত'
                            : isEn ? 'Applied' : 'কার্যকর'}
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setLetterRecord(rec)}
                          aria-label={isEn ? 'Print Letter' : 'চিঠি প্রিন্ট'}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-teal-200 bg-teal-50 text-teal-700"
                        >
                          <Printer className="h-4 w-4" />
                        </button>
                        {canManage && recStatus === 'scheduled' && (
                          <button
                            type="button"
                            onClick={() => setConfirmAction({id: rec.id, action: 'apply', label: empName})}
                            aria-label={isEn ? 'Apply Now' : 'এখনই কার্যকর করুন'}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700"
                          >
                            <Play className="h-4 w-4" />
                          </button>
                        )}
                        {canManage && recStatus === 'applied' && rec.appliedToProfile && (
                          <button
                            type="button"
                            onClick={() => setConfirmAction({id: rec.id, action: 'revert', label: empName})}
                            aria-label={isEn ? 'Revert Increment' : 'রিভার্ট করুন'}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>
                        )}
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => setConfirmAction({id: rec.id, action: 'delete', label: empName})}
                            aria-label={isEn ? 'Delete Log' : 'মুছে ফেলুন'}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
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

      {/* Create Increment Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-slate-900">
                {isEn ? 'Record Increment / Promotion' : 'বেতন বৃদ্ধি / পদোন্নতি যুক্ত করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              {formError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Employee' : 'কর্মী'}
                  </label>
                  <SearchableWorkerSelect
                    employees={employees}
                    value={formEmpId}
                    onChange={populateFromEmployee}
                    language={isEn ? 'en' : 'bn'}
                    placeholder={isEn ? 'Select Employee' : 'কর্মী নির্বাচন করুন'}
                    ariaLabel={isEn ? 'Employee' : 'কর্মী'}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Effective Date' : 'কার্যকর তারিখ'}
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono-num text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Change Type' : 'পরিবর্তনের ধরন'}
                  </label>
                  <select
                    value={formType}
                    onChange={(e) => setFormType(e.target.value as IncrementChangeType)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="increment">{isEn ? 'Salary Increment' : 'বেতন বৃদ্ধি'}</option>
                    <option value="promotion">{isEn ? 'Promotion' : 'পদোন্নতি'}</option>
                    <option value="both">{isEn ? 'Increment & Promotion' : 'উভয়ই'}</option>
                    <option value="transfer">{isEn ? 'Transfer' : 'বিভাগ পরিবর্তন'}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'New Designation' : 'নতুন পদবি'}
                  </label>
                  <select
                    value={formDesig}
                    onChange={(e) => setFormDesig(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    {designations.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'New Department' : 'নতুন বিভাগ'}
                  </label>
                  <select
                    value={formDept}
                    onChange={(e) => setFormDept(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Grade & Quick Raise */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-700">
                    {isEn ? 'Salary Grade:' : 'বেতন গ্রেড:'}
                  </span>
                  <select
                    value={formGradeId}
                    onChange={(e) => applyGradePreset(e.target.value)}
                    className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                  >
                    <option value="">{isEn ? 'Custom / Keep' : 'কাস্টম'}</option>
                    {salaryGrades.map((g) => (
                      <option key={g.id} value={String(g.id)}>
                        {g.gradeName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-xs text-slate-500 mr-1">{isEn ? 'Quick raise:' : 'দ্রুত বৃদ্ধি:'}</span>
                  {[5, 10, 15, 20].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => applyPctRaise(pct)}
                      className="rounded border border-teal-200 bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800 hover:bg-teal-100"
                    >
                      +{pct}%
                    </button>
                  ))}
                </div>
                {formGradeId && (() => {
                  const selectedG = salaryGrades.find((g) => String(g.id) === formGradeId);
                  if (!selectedG) return null;
                  const gv = getEmployeeGradeVariance(
                    {
                      basicSalary: Number(formBasic) || 0,
                      houseRent: Number(formHouseRent) || 0,
                      medicalAllowance: Number(formMedical) || 0,
                      transportAllowance: Number(formTransport) || 0,
                      otherAllowance: Number(formOtherAllow) || 0,
                    },
                    selectedG
                  );
                  if (!gv?.hasCustomVariance) return null;
                  return (
                    <div className="w-full text-[11px] text-amber-700 font-medium">
                      {gv.isAboveGrade
                        ? isEn
                          ? `Grade "${selectedG.gradeName}" stays linked · Marked as custom pay (+${formatBDT(gv.diffGross, settings.currency)} above grade).`
                          : `"${selectedG.gradeName}" গ্রেড সংযুক্ত থাকবে · গ্রেডের চেয়ে +${formatBDT(gv.diffGross, settings.currency)} বেশি (কাস্টম/ইনক্রিমেন্ট বেতন হিসেবে চিহ্নিত থাকবে)।`
                        : isEn
                          ? `Grade "${selectedG.gradeName}" stays linked · Custom salary difference (${formatBDT(gv.diffGross, settings.currency)}).`
                          : `"${selectedG.gradeName}" গ্রেড সংযুক্ত থাকবে · গ্রেড থেকে পার্থক্য (${formatBDT(gv.diffGross, settings.currency)})।`}
                    </div>
                  );
                })()}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Basic' : 'মূল বেতন'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formBasic}
                    onChange={(e) => setFormBasic(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'House Rent' : 'বাড়ি ভাড়া'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formHouseRent}
                    onChange={(e) => setFormHouseRent(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Medical' : 'চিকিৎসা'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formMedical}
                    onChange={(e) => setFormMedical(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Transport' : 'যাতায়াত'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formTransport}
                    onChange={(e) => setFormTransport(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {isEn ? 'Other Allow.' : 'অন্যান্য'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formOtherAllow}
                    onChange={(e) => setFormOtherAllow(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono-num text-sm"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50/70 px-3.5 py-2 text-xs">
                <span className="text-slate-700">
                  {isEn ? 'Previous Gross:' : 'পূর্বের গ্রস:'}{' '}
                  <strong className="font-mono-num">{formatBDT(prevGrossPreview, settings.currency)}</strong>
                </span>
                <span className="text-teal-900">
                  {isEn ? 'New Gross:' : 'নতুন গ্রস:'}{' '}
                  <strong className="font-mono-num">{formatBDT(newGrossPreview, settings.currency)}</strong>
                  {newGrossPreview !== prevGrossPreview && (
                    <span className="ml-1.5 font-mono-num font-semibold">
                      ({newGrossPreview > prevGrossPreview ? '+' : ''}
                      {formatBDT(round2(newGrossPreview - prevGrossPreview), settings.currency)})
                    </span>
                  )}
                </span>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {isEn ? 'Reason / Note' : 'কারণ / মন্তব্য'}
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={formReason}
                  onChange={(e) => setFormReason(e.target.value)}
                  placeholder={isEn ? 'e.g., Annual appraisal 2026' : 'যেমন: বার্ষিক মূল্যায়ন ২০২৬'}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-2 text-xs text-slate-700">
                {formDate > todayStr && (
                  <label className="flex items-center gap-2 cursor-pointer rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                    <input
                      type="checkbox"
                      checked={formSchedule}
                      onChange={(e) => {
                        setFormSchedule(e.target.checked);
                        if (e.target.checked) setFormApplyProfile(false);
                      }}
                      className="h-4 w-4 rounded border-amber-400 text-teal-700 focus:ring-teal-600"
                    />
                    <CalendarClock className="h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      {isEn
                        ? `Schedule for ${formDate} (auto-applies on effective date without modifying current salary today)`
                        : `${formDate} তারিখের জন্য শিডিউল করুন (কার্যকর তারিখে স্বয়ংক্রিয়ভাবে প্রয়োগ হবে)`}
                    </span>
                  </label>
                )}

                {(!formSchedule || formDate <= todayStr) && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formApplyProfile}
                      onChange={(e) => setFormApplyProfile(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span>
                      {isEn
                        ? 'Apply new salary & designation immediately to employee profile'
                        : 'নতুন বেতন ও পদবি এখনই কর্মীর প্রোফাইলে প্রয়োগ করুন'}
                    </span>
                  </label>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {busy ? (isEn ? 'Saving...' : 'সংরক্ষণ হচ্ছে...') : isEn ? 'Save Record' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Increment / Promotion Letter Modal */}
      {letterRecord && (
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
                  {isEn
                    ? `${CHANGE_TYPE_LABELS[letterRecord.changeType].en} Letter`
                    : `${CHANGE_TYPE_LABELS[letterRecord.changeType].bn} সংক্রান্ত অফিস আদেশ`}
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
                  onClick={() => setLetterRecord(null)}
                  aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-4 text-sm text-slate-800">
              <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-600">
                <div>
                  {isEn ? 'Ref:' : 'স্মারক:'}{' '}
                  <span className="font-mono-num font-semibold text-slate-900">
                    HR/INC/{letterRecord.effectiveDate.slice(0, 4)}/{letterRecord.id}
                  </span>
                </div>
                <div>
                  {isEn ? 'Effective Date:' : 'কার্যকর তারিখ:'}{' '}
                  <span className="font-mono-num font-semibold text-slate-900">{letterRecord.effectiveDate}</span>
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1">
                <div>
                  <span className="text-slate-500">{isEn ? 'Employee:' : 'কর্মীর নাম:'}</span>{' '}
                  <strong>
                    {letterRecord.employeeName || empById.get(letterRecord.employeeId)?.name || letterRecord.employeeId}
                  </strong>{' '}
                  (<span className="font-mono-num">{letterRecord.employeeId}</span>)
                </div>
                <div>
                  <span className="text-slate-500">{isEn ? 'Designation:' : 'পদবি:'}</span>{' '}
                  {letterRecord.prevDesignation} → <strong>{letterRecord.newDesignation}</strong>
                </div>
                <div>
                  <span className="text-slate-500">{isEn ? 'Department:' : 'বিভাগ:'}</span>{' '}
                  {letterRecord.prevDepartment} → <strong>{letterRecord.newDepartment}</strong>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-slate-700">
                {isEn
                  ? `We are pleased to inform you that following management's review, your compensation and/or role has been revised effective ${letterRecord.effectiveDate} as detailed below:`
                  : `কর্তৃপক্ষের সিদ্ধান্ত অনুযায়ী আগামী ${letterRecord.effectiveDate} তারিখ থেকে আপনার বেতন-ভাতা ও/অথবা পদবি নিচে উল্লিখিত হারে পুনর্নির্ধারণ করা হলো:`}
              </p>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-700">
                    <tr>
                      <th className="border-b border-slate-200 px-3 py-2">{isEn ? 'Component' : 'বেতন খাত'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Previous' : 'পূর্বের হার'}</th>
                      <th className="border-b border-slate-200 px-3 py-2 text-right">{isEn ? 'Revised' : 'সংশোধিত হার'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono-num">
                    <tr>
                      <td className="px-3 py-2 font-sans">{isEn ? 'Basic Salary' : 'মূল বেতন'}</td>
                      <td className="px-3 py-2 text-right">{formatBDT(letterRecord.prevBasic, settings.currency)}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatBDT(letterRecord.newBasic, settings.currency)}</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-sans">{isEn ? 'House Rent' : 'বাড়ি ভাড়া'}</td>
                      <td className="px-3 py-2 text-right">{formatBDT(letterRecord.prevHouseRent, settings.currency)}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatBDT(letterRecord.newHouseRent, settings.currency)}</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-sans">{isEn ? 'Medical Allowance' : 'চিকিৎসা ভাতা'}</td>
                      <td className="px-3 py-2 text-right">{formatBDT(letterRecord.prevMedical, settings.currency)}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatBDT(letterRecord.newMedical, settings.currency)}</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-sans">{isEn ? 'Transport Allowance' : 'যাতায়াত ভাতা'}</td>
                      <td className="px-3 py-2 text-right">{formatBDT(letterRecord.prevTransport, settings.currency)}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatBDT(letterRecord.newTransport, settings.currency)}</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-sans">{isEn ? 'Other Allowance' : 'অন্যান্য ভাতা'}</td>
                      <td className="px-3 py-2 text-right">{formatBDT(letterRecord.prevOtherAllowance, settings.currency)}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatBDT(letterRecord.newOtherAllowance, settings.currency)}</td>
                    </tr>
                    <tr className="bg-teal-50/70 font-bold text-teal-900">
                      <td className="px-3 py-2.5 font-sans">{isEn ? 'Total Monthly Gross' : 'মোট মাসিক গ্রস'}</td>
                      <td className="px-3 py-2.5 text-right">{formatBDT(letterRecord.prevGross, settings.currency)}</td>
                      <td className="px-3 py-2.5 text-right">{formatBDT(letterRecord.newGross, settings.currency)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {letterRecord.reason && (
                <div className="text-xs text-slate-600">
                  <strong>{isEn ? 'Remarks:' : 'মন্তব্য:'}</strong> {letterRecord.reason}
                </div>
              )}

              <div className="mt-12 grid grid-cols-2 gap-10 pt-8 text-center text-xs text-slate-600">
                <div className="border-t border-slate-400 pt-1.5">
                  {isEn ? 'HR / Authorized Signatory' : 'মানবসম্পদ / অনুমোদিত স্বাক্ষর'}
                </div>
                <div className="border-t border-slate-400 pt-1.5">
                  {isEn ? 'Employee Acknowledgment' : 'কর্মীর গ্রহণ স্বাক্ষর'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        language={settings.language}
        danger={confirmAction?.action === 'delete' || confirmAction?.action === 'revert'}
        loading={busy}
        title={
          confirmAction?.action === 'apply'
            ? isEn
              ? 'Apply Scheduled Revision'
              : 'নির্ধারিত পরিবর্তন প্রয়োগ করুন'
            : confirmAction?.action === 'revert'
              ? isEn
                ? 'Revert Increment / Promotion'
                : 'ইনক্রিমেন্ট / পদোন্নতি রিভার্ট করুন'
              : isEn
                ? 'Delete History Record'
                : 'ইতিহাস রেকর্ড মুছুন'
        }
        message={
          confirmAction?.action === 'apply'
            ? isEn
              ? `Apply this scheduled salary/designation change to ${confirmAction.label}'s profile now?`
              : `${confirmAction.label}-এর প্রোফাইলে এই নির্ধারিত পরিবর্তনটি এখনই প্রয়োগ করবেন?`
            : confirmAction?.action === 'revert'
              ? isEn
                ? `Revert this revision for ${confirmAction.label}? Their basic salary, allowances, designation, and department will be restored to the previous snapshot.`
                : `${confirmAction.label}-এর এই পরিবর্তনটি রিভার্ট করবেন? পূর্বের বেতন ও পদবি পুনরুদ্ধার হবে।`
              : isEn
                ? 'Remove this increment/promotion history entry? Existing employee profile salary will not be altered.'
                : 'এই বেতন বৃদ্ধি/পদোন্নতির ইতিহাস মুছে ফেলবেন? কর্মীর বর্তমান প্রোফাইল বেতন পরিবর্তন হবে না।'
        }
        onConfirm={handleConfirmedAction}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
