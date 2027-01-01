import {
  CalendarRange,
  CheckCircle2,
  Clock,
  Copy,
  Lock,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import type {PageSizeOption} from '../hooks/usePagination';
import TablePagination from './TablePagination';
import {apiFetch} from '../utils/authClient';
import {
  BENGALI_WEEKDAYS_SHORT,
  ENGLISH_WEEKDAYS_SHORT,
  formatBDT,
  formatHours,
  formatMonthLabel,
  formatShiftTime12h,
  getCurrencySymbol,
  SHIFT_COLOR_STYLES,
} from '../shared/formatters';
import {
  calculateEmployeeRosterNightSummary,
  getMonthCalendarStats,
  resolveEmployeeDayRoster,
  type AppSettings,
  type AttendanceRecord,
  type Employee,
  type MonthConfig,
  type RosterEntry,
  type ShiftColorKey,
  type ShiftDefinition,
} from '../shared/payrollEngine';

import ClickableWorkerTrigger from './ClickableWorkerTrigger';

interface RosterPanelProps {
  settings: AppSettings;
  employees: Employee[];
  monthConfig: MonthConfig;
  shifts: ShiftDefinition[];
  rosterEntries: RosterEntry[];
  attendance: AttendanceRecord[];
  readOnly?: boolean;
  initialSearch?: string;
  deepLinkNonce?: number;
  onRefresh: () => Promise<void>;
  onNavigateToSettings?: (tab: 'shifts') => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

type RosterViewMode = 'weekly' | 'monthly';
type RosterClickMode = 'MODAL' | 'OFF' | 'RESET' | number; // number = shiftId

export default function RosterPanel({
  settings,
  employees,
  monthConfig,
  shifts,
  rosterEntries,
  attendance,
  readOnly = false,
  initialSearch,
  deepLinkNonce,
  onRefresh,
  onNavigateToSettings,
  onOpenEmployeeProfile,
}: RosterPanelProps) {
  const isEn = settings.language === 'en';
  const isRosterReadOnly = monthConfig.isLocked || readOnly;
  const currSym = getCurrencySymbol(settings.currency);
  const [viewMode, setViewMode] = useState<RosterViewMode>('weekly');
  const [selectedWeek, setSelectedWeek] = useState(1);
  const [search, setSearch] = useState(() => initialSearch || '');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [shiftFilter, setShiftFilter] = useState('ALL');
  const [clickMode, setClickMode] = useState<RosterClickMode>('MODAL');

  useEffect(() => {
    if (deepLinkNonce && initialSearch !== undefined) {
      setSearch(initialSearch);
    }
  }, [deepLinkNonce, initialSearch]);

  const [bulkScope, setBulkScope] = useState<'week' | 'day'>('week');
  const [bulkDay, setBulkDay] = useState(1);
  const [bulkTarget, setBulkTarget] = useState<string>('OFF'); // 'OFF' or shiftId string

  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [cellModalError, setCellModalError] = useState('');

  // Single cell modal state
  const [cellModal, setCellModal] = useState<{
    open: boolean;
    employee: Employee | null;
    day: number;
    mode: 'shift' | 'off';
    shiftId: string;
    note: string;
  }>({
    open: false,
    employee: null,
    day: 1,
    mode: 'shift',
    shiftId: '',
    note: '',
  });

  useEscapeKey(cellModal.open && !saving, () => setCellModal((prev) => ({...prev, open: false})));

  const calStats = getMonthCalendarStats(
    monthConfig.year,
    monthConfig.month,
    monthConfig.weeklyHolidays,
    monthConfig.payableDaysMode,
    monthConfig.customPayableDays
  );

  const allDays = useMemo(
    () => Array.from({length: calStats.totalCalendarDays}, (_, i) => i + 1),
    [calStats.totalCalendarDays]
  );

  const weeks = useMemo(() => {
    const list: {weekNum: number; start: number; end: number; days: number[]}[] = [];
    let start = 1;
    let weekNum = 1;
    while (start <= calStats.totalCalendarDays) {
      const end = Math.min(calStats.totalCalendarDays, start + 6);
      list.push({
        weekNum,
        start,
        end,
        days: Array.from({length: end - start + 1}, (_, idx) => start + idx),
      });
      start = end + 1;
      weekNum++;
    }
    return list;
  }, [calStats.totalCalendarDays]);

  const activeWeek = weeks.find((w) => w.weekNum === selectedWeek) || weeks[0];
  const visibleDays = viewMode === 'weekly' && activeWeek ? activeWeek.days : allDays;

  const shiftById = useMemo(() => {
    const map = new Map<number, ShiftDefinition>();
    shifts.forEach((s) => map.set(s.id, s));
    return map;
  }, [shifts]);

  const rosterByEmpDay = useMemo(() => {
    const map = new Map<string, RosterEntry>();
    for (const r of rosterEntries) {
      map.set(`${r.employeeId}__${r.day}`, r);
    }
    return map;
  }, [rosterEntries]);

  const rosterByEmp = useMemo(() => {
    const map = new Map<string, RosterEntry[]>();
    for (const r of rosterEntries) {
      const list = map.get(r.employeeId);
      if (list) list.push(r);
      else map.set(r.employeeId, [r]);
    }
    return map;
  }, [rosterEntries]);

  const attendanceByEmp = useMemo(() => {
    const map = new Map<string, AttendanceRecord[]>();
    for (const rec of attendance) {
      const list = map.get(rec.employeeId);
      if (list) list.push(rec);
      else map.set(rec.employeeId, [rec]);
    }
    return map;
  }, [attendance]);

  const [debouncedSearch, setDebouncedSearch] = useState(() => (initialSearch || '').trim());
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(25);
  const [serverEmployees, setServerEmployees] = useState<Employee[]>(() =>
    employees.filter((e) => e.status === 'Active').slice(0, 25)
  );
  const [serverRosterEntries, setServerRosterEntries] = useState<RosterEntry[] | null>(null);
  const [serverAttendance, setServerAttendance] = useState<AttendanceRecord[] | null>(null);
  const [serverTotal, setServerTotal] = useState<number>(() =>
    employees.filter((e) => e.status === 'Active').length
  );
  const [serverTotalPages, setServerTotalPages] = useState<number>(() =>
    Math.max(1, Math.ceil(employees.filter((e) => e.status === 'Active').length / 25))
  );
  const [serverDepartments, setServerDepartments] = useState<string[]>([]);
  const [isLoadingPage, setIsLoadingPage] = useState<boolean>(false);
  const rosterAbortRef = useRef<AbortController | null>(null);
  const rosterReqSeqRef = useRef<number>(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [search]);

  const rosterResetKey = `${monthConfig.monthKey}|${viewMode}|${selectedWeek}|${debouncedSearch}|${deptFilter}|${shiftFilter}`;
  const prevResetKeyRef = useRef<string>(rosterResetKey);
  useEffect(() => {
    if (prevResetKeyRef.current !== rosterResetKey) {
      prevResetKeyRef.current = rosterResetKey;
      setPage(1);
    }
  }, [rosterResetKey]);

  useEffect(() => {
    const controller = new AbortController();
    rosterAbortRef.current?.abort();
    rosterAbortRef.current = controller;
    const seq = ++rosterReqSeqRef.current;

    const params = new URLSearchParams({
      year: String(monthConfig.year),
      month: String(monthConfig.month),
      page: String(page),
      pageSize: String(pageSize),
    });
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (deptFilter !== 'ALL') params.set('department', deptFilter);
    if (shiftFilter !== 'ALL') params.set('shift', shiftFilter);

    setIsLoadingPage(true);
    apiFetch(`/api/roster/paged?${params.toString()}`, {signal: controller.signal})
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          employees: Employee[];
          rosterEntries: RosterEntry[];
          attendance: AttendanceRecord[];
          total: number;
          page: number;
          totalPages: number;
          departments?: string[];
        };
        if (seq !== rosterReqSeqRef.current) return;
        setServerEmployees(Array.isArray(data.employees) ? data.employees : []);
        setServerRosterEntries(Array.isArray(data.rosterEntries) ? data.rosterEntries : []);
        setServerAttendance(Array.isArray(data.attendance) ? data.attendance : []);
        setServerTotal(Number(data.total) || 0);
        setServerTotalPages(Math.max(1, Number(data.totalPages) || 1));
        if (Array.isArray(data.departments)) setServerDepartments(data.departments);
        if (typeof data.page === 'number' && data.page !== page) setPage(data.page);
      })
      .catch((err) => {
        if (err instanceof Error && err.name === 'AbortError') return;
      })
      .finally(() => {
        if (seq === rosterReqSeqRef.current) setIsLoadingPage(false);
      });

    return () => controller.abort();
  }, [
    monthConfig.year,
    monthConfig.month,
    page,
    pageSize,
    debouncedSearch,
    deptFilter,
    shiftFilter,
    employees,
    rosterEntries,
    attendance,
  ]);

  const activeRosterSource = serverRosterEntries ?? rosterEntries;
  const activeAttendanceSource = serverAttendance ?? attendance;

  const pagedRosterByEmpDay = useMemo(() => {
    const map = new Map<string, RosterEntry>();
    for (const r of activeRosterSource) {
      map.set(`${r.employeeId}__${r.day}`, r);
    }
    return map;
  }, [activeRosterSource]);

  const pagedRosterByEmp = useMemo(() => {
    const map = new Map<string, RosterEntry[]>();
    for (const r of activeRosterSource) {
      const list = map.get(r.employeeId);
      if (list) list.push(r);
      else map.set(r.employeeId, [r]);
    }
    return map;
  }, [activeRosterSource]);

  const pagedAttendanceByEmp = useMemo(() => {
    const map = new Map<string, AttendanceRecord[]>();
    for (const rec of activeAttendanceSource) {
      const list = map.get(rec.employeeId);
      if (list) list.push(rec);
      else map.set(rec.employeeId, [rec]);
    }
    return map;
  }, [activeAttendanceSource]);

  const departments = useMemo(() => {
    const s = new Set<string>(serverDepartments);
    employees.forEach((e) => s.add(e.department));
    return Array.from(s);
  }, [serverDepartments, employees]);

  const visibleEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (e.status !== 'Active') return false;
      if (deptFilter !== 'ALL' && e.department !== deptFilter) return false;
      if (shiftFilter === 'UNASSIGNED' && e.defaultShiftId != null) return false;
      if (
        shiftFilter !== 'ALL' &&
        shiftFilter !== 'UNASSIGNED' &&
        String(e.defaultShiftId ?? '') !== shiftFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        e.employeeId.toLowerCase().includes(q) ||
        e.name.toLowerCase().includes(q) ||
        e.section.toLowerCase().includes(q)
      );
    });
  }, [employees, search, deptFilter, shiftFilter]);

  const tableScrollRef = useRef<HTMLDivElement>(null);

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const clamped = Math.min(Math.max(1, nextPage), serverTotalPages);
      setPage(clamped);
      if (tableScrollRef.current && tableScrollRef.current.scrollTop > 0) {
        tableScrollRef.current.scrollTop = 0;
      }
    },
    [serverTotalPages]
  );

  const handlePageSizeChange = useCallback((nextSize: PageSizeOption) => {
    setPageSize(nextSize);
    setPage(1);
    if (tableScrollRef.current && tableScrollRef.current.scrollTop > 0) {
      tableScrollRef.current.scrollTop = 0;
    }
  }, []);

  const startIndex = serverTotal === 0 || pageSize === 'all' ? 0 : (page - 1) * pageSize;
  const endIndex =
    serverTotal === 0
      ? 0
      : pageSize === 'all'
        ? serverTotal
        : Math.min(serverTotal, startIndex + serverEmployees.length);

  const totalNightSummary = useMemo(() => {
    let totalNightShifts = 0;
    let totalNightAllowance = 0;
    for (const emp of visibleEmployees) {
      const empRoster = rosterByEmp.get(emp.employeeId) || [];
      const summary = calculateEmployeeRosterNightSummary({
        employee: emp,
        config: monthConfig,
        attendanceList: attendanceByEmp.get(emp.employeeId) || [],
        rosterEntries: empRoster,
        shifts,
      });
      totalNightShifts += summary.nightShiftCount;
      totalNightAllowance += summary.nightAllowanceAmount;
    }
    return {
      totalNightShifts: Math.round(totalNightShifts * 100) / 100,
      totalNightAllowance: Math.round(totalNightAllowance * 100) / 100,
    };
  }, [visibleEmployees, rosterByEmp, monthConfig, attendanceByEmp, shifts]);

  const handleCellClick = async (emp: Employee, day: number) => {
    setErrorMsg('');
    setStatusMsg('');
    if (isRosterReadOnly) {
      setErrorMsg(
        readOnly
          ? isEn
            ? 'You have view-only access to the roster.'
            : 'রোস্টার শুধু দেখার অনুমতি রয়েছে।'
          : isEn
            ? 'This month is locked. Unlock it to modify the roster.'
            : 'এই মাসটি লক করা আছে। রোস্টার পরিবর্তন করতে আনলক করুন।'
      );
      return;
    }

    const resolved = resolveEmployeeDayRoster({
      year: monthConfig.year,
      month: monthConfig.month,
      day,
      employee: emp,
      monthWeeklyHolidays: monthConfig.weeklyHolidays,
      rosterEntry: pagedRosterByEmpDay.get(`${emp.employeeId}__${day}`),
      shiftById,
    });

    if (clickMode === 'MODAL') {
      setCellModalError('');
      setCellModal({
        open: true,
        employee: emp,
        day,
        mode: resolved.isWeeklyOff ? 'off' : 'shift',
        shiftId: resolved.shift ? String(resolved.shift.id) : shifts[0] ? String(shifts[0].id) : '',
        note: resolved.note || '',
      });
      return;
    }

    setSaving(true);
    try {
      if (clickMode === 'RESET') {
        const res = await apiFetch('/api/roster/cell', {
          method: 'DELETE',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            monthKey: monthConfig.monthKey,
            employeeId: emp.employeeId,
            day,
          }),
        });
        const data = (await res.json()) as {error?: string};
        if (!res.ok) {
          setErrorMsg(data.error || (isEn ? 'Failed to reset roster.' : 'রোস্টার রিসেট করা যায়নি।'));
          return;
        }
        await onRefresh();
        return;
      }

      const isOff = clickMode === 'OFF';
      const res = await apiFetch('/api/roster/cell', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: monthConfig.monthKey,
          employeeId: emp.employeeId,
          day,
          shiftId: isOff ? null : clickMode,
          isWeeklyOff: isOff,
          note: '',
          autoSync: true,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErrorMsg(data.error || (isEn ? 'Failed to update roster.' : 'রোস্টার আপডেট করা যায়নি।'));
        return;
      }
      await onRefresh();
    } catch {
      setErrorMsg(isEn ? 'Network error while updating roster.' : 'নেটওয়ার্ক ত্রুটি: রোস্টার আপডেট করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCellModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!cellModal.employee) return;
    setSaving(true);
    setCellModalError('');
    try {
      const isOff = cellModal.mode === 'off';
      const res = await apiFetch('/api/roster/cell', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: monthConfig.monthKey,
          employeeId: cellModal.employee.employeeId,
          day: cellModal.day,
          shiftId: isOff ? null : cellModal.shiftId ? Number(cellModal.shiftId) : null,
          isWeeklyOff: isOff,
          note: cellModal.note.trim(),
          autoSync: true,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setCellModalError(data.error || (isEn ? 'Failed to save roster.' : 'রোস্টার সংরক্ষণ করা যায়নি।'));
        return;
      }
      setCellModal((prev) => ({...prev, open: false}));
      await onRefresh();
    } catch {
      setCellModalError(isEn ? 'Network error while saving roster.' : 'নেটওয়ার্ক ত্রুটি: রোস্টার সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleResetCellFromModal = async () => {
    if (!cellModal.employee) return;
    setSaving(true);
    setCellModalError('');
    try {
      const res = await apiFetch('/api/roster/cell', {
        method: 'DELETE',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: monthConfig.monthKey,
          employeeId: cellModal.employee.employeeId,
          day: cellModal.day,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setCellModalError(data.error || (isEn ? 'Reset failed.' : 'রিসেট করা যায়নি।'));
        return;
      }
      setCellModal((prev) => ({...prev, open: false}));
      await onRefresh();
    } catch {
      setCellModalError(isEn ? 'Network error while resetting roster.' : 'নেটওয়ার্ক ত্রুটি: রোস্টার রিসেট করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkRoster = async (mode: 'apply_defaults' | 'copy_week1' | 'assign_days') => {
    if (isRosterReadOnly) {
      setErrorMsg(isEn ? 'Roster is read-only.' : 'রোস্টার পরিবর্তনযোগ্য নয়।');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      let targetEmpIds = visibleEmployees.map((e) => e.employeeId);
      const idParams = new URLSearchParams({
        year: String(monthConfig.year),
        month: String(monthConfig.month),
        idsOnly: '1',
      });
      if (debouncedSearch) idParams.set('search', debouncedSearch);
      if (deptFilter !== 'ALL') idParams.set('department', deptFilter);
      if (shiftFilter !== 'ALL') idParams.set('shift', shiftFilter);
      const idRes = await apiFetch(`/api/roster/paged?${idParams.toString()}`);
      if (idRes.ok) {
        const idData = (await idRes.json()) as {employeeIds?: string[]};
        if (Array.isArray(idData.employeeIds)) {
          targetEmpIds = idData.employeeIds;
        }
      }
      const daysToApply =
        mode === 'assign_days'
          ? bulkScope === 'week' && activeWeek
            ? activeWeek.days
            : [bulkDay]
          : undefined;
      const isOff = bulkTarget === 'OFF';
      const shiftId = !isOff ? Number(bulkTarget) : null;

      const res = await apiFetch('/api/roster/bulk', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          year: monthConfig.year,
          month: monthConfig.month,
          mode,
          employeeIds: targetEmpIds,
          days: daysToApply,
          isWeeklyOff: isOff,
          shiftId,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setErrorMsg(
          data.error || (isEn ? 'Bulk roster update failed.' : 'বাল্ক রোস্টার আপডেট ব্যর্থ হয়েছে।')
        );
        return;
      }
      setStatusMsg(
        mode === 'apply_defaults'
          ? isEn
            ? 'Roster generated from employee default shifts and off days.'
            : 'কর্মীদের ডিফল্ট শিফট ও ছুটি অনুযায়ী রোস্টার পূরণ করা হয়েছে।'
          : mode === 'copy_week1'
            ? isEn
              ? 'Week 1 roster pattern copied to the entire month.'
              : '১ম সপ্তাহের রোস্টার প্যাটার্ন পুরো মাসে কপি করা হয়েছে।'
            : isEn
              ? 'Roster applied to the selected days.'
              : 'নির্বাচিত দিনগুলোতে রোস্টার প্রয়োগ করা হয়েছে।'
      );
      await onRefresh();
    } catch {
      setErrorMsg(isEn ? 'Network error during bulk roster update.' : 'নেটওয়ার্ক ত্রুটি: বাল্ক রোস্টার আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncToAttendanceAndPayroll = async () => {
    if (isRosterReadOnly) {
      setErrorMsg(isEn ? 'Roster is read-only.' : 'রোস্টার পরিবর্তনযোগ্য নয়।');
      return;
    }
    setSyncing(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiFetch('/api/roster/sync-attendance', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          year: monthConfig.year,
          month: monthConfig.month,
          syncHolidays: true,
          syncNightAllowance: true,
          overwriteManualAttendance: false,
        }),
      });
      const data = (await res.json()) as {
        updatedAttendanceCells?: number;
        updatedNightEmployees?: number;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(
          data.error ||
            (isEn
              ? 'Failed to sync attendance and night allowance.'
              : 'হাজিরা ও নাইট ভাতা সিঙ্ক করা যায়নি।')
        );
        return;
      }
      setStatusMsg(
        isEn
          ? `Roster sync complete: ${data.updatedAttendanceCells ?? 0} attendance holiday/status cells and night allowance for ${data.updatedNightEmployees ?? 0} employee(s) updated.`
          : `রোস্টার সিঙ্ক সম্পন্ন: হাজিরায় ${data.updatedAttendanceCells ?? 0}টি সাপ্তাহিক ছুটি/উপস্থিতি এবং ${data.updatedNightEmployees ?? 0} জন কর্মীর নাইট ভাতা আপডেট হয়েছে।`
      );
      await onRefresh();
    } catch {
      setErrorMsg(
        isEn
          ? 'Network error while syncing attendance and night allowance.'
          : 'নেটওয়ার্ক ত্রুটি: হাজিরা ও নাইট ভাতা সিঙ্ক করা যায়নি।'
      );
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Shift Summary Card with Settings Link */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-teal-700" />
              <h3 className="text-base font-bold text-slate-900">
                {isEn ? 'Work Shifts & Schedule (Shift Summary)' : 'কাজের শিফট ও সময়সূচি (Shift Summary)'}
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {isEn
                ? `${shifts.length} active shift(s) · Assigned to employees in the roster. Manage shifts, grace periods, or staff assignments in Settings.`
                : `মোট ${shifts.length}টি সক্রিয় শিফট · রোস্টারে কর্মীদের এই শিফটগুলো নির্ধারিত হয়। নতুন শিফট তৈরি, গ্রেস টাইম বা কর্মী বরাদ্দ করতে সেটিংস ব্যবহার করুন।`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateToSettings?.('shifts')}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-teal-600 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 hover:border-teal-700 transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <Sliders className="h-4 w-4 text-teal-700" />
            {isEn ? 'Manage Shifts in Settings' : 'সেটিংস থেকে শিফট পরিচালনা করুন'}
          </button>
        </div>

        {shifts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
            <p className="text-sm text-slate-600">
              {isEn ? 'No shifts created yet.' : 'এখনো কোনো শিফট তৈরি করা হয়নি।'}
            </p>
            <button
              type="button"
              onClick={() => onNavigateToSettings?.('shifts')}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
            >
              <Sliders className="h-4 w-4" />
              {isEn ? 'Add Shifts in Settings' : 'সেটিংসে শিফট যোগ করুন'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {shifts.map((shift) => {
              const style = SHIFT_COLOR_STYLES[shift.colorKey] || SHIFT_COLOR_STYLES.teal;
              return (
                <div
                  key={shift.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`inline-flex items-center justify-center rounded border px-2 py-0.5 font-mono-num text-xs font-bold shrink-0 ${style.cellClass}`}
                    >
                      {shift.code}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">{shift.name}</div>
                      <div className="font-mono-num text-[11px] text-slate-600 truncate">
                        {formatShiftTime12h(shift.startTime)} – {formatShiftTime12h(shift.endTime)}
                        {shift.graceMinutes
                          ? isEn
                            ? ` · Grace ${shift.graceMinutes}m`
                            : ` · গ্রেস ${shift.graceMinutes}মি.`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col items-end shrink-0 text-right">
                    <span className="font-mono-num text-xs font-bold text-slate-800">
                      {shift.employeeCount ?? 0} {isEn ? 'staff' : 'জন'}
                    </span>
                    {shift.isNightShift ? (
                      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-indigo-700">
                        <Moon className="h-3 w-3" />
                        {currSym}
                        {shift.nightAllowanceRate}/{isEn ? 'night' : 'রাত'}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-500">
                        {isEn ? 'Day Shift' : 'দিন শিফট'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Roster Toolbar & Sync Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {isEn ? 'Weekly & Monthly Roster Chart' : 'সাপ্তাহিক ও মাসিক রোস্টার চার্ট'} —{' '}
              {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
            </h3>
            <p className="text-xs text-slate-500">
              {isEn
                ? 'Click any employee cell to switch shifts or assign a Weekly Off (OFF).'
                : 'যেকোনো কর্মীর যেকোনো তারিখে ক্লিক করে শিফট বদলি বা সাপ্তাহিক ছুটি (OFF) নির্ধারণ করুন।'}
              {' · '}
              {isEn ? 'Total Night Shifts (Present): ' : 'মোট নাইট শিফট (উপস্থিত): '}
              <span className="font-mono-num font-semibold text-slate-800">
                {formatHours(totalNightSummary.totalNightShifts)} {isEn ? 'nights' : 'রাত'}
              </span>
              {' · '}
              {isEn ? 'Calculated Night Allowance: ' : 'হিসাবকৃত নাইট ভাতা: '}
              <span className="font-mono-num font-semibold text-teal-700">
                {formatBDT(totalNightSummary.totalNightAllowance, settings.currency)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {isRosterReadOnly && (
              <div className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 whitespace-nowrap shrink-0">
                <Lock className="h-4 w-4" />
                <span>
                  {readOnly && !monthConfig.isLocked
                    ? isEn
                      ? 'View Only'
                      : 'শুধুমাত্র দেখার জন্য'
                    : isEn
                      ? 'Month is locked'
                      : 'মাস লক করা আছে'}
                </span>
              </div>
            )}
            {!readOnly && (
              <button
                type="button"
                disabled={syncing || isRosterReadOnly}
                onClick={handleSyncToAttendanceAndPayroll}
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors"
              >
                <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                <span>
                  {syncing
                    ? isEn
                      ? 'Syncing...'
                      : 'সিঙ্ক হচ্ছে...'
                    : isEn
                      ? 'Apply Off Days & Night Allowance to Attendance'
                      : 'হাজিরায় ছুটি ও নাইট ভাতা প্রয়োগ করুন'}
                </span>
              </button>
            )}
          </div>
        </div>

        {statusMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700" />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
            {errorMsg}
          </div>
        )}

        {/* View Mode (Weekly / Monthly) + Week Picker + Quick Actions */}
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setViewMode('weekly')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'weekly'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isEn ? 'Weekly View' : 'সাপ্তাহিক ভিউ'}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('monthly')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'monthly'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isEn
                  ? `Monthly View (1–${calStats.totalCalendarDays})`
                  : `মাসিক ভিউ (১–${calStats.totalCalendarDays})`}
              </button>
            </div>

            {viewMode === 'weekly' && (
              <div className="flex flex-wrap items-center gap-1">
                {weeks.map((w) => (
                  <button
                    key={w.weekNum}
                    type="button"
                    onClick={() => setSelectedWeek(w.weekNum)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      selectedWeek === w.weekNum
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {isEn ? `Week ${w.weekNum}` : `সপ্তাহ ${w.weekNum}`} ({w.start}–{w.end})
                  </button>
                ))}
              </div>
            )}
          </div>

          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving || isRosterReadOnly}
                onClick={() => handleBulkRoster('apply_defaults')}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <CalendarRange className="h-3.5 w-3.5 text-teal-700" />
                {isEn ? 'Generate from Defaults' : 'ডিফল্ট থেকে রোস্টার তৈরি'}
              </button>
              <button
                type="button"
                disabled={saving || isRosterReadOnly}
                onClick={() => handleBulkRoster('copy_week1')}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Copy className="h-3.5 w-3.5 text-teal-700" />
                {isEn ? 'Copy Week 1 to Month' : '১ম সপ্তাহ পুরো মাসে কপি'}
              </button>
            </div>
          )}
        </div>

        {/* Click Mode & Bulk Assign Rows */}
        <div className="space-y-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 shrink-0">
              {isEn ? 'Click Mode:' : 'ক্লিক মোড:'}
            </span>
            <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setClickMode('MODAL')}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  clickMode === 'MODAL'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isEn ? 'Detailed Edit' : 'বিস্তারিত এডিট'}
              </button>
              {shifts.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setClickMode(s.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    clickMode === s.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s.code} · {s.name}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setClickMode('OFF')}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  clickMode === 'OFF'
                    ? 'bg-white text-sky-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isEn ? 'Weekly Off (OFF)' : 'সাপ্তাহিক ছুটি (OFF)'}
              </button>
              <button
                type="button"
                onClick={() => setClickMode('RESET')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  clickMode === 'RESET'
                    ? 'bg-white text-amber-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <RotateCcw className="h-3 w-3 shrink-0" />
                <span>{isEn ? 'Reset to Default' : 'ডিফল্টে রিসেট'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
            <span className="text-xs font-semibold text-slate-700 shrink-0">
              {isEn ? 'Bulk Assign:' : 'বাল্ক বরাদ্দ:'}
            </span>
            <select
              value={bulkScope}
              onChange={(e) => setBulkScope(e.target.value as 'week' | 'day')}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="week">
                {viewMode === 'weekly' && activeWeek
                  ? isEn
                    ? `Week ${activeWeek.weekNum} (${activeWeek.start}–${activeWeek.end})`
                    : `সপ্তাহ ${activeWeek.weekNum} (${activeWeek.start}–${activeWeek.end})`
                  : isEn
                    ? 'Week 1 (1–7)'
                    : '১ম সপ্তাহ (১–৭)'}
              </option>
              <option value="day">{isEn ? 'Specific Date' : 'নির্দিষ্ট তারিখ'}</option>
            </select>
            {bulkScope === 'day' && (
              <select
                value={bulkDay}
                onChange={(e) => setBulkDay(Number(e.target.value))}
                className="font-mono-num rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                {allDays.map((d) => (
                  <option key={d} value={d}>
                    {isEn ? `Day ${d}` : `তারিখ ${d}`}
                  </option>
                ))}
              </select>
            )}
            <select
              value={bulkTarget}
              onChange={(e) => setBulkTarget(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="OFF">{isEn ? 'Weekly Off (OFF)' : 'সাপ্তাহিক ছুটি (OFF)'}</option>
              {shifts.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  [{s.code}] {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={saving || isRosterReadOnly || visibleEmployees.length === 0}
              onClick={() => handleBulkRoster('assign_days')}
              className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isEn ? 'Apply to Visible Staff' : 'দৃশ্যমান কর্মীদের প্রয়োগ করুন'}
            </button>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isEn ? 'Search employee ID, name, or section...' : 'শ্রমিকের আইডি, নাম বা লাইন খুঁজুন...'
              }
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </div>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">{isEn ? 'All Departments' : 'সকল ডিপার্টমেন্ট'}</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            value={shiftFilter}
            onChange={(e) => setShiftFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">{isEn ? 'All Default Shifts' : 'সকল ডিফল্ট শিফট'}</option>
            {shifts.map((s) => (
              <option key={s.id} value={String(s.id)}>
                [{s.code}] {s.name}
              </option>
            ))}
            <option value="UNASSIGNED">{isEn ? 'Unassigned Shift' : 'শিফট অনির্ধারিত'}</option>
          </select>
        </div>
      </div>

      {/* Roster Grid */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {serverTotal === 0 && !isLoadingPage ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {isEn
              ? 'No active employees match the selected filters.'
              : 'ফিল্টার অনুযায়ী কোনো সক্রিয় শ্রমিক পাওয়া যায়নি।'}
          </div>
        ) : (
          <div ref={tableScrollRef} className="overflow-x-auto lg:overflow-auto lg:max-h-[calc(100dvh-230px)] lg:min-h-[380px] print:max-h-none print:overflow-visible">
            <table className="w-full border-separate border-spacing-0 text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600">
                  <th className="sm:sticky sm:left-0 lg:top-0 z-30 min-w-[130px] sm:min-w-[210px] border-b border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-left font-semibold">
                    {isEn ? 'Employee (ID, Name & Default Shift)' : 'কর্মী (ID, নাম ও ডিফল্ট শিফট)'}
                  </th>
                  {visibleDays.map((d) => {
                    const dow = new Date(monthConfig.year, monthConfig.month - 1, d).getDay();
                    const isFactoryHoliday = monthConfig.weeklyHolidays.includes(dow);
                    return (
                      <th
                        key={d}
                        className={`lg:sticky lg:top-0 z-20 min-w-[46px] border-b border-r border-b-slate-200 border-r-slate-100 px-1 py-2 text-center font-semibold ${
                          isFactoryHoliday ? 'bg-sky-50 text-sky-800' : 'bg-slate-50'
                        }`}
                      >
                        <div className="font-mono-num">{d}</div>
                        <div className="text-[11px] font-normal text-slate-500">
                          {(isEn ? ENGLISH_WEEKDAYS_SHORT : BENGALI_WEEKDAYS_SHORT)[dow]}
                        </div>
                      </th>
                    );
                  })}
                  <th className="lg:sticky lg:top-0 z-20 border-b border-l border-slate-200 bg-slate-100 px-2.5 py-2 text-center font-semibold text-sky-800 whitespace-nowrap">
                    {isEn ? 'Weekly Off' : 'সাপ্তাহিক ছুটি'}
                  </th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2.5 py-2 text-center font-semibold text-indigo-800 whitespace-nowrap">
                    {isEn ? 'Night (Present)' : 'নাইট (উপস্থিত)'}
                  </th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-100 px-2.5 py-2 text-right font-semibold text-teal-800 whitespace-nowrap">
                    {isEn ? 'Night Allow.' : 'নাইট ভাতা'}
                  </th>
                </tr>
              </thead>
              <tbody className={`[&_td]:border-b [&_td]:border-b-slate-100 [&_tr:last-child_td]:border-b-0 transition-opacity ${isLoadingPage ? 'opacity-70' : 'opacity-100'}`}>
                {serverEmployees.map((emp) => {
                  const empShift = emp.defaultShiftId ? shiftById.get(emp.defaultShiftId) : null;
                  const empRoster = pagedRosterByEmp.get(emp.employeeId) || [];
                  const summary = calculateEmployeeRosterNightSummary({
                    employee: emp,
                    config: monthConfig,
                    attendanceList: pagedAttendanceByEmp.get(emp.employeeId) || [],
                    rosterEntries: empRoster,
                    shifts,
                  });

                  return (
                    <tr key={emp.id} className="group hover:bg-slate-50">
                      <td className="sm:sticky sm:left-0 z-10 border-r border-slate-200 bg-white group-hover:bg-slate-50 px-3 py-2">
                        <div>
                          <ClickableWorkerTrigger
                            employeeId={emp.employeeId}
                            label={emp.employeeId}
                            variant="id"
                            onOpenProfile={onOpenEmployeeProfile}
                            language={settings.language}
                          />
                        </div>
                        <div className="max-w-[190px] truncate text-xs">
                          <ClickableWorkerTrigger
                            employeeId={emp.employeeId}
                            label={emp.name}
                            variant="name"
                            onOpenProfile={onOpenEmployeeProfile}
                            language={settings.language}
                            className="max-w-[190px] truncate block text-slate-700"
                            title={emp.name}
                          />
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {empShift
                            ? isEn
                              ? `Default: ${empShift.code} (${empShift.name})`
                              : `ডিফল্ট: ${empShift.code} (${empShift.name})`
                            : isEn
                              ? 'No Default Shift'
                              : 'ডিফল্ট শিফট নেই'}
                        </div>
                      </td>

                      {visibleDays.map((d) => {
                        const resolved = resolveEmployeeDayRoster({
                          year: monthConfig.year,
                          month: monthConfig.month,
                          day: d,
                          employee: emp,
                          monthWeeklyHolidays: monthConfig.weeklyHolidays,
                          rosterEntry: pagedRosterByEmpDay.get(`${emp.employeeId}__${d}`),
                          shiftById,
                        });
                        const cellClass = resolved.isWeeklyOff
                          ? 'bg-sky-50 border-sky-200 text-sky-800'
                          : resolved.shift
                            ? (SHIFT_COLOR_STYLES[resolved.shift.colorKey] || SHIFT_COLOR_STYLES.teal)
                                .cellClass
                            : 'bg-slate-50 border-slate-200 text-slate-500';
                        const cellText = resolved.isWeeklyOff
                          ? 'OFF'
                          : resolved.shift
                            ? resolved.shift.code
                            : '—';

                        return (
                          <td key={d} className="border-r border-slate-100 p-0.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleCellClick(emp, d)}
                              title={`${isEn ? `Day ${d}` : `তারিখ ${d}`}: ${
                                resolved.isWeeklyOff
                                  ? isEn
                                    ? 'Weekly Holiday (OFF)'
                                    : 'সাপ্তাহিক ছুটি (OFF)'
                                  : resolved.shift
                                    ? `${resolved.shift.name} (${formatShiftTime12h(resolved.shift.startTime)} – ${formatShiftTime12h(resolved.shift.endTime)})`
                                    : isEn
                                      ? 'Unassigned Shift'
                                      : 'শিফট অনির্ধারিত'
                              }${resolved.isOverride ? (isEn ? ' · Day Override' : ' · দিনভিত্তিক পরিবর্তিত') : ''}`}
                              className={`flex h-9 w-full flex-col items-center justify-center rounded border text-[11px] font-bold transition-colors hover:opacity-80 ${cellClass}`}
                            >
                              <span className="font-mono-num">{cellText}</span>
                              {resolved.isOverride && (
                                <span className="text-[11px] font-normal leading-none opacity-75">
                                  {isEn ? 'Swap' : 'বদলি'}
                                </span>
                              )}
                            </button>
                          </td>
                        );
                      })}

                      <td className="font-mono-num border-l border-slate-200 bg-slate-50/70 px-2.5 py-2 text-center font-semibold text-sky-800 whitespace-nowrap">
                        {summary.weeklyOffDaysCount} {isEn ? 'd' : 'দিন'}
                      </td>
                      <td className="font-mono-num bg-slate-50/70 px-2.5 py-2 text-center font-semibold text-indigo-800 whitespace-nowrap">
                        {formatHours(summary.nightShiftCount)} {isEn ? 'n' : 'রাত'}
                      </td>
                      <td className="font-mono-num bg-slate-50/70 px-2.5 py-2 text-right font-bold text-teal-800 whitespace-nowrap">
                        {formatBDT(summary.nightAllowanceAmount, settings.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {serverTotal > 0 && (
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
        )}
      </div>

      {/* Single Day Roster Cell Edit Modal */}
      {cellModal.open && cellModal.employee && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  {isEn ? `Day ${cellModal.day} — Edit Roster` : `তারিখ ${cellModal.day} — রোস্টার পরিবর্তন`}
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
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCellModal((prev) => ({...prev, mode: 'shift'}))}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                      cellModal.mode === 'shift'
                        ? 'border-teal-700 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {isEn ? 'Assign Duty Shift' : 'ডিউটি শিফট নির্ধারণ'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCellModal((prev) => ({...prev, mode: 'off'}))}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                      cellModal.mode === 'off'
                        ? 'border-sky-700 bg-sky-50 text-sky-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {isEn ? 'Weekly Off (OFF)' : 'সাপ্তাহিক ছুটি (OFF)'}
                  </button>
                </div>

                {cellModal.mode === 'shift' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Select Shift' : 'শিফট নির্বাচন করুন'}
                    </label>
                    <select
                      value={cellModal.shiftId}
                      onChange={(e) => setCellModal((prev) => ({...prev, shiftId: e.target.value}))}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    >
                      <option value="">{isEn ? 'Unassigned Shift' : 'শিফট অনির্ধারিত'}</option>
                      {shifts.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          [{s.code}] {s.name} ({formatShiftTime12h(s.startTime)} – {formatShiftTime12h(s.endTime)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Note (Optional)' : 'মন্তব্য (ঐচ্ছিক)'}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={cellModal.note}
                    onChange={(e) => setCellModal((prev) => ({...prev, note: e.target.value}))}
                    placeholder={isEn ? 'e.g. Shift swap' : 'যেমন: শিফট অদলবদল'}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-5 sm:py-3.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleResetCellFromModal}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  {isEn ? 'Reset to Default' : 'ডিফল্টে রিসেট'}
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCellModal((prev) => ({...prev, open: false}))}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {isEn ? 'Cancel' : 'বাতিল'}
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {saving
                      ? isEn
                        ? 'Saving...'
                        : 'সংরক্ষণ হচ্ছে...'
                      : isEn
                        ? 'Save'
                        : 'সংরক্ষণ করুন'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
