import {
  AlertCircle,
  ArrowRight,
  Banknote,
  CalendarDays,
  Check,
  CheckCircle2,
  Pause,
  Play,
  Plus,
  Receipt,
  TrendingUp,
  Wallet,
  XCircle,
} from 'lucide-react';
import {useMemo, useState, type FormEvent} from 'react';
import {formatBDT, getCurrencySymbol} from '../shared/formatters';
import {
  getMonthKey,
  type AppSettings,
  type Department,
  type Designation,
  type Employee,
  type EmployeeIncrementRecord,
  type EmployeeLeaveBalance,
  type EmployeeLoan,
  type EmployeeModuleDeepLink,
  type EmployeeSettlement,
  type IncrementChangeType,
  type LeaveRequest,
  type LeaveStatus,
  type LeaveType,
  type LeaveTypeDefinition,
  type LoanStatus,
  type LoanType,
  type MonthConfig,
  type SalaryGrade,
} from '../shared/payrollEngine';
import {apiFetch} from '../utils/authClient';

interface EmployeeProfileWorkforceTabProps {
  mode: 'leaves_loans' | 'increments_exit';
  employee: Employee;
  settings: AppSettings;
  monthConfig: MonthConfig;
  defaultYear: number;
  departments: Department[];
  designations: Designation[];
  salaryGrades: SalaryGrade[];
  leaveTypes: LeaveTypeDefinition[];
  employeeLeaveBalance: EmployeeLeaveBalance | null;
  employeeLeaveRequests: LeaveRequest[];
  employeeLoans: EmployeeLoan[];
  employeeIncrements: EmployeeIncrementRecord[];
  employeeSettlements: EmployeeSettlement[];
  canViewLeaves: boolean;
  canManageLeaves: boolean;
  canViewLoans: boolean;
  canManageLoans: boolean;
  canViewIncrements: boolean;
  canManageIncrements: boolean;
  canViewSettlements: boolean;
  canAccessSettlements: boolean;
  onRefresh: () => Promise<void>;
  onNavigateModule?: (link: Omit<EmployeeModuleDeepLink, 'nonce'>) => void;
}

export default function EmployeeProfileWorkforceTab({
  mode,
  employee,
  settings,
  monthConfig,
  defaultYear,
  departments,
  designations,
  salaryGrades,
  leaveTypes,
  employeeLeaveBalance,
  employeeLeaveRequests,
  employeeLoans,
  employeeIncrements,
  employeeSettlements,
  canViewLeaves,
  canManageLeaves,
  canViewLoans,
  canManageLoans,
  canViewIncrements,
  canManageIncrements,
  canViewSettlements,
  canAccessSettlements,
  onRefresh,
  onNavigateModule,
}: EmployeeProfileWorkforceTabProps) {
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency);
  const currentMonthKey = getMonthKey(monthConfig.year, monthConfig.month);
  const todayStr = new Date().toISOString().slice(0, 10);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Quick Leave Request Form
  const [showLeaveForm, setShowLeaveForm] = useState(false);
  const [leaveForm, setLeaveForm] = useState({
    leaveType: 'casual' as LeaveType,
    startDate: todayStr,
    endDate: todayStr,
    isHalfDay: false,
    excludeHolidays: true,
    reason: '',
    autoApprove: true,
    syncAttendance: true,
  });

  // Quick Loan Issue Form
  const [showLoanForm, setShowLoanForm] = useState(false);
  const [loanForm, setLoanForm] = useState({
    loanType: 'advance' as LoanType,
    principalAmount: '',
    monthlyInstallment: '',
    startMonthKey: currentMonthKey,
    reason: '',
  });

  // Quick Repayment Inline Form
  const [repayLoanId, setRepayLoanId] = useState<number | null>(null);
  const [repayForm, setRepayForm] = useState({
    monthKey: currentMonthKey,
    amount: '',
    paymentMethod: 'Cash',
    note: '',
  });

  // Quick Increment / Promotion / Transfer Form
  const [showIncForm, setShowIncForm] = useState(false);
  const [incForm, setIncForm] = useState({
    changeType: 'increment' as IncrementChangeType,
    effectiveDate: todayStr,
    newBasic: String(employee.basicSalary),
    newHouseRent: String(employee.houseRent),
    newMedical: String(employee.medicalAllowance),
    newTransport: String(employee.transportAllowance),
    newOtherAllowance: String(employee.otherAllowance),
    newDesignation: employee.designation,
    newDepartment: employee.department,
    newSalaryGradeId: employee.salaryGradeId ? String(employee.salaryGradeId) : '',
    reason: '',
    scheduleForEffectiveDate: false,
  });

  const activeLeaveTypeOptions = useMemo(() => {
    const active = leaveTypes.filter((t) => t.isActive);
    if (active.length > 0) return active;
    return [
      {id: 1, code: 'casual', nameEn: 'Casual Leave', nameBn: 'নৈমিত্তিক ছুটি'},
      {id: 2, code: 'sick', nameEn: 'Sick Leave', nameBn: 'অসুস্থতা ছুটি'},
      {id: 3, code: 'annual', nameEn: 'Annual / Earned', nameBn: 'বার্ষিক / অর্জিত'},
      {id: 4, code: 'unpaid', nameEn: 'Unpaid Leave', nameBn: 'বিনা বেতন ছুটি'},
    ];
  }, [leaveTypes]);

  const loanTotals = useMemo(() => {
    const totalLoanPrincipal = employeeLoans.reduce((s, l) => s + Number(l.principalAmount || 0), 0);
    const totalLoanRemaining = employeeLoans
      .filter((l) => l.status === 'active' || l.status === 'paused')
      .reduce((s, l) => s + Number(l.remainingBalance || 0), 0);
    const totalLoanPaid = employeeLoans.reduce((s, l) => s + Number(l.paidAmount || 0), 0);
    return {totalLoanPrincipal, totalLoanRemaining, totalLoanPaid};
  }, [employeeLoans]);

  const handleCreateLeave = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/leaves', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId: employee.employeeId,
          leaveType: leaveForm.leaveType,
          startDate: leaveForm.startDate,
          endDate: leaveForm.isHalfDay ? leaveForm.startDate : leaveForm.endDate,
          isHalfDay: leaveForm.isHalfDay,
          excludeHolidays: leaveForm.excludeHolidays,
          reason: leaveForm.reason.trim(),
          autoApprove: leaveForm.autoApprove,
          syncAttendance: leaveForm.syncAttendance,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(data.error || (isEn ? 'Failed to create leave request.' : 'ছুটির আবেদন সংরক্ষণ করা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'Leave request saved.' : 'ছুটির আবেদন সংরক্ষিত হয়েছে।');
      setShowLeaveForm(false);
      setLeaveForm((prev) => ({...prev, reason: ''}));
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error.' : 'নেটওয়ার্ক ত্রুটি হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleLeaveStatus = async (id: number, status: LeaveStatus) => {
    setMsg('');
    setErr('');
    setBusy(true);
    try {
      const res = await apiFetch(`/api/leaves/${id}/status`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({status, syncAttendance: true}),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(data.error || (isEn ? 'Failed to update leave status.' : 'ছুটির অবস্থা আপডেট করা যায়নি।'));
        return;
      }
      setMsg(isEn ? `Leave marked as ${status}.` : 'ছুটির অবস্থা আপডেট হয়েছে।');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLoan = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    const principal = Number(loanForm.principalAmount);
    const emi = Number(loanForm.monthlyInstallment);
    if (!Number.isFinite(principal) || principal <= 0 || !Number.isFinite(emi) || emi <= 0) {
      setErr(isEn ? 'Enter valid principal and monthly EMI.' : 'মূল টাকা ও মাসিক কিস্তি সঠিকভাবে লিখুন।');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/loans', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId: employee.employeeId,
          loanType: loanForm.loanType,
          principalAmount: principal,
          monthlyInstallment: emi,
          startMonthKey: loanForm.startMonthKey,
          reason: loanForm.reason.trim(),
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(data.error || (isEn ? 'Failed to issue loan.' : 'লোন বা অগ্রিম ইস্যু করা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'Advance / loan issued.' : 'অগ্রিম / লোন ইস্যু করা হয়েছে।');
      setShowLoanForm(false);
      setLoanForm((prev) => ({...prev, principalAmount: '', monthlyInstallment: '', reason: ''}));
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error.' : 'নেটওয়ার্ক ত্রুটি হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLoanPause = async (loan: EmployeeLoan) => {
    const nextStatus: LoanStatus = loan.status === 'paused' ? 'active' : 'paused';
    setMsg('');
    setErr('');
    setBusy(true);
    try {
      const res = await apiFetch(`/api/loans/${loan.id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({status: nextStatus}),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(data.error || (isEn ? 'Failed to update loan.' : 'লোন আপডেট করা যায়নি।'));
        return;
      }
      setMsg(isEn ? `Loan status changed to ${nextStatus}.` : 'লোনের অবস্থা আপডেট হয়েছে।');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleRecordRepayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!repayLoanId) return;
    const amt = Number(repayForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErr(isEn ? 'Enter valid repayment amount.' : 'সঠিক পরিশোধের পরিমাণ লিখুন।');
      return;
    }
    setMsg('');
    setErr('');
    setBusy(true);
    try {
      const res = await apiFetch(`/api/loans/${repayLoanId}/repayments`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: repayForm.monthKey,
          amount: amt,
          source: 'manual',
          paymentMethod: repayForm.paymentMethod,
          note: repayForm.note.trim(),
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(data.error || (isEn ? 'Failed to record repayment.' : 'কিস্তি/পরিশোধ যোগ করা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'Repayment recorded.' : 'লোন পরিশোধ সংরক্ষিত হয়েছে।');
      setRepayLoanId(null);
      setRepayForm((prev) => ({...prev, amount: '', note: ''}));
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateIncrement = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/increments', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId: employee.employeeId,
          changeType: incForm.changeType,
          effectiveDate: incForm.effectiveDate,
          newBasic: Number(incForm.newBasic) || 0,
          newHouseRent: Number(incForm.newHouseRent) || 0,
          newMedical: Number(incForm.newMedical) || 0,
          newTransport: Number(incForm.newTransport) || 0,
          newOtherAllowance: Number(incForm.newOtherAllowance) || 0,
          newDesignation: incForm.newDesignation || employee.designation,
          newDepartment: incForm.newDepartment || employee.department,
          newSalaryGradeId: incForm.newSalaryGradeId ? Number(incForm.newSalaryGradeId) : null,
          reason: incForm.reason.trim(),
          applyToProfile: !incForm.scheduleForEffectiveDate,
          scheduleForEffectiveDate: incForm.scheduleForEffectiveDate,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(data.error || (isEn ? 'Failed to save increment record.' : 'বেতন বৃদ্ধি সংরক্ষণ করা যায়নি।'));
        return;
      }
      setMsg(
        incForm.scheduleForEffectiveDate
          ? isEn
            ? 'Increment scheduled.'
            : 'বেতন বৃদ্ধি নির্ধারিত হয়েছে।'
          : isEn
            ? 'Increment/promotion applied to employee profile.'
            : 'বেতন বৃদ্ধি/পদোন্নতি প্রোফাইলে প্রয়োগ হয়েছে।'
      );
      setShowIncForm(false);
      await onRefresh();
    } catch {
      setErr(isEn ? 'Network error.' : 'নেটওয়ার্ক ত্রুটি হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyScheduledIncrement = async (id: number) => {
    setMsg('');
    setErr('');
    setBusy(true);
    try {
      const res = await apiFetch(`/api/increments/${id}/apply`, {method: 'POST'});
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErr(data.error || (isEn ? 'Failed to apply increment.' : 'প্রয়োগ করা যায়নি।'));
        return;
      }
      setMsg(isEn ? 'Scheduled change applied to profile.' : 'নির্ধারিত পরিবর্তন প্রোফাইলে প্রয়োগ হয়েছে।');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'increments_exit') {
    return (
      <div className="space-y-6">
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

        {canViewIncrements && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                <TrendingUp className="h-4 w-4 text-teal-700" />
                {isEn ? 'Salary Increment, Promotion & Transfer History' : 'বেতন বৃদ্ধি, পদোন্নতি ও বদলির ইতিহাস'}
              </h4>
              <div className="flex flex-wrap items-center gap-2">
                {canManageIncrements && (
                  <button
                    type="button"
                    onClick={() => {
                      setIncForm({
                        changeType: 'increment',
                        effectiveDate: todayStr,
                        newBasic: String(employee.basicSalary),
                        newHouseRent: String(employee.houseRent),
                        newMedical: String(employee.medicalAllowance),
                        newTransport: String(employee.transportAllowance),
                        newOtherAllowance: String(employee.otherAllowance),
                        newDesignation: employee.designation,
                        newDepartment: employee.department,
                        newSalaryGradeId: employee.salaryGradeId ? String(employee.salaryGradeId) : '',
                        reason: '',
                        scheduleForEffectiveDate: false,
                      });
                      setShowIncForm((v) => !v);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isEn ? 'Record Increment / Change' : 'নতুন বৃদ্ধি / পদোন্নতি'}</span>
                  </button>
                )}
                {onNavigateModule && (
                  <button
                    type="button"
                    onClick={() => onNavigateModule({tab: 'increments', employeeId: employee.employeeId})}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-50 transition-colors whitespace-nowrap"
                  >
                    <span>{isEn ? 'Open Increments' : 'বেতন বৃদ্ধি মডিউল'}</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {showIncForm && canManageIncrements && (
              <form onSubmit={handleCreateIncrement} className="rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'Type' : 'ধরন'}</label>
                    <select
                      value={incForm.changeType}
                      onChange={(e) => setIncForm({...incForm, changeType: e.target.value as IncrementChangeType})}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="increment">{isEn ? 'Salary Increment' : 'বেতন বৃদ্ধি'}</option>
                      <option value="promotion">{isEn ? 'Promotion' : 'পদোন্নতি'}</option>
                      <option value="both">{isEn ? 'Increment & Promotion' : 'বৃদ্ধি ও পদোন্নতি'}</option>
                      <option value="transfer">{isEn ? 'Dept. Transfer' : 'বিভাগ পরিবর্তন'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'Effective Date' : 'কার্যকর তারিখ'}</label>
                    <input
                      type="date"
                      value={incForm.effectiveDate}
                      onChange={(e) => setIncForm({...incForm, effectiveDate: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'Salary Grade' : 'বেতন গ্রেড'}</label>
                    <select
                      value={incForm.newSalaryGradeId}
                      onChange={(e) => setIncForm({...incForm, newSalaryGradeId: e.target.value})}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="">{isEn ? 'Custom / Keep' : 'কাস্টম'}</option>
                      {salaryGrades.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.gradeName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'Department' : 'বিভাগ'}</label>
                    <select
                      value={incForm.newDepartment}
                      onChange={(e) => setIncForm({...incForm, newDepartment: e.target.value})}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'Designation' : 'পদবি'}</label>
                    <input
                      type="text"
                      list="profile-inc-desig-list"
                      value={incForm.newDesignation}
                      onChange={(e) => setIncForm({...incForm, newDesignation: e.target.value})}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <datalist id="profile-inc-desig-list">
                      {designations.map((d) => (
                        <option key={d.id} value={d.name} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">{isEn ? `New Basic (${currSym})` : `নতুন মূল বেতন (${currSym})`}</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={incForm.newBasic}
                      onChange={(e) => setIncForm({...incForm, newBasic: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">{isEn ? `House Rent (${currSym})` : `বাড়িভাড়া (${currSym})`}</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={incForm.newHouseRent}
                      onChange={(e) => setIncForm({...incForm, newHouseRent: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">{isEn ? `Medical (${currSym})` : `চিকিৎসা (${currSym})`}</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={incForm.newMedical}
                      onChange={(e) => setIncForm({...incForm, newMedical: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600">{isEn ? `Transport + Other` : `যাতায়াত`}</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={incForm.newTransport}
                      onChange={(e) => setIncForm({...incForm, newTransport: e.target.value})}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3 flex-1">
                    <input
                      type="text"
                      value={incForm.reason}
                      onChange={(e) => setIncForm({...incForm, reason: e.target.value})}
                      placeholder={isEn ? 'Reason / appraisal note' : 'কারণ / মূল্যায়ন নোট'}
                      className="flex-1 min-w-[180px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={incForm.scheduleForEffectiveDate}
                        onChange={(e) => setIncForm({...incForm, scheduleForEffectiveDate: e.target.checked})}
                        className="h-4 w-4 rounded border-slate-300 text-teal-700"
                      />
                      <span>{isEn ? 'Schedule for later' : 'পরবর্তীতে কার্যকর (Schedule)'}</span>
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowIncForm(false)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                    >
                      {isEn ? 'Cancel' : 'বাতিল'}
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {isEn ? 'Save Change' : 'সংরক্ষণ করুন'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {employeeIncrements.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">{isEn ? 'Effective Date' : 'কার্যকর তারিখ'}</th>
                      <th className="px-3 py-2">{isEn ? 'Type' : 'ধরন'}</th>
                      <th className="px-3 py-2">{isEn ? 'Designation / Dept' : 'পদবি / বিভাগ'}</th>
                      <th className="px-3 py-2 text-right">{isEn ? 'Prev Gross' : 'পূর্বের গ্রস'}</th>
                      <th className="px-3 py-2 text-right">{isEn ? 'New Gross' : 'নতুন গ্রস'}</th>
                      <th className="px-3 py-2 text-right">{isEn ? 'Change' : 'পরিবর্তন'}</th>
                      <th className="px-3 py-2">{isEn ? 'Status' : 'অবস্থা'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {employeeIncrements.map((inc) => {
                      const diff = inc.newGross - inc.prevGross;
                      return (
                        <tr key={inc.id} className="hover:bg-slate-50/70">
                          <td className="font-mono-num px-3 py-2 whitespace-nowrap text-slate-900">{inc.effectiveDate}</td>
                          <td className="px-3 py-2 capitalize font-medium text-slate-800">{inc.changeType}</td>
                          <td className="px-3 py-2 text-slate-700">
                            {inc.prevDesignation === inc.newDesignation
                              ? inc.newDesignation
                              : `${inc.prevDesignation} → ${inc.newDesignation}`}
                            {inc.prevDepartment !== inc.newDepartment ? ` (${inc.prevDepartment} → ${inc.newDepartment})` : ''}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right">{formatBDT(inc.prevGross, settings.currency)}</td>
                          <td className="font-mono-num px-3 py-2 text-right font-semibold text-slate-900">{formatBDT(inc.newGross, settings.currency)}</td>
                          <td className={`font-mono-num px-3 py-2 text-right font-semibold ${diff >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {diff >= 0 ? '+' : ''}
                            {formatBDT(diff, settings.currency)}
                          </td>
                          <td className="px-3 py-2 font-semibold capitalize">
                            <div className="flex items-center gap-2">
                              <span
                                className={
                                  inc.status === 'applied'
                                    ? 'text-emerald-700'
                                    : inc.status === 'scheduled'
                                      ? 'text-amber-700'
                                      : 'text-slate-500'
                                }
                              >
                                {inc.status}
                              </span>
                              {inc.status === 'scheduled' && canManageIncrements && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleApplyScheduledIncrement(inc.id)}
                                  className="rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-teal-800 hover:bg-teal-100"
                                >
                                  {isEn ? 'Apply' : 'প্রয়োগ'}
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
            ) : (
              <p className="text-xs text-slate-500">
                {isEn ? 'No increment or promotion history recorded.' : 'কোনো বেতন বৃদ্ধি বা পদোন্নতির ইতিহাস নেই।'}
              </p>
            )}
          </div>
        )}

        {canViewSettlements && (
          <div className="space-y-3 border-t border-slate-200 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                <Receipt className="h-4 w-4 text-teal-700" />
                {isEn ? 'Full & Final Settlement Records' : 'চূড়ান্ত হিসাব (F&F Settlement)'}
              </h4>
              {canAccessSettlements && onNavigateModule && (
                <button
                  type="button"
                  onClick={() =>
                    onNavigateModule({
                      tab: 'settlements',
                      employeeId: employee.employeeId,
                      openModal: employeeSettlements.length === 0,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap"
                >
                  <span>
                    {employeeSettlements.length === 0
                      ? isEn
                        ? 'Create F&F Settlement'
                        : 'চূড়ান্ত হিসাব তৈরি করুন'
                      : isEn
                        ? 'Open F&F Settlement'
                        : 'চূড়ান্ত হিসাব মডিউল'}
                  </span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
            {employeeSettlements.length > 0 ? (
              <div className="space-y-3">
                {employeeSettlements.map((st) => (
                  <div key={st.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                      <div className="font-semibold text-slate-900">
                        {isEn ? 'Last Working Day:' : 'শেষ কর্মদিবস:'}{' '}
                        <span className="font-mono-num">{st.lastWorkingDay}</span> ·{' '}
                        <span className="capitalize">{st.separationType}</span>
                      </div>
                      <span className={`font-semibold capitalize ${st.status === 'finalized' ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {st.status}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div>
                        <div className="text-slate-500">{isEn ? 'Pro-rata Gross' : 'আনুপাতিক বেতন'}</div>
                        <div className="font-mono-num font-semibold text-slate-900">{formatBDT(st.proRataGross, settings.currency)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">
                          {isEn ? `Leave Encash (${st.leaveEncashmentDays}d ÷ ${st.leaveEncashmentDivisor})` : `ছুটি নগদায়ন (${st.leaveEncashmentDays}দিন)`}
                        </div>
                        <div className="font-mono-num font-semibold text-slate-900">{formatBDT(st.leaveEncashmentAmount, settings.currency)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{isEn ? 'Income Tax (TDS)' : 'আয়কর (TDS)'}</div>
                        <div className="font-mono-num font-semibold text-rose-700">-{formatBDT(st.taxDeduction || 0, settings.currency)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{isEn ? 'Total Deduction' : 'মোট কর্তন'}</div>
                        <div className="font-mono-num font-semibold text-rose-700">-{formatBDT(st.totalDeduction, settings.currency)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{isEn ? 'Net Payable' : 'নিট প্রাপ্য'}</div>
                        <div className="font-mono-num font-bold text-teal-800">{formatBDT(st.netPayable, settings.currency)}</div>
                      </div>
                    </div>
                    {st.note && <p className="text-slate-600 border-t border-slate-200 pt-2">{st.note}</p>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                {isEn ? 'No Full & Final settlement has been created for this employee.' : 'এই কর্মীর কোনো চূড়ান্ত হিসাব তৈরি হয়নি।'}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  // LEAVES & LOANS MODE
  return (
    <div className="space-y-6">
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

      {canViewLeaves && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
              <CalendarDays className="h-4 w-4 text-teal-700" />
              {isEn ? `Leave Balance (${employeeLeaveBalance?.year || defaultYear})` : `বাৎসরিক ছুটির ব্যালেন্স (${employeeLeaveBalance?.year || defaultYear})`}
            </h4>
            <div className="flex flex-wrap items-center gap-2">
              {canManageLeaves && (
                <button
                  type="button"
                  onClick={() => setShowLeaveForm((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Apply / Grant Leave' : 'ছুটি আবেদন / প্রদান'}</span>
                </button>
              )}
              {onNavigateModule && (
                <button
                  type="button"
                  onClick={() => onNavigateModule({tab: 'leaves', employeeId: employee.employeeId})}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-50 transition-colors whitespace-nowrap"
                >
                  <span>{isEn ? 'Open Leave Module' : 'ছুটি মডিউলে যান'}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {showLeaveForm && canManageLeaves && (
            <form onSubmit={handleCreateLeave} className="rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'Leave Type' : 'ছুটির ধরন'}</label>
                  <select
                    value={leaveForm.leaveType}
                    onChange={(e) => setLeaveForm({...leaveForm, leaveType: e.target.value})}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {activeLeaveTypeOptions.map((lt) => (
                      <option key={lt.code} value={lt.code}>
                        {isEn ? lt.nameEn : lt.nameBn}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'Start Date' : 'শুরুর তারিখ'}</label>
                  <input
                    type="date"
                    value={leaveForm.startDate}
                    onChange={(e) =>
                      setLeaveForm((prev) => ({
                        ...prev,
                        startDate: e.target.value,
                        endDate: prev.endDate < e.target.value ? e.target.value : prev.endDate,
                      }))
                    }
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'End Date' : 'শেষ তারিখ'}</label>
                  <input
                    type="date"
                    disabled={leaveForm.isHalfDay}
                    value={leaveForm.isHalfDay ? leaveForm.startDate : leaveForm.endDate}
                    onChange={(e) => setLeaveForm({...leaveForm, endDate: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'Reason' : 'কারণ'}</label>
                  <input
                    type="text"
                    value={leaveForm.reason}
                    onChange={(e) => setLeaveForm({...leaveForm, reason: e.target.value})}
                    placeholder={isEn ? 'Leave reason...' : 'ছুটির কারণ...'}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={leaveForm.isHalfDay}
                      onChange={(e) => setLeaveForm({...leaveForm, isHalfDay: e.target.checked})}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700"
                    />
                    <span>{isEn ? 'Half Day (0.5d)' : 'অর্ধদিন (০.৫ দিন)'}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={leaveForm.autoApprove}
                      onChange={(e) => setLeaveForm({...leaveForm, autoApprove: e.target.checked})}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700"
                    />
                    <span>{isEn ? 'Approve Immediately' : 'সরাসরি অনুমোদন'}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={leaveForm.syncAttendance}
                      onChange={(e) => setLeaveForm({...leaveForm, syncAttendance: e.target.checked})}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700"
                    />
                    <span>{isEn ? 'Sync to Attendance' : 'হাজিরায় সিঙ্ক'}</span>
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowLeaveForm(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700"
                  >
                    {isEn ? 'Cancel' : 'বাতিল'}
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-teal-700 px-3.5 py-1 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {isEn ? 'Submit Leave' : 'সংরক্ষণ করুন'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {employeeLeaveBalance ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-slate-500">{isEn ? 'Annual Leave' : 'বার্ষিক ছুটি'}</div>
                <div className="font-mono-num mt-1 text-base font-bold text-slate-900">
                  {employeeLeaveBalance.annualRemaining}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    / {employeeLeaveBalance.annualQuota} {isEn ? 'left' : 'বাকি'}
                  </span>
                </div>
                <div className="font-mono-num text-[11px] text-slate-500 mt-0.5">
                  {isEn ? 'Used:' : 'ব্যবহৃত:'} {employeeLeaveBalance.annualUsed}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-slate-500">{isEn ? 'Casual Leave' : 'নৈমিত্তিক ছুটি'}</div>
                <div className="font-mono-num mt-1 text-base font-bold text-slate-900">
                  {employeeLeaveBalance.casualRemaining}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    / {employeeLeaveBalance.casualQuota} {isEn ? 'left' : 'বাকি'}
                  </span>
                </div>
                <div className="font-mono-num text-[11px] text-slate-500 mt-0.5">
                  {isEn ? 'Used:' : 'ব্যবহৃত:'} {employeeLeaveBalance.casualUsed}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-slate-500">{isEn ? 'Sick Leave' : 'অসুস্থতা ছুটি'}</div>
                <div className="font-mono-num mt-1 text-base font-bold text-slate-900">
                  {employeeLeaveBalance.sickRemaining}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    / {employeeLeaveBalance.sickQuota} {isEn ? 'left' : 'বাকি'}
                  </span>
                </div>
                <div className="font-mono-num text-[11px] text-slate-500 mt-0.5">
                  {isEn ? 'Used:' : 'ব্যবহৃত:'} {employeeLeaveBalance.sickUsed}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-slate-500">{isEn ? 'Unpaid Leave' : 'বিনা বেতন ছুটি'}</div>
                <div className="font-mono-num mt-1 text-base font-bold text-rose-700">
                  {employeeLeaveBalance.unpaidUsed} {isEn ? 'days' : 'দিন'}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{isEn ? 'Calendar year' : 'চলতি বছর'}</div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {isEn ? 'No leave quota record found for this year.' : 'এই বছরের ছুটির কোটা তথ্য পাওয়া যায়নি।'}
            </p>
          )}

          {employeeLeaveRequests.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">{isEn ? 'Dates' : 'তারিখ'}</th>
                    <th className="px-3 py-2">{isEn ? 'Type' : 'ধরন'}</th>
                    <th className="px-3 py-2 text-right">{isEn ? 'Days' : 'দিন'}</th>
                    <th className="px-3 py-2">{isEn ? 'Reason' : 'কারণ'}</th>
                    <th className="px-3 py-2">{isEn ? 'Status' : 'অবস্থা'}</th>
                    {canManageLeaves && <th className="px-3 py-2 text-right">{isEn ? 'Action' : 'অ্যাকশন'}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employeeLeaveRequests.slice(0, 15).map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/70">
                      <td className="font-mono-num px-3 py-2 whitespace-nowrap text-slate-900">
                        {req.startDate === req.endDate ? req.startDate : `${req.startDate} → ${req.endDate}`}
                      </td>
                      <td className="px-3 py-2 capitalize text-slate-700">{req.leaveType}</td>
                      <td className="font-mono-num px-3 py-2 text-right font-semibold text-slate-900">
                        {req.totalDays}
                        {req.isHalfDay ? (isEn ? ' (Half)' : ' (অর্ধদিন)') : ''}
                      </td>
                      <td className="px-3 py-2 text-slate-600 max-w-xs truncate">{req.reason || '—'}</td>
                      <td className="px-3 py-2 font-semibold capitalize">
                        <span
                          className={
                            req.status === 'approved'
                              ? 'text-emerald-700'
                              : req.status === 'rejected'
                                ? 'text-rose-700'
                                : req.status === 'pending'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                          }
                        >
                          {req.status}
                        </span>
                      </td>
                      {canManageLeaves && (
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {req.status === 'pending' && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleLeaveStatus(req.id, 'approved')}
                                title={isEn ? 'Approve' : 'অনুমোদন'}
                                className="rounded border border-emerald-200 bg-emerald-50 p-1 text-emerald-700 hover:bg-emerald-100"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleLeaveStatus(req.id, 'rejected')}
                                title={isEn ? 'Reject' : 'প্রত্যাখ্যান'}
                                className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {isEn ? 'No leave requests recorded for this employee.' : 'এই কর্মীর কোনো ছুটির আবেদন নেই।'}
            </p>
          )}
        </div>
      )}

      {canViewLoans && (
        <div className="space-y-3 border-t border-slate-200 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
              <Wallet className="h-4 w-4 text-teal-700" />
              {isEn ? 'Advances & Loans' : 'অগ্রিম ও লোন হিসাব'}
            </h4>
            <div className="flex flex-wrap items-center gap-2.5">
              {employeeLoans.length > 0 && (
                <div className="font-mono-num hidden sm:flex items-center gap-2 text-xs text-slate-600">
                  <span>
                    {isEn ? 'Total:' : 'মোট:'} <strong>{formatBDT(loanTotals.totalLoanPrincipal, settings.currency)}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    {isEn ? 'Remaining:' : 'বাকি:'}{' '}
                    <strong className="text-rose-700">{formatBDT(loanTotals.totalLoanRemaining, settings.currency)}</strong>
                  </span>
                </div>
              )}
              {canManageLoans && (
                <button
                  type="button"
                  onClick={() => setShowLoanForm((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Issue Advance / Loan' : 'অগ্রিম / লোন দিন'}</span>
                </button>
              )}
              {onNavigateModule && (
                <button
                  type="button"
                  onClick={() => onNavigateModule({tab: 'loans', employeeId: employee.employeeId})}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-50 transition-colors whitespace-nowrap"
                >
                  <span>{isEn ? 'Open Loans Module' : 'লোন মডিউলে যান'}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {showLoanForm && canManageLoans && (
            <form onSubmit={handleCreateLoan} className="rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'Type' : 'ধরন'}</label>
                  <select
                    value={loanForm.loanType}
                    onChange={(e) => setLoanForm({...loanForm, loanType: e.target.value === 'loan' ? 'loan' : 'advance'})}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="advance">{isEn ? 'Salary Advance' : 'অগ্রিম বেতন'}</option>
                    <option value="loan">{isEn ? 'Employee Loan' : 'কর্মী লোন'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">{isEn ? `Principal (${currSym})` : `মোট টাকা (${currSym})`}</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={loanForm.principalAmount}
                    onChange={(e) => setLoanForm({...loanForm, principalAmount: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">{isEn ? `Monthly EMI (${currSym})` : `মাসিক কিস্তি (${currSym})`}</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={loanForm.monthlyInstallment}
                    onChange={(e) => setLoanForm({...loanForm, monthlyInstallment: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">{isEn ? 'Start Month' : 'শুরুর মাস'}</label>
                  <input
                    type="month"
                    value={loanForm.startMonthKey}
                    onChange={(e) => setLoanForm({...loanForm, startMonthKey: e.target.value})}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={loanForm.reason}
                  onChange={(e) => setLoanForm({...loanForm, reason: e.target.value})}
                  placeholder={isEn ? 'Purpose / note (optional)' : 'কারণ বা নোট (ঐচ্ছিক)'}
                  className="flex-1 min-w-[200px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowLoanForm(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700"
                  >
                    {isEn ? 'Cancel' : 'বাতিল'}
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-teal-700 px-3.5 py-1 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {isEn ? 'Issue' : 'ইস্যু করুন'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {repayLoanId && canManageLoans && (
            <form onSubmit={handleRecordRepayment} className="rounded-lg border border-teal-200 bg-teal-50/40 p-3 space-y-2.5 text-xs">
              <div className="font-semibold text-teal-900">
                {isEn ? `Record Cash / Direct Repayment (Loan #${repayLoanId})` : `সরাসরি / নগদ কিস্তি জমা (লোন #${repayLoanId})`}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">{isEn ? 'Month' : 'মাস'}</label>
                  <input
                    type="month"
                    value={repayForm.monthKey}
                    onChange={(e) => setRepayForm({...repayForm, monthKey: e.target.value})}
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">{isEn ? `Amount (${currSym})` : `পরিমাণ (${currSym})`}</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={repayForm.amount}
                    onChange={(e) => setRepayForm({...repayForm, amount: e.target.value})}
                    placeholder="0.00"
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">{isEn ? 'Method' : 'মাধ্যম'}</label>
                  <input
                    type="text"
                    value={repayForm.paymentMethod}
                    onChange={(e) => setRepayForm({...repayForm, paymentMethod: e.target.value})}
                    placeholder={isEn ? 'Cash / Bank' : 'নগদ / ব্যাংক'}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {isEn ? 'Save' : 'জমা নিন'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRepayLoanId(null)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    {isEn ? 'Cancel' : 'বাতিল'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {employeeLoans.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">{isEn ? 'Type' : 'ধরন'}</th>
                    <th className="px-3 py-2">{isEn ? 'Start Month' : 'শুরুর মাস'}</th>
                    <th className="px-3 py-2 text-right">{isEn ? 'Principal' : 'মূল টাকা'}</th>
                    <th className="px-3 py-2 text-right">{isEn ? 'Monthly EMI' : 'মাসিক কিস্তি'}</th>
                    <th className="px-3 py-2 text-right">{isEn ? 'Paid' : 'পরিশোধিত'}</th>
                    <th className="px-3 py-2 text-right">{isEn ? 'Remaining' : 'বাকি'}</th>
                    <th className="px-3 py-2">{isEn ? 'Status' : 'অবস্থা'}</th>
                    {canManageLoans && <th className="px-3 py-2 text-right">{isEn ? 'Action' : 'অ্যাকশন'}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employeeLoans.map((ln) => (
                    <tr key={ln.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 capitalize font-medium text-slate-900">{ln.loanType}</td>
                      <td className="font-mono-num px-3 py-2 text-slate-700">{ln.startMonthKey}</td>
                      <td className="font-mono-num px-3 py-2 text-right">{formatBDT(ln.principalAmount, settings.currency)}</td>
                      <td className="font-mono-num px-3 py-2 text-right">{formatBDT(ln.monthlyInstallment, settings.currency)}</td>
                      <td className="font-mono-num px-3 py-2 text-right text-emerald-700">{formatBDT(ln.paidAmount, settings.currency)}</td>
                      <td className="font-mono-num px-3 py-2 text-right font-semibold text-rose-700">
                        {formatBDT(ln.remainingBalance, settings.currency)}
                      </td>
                      <td className="px-3 py-2 font-semibold capitalize text-slate-700">{ln.status}</td>
                      {canManageLoans && (
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {(ln.status === 'active' || ln.status === 'paused') && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleToggleLoanPause(ln)}
                                title={ln.status === 'paused' ? (isEn ? 'Resume' : 'চালু করুন') : isEn ? 'Pause' : 'স্থগিত করুন'}
                                className="rounded border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-50"
                              >
                                {ln.status === 'paused' ? <Play className="h-3 w-3 text-emerald-700" /> : <Pause className="h-3 w-3 text-amber-700" />}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setRepayLoanId(ln.id);
                                  setRepayForm((prev) => ({
                                    ...prev,
                                    amount: String(Math.min(ln.monthlyInstallment, ln.remainingBalance)),
                                  }));
                                }}
                                title={isEn ? 'Record Repayment' : 'জমা নিন'}
                                className="inline-flex items-center gap-0.5 rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-teal-800 hover:bg-teal-100"
                              >
                                <Banknote className="h-3 w-3" />
                                <span>{isEn ? 'Repay' : 'জমা'}</span>
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {isEn ? 'No advance or loan records for this employee.' : 'এই কর্মীর কোনো অগ্রিম বা লোন রেকর্ড নেই।'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
