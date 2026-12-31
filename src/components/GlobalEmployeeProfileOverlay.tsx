import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CalendarDays,
  ClipboardList,
  CreditCard,
  Edit2,
  FileText,
  GraduationCap,
  History,
  PhoneCall,
  Receipt,
  ShieldCheck,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {apiFetch, resolveEffectivePermissions} from '../utils/authClient';
import {
  BENGALI_WEEKDAYS_SHORT,
  ENGLISH_WEEKDAYS_SHORT,
  formatBDT,
  formatMonthLabel,
} from '../shared/formatters';
import {
  calculateAge,
  calculateGrossSalary,
  hasModulePermission,
  normalizeStaffCategory,
  resolveEmployeePaymentDisplay,
  STAFF_CATEGORY_LABELS,
  type AppSettings,
  type AuthUser,
  type CalculatedSalaryRow,
  type Department,
  type Designation,
  type Employee,
  type EmployeeIncrementRecord,
  type EmployeeLeaveBalance,
  type EmployeeLoan,
  type EmployeeSettlement,
  type LeaveRequest,
  type PaymentMethodDefinition,
  type SalaryGrade,
  type ShiftDefinition,
  type UserRole,
} from '../shared/payrollEngine';
import EmployeeDocumentsPanel from './EmployeeDocumentsPanel';
import EmployeeFormModal from './EmployeeFormModal';
import HistoryPayslipModal, {type HistoryPayslipItem} from './HistoryPayslipModal';
import WorkerAttendanceListView from './WorkerAttendanceListView';
import {useEscapeKey} from '../hooks/useEscapeKey';

export type ProfileOverlaySubView =
  | 'profile'
  | 'edit'
  | 'attendance'
  | 'history'
  | 'leaves_loans'
  | 'increments_exit';

type EmployeeHistoryItem = HistoryPayslipItem;

interface GlobalEmployeeProfileOverlayProps {
  employeeId: string | null;
  settings: AppSettings;
  employees: Employee[];
  departments: Department[];
  designations?: Designation[];
  salaryGrades: SalaryGrade[];
  shifts: ShiftDefinition[];
  paymentMethods?: PaymentMethodDefinition[];
  loans?: EmployeeLoan[];
  leaveBalances?: EmployeeLeaveBalance[];
  leaveRequests?: LeaveRequest[];
  increments?: EmployeeIncrementRecord[];
  settlements?: EmployeeSettlement[];
  defaultYear: number;
  defaultMonth: number;
  userRole?: UserRole;
  currentUser?: AuthUser | null;
  onClose: () => void;
  onChangeEmployeeId: (employeeId: string) => void;
  onRefresh: () => Promise<void>;
  onOpenPayslip?: (employeeId: string, year?: number, month?: number) => void;
  onSubViewChange?: (subView: ProfileOverlaySubView | null) => void;
  onNavigateTab?: (tab: 'leaves' | 'loans' | 'increments' | 'settlements') => void;
}

export default function GlobalEmployeeProfileOverlay({
  employeeId,
  settings,
  employees,
  departments,
  designations = [],
  salaryGrades,
  shifts,
  paymentMethods = [],
  loans = [],
  leaveBalances = [],
  leaveRequests = [],
  increments = [],
  settlements = [],
  defaultYear,
  defaultMonth,
  userRole = 'admin',
  currentUser = null,
  onClose,
  onChangeEmployeeId,
  onRefresh,
  onOpenPayslip,
  onSubViewChange,
  onNavigateTab,
}: GlobalEmployeeProfileOverlayProps) {
  const isEn = settings.language === 'en';
  const effectivePermissions = resolveEffectivePermissions(currentUser || userRole);
  const canEditEmployee = hasModulePermission(effectivePermissions, 'employees', 'manage');
  const canViewLeaves = hasModulePermission(effectivePermissions, 'leaves', 'view');
  const canViewLoans = hasModulePermission(effectivePermissions, 'loans', 'view');
  const canViewIncrements = hasModulePermission(effectivePermissions, 'increments', 'view');
  const canViewSettlements = hasModulePermission(effectivePermissions, 'settlements', 'view');
  const [subView, setSubView] = useState<ProfileOverlaySubView>('profile');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRows, setHistoryRows] = useState<EmployeeHistoryItem[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [selectedHistorySlip, setSelectedHistorySlip] = useState<EmployeeHistoryItem | null>(null);

  useEscapeKey(Boolean(employeeId) && !selectedHistorySlip, onClose);

  const employee = useMemo(
    () => (employeeId ? employees.find((e) => e.employeeId === employeeId) || null : null),
    [employeeId, employees]
  );

  const employeeLeaveBalance = useMemo(
    () =>
      employee
        ? leaveBalances.find((b) => b.employeeId === employee.employeeId && b.year === defaultYear) ||
          leaveBalances.find((b) => b.employeeId === employee.employeeId) ||
          null
        : null,
    [employee, leaveBalances, defaultYear]
  );

  const employeeLeaveRequests = useMemo(
    () => (employee ? leaveRequests.filter((r) => r.employeeId === employee.employeeId) : []),
    [employee, leaveRequests]
  );

  const employeeLoans = useMemo(
    () => (employee ? loans.filter((l) => l.employeeId === employee.employeeId) : []),
    [employee, loans]
  );

  const employeeIncrements = useMemo(
    () => (employee ? increments.filter((i) => i.employeeId === employee.employeeId) : []),
    [employee, increments]
  );

  const employeeSettlements = useMemo(
    () => (employee ? settlements.filter((s) => s.employeeId === employee.employeeId) : []),
    [employee, settlements]
  );

  const gradeById = useMemo(() => {
    const map = new Map<number, SalaryGrade>();
    salaryGrades.forEach((g) => map.set(g.id, g));
    return map;
  }, [salaryGrades]);

  const shiftById = useMemo(() => {
    const map = new Map<number, ShiftDefinition>();
    shifts.forEach((s) => map.set(s.id, s));
    return map;
  }, [shifts]);

  useEffect(() => {
    if (employeeId) {
      setSubView('profile');
      setHistoryError('');
      setSelectedHistorySlip(null);
    }
  }, [employeeId]);

  useEffect(() => {
    onSubViewChange?.(employeeId ? subView : null);
  }, [employeeId, subView, onSubViewChange]);

  useEffect(() => {
    if (!employeeId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedHistorySlip) {
          setSelectedHistorySlip(null);
        } else if (subView !== 'profile') {
          setSubView('profile');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [employeeId, subView, selectedHistorySlip, onClose]);

  const loadHistory = useCallback(async (empId: string) => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const res = await apiFetch(`/api/employee-history/${encodeURIComponent(empId)}`);
      const data = (await res.json()) as {history?: EmployeeHistoryItem[]; error?: string};
      if (!res.ok) {
        setHistoryError(data.error || (isEn ? 'Failed to load data.' : 'তথ্য লোড করা যায়নি।'));
        return;
      }
      setHistoryRows(data.history || []);
    } catch {
      setHistoryError(isEn ? 'Network error occurred.' : 'নেটওয়ার্ক ত্রুটি হয়েছে।');
    } finally {
      setHistoryLoading(false);
    }
  }, [isEn]);

  const openHistorySubView = () => {
    if (!employee) return;
    setSelectedHistorySlip(null);
    setSubView('history');
    loadHistory(employee.employeeId);
  };

  if (!employeeId) return null;

  if (!employee) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs no-print"
        role="dialog"
        aria-modal="true"
        onClick={onClose}
      >
        <div
          className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
              <AlertCircle className="h-5 w-5 shrink-0" />
              <span>{isEn ? 'Employee profile not found' : 'শ্রমিকের প্রোফাইল পাওয়া যায়নি'}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <p className="text-xs text-slate-600">
            {isEn ? (
              <>
                No record was found for ID <span className="font-mono-num font-semibold text-slate-900">{employeeId}</span>.
              </>
            ) : (
              <>
                আইডি <span className="font-mono-num font-semibold text-slate-900">{employeeId}</span>-এর তথ্য বর্তমানে তালিকাভুক্ত নেই।
              </>
            )}
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-800 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-900"
            >
              {isEn ? 'Close' : 'বন্ধ করুন'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (subView === 'edit') {
    return (
      <EmployeeFormModal
        open
        editingEmployee={employee}
        employees={employees}
        managedDepartments={departments}
        managedDesignations={designations}
        salaryGrades={salaryGrades}
        shifts={shifts}
        paymentMethods={paymentMethods}
        settings={settings}
        onClose={() => setSubView('profile')}
        onSaved={async (savedEmployeeId) => {
          await onRefresh();
          onChangeEmployeeId(savedEmployeeId);
          setSubView('profile');
        }}
      />
    );
  }

  if (subView === 'attendance') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 overflow-hidden print:static print:inset-auto print:block print:bg-white print:p-0 print:overflow-visible"
        role="dialog"
        aria-modal="true"
        onClick={onClose}
      >
        <div
          className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-2xl print:max-h-none print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:bg-white print:shadow-none"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6 no-print">
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {isEn
                  ? `Employee Attendance & Job Card — ${employee.name}`
                  : `শ্রমিকের অ্যাটেন্ডেন্স লিস্ট ও জব কার্ড — ${employee.name}`}
              </h3>
              <p className="text-xs text-slate-500 truncate">
                <span className="font-mono-num">{employee.employeeId}</span> · {employee.department} ·{' '}
                {employee.designation}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSubView('profile')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {isEn ? 'Back to Profile' : 'প্রোফাইলে ফিরুন'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 print:overflow-visible print:p-0">
            <WorkerAttendanceListView
              settings={settings}
              employees={employees}
              defaultYear={defaultYear}
              defaultMonth={defaultMonth}
              initialEmployeeId={employee.employeeId}
              allowEmployeeSwitch
              isModal
            />
          </div>
        </div>
      </div>
    );
  }

  if (subView === 'history') {
    if (selectedHistorySlip) {
      return (
        <HistoryPayslipModal
          employee={employee}
          item={selectedHistorySlip}
          settings={settings}
          onBack={() => setSelectedHistorySlip(null)}
          onClose={onClose}
          onOpenPayslip={onOpenPayslip}
        />
      );
    }

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
        role="dialog"
        aria-modal="true"
        onClick={onClose}
      >
        <div
          className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {isEn
                  ? `Monthly Salary History — ${employee.name}`
                  : `শ্রমিকের মাসিক বেতন ইতিহাস — ${employee.name}`}
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {isEn ? 'ID:' : 'আইডি:'} <span className="font-mono-num">{employee.employeeId}</span> · {employee.department}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSubView('profile')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {isEn ? 'Back to Profile' : 'প্রোফাইলে ফিরুন'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            {historyLoading ? (
              <div className="space-y-2">
                <div className="h-9 rounded-lg bg-slate-100 animate-pulse" />
                <div className="h-32 rounded-lg bg-slate-100 animate-pulse" />
              </div>
            ) : historyError ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                <span>{historyError}</span>
                <button
                  type="button"
                  onClick={() => loadHistory(employee.employeeId)}
                  className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700"
                >
                  {isEn ? 'Retry' : 'পুনরায় চেষ্টা'}
                </button>
              </div>
            ) : historyRows.length === 0 ? (
              <p className="text-sm text-slate-500">
                {isEn ? 'No monthly salary records have been generated yet.' : 'এখনো কোনো মাসের বেতন রেকর্ড তৈরি হয়নি।'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5">{isEn ? 'Month & Year' : 'মাস ও বছর'}</th>
                      <th className="px-3 py-2.5 text-right">{isEn ? 'Present' : 'উপস্থিত'}</th>
                      <th className="px-3 py-2.5 text-right">{isEn ? 'Absent' : 'অনুপস্থিত'}</th>
                      <th className="px-3 py-2.5 text-right">Gross</th>
                      <th className="px-3 py-2.5 text-right">{isEn ? 'OT Pay' : 'OT টাকা'}</th>
                      <th className="px-3 py-2.5 text-right">{isEn ? 'Bonus' : 'বোনাস'}</th>
                      <th className="px-3 py-2.5 text-right">{isEn ? 'Deduction' : 'কর্তন'}</th>
                      <th className="px-3 py-2.5 text-right">{isEn ? 'Net Salary' : 'নিট বেতন'}</th>
                      <th className="px-3 py-2.5 text-center">{isEn ? 'Payslip' : 'পে-স্লিপ'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyRows.map((r) => (
                      <tr key={r.monthKey} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                          {formatMonthLabel(r.year, r.month, settings.language)}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right text-emerald-700">
                          {r.effectivePresentDays}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right text-rose-700">
                          {r.effectiveAbsentDays}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right">
                          {formatBDT(r.grossSalary, settings.currency)}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right">
                          {formatBDT(r.totalOtAmount, settings.currency)}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right">
                          {formatBDT(r.totalBonus, settings.currency)}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right text-rose-700">
                          {formatBDT(r.totalDeduction, settings.currency)}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right font-semibold text-teal-700">
                          {formatBDT(r.netSalary, settings.currency)}
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedHistorySlip(r)}
                            title={
                              isEn
                                ? `View payslip for ${formatMonthLabel(r.year, r.month, settings.language)}`
                                : `${formatMonthLabel(r.year, r.month, settings.language)}-এর পে-স্লিপ দেখুন`
                            }
                            aria-label={
                              isEn
                                ? `View payslip for ${formatMonthLabel(r.year, r.month, settings.language)}`
                                : `${formatMonthLabel(r.year, r.month, settings.language)}-এর পে-স্লিপ দেখুন`
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50/70 px-2 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100"
                          >
                            <Receipt className="h-3.5 w-3.5" />
                            <span>{isEn ? 'View' : 'দেখুন'}</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (subView === 'leaves_loans') {
    const totalLoanPrincipal = employeeLoans.reduce((s, l) => s + Number(l.principalAmount || 0), 0);
    const totalLoanRemaining = employeeLoans
      .filter((l) => l.status === 'active' || l.status === 'paused')
      .reduce((s, l) => s + Number(l.remainingBalance || 0), 0);
    const totalLoanPaid = employeeLoans.reduce((s, l) => s + Number(l.paidAmount || 0), 0);

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
        role="dialog"
        aria-modal="true"
        onClick={onClose}
      >
        <div
          className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {isEn
                  ? `Leaves & Loans Summary — ${employee.name}`
                  : `ছুটি ও লোনের সারসংক্ষেপ — ${employee.name}`}
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {isEn ? 'ID:' : 'আইডি:'} <span className="font-mono-num">{employee.employeeId}</span> · {employee.department} · {defaultYear}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSubView('profile')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {isEn ? 'Back to Profile' : 'প্রোফাইলে ফিরুন'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
            {canViewLeaves && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                    <CalendarDays className="h-4 w-4 text-teal-700" />
                    {isEn ? `Leave Balance (${employeeLeaveBalance?.year || defaultYear})` : `বাৎসরিক ছুটির ব্যালেন্স (${employeeLeaveBalance?.year || defaultYear})`}
                  </h4>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {employeeLeaveBalance && employeeLeaveBalance.pendingCount > 0 && (
                      <span className="font-mono-num text-xs font-semibold text-amber-700">
                        {employeeLeaveBalance.pendingCount} {isEn ? 'pending request(s)' : 'টি অপেক্ষমাণ আবেদন'}
                      </span>
                    )}
                    {onNavigateTab && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateTab('leaves');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-50 transition-colors whitespace-nowrap"
                      >
                        <span>{isEn ? 'Open Leave Module' : 'ছুটি মডিউলে যান'}</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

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
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {isEn ? 'Calendar year' : 'চলতি বছর'}
                      </div>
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
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {employeeLeaveRequests.slice(0, 12).map((req) => (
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
                  <div className="flex flex-wrap items-center gap-3">
                    {employeeLoans.length > 0 && (
                      <div className="font-mono-num flex flex-wrap items-center gap-3 text-xs text-slate-600">
                        <span>
                          {isEn ? 'Total:' : 'মোট:'} <strong>{formatBDT(totalLoanPrincipal, settings.currency)}</strong>
                        </span>
                        <span>·</span>
                        <span>
                          {isEn ? 'Paid:' : 'পরিশোধিত:'} <strong className="text-emerald-700">{formatBDT(totalLoanPaid, settings.currency)}</strong>
                        </span>
                        <span>·</span>
                        <span>
                          {isEn ? 'Remaining:' : 'বাকি:'} <strong className="text-rose-700">{formatBDT(totalLoanRemaining, settings.currency)}</strong>
                        </span>
                      </div>
                    )}
                    {onNavigateTab && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateTab('loans');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-50 transition-colors whitespace-nowrap"
                      >
                        <span>{isEn ? 'Open Loans Module' : 'লোন মডিউলে যান'}</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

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
                            <td className="font-mono-num px-3 py-2 text-right font-semibold text-rose-700">{formatBDT(ln.remainingBalance, settings.currency)}</td>
                            <td className="px-3 py-2 font-semibold capitalize text-slate-700">{ln.status}</td>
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
        </div>
      </div>
    );
  }

  if (subView === 'increments_exit') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
        role="dialog"
        aria-modal="true"
        onClick={onClose}
      >
        <div
          className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {isEn
                  ? `Increments & Exit Settlement — ${employee.name}`
                  : `বেতন বৃদ্ধি ও চূড়ান্ত হিসাব — ${employee.name}`}
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {isEn ? 'ID:' : 'আইডি:'} <span className="font-mono-num">{employee.employeeId}</span> · {employee.department} · {employee.designation}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSubView('profile')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {isEn ? 'Back to Profile' : 'প্রোফাইলে ফিরুন'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
            {canViewIncrements && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                    <TrendingUp className="h-4 w-4 text-teal-700" />
                    {isEn ? 'Salary Increment, Promotion & Transfer History' : 'বেতন বৃদ্ধি, পদোন্নতি ও বদলির ইতিহাস'}
                  </h4>
                  {onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateTab('increments');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-50 transition-colors whitespace-nowrap"
                    >
                      <span>{isEn ? 'Open Increments' : 'বেতন বৃদ্ধি মডিউলে যান'}</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  )}
                </div>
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
                  {onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateTab('settlements');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-50 transition-colors whitespace-nowrap"
                    >
                      <span>{isEn ? 'Open F&F Settlement' : 'চূড়ান্ত হিসাব মডিউলে যান'}</span>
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
                          <span
                            className={`font-semibold capitalize ${
                              st.status === 'finalized' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {st.status}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div>
                            <div className="text-slate-500">{isEn ? 'Pro-rata Gross' : 'আনুপাতিক বেতন'}</div>
                            <div className="font-mono-num font-semibold text-slate-900">{formatBDT(st.proRataGross, settings.currency)}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">
                              {isEn ? `Leave Encash (${st.leaveEncashmentDays}d ÷ ${st.leaveEncashmentDivisor})` : `ছুটি নগদায়ন (${st.leaveEncashmentDays}দিন ÷ ${st.leaveEncashmentDivisor})`}
                            </div>
                            <div className="font-mono-num font-semibold text-slate-900">{formatBDT(st.leaveEncashmentAmount, settings.currency)}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">{isEn ? 'Loan Recovery & Ded.' : 'লোন ও কর্তন'}</div>
                            <div className="font-mono-num font-semibold text-rose-700">-{formatBDT(st.totalDeduction, settings.currency)}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">{isEn ? 'Net Payable' : 'নিট প্রাপ্য'}</div>
                            <div className="font-mono-num font-bold text-teal-800">{formatBDT(st.netPayable, settings.currency)}</div>
                          </div>
                        </div>
                        {st.note && (
                          <p className="text-slate-600 border-t border-slate-200 pt-2">{st.note}</p>
                        )}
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
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 overflow-hidden backdrop-blur-xs no-print"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-teal-800 to-teal-900 p-4 sm:p-5 text-white">
          <div className="flex items-center gap-4">
            {employee.photo ? (
              <img
                src={employee.photo}
                alt={employee.name}
                className="h-16 w-16 sm:h-20 sm:w-20 rounded-xl object-cover border-2 border-white/80 shadow-md shrink-0 bg-white"
              />
            ) : (
              <div className="flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-xl bg-teal-700 text-white font-bold text-2xl border-2 border-white/80 shadow-md shrink-0">
                {employee.name.trim().charAt(0) || (isEn ? 'E' : 'শ')}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg sm:text-xl font-bold">{employee.name}</h3>
                {employee.bloodGroup && (
                  <span className="rounded bg-rose-500/90 px-2 py-0.5 text-xs font-bold text-white shadow-xs">
                    {employee.bloodGroup}
                  </span>
                )}
                <span
                  className={`rounded px-2 py-0.5 text-xs font-medium ${
                    employee.status === 'Active'
                      ? 'bg-emerald-500/90 text-white'
                      : 'bg-slate-400 text-white'
                  }`}
                >
                  {isEn
                    ? employee.status === 'Active'
                      ? 'Active'
                      : 'Inactive'
                    : employee.status === 'Active'
                      ? 'সক্রিয় (Active)'
                      : 'নিষ্ক্রিয়'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-teal-100 mt-1">
                {isEn ? 'ID:' : 'আইডি:'} <span className="font-mono-num font-semibold text-white">{employee.employeeId}</span>
                {employee.punchCardId && (
                  <>
                    {' '}
                    · {isEn ? 'Punch/Biometric:' : 'পাঞ্চ/বায়োমেট্রিক:'}{' '}
                    <span className="font-mono-num font-semibold text-amber-200">
                      {employee.punchCardId}
                    </span>
                  </>
                )}
              </p>
              <p className="text-xs text-teal-200/90 mt-0.5">
                {employee.department} · {employee.designation}{' '}
                {employee.section ? `(${employee.section})` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1.5 text-teal-200 hover:bg-teal-700/60 hover:text-white"
            aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-sm">
          {/* Personal & Compliance Overview */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[11px] font-semibold text-slate-500">
                {isEn ? 'Father / Spouse Name' : 'পিতা / স্বামীর নাম'}
              </span>
              <span className="font-medium text-slate-900">{employee.guardianName || '—'}</span>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[11px] font-semibold text-slate-500">
                {isEn ? 'Date of Birth & Age' : 'জন্ম তারিখ ও বয়স'}
              </span>
              <span className="font-medium text-slate-900">
                {employee.dob ? (
                  <>
                    <span className="font-mono-num">{employee.dob}</span>
                    {calculateAge(employee.dob) !== null && (
                      <span className="text-xs text-teal-700 font-semibold ml-1.5">
                        ({calculateAge(employee.dob)} {isEn ? 'yrs' : 'বছর'})
                      </span>
                    )}
                  </>
                ) : (
                  '—'
                )}
              </span>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[11px] font-semibold text-slate-500">
                {isEn ? 'Gender' : 'লিঙ্গ (Gender)'}
              </span>
              <span className="font-medium text-slate-900">
                {isEn
                  ? employee.gender || '—'
                  : employee.gender === 'Female'
                    ? 'নারী (Female)'
                    : employee.gender === 'Male'
                      ? 'পুরুষ (Male)'
                      : employee.gender || '—'}
              </span>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[11px] font-semibold text-slate-500">
                {isEn ? 'National ID (NID)' : 'জাতীয় পরিচয়পত্র (NID)'}
              </span>
              <span className="font-mono-num font-medium text-slate-900">
                {employee.nidNumber || '—'}
              </span>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[11px] font-semibold text-slate-500">
                {isEn ? 'Mobile Number' : 'মোবাইল নম্বর'}
              </span>
              <span className="font-mono-num font-medium text-slate-900">
                {employee.mobile || '—'}
              </span>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <span className="block text-[11px] font-semibold text-slate-500">
                {isEn ? 'Joining Date' : 'যোগদানের তারিখ'}
              </span>
              <span className="font-mono-num font-medium text-slate-900">
                {employee.joiningDate || '—'}
              </span>
            </div>

            {(employee.email || employee.maritalStatus || employee.nationality || employee.religion || employee.passportOrBirthNo) && (
              <>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <span className="block text-[11px] font-semibold text-slate-500">
                    {isEn ? 'Email Address' : 'ইমেইল ঠিকানা'}
                  </span>
                  <span className="font-medium text-slate-900 break-all">
                    {employee.email || '—'}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <span className="block text-[11px] font-semibold text-slate-500">
                    {isEn ? 'Marital Status / Religion' : 'বৈবাহিক অবস্থা / ধর্ম'}
                  </span>
                  <span className="font-medium text-slate-900">
                    {[employee.maritalStatus, employee.religion].filter(Boolean).join(' · ') || '—'}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <span className="block text-[11px] font-semibold text-slate-500">
                    {isEn ? 'Nationality / Passport' : 'জাতীয়তা / পাসপোর্ট'}
                  </span>
                  <span className="font-medium text-slate-900">
                    {[employee.nationality, employee.passportOrBirthNo].filter(Boolean).join(' · ') || '—'}
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Roster Shift & Work Details */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <Briefcase className="h-4 w-4 text-teal-700" />
              {isEn ? 'Employment, Grade & Roster Shift' : 'কর্মসংস্থান, গ্রেড ও রোস্টার ডিউটি শিফট'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-slate-500">{isEn ? 'Labor Category:' : 'শ্রম আইন বিভাগ:'}</span>
                <span className="font-semibold text-slate-900 ml-1">
                  {isEn
                    ? STAFF_CATEGORY_LABELS[normalizeStaffCategory(employee.staffCategory)].en
                    : STAFF_CATEGORY_LABELS[normalizeStaffCategory(employee.staffCategory)].bn}
                </span>
              </div>
              <div>
                <span className="text-slate-500">{isEn ? 'Salary Grade:' : 'বেতন গ্রেড:'}</span>
                <span className="font-semibold text-slate-900 ml-1">
                  {employee.salaryGradeId && gradeById.get(employee.salaryGradeId)
                    ? gradeById.get(employee.salaryGradeId)!.gradeName
                    : isEn
                      ? 'Custom'
                      : 'কাস্টম'}
                </span>
              </div>
              <div>
                <span className="text-slate-500">{isEn ? 'Default Shift:' : 'ডিফল্ট শিফট:'}</span>
                <span className="font-semibold text-slate-900 ml-1">
                  {employee.defaultShiftId && shiftById.get(employee.defaultShiftId)
                    ? `[${shiftById.get(employee.defaultShiftId)!.code}] ${shiftById.get(employee.defaultShiftId)!.name}`
                    : isEn
                      ? 'Unassigned'
                      : 'অনির্ধারিত'}
                </span>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <span className="text-slate-500">{isEn ? 'Weekly Off:' : 'সাপ্তাহিক ছুটি:'}</span>
                <span className="font-semibold text-slate-900 ml-1">
                  {employee.defaultOffDays && employee.defaultOffDays.length > 0
                    ? employee.defaultOffDays
                        .map((d) => (isEn ? ENGLISH_WEEKDAYS_SHORT[d] : BENGALI_WEEKDAYS_SHORT[d]))
                        .join(', ')
                    : isEn
                      ? 'Company Default Holidays'
                      : 'প্রতিষ্ঠানের সাধারণ ছুটি'}
                </span>
              </div>
              <div>
                <span className="text-slate-500">{isEn ? 'Employment Type:' : 'নিয়োগের ধরন:'}</span>
                <span className="font-semibold text-slate-900 ml-1 capitalize">
                  {(employee.employmentType || 'permanent').replace('_', ' ')}
                </span>
              </div>
              <div>
                <span className="text-slate-500">{isEn ? 'OT Eligible:' : 'OT প্রযোজ্য:'}</span>
                <span className={`font-semibold ml-1 ${employee.isOvertimeEligible === false ? 'text-rose-700' : 'text-emerald-700'}`}>
                  {employee.isOvertimeEligible === false
                    ? isEn
                      ? 'No'
                      : 'না'
                    : isEn
                      ? 'Yes'
                      : 'হ্যাঁ'}
                </span>
              </div>
              <div>
                <span className="text-slate-500">{isEn ? 'Notice Period:' : 'নোটিশ পিরিয়ড:'}</span>
                <span className="font-mono-num font-semibold text-slate-900 ml-1">
                  {employee.noticePeriodDays != null
                    ? `${employee.noticePeriodDays} ${isEn ? 'days' : 'দিন'}`
                    : '—'}
                </span>
              </div>
              {employee.confirmationDate && (
                <div>
                  <span className="text-slate-500">{isEn ? 'Confirmation:' : 'স্থায়ীকরণ:'}</span>
                  <span className="font-mono-num font-semibold text-slate-900 ml-1">
                    {employee.confirmationDate}
                  </span>
                </div>
              )}
              {employee.contractEndDate && (
                <div>
                  <span className="text-slate-500">{isEn ? 'Contract End:' : 'চুক্তির মেয়াদ:'}</span>
                  <span className="font-mono-num font-semibold text-slate-900 ml-1">
                    {employee.contractEndDate}
                  </span>
                </div>
              )}
              {employee.workLocation && (
                <div>
                  <span className="text-slate-500">{isEn ? 'Work Location:' : 'কর্মস্থল:'}</span>
                  <span className="font-semibold text-slate-900 ml-1">{employee.workLocation}</span>
                </div>
              )}
              {employee.reportingManagerId && (
                <div>
                  <span className="text-slate-500">{isEn ? 'Reporting To:' : 'রিপোর্টিং ম্যানেজার:'}</span>
                  <span className="font-semibold text-slate-900 ml-1">
                    {(() => {
                      const mgr = employees.find((m) => m.employeeId === employee.reportingManagerId);
                      return mgr ? `${mgr.name} (${mgr.employeeId})` : employee.reportingManagerId;
                    })()}
                  </span>
                </div>
              )}
              {(employee.tinNumber || employee.taxZone || employee.pfMemberId || employee.pfJoinDate) && (
                <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-slate-200 pt-2.5 text-xs">
                  {employee.tinNumber && (
                    <span>
                      <span className="text-slate-500">e-TIN:</span>{' '}
                      <span className="font-mono-num font-semibold text-slate-900">{employee.tinNumber}</span>
                    </span>
                  )}
                  {employee.taxZone && (
                    <span>
                      <span className="text-slate-500">{isEn ? 'Tax Zone:' : 'ট্যাক্স জোন:'}</span>{' '}
                      <span className="font-semibold text-slate-900">{employee.taxZone}</span>
                    </span>
                  )}
                  {employee.pfMemberId && (
                    <span>
                      <span className="text-slate-500">{isEn ? 'PF Member ID:' : 'PF সদস্য আইডি:'}</span>{' '}
                      <span className="font-mono-num font-semibold text-slate-900">{employee.pfMemberId}</span>
                    </span>
                  )}
                  {employee.pfJoinDate && (
                    <span>
                      <span className="text-slate-500">{isEn ? 'PF Join Date:' : 'PF যোগদান:'}</span>{' '}
                      <span className="font-mono-num font-semibold text-slate-900">{employee.pfJoinDate}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Emergency Contact & Nominee Compliance */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-rose-200 bg-rose-50/30 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-rose-900">
                <PhoneCall className="h-4 w-4 text-rose-600" />
                {isEn ? 'Emergency Contact' : 'জরুরি যোগাযোগ ব্যক্তি (Emergency Contact)'}
              </div>
              <div className="space-y-1 text-xs">
                <div>
                  <span className="text-slate-500">{isEn ? 'Name:' : 'নাম:'}</span>{' '}
                  <span className="font-semibold text-slate-900">
                    {employee.emergencyContactName || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">{isEn ? 'Relation:' : 'সম্পর্ক:'}</span>{' '}
                  <span className="font-semibold text-slate-900">
                    {employee.emergencyContactRelation || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">{isEn ? 'Mobile:' : 'মোবাইল:'}</span>{' '}
                  {employee.emergencyContactMobile ? (
                    <a
                      href={`tel:${employee.emergencyContactMobile.replace(/[^0-9+*#()-]/g, '')}`}
                      className="font-mono-num font-bold text-teal-700 hover:underline"
                    >
                      {employee.emergencyContactMobile}
                    </a>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-teal-200 bg-teal-50/30 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-teal-900">
                <ShieldCheck className="h-4 w-4 text-teal-700" />
                {isEn ? 'Nominee Details' : 'নমিনির তথ্য (Nominee Details)'}
              </div>
              <div className="space-y-1 text-xs">
                <div>
                  <span className="text-slate-500">{isEn ? 'Nominee Name:' : 'নমিনির নাম:'}</span>{' '}
                  <span className="font-semibold text-slate-900">
                    {employee.nomineeName || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">{isEn ? 'Relation:' : 'সম্পর্ক:'}</span>{' '}
                  <span className="font-semibold text-slate-900">
                    {employee.nomineeRelation || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">{isEn ? 'Mobile:' : 'মোবাইল:'}</span>{' '}
                  <span className="font-mono-num font-semibold text-slate-900">
                    {employee.nomineeMobile || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">{isEn ? 'NID Number:' : 'এনআইডি নম্বর:'}</span>{' '}
                  <span className="font-mono-num font-semibold text-slate-900">
                    {employee.nomineeNid || '—'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Education & Experience */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <GraduationCap className="h-4 w-4 text-teal-700" />
              {isEn ? 'Education & Previous Experience' : 'শিক্ষা ও পূর্ব কাজের অভিজ্ঞতা'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-slate-500 block mb-0.5">
                  {isEn ? 'Educational Qualification:' : 'শিক্ষাগত যোগ্যতা:'}
                </span>
                <span className="font-medium text-slate-900">{employee.education || '—'}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-0.5">
                  {isEn ? 'Previous Work Experience:' : 'পূর্ব কাজের অভিজ্ঞতা:'}
                </span>
                <span className="font-medium text-slate-900">
                  {employee.experienceDetails || '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Salary Structure */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900 flex items-center gap-1.5">
                <CreditCard className="h-4 w-4 text-teal-700" />
                {isEn ? 'Salary Structure Breakdown' : 'বেতন কাঠামো ও হিসাব (Salary Breakdown)'}
              </span>
              <span className="text-slate-600">
                {isEn ? 'Gross Salary:' : 'মোট বেতন (Gross):'}{' '}
                <span className="font-mono-num font-bold text-teal-700 text-sm">
                  {formatBDT(calculateGrossSalary(employee), settings.currency)}
                </span>
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs text-center">
              <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                <div className="text-slate-500 text-[11px]">{isEn ? 'Basic Salary' : 'মূল বেতন'}</div>
                <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                  {formatBDT(employee.basicSalary, settings.currency)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                <div className="text-slate-500 text-[11px]">{isEn ? 'House Rent' : 'বাড়িভাড়া'}</div>
                <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                  {formatBDT(employee.houseRent, settings.currency)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                <div className="text-slate-500 text-[11px]">{isEn ? 'Medical' : 'চিকিৎসা'}</div>
                <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                  {formatBDT(employee.medicalAllowance, settings.currency)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                <div className="text-slate-500 text-[11px]">{isEn ? 'Transport' : 'যাতায়াত'}</div>
                <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                  {formatBDT(employee.transportAllowance, settings.currency)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                <div className="text-slate-500 text-[11px]">{isEn ? 'Other' : 'অন্যান্য'}</div>
                <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                  {formatBDT(employee.otherAllowance, settings.currency)}
                </div>
              </div>
              <div className="rounded-lg bg-teal-50 p-2 border border-teal-200">
                <div className="text-teal-700 text-[11px] font-semibold">
                  {isEn ? 'Payment Account' : 'পেমেন্ট হিসাব'}
                </div>
                <div
                  className="font-mono-num font-bold text-teal-900 mt-0.5 text-[11px] truncate"
                  title={employee.bankInfo || undefined}
                >
                  {(() => {
                    const p = resolveEmployeePaymentDisplay(employee, paymentMethods);
                    if (p.category === 'cash') return isEn ? 'Cash' : 'নগদ';
                    return `${p.bankOrProvider || (isEn ? p.labelEn : p.labelBn)}${p.branchName ? ` (${p.branchName})` : ''}: ${p.accountNumber || '—'}`;
                  })()}
                </div>
              </div>
            </div>
          </div>

          {/* Address */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <span className="block font-semibold text-slate-700 mb-1">
                {isEn ? 'Present Address' : 'বর্তমান ঠিকানা (Present Address)'}
              </span>
              <p className="text-slate-600 leading-relaxed">{employee.presentAddress || '—'}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <span className="block font-semibold text-slate-700 mb-1">
                {isEn ? 'Permanent Address' : 'স্থায়ী ঠিকানা (Permanent Address)'}
              </span>
              <p className="text-slate-600 leading-relaxed">{employee.permanentAddress || '—'}</p>
            </div>
          </div>

          {/* Secure Employee Documents */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <FileText className="h-4 w-4 text-teal-700" />
              {isEn ? 'Compliance Documents' : 'ডকুমেন্ট ও নথিপত্র'}
            </div>
            <EmployeeDocumentsPanel
              employeeId={employee.employeeId}
              settings={settings}
              canManage={canEditEmployee}
              compact
            />
          </div>
        </div>

        {/* Footer Quick Actions */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            {canEditEmployee && (
              <button
                type="button"
                onClick={() => setSubView('edit')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <Edit2 className="h-3.5 w-3.5" />
                {isEn ? 'Edit Profile' : 'সম্পাদনা করুন'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSubView('attendance')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 whitespace-nowrap"
            >
              <ClipboardList className="h-3.5 w-3.5" />
              {isEn ? 'Attendance List' : 'অ্যাটেন্ডেন্স লিস্ট'}
            </button>
            <button
              type="button"
              onClick={openHistorySubView}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 whitespace-nowrap"
            >
              <History className="h-3.5 w-3.5" />
              {isEn ? 'Salary History' : 'বেতনের ইতিহাস'}
            </button>
            {(canViewLeaves || canViewLoans) && (
              <button
                type="button"
                onClick={() => setSubView('leaves_loans')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <CalendarDays className="h-3.5 w-3.5" />
                {isEn ? 'Leave & Loans' : 'ছুটি ও লোন'}
              </button>
            )}
            {(canViewIncrements || canViewSettlements) && (
              <button
                type="button"
                onClick={() => setSubView('increments_exit')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <TrendingUp className="h-3.5 w-3.5" />
                {isEn ? 'Increments & Exit' : 'ইনক্রিমেন্ট ও হিসাব'}
              </button>
            )}
            {onOpenPayslip && employee.status === 'Active' && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPayslip(employee.employeeId);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <Receipt className="h-3.5 w-3.5" />
                {isEn ? 'Payslip' : 'বেতন স্লিপ'}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-900"
          >
            {isEn ? 'Close' : 'বন্ধ করুন'}
          </button>
        </div>
      </div>
    </div>
  );
}
