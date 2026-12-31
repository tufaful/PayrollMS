import {
  AlertCircle,
  Calendar,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ClipboardList,
  Clock,
  Download,
  FileSpreadsheet,
  Lock,
  Moon,
  MoreVertical,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {usePagination} from '../hooks/usePagination';
import TablePagination from './TablePagination';
import {useToast} from './ToastProvider';
import {apiFetch} from '../utils/authClient';
import {
  ATTENDANCE_STATUS_INFO,
  BENGALI_MONTHS,
  BENGALI_WEEKDAYS,
  BENGALI_WEEKDAYS_SHORT,
  ENGLISH_MONTHS,
  ENGLISH_WEEKDAYS,
  ENGLISH_WEEKDAYS_SHORT,
  formatHours,
  formatLateMinutes,
  formatMonthLabel,
  formatShiftTime12h,
  formatTimeDisplay12h,
  formatWorkedMinutes,
  SHIFT_COLOR_STYLES,
} from '../shared/formatters';
import {
  calculateAttendanceTimeMetrics,
  getMonthCalendarStats,
  normalizeStaffCategory,
  resolveEmployeeDayRoster,
  resolveShiftDefaultTimes,
  round2,
  type AppSettings,
  type AttendanceRangeEmployeeRow,
  type AttendanceRecord,
  type AttendanceReportDailyCell,
  type AttendanceReportDateColumn,
  type AttendanceReportResponse,
  type AttendanceStatus,
  type CalculatedSalaryRow,
  type Employee,
  type EmployeeModuleDeepLink,
  type LeaveRequest,
  type LeaveTypeDefinition,
  type MonthConfig,
  type RosterEntry,
  type ShiftDefinition,
  type StaffCategory,
} from '../shared/payrollEngine';
import {
  exportMultiSheetExcel,
  exportToCSV,
  triggerPrintPdf,
  type MultiSheetExcelInput,
} from '../utils/exportUtils';
import AttendanceImportModal from './AttendanceImportModal';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import ConfirmDialog from './ConfirmDialog';
import DailyInOutSheet from './DailyInOutSheet';
import PunchImportModal from './PunchImportModal';
import RosterPanel from './RosterPanel';
import WorkerAttendanceListView from './WorkerAttendanceListView';

interface AttendanceViewProps {
  settings: AppSettings;
  employees: Employee[];
  monthConfig: MonthConfig;
  attendance: AttendanceRecord[];
  salaryRows: CalculatedSalaryRow[];
  shifts: ShiftDefinition[];
  rosterEntries: RosterEntry[];
  leaveRequests?: LeaveRequest[];
  leaveTypes?: LeaveTypeDefinition[];
  canManage?: boolean;
  deepLink?: EmployeeModuleDeepLink | null;
  onRefresh: () => Promise<void>;
  onNavigateToSettings?: (tab: 'shifts') => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
  onOpenLeaves?: () => void;
  onOpenRoster?: () => void;
}

type ClickMode = 'MODAL' | AttendanceStatus;
type AttendanceSubTab = 'attendance' | 'time-sheet' | 'roster' | 'list';
type AttendanceConditionFilter =
  | 'ALL'
  | 'FULL_ATTENDANCE'
  | 'HAS_ABSENCE'
  | 'HAS_LATE'
  | 'HAS_OT'
  | 'HAS_COMP_OFF'
  | 'MISSING_TIME';

export default function AttendanceView({
  settings,
  employees,
  monthConfig,
  attendance,
  salaryRows,
  shifts,
  rosterEntries,
  leaveRequests = [],
  leaveTypes = [],
  canManage = true,
  deepLink = null,
  onRefresh,
  onNavigateToSettings,
  onOpenEmployeeProfile,
  onOpenLeaves,
  onOpenRoster,
}: AttendanceViewProps) {
  const isEn = settings.language === 'en';
  const [activeSubTab, setActiveSubTab] = useState<AttendanceSubTab>('attendance');
  const [search, setSearch] = useState('');

  const leaveTypeMetaMap = useMemo(() => {
    const map = new Map<string, {en: string; bn: string; short: string}>([
      ['annual', {en: 'Annual Leave', bn: 'বার্ষিক ছুটি', short: 'AL'}],
      ['casual', {en: 'Casual Leave', bn: 'নৈমিত্তিক ছুটি', short: 'CL'}],
      ['sick', {en: 'Sick Leave', bn: 'অসুস্থতার ছুটি', short: 'SL'}],
      ['maternity', {en: 'Maternity Leave', bn: 'মাতৃত্বকালীন ছুটি', short: 'ML'}],
      ['paternity', {en: 'Paternity Leave', bn: 'পিতৃত্বকালীন ছুটি', short: 'PL'}],
      ['comp_off', {en: 'Compensatory Off', bn: 'বদলি ছুটি', short: 'CO'}],
      ['unpaid', {en: 'Unpaid Leave', bn: 'বিনাবেতনে ছুটি', short: 'UL'}],
    ]);
    for (const lt of leaveTypes) {
      map.set(lt.code, {
        en: lt.nameEn || lt.code,
        bn: lt.nameBn || lt.nameEn || lt.code,
        short: lt.code === 'comp_off' ? 'CO' : lt.code.slice(0, 2).toUpperCase(),
      });
    }
    return map;
  }, [leaveTypes]);

  const approvedLeaveByEmpDate = useMemo(() => {
    const map = new Map<string, LeaveRequest>();
    for (const req of leaveRequests) {
      if (req.status !== 'approved' || !req.startDate || !req.endDate) continue;
      const start = new Date(`${req.startDate}T00:00:00Z`);
      const end = new Date(`${req.endDate}T00:00:00Z`);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
      // Guard against runaway ranges
      const maxDays = 120;
      let count = 0;
      for (let d = new Date(start); d <= end && count < maxDays; d.setUTCDate(d.getUTCDate() + 1), count++) {
        const ymd = d.toISOString().slice(0, 10);
        map.set(`${req.employeeId}|${ymd}`, req);
      }
    }
    return map;
  }, [leaveRequests]);

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'attendance') return;
    const validSubTabs: AttendanceSubTab[] = ['attendance', 'time-sheet', 'roster', 'list'];
    if (deepLink.subTab && validSubTabs.includes(deepLink.subTab as AttendanceSubTab)) {
      setActiveSubTab(deepLink.subTab as AttendanceSubTab);
    } else {
      setActiveSubTab('attendance');
    }
    if (deepLink.employeeId) {
      setSearch(deepLink.employeeId);
    }
  }, [deepLink]);
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [shiftFilter, setShiftFilter] = useState('ALL');
  const [sectionFilter, setSectionFilter] = useState('ALL');
  const [designationFilter, setDesignationFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | StaffCategory>('ALL');
  const [attendanceFilter, setAttendanceFilter] = useState<AttendanceConditionFilter>('ALL');
  const [clickMode, setClickMode] = useState<ClickMode>('MODAL');
  const [bulkDay, setBulkDay] = useState(1);
  const [bulkStatus, setBulkStatus] = useState<AttendanceStatus>('P');
  const [bulkCompOffDays, setBulkCompOffDays] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [cellModalError, setCellModalError] = useState('');
  const [syncMsg, setSyncMsg] = useState('');
  const [punchImportOpen, setPunchImportOpen] = useState(false);
  const [attendanceImportOpen, setAttendanceImportOpen] = useState(false);
  const [clearFutureConfirmOpen, setClearFutureConfirmOpen] = useState(false);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const importMenuRef = useRef<HTMLDivElement>(null);
  const moreActionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!importMenuOpen && !moreActionsOpen) return;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (importMenuOpen && importMenuRef.current && !importMenuRef.current.contains(target)) {
        setImportMenuOpen(false);
      }
      if (moreActionsOpen && moreActionsRef.current && !moreActionsRef.current.contains(target)) {
        setMoreActionsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [importMenuOpen, moreActionsOpen]);

  const toast = useToast();
  useEffect(() => {
    if (syncMsg) toast.success(syncMsg);
  }, [syncMsg, toast]);

  useEffect(() => {
    if (errorMsg) toast.error(errorMsg);
  }, [errorMsg, toast]);

  const today = useMemo(() => new Date(), []);
  const isCurrentOrFutureMonth =
    monthConfig.year > today.getFullYear() ||
    (monthConfig.year === today.getFullYear() && monthConfig.month >= today.getMonth() + 1);

  const formatYmdLocalized = useCallback(
    (ymd: string) => {
      const parts = ymd.split('-').map(Number);
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return ymd;
      const [y, m, d] = parts;
      const monthName = (isEn ? ENGLISH_MONTHS : BENGALI_MONTHS)[m - 1] || String(m);
      return `${d} ${monthName} ${y}`;
    },
    [isEn]
  );

  const getColWeekday = useCallback(
    (col: AttendanceReportDateColumn) => {
      if (!isEn) return col.weekdayBn;
      const dow = new Date(col.year, col.month - 1, col.day).getDay();
      return ENGLISH_WEEKDAYS[dow] || col.weekdayBn;
    },
    [isEn]
  );

  const getColWeekdayShort = useCallback(
    (col: AttendanceReportDateColumn) => {
      if (!isEn) return col.weekdayShortBn;
      const dow = new Date(col.year, col.month - 1, col.day).getDay();
      return ENGLISH_WEEKDAYS_SHORT[dow] || col.weekdayShortBn;
    },
    [isEn]
  );

  const calStats = getMonthCalendarStats(
    monthConfig.year,
    monthConfig.month,
    monthConfig.weeklyHolidays,
    monthConfig.payableDaysMode,
    monthConfig.customPayableDays
  );

  const defaultMonthStartYmd = `${monthConfig.year}-${String(monthConfig.month).padStart(2, '0')}-01`;
  const defaultMonthEndYmd = `${monthConfig.year}-${String(monthConfig.month).padStart(2, '0')}-${String(
    calStats.totalCalendarDays
  ).padStart(2, '0')}`;

  // Cross-month custom date range filter state
  const [rangeStartDate, setRangeStartDate] = useState<string>(defaultMonthStartYmd);
  const [rangeEndDate, setRangeEndDate] = useState<string>(defaultMonthEndYmd);
  const [appliedRange, setAppliedRange] = useState<{startDate: string; endDate: string} | null>(null);
  const [rangeReport, setRangeReport] = useState<AttendanceReportResponse | null>(null);
  const [rangeLoading, setRangeLoading] = useState(false);
  const [compactMatrix, setCompactMatrix] = useState<boolean>(() => {
    try {
      return localStorage.getItem('payroll_attendance_compact_v1') === '1';
    } catch {
      return false;
    }
  });

  const handleSetCompactMatrix = (next: boolean) => {
    setCompactMatrix(next);
    try {
      localStorage.setItem('payroll_attendance_compact_v1', next ? '1' : '0');
    } catch {}
  };

  useEffect(() => {
    if (!appliedRange) {
      setRangeStartDate(defaultMonthStartYmd);
      setRangeEndDate(defaultMonthEndYmd);
    }
  }, [defaultMonthStartYmd, defaultMonthEndYmd, appliedRange]);

  const fetchRangeReport = useCallback(async (startDate: string, endDate: string) => {
    setRangeLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams({
        mode: 'custom',
        startDate,
        endDate,
        includeDaily: '1',
      });
      const res = await apiFetch(`/api/reports/attendance?${params.toString()}`);
      const data = (await res.json()) as AttendanceReportResponse & {error?: string};
      if (!res.ok) {
        setErrorMsg(
          data.error ||
            (isEn ? 'Failed to load attendance for the date range.' : 'তারিখ-রেঞ্জ অনুযায়ী হাজিরা লোড করা যায়নি।')
        );
        return false;
      }
      setRangeReport(data);
      setAppliedRange({startDate, endDate});
      return true;
    } catch {
      setErrorMsg(
        isEn
          ? 'Failed to load date-range attendance from server.'
          : 'সার্ভার থেকে তারিখ-রেঞ্জ হাজিরা লোড করতে সমস্যা হয়েছে।'
      );
      return false;
    } finally {
      setRangeLoading(false);
    }
  }, [isEn]);

  // Modal state for editing single cell (Status + IN/OUT Time + Daily Regular/Holiday OT)
  const [cellModal, setCellModal] = useState<{
    open: boolean;
    employee: Employee | null;
    day: number;
    targetDate: string;
    targetMonthKey: string;
    targetDateLabel: string;
    status: AttendanceStatus;
    inTime: string;
    outTime: string;
    regularOtHours: string;
    holidayOtHours: string;
    compOffDays: number;
    manualOt: boolean;
  }>({
    open: false,
    employee: null,
    day: 1,
    targetDate: '',
    targetMonthKey: monthConfig.monthKey,
    targetDateLabel: '',
    status: 'P',
    inTime: '',
    outTime: '',
    regularOtHours: '0',
    holidayOtHours: '0',
    compOffDays: 0,
    manualOt: false,
  });

  useEscapeKey(cellModal.open && !saving, () => setCellModal((prev) => ({...prev, open: false})));

  const days = useMemo(
    () => Array.from({length: calStats.totalCalendarDays}, (_, i) => i + 1),
    [calStats.totalCalendarDays]
  );

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'Active'),
    [employees]
  );

  const departments = useMemo(() => {
    const s = new Set<string>();
    activeEmployees.forEach((e) => {
      if (e.department.trim()) s.add(e.department.trim());
    });
    return Array.from(s);
  }, [activeEmployees]);

  const sections = useMemo(() => {
    const s = new Set<string>();
    activeEmployees.forEach((e) => {
      if (e.section && e.section.trim()) s.add(e.section.trim());
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [activeEmployees]);

  const designations = useMemo(() => {
    const s = new Set<string>();
    activeEmployees.forEach((e) => {
      if (e.designation && e.designation.trim()) s.add(e.designation.trim());
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [activeEmployees]);

  const attendanceMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const rec of attendance) {
      map.set(`${rec.employeeId}__${rec.day}`, rec);
    }
    return map;
  }, [attendance]);

  const summaryMap = useMemo(() => {
    const map = new Map<string, CalculatedSalaryRow>();
    for (const row of salaryRows) {
      map.set(row.employee.employeeId, row);
    }
    return map;
  }, [salaryRows]);

  const shiftById = useMemo(() => {
    const map = new Map<number, ShiftDefinition>();
    for (const s of shifts) map.set(s.id, s);
    return map;
  }, [shifts]);

  const rosterMap = useMemo(() => {
    const map = new Map<string, RosterEntry>();
    for (const r of rosterEntries) {
      map.set(`${r.employeeId}__${r.day}`, r);
    }
    return map;
  }, [rosterEntries]);

  const employeeRosterShiftIds = useMemo(() => {
    const map = new Map<string, Set<number>>();
    for (const r of rosterEntries) {
      if (!r.isWeeklyOff && r.shiftId != null) {
        let set = map.get(r.employeeId);
        if (!set) {
          set = new Set<number>();
          map.set(r.employeeId, set);
        }
        set.add(r.shiftId);
      }
    }
    return map;
  }, [rosterEntries]);

  const isRangeMode = Boolean(appliedRange && rangeReport?.dates && rangeReport.dailyCells);

  const lockedMonthSet = useMemo(
    () => new Set(rangeReport?.lockedMonthKeys || []),
    [rangeReport]
  );

  const rangeDailyMap = useMemo(() => {
    const map = new Map<string, AttendanceReportDailyCell>();
    if (rangeReport?.dailyCells) {
      for (const c of rangeReport.dailyCells) {
        map.set(`${c.employeeId}__${c.date}`, c);
      }
    }
    return map;
  }, [rangeReport]);

  const rangeSummaryMap = useMemo(() => {
    const map = new Map<string, AttendanceRangeEmployeeRow>();
    if (rangeReport?.rangeRows) {
      for (const r of rangeReport.rangeRows) {
        map.set(r.employeeId, r);
      }
    }
    return map;
  }, [rangeReport]);

  const todayYmd = useMemo(
    () =>
      `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
        today.getDate()
      ).padStart(2, '0')}`,
    [today]
  );

  const activeColumns = useMemo<AttendanceReportDateColumn[]>(() => {
    if (isRangeMode && rangeReport?.dates) {
      return rangeReport.dates;
    }
    return days.map((d) => {
      const dateObj = new Date(monthConfig.year, monthConfig.month - 1, d);
      const dow = dateObj.getDay();
      const ymd = `${monthConfig.year}-${String(monthConfig.month).padStart(2, '0')}-${String(
        d
      ).padStart(2, '0')}`;
      return {
        date: ymd,
        year: monthConfig.year,
        month: monthConfig.month,
        day: d,
        monthKey: monthConfig.monthKey,
        weekdayBn: BENGALI_WEEKDAYS[dow],
        weekdayShortBn: BENGALI_WEEKDAYS_SHORT[dow],
        isWeeklyHoliday: monthConfig.weeklyHolidays.includes(dow),
        isFuture: ymd > todayYmd,
      };
    });
  }, [
    isRangeMode,
    rangeReport,
    days,
    monthConfig.year,
    monthConfig.month,
    monthConfig.monthKey,
    monthConfig.weeklyHolidays,
    todayYmd,
  ]);

  const resolveDayRosterForEmp = useCallback(
    (emp: Employee | undefined, day: number) => {
      return resolveEmployeeDayRoster({
        year: monthConfig.year,
        month: monthConfig.month,
        day,
        employee: emp || {employeeId: '', defaultShiftId: null, defaultOffDays: []},
        monthWeeklyHolidays: monthConfig.weeklyHolidays,
        rosterEntry: emp ? rosterMap.get(`${emp.employeeId}__${day}`) : undefined,
        shiftById,
      });
    },
    [monthConfig.year, monthConfig.month, monthConfig.weeklyHolidays, rosterMap, shiftById]
  );

  const getUnifiedCell = useCallback(
    (emp: Employee, col: AttendanceReportDateColumn): AttendanceReportDailyCell => {
      if (isRangeMode) {
        const hit = rangeDailyMap.get(`${emp.employeeId}__${col.date}`);
        if (hit) return hit;
      }
      const existing = attendanceMap.get(`${emp.employeeId}__${col.day}`);
      const resolved = resolveDayRosterForEmp(emp, col.day);
      const hasRecord = Boolean(existing);
      const isPendingFuture = col.isFuture && !hasRecord && !resolved.isWeeklyOff;
      const status: AttendanceStatus = existing
        ? existing.status
        : resolved.isWeeklyOff
          ? 'W'
          : 'P';
      const recLate =
        existing && (status === 'P' || status === 'H')
          ? Math.max(0, Math.round(Number(existing.lateMinutes) || 0))
          : 0;
      return {
        employeeId: emp.employeeId,
        date: col.date,
        monthKey: col.monthKey,
        day: col.day,
        status,
        hasRecord,
        isPendingFuture,
        isWeeklyOff: resolved.isWeeklyOff,
        shiftCode: resolved.isWeeklyOff ? 'OFF' : resolved.shift?.code || '',
        shiftName: resolved.isWeeklyOff
          ? isEn
            ? 'Weekly Off'
            : 'সাপ্তাহিক ছুটি'
          : resolved.shift?.name || (isEn ? 'Unassigned Shift' : 'শিফট অনির্ধারিত'),
        isNightShift: !resolved.isWeeklyOff && Boolean(resolved.shift?.isNightShift),
        inTime: status === 'A' ? '' : existing?.inTime || '',
        outTime: status === 'A' ? '' : existing?.outTime || '',
        lateMinutes: recLate,
        regularOtHours: existing ? round2(Number(existing.regularOtHours) || 0) : 0,
        holidayOtHours: existing ? round2(Number(existing.holidayOtHours) || 0) : 0,
        compOffDays: existing ? Number(existing.compOffDays) || 0 : 0,
      };
    },
    [isEn, isRangeMode, rangeDailyMap, attendanceMap, resolveDayRosterForEmp]
  );

  const activeSummaryMap = useMemo(() => {
    const map = new Map<
      string,
      {
        presentDays: number;
        absentDays: number;
        halfDays: number;
        weeklyHolidayDays: number;
        paidLeaveDays: number;
        publicHolidayDays: number;
        nightShiftDays: number;
        effectivePresentDays: number;
        regularOtHours: number;
        holidayOtHours: number;
        totalOtHours: number;
        lateDays: number;
        totalLateMinutes: number;
      }
    >();

    if (isRangeMode) {
      for (const emp of activeEmployees) {
        const r = rangeSummaryMap.get(emp.employeeId);
        if (r) {
          map.set(emp.employeeId, {
            presentDays: r.presentDays,
            absentDays: r.absentDays,
            halfDays: r.halfDays,
            weeklyHolidayDays: r.weeklyHolidayDays,
            paidLeaveDays: r.paidLeaveDays,
            publicHolidayDays: r.publicHolidayDays,
            nightShiftDays: r.nightShiftDays,
            effectivePresentDays: r.effectivePresentDays,
            regularOtHours: r.regularOtHours,
            holidayOtHours: r.holidayOtHours,
            totalOtHours: r.totalOtHours,
            lateDays: r.lateDays,
            totalLateMinutes: r.totalLateMinutes,
          });
        }
      }
      return map;
    }

    const attByEmp = new Map<string, AttendanceRecord[]>();
    for (const rec of attendance) {
      const list = attByEmp.get(rec.employeeId);
      if (list) list.push(rec);
      else attByEmp.set(rec.employeeId, [rec]);
    }

    for (const emp of activeEmployees) {
      const sum = summaryMap.get(emp.employeeId);
      const recs = attByEmp.get(emp.employeeId) || [];
      let regOt = 0;
      let holOt = 0;
      let lateDays = 0;
      let totalLateMin = 0;
      for (const rec of recs) {
        regOt += Number(rec.regularOtHours) || 0;
        holOt += Number(rec.holidayOtHours) || 0;
        if ((rec.status === 'P' || rec.status === 'H') && (rec.lateMinutes || 0) > 0) {
          lateDays += 1;
          totalLateMin += Math.round(Number(rec.lateMinutes) || 0);
        }
      }
      const regR = round2(regOt);
      const holR = round2(holOt);
      map.set(emp.employeeId, {
        presentDays: sum?.presentDays ?? 0,
        absentDays: sum?.absentDays ?? 0,
        halfDays: sum?.halfDays ?? 0,
        weeklyHolidayDays: sum?.weeklyHolidayDays ?? 0,
        paidLeaveDays: sum?.paidLeaveDays ?? 0,
        publicHolidayDays: sum?.publicHolidayDays ?? 0,
        nightShiftDays: sum?.rosterNightShifts ?? 0,
        effectivePresentDays: sum?.effectivePresentDays ?? 0,
        regularOtHours: regR,
        holidayOtHours: holR,
        totalOtHours: round2(regR + holR),
        lateDays,
        totalLateMinutes: totalLateMin,
      });
    }
    return map;
  }, [isRangeMode, activeEmployees, rangeSummaryMap, summaryMap, attendance]);

  const activeFlagsMap = useMemo(() => {
    const map = new Map<string, {hasLate: boolean; hasMissingTime: boolean; hasCompOff: boolean}>();
    for (const emp of activeEmployees) {
      let hasLate = false;
      let hasMissingTime = false;
      let hasCompOff = false;
      for (const col of activeColumns) {
        const cell = getUnifiedCell(emp, col);
        if (cell.isPendingFuture) continue;
        if ((cell.status === 'P' || cell.status === 'H') && cell.lateMinutes > 0) {
          hasLate = true;
        }
        if ((cell.status === 'P' || cell.status === 'H') && (!cell.inTime || !cell.outTime)) {
          hasMissingTime = true;
        }
        if ((cell.status === 'W' || cell.status === 'G') && (Number(cell.compOffDays) || 0) > 0) {
          hasCompOff = true;
        }
        if (hasLate && hasMissingTime && hasCompOff) break;
      }
      map.set(emp.employeeId, {hasLate, hasMissingTime, hasCompOff});
    }
    return map;
  }, [activeEmployees, activeColumns, getUnifiedCell]);

  const extraFiltersCount =
    (appliedRange ? 1 : 0) +
    (shiftFilter !== 'ALL' ? 1 : 0) +
    (sectionFilter !== 'ALL' ? 1 : 0) +
    (designationFilter !== 'ALL' ? 1 : 0) +
    (categoryFilter !== 'ALL' ? 1 : 0) +
    (attendanceFilter !== 'ALL' ? 1 : 0);

  const hasActiveFilters = Boolean(
    search.trim() || deptFilter !== 'ALL' || extraFiltersCount > 0
  );

  const resetAllFilters = () => {
    setSearch('');
    setDeptFilter('ALL');
    setShiftFilter('ALL');
    setSectionFilter('ALL');
    setDesignationFilter('ALL');
    setCategoryFilter('ALL');
    setAttendanceFilter('ALL');
    setAppliedRange(null);
    setRangeReport(null);
    setRangeStartDate(defaultMonthStartYmd);
    setRangeEndDate(defaultMonthEndYmd);
    setErrorMsg('');
  };

  const handleApplyDateRange = async () => {
    setErrorMsg('');
    if (!rangeStartDate || !rangeEndDate) {
      setErrorMsg(
        isEn
          ? 'Please select both start and end dates.'
          : 'অনুগ্রহ করে শুরুর এবং শেষের উভয় তারিখ নির্বাচন করুন।'
      );
      return;
    }
    if (rangeStartDate > rangeEndDate) {
      setErrorMsg(
        isEn
          ? 'Start date cannot be later than end date.'
          : 'শুরুর তারিখ শেষের তারিখের চেয়ে বড় হতে পারবে না।'
      );
      return;
    }
    await fetchRangeReport(rangeStartDate, rangeEndDate);
  };

  const handleResetDateRange = () => {
    setAppliedRange(null);
    setRangeReport(null);
    setRangeStartDate(defaultMonthStartYmd);
    setRangeEndDate(defaultMonthEndYmd);
    setErrorMsg('');
  };

  const visibleEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeEmployees.filter((e) => {
      if (deptFilter !== 'ALL' && e.department.trim() !== deptFilter) return false;
      if (sectionFilter !== 'ALL' && e.section.trim() !== sectionFilter) return false;
      if (designationFilter !== 'ALL' && e.designation.trim() !== designationFilter) return false;
      if (categoryFilter !== 'ALL' && normalizeStaffCategory(e.staffCategory) !== categoryFilter) {
        return false;
      }
      if (shiftFilter === 'UNASSIGNED') {
        const hasRoster = (employeeRosterShiftIds.get(e.employeeId)?.size || 0) > 0;
        if (e.defaultShiftId != null || hasRoster) return false;
      } else if (shiftFilter !== 'ALL') {
        const sid = Number(shiftFilter);
        const matchesDefault = e.defaultShiftId === sid;
        const matchesRoster = employeeRosterShiftIds.get(e.employeeId)?.has(sid) || false;
        if (!matchesDefault && !matchesRoster) return false;
      }
      if (attendanceFilter !== 'ALL') {
        const sum = activeSummaryMap.get(e.employeeId);
        const flags = activeFlagsMap.get(e.employeeId);
        if (attendanceFilter === 'FULL_ATTENDANCE') {
          if ((sum?.absentDays ?? 0) > 0 || (sum?.halfDays ?? 0) > 0) return false;
        } else if (attendanceFilter === 'HAS_ABSENCE') {
          if ((sum?.absentDays ?? 0) === 0 && (sum?.halfDays ?? 0) === 0) return false;
        } else if (attendanceFilter === 'HAS_LATE') {
          if (!flags?.hasLate) return false;
        } else if (attendanceFilter === 'HAS_OT') {
          if ((sum?.totalOtHours ?? 0) <= 0) {
            return false;
          }
        } else if (attendanceFilter === 'HAS_COMP_OFF') {
          if (!flags?.hasCompOff) return false;
        } else if (attendanceFilter === 'MISSING_TIME') {
          if (!flags?.hasMissingTime) return false;
        }
      }
      if (!q) return true;
      return (
        e.employeeId.toLowerCase().includes(q) ||
        (e.punchCardId || '').toLowerCase().includes(q) ||
        e.name.toLowerCase().includes(q) ||
        e.section.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q)
      );
    });
  }, [
    activeEmployees,
    search,
    deptFilter,
    sectionFilter,
    designationFilter,
    categoryFilter,
    shiftFilter,
    attendanceFilter,
    employeeRosterShiftIds,
    activeSummaryMap,
    activeFlagsMap,
  ]);

  const tableScrollRef = useRef<HTMLDivElement>(null);
  const attResetKey = `${monthConfig.monthKey}|${appliedRange?.startDate || ''}|${appliedRange?.endDate || ''}|${search}|${deptFilter}|${sectionFilter}|${designationFilter}|${categoryFilter}|${shiftFilter}|${attendanceFilter}`;
  const attPagination = usePagination(visibleEmployees, {
    resetKey: attResetKey,
    scrollContainerRef: tableScrollRef,
  });

  const buildDetailedExportDataset = useCallback(() => {
    const fileSlug = appliedRange
      ? `${appliedRange.startDate}_to_${appliedRange.endDate}`
      : monthConfig.monthKey;

    const matrixHeaders: string[] = isEn
      ? [
          'Employee ID',
          'Punch Card',
          'Name',
          'Department',
          'Designation',
          'Line/Section',
          ...activeColumns.map((col) =>
            isRangeMode
              ? `${col.date} (${getColWeekdayShort(col)})`
              : `${String(col.day).padStart(2, '0')} (${getColWeekdayShort(col)})`
          ),
          'Present (P)',
          'Absent (A)',
          'Half Day (H)',
          'Weekly Off (W)',
          'Paid Leave (L)',
          'Public Holiday (G)',
          'Effective Days',
          'Night Shifts',
          'Late Days',
          'Total Late (min)',
          'Regular OT (hrs)',
          'Holiday OT (hrs)',
          'Total OT (hrs)',
        ]
      : [
          'কর্মী আইডি',
          'পাঞ্চ কার্ড',
          'নাম',
          'ডিপার্টমেন্ট',
          'পদবি',
          'লাইন/সেকশন',
          ...activeColumns.map((col) =>
            isRangeMode
              ? `${col.date} (${col.weekdayShortBn})`
              : `${String(col.day).padStart(2, '0')} (${col.weekdayShortBn})`
          ),
          'উপস্থিত (P)',
          'অনুপস্থিত (A)',
          'অর্ধদিবস (H)',
          'সাপ্তাহিক ছুটি (W)',
          'সবেতন ছুটি (L)',
          'সরকারি ছুটি (G)',
          'কার্যকর দিন',
          'নাইট শিফট',
          'বিলম্ব দিন',
          'মোট বিলম্ব (মি.)',
          'নিয়মিত OT (ঘ.)',
          'ছুটির OT (ঘ.)',
          'মোট OT (ঘ.)',
        ];

    const matrixRows: (string | number)[][] = visibleEmployees.map((emp) => {
      const sum = activeSummaryMap.get(emp.employeeId);
      const dayCells = activeColumns.map((col) => {
        const c = getUnifiedCell(emp, col);
        if (c.isPendingFuture) return '--';
        const parts: string[] = [c.status];
        if (c.inTime || c.outTime) {
          parts.push(`${c.inTime || '--:--'}-${c.outTime || '--:--'}`);
        }
        const totOt = round2(c.regularOtHours + c.holidayOtHours);
        if (totOt > 0) {
          parts.push(`OT:${formatHours(totOt)}`);
        }
        if (c.lateMinutes > 0) {
          parts.push(`L:${c.lateMinutes}m`);
        }
        return parts.length > 1 ? `${parts[0]} (${parts.slice(1).join(' | ')})` : parts[0];
      });

      return [
        emp.employeeId,
        emp.punchCardId || '',
        emp.name,
        emp.department,
        emp.designation,
        emp.section || '',
        ...dayCells,
        sum?.presentDays ?? 0,
        sum?.absentDays ?? 0,
        sum?.halfDays ?? 0,
        sum?.weeklyHolidayDays ?? 0,
        sum?.paidLeaveDays ?? 0,
        sum?.publicHolidayDays ?? 0,
        sum?.effectivePresentDays ?? 0,
        sum?.nightShiftDays ?? 0,
        sum?.lateDays ?? 0,
        sum?.totalLateMinutes ?? 0,
        sum?.regularOtHours ?? 0,
        sum?.holidayOtHours ?? 0,
        sum?.totalOtHours ?? 0,
      ];
    });

    const detailHeaders: string[] = isEn
      ? [
          'Date',
          'Day',
          'Employee ID',
          'Punch Card',
          'Name',
          'Department',
          'Designation',
          'Line/Section',
          'Shift Code',
          'Shift Name',
          'Status',
          'IN Time',
          'OUT Time',
          'Late (min)',
          'Regular OT (hrs)',
          'Holiday OT (hrs)',
          'Total OT (hrs)',
        ]
      : [
          'তারিখ',
          'বার',
          'কর্মী আইডি',
          'পাঞ্চ কার্ড',
          'নাম',
          'ডিপার্টমেন্ট',
          'পদবি',
          'লাইন/সেকশন',
          'শিফট কোড',
          'শিফট নাম',
          'অবস্থা (Status)',
          'ইন টাইম',
          'আউট টাইম',
          'বিলম্ব (মিনিট)',
          'নিয়মিত OT (ঘণ্টা)',
          'ছুটির OT (ঘণ্টা)',
          'মোট OT (ঘণ্টা)',
        ];

    const detailRows: (string | number)[][] = [];
    for (const col of activeColumns) {
      for (const emp of visibleEmployees) {
        const c = getUnifiedCell(emp, col);
        const totalOt = round2(c.regularOtHours + c.holidayOtHours);
        const statusLabel = c.isPendingFuture
          ? isEn
            ? 'Pending (--)'
            : 'অপেক্ষমান (--)'
          : isEn
            ? ATTENDANCE_STATUS_INFO[c.status]?.en || c.status
            : ATTENDANCE_STATUS_INFO[c.status]?.bn || c.status;
        detailRows.push([
          col.date,
          getColWeekday(col),
          emp.employeeId,
          emp.punchCardId || '',
          emp.name,
          emp.department,
          emp.designation,
          emp.section || '',
          c.shiftCode || '-',
          c.shiftName || '-',
          statusLabel,
          c.isPendingFuture ? '--' : c.inTime || '-',
          c.isPendingFuture ? '--' : c.outTime || '-',
          c.isPendingFuture ? 0 : c.lateMinutes,
          c.isPendingFuture ? 0 : c.regularOtHours,
          c.isPendingFuture ? 0 : c.holidayOtHours,
          c.isPendingFuture ? 0 : totalOt,
        ]);
      }
    }

    return {fileSlug, matrixHeaders, matrixRows, detailHeaders, detailRows};
  }, [
    isEn,
    appliedRange,
    monthConfig.monthKey,
    activeColumns,
    isRangeMode,
    visibleEmployees,
    activeSummaryMap,
    getUnifiedCell,
    getColWeekday,
    getColWeekdayShort,
  ]);

  const handleExportExcel = () => {
    setErrorMsg('');
    if (visibleEmployees.length === 0 || activeColumns.length === 0) {
      setErrorMsg(
        isEn ? 'No attendance data available to export.' : 'এক্সপোর্ট করার জন্য কোনো হাজিরা ডাটা নেই।'
      );
      return;
    }
    const {fileSlug, matrixHeaders, matrixRows, detailHeaders, detailRows} =
      buildDetailedExportDataset();
    const sheets: MultiSheetExcelInput[] = [
      {
        sheetName: 'Attendance Matrix & Summary',
        headers: matrixHeaders,
        rows: matrixRows,
      },
      {
        sheetName: 'IN-OUT & OT Details',
        headers: detailHeaders,
        rows: detailRows,
      },
    ];
    exportMultiSheetExcel(`Daily_Attendance_Detailed_${fileSlug}.xlsx`, sheets);
  };

  const handleExportCsv = () => {
    setErrorMsg('');
    if (visibleEmployees.length === 0 || activeColumns.length === 0) {
      setErrorMsg(
        isEn ? 'No attendance data available to export.' : 'এক্সপোর্ট করার জন্য কোনো হাজিরা ডাটা নেই।'
      );
      return;
    }
    const {fileSlug, detailHeaders, detailRows} = buildDetailedExportDataset();
    exportToCSV(`Daily_Attendance_Detailed_${fileSlug}.csv`, detailHeaders, detailRows);
  };

  const handlePrintSheet = () => {
    triggerPrintPdf();
  };

  const handleCellClick = async (emp: Employee, col: AttendanceReportDateColumn) => {
    setErrorMsg('');
    if (!canManage) {
      setErrorMsg(
        isEn
          ? 'You have view-only permission for attendance.'
          : 'আপনার রোলে হাজিরা শুধু দেখার (View Only) অনুমতি রয়েছে।'
      );
      return;
    }
    const current = getUnifiedCell(emp, col);

    const targetLocked = isRangeMode
      ? lockedMonthSet.has(col.monthKey)
      : monthConfig.isLocked;
    if (targetLocked) {
      setErrorMsg(
        isEn
          ? `Month (${col.monthKey}) is locked. Unlock it in Monthly Salary Settings to modify attendance.`
          : `এই মাসটি (${col.monthKey}) লক করা আছে। হাজিরা পরিবর্তন করতে মাসিক বেতন সেটিংস থেকে আনলক করুন।`
      );
      return;
    }

    if (clickMode === 'MODAL') {
      setCellModalError('');
      setCellModal({
        open: true,
        employee: emp,
        day: col.day,
        targetDate: col.date,
        targetMonthKey: col.monthKey,
        targetDateLabel: `${formatYmdLocalized(col.date)} (${getColWeekday(col)})`,
        status: current.status,
        inTime: current.status === 'A' ? '' : current.inTime || '',
        outTime: current.status === 'A' ? '' : current.outTime || '',
        regularOtHours: String(current.regularOtHours),
        holidayOtHours: String(current.holidayOtHours),
        compOffDays:
          (current.status === 'W' || current.status === 'G')
            ? Number(current.compOffDays) || 0
            : 0,
        manualOt: false,
      });
      return;
    }

    // One-click status update
    setSaving(true);
    try {
      const nextRegOt =
        clickMode === 'A' || clickMode === 'W' || clickMode === 'L' || clickMode === 'G'
          ? 0
          : current.regularOtHours;
      const nextHolOt =
        clickMode === 'W' || clickMode === 'L' || clickMode === 'G' ? current.holidayOtHours : 0;
      const nextCompOff =
        clickMode === 'W' || clickMode === 'G' ? Number(current.compOffDays) || 0 : 0;
      const res = await apiFetch('/api/attendance/cell', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: col.monthKey,
          employeeId: emp.employeeId,
          day: col.day,
          status: clickMode,
          inTime: clickMode === 'A' ? '' : current.inTime || '',
          outTime: clickMode === 'A' ? '' : current.outTime || '',
          regularOtHours: nextCompOff > 0 ? 0 : nextRegOt,
          holidayOtHours: nextCompOff > 0 ? 0 : nextHolOt,
          compOffDays: nextCompOff,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Failed to update attendance.' : 'হাজিরা আপডেট করা যায়নি।'));
        return;
      }
      await onRefresh();
      if (appliedRange) {
        await fetchRangeReport(appliedRange.startDate, appliedRange.endDate);
      }
    } catch {
      setErrorMsg(isEn ? 'Network error while updating attendance.' : 'নেটওয়ার্ক ত্রুটি: হাজিরা আপডেট করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCellModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!cellModal.employee) return;
    const regOt = Number(cellModal.regularOtHours);
    const holOt = Number(cellModal.holidayOtHours);
    if (
      !Number.isFinite(regOt) ||
      regOt < 0 ||
      regOt > 24 ||
      !Number.isFinite(holOt) ||
      holOt < 0 ||
      holOt > 24
    ) {
      setCellModalError(
        isEn ? 'OT hours must be between 0 and 24.' : 'OT ঘণ্টা ০ থেকে ২৪-এর মধ্যে হতে হবে।'
      );
      return;
    }

    setSaving(true);
    setCellModalError('');
    try {
      const effectiveCompOff =
        cellModal.status === 'W' || cellModal.status === 'G' ? cellModal.compOffDays : 0;
      const res = await apiFetch('/api/attendance/cell', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: cellModal.targetMonthKey || monthConfig.monthKey,
          employeeId: cellModal.employee.employeeId,
          day: cellModal.day,
          status: cellModal.status,
          inTime: cellModal.status === 'A' ? '' : cellModal.inTime,
          outTime: cellModal.status === 'A' ? '' : cellModal.outTime,
          regularOtHours: cellModal.status === 'A' || effectiveCompOff > 0 ? 0 : regOt,
          holidayOtHours: cellModal.status === 'A' || effectiveCompOff > 0 ? 0 : holOt,
          compOffDays: effectiveCompOff,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setCellModalError(data.error || (isEn ? 'Failed to save changes.' : 'সংরক্ষণ ব্যর্থ হয়েছে।'));
        return;
      }
      setCellModal((prev) => ({...prev, open: false}));
      await onRefresh();
      if (appliedRange) {
        await fetchRangeReport(appliedRange.startDate, appliedRange.endDate);
      }
    } catch {
      setCellModalError(isEn ? 'Network error while saving changes.' : 'নেটওয়ার্ক ত্রুটি: পরিবর্তন সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkDayApply = async () => {
    if (monthConfig.isLocked) {
      setErrorMsg(isEn ? 'This month is locked.' : 'মাসটি লক করা আছে।');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await apiFetch('/api/attendance/bulk-day', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: monthConfig.monthKey,
          day: bulkDay,
          status: bulkStatus,
          compOffDays: bulkStatus === 'W' || bulkStatus === 'G' ? bulkCompOffDays : 0,
          employeeIds: visibleEmployees.map((e) => e.employeeId),
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Bulk update failed.' : 'বাল্ক আপডেট করা যায়নি।'));
        return;
      }
      await onRefresh();
    } catch {
      setErrorMsg(isEn ? 'Network error during bulk update.' : 'নেটওয়ার্ক ত্রুটি: বাল্ক আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkEmployeePresent = async (empId: string) => {
    if (monthConfig.isLocked) {
      setErrorMsg(isEn ? 'This month is locked.' : 'মাসটি লক করা আছে।');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await apiFetch('/api/attendance/bulk-employee', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          year: monthConfig.year,
          month: monthConfig.month,
          employeeId: empId,
          status: 'P',
          includeHolidays: false,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Update failed.' : 'আপডেট ব্যর্থ হয়েছে।'));
        return;
      }
      await onRefresh();
    } catch {
      setErrorMsg(isEn ? 'Network error while updating employee attendance.' : 'নেটওয়ার্ক ত্রুটি: হাজিরা আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncFromRoster = async () => {
    if (monthConfig.isLocked) {
      setErrorMsg(
        isEn ? 'Month is locked. Unlock to sync.' : 'মাসটি লক করা আছে। সিঙ্ক করতে আনলক করুন।'
      );
      return;
    }
    setSaving(true);
    setErrorMsg('');
    setSyncMsg('');
    try {
      const res = await apiFetch('/api/roster/sync-attendance', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          year: monthConfig.year,
          month: monthConfig.month,
          overwriteManualAttendance: false,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        updatedAttendanceCells?: number;
        updatedNightEmployees?: number;
      };
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Roster sync failed.' : 'রোস্টার সিঙ্ক করা যায়নি।'));
        return;
      }
      setSyncMsg(
        isEn
          ? `Roster sync complete: ${data.updatedAttendanceCells || 0} attendance cell(s) and night allowance for ${data.updatedNightEmployees || 0} employee(s) updated.`
          : `রোস্টার সিঙ্ক সম্পন্ন: ${data.updatedAttendanceCells || 0}টি হাজিরা ছুটি/উপস্থিতি এবং ${data.updatedNightEmployees || 0} জন কর্মীর নাইট ভাতা আপডেট হয়েছে।`
      );
      await onRefresh();
    } catch {
      setErrorMsg(isEn ? 'Network error while syncing from roster.' : 'নেটওয়ার্ক ত্রুটি: রোস্টার সিঙ্ক ব্যর্থ হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleClearFutureAttendance = async () => {
    if (monthConfig.isLocked) {
      setErrorMsg(isEn ? 'This month is locked.' : 'মাসটি লক করা আছে।');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    setSyncMsg('');
    try {
      const res = await apiFetch('/api/attendance/clear-future', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          year: monthConfig.year,
          month: monthConfig.month,
        }),
      });
      const data = (await res.json()) as {error?: string; message?: string};
      if (!res.ok) {
        setErrorMsg(
          data.error || (isEn ? 'Failed to clear future attendance.' : 'ভবিষ্যতের হাজিরা মুছতে ব্যর্থ হয়েছে।')
        );
        setClearFutureConfirmOpen(false);
        return;
      }
      setClearFutureConfirmOpen(false);
      setSyncMsg(
        data.message ||
          (isEn
            ? 'All future attendance records after today have been cleared!'
            : 'আজকের পরের সকল অগ্রিম হাজিরা রেকর্ড সফলভাবে মুছে ফেলা হয়েছে!')
      );
      await onRefresh();
    } catch {
      setErrorMsg(isEn ? 'Server error occurred.' : 'সার্ভারে সমস্যা হয়েছে।');
      setClearFutureConfirmOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const cellModalRoster = useMemo(() => {
    if (!cellModal.employee) return null;
    if (!cellModal.targetMonthKey || cellModal.targetMonthKey === monthConfig.monthKey) {
      return resolveDayRosterForEmp(cellModal.employee, cellModal.day);
    }
    const [yrStr, moStr] = cellModal.targetMonthKey.split('-');
    const yr = Number(yrStr);
    const mo = Number(moStr);
    if (!Number.isFinite(yr) || !Number.isFinite(mo)) {
      return resolveDayRosterForEmp(cellModal.employee, cellModal.day);
    }
    return resolveEmployeeDayRoster({
      year: yr,
      month: mo,
      day: cellModal.day,
      employee: cellModal.employee,
      monthWeeklyHolidays: monthConfig.weeklyHolidays,
      rosterEntry: undefined,
      shiftById,
    });
  }, [
    cellModal.employee,
    cellModal.day,
    cellModal.targetMonthKey,
    monthConfig.monthKey,
    monthConfig.weeklyHolidays,
    resolveDayRosterForEmp,
    shiftById,
  ]);

  const cellModalDefaultShift =
    cellModal.employee?.defaultShiftId != null
      ? shiftById.get(cellModal.employee.defaultShiftId) || null
      : null;

  const cellModalEffectiveShift =
    cellModalRoster?.shift ||
    (cellModal.status === 'P' || cellModal.status === 'H' ? cellModalDefaultShift : null);

  const cellModalMetrics = useMemo(() => {
    if (!cellModal.open) return null;
    return calculateAttendanceTimeMetrics({
      status: cellModal.status,
      inTime: cellModal.inTime,
      outTime: cellModal.outTime,
      shift: cellModalEffectiveShift,
    });
  }, [cellModal.open, cellModal.status, cellModal.inTime, cellModal.outTime, cellModalEffectiveShift]);

  const updateCellModalTime = (field: 'inTime' | 'outTime', value: string) => {
    setCellModal((prev) => {
      const nextIn = field === 'inTime' ? value : prev.inTime;
      const nextOut = field === 'outTime' ? value : prev.outTime;
      if (!prev.manualOt && prev.compOffDays === 0 && nextIn && nextOut) {
        const metrics = calculateAttendanceTimeMetrics({
          status: prev.status,
          inTime: nextIn,
          outTime: nextOut,
          shift: cellModalEffectiveShift,
        });
        return {
          ...prev,
          inTime: nextIn,
          outTime: nextOut,
          regularOtHours: String(metrics.regularOtHours),
          holidayOtHours: String(metrics.holidayOtHours),
        };
      }
      return {...prev, inTime: nextIn, outTime: nextOut};
    });
  };

  const fillCellModalShiftDefaultTimes = () => {
    setCellModal((prev) => {
      if (prev.status === 'A') return prev;
      const defaults = resolveShiftDefaultTimes(cellModalRoster?.shift, cellModalDefaultShift);
      const nextIn = prev.inTime || defaults.inTime;
      const nextOut = prev.outTime || defaults.outTime;
      const effectiveShift =
        cellModalRoster?.shift ||
        (prev.status === 'P' || prev.status === 'H' ? cellModalDefaultShift : null);
      if (!prev.manualOt && prev.compOffDays === 0 && nextIn && nextOut) {
        const metrics = calculateAttendanceTimeMetrics({
          status: prev.status,
          inTime: nextIn,
          outTime: nextOut,
          shift: effectiveShift,
        });
        return {
          ...prev,
          inTime: nextIn,
          outTime: nextOut,
          regularOtHours: String(metrics.regularOtHours),
          holidayOtHours: String(metrics.holidayOtHours),
        };
      }
      return {...prev, inTime: nextIn, outTime: nextOut};
    });
  };

  const handleCellModalStatusClick = (st: AttendanceStatus) => {
    setCellModal((prev) => {
      if (st === 'A') {
        return {
          ...prev,
          status: 'A',
          inTime: '',
          outTime: '',
          regularOtHours: '0',
          holidayOtHours: '0',
          compOffDays: 0,
          manualOt: false,
        };
      }
      const nextCompOff = st === 'W' || st === 'G' ? prev.compOffDays : 0;
      const nextEffectiveShift =
        cellModalRoster?.shift || (st === 'P' || st === 'H' ? cellModalDefaultShift : null);
      let nextIn = prev.inTime;
      let nextOut = prev.outTime;
      if (st === 'P') {
        const defaults = resolveShiftDefaultTimes(cellModalRoster?.shift, cellModalDefaultShift);
        if (!nextIn) nextIn = defaults.inTime;
        if (!nextOut) nextOut = defaults.outTime;
      }
      if (!prev.manualOt && nextCompOff === 0 && nextIn && nextOut) {
        const metrics = calculateAttendanceTimeMetrics({
          status: st,
          inTime: nextIn,
          outTime: nextOut,
          shift: nextEffectiveShift,
        });
        return {
          ...prev,
          status: st,
          inTime: nextIn,
          outTime: nextOut,
          regularOtHours: String(metrics.regularOtHours),
          holidayOtHours: String(metrics.holidayOtHours),
          compOffDays: nextCompOff,
        };
      }
      return {...prev, status: st, inTime: nextIn, outTime: nextOut, compOffDays: nextCompOff};
    });
  };

  return (
    <div className="space-y-5">
      {/* Attendance / Time Sheet / Roster Sub-tab Bar + Top Print & Export Actions */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between no-print">
        <div
          role="tablist"
          aria-label={isEn ? 'Attendance Views' : 'হাজিরা ভিউ'}
          className="grid grid-cols-2 gap-1.5 sm:flex sm:items-center sm:gap-2 w-full lg:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'attendance'}
            onClick={() => setActiveSubTab('attendance')}
            className={`inline-flex min-w-0 min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
              activeSubTab === 'attendance'
                ? 'bg-teal-700 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate sm:hidden">{isEn ? 'Attendance' : 'হাজিরা'}</span>
            <span className="hidden sm:inline">{isEn ? 'Daily Attendance' : 'দৈনিক হাজিরা'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'time-sheet'}
            onClick={() => setActiveSubTab('time-sheet')}
            className={`inline-flex min-w-0 min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
              activeSubTab === 'time-sheet'
                ? 'bg-teal-700 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate sm:hidden">{isEn ? 'In-Out' : 'ইন-আউট'}</span>
            <span className="hidden sm:inline">{isEn ? 'In-Out Sheet' : 'ইন-আউট শীট'}</span>
          </button>
          {!onOpenRoster && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'roster'}
              onClick={() => setActiveSubTab('roster')}
              className={`inline-flex min-w-0 min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                activeSubTab === 'roster'
                  ? 'bg-teal-700 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <CalendarRange className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate sm:hidden">{isEn ? 'Roster' : 'রোস্টার'}</span>
              <span className="hidden sm:inline">{isEn ? 'Roster Chart' : 'রোস্টার চার্ট'}</span>
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'list'}
            onClick={() => setActiveSubTab('list')}
            className={`inline-flex min-w-0 min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
              activeSubTab === 'list'
                ? 'bg-teal-700 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate sm:hidden">{isEn ? 'Staff List' : 'হাজিরা লিস্ট'}</span>
            <span className="hidden sm:inline">{isEn ? 'Staff Attendance List' : 'কর্মী হাজিরা লিস্ট'}</span>
          </button>
        </div>

        <div className="w-full lg:w-auto flex flex-wrap items-center justify-between lg:justify-end gap-2">
          {onOpenRoster && (
            <button
              type="button"
              onClick={onOpenRoster}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
              title={isEn ? 'Open Shifts & Duty Roster module' : 'শিফট ও ডিউটি রোস্টার মডিউলে যান'}
            >
              <CalendarRange className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>{isEn ? 'Roster' : 'রোস্টার'}</span>
            </button>
          )}
          {onOpenLeaves && (
            <button
              type="button"
              onClick={onOpenLeaves}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
              title={isEn ? 'Open Leave Management & Approvals' : 'ছুটির আবেদন ও ব্যালেন্স মডিউলে যান'}
            >
              <CalendarDays className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>{isEn ? 'Leaves' : 'ছুটির আবেদন'}</span>
            </button>
          )}
          {activeSubTab === 'attendance' ? (
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <button
                type="button"
                onClick={handlePrintSheet}
                disabled={rangeLoading || visibleEmployees.length === 0}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                title={
                  isEn
                    ? 'Print or save PDF of detailed attendance, IN-OUT time & OT sheet'
                    : 'বিস্তারিত হাজিরা, ইন-আউট টাইম ও OT শিট প্রিন্ট বা PDF সেভ করুন'
                }
              >
                <Printer className="h-3.5 w-3.5 text-slate-600" />
                <span>{isEn ? 'Print / PDF' : 'প্রিন্ট / PDF'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={rangeLoading || visibleEmployees.length === 0}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs sm:text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                title={
                  isEn
                    ? 'Download Excel file with attendance matrix and detailed IN-OUT/OT'
                    : 'হাজিরা ম্যাট্রিক্স ও বিস্তারিত ইন-আউট/OT সহ Excel ফাইল ডাউনলোড করুন'
                }
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Excel (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={rangeLoading || visibleEmployees.length === 0}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                title={
                  isEn
                    ? 'Download CSV file with detailed IN-OUT time & OT'
                    : 'বিস্তারিত ইন-আউট টাইম ও OT সহ CSV ফাইল ডাউনলোড করুন'
                }
              >
                <Download className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                <span>CSV</span>
              </button>
            </div>
          ) : (
            <div className="text-xs text-slate-500">
              {isEn ? 'Month: ' : 'মাস: '}
              <strong className="text-slate-800">
                {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
              </strong>
            </div>
          )}
        </div>
      </div>

      {activeSubTab === 'time-sheet' ? (
        <DailyInOutSheet
          settings={settings}
          employees={employees}
          monthConfig={monthConfig}
          attendance={attendance}
          shifts={shifts}
          rosterEntries={rosterEntries}
          readOnly={!canManage}
          initialSearch={deepLink?.tab === 'attendance' ? deepLink.employeeId : undefined}
          deepLinkNonce={deepLink?.tab === 'attendance' ? deepLink.nonce : undefined}
          onRefresh={onRefresh}
          onOpenEmployeeProfile={onOpenEmployeeProfile}
        />
      ) : activeSubTab === 'roster' ? (
        <RosterPanel
          settings={settings}
          employees={employees}
          monthConfig={monthConfig}
          shifts={shifts}
          rosterEntries={rosterEntries}
          attendance={attendance}
          readOnly={!canManage}
          initialSearch={deepLink?.tab === 'attendance' ? deepLink.employeeId : undefined}
          deepLinkNonce={deepLink?.tab === 'attendance' ? deepLink.nonce : undefined}
          onRefresh={onRefresh}
          onNavigateToSettings={onNavigateToSettings}
          onOpenEmployeeProfile={onOpenEmployeeProfile}
        />
      ) : activeSubTab === 'list' ? (
        <WorkerAttendanceListView
          settings={settings}
          employees={employees}
          defaultYear={monthConfig.year}
          defaultMonth={monthConfig.month}
          initialEmployeeId={deepLink?.tab === 'attendance' ? deepLink.employeeId : undefined}
          allowEmployeeSwitch
          onOpenEmployeeProfile={onOpenEmployeeProfile}
        />
      ) : (
        <>
          {/* Header & Controls */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 no-print">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  {isEn ? 'Daily Attendance Calendar — ' : 'দৈনিক হাজিরা ক্যালেন্ডার — '}
                  {isRangeMode && appliedRange
                    ? `${formatYmdLocalized(appliedRange.startDate)} – ${formatYmdLocalized(appliedRange.endDate)}`
                    : formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
                </h2>
                <p className="text-sm text-slate-500">
                  {isRangeMode && appliedRange
                    ? isEn
                      ? `Custom cross-month date-range view (Total ${activeColumns.length} days). Click any date cell to edit attendance, IN-OUT time & OT.`
                      : `একাধিক মাস জুড়ে কাস্টম তারিখ-রেঞ্জ ভিউ (মোট ${activeColumns.length} দিন)। যেকোনো তারিখে ক্লিক করে হাজিরা, ইন-আউট ও OT সম্পাদনা করতে পারবেন।`
                    : isEn
                      ? 'Click any date cell to edit attendance status (P/A/H/W/L/G) and daily overtime hours. Weekly roster off days automatically display as W.'
                      : 'প্রতিটি তারিখে ক্লিক করে হাজিরা (P/A/H/W/L/G) ও দৈনিক ওভারটাইম ঘণ্টা পরিবর্তন করুন। কর্মীর রোস্টার সাপ্তাহিক ছুটি স্বয়ংক্রিয়ভাবে W হিসেবে দেখায়।'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canManage && (
                  <>
                    {/* Unified Import Menu (Excel/CSV + Punch Machine File) */}
                    <div ref={importMenuRef} className="relative">
                      <button
                        type="button"
                        aria-haspopup="menu"
                        aria-expanded={importMenuOpen}
                        disabled={monthConfig.isLocked && !isRangeMode}
                        onClick={() => setImportMenuOpen((v) => !v)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                      >
                        <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{isEn ? 'Import' : 'ইমপোর্ট'}</span>
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-85" aria-hidden="true" />
                      </button>
                      {importMenuOpen && (
                        <div
                          role="menu"
                          className="absolute right-0 top-full z-40 mt-1.5 w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg text-xs"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            disabled={monthConfig.isLocked || isRangeMode}
                            onClick={() => {
                              setImportMenuOpen(false);
                              setPunchImportOpen(true);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left font-medium text-slate-700 hover:bg-teal-50 hover:text-teal-900 disabled:opacity-45"
                          >
                            <FileSpreadsheet className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                            <span>
                              {isEn ? 'Punch Machine File (.dat/.csv)' : 'পাঞ্চ মেশিন ফাইল (.dat/.csv)'}
                            </span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={monthConfig.isLocked && !isRangeMode}
                            onClick={() => {
                              setImportMenuOpen(false);
                              setAttendanceImportOpen(true);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left font-medium text-slate-700 hover:bg-teal-50 hover:text-teal-900 disabled:opacity-45"
                          >
                            <Upload className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                            <span>
                              {isEn ? 'Excel / CSV Attendance Sheet' : 'Excel / CSV হাজিরা শিট'}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={saving || monthConfig.isLocked || isRangeMode}
                      onClick={handleSyncFromRoster}
                      title={
                        isRangeMode
                          ? isEn
                            ? 'Use Roster Sync in single-month mode'
                            : 'রোস্টার সিঙ্ক একক মাস মোডে ব্যবহার করুন'
                          : undefined
                      }
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${saving ? 'animate-spin' : ''}`} aria-hidden="true" />
                      {isEn ? 'Sync from Roster' : 'রোস্টার থেকে সিঙ্ক'}
                    </button>

                    {isCurrentOrFutureMonth && !isRangeMode && (
                      <div ref={moreActionsRef} className="relative">
                        <button
                          type="button"
                          aria-haspopup="menu"
                          aria-expanded={moreActionsOpen}
                          aria-label={isEn ? 'More attendance actions' : 'আরও হাজিরা অ্যাকশন'}
                          onClick={() => setMoreActionsOpen((v) => !v)}
                          className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
                        >
                          <MoreVertical className="h-4 w-4" aria-hidden="true" />
                        </button>
                        {moreActionsOpen && (
                          <div
                            role="menu"
                            className="absolute right-0 top-full z-40 mt-1.5 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg text-xs"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              disabled={saving || monthConfig.isLocked}
                              onClick={() => {
                                setMoreActionsOpen(false);
                                setClearFutureConfirmOpen(true);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-45"
                            >
                              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                {isEn ? 'Clear Future Attendance' : 'ভবিষ্যতের হাজিরা মুছুন'}
                              </span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
                {(!canManage || (!isRangeMode && monthConfig.isLocked)) && (
                  <div className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 whitespace-nowrap shrink-0">
                    <Lock className="h-4 w-4" />
                    {!canManage
                      ? isEn
                        ? 'View Only Access'
                        : 'শুধুমাত্র দেখার অনুমতি (View Only)'
                      : isEn
                        ? 'Month Locked (View Only)'
                        : 'মাস লক করা আছে (শুধুমাত্র দেখার জন্য)'}
                  </div>
                )}
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
                {errorMsg}
              </div>
            )}

            {syncMsg && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
                {syncMsg}
              </div>
            )}

            {/* Legend & Click Mode Bar */}
            {canManage && (
            <div className="flex flex-col gap-2.5 border-t border-slate-100 pt-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
              <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-1">
                <span className="col-span-2 sm:col-span-1 sm:mr-1 text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                  {isEn ? 'Click Mode:' : 'ক্লিক মোড:'}
                </span>
                <button
                  type="button"
                  onClick={() => setClickMode('MODAL')}
                  className={`min-w-0 rounded-md px-2 py-1.5 sm:py-1 text-[11px] font-medium border transition-colors truncate ${
                    clickMode === 'MODAL'
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {isEn ? 'Edit (OT)' : 'এডিট (OT)'}
                </button>
                {(['P', 'A', 'H', 'L', 'G', 'W'] as AttendanceStatus[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setClickMode(code)}
                    title={isEn ? ATTENDANCE_STATUS_INFO[code].en : ATTENDANCE_STATUS_INFO[code].bn}
                    className={`min-w-0 rounded-md px-2 py-1.5 sm:py-1 text-[11px] font-medium border transition-colors truncate ${
                      clickMode === code
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {code} · {(isEn ? ATTENDANCE_STATUS_INFO[code].en : ATTENDANCE_STATUS_INFO[code].bn).replace(/\s*\([^)]*\)/g, '')}
                  </button>
                ))}
                <span
                  className="inline-flex min-w-0 items-center justify-center rounded border border-dashed border-slate-300 bg-slate-50 px-1.5 py-1.5 sm:py-0.5 text-[11px] text-slate-500 font-mono truncate"
                  title={
                    isEn
                      ? 'Upcoming days in the current month after today'
                      : 'চলতি মাসের আজকের পরবর্তী দিনগুলো বা অনির্ধারিত তারিখ'
                  }
                >
                  {isEn ? '-- Future' : '-- অপেক্ষমান'}
                </span>
                <span
                  className="inline-flex min-w-0 items-center justify-center rounded border border-fuchsia-400 bg-violet-100 px-1.5 py-1.5 sm:py-0.5 text-[11px] font-semibold text-violet-950 truncate"
                  title={
                    isEn
                      ? 'Duty worked on a Public Holiday (with OT or punch time)'
                      : 'সরকারি ছুটির দিনে ডিউটি (OT বা পাঞ্চ সময়সহ)'
                  }
                >
                  {isEn ? 'G·Duty ★' : 'G·ডিউটি ★'}
                </span>
                <span
                  className="inline-flex min-w-0 items-center justify-center rounded border border-teal-400 bg-sky-100 px-1.5 py-1.5 sm:py-0.5 text-[11px] font-semibold text-sky-950 truncate"
                  title={
                    isEn
                      ? 'Duty worked on a Weekly Off (with OT or punch time)'
                      : 'সাপ্তাহিক ছুটির দিনে ডিউটি (OT বা পাঞ্চ সময়সহ)'
                  }
                >
                  {isEn ? 'W·Duty ★' : 'W·ডিউটি ★'}
                </span>
                <span
                  className="inline-flex min-w-0 items-center justify-center rounded border border-cyan-500 bg-cyan-50 px-1.5 py-1.5 sm:py-0.5 text-[11px] font-semibold text-cyan-950 truncate"
                  title={
                    isEn
                      ? 'Approved Compensatory Off (full day CO or half day CO½)'
                      : 'অনুমোদিত বদলি ছুটি (পূর্ণ দিন CO / অর্ধদিবস CO½)'
                  }
                >
                  {isEn ? 'CO · Comp-Off' : 'CO · বদলি ছুটি'}
                </span>
              </div>

              {/* Bulk Day Action */}
              {!isRangeMode ? (
                <div className="grid grid-cols-2 gap-1.5 w-full sm:flex sm:w-auto sm:flex-wrap sm:items-center shrink-0">
                  <span className="col-span-2 sm:col-span-1 text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                    {isEn ? 'Quick Fill:' : 'কুইক ফিল:'}
                  </span>
                  <select
                    value={bulkDay}
                    onChange={(e) => setBulkDay(Number(e.target.value))}
                    className="font-mono-num w-full sm:w-auto rounded-md border border-slate-200 bg-white px-2 py-1.5 sm:py-1 text-[11px]"
                  >
                    {days.map((d) => (
                      <option key={d} value={d}>
                        {isEn ? `Day ${d}` : `তারিখ ${d}`}
                      </option>
                    ))}
                  </select>
                  <select
                    value={bulkStatus}
                    onChange={(e) => {
                      const next = e.target.value as AttendanceStatus;
                      setBulkStatus(next);
                      if (next !== 'W' && next !== 'G') setBulkCompOffDays(0);
                    }}
                    className="w-full sm:w-auto rounded-md border border-slate-200 bg-white px-2 py-1.5 sm:py-1 text-[11px]"
                  >
                    {(['P', 'A', 'G', 'W', 'L'] as AttendanceStatus[]).map((code) => (
                      <option key={code} value={code}>
                        {isEn ? ATTENDANCE_STATUS_INFO[code].en : ATTENDANCE_STATUS_INFO[code].bn}
                      </option>
                    ))}
                  </select>
                  {(bulkStatus === 'W' || bulkStatus === 'G') && (
                    <select
                      value={bulkCompOffDays}
                      onChange={(e) => setBulkCompOffDays(Number(e.target.value) || 0)}
                      className="w-full sm:w-auto rounded-md border border-cyan-300 bg-cyan-50 px-2 py-1.5 sm:py-1 text-[11px] font-medium text-cyan-950"
                      title={
                        isEn
                          ? 'Default is OT; optionally grant Comp-Off to all filtered workers'
                          : 'ডিফল্ট OT থাকে; চাইলে ফিল্টারকৃত সবাইকে একসাথে বদলি ছুটি দিতে পারেন'
                      }
                    >
                      <option value={0}>{isEn ? 'As OT (Default)' : 'OT হিসেবে (ডিফল্ট)'}</option>
                      <option value={1}>{isEn ? 'Comp-Off +1d' : 'বদলি +১ দিন'}</option>
                      <option value={0.5}>{isEn ? 'Comp-Off +0.5d' : 'বদলি +০.৫ দিন'}</option>
                    </select>
                  )}
                  <button
                    type="button"
                    disabled={saving || monthConfig.isLocked || visibleEmployees.length === 0}
                    onClick={handleBulkDayApply}
                    className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 sm:py-1 text-[11px] font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <CheckSquare className="h-3 w-3" />
                    {hasActiveFilters
                      ? isEn
                        ? `Apply (${visibleEmployees.length})`
                        : `ফিল্টারকৃত ${visibleEmployees.length} জনে দিন`
                      : isEn
                        ? 'Apply All'
                        : 'সবাইকে দিন'}
                  </button>
                </div>
              ) : (
                <div className="text-[11px] text-slate-500 whitespace-nowrap">
                  {isEn
                    ? 'Date-range mode active · Bulk fill disabled'
                    : 'তারিখ-রেঞ্জ মোড সক্রিয় · বাল্ক ফিল বন্ধ'}
                </div>
              )}
            </div>
            )}

            {/* Search & Worker Filters */}
            <div className="space-y-3 border-t border-slate-100 pt-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1 min-w-0">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Search ID, punch card, name, line or designation...'
                        : 'আইডি, পাঞ্চ কার্ড, নাম, লাইন বা পদবি খুঁজুন...'
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>
                <select
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-600 focus:outline-none sm:w-52"
                >
                  <option value="ALL">{isEn ? 'All Departments' : 'সকল ডিপার্টমেন্ট'}</option>
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowMoreFilters((prev) => !prev)}
                  aria-expanded={showMoreFilters}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                    showMoreFilters || extraFiltersCount > 0
                      ? 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100/80'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {isEn ? 'More Filters' : 'আরও ফিল্টার'}
                    {extraFiltersCount > 0 ? ` (${extraFiltersCount})` : ''}
                  </span>
                </button>
              </div>

              {showMoreFilters && (
                <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  {/* Date Range Filter Row (Cross-month Start Date to End Date) */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <Calendar className="h-3.5 w-3.5 text-teal-700" />
                        {isEn ? 'Date Range:' : 'তারিখ-রেঞ্জ:'}
                      </span>
                      <label className="sr-only" htmlFor="att-range-start">
                        {isEn ? 'Start Date' : 'শুরু তারিখ'}
                      </label>
                      <input
                        id="att-range-start"
                        type="date"
                        value={rangeStartDate}
                        onChange={(e) => setRangeStartDate(e.target.value)}
                        className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                        title={isEn ? 'Start Date' : 'শুরুর তারিখ'}
                      />
                      <span className="text-xs font-medium text-slate-500">{isEn ? 'to' : 'থেকে'}</span>
                      <label className="sr-only" htmlFor="att-range-end">
                        {isEn ? 'End Date' : 'শেষ তারিখ'}
                      </label>
                      <input
                        id="att-range-end"
                        type="date"
                        value={rangeEndDate}
                        onChange={(e) => setRangeEndDate(e.target.value)}
                        className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                        title={isEn ? 'End Date' : 'শেষের তারিখ'}
                      />
                      <button
                        type="button"
                        onClick={handleApplyDateRange}
                        disabled={rangeLoading}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {rangeLoading ? (isEn ? 'Loading...' : 'লোড হচ্ছে...') : isEn ? 'Apply' : 'প্রয়োগ করুন'}
                      </button>
                      {isRangeMode && (
                        <button
                          type="button"
                          onClick={handleResetDateRange}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <RotateCcw className="h-3 w-3" />
                          {isEn ? 'Back to Month' : 'মাসে ফিরুন'}
                        </button>
                      )}
                    </div>

                    <div className="text-xs text-slate-500 font-mono-num">
                      {isRangeMode && appliedRange ? (
                        isEn ? (
                          <>
                            Active Range: <strong className="text-slate-800">{appliedRange.startDate}</strong> –{' '}
                            <strong className="text-slate-800">{appliedRange.endDate}</strong> · Total{' '}
                            <strong className="text-slate-800">{activeColumns.length}</strong> days
                          </>
                        ) : (
                          <>
                            সক্রিয় রেঞ্জ: <strong className="text-slate-800">{appliedRange.startDate}</strong> –{' '}
                            <strong className="text-slate-800">{appliedRange.endDate}</strong> · মোট{' '}
                            <strong className="text-slate-800">{activeColumns.length}</strong> দিন
                          </>
                        )
                      ) : isEn ? (
                        <>
                          Single Month · Total <strong className="text-slate-800">{activeColumns.length}</strong> days
                        </>
                      ) : (
                        <>
                          একক মাস · মোট <strong className="text-slate-800">{activeColumns.length}</strong> দিন
                        </>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5 border-t border-slate-200/70 pt-3">
                    <select
                      value={shiftFilter}
                      onChange={(e) => setShiftFilter(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="ALL">{isEn ? 'All Shifts' : 'সকল শিফট'}</option>
                      {shifts.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                      <option value="UNASSIGNED">{isEn ? 'Unassigned Shift' : 'শিফট অনির্ধারিত'}</option>
                    </select>
                    <select
                      value={sectionFilter}
                      onChange={(e) => setSectionFilter(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="ALL">{isEn ? 'All Sections / Lines' : 'সকল সেকশন / লাইন'}</option>
                      {sections.map((sec) => (
                        <option key={sec} value={sec}>
                          {sec}
                        </option>
                      ))}
                    </select>
                    <select
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | StaffCategory)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="ALL">{isEn ? 'All Categories' : 'সকল বিভাগ'}</option>
                      <option value="worker">{isEn ? 'Worker' : 'শ্রমিক (Worker)'}</option>
                      <option value="staff">{isEn ? 'Staff' : 'কর্মচারী (Staff)'}</option>
                      <option value="officer">{isEn ? 'Officer' : 'কর্মকর্তা (Officer)'}</option>
                    </select>
                    <select
                      value={designationFilter}
                      onChange={(e) => setDesignationFilter(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="ALL">{isEn ? 'All Designations' : 'সকল পদবি'}</option>
                      {designations.map((des) => (
                        <option key={des} value={des}>
                          {des}
                        </option>
                      ))}
                    </select>
                    <select
                      value={attendanceFilter}
                      onChange={(e) => setAttendanceFilter(e.target.value as AttendanceConditionFilter)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="ALL">{isEn ? 'All Status' : 'সকল হাজিরা অবস্থা'}</option>
                      <option value="FULL_ATTENDANCE">
                        {isEn ? 'Full Attendance (No Absence)' : 'পূর্ণ হাজিরা (অনুপস্থিতি নেই)'}
                      </option>
                      <option value="HAS_ABSENCE">
                        {isEn ? 'Has Absence or Half-Day' : 'অনুপস্থিতি বা অর্ধদিবস আছে'}
                      </option>
                      <option value="HAS_LATE">{isEn ? 'Has Late Arrival' : 'বিলম্ব (Late) আছে'}</option>
                      <option value="HAS_OT">{isEn ? 'Has Overtime (OT)' : 'ওভারটাইম (OT) আছে'}</option>
                      <option value="HAS_COMP_OFF">
                        {isEn ? 'Has Comp-Off Earned (CO+)' : 'বদলি ছুটি জমা আছে (CO+)'}
                      </option>
                      <option value="MISSING_TIME">
                        {isEn ? 'Missing IN/OUT Time' : 'ইন/আউট টাইম অসম্পূর্ণ'}
                      </option>
                    </select>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  {isEn ? 'Showing: ' : 'দেখানো হচ্ছে: '}
                  <strong className="font-mono-num text-slate-900">{visibleEmployees.length}</strong> /{' '}
                  <span className="font-mono-num">{activeEmployees.length}</span>{' '}
                  {isEn ? 'active staff' : 'জন সক্রিয় কর্মী'}
                </span>
                <div className="flex flex-wrap items-center gap-2.5">
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {isEn ? 'Reset All Filters' : 'সব ফিল্টার রিসেট'}
                    </button>
                  )}
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-medium">
                    <button
                      type="button"
                      onClick={() => handleSetCompactMatrix(false)}
                      className={`rounded-md px-2 py-1 transition-colors whitespace-nowrap ${
                        !compactMatrix
                          ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {isEn ? 'Detailed' : 'বিস্তারিত'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetCompactMatrix(true)}
                      className={`rounded-md px-2 py-1 transition-colors whitespace-nowrap ${
                        compactMatrix
                          ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {isEn ? 'Compact' : 'সংক্ষিপ্ত'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Attendance Calendar Grid (Printable Area) */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden print-container">
            {/* Print-Only Formal Letterhead */}
            <div className="print-only hidden border-b border-slate-300 px-4 py-3 text-slate-900">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h1 className="text-base font-bold text-slate-900">{settings.factoryName}</h1>
                  {settings.factoryAddress && (
                    <p className="text-[11px] text-slate-600">{settings.factoryAddress}</p>
                  )}
                  <p className="mt-1 text-xs font-semibold text-slate-800">
                    {isEn
                      ? 'Daily Attendance, IN-OUT Time & Overtime Sheet'
                      : 'দৈনিক হাজিরা, ইন-আউট টাইম ও ওভারটাইম শিট'}
                  </p>
                </div>
                <div className="text-right text-[11px] text-slate-700 font-mono-num">
                  <div>
                    {isEn ? 'Period: ' : 'সময়কাল: '}
                    <strong>
                      {isRangeMode && appliedRange
                        ? `${appliedRange.startDate} – ${appliedRange.endDate}`
                        : formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
                    </strong>
                  </div>
                  <div>
                    {isEn ? 'Total Days: ' : 'মোট দিন: '}
                    <strong>{activeColumns.length}</strong> · {isEn ? 'Staff: ' : 'কর্মী: '}
                    <strong>{visibleEmployees.length}</strong>
                    {!isEn && ' জন'}
                  </div>
                  <div>
                    {isEn ? 'Print Date: ' : 'প্রিন্ট তারিখ: '}
                    {todayYmd}
                  </div>
                </div>
              </div>
            </div>

            {rangeLoading ? (
              <div className="p-10 text-center text-sm text-slate-500">
                {isEn
                  ? 'Loading attendance data for the selected date range...'
                  : 'নির্বাচিত তারিখ-রেঞ্জ অনুযায়ী হাজিরা ডাটা লোড হচ্ছে...'}
              </div>
            ) : visibleEmployees.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-slate-500">
                  {hasActiveFilters
                    ? isEn
                      ? 'No active employees matched the selected filters.'
                      : 'নির্বাচিত ফিল্টার অনুযায়ী কোনো সক্রিয় কর্মী পাওয়া যায়নি।'
                    : isEn
                      ? 'No active employees found.'
                      : 'কোনো সক্রিয় শ্রমিক পাওয়া যায়নি।'}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {isEn ? 'Reset All Filters' : 'সব ফিল্টার রিসেট করুন'}
                  </button>
                )}
              </div>
            ) : (
              <div ref={tableScrollRef} className="overflow-x-auto lg:overflow-auto lg:max-h-[calc(100dvh-230px)] lg:min-h-[380px] print:max-h-none print:overflow-visible">
                <table className="w-full border-separate border-spacing-0 text-xs print-wide-table">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600">
                      <th className="sm:sticky sm:left-0 lg:top-0 z-30 min-w-[130px] sm:min-w-[200px] border-b border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-left font-semibold">
                        {isEn ? 'Employee (ID & Name)' : 'শ্রমিক (ID ও নাম)'}
                      </th>
                      {activeColumns.map((col) => {
                        const isToday = col.date === todayYmd;
                        const isWeeklyHol = col.isWeeklyHoliday;
                        return (
                          <th
                            key={col.date}
                            className={`lg:sticky lg:top-0 z-20 ${compactMatrix ? 'min-w-[30px]' : 'min-w-[48px]'} border-b border-r border-b-slate-200 border-r-slate-100 px-1 py-2 text-center font-semibold ${
                              isToday
                                ? 'bg-teal-50 text-teal-900 ring-1 ring-inset ring-teal-500'
                                : isWeeklyHol
                                  ? 'bg-sky-50 text-sky-800'
                                  : 'bg-slate-50'
                            }`}
                            title={
                              isToday ? (isEn ? `Today (${col.date})` : `আজকের তারিখ (${col.date})`) : col.date
                            }
                          >
                            <div className="font-mono-num flex items-center justify-center gap-0.5">
                              <span>
                                {col.day}
                                {isRangeMode ? `/${String(col.month).padStart(2, '0')}` : ''}
                              </span>
                              {isToday && (
                                <span
                                  className="inline-block h-1.5 w-1.5 rounded-full bg-teal-600"
                                  title={isEn ? 'Today' : 'আজ'}
                                />
                              )}
                            </div>
                            <div className="text-[10px] font-normal text-slate-500">
                              {getColWeekdayShort(col)}
                            </div>
                          </th>
                        );
                      })}
                      <th className="lg:sticky lg:top-0 z-20 border-b border-l border-slate-200 bg-slate-100 px-2 py-2 text-center font-semibold text-emerald-700">
                        P
                      </th>
                      <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2 py-2 text-center font-semibold text-rose-700">
                        A
                      </th>
                      <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2 py-2 text-center font-semibold text-amber-700">
                        H
                      </th>
                      <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2 py-2 text-center font-semibold text-sky-700">
                        W
                      </th>
                      <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2 py-2 text-center font-semibold text-indigo-700">
                        L
                      </th>
                      <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2 py-2 text-center font-semibold text-violet-700">
                        G
                      </th>
                      <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2 py-2 text-center font-semibold text-indigo-800 whitespace-nowrap">
                        {isEn ? 'Night' : 'নাইট'}
                      </th>
                      <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2 py-2 text-center font-semibold text-orange-800 whitespace-nowrap">
                        {isEn ? 'Late' : 'বিলম্ব'}
                      </th>
                      <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2 py-2 text-right font-semibold text-teal-800 whitespace-nowrap">
                        {isEn ? 'OT (hrs)' : 'OT (ঘ.)'}
                      </th>
                      <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2.5 py-2 text-right font-semibold text-slate-900 whitespace-nowrap">
                        {isEn ? 'Effective Days' : 'কার্যকর উপস্থিতি'}
                      </th>
                      <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2.5 py-2 text-center font-semibold text-slate-700 no-print">
                        {isEn ? 'Quick' : 'দ্রুত'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="[&_td]:border-b [&_td]:border-b-slate-100 [&_tr:last-child_td]:border-b-0">
                    {attPagination.pagedItems.map((emp) => {
                      const sum = activeSummaryMap.get(emp.employeeId);
                      return (
                        <tr key={emp.id} className="group hover:bg-slate-50">
                          <td className="sm:sticky sm:left-0 z-10 border-r border-slate-200 bg-white group-hover:bg-slate-50 px-3 py-2">
                            <div>
                              <ClickableWorkerTrigger
                                employeeId={emp.employeeId}
                                label={emp.employeeId}
                                variant="id"
                                language={settings.language}
                                onOpenProfile={onOpenEmployeeProfile}
                              />
                            </div>
                            <div className="max-w-[180px] truncate text-xs">
                              <ClickableWorkerTrigger
                                employeeId={emp.employeeId}
                                label={emp.name}
                                variant="name"
                                language={settings.language}
                                onOpenProfile={onOpenEmployeeProfile}
                                className="max-w-[180px] truncate block text-slate-600"
                                title={emp.name}
                              />
                            </div>
                          </td>
                          {activeColumns.map((col) => {
                            const cell = getUnifiedCell(emp, col);
                            const shiftDesc = cell.isWeeklyOff
                              ? isEn
                                ? 'Weekly Off (Roster)'
                                : 'সাপ্তাহিক ছুটি (রোস্টার)'
                              : cell.shiftCode
                                ? `${cell.shiftName} (${cell.shiftCode})`
                                : isEn
                                  ? 'Unassigned Shift'
                                  : 'শিফট অনির্ধারিত';

                            if (cell.isPendingFuture) {
                              return (
                                <td key={col.date} className="border-r border-slate-100 p-0.5 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleCellClick(emp, col)}
                                    title={
                                      isEn
                                        ? `${col.date} (${getColWeekday(col)}): Pending (Future Date) | ${shiftDesc}`
                                        : `${col.date} (${col.weekdayBn}): অপেক্ষমান (ভবিষ্যতের তারিখ) | ${shiftDesc}`
                                    }
                                    className={`flex ${compactMatrix ? 'min-h-[30px]' : 'min-h-[48px]'} w-full flex-col items-center justify-center rounded border border-dashed border-slate-200 bg-slate-50/70 px-0.5 py-1 text-slate-400 hover:border-slate-300 hover:bg-slate-100/70 transition-colors`}
                                  >
                                    <span className="font-mono text-[11px] font-bold tracking-wider text-slate-400">
                                      {compactMatrix ? '·' : '--'}
                                    </span>
                                    {!compactMatrix && cell.shiftCode && (
                                      <span className="font-mono text-[10px] font-semibold text-slate-400 opacity-85">
                                        [{cell.shiftCode}]
                                      </span>
                                    )}
                                  </button>
                                </td>
                              );
                            }

                            const info = ATTENDANCE_STATUS_INFO[cell.status];
                            const totalOtHours = cell.regularOtHours + cell.holidayOtHours;
                            const hasOt = totalOtHours > 0;
                            const hasTime = Boolean(cell.inTime || cell.outTime);
                            const approvedLeave = approvedLeaveByEmpDate.get(`${emp.employeeId}|${col.date}`);
                            const leaveMeta = approvedLeave
                              ? leaveTypeMetaMap.get(approvedLeave.leaveType) || {
                                  en: approvedLeave.leaveType,
                                  bn: approvedLeave.leaveType,
                                  short: approvedLeave.leaveType.slice(0, 2).toUpperCase(),
                                }
                              : null;
                            const isCompOffFull =
                              cell.status === 'L' && approvedLeave?.leaveType === 'comp_off';
                            const isCompOffHalf =
                              cell.status === 'P' &&
                              Boolean(approvedLeave?.isHalfDay) &&
                              approvedLeave?.leaveType === 'comp_off';
                            const isOtherPaidLeaveHalf =
                              cell.status === 'P' &&
                              Boolean(approvedLeave?.isHalfDay) &&
                              approvedLeave?.leaveType !== 'comp_off';
                            const compOffDays = Number(cell.compOffDays) || 0;
                            const hasCompOff =
                              (cell.status === 'W' || cell.status === 'G') && compOffDays > 0;
                            const isHolidayDuty = cell.status === 'G' && (hasOt || hasTime || hasCompOff);
                            const isWeeklyDuty = cell.status === 'W' && (hasOt || hasTime || hasCompOff);
                            const isLateCell =
                              (cell.status === 'P' || cell.status === 'H') &&
                              (cell.lateMinutes || 0) > 0;
                            const cellSurfaceClass = isCompOffFull
                              ? 'bg-cyan-50 border-cyan-500 text-cyan-950 ring-1 ring-inset ring-cyan-200'
                              : isHolidayDuty
                                ? 'bg-violet-100 border-fuchsia-500 text-violet-950 ring-1 ring-inset ring-fuchsia-300'
                                : isWeeklyDuty
                                  ? 'bg-sky-100 border-teal-500 text-sky-950 ring-1 ring-inset ring-teal-300'
                                  : isLateCell
                                    ? 'bg-orange-50 border-orange-300 text-orange-900'
                                    : info.badgeBg;
                            const statusTooltipLabel = isCompOffFull
                              ? isEn
                                ? 'Compensatory Off (CO)'
                                : 'বদলি ছুটি (CO)'
                              : isHolidayDuty
                                ? isEn
                                  ? 'Public Holiday Duty (G)'
                                  : 'সরকারি ছুটির দিনে ডিউটি (G)'
                                : isWeeklyDuty
                                  ? isEn
                                    ? 'Weekly Off Duty (W)'
                                    : 'সাপ্তাহিক ছুটির দিনে ডিউটি (W)'
                                  : cell.status === 'L' && leaveMeta
                                    ? isEn
                                      ? `${leaveMeta.en} (L)`
                                      : `${leaveMeta.bn} (L)`
                                    : isEn
                                      ? info.en
                                      : info.bn;
                            const leaveTooltipExtra =
                              approvedLeave && (isCompOffHalf || isOtherPaidLeaveHalf) && leaveMeta
                                ? isEn
                                  ? ` + Half-Day ${leaveMeta.en}`
                                  : ` + অর্ধদিবস ${leaveMeta.bn}`
                                : '';
                            const leaveReasonTooltip = approvedLeave?.reason
                              ? ` | ${isEn ? 'Reason' : 'কারণ'}: ${approvedLeave.reason}`
                              : '';
                            const timeTooltip = hasTime
                              ? isEn
                                ? ` | IN: ${formatTimeDisplay12h(cell.inTime)} · OUT: ${formatTimeDisplay12h(
                                    cell.outTime
                                  )}`
                                : ` | ইন: ${formatTimeDisplay12h(cell.inTime)} · আউট: ${formatTimeDisplay12h(
                                    cell.outTime
                                  )}`
                              : '';
                            const lateTooltip = isLateCell
                              ? isEn
                                ? ` | Late: ${cell.lateMinutes}m`
                                : ` | বিলম্ব: ${cell.lateMinutes} মি.`
                              : '';
                            const showTimesInsteadOfP = cell.status === 'P' && hasTime;
                            return (
                              <td key={col.date} className="border-r border-slate-100 p-0.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleCellClick(emp, col)}
                                  title={`${col.date} (${getColWeekday(col)}): ${statusTooltipLabel}${leaveTooltipExtra} | ${shiftDesc}${timeTooltip}${lateTooltip}${
                                    hasCompOff
                                      ? ` | ${isEn ? 'Comp-Off Earned' : 'বদলি ছুটি জমা'}: +${compOffDays}${isEn ? 'd' : ' দিন'}`
                                      : ''
                                  }${
                                    hasOt ? ` | OT: ${formatHours(totalOtHours)} ${isEn ? 'hrs' : 'ঘ.'}` : ''
                                  }${leaveReasonTooltip}`}
                                  className={`relative flex ${compactMatrix ? 'min-h-[30px]' : 'min-h-[48px]'} w-full flex-col items-center justify-center rounded border px-0.5 py-1 transition-colors ${cellSurfaceClass} hover:opacity-85`}
                                >
                                  {compactMatrix ? (
                                    <>
                                      <span className="text-[11px] font-bold leading-none">
                                        {isCompOffFull ? 'CO' : cell.status}
                                      </span>
                                      {isHolidayDuty || isWeeklyDuty ? (
                                        <span
                                          className={`mt-0.5 text-[10px] font-bold leading-none ${
                                            isHolidayDuty ? 'text-fuchsia-700' : 'text-teal-700'
                                          }`}
                                          aria-hidden="true"
                                        >
                                          ★
                                        </span>
                                      ) : isCompOffHalf || isOtherPaidLeaveHalf ? (
                                        <span
                                          className="mt-0.5 text-[10px] font-bold leading-none text-cyan-700"
                                          aria-hidden="true"
                                        >
                                          ½
                                        </span>
                                      ) : (hasOt || isLateCell) ? (
                                        <span
                                          className={`mt-0.5 text-[10px] font-bold leading-none ${
                                            isLateCell ? 'text-orange-700' : 'text-teal-700'
                                          }`}
                                          aria-hidden="true"
                                        >
                                          {isLateCell && hasOt ? '•+' : isLateCell ? '•' : '+'}
                                        </span>
                                      ) : null}
                                    </>
                                  ) : isCompOffFull ? (
                                    <>
                                      <span className="text-[11px] font-extrabold leading-tight tracking-tight text-cyan-950">
                                        CO
                                      </span>
                                      <span className="text-[10px] font-semibold leading-tight text-cyan-800">
                                        {isEn ? 'Comp' : 'বদলি'}
                                      </span>
                                    </>
                                  ) : isHolidayDuty || isWeeklyDuty ? (
                                    <>
                                      <span className="text-[10px] font-extrabold leading-tight">
                                        {isHolidayDuty
                                          ? isEn
                                            ? 'G·Duty'
                                            : 'G·ডিউটি'
                                          : isEn
                                            ? 'W·Duty'
                                            : 'W·ডিউটি'}
                                      </span>
                                      {hasTime && (
                                        <span className="font-mono-num text-[9.5px] leading-tight opacity-85">
                                          {cell.inTime || '--:--'}
                                        </span>
                                      )}
                                      {hasCompOff ? (
                                        <span className="rounded bg-cyan-100 px-0.5 font-mono-num text-[9.5px] font-bold leading-tight text-cyan-900">
                                          {compOffDays === 0.5 ? 'CO+½' : 'CO+1'}
                                        </span>
                                      ) : hasOt ? (
                                        <span
                                          className={`font-mono-num text-[10px] font-bold leading-tight ${
                                            isHolidayDuty ? 'text-fuchsia-800' : 'text-teal-800'
                                          }`}
                                        >
                                          +{formatHours(totalOtHours)}h
                                        </span>
                                      ) : null}
                                    </>
                                  ) : showTimesInsteadOfP ? (
                                    <>
                                      <span className="font-mono-num text-[10px] font-bold leading-tight">
                                        {cell.inTime || '--:--'}
                                      </span>
                                      <span className="font-mono-num text-[10px] font-medium leading-tight opacity-85">
                                        {cell.outTime || '--:--'}
                                      </span>
                                      {isCompOffHalf || isOtherPaidLeaveHalf ? (
                                        <span className="rounded bg-cyan-100 px-0.5 text-[9.5px] font-bold leading-tight text-cyan-900">
                                          {isCompOffHalf ? 'CO½' : `${leaveMeta?.short || 'L'}½`}
                                        </span>
                                      ) : hasOt && isLateCell ? (
                                        <span className="font-mono-num text-[10px] font-bold leading-tight text-orange-800">
                                          +{formatHours(totalOtHours)}·L{cell.lateMinutes}
                                        </span>
                                      ) : hasOt ? (
                                        <span className="font-mono-num text-[10px] font-bold leading-tight text-teal-800">
                                          +{formatHours(totalOtHours)}
                                        </span>
                                      ) : isLateCell ? (
                                        <span className="font-mono-num text-[10px] font-bold leading-tight text-orange-800">
                                          L{cell.lateMinutes}
                                        </span>
                                      ) : null}
                                    </>
                                  ) : (
                                    <>
                                      <span className="text-[11px] font-bold leading-tight">
                                        {cell.status}
                                      </span>
                                      {isCompOffHalf || isOtherPaidLeaveHalf ? (
                                        <span className="rounded bg-cyan-100 px-0.5 text-[9.5px] font-bold leading-tight text-cyan-900">
                                          {isCompOffHalf ? 'CO½' : `${leaveMeta?.short || 'L'}½`}
                                        </span>
                                      ) : cell.status === 'L' && leaveMeta ? (
                                        <span className="font-mono-num text-[10px] font-semibold leading-tight text-indigo-700">
                                          {leaveMeta.short}
                                        </span>
                                      ) : hasOt && isLateCell ? (
                                        <span className="font-mono-num text-[10px] font-bold leading-tight text-orange-800">
                                          +{formatHours(totalOtHours)}·L{cell.lateMinutes}
                                        </span>
                                      ) : hasOt ? (
                                        <span className="font-mono-num text-[10px] font-semibold leading-tight text-slate-700">
                                          +{formatHours(totalOtHours)}
                                        </span>
                                      ) : isLateCell ? (
                                        <span className="font-mono-num text-[10px] font-bold leading-tight text-orange-800">
                                          L{cell.lateMinutes}
                                        </span>
                                      ) : hasTime ? (
                                        <>
                                          <span className="font-mono-num text-[10px] font-semibold leading-tight">
                                            {cell.inTime || '--:--'}
                                          </span>
                                          <span className="font-mono-num text-[10px] leading-tight opacity-85">
                                            {cell.outTime || '--:--'}
                                          </span>
                                        </>
                                      ) : cell.shiftCode ? (
                                        <span
                                          className={`font-mono-num text-[10px] font-semibold leading-tight ${
                                            cell.isNightShift
                                              ? 'text-indigo-700'
                                              : cell.isWeeklyOff
                                                ? 'text-sky-700'
                                                : 'text-slate-500'
                                          }`}
                                        >
                                          {cell.shiftCode}
                                        </span>
                                      ) : null}
                                    </>
                                  )}
                                </button>
                              </td>
                            );
                          })}
                          <td className="font-mono-num border-l border-slate-200 bg-slate-50/70 px-2 py-2 text-center font-semibold text-emerald-700">
                            {sum?.presentDays ?? 0}
                          </td>
                          <td className="font-mono-num bg-slate-50/70 px-2 py-2 text-center font-semibold text-rose-700">
                            {sum?.absentDays ?? 0}
                          </td>
                          <td className="font-mono-num bg-slate-50/70 px-2 py-2 text-center font-semibold text-amber-700">
                            {sum?.halfDays ?? 0}
                          </td>
                          <td className="font-mono-num bg-slate-50/70 px-2 py-2 text-center font-semibold text-sky-700">
                            {sum?.weeklyHolidayDays ?? 0}
                          </td>
                          <td className="font-mono-num bg-slate-50/70 px-2 py-2 text-center font-semibold text-indigo-700">
                            {sum?.paidLeaveDays ?? 0}
                          </td>
                          <td className="font-mono-num bg-slate-50/70 px-2 py-2 text-center font-semibold text-violet-700">
                            {sum?.publicHolidayDays ?? 0}
                          </td>
                          <td className="font-mono-num bg-slate-50/70 px-2 py-2 text-center font-semibold text-indigo-800">
                            {formatHours(sum?.nightShiftDays ?? 0)}
                          </td>
                          <td
                            className="font-mono-num bg-slate-50/70 px-2 py-2 text-center font-semibold text-orange-800"
                            title={
                              sum && sum.totalLateMinutes > 0
                                ? isEn
                                  ? `Total Late: ${sum.totalLateMinutes} min`
                                  : `মোট বিলম্ব: ${sum.totalLateMinutes} মিনিট`
                                : undefined
                            }
                          >
                            {sum?.lateDays ?? 0}
                          </td>
                          <td className="font-mono-num bg-slate-50/70 px-2 py-2 text-right font-semibold text-teal-800 whitespace-nowrap">
                            {formatHours(sum?.totalOtHours ?? 0)}
                          </td>
                          <td className="font-mono-num bg-slate-50/70 px-2.5 py-2 text-right font-bold text-slate-900 whitespace-nowrap">
                            {formatHours(sum?.effectivePresentDays ?? 0)} {isEn ? 'days' : 'দিন'}
                          </td>
                          <td className="bg-slate-50/70 px-2 py-2 text-center no-print">
                            <button
                              type="button"
                              disabled={!canManage || saving || monthConfig.isLocked || isRangeMode}
                              onClick={() => handleBulkEmployeePresent(emp.employeeId)}
                              title={
                                isRangeMode
                                  ? isEn
                                    ? 'Available in single-month mode'
                                    : 'একক মাস মোডে প্রযোজ্য'
                                  : isEn
                                    ? 'Mark all working days as Present (P) excluding weekly offs'
                                    : 'সাপ্তাহিক ছুটি বাদে সব দিন Present (P) করুন'
                              }
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
                            >
                              {isEn ? 'All P' : 'সব P'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {visibleEmployees.length > 0 && (
              <div className="px-3 pb-3 sm:px-4 print:hidden">
                <TablePagination
                  page={attPagination.page}
                  pageSize={attPagination.pageSize}
                  totalItems={attPagination.totalItems}
                  totalPages={attPagination.totalPages}
                  startIndex={attPagination.startIndex}
                  endIndex={attPagination.endIndex}
                  onPageChange={attPagination.setPage}
                  onPageSizeChange={attPagination.setPageSize}
                  isEn={isEn}
                  className="mt-0"
                />
              </div>
            )}
          </div>

          {/* Legend Footer */}
          <div className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-xs text-slate-600 flex flex-wrap items-center gap-x-5 gap-y-2 no-print">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <CalendarCheck className="h-4 w-4 text-teal-700" />
              {isEn ? 'Attendance Codes & Color Legend:' : 'হাজিরা কোড ও রঙ নির্দেশিকা:'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm border border-emerald-300 bg-emerald-100" />
              <strong>{isEn ? 'P / IN-OUT' : 'P / ইন-আউট'}</strong> ={' '}
              {isEn ? 'Present (On Time)' : 'উপস্থিত (সময়মতো)'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm border border-orange-300 bg-orange-100" />
              <strong>{isEn ? 'L<m> (e.g. L15)' : 'L<মি.> (যেমন L15)'}</strong> ={' '}
              {isEn ? 'Late (Orange)' : 'বিলম্ব (কমলা)'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm border border-rose-300 bg-rose-100" />
              <strong>A</strong> = {isEn ? 'Absent' : 'অনুপস্থিত (Absent)'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm border border-amber-300 bg-amber-100" />
              <strong>H</strong> = {isEn ? 'Half Day (0.5 day)' : 'অর্ধদিবস (০.৫ দিন)'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm border border-sky-300 bg-sky-100" />
              <strong>W</strong> = {isEn ? 'Weekly Off' : 'সাপ্তাহিক ছুটি'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm border border-indigo-300 bg-indigo-100" />
              <strong>L</strong> = {isEn ? 'Paid Leave (Indigo)' : 'সবেতন ছুটি (নীল)'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm border border-violet-300 bg-violet-100" />
              <strong>G</strong> = {isEn ? 'Public Holiday' : 'সরকারি ছুটি'}
            </span>
          </div>
        </>
      )}

      {/* Cell Edit Modal */}
      {cellModal.open && cellModal.employee && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  {cellModal.targetDateLabel || (isEn ? `Day ${cellModal.day}` : `তারিখ ${cellModal.day}`)} —{' '}
                  {isEn ? 'Edit Attendance, IN/OUT Time & OT' : 'হাজিরা, ইন/আউট টাইম ও OT সম্পাদনা'}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {cellModal.employee.employeeId} · {cellModal.employee.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCellModal((prev) => ({...prev, open: false}))}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCellModal} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {cellModalError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {cellModalError}
                  </div>
                )}
                {cellModalRoster && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                    <span className="font-semibold text-slate-600">
                      {isEn ? 'Assigned Roster:' : 'নির্ধারিত রোস্টার:'}
                    </span>
                    {cellModalRoster.isWeeklyOff ? (
                      <span className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-semibold text-sky-800">
                        {isEn ? 'OFF — Weekly Off' : 'OFF — সাপ্তাহিক ছুটি'}
                      </span>
                    ) : cellModalRoster.shift ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${
                          SHIFT_COLOR_STYLES[cellModalRoster.shift.colorKey].cellClass
                        }`}
                      >
                        {cellModalRoster.shift.isNightShift && <Moon className="h-3 w-3" />}
                        {cellModalRoster.shift.code} · {cellModalRoster.shift.name} (
                        {formatShiftTime12h(cellModalRoster.shift.startTime)}–
                        {formatShiftTime12h(cellModalRoster.shift.endTime)} · {isEn ? 'Grace' : 'গ্রেস'}{' '}
                        {cellModalRoster.shift.graceMinutes ?? 0}
                        {isEn ? 'm' : 'মি.'})
                      </span>
                    ) : (
                      <span className="text-slate-500">
                        {isEn ? 'Default 08:00–17:00 (Grace 15m)' : 'ডিফল্ট ০৮:০০–১৭:০০ (গ্রেস ১৫মি.)'}
                      </span>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    {isEn ? 'Select Attendance Status' : 'হাজিরার অবস্থা নির্বাচন করুন'}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(['P', 'A', 'H', 'W', 'L', 'G'] as AttendanceStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleCellModalStatusClick(st)}
                        className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                          cellModal.status === st
                            ? 'border-teal-700 bg-teal-50 text-teal-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {isEn ? ATTENDANCE_STATUS_INFO[st].en : ATTENDANCE_STATUS_INFO[st].bn}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Comp-Off vs OT Selector for Weekly Off / Roster Off / Public Holiday */}
                {(cellModal.status === 'W' || cellModal.status === 'G') && (
                  <div className="rounded-lg border border-cyan-200 bg-cyan-50/70 p-3 space-y-2.5">
                    <div>
                      <div className="text-xs font-semibold text-cyan-950">
                        {isEn
                          ? 'Duty Compensation: OT or Compensatory Off?'
                          : 'ছুটির দিনের ডিউটির বিনিময়: OT নাকি বদলি ছুটি (Comp-Off)?'}
                      </div>
                      <p className="mt-0.5 text-[11px] text-cyan-900/80">
                        {cellModal.status === 'G'
                          ? isEn
                            ? 'Public Holiday duty — credit directly to Comp-Off instead of paying OT.'
                            : 'সরকারি ছুটির দিনের ডিউটি — OT-এর বদলে সরাসরি বদলি ছুটি হিসেবে জমা রাখুন।'
                          : cellModalRoster?.isOverride && cellModalRoster.isWeeklyOff
                            ? isEn
                              ? 'Roster-assigned weekly off duty — works for any designated off day, not just Friday.'
                              : 'রোস্টার নির্ধারিত সাপ্তাহিক ছুটির ডিউটি — শুধু শুক্রবার নয়, কর্মীর যেকোনো নির্ধারিত ছুটির দিনের জন্য প্রযোজ্য।'
                            : isEn
                              ? 'Weekly off duty — credit to Comp-Off balance (automatically adjusts any advance due leave).'
                              : 'সাপ্তাহিক ছুটির দিনের ডিউটি — বদলি ছুটি হিসেবে জমা হবে (আগে নেওয়া পাওনা ছুটির সাথেও অটো সমন্বয় হবে)।'}
                      </p>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        {val: 0, en: 'Keep as OT', bn: 'OT হিসেবে'},
                        {val: 0.5, en: 'Comp-Off +0.5d', bn: 'বদলি +০.৫ দিন'},
                        {val: 1, en: 'Comp-Off +1d', bn: 'বদলি +১ দিন'},
                      ].map((opt) => {
                        const active = cellModal.compOffDays === opt.val;
                        return (
                          <button
                            key={opt.val}
                            type="button"
                            onClick={() =>
                              setCellModal((prev) => ({
                                ...prev,
                                compOffDays: opt.val,
                                ...(opt.val > 0
                                  ? {regularOtHours: '0', holidayOtHours: '0', manualOt: false}
                                  : {}),
                              }))
                            }
                            className={`rounded-lg border px-2 py-2 text-center text-[11px] font-semibold transition-colors ${
                              active
                                ? opt.val > 0
                                  ? 'border-cyan-700 bg-cyan-700 text-white'
                                  : 'border-slate-700 bg-slate-800 text-white'
                                : 'border-cyan-200 bg-white text-cyan-950 hover:bg-cyan-100/60'
                            }`}
                          >
                            {isEn ? opt.en : opt.bn}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* IN & OUT Time Inputs */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-teal-700" />
                      {isEn
                        ? 'IN & OUT Time (Auto Late & OT)'
                        : 'ইন ও আউট টাইম (স্বয়ংক্রিয় লেট ও OT)'}
                    </span>
                    <div className="flex items-center gap-3">
                      {cellModal.status !== 'A' && (!cellModal.inTime || !cellModal.outTime) && (
                        <button
                          type="button"
                          onClick={fillCellModalShiftDefaultTimes}
                          className="text-[11px] font-medium text-teal-700 hover:underline"
                        >
                          {isEn ? 'Fill Shift Time' : 'শিফট টাইম বসান'}
                        </button>
                      )}
                      {cellModal.status !== 'A' && (cellModal.inTime || cellModal.outTime) && (
                        <button
                          type="button"
                          onClick={() =>
                            setCellModal((prev) => ({
                              ...prev,
                              inTime: '',
                              outTime: '',
                              regularOtHours: '0',
                              holidayOtHours: '0',
                              manualOt: false,
                            }))
                          }
                          className="text-[11px] font-medium text-rose-600 hover:underline"
                        >
                          {isEn ? 'Clear Times' : 'সময় পরিষ্কার'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        {isEn ? 'IN Time' : 'ইন টাইম (IN Time)'}
                      </label>
                      <input
                        type="time"
                        disabled={cellModal.status === 'A'}
                        value={cellModal.status === 'A' ? '' : cellModal.inTime}
                        onChange={(e) => updateCellModalTime('inTime', e.target.value)}
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        {isEn ? 'OUT Time' : 'আউট টাইম (OUT Time)'}
                      </label>
                      <input
                        type="time"
                        disabled={cellModal.status === 'A'}
                        value={cellModal.status === 'A' ? '' : cellModal.outTime}
                        onChange={(e) => updateCellModalTime('outTime', e.target.value)}
                        className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                      />
                    </div>
                  </div>

                  {cellModalMetrics && cellModal.status !== 'A' && (cellModal.inTime || cellModal.outTime) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2.5 text-xs">
                      <div className="flex items-center gap-2">
                        {cellModalMetrics.lateMinutes > 0 ? (
                          <span className="inline-flex items-center gap-1 font-mono-num font-semibold text-amber-800">
                            <AlertCircle className="h-3.5 w-3.5 text-amber-600" />
                            {isEn ? 'Late: ' : 'বিলম্ব: '}
                            {formatLateMinutes(cellModalMetrics.lateMinutes, settings.language)}
                          </span>
                        ) : cellModal.inTime && (cellModal.status === 'P' || cellModal.status === 'H') ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {isEn ? 'Present On Time' : 'সময়মতো উপস্থিত'}
                          </span>
                        ) : null}
                      </div>
                      {cellModal.inTime && cellModal.outTime && (
                        <div className="font-mono-num text-slate-700">
                          {isEn ? 'Net Worked: ' : 'নিট কর্মঘণ্টা: '}
                          <strong>
                            {formatWorkedMinutes(cellModalMetrics.workedMinutes, settings.language)}
                          </strong>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-slate-700">
                        {isEn ? 'Regular OT (hrs)' : 'Regular OT (ঘণ্টা)'}
                      </label>
                      {cellModal.manualOt && cellModal.inTime && cellModal.outTime && cellModalMetrics && (
                        <button
                          type="button"
                          onClick={() =>
                            setCellModal((prev) => ({
                              ...prev,
                              regularOtHours: String(cellModalMetrics.regularOtHours),
                              holidayOtHours: String(cellModalMetrics.holidayOtHours),
                              manualOt: false,
                            }))
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                        >
                          <RotateCcw className="h-3 w-3" />
                          {isEn ? 'Auto Calculate' : 'অটো হিসাব'}
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      min="0"
                      max="24"
                      step="0.25"
                      disabled={cellModal.status === 'A'}
                      value={cellModal.status === 'A' ? '0' : cellModal.regularOtHours}
                      onChange={(e) => {
                        const v = e.target.value;
                        const num = Number(v) || 0;
                        setCellModal((prev) => ({
                          ...prev,
                          regularOtHours: v,
                          manualOt: true,
                          ...(num > 0 ? {compOffDays: 0} : {}),
                        }));
                      }}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Holiday OT (hrs)' : 'Holiday OT (ঘণ্টা)'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="24"
                      step="0.25"
                      disabled={cellModal.status === 'A'}
                      value={cellModal.status === 'A' ? '0' : cellModal.holidayOtHours}
                      onChange={(e) => {
                        const v = e.target.value;
                        const num = Number(v) || 0;
                        setCellModal((prev) => ({
                          ...prev,
                          holidayOtHours: v,
                          manualOt: true,
                          ...(num > 0 ? {compOffDays: 0} : {}),
                        }));
                      }}
                      className="font-mono-num mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none disabled:bg-slate-100"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  {isEn
                    ? 'Note: Entering IN/OUT times auto-calculates OT based on shift rules; you can manually adjust and save if needed.'
                    : 'দ্রষ্টব্য: ইন-আউট সময় দিলে শিফট অনুযায়ী OT স্বয়ংক্রিয়ভাবে বসে; প্রয়োজনে সরাসরি পরিবর্তন করে সেভ করতে পারবেন।'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 border-t border-slate-200 bg-white px-4 py-3.5 sm:flex sm:items-center sm:justify-end sm:gap-3 sm:px-5">
                <button
                  type="button"
                  onClick={() => setCellModal((prev) => ({...prev, open: false}))}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 transition-colors"
                >
                  {saving ? (isEn ? 'Saving...' : 'সংরক্ষণ হচ্ছে...') : isEn ? 'Save' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <PunchImportModal
        open={punchImportOpen}
        settings={settings}
        employees={employees}
        monthConfig={monthConfig}
        shifts={shifts}
        rosterEntries={rosterEntries}
        onClose={() => setPunchImportOpen(false)}
        onSuccess={onRefresh}
      />

      <AttendanceImportModal
        open={attendanceImportOpen}
        settings={settings}
        monthConfig={monthConfig}
        employees={employees}
        visibleEmployees={visibleEmployees}
        attendance={attendance}
        shifts={shifts}
        rosterEntries={rosterEntries}
        lockedMonthSet={lockedMonthSet}
        isRangeMode={isRangeMode}
        onClose={() => setAttendanceImportOpen(false)}
        onSuccess={async ({updatedCount, skippedCount}) => {
          await onRefresh();
          if (appliedRange) {
            await fetchRangeReport(appliedRange.startDate, appliedRange.endDate);
          }
          setSyncMsg(
            isEn
              ? skippedCount > 0
                ? `Excel/CSV import complete: ${updatedCount} entry(ies) saved and ${skippedCount} existing day(s) preserved.`
                : `Excel/CSV import complete: ${updatedCount} attendance entry(ies) saved successfully.`
              : skippedCount > 0
                ? `Excel/CSV ইমপোর্ট সম্পন্ন: ${updatedCount}টি এন্ট্রি সংরক্ষিত ও ${skippedCount}টি বিদ্যমান দিন অপরিবর্তিত রাখা হয়েছে।`
                : `Excel/CSV ইমপোর্ট সম্পন্ন: ${updatedCount}টি হাজিরা এন্ট্রি সফলভাবে সংরক্ষণ করা হয়েছে।`
          );
        }}
      />

      <ConfirmDialog
        open={clearFutureConfirmOpen}
        title={isEn ? 'Clear Advance Future Attendance?' : 'ভবিষ্যতের অগ্রিম হাজিরা মুছতে চান?'}
        message={
          isEn
            ? 'Warning: This will delete all advance attendance records stored in the database from tomorrow through the end of the month. Those days will revert to empty/pending (--).'
            : `সতর্কতা: এটি আজকের পরবর্তী দিনগুলো (আগামীকাল থেকে মাস শেষ) পর্যন্ত ডেটাবেসে সংরক্ষিত সমস্ত অগ্রিম হাজিরা রেকর্ড মুছে ফেলবে। দিনগুলো খালি/অপেক্ষমান (--) অবস্থায় ফিরে যাবে।`
        }
        confirmLabel={isEn ? 'Yes, Clear' : 'হ্যাঁ, মুছে ফেলুন'}
        danger={true}
        loading={saving}
        language={settings.language}
        onConfirm={handleClearFutureAttendance}
        onCancel={() => setClearFutureConfirmOpen(false)}
      />
    </div>
  );
}
