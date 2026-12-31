import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Lock,
  Moon,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import {usePagination} from '../hooks/usePagination';
import TablePagination from './TablePagination';
import {apiFetch} from '../utils/authClient';
import {
  ATTENDANCE_STATUS_INFO,
  BENGALI_WEEKDAYS,
  ENGLISH_WEEKDAYS,
  formatHours,
  formatLateMinutes,
  formatMonthLabel,
  formatShiftTime12h,
  formatWorkedMinutes,
} from '../shared/formatters';
import {
  calculateAttendanceTimeMetrics,
  getMonthCalendarStats,
  resolveEmployeeDayRoster,
  resolveShiftDefaultTimes,
  round2,
  type AppSettings,
  type AttendanceRecord,
  type AttendanceStatus,
  type Employee,
  type MonthConfig,
  type RosterEntry,
  type ShiftDefinition,
} from '../shared/payrollEngine';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';

interface DailyInOutSheetProps {
  settings: AppSettings;
  employees: Employee[];
  monthConfig: MonthConfig;
  attendance: AttendanceRecord[];
  shifts: ShiftDefinition[];
  rosterEntries: RosterEntry[];
  readOnly?: boolean;
  initialSearch?: string;
  deepLinkNonce?: number;
  onRefresh: () => Promise<void>;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

interface SheetDraftRow {
  status: AttendanceStatus;
  inTime: string;
  outTime: string;
  regularOtHours: string;
  holidayOtHours: string;
  manualOt: boolean;
}

type LateFilterMode = 'ALL' | 'LATE' | 'MISSING_TIME';

function getInitialDayForMonth(year: number, month: number, totalDays: number): number {
  const now = new Date();
  if (now.getFullYear() === year && now.getMonth() + 1 === month) {
    return Math.min(totalDays, Math.max(1, now.getDate()));
  }
  return 1;
}

export default function DailyInOutSheet({
  settings,
  employees,
  monthConfig,
  attendance,
  shifts,
  rosterEntries,
  readOnly = false,
  initialSearch,
  deepLinkNonce,
  onRefresh,
  onOpenEmployeeProfile,
}: DailyInOutSheetProps) {
  const isEn = settings.language === 'en';
  const isSheetReadOnly = monthConfig.isLocked || readOnly;
  const calStats = getMonthCalendarStats(
    monthConfig.year,
    monthConfig.month,
    monthConfig.weeklyHolidays,
    monthConfig.payableDaysMode,
    monthConfig.customPayableDays
  );

  const [selectedDay, setSelectedDay] = useState<number>(() =>
    getInitialDayForMonth(monthConfig.year, monthConfig.month, calStats.totalCalendarDays)
  );
  const [pendingDayConfirm, setPendingDayConfirm] = useState<number | null>(null);

  const [search, setSearch] = useState(() => initialSearch || '');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [shiftFilter, setShiftFilter] = useState('ALL');
  const [lateFilter, setLateFilter] = useState<LateFilterMode>('ALL');

  useEffect(() => {
    if (deepLinkNonce && initialSearch !== undefined) {
      setSearch(initialSearch);
    }
  }, [deepLinkNonce, initialSearch]);

  const [drafts, setDrafts] = useState<Record<string, SheetDraftRow>>({});
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(() => new Set());

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Reset selectedDay cleanly if month changes
  useEffect(() => {
    setSelectedDay(
      getInitialDayForMonth(monthConfig.year, monthConfig.month, calStats.totalCalendarDays)
    );
    setDirtyIds(new Set());
    setPendingDayConfirm(null);
    setErrorMsg('');
    setSuccessMsg('');
  }, [monthConfig.monthKey, monthConfig.year, monthConfig.month, calStats.totalCalendarDays]);

  const activeEmployees = useMemo(
    () =>
      employees
        .filter((e) => e.status === 'Active')
        .sort((a, b) => a.employeeId.localeCompare(b.employeeId)),
    [employees]
  );

  const departments = useMemo(() => {
    const s = new Set<string>();
    activeEmployees.forEach((e) => s.add(e.department));
    return Array.from(s);
  }, [activeEmployees]);

  const shiftById = useMemo(() => {
    const map = new Map<number, ShiftDefinition>();
    for (const s of shifts) map.set(s.id, s);
    return map;
  }, [shifts]);

  const rosterMap = useMemo(() => {
    const map = new Map<string, RosterEntry>();
    for (const r of rosterEntries) {
      if (r.day === selectedDay) {
        map.set(r.employeeId, r);
      }
    }
    return map;
  }, [rosterEntries, selectedDay]);

  const attendanceForDayMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const rec of attendance) {
      if (rec.day === selectedDay) {
        map.set(rec.employeeId, rec);
      }
    }
    return map;
  }, [attendance, selectedDay]);

  // Build baseline map for selected day
  const baselineMap = useMemo(() => {
    const map = new Map<
      string,
      SheetDraftRow & {
        shift: ShiftDefinition | null;
        fallbackShift: ShiftDefinition | null;
        isWeeklyOff: boolean;
      }
    >();
    for (const emp of activeEmployees) {
      const resolved = resolveEmployeeDayRoster({
        year: monthConfig.year,
        month: monthConfig.month,
        day: selectedDay,
        employee: emp,
        monthWeeklyHolidays: monthConfig.weeklyHolidays,
        rosterEntry: rosterMap.get(emp.employeeId),
        shiftById,
      });
      const rec = attendanceForDayMap.get(emp.employeeId);
      const status: AttendanceStatus = rec ? rec.status : resolved.isWeeklyOff ? 'W' : 'P';
      const inTime = status === 'A' ? '' : rec?.inTime || '';
      const outTime = status === 'A' ? '' : rec?.outTime || '';
      const regOt = status === 'A' ? 0 : Number(rec?.regularOtHours) || 0;
      const holOt = status === 'A' ? 0 : Number(rec?.holidayOtHours) || 0;
      const fallbackShift =
        emp.defaultShiftId != null ? shiftById.get(emp.defaultShiftId) || null : null;

      map.set(emp.employeeId, {
        status,
        inTime,
        outTime,
        regularOtHours: String(regOt),
        holidayOtHours: String(holOt),
        manualOt: false,
        shift: resolved.shift,
        fallbackShift,
        isWeeklyOff: resolved.isWeeklyOff,
      });
    }
    return map;
  }, [
    activeEmployees,
    monthConfig.year,
    monthConfig.month,
    monthConfig.weeklyHolidays,
    selectedDay,
    rosterMap,
    shiftById,
    attendanceForDayMap,
  ]);

  // Sync drafts from baseline when selectedDay or refreshed attendance changes
  useEffect(() => {
    const next: Record<string, SheetDraftRow> = {};
    baselineMap.forEach((val, empId) => {
      next[empId] = {
        status: val.status,
        inTime: val.inTime,
        outTime: val.outTime,
        regularOtHours: val.regularOtHours,
        holidayOtHours: val.holidayOtHours,
        manualOt: false,
      };
    });
    setDrafts(next);
    setDirtyIds(new Set());
  }, [baselineMap]);

  const requestDayChange = (nextDay: number) => {
    const clamped = Math.min(calStats.totalCalendarDays, Math.max(1, nextDay));
    if (clamped === selectedDay) return;
    if (dirtyIds.size > 0) {
      setPendingDayConfirm(clamped);
      return;
    }
    setSelectedDay(clamped);
    setErrorMsg('');
    setSuccessMsg('');
  };

  const updateRowDraft = (
    empId: string,
    updater: (
      prev: SheetDraftRow,
      shift: ShiftDefinition | null,
      fallbackShift: ShiftDefinition | null
    ) => SheetDraftRow
  ) => {
    if (isSheetReadOnly) return;
    const base = baselineMap.get(empId);
    const shift = base?.shift || null;
    const fallbackShift = base?.fallbackShift || null;
    setDrafts((prev) => {
      const current = prev[empId] || {
        status: base?.status || 'P',
        inTime: base?.inTime || '',
        outTime: base?.outTime || '',
        regularOtHours: base?.regularOtHours || '0',
        holidayOtHours: base?.holidayOtHours || '0',
        manualOt: false,
      };
      const updated = updater(current, shift, fallbackShift);
      return {...prev, [empId]: updated};
    });
    setDirtyIds((prev) => {
      const next = new Set(prev);
      next.add(empId);
      return next;
    });
    setSuccessMsg('');
    setErrorMsg('');
  };

  const handleStatusChange = (empId: string, nextStatus: AttendanceStatus) => {
    updateRowDraft(empId, (cur, shift, fallbackShift) => {
      if (nextStatus === 'A') {
        return {
          status: 'A',
          inTime: '',
          outTime: '',
          regularOtHours: '0',
          holidayOtHours: '0',
          manualOt: false,
        };
      }
      const effectiveShift =
        shift || (nextStatus === 'P' || nextStatus === 'H' ? fallbackShift : null);
      let nextIn = cur.inTime;
      let nextOut = cur.outTime;
      if (nextStatus === 'P') {
        const defaults = resolveShiftDefaultTimes(shift, fallbackShift);
        if (!nextIn) nextIn = defaults.inTime;
        if (!nextOut) nextOut = defaults.outTime;
      }
      if (!cur.manualOt && nextIn && nextOut) {
        const metrics = calculateAttendanceTimeMetrics({
          status: nextStatus,
          inTime: nextIn,
          outTime: nextOut,
          shift: effectiveShift,
        });
        return {
          ...cur,
          status: nextStatus,
          inTime: nextIn,
          outTime: nextOut,
          regularOtHours: String(metrics.regularOtHours),
          holidayOtHours: String(metrics.holidayOtHours),
        };
      }
      return {...cur, status: nextStatus, inTime: nextIn, outTime: nextOut};
    });
  };

  const handleTimeChange = (empId: string, field: 'inTime' | 'outTime', value: string) => {
    updateRowDraft(empId, (cur, shift, fallbackShift) => {
      const nextIn = field === 'inTime' ? value : cur.inTime;
      const nextOut = field === 'outTime' ? value : cur.outTime;
      const effectiveShift =
        shift || (cur.status === 'P' || cur.status === 'H' ? fallbackShift : null);
      if (!cur.manualOt && nextIn && nextOut) {
        const metrics = calculateAttendanceTimeMetrics({
          status: cur.status,
          inTime: nextIn,
          outTime: nextOut,
          shift: effectiveShift,
        });
        return {
          ...cur,
          inTime: nextIn,
          outTime: nextOut,
          regularOtHours: String(metrics.regularOtHours),
          holidayOtHours: String(metrics.holidayOtHours),
        };
      }
      return {
        ...cur,
        inTime: nextIn,
        outTime: nextOut,
      };
    });
  };

  const handleOtInputChange = (
    empId: string,
    field: 'regularOtHours' | 'holidayOtHours',
    value: string
  ) => {
    updateRowDraft(empId, (cur) => ({
      ...cur,
      [field]: value,
      manualOt: true,
    }));
  };

  const handleRecalcRowOt = (empId: string) => {
    updateRowDraft(empId, (cur, shift, fallbackShift) => {
      const effectiveShift =
        shift || (cur.status === 'P' || cur.status === 'H' ? fallbackShift : null);
      const metrics = calculateAttendanceTimeMetrics({
        status: cur.status,
        inTime: cur.inTime,
        outTime: cur.outTime,
        shift: effectiveShift,
      });
      return {
        ...cur,
        regularOtHours: String(metrics.regularOtHours),
        holidayOtHours: String(metrics.holidayOtHours),
        manualOt: false,
      };
    });
  };

  const handleClearRowTimes = (empId: string) => {
    updateRowDraft(empId, (cur) => ({
      ...cur,
      inTime: '',
      outTime: '',
      regularOtHours: '0',
      holidayOtHours: '0',
      manualOt: false,
    }));
  };

  // Computed row objects for rendering & KPIs
  const computedRows = useMemo(() => {
    return activeEmployees.map((emp) => {
      const base = baselineMap.get(emp.employeeId);
      const draft = drafts[emp.employeeId] || {
        status: base?.status || 'P',
        inTime: base?.inTime || '',
        outTime: base?.outTime || '',
        regularOtHours: base?.regularOtHours || '0',
        holidayOtHours: base?.holidayOtHours || '0',
        manualOt: false,
      };
      const shift = base?.shift || null;
      const fallbackShift = base?.fallbackShift || null;
      const effectiveShift =
        shift || (draft.status === 'P' || draft.status === 'H' ? fallbackShift : null);
      const isWeeklyOff = base?.isWeeklyOff || false;
      const metrics = calculateAttendanceTimeMetrics({
        status: draft.status,
        inTime: draft.inTime,
        outTime: draft.outTime,
        shift: effectiveShift,
      });
      return {
        emp,
        shift,
        fallbackShift,
        isWeeklyOff,
        draft,
        metrics,
        isDirty: dirtyIds.has(emp.employeeId),
      };
    });
  }, [activeEmployees, baselineMap, drafts, dirtyIds]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return computedRows.filter(({emp, shift, draft, metrics}) => {
      if (deptFilter !== 'ALL' && emp.department !== deptFilter) return false;
      if (shiftFilter === 'UNASSIGNED') {
        if (shift !== null) return false;
      } else if (shiftFilter !== 'ALL') {
        if (!shift || shift.id !== Number(shiftFilter)) return false;
      }
      if (lateFilter === 'LATE' && metrics.lateMinutes <= 0) return false;
      if (lateFilter === 'MISSING_TIME') {
        const isPresentLike = draft.status === 'P' || draft.status === 'H';
        if (!isPresentLike || (Boolean(draft.inTime) && Boolean(draft.outTime))) return false;
      }
      if (!q) return true;
      return (
        emp.employeeId.toLowerCase().includes(q) ||
        emp.name.toLowerCase().includes(q) ||
        (emp.punchCardId || '').toLowerCase().includes(q) ||
        emp.section.toLowerCase().includes(q)
      );
    });
  }, [computedRows, search, deptFilter, shiftFilter, lateFilter]);

  const tableScrollRef = useRef<HTMLDivElement>(null);
  const inOutResetKey = `${monthConfig.monthKey}|${selectedDay}|${search}|${deptFilter}|${shiftFilter}|${lateFilter}`;
  const inOutPagination = usePagination(filteredRows, {
    resetKey: inOutResetKey,
    scrollContainerRef: tableScrollRef,
  });

  const dayKpis = useMemo(() => {
    let presentCount = 0;
    let lateCount = 0;
    let totalLateMin = 0;
    let punchedCount = 0;
    let totalOtHours = 0;

    for (const row of computedRows) {
      if (row.draft.status === 'P' || row.draft.status === 'H') {
        presentCount++;
        if (row.draft.inTime || row.draft.outTime) punchedCount++;
        if (row.metrics.lateMinutes > 0) {
          lateCount++;
          totalLateMin += row.metrics.lateMinutes;
        }
      }
      const reg = Number(row.draft.regularOtHours) || 0;
      const hol = Number(row.draft.holidayOtHours) || 0;
      totalOtHours += reg + hol;
    }

    return {
      presentCount,
      lateCount,
      totalLateMin,
      punchedCount,
      totalOtHours: round2(totalOtHours),
    };
  }, [computedRows]);

  const handleBulkFillShiftDefaults = () => {
    if (isSheetReadOnly) {
      setErrorMsg(
        readOnly
          ? isEn
            ? 'View-only access.'
            : 'শুধুমাত্র দেখার অনুমতি।'
          : isEn
            ? 'This month is locked.'
            : 'মাসটি লক করা আছে।'
      );
      return;
    }
    let updatedCount = 0;
    const nextDrafts = {...drafts};
    const nextDirty = new Set(dirtyIds);

    for (const row of filteredRows) {
      if (row.draft.status !== 'P') continue;
      if (row.draft.inTime && row.draft.outTime) continue;
      const defaults = resolveShiftDefaultTimes(row.shift, row.fallbackShift);
      const nextIn = row.draft.inTime || defaults.inTime;
      const nextOut = row.draft.outTime || defaults.outTime;
      const metrics = calculateAttendanceTimeMetrics({
        status: row.draft.status,
        inTime: nextIn,
        outTime: nextOut,
        shift: row.shift || row.fallbackShift,
      });
      nextDrafts[row.emp.employeeId] = {
        ...row.draft,
        inTime: nextIn,
        outTime: nextOut,
        regularOtHours: row.draft.manualOt
          ? row.draft.regularOtHours
          : String(metrics.regularOtHours),
        holidayOtHours: row.draft.manualOt
          ? row.draft.holidayOtHours
          : String(metrics.holidayOtHours),
      };
      nextDirty.add(row.emp.employeeId);
      updatedCount++;
    }

    if (updatedCount === 0) {
      setSuccessMsg(
        isEn
          ? 'No empty present rows require default shift times.'
          : 'ফাঁকা থাকা উপস্থিত কর্মীদের জন্য নতুন কোনো সময় বসানোর প্রয়োজন নেই।'
      );
      return;
    }

    setDrafts(nextDrafts);
    setDirtyIds(nextDirty);
    setSuccessMsg(
      isEn
        ? `Filled default shift times for ${updatedCount} employee(s). Click "Save" to apply.`
        : `${updatedCount} জন কর্মীর ফাঁকা ঘরে শিফটের ডিফল্ট সময় বসানো হয়েছে। সংরক্ষণ করতে "সেভ করুন" চাপুন।`
    );
    setErrorMsg('');
  };

  const handleSaveSheet = async (switchToDayAfter?: number) => {
    if (isSheetReadOnly) {
      setErrorMsg(
        readOnly
          ? isEn
            ? 'View-only access.'
            : 'শুধুমাত্র দেখার অনুমতি।'
          : isEn
            ? 'This month is locked.'
            : 'মাসটি লক করা আছে।'
      );
      return;
    }
    const targetIds = Array.from(dirtyIds);
    if (targetIds.length === 0) {
      if (switchToDayAfter !== undefined) {
        setSelectedDay(switchToDayAfter);
        setPendingDayConfirm(null);
      }
      return;
    }

    const entries: Array<{
      employeeId: string;
      status: AttendanceStatus;
      inTime: string;
      outTime: string;
      regularOtHours: number;
      holidayOtHours: number;
    }> = [];

    for (const empId of targetIds) {
      const d = drafts[empId];
      if (!d) continue;
      const reg = Number(d.regularOtHours);
      const hol = Number(d.holidayOtHours);
      if (!Number.isFinite(reg) || reg < 0 || reg > 24 || !Number.isFinite(hol) || hol < 0 || hol > 24) {
        setErrorMsg(
          isEn
            ? `OT hours for ${empId} must be between 0 and 24.`
            : `${empId} এর OT ঘণ্টা ০ থেকে ২৪-এর মধ্যে হতে হবে।`
        );
        return;
      }
      entries.push({
        employeeId: empId,
        status: d.status,
        inTime: d.status === 'A' ? '' : d.inTime,
        outTime: d.status === 'A' ? '' : d.outTime,
        regularOtHours: d.status === 'A' ? 0 : round2(reg),
        holidayOtHours: d.status === 'A' ? 0 : round2(hol),
      });
    }

    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await apiFetch('/api/attendance/bulk-time-sheet', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: monthConfig.monthKey,
          day: selectedDay,
          entries,
        }),
      });
      const json = (await res.json()) as {updatedCount?: number; error?: string};
      if (!res.ok) {
        setErrorMsg(
          json.error ||
            (isEn ? 'Failed to save daily IN-OUT time sheet.' : 'দৈনিক ইন-আউট শীট সংরক্ষণ করা যায়নি।')
        );
        return;
      }
      setDirtyIds(new Set());
      setPendingDayConfirm(null);
      await onRefresh();
      if (switchToDayAfter !== undefined) {
        setSelectedDay(switchToDayAfter);
      } else {
        setSuccessMsg(
          isEn
            ? `Saved IN/OUT times & OT for ${json.updatedCount ?? entries.length} employee(s) on Day ${selectedDay}.`
            : `তারিখ ${selectedDay}-এর ${json.updatedCount ?? entries.length} জন কর্মীর ইন/আউট সময় ও OT সফলভাবে সংরক্ষিত হয়েছে।`
        );
      }
    } catch {
      setErrorMsg(isEn ? 'Could not connect to server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const selectedDateObj = new Date(monthConfig.year, monthConfig.month - 1, selectedDay);
  const selectedWeekday = (isEn ? ENGLISH_WEEKDAYS : BENGALI_WEEKDAYS)[selectedDateObj.getDay()];
  const isMonthHoliday = monthConfig.weeklyHolidays.includes(selectedDateObj.getDay());
  const selectedDateYmd = `${monthConfig.year}-${String(monthConfig.month).padStart(2, '0')}-${String(
    selectedDay
  ).padStart(2, '0')}`;

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold text-slate-900">
                {isEn ? 'Daily IN-OUT Time Sheet' : 'দৈনিক ইন-আউট টাইম শীট'} —{' '}
                {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
              </h2>
              {dirtyIds.size > 0 && (
                <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                  <Clock className="h-3 w-3" />
                  <span className="font-mono-num">{dirtyIds.size}</span>
                  {isEn ? ' unsaved change(s)' : 'টি অসংরক্ষিত পরিবর্তন'}
                </span>
              )}
            </div>
            <p className="text-sm text-slate-500 mt-0.5">
              {isEn
                ? 'Enter punch IN and OUT times — late minutes and OT auto-calculate per shift & grace period (OT can be edited manually if needed).'
                : 'পাঞ্চ ইন ও আউট সময় দিন — শিফট ও গ্রেস টাইম অনুযায়ী লেট এবং OT স্বয়ংক্রিয়ভাবে হিসাব হবে (প্রয়োজনে OT এডিট করা যাবে)।'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-2 shrink-0">
            {!readOnly && (
              <>
                <button
                  type="button"
                  disabled={saving || isSheetReadOnly || filteredRows.length === 0}
                  onClick={handleBulkFillShiftDefaults}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors"
                >
                  <Sparkles className="h-4 w-4 text-teal-700" />
                  <span>{isEn ? 'Default Shift Times' : 'ডিফল্ট শিফট সময়'}</span>
                </button>
                <button
                  type="button"
                  disabled={saving || isSheetReadOnly || dirtyIds.size === 0}
                  onClick={() => handleSaveSheet()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shadow-sm transition-colors"
                >
                  <Save className="h-4 w-4" />
                  <span>
                    {saving
                      ? isEn
                        ? 'Saving...'
                        : 'সংরক্ষণ...'
                      : dirtyIds.size > 0
                        ? isEn
                          ? `Save (${dirtyIds.size})`
                          : `সেভ করুন (${dirtyIds.size})`
                        : isEn
                          ? 'Saved'
                          : 'সেভ করা আছে'}
                  </span>
                </button>
              </>
            )}
            {isSheetReadOnly && (
              <div className="col-span-2 sm:col-span-1 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 whitespace-nowrap shrink-0">
                <Lock className="h-4 w-4" />
                <span>
                  {readOnly && !monthConfig.isLocked
                    ? isEn
                      ? 'View Only'
                      : 'শুধুমাত্র দেখার জন্য'
                    : isEn
                      ? 'Month Locked'
                      : 'মাস লক করা'}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Day Selector Bar */}
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 whitespace-nowrap">
              {isEn ? 'Select Date:' : 'তারিখ নির্বাচন:'}
            </span>
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                disabled={selectedDay <= 1}
                onClick={() => requestDayChange(selectedDay - 1)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 shrink-0"
                title={isEn ? 'Previous Day' : 'আগের দিন'}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <select
                value={selectedDay}
                onChange={(e) => requestDayChange(Number(e.target.value))}
                className="font-mono-num min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                {Array.from({length: calStats.totalCalendarDays}, (_, i) => i + 1).map((d) => {
                  const dow = new Date(monthConfig.year, monthConfig.month - 1, d).getDay();
                  const isHol = monthConfig.weeklyHolidays.includes(dow);
                  return (
                    <option key={d} value={d}>
                      {isEn ? 'Day' : 'তারিখ'} {String(d).padStart(2, '0')} ·{' '}
                      {(isEn ? ENGLISH_WEEKDAYS : BENGALI_WEEKDAYS)[dow]}
                      {isHol ? (isEn ? ' (Off)' : ' (ছুটি)') : ''}
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                disabled={selectedDay >= calStats.totalCalendarDays}
                onClick={() => requestDayChange(selectedDay + 1)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 shrink-0"
                title={isEn ? 'Next Day' : 'পরের দিন'}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <span className="font-mono-num text-xs text-slate-500">
              {selectedDateYmd} · {selectedWeekday}
              {isMonthHoliday ? (isEn ? ' · Weekly Holiday' : ' · সাপ্তাহিক ছুটি') : ''}
            </span>
            {(() => {
              const now = new Date();
              const isCur =
                monthConfig.year === now.getFullYear() && monthConfig.month === now.getMonth() + 1;
              const isToday = isCur && selectedDay === now.getDate();
              const isFuture =
                (isCur && selectedDay > now.getDate()) ||
                monthConfig.year > now.getFullYear() ||
                (monthConfig.year === now.getFullYear() && monthConfig.month > now.getMonth() + 1);
              if (isToday) {
                return (
                  <span className="inline-flex items-center gap-1 rounded bg-teal-100 px-2 py-0.5 text-[11px] font-bold text-teal-800">
                    {isEn ? 'Today' : 'আজকের দিন'}
                  </span>
                );
              }
              if (isFuture) {
                return (
                  <span className="inline-flex items-center gap-1 rounded border border-dashed border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    {isEn ? 'Future Date (Pending)' : 'ভবিষ্যৎ তারিখ (অপেক্ষমান)'}
                  </span>
                );
              }
              return null;
            })()}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {key: 'ALL', label: isEn ? 'All Employees' : 'সব কর্মী'},
                {key: 'LATE', label: isEn ? 'Late Only' : 'শুধু বিলম্বিত (Late)'},
                {key: 'MISSING_TIME', label: isEn ? 'Missing Time' : 'সময় বাকি'},
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setLateFilter(f.key)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  lateFilter === f.key
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Unsaved Day-Switch Guard Banner (replaces browser confirm) */}
        {pendingDayConfirm !== null && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            <div className="flex items-center gap-2 font-medium">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                {isEn
                  ? `${dirtyIds.size} change(s) on Day ${selectedDay} are unsaved. Save before switching to Day ${pendingDayConfirm}?`
                  : `তারিখ ${selectedDay}-এর ${dirtyIds.size}টি পরিবর্তন এখনো সেভ হয়নি। তারিখ ${pendingDayConfirm}-এ যাওয়ার আগে সেভ করবেন?`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveSheet(pendingDayConfirm)}
                className="rounded-md bg-teal-700 px-3 py-1 font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
              >
                {isEn ? 'Save & Switch' : 'সেভ করে যান'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedDay(pendingDayConfirm);
                  setPendingDayConfirm(null);
                  setDirtyIds(new Set());
                }}
                className="rounded-md border border-amber-300 bg-white px-3 py-1 font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
              >
                {isEn ? 'Discard Changes' : 'পরিবর্তন বাদ দিন'}
              </button>
              <button
                type="button"
                onClick={() => setPendingDayConfirm(null)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                {isEn ? 'Stay' : 'থাকুন'}
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Search, Dept & Shift Filter */}
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          <div className="relative col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isEn
                  ? 'Search ID, punch card, name, or section...'
                  : 'আইডি, পাঞ্চ কার্ড, নাম বা লাইন খুঁজুন...'
              }
              className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </div>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="min-h-[40px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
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
            className="min-h-[40px] w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">{isEn ? 'All Shifts' : 'সকল শিফট'}</option>
            {shifts.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.code} — {s.name}
              </option>
            ))}
            <option value="UNASSIGNED">{isEn ? 'Unassigned Shift' : 'শিফট অনির্ধারিত'}</option>
          </select>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs text-slate-500">{isEn ? 'Present (P / H)' : 'উপস্থিত (P / H)'}</div>
          <div className="font-mono-num mt-1 text-lg font-bold text-emerald-700">
            {dayKpis.presentCount}{' '}
            {!isEn && <span className="text-xs font-normal text-slate-500">জন</span>}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs text-slate-500">{isEn ? 'Late Arrivals' : 'বিলম্বিত (Late)'}</div>
          <div className="font-mono-num mt-1 text-lg font-bold text-amber-700">
            {dayKpis.lateCount}{' '}
            {!isEn && <span className="text-xs font-normal text-slate-500">জন</span>}
            {dayKpis.totalLateMin > 0 && (
              <span className="ml-1.5 text-xs font-medium text-slate-500">
                · {dayKpis.totalLateMin} {isEn ? 'min' : 'মি.'}
              </span>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs text-slate-500">{isEn ? 'IN/OUT Recorded' : 'ইন/আউট রেকর্ডকৃত'}</div>
          <div className="font-mono-num mt-1 text-lg font-bold text-slate-900">
            {dayKpis.punchedCount}{' '}
            <span className="text-xs font-normal text-slate-500">
              / {dayKpis.presentCount}
              {!isEn ? ' জন' : ''}
            </span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-xs text-slate-500">{isEn ? 'Daily Total OT' : 'দৈনিক মোট OT'}</div>
          <div className="font-mono-num mt-1 text-lg font-bold text-teal-800">
            {formatHours(dayKpis.totalOtHours)}{' '}
            <span className="text-xs font-normal text-slate-500">{isEn ? 'hrs' : 'ঘণ্টা'}</span>
          </div>
        </div>
      </div>

      {/* Daily Time Sheet Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm text-slate-500">
              {isEn
                ? 'No employees match the selected filters.'
                : 'নির্বাচিত ফিল্টার অনুযায়ী কোনো কর্মী পাওয়া যায়নি।'}
            </p>
            {(search || deptFilter !== 'ALL' || shiftFilter !== 'ALL' || lateFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setDeptFilter('ALL');
                  setShiftFilter('ALL');
                  setLateFilter('ALL');
                }}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {isEn ? 'Reset Filters' : 'ফিল্টার রিসেট করুন'}
              </button>
            )}
          </div>
        ) : (
          <div ref={tableScrollRef} className="overflow-x-auto lg:overflow-auto lg:max-h-[calc(100dvh-230px)] lg:min-h-[360px] print:max-h-none print:overflow-visible">
            <table className="w-full border-separate border-spacing-0 text-left text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-semibold">
                  <th className="sm:sticky sm:left-0 lg:top-0 z-30 min-w-[130px] sm:min-w-[190px] border-b border-r border-slate-200 bg-slate-50 px-3 py-2.5">
                    {isEn ? 'Employee (ID & Name)' : 'শ্রমিক (ID ও নাম)'}
                  </th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap">
                    {isEn ? 'Assigned Shift & Grace' : 'নির্ধারিত শিফট ও গ্রেস'}
                  </th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap">{isEn ? 'Status' : 'স্ট্যাটাস'}</th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap">{isEn ? 'IN Time' : 'ইন টাইম (IN)'}</th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap">{isEn ? 'OUT Time' : 'আউট টাইম (OUT)'}</th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap">{isEn ? 'Late' : 'বিলম্ব (Late)'}</th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-right whitespace-nowrap">
                    {isEn ? 'Net Work Hours' : 'নিট কর্মঘণ্টা'}
                  </th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap">
                    {isEn ? 'Reg OT (hrs)' : 'Reg OT (ঘ.)'}
                  </th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-3 py-2.5 whitespace-nowrap">
                    {isEn ? 'Hol OT (hrs)' : 'Hol OT (ঘ.)'}
                  </th>
                  <th className="lg:sticky lg:top-0 z-20 border-b border-slate-200 bg-slate-50 px-2 py-2.5 text-center whitespace-nowrap">
                    {isEn ? 'Clear' : 'মুছুন'}
                  </th>
                </tr>
              </thead>
              <tbody className="[&_td]:border-b [&_td]:border-b-slate-100 [&_tr:last-child_td]:border-b-0">
                {inOutPagination.pagedItems.map(({emp, shift, isWeeklyOff, draft, metrics, isDirty}) => {
                  const isAbsent = draft.status === 'A';
                  const hasBothTimes = Boolean(draft.inTime && draft.outTime);
                  const isLate = !isAbsent && metrics.lateMinutes > 0;
                  const rowBg = isDirty
                    ? 'bg-teal-50'
                    : isAbsent
                      ? 'bg-rose-50'
                      : isLate
                        ? 'bg-amber-50'
                        : 'bg-white';
                  return (
                    <tr
                      key={emp.employeeId}
                      className={`group ${rowBg} hover:bg-slate-50`}
                    >
                      <td className={`sm:sticky sm:left-0 z-10 border-r border-slate-200 ${rowBg} group-hover:bg-slate-50 px-3 py-2`}>
                        <div className="flex items-center gap-1.5">
                          <ClickableWorkerTrigger
                            employeeId={emp.employeeId}
                            label={emp.employeeId}
                            variant="id"
                            onOpenProfile={onOpenEmployeeProfile}
                            language={settings.language}
                          />
                          {emp.punchCardId && (
                            <span className="font-mono-num text-[11px] text-slate-400">
                              · {emp.punchCardId}
                            </span>
                          )}
                        </div>
                        <div className="max-w-[180px] truncate">
                          <ClickableWorkerTrigger
                            employeeId={emp.employeeId}
                            label={emp.name}
                            variant="name"
                            onOpenProfile={onOpenEmployeeProfile}
                            language={settings.language}
                            className="max-w-[180px] truncate block text-slate-700"
                            title={emp.name}
                          />
                        </div>
                      </td>

                      <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                        {isWeeklyOff ? (
                          <span className="font-medium text-sky-700">
                            {isEn ? 'OFF · Weekly Holiday' : 'OFF · সাপ্তাহিক ছুটি'}
                          </span>
                        ) : shift ? (
                          <div className="flex items-center gap-1.5">
                            {shift.isNightShift && <Moon className="h-3 w-3 text-indigo-600 shrink-0" />}
                            <span className="font-mono-num font-semibold text-slate-800">
                              [{shift.code}]
                            </span>
                            <span className="font-mono-num text-slate-600">
                              {formatShiftTime12h(shift.startTime)}–{formatShiftTime12h(shift.endTime)}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              · {isEn ? `Grace ${shift.graceMinutes ?? 0}m` : `গ্রেস ${shift.graceMinutes ?? 0}মি.`}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">
                            {isEn ? 'Default 08:00–17:00' : 'ডিফল্ট ০৮:০০–১৭:০০'}
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-2 whitespace-nowrap">
                        <select
                          disabled={isSheetReadOnly}
                          value={draft.status}
                          onChange={(e) =>
                            handleStatusChange(emp.employeeId, e.target.value as AttendanceStatus)
                          }
                          className={`rounded-md border px-2 py-1 text-xs font-semibold focus:border-teal-600 focus:outline-none disabled:opacity-60 ${
                            ATTENDANCE_STATUS_INFO[draft.status].badgeBg
                          }`}
                        >
                          {(['P', 'A', 'H', 'W', 'L', 'G'] as AttendanceStatus[]).map((code) => (
                            <option key={code} value={code}>
                              {isEn ? ATTENDANCE_STATUS_INFO[code].en : ATTENDANCE_STATUS_INFO[code].bn}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="px-3 py-2 whitespace-nowrap">
                        <input
                          type="time"
                          disabled={isSheetReadOnly || isAbsent}
                          value={isAbsent ? '' : draft.inTime}
                          onChange={(e) => handleTimeChange(emp.employeeId, 'inTime', e.target.value)}
                          className="font-mono-num w-[114px] rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                        />
                      </td>

                      <td className="px-3 py-2 whitespace-nowrap">
                        <input
                          type="time"
                          disabled={isSheetReadOnly || isAbsent}
                          value={isAbsent ? '' : draft.outTime}
                          onChange={(e) => handleTimeChange(emp.employeeId, 'outTime', e.target.value)}
                          className="font-mono-num w-[114px] rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                        />
                      </td>

                      <td className="px-3 py-2 whitespace-nowrap">
                        {isAbsent ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="flex flex-col gap-0.5">
                            {isLate ? (
                              <span className="inline-flex items-center gap-1 font-mono-num font-semibold text-amber-800">
                                <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                                {isEn ? 'Late' : 'বিলম্ব'} · {formatLateMinutes(metrics.lateMinutes, settings.language)}
                              </span>
                            ) : draft.inTime && (draft.status === 'P' || draft.status === 'H') ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                {isEn ? 'On Time' : 'সময়মতো'}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                            {metrics.earlyOutMinutes > 0 && (
                              <span className="font-mono-num text-[11px] font-medium text-sky-700">
                                {isEn ? 'Early Out' : 'আগে বের'} · {formatLateMinutes(metrics.earlyOutMinutes, settings.language)}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="font-mono-num px-3 py-2 text-right text-slate-700 whitespace-nowrap">
                        {hasBothTimes && !isAbsent
                          ? formatWorkedMinutes(metrics.workedMinutes, settings.language)
                          : '—'}
                      </td>

                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min="0"
                            max="24"
                            step="0.25"
                            disabled={isSheetReadOnly || isAbsent}
                            value={isAbsent ? '0' : draft.regularOtHours}
                            onChange={(e) =>
                              handleOtInputChange(emp.employeeId, 'regularOtHours', e.target.value)
                            }
                            className="font-mono-num w-16 rounded-md border border-slate-200 bg-white px-2 py-1 text-right text-xs text-slate-900 focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                          />
                          {draft.manualOt && hasBothTimes && !isAbsent && !isSheetReadOnly && (
                            <button
                              type="button"
                              onClick={() => handleRecalcRowOt(emp.employeeId)}
                              title={
                                isEn
                                  ? 'Recalculate OT from shift and IN/OUT times'
                                  : 'শিফট ও ইন-আউট অনুযায়ী OT পুনরায় হিসাব করুন'
                              }
                              className="rounded p-1 text-teal-700 hover:bg-teal-50"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-2 whitespace-nowrap">
                        <input
                          type="number"
                          min="0"
                          max="24"
                          step="0.25"
                          disabled={isSheetReadOnly || isAbsent}
                          value={isAbsent ? '0' : draft.holidayOtHours}
                          onChange={(e) =>
                            handleOtInputChange(emp.employeeId, 'holidayOtHours', e.target.value)
                          }
                          className="font-mono-num w-16 rounded-md border border-slate-200 bg-white px-2 py-1 text-right text-xs text-slate-900 focus:border-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                        />
                      </td>

                      <td className="px-2 py-2 text-center whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isSheetReadOnly || (!draft.inTime && !draft.outTime)}
                          onClick={() => handleClearRowTimes(emp.employeeId)}
                          title={isEn ? 'Clear IN/OUT time & OT' : 'ইন/আউট সময় ও OT পরিষ্কার করুন'}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {filteredRows.length > 0 && (
          <div className="px-3 pb-3 sm:px-4 print:hidden">
            <TablePagination
              page={inOutPagination.page}
              pageSize={inOutPagination.pageSize}
              totalItems={inOutPagination.totalItems}
              totalPages={inOutPagination.totalPages}
              startIndex={inOutPagination.startIndex}
              endIndex={inOutPagination.endIndex}
              onPageChange={inOutPagination.setPage}
              onPageSizeChange={inOutPagination.setPageSize}
              isEn={isEn}
              className="mt-0"
            />
          </div>
        )}
      </div>
    </div>
  );
}
