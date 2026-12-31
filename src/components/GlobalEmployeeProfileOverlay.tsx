import {
  AlertCircle,
  ArrowRight,
  Banknote,
  BookOpen,
  Briefcase,
  CalendarDays,
  ClipboardList,
  CreditCard,
  Edit2,
  ExternalLink,
  FileText,
  GraduationCap,
  History,
  PhoneCall,
  Receipt,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {
  BENGALI_WEEKDAYS_SHORT,
  ENGLISH_WEEKDAYS_SHORT,
  formatBDT,
  formatHours,
  formatMonthLabel,
} from '../shared/formatters';
import {
  calculateAge,
  calculateGrossSalary,
  getMonthKey,
  hasModulePermission,
  normalizeStaffCategory,
  resolveEmployeePaymentDisplay,
  round2,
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
  type EmployeeModuleDeepLink,
  type EmployeeRecurringItem,
  type EmployeeSettlement,
  type LeaveRequest,
  type LeaveTypeDefinition,
  type MonthConfig,
  type MonthlyAdjustment,
  type PaymentMethodDefinition,
  type PfLedgerEntry,
  type SalaryArrear,
  type SalaryDisbursement,
  type SalaryGrade,
  type ShiftDefinition,
  type UserRole,
} from '../shared/payrollEngine';
import {apiFetch, canAccessNavTab, resolveEffectivePermissions} from '../utils/authClient';
import EmployeeDocumentsPanel from './EmployeeDocumentsPanel';
import EmployeeFormModal from './EmployeeFormModal';
import EmployeeProfilePayPfTab from './EmployeeProfilePayPfTab';
import EmployeeProfileWorkforceTab from './EmployeeProfileWorkforceTab';
import HistoryPayslipModal, {type HistoryPayslipItem} from './HistoryPayslipModal';
import SearchableWorkerSelect from './SearchableWorkerSelect';
import WorkerAttendanceListView from './WorkerAttendanceListView';

export type ProfileOverlaySubView =
  | 'profile'
  | 'edit'
  | 'attendance'
  | 'pay_adjustments'
  | 'leaves_loans'
  | 'pf_tax'
  | 'increments_exit'
  | 'history';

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
  monthConfig: MonthConfig;
  salaryRows?: CalculatedSalaryRow[];
  adjustments?: MonthlyAdjustment[];
  disbursements?: SalaryDisbursement[];
  recurringItems?: EmployeeRecurringItem[];
  salaryArrears?: SalaryArrear[];
  pfLedger?: PfLedgerEntry[];
  loans?: EmployeeLoan[];
  leaveBalances?: EmployeeLeaveBalance[];
  leaveRequests?: LeaveRequest[];
  leaveTypes?: LeaveTypeDefinition[];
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
  onNavigateModule?: (link: Omit<EmployeeModuleDeepLink, 'nonce'>) => void;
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
  monthConfig,
  salaryRows = [],
  adjustments = [],
  disbursements = [],
  recurringItems = [],
  salaryArrears = [],
  pfLedger = [],
  loans = [],
  leaveBalances = [],
  leaveRequests = [],
  leaveTypes = [],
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
  onNavigateModule,
}: GlobalEmployeeProfileOverlayProps) {
  const isEn = settings.language === 'en';
  const effectiveSubject = currentUser || userRole;
  const effectivePermissions = resolveEffectivePermissions(effectiveSubject);
  const isAdmin = (currentUser?.role || userRole) === 'admin';

  const canEditEmployee = isAdmin || hasModulePermission(effectivePermissions, 'employees', 'manage');
  const canViewDocuments = isAdmin || hasModulePermission(effectivePermissions, 'employees', 'view');
  const canViewAttendance = isAdmin || hasModulePermission(effectivePermissions, 'attendance', 'view');
  const canViewLeaves = isAdmin || hasModulePermission(effectivePermissions, 'leaves', 'view');
  const canManageLeaves = isAdmin || hasModulePermission(effectivePermissions, 'leaves', 'manage');
  const canViewLoans = isAdmin || hasModulePermission(effectivePermissions, 'loans', 'view');
  const canManageLoans = isAdmin || hasModulePermission(effectivePermissions, 'loans', 'manage');
  const canViewIncrements = isAdmin || hasModulePermission(effectivePermissions, 'increments', 'view');
  const canManageIncrements = isAdmin || hasModulePermission(effectivePermissions, 'increments', 'manage');
  const canViewSettlements = isAdmin || hasModulePermission(effectivePermissions, 'settlements', 'view');
  const canManageOt = isAdmin || hasModulePermission(effectivePermissions, 'overtime', 'manage');
  const canManageBonus = isAdmin || hasModulePermission(effectivePermissions, 'bonus', 'manage');
  const canViewPayroll =
    isAdmin ||
    hasModulePermission(effectivePermissions, 'payroll', 'view') ||
    hasModulePermission(effectivePermissions, 'overtime', 'view') ||
    hasModulePermission(effectivePermissions, 'bonus', 'view');
  const canManagePayroll = isAdmin || hasModulePermission(effectivePermissions, 'payroll', 'manage');

  const canAccessAttendance = canAccessNavTab(effectiveSubject, 'attendance');
  const canAccessRoster = canAccessNavTab(effectiveSubject, 'roster');
  const canAccessOt = canAccessNavTab(effectiveSubject, 'ot');
  const canAccessBonus = canAccessNavTab(effectiveSubject, 'bonus');
  const canAccessSalarySheet = canAccessNavTab(effectiveSubject, 'salary-sheet');
  const canAccessPayslip = Boolean(onOpenPayslip) && canAccessNavTab(effectiveSubject, 'salary-slip');
  const canAccessDisbursement = canAccessNavTab(effectiveSubject, 'disbursement');
  const canAccessPfTax = canAccessNavTab(effectiveSubject, 'pf-tax');
  const canAccessReports = canAccessNavTab(effectiveSubject, 'reports');
  const canAccessSettlements = canAccessNavTab(effectiveSubject, 'settlements');

  const [subView, setSubView] = useState<ProfileOverlaySubView>('profile');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRows, setHistoryRows] = useState<EmployeeHistoryItem[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [selectedHistorySlip, setSelectedHistorySlip] = useState<EmployeeHistoryItem | null>(null);

  useEscapeKey(Boolean(employeeId) && !selectedHistorySlip && subView === 'profile', onClose);

  const employee = useMemo(
    () => (employeeId ? employees.find((e) => e.employeeId === employeeId) || null : null),
    [employeeId, employees]
  );

  const currentMonthKey = getMonthKey(monthConfig.year, monthConfig.month);
  const currentMonthLabel = formatMonthLabel(monthConfig.year, monthConfig.month, settings.language);

  const currentSalaryRow = useMemo(
    () => (employee ? salaryRows.find((r) => r.employee.employeeId === employee.employeeId) : undefined),
    [employee, salaryRows]
  );

  const currentAdjustment = useMemo(
    () =>
      employee
        ? adjustments.find(
            (a) => a.employeeId === employee.employeeId && a.monthKey === currentMonthKey
          )
        : undefined,
    [employee, adjustments, currentMonthKey]
  );

  const currentDisbursement = useMemo(
    () =>
      employee
        ? disbursements.find(
            (d) => d.employeeId === employee.employeeId && d.monthKey === currentMonthKey
          )
        : undefined,
    [employee, disbursements, currentMonthKey]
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

  const employeePfBalance = useMemo(() => {
    if (!employee) return 0;
    return pfLedger
      .filter((p) => p.employeeId === employee.employeeId)
      .reduce((sum, p) => round2(sum + p.employeeShare + p.employerShare), 0);
  }, [pfLedger, employee]);

  const employeeRecurringCount = useMemo(
    () =>
      employee
        ? recurringItems.filter((r) => r.employeeId === employee.employeeId && r.isActive).length
        : 0,
    [recurringItems, employee]
  );

  const employeePendingArrearsTotal = useMemo(
    () =>
      employee
        ? salaryArrears
            .filter((a) => a.employeeId === employee.employeeId)
            .reduce((sum, a) => round2(sum + a.amount), 0)
        : 0,
    [salaryArrears, employee]
  );

  const activeLoanRemaining = useMemo(
    () =>
      employeeLoans
        .filter((l) => l.status === 'active' || l.status === 'paused')
        .reduce((sum, l) => round2(sum + Number(l.remainingBalance || 0)), 0),
    [employeeLoans]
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

  const loadHistory = useCallback(
    async (empId: string) => {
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
    },
    [isEn]
  );

  const selectSubTab = (next: ProfileOverlaySubView) => {
    setSelectedHistorySlip(null);
    setSubView(next);
    if (next === 'history' && employee) {
      loadHistory(employee.employeeId);
    }
  };

  const navigateExternalModule = (link: Omit<EmployeeModuleDeepLink, 'nonce'>) => {
    onClose();
    if (onNavigateModule) {
      onNavigateModule(link);
    } else if (
      onNavigateTab &&
      (link.tab === 'leaves' ||
        link.tab === 'loans' ||
        link.tab === 'increments' ||
        link.tab === 'settlements')
    ) {
      onNavigateTab(link.tab);
    }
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
              <span>{isEn ? 'Employee profile not found' : 'কর্মীর প্রোফাইল পাওয়া যায়নি'}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <p className="text-xs text-slate-600">
            {isEn ? (
              <>
                No record was found for ID{' '}
                <span className="font-mono-num font-semibold text-slate-900">{employeeId}</span>.
              </>
            ) : (
              <>
                আইডি <span className="font-mono-num font-semibold text-slate-900">{employeeId}</span>-এর
                তথ্য বর্তমানে তালিকাভুক্ত নেই।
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

  if (subView === 'history' && selectedHistorySlip) {
    return (
      <HistoryPayslipModal
        employee={employee}
        item={selectedHistorySlip}
        settings={settings}
        paymentMethods={paymentMethods}
        monthConfig={monthConfig}
        leaveBalance={employeeLeaveBalance}
        loans={employeeLoans}
        recurringItems={recurringItems}
        salaryArrears={salaryArrears}
        pfLedger={pfLedger}
        onBack={() => setSelectedHistorySlip(null)}
        onClose={onClose}
        onOpenPayslip={onOpenPayslip}
      />
    );
  }

  const tabs: Array<{
    id: ProfileOverlaySubView;
    labelEn: string;
    labelBn: string;
    icon: typeof UserCheck;
    visible: boolean;
  }> = [
    {id: 'profile', labelEn: 'Overview & Links', labelBn: 'প্রোফাইল ও মডিউল', icon: UserCheck, visible: true},
    {id: 'attendance', labelEn: 'Attendance', labelBn: 'হাজিরা ও কার্ড', icon: ClipboardList, visible: canViewAttendance},
    {
      id: 'pay_adjustments',
      labelEn: 'Pay, OT & Bonus',
      labelBn: 'বেতন, OT ও বোনাস',
      icon: Banknote,
      visible: canViewPayroll,
    },
    {
      id: 'leaves_loans',
      labelEn: 'Leaves & Loans',
      labelBn: 'ছুটি ও লোন',
      icon: CalendarDays,
      visible: canViewLeaves || canViewLoans,
    },
    {
      id: 'pf_tax',
      labelEn: 'PF & Income Tax',
      labelBn: 'PF ও আয়কর',
      icon: BookOpen,
      visible: canViewPayroll,
    },
    {
      id: 'increments_exit',
      labelEn: 'Career & Exit',
      labelBn: 'ইনক্রিমেন্ট ও বিদায়',
      icon: TrendingUp,
      visible: canViewIncrements || canViewSettlements,
    },
    {
      id: 'history',
      labelEn: 'Salary History',
      labelBn: 'বেতন ইতিহাস',
      icon: History,
      visible: canViewPayroll,
    },
  ];

  const isPrintFullAttendance = subView === 'attendance';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4 overflow-hidden backdrop-blur-xs ${
        isPrintFullAttendance
          ? 'print:static print:inset-auto print:block print:bg-white print:p-0 print:overflow-visible'
          : 'no-print'
      }`}
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className={`flex max-h-[calc(100dvh-1rem)] sm:max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl ${
          isPrintFullAttendance
            ? 'print:max-h-none print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:bg-white print:shadow-none'
            : ''
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Executive Profile Header */}
        <div className="flex shrink-0 flex-col gap-3 border-b border-slate-200 bg-gradient-to-r from-teal-800 to-teal-900 p-4 sm:px-6 sm:py-4 text-white lg:flex-row lg:items-center lg:justify-between no-print">
          <div className="flex items-center gap-3.5 min-w-0">
            {employee.photo ? (
              <img
                src={employee.photo}
                alt={employee.name}
                className="h-14 w-14 sm:h-16 sm:w-16 rounded-xl object-cover border-2 border-white/80 shadow-md shrink-0 bg-white"
              />
            ) : (
              <div className="flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-xl bg-teal-700 text-white font-bold text-xl border-2 border-white/80 shadow-md shrink-0">
                {employee.name.trim().charAt(0) || (isEn ? 'E' : 'ক')}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base sm:text-lg font-bold truncate">{employee.name}</h3>
                {employee.bloodGroup && (
                  <span className="text-xs font-semibold text-rose-200">{employee.bloodGroup}</span>
                )}
                <span
                  className={`text-xs font-semibold ${
                    employee.status === 'Active' ? 'text-emerald-200' : 'text-slate-300'
                  }`}
                >
                  · {isEn ? employee.status : employee.status === 'Active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                </span>
              </div>
              <p className="text-xs text-teal-100 mt-0.5 truncate">
                <span className="font-mono-num font-semibold text-white">{employee.employeeId}</span>
                {employee.punchCardId ? ` · Punch: ${employee.punchCardId}` : ''} · {employee.department} ·{' '}
                {employee.designation}
                {employee.section ? ` (${employee.section})` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="w-52 text-slate-900">
              <SearchableWorkerSelect
                employees={employees}
                value={employee.employeeId}
                onChange={(nextId) => {
                  if (nextId && nextId !== employee.employeeId) {
                    onChangeEmployeeId(nextId);
                  }
                }}
                language={settings.language}
                compact
                placeholder={isEn ? 'Switch employee...' : 'অন্য কর্মী দেখুন...'}
                ariaLabel={isEn ? 'Switch employee' : 'কর্মী পরিবর্তন'}
              />
            </div>
            {canEditEmployee && (
              <button
                type="button"
                onClick={() => setSubView('edit')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25 whitespace-nowrap transition-colors"
              >
                <Edit2 className="h-3.5 w-3.5" />
                <span>{isEn ? 'Edit' : 'সম্পাদনা'}</span>
              </button>
            )}
            {canAccessPayslip && employee.status === 'Active' && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPayslip?.(employee.employeeId, monthConfig.year, monthConfig.month);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-teal-900 hover:bg-teal-50 whitespace-nowrap transition-colors"
              >
                <Receipt className="h-3.5 w-3.5" />
                <span>{isEn ? 'Payslip' : 'বেতন স্লিপ'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg text-teal-200 hover:bg-teal-700/60 hover:text-white"
              aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Unified Single-Line Segmented Tabs */}
        <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 py-2 sm:px-6 no-print">
          {tabs
            .filter((t) => t.visible)
            .map((t) => {
              const Icon = t.icon;
              const active = subView === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectSubTab(t.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-teal-700 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{isEn ? t.labelEn : t.labelBn}</span>
                </button>
              );
            })}
        </div>

        {/* Active Sub-View Body */}
        <div
          className={`flex-1 overflow-y-auto p-4 sm:p-6 ${
            isPrintFullAttendance ? 'print:overflow-visible print:p-0' : ''
          }`}
        >
          {subView === 'attendance' && (
            <div className="space-y-4">
              {canAccessAttendance && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs no-print">
                  <span className="text-slate-600">
                    {isEn
                      ? 'Need to mark daily cells, edit punch times, or assign roster shifts?'
                      : 'দৈনিক হাজিরা সেল, পাঞ্চ সময় বা রোস্টার শিফট পরিবর্তন করতে সরাসরি মডিউলে যান:'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        navigateExternalModule({
                          tab: 'attendance',
                          subTab: 'attendance',
                          employeeId: employee.employeeId,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-teal-700 hover:bg-teal-50 whitespace-nowrap"
                    >
                      <span>{isEn ? 'Attendance Matrix' : 'দৈনিক হাজিরা গ্রিড'}</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        navigateExternalModule({
                          tab: 'attendance',
                          subTab: 'time-sheet',
                          employeeId: employee.employeeId,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                    >
                      <span>{isEn ? 'Time Sheet (In/Out)' : 'ইন/আউট টাইম শিট'}</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                    {(canAccessRoster || canAccessAttendance) && (
                      <button
                        type="button"
                        onClick={() =>
                          navigateExternalModule({
                            tab: canAccessRoster ? 'roster' : 'attendance',
                            subTab: 'roster',
                            employeeId: employee.employeeId,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                      >
                        <span>{isEn ? 'Shift Roster' : 'শিফট রোস্টার'}</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              )}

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
          )}

          {subView === 'pay_adjustments' && (
            <EmployeeProfilePayPfTab
              mode="pay_adjustments"
              employee={employee}
              settings={settings}
              monthConfig={monthConfig}
              salaryRow={currentSalaryRow}
              adjustment={currentAdjustment}
              disbursement={currentDisbursement}
              recurringItems={recurringItems}
              salaryArrears={salaryArrears}
              pfLedger={pfLedger}
              settlements={settlements}
              canManageOt={canManageOt}
              canManageBonus={canManageBonus}
              canManagePayroll={canManagePayroll}
              canAccessSalarySheet={canAccessSalarySheet}
              canAccessOt={canAccessOt}
              canAccessBonus={canAccessBonus}
              canAccessPayslip={canAccessPayslip}
              canAccessReports={canAccessReports}
              onRefresh={onRefresh}
              onOpenPayslip={(empId, y, m) => {
                onClose();
                onOpenPayslip?.(empId, y, m);
              }}
              onNavigateModule={navigateExternalModule}
            />
          )}

          {subView === 'pf_tax' && (
            <EmployeeProfilePayPfTab
              mode="pf_tax"
              employee={employee}
              settings={settings}
              monthConfig={monthConfig}
              salaryRow={currentSalaryRow}
              adjustment={currentAdjustment}
              disbursement={currentDisbursement}
              recurringItems={recurringItems}
              salaryArrears={salaryArrears}
              pfLedger={pfLedger}
              settlements={settlements}
              canManageOt={canManageOt}
              canManageBonus={canManageBonus}
              canManagePayroll={canManagePayroll}
              canAccessSalarySheet={canAccessSalarySheet}
              canAccessOt={canAccessOt}
              canAccessBonus={canAccessBonus}
              canAccessPayslip={canAccessPayslip}
              canAccessReports={canAccessReports}
              onRefresh={onRefresh}
              onOpenPayslip={(empId, y, m) => {
                onClose();
                onOpenPayslip?.(empId, y, m);
              }}
              onNavigateModule={navigateExternalModule}
            />
          )}

          {subView === 'leaves_loans' && (
            <EmployeeProfileWorkforceTab
              mode="leaves_loans"
              employee={employee}
              settings={settings}
              monthConfig={monthConfig}
              defaultYear={defaultYear}
              departments={departments}
              designations={designations}
              salaryGrades={salaryGrades}
              leaveTypes={leaveTypes}
              employeeLeaveBalance={employeeLeaveBalance}
              employeeLeaveRequests={employeeLeaveRequests}
              employeeLoans={employeeLoans}
              employeeIncrements={employeeIncrements}
              employeeSettlements={employeeSettlements}
              canViewLeaves={canViewLeaves}
              canManageLeaves={canManageLeaves}
              canViewLoans={canViewLoans}
              canManageLoans={canManageLoans}
              canViewIncrements={canViewIncrements}
              canManageIncrements={canManageIncrements}
              canViewSettlements={canViewSettlements}
              canAccessSettlements={canAccessSettlements}
              onRefresh={onRefresh}
              onNavigateModule={navigateExternalModule}
            />
          )}

          {subView === 'increments_exit' && (
            <EmployeeProfileWorkforceTab
              mode="increments_exit"
              employee={employee}
              settings={settings}
              monthConfig={monthConfig}
              defaultYear={defaultYear}
              departments={departments}
              designations={designations}
              salaryGrades={salaryGrades}
              leaveTypes={leaveTypes}
              employeeLeaveBalance={employeeLeaveBalance}
              employeeLeaveRequests={employeeLeaveRequests}
              employeeLoans={employeeLoans}
              employeeIncrements={employeeIncrements}
              employeeSettlements={employeeSettlements}
              canViewLeaves={canViewLeaves}
              canManageLeaves={canManageLeaves}
              canViewLoans={canViewLoans}
              canManageLoans={canManageLoans}
              canViewIncrements={canViewIncrements}
              canManageIncrements={canManageIncrements}
              canViewSettlements={canViewSettlements}
              canAccessSettlements={canAccessSettlements}
              onRefresh={onRefresh}
              onNavigateModule={navigateExternalModule}
            />
          )}

          {subView === 'history' && (
            <div className="space-y-4">
              {canAccessReports && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
                  <span className="text-slate-600">
                    {isEn
                      ? 'Click any row to open its printable monthly payslip, or open full employee history report.'
                      : 'যেকোনো মাসের পে-স্লিপ প্রিন্ট করতে View চাপুন অথবা পূর্ণাঙ্গ ইতিহাস রিপোর্ট খুলুন:'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      navigateExternalModule({
                        tab: 'reports',
                        subTab: 'employee-history',
                        employeeId: employee.employeeId,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-teal-700 hover:bg-teal-50 whitespace-nowrap"
                  >
                    <span>{isEn ? 'Reports → Employee History' : 'রিপোর্ট → কর্মীর ইতিহাস'}</span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              )}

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
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5">{isEn ? 'Month & Year' : 'মাস ও বছর'}</th>
                        <th className="px-3 py-2.5 text-right">{isEn ? 'Present' : 'উপস্থিত'}</th>
                        <th className="px-3 py-2.5 text-right">{isEn ? 'Absent' : 'অনুপস্থিত'}</th>
                        <th className="px-3 py-2.5 text-right">Gross</th>
                        <th className="px-3 py-2.5 text-right">{isEn ? 'OT Pay' : 'OT টাকা'}</th>
                        <th className="px-3 py-2.5 text-right">{isEn ? 'Bonus' : 'বোনাস'}</th>
                        <th className="px-3 py-2.5 text-right">{isEn ? 'Deduction' : 'কর্তন'}</th>
                        <th className="px-3 py-2.5 text-right">{isEn ? 'Net Salary' : 'নিট বেতন'}</th>
                        <th className="px-3 py-2.5">{isEn ? 'Payment' : 'পরিশোধ'}</th>
                        <th className="px-3 py-2.5 text-center">{isEn ? 'Payslip' : 'পে-স্লিপ'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {historyRows.map((r) => {
                        const isPaid = r.disbursement?.status === 'paid';
                        const paidAmt = isPaid ? Number(r.disbursement?.paidAmount || r.netSalary) : 0;
                        const dueAmt = round2(Math.max(0, r.netSalary - paidAmt));
                        const isPartial = isPaid && paidAmt > 0.01 && dueAmt > 0.01;
                        return (
                          <tr key={r.monthKey} className="hover:bg-slate-50/70">
                            <td className="px-3 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                              {formatMonthLabel(r.year, r.month, settings.language)}
                            </td>
                            <td className="font-mono-num px-3 py-2.5 text-right text-emerald-700">{r.effectivePresentDays}</td>
                            <td className="font-mono-num px-3 py-2.5 text-right text-rose-700">{r.effectiveAbsentDays}</td>
                            <td className="font-mono-num px-3 py-2.5 text-right">{formatBDT(r.grossSalary, settings.currency)}</td>
                            <td className="font-mono-num px-3 py-2.5 text-right">{formatBDT(r.totalOtAmount, settings.currency)}</td>
                            <td className="font-mono-num px-3 py-2.5 text-right">{formatBDT(r.totalBonus, settings.currency)}</td>
                            <td className="font-mono-num px-3 py-2.5 text-right text-rose-700">
                              {formatBDT(r.totalDeduction, settings.currency)}
                            </td>
                            <td className="font-mono-num px-3 py-2.5 text-right font-semibold text-teal-700">
                              {formatBDT(r.netSalary, settings.currency)}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              {isPartial ? (
                                <span className="font-mono-num text-[11px] font-semibold text-amber-700">
                                  {isEn ? 'Partial' : 'আংশিক'} ({formatBDT(dueAmt, settings.currency)} {isEn ? 'due' : 'বাকি'})
                                </span>
                              ) : isPaid ? (
                                <span className="font-semibold text-emerald-700">{isEn ? 'Paid' : 'পরিশোধিত'}</span>
                              ) : (
                                <span className="font-semibold text-slate-500">{isEn ? 'Unpaid' : 'বাকি'}</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setSelectedHistorySlip(r)}
                                className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50/70 px-2 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100"
                              >
                                <Receipt className="h-3.5 w-3.5" />
                                <span>{isEn ? 'View' : 'দেখুন'}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {subView === 'profile' && (
            <div className="space-y-5 text-sm">
              {/* 360-Degree Employee Command Shortcuts */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    {isEn
                      ? `360° Employee Management Hub — ${currentMonthLabel}`
                      : `কর্মীর ৩৬০° সম্পূর্ণ ম্যানেজমেন্ট ও মডিউল লিংক — ${currentMonthLabel}`}
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {isEn
                      ? 'Manage directly inside tabs or jump to full module filtered to this employee'
                      : 'ট্যাব থেকে সরাসরি কাজ করুন অথবা এই কর্মীর জন্য সংশ্লিষ্ট মূল মডিউলে যান'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  {canViewPayroll && (
                    <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                      <div>
                        <div className="text-[11px] font-semibold text-slate-500">
                          {isEn ? 'Monthly Net Pay & Adjustments' : 'মাসিক নিট বেতন ও সমন্বয়'}
                        </div>
                        <div className="font-mono-num mt-0.5 text-base font-bold text-teal-800">
                          {currentSalaryRow
                            ? formatBDT(currentSalaryRow.netSalary, settings.currency)
                            : formatBDT(calculateGrossSalary(employee), settings.currency)}
                        </div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {currentSalaryRow
                            ? `${isEn ? 'OT' : 'OT'}: ${formatHours(currentSalaryRow.totalRegularOtHours + currentSalaryRow.totalHolidayOtHours)}h · ${isEn ? 'Bonus' : 'বোনাস'}: ${formatBDT(currentSalaryRow.totalBonus, settings.currency)}`
                            : `${isEn ? 'Rec' : 'স্থায়ী'}: ${employeeRecurringCount} · ${isEn ? 'Arr' : 'বকেয়া'}: ${formatBDT(employeePendingArrearsTotal, settings.currency)}`}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
                        <button
                          type="button"
                          onClick={() => selectSubTab('pay_adjustments')}
                          className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                        >
                          <span>{isEn ? 'Manage Pay / OT / Bonus' : 'বেতন / OT / বোনাস'}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        {canAccessDisbursement && (
                          <button
                            type="button"
                            onClick={() =>
                              navigateExternalModule({
                                tab: 'disbursement',
                                employeeId: employee.employeeId,
                              })
                            }
                            className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 ml-auto"
                          >
                            <span>{isEn ? 'Disbursement' : 'পরিশোধ'}</span>
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {canViewAttendance && (
                    <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                      <div>
                        <div className="text-[11px] font-semibold text-slate-500">
                          {isEn ? 'Attendance, Late & Shift' : 'হাজিরা, দেরি ও শিফট'}
                        </div>
                        <div className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
                          {currentSalaryRow
                            ? `${currentSalaryRow.effectivePresentDays} ${isEn ? 'Present' : 'উপস্থিত'} · ${currentSalaryRow.effectiveAbsentDays} ${isEn ? 'Abs' : 'অনু'}`
                            : employee.defaultShiftId && shiftById.get(employee.defaultShiftId)
                              ? shiftById.get(employee.defaultShiftId)!.name
                              : isEn
                                ? 'Job Card Ready'
                                : 'জব কার্ড প্রস্তুত'}
                        </div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {currentSalaryRow
                            ? `${isEn ? 'Late' : 'দেরি'}: ${currentSalaryRow.lateDays}d · ${isEn ? 'Night' : 'নাইট'}: ${currentSalaryRow.rosterNightShifts}`
                            : `ID: ${employee.employeeId}`}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
                        <button
                          type="button"
                          onClick={() => selectSubTab('attendance')}
                          className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                        >
                          <span>{isEn ? 'Job Card' : 'জব কার্ড'}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        {(canAccessRoster || canAccessAttendance) && (
                          <button
                            type="button"
                            onClick={() =>
                              navigateExternalModule({
                                tab: canAccessRoster ? 'roster' : 'attendance',
                                subTab: canAccessRoster ? 'roster' : 'attendance',
                                employeeId: employee.employeeId,
                              })
                            }
                            className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 ml-auto"
                          >
                            <span>{isEn ? 'Shifts & Roster' : 'শিফট ও রোস্টার'}</span>
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {(canViewLeaves || canViewLoans) && (
                    <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                      <div>
                        <div className="text-[11px] font-semibold text-slate-500">
                          {isEn ? 'Leaves & Active Loans' : 'ছুটি ও চলমান লোন'}
                        </div>
                        <div className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
                          {employeeLeaveBalance
                            ? `${employeeLeaveBalance.annualRemaining + employeeLeaveBalance.casualRemaining + employeeLeaveBalance.sickRemaining}d ${isEn ? 'Leave Left' : 'দিন বাকি'}`
                            : `${employeeLeaveRequests.length} ${isEn ? 'Requests' : 'আবেদন'}`}
                        </div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {isEn ? 'Loan Due:' : 'লোন বাকি:'}{' '}
                          <span className={activeLoanRemaining > 0 ? 'font-semibold text-rose-700' : ''}>
                            {formatBDT(activeLoanRemaining, settings.currency)}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
                        <button
                          type="button"
                          onClick={() => selectSubTab('leaves_loans')}
                          className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                        >
                          <span>{isEn ? 'Manage Leave & Loans' : 'ছুটি ও লোন পরিচালনা'}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  )}

                  {canViewPayroll && (
                    <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                      <div>
                        <div className="text-[11px] font-semibold text-slate-500">
                          {isEn ? 'PF Balance & Income Tax' : 'PF ব্যালেন্স ও আয়কর (TDS)'}
                        </div>
                        <div className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
                          {formatBDT(employeePfBalance, settings.currency)}
                        </div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {isEn ? 'Month TDS:' : 'মাসিক TDS:'}{' '}
                          {formatBDT(currentSalaryRow?.taxDeduction || 0, settings.currency)}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
                        <button
                          type="button"
                          onClick={() => selectSubTab('pf_tax')}
                          className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                        >
                          <span>{isEn ? 'PF Passbook & Tax' : 'PF পাসবুক ও কর'}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        {canAccessPfTax && (
                          <button
                            type="button"
                            onClick={() =>
                              navigateExternalModule({
                                tab: 'pf-tax',
                                subTab: 'tds-ytd',
                                employeeId: employee.employeeId,
                                openModal: true,
                              })
                            }
                            className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 ml-auto"
                          >
                            <span>{isEn ? 'TDS Cert.' : 'TDS সনদ'}</span>
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {(canViewIncrements || canViewSettlements) && (
                    <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                      <div>
                        <div className="text-[11px] font-semibold text-slate-500">
                          {isEn ? 'Increments & F&F Exit' : 'বেতন বৃদ্ধি ও চূড়ান্ত হিসাব'}
                        </div>
                        <div className="font-mono-num mt-0.5 text-base font-bold text-slate-900">
                          {employeeIncrements.length} {isEn ? 'Changes' : 'টি পরিবর্তন'} · {employeeSettlements.length}{' '}
                          F&F
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {employeeSettlements[0]
                            ? `${isEn ? 'Settlement:' : 'হিসাব:'} ${employeeSettlements[0].status}`
                            : isEn
                              ? 'Manage promotions & exit F&F'
                              : 'পদোন্নতি, বদলি ও বিদায় হিসাব'}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
                        <button
                          type="button"
                          onClick={() => selectSubTab('increments_exit')}
                          className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                        >
                          <span>{isEn ? 'Increments & Exit' : 'ইনক্রিমেন্ট ও F&F'}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  )}

                  {canViewPayroll && (
                    <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                      <div>
                        <div className="text-[11px] font-semibold text-slate-500">
                          {isEn ? 'Salary History & Payslips' : 'মাসিক বেতন ইতিহাস ও স্লিপ'}
                        </div>
                        <div className="mt-0.5 text-sm font-bold text-slate-900">
                          {isEn ? 'Archive & Re-prints' : 'পূর্বের সব মাসের পে-স্লিপ'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {isEn ? 'Includes frozen locked-month snapshots' : 'লককৃত মাসের অপরিবর্তনীয় হিসাবসহ'}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
                        <button
                          type="button"
                          onClick={() => selectSubTab('history')}
                          className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                        >
                          <span>{isEn ? 'Open History' : 'ইতিহাস দেখুন'}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        {canAccessPayslip && employee.status === 'Active' && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenPayslip?.(employee.employeeId);
                            }}
                            className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 ml-auto"
                          >
                            <span>{isEn ? 'Print Slip' : 'স্লিপ প্রিন্ট'}</span>
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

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

                {(employee.email ||
                  employee.maritalStatus ||
                  employee.nationality ||
                  employee.religion ||
                  employee.passportOrBirthNo) && (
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
                        {[employee.nationality, employee.passportOrBirthNo].filter(Boolean).join(' · ') ||
                          '—'}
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
                    <span
                      className={`font-semibold ml-1 ${
                        employee.isOvertimeEligible === false ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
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
                          const mgr = employees.find(
                            (m) => m.employeeId === employee.reportingManagerId
                          );
                          return mgr ? `${mgr.name} (${mgr.employeeId})` : employee.reportingManagerId;
                        })()}
                      </span>
                    </div>
                  )}
                  {(employee.tinNumber ||
                    employee.taxZone ||
                    employee.pfMemberId ||
                    employee.pfJoinDate) && (
                    <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-slate-200 pt-2.5 text-xs">
                      {employee.tinNumber && (
                        <span>
                          <span className="text-slate-500">e-TIN:</span>{' '}
                          <span className="font-mono-num font-semibold text-slate-900">
                            {employee.tinNumber}
                          </span>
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
                          <span className="font-mono-num font-semibold text-slate-900">
                            {employee.pfMemberId}
                          </span>
                        </span>
                      )}
                      {employee.pfJoinDate && (
                        <span>
                          <span className="text-slate-500">{isEn ? 'PF Join Date:' : 'PF যোগদান:'}</span>{' '}
                          <span className="font-mono-num font-semibold text-slate-900">
                            {employee.pfJoinDate}
                          </span>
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
                      <span className="font-semibold text-slate-900">{employee.nomineeName || '—'}</span>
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
              {canViewDocuments && (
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
              )}
            </div>
          )}
        </div>

        {/* Clean Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-2.5 sm:px-6 no-print">
          <div className="text-[11px] text-slate-500 truncate">
            {isEn
              ? `Active Cycle: ${currentMonthLabel} · Esc to ${subView === 'profile' ? 'close' : 'return to overview'}`
              : `চলতি চক্র: ${currentMonthLabel} · বন্ধ করতে Esc চাপুন`}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 whitespace-nowrap"
          >
            {isEn ? 'Close' : 'বন্ধ করুন'}
          </button>
        </div>
      </div>
    </div>
  );
}
