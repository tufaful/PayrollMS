import {useEffect, useMemo, useRef, useState} from 'react';
import {CalendarDays, ChevronLeft, ChevronRight, Wallet} from 'lucide-react';
import {
  BENGALI_MONTHS,
  BENGALI_WEEKDAYS,
  ENGLISH_MONTHS,
  ENGLISH_WEEKDAYS,
  formatShiftTime12h,
} from '../shared/formatters';
import {
  getDaysInMonth,
  getMonthCalendarStats,
  resolveEmployeeDayRoster,
  round2,
  type AppSettings,
  type AttendanceRecord,
  type AttendanceStatus,
  type CalculatedSalaryRow,
  type Employee,
  hasModulePermission,
  type AuthUser,
  type MonthConfig,
  type RosterEntry,
  type ShiftDefinition,
  type UserRole,
} from '../shared/payrollEngine';
import {apiFetch, resolveEffectivePermissions} from '../utils/authClient';
import DashboardDailySection from './dashboard/DashboardDailySection';
import DashboardMonthlySection from './dashboard/DashboardMonthlySection';
import {
  type AlertTab,
  type BreakdownTab,
  type DashboardAlertViewItem,
  type DashboardDailySummaryData,
  type DashboardDeptBreakdownRow,
  type DashboardDistributionSegment,
  type DashboardMode,
  type DashboardMonthlyDeptRow,
  type DashboardMonthlySummaryData,
  type DashboardShiftBreakdownRow,
  type DashboardSummaryResponse,
  type NavTab,
} from './dashboard/dashboardTypes';

export type {NavTab};

interface DashboardViewProps {
  settings: AppSettings;
  employees: Employee[];
  monthConfig: MonthConfig;
  attendance: AttendanceRecord[];
  shifts: ShiftDefinition[];
  rosterEntries: RosterEntry[];
  salaryRows: CalculatedSalaryRow[];
  userRole?: UserRole;
  currentUser?: AuthUser | null;
  revision?: number;
  onNavigate: (tab: NavTab) => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

interface DailyWorkerSnapshot {
  employee: Employee;
  status: AttendanceStatus;
  hasRecord: boolean;
  isPendingFuture: boolean;
  isWeeklyOff: boolean;
  shiftId: number | null;
  shiftCode: string;
  shiftName: string;
  shiftWindow: string;
  isNightShift: boolean;
  inTime: string;
  outTime: string;
  lateMinutes: number;
  regularOtHours: number;
  holidayOtHours: number;
  totalOtHours: number;
}

function getLocalTodayParts() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {year, month, day, ymd};
}

function computeSmartDefaultDay(params: {
  year: number;
  month: number;
  attendance: AttendanceRecord[];
  activeEmployeeIds: Set<string>;
}): number {
  const {year, month, attendance, activeEmployeeIds} = params;
  const totalDays = getDaysInMonth(year, month);
  const today = getLocalTodayParts();

  if (year === today.year && month === today.month) {
    return Math.min(Math.max(1, today.day), totalDays);
  }

  let latestRecordedDay = 0;
  for (const rec of attendance) {
    if (
      rec.day >= 1 &&
      rec.day <= totalDays &&
      (activeEmployeeIds.size === 0 || activeEmployeeIds.has(rec.employeeId))
    ) {
      if (rec.day > latestRecordedDay) {
        latestRecordedDay = rec.day;
      }
    }
  }

  if (latestRecordedDay > 0) {
    return latestRecordedDay;
  }

  if (year < today.year || (year === today.year && month < today.month)) {
    return totalDays;
  }

  return 1;
}

function formatFullDateLabel(year: number, month: number, day: number, isEn: boolean): {
  weekday: string;
  dateText: string;
} {
  const dow = new Date(year, month - 1, day).getDay();
  if (isEn) {
    return {
      weekday: ENGLISH_WEEKDAYS[dow],
      dateText: `${ENGLISH_MONTHS[month - 1]} ${day}, ${year}`,
    };
  }
  return {
    weekday: BENGALI_WEEKDAYS[dow],
    dateText: `${day} ${BENGALI_MONTHS[month - 1]}, ${year}`,
  };
}

export default function DashboardView({
  settings,
  employees,
  monthConfig,
  attendance,
  shifts,
  rosterEntries,
  salaryRows,
  userRole = 'admin',
  currentUser = null,
  revision = 0,
  onNavigate,
  onOpenEmployeeProfile,
}: DashboardViewProps) {
  const isEn = settings.language === 'en';
  const effectiveUser = currentUser || userRole;
  const effectivePerms = resolveEffectivePermissions(effectiveUser);
  const [dashboardMode, setDashboardMode] = useState<DashboardMode>(() =>
    !hasModulePermission(effectivePerms, 'attendance', 'view') &&
    hasModulePermission(effectivePerms, 'payroll', 'view')
      ? 'monthly'
      : 'daily'
  );
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>('department');
  const [alertTab, setAlertTab] = useState<AlertTab>('absent');
  const [alertSearch, setAlertSearch] = useState('');
  const [debouncedAlertSearch, setDebouncedAlertSearch] = useState('');
  const [serverSummary, setServerSummary] = useState<DashboardSummaryResponse | null>(null);
  const summaryAbortRef = useRef<AbortController | null>(null);
  const summaryReqSeqRef = useRef<number>(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedAlertSearch(alertSearch.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [alertSearch]);

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'Active'),
    [employees]
  );
  const fallbackInactiveCount = employees.length - activeEmployees.length;

  const activeEmployeeIds = useMemo(
    () => new Set(activeEmployees.map((e) => e.employeeId)),
    [activeEmployees]
  );

  const localCalStats = useMemo(
    () =>
      getMonthCalendarStats(
        monthConfig.year,
        monthConfig.month,
        monthConfig.weeklyHolidays,
        monthConfig.payableDaysMode,
        monthConfig.customPayableDays
      ),
    [
      monthConfig.year,
      monthConfig.month,
      monthConfig.weeklyHolidays,
      monthConfig.payableDaysMode,
      monthConfig.customPayableDays,
    ]
  );

  const smartDefaultDay = useMemo(
    () =>
      computeSmartDefaultDay({
        year: monthConfig.year,
        month: monthConfig.month,
        attendance,
        activeEmployeeIds,
      }),
    [monthConfig.year, monthConfig.month, attendance, activeEmployeeIds]
  );

  const [selectedDay, setSelectedDay] = useState<number>(smartDefaultDay);
  const userPickedMonthRef = useRef<{monthKey: string; manual: boolean}>({
    monthKey: monthConfig.monthKey,
    manual: false,
  });

  useEffect(() => {
    if (userPickedMonthRef.current.monthKey !== monthConfig.monthKey) {
      userPickedMonthRef.current = {monthKey: monthConfig.monthKey, manual: false};
      setSelectedDay(smartDefaultDay);
      setAlertSearch('');
      setDebouncedAlertSearch('');
    } else if (!userPickedMonthRef.current.manual && !serverSummary) {
      setSelectedDay(smartDefaultDay);
    } else if (selectedDay > localCalStats.totalCalendarDays) {
      setSelectedDay(localCalStats.totalCalendarDays);
    }
  }, [monthConfig.monthKey, smartDefaultDay, localCalStats.totalCalendarDays, selectedDay, serverSummary]);

  const today = getLocalTodayParts();

  useEffect(() => {
    const controller = new AbortController();
    summaryAbortRef.current?.abort();
    summaryAbortRef.current = controller;
    const seq = ++summaryReqSeqRef.current;

    const isManualForCurrentMonth =
      userPickedMonthRef.current.monthKey === monthConfig.monthKey &&
      userPickedMonthRef.current.manual;

    const params = new URLSearchParams({
      year: String(monthConfig.year),
      month: String(monthConfig.month),
      todayYmd: today.ymd,
      alertLimit: '300',
    });
    if (isManualForCurrentMonth) {
      params.set('day', String(selectedDay));
    }
    if (debouncedAlertSearch) {
      params.set('alertSearch', debouncedAlertSearch);
    }

    apiFetch(`/api/dashboard/summary?${params.toString()}`, {signal: controller.signal})
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as DashboardSummaryResponse;
        if (seq !== summaryReqSeqRef.current) return;
        setServerSummary(data);
        if (
          typeof data.selectedDay === 'number' &&
          !(userPickedMonthRef.current.monthKey === monthConfig.monthKey && userPickedMonthRef.current.manual)
        ) {
          setSelectedDay(data.selectedDay);
        }
      })
      .catch((err) => {
        if (err instanceof Error && err.name === 'AbortError') return;
      });

    return () => controller.abort();
  }, [monthConfig.year, monthConfig.month, monthConfig.monthKey, selectedDay, today.ymd, debouncedAlertSearch, revision]);

  const calStats =
    serverSummary && serverSummary.monthKey === monthConfig.monthKey
      ? serverSummary.calStats
      : localCalStats;
  const activeCount =
    serverSummary && serverSummary.monthKey === monthConfig.monthKey
      ? serverSummary.activeEmployeeCount
      : activeEmployees.length;
  const inactiveCount =
    serverSummary && serverSummary.monthKey === monthConfig.monthKey
      ? serverSummary.inactiveEmployeeCount
      : fallbackInactiveCount;
  const totalEmpCount =
    serverSummary && serverSummary.monthKey === monthConfig.monthKey
      ? serverSummary.totalEmployeeCount
      : employees.length;

  const isTodayInSelectedMonth =
    monthConfig.year === today.year && monthConfig.month === today.month;

  const clampedDay = Math.min(Math.max(1, selectedDay), calStats.totalCalendarDays);
  const selectedYmd = `${monthConfig.year}-${String(monthConfig.month).padStart(2, '0')}-${String(
    clampedDay
  ).padStart(2, '0')}`;
  const monthStartYmd = `${monthConfig.year}-${String(monthConfig.month).padStart(2, '0')}-01`;
  const monthEndYmd = `${monthConfig.year}-${String(monthConfig.month).padStart(2, '0')}-${String(
    calStats.totalCalendarDays
  ).padStart(2, '0')}`;

  const handleSelectDay = (day: number) => {
    const next = Math.min(Math.max(1, day), calStats.totalCalendarDays);
    userPickedMonthRef.current = {monthKey: monthConfig.monthKey, manual: true};
    setSelectedDay(next);
  };

  const handleDateInputChange = (ymd: string) => {
    if (!ymd) return;
    const parts = ymd.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return;
    const [y, m, d] = parts;
    if (y === monthConfig.year && m === monthConfig.month) {
      handleSelectDay(d);
    }
  };

  // Lookup maps for daily calculations
  const shiftById = useMemo(() => {
    const map = new Map<number, ShiftDefinition>();
    for (const s of shifts) map.set(s.id, s);
    return map;
  }, [shifts]);

  const dayAttendanceMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const rec of attendance) {
      if (rec.day === clampedDay) {
        map.set(rec.employeeId, rec);
      }
    }
    return map;
  }, [attendance, clampedDay]);

  const dayRosterMap = useMemo(() => {
    const map = new Map<string, RosterEntry>();
    for (const entry of rosterEntries) {
      if (entry.day === clampedDay) {
        map.set(entry.employeeId, entry);
      }
    }
    return map;
  }, [rosterEntries, clampedDay]);

  const isFutureDate = selectedYmd > today.ymd;
  const selectedDow = new Date(monthConfig.year, monthConfig.month - 1, clampedDay).getDay();
  const isMonthWeeklyHoliday = monthConfig.weeklyHolidays.includes(selectedDow);

  const dailySnapshots = useMemo<DailyWorkerSnapshot[]>(() => {
    return activeEmployees.map((emp) => {
      const existing = dayAttendanceMap.get(emp.employeeId);
      const resolved = resolveEmployeeDayRoster({
        year: monthConfig.year,
        month: monthConfig.month,
        day: clampedDay,
        employee: emp,
        monthWeeklyHolidays: monthConfig.weeklyHolidays,
        rosterEntry: dayRosterMap.get(emp.employeeId),
        shiftById,
      });

      const hasRecord = Boolean(existing);
      const isPendingFuture = isFutureDate && !hasRecord && !resolved.isWeeklyOff;
      const status: AttendanceStatus = existing
        ? existing.status
        : resolved.isWeeklyOff
          ? 'W'
          : 'P';

      const lateMinutes =
        existing && (status === 'P' || status === 'H')
          ? Math.max(0, Math.round(Number(existing.lateMinutes) || 0))
          : 0;
      const regularOtHours = existing ? round2(Number(existing.regularOtHours) || 0) : 0;
      const holidayOtHours = existing ? round2(Number(existing.holidayOtHours) || 0) : 0;
      const totalOtHours = round2(regularOtHours + holidayOtHours);

      const shiftWindow = resolved.shift
        ? `${formatShiftTime12h(resolved.shift.startTime)} – ${formatShiftTime12h(resolved.shift.endTime)}`
        : '';

      return {
        employee: emp,
        status,
        hasRecord,
        isPendingFuture,
        isWeeklyOff: resolved.isWeeklyOff,
        shiftId: resolved.shift?.id ?? null,
        shiftCode: resolved.isWeeklyOff ? 'OFF' : resolved.shift?.code || '',
        shiftName: resolved.isWeeklyOff
          ? isEn
            ? 'Weekly Off'
            : 'সাপ্তাহিক ছুটি'
          : resolved.shift?.name || (isEn ? 'Unassigned Shift' : 'শিফট অনির্ধারিত'),
        shiftWindow,
        isNightShift: !resolved.isWeeklyOff && Boolean(resolved.shift?.isNightShift),
        inTime: status === 'A' ? '' : existing?.inTime || '',
        outTime: status === 'A' ? '' : existing?.outTime || '',
        lateMinutes,
        regularOtHours,
        holidayOtHours,
        totalOtHours,
      };
    });
  }, [
    activeEmployees,
    dayAttendanceMap,
    dayRosterMap,
    monthConfig.year,
    monthConfig.month,
    monthConfig.weeklyHolidays,
    clampedDay,
    shiftById,
    isFutureDate,
    isEn,
  ]);

  const localDailySummary = useMemo(() => {
    let recordedCount = 0;
    let pendingFutureCount = 0;
    let presentCount = 0;
    let onTimePresentCount = 0;
    let halfDayCount = 0;
    let absentCount = 0;
    let leaveCount = 0;
    let weeklyOffCount = 0;
    let publicHolidayCount = 0;
    let lateCount = 0;
    let maxLateMinutes = 0;
    let totalLateMinutes = 0;
    let regularOtHours = 0;
    let holidayOtHours = 0;
    let totalOtHours = 0;
    let otWorkerCount = 0;
    let nightDutyCount = 0;

    const lateList: DailyWorkerSnapshot[] = [];
    const absentAndLeaveList: DailyWorkerSnapshot[] = [];

    const deptAgg = new Map<
      string,
      {
        department: string;
        total: number;
        scheduled: number;
        present: number;
        halfDay: number;
        absent: number;
        leave: number;
        late: number;
        otHours: number;
        pendingFuture: number;
      }
    >();

    const shiftAgg = new Map<
      string,
      {
        key: string;
        code: string;
        name: string;
        window: string;
        isNightShift: boolean;
        isWeeklyOff: boolean;
        scheduled: number;
        present: number;
        halfDay: number;
        absent: number;
        leave: number;
        late: number;
        otHours: number;
        pendingFuture: number;
      }
    >();

    for (const snap of dailySnapshots) {
      if (snap.hasRecord) recordedCount += 1;

      const deptName = snap.employee.department.trim() || (isEn ? 'General' : 'সাধারণ');
      const dEntry = deptAgg.get(deptName) ?? {
        department: deptName,
        total: 0,
        scheduled: 0,
        present: 0,
        halfDay: 0,
        absent: 0,
        leave: 0,
        late: 0,
        otHours: 0,
        pendingFuture: 0,
      };
      dEntry.total += 1;

      const shiftKey = snap.isWeeklyOff
        ? 'OFF'
        : snap.shiftId != null
          ? `SHIFT_${snap.shiftId}`
          : 'UNASSIGNED';
      const sEntry = shiftAgg.get(shiftKey) ?? {
        key: shiftKey,
        code: snap.shiftCode,
        name: snap.shiftName,
        window: snap.shiftWindow,
        isNightShift: snap.isNightShift,
        isWeeklyOff: snap.isWeeklyOff,
        scheduled: 0,
        present: 0,
        halfDay: 0,
        absent: 0,
        leave: 0,
        late: 0,
        otHours: 0,
        pendingFuture: 0,
      };
      sEntry.scheduled += 1;

      if (snap.isPendingFuture) {
        pendingFutureCount += 1;
        dEntry.pendingFuture += 1;
        sEntry.pendingFuture += 1;
      } else {
        const isScheduledWork = snap.status !== 'W' && snap.status !== 'G';
        if (isScheduledWork) {
          dEntry.scheduled += 1;
        }

        if (snap.status === 'P') {
          presentCount += 1;
          dEntry.present += 1;
          sEntry.present += 1;
          if (snap.lateMinutes === 0) onTimePresentCount += 1;
        } else if (snap.status === 'H') {
          halfDayCount += 1;
          dEntry.halfDay += 1;
          sEntry.halfDay += 1;
        } else if (snap.status === 'A') {
          absentCount += 1;
          dEntry.absent += 1;
          sEntry.absent += 1;
          absentAndLeaveList.push(snap);
        } else if (snap.status === 'L') {
          leaveCount += 1;
          dEntry.leave += 1;
          sEntry.leave += 1;
          absentAndLeaveList.push(snap);
        } else if (snap.status === 'W') {
          weeklyOffCount += 1;
        } else if (snap.status === 'G') {
          publicHolidayCount += 1;
        }

        if (snap.lateMinutes > 0) {
          lateCount += 1;
          totalLateMinutes += snap.lateMinutes;
          if (snap.lateMinutes > maxLateMinutes) maxLateMinutes = snap.lateMinutes;
          dEntry.late += 1;
          sEntry.late += 1;
          lateList.push(snap);
        }

        if (snap.totalOtHours > 0) {
          otWorkerCount += 1;
          regularOtHours = round2(regularOtHours + snap.regularOtHours);
          holidayOtHours = round2(holidayOtHours + snap.holidayOtHours);
          totalOtHours = round2(totalOtHours + snap.totalOtHours);
          dEntry.otHours = round2(dEntry.otHours + snap.totalOtHours);
          sEntry.otHours = round2(sEntry.otHours + snap.totalOtHours);
        }

        if (snap.isNightShift && (snap.status === 'P' || snap.status === 'H')) {
          nightDutyCount += 1;
        }
      }

      deptAgg.set(deptName, dEntry);
      shiftAgg.set(shiftKey, sEntry);
    }

    lateList.sort((a, b) => b.lateMinutes - a.lateMinutes || a.employee.employeeId.localeCompare(b.employee.employeeId));
    absentAndLeaveList.sort((a, b) => {
      const rank = (st: AttendanceStatus) => (st === 'A' ? 0 : st === 'L' ? 1 : 2);
      const rDiff = rank(a.status) - rank(b.status);
      return rDiff !== 0 ? rDiff : a.employee.employeeId.localeCompare(b.employee.employeeId);
    });

    const scheduledWorkCount =
      presentCount + halfDayCount + absentCount + leaveCount;
    const effectivePresent = presentCount + halfDayCount * 0.5;
    const attendanceRate =
      scheduledWorkCount > 0 ? round2((effectivePresent / scheduledWorkCount) * 100) : 0;
    const attendedCount = presentCount + halfDayCount;
    const onTimeRate =
      attendedCount > 0
        ? round2(((attendedCount - lateCount) / attendedCount) * 100)
        : 100;
    const avgLateMinutes = lateCount > 0 ? Math.round(totalLateMinutes / lateCount) : 0;

    const deptBreakdown = Array.from(deptAgg.values()).sort(
      (a, b) => b.scheduled - a.scheduled || b.total - a.total
    );

    const shiftBreakdown = Array.from(shiftAgg.values()).sort((a, b) => {
      if (a.isWeeklyOff !== b.isWeeklyOff) return a.isWeeklyOff ? 1 : -1;
      if (a.key === 'UNASSIGNED' && b.key !== 'UNASSIGNED') return 1;
      if (b.key === 'UNASSIGNED' && a.key !== 'UNASSIGNED') return -1;
      return b.scheduled - a.scheduled;
    });

    return {
      totalActive: dailySnapshots.length,
      recordedCount,
      pendingFutureCount,
      scheduledWorkCount,
      presentCount,
      onTimePresentCount,
      halfDayCount,
      absentCount,
      leaveCount,
      weeklyOffCount,
      publicHolidayCount,
      attendanceRate,
      lateCount,
      onTimeRate,
      avgLateMinutes,
      maxLateMinutes,
      regularOtHours,
      holidayOtHours,
      totalOtHours,
      otWorkerCount,
      nightDutyCount,
      absentTotal: absentAndLeaveList.length,
      lateTotal: lateList.length,
      lateList: lateList.map((item) => ({
        employeeId: item.employee.employeeId,
        name: item.employee.name,
        department: item.employee.department,
        status: item.status,
        shiftCode: item.shiftCode,
        shiftName: item.shiftName,
        isWeeklyOff: item.isWeeklyOff,
        lateMinutes: item.lateMinutes,
        inTime: item.inTime,
      })),
      absentAndLeaveList: absentAndLeaveList.map((item) => ({
        employeeId: item.employee.employeeId,
        name: item.employee.name,
        department: item.employee.department,
        status: item.status,
        shiftCode: item.shiftCode,
        shiftName: item.shiftName,
        isWeeklyOff: item.isWeeklyOff,
        lateMinutes: item.lateMinutes,
        inTime: item.inTime,
      })),
      deptBreakdown,
      shiftBreakdown,
    };
  }, [dailySnapshots, isEn]);

  const dailySummary = useMemo<DashboardDailySummaryData>(() => {
    const serverDaily =
      serverSummary && serverSummary.monthKey === monthConfig.monthKey
        ? serverSummary.dailySummary
        : null;
    if (!serverDaily) return localDailySummary;

    const localizeShiftName = (code: string, name: string, key?: string) => {
      if (code === 'OFF' || key === 'OFF') return isEn ? 'Weekly Off' : 'সাপ্তাহিক ছুটি';
      if (key === 'UNASSIGNED' || name === 'Unassigned Shift') {
        return isEn ? 'Unassigned Shift' : 'শিফট অনির্ধারিত';
      }
      return name;
    };

    const localizeWindow = (win: string) => {
      if (!win) return '';
      const parts = win.split(' - ');
      if (parts.length === 2) {
        return `${formatShiftTime12h(parts[0].trim())} – ${formatShiftTime12h(parts[1].trim())}`;
      }
      return win;
    };

    return {
      ...serverDaily,
      deptBreakdown: serverDaily.deptBreakdown.map((d) => ({
        ...d,
        department: d.department === 'General' && !isEn ? 'সাধারণ' : d.department,
      })),
      shiftBreakdown: serverDaily.shiftBreakdown.map((s) => ({
        ...s,
        name: localizeShiftName(s.code, s.name, s.key),
        window: localizeWindow(s.window),
      })),
      absentAndLeaveList: serverDaily.absentAndLeaveList.map((item) => ({
        ...item,
        shiftName: localizeShiftName(item.shiftCode, item.shiftName),
      })),
      lateList: serverDaily.lateList.map((item) => ({
        ...item,
        shiftName: localizeShiftName(item.shiftCode, item.shiftName),
      })),
    };
  }, [serverSummary, monthConfig.monthKey, localDailySummary, isEn]);

  const filteredAlerts = useMemo(() => {
    const source = alertTab === 'absent' ? dailySummary.absentAndLeaveList : dailySummary.lateList;
    const q = alertSearch.trim().toLowerCase();
    if (!q) return source;
    return source.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.employeeId.toLowerCase().includes(q) ||
        item.department.toLowerCase().includes(q) ||
        item.shiftName.toLowerCase().includes(q)
    );
  }, [alertTab, alertSearch, dailySummary.absentAndLeaveList, dailySummary.lateList]);

  // Monthly Payroll Calculations (prefer server summary, fallback to salaryRows if loaded)
  const localMonthlySummary = useMemo<DashboardMonthlySummaryData>(() => {
    const deptMap = new Map<string, DashboardMonthlyDeptRow>();
    let totalGrossSalary = 0;
    let totalPresentDays = 0;
    let totalAbsentDays = 0;
    let workersWithPresence = 0;
    let workersWithAbsences = 0;
    let monthlyRegularOtHours = 0;
    let monthlyHolidayOtHours = 0;
    let totalOtAmount = 0;
    let totalBonus = 0;
    let totalDeduction = 0;
    let totalNetPayable = 0;

    for (const row of salaryRows) {
      totalGrossSalary = round2(totalGrossSalary + row.grossSalary);
      totalPresentDays = round2(totalPresentDays + row.effectivePresentDays);
      totalAbsentDays = round2(totalAbsentDays + row.effectiveAbsentDays);
      if (row.presentDays > 0 || row.halfDays > 0) workersWithPresence += 1;
      if (row.absentDays > 0 || row.halfDays > 0) workersWithAbsences += 1;
      monthlyRegularOtHours = round2(monthlyRegularOtHours + row.totalRegularOtHours);
      monthlyHolidayOtHours = round2(monthlyHolidayOtHours + row.totalHolidayOtHours);
      totalOtAmount = round2(totalOtAmount + row.totalOtAmount);
      totalBonus = round2(totalBonus + row.totalBonus);
      totalDeduction = round2(totalDeduction + row.totalDeduction);
      totalNetPayable = round2(totalNetPayable + row.netSalary);

      const dept = row.employee.department;
      const prev = deptMap.get(dept) ?? {
        department: dept,
        count: 0,
        gross: 0,
        otHours: 0,
        otAmount: 0,
        bonus: 0,
        deduction: 0,
        net: 0,
      };
      prev.count += 1;
      prev.gross = round2(prev.gross + row.grossSalary);
      prev.otHours = round2(prev.otHours + row.totalRegularOtHours + row.totalHolidayOtHours);
      prev.otAmount = round2(prev.otAmount + row.totalOtAmount);
      prev.bonus = round2(prev.bonus + row.totalBonus);
      prev.deduction = round2(prev.deduction + row.totalDeduction);
      prev.net = round2(prev.net + row.netSalary);
      deptMap.set(dept, prev);
    }

    return {
      totalGrossSalary,
      totalPresentDays,
      totalAbsentDays,
      workersWithPresence,
      workersWithAbsences,
      monthlyOtHours: round2(monthlyRegularOtHours + monthlyHolidayOtHours),
      monthlyRegularOtHours,
      monthlyHolidayOtHours,
      totalOtAmount,
      totalBonus,
      totalDeduction,
      totalNetPayable,
      monthlyDeptRows: Array.from(deptMap.values()).sort((a, b) => b.net - a.net),
    };
  }, [salaryRows]);

  const effectiveMonthly =
    serverSummary && serverSummary.monthKey === monthConfig.monthKey
      ? serverSummary.monthlySummary
      : localMonthlySummary;

  const {
    totalGrossSalary,
    totalPresentDays,
    totalAbsentDays,
    workersWithPresence,
    workersWithAbsences,
    monthlyOtHours,
    monthlyRegularOtHours,
    monthlyHolidayOtHours,
    totalOtAmount,
    totalBonus,
    totalDeduction,
    totalNetPayable,
    monthlyDeptRows,
  } = effectiveMonthly;

  const dateLabel = formatFullDateLabel(monthConfig.year, monthConfig.month, clampedDay, isEn);

  const dayTypeLabel = useMemo(() => {
    if (isFutureDate && dailySummary.recordedCount === 0) {
      return isEn ? 'Upcoming Schedule' : 'আসন্ন দিন (এখনো রেকর্ড হয়নি)';
    }
    if (dailySummary.publicHolidayCount > 0 && dailySummary.scheduledWorkCount === 0) {
      return isEn ? 'Public Holiday' : 'সরকারি ছুটি';
    }
    if (isMonthWeeklyHoliday && dailySummary.scheduledWorkCount === 0) {
      return isEn ? 'Weekly Holiday' : 'সাপ্তাহিক ছুটি';
    }
    if (dailySummary.recordedCount > 0) {
      return isEn
        ? `${dailySummary.recordedCount}/${dailySummary.totalActive} Recorded`
        : `${dailySummary.recordedCount}/${dailySummary.totalActive} রেকর্ডকৃত`;
    }
    return isEn ? 'Default Schedule (No Punch Override)' : 'ডিফল্ট শিফট সময়সূচি';
  }, [
    isFutureDate,
    dailySummary.recordedCount,
    dailySummary.publicHolidayCount,
    dailySummary.scheduledWorkCount,
    dailySummary.totalActive,
    isMonthWeeklyHoliday,
    isEn,
  ]);

  const distributionSegments = useMemo(() => {
    const total = dailySummary.totalActive;
    if (total === 0) return [];
    const items = [
      {
        key: 'ontime',
        label: isEn ? 'On-Time Present' : 'সময়ে উপস্থিত',
        count: dailySummary.onTimePresentCount,
        barClass: 'bg-emerald-600',
        swatchClass: 'bg-emerald-600',
      },
      {
        key: 'late',
        label: isEn ? 'Late Arrival' : 'বিলম্বে উপস্থিত',
        count: dailySummary.lateCount,
        barClass: 'bg-amber-500',
        swatchClass: 'bg-amber-500',
      },
      {
        key: 'half',
        label: isEn ? 'Half Day' : 'অর্ধদিবস',
        count: dailySummary.halfDayCount,
        barClass: 'bg-amber-300',
        swatchClass: 'bg-amber-300',
      },
      {
        key: 'absent',
        label: isEn ? 'Absent' : 'অনুপস্থিত',
        count: dailySummary.absentCount,
        barClass: 'bg-rose-600',
        swatchClass: 'bg-rose-600',
      },
      {
        key: 'leave',
        label: isEn ? 'Paid Leave' : 'সবেতন ছুটি',
        count: dailySummary.leaveCount,
        barClass: 'bg-sky-600',
        swatchClass: 'bg-sky-600',
      },
      {
        key: 'off',
        label: isEn ? 'Weekly / Public Off' : 'সাপ্তাহিক / সরকারি ছুটি',
        count: dailySummary.weeklyOffCount + dailySummary.publicHolidayCount,
        barClass: 'bg-slate-300',
        swatchClass: 'bg-slate-400',
      },
      {
        key: 'pending',
        label: isEn ? 'Pending (Future)' : 'অপেক্ষমান (আসন্ন)',
        count: dailySummary.pendingFutureCount,
        barClass: 'bg-slate-200',
        swatchClass: 'bg-slate-200',
      },
    ];
    return items
      .filter((item) => item.count > 0)
      .map((item) => ({
        ...item,
        pct: round2((item.count / total) * 100),
      }));
  }, [dailySummary, isEn]);

  return (
    <div className="space-y-6">
      {/* Mode Switcher & Date Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label={isEn ? 'Dashboard view mode' : 'ড্যাশবোর্ড মোড'}
          className="grid w-full grid-cols-2 sm:inline-flex sm:w-fit items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={dashboardMode === 'daily'}
            onClick={() => setDashboardMode('daily')}
            className={`inline-flex min-w-0 min-h-[36px] items-center justify-center gap-1.5 rounded-md px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
              dashboardMode === 'daily'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarDays className={`h-3.5 w-3.5 shrink-0 ${dashboardMode === 'daily' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
            <span className="truncate">{isEn ? 'Daily Overview' : 'দৈনিক ড্যাশবোর্ড'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={dashboardMode === 'monthly'}
            onClick={() => setDashboardMode('monthly')}
            className={`inline-flex min-w-0 min-h-[36px] items-center justify-center gap-1.5 rounded-md px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
              dashboardMode === 'monthly'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Wallet className={`h-3.5 w-3.5 shrink-0 ${dashboardMode === 'monthly' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
            <span className="truncate">{isEn ? 'Monthly Payroll' : 'মাসিক সারসংক্ষেপ'}</span>
          </button>
        </div>

        {dashboardMode === 'daily' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => handleSelectDay(clampedDay - 1)}
                disabled={clampedDay <= 1}
                aria-label={isEn ? 'Previous day' : 'আগের দিন'}
                className="inline-flex h-9 w-9 items-center justify-center border-r border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer rounded-l-lg"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="date"
                aria-label={isEn ? 'Select day' : 'তারিখ নির্বাচন করুন'}
                min={monthStartYmd}
                max={monthEndYmd}
                value={selectedYmd}
                onChange={(e) => handleDateInputChange(e.target.value)}
                className="font-mono-num h-9 bg-transparent px-3 text-xs font-semibold text-slate-800 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleSelectDay(clampedDay + 1)}
                disabled={clampedDay >= calStats.totalCalendarDays}
                aria-label={isEn ? 'Next day' : 'পরের দিন'}
                className="inline-flex h-9 w-9 items-center justify-center border-l border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer rounded-r-lg"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {isTodayInSelectedMonth && clampedDay !== today.day && (
              <button
                type="button"
                onClick={() => handleSelectDay(today.day)}
                className="inline-flex h-9 items-center rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-800 hover:bg-teal-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isEn ? 'Jump to Today' : 'আজকের দিন'}
              </button>
            )}
          </div>
        )}
      </div>

      {dashboardMode === 'daily' ? (
        <DashboardDailySection
          settings={settings}
          isEn={isEn}
          effectiveUser={effectiveUser}
          dateLabel={dateLabel}
          dayTypeLabel={dayTypeLabel}
          isTodayInSelectedMonth={isTodayInSelectedMonth}
          clampedDay={clampedDay}
          todayDay={today.day}
          isFutureDate={isFutureDate}
          dailySummary={dailySummary}
          distributionSegments={distributionSegments}
          breakdownTab={breakdownTab}
          onChangeBreakdownTab={setBreakdownTab}
          alertTab={alertTab}
          onChangeAlertTab={setAlertTab}
          alertSearch={alertSearch}
          onChangeAlertSearch={setAlertSearch}
          filteredAlerts={filteredAlerts}
          onNavigate={onNavigate}
          onOpenEmployeeProfile={onOpenEmployeeProfile}
        />
      ) : (
        <DashboardMonthlySection
          settings={settings}
          monthConfig={monthConfig}
          isEn={isEn}
          effectiveUser={effectiveUser}
          calStats={calStats}
          activeCount={activeCount}
          inactiveCount={inactiveCount}
          totalEmpCount={totalEmpCount}
          totalGrossSalary={totalGrossSalary}
          totalPresentDays={totalPresentDays}
          totalAbsentDays={totalAbsentDays}
          workersWithPresence={workersWithPresence}
          workersWithAbsences={workersWithAbsences}
          monthlyOtHours={monthlyOtHours}
          monthlyRegularOtHours={monthlyRegularOtHours}
          monthlyHolidayOtHours={monthlyHolidayOtHours}
          totalOtAmount={totalOtAmount}
          totalBonus={totalBonus}
          totalDeduction={totalDeduction}
          totalNetPayable={totalNetPayable}
          monthlyDeptRows={monthlyDeptRows}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}
