import {
  Banknote,
  Briefcase,
  CalendarDays,
  ClipboardList,
  CreditCard,
  Edit2,
  Eye,
  EyeOff,
  FileCheck2,
  FileSpreadsheet,
  GraduationCap,
  History,
  PhoneCall,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  TrendingUp,
  UserPlus,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import type {PageSizeOption} from '../hooks/usePagination';
import TablePagination from './TablePagination';
import {apiFetch} from '../utils/authClient';
import {
  BENGALI_WEEKDAYS_SHORT,
  ENGLISH_WEEKDAYS_SHORT,
  formatBDT,
  formatMonthLabel,
} from '../shared/formatters';
import {
  calculateAge,
  calculateGrossSalary,
  getEmployeeGradeVariance,
  maskAccountValue,
  normalizeStaffCategory,
  resolveEmployeePaymentDisplay,
  STAFF_CATEGORY_LABELS,
  type AppSettings,
  type CalculatedSalaryRow,
  type Department,
  type Designation,
  type Employee,
  type PaymentMethodDefinition,
  type SalaryGrade,
  type ShiftDefinition,
  type StaffCategory,
} from '../shared/payrollEngine';
import {exportToExcel} from '../utils/exportUtils';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import ConfirmDialog from './ConfirmDialog';
import EmployeeFormModal from './EmployeeFormModal';
import HistoryPayslipModal, {type HistoryPayslipItem} from './HistoryPayslipModal';
import ViewModeToggle, {useResponsiveViewMode} from './ViewModeToggle';
import WorkerAttendanceListView from './WorkerAttendanceListView';

interface EmployeeManagementViewProps {
  settings: AppSettings;
  departments: Department[];
  designations?: Designation[];
  salaryGrades: SalaryGrade[];
  shifts: ShiftDefinition[];
  paymentMethods?: PaymentMethodDefinition[];
  employees: Employee[];
  defaultYear?: number;
  defaultMonth?: number;
  canManage?: boolean;
  onRefresh: () => Promise<void>;
  onOpenEmployeeProfile?: (employeeId: string) => void;
  onOpenPayslip?: (employeeId: string, year?: number, month?: number) => void;
  onOpenLeaves?: () => void;
  onOpenLoans?: () => void;
  onOpenIncrements?: () => void;
  onOpenSettlements?: () => void;
}

type EmployeeHistoryItem = HistoryPayslipItem;

export default function EmployeeManagementView({
  settings,
  departments: managedDepartments,
  designations: managedDesignations = [],
  salaryGrades,
  shifts,
  paymentMethods = [],
  employees,
  defaultYear,
  defaultMonth,
  canManage = true,
  onRefresh,
  onOpenEmployeeProfile,
  onOpenPayslip,
  onOpenLeaves,
  onOpenLoans,
  onOpenIncrements,
  onOpenSettlements,
}: EmployeeManagementViewProps) {
  const isEn = settings.language === 'en';
  const nowDate = new Date();
  const effectiveYear = defaultYear ?? nowDate.getFullYear();
  const effectiveMonth = defaultMonth ?? nowDate.getMonth() + 1;

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | StaffCategory>('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [shiftFilter, setShiftFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Active' | 'Inactive'>('ALL');
  const [viewMode, setViewMode] = useResponsiveViewMode();
  const [showSensitive, setShowSensitive] = useState<boolean>(() => {
    try {
      return localStorage.getItem('payroll_emp_show_sensitive_v1') === '1';
    } catch {
      return false;
    }
  });

  const toggleShowSensitive = () => {
    setShowSensitive((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('payroll_emp_show_sensitive_v1', next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const maskSensitiveValue = (val?: string | null): string => {
    const trimmed = (val || '').trim();
    if (!trimmed) return '—';
    if (showSensitive) return trimmed;
    if (trimmed.length <= 4) return '••••';
    return `•••• ${trimmed.slice(-4)}`;
  };

  const [modalOpen, setModalOpen] = useState(false);
  const [profileModal, setProfileModal] = useState<Employee | null>(null);
  const [attendanceModalEmployee, setAttendanceModalEmployee] = useState<Employee | null>(null);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const [historyModal, setHistoryModal] = useState<{
    open: boolean;
    loading: boolean;
    employee: Employee | null;
    rows: EmployeeHistoryItem[];
    error: string;
    selectedSlip: EmployeeHistoryItem | null;
  }>({open: false, loading: false, employee: null, rows: [], error: '', selectedSlip: null});

  useEscapeKey(historyModal.open && !historyModal.selectedSlip, () =>
    setHistoryModal((prev) => ({...prev, open: false}))
  );
  useEscapeKey(Boolean(profileModal), () => setProfileModal(null));
  useEscapeKey(Boolean(attendanceModalEmployee), () => setAttendanceModalEmployee(null));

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

  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(25);
  const [serverRows, setServerRows] = useState<Employee[]>(() => employees.slice(0, 25));
  const [serverTotal, setServerTotal] = useState<number>(employees.length);
  const [overallTotal, setOverallTotal] = useState<number>(employees.length);
  const [serverTotalPages, setServerTotalPages] = useState<number>(
    Math.max(1, Math.ceil(employees.length / 25))
  );
  const [serverDepartments, setServerDepartments] = useState<string[]>([]);
  const [isLoadingPage, setIsLoadingPage] = useState<boolean>(false);
  const [exportingExcel, setExportingExcel] = useState<boolean>(false);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  const pageAbortRef = useRef<AbortController | null>(null);
  const pageReqSeqRef = useRef<number>(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [search]);

  const prevFilterKeyRef = useRef<string>(`${debouncedSearch}|${categoryFilter}|${deptFilter}|${shiftFilter}|${statusFilter}`);
  useEffect(() => {
    const nextKey = `${debouncedSearch}|${categoryFilter}|${deptFilter}|${shiftFilter}|${statusFilter}`;
    if (prevFilterKeyRef.current !== nextKey) {
      prevFilterKeyRef.current = nextKey;
      setPage(1);
    }
  }, [debouncedSearch, categoryFilter, deptFilter, shiftFilter, statusFilter]);

  useEffect(() => {
    const controller = new AbortController();
    pageAbortRef.current?.abort();
    pageAbortRef.current = controller;
    const seq = ++pageReqSeqRef.current;

    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (categoryFilter !== 'ALL') params.set('category', categoryFilter);
    if (deptFilter !== 'ALL') params.set('department', deptFilter);
    if (shiftFilter !== 'ALL') params.set('shift', shiftFilter);
    if (statusFilter !== 'ALL') params.set('status', statusFilter);

    setIsLoadingPage(true);
    apiFetch(`/api/employees/paged?${params.toString()}`, {signal: controller.signal})
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          employees: Employee[];
          total: number;
          overallTotal: number;
          page: number;
          totalPages: number;
          departments?: string[];
        };
        if (seq !== pageReqSeqRef.current) return;
        setServerRows(Array.isArray(data.employees) ? data.employees : []);
        setServerTotal(Number(data.total) || 0);
        setOverallTotal(Number(data.overallTotal) || 0);
        setServerTotalPages(Math.max(1, Number(data.totalPages) || 1));
        if (Array.isArray(data.departments)) {
          setServerDepartments(data.departments);
        }
        if (typeof data.page === 'number' && data.page !== page) {
          setPage(data.page);
        }
      })
      .catch((err) => {
        if (err instanceof Error && err.name === 'AbortError') return;
      })
      .finally(() => {
        if (seq === pageReqSeqRef.current) {
          setIsLoadingPage(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [page, pageSize, debouncedSearch, categoryFilter, deptFilter, shiftFilter, statusFilter, employees, refreshTick]);

  const departmentFilterOptions = useMemo(() => {
    const set = new Set<string>(managedDepartments.map((d) => d.name));
    serverDepartments.forEach((d) => set.add(d));
    employees.forEach((e) => set.add(e.department));
    return Array.from(set);
  }, [managedDepartments, serverDepartments, employees]);

  const hasActiveFilters =
    search.trim() !== '' ||
    categoryFilter !== 'ALL' ||
    deptFilter !== 'ALL' ||
    shiftFilter !== 'ALL' ||
    statusFilter !== 'ALL';

  const resetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setCategoryFilter('ALL');
    setDeptFilter('ALL');
    setShiftFilter('ALL');
    setStatusFilter('ALL');
    setPage(1);
  };

  const tableScrollRef = useRef<HTMLDivElement>(null);

  const handlePageChange = useCallback((nextPage: number) => {
    const clamped = Math.min(Math.max(1, nextPage), serverTotalPages);
    setPage(clamped);
    if (tableScrollRef.current && tableScrollRef.current.scrollTop > 0) {
      tableScrollRef.current.scrollTop = 0;
    }
  }, [serverTotalPages]);

  const handlePageSizeChange = useCallback((nextSize: PageSizeOption) => {
    setPageSize(nextSize);
    setPage(1);
    if (tableScrollRef.current && tableScrollRef.current.scrollTop > 0) {
      tableScrollRef.current.scrollTop = 0;
    }
  }, []);

  const startIndex =
    serverTotal === 0 || pageSize === 'all' ? 0 : (page - 1) * pageSize;
  const endIndex =
    serverTotal === 0
      ? 0
      : pageSize === 'all'
        ? serverTotal
        : Math.min(serverTotal, startIndex + serverRows.length);

  const handleExportWorkersExcel = async () => {
    if (serverTotal === 0 || exportingExcel) return;
    setExportingExcel(true);
    try {
      let exportRows = serverRows;
      if (pageSize !== 'all' || serverRows.length < serverTotal) {
        const params = new URLSearchParams({page: '1', pageSize: 'all'});
        if (debouncedSearch) params.set('search', debouncedSearch);
        if (categoryFilter !== 'ALL') params.set('category', categoryFilter);
        if (deptFilter !== 'ALL') params.set('department', deptFilter);
        if (shiftFilter !== 'ALL') params.set('shift', shiftFilter);
        if (statusFilter !== 'ALL') params.set('status', statusFilter);
        const res = await apiFetch(`/api/employees/paged?${params.toString()}`);
        if (res.ok) {
          const data = (await res.json()) as {employees?: Employee[]};
          if (Array.isArray(data.employees)) {
            exportRows = data.employees;
          }
        }
      }
      exportToExcel(
        `workers_directory_${new Date().toISOString().slice(0, 10)}.xlsx`,
        'Workers Directory',
        [
        'Employee ID',
        'Punch Card ID',
        'Name',
        'Guardian Name',
        'Gender',
        'Blood Group',
        'Date of Birth',
        'Mobile',
        'Emergency Contact',
        'Nominee Name',
        'Nominee Relation',
        'Nominee Mobile',
        'Education',
        'Experience',
        'NID Number',
        'Present Address',
        'Permanent Address',
        'Category',
        'Salary Grade',
        'Default Shift',
        'Weekly Off Days',
        'Department',
        'Designation',
        'Section',
        'Joining Date',
        'Basic Salary',
        'Gross Salary',
        'Payment Account',
        'Status',
      ],
      exportRows.map((e) => {
        const empCat = normalizeStaffCategory(e.staffCategory);
        const catInfo = STAFF_CATEGORY_LABELS[empCat];
        const gradeName = e.salaryGradeId ? gradeById.get(e.salaryGradeId)?.gradeName || '-' : '-';
        const shift = e.defaultShiftId ? shiftById.get(e.defaultShiftId) : null;
        const shiftText = shift ? `${shift.code} - ${shift.name}` : '-';
        const offText =
          e.defaultOffDays && e.defaultOffDays.length > 0
            ? e.defaultOffDays
                .map((d) => (isEn ? ENGLISH_WEEKDAYS_SHORT[d] : BENGALI_WEEKDAYS_SHORT[d]))
                .join(', ')
            : 'Company Default';
        const emergencyStr = e.emergencyContactMobile
          ? `${e.emergencyContactName || ''} (${e.emergencyContactRelation || ''}) - ${e.emergencyContactMobile}`
          : '-';
        return [
          e.employeeId,
          e.punchCardId || '-',
          e.name,
          e.guardianName || '-',
          e.gender || '-',
          e.bloodGroup || '-',
          e.dob || '-',
          e.mobile || '-',
          emergencyStr,
          e.nomineeName || '-',
          e.nomineeRelation || '-',
          e.nomineeMobile || '-',
          e.education || '-',
          e.experienceDetails || '-',
          e.nidNumber || '-',
          e.presentAddress || '-',
          e.permanentAddress || '-',
          isEn ? catInfo.en : `${catInfo.en} (${catInfo.bn})`,
          gradeName,
          shiftText,
          offText,
          e.department,
          e.designation,
          e.section || '-',
          e.joiningDate,
          e.basicSalary,
          calculateGrossSalary(e),
          e.bankInfo || 'Cash',
          e.status,
        ];
      })
      );
    } finally {
      setExportingExcel(false);
    }
  };

  const openAddModal = () => {
    setEditingEmployee(null);
    setModalOpen(true);
  };

  const openEditModal = (emp: Employee) => {
    setEditingEmployee(emp);
    setModalOpen(true);
  };

  const handleOpenProfile = (emp: Employee) => {
    if (onOpenEmployeeProfile) {
      onOpenEmployeeProfile(emp.employeeId);
    } else {
      setProfileModal(emp);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    try {
      const res = await apiFetch(`/api/employees/${deleteTarget.id}`, {method: 'DELETE'});
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {error?: string};
        setDeleteError(
          data.error ||
            (isEn ? 'Failed to delete employee record.' : 'শ্রমিকের তথ্য মুছে ফেলা যায়নি।')
        );
        return;
      }
      setDeleteTarget(null);
      setDeleteError('');
      await onRefresh();
      setRefreshTick((t) => t + 1);
    } catch {
      setDeleteError(
        isEn ? 'Network error while deleting employee.' : 'নেটওয়ার্ক ত্রুটি: শ্রমিকের তথ্য মুছে ফেলা যায়নি।'
      );
    } finally {
      setDeleting(false);
    }
  };

  const openHistoryModal = async (emp: Employee) => {
    setHistoryModal({open: true, loading: true, employee: emp, rows: [], error: '', selectedSlip: null});
    try {
      const res = await apiFetch(`/api/employee-history/${encodeURIComponent(emp.employeeId)}`);
      const data = (await res.json()) as {history?: EmployeeHistoryItem[]; error?: string};
      if (!res.ok) {
        setHistoryModal((prev) => ({
          ...prev,
          loading: false,
          error: data.error || (isEn ? 'Failed to load data' : 'তথ্য লোড করা যায়নি'),
        }));
        return;
      }
      setHistoryModal((prev) => ({
        ...prev,
        loading: false,
        rows: data.history || [],
      }));
    } catch {
      setHistoryModal((prev) => ({
        ...prev,
        loading: false,
        error: isEn ? 'Network error occurred.' : 'নেটওয়ার্ক ত্রুটি হয়েছে।',
      }));
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isEn ? 'Employee Directory & Management' : 'শ্রমিকের তথ্য ব্যবস্থাপনা'}
            </h2>
            <p className="text-sm text-slate-500">
              {isEn
                ? `Total ${overallTotal} employees · Complete service profiles & payroll structure`
                : `মোট ${overallTotal} জন শ্রমিক · বাংলা ও ইংরেজি উভয় ভাষায় তথ্য সংরক্ষণযোগ্য`}
            </p>
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            <div className="flex items-center justify-between gap-2 sm:justify-start">
              <button
                type="button"
                onClick={toggleShowSensitive}
                className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showSensitive
                    ? 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
                title={
                  isEn
                    ? 'Toggle masking of NID & mobile numbers in directory views'
                    : 'তালিকায় এনআইডি ও মোবাইল নম্বর দেখান বা গোপন করুন'
                }
              >
                {showSensitive ? (
                  <EyeOff className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Eye className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>
                  {showSensitive
                    ? isEn
                      ? 'Hide Sensitive'
                      : 'তথ্য গোপন করুন'
                    : isEn
                      ? 'Show Sensitive'
                      : 'তথ্য দেখান'}
                </span>
              </button>
              <ViewModeToggle mode={viewMode} onChange={setViewMode} language={settings.language} />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <button
                type="button"
                onClick={handleExportWorkersExcel}
                disabled={serverTotal === 0 || exportingExcel}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="h-4 w-4 text-teal-700 shrink-0" />
                <span>{isEn ? 'Export Excel' : 'Excel এক্সপোর্ট'}</span>
              </button>
              {canManage && (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
                >
                  <UserPlus className="h-4 w-4 shrink-0" />
                  <span>{isEn ? 'Add Employee' : 'নতুন শ্রমিক যোগ'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {(onOpenLeaves || onOpenLoans || onOpenIncrements || onOpenSettlements) && (
          <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:flex-wrap sm:items-center">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 sm:mr-1 shrink-0">
              {isEn ? 'Quick Links:' : 'সরাসরি মডিউল:'}
            </span>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              {onOpenLeaves && (
                <button
                  type="button"
                  onClick={onOpenLeaves}
                  className="inline-flex min-h-[36px] min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                >
                  <CalendarDays className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                  <span className="truncate">{isEn ? 'Leave Management' : 'ছুটি ব্যবস্থাপনা'}</span>
                </button>
              )}
              {onOpenLoans && (
                <button
                  type="button"
                  onClick={onOpenLoans}
                  className="inline-flex min-h-[36px] min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                >
                  <Banknote className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                  <span className="truncate">{isEn ? 'Advances & Loans' : 'অগ্রিম ও লোন'}</span>
                </button>
              )}
              {onOpenIncrements && (
                <button
                  type="button"
                  onClick={onOpenIncrements}
                  className="inline-flex min-h-[36px] min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                >
                  <TrendingUp className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                  <span className="truncate">{isEn ? 'Increments & Promotions' : 'বেতন বৃদ্ধি ও পদোন্নতি'}</span>
                </button>
              )}
              {onOpenSettlements && (
                <button
                  type="button"
                  onClick={onOpenSettlements}
                  className="inline-flex min-h-[36px] min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                >
                  <FileCheck2 className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                  <span className="truncate">{isEn ? 'F&F Settlements' : 'চূড়ান্ত হিসাব (F&F)'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2.5 md:grid-cols-4 lg:grid-cols-6">
          <div className="relative col-span-2 md:col-span-4 lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isEn
                  ? 'Search by ID, name, mobile, NID, grade, or shift...'
                  : 'আইডি, নাম, মোবাইল, এনআইডি, গ্রেড বা শিফট দিয়ে খুঁজুন...'
              }
              className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | StaffCategory)}
            aria-label={isEn ? 'Filter by category' : 'বিভাগ অনুযায়ী ফিল্টার'}
            className="min-h-[40px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">
              {isEn ? 'All Categories' : 'সকল বিভাগ'}
            </option>
            <option value="worker">
              {isEn ? STAFF_CATEGORY_LABELS.worker.enFull : 'শ্রমিক বিভাগ (তফসিল ‘ক’)'}
            </option>
            <option value="staff">
              {isEn ? STAFF_CATEGORY_LABELS.staff.enFull : 'কর্মচারী বিভাগ (তফসিল ‘খ’)'}
            </option>
            <option value="officer">
              {isEn ? STAFF_CATEGORY_LABELS.officer.enFull : 'কর্মকর্তা বিভাগ'}
            </option>
          </select>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label={isEn ? 'Filter by department' : 'ডিপার্টমেন্ট অনুযায়ী ফিল্টার'}
            className="min-h-[40px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">{isEn ? 'All Departments' : 'সকল ডিপার্টমেন্ট'}</option>
            {departmentFilterOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={shiftFilter}
            onChange={(e) => setShiftFilter(e.target.value)}
            aria-label={isEn ? 'Filter by shift' : 'শিফট অনুযায়ী ফিল্টার'}
            className="min-h-[40px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">{isEn ? 'All Shifts' : 'সকল শিফট'}</option>
            {shifts.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.code} · {s.name}
              </option>
            ))}
            <option value="UNASSIGNED">{isEn ? 'Shift Unassigned' : 'শিফট অনির্ধারিত'}</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'Active' | 'Inactive')}
            aria-label={isEn ? 'Filter by status' : 'অবস্থা অনুযায়ী ফিল্টার'}
            className="min-h-[40px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">{isEn ? 'All Status' : 'সকল অবস্থা'}</option>
            <option value="Active">{isEn ? 'Active Only' : 'শুধু সক্রিয় কর্মী'}</option>
            <option value="Inactive">{isEn ? 'Inactive Only' : 'শুধু নিষ্ক্রিয় কর্মী'}</option>
          </select>
        </div>
      </div>

      {/* Employee List (Card vs Table View) */}
      {serverTotal === 0 && !isLoadingPage ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm text-slate-500">
            {hasActiveFilters
              ? isEn
                ? 'No employees matched your search filters.'
                : 'আপনার অনুসন্ধান বা ফিল্টার অনুযায়ী কোনো শ্রমিক পাওয়া যায়নি।'
              : isEn
                ? 'No employees have been added yet.'
                : 'এখনও কোনো শ্রমিক যোগ করা হয়নি।'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-4 w-4" />
                {isEn ? 'Reset Filters' : 'ফিল্টার রিসেট করুন'}
              </button>
            )}
            {canManage && (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
              >
                <Plus className="h-4 w-4" />
                {isEn ? 'Add New Employee' : 'নতুন শ্রমিক যোগ করুন'}
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'card' || viewMode === 'cards' ? (
        <div className={`grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 transition-opacity ${isLoadingPage ? 'opacity-70' : 'opacity-100'}`}>
          {serverRows.map((emp) => {
            const gross = calculateGrossSalary(emp);
            const empCat = normalizeStaffCategory(emp.staffCategory);
            const assignedGrade = emp.salaryGradeId ? gradeById.get(emp.salaryGradeId) || null : null;
            const gradeName = assignedGrade?.gradeName || '';
            const gradeVariance = getEmployeeGradeVariance(emp, assignedGrade);
            const shift = emp.defaultShiftId ? shiftById.get(emp.defaultShiftId) : null;
            return (
              <div
                key={emp.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4.5 shadow-xs transition-shadow hover:shadow-sm"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {emp.photo ? (
                        <img
                          src={emp.photo}
                          alt={emp.name}
                          className="h-12 w-12 rounded-lg border border-slate-200 object-cover shrink-0 shadow-xs"
                        />
                      ) : (
                        <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-teal-200 bg-teal-50 text-sm font-bold text-teal-800 shrink-0">
                          {emp.name.trim().charAt(0) || (isEn ? 'E' : 'শ')}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <ClickableWorkerTrigger
                            employeeId={emp.employeeId}
                            label={emp.employeeId}
                            variant="id"
                            language={settings.language}
                            onOpenProfile={() => handleOpenProfile(emp)}
                          />
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                              emp.status === 'Active'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {isEn
                              ? emp.status === 'Active'
                                ? 'Active'
                                : 'Inactive'
                              : emp.status === 'Active'
                                ? 'সক্রিয়'
                                : 'নিষ্ক্রিয়'}
                          </span>
                        </div>
                        <ClickableWorkerTrigger
                          employeeId={emp.employeeId}
                          label={emp.name}
                          variant="name"
                          language={settings.language}
                          onOpenProfile={() => handleOpenProfile(emp)}
                        />
                        {emp.punchCardId && (
                          <div className="font-mono-num text-[11px] font-semibold text-teal-700">
                            {isEn ? 'Punch:' : 'পাঞ্চ:'} {emp.punchCardId}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between text-slate-800 font-medium">
                      <span>{emp.department}</span>
                      <span className="text-[11px] text-teal-700 font-semibold">
                        {isEn ? STAFF_CATEGORY_LABELS[empCat].en : STAFF_CATEGORY_LABELS[empCat].bn}
                      </span>
                    </div>
                    <div className="text-slate-600">
                      {emp.designation} {emp.section ? `· ${emp.section}` : ''}
                      {gradeName ? ` · ${gradeName}` : ''}
                      {gradeName && gradeVariance?.hasCustomVariance && (
                        <span
                          className={`font-mono-num font-medium ${
                            gradeVariance.isAboveGrade
                              ? 'text-amber-700'
                              : gradeVariance.isBelowGrade
                                ? 'text-rose-600'
                                : 'text-slate-500'
                          }`}
                        >
                          {gradeVariance.isAboveGrade
                            ? ` · ${isEn ? 'Custom' : 'কাস্টম'} (+${formatBDT(gradeVariance.diffGross, settings.currency)})`
                            : gradeVariance.isBelowGrade
                              ? ` · ${isEn ? 'Below Grade' : 'গ্রেডের নিচে'} (${formatBDT(gradeVariance.diffGross, settings.currency)})`
                              : ` · ${isEn ? 'Custom Split' : 'কাস্টম বিভাজন'}`}
                        </span>
                      )}
                    </div>
                    {shift && (
                      <div className="text-[11px] text-slate-500">
                        {isEn ? 'Shift:' : 'শিফট:'} {shift.code} ({shift.name})
                        {emp.defaultOffDays && emp.defaultOffDays.length > 0
                          ? ` · ${isEn ? 'Off:' : 'ছুটি:'} ${emp.defaultOffDays
                              .map((d) => (isEn ? ENGLISH_WEEKDAYS_SHORT[d] : BENGALI_WEEKDAYS_SHORT[d]))
                              .join(', ')}`
                          : ''}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded border border-slate-100 bg-white p-2">
                      <div className="text-[11px] text-slate-500">{isEn ? 'Basic Salary' : 'মূল বেতন'}</div>
                      <div className="font-mono-num font-semibold text-slate-800">
                        {formatBDT(emp.basicSalary, settings.currency)}
                      </div>
                    </div>
                    <div className="rounded border border-slate-100 bg-teal-50/40 p-2">
                      <div className="text-[11px] text-teal-700">{isEn ? 'Gross Salary' : 'মোট বেতন'}</div>
                      <div className="font-mono-num font-bold text-teal-800">
                        {formatBDT(gross, settings.currency)}
                      </div>
                    </div>
                    <div className="rounded border border-slate-100 bg-white p-2">
                      <div className="text-[11px] text-slate-500">{isEn ? 'Mobile' : 'মোবাইল'}</div>
                      <div className="font-mono-num truncate font-medium text-slate-800">
                        {maskSensitiveValue(emp.mobile)}
                      </div>
                    </div>
                    <div className="rounded border border-slate-100 bg-white p-2">
                      <div className="text-[11px] text-slate-500">{isEn ? 'Payment Method' : 'পেমেন্ট মাধ্যম'}</div>
                      <div className="truncate font-medium text-slate-700">
                        {(() => {
                          const p = resolveEmployeePaymentDisplay(emp, paymentMethods);
                          if (p.category === 'cash') return isEn ? 'Cash' : 'নগদ ক্যাশ';
                          return `${p.bankOrProvider || (isEn ? p.labelEn : p.labelBn)}: ${maskAccountValue(p.accountNumber, showSensitive)}`;
                        })()}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Actions Footer - Mobile 2-column touch grid */}
                <div className="mt-3.5 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => handleOpenProfile(emp)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Eye className="h-3.5 w-3.5 text-teal-700" />
                    <span>{isEn ? 'Profile' : 'প্রোফাইল'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttendanceModalEmployee(emp)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    <span>{isEn ? 'Attendance' : 'হাজিরা'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openHistoryModal(emp)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <History className="h-3.5 w-3.5 text-slate-600" />
                    <span>{isEn ? 'Salary History' : 'বেতন ইতিহাস'}</span>
                  </button>
                  {canManage && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(emp)}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        title={isEn ? 'Edit' : 'সম্পাদনা করুন'}
                      >
                        <Edit2 className="h-3.5 w-3.5 text-slate-600" />
                        <span>{isEn ? 'Edit' : 'এডিট'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(emp)}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-1.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        title={isEn ? 'Delete' : 'মুছে ফেলুন'}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{isEn ? 'Delete' : 'মুছুন'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div ref={tableScrollRef} className="overflow-x-auto lg:overflow-auto lg:max-h-[calc(100dvh-220px)] lg:min-h-[380px]">
            <table className="w-full border-separate border-spacing-0 text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="w-[138px] min-w-[138px] max-w-[138px] border-b border-slate-200 bg-slate-50 px-2.5 py-2.5 whitespace-nowrap md:sticky md:left-0 lg:sticky lg:top-0 z-30">
                    {isEn ? 'ID & Photo' : 'আইডি ও ছবি'}
                  </th>
                  <th className="min-w-[158px] border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap md:sticky md:left-[138px] md:border-r md:border-slate-200 md:shadow-[3px_0_6px_-3px_rgba(15,23,42,0.12)] lg:sticky lg:top-0 z-30">
                    {isEn ? 'Employee' : 'কর্মীর নাম'}
                  </th>
                  <th className="border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap lg:sticky lg:top-0 z-20">
                    {isEn ? 'Dept & Role' : 'ডিপার্টমেন্ট ও পদবি'}
                  </th>
                  <th className="border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap lg:sticky lg:top-0 z-20">
                    {isEn ? 'NID & Contact' : 'এনআইডি ও যোগাযোগ'}
                  </th>
                  <th className="border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap lg:sticky lg:top-0 z-20">
                    {isEn ? 'Mobile & Payment' : 'মোবাইল ও পেমেন্ট'}
                  </th>
                  <th className="border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-right whitespace-nowrap lg:sticky lg:top-0 z-20">
                    {isEn ? 'Basic' : 'মূল বেতন'}
                  </th>
                  <th className="border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-right whitespace-nowrap lg:sticky lg:top-0 z-20">
                    {isEn ? 'Gross' : 'মোট বেতন'}
                  </th>
                  <th className="border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap lg:sticky lg:top-0 z-20">
                    {isEn ? 'Status' : 'অবস্থা'}
                  </th>
                  <th className="md:sticky md:right-0 lg:top-0 z-30 border-b border-l border-slate-200 bg-slate-50 px-3 py-2.5 text-right whitespace-nowrap md:shadow-[-3px_0_6px_-3px_rgba(15,23,42,0.12)]">
                    {isEn ? 'Actions' : 'কার্যক্রম'}
                  </th>
                </tr>
              </thead>
              <tbody className={isLoadingPage ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
                {serverRows.map((emp) => {
                  const gross = calculateGrossSalary(emp);
                  return (
                    <tr key={emp.id} className="group bg-white hover:bg-slate-50">
                      <td className="w-[138px] min-w-[138px] max-w-[138px] border-b border-slate-100 group-last:border-b-0 bg-white group-hover:bg-slate-50 px-2.5 py-2.5 whitespace-nowrap md:sticky md:left-0 z-10">
                        <div className="flex items-center gap-2 min-w-0">
                          {emp.photo ? (
                            <img
                              src={emp.photo}
                              alt={emp.name}
                              className="h-8 w-8 rounded-lg object-cover border border-slate-200 shrink-0 shadow-xs"
                            />
                          ) : (
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-800 font-bold border border-teal-200 shrink-0 text-[11px]">
                              {emp.name.trim().charAt(0) || (isEn ? 'E' : 'শ')}
                            </div>
                          )}
                          <div className="min-w-0 overflow-hidden">
                            <ClickableWorkerTrigger
                              employeeId={emp.employeeId}
                              label={emp.employeeId}
                              variant="id"
                              language={settings.language}
                              onOpenProfile={() => handleOpenProfile(emp)}
                              className="truncate max-w-full"
                            />
                            {emp.punchCardId && (
                              <div className="font-mono-num text-[11px] font-medium text-teal-700 truncate">
                                {isEn ? 'Punch:' : 'পাঞ্চ:'} {emp.punchCardId}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="min-w-[158px] border-b border-slate-100 group-last:border-b-0 bg-white group-hover:bg-slate-50 px-3 py-2.5 md:sticky md:left-[138px] md:border-r md:border-slate-200 md:shadow-[3px_0_6px_-3px_rgba(15,23,42,0.12)] z-10">
                        <div className="flex items-center gap-1.5">
                          <ClickableWorkerTrigger
                            employeeId={emp.employeeId}
                            label={emp.name}
                            variant="name"
                            language={settings.language}
                            onOpenProfile={() => handleOpenProfile(emp)}
                            className="whitespace-nowrap"
                          />
                          {emp.bloodGroup && (
                            <span className="text-[11px] font-semibold text-rose-700 shrink-0">
                              · {emp.bloodGroup}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 whitespace-nowrap">
                          {emp.guardianName || '—'}
                          {emp.joiningDate ? ` · ${emp.joiningDate}` : ''}
                        </div>
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 px-3 py-2.5 min-w-[155px]">
                        <div className="font-medium text-slate-900 whitespace-nowrap">
                          {emp.department}
                          <span className="font-normal text-slate-500"> · {emp.designation}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 whitespace-nowrap">
                          <span className="font-medium text-teal-700">
                            {isEn
                              ? STAFF_CATEGORY_LABELS[normalizeStaffCategory(emp.staffCategory)].en
                              : STAFF_CATEGORY_LABELS[normalizeStaffCategory(emp.staffCategory)].bn}
                          </span>
                          {(() => {
                            const rowGrade = emp.salaryGradeId ? gradeById.get(emp.salaryGradeId) || null : null;
                            if (!rowGrade) return null;
                            const rv = getEmployeeGradeVariance(emp, rowGrade);
                            return (
                              <>
                                {` · ${rowGrade.gradeName}`}
                                {rv?.hasCustomVariance && (
                                  <span
                                    className={`font-mono-num font-medium ${
                                      rv.isAboveGrade
                                        ? 'text-amber-700'
                                        : rv.isBelowGrade
                                          ? 'text-rose-600'
                                          : 'text-slate-500'
                                    }`}
                                  >
                                    {rv.isAboveGrade
                                      ? ` · ${isEn ? 'Custom' : 'কাস্টম'} (+${formatBDT(rv.diffGross, settings.currency)})`
                                      : rv.isBelowGrade
                                        ? ` · ${isEn ? 'Below Grade' : 'গ্রেডের নিচে'} (${formatBDT(rv.diffGross, settings.currency)})`
                                        : ` · ${isEn ? 'Custom Split' : 'কাস্টম'}`}
                                  </span>
                                )}
                              </>
                            );
                          })()}
                          {emp.defaultShiftId && shiftById.get(emp.defaultShiftId)
                            ? ` · ${isEn ? 'Shift' : 'শিফট'} ${shiftById.get(emp.defaultShiftId)!.code}`
                            : ''}
                          {emp.defaultOffDays && emp.defaultOffDays.length > 0
                            ? ` · ${emp.defaultOffDays
                                .map((d) =>
                                  isEn ? ENGLISH_WEEKDAYS_SHORT[d] : BENGALI_WEEKDAYS_SHORT[d]
                                )
                                .join(', ')}`
                            : ''}
                        </div>
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 px-3 py-2.5 max-w-[200px]">
                        <div className="font-mono-num text-[11px] font-medium text-slate-800 whitespace-nowrap">
                          {emp.nidNumber ? `NID: ${maskSensitiveValue(emp.nidNumber)}` : 'NID: —'}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate" title={emp.presentAddress || undefined}>
                          {emp.emergencyContactMobile
                            ? `${emp.emergencyContactName ? `${emp.emergencyContactName} ` : ''}(${maskSensitiveValue(emp.emergencyContactMobile)})`
                            : emp.presentAddress || '—'}
                        </div>
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 px-3 py-2.5 whitespace-nowrap">
                        <div className="font-mono-num text-[11px] text-slate-800">{maskSensitiveValue(emp.mobile)}</div>
                        <div className="text-[11px] text-slate-500 font-mono-num">
                          {(() => {
                            const p = resolveEmployeePaymentDisplay(emp, paymentMethods);
                            if (p.category === 'cash') return isEn ? 'Cash in Hand' : 'নগদ ক্যাশ';
                            return `${p.bankOrProvider || (isEn ? p.labelEn : p.labelBn)}: ${maskAccountValue(p.accountNumber, showSensitive)}`;
                          })()}
                        </div>
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right text-slate-700 whitespace-nowrap">
                        {formatBDT(emp.basicSalary, settings.currency)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                        {formatBDT(gross, settings.currency)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`text-[11px] font-semibold ${
                            emp.status === 'Active' ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {isEn
                            ? emp.status === 'Active'
                              ? 'Active'
                              : 'Inactive'
                            : emp.status === 'Active'
                              ? 'সক্রিয়'
                              : 'নিষ্ক্রিয়'}
                        </span>
                      </td>
                      <td className="md:sticky md:right-0 z-10 border-b border-slate-100 group-last:border-b-0 border-l border-l-slate-200 bg-white group-hover:bg-slate-50 px-3 py-2.5 text-right whitespace-nowrap md:shadow-[-3px_0_6px_-3px_rgba(15,23,42,0.12)]">
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => handleOpenProfile(emp)}
                            title={isEn ? 'View full service profile & documents' : 'সম্পূর্ণ সার্ভিস প্রোফাইল ও নথি দেখুন'}
                            aria-label={
                              isEn
                                ? `View profile for ${emp.name}`
                                : `${emp.name}-এর প্রোফাইল ও নথি দেখুন`
                            }
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-teal-50 hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                          >
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setAttendanceModalEmployee(emp)}
                            title={isEn ? 'Monthly & custom attendance list' : 'কর্মীর মাসিক ও কাস্টম হাজিরা তালিকা'}
                            aria-label={
                              isEn
                                ? `View attendance for ${emp.name}`
                                : `${emp.name}-এর হাজিরা তালিকা দেখুন`
                            }
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-teal-50 hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                          >
                            <ClipboardList className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openHistoryModal(emp)}
                            title={isEn ? 'Monthly salary history' : 'মাসিক বেতনের ইতিহাস'}
                            aria-label={
                              isEn
                                ? `View salary history for ${emp.name}`
                                : `${emp.name}-এর বেতনের ইতিহাস দেখুন`
                            }
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                          >
                            <History className="h-4 w-4" aria-hidden="true" />
                          </button>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(emp)}
                                title={isEn ? 'Edit' : 'সম্পাদনা করুন'}
                                aria-label={
                                  isEn
                                    ? `Edit ${emp.name}`
                                    : `${emp.name}-এর তথ্য সম্পাদনা করুন`
                                }
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                              >
                                <Edit2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(emp)}
                                title={isEn ? 'Delete' : 'মুছে ফেলুন'}
                                aria-label={
                                  isEn
                                    ? `Delete ${emp.name}`
                                    : `${emp.name}-কে মুছে ফেলুন`
                                }
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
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
        </div>
      )}

      {serverTotal > 0 && (
        <TablePagination
          page={page}
          pageSize={pageSize}
          totalItems={serverTotal}
          totalPages={serverTotalPages}
          startIndex={startIndex}
          endIndex={endIndex}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
          isEn={isEn}
        />
      )}

      {/* Add / Edit Employee Modal */}
      <EmployeeFormModal
        open={modalOpen}
        editingEmployee={editingEmployee}
        employees={employees}
        managedDepartments={managedDepartments}
        managedDesignations={managedDesignations}
        salaryGrades={salaryGrades}
        shifts={shifts}
        paymentMethods={paymentMethods}
        settings={settings}
        onClose={() => setModalOpen(false)}
        onSaved={async () => {
          setModalOpen(false);
          await onRefresh();
        }}
      />



      {/* Employee Multi-month Salary History Modal */}
      {historyModal.open && historyModal.selectedSlip && historyModal.employee && (
        <HistoryPayslipModal
          employee={historyModal.employee}
          item={historyModal.selectedSlip}
          settings={settings}
          paymentMethods={paymentMethods}
          onBack={() => setHistoryModal((prev) => ({...prev, selectedSlip: null}))}
          onClose={() => setHistoryModal((prev) => ({...prev, open: false, selectedSlip: null}))}
          onOpenPayslip={onOpenPayslip}
        />
      )}
      {historyModal.open && !historyModal.selectedSlip && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                  {isEn
                    ? `Monthly Salary History — ${historyModal.employee?.name}`
                    : `শ্রমিকের মাসিক বেতন ইতিহাস — ${historyModal.employee?.name}`}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {isEn ? 'ID:' : 'আইডি:'} {historyModal.employee?.employeeId} · {historyModal.employee?.department}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModal((prev) => ({...prev, open: false}))}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {historyModal.loading ? (
                <p className="text-sm text-slate-500">{isEn ? 'Loading...' : 'লোড হচ্ছে...'}</p>
              ) : historyModal.error ? (
                <p className="text-sm text-rose-600">{historyModal.error}</p>
              ) : historyModal.rows.length === 0 ? (
                <p className="text-sm text-slate-500">
                  {isEn ? 'No monthly salary records have been created yet.' : 'এখনো কোনো মাসের বেতন রেকর্ড তৈরি হয়নি।'}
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
                      {historyModal.rows.map((r) => (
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
                              onClick={() => setHistoryModal((prev) => ({...prev, selectedSlip: r}))}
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
      )}

      {/* Employee Dossier & Service Profile Modal */}
      {profileModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 overflow-hidden backdrop-blur-xs no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            {/* Header */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-teal-800 to-teal-900 p-4 sm:p-5 text-white">
              <div className="flex items-center gap-4">
                {profileModal.photo ? (
                  <img
                    src={profileModal.photo}
                    alt={profileModal.name}
                    className="h-16 w-16 sm:h-20 sm:w-20 rounded-xl object-cover border-2 border-white/80 shadow-md shrink-0 bg-white"
                  />
                ) : (
                  <div className="flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-xl bg-teal-700 text-white font-bold text-2xl border-2 border-white/80 shadow-md shrink-0">
                    {profileModal.name.trim().charAt(0) || (isEn ? 'E' : 'শ')}
                  </div>
                )}
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg sm:text-xl font-bold">{profileModal.name}</h3>
                    {profileModal.bloodGroup && (
                      <span className="rounded bg-rose-500/90 px-2 py-0.5 text-xs font-bold text-white shadow-xs">
                        {profileModal.bloodGroup}
                      </span>
                    )}
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-medium ${
                        profileModal.status === 'Active'
                          ? 'bg-emerald-500/90 text-white'
                          : 'bg-slate-400 text-white'
                      }`}
                    >
                      {isEn
                        ? profileModal.status === 'Active'
                          ? 'Active'
                          : 'Inactive'
                        : profileModal.status === 'Active'
                          ? 'সক্রিয় (Active)'
                          : 'নিষ্ক্রিয়'}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-teal-100 mt-1">
                    {isEn ? 'ID:' : 'আইডি:'} <span className="font-mono-num font-semibold text-white">{profileModal.employeeId}</span>
                    {profileModal.punchCardId && (
                      <> · {isEn ? 'Punch/Biometric:' : 'পাঞ্চ/বায়োমেট্রিক:'} <span className="font-mono-num font-semibold text-amber-200">{profileModal.punchCardId}</span></>
                    )}
                  </p>
                  <p className="text-xs text-teal-200/90 mt-0.5">
                    {profileModal.department} · {profileModal.designation} {profileModal.section ? `(${profileModal.section})` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfileModal(null)}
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
                  <span className="font-medium text-slate-900">{profileModal.guardianName || '—'}</span>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <span className="block text-[11px] font-semibold text-slate-500">
                    {isEn ? 'Date of Birth & Age' : 'জন্ম তারিখ ও বয়স'}
                  </span>
                  <span className="font-medium text-slate-900">
                    {profileModal.dob ? (
                      <>
                        <span className="font-mono-num">{profileModal.dob}</span>
                        {calculateAge(profileModal.dob) !== null && (
                          <span className="text-xs text-teal-700 font-semibold ml-1.5">
                            ({calculateAge(profileModal.dob)} {isEn ? 'yrs' : 'বছর'})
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
                      ? profileModal.gender || '—'
                      : profileModal.gender === 'Female'
                      ? 'নারী (Female)'
                      : profileModal.gender === 'Male'
                      ? 'পুরুষ (Male)'
                      : profileModal.gender || '—'}
                  </span>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <span className="block text-[11px] font-semibold text-slate-500">
                    {isEn ? 'National ID (NID)' : 'জাতীয় পরিচয়পত্র (NID)'}
                  </span>
                  <span className="font-mono-num font-medium text-slate-900">{profileModal.nidNumber || '—'}</span>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <span className="block text-[11px] font-semibold text-slate-500">
                    {isEn ? 'Mobile Number' : 'মোবাইল নম্বর'}
                  </span>
                  <span className="font-mono-num font-medium text-slate-900">{profileModal.mobile || '—'}</span>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <span className="block text-[11px] font-semibold text-slate-500">
                    {isEn ? 'Joining Date' : 'যোগদানের তারিখ'}
                  </span>
                  <span className="font-mono-num font-medium text-slate-900">{profileModal.joiningDate || '—'}</span>
                </div>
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
                        ? STAFF_CATEGORY_LABELS[normalizeStaffCategory(profileModal.staffCategory)].en
                        : STAFF_CATEGORY_LABELS[normalizeStaffCategory(profileModal.staffCategory)].bn}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">{isEn ? 'Salary Grade:' : 'বেতন গ্রেড:'}</span>
                    <span className="font-semibold text-slate-900 ml-1">
                      {(() => {
                        const pGrade = profileModal.salaryGradeId ? gradeById.get(profileModal.salaryGradeId) || null : null;
                        if (!pGrade) return isEn ? 'Custom' : 'কাস্টম';
                        const pv = getEmployeeGradeVariance(profileModal, pGrade);
                        if (!pv?.hasCustomVariance) return pGrade.gradeName;
                        return (
                          <>
                            <span>{pGrade.gradeName}</span>
                            <span
                              className={`font-mono-num font-medium ${
                                pv.isAboveGrade
                                  ? 'text-amber-700'
                                  : pv.isBelowGrade
                                    ? 'text-rose-600'
                                    : 'text-slate-600'
                              }`}
                            >
                              {pv.isAboveGrade
                                ? ` · ${isEn ? 'Custom Pay' : 'কাস্টম বেতন'} (+${formatBDT(pv.diffGross, settings.currency)})`
                                : pv.isBelowGrade
                                  ? ` · ${isEn ? 'Below Grade' : 'গ্রেডের নিচে'} (${formatBDT(pv.diffGross, settings.currency)})`
                                  : ` · ${isEn ? 'Custom Split' : 'কাস্টম বিভাজন'}`}
                            </span>
                          </>
                        );
                      })()}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">{isEn ? 'Default Shift:' : 'ডিফল্ট শিফট:'}</span>
                    <span className="font-semibold text-slate-900 ml-1">
                      {profileModal.defaultShiftId && shiftById.get(profileModal.defaultShiftId)
                        ? `[${shiftById.get(profileModal.defaultShiftId)!.code}] ${shiftById.get(profileModal.defaultShiftId)!.name}`
                        : isEn
                          ? 'Unassigned'
                          : 'অনির্ধারিত'}
                    </span>
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <span className="text-slate-500">{isEn ? 'Weekly Off:' : 'সাপ্তাহিক ছুটি:'}</span>
                    <span className="font-semibold text-slate-900 ml-1">
                      {profileModal.defaultOffDays && profileModal.defaultOffDays.length > 0
                        ? profileModal.defaultOffDays
                            .map((d) => (isEn ? ENGLISH_WEEKDAYS_SHORT[d] : BENGALI_WEEKDAYS_SHORT[d]))
                            .join(', ')
                        : isEn
                          ? 'Company Default Holidays'
                          : 'প্রতিষ্ঠানের সাধারণ ছুটি'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Emergency Contact & Nominee Compliance */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Emergency Contact */}
                <div className="rounded-xl border border-rose-200 bg-rose-50/30 p-4 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-rose-900">
                    <PhoneCall className="h-4 w-4 text-rose-600" />
                    {isEn ? 'Emergency Contact' : 'জরুরি যোগাযোগ ব্যক্তি (Emergency Contact)'}
                  </div>
                  <div className="space-y-1 text-xs">
                    <div>
                      <span className="text-slate-500">{isEn ? 'Name:' : 'নাম:'}</span>{' '}
                      <span className="font-semibold text-slate-900">
                        {profileModal.emergencyContactName || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">{isEn ? 'Relation:' : 'সম্পর্ক:'}</span>{' '}
                      <span className="font-semibold text-slate-900">
                        {profileModal.emergencyContactRelation || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">{isEn ? 'Mobile:' : 'মোবাইল:'}</span>{' '}
                      {profileModal.emergencyContactMobile ? (
                        <a
                          href={`tel:${profileModal.emergencyContactMobile.replace(/[^0-9+*#()-]/g, '')}`}
                          className="font-mono-num font-bold text-teal-700 hover:underline"
                        >
                          {profileModal.emergencyContactMobile}
                        </a>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Nominee Compliance */}
                <div className="rounded-xl border border-teal-200 bg-teal-50/30 p-4 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-teal-900">
                    <ShieldCheck className="h-4 w-4 text-teal-700" />
                    {isEn ? 'Nominee Details' : 'নমিনির তথ্য (Nominee Details)'}
                  </div>
                  <div className="space-y-1 text-xs">
                    <div>
                      <span className="text-slate-500">{isEn ? 'Nominee Name:' : 'নমিনির নাম:'}</span>{' '}
                      <span className="font-semibold text-slate-900">
                        {profileModal.nomineeName || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">{isEn ? 'Relation:' : 'সম্পর্ক:'}</span>{' '}
                      <span className="font-semibold text-slate-900">
                        {profileModal.nomineeRelation || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">{isEn ? 'Mobile:' : 'মোবাইল:'}</span>{' '}
                      <span className="font-mono-num font-semibold text-slate-900">
                        {profileModal.nomineeMobile || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">{isEn ? 'NID Number:' : 'এনআইডি নম্বর:'}</span>{' '}
                      <span className="font-mono-num font-semibold text-slate-900">
                        {profileModal.nomineeNid || '—'}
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
                    <span className="font-medium text-slate-900">{profileModal.education || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-0.5">
                      {isEn ? 'Previous Work Experience:' : 'পূর্ব কাজের অভিজ্ঞতা:'}
                    </span>
                    <span className="font-medium text-slate-900">{profileModal.experienceDetails || '—'}</span>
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
                      {formatBDT(calculateGrossSalary(profileModal), settings.currency)}
                    </span>
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs text-center">
                  <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                    <div className="text-slate-500 text-[11px]">{isEn ? 'Basic Salary' : 'মূল বেতন'}</div>
                    <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                      {formatBDT(profileModal.basicSalary, settings.currency)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                    <div className="text-slate-500 text-[11px]">{isEn ? 'House Rent' : 'বাড়িভাড়া'}</div>
                    <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                      {formatBDT(profileModal.houseRent, settings.currency)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                    <div className="text-slate-500 text-[11px]">{isEn ? 'Medical' : 'চিকিৎসা'}</div>
                    <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                      {formatBDT(profileModal.medicalAllowance, settings.currency)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                    <div className="text-slate-500 text-[11px]">{isEn ? 'Transport' : 'যাতায়াত'}</div>
                    <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                      {formatBDT(profileModal.transportAllowance, settings.currency)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                    <div className="text-slate-500 text-[11px]">{isEn ? 'Other' : 'অন্যান্য'}</div>
                    <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                      {formatBDT(profileModal.otherAllowance, settings.currency)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-teal-50 p-2 border border-teal-200">
                    <div className="text-teal-700 text-[11px] font-semibold">
                      {isEn ? 'Payment Account' : 'পেমেন্ট হিসাব'}
                    </div>
                    <div className="font-mono-num font-bold text-teal-900 mt-0.5 text-[11px] truncate" title={profileModal.bankInfo || undefined}>
                      {(() => {
                        const p = resolveEmployeePaymentDisplay(profileModal, paymentMethods);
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
                  <p className="text-slate-600 leading-relaxed">{profileModal.presentAddress || '—'}</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <span className="block font-semibold text-slate-700 mb-1">
                    {isEn ? 'Permanent Address' : 'স্থায়ী ঠিকানা (Permanent Address)'}
                  </span>
                  <p className="text-slate-600 leading-relaxed">{profileModal.permanentAddress || '—'}</p>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex shrink-0 flex-col gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      const emp = profileModal;
                      setProfileModal(null);
                      openEditModal(emp);
                    }}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                    <span>{isEn ? 'Edit' : 'সম্পাদনা'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const emp = profileModal;
                    setProfileModal(null);
                    setAttendanceModalEmployee(emp);
                  }}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 whitespace-nowrap"
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Attendance List' : 'হাজিরা লিস্ট'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const emp = profileModal;
                    setProfileModal(null);
                    openHistoryModal(emp);
                  }}
                  className="col-span-2 sm:col-span-1 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 whitespace-nowrap"
                >
                  <History className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Salary History' : 'বেতনের ইতিহাস'}</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setProfileModal(null)}
                className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-900"
              >
                {isEn ? 'Close' : 'বন্ধ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Worker Monthly / Custom Date-Range Attendance Job Card Modal */}
      {attendanceModalEmployee && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 overflow-hidden print:static print:inset-auto print:block print:bg-white print:p-0 print:overflow-visible"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-2xl print:max-h-none print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:bg-white print:shadow-none">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6 no-print">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                  {isEn
                    ? `Employee Attendance & Job Card — ${attendanceModalEmployee.name}`
                    : `শ্রমিকের অ্যাটেন্ডেন্স লিস্ট ও জব কার্ড — ${attendanceModalEmployee.name}`}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  <span className="font-mono-num">{attendanceModalEmployee.employeeId}</span> ·{' '}
                  {attendanceModalEmployee.department} · {attendanceModalEmployee.designation}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAttendanceModalEmployee(null)}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 print:overflow-visible print:p-0">
              <WorkerAttendanceListView
                settings={settings}
                employees={employees}
                defaultYear={effectiveYear}
                defaultMonth={effectiveMonth}
                initialEmployeeId={attendanceModalEmployee.employeeId}
                allowEmployeeSwitch
                isModal
              />
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={isEn ? 'Delete employee record?' : 'শ্রমিকের তথ্য মুছে ফেলবেন?'}
        message={
          isEn
            ? `Are you sure you want to permanently delete "${deleteTarget?.name}" (${deleteTarget?.employeeId})? All saved attendance and adjustment data for this employee will also be removed.`
            : `আপনি কি নিশ্চিত যে আপনি "${deleteTarget?.name}" (${deleteTarget?.employeeId}) কে স্থায়ীভাবে মুছে ফেলতে চান? তার সংরক্ষিত হাজিরা ও সমন্বয় ডাটাও মুছে যাবে।`
        }
        confirmLabel={isEn ? 'Yes, Delete' : 'হ্যাঁ, মুছে ফেলুন'}
        language={settings.language}
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => {
          setDeleteTarget(null);
          setDeleteError('');
        }}
      >
        {deleteError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {deleteError}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
