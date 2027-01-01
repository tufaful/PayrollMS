import {
  Download,
  Edit2,
  FileSpreadsheet,
  Gift,
  Lock,
  Printer,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {flushSync} from 'react-dom';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {type PageSizeOption} from '../hooks/usePagination';
import TablePagination from './TablePagination';
import {apiFetch} from '../utils/authClient';
import {formatBDT, formatMonthLabel, getCurrencySymbol} from '../shared/formatters';
import {
  round2,
  type AppSettings,
  type CalculatedSalaryRow,
  type EmployeeModuleDeepLink,
  type MonthConfig,
  type MonthlyAdjustment,
  type RosterEntry,
  type ShiftDefinition,
} from '../shared/payrollEngine';
import {exportToCSV, exportToExcel, triggerPrintPdf} from '../utils/exportUtils';
import BonusImportModal from './BonusImportModal';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import ConfirmDialog from './ConfirmDialog';
import {useToast} from './ToastProvider';
import ViewModeToggle, {useResponsiveViewMode} from './ViewModeToggle';
import WorkerFilterBar, {
  createDefaultWorkerFilters,
  FilteredEmptyState,
  hasActiveWorkerFilters,
  type ConditionFilterOption,
  type WorkerFilterState,
} from './WorkerFilterBar';

interface BonusTotalsSummary {
  basicSalary: number;
  grossSalary: number;
  attendanceBonus: number;
  festivalBonus: number;
  productionBonus: number;
  nightAllowance: number;
  otherBonus: number;
  totalBonus: number;
  otherDeduction: number;
  netSalary: number;
}

const EMPTY_BONUS_TOTALS: BonusTotalsSummary = {
  basicSalary: 0,
  grossSalary: 0,
  attendanceBonus: 0,
  festivalBonus: 0,
  productionBonus: 0,
  nightAllowance: 0,
  otherBonus: 0,
  totalBonus: 0,
  otherDeduction: 0,
  netSalary: 0,
};

const getBonusConditionOptionsBn = (currSym: string): ConditionFilterOption[] => [
  {value: 'HAS_ATT_BONUS', label: 'হাজিরা বোনাস প্রাপ্য'},
  {value: 'ATT_BONUS_MISSED', label: 'হাজিরা বোনাস বাদ / অপ্রযোজ্য'},
  {value: 'HAS_EXTRA_BONUS', label: 'উৎসব/প্রোডাকশন/অন্যান্য বোনাস আছে'},
  {value: 'HAS_NIGHT_ALLOWANCE', label: 'নাইট ভাতা আছে'},
  {value: 'HAS_DEDUCTION', label: 'অন্যান্য কর্তন আছে'},
  {value: 'NO_BONUS', label: `কোনো বোনাস নেই (${currSym}0)`},
];

const getBonusConditionOptionsEn = (currSym: string): ConditionFilterOption[] => [
  {value: 'HAS_ATT_BONUS', label: 'Attendance Bonus Eligible'},
  {value: 'ATT_BONUS_MISSED', label: 'Attendance Bonus Missed / N/A'},
  {value: 'HAS_EXTRA_BONUS', label: 'Has Festival / Production / Other Bonus'},
  {value: 'HAS_NIGHT_ALLOWANCE', label: 'Has Night Allowance'},
  {value: 'HAS_DEDUCTION', label: 'Has Other Deduction'},
  {value: 'NO_BONUS', label: `No Bonus (${currSym}0)`},
];

interface BonusManagementViewProps {
  settings: AppSettings;
  monthConfig: MonthConfig;
  salaryRows: CalculatedSalaryRow[];
  adjustments: MonthlyAdjustment[];
  shifts?: ShiftDefinition[];
  rosterEntries?: RosterEntry[];
  canManage?: boolean;
  deepLink?: EmployeeModuleDeepLink | null;
  revision?: number;
  onRefresh: () => Promise<void>;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

type BulkTargetFieldKey =
  | 'attendanceBonus'
  | 'festivalBonus'
  | 'productionBonus'
  | 'nightAllowance'
  | 'otherBonus'
  | 'otherDeduction';

type CalcBasis = 'fixed' | 'percent_basic' | 'percent_gross';
type TenureRule = 'all' | 'min_3m' | 'min_6m' | 'pro_rata_6m' | 'pro_rata_12m';
type ApplyMode = 'set' | 'add';

const FIELD_LABELS_BN: Record<BulkTargetFieldKey, string> = {
  attendanceBonus: 'হাজিরা বোনাস',
  festivalBonus: 'উৎসব বোনাস',
  productionBonus: 'প্রোডাকশন বোনাস',
  nightAllowance: 'নাইট ভাতা',
  otherBonus: 'অন্যান্য বোনাস',
  otherDeduction: 'অগ্রিম / অন্যান্য কর্তন',
};

const FIELD_LABELS_EN: Record<BulkTargetFieldKey, string> = {
  attendanceBonus: 'Attendance Bonus',
  festivalBonus: 'Festival Bonus',
  productionBonus: 'Production Bonus',
  nightAllowance: 'Night Allowance',
  otherBonus: 'Other Bonus',
  otherDeduction: 'Other Deduction',
};

function computeServiceMonths(joiningDate: string | undefined, year: number, month: number): number | null {
  if (!joiningDate || !/^\d{4}-\d{2}-\d{2}$/.test(joiningDate.trim())) return null;
  const [jy, jm, jd] = joiningDate.trim().split('-').map(Number);
  const join = new Date(jy, jm - 1, jd);
  if (isNaN(join.getTime())) return null;

  const refEnd = new Date(year, month, 0);
  if (join > refEnd) return 0;

  let months = (refEnd.getFullYear() - join.getFullYear()) * 12 + (refEnd.getMonth() - join.getMonth());
  if (refEnd.getDate() + 1 < join.getDate()) {
    months -= 1;
  }
  return Math.max(0, months);
}

function getTenureFactor(serviceMonths: number | null, rule: TenureRule): number {
  if (rule === 'all' || serviceMonths === null) return 1;
  if (rule === 'min_3m') return serviceMonths >= 3 ? 1 : 0;
  if (rule === 'min_6m') return serviceMonths >= 6 ? 1 : 0;
  if (rule === 'pro_rata_6m') {
    if (serviceMonths >= 6) return 1;
    if (serviceMonths >= 3) return 0.5;
    return 0;
  }
  if (rule === 'pro_rata_12m') {
    if (serviceMonths >= 12) return 1;
    if (serviceMonths >= 6) return 0.5;
    if (serviceMonths >= 3) return 0.25;
    return 0;
  }
  return 1;
}

export default function BonusManagementView({
  settings,
  monthConfig,
  salaryRows,
  adjustments,
  shifts = [],
  rosterEntries: _rosterEntries = [],
  canManage = true,
  deepLink = null,
  revision = 0,
  onRefresh,
  onOpenEmployeeProfile,
}: BonusManagementViewProps) {
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency);
  const fieldLabels = isEn ? FIELD_LABELS_EN : FIELD_LABELS_BN;
  const bonusConditionOptions = useMemo(
    () => (isEn ? getBonusConditionOptionsEn(currSym) : getBonusConditionOptionsBn(currSym)),
    [isEn, currSym]
  );

  const [filters, setFilters] = useState<WorkerFilterState>(() => createDefaultWorkerFilters());
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'bonus' || !deepLink.employeeId) return;
    setFilters((prev) => ({...prev, search: deepLink.employeeId}));
    setDebouncedSearch(deepLink.employeeId.trim());
  }, [deepLink]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [modalError, setModalError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const toast = useToast();
  useEffect(() => {
    if (errorMsg) toast.error(errorMsg);
  }, [errorMsg, toast]);
  useEffect(() => {
    if (successMsg) toast.success(successMsg);
  }, [successMsg, toast]);
  const [viewMode, setViewMode] = useResponsiveViewMode();

  // Bulk apply state
  const [bulkField, setBulkField] = useState<BulkTargetFieldKey>('festivalBonus');
  const [calcBasis, setCalcBasis] = useState<CalcBasis>('fixed');
  const [bulkAmount, setBulkAmount] = useState('1000');
  const [tenureRule, setTenureRule] = useState<TenureRule>('all');
  const [applyMode, setApplyMode] = useState<ApplyMode>('set');
  const [bulkNote, setBulkNote] = useState('');

  // Reset confirm & Import modal state
  const [resetConfirmMode, setResetConfirmMode] = useState<'zero' | 'auto_att' | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Edit modal
  const [editModal, setEditModal] = useState<{
    open: boolean;
    row: CalculatedSalaryRow | null;
    attendanceBonusOverride: string;
    festivalBonus: string;
    productionBonus: string;
    nightAllowance: string;
    otherBonus: string;
    otherDeduction: string;
    deductionNote: string;
  }>({
    open: false,
    row: null,
    attendanceBonusOverride: '',
    festivalBonus: '0',
    productionBonus: '0',
    nightAllowance: '0',
    otherBonus: '0',
    otherDeduction: '0',
    deductionNote: '',
  });

  useEscapeKey(editModal.open && !saving, () => setEditModal((p) => ({...p, open: false})));

  const hasActiveFilters = hasActiveWorkerFilters(filters);

  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(25);
  const [serverRows, setServerRows] = useState<CalculatedSalaryRow[]>(() => salaryRows.slice(0, 25));
  const [serverAdjustments, setServerAdjustments] = useState<MonthlyAdjustment[]>(() => adjustments);
  const [serverTotals, setServerTotals] = useState<BonusTotalsSummary | null>(null);
  const [serverTotal, setServerTotal] = useState<number>(salaryRows.length);
  const [serverOverallTotal, setServerOverallTotal] = useState<number>(salaryRows.length);
  const [serverTotalPages, setServerTotalPages] = useState<number>(
    Math.max(1, Math.ceil(salaryRows.length / 25))
  );
  const [serverDepartments, setServerDepartments] = useState<string[]>([]);
  const [serverSections, setServerSections] = useState<string[]>([]);
  const [serverDesignations, setServerDesignations] = useState<string[]>([]);
  const [printRows, setPrintRows] = useState<CalculatedSalaryRow[] | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [importDataset, setImportDataset] = useState<{
    salaryRows: CalculatedSalaryRow[];
    filteredRows: CalculatedSalaryRow[];
    adjustments: MonthlyAdjustment[];
  } | null>(null);

  const tableScrollRef = useRef<HTMLDivElement>(null);
  const pageAbortRef = useRef<AbortController | null>(null);
  const pageReqSeqRef = useRef<number>(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(filters.search.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [filters.search]);

  const filterResetKey = `${monthConfig.monthKey}|${debouncedSearch}|${filters.deptFilter}|${filters.shiftFilter}|${filters.sectionFilter}|${filters.categoryFilter}|${filters.designationFilter}|${filters.conditionFilter}`;
  const prevFilterKeyRef = useRef<string>(filterResetKey);
  useEffect(() => {
    if (prevFilterKeyRef.current !== filterResetKey) {
      prevFilterKeyRef.current = filterResetKey;
      setPage(1);
    }
  }, [filterResetKey]);

  const buildBonusPagedParams = useCallback(
    (targetPage: number, targetPageSize: PageSizeOption, overrideFilters?: WorkerFilterState) => {
      const f = overrideFilters || filters;
      const searchStr = overrideFilters ? f.search.trim() : debouncedSearch;
      const params = new URLSearchParams({
        year: String(monthConfig.year),
        month: String(monthConfig.month),
        page: String(targetPage),
        pageSize: String(targetPageSize),
      });
      if (searchStr) params.set('search', searchStr);
      if (f.deptFilter !== 'ALL') params.set('department', f.deptFilter);
      if (f.sectionFilter !== 'ALL') params.set('section', f.sectionFilter);
      if (f.designationFilter !== 'ALL') params.set('designation', f.designationFilter);
      if (f.categoryFilter !== 'ALL') params.set('category', f.categoryFilter);
      if (f.shiftFilter !== 'ALL') params.set('shift', f.shiftFilter);
      if (f.conditionFilter !== 'ALL') params.set('condition', f.conditionFilter);
      return params;
    },
    [monthConfig.year, monthConfig.month, debouncedSearch, filters]
  );

  useEffect(() => {
    const controller = new AbortController();
    pageAbortRef.current?.abort();
    pageAbortRef.current = controller;
    const seq = ++pageReqSeqRef.current;

    const params = buildBonusPagedParams(page, pageSize);
    apiFetch(`/api/bonus/paged?${params.toString()}`, {signal: controller.signal})
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          rows?: CalculatedSalaryRow[];
          adjustments?: MonthlyAdjustment[];
          totals?: BonusTotalsSummary;
          total?: number;
          overallTotal?: number;
          page?: number;
          totalPages?: number;
          departments?: string[];
          sections?: string[];
          designations?: string[];
        };
        if (seq !== pageReqSeqRef.current) return;
        setServerRows(Array.isArray(data.rows) ? data.rows : []);
        setServerAdjustments(Array.isArray(data.adjustments) ? data.adjustments : []);
        if (data.totals) setServerTotals(data.totals);
        setServerTotal(Number(data.total) || 0);
        setServerOverallTotal(Number(data.overallTotal) || 0);
        setServerTotalPages(Math.max(1, Number(data.totalPages) || 1));
        if (Array.isArray(data.departments)) setServerDepartments(data.departments);
        if (Array.isArray(data.sections)) setServerSections(data.sections);
        if (Array.isArray(data.designations)) setServerDesignations(data.designations);
        if (typeof data.page === 'number' && data.page !== page) {
          setPage(data.page);
        }
      })
      .catch((err) => {
        if (err instanceof Error && err.name === 'AbortError') return;
      });

    return () => controller.abort();
  }, [buildBonusPagedParams, page, pageSize, salaryRows, revision]);

  useEffect(() => {
    const handleAfterPrint = () => setPrintRows(null);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  const allEmployees = useMemo(
    () => (salaryRows.length > 0 ? salaryRows : serverRows).map((r) => r.employee),
    [salaryRows, serverRows]
  );

  const adjustmentByEmp = useMemo(() => {
    const map = new Map<string, MonthlyAdjustment>();
    (serverAdjustments.length > 0 ? serverAdjustments : adjustments).forEach((a) =>
      map.set(a.employeeId, a)
    );
    return map;
  }, [serverAdjustments, adjustments]);

  const tenureByEmp = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const r of serverRows) {
      map.set(
        r.employee.employeeId,
        computeServiceMonths(r.employee.joiningDate, monthConfig.year, monthConfig.month)
      );
    }
    return map;
  }, [serverRows, monthConfig.year, monthConfig.month]);

  const totals = serverTotals ?? EMPTY_BONUS_TOTALS;
  const totalBonusAll = totals.totalBonus;
  const totalOtherDedAll = totals.otherDeduction;

  const pagedRows = serverRows;
  const printDisplayRows = printRows ?? serverRows;
  const startIndex = serverTotal === 0 || pageSize === 'all' ? 0 : (page - 1) * pageSize;
  const endIndex =
    serverTotal === 0
      ? 0
      : pageSize === 'all'
        ? serverTotal
        : Math.min(serverTotal, startIndex + serverRows.length);

  const handlePageChange = (nextPage: number) => {
    const clamped = Math.min(Math.max(1, nextPage), serverTotalPages);
    setPage(clamped);
    if (tableScrollRef.current && tableScrollRef.current.scrollTop > 0) {
      tableScrollRef.current.scrollTop = 0;
    }
  };

  const handlePageSizeChange = (nextSize: PageSizeOption) => {
    setPageSize(nextSize);
    setPage(1);
    if (tableScrollRef.current && tableScrollRef.current.scrollTop > 0) {
      tableScrollRef.current.scrollTop = 0;
    }
  };

  const handleResetFilters = () => {
    setFilters(createDefaultWorkerFilters());
    setDebouncedSearch('');
  };

  const fetchAllMatching = async (): Promise<{
    rows: CalculatedSalaryRow[];
    totals: BonusTotalsSummary;
    adjustments: MonthlyAdjustment[];
  }> => {
    if (pageSize === 'all' || serverTotal <= serverRows.length) {
      return {rows: serverRows, totals, adjustments: serverAdjustments};
    }
    const params = buildBonusPagedParams(1, 'all');
    const res = await apiFetch(`/api/bonus/paged?${params.toString()}`);
    if (!res.ok) {
      return {rows: serverRows, totals, adjustments: serverAdjustments};
    }
    const data = (await res.json()) as {
      rows?: CalculatedSalaryRow[];
      totals?: BonusTotalsSummary;
      adjustments?: MonthlyAdjustment[];
    };
    return {
      rows: Array.isArray(data.rows) ? data.rows : serverRows,
      totals: data.totals || totals,
      adjustments: Array.isArray(data.adjustments) ? data.adjustments : serverAdjustments,
    };
  };

  const computeRowBulkValue = useCallback(
    (row: CalculatedSalaryRow, rawInput: number): {amount: number; factor: number} => {
      let baseVal = rawInput;
      if (calcBasis === 'percent_basic') {
        baseVal = row.employee.basicSalary * (rawInput / 100);
      } else if (calcBasis === 'percent_gross') {
        baseVal = row.grossSalary * (rawInput / 100);
      }

      const effectiveRule: TenureRule = bulkField === 'otherDeduction' ? 'all' : tenureRule;
      const months = computeServiceMonths(
        row.employee.joiningDate,
        monthConfig.year,
        monthConfig.month
      );
      const factor = getTenureFactor(months, effectiveRule);

      if (bulkField === 'attendanceBonus' && row.employee.isAttendanceBonusEligible === false) {
        return {amount: 0, factor: 0};
      }

      return {amount: round2(baseVal * factor), factor};
    },
    [calcBasis, bulkField, tenureRule, monthConfig.year, monthConfig.month]
  );

  const bulkPreview = useMemo(() => {
    const rawNum = Number(bulkAmount);
    if (!Number.isFinite(rawNum) || rawNum < 0 || serverTotal === 0) {
      return {valid: false, totalAmount: 0, fullCount: 0, partialCount: 0, excludedCount: 0};
    }
    if (serverTotal <= serverRows.length && serverRows.length > 0) {
      let totalAmount = 0;
      let fullCount = 0;
      let partialCount = 0;
      let excludedCount = 0;

      for (const row of serverRows) {
        const {amount, factor} = computeRowBulkValue(row, rawNum);
        totalAmount += amount;
        if (factor === 0) excludedCount++;
        else if (factor < 1) partialCount++;
        else fullCount++;
      }

      return {
        valid: true,
        totalAmount: round2(totalAmount),
        fullCount,
        partialCount,
        excludedCount,
      };
    }

    if (calcBasis === 'fixed' && tenureRule === 'all' && bulkField !== 'attendanceBonus') {
      return {
        valid: true,
        totalAmount: round2(rawNum * serverTotal),
        fullCount: serverTotal,
        partialCount: 0,
        excludedCount: 0,
      };
    }

    // Scale preview proportionally from loaded page when total rows exceed current page size
    const sampleCount = serverRows.length;
    if (sampleCount === 0) {
      return {valid: false, totalAmount: 0, fullCount: 0, partialCount: 0, excludedCount: 0};
    }
    let sampleAmount = 0;
    let sampleFull = 0;
    let samplePartial = 0;
    let sampleExcluded = 0;
    for (const row of serverRows) {
      const {amount, factor} = computeRowBulkValue(row, rawNum);
      sampleAmount += amount;
      if (factor === 0) sampleExcluded++;
      else if (factor < 1) samplePartial++;
      else sampleFull++;
    }
    const scale = serverTotal / sampleCount;
    const estFull = Math.round(sampleFull * scale);
    const estPartial = Math.round(samplePartial * scale);
    const estExcluded = Math.max(0, serverTotal - estFull - estPartial);
    return {
      valid: true,
      totalAmount: round2(sampleAmount * scale),
      fullCount: estFull,
      partialCount: estPartial,
      excludedCount: estExcluded,
    };
  }, [bulkAmount, serverTotal, serverRows, computeRowBulkValue, calcBasis, tenureRule, bulkField]);

  const openEditModal = (row: CalculatedSalaryRow) => {
    setErrorMsg('');
    setModalError('');
    const existingAdj = adjustmentByEmp.get(row.employee.employeeId);
    setEditModal({
      open: true,
      row,
      attendanceBonusOverride:
        existingAdj?.attendanceBonusOverride != null
          ? String(existingAdj.attendanceBonusOverride)
          : '',
      festivalBonus: String(row.festivalBonus),
      productionBonus: String(row.productionBonus),
      nightAllowance: String(row.nightAllowance),
      otherBonus: String(row.otherBonus),
      otherDeduction: String(row.otherDeduction),
      deductionNote: row.deductionNote || '',
    });
  };

  const handleSaveModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!editModal.row) return;
    if (monthConfig.isLocked) {
      setModalError(isEn ? 'This month is locked.' : 'মাসটি লক করা আছে।');
      return;
    }

    const isAttIneligible = editModal.row.employee.isAttendanceBonusEligible === false;
    const attTrim = editModal.attendanceBonusOverride.trim();
    const attOverrideVal = isAttIneligible || attTrim === '' ? null : Number(attTrim);
    if (attOverrideVal !== null && (!Number.isFinite(attOverrideVal) || attOverrideVal < 0)) {
      setModalError(
        isEn ? 'Attendance bonus amount cannot be negative.' : 'হাজিরা বোনাসের পরিমাণ ঋণাত্মক হতে পারবে না।'
      );
      return;
    }

    const fields = [
      Number(editModal.festivalBonus),
      Number(editModal.productionBonus),
      Number(editModal.nightAllowance),
      Number(editModal.otherBonus),
      Number(editModal.otherDeduction),
    ];
    if (fields.some((n) => !Number.isFinite(n) || n < 0)) {
      setModalError(
        isEn ? 'Bonus or deduction amount cannot be negative.' : 'বোনাস বা কর্তনের পরিমাণ ঋণাত্মক হতে পারবে না।'
      );
      return;
    }

    const existingAdj = adjustmentByEmp.get(editModal.row.employee.employeeId);
    setSaving(true);
    setModalError('');
    try {
      const res = await apiFetch('/api/adjustments', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: monthConfig.monthKey,
          employeeId: editModal.row.employee.employeeId,
          extraRegularOtHours: existingAdj?.extraRegularOtHours ?? 0,
          extraHolidayOtHours: existingAdj?.extraHolidayOtHours ?? 0,
          attendanceBonus: attOverrideVal ?? (existingAdj?.attendanceBonus ?? 0),
          attendanceBonusOverride: attOverrideVal,
          festivalBonus: fields[0],
          productionBonus: fields[1],
          nightAllowance: fields[2],
          otherBonus: fields[3],
          otherDeduction: fields[4],
          deductionNote: editModal.deductionNote.trim(),
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setModalError(data.error || (isEn ? 'Failed to save changes.' : 'সংরক্ষণ ব্যর্থ হয়েছে।'));
        return;
      }
      setEditModal((p) => ({...p, open: false}));
      await onRefresh();
    } catch {
      setModalError(isEn ? 'Network error while saving changes.' : 'নেটওয়ার্ক ত্রুটি: পরিবর্তন সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkApply = async () => {
    if (monthConfig.isLocked) {
      setErrorMsg(isEn ? 'This month is locked.' : 'মাসটি লক করা আছে।');
      return;
    }
    const amt = Number(bulkAmount);
    if (!Number.isFinite(amt) || amt < 0) {
      setErrorMsg(
        isEn ? 'Amount or percentage cannot be negative.' : 'পরিমাণ বা শতাংশ ঋণাত্মক হতে পারবে না।'
      );
      return;
    }
    if (serverTotal === 0) {
      setErrorMsg(
        isEn ? 'No employees matched the filter to apply.' : 'প্রয়োগ করার মতো কোনো কর্মী নেই।'
      );
      return;
    }

    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const {rows: targetRows, adjustments: targetAdjustments} = await fetchAllMatching();
      if (targetRows.length === 0) {
        setErrorMsg(
          isEn ? 'No employees matched the filter to apply.' : 'প্রয়োগ করার মতো কোনো কর্মী নেই।'
        );
        return;
      }
      const targetAdjMap = new Map<string, MonthlyAdjustment>();
      targetAdjustments.forEach((a) => targetAdjMap.set(a.employeeId, a));

      const trimmedNote = bulkNote.trim();
      let appliedTotal = 0;
      const items = targetRows.map((row) => {
        const existingAdj = targetAdjMap.get(row.employee.employeeId);
        const {amount} = computeRowBulkValue(row, amt);
        appliedTotal = round2(appliedTotal + amount);
        const isAttEligible = row.employee.isAttendanceBonusEligible !== false;

        const basePayload = {
          employeeId: row.employee.employeeId,
          extraRegularOtHours: existingAdj?.extraRegularOtHours ?? 0,
          extraHolidayOtHours: existingAdj?.extraHolidayOtHours ?? 0,
          attendanceBonus: existingAdj?.attendanceBonus ?? 0,
          attendanceBonusOverride: existingAdj?.attendanceBonusOverride ?? null,
          festivalBonus: existingAdj?.festivalBonus ?? 0,
          productionBonus: existingAdj?.productionBonus ?? 0,
          nightAllowance: existingAdj?.nightAllowance ?? 0,
          otherBonus: existingAdj?.otherBonus ?? 0,
          otherDeduction: existingAdj?.otherDeduction ?? 0,
          deductionNote: existingAdj?.deductionNote ?? '',
        };

        const resolveNextValue = (currentVal: number) =>
          applyMode === 'add' ? round2(currentVal + amount) : amount;

        if (bulkField === 'attendanceBonus') {
          if (isAttEligible) {
            const nextAtt = resolveNextValue(row.attendanceBonus);
            basePayload.attendanceBonus = nextAtt;
            basePayload.attendanceBonusOverride = nextAtt;
          } else {
            basePayload.attendanceBonus = 0;
            basePayload.attendanceBonusOverride = null;
          }
        } else if (bulkField === 'festivalBonus') {
          basePayload.festivalBonus = resolveNextValue(basePayload.festivalBonus);
        } else if (bulkField === 'productionBonus') {
          basePayload.productionBonus = resolveNextValue(basePayload.productionBonus);
        } else if (bulkField === 'nightAllowance') {
          basePayload.nightAllowance = resolveNextValue(basePayload.nightAllowance);
        } else if (bulkField === 'otherBonus') {
          basePayload.otherBonus = resolveNextValue(basePayload.otherBonus);
        } else if (bulkField === 'otherDeduction') {
          basePayload.otherDeduction = resolveNextValue(basePayload.otherDeduction);
          if (trimmedNote) {
            if (applyMode === 'add' && basePayload.deductionNote) {
              basePayload.deductionNote = basePayload.deductionNote.includes(trimmedNote)
                ? basePayload.deductionNote
                : `${basePayload.deductionNote} · ${trimmedNote}`;
            } else {
              basePayload.deductionNote = trimmedNote;
            }
          }
        }

        return basePayload;
      });

      const res = await apiFetch('/api/adjustments/bulk', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({monthKey: monthConfig.monthKey, items}),
      });
      const data = (await res.json()) as {error?: string; updatedCount?: number};
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Bulk update failed.' : 'বাল্ক আপডেট ব্যর্থ হয়েছে।'));
        return;
      }
      setSuccessMsg(
        isEn
          ? `${fieldLabels[bulkField]} updated for ${targetRows.length} employee(s) (Total: ${formatBDT(
              appliedTotal,
              settings.currency
            )}).`
          : `${targetRows.length} জন কর্মীর জন্য ${fieldLabels[bulkField]} সফলভাবে আপডেট হয়েছে (মোট ${formatBDT(
              appliedTotal,
              settings.currency
            )})।`
      );
      await onRefresh();
    } catch {
      setErrorMsg(isEn ? 'Failed to connect to the server.' : 'সার্ভারে সংযোগ করতে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReset = async () => {
    if (!resetConfirmMode) return;
    if (monthConfig.isLocked) {
      setErrorMsg(isEn ? 'This month is locked.' : 'মাসটি লক করা আছে।');
      setResetConfirmMode(null);
      return;
    }

    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const {rows: targetRows, adjustments: targetAdjustments} = await fetchAllMatching();
      const targetAdjMap = new Map<string, MonthlyAdjustment>();
      targetAdjustments.forEach((a) => targetAdjMap.set(a.employeeId, a));

      const items = targetRows.map((row) => {
        const existingAdj = targetAdjMap.get(row.employee.employeeId);
        const basePayload = {
          employeeId: row.employee.employeeId,
          extraRegularOtHours: existingAdj?.extraRegularOtHours ?? 0,
          extraHolidayOtHours: existingAdj?.extraHolidayOtHours ?? 0,
          attendanceBonus: existingAdj?.attendanceBonus ?? 0,
          attendanceBonusOverride: existingAdj?.attendanceBonusOverride ?? null,
          festivalBonus: existingAdj?.festivalBonus ?? 0,
          productionBonus: existingAdj?.productionBonus ?? 0,
          nightAllowance: existingAdj?.nightAllowance ?? 0,
          otherBonus: existingAdj?.otherBonus ?? 0,
          otherDeduction: existingAdj?.otherDeduction ?? 0,
          deductionNote: existingAdj?.deductionNote ?? '',
        };

        if (resetConfirmMode === 'auto_att') {
          basePayload.attendanceBonus = 0;
          basePayload.attendanceBonusOverride = null;
        } else if (bulkField === 'attendanceBonus') {
          basePayload.attendanceBonus = 0;
          basePayload.attendanceBonusOverride =
            row.employee.isAttendanceBonusEligible === false ? null : 0;
        } else if (bulkField === 'festivalBonus') {
          basePayload.festivalBonus = 0;
        } else if (bulkField === 'productionBonus') {
          basePayload.productionBonus = 0;
        } else if (bulkField === 'nightAllowance') {
          basePayload.nightAllowance = 0;
        } else if (bulkField === 'otherBonus') {
          basePayload.otherBonus = 0;
        } else if (bulkField === 'otherDeduction') {
          basePayload.otherDeduction = 0;
          basePayload.deductionNote = '';
        }
        return basePayload;
      });

      const res = await apiFetch('/api/adjustments/bulk', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({monthKey: monthConfig.monthKey, items}),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Reset failed.' : 'রিসেট ব্যর্থ হয়েছে।'));
        setResetConfirmMode(null);
        return;
      }
      setSuccessMsg(
        resetConfirmMode === 'auto_att'
          ? isEn
            ? `Attendance bonus reverted to automatic rule for ${targetRows.length} employee(s).`
            : `${targetRows.length} জন কর্মীর হাজিরা বোনাস স্বয়ংক্রিয় নিয়মে ফিরিয়ে আনা হয়েছে।`
          : isEn
            ? `${fieldLabels[bulkField]} reset to ${currSym}0 for ${targetRows.length} employee(s).`
            : `${targetRows.length} জন কর্মীর ${fieldLabels[bulkField]} রিসেট (${currSym}0) করা হয়েছে।`
      );
      setResetConfirmMode(null);
      await onRefresh();
    } catch {
      setErrorMsg(isEn ? 'Server connection error.' : 'সার্ভারে সমস্যা হয়েছে।');
      setResetConfirmMode(null);
    } finally {
      setSaving(false);
    }
  };

  const handleOpenImportModal = async () => {
    setErrorMsg('');
    if (serverOverallTotal <= serverRows.length && !hasActiveFilters) {
      setImportDataset({
        salaryRows: serverRows,
        filteredRows: serverRows,
        adjustments: serverAdjustments,
      });
      setImportModalOpen(true);
      return;
    }
    setIsExporting(true);
    try {
      const [allRes, filteredRes] = await Promise.all([
        apiFetch(`/api/bonus/paged?${buildBonusPagedParams(1, 'all', createDefaultWorkerFilters()).toString()}`),
        hasActiveFilters
          ? apiFetch(`/api/bonus/paged?${buildBonusPagedParams(1, 'all').toString()}`)
          : Promise.resolve(null),
      ]);
      const allData = allRes.ok
        ? ((await allRes.json()) as {rows?: CalculatedSalaryRow[]; adjustments?: MonthlyAdjustment[]})
        : {rows: serverRows, adjustments: serverAdjustments};
      const allRows = Array.isArray(allData.rows) ? allData.rows : serverRows;
      const allAdj = Array.isArray(allData.adjustments) ? allData.adjustments : serverAdjustments;
      let matchingRows = allRows;
      if (filteredRes && filteredRes.ok) {
        const fData = (await filteredRes.json()) as {rows?: CalculatedSalaryRow[]};
        matchingRows = Array.isArray(fData.rows) ? fData.rows : allRows;
      }
      setImportDataset({
        salaryRows: allRows,
        filteredRows: matchingRows,
        adjustments: allAdj,
      });
      setImportModalOpen(true);
    } finally {
      setIsExporting(false);
    }
  };

  const buildExportDataset = (exportRows: CalculatedSalaryRow[], exportTotals: BonusTotalsSummary) => {
    const headers = isEn
      ? [
          'SL',
          'Employee ID',
          'Name',
          'Department',
          'Designation',
          'Joining Date',
          'Tenure (Months)',
          `Basic Salary (${currSym})`,
          `Gross Salary (${currSym})`,
          `Attendance Bonus (${currSym})`,
          `Festival Bonus (${currSym})`,
          `Production Bonus (${currSym})`,
          `Night Allowance (${currSym})`,
          `Other Bonus (${currSym})`,
          `Total Bonus (${currSym})`,
          `Other Deduction (${currSym})`,
          'Deduction Note',
          `Net Salary (${currSym})`,
        ]
      : [
          'ক্রমিক',
          'কর্মী আইডি',
          'নাম',
          'ডিপার্টমেন্ট',
          'পদবি',
          'যোগদান তারিখ',
          'চাকরিকাল (মাস)',
          'বেসিক বেতন',
          'মোট বেতন (Gross)',
          'হাজিরা বোনাস',
          'উৎসব বোনাস',
          'প্রোডাকশন বোনাস',
          'নাইট ভাতা',
          'অন্যান্য বোনাস',
          'মোট বোনাস',
          'অন্যান্য কর্তন',
          'কর্তনের নোট',
          'নিট বেতন',
        ];

    const rows: (string | number)[][] = exportRows.map((r, i) => {
      const tenureMonths = computeServiceMonths(
        r.employee.joiningDate,
        monthConfig.year,
        monthConfig.month
      );
      return [
        i + 1,
        r.employee.employeeId,
        r.employee.name,
        r.employee.department,
        r.employee.designation,
        r.employee.joiningDate || '-',
        tenureMonths !== null && tenureMonths !== undefined ? tenureMonths : '-',
        r.employee.basicSalary,
        r.grossSalary,
        r.attendanceBonus,
        r.festivalBonus,
        r.productionBonus,
        r.nightAllowance,
        r.otherBonus,
        r.totalBonus,
        r.otherDeduction,
        r.deductionNote || '',
        r.netSalary,
      ];
    });

    if (rows.length > 0) {
      rows.push([
        '',
        isEn ? 'Total' : 'সর্বমোট (Total)',
        isEn ? `${exportRows.length} Staff` : `${exportRows.length} জন`,
        '',
        '',
        '',
        '',
        exportTotals.basicSalary,
        exportTotals.grossSalary,
        exportTotals.attendanceBonus,
        exportTotals.festivalBonus,
        exportTotals.productionBonus,
        exportTotals.nightAllowance,
        exportTotals.otherBonus,
        exportTotals.totalBonus,
        exportTotals.otherDeduction,
        '',
        exportTotals.netSalary,
      ]);
    }

    return {headers, rows};
  };

  const handleExportExcel = async () => {
    setErrorMsg('');
    if (serverTotal === 0 || isExporting) {
      if (serverTotal === 0) {
        setErrorMsg(isEn ? 'No data available to export.' : 'এক্সপোর্ট করার জন্য কোনো ডাটা নেই।');
      }
      return;
    }
    setIsExporting(true);
    try {
      const {rows: allRows, totals: allTotals} = await fetchAllMatching();
      const {headers, rows} = buildExportDataset(allRows, allTotals);
      exportToExcel(
        `Bonus_Deduction_Sheet_${monthConfig.monthKey}.xlsx`,
        'Bonus Sheet',
        headers,
        rows
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportCsv = async () => {
    setErrorMsg('');
    if (serverTotal === 0 || isExporting) {
      if (serverTotal === 0) {
        setErrorMsg(isEn ? 'No data available to export.' : 'এক্সপোর্ট করার জন্য কোনো ডাটা নেই।');
      }
      return;
    }
    setIsExporting(true);
    try {
      const {rows: allRows, totals: allTotals} = await fetchAllMatching();
      const {headers, rows} = buildExportDataset(allRows, allTotals);
      exportToCSV(`Bonus_Deduction_Sheet_${monthConfig.monthKey}.csv`, headers, rows);
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrintPdf = async () => {
    if (serverTotal === 0 || isExporting) return;
    if (serverTotal <= serverRows.length) {
      triggerPrintPdf();
      return;
    }
    setIsExporting(true);
    try {
      const {rows: allRows} = await fetchAllMatching();
      flushSync(() => {
        setPrintRows(allRows);
      });
      triggerPrintPdf();
    } finally {
      setIsExporting(false);
      window.setTimeout(() => setPrintRows(null), 500);
    }
  };

  const todayYmd = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-5">
      {/* Header & Bulk Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 no-print">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isEn
                ? 'Bonus, Extra Allowance & Other Deductions — '
                : 'বোনাস, অতিরিক্ত ভাতা ও অন্যান্য কর্তন — '}
              {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
              {isEn ? 'Total Bonus: ' : 'মোট বোনাস: '}
              <span className="font-mono-num font-semibold text-teal-700">
                {formatBDT(totalBonusAll, settings.currency)}
              </span>
              <span className="mx-2 text-slate-300">·</span>
              {isEn ? 'Other Deductions: ' : 'অন্যান্য কর্তন: '}
              <span className="font-mono-num font-semibold text-rose-700">
                {formatBDT(totalOtherDedAll, settings.currency)}
              </span>
              <span className="mx-2 text-slate-300">·</span>
              {isEn ? 'Staff: ' : 'কর্মী: '}
              <span className="font-mono-num font-semibold text-slate-800">{serverTotal}</span> /{' '}
              <span className="font-mono-num">{serverOverallTotal}</span>
              {!isEn && ' জন'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={serverTotal === 0 || isExporting}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors"
            >
              <Printer className="h-4 w-4 text-slate-600" />
              <span>{isEn ? 'Print / PDF' : 'প্রিন্ট / PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={serverTotal === 0 || isExporting}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <span>Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={serverTotal === 0 || isExporting}
              className={`${
                !canManage ? 'col-span-2 sm:col-span-1' : ''
              } inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors`}
            >
              <Download className="h-4 w-4 text-slate-600" />
              <span>CSV</span>
            </button>
            {canManage && (
              <button
                type="button"
                onClick={handleOpenImportModal}
                disabled={monthConfig.isLocked || isExporting}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors"
              >
                <Upload className="h-4 w-4" />
                <span>{isEn ? 'Import Excel' : 'Excel ইমপোর্ট'}</span>
              </button>
            )}
            {monthConfig.isLocked && (
              <div className="col-span-2 sm:col-span-1 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 whitespace-nowrap shrink-0">
                <Lock className="h-4 w-4" /> <span>{isEn ? 'Month Locked' : 'মাস লক করা'}</span>
              </div>
            )}
          </div>
        </div>

        {/* Unified Bulk Bonus & Deduction Controls (hairline divider, no nested card box) */}
        {canManage && (
        <div className="border-t border-slate-100 pt-4 space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <Gift className="h-4 w-4 text-teal-700 shrink-0" />
            <span>{isEn ? 'Bulk Bonus & Deduction:' : 'একসঙ্গে সবাইকে বোনাস ও কর্তন:'}</span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            {/* 1. Target Field */}
            <select
              value={bulkField}
              onChange={(e) => {
                const next = e.target.value as BulkTargetFieldKey;
                setBulkField(next);
                if (next === 'festivalBonus' && calcBasis === 'fixed' && bulkAmount === '1000') {
                  // Keep current sensible default
                }
              }}
              className="min-h-[38px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
            >
              <option value="festivalBonus">{fieldLabels.festivalBonus}</option>
              <option value="attendanceBonus">{fieldLabels.attendanceBonus}</option>
              <option value="productionBonus">{fieldLabels.productionBonus}</option>
              <option value="nightAllowance">{fieldLabels.nightAllowance}</option>
              <option value="otherBonus">{fieldLabels.otherBonus}</option>
              <option value="otherDeduction">{fieldLabels.otherDeduction}</option>
            </select>

            {/* 2. Calculation Basis (Fixed vs % of Basic vs % of Gross) */}
            <select
              value={calcBasis}
              onChange={(e) => {
                const next = e.target.value as CalcBasis;
                setCalcBasis(next);
                if (next !== 'fixed' && Number(bulkAmount) > 200) {
                  setBulkAmount('100');
                }
              }}
              className="min-h-[38px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
              title={
                isEn
                  ? 'Calculate by fixed amount or salary percentage'
                  : 'টাকা বা বেতনের শতাংশ অনুযায়ী হিসাব'
              }
            >
              <option value="fixed">{isEn ? `Fixed Amount (${currSym})` : `নির্দিষ্ট টাকা (${currSym})`}</option>
              <option value="percent_basic">{isEn ? '% of Basic Salary' : 'মূল বেতনের (Basic) %'}</option>
              <option value="percent_gross">{isEn ? '% of Gross Salary' : 'মোট বেতনের (Gross) %'}</option>
            </select>

            {/* 3. Amount / Percentage Input */}
            <div className="relative flex items-center w-full sm:w-auto">
              <input
                type="number"
                min="0"
                step={calcBasis === 'fixed' ? '1' : '0.5'}
                value={bulkAmount}
                onChange={(e) => setBulkAmount(e.target.value)}
                placeholder={
                  calcBasis === 'fixed'
                    ? isEn
                      ? `Amount ${currSym}`
                      : `পরিমাণ ${currSym}`
                    : isEn
                      ? 'Percent %'
                      : 'শতাংশ %'
                }
                className="font-mono-num min-h-[38px] w-full sm:w-28 rounded-lg border border-slate-200 bg-white py-1.5 pl-2.5 pr-7 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
              <span className="pointer-events-none absolute right-2.5 text-[11px] font-semibold text-slate-400">
                {calcBasis === 'fixed' ? currSym : '%'}
              </span>
            </div>

            {/* 4. Apply Mode (Replace vs Add) */}
            <select
              value={applyMode}
              onChange={(e) => setApplyMode(e.target.value as ApplyMode)}
              className="min-h-[38px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-teal-600 focus:outline-none"
              title={
                isEn
                  ? 'Replace existing value or add to current value'
                  : 'নতুন মান সেট করবেন নাকি আগের মানের সাথে যোগ করবেন'
              }
            >
              <option value="set">{isEn ? 'Set New Value' : 'নতুন মান সেট'}</option>
              <option value="add">{isEn ? 'Add to Existing' : 'আগেরটির সাথে যোগ'}</option>
            </select>

            {/* 5. Tenure Rule (for bonuses) OR Deduction Note (for deduction) */}
            {bulkField !== 'otherDeduction' ? (
              <select
                value={tenureRule}
                onChange={(e) => setTenureRule(e.target.value as TenureRule)}
                className="col-span-2 sm:col-span-1 min-h-[38px] w-full min-w-0 sm:w-auto rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-teal-600 focus:outline-none"
                title={
                  isEn
                    ? 'Eligibility by length of service from joining date'
                    : 'যোগদান তারিখ অনুযায়ী চাকরির সময়কাল ভিত্তিক প্রাপ্যতা'
                }
              >
                <option value="all">{isEn ? 'Tenure: All Staff (100%)' : 'চাকরিকাল: সবার জন্য (১০০%)'}</option>
                <option value="min_3m">{isEn ? `Min 3 Months (${currSym}0 if less)` : `কমপক্ষে ৩ মাস (কম হলে ${currSym}0)`}</option>
                <option value="min_6m">{isEn ? `Min 6 Months (${currSym}0 if less)` : `কমপক্ষে ৬ মাস (কম হলে ${currSym}0)`}</option>
                <option value="pro_rata_6m">
                  {isEn ? '6+ mos 100%, 3–5 mos 50%' : '৬+ মাস ১০০%, ৩–৫ মাস ৫০%'}
                </option>
                <option value="pro_rata_12m">
                  {isEn ? '1+ yr 100%, 6–11m 50%, 3–5m 25%' : '১+ বছর ১০০%, ৬–১১ মাস ৫০%, ৩–৫ মাস ২৫%'}
                </option>
              </select>
            ) : (
              <input
                type="text"
                value={bulkNote}
                onChange={(e) => setBulkNote(e.target.value)}
                placeholder={
                  isEn ? 'Deduction reason (e.g., Welfare Fund / Canteen)' : 'কর্তনের কারণ (যেমন: কল্যাণ তহবিল / ক্যান্টিন)'
                }
                className="col-span-2 sm:col-span-1 min-h-[38px] w-full sm:w-56 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
              />
            )}

            {/* 6. Primary Apply & Reset Actions */}
            <button
              type="button"
              disabled={saving || monthConfig.isLocked || serverTotal === 0}
              onClick={handleBulkApply}
              className="col-span-2 sm:col-span-1 inline-flex min-h-[38px] items-center justify-center rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {saving
                ? isEn
                  ? 'Saving...'
                  : 'সংরক্ষণ হচ্ছে...'
                : isEn
                  ? `Apply to ${serverTotal} Filtered`
                  : `ফিল্টারকৃত ${serverTotal} জনে প্রয়োগ করুন`}
            </button>

            <button
              type="button"
              disabled={saving || monthConfig.isLocked || serverTotal === 0}
              onClick={() => setResetConfirmMode('zero')}
              className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 whitespace-nowrap shrink-0"
              title={
                isEn
                  ? `Reset selected bonus/deduction to ${currSym}0 for filtered employees`
                  : `ফিল্টারকৃত কর্মীদের নির্বাচিত বোনাস/কর্তন ${currSym}0 করুন`
              }
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              {isEn ? `Reset ${currSym}0` : `${currSym}0 রিসেট`}
            </button>

            {bulkField === 'attendanceBonus' && (
              <button
                type="button"
                disabled={saving || monthConfig.isLocked || serverTotal === 0}
                onClick={() => setResetConfirmMode('auto_att')}
                className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                title={
                  isEn
                    ? 'Clear manual overrides and restore automatic full-attendance bonus rule'
                    : 'হাজিরা বোনাসের ম্যানুয়াল ওভাররাইড মুছে অটো পূর্ণ-হাজিরা নিয়মে ফিরুন'
                }
              >
                {isEn ? 'Revert to Auto Rule' : 'অটো নিয়মে ফেরান'}
              </button>
            )}
          </div>

          {/* Live Calculation Preview Line */}
          {bulkPreview.valid && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span>
                {isEn
                  ? `Preview (${applyMode === 'add' ? 'Add' : 'Set'}): `
                  : `প্রিভিউ (${applyMode === 'add' ? 'যোগ হবে' : 'সেট হবে'}): `}
                <strong className="font-mono-num text-slate-900">
                  {formatBDT(bulkPreview.totalAmount, settings.currency)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {isEn ? 'Full Eligible: ' : 'পূর্ণ প্রাপ্য: '}
                <strong className="font-mono-num text-emerald-700">{bulkPreview.fullCount}</strong>
                {!isEn && ' জন'}
              </span>
              {bulkPreview.partialCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {isEn ? 'Partial: ' : 'আংশিক: '}
                    <strong className="font-mono-num text-amber-700">{bulkPreview.partialCount}</strong>
                    {!isEn && ' জন'}
                  </span>
                </>
              )}
              {bulkPreview.excludedCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {isEn ? 'Excluded (Ineligible/New): ' : 'বাদ (অযোগ্য/নতুন): '}
                    <strong className="font-mono-num text-slate-700">{bulkPreview.excludedCount}</strong>
                    {!isEn && ' জন'}
                  </span>
                </>
              )}
            </div>
          )}
        </div>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-800">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
            {successMsg}
          </div>
        )}

        <WorkerFilterBar
          filters={filters}
          onChange={setFilters}
          onReset={handleResetFilters}
          employees={allEmployees}
          shifts={shifts}
          departmentsList={serverDepartments}
          sectionsList={serverSections}
          designationsList={serverDesignations}
          conditionOptions={bonusConditionOptions}
          conditionDefaultLabel={isEn ? 'All Bonus & Deduction Status' : 'সকল বোনাস ও কর্তন অবস্থা'}
          totalCount={serverOverallTotal}
          filteredCount={serverTotal}
          language={settings.language}
        />
      </div>

      {/* View Mode Toggle and worker count */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between no-print px-1">
        <div className="text-xs text-slate-500 font-medium">
          {isEn ? (
            <>
              Showing: <strong className="text-slate-800 font-mono-num">{serverTotal}</strong> employee(s)
            </>
          ) : (
            <>
              প্রদর্শিত হচ্ছে: <strong className="text-slate-800 font-mono-num">{serverTotal}</strong> জন কর্মী
            </>
          )}
        </div>
        <ViewModeToggle mode={viewMode} onChange={setViewMode} language={settings.language} />
      </div>

      {/* Bonus & Deduction Table / Card View (Printable Area) */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden print-container">
        <div className="print-only hidden border-b border-slate-300 px-4 py-3 text-slate-900">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-base font-bold text-slate-900">{settings.factoryName}</h1>
              {settings.factoryAddress && (
                <p className="text-[11px] text-slate-600">{settings.factoryAddress}</p>
              )}
              <p className="mt-1 text-xs font-semibold text-slate-800">
                {isEn
                  ? 'Bonus, Extra Allowance & Other Deduction Sheet'
                  : 'বোনাস, অতিরিক্ত ভাতা ও অন্যান্য কর্তন শিট'}
              </p>
            </div>
            <div className="text-right text-[11px] text-slate-700 font-mono-num">
              <div>
                {isEn ? 'Month: ' : 'মাস: '}
                <strong>
                  {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
                </strong>
              </div>
              <div>
                {isEn ? 'Total Bonus: ' : 'মোট বোনাস: '}
                <strong>{formatBDT(totalBonusAll, settings.currency)}</strong> ·{' '}
                {isEn ? 'Deduction: ' : 'কর্তন: '}
                <strong>{formatBDT(totalOtherDedAll, settings.currency)}</strong>
              </div>
              <div>
                {isEn ? 'Staff: ' : 'কর্মী: '}
                <strong>{serverTotal}</strong>
                {!isEn && ' জন'} · {isEn ? 'Print: ' : 'প্রিন্ট: '}
                {todayYmd}
              </div>
            </div>
          </div>
        </div>

        {serverTotal === 0 ? (
          <FilteredEmptyState
            hasActiveFilters={hasActiveFilters}
            onReset={handleResetFilters}
            language={settings.language}
          />
        ) : (
          <>
            {/* Responsive Card View (Mobile / Tablet default) */}
            {viewMode === 'card' && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 p-4 no-print bg-slate-50/50">
                {pagedRows.map((row) => {
                  const tenureMonths = tenureByEmp.get(row.employee.employeeId);
                  return (
                    <div
                      key={row.employee.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3 hover:border-slate-300 transition-colors"
                    >
                      {/* Worker Header */}
                      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <ClickableWorkerTrigger
                              employeeId={row.employee.employeeId}
                              label={row.employee.employeeId}
                              variant="id"
                              language={settings.language}
                              onOpenProfile={onOpenEmployeeProfile}
                            />
                            <span className="font-semibold text-slate-900 text-sm truncate">
                              {row.employee.name}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 truncate">
                            {row.employee.designation} · {row.employee.department}
                            {tenureMonths !== null && tenureMonths !== undefined && (
                              <span className="text-slate-400">
                                {' '}
                                ({tenureMonths} {isEn ? 'mos' : 'মাস'})
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[11px] text-slate-400 font-medium">
                            {isEn ? 'Net Salary' : 'নিট বেতন'}
                          </div>
                          <div className="text-base font-bold text-teal-700 font-mono-num">
                            {formatBDT(row.netSalary, settings.currency)}
                          </div>
                        </div>
                      </div>

                      {/* Salary Basic & Gross */}
                      <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
                        <span>
                          {isEn ? 'Basic: ' : 'মূল বেতন: '}
                          <strong className="font-mono-num text-slate-700">
                            {formatBDT(row.employee.basicSalary, settings.currency)}
                          </strong>
                        </span>
                        <span>
                          {isEn ? 'Gross Salary: ' : 'মোট বেতন (Gross): '}
                          <strong className="font-mono-num text-slate-700">
                            {formatBDT(row.grossSalary, settings.currency)}
                          </strong>
                        </span>
                      </div>

                      {/* Bonus Breakdown Grid (6 items) */}
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-2 text-center">
                          <div className="text-[11px] text-slate-500 font-medium truncate">
                            {isEn ? 'Attendance' : 'হাজিরা বোনাস'}
                          </div>
                          <div className="font-mono-num font-bold text-slate-800 text-xs mt-0.5">
                            {formatBDT(row.attendanceBonus, settings.currency)}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-2 text-center">
                          <div className="text-[11px] text-slate-500 font-medium truncate">
                            {isEn ? 'Festival' : 'উৎসব বোনাস'}
                          </div>
                          <div className="font-mono-num font-bold text-slate-800 text-xs mt-0.5">
                            {formatBDT(row.festivalBonus, settings.currency)}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-2 text-center">
                          <div className="text-[11px] text-slate-500 font-medium truncate">
                            {isEn ? 'Production' : 'প্রোডাকশন'}
                          </div>
                          <div className="font-mono-num font-bold text-slate-800 text-xs mt-0.5">
                            {formatBDT(row.productionBonus, settings.currency)}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-2 text-center">
                          <div className="text-[11px] text-slate-500 font-medium truncate">
                            {isEn ? 'Night Allow.' : 'নাইট ভাতা'}
                          </div>
                          <div className="font-mono-num font-bold text-slate-800 text-xs mt-0.5">
                            {formatBDT(row.nightAllowance, settings.currency)}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-2 text-center">
                          <div className="text-[11px] text-slate-500 font-medium truncate">
                            {isEn ? 'Other Bonus' : 'অন্যান্য বোনাস'}
                          </div>
                          <div className="font-mono-num font-bold text-slate-800 text-xs mt-0.5">
                            {formatBDT(row.otherBonus, settings.currency)}
                          </div>
                        </div>
                        <div className="rounded-lg border border-teal-100 bg-teal-50/70 p-2 text-center">
                          <div className="text-[11px] text-teal-800 font-bold truncate">
                            {isEn ? 'Total Bonus' : 'মোট বোনাস'}
                          </div>
                          <div className="font-mono-num font-bold text-teal-800 text-xs mt-0.5">
                            {formatBDT(row.totalBonus, settings.currency)}
                          </div>
                        </div>
                      </div>

                      {/* Deductions if any */}
                      <div className="flex items-center justify-between rounded-lg border border-rose-100 bg-rose-50/50 px-3 py-2 text-xs">
                        <div className="text-rose-800 font-medium text-[11px] truncate">
                          {isEn ? 'Other Deduction' : 'অন্যান্য কর্তন'}{' '}
                          {row.deductionNote ? `(${row.deductionNote})` : ''}
                        </div>
                        <div className="font-mono-num font-bold text-rose-700 text-xs shrink-0">
                          {row.otherDeduction > 0
                            ? `-${formatBDT(row.otherDeduction, settings.currency)}`
                            : isEn
                              ? `${currSym}0`
                              : `${currSym}0`}
                        </div>
                      </div>

                      {/* Action buttons */}
                      <div className={`grid ${canManage ? 'grid-cols-2' : 'grid-cols-1'} gap-2 pt-1 border-t border-slate-100`}>
                        {canManage && (
                          <button
                            type="button"
                            disabled={monthConfig.isLocked}
                            onClick={() => openEditModal(row)}
                            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-40 transition-colors shadow-2xs"
                          >
                            <Edit2 className="h-3.5 w-3.5 text-teal-700" />
                            <span>{isEn ? 'Edit Bonus' : 'বোনাস সম্পাদনা'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenEmployeeProfile?.(row.employee.employeeId)}
                          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs"
                        >
                          <span>{isEn ? 'View Profile' : 'প্রোফাইল দেখুন'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Desktop Table View */}
            <div ref={tableScrollRef} className={(viewMode === 'card' || viewMode === 'cards') ? 'hidden print:block overflow-x-auto print:overflow-visible' : 'overflow-x-auto lg:overflow-auto lg:max-h-[calc(100dvh-230px)] lg:min-h-[360px] print:max-h-none print:overflow-visible'}>
            <table className="w-full border-separate border-spacing-0 text-left text-xs print-wide-table">
              <thead className="bg-slate-50 text-slate-600 font-semibold">
                <tr>
                  <th className="border-b border-slate-200 bg-slate-50 px-3 py-3 whitespace-nowrap md:sticky md:left-0 lg:sticky lg:top-0 md:border-r md:border-r-slate-200 z-30">
                    {isEn ? 'Employee' : 'শ্রমিক'}
                  </th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">{isEn ? 'Basic / Gross' : 'বেসিক / গ্রস'}</th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">{isEn ? 'Attendance' : 'হাজিরা বোনাস'}</th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">{isEn ? 'Festival' : 'উৎসব বোনাস'}</th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">{isEn ? 'Production' : 'উৎপাদন বোনাস'}</th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">{isEn ? 'Night Allow.' : 'নাইট ভাতা'}</th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">{isEn ? 'Other Bonus' : 'অন্যান্য বোনাস'}</th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-teal-50 px-3 py-3 text-right text-teal-900 whitespace-nowrap">
                    {isEn ? 'Total Bonus' : 'মোট বোনাস'}
                  </th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right text-rose-700 whitespace-nowrap">
                    {isEn ? 'Other Deduction' : 'অন্যান্য কর্তন'}
                  </th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap">{isEn ? 'Net Salary' : 'নিট বেতন'}</th>
                  {canManage && (
                    <th className="md:sticky md:right-0 lg:top-0 z-30 border-b border-l border-slate-200 bg-slate-50 px-3 py-3 text-right whitespace-nowrap no-print">
                      {isEn ? 'Actions' : 'সম্পাদনা'}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {printDisplayRows.map((row) => {
                  const tenureMonths = tenureByEmp.get(row.employee.employeeId);
                  return (
                    <tr key={row.employee.id} className="group bg-white hover:bg-slate-50">
                      <td className="border-b border-slate-100 group-last:border-b-0 bg-white group-hover:bg-slate-50 px-3 py-2.5 md:sticky md:left-0 md:border-r md:border-r-slate-200 z-10">
                        <div>
                          <ClickableWorkerTrigger
                            employeeId={row.employee.employeeId}
                            label={row.employee.employeeId}
                            variant="id"
                            language={settings.language}
                            onOpenProfile={onOpenEmployeeProfile}
                          />
                        </div>
                        <div className="max-w-[160px] truncate">
                          <ClickableWorkerTrigger
                            employeeId={row.employee.employeeId}
                            label={row.employee.name}
                            variant="name"
                            language={settings.language}
                            onOpenProfile={onOpenEmployeeProfile}
                            className="max-w-[160px] truncate block text-slate-600"
                            title={row.employee.name}
                          />
                        </div>
                        {tenureMonths !== null && tenureMonths !== undefined && (
                          <div className="text-[11px] text-slate-400 font-mono-num">
                            {isEn ? `Tenure: ${tenureMonths} mos` : `চাকরিকাল: ${tenureMonths} মাস`}
                          </div>
                        )}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="text-slate-700">
                          {formatBDT(row.employee.basicSalary, settings.currency)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {isEn ? 'Gross ' : 'গ্রস '}
                          {formatBDT(row.grossSalary, settings.currency)}
                        </div>
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                        <div>{formatBDT(row.attendanceBonus, settings.currency)}</div>
                        <div className="font-sans text-[11px] text-slate-400">
                          {row.attendanceBonusSource === 'ineligible'
                            ? isEn
                              ? 'Not Eligible'
                              : 'প্রযোজ্য নয়'
                            : row.attendanceBonusSource === 'absent'
                              ? isEn
                                ? 'Has Absence'
                                : 'অনুপস্থিতি আছে'
                              : row.attendanceBonusSource === 'manual'
                                ? isEn
                                  ? 'Manual'
                                  : 'ম্যানুয়াল'
                                : isEn
                                  ? 'Auto · Full Attendance'
                                  : 'অটো · পূর্ণ হাজিরা'}
                        </div>
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                        {formatBDT(row.festivalBonus, settings.currency)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                        {formatBDT(row.productionBonus, settings.currency)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                        {formatBDT(row.nightAllowance, settings.currency)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                        {formatBDT(row.otherBonus, settings.currency)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right font-bold text-teal-700 bg-teal-50/60 whitespace-nowrap">
                        {formatBDT(row.totalBonus, settings.currency)}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right text-rose-700 whitespace-nowrap">
                        <div>{formatBDT(row.otherDeduction, settings.currency)}</div>
                        {row.deductionNote && (
                          <div className="font-sans text-[11px] text-slate-400 truncate max-w-[130px] ml-auto">
                            {row.deductionNote}
                          </div>
                        )}
                      </td>
                      <td className="border-b border-slate-100 group-last:border-b-0 font-mono-num px-3 py-2.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                        {formatBDT(row.netSalary, settings.currency)}
                      </td>
                      {canManage && (
                        <td className="md:sticky md:right-0 z-10 border-b border-l border-b-slate-100 group-last:border-b-0 border-l-slate-200 bg-white group-hover:bg-slate-50 px-3 py-2.5 text-right whitespace-nowrap no-print">
                          <button
                            type="button"
                            disabled={monthConfig.isLocked}
                            onClick={() => openEditModal(row)}
                            className="inline-flex items-center gap-1 rounded bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Edit2 className="h-3 w-3" />
                            {isEn ? 'Edit' : 'এডিট'}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-slate-50 font-semibold text-slate-900">
                <tr>
                  <td className="border-t-2 border-slate-200 bg-slate-50 px-3 py-2.5 md:sticky md:left-0 md:border-r md:border-r-slate-200 z-10">
                    {isEn ? `Total (${serverTotal} staff)` : `সর্বমোট (${serverTotal} জন)`}
                  </td>
                  <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                    {formatBDT(totals.basicSalary, settings.currency)}
                  </td>
                  <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                    {formatBDT(totals.attendanceBonus, settings.currency)}
                  </td>
                  <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                    {formatBDT(totals.festivalBonus, settings.currency)}
                  </td>
                  <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                    {formatBDT(totals.productionBonus, settings.currency)}
                  </td>
                  <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                    {formatBDT(totals.nightAllowance, settings.currency)}
                  </td>
                  <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                    {formatBDT(totals.otherBonus, settings.currency)}
                  </td>
                  <td className="border-t-2 border-slate-200 font-mono-num px-3 py-2.5 text-right text-teal-800 bg-teal-50 whitespace-nowrap">
                    {formatBDT(totalBonusAll, settings.currency)}
                  </td>
                  <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right text-rose-700 whitespace-nowrap">
                    {formatBDT(totalOtherDedAll, settings.currency)}
                  </td>
                  <td className="border-t-2 border-slate-200 bg-slate-50 font-mono-num px-3 py-2.5 text-right whitespace-nowrap">
                    {formatBDT(totals.netSalary, settings.currency)}
                  </td>
                  {canManage && (
                    <td className="md:sticky md:right-0 z-10 border-t-2 border-l border-t-slate-200 border-l-slate-200 bg-slate-50 px-3 py-2.5 no-print" />
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
            <div className="px-3 pb-3 sm:px-4 print:hidden">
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
                className="mt-0"
              />
            </div>
          </>
        )}
      </div>

      {/* Edit Modal */}
      {editModal.open && editModal.row && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  {isEn ? 'Edit Bonus & Other Deduction' : 'বোনাস ও অন্যান্য কর্তন সম্পাদনা'}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {editModal.row.employee.employeeId} · {editModal.row.employee.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditModal((p) => ({...p, open: false}))}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {modalError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {modalError}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        {isEn ? `1. Attendance Bonus (${currSym})` : `১. হাজিরা বোনাস (${currSym})`}
                      </label>
                      {editModal.row.employee.isAttendanceBonusEligible !== false &&
                        editModal.attendanceBonusOverride.trim() !== '' && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditModal((p) => ({...p, attendanceBonusOverride: ''}))
                            }
                            className="text-[11px] font-medium text-teal-700 hover:underline"
                          >
                            {isEn ? 'Revert to Auto' : 'অটো হিসাবে ফিরে যান'}
                          </button>
                        )}
                    </div>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={editModal.row.employee.isAttendanceBonusEligible === false}
                      value={
                        editModal.row.employee.isAttendanceBonusEligible === false
                          ? '0'
                          : editModal.attendanceBonusOverride
                      }
                      onChange={(e) =>
                        setEditModal((p) => ({...p, attendanceBonusOverride: e.target.value}))
                      }
                      placeholder={
                        editModal.row.employee.isAttendanceBonusEligible === false
                          ? isEn
                            ? `Not Eligible (${currSym}0)`
                            : `প্রযোজ্য নয় (${currSym}0)`
                          : `${isEn ? 'Auto' : 'অটো'} (${
                              editModal.row.effectiveAbsentDays === 0
                                ? (editModal.row.employee.attendanceBonusAmount ??
                                  monthConfig.defaultAttendanceBonus ??
                                  settings.defaultAttendanceBonus)
                                : 0
                            })`
                      }
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-400"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      {editModal.row.employee.isAttendanceBonusEligible === false
                        ? isEn
                          ? 'Attendance bonus is disabled in this employee profile.'
                          : 'এই কর্মীর প্রোফাইলে হাজিরা বোনাস বন্ধ করা আছে।'
                        : editModal.attendanceBonusOverride.trim() !== ''
                          ? isEn
                            ? 'Manual override active (leave blank to use automatic rule).'
                            : 'ম্যানুয়াল ওভাররাইড সক্রিয় (খালি রাখলে অটো নিয়ম কার্যকর হবে)।'
                          : editModal.row.effectiveAbsentDays === 0
                            ? isEn
                              ? 'Auto: Full attendance bonus applies (no absences).'
                              : 'অটো: অনুপস্থিতি না থাকায় পূর্ণ হাজিরা বোনাস যুক্ত হবে।'
                            : isEn
                              ? `Auto: ${currSym}0 due to absence (enter a value to override manually).`
                              : `অটো: অনুপস্থিতি থাকায় হাজিরা বোনাস ${currSym}0 হয়েছে (চাইলে ম্যানুয়াল লিখুন)।`}
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? `2. Festival Bonus (${currSym})` : `২. উৎসব বোনাস (${currSym})`}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editModal.festivalBonus}
                      onChange={(e) => setEditModal((p) => ({...p, festivalBonus: e.target.value}))}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? `3. Production Bonus (${currSym})` : `৩. প্রোডাকশন বোনাস (${currSym})`}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editModal.productionBonus}
                      onChange={(e) =>
                        setEditModal((p) => ({...p, productionBonus: e.target.value}))
                      }
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? `4. Night Allowance (${currSym})` : `৪. নাইট ভাতা (${currSym})`}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editModal.nightAllowance}
                      onChange={(e) => setEditModal((p) => ({...p, nightAllowance: e.target.value}))}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? `5. Other Bonus (${currSym})` : `৫. অন্যান্য বোনাস (${currSym})`}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editModal.otherBonus}
                      onChange={(e) => setEditModal((p) => ({...p, otherBonus: e.target.value}))}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-rose-700">
                      {isEn ? `Other Deduction / Advance (${currSym})` : `অন্যান্য / অগ্রিম কর্তন (${currSym})`}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editModal.otherDeduction}
                      onChange={(e) => setEditModal((p) => ({...p, otherDeduction: e.target.value}))}
                      className="font-mono-num mt-1 w-full rounded-lg border border-rose-200 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Deduction Reason / Note (Optional)' : 'কর্তনের কারণ / নোট (ঐচ্ছিক)'}
                  </label>
                  <input
                    type="text"
                    value={editModal.deductionNote}
                    onChange={(e) => setEditModal((p) => ({...p, deductionNote: e.target.value}))}
                    placeholder={
                      isEn ? 'e.g., Advance Adjustment / Loan Installment' : 'যেমন: অ্যাডভান্স সমন্বয় / লোন কিস্তি'
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 border-t border-slate-200 bg-white px-4 py-3.5 sm:flex sm:items-center sm:justify-end sm:gap-3 sm:px-5">
                <button
                  type="button"
                  onClick={() => setEditModal((p) => ({...p, open: false}))}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
                >
                  {saving ? (isEn ? 'Saving...' : 'সংরক্ষণ হচ্ছে...') : isEn ? 'Save Changes' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <BonusImportModal
        open={importModalOpen}
        settings={settings}
        monthConfig={monthConfig}
        salaryRows={importDataset?.salaryRows ?? serverRows}
        filteredRows={importDataset?.filteredRows ?? serverRows}
        adjustments={importDataset?.adjustments ?? serverAdjustments}
        onClose={() => setImportModalOpen(false)}
        onSuccess={async ({updatedCount, skippedCount}) => {
          await onRefresh();
          setSuccessMsg(
            isEn
              ? skippedCount > 0
                ? `Excel/CSV import complete: ${updatedCount} employee bonus/allowance records saved and ${skippedCount} unchanged.`
                : `Successfully imported bonuses, allowances & deductions for ${updatedCount} employee(s) from Excel/CSV.`
              : skippedCount > 0
                ? `Excel/CSV ইমপোর্ট সম্পন্ন: ${updatedCount} জন কর্মীর বোনাস-ভাতা সংরক্ষিত ও ${skippedCount} জন বিদ্যমান কর্মী অপরিবর্তিত রাখা হয়েছে।`
                : `Excel/CSV থেকে ${updatedCount} জন কর্মীর বোনাস, ভাতা ও কর্তন সফলভাবে ইমপোর্ট করা হয়েছে।`
          );
        }}
      />

      <ConfirmDialog
        open={resetConfirmMode !== null}
        title={
          resetConfirmMode === 'auto_att'
            ? isEn
              ? 'Revert Attendance Bonus to Auto Rule?'
              : 'হাজিরা বোনাস অটো নিয়মে ফিরিয়ে আনতে চান?'
            : isEn
              ? `Reset ${fieldLabels[bulkField]} to ${currSym}0?`
              : `${fieldLabels[bulkField]} রিসেট (${currSym}0) করতে চান?`
        }
        message={
          resetConfirmMode === 'auto_att'
            ? isEn
              ? `This will clear manual attendance bonus overrides for ${serverTotal} filtered employee(s) and restore automatic full-attendance rules.`
              : `এটি ফিল্টার করা ${serverTotal} জন কর্মীর ম্যানুয়াল হাজিরা বোনাস ওভাররাইড মুছে ফেলবে এবং পূর্ণ-হাজিরার স্বয়ংক্রিয় নিয়ম চালু করবে।`
            : isEn
              ? `This will reset ${fieldLabels[bulkField]} to ${currSym}0 for ${serverTotal} filtered employee(s).`
              : `এটি ফিল্টার করা ${serverTotal} জন কর্মীর ${fieldLabels[bulkField]} এর মান শূন্য (${currSym}0) করে দেবে।`
        }
        confirmLabel={
          resetConfirmMode === 'auto_att'
            ? isEn
              ? 'Yes, Revert to Auto'
              : 'হ্যাঁ, অটো করুন'
            : isEn
              ? 'Yes, Reset'
              : 'হ্যাঁ, রিসেট করুন'
        }
        danger={resetConfirmMode === 'zero'}
        loading={saving}
        language={settings.language}
        onConfirm={handleConfirmReset}
        onCancel={() => setResetConfirmMode(null)}
      />
    </div>
  );
}
